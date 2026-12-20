import evem from 'wsemi/src/evem.mjs'
import genPm from 'wsemi/src/genPm.mjs'
import WServWebdataServer from '../../src/WServWebdataServer.mjs'
import WServWebdataClient from '../../src/WServWebdataClient.mjs'
import { genTracer } from './tracer.mjs'


//首輪輪詢與token之情境輔助(不帶.test., 不被runner當測試檔), 供unit-firstPollToken使用, 亦可由探測腳本匯入以不同版本之w-serv-broadcast實跑
//前端與後端以記憶體假通訊層相連(不開埠, 以JSON複製模擬序列化; 後端拒絕輪詢之固定訊息原樣以前端reject送回, 同w-conver-hapi之{state:'error',msg}), 後端為真正之WServWebdataServer
//「token於首輪輪詢時尚未就緒」以事件而非時間定義: 前端之getToken於第1輪輪詢結果(w-serv-broadcast之onTrace之result事件, n為1)之前回傳tokenFirst, 其後回傳tokenLater;
//  故情境之先後與首輪發出之時點無關(w-serv-broadcast 1.1.83: 建構後約2秒; 1.1.84起: 建構子回傳後之計時器階段), 同一情境於兩版得同一序列


let clone = (v) => {
    return v === undefined ? undefined : JSON.parse(JSON.stringify(v))
}


//linkServer, 前端execute → 後端execute事件; 後端拒絕(pm reject)者以前端reject送回
let linkServer = (srv) => {
    let cl = evem()
    cl.execute = (func, input) => {
        return new Promise((resolve, reject) => {
            setTimeout(() => {
                let pm = genPm()
                srv.emit('execute', func, clone(input), pm)
                pm.then((r) => {
                    setTimeout(() => resolve(clone(r)), 5)
                }, (err) => {
                    setTimeout(() => reject(clone(err)), 5)
                })
            }, 5)
        })
    }
    return cl
}


/**
 * 建立一個情境: 真正之WServWebdataServer與WServWebdataClient經記憶體假通訊層相連, 回傳觀察用之紀錄
 *
 * @param {Object} opt 輸入設定物件
 * @param {String} opt.fp 輸入伺服端時間戳檔路徑(各情境不同)
 * @param {Function} opt.lookup 輸入伺服端getUserIdByToken之實作(token) => userId(可reject或拋錯)
 * @param {String|Promise} opt.tokenFirst 輸入第1輪輪詢所帶之token(空字串為尚未就緒; 給Promise者為getToken回傳該Promise, 首輪等候其resolve)
 * @param {String} opt.tokenLater 輸入第1輪輪詢結果之後各請求所帶之token
 * @param {Array} [opt.sysFuncsPublic=null] 輸入伺服端之sysFuncsPublic, 預設null(不給, 用伺服端預設三者皆公開)
 * @param {Array} cleans 輸入測完須停止者之陣列, 本函數於其中加入停止函數
 * @returns {Object} 回傳{ tr, rounds, cliErrors, srvErrors, leaves, calls, recv, tabA, ver, cl, srv }
 *   tr為事件記錄器(type: result/open/openOnce/bound/recv/cliError/srvError/leave與w-serv-broadcast之onTrace事件), rounds為每輪輪詢之{ n, ok, reason, at },
 *   cliErrors、srvErrors為前後端之error事件值, leaves為伺服端clientLeave之clientId, calls為伺服端getUserIdByToken收到之token(依序),
 *   recv為前端recvData收到之{ tableName, v }(v為後端資料之版本), tabA為後端同步表之事件物件(emit('change')觸發同步), ver.n為後端資料之版本
 */
let genScenario = ({ fp, lookup, tokenFirst, tokenLater, sysFuncsPublic = null }, cleans) => {
    let tr = genTracer()
    let rounds = []
    let cliErrors = []
    let srvErrors = []
    let leaves = []
    let calls = []
    let recv = []
    let ver = { n: 0 }
    let tabA = evem()

    //srv
    let srv = evem()
    let optSrv = {
        fpTableTags: fp,
        getUserIdByToken: (token) => {
            calls.push(token)
            return lookup(token)
        },
        useDbOrm: true,
        kpOrm: { tabA },
        operOrm: async () => [{ id: 'r1', v: ver.n }],
        tableNamesExec: ['tabA'],
        methodsExec: ['select'],
        tableNamesSync: ['tabA'],
        authorizeExec: () => true,
    }
    if (sysFuncsPublic !== null) {
        optSrv.sysFuncsPublic = sysFuncsPublic
    }
    srv = new WServWebdataServer(srv, optSrv)
    srv.on('error', (e) => {
        srvErrors.push(e)
        tr.onTrace({ type: 'srvError' })
    })
    srv.on('clientLeave', (id) => {
        leaves.push(id)
        tr.onTrace({ type: 'leave', id })
    })

    //ready, token是否已就緒: 無落差者(tokenFirst與tokenLater相同)一開始即就緒; 否則於第1輪輪詢結果之後
    let ready = tokenFirst === tokenLater

    //cl
    let cl = new WServWebdataClient(linkServer(srv), {
        getToken: () => (ready ? tokenLater : tokenFirst),
        onTrace: (e) => {
            tr.onTrace(e)
            if (e.type === 'result') {
                rounds.push({ n: e.n, ok: e.ok, reason: e.reason, at: Date.now() })
                if (e.n === 1) {
                    ready = true
                }
            }
        },
        getServerMethods: () => {
            tr.onTrace({ type: 'bound' })
        },
        recvData: (r) => {
            recv.push({ tableName: r.tableName, v: r.data[0].v })
            tr.onTrace({ type: 'recv', tableName: r.tableName, v: r.data[0].v })
        },
    })
    cl.on('error', (e) => {
        cliErrors.push(e)
        tr.onTrace({ type: 'cliError' })
    })
    cl.on('openOnce', () => {
        tr.onTrace({ type: 'openOnce' })
    })
    cl.on('open', () => {
        tr.onTrace({ type: 'open' })
    })

    cleans.push(() => {
        cl.clearBroadcast()
        cl.clearSync()
        srv.clearBroadcast()
        srv.clearSync()
    })

    return { tr, rounds, cliErrors, srvErrors, leaves, calls, recv, tabA, ver, cl, srv }
}


export { genScenario }
