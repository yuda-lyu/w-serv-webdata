import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import map from 'lodash-es/map.js'
import uniq from 'lodash-es/uniq.js'
import keys from 'lodash-es/keys.js'
import isobj from 'wsemi/src/isobj.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isErr from 'wsemi/src/isErr.mjs'
import isCallbackFun from 'wsemi/src/isCallbackFun.mjs'
import haskey from 'wsemi/src/haskey.mjs'
import arrPull from 'wsemi/src/arrPull.mjs'
import pm2resolve from 'wsemi/src/pm2resolve.mjs'
import evEmit from 'wsemi/src/evEmit.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import { getFuncPath, isBindableFuncPath, findFuncPathConflict } from './funcPath.mjs'
import checkFind from './checkFind.mjs'
import { readRequired, readList, readNames, readTableNamesExec } from './readOpt.mjs'
import checkEmitter from './checkEmitter.mjs'
import callCheck from './callCheck.mjs'
import parseToken from './parseToken.mjs'
import parseUserId from './parseUserId.mjs'
import { genDiag, genOwnMask } from './genDiag.mjs'
import genTokenBook from './genTokenBook.mjs'


//ownMsgs, 本套件自身以固定詞彙組成之拒絕訊息(由產生處經ownMsg登錄; 詞彙為封閉集合): 回給遠端時不經遮罩(固定字串經遮罩挖空會讓缺口反推短token), 其餘拒絕值(後端函數、授權函數、使用端回調所給者)皆為外來值
const ownMsgs = new Set()
let ownMsg = (s) => {
    ownMsgs.add(s)
    return s
}


//OPT_KEYS, 直接建構WServWebdataServerExec時之選項, 建構時依序各讀取一次; 其中tableNames、methods對應對外參數名tableNamesExec、methodsExec
const OPT_KEYS = ['getUserIdByToken', 'useDbOrm', 'operOrm', 'tableNames', 'methods', 'authorizeExec', 'kpFunExt', 'sysFuncsPublic', 'checkTimeoutMs', 'kpFunSys', 'isSysPollingActive', 'diag', 'book', 'recvPlanTables']


//MAX_ARGS, 每次呼叫之參數個數上限(__sysInputArgs__之元素數), 與checkFind之$in元素總數上限同值
const MAX_ARGS = 1000


//methodsFind, 第1參數為find(查詢條件)之表操作方法, 其input來自不可信之前端, 須先經checkFind白名單檢核
let methodsFind = ['select', 'delAll']


//sysFuncs, 系統函數全集, 名稱保留給本套件與w-serv-broadcast([sys:polling]), kpFunExt不得使用[sys:前綴; sysFuncsPublic之元素須為其一
let sysFuncs = ['[sys:getFuncList]', '[sys:getTableTags]', '[sys:polling]']


//sysFuncsDesc, 設定檢查訊息所列之系統函數全集
let sysFuncsDesc = map(sysFuncs, (v) => `'${v}'`).join(', ')


//StageError, authorizeExec(含逾時)與operOrm所拋Error之內部標記(不匯出), 只含階段名與原錯誤: 兩者為伺服器自己之檢查與資料庫操作, 其Error不回給遠端, 由execFunCore依階段回固定訊息並發error事件
//以拒絕值攜帶而不用共用變數, 使並發之呼叫各得自己之錯誤
class StageError {
    constructor(stage, err) {
        this.stage = stage
        this.err = err
    }
}


//isStageError, 讀取原型即拋錯者(例如後端函數以已撤銷之Proxy拒絕)視為否
let isStageError = (v) => {
    try {
        return v instanceof StageError
    }
    catch (err) {
        return false
    }
}


//toStage, 只包裝Error; 其餘拒絕值為使用端刻意給前端之值(例如語系鍵), 原樣
let toStage = (stage, err) => {
    return isErr(err) ? new StageError(stage, err) : err
}


//kpStageMsg, 各階段之Error對遠端之固定訊息
let kpStageMsg = {
    authorizeExec: 'permission denied',
    operOrm: 'can not execute function',
}


//buildFuncs
function buildFuncs(tableNames, methods, operOrm, authorizeExec, checkTimeoutMs) {
    let funcs = {}

    //存取[ORM]資料表函數
    each(tableNames, (tableName) => { //通過ds取得資料表清單
        each(methods, (methodName) => {

            //pathName, 各資料表之各ORM方法
            let pathName = `${tableName}.${methodName}`

            //bind
            funcs[pathName] = async function(userId, input) { //第1參數需為userId; 其後僅收前端第1個參數, 之後之多餘參數(如order)丟棄, 不交給授權函數與operOrm

                //checkFind, 前端所送之find須在白名單內, 先於授權函數(使其只見白名單內之形狀)與operOrm; 不合者不呼叫兩者, 拒絕值須為字串且不含前端所送之值; 通過者改用全新凍結之複本, 授權所見即交給ORM者
                if (methodsFind.includes(methodName)) {
                    let rc = checkFind(input)
                    if (!rc.ok) {
                        return Promise.reject(ownMsg(`invalid find[${rc.reason}]`))
                    }
                    input = rc.find
                }

                //authorizeExec, 預設拒絕, 回傳嚴格等於true才放行, 拒絕時不呼叫operOrm; 限時, 逾時一律拒絕(其後才得到之true不執行operOrm)
                //授權函數reject非Error之值者原樣轉出, 經execFun之pm2resolve成為回應之msg; 拋出Error(含逾時)者包成StageError
                let b = false
                try {
                    b = await callCheck('authorizeExec', authorizeExec, checkTimeoutMs, [{ userId, tableName, methodName, input }])
                }
                catch (err) {
                    return Promise.reject(toStage('authorizeExec', err))
                }
                if (b !== true) {
                    return Promise.reject(ownMsg('permission denied')) //須reject字串, 若用Error物件, 序列化後前端收到的是'Error: permission denied'
                }

                //呼叫ORM的泛用接口procCommon, 為執行工作而非檢查, 不設時限; 拒絕值之處理同上
                try {
                    return await operOrm(userId, tableName, methodName, input)
                }
                catch (err) {
                    return Promise.reject(toStage('operOrm', err))
                }
            }

        })
    })

    return funcs
}


//readFuncs, 讀取kpFunExt之各函數: 走訪自有可列舉之字串鍵, 每鍵只讀一次, 存入無原型之快照供其後使用(檢查之值即使用之值); 讀取拋錯或非函數者拋錯, 不帶原錯誤文字
//why: 不用lodash之each, 其以length鍵判定類陣列而改以索引走訪(含數字之length鍵者, 其餘鍵全被略過而靜默遺失), 且不攔讀取之拋錯
let readFuncs = (kp) => {
    let ks = null
    try {
        ks = Object.keys(kp)
    }
    catch (err) {}
    if (ks === null) {
        throw new Error('invalid opt.kpFunExt: must be a plain object')
    }
    let r = Object.create(null)
    for (let k of ks) {
        let v = null
        try {
            v = kp[k]
        }
        catch (err) {}
        if (!isCallbackFun(v)) {
            throw new Error(`invalid opt.kpFunExt[${k}]: must be a function`)
        }
        r[k] = v
    }
    return r
}


/**
 * 檢查全部函數名(表操作與kpFunExt), 不合者拋錯, 無副作用; 建構時與執行中加入資料表時共用, 後者給予「既有加新增」之全部表名
 *
 * @param {Array} tableNames 輸入全部表名陣列
 * @param {Array} methods 輸入方法名陣列
 * @param {Object} kpFunExt 輸入擴充函數之快照(見readFuncs)
 */
function checkFuncNames(tableNames, methods, kpFunExt) {

    //pathNames, 表操作之函數名
    let pathNames = []
    each(tableNames, (tableName) => {
        each(methods, (methodName) => {
            pathNames.push(`${tableName}.${methodName}`)
        })
    })
    pathNames = uniq(pathNames)

    //check, 前端以函數名之路徑綁定(見funcPath.mjs與WServWebdataClient之bindFuncs), 函數名須可綁定
    each(pathNames, (pathName) => {
        if (!isBindableFuncPath(pathName)) {
            throw new Error(`table operation[${pathName}] can not be bound by the client`)
        }
    })

    //topsTable, 表操作之頂層名(表名), 前端綁定為$fapi.表名.方法, 此頂層名保留給表操作
    let topsTable = uniq(map(pathNames, (pathName) => {
        return getFuncPath(pathName)[0]
    }))

    let namesExt = Object.keys(kpFunExt)
    each(namesExt, (k) => {

        //check, 系統函數之名稱保留
        if (k.startsWith('[sys:')) {
            throw new Error(`kpFunExt[${k}] can not use the reserved prefix [sys:`)
        }

        //check, 函數名須可綁定
        if (!isBindableFuncPath(k)) {
            throw new Error(`kpFunExt[${k}] can not be bound by the client`)
        }

        //check, kpFunExt之頂層名不得為表名, 否則前端綁定時覆蓋該表之表操作(同名時更會覆蓋伺服端之表操作而脫離authorizeExec), 或使kpFunExt看似表操作卻不經authorizeExec
        let p0 = getFuncPath(k)[0]
        if (topsTable.includes(p0)) {
            throw new Error(`kpFunExt[${k}] conflicts with the table operations of table[${p0}]`)
        }

    })

    //check, 不同函數名不得綁到同一路徑(別名), 亦不得互為前綴(葉與父), 否則前端綁定時互相覆蓋, 涵蓋表操作彼此與kpFunExt彼此
    let r = findFuncPathConflict([...pathNames, ...namesExt])
    if (r !== null) {
        let from = (name) => {
            return pathNames.includes(name) ? 'table operation' : 'kpFunExt'
        }
        throw new Error(`${from(r[1])}[${r[1]}] conflicts with ${from(r[0])}[${r[0]}] on the client binding path`)
    }

}


/**
 * 解析與檢查資料通道之設定, 無副作用(不呼叫使用端函數、不修改輸入), 設定錯誤時拋錯; 訊息一律用WServWebdataServer對外之參數名
 *
 * @param {Function} rd 輸入選項讀取器(wsemi之getOptReader), 鍵同WServWebdataServer之opt
 * @param {Object} [kpKey={}] 輸入鍵名對照, 供直接建構WServWebdataServerExec時用
 * @param {String} [kpKey.tableNames='tableNamesExec'] 輸入表名清單之鍵名
 * @param {String} [kpKey.methods='methodsExec'] 輸入方法清單之鍵名
 * @returns {Object} 回傳正規化後之設定
 */
function parseOpt(rd, { tableNames: keyTableNames = 'tableNamesExec', methods: keyMethods = 'methodsExec' } = {}) {

    //getUserIdByToken, 由外部提供呼叫函數, 提供token回傳使用userID; 有給卻非函數時拋錯, 否則全部呼叫會靜默變成匿名
    let getUserIdByToken = rd.strict('getUserIdByToken', async () => {
        return ''
    }, isCallbackFun, 'a function')

    //useDbOrm, 非布林者視為未指定而關閉資料通道(另給了資料通道之設定者由WServWebdataServer拒絕)
    let useDbOrm = rd('useDbOrm', false, isbol, 'a boolean', 'false')

    //operOrm, ORM的泛用接口procCommon
    let operOrm = null
    if (useDbOrm) {
        operOrm = readRequired(rd, 'operOrm', isCallbackFun, 'a function when opt.useDbOrm is true')
    }

    //tableNames, 指定能被呼叫的表名, 各表名需隸屬於ORM, 才能被ORM的泛用接口procCommon處理
    let tableNames = []
    if (useDbOrm) {
        tableNames = readTableNamesExec(rd, keyTableNames, true)
    }

    //methods, 有給但非陣列(含讀取拋錯)時拋錯, 不可靜默改用預設而開放寫入方法
    let methods = []
    if (useDbOrm) {
        methods = readNames(rd, keyMethods, { name: 'methodsExec' })
        if (methods === null) {
            // methods = ['select', 'insert', 'save', 'del', 'dellAll']
            methods = ['select', 'insert', 'save', 'del']
        }
    }

    //authorizeExec, 表操作之授權函數, 資料通道是資料表直接開放給前端之處, 表操作之授權在此, operOrm可能亦被伺服端程式呼叫而分不出呼叫來源故不負責授權
    let authorizeExec = null
    if (useDbOrm) {
        authorizeExec = readRequired(rd, 'authorizeExec', isCallbackFun, 'a function when opt.useDbOrm is true')
    }

    //kpFunExt, 使用端提供之擴充函數; 有給須為一般物件且各值須為函數, 否則拋錯(類別實例等其原型上之函數不會被走訪, 接受即靜默遺失; isPlainObj收模組命名空間物件, 故併用isobj拒絕); 其後一律用快照
    let kpFunExt = readFuncs(rd.strict('kpFunExt', {}, (v) => {
        return isobj(v) && isPlainObj(v)
    }, 'a plain object'))

    //checkTimeoutMs, 檢查函數(getUserIdByToken、authorizeExec)每次呼叫之時限, 無效取預設
    let checkTimeoutMs = rd.int('checkTimeoutMs', 10000, { use: 'timer', min: 1 }, 'an integer from 1 to 2147483647')

    //sysFuncsPublic, 無須身分(getUserIdByToken得空字串)即可呼叫之系統函數, 未列者須getUserIdByToken得非空字串; 有給須為陣列且元素須為系統函數名, 否則拋錯(不可靜默忽略而使部署方以為已公開或已收緊)
    //預設三者皆公開(相容既有行為: 已發布之前端元件輪詢不帶token, 預設收緊會使其同步失效; 跨套件原則: 框架預設多為放行, 使用方須自行設定), 建議使用端於前端改用帶token之元件後設為只公開['[sys:getFuncList]']
    let sysFuncsPublic = readList(rd, 'sysFuncsPublic', {
        desc: `an array of ${sysFuncsDesc}`,
        checkItem: (v) => {
            return sysFuncs.includes(v)
        },
        descItem: `one of ${sysFuncsDesc}`,
    })
    if (sysFuncsPublic === null) {
        sysFuncsPublic = ['[sys:getFuncList]', '[sys:polling]', '[sys:getTableTags]']
    }

    //checkFuncNames, 函數名之檢查(未開啟資料通道時tableNames與methods皆為空陣列, 只檢查kpFunExt)
    checkFuncNames(tableNames, methods, kpFunExt)

    return {
        getUserIdByToken,
        useDbOrm,
        operOrm,
        tableNames,
        methods,
        authorizeExec,
        kpFunExt,
        sysFuncsPublic,
        checkTimeoutMs,
    }
}


function WServWebdataServerExec(instWConverServer, opt = {}) {

    //check
    if (!iseobj(instWConverServer) && !checkEmitter(instWConverServer, ['emit', 'on', 'off'])) {
        throw new Error('invalid instWConverServer')
    }

    //rd, 選項讀取器, 全部選項皆由此讀取
    let rd = getOptReader('w-serv-webdata WServWebdataServerExec', opt, { keys: OPT_KEYS })

    //parseOpt, 設定之檢查集中於此(單一擁有者), WServWebdataServer於建構任何元件之前亦先呼叫
    let { getUserIdByToken, useDbOrm, operOrm, tableNames, methods, authorizeExec, kpFunExt, sysFuncsPublic, checkTimeoutMs } = parseOpt(rd, { tableNames: 'tableNames', methods: 'methods' })

    //kpFunSys, 內部選項(由WServWebdataServer交入): 本套件內部提供之系統函數(例如[sys:getTableTags]), 與kpFunExt分開傳入, 不受kpFunExt之命名限制
    let kpFunSys = rd.read('kpFunSys')

    //isSysPollingActive, 內部選項(由WServWebdataServer交入): [sys:polling]是否仍由w-serv-broadcast處理(其opt.verifyPolling已含身分關卡), 未給時視為否(此時輪詢回invalid token)
    let isSysPollingActive = rd.read('isSysPollingActive')
    if (!isCallbackFun(isSysPollingActive)) {
        isSysPollingActive = () => {
            return false
        }
    }

    //diag, book, 內部選項(由WServWebdataServer交入): 診斷輸出實例與已反查得身分之token紀錄, 供回給遠端之錯誤訊息與error事件遮罩; 未給(直接建構本函數)時自建(無診斷輸出, 僅遮罩)
    let diag = rd.read('diag')
    let book = rd.read('book')
    if (!isCallbackFun(get(diag, 'mask')) || !isCallbackFun(get(diag, 'err')) || !isCallbackFun(get(book, 'hold'))) {
        book = genTokenBook()
        diag = genDiag({ logDetail: false, funLog: null }, book)
    }

    //recvPlanTables, 內部選項(由WServWebdataServer交入): 建構完成時以planTables呼叫一次, 供其addTables於執行中加入資料表
    let recvPlanTables = rd.read('recvPlanTables')

    //emitErr, 發出error事件, 監聽者拋錯時由evEmit隔離, 不中斷流程; 一律於pm.resolve之後呼叫(先回應再發事件)
    let emitErr = (err) => {
        evEmit(instWConverServer, 'error', [err])
    }

    //maskResult, 回給遠端之函數結果: 成功之資料(state為success)原樣; 其餘(error、cancelled)之msg為後端函數、授權函數或使用端回調之拒絕值(外來值), 經own.mask(本請求之遮罩, 見execFun)遮罩憑證樣式(網址帳密、password、token、Bearer等)、本請求之token與已知token(ORM層之diag.err為主防線, 此為再過一層);
    //不含應遮罩者原物件原樣, 本套件自身以固定詞彙組成之拒絕訊息(ownMsgs)不經遮罩
    let maskResult = (r, own) => {
        if (!isobj(r) || r.state === 'success' || (typeof r.msg === 'string' && ownMsgs.has(r.msg))) {
            return r
        }
        let m = own.mask(r.msg)
        return m === r.msg ? r : { ...r, msg: m }
    }

    //funcs
    let funcs = {}
    if (useDbOrm) {

        //buildFuncs
        funcs = buildFuncs(tableNames, methods, operOrm, authorizeExec, checkTimeoutMs)
        // console.log('funcs(buildFuncs)', funcs)

    }
    let namesExt = new Set(Object.keys(kpFunExt)) //kpFunExt之函數名, 建構時之快照
    for (let k of namesExt) { //add ext. async funcs
        funcs[k] = kpFunExt[k]
    }
    // console.log('funcs(kpFunExt)', funcs)
    if (iseobj(kpFunSys)) { //add sys. funcs
        each(kpFunSys, (v, k) => {
            funcs[k] = v
        })
    }

    //planTables, 規劃加入資料表之表操作: names為欲加入之表名, 已加入者略過; 以「既有加新增」之全部表名檢查(同建構時之checkFuncNames), 不合者拋錯而未改變任何狀態;
    //回傳物件: names為其中新增者, tableNames為加入後之全部表名, methods為方法清單, commit為生效函數(方法清單與授權同建構時之設定, 不拋錯)
    let planTables = (names) => {
        let namesNew = uniq(names).filter((v) => !tableNames.includes(v))
        let namesAll = [...tableNames, ...namesNew]
        if (namesNew.length > 0) {
            checkFuncNames(namesAll, methods, kpFunExt)
        }
        return {
            names: namesNew,
            tableNames: namesAll,
            methods,
            commit: () => {
                tableNames = namesAll
                each(buildFuncs(namesNew, methods, operOrm, authorizeExec, checkTimeoutMs), (v, k) => {
                    funcs[k] = v
                })
            },
        }
    }
    if (isCallbackFun(recvPlanTables)) {
        recvPlanTables(planTables)
    }

    //execFun, req為本請求之狀態: own為本請求之遮罩, 取得token前為共用者(diag), 取得後改為先套共用者再遮自己之token(genOwnMask), 故不論反查結果為何, 本請求自己之回應與事件皆遮住自己之token;
    //release為共用清單之釋放函數: 反查得非空身分之後token才記錄於book, 並保留至本請求結束(含下方收尾之回應與事件遮罩), 使進行中請求之token不被近期上限(128個)淘汰而漏遮
    //why: 共用清單作用於全部使用者之訊息, 其內容須來自已確認之身分; 未通過反查者只遮其自己之輸出
    //收尾之catch不可再拋錯: own.err不拋錯, 事件經evEmit隔離監聽者之拋錯; 內部錯誤之原文只進事件, 對遠端回固定訊息
    async function execFun(func, input, pm) {
        let req = { own: diag, release: null }
        try {
            return await execFunCore(func, input, pm, req)
        }
        catch (err) {
            pm.resolve({ state: 'error', msg: 'can not execute function' })
            emitErr({ msg: 'can not execute function', func, err: req.own.err(err) })
        }
        finally {
            if (req.release !== null) {
                req.release()
            }
        }
    }

    //execFunCore, 取得token後設定req.own, 反查得非空身分後設定req.release(見execFun)
    async function execFunCore(func, input, pm, req) {
        // console.log('execFun', func, input)

        //check, 必要檢測, 有些防火牆會刪除或修改封包內容, 導致無法解析func或input, 進而會導致後續取得sysToken或sysInput失效, 為避免誤判須先行偵測func, 若無func多半是封包被修改導致
        if (!isestr(func)) {
            pm.resolve({ state: 'error', msg: 'invalid func' })
            return pm //提前離開
        }

        //[sys:polling], 輸入為{ clientId, mark, __sysToken__ }(非{ __sysInputArgs__, __sysToken__ }), 由w-serv-broadcast處理並經其opt.verifyPolling(身分關卡, 見genPollingGate)
        //其回覆為非同步, 本函數若同步回應則先結算者勝出而輪詢每輪失敗, 故廣播仍運作時只略過(不回應, 且不可回傳pm: 其被w-serv-broadcast拒絕時會使下方execute監聽器之catch多發一則error事件)
        //廣播已停止(clearBroadcast)或未建構時維持既有回應invalid token(rulebook L16), 不反查
        if (func === '[sys:polling]') {
            if (!isSysPollingActive()) {
                pm.resolve({ state: 'error', msg: 'invalid token' })
                return pm //提前離開
            }
            return //略過
        }

        //get token, 將內部token提出; 長度超過上限者於反查之前拒絕(其後供遮罩用而留存, 其長度須有界), 不發事件(事件數不得由遠端決定)
        if (!haskey(input, '__sysToken__')) {
            pm.resolve({ state: 'error', msg: 'invalid token' })
            return pm //提前離開
        }
        let rt = parseToken(input.__sysToken__)
        if (!rt.ok) {
            pm.resolve({ state: 'error', msg: 'invalid token' })
            return pm //提前離開
        }
        let token = rt.token

        //own, 本請求之遮罩, 其後之回應與事件一律用此, 不用diag
        let own = genOwnMask(diag, token)
        req.own = own

        //get input, 將內部sysInput提出
        if (!haskey(input, '__sysInputArgs__')) {
            pm.resolve({ state: 'error', msg: 'invalid input' })
            return pm //提前離開
        }
        input = input.__sysInputArgs__

        //check, 參數須為陣列(對所有函數), 否則下方展開時字串會變成逐字之參數, 物件、數字、null等則拋出內部錯誤訊息; 先於getUserIdByToken與任何下游
        if (!Array.isArray(input)) {
            pm.resolve({ state: 'error', msg: 'invalid input' })
            return pm //提前離開
        }

        //check, 參數個數之上限(對所有函數), 同先於getUserIdByToken與任何下游, 不發事件(遠端可任意觸發)
        //why: 各參數展開後佔用呼叫堆疊, 過多時其後之檢查會於堆疊用盡時得到錯誤之判定(例如合法之find被判為notObject), 呼叫亦可能失敗, 其個數隨執行環境而異
        if (input.length > MAX_ARGS) {
            pm.resolve({ state: 'error', msg: `invalid input: must be an array with at most ${MAX_ARGS} elements` })
            return pm //提前離開
        }

        //getUserIdByToken, 限時; 拋錯、reject或逾時皆為拒絕: 非Error之拒絕值成為回應之msg(外來值經own.mask遮罩, 不含應遮罩者原樣), 使用端可藉此回自己之語系鍵; Error(含逾時)代表檢查本身失敗, 對遠端只回固定訊息
        let rUserId = null
        try {
            rUserId = await callCheck('getUserIdByToken', getUserIdByToken, checkTimeoutMs, [token])
        }
        catch (err) {
            pm.resolve({ state: 'error', msg: isErr(err) ? 'permission denied' : own.mask(err) })
            emitErr(own.err(err))
            return pm //提前離開
        }

        //check, 結果為undefined、null以外之非字串者拒絕該次呼叫(不帶值), 不可當成無身分而繼續執行
        let ru = parseUserId(rUserId)
        if (!ru.ok) {
            pm.resolve({ state: 'error', msg: 'permission denied' })
            emitErr({ msg: 'invalid userId: must be a string', func })
            return pm //提前離開
        }
        let userId = ru.userId

        //hold, 得非空身分後token才列入共用之遮罩清單(見execFun)
        if (userId !== '') {
            req.release = book.hold(token)
        }

        //check, 系統函數須有身分(userId為非空字串), 除非列於sysFuncsPublic; 先於任何系統函數之處理, 回固定拒絕鍵(不回顯token)並發error事件(系統函數無使用端授權函數可記錄, error事件為唯一觀察點)
        //表操作與kpFunExt之空userId語意不變(交authorizeExec或函數自行把關)
        if (sysFuncs.includes(func) && !sysFuncsPublic.includes(func) && userId === '') {
            pm.resolve({ state: 'error', msg: 'permission denied' })
            emitErr({ msg: 'permission denied', func })
            return pm //提前離開
        }

        //getFuncList, 提供可用函數清單
        if (func === '[sys:getFuncList]') {

            //ks
            let ks = keys(funcs)

            //會提供內部同步用系統函數, 須去除
            ks = arrPull(ks, '[sys:getTableTags]')

            //r
            let r = {
                state: 'success',
                msg: ks,
            }

            pm.resolve(r)
            return pm //提前離開
        }

        //check, 只認funcs之自有屬性, 不可用haskey(其以in判斷), 否則constructor、toString等繼承自Object.prototype之名稱亦可被前端呼叫; 固定訊息不回顯所送之名稱, 不發事件(遠端可任意觸發)
        if (!Object.prototype.hasOwnProperty.call(funcs, func)) {
            pm.resolve({ state: 'error', msg: 'can not find function' })
            return pm //提前離開
        }

        //fun
        let fun = funcs[func]

        //call fun, 此處之catch只攔參數展開等呼叫層之拋錯, 函數本身之拋錯與reject由pm2resolve轉為結果
        let r = null
        try {
            r = await pm2resolve(fun)(userId, ...input) //第1參數現在改為userId, 後端函數接收各自處理userId
        }
        catch (err) {
            pm.resolve({ state: 'error', msg: 'can not execute function' })
            emitErr({ msg: 'can not execute function', func, err: own.err(err) })
            return pm //提前離開
        }

        //check, authorizeExec、operOrm所拋之Error: 對遠端回該階段之固定訊息, 原錯誤只進事件
        if (r.state === 'error' && isStageError(r.msg)) {
            let { stage, err } = r.msg
            pm.resolve({ state: 'error', msg: kpStageMsg[stage] })
            emitErr({ msg: `${stage} error`, func, err: own.err(err) })
            return pm //提前離開
        }

        //check, 表操作與系統函數之結果為未標記階段之Error者, 只可能是呼叫層或系統函數自身之失敗(於pm2resolve內拋錯而成為結果, 不進上方之catch), 處置同上方之catch
        if (r.state === 'error' && isErr(r.msg) && !namesExt.has(func)) {
            pm.resolve({ state: 'error', msg: 'can not execute function' })
            emitErr({ msg: 'can not execute function', func, err: own.err(r.msg) })
            return pm //提前離開
        }

        //resolve, 回給遠端之error訊息為後端函數之拒絕值(外來值), 再過一層遮罩
        pm.resolve(maskResult(r, own))

        //check, kpFunExt之函數為遠端要求執行之程式, 其Error為結果內容而照舊回給遠端, 另發事件; 非Error之拒絕值為函數刻意回給前端者, 不發事件
        if (r.state === 'error' && isErr(r.msg)) {
            emitErr({ msg: 'kpFunExt error', func, err: own.err(r.msg) })
        }

        return pm //共用Promise
    }

    //監聽execute, 依w-conver-hapi之契約監聽器須為同步函數且不可回傳promise(其rejection即unhandledRejection而使行程崩潰), 非同步結果一律經pm回覆
    instWConverServer.on('execute', function(func, input, pm) {
        //console.log(`Server[port:${optServer.port}]: execute`, func, input)

        //execFun, 內部錯誤之收尾(回應與error事件)已於其內處理
        execFun(func, input, pm)

    })

    return instWConverServer
}


export { parseOpt }
export default WServWebdataServerExec
