import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import size from 'lodash-es/size.js'
import uniq from 'lodash-es/uniq.js'
import iseobj from 'wsemi/src/iseobj.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import ispm from 'wsemi/src/ispm.mjs'
import isCallbackFun from 'wsemi/src/isCallbackFun.mjs'
import checkEmitter from './checkEmitter.mjs'
import genTagDef from './genTagDef.mjs'
import pickTables from './pickTables.mjs'
import removeListeners from './removeListeners.mjs'


/**
 * 檢查資料同步之設定, 無副作用(不呼叫使用端函數、不掛監聽), 設定錯誤時拋錯
 *
 * @param {Array} tableNames 輸入同步表名陣列
 * @param {Object} kpOrm 輸入各資料表的操作物件
 * @param {Object} [cfg={}] 輸入設定物件
 * @param {Boolean} [cfg.required=false] 輸入kpOrm為空物件時是否仍須逐表檢查, 預設false(建構時視為不需同步); 執行中加入同步表時給true, 不可靜默不同步
 * @param {Function} [cfg.recvErr=()=>{}] 輸入接收讀取kpOrm與其實體(可能為存取器)時所拋之值之函數, 供診斷輸出, 預設不處理
 * @returns {Boolean} 回傳是否需同步
 */
function checkOpt(tableNames, kpOrm, { required = false, recvErr = () => {} } = {}) {

    //check tableNames
    if (size(tableNames) === 0) {
        //無同步表名, 不需要同步資料
        return false
    }

    //check kpOrm
    if (!required && !iseobj(kpOrm)) {
        //無同步事件物件, 不需要同步資料
        return false
    }

    //check, 各同步表須有可監聽change事件之事件物件, 取值語意同下方掛監聽處(kpOrm[tableName]); 讀取即拋錯者視為不合, 原錯誤可能含連線資訊而不隨訊息拋出, 只交給recvErr
    each(tableNames, (tableName) => {
        let isEv = false
        try {
            let ev = kpOrm[tableName]
            isEv = !!ev && isCallbackFun(ev.on)
        }
        catch (err) {
            recvErr(err)
        }
        if (!isEv) {
            throw new Error(`invalid opt.kpOrm[${tableName}]: must be an EventEmitter`)
        }
    })

    return true
}


//tableNames, 同步表名陣列, 為本套件自有之陣列(不是使用端所給者): 執行中加入同步表時就地增加, 供持有同一陣列之[sys:getTableTags]一併取得
//opt.genTag為產生時間戳之函數, opt.recvPlanTables、opt.callUser與opt.recvErr為內部選項(由WServWebdataServer交入): recvPlanTables於建構完成時以planTables呼叫一次, callUser為執行使用端程式並遮罩其所拋之值之函數(用於通訊物件之on), recvErr同checkOpt之cfg.recvErr
function WServWebdataServerSync(instWConverServer, tableNames, kpOrm, opt = {}) {

    //check instWConverServer
    if (!iseobj(instWConverServer) && !checkEmitter(instWConverServer, ['emit', 'on', 'off'])) {
        throw new Error('invalid instWConverServer')
    }

    //genTag, 未給或非可用之函數時用內建產生器
    let genTag = get(opt, 'genTag')
    if (!isCallbackFun(genTag)) {
        genTag = genTagDef
    }

    //callUser, 未給時直接執行
    let callUser = get(opt, 'callUser')
    if (!isCallbackFun(callUser)) {
        callUser = (fun) => fun()
    }

    //synced, 已同步之表名; hs, 已生效之監聽, 由clearSync移除; isCleared, clearSync是否已被呼叫
    let synced = new Set()
    let hs = []
    let isCleared = false

    //genTableTags, 產生各表之時間戳
    let genTableTags = (names) => {
        let tableTags = {}
        each(names, (tableName) => {
            let v = genTag()
            if (ispm(v)) {
                (async () => {
                    await v
                })().catch(() => {}) //其後之拒絕不得成為unhandledRejection
            }
            tableTags[tableName] = v
        })
        // console.log('tableTags', tableTags)

        //check, 時間戳須為非空字串, 否則被pickTables濾除而前端永不同步; 於掛監聽與寫檔之前檢查
        //why: 以表名走訪, 不以lodash之each走訪tableTags: 表名為length而值為0者會被當成空陣列而漏檢
        each(names, (tableName) => {
            if (!isestr(tableTags[tableName])) {
                throw new Error('invalid opt.genTag: must return a non-empty string')
            }
        })

        return tableTags
    }

    //listen, 對各表監聽change事件而接入updateTableTag, 首批另註冊changeTableTags之推播, 任一失敗即移除本批已掛者再拋錯, 不在使用端之ORM實體上留下監聽;
    //先記錄再註冊, 註冊後才拋錯者亦移除; check為全部掛上後之檢查函數, 不合者拋錯, 同為失敗
    //回傳生效函數, 生效前收到之change不作用(該表之時間戳尚未生效, 生效後前端取得者即為當下之資料)
    let listen = (names, check = () => {}) => {
        let hsNew = []
        let isActive = false
        let add = (ev, name, h) => {
            hsNew.push({ ev, name, h })
            ev.on(name, h)
        }
        try {
            each(names, (tableName) => {
                try {
                    add(kpOrm[tableName], 'change', () => {
                        if (isActive) {
                            instWConverServer.updateTableTag(tableName)
                        }
                    })
                }
                catch (err) {
                    throw new Error(`kpOrm[${tableName}] can not listen to change events`)
                }
            })

            //changeTableTags, 掛於通訊物件, 亦記入hs由clearSync移除(掛的人負責移除)
            if (synced.size === 0) {
                callUser(() => add(instWConverServer, 'changeTableTags', (nowTableTags) => {
                    //console.log('changeTableTags', nowTableTags)

                    //broadcast, 資料有更新時對全部人推播時間戳
                    instWConverServer.broadcast({
                        mode: 'syncKpTable',
                        data: pickTables(tableNames, nowTableTags),
                    })

                }))
            }

            check()

        }
        catch (err) {
            removeListeners(hsNew)
            throw err
        }
        return () => {
            isActive = true
            hs.push(...hsNew)
            each(names, (tableName) => {
                synced.add(tableName)
                if (!tableNames.includes(tableName)) {
                    tableNames.push(tableName)
                }
            })
        }
    }

    //clearSync, 釋放時一併移除掛於kpOrm之change監聽與掛於通訊物件之changeTableTags監聽(w-sync-webdata之clearSync不處理上層掛於外部物件之監聽), 含其後才加入之同步表者; 於寫入時間戳檔之前包裝, 使其後之異常亦可經clearSync釋放
    let clearSyncCore = instWConverServer.clearSync
    instWConverServer.clearSync = () => {
        isCleared = true
        removeListeners(hs)
        hs = []
        clearSyncCore()
    }

    //checkOpt, 無同步表名或無同步事件物件時, 建構時不需同步
    if (checkOpt(tableNames, kpOrm, { recvErr: get(opt, 'recvErr') })) {
        let tableTags = genTableTags(tableNames)
        listen([...tableNames])()

        //initTableTags, 全部監聽成功後才寫入時間戳檔
        instWConverServer.initTableTags(tableTags, 'useInputOnly')

    }

    //planTables, 規劃加入同步表: names為欲加入之表名, 已同步者略過; 各表之檢查(checkOpt與須有表操作select)由呼叫端先行
    //回傳物件: names為其中新增者; prepare為產生時間戳並掛監聽, 其間會呼叫使用端之genTag與實體之on, 故於兩者之後各以check檢查是否仍可加入, 任一失敗即移除本次所掛者再拋錯;
    //prepare回傳生效函數(不呼叫使用端之函數): 使其生效並寫入時間戳檔, 既有各表之時間戳不變
    let planTables = (names) => {
        let namesNew = uniq(names).filter((v) => !synced.has(v))
        return {
            names: namesNew,
            prepare: (check) => {
                if (namesNew.length === 0) {
                    return () => {}
                }
                let tableTags = genTableTags(namesNew)
                check()
                let commit = listen(namesNew, check)
                return () => {
                    commit()
                    instWConverServer.setTableTags(tableTags)
                }
            },
        }
    }
    let recvPlanTables = get(opt, 'recvPlanTables')
    if (isCallbackFun(recvPlanTables)) {
        recvPlanTables(planTables, () => isCleared)
    }

    return instWConverServer
}


export { checkOpt }
export default WServWebdataServerSync
