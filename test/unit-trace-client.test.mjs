import assert from 'assert'
import evem from 'wsemi/src/evem.mjs'
import WServBroadcastClient from 'w-serv-broadcast/src/WServBroadcastClient.mjs'
import { genTracer, drain } from './tools/tracer.mjs'
import { extraHooks, genRun, linkCtl } from './tools/clientHarness.mjs'
import WServWebdataClient from '../src/WServWebdataClient.mjs'


//前端opt.onTrace(觀察回調): 交還所包之w-serv-broadcast前端之opt.onTrace(1.1.14起)之事件, 事件不增不減, 其定義與時機見其JSDoc; 本套件自身亦以其result事件得知輪詢成功而重做未完成之重取, 先交還使用端再判斷
//規格: 主控跨套件規格〈計時器相關函數之觀察回調與測試〉P3(未傳回調時行為不變)、P4(回調不影響被測函數)
//  五種回調: 未傳、紀錄器、拋錯、回傳rejection、非函數, 同一情境結果須相同且無未處理之rejection
//  事件須為凍結之{ type, ... }、欄位為原始值、不帶接收者(this為undefined)
//記憶體假通訊層(不開埠), 同步以事件而非等待毫秒(見./tools/clientHarness.mjs)
describe('unit-trace-client', function() {

    //cleans, 測完須停止之輪詢與廣播
    let cleans = []

    after(function() {
        for (let f of cleans) {
            f()
        }
    })

    let run = genRun(WServWebdataClient, cleans)

    //w-serv-broadcast前端之事件種類(本套件原樣交還, 不增不減; 不含w-sync-webdata之timeout、delayStart、delayEnd)
    let typesBroadcast = ['start', 'tick', 'request', 'result', 'emit', 'deliver', 'report', 'stop']

    //scenario, 同一情境: 首輪輪詢成功→綁定→同步一次(取函數清單、時間戳、select)→停止; hasOpt為false時不給onTrace鍵(run預設會給其記錄器, 故以顯式undefined取代)
    //回傳可比較之結果(所有結果皆不得因回調而異)
    let scenario = async (onTrace, hasOpt = true, extra = {}) => {
        let { cl, sent } = linkCtl()
        let log = run(cl, { ...extraHooks(), onTrace: hasOpt ? onTrace : undefined, ...extra })
        await log.tr.wait({ type: 'hook', name: 'getAfterUpdateTableTags' }) //首次同步批次完成
        log.cl.clearBroadcast()
        log.cl.clearSync()
        await drain()
        return { log, snap: { sent: [...sent], recv: log.recv, hooks: log.hooks, errors: log.rawErrors, nToken: log.nToken, fapi: typeof log.fapi } }
    }

    //withUnhandled, 擷取執行期間之unhandledRejection
    let withUnhandled = async (fn) => {
        let un = []
        let onUn = (r) => {
            un.push(r)
        }
        process.on('unhandledRejection', onUn)
        try {
            let r = await fn()
            await drain(3) //unhandledRejection於微任務佇列清空後檢查, 讓出數個macrotask使其必已發生
            return { r, un }
        }
        finally {
            process.off('unhandledRejection', onUn)
        }
    }

    //P3、P4: 五種回調之結果相同
    it('五種回調(未傳、紀錄器、拋錯、回傳rejection、非函數): 同一情境結果相同且無未處理之rejection', async function() {
        this.timeout(120000)
        let nCall = { rec: 0, throw: 0, reject: 0 }
        let kinds = [
            ['紀錄器', () => {
                nCall.rec++
            }],
            ['拋錯', () => {
                nCall.throw++
                throw new Error('onTrace boom')
            }],
            ['回傳rejection', () => {
                nCall.reject++
                return Promise.reject(new Error('onTrace reject'))
            }],
            ['async函數拋錯', async () => {
                nCall.reject++
                throw new Error('onTrace async boom')
            }],
            ['非函數(字串)', 'x'],
            ['非函數(數字)', 123],
            ['非函數(物件)', { a: 1 }],
            ['非函數(true)', true],
            ['null', null],
        ]
        //各情境各自獨立(各有自己的假通訊層與前端)而並行執行, 總時間約為單一情境之同步時間
        let { r: rs, un } = await withUnhandled(() => Promise.all([scenario(undefined, false), ...kinds.map(([, onTrace]) => scenario(onTrace))]))
        let base = rs[0].snap
        assert.strict.deepEqual(base.sent, ['[sys:polling]', '[sys:getFuncList]', '[sys:getTableTags]', 'tabA.select'], '情境確實完成一次同步')
        assert.strict.deepEqual(base.errors, [])
        kinds.forEach(([name], i) => {
            assert.strict.deepEqual(rs[i + 1].snap, base, `${name}: 結果與未傳相同`)
        })
        assert.strict.deepEqual(un, [], '無未處理之rejection')
        //回調確實被呼叫過(證明上列結果相同是因為隔離, 而非回調未被轉交)
        assert.strict.equal(nCall.rec > 0, true, '紀錄器被呼叫')
        assert.strict.equal(nCall.throw > 0, true, '拋錯之回調被呼叫')
        assert.strict.equal(nCall.reject > 0, true, '回傳rejection之回調被呼叫')
    })

    //P4: 事件為凍結之原始值物件, 不帶接收者, 型別與順序
    it('紀錄器: 事件為凍結之{ type, ... }且欄位為原始值, 不帶接收者, 首輪輪詢之事件依序發生', async function() {
        this.timeout(60000)
        let evs = []
        let thisSeen = []
        let onTrace = function(e) {
            thisSeen.push(this)
            evs.push(e)
        }
        let { log } = await scenario(onTrace)
        assert.strict.equal(evs.length > 0, true)
        assert.strict.deepEqual(thisSeen.filter((v) => v !== undefined), [], '不帶接收者(this為undefined)')
        for (let e of evs) {
            assert.strict.equal(Object.isFrozen(e), true, `${e.type}: 凍結`)
            assert.strict.equal(typeof e.type, 'string')
            assert.strict.equal(Object.values(e).every((v) => v === null || (typeof v !== 'object' && typeof v !== 'function')), true, `${JSON.stringify(e)}: 欄位皆為原始值`)
        }

        //原樣交還: 事件種類皆屬w-serv-broadcast前端, 不含w-sync-webdata之事件
        assert.strict.deepEqual(evs.map((e) => e.type).filter((t) => !typesBroadcast.includes(t)), [], '事件種類皆屬w-serv-broadcast前端')

        //首輪輪詢: start → tick → request → result → emit(openOnce) → deliver(openOnce)
        let idx = (cond) => {
            return evs.findIndex((e) => Object.keys(cond).every((k) => e[k] === cond[k]))
        }
        let iStart = idx({ type: 'start' })
        let iTick = idx({ type: 'tick', n: 1, skipped: false })
        let iReq = idx({ type: 'request', n: 1, token: true }) //本套件把getToken交給w-serv-broadcast前端, 輪詢帶token
        let iRes = idx({ type: 'result', n: 1, ok: true, reason: 'ok', msgs: 0 })
        let iEmit = idx({ type: 'emit', name: 'openOnce', final: false })
        let iDel = idx({ type: 'deliver', name: 'openOnce', final: false, ok: true })
        for (let i of [iStart, iTick, iReq, iRes, iEmit, iDel]) {
            assert.strict.equal(i >= 0, true, JSON.stringify(evs.map((e) => e.type)))
        }
        assert.strict.deepEqual([iStart, iTick, iReq, iRes, iEmit, iDel], [iStart, iTick, iReq, iRes, iEmit, iDel].slice().sort((a, b) => a - b), '依序發生')
        assert.strict.equal(Number.isInteger(evs[iStart].ms) && evs[iStart].ms > 0, true, 'start.ms為輪詢間隔')

        //停止: stop事件恰一則, 停止後不再有輪詢之事件
        assert.strict.equal(evs.filter((e) => e.type === 'stop').length, 1)
        assert.strict.equal(typeof evs.find((e) => e.type === 'stop').inflight, 'boolean')
        let n = evs.length
        await drain(3)
        assert.strict.equal(evs.length, n, '停止後不再通知')
        assert.strict.equal(log.rawErrors.length, 0)
    })

    //恢復之觸發(輪詢成功)由onTrace得知: 使用端之回調先被呼叫, 其內容不影響恢復
    let LIST = '[sys:getFuncList]'
    for (let [name, onTrace] of [
        ['未傳', undefined],
        ['拋錯', () => {
            throw new Error('onTrace boom')
        }],
        ['回傳rejection', () => Promise.reject(new Error('onTrace reject'))],
    ]) {
        it(`使用端之onTrace${name}: 未得到回覆之函數清單仍於下一次輪詢成功再取, 無未處理之rejection`, async function() {
            this.timeout(60000)
            let fail = { [LIST]: 'link-down' }
            let { cl, sent } = linkCtl({ fail })
            let log = run(cl, { ...extraHooks(), onTrace })
            let { un } = await withUnhandled(async () => {
                await log.tr.wait({ type: 'error' })
                delete fail[LIST]
                await log.tr.wait({ type: 'hook', name: 'getAfterUpdateTableTags' })
            })
            log.cl.clearBroadcast()
            log.cl.clearSync()
            assert.strict.deepEqual([un, log.rawErrors, sent.filter((v) => v === LIST).length, log.recv.length], [[], ['link-down'], 2, 1])
        })
    }

    it('第2輪輪詢成功時: 使用端之onTrace先於本套件之重取收到result; 於其內停止者不再重取', async function() {
        this.timeout(60000)
        for (let isStop of [false, true]) {
            let { cl, sent } = linkCtl({ fail: { [LIST]: 'link-down' } })
            let nToken = null //收到第2輪之result當下, 本套件已為重取呼叫getToken之次數
            let tr = genTracer()
            let log = run(cl, {
                ...extraHooks(),
                onTrace: (e) => {
                    if (e.type === 'result' && e.n === 2) {
                        nToken = log.nToken
                        if (isStop) {
                            log.cl.clearBroadcast()
                        }
                    }
                    tr.onTrace(e)
                },
            })
            await tr.wait({ type: 'result', n: 2, ok: true })
            await drain()
            log.cl.clearBroadcast()
            log.cl.clearSync()
            assert.strict.deepEqual([nToken, log.nToken, sent.filter((v) => v === LIST).length], isStop ? [1, 1, 1] : [1, 2, 2])
        }
    })

    //本套件所依賴者: 以真w-serv-broadcast前端釘住result事件之型別與欄位, 上游改變時於此轉紅
    it('w-serv-broadcast前端之result事件: 成功者為{ type, n, ok: true, reason, msgs }且先於同一回覆之其他事件, 失敗者ok為false; 持續成功者只發出一次open', async function() {
        this.timeout(60000)
        let replies = [
            () => Promise.resolve([]),
            () => Promise.resolve([{ mode: 'mark', data: { mark: 'm1', missed: true } }, { mode: 'broadcast', data: 'x' }]),
            () => Promise.resolve('invalid'),
            () => Promise.reject(new Error('poll-down')),
            () => Promise.resolve([]),
        ]
        let n = 0
        let cl = evem()
        cl.execute = () => replies[Math.min(n++, replies.length - 1)]()
        let tr = genTracer()
        cl = new WServBroadcastClient(cl, { timePolling: 20, onTrace: tr.onTrace })
        cl.on('error', () => {})
        cleans.push(() => {
            cl.clearBroadcast()
        })
        await tr.wait({ type: 'result', n: 6 })
        cl.clearBroadcast()
        let rs = tr.of({ type: 'result' }).slice(0, 5).map((e) => ({ ...e }))
        assert.strict.deepEqual(rs, [
            { type: 'result', n: 1, ok: true, reason: 'ok', msgs: 0 },
            { type: 'result', n: 2, ok: true, reason: 'ok', msgs: 1 },
            { type: 'result', n: 3, ok: false, reason: 'invalid' },
            { type: 'result', n: 4, ok: false, reason: 'error' },
            { type: 'result', n: 5, ok: true, reason: 'ok', msgs: 0 },
        ])
        let seq = tr.of((e) => e.type === 'result' || (e.type === 'emit' && e.name !== 'error')).map((e) => (e.type === 'result' ? `result${e.n}` : e.name))
        assert.strict.deepEqual(seq.slice(0, 9), ['result1', 'openOnce', 'open', 'result2', 'missed', 'broadcast', 'result3', 'result4', 'result5'])
        assert.strict.deepEqual(seq.slice(9), ['open', 'result6']) //第2輪仍成功者不發出open, 失敗後再成功才發出
    })

    //report: 使用端之監聽器拋錯, w-serv-broadcast改以error事件通報(本套件原樣交還其report事件)
    it('使用端之監聽器拋錯時: 前端仍以error事件通報, report事件原樣交還', async function() {
        this.timeout(60000)
        let tr = genTracer()
        let { cl } = linkCtl()
        let log = run(cl, { ...extraHooks(), onTrace: tr.onTrace })
        log.cl.on('openOnce', () => {
            throw new Error('listener boom')
        })
        let e = await tr.wait({ type: 'report' })
        assert.strict.deepEqual({ ...e }, { type: 'report', src: 'listener', msg: 'listener of event[openOnce] error', via: 'event', name: 'openOnce' })
        assert.strict.equal(log.rawErrors.some((v) => v && v.msg === 'listener of event[openOnce] error'), true)
        let d = await tr.wait({ type: 'deliver', name: 'openOnce' })
        assert.strict.equal(d.ok, false, 'deliver之ok為監聽器是否皆未拋錯')
        log.cl.clearBroadcast()
        log.cl.clearSync()
    })

})
