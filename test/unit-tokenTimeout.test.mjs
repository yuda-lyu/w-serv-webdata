import assert from 'assert/strict'
import WServWebdataClient from '../src/WServWebdataClient.mjs'
import { genRun, linkCtl, linkSig, drain } from './tools/clientHarness.mjs'
import { countTimers, watchUnhandled } from './tools/serverHarness.mjs'


//前端取得token之時限(tokenTimeoutMs): 輪詢由w-serv-broadcast前端執行, 本套件之函數呼叫($fapi與自身之請求)以同一值限時
//  規格: WServWebdataClient之JSDoc〈opt.tokenTimeoutMs〉, 規則帳本R34
describe('unit-tokenTimeout', function() {

    let cleans = []
    let run = genRun(WServWebdataClient, cleans)

    let stop = () => {
        for (let f of cleans.splice(0)) {
            f()
        }
    }

    afterEach(stop)

    let LIST = '[sys:getFuncList]'
    let POLL = '[sys:polling]'
    let funcs = ['tabA.select', 'tabA.save']

    //genToken, 可切換之getToken: 預設同步回傳'tok-default'; hang為true時回傳由測試決定何時結束之Promise(記入holds)
    let genToken = () => {
        let g = { hang: false, token: 'tok-default', holds: [] }
        g.getToken = () => {
            if (!g.hang) {
                return g.token
            }
            return new Promise((resolve, reject) => {
                g.holds.push({ resolve, reject })
            })
        }
        return g
    }

    //boot, 建立前端並完成首次同步
    let boot = async (g, opt = {}, link = linkCtl({ funcs })) => {
        let log = run(link.cl, { getToken: g.getToken, ...opt })
        await log.tr.wait({ type: 'hook', name: 'recvData' })
        await drain()
        assert.deepEqual(log.errors, [])
        return { log, link }
    }

    //genStop, 於getToken之內呼叫log.cl[k]一次而停止, 其時機由ctl.isStop決定; 該次起之token由g.holds決定
    let genStop = (g, k) => {
        let ctl = { isStop: false, log: null }
        ctl.getToken = () => {
            if (ctl.isStop) {
                ctl.isStop = false
                g.hang = true
                ctl.log.cl[k]()
            }
            return g.getToken()
        }
        return ctl
    }

    //isTimeout, 固定訊息之錯誤
    let isTimeout = (err) => {
        return err instanceof Error && err.message === 'getToken timeout' && Object.keys(err).length === 0
    }

    it('使用端呼叫之函數: 逾時以固定訊息拒絕, 不送出, 不另發error; 其後取得token者照常', async function() {
        let g = genToken()
        let { log, link } = await boot(g, { tokenTimeoutMs: 30 })
        g.hang = true
        let reasons = await watchUnhandled(async () => {
            await assert.rejects(log.fapi.tabA.save(1), isTimeout)
            g.holds[0].resolve('tok-late') //逾時後才得到者不使用
            await assert.rejects(log.fapi.tabA.save(2), isTimeout)
            g.holds[1].reject(new Error('late-reject'))
            await drain()
        })
        assert.deepEqual([reasons, link.sent.filter((v) => v === 'tabA.save'), log.errors], [[], [], []])
        g.hang = false
        assert.deepEqual(await log.fapi.tabA.save(3), [{ id: 'row-of-tabA.save' }])
    })

    for (let [name, trigger] of [['輪詢成功', () => {}], ['open', (log) => log.cl.emit('open')]]) {
        it(`本套件自身之請求: 逾時發出一則error而不送出, 於下一次${name}再做`, async function() {
            let g = genToken()
            let n = 0
            let link = linkCtl({ funcs })
            let log = run(link.cl, {
                tokenTimeoutMs: 30,
                getToken: () => {
                    n++
                    g.hang = n === 2 //第1次為首輪輪詢, 第2次為取函數清單
                    return g.getToken()
                },
            })
            await log.tr.wait({ type: 'error' })
            await drain()
            assert.equal(isTimeout(log.rawErrors[0]), true)
            assert.deepEqual([link.sent.filter((v) => v !== POLL), log.hooks.getServerMethods], [[], 0])
            trigger(log)
            await log.tr.wait({ type: 'hook', name: 'recvData' })
            assert.deepEqual([link.sent.filter((v) => v === LIST).length, log.hooks.getServerMethods, log.errors.length], [1, 1, 1])
        })
    }

    it('逾時後才得到之token仍列入遮罩: 其後之錯誤含該字串者以***取代', async function() {
        let g = genToken()
        let fail = {}
        let { log } = await boot(g, { tokenTimeoutMs: 30 }, linkCtl({ funcs, fail }))
        fail['tabA.save'] = 'denied late-9f3c-token'
        await assert.rejects(log.fapi.tabA.save(), (err) => err === 'denied late-9f3c-token') //對照: 尚未得知者
        g.hang = true
        await assert.rejects(log.fapi.tabA.save(), isTimeout)
        g.holds[0].resolve('late-9f3c-token')
        await drain()
        g.hang = false
        await assert.rejects(log.fapi.tabA.save(), (err) => err === 'denied ***')
    })

    it('逾時之訊息不經遮罩: token恰為訊息中之字詞者亦為原文', async function() {
        let g = genToken()
        g.token = 'timeout'
        let { log } = await boot(g, { tokenTimeoutMs: 30 })
        g.hang = true
        await assert.rejects(log.fapi.tabA.save(), isTimeout)
    })

    it('getToken自身之拒絕照原值交出, 不改為逾時之訊息', async function() {
        let g = genToken()
        let { log } = await boot(g, { tokenTimeoutMs: 1000 })
        let err = Object.assign(new Error('timeout[5ms]'), { code: 'TIMEOUT' })
        g.hang = true
        let pm = log.fapi.tabA.save()
        g.holds[0].reject(err)
        await assert.rejects(pm, (e) => e === err)
    })

    it('時限之值: 預設10000, 無效取預設, 數字字串轉為數值; 輪詢與本套件之函數呼叫同一值, 同步之token不起計時器', async function() {
        let max = 2147483647
        for (let [value, ms] of [[undefined, 10000], [null, 10000], [0, 10000], [-1, 10000], [1.5, 10000], ['x', 10000], [max + 1, 10000], [Infinity, 10000], [true, 10000], [1, 1], ['777', 777], [max, max]]) {
            let g = genToken()
            let isAsync = false
            let { log } = await boot({ getToken: () => (isAsync ? Promise.resolve('tok') : 'tok') }, { tokenTimeoutMs: value })
            log.cl.clearBroadcast() //停止輪詢, 使其計時器不混入下方所記錄者; 使用端之請求不受影響
            let orig = globalThis.setTimeout
            let msAll = []
            globalThis.setTimeout = function(fn, t, ...args) {
                msAll.push(t)
                return orig.call(this, fn, t, ...args)
            }
            try {
                await log.fapi.tabA.save()
                assert.deepEqual(msAll.filter((v) => v !== 5), [], `sync ${String(value)}`) //5為假通訊層之回應延遲
                isAsync = true
                await log.fapi.tabA.save()
                assert.deepEqual(msAll.filter((v) => v !== 5), [ms], `own ${String(value)}`)
                msAll.length = 0
                let log2 = run(linkCtl({ funcs }).cl, { getToken: g.getToken, tokenTimeoutMs: value })
                await log2.tr.wait({ type: 'result' })
                assert.equal(msAll.includes(ms), true, `polling ${String(value)}`)
            }
            finally {
                globalThis.setTimeout = orig
                stop()
            }
        }
    })

    it('取得token後即清除時限之計時器', async function() {
        let g = genToken()
        let { log } = await boot(g, { tokenTimeoutMs: 60000 })
        let n0 = countTimers()
        g.hang = true
        let pm = log.fapi.tabA.save()
        assert.equal(countTimers(), n0 + 1)
        g.holds[0].resolve('tok-1')
        await pm
        assert.equal(countTimers(), n0)
    })

    for (let k of ['clearBroadcast', 'clearSync']) {
        it(`${k}: 本套件自身之請求等待token期間停止者立即結束, 不送出、不發error、不留計時器; 使用端之請求不受影響`, async function() {
            let g = genToken()
            let { log, link } = await boot(g, { tokenTimeoutMs: 60000 }, linkSig({ funcs }))
            let n0 = countTimers()
            g.hang = true
            let pm = log.fapi.tabA.save()
            log.cl.emit('missed')
            await drain()
            assert.deepEqual([g.holds.length, countTimers()], [2, n0 + 2])
            let reasons = await watchUnhandled(async () => {
                log.cl[k]()
                await drain()
                assert.equal(countTimers(), n0 + 1 - (k === 'clearBroadcast' ? 1 : 0)) //只餘使用端之請求; clearBroadcast另停止輪詢
                g.holds[1].resolve('tok-late')
                g.holds[0].resolve('tok-user')
                assert.deepEqual(await pm, [{ id: 'row-of-tabA.save' }])
            })
            assert.deepEqual([reasons, log.errors, link.sent.filter((v) => v === LIST).length], [[], [], 1])
        })

        for (let [name, end] of [['不結束', () => {}], ['其後拒絕', (h) => h.reject(new Error('late-reject'))], ['其後得到token', (h) => h.resolve('late-9f3c-token')]]) {
            it(`${k}: 本套件自身之請求於getToken之內停止而所回傳之Promise${name}: 立即結束, 不送出、不發error、不留計時器, 無未處理之拒絕`, async function() {
                let g = genToken()
                let fail = {}
                let ctl = genStop(g, k)
                let { log, link } = await boot(ctl, { tokenTimeoutMs: 60000 }, linkSig({ funcs, fail }))
                ctl.log = log
                let n0 = countTimers()
                ctl.isStop = true
                let reasons = await watchUnhandled(async () => {
                    log.cl.emit('missed')
                    await drain()
                    assert.equal(g.holds.length, 1) //前提: 本套件之請求已呼叫getToken
                    assert.equal(countTimers(), n0 - (k === 'clearBroadcast' ? 1 : 0)) //clearBroadcast另停止輪詢
                    end(g.holds[0])
                    await drain()
                })
                assert.deepEqual([reasons, log.errors, link.sent.filter((v) => v === LIST).length], [[], [], 1])
                g.hang = false
                fail['tabA.save'] = 'denied late-9f3c-token'
                await assert.rejects(log.fapi.tabA.save(), (err) => err === (name === '其後得到token' ? 'denied ***' : 'denied late-9f3c-token')) //停止後才得到之token仍列入遮罩, 供使用端其後之請求
            })
        }

        it(`${k}: 使用端之請求於getToken之內停止: 仍等待其token而帶之送出`, async function() {
            let g = genToken()
            let ctl = genStop(g, k)
            let { log, link } = await boot(ctl, { tokenTimeoutMs: 60000 })
            ctl.log = log
            ctl.isStop = true
            let pm = log.fapi.tabA.save()
            assert.equal(g.holds.length, 1) //前提: 該請求已呼叫getToken
            await drain()
            assert.equal(link.sent.includes('tabA.save'), false)
            g.holds[0].resolve('tok-user')
            assert.deepEqual(await pm, [{ id: 'row-of-tabA.save' }])
            assert.equal(link.inputs[link.sent.indexOf('tabA.save')].__sysToken__, 'tok-user')
        })
    }

})
