import assert from 'assert/strict'
import evem from 'wsemi/src/evem.mjs'
import { flush, drain } from './tracer.mjs'


//伺服端測試共用之輔助(不帶.test., 不被runner當測試檔): 以evem建構(不開埠), 模擬通訊層派發execute事件, 並記錄回應、error事件與使用端函數之呼叫


//模組載入時保存真實計時器: 防懸置上限不受測試中之假時鐘(mock.timers)影響
const setTimeoutReal = setTimeout
const clearTimeoutReal = clearTimeout


//orders, 各事件物件之派發紀錄{ pendings, settled }, 供檢查「回應先於事件」: 資料通道之每一則error事件, 須於其請求送出回應之同一段同步流程內、於該回應之後發出
//  pendings為未回應之請求, settled為本段同步流程內剛回應者(微任務後清除); 事件發出時無對應之settled而仍有未回應之請求者, 即為事件先於回應, 記入該些請求之early, 由waitReply斷言為空
//  規則寫在共用輔助內: 凡以send派發並以waitReply等回應之案皆受檢查, 新增之發事件站點不須逐案補寫
let orders = new WeakMap()
let getOrder = (s) => {
    let o = orders.get(s)
    if (o !== undefined) {
        return o
    }
    o = { pendings: new Set(), settled: null }
    orders.set(s, o)
    s.on('error', (err) => {

        //不屬資料通道之事件(輪詢由w-serv-broadcast另行派發, 執行期genTag失敗與請求無關)不檢查
        let msg = err !== null && typeof err === 'object' && Object.prototype.hasOwnProperty.call(err, 'msg') ? err.msg : null
        if (typeof msg === 'string' && (msg.startsWith('[sys:polling]') || msg === 'genTag error')) {
            return
        }

        //func, 事件帶func者須與剛回應之請求相同; 反查之拒絕值不帶func
        let func = msg !== null && Object.prototype.hasOwnProperty.call(err, 'func') ? err.func : null
        let isSame = (r) => {
            return func === null || r.func === func
        }
        if (o.settled !== null && isSame(o.settled)) {
            return
        }
        for (let r of o.pendings) {
            if (isSame(r)) {
                r.early.push(typeof msg === 'string' ? msg : 'getUserIdByToken')
            }
        }
    })
    return o
}


//send, 模擬通訊層派發execute事件, 回傳紀錄{ state, value, n, done, func, early }: state為pending(未回應)、resolve或reject, value為第1次回應之值, n為回應次數(應恰為1), done於第1次回應時結束, early為先於本次回應發出之error事件(應為空, 見getOrder)
let send = (s, func, input) => {
    let r = { state: 'pending', value: undefined, n: 0, done: null, func, early: [] }
    let order = getOrder(s)
    order.pendings.add(r)
    let finish = null
    r.done = new Promise((resolve) => {
        finish = resolve
    })
    let settle = (state) => {
        return (value) => {
            r.n++
            if (r.state === 'pending') {
                r.state = state
                r.value = value
                order.pendings.delete(r)
                order.settled = r
                queueMicrotask(() => {
                    if (order.settled === r) {
                        order.settled = null
                    }
                })
                finish()
            }
        }
    }
    s.emit('execute', func, input, { resolve: settle('resolve'), reject: settle('reject') })
    return r
}


//sendExec, 派發資料通道之呼叫; token未給時用'u1'(各測試之getUserIdByToken預設以token為userId)
let sendExec = (s, func, args = [], token = 'u1') => {
    return send(s, func, { __sysInputArgs__: args, __sysToken__: token })
}


//sendPoll, 派發輪詢; token給undefined者不帶__sysToken__鍵
let sendPoll = (s, clientId, token) => {
    return send(s, '[sys:polling]', token === undefined ? { clientId } : { clientId, __sysToken__: token })
}


//waitReply, 等回應至多ms毫秒(真實時間), 逾時者照樣返回而state仍為pending; 其後讓已排定之派發跑完, 使error事件皆已送達, 並斷言回應先於事件
let waitReply = async (r, ms = 3000) => {
    let t = null
    await Promise.race([
        r.done,
        new Promise((resolve) => {
            t = setTimeoutReal(resolve, ms)
        }),
    ])
    clearTimeoutReal(t)
    await drain()
    assert.deepEqual(r.early, [], '回應須先於error事件')
    return r
}


//out, 紀錄之回應, 供全等比對
let out = (r) => {
    return [r.state, r.value]
}


//回應之期望值: 資料通道一律以resolve回{ state, msg }, 輪詢之拒絕以reject回固定訊息
let ok = (msg) => ['resolve', { state: 'success', msg }]
let fail = (msg) => ['resolve', { state: 'error', msg }]
let deny = (msg) => ['reject', msg]


//plainErr, 錯誤物件改為一般物件(含類別名、訊息與自有可列舉屬性), 供含錯誤之事件全等比對(比對失敗時亦看得出內容)
let plainErr = (v) => {
    if (v instanceof Error) {
        return { isError: true, name: v.name, message: v.message, ...v }
    }
    if (v !== null && typeof v === 'object' && Object.prototype.hasOwnProperty.call(v, 'err')) {
        return { ...v, err: plainErr(v.err) }
    }
    return v
}


//errLike, plainErr之期望值
let errLike = (message, ext = {}) => {
    return { isError: true, name: 'Error', message, ...ext }
}


/**
 * 產生建構伺服端之函數
 *
 * @param {Function} WServWebdataServer 輸入伺服端建構函數
 * @param {String} fpTableTags 輸入時間戳檔路徑
 * @param {Array} cleans 輸入測完須停止者之陣列, 於其中加入停止函數
 * @returns {Function} 回傳mk(optExt, inst): 以有效設定(1表、kpFunExt一函數ext, token即為userId)併入optExt而建構, optExt之值為undefined者視為移除該鍵
 *   回傳{ s, errs, calls }, errs為error事件之值(依序), calls為四種使用端函數各次呼叫之引數{ user, auth, orm, ext }
 */
let genMk = (WServWebdataServer, fpTableTags, cleans) => {
    return (optExt = {}, inst = evem()) => {
        let calls = { user: [], auth: [], orm: [], ext: [] }
        let opt = {
            fpTableTags,
            getUserIdByToken: (token) => token,
            useDbOrm: true,
            kpOrm: {},
            operOrm: () => ['row'],
            tableNamesExec: ['tabA'],
            methodsExec: ['select', 'save'],
            authorizeExec: () => true,
            ...optExt,
        }
        let ext = Object.prototype.hasOwnProperty.call(opt, 'ext') ? opt.ext : () => 'ext-done'
        delete opt.ext
        for (let k of Object.keys(opt)) {
            if (opt[k] === undefined) {
                delete opt[k]
            }
        }
        let watch = (k, fn) => {
            return function(...args) {
                calls[k].push(args)
                return fn.apply(this, args)
            }
        }
        if (typeof opt.getUserIdByToken === 'function') {
            opt.getUserIdByToken = watch('user', opt.getUserIdByToken)
        }
        opt.authorizeExec = watch('auth', opt.authorizeExec)
        opt.operOrm = watch('orm', opt.operOrm)
        opt.kpFunExt = { ext: watch('ext', ext), ...opt.kpFunExt }
        let s = new WServWebdataServer(inst, opt)
        cleans.push(() => {
            s.clearBroadcast()
            s.clearSync()
        })
        let errs = []
        s.on('error', (err) => {
            errs.push(err)
        })
        return { s, errs, calls }
    }
}


//nCalls, 四種使用端函數之呼叫次數
let nCalls = (calls) => {
    return { user: calls.user.length, auth: calls.auth.length, orm: calls.orm.length, ext: calls.ext.length }
}


//countTimers, 行程內存活之計時器數
let countTimers = () => {
    return process.getActiveResourcesInfo().filter((v) => v === 'Timeout').length
}


//watchUnhandled, 執行fn並收集其間之unhandledRejection(mocha不把它判為失敗, 須自行收集), 回傳其拒絕值
let watchUnhandled = async (fn) => {
    let reasons = []
    let h = (reason) => {
        reasons.push(reason)
    }
    let hs = process.listeners('unhandledRejection')
    process.removeAllListeners('unhandledRejection')
    process.on('unhandledRejection', h)
    try {
        await fn()
        await drain()
    }
    finally {
        process.removeListener('unhandledRejection', h)
        for (let f of hs) {
            process.on('unhandledRejection', f)
        }
    }
    return reasons
}


//captureConsole, 執行fn並收集其間console各方法之呼叫[方法名, ...引數]; 傳回{ logs, r }, fn拋錯時照拋
let captureConsole = async (fn) => {
    let names = ['log', 'info', 'warn', 'error', 'debug']
    let origs = names.map((k) => console[k])
    let logs = []
    names.forEach((k) => {
        console[k] = (...args) => {
            logs.push([k, ...args])
        }
    })
    let r
    try {
        r = await fn(logs)
    }
    finally {
        names.forEach((k, i) => {
            console[k] = origs[i]
        })
    }
    return { logs, r }
}


//advance, 假時鐘推進ms毫秒, 每step毫秒一格並讓出事件迴圈(使該刻到期之計時器所引發之流程跑完); 偵測離線之前後須以1毫秒一格推進: 一次推進多個毫秒時, 其間到期之計時器讀到的皆為推進後之時刻
let advance = async (mock, ms, step = 10) => {
    for (let i = 0; i < ms; i += step) {
        mock.timers.tick(Math.min(step, ms - i))
        await flush()
        await flush()
    }
}


export { send, sendExec, sendPoll, waitReply, out, ok, fail, deny, plainErr, errLike, genMk, nCalls, countTimers, watchUnhandled, captureConsole, advance }
