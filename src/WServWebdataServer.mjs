import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import evem from 'wsemi/src/evem.mjs'
import haskey from 'wsemi/src/haskey.mjs'
import now2str from 'wsemi/src/now2str.mjs'
import genID from 'wsemi/src/genID.mjs'
import isobj from 'wsemi/src/isobj.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import chkReadable from 'wsemi/src/chkReadable.mjs'
import WSyncWebdataServer from 'w-sync-webdata/src/WSyncWebdataServer.mjs'
import WServBroadcastServer from 'w-serv-broadcast/src/WServBroadcastServer.mjs'
import pickTables from './pickTables.mjs'
import removeListeners from './removeListeners.mjs'
import genPollingGate from './genPollingGate.mjs'
import isFunUsable from './isFunUsable.mjs'
import { checkOptLog, genDiag } from './genDiag.mjs'
import genTokenBook from './genTokenBook.mjs'
import WServWebdataServerSync, { checkOpt as checkSyncOpt } from './WServWebdataServerSync.mjs'
import WServWebdataServerExec, { parseOpt as parseExecOpt } from './WServWebdataServerExec.mjs'


//isGiven, 有給(不為undefined與null), 有給卻無效之設定須拋錯, 不可靜默改用預設
let isGiven = (v) => {
    return v !== undefined && v !== null
}


/**
 * 解析與檢查全部設定, 無副作用(不呼叫使用端函數、不修改輸入), 設定錯誤時拋錯; 資料通道之規則由Exec之parseOpt擁有, 資料同步之規則由Sync之checkOpt擁有
 *
 * @param {Object} [opt={}] 輸入設定物件, 鍵同WServWebdataServer之opt
 * @returns {Object} 回傳正規化後之設定, 供建構各元件使用(不再重讀原始opt)
 */
function parseOpt(opt = {}) {

    //fpTableTags, 有給須為非空字串, 否則會靜默改寫行程工作目錄下之預設檔案
    let fpTableTags = get(opt, 'fpTableTags', null)
    if (isGiven(fpTableTags) && !isestr(fpTableTags)) {
        throw new Error('invalid opt.fpTableTags')
    }
    if (!isestr(fpTableTags)) {
        fpTableTags = './tableTags.json'
    }

    //genTag, 有給須為函數
    let genTag = get(opt, 'genTag', null)
    if (isGiven(genTag) && !isFunUsable(genTag)) {
        throw new Error('invalid opt.genTag')
    }
    if (!isFunUsable(genTag)) {
        genTag = () => {
            return now2str() + '|' + genID(6)
        }
    }

    //useDbOrm, 預設false, 開啟資料通道須由使用端明確指定, 開啟時operOrm、tableNamesExec、authorizeExec為必填
    let useDbOrm = get(opt, 'useDbOrm', null)
    let useDbOrmGiven = isbol(useDbOrm)
    if (!useDbOrmGiven) {
        useDbOrm = false
    }

    //kpOrm, 輸入外部ORM實體
    let kpOrm = get(opt, 'kpOrm', null)

    //operOrm, ORM的泛用接口procCommon
    let operOrm = get(opt, 'operOrm', null)

    //tableNamesExec, 指定能被呼叫的表名, 各表名需隸屬於ORM, 才能被ORM的泛用接口procCommon處理
    let tableNamesExec = get(opt, 'tableNamesExec', null)

    //methodsExec
    let methodsExec = get(opt, 'methodsExec', null)

    //authorizeExec, 表操作之授權函數, 預設拒絕, 回傳嚴格等於true才放行
    let authorizeExec = get(opt, 'authorizeExec', null)

    //tableNamesSync, 指定需同步表名, 機敏資訊表記得過濾, 各表名需隸屬於ORM, 才能監聽其change事件
    let tableNamesSync = get(opt, 'tableNamesSync', null)

    //getUserIdByToken, 由外部提供呼叫函數, 將提供各函數的輸入用以取得使用userID
    let getUserIdByToken = get(opt, 'getUserIdByToken', null)

    //kpFunExt, 容器與值之檢查由Exec之parseOpt擁有
    let kpFunExt = get(opt, 'kpFunExt', null)

    //sysFuncsPublic, 容器與值之檢查由Exec之parseOpt擁有; 與useDbOrm無關(useDbOrm=false時亦有系統函數), 故不列入下方未指定useDbOrm之檢查
    let sysFuncsPublic = get(opt, 'sysFuncsPublic', null)

    //check, 未指定useDbOrm(非布林)卻給了資料通道或資料同步之設定時拋錯, 否則該些設定會因useDbOrm預設false而靜默不生效
    if (!useDbOrmGiven) {
        let kpOptDbOrm = { operOrm, tableNamesExec, methodsExec, authorizeExec, kpOrm, tableNamesSync }
        each(kpOptDbOrm, (v, k) => {
            if (v !== null) {
                throw new Error(`invalid opt.useDbOrm when opt.${k} is given`)
            }
        })
    }

    //check, useDbOrm=true時kpOrm須為物件
    if (useDbOrm && !isobj(kpOrm)) {
        throw new Error('invalid opt.kpOrm when useDbOrm=true')
    }

    //check, useDbOrm=true時tableNamesSync有給須為陣列且各元素為非空字串, 與tableNamesExec對稱
    if (useDbOrm && isGiven(tableNamesSync)) {
        if (!isarr(tableNamesSync)) {
            throw new Error('invalid opt.tableNamesSync when useDbOrm=true')
        }
        each(tableNamesSync, (v, i) => {
            if (!isestr(v)) {
                throw new Error(`invalid opt.tableNamesSync[${i}] when useDbOrm=true`)
            }
        })
        tableNamesSync = [...tableNamesSync] //快照, 避免建構期間外部修改
    }

    //parseExecOpt, 資料通道之設定
    let oe = parseExecOpt({
        getUserIdByToken,
        useDbOrm,
        operOrm,
        tableNames: tableNamesExec,
        methods: methodsExec,
        authorizeExec,
        kpFunExt,
        sysFuncsPublic,
    })

    //checkSyncOpt, 資料同步之設定, 回傳是否同步(kpOrm為空物件時不同步)
    let syncing = false
    if (useDbOrm) {

        //check, 有同步表名時kpOrm須可讀(自有鍵之走訪不拋錯, wsemi之chkReadable), 與checkSyncOpt讀取kpOrm之條件相同(無同步表名時不讀): wsemi 1.9.69起iseobj對走訪即拋錯者(ownKeys等陷阱拋錯之Proxy)回false而不拋錯,
        //checkSyncOpt會把它當成空物件而靜默不同步(有給卻無效之設定被吞); 置於parseExecOpt之後, 錯誤之先後不變(R20)
        if (isarr(tableNamesSync) && tableNamesSync.length > 0 && chkReadable(kpOrm, { ownKeys: true }) !== '') {
            throw new Error('invalid opt.kpOrm when useDbOrm=true')
        }

        syncing = checkSyncOpt(tableNamesSync, kpOrm)
    }

    //check, 同步時各同步表須有經授權之表操作select, 前端同步取資料即呼叫此表操作; kpFunExt提供之select不算(不經authorizeExec)
    if (syncing) {
        each(tableNamesSync, (tableName) => {
            if (!oe.tableNames.includes(tableName) || !oe.methods.includes('select')) {
                throw new Error(`invalid opt.tableNamesSync when table operation[${tableName}.select] does not exist`)
            }
        })
    }

    return {
        fpTableTags,
        genTag,
        useDbOrm,
        kpOrm,
        tableNamesSync,
        optExec: {
            getUserIdByToken: oe.getUserIdByToken,
            useDbOrm: oe.useDbOrm,
            operOrm: oe.operOrm,
            tableNames: oe.tableNames,
            methods: oe.methods,
            authorizeExec: oe.authorizeExec,
            kpFunExt: oe.kpFunExt,
            sysFuncsPublic: oe.sysFuncsPublic,
        },
    }
}


/**
 * 伺服器端之資料控制與同步器
 *
 * 身分驗證責任：本套件不驗證token，只於各關卡呼叫使用方注入之函數；未注入時之預設為放行或無身分(getUserIdByToken預設回空字串，sysFuncsPublic預設三者皆公開以相容既有前端元件，建議使用端改用帶token之前端元件後設為只公開函數名稱清單)。使用方須自行完整驗證——通訊層(例如w-conver-hapi之verifyConn)驗連線之token(含本系統使用者存在、啟用、部署方授權)；getUserIdByToken反查執行身分，即驗證身分，須同等完整，不可只解碼或只查id；authorizeExec授權表操作(預設拒絕)；apis路由與kpFunExt各自把關，含函數層級之角色或成員檢查。詳見下方第6、11點與跨套件原則『使用者身分驗證原則』。
 *
 * 資料通道(useDbOrm=true時開啟)開放給前端呼叫之函數有三類：表操作(由tableNamesExec與methodsExec組成，例如'tabA.select')、kpFunExt、系統函數。前端每次呼叫依序經過getUserIdByToken(取得userId)、authorizeExec(僅表操作)，再執行operOrm或kpFunExt之函數。授權與拒絕之規則如下：
 *
 * 1. 資料通道是資料表直接開放給前端之處，表操作之授權在此，由authorizeExec負責。採預設拒絕，回傳值須嚴格等於true才放行，回傳其他值(例如false、1、'true'、undefined)一律回應'permission denied'且不呼叫operOrm。operOrm可能亦被伺服端程式呼叫而分不出呼叫來源，故不負責授權。kpFunExt之函數不經authorizeExec，須各自把關。
 * 2. 各關卡(getUserIdByToken、authorizeExec、operOrm、kpFunExt之函數)拋錯或reject時，其值原樣成為前端收到之拒絕值，故欲回傳語系鍵須reject字串，Error物件經序列化後前端收到'Error: 訊息'字串。各關卡之回傳值與拒絕值須為可序列化之格式，此為設計要求，不支援之格式(例如循環參照、BigInt)本就不在設計範圍內，前端必然失敗。
 * 3. getUserIdByToken之拒絕(其值可能為undefined或null)與系統函數因無身分被拒絕(內容為{ msg: 'permission denied', func }，見第11點)會發出error事件，輪詢([sys:polling])被拒絕時由w-serv-broadcast發出其error事件({ msg, err }，見第11點)；authorizeExec、operOrm與kpFunExt之拒絕不發出error事件，需於伺服端紀錄者請於函數內自行處理。
 * 4. authorizeExec只能放行或拒絕整次呼叫，無法逐筆過濾資料或限制欄位。同步資料時前端呼叫該表之表操作select且不帶參數，故tableNamesSync內之表須在tableNamesExec中、methodsExec須含'select'(kpFunExt提供之同名函數不算)，否則建構時拋錯；其select須對所有連線者放行，否則被拒絕之前端取不到該表資料，且每次重抓皆發出error事件。需逐筆控管可見範圍者請改用kpFunExt提供且不列入同步。
 * 5. authorizeExec收到之input與傳給operOrm者為同一物件，僅供判斷，不支援修改(select、delAll之input為經第10點白名單檢核之凍結複本，就地修改不生效：嚴格模式下拋TypeError，非嚴格模式靜默忽略；operOrm與w-serv-orm之addFunCheck、addFunPreProcessing收到之亦為此複本，需補條件請建新物件，例如{ ...input, ownerId: userId })。授權與operOrm之執行非原子操作。methodsExec含'mix'時，允許mix等同允許該表之新增、修改與刪除。
 * 6. getUserIdByToken即驗證身分之步驟，須完整驗證(token有效、本系統使用者存在且啟用、部署方授權)，不可只解碼或只查id，與通訊層(例如w-conver-hapi之verifyConn)所驗證者同等完整：其token取自請求內容(前端opt.getToken之值，放於固定鍵__sysToken__)，與通訊層驗證標頭之token為不同來源，兩個身分各自須經完整驗證；拒絕以reject(或拋錯)表達，取不到使用者時回傳空字串僅代表無身分(是否放行見第1、11點)。getUserIdByToken或authorizeExec不結束(promise不settle)時，該次請求將懸置。
 * 7. 函數名須能被前端綁定(前端依函數名之路徑綁定，解析同lodash之toPath，例如'tabA[select]'即['tabA','select'])：路徑不得為空、不得有空段、各段不得為'__proto__'、'constructor'、'prototype'；kpFunExt不得以'[sys:'開頭；kpFunExt之頂層名不得為表名(例如表名為'tabA'時，'tabA'、'tabA.count'、'tabA[select]'皆不可)；不同函數名(含表操作與kpFunExt)不得解析為同一路徑(例如'a.b'與'a["b"]')，亦不得互為前綴(例如'a'與'a.b')。違反者於建構時拋錯。
 * 8. 設定錯誤於建構任何元件之前拋錯，此時尚未擴充傳入之事件物件、未註冊任何監聽、未寫入時間戳檔、未呼叫使用端之genTag。設定錯誤包含：instWConverServer非事件物件(無emit、on或off函數)；未指定useDbOrm(非布林值)卻給了operOrm、tableNamesExec、methodsExec、authorizeExec、kpOrm或tableNamesSync；useDbOrm=true而operOrm、authorizeExec非函數，tableNamesExec非陣列，kpOrm非物件，methodsExec、tableNamesSync有給但非陣列，或tableNamesExec、methodsExec、tableNamesSync之元素非非空字串；同步之表不在kpOrm中或無法監聽change事件，或無表操作select；getUserIdByToken、genTag有給但非函數，fpTableTags有給但非非空字串，kpFunExt有給但非純物件或其值非函數，sysFuncsPublic有給但非陣列或其元素非三個系統函數名之一；以及違反第7點之函數名。執行期異常(例如使用端genTag拋錯或回傳非字串、kpOrm之on拋錯)會先停止廣播(clearBroadcast)、釋放同步元件(clearSync)並移除已掛於kpOrm之監聽，但傳入之事件物件已被擴充且仍有資料通道之execute監聽，不可再以同一事件物件重新建構。
 * 9. 停止服務時依序呼叫clearBroadcast(停止廣播：清除廣播之計時器與在線偵測並移除輪詢之監聽，對已進入之客戶端補發clientLeave與clientChange使進出成對後，不再派發廣播之事件)、clearSync(釋放資料同步)，再停止通訊服務(例如WConverhpServer之stop)。只呼叫clearBroadcast而未停止通訊服務時，前端之輪詢改由資料通道回應{state:'error',msg:'invalid token'}，前端每輪發出輪詢失敗之error事件({msg:'[sys:polling] error',err:{state:'error',msg:'invalid token'}})且收不到推播。clearSync會移除本套件掛於kpOrm之change監聽與掛於傳入事件物件之changeTableTags監聽、取消待推播之時間戳並將尚未落檔之時間戳寫入檔案，之後kpOrm之變更不再更新時間戳與推播，可重複呼叫。釋放後傳入之事件物件上仍有資料通道之execute監聽，不可再以同一事件物件重新建構。
 * 10. 表操作select、delAll之find(前端所送之第1個參數，即查詢條件)來自不可信之客戶端，於呼叫authorizeExec與operOrm之前先經固定之白名單檢核(不提供放寬之設定)：find須為未給或一般物件；各鍵須為識別字(Unicode字母、組合符號、數字、底線，非數字開頭，長度不超過128，至多64個鍵)，故以$開頭、含點號、為Object.prototype之成員名(例如__proto__、constructor、toString)、為'prototype'或'length'(暫行)之鍵皆不可；各值須為純量(字串不超過1024字元且不含NUL、有限數字、布林，不含null)，或恰含單鍵$in之物件(值為純量之陣列)，且整個find之$in元素總數(跨鍵合計，非逐鍵)至多1000個。因此null、陣列、字串、數字、布林、二進位等非條件物件，運算子(例如$or、$where、$regex、$gt)與巢狀物件一律拒絕；需要更豐富之查詢者請改用kpFunExt並自行把關，可引用checkFind(import checkFind from 'w-serv-webdata/src/checkFind.mjs'，回傳{ok,find|reason})檢核。不合者以字串'invalid find[原因碼]'拒絕(原因碼為notObject、badKey、badOperator、badValue、badIn、tooManyKeys、tooManyIn，不含前端所送之值)，不呼叫authorizeExec與operOrm，亦不發出error事件；先驗後授權，故authorizeExec只會見到白名單內之形狀。通過者以全新且凍結之複本取代，authorizeExec與operOrm收到同一份，授權所見即交給ORM者(ORM邊界以內)。檢核通過不代表後端安全：字串值之語意(例如大小寫、數字字串、陣列欄位之包含)由各ORM後端決定；另w-serv-orm之procOrm對字串型主鍵之id條件，會把有限數字(含$in之元素)轉為字串後才交後端，授權函數收到的仍是數字，故授權函數依id判斷時請以String()正規化後再比較。find檢核依方法名精確比對'select'與'delAll'(大小寫、空白皆視為不同名)，methodsExec若列入文件所列以外之方法名(例如w-orm-*另有之帶條件方法)，其input不經檢核，須由authorizeExec或自訂之operOrm把關，建議只列文件所列之方法。insert、save、del、mix之input不檢核形狀；select之find規則同delAll之條件：省略參數或傳{}(伺服端收到之find為undefined或{})回傳全部數據，非條件物件或白名單外運算子整批reject。經資料通道呼叫之delAll與後端(w-orm-*、w-serv-orm)語意一致，不另加通道專屬限制，以免用法歧異造成誤解：不給條件(前端省略參數或傳{}，即伺服端收到之find為undefined或{}；前端顯式傳入undefined經JSON成為null而被拒絕，見下述)與select同規則放行，其語意為刪除全部數據，不另行確認；delAll為破壞性操作，須審慎使用、非必要不用(非必要請勿將'delAll'列入methodsExec)，列入時請於authorizeExec限制可呼叫者；條件須符合w-orm系列白名單，傳非條件物件或白名單外運算子由ORM整批reject(本通道另以上述白名單限縮為等值純量與單鍵$in，未通過者以'invalid find[原因碼]'拒絕)。第1個參數之後之參數(例如order、limit)丟棄，不交給authorizeExec與operOrm。通訊內容經JSON序列化，值為undefined之物件鍵會消失(例如{ ownerId: undefined }伺服端只見{}，select會回全表、delAll會全刪)，顯式傳入undefined之find會成為null而被拒絕，前端勿傳undefined之條件值。另前端所送之參數(__sysInputArgs__)須為陣列(對所有函數)，否則回應{state:'error',msg:'invalid input'}。
 * 11. 系統函數([sys:getFuncList]、[sys:getTableTags]、[sys:polling])依作用分類：只回公開資訊者(函數名稱清單[sys:getFuncList])可公開；會回資料或改變狀態者須身分——[sys:getTableTags]回同步表名與時間戳，[sys:polling]會建立在線身分並取走該clientId佇列內之全部廣播(含同步表時間戳廣播與部署方broadcast之內容)。故以opt.sysFuncsPublic列出無須身分即可呼叫者(預設三者皆公開，相容既有行為：已發布之前端元件輪詢不帶token，預設收緊會使其即時同步失效、未登入頁不可用；框架預設多為放行，使用方須自行設定。使用端將前端改用帶token之元件(輪詢帶__sysToken__)後，建議設為只公開['[sys:getFuncList]']，使無身分者取不到同步表時間戳與廣播)：列於其中者，getUserIdByToken得空字串亦放行；未列者須得非空字串userId，否則回應{state:'error',msg:'permission denied'}(固定鍵，不回顯token)，不執行並發出error事件{ msg: 'permission denied', func }；getUserIdByToken拋錯或reject一律拒絕(含列於sysFuncsPublic者，同其他函數，拒絕值原樣成為回應)；協定鍵缺漏(無__sysToken__、__sysInputArgs__)或參數非陣列者於反查之前即拒絕。sysFuncsPublic只放寬系統函數之空userId，表操作與kpFunExt之空userId語意不變(交authorizeExec或函數自行把關)。採嚴格設定(未列[sys:polling])時，getUserIdByToken固定回空字串或沿用預設之部署(例如w-web-sso，其未登入須能進登入頁)須維持預設或顯式列出三者['[sys:getFuncList]','[sys:getTableTags]','[sys:polling]']，否則前端因輪詢被拒絕而永不綁定$fapi，伺服端見到error事件；嚴格設定下未帶token之已發布前端元件亦被拒絕(空身分)。輪詢由w-serv-broadcast處理(輸入為{ clientId, __sysToken__ }，非資料通道之協定)，本套件以其1.1.11起之opt.verifyPolling注入身分關卡，資料通道對運作中之輪詢只略過(不回應)：關卡以getUserIdByToken(__sysToken__)反查(前端opt.getToken之值，每輪重新取得)，得空字串者須[sys:polling]列於sysFuncsPublic方放行；帶__sysToken__鍵者(含空字串，非字串以cstr轉換，同其他函數)每輪恰反查1次，反查拋錯或reject一律拒絕(含公開者)；未帶該鍵者(已發布之舊前端元件，輪詢輸入恰為{ clientId })未出示token，以空身分處理而不反查：公開(預設)時放行，嚴格設定時拒絕('empty userId')；拒絕時前端只見固定訊息'[sys:polling] permission denied'，不建立或刷新在線身分與佇列、不取走廣播，原因經w-serv-broadcast之error事件供稽核——{ msg: '[sys:polling] permission denied', err: 原因字串('empty userId'、'clientId belongs to another userId')}，反查拋錯或reject時為{ msg: '[sys:polling] verifyPolling error', err: 原拒絕值 }，每被拒絕之輪詢各發一則。clientId須歸屬該身分：首次放行輪詢時綁定clientId與userId(公開時匿名者為空字串)，其後以不同userId輪詢同一clientId即拒(clientId由前端自訂，不綁定則知道他人clientId者可取走其廣播)；歸屬之保證為綁定存活期間內userId一致、先到先綁，並非證明初次輪詢者原本擁有該clientId(需要連線所有權時須由伺服端產生並綁定已驗證身分之連線識別)；綁定之生命週期同在線身分——該clientId逾時離線(w-serv-broadcast在線逾時固定10秒，期間無被放行之輪詢，發出clientLeave)時解除，clearBroadcast時全部解除；被拒絕之輪詢不刷新在線身分，故前端身分改變(例如登出再以他人登入而clientId未變)者，輪詢被拒絕至舊綁定逾時(約10秒)為止，重建前端(新clientId)則無此延遲。clearBroadcast後輪詢維持由資料通道回應invalid token(第9點)。輪詢每輪多一次getUserIdByToken(連同前端getToken)，驗證成本約為通訊層之兩倍，快取與撤銷延遲之取捨由使用方自行決定，本套件不快取。
 * 12. 診斷輸出：本套件自身之診斷輸出皆經wsemi之getDiag(本套件之宣告見src/genDiag.mjs，規則見wsemi之R-DIAG-01)，預設只輸出固定標籤與不含資料值、id、token及錯誤原文之摘要；伺服端目前僅一處(instWConverServer非有效物件而改建evem時，固定文字)，前端見WServWebdataClient。opt.logDetail還原完整細節(憑證與token仍遮罩為'***'，保證範圍與限制見README〈Diagnostic output〉及WServWebdataClient之opt.logDetail)，opt.funLog取代console並收完整細節(拷貝，不執行getter，不沿用使用端原型)，供使用端遮罩或轉送；診斷選項先於其餘設定檢查，型別錯誤拋invalid opt.logDetail／invalid opt.funLog。對外之錯誤值亦遮罩：回給遠端之error訊息(state為error之msg，來自表操作與kpFunExt之後端函數、授權函數、getUserIdByToken之拒絕值)與error事件之錯誤引數，凡含憑證樣式(網址帳密、password、token、Authorization、Bearer等鍵值)或伺服端收到之token(近期128個與進行中請求者)者以'***'取代，不含者原樣(身分不變)，本套件自身以固定詞彙組成之拒絕訊息(permission denied、invalid find[…]、invalid token等)不經遮罩；後端連線帳密(如資料庫密碼)之遮罩屬ORM層之責，此處僅為再過一層(不認識之裸字串密碼不在保證內)。僅涵蓋本套件自身之輸出，不含w-serv-broadcast與w-sync-webdata等下層(例如回傳之事件物件無error監聽者時，其以console.error輸出error事件之內容；wsemi於error監聽器自身拋錯時亦會console.error輸出該拋出值)、事件之data引數(呼叫端輸入，如permission denied事件之func)與使用端函數之輸出；欲避免下層輸出事件內容者請對回傳之事件物件掛error監聽，且監聽器本身不可拋錯。
 * 13. 函數之判定：函數類之設定(instWConverServer之on與off、kpOrm各表之on與removeListener、off、opt.genTag、getUserIdByToken、operOrm、authorizeExec、kpFunExt之各值、onTrace)須為可讀且非async generator函數之函數(以typeof判定為函數，含函數之Proxy與帶偽標籤之函數)。讀取即拋錯者(例如已撤銷之Proxy)與async generator函數(async function*，呼叫它只回傳產生器物件而不執行函數本體)視同非函數：必填或有給者拋該鍵之設定錯誤，onTrace不轉交，kpOrm各表之removeListener不可用時改用off。
 *
 * @class
 * @param {Object} instWConverServer 輸入通訊服務實體物件，須為具emit、on、off函數之eventemitter3事件物件(例如WConverhpServer或wsemi之evem所建立者)，有給物件而缺emit、on或off函數時拋錯；未給或非有效物件時改用wsemi之evem建立之事件物件(不連線)
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.useDbOrm=false] 輸入是否使用資料庫ORM技術，給予true代表開啟資料通道(前端可直接呼叫由tableNamesExec與methodsExec組成之表操作，例如'tabA.select')與自動同步資料庫至前端功能，此時operOrm、tableNamesExec、authorizeExec為必填，未給或無效時拋錯。未指定(非布林值)卻給了operOrm、tableNamesExec、methodsExec、authorizeExec、kpOrm或tableNamesSync時拋錯，預設false
 * @param {Object} [opt.kpOrm=null] 輸入各資料表的操作物件，用以提供由tableNamesSync指定資料表的change事件，使能監聽與觸發資料變更事件，key為表名而值為該表的操作器實體，操作器實體可使用例如WOrmMongodb等建立。useDbOrm為true時必填且須為物件，否則拋錯；為空物件時不同步，預設null
 * @param {Function} [opt.operOrm=null] 輸入各資料表的操作通用接口函數，用以提供操作由tableNamesExec指定資料表的例如'select'、'insert'、'save'、'del'函數。加上由kpFunExt提供的函數，就為全部可由前端執行的函數。前端呼叫表操作時須先通過authorizeExec授權才會呼叫operOrm，operOrm不負責授權。useDbOrm為true時必填，預設null
 * @param {Array} [opt.tableNamesExec=null] 輸入指定能被操作的表名陣列，各元素須為非空字串。useDbOrm為true時必填(可為空陣列)，預設null
 * @param {Array} [opt.tableNamesSync=null] 輸入指定能被同步的表名陣列，各元素須為非空字串，各表須在kpOrm中且可監聽change事件，並須有表操作select(見上方第4點)，未給時不同步，預設null
 * @param {Array} [opt.methodsExec=['select','insert','save','del']] 輸入指定綁定操作器的方式陣列，各元素須為非空字串，可選'select'、'insert'、'save'、'del'、'delAll'('delAll'為破壞性操作，不給條件即刪除全部，須審慎使用、非必要不列入，規則見上方第10點)。未給或null時取預設['select', 'insert', 'save', 'del']；useDbOrm為true時若有給須為陣列，否則拋錯
 * @param {Function} [opt.authorizeExec=null] 輸入資料表操作之授權函數(身分驗證責任：授權表操作，採預設拒絕)，useDbOrm為true時必填，未給或非函數時拋錯。前端呼叫表操作時，會於呼叫operOrm之前傳入物件{ userId, tableName, methodName, input }(select、delAll之input為經白名單檢核之全新凍結複本，未給時為undefined，規則見上方第10點；其餘方法之input為前端原樣所送)，可使用sync或async函數，回傳值須嚴格等於true才放行。userId為getUserIdByToken所得，取不到時為空字串，宜拒絕；methodName為methodsExec所列之方法，宜以白名單判斷，其中'mix'之input可含多筆操作須自行解析，規則詳見上方說明，預設null
 * @param {Function} [opt.getUserIdByToken=async()=>''] 輸入取得使用者ID的回調函數，傳入參數為前端提供之token字串(opt.getToken之值)，可使用sync或async函數，回傳非字串時視為空字串，拋錯或reject時拒絕該次呼叫(含輪詢)，規則詳見上方說明。身分驗證責任：此即驗證身分之步驟，須完整驗證(token有效、本系統使用者存在且啟用、部署方授權)，不可只解碼或只查id，與通訊層(例如w-conver-hapi之verifyConn)所驗證者同等完整；預設async()=>''(無身分)，使用預設或固定回空字串者，系統函數僅sysFuncsPublic所列者可匿名呼叫(預設三者皆列，見第11點)；有給但非函數時拋錯，預設async()=>''
 * @param {Array} [opt.sysFuncsPublic=['[sys:getFuncList]','[sys:polling]','[sys:getTableTags]']] 輸入無須身分即可呼叫之系統函數名陣列，元素須為'[sys:getFuncList]'、'[sys:getTableTags]'、'[sys:polling]'之一，列於其中者getUserIdByToken得空字串亦放行，未列者須得非空字串，否則回應permission denied(輪詢見第11點)。預設三者皆公開(相容既有行為，使用方須自行設定)；建議使用端於前端改用帶token之元件後設為只公開['[sys:getFuncList]']使無身分者取不到時間戳與廣播，空陣列則全部須身分。getUserIdByToken固定回空字串或沿用預設之部署(例如w-web-sso)於嚴格設定下須列出前端未登入時要呼叫者(通常為三者)。與useDbOrm無關；有給但非陣列或元素非上述三者之一時拋錯，建構後修改原陣列不生效，預設['[sys:getFuncList]','[sys:polling]','[sys:getTableTags]']
 * @param {Object} [opt.kpFunExt=null] 輸入額外擴充執行函數物件，須為純物件，key為函數名而值為函數(值非函數時拋錯)，函數第1參數為userId(取不到時為空字串)，之後為前端給予之參數。kpFunExt之函數不經authorizeExec須各自把關，含函數層級之角色或成員檢查(不可只靠通訊層之授權設定)，命名限制詳見上方說明，預設null
 * @param {String} [opt.fpTableTags='./tableTags.json'] 輸入儲存各資料表時間戳檔案路徑串，有給但非非空字串時拋錯，預設'./tableTags.json'
 * @param {Function} [opt.genTag=()=>'{random string}'] 輸入產生不重複識別碼函數，須回傳非空字串(回傳其他值時拋錯)，有給但非函數時拋錯，預設()=>'{random string}'
 * @param {Boolean} [opt.logDetail=false] 輸入診斷輸出是否還原為完整細節(含資料值與錯誤原文，供除錯)，有給但非布林時拋錯，預設false。憑證與token無論如何皆遮罩為'***'，規則見上方第12點
 * @param {Function} [opt.funLog=null] 輸入診斷輸出函數(label, safe, detail)，有給但非函數時拋錯，預設null。給予時診斷輸出只交給它而不寫console：label為固定標籤，safe為不含資料值之摘要，detail為完整細節(token已遮罩；無細節者不傳)，供使用端遮罩或轉送；其拋錯與回傳promise之reject皆被吞下，不影響本套件流程。規則見上方第12點
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，預設null(未給或非函數時忽略，行為、時序與效能同未提供)，供測試與診斷以事件(而非等待毫秒)同步。本套件自身無計時器，本選項原樣轉交所包之w-serv-broadcast伺服端之opt.onTrace(1.1.14起)，事件不增不減、欄位與時機以其JSDoc為準；回調同步呼叫、不帶接收者，e為凍結之事件物件{ type, ... }(欄位皆為原始值)，其拋錯與回傳之rejection皆忽略，不影響廣播與在線偵測。type有：alive(在線偵測之事件，evType為'enter'或'leave'〔key為clientId，now為該事件後之在線數，早於clientEnter或clientLeave之排定〕、'tick'〔每50毫秒偵測一次，size為偵測前之佇列數〕、'stop'〔佇列已空而停止偵測〕)、prune(修剪佇列之計時器每1秒觸發，queues為修剪後之佇列數，removed為本次移除數)、emit(w-serv-broadcast之事件已排定於1ms後派發，name為事件名，如clientEnter、clientLeave、clientChange、error，final為是否為停止時之補發)、deliver(事件已派發而監聽器皆已呼叫完，name為事件名，final同上，ok為監聽器是否皆未拋錯)、report(改以error事件或console.error通報，src為'listener'或'error'，via為'event'或'console')、stop(clearBroadcast首次呼叫完成，final為已排定補發clientLeave之客戶端數)。經資料通道之execute所發出之error事件(拒絕表操作、系統函數等)為同步派發而不經上列emit與deliver；輪詢被拒絕(verifyPolling)之error事件則經emit與deliver。停止後除停止當下已在進行之那次派發與補發事件之deliver、report外不再通知。w-sync-webdata之opt.onTrace不轉交
 * @returns {Object} 回傳事件物件，可監聽error事件，可使用函數clearBroadcast、clearSync停止服務(見上方第9點)
 * @example
 *
 * // import fs from 'fs'
 * import _ from 'lodash-es'
 * import WConverhpServer from 'w-conver-hapi/src/WConverhpServer.mjs'
 * // import WOrm from 'w-orm-mongodb/src/WOrmMongodb.mjs' //自行選擇引用ORM
 * import WOrm from 'w-orm-lowdb/src/WOrmLowdb.mjs' //自行選擇引用ORM
 * import WServWebdataServer from './src/WServWebdataServer.mjs'
 *
 * let ms = []
 *
 * //預先刪除w-orm-lowdb資料庫
 * try {
 *     fs.unlinkSync('./db.json')
 * }
 * catch (err) {}
 *
 * //optWOrm
 * let optWOrm = {
 *     // url: 'mongodb://username:password@127.0.0.1:27017',
 *     // db: 'servdata',
 *     url: './db.json',
 *     db: 'servdata',
 *     cl: '',
 * }
 *
 * //tableNamesExec, tableNamesSync
 * let tableNamesExec = ['tabA', 'tabB']
 * let tableNamesSync = ['tabA']
 *
 * //kpOrm
 * let kpOrm = {}
 * for (let k in tableNamesExec) {
 *     let v = tableNamesExec[k]
 *     let opt = { ...optWOrm, cl: v }
 *     let wo = new WOrm(opt)
 *     kpOrm[v] = wo
 * }
 * // console.log('kpOrm', kpOrm)
 *
 * //saveData
 * let saveData = async(cl, r) => {
 *
 *     //w
 *     let w = kpOrm[cl] //一定要由kpOrm操作, 否則傳kpOrm進去WServWebdataServer會無法收到change事件
 *     console.log('saveData cl', cl, r)
 *     ms.push({ 'saveData before': { cl, data: JSON.stringify(r) } })
 *
 *     //save
 *     await w.save(r, { autoInsert: true })
 *         .then(function(msg) {
 *             console.log('save then', cl, msg)
 *             ms.push({ 'saveData after': { cl, data: JSON.stringify(msg) } })
 *         })
 *         .catch(function(err) {
 *             console.log('save catch', cl, err)
 *         })
 *
 * }
 *
 * let r
 *
 * r = [
 *     {
 *         id: 'id-tabA-peter',
 *         name: 'peter',
 *         value: 123,
 *     },
 *     {
 *         id: 'id-tabA-rosemary',
 *         name: 'rosemary',
 *         value: 123.456,
 *     },
 *     {
 *         id: 'id-tabA-kettle',
 *         name: 'kettle',
 *         value: 456,
 *     },
 * ]
 *
 * await saveData('tabA', r)
 * console.log('saveData tabA')
 *
 * r = [
 *     {
 *         id: 'id-tabB-peter',
 *         name: 'peter',
 *         value: 123,
 *     },
 *     {
 *         id: 'id-tabB-rosemary',
 *         name: 'rosemary',
 *         value: 123.456,
 *     },
 * ]
 *
 * await saveData('tabB', r)
 * console.log('saveData tabB')
 *
 * let n = 0
 * let t = setInterval(async () => {
 *     n++
 *     console.log('update tabA', n)
 *     r = {
 *         id: 'id-tabA-peter',
 *         name: 'peter',
 *         value: `peter-n[${n}]`,
 *     }
 *     ms.push({ 'timer update tabA before': n, r })
 *     await saveData('tabA', r)
 *     ms.push({ 'timer update tabA after': n, r })
 *     if (n >= 5) {
 *         clearInterval(t)
 *     }
 * }, 2000)
 *
 * let instWConverServer = new WConverhpServer({
 *     port: 9000,
 * })
 *
 * let procCommon = async (userId, tableName, methodName, input) => {
 *     // console.log('procCommon call', tableName, methodName, input)
 *     let r = await kpOrm[tableName][methodName](input)
 *     // console.log('procCommon result', r)
 *     return r
 * }
 *
 * instWConverServer = new WServWebdataServer(instWConverServer, {
 *     getUserIdByToken: async (token) => { //可使用async或sync函數
 *         return 'id-for-admin'
 *     },
 *     useDbOrm: true, //開啟資料通道, 此時operOrm、tableNamesExec、authorizeExec為必填
 *     kpOrm,
 *     operOrm: procCommon, //procCommon的輸入為: userId, tableName, methodName, input
 *     tableNamesExec,
 *     tableNamesSync,
 *     authorizeExec: async ({ userId, tableName, methodName, input }) => { //可使用async或sync函數, 預設拒絕, 回傳嚴格等於true才放行
 *         if (userId !== 'id-for-admin') {
 *             return false //取不到使用者(空字串)或非允許之使用者一律拒絕
 *         }
 *         return methodName === 'select' //此範例只開放前端讀取, 寫入一律拒絕
 *     },
 *     kpFunExt: { //接收參數第1個為userId, 之後才是前端給予參數
 *         uploadFile: async (userId, { name, u8a }) => {
 *             console.log('uploadFile', userId, name, _.size(u8a))
 *             ms.push({ 'uploadFile before': { name, size: _.size(u8a) } })
 *             // fs.writeFileSync(name, Buffer.from(u8a))
 *             ms.push({ 'uploadFile after': { name, size: _.size(u8a) } })
 *             console.log('uploadFile writeFileSync finish')
 *             return { name, size: _.size(u8a) }
 *         },
 *         add: (userId, input) => {
 *             console.log('add', input)
 *             let r = input.pa + input.pb
 *             ms.push({ 'kpFunExt add': { input: JSON.stringify(input), output: JSON.stringify(r) } })
 *             return r
 *         },
 *         //...
 *     },
 *     // fpTableTags: 'tableTags-serv-webdata.json',
 * })
 *
 * //error
 * instWConverServer.on('error', (err) => {
 *     console.log('error', err)
 * })
 *
 * //sync會通過broadcast給前端還需要時間處理, 故不能於滿足條件就stop
 * setTimeout(() => {
 *     instWConverServer.clearBroadcast()
 *     instWConverServer.clearSync()
 *     instWConverServer.stop()
 *     console.log('ms', ms)
 * }, 14000)
 * // => ms [
 * //   {
 * //     'saveData before': {
 * //       cl: 'tabA',
 * //       data: '[{"id":"id-tabA-peter","name":"peter","value":123},{"id":"id-tabA-rosemary","name":"rosemary","value":123.456},{"id":"id-tabA-kettle","name":"kettle","value":456}]'
 * //     }
 * //   },
 * //   {
 * //     'saveData after': {
 * //       cl: 'tabA',
 * //       data: '[{"n":1,"nInserted":1,"nModified":0,"ok":1},{"n":1,"nInserted":1,"nModified":0,"ok":1},{"n":1,"nInserted":1,"nModified":0,"ok":1}]'
 * //     }
 * //   },
 * //   {
 * //     'saveData before': {
 * //       cl: 'tabB',
 * //       data: '[{"id":"id-tabB-peter","name":"peter","value":123},{"id":"id-tabB-rosemary","name":"rosemary","value":123.456}]'
 * //     }
 * //   },
 * //   {
 * //     'saveData after': {
 * //       cl: 'tabB',
 * //       data: '[{"n":1,"nInserted":1,"nModified":0,"ok":1},{"n":1,"nInserted":1,"nModified":0,"ok":1}]'
 * //     }
 * //   },
 * //   {
 * //     'timer update tabA before': 1,
 * //     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[1]' }
 * //   },
 * //   {
 * //     'saveData before': {
 * //       cl: 'tabA',
 * //       data: '{"id":"id-tabA-peter","name":"peter","value":"peter-n[1]"}'
 * //     }
 * //   },
 * //   {
 * //     'saveData after': { cl: 'tabA', data: '[{"n":1,"nInserted":0,"nModified":1,"ok":1}]' }
 * //   },
 * //   {
 * //     'timer update tabA after': 1,
 * //     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[1]' }
 * //   },
 * //   {
 * //     'timer update tabA before': 2,
 * //     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[2]' }
 * //   },
 * //   {
 * //     'saveData before': {
 * //       cl: 'tabA',
 * //       data: '{"id":"id-tabA-peter","name":"peter","value":"peter-n[2]"}'
 * //     }
 * //   },
 * //   {
 * //     'saveData after': { cl: 'tabA', data: '[{"n":1,"nInserted":0,"nModified":1,"ok":1}]' }
 * //   },
 * //   {
 * //     'timer update tabA after': 2,
 * //     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[2]' }
 * //   },
 * //   {
 * //     'timer update tabA before': 3,
 * //     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[3]' }
 * //   },
 * //   {
 * //     'saveData before': {
 * //       cl: 'tabA',
 * //       data: '{"id":"id-tabA-peter","name":"peter","value":"peter-n[3]"}'
 * //     }
 * //   },
 * //   {
 * //     'saveData after': { cl: 'tabA', data: '[{"n":1,"nInserted":0,"nModified":1,"ok":1}]' }
 * //   },
 * //   {
 * //     'timer update tabA after': 3,
 * //     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[3]' }
 * //   },
 * //   {
 * //     'timer update tabA before': 4,
 * //     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[4]' }
 * //   },
 * //   {
 * //     'saveData before': {
 * //       cl: 'tabA',
 * //       data: '{"id":"id-tabA-peter","name":"peter","value":"peter-n[4]"}'
 * //     }
 * //   },
 * //   {
 * //     'saveData after': { cl: 'tabA', data: '[{"n":1,"nInserted":0,"nModified":1,"ok":1}]' }
 * //   },
 * //   {
 * //     'timer update tabA after': 4,
 * //     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[4]' }
 * //   },
 * //   {
 * //     'timer update tabA before': 5,
 * //     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[5]' }
 * //   },
 * //   {
 * //     'saveData before': {
 * //       cl: 'tabA',
 * //       data: '{"id":"id-tabA-peter","name":"peter","value":"peter-n[5]"}'
 * //     }
 * //   },
 * //   {
 * //     'saveData after': { cl: 'tabA', data: '[{"n":1,"nInserted":0,"nModified":1,"ok":1}]' }
 * //   },
 * //   {
 * //     'timer update tabA after': 5,
 * //     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[5]' }
 * //   }
 * // ]
 *
 */
function WServWebdataServer(instWConverServer, opt = {}) {

    //book, 伺服端收到之token的紀錄(近期至多128個與進行中請求之token), 供回給遠端之錯誤訊息與診斷輸出遮罩, 由WServWebdataServerExec於收到請求時記錄
    let book = genTokenBook()

    //diag, 診斷輸出(本函數內僅此一處, 固定文字, 不含資料值): logDetail、funLog先於其他檢查解析(有給卻無效者拋錯), 使下方提示依之輸出, 提示之時機與舊版相同(先於其餘檢查)
    let diag = genDiag(checkOptLog(opt), book)

    //check
    if (!iseobj(instWConverServer)) {
        diag('instWConverServer is not an effective object, and set instWConverServer to an EventEmitter')
        instWConverServer = evem()
    }
    //check, 須具emit、on、off(off供w-serv-broadcast之clearBroadcast移除監聽, 停止與建構失敗之catch皆會呼叫); w-serv-broadcast伺服端亦於建構時檢查同三者, 但本套件先建構之WSyncWebdataServer已擴充傳入之物件, 故前移至此
    if (!haskey(instWConverServer, 'emit') || !isFunUsable(instWConverServer.on) || !isFunUsable(instWConverServer.off)) {
        throw new Error(`instWConverServer is not an EventEmitter`)
    }

    //parseOpt, 解析與檢查全部設定, 設定錯誤於此拋出: 此時尚未擴充傳入之事件物件、未註冊任何監聽、未寫檔、未呼叫使用端之genTag
    let { fpTableTags, genTag, useDbOrm, kpOrm, tableNamesSync, optExec } = parseOpt(opt)

    //擴充同步資料功能
    instWConverServer = new WSyncWebdataServer(instWConverServer, {
        fpTableTags,
        genTag, //供updateTableTag使用
    })

    //gate, 輪詢([sys:polling])之身分關卡, 以w-serv-broadcast 1.1.11起之opt.verifyPolling注入(見genPollingGate); 輪詢由廣播處理而不經資料通道之execFun, 故身分關卡經鉤子而非execFun
    let gate = genPollingGate({
        getUserIdByToken: optExec.getUserIdByToken,
        isPublic: optExec.sysFuncsPublic.includes('[sys:polling]'),
        diag,
        book,
    })

    //擴充廣播功能, execute監聽器之註冊順序須為廣播先於資料通道(資料通道之execFun對廣播運作中之輪詢只略過, 順序不影響結果, 但廣播已停止時才由資料通道回應)
    //onTrace, 觀察回調(選用), 原樣轉交w-serv-broadcast伺服端(本套件自身無計時器), 非可用之函數(見isFunUsable)時不轉交
    let onTrace = get(opt, 'onTrace', null)
    instWConverServer = new WServBroadcastServer(instWConverServer, {
        verifyPolling: gate.verifyPolling,
        onTrace: isFunUsable(onTrace) ? onTrace : null,
    })

    //clearBroadcast, 包裝廣播之同名函數: 先解除clientId之綁定並移除本套件掛於事件物件之clientLeave監聽, 再呼叫廣播之clearBroadcast; 停止後輪詢改由資料通道回應invalid token(rulebook L16)
    //clientLeave(該clientId逾時離線)時解除其綁定, 使綁定之生命週期同在線身分; 先於使用端之監聽註冊(本函數於建構中, 使用端尚未能掛), 使用端監聽拋錯不影響本監聽
    let hsGate = []
    let clearBroadcastCore = instWConverServer.clearBroadcast
    instWConverServer.clearBroadcast = () => {
        gate.stop()
        removeListeners(hsGate)
        hsGate = []
        clearBroadcastCore()
    }
    let onClientLeave = (clientId) => {
        gate.release(clientId)
    }

    //kpFunSys, 提供同步資料[sys:getTableTags]函數, 與使用端之kpFunExt分開傳入, 使kpFunExt之命名檢查不涉及系統函數
    let kpFunSys = {
        '[sys:getTableTags]': () => {
            let nowTableTags = instWConverServer.getTableTags()
            // console.log('nowTableTags', nowTableTags)
            return {
                mode: 'syncKpTable',
                data: pickTables(tableNamesSync, nowTableTags),
            }
        },
    }

    //設定錯誤已於parseOpt拋出, 此處只剩執行期異常(例如使用端genTag拋錯、kpOrm之on拋錯), 拋錯前先釋放已建構之元件: 停止廣播之計時器(否則呼叫端攔下錯誤後程序仍被計時器撐住而無法結束), 釋放同步元件(殘留之實體不再更新時間戳或寫檔; 已掛於kpOrm之監聽由Sync回滾或經其包裝之clearSync移除)
    try {

        //clientLeave監聽, 於try內註冊: 註冊拋錯時(例如事件物件之on拋錯)亦經catch停止已建構之廣播(其execute監聽與計時器)
        instWConverServer.on('clientLeave', onClientLeave)
        hsGate.push({ ev: instWConverServer, name: 'clientLeave', h: onClientLeave })

        //WServWebdataServerExec, 以parseOpt之結果建構, 不再重讀原始opt
        instWConverServer = new WServWebdataServerExec(
            instWConverServer,
            {
                ...optExec,
                kpFunSys,
                diag,
                book,
                isSysPollingActive: () => {
                    return !gate.isStopped()
                },
            },
        )

        //useDbOrm
        if (useDbOrm) {

            //WServWebdataServerSync
            instWConverServer = new WServWebdataServerSync(
                instWConverServer,
                tableNamesSync,
                kpOrm,
                {
                    genTag, //供初始化tableTagsSrv用
                },
            )

        }

    }
    catch (err) {
        instWConverServer.clearBroadcast()
        instWConverServer.clearSync()
        throw diag.err(err) //來源混合: 使用端函數(genTag、kpOrm之on等)所拋之外來值與本套件之固定詞彙錯誤; 建構期token簿為空, 僅套通用憑證樣式(網址帳密、password=等), 固定詞彙不含此類樣式而原樣(身分不變)
    }

    return instWConverServer
}


export default WServWebdataServer
