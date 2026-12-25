import haskey from 'wsemi/src/haskey.mjs'
import genPm from 'wsemi/src/genPm.mjs'
import chkReadable from 'wsemi/src/chkReadable.mjs'
import callCheck from './callCheck.mjs'
import parseToken from './parseToken.mjs'
import parseUserId from './parseUserId.mjs'
import { genOwnMask } from './genDiag.mjs'


//MS_ALIVE, w-serv-broadcast之在線逾時(固定): 綁定滿此時間未被放行者, 其clientId才可能已離線
const MS_ALIVE = 10000


//MS_SETTLE, 兩次在線判定之最短間隔: 一次判定逐一查詢全部滿10秒之綁定, 成本與綁定數成正比, 不節流則遠端可使每次輪詢各付一次
const MS_SETTLE = 1000


/**
 * 產生輪詢([sys:polling])之身分關卡, 供注入w-serv-broadcast之opt.verifyPolling, 使輪詢與其他函數一樣先驗證身分
 *
 * 輪詢之輸入為{ clientId, mark, __sysToken__ }(前端opt.getToken之值放於固定鍵__sysToken__; mark由w-serv-broadcast自用, 本關卡不讀), 不是資料通道之{ __sysInputArgs__, __sysToken__ }, 由w-serv-broadcast於資料通道之前處理,
 * 故身分關卡不在資料通道(Exec)的execFun內, 而經鉤子注入; execFun對[sys:polling]只略過(不回應), 見Exec
 *
 * 關卡依序: ①帶token鍵者以getUserIdByToken(token)反查userId(即驗證身分之步驟), 每輪恰1次, 拋錯、reject或逾時一律拒絕(含公開者), token超過長度上限者不反查即拒, 結果為undefined、null以外之非字串者拒絕; 未帶token鍵者(舊版前端元件)未出示token, 以空身分處理而不反查;
 * ②userId為空字串者, 須[sys:polling]列於sysFuncsPublic(預設即列入)方放行; ③clientId須歸屬該身分: 首次放行時綁定clientId與userId, 其後以不同userId輪詢同一clientId即拒(clientId由前端自訂, 否則知道他人clientId者可取走其廣播), 唯匿名(空身分)之綁定可由較晚進入關卡之有身分者直接改綁(見〈匿名改綁〉)
 * 「歸屬」之保證為綁定存活期間內userId一致, 先到先綁: 並非證明初次輪詢者原本擁有該clientId(連線識別由伺服端產生並綁定已驗證身分者才有此保證, 本套件沿用前端自訂clientId之既有協定)
 *
 * 匿名改綁: 公開輪詢而前端首輪token未備妥者(w-serv-broadcast前端建構後立即輪詢)首輪匿名放行, 下一輪帶token即放行並改綁, 其間之廣播照常取得; 匿名者取得之廣播本就公開, 改綁不擴大可見範圍.
 * 只准進入關卡晚於該綁定之序號者改綁. 序號於綁定建立時(含解除後重新建立)取得; 同身分刷新者, 距上次放行未滿10秒即沿用原序號(其使用者自建立起未變), 滿10秒則取新序號(原使用者可能已離線, 由後來者進入).
 * 較早進入而反查較慢之有身分輪詢, 完成時該clientId可能已由後來之匿名者使用中, 故拒絕; 進入時綁定已建立而匿名者持續輪詢者, 其間之刷新不影響該有身分輪詢於反查完成時放行.
 * 代價為知道匿名前端之clientId而持有有效身分者可接手該clientId, 原前端須重建(新clientId); 有身分者之綁定不可由他身分或匿名改綁
 *
 * 綁定之生命週期: 只記{ userId, t, n }, t為該clientId最後一次被本關卡放行之時刻, n為綁定之序號(與各輪詢進入關卡時所取者同一遞增數列, 供判定改綁者是否較晚進入, 更新之時機見〈匿名改綁〉). 他身分來輪詢時, 距t未滿10秒者拒絕, 滿10秒者以hasClient(clientId)判定, 不在線者才解除而改由他身分綁定, 仍在線者拒絕且不改t; 一次判定處理全部滿10秒之綁定, 兩次判定至少相隔1秒, 未滿者不判定而拒絕.
 * 不靠clientLeave事件解除: 收到時該clientId可能已由原身分重新進入, 且使用端先註冊之監聽拋錯時本套件收不到. 10秒不可改短: 放行到w-serv-broadcast記為在線之間有數個微任務, 短於此者兩個身分會同時被放行
 * 建立新綁定時每10秒至多清理一次殘留之綁定, 不另設計時器; 停止(stop)時全部解除並不再綁定; 被拒絕之輪詢不建立、不刷新綁定
 *
 * @param {Object} opt 輸入設定物件
 * @param {Function} opt.getUserIdByToken 輸入以token反查userId之函數(sync或async皆可), 回傳undefined、null視為空字串, 回傳其他非字串、拋錯、reject或逾時皆拒絕
 * @param {Boolean} opt.isPublic 輸入是否公開[sys:polling](即sysFuncsPublic含之), 公開時反查得空字串(或未帶token)亦放行
 * @param {Integer} [opt.checkTimeoutMs=10000] 輸入反查之時限毫秒數, 預設10000
 * @param {Function} [opt.hasClient=()=>false] 輸入查詢clientId是否在線之函數, 須同步回傳布林值(w-serv-broadcast伺服端之hasClient, 只查一筆而不複製在線清單), 預設()=>false
 * @param {Object} [opt.diag=null] 輸入診斷輸出實例(見genDiag), 反查之拒絕值先經diag.err遮罩、再遮本次輪詢之token後拋出, 預設null(原樣拋出)
 * @param {Object} [opt.book=null] 輸入token紀錄(見genTokenBook), 反查得非空身分之token才記錄, 供共用之遮罩, 預設null
 * @returns {Object} 回傳物件: verifyPolling(輪詢驗證鉤子, 嚴格true為放行, 拒絕時回傳描述字串供w-serv-broadcast發出error事件, 前端只見其固定訊息)、stop(停止: 解除全部綁定並結束在途之反查)、isStopped(是否已停止)
 */
function genPollingGate({ getUserIdByToken, isPublic, checkTimeoutMs = 10000, hasClient = () => false, diag = null, book = null }) {

    //bindings, clientId → { userId, t, n }(公開時匿名者之userId為空字串); 用Map: clientId為前端可控之字串, 一般物件時__proto__等名稱會有特殊語意
    let bindings = new Map()

    //nSeq, 遞增序號, 輪詢進入關卡時與綁定之序號更新時各取一個, 供比較先後(不用時刻: 同一毫秒內之先後亦須可分)
    let nSeq = 0

    //tSettle, tNow, 上次在線判定之時刻, 上次讀得之時刻
    let tSettle = 0
    let tNow = 0

    //stops, 在途反查之停止用Promise, 每次反查各一個(共用長壽之Promise時, 競速會在其上逐次累積回呼)
    let stops = new Set()

    //stopped
    let stopped = false

    //isDue, 綁定是否已滿在線逾時
    let isDue = (b, now) => {
        return now - b.t >= MS_ALIVE
    }

    //isOwner, 該身分可否使用此綁定: 同身分, 或匿名之綁定由進入關卡晚於其序號之有身分者改綁; n為該輪詢進入關卡時之序號
    let isOwner = (b, userId, n) => {
        return b.userId === userId || (b.userId === '' && n > b.n)
    }

    //settle, 逐筆查詢而解除全部滿10秒且不在線之綁定, 仍在線者不動; 只查滿10秒者, 全程同步, 其間在線清單不變
    let settle = (now) => {
        tSettle = now
        for (let [clientId, b] of bindings) {
            if (isDue(b, now) && !hasClient(clientId)) {
                bindings.delete(clientId)
            }
        }
    }

    //claim, 檢查與綁定, 回傳是否放行; 於反查之await之後同步呼叫, 並發之輪詢不會同時綁定
    let claim = (clientId, userId, n) => {
        let now = Date.now()

        //系統時間往回調: 晚於現在之時刻改為現在, 否則須等到時鐘追上才會判定與清理; 改為現在只會使等待重新起算, 不會短於10秒
        if (now < tNow) {
            tSettle = Math.min(tSettle, now)
            for (let b of bindings.values()) {
                b.t = Math.min(b.t, now)
            }
        }
        tNow = now

        //settle, 建立新綁定時每10秒至多清理一次; 他身分來輪詢而該綁定滿10秒者, 距上次判定未滿1秒即不判定而拒絕
        let b = bindings.get(clientId)
        let isNew = b === undefined
        if ((isNew || (!isOwner(b, userId, n) && isDue(b, now))) && now - tSettle >= (isNew ? MS_ALIVE : MS_SETTLE)) {
            settle(now)
            b = bindings.get(clientId)
        }

        //check
        if (b !== undefined && !isOwner(b, userId, n)) {
            return false
        }

        //isSame, 同身分刷新而距上次放行未滿10秒者沿用原序號, 其餘(新建、改綁、滿10秒)取新序號
        let isSame = b !== undefined && b.userId === userId && !isDue(b, now)
        bindings.set(clientId, { userId, t: now, n: isSame ? b.n : ++nSeq })
        return true
    }

    //verifyPolling, input為w-serv-broadcast交入之輸入快照(深複製, 其clientId已確認為非空字串)
    let verifyPolling = async (input) => {

        //n, 進入關卡之序號, 須於任何await之前取得
        let n = ++nSeq

        //clientId
        let clientId = input.clientId

        //userId, 帶__sysToken__鍵者(含空字串; 非字串以cstr轉換, 同資料通道)反查恰1次, 拋錯、reject或逾時一律拒絕(含公開者)
        //未帶該鍵者為舊版前端元件(輪詢輸入恰為{ clientId }): 未出示任何token, 以空身分處理而不反查(公開時放行, 否則拒絕); 預設公開輪詢下須如此, 否則getUserIdByToken對空token拒絕(fail-closed)之部署會使舊前端輪詢失敗
        //拋錯、reject或逾時由w-serv-broadcast視為拒絕並發出error事件(內容含拒絕值): 拒絕值為使用端函數所給之外來值, 重新拋出前遮罩(先經diag.err, 再遮本次輪詢之token; 含憑證或token者才改為副本, 否則原值)
        let r = ''
        let token = ''

        //check, 輸入須可讀(型別標籤與__sysToken__鍵之in判斷不拋錯, wsemi之chkReadable), 不可讀者拒絕(reject固定訊息, 不帶值), 不反查、不綁定:
        //wsemi 1.9.69起haskey對不可讀之輸入回false而不拋錯, 若不檢查, 不可讀者會被當成「未帶該鍵之舊前端」以空身分放行(公開時)(R20)
        if (chkReadable(input, { has: ['__sysToken__'] }) !== '') {
            throw new Error('invalid input: must be a readable object')
        }

        if (haskey(input, '__sysToken__')) {

            //check, 長度超過上限者於反查之前拒絕(字串已由w-serv-broadcast先拒, 此處補其不檢查之非字串)
            let rt = parseToken(input.__sysToken__)
            if (!rt.ok) {
                return 'invalid token'
            }

            token = rt.token
            let pmStop = genPm()
            stops.add(pmStop)
            try {
                r = await callCheck('getUserIdByToken', getUserIdByToken, checkTimeoutMs, [token], pmStop)
            }
            catch (err) {
                throw diag === null ? err : genOwnMask(diag, token).err(err)
            }
            finally {
                stops.delete(pmStop)
            }
        }

        //check, 反查期間已停止者不綁定(w-serv-broadcast於停止後亦不處理其結果)
        if (stopped) {
            return 'stopped'
        }

        //check, 反查結果為undefined、null以外之非字串者拒絕(不帶值), 不可當成匿名而放行
        let ru = parseUserId(r)
        if (!ru.ok) {
            return 'invalid userId: must be a string'
        }
        let userId = ru.userId

        //note, 反查得非空身分之token才列入共用之遮罩清單(清單作用於全部使用者之訊息, 其內容須來自已確認之身分)
        if (userId !== '' && book !== null) {
            book.note(token)
        }

        //check, 空身分須公開方放行
        if (userId === '' && !isPublic) {
            return 'empty userId'
        }

        //check, clientId須歸屬該身分; 檢查與綁定同步執行, 其後不得再有await
        if (!claim(clientId, userId, n)) {
            return 'clientId belongs to another userId'
        }

        return true
    }

    //stop, 解除全部綁定並不再綁定, 結束在途之反查(其時限計時器隨即釋放)
    let stop = () => {
        stopped = true
        bindings.clear()
        for (let pmStop of stops) {
            pmStop.resolve()
        }
    }

    //isStopped
    let isStopped = () => {
        return stopped
    }

    return { verifyPolling, stop, isStopped }
}


export default genPollingGate
