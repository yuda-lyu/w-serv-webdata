import assert from 'assert/strict'
import fs from 'fs'
import v8 from 'v8'
import vm from 'vm'
import { mock } from 'node:test'
import evem from 'wsemi/src/evem.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import WServWebdataServer from '../src/WServWebdataServer.mjs'
import genPollingGate from '../src/genPollingGate.mjs'
import { flush } from './tools/tracer.mjs'
import { sendPoll, waitReply, out, deny, genMk, captureConsole, advance } from './tools/serverHarness.mjs'
import './tools/monoFollowDate.mjs'


//輪詢之身分綁定(clientId歸屬)之生命週期、匿名之改綁, 與同時在線數上限(opt.maxClients)
//  規格: genPollingGate之JSDoc〈匿名改綁〉〈綁定之生命週期〉; 規則帳本R17
//  w-serv-broadcast伺服端為真正者, 以假時鐘推進: 在線逾時固定10秒而每50毫秒偵測一次, 故離線落在最後放行後10000至約10050毫秒之間; 偵測離線之前後以1毫秒一格推進(見serverHarness之advance)
describe('unit-pollingBind', function() {

    //fdTmp, 本測試暫存檔之專用資料夾, 測完即刪
    let fdTmp = './test/_tmp/unit-pollingBind'

    //cleans, 測完須停止之伺服端(真實時鐘之案)
    let cleans = []

    before(function() {
        fs.mkdirSync(fdTmp, { recursive: true })
    })

    after(function() {
        for (let f of cleans) {
            f()
        }
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    let mkBase = genMk(WServWebdataServer, `${fdTmp}/tableTags.json`, cleans)

    //T0, 假時鐘之起點
    let T0 = 1000000

    //withMock, 於假時鐘內執行; 其間所建之伺服端於還原時鐘之前停止
    let withMock = async (fn) => {
        mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: T0 })
        let n = cleans.length
        try {
            await fn()
        }
        finally {
            for (let f of cleans.splice(n)) {
                f()
            }
            mock.timers.reset()
        }
    }

    //getUserIdByToken, token即userId(空字串為匿名); slow:<毫秒>:<userId>為耗時之反查
    let getUserIdByToken = (token) => {
        let m = /^slow:(\d+):(.*)$/.exec(token)
        if (m) {
            return new Promise((resolve) => {
                setTimeout(() => resolve(m[2]), Number(m[1]))
            })
        }
        return token
    }

    //mk, 建立伺服端並記錄clientLeave之時刻
    let mk = (optExt = {}, inst) => {
        let r = mkBase({ getUserIdByToken, ...optExt }, inst)
        r.leaves = []
        r.s.on('clientLeave', (clientId) => {
            r.leaves.push({ clientId, t: Date.now() })
        })
        return r
    }

    //poll, 輪詢並回傳其回應
    let poll = async (s, clientId, token) => {
        let r = sendPoll(s, clientId, token)
        await flush()
        await flush()
        return out(r)
    }

    let pass = ['resolve', []]
    let denied = deny('[sys:polling] permission denied')
    let full = deny('[sys:polling] too many clients')

    //errOwner, 歸屬不符之error事件
    let errOwner = { msg: '[sys:polling] permission denied', err: 'clientId belongs to another userId' }

    //toLeave, 逐毫秒推進至clientId之第n次離線
    let toLeave = async (r, clientId, n = 1) => {
        for (let i = 0; i < 20000; i++) {
            if (r.leaves.filter((v) => v.clientId === clientId).length >= n) {
                return Date.now()
            }
            await advance(mock, 1, 1)
        }
        throw new Error(`clientLeave of ${clientId} not reached`)
    }

    describe('同時在線數上限(opt.maxClients)', function() {

        it('已滿額時第3個clientId不反查而被拒, error事件由w-serv-broadcast彙總為1則; 既有者不受影響, 有人離線後可進入', async function() {
            await withMock(async () => {
                let r = mk({ maxClients: 2 })
                let { s, errs, calls } = r
                assert.deepEqual(await poll(s, 'c1', 'u1'), pass)
                assert.deepEqual(await poll(s, 'c2', 'u2'), pass)
                let n = calls.user.length
                for (let i = 0; i < 3; i++) {
                    assert.deepEqual(await poll(s, 'c3', 'u3'), full)
                }
                assert.equal(calls.user.length, n, '滿額者不反查')
                await advance(mock, 5, 1)
                assert.deepEqual(errs, [], '不逐次發出事件')

                //既有者續輪詢不受影響, 其間彙總恰1則
                for (let i = 0; i < 6; i++) {
                    await advance(mock, 2000, 50)
                    assert.deepEqual(await poll(s, 'c1', 'u1'), pass)
                    assert.deepEqual(await poll(s, 'c2', 'u2'), pass)
                }
                assert.deepEqual(errs, [{ msg: '[sys:polling] too many clients', err: { maxClients: 2, rejected: 3 } }])

                //c2停送而離線後, 第3個可進入
                for (let i = 0; i < 5; i++) {
                    await advance(mock, 2000, 50)
                    assert.deepEqual(await poll(s, 'c1', 'u1'), pass)
                }
                await advance(mock, 100, 1)
                assert.deepEqual(r.leaves.map((v) => v.clientId), ['c2'])
                assert.deepEqual(await poll(s, 'c3', 'u3'), pass)
                assert.equal(errs.length, 1)
            })
        })

        //依據: 滿額一律由w-serv-broadcast判定, 本套件之關卡放行後仍可能被其拒絕而留有綁定; 該綁定滿10秒後他身分可用, 不隨checkTimeoutMs而變
        for (let checkTimeoutMs of [1000, 10000]) {
            it(`只剩一個名額而兩個反查同時在途(checkTimeoutMs為${checkTimeoutMs}): 恰一個進入, 被拒者有空名額且滿10秒後他身分可用`, async function() {
                await withMock(async () => {
                    let r = mk({ maxClients: 2, checkTimeoutMs })
                    let { s, errs } = r
                    assert.deepEqual(await poll(s, 'c0', 'u0'), pass)
                    await advance(mock, 5000, 50)
                    let a = sendPoll(s, 'c1', 'slow:20:u1')
                    let b = sendPoll(s, 'c2', 'slow:20:u2')
                    await advance(mock, 20, 1)
                    assert.deepEqual([out(a), out(b)], [pass, full])
                    let t0 = Date.now()
                    await advance(mock, 5100, 1) //c0離線, 有空名額
                    assert.deepEqual(r.leaves.map((v) => v.clientId), ['c0'])
                    assert.deepEqual(errs, [{ msg: '[sys:polling] too many clients', err: { maxClients: 2, rejected: 1 } }])
                    await advance(mock, 9999 - (Date.now() - t0), 1)
                    assert.deepEqual(await poll(s, 'c2', 'u3'), denied)
                    await advance(mock, 1, 1)
                    assert.deepEqual(await poll(s, 'c2', 'u3'), pass)
                })
            })
        }

        for (let [name, value, isLimit, n] of [['1', 1, true, 1], ['\'2\'', '2', true, 2], ['2147483647', 2147483647, false, 0], ['0', 0, false, 1], ['-1', -1, false, 1], ['1.5', 1.5, false, 1], ['2147483648', 2147483648, false, 1], ['\'x\'', 'x', false, 1], ['{}', {}, false, 1]]) {
            it(`maxClients為${name}: ${isLimit ? `至多${n}個` : (n === 0 ? '採用而3個皆可進入' : '取預設10000而3個皆可進入, opt.debug時提示1則')}`, async function() {
                getOptReader.resetWarned()
                let r = null
                let { logs } = await captureConsole(() => {
                    r = mk({ maxClients: value, debug: true })
                })
                let got = []
                for (let i = 0; i < 3; i++) {
                    got.push(out(await waitReply(sendPoll(r.s, `c${i}`, `u${i}`))))
                }
                assert.deepEqual(got, [0, 1, 2].map((i) => (isLimit && i >= n ? full : pass)))
                assert.deepEqual(logs, isLimit || n === 0 ? [] : [['warn', '[w-serv-webdata WServWebdataServer] invalid opt.maxClients: must be an integer from 1 to 2147483647, using default 10000']])
            })
        }

    })

    describe('綁定之建立與解除(w-serv-broadcast伺服端為真正者)', function() {

        it('時限後才得到之身分不綁定: 他身分立即可用', async function() {
            await withMock(async () => {
                let { s } = mk()
                let a = sendPoll(s, 'c1', 'slow:10500:u1')
                await advance(mock, 11000, 50)
                assert.deepEqual(out(a), denied)
                assert.deepEqual(await poll(s, 'c1', 'u2'), pass)
            })
        })

        it('偵測離線後、clientLeave派發之前原身分重新進入: 他身分被拒, 取不到給原身分之廣播', async function() {
            await withMock(async () => {
                let again = null
                let r = null
                r = mk({
                    onTrace: (e) => {
                        if (e.type === 'alive' && e.evType === 'leave' && again === null) {
                            again = sendPoll(r.s, 'c1', 'u1')
                        }
                    },
                })
                let { s, errs } = r
                assert.deepEqual(await poll(s, 'c1', 'u1'), pass)
                await advance(mock, 9900, 50)
                await advance(mock, 400, 1)
                assert.deepEqual(out(again), pass, '重新進入')
                assert.equal(r.leaves.length, 1)
                s.broadcast('for-u1')
                await advance(mock, 5, 1)
                assert.deepEqual(await poll(s, 'c1', 'u2'), denied)
                await advance(mock, 5, 1)
                assert.deepEqual(errs, [errOwner])
                assert.deepEqual(await poll(s, 'c1', 'u1'), ['resolve', [{ mode: 'broadcast', data: 'for-u1' }]])
            })
        })

        //依據: 重新進入後較早之在途反查才放行者被w-serv-broadcast拒絕, 但其放行時刻已計入綁定, 故他身分須等該次放行滿10秒(接受之限制)
        it('重新進入後, 較早之在途反查才放行而被w-serv-broadcast拒絕: 離線且距該次放行滿10秒後他身分可用', async function() {
            await withMock(async () => {
                let r = mk()
                let { s } = r
                await poll(s, 'c1', 'u1')
                await advance(mock, 9000, 50)
                let slow = sendPoll(s, 'c1', 'slow:3000:u1')
                await advance(mock, 1500, 1)
                assert.equal(r.leaves.length, 1)
                let t0 = Date.now()
                assert.deepEqual(await poll(s, 'c1', 'u1'), pass)
                await advance(mock, 1500, 1)
                assert.equal(slow.state, 'reject')
                await toLeave(r, 'c1', 2)
                await advance(mock, 11501 - (Date.now() - t0), 1)
                assert.deepEqual(await poll(s, 'c1', 'u2'), pass)
            })
        })

        it('使用端先註冊之clientEnter監聽拋錯: 在線者不失綁定', async function() {
            await withMock(async () => {
                let inst = evem()
                inst.on('clientEnter', () => {
                    throw new Error('user listener')
                })
                let { s } = mk({ checkTimeoutMs: 1000 }, inst)
                for (let i = 0; i < 8; i++) {
                    assert.deepEqual(await poll(s, 'c1', 'u1'), pass)
                    await advance(mock, 1900, 50)
                    assert.deepEqual(await poll(s, 'c1', 'u2'), denied)
                    await advance(mock, 100, 50)
                }
            })
        })

        it('使用端先註冊之clientLeave監聽拋錯: 離線者他身分可用', async function() {
            await withMock(async () => {
                let inst = evem()
                inst.on('clientLeave', () => {
                    throw new Error('user listener')
                })
                let { s } = mk({}, inst)
                assert.deepEqual(await poll(s, 'c1', 'u1'), pass)
                await advance(mock, 11000, 50)
                assert.deepEqual(await poll(s, 'c1', 'u2'), pass)
            })
        })

        for (let checkTimeoutMs of [1000, 10000, 60000]) {
            it(`正常離線(checkTimeoutMs為${checkTimeoutMs}): 在線期間他身分被拒, 收到clientLeave時他身分立即可用`, async function() {
                await withMock(async () => {
                    let r = mk({ checkTimeoutMs })
                    let { s } = r
                    for (let i = 0; i < 3; i++) {
                        assert.deepEqual(await poll(s, 'c1', 'u1'), pass)
                        await advance(mock, 2000, 50)
                    }
                    assert.deepEqual(await poll(s, 'c1', 'u2'), denied)
                    assert.deepEqual(await poll(s, 'c1', 'u1'), pass)
                    let t0 = Date.now()
                    await advance(mock, 9900, 50)
                    await advance(mock, 90, 1)
                    assert.deepEqual(await poll(s, 'c1', 'u2'), denied)
                    let ms = await toLeave(r, 'c1') - t0
                    assert.equal(ms >= 10000 && ms <= 10055, true, `離線於第${ms}毫秒`)
                    assert.deepEqual(await poll(s, 'c1', 'u2'), pass)
                })
            })
        }

        it('滿10秒而仍在線時他身分先輪詢過一次: 該次被拒, 距該次判定滿1000毫秒時放行', async function() {
            await withMock(async () => {
                let r = mk()
                let { s } = r
                assert.deepEqual(await poll(s, 'c1', 'u1'), pass)
                let t0 = Date.now()
                await advance(mock, 9900, 50)
                await advance(mock, 100, 1)
                assert.equal(Date.now() - t0, 10000)
                assert.deepEqual(s.getClients().map((v) => v.key), ['c1'])
                assert.deepEqual(await poll(s, 'c1', 'u2'), denied)
                await toLeave(r, 'c1')
                await advance(mock, 11000 - (Date.now() - t0), 1)
                assert.deepEqual(await poll(s, 'c1', 'u2'), pass)
            })
        })

        //固定種子之隨機交錯: 2個clientId, 身分為u1(半數)、u2、匿名, 反查耗時0至10040毫秒, 隨機之checkTimeoutMs、maxClients與會拋錯之監聽
        //  安全: 換身分而放行者(前一身分非匿名), 距前一身分最後一次得到回覆至少10000毫秒; 匿名改為有身分者為改綁, 不在此限而另計次數
        //  活性: 全部停送26秒後, 第三個身分皆可用
        it('隨機交錯100輪: 換身分者距前一身分最後放行至少10000毫秒, 停送後他身分皆可用', async function() {
            this.timeout(120000)
            let seed = 1
            let rnd = () => {
                seed = (seed * 1103515245 + 12345) % 2147483648
                return seed / 2147483648
            }
            let pick = (vs) => vs[Math.floor(rnd() * vs.length)]
            let stat = { nSwitch: 0, nRebind: 0, unsafe: [], stuck: [] }
            for (let round = 0; round < 100; round++) {
                await withMock(async () => {
                    let inst = evem()
                    if (pick([false, false, true])) {
                        for (let name of ['clientEnter', 'clientLeave']) {
                            inst.on(name, () => {
                                if (rnd() < 0.5) {
                                    throw new Error('user listener')
                                }
                            })
                        }
                    }
                    let opt = { checkTimeoutMs: pick([1, 500, 3000, 10000, 60000]), maxClients: pick([1, 2, 10000]) }
                    let { s } = mk(opt, inst)
                    let last = {}
                    let send = (clientId, userId, ms) => {
                        let r = sendPoll(s, clientId, ms === 0 ? userId : `slow:${ms}:${userId}`)
                        r.done.then(() => {
                            if (r.state !== 'resolve') {
                                return
                            }
                            let p = last[clientId]
                            let t = Date.now()
                            if (p && p.userId !== userId && p.userId === '') {
                                stat.nRebind++
                            }
                            else if (p && p.userId !== userId) {
                                stat.nSwitch++
                                if (t - p.t < 10000) {
                                    stat.unsafe.push({ round, ...opt, clientId, from: p, to: { userId, t } })
                                }
                            }
                            last[clientId] = { userId, t }
                        })
                        return r
                    }
                    for (let i = 0; i < 60; i++) {
                        send(pick(['a', 'b']), pick(['u1', 'u1', 'u2', '']), pick([0, 0, 0, 1, 40, 700, 2900, 9990, 10040]))
                        let ms = pick([0, 1, 3, 50, 1000, 5000, 9999, 10049, 10051])
                        if (ms > 100) {
                            await advance(mock, ms - 60, 200)
                            await advance(mock, 60, 3)
                        }
                        else {
                            await advance(mock, ms, 1)
                        }
                        await flush()
                    }
                    await advance(mock, 26000, 200)
                    for (let clientId of ['a', 'b']) {
                        let r = send(clientId, 'u9', 0)
                        await flush()
                        await flush()
                        if (r.state !== 'resolve') {
                            stat.stuck.push({ round, ...opt, clientId, value: r.value })
                        }
                        await advance(mock, 11200, 200)
                    }
                })
            }
            assert.deepEqual(stat.unsafe, [])
            assert.deepEqual(stat.stuck, [])
            assert.equal(stat.nSwitch > 0 && stat.nRebind > 0, true, `換身分${stat.nSwitch}次, 匿名改綁${stat.nRebind}次`)
        })

    })

    describe('匿名之綁定可由有身分者改綁(公開輪詢)', function() {

        for (let [name, token] of [['空token', ''], ['未帶token鍵', undefined]]) {
            it(`匿名(${name})放行後以同一clientId帶token輪詢: 立即放行並取得期間之廣播; 其後他身分與匿名皆被拒, 原身分照常`, async function() {
                await withMock(async () => {
                    let { s, errs } = mk()
                    assert.deepEqual(await poll(s, 'c1', token), pass)
                    await advance(mock, 5, 1)
                    s.broadcast('pub')
                    await advance(mock, 5, 1)
                    assert.deepEqual(await poll(s, 'c1', 'u1'), ['resolve', [{ mode: 'broadcast', data: 'pub' }]])
                    await advance(mock, 5, 1)
                    assert.deepEqual(errs, [])
                    assert.deepEqual(await poll(s, 'c1', 'u2'), denied)
                    assert.deepEqual(await poll(s, 'c1', ''), denied)
                    assert.deepEqual(await poll(s, 'c1', undefined), denied)
                    assert.deepEqual(await poll(s, 'c1', 'u1'), pass)
                    await advance(mock, 5, 1)
                    assert.deepEqual(errs, [errOwner, errOwner, errOwner])
                })
            })
        }

        //依據: 匿名者持續輪詢(每次距上次放行未滿10秒)者, 其綁定之序號為建立當時者, 其後進入之有身分輪詢不因匿名者於反查期間再次輪詢而被拒
        for (let [ms, msAnon] of [[300, 100], [3000, 1000]]) {
            it(`匿名者每${msAnon}毫秒輪詢而有身分者之反查需${ms}毫秒: 有身分者第一輪即放行, 其後匿名者被拒`, async function() {
                await withMock(async () => {
                    let { s, errs } = mk()
                    assert.deepEqual(await poll(s, 'c1', undefined), pass)
                    await advance(mock, 50, 10)
                    let slow = sendPoll(s, 'c1', `slow:${ms}:u1`)
                    for (let i = 0; i < 2; i++) {
                        await advance(mock, msAnon, 10)
                        assert.deepEqual(await poll(s, 'c1', undefined), pass, `反查期間匿名之第${i + 1}次`)
                    }
                    assert.equal(slow.state, 'pending') //前提: 匿名者之輪詢皆在反查期間
                    await advance(mock, msAnon + 20, 10)
                    assert.deepEqual(out(slow), pass)
                    assert.deepEqual(errs, [])
                    assert.deepEqual(await poll(s, 'c1', undefined), denied)
                    assert.deepEqual(await poll(s, 'c1', 'u1'), pass)
                })
            })
        }

        it('較早之匿名在途反查於改綁之後才得結果: 該匿名者被拒, 綁定仍為有身分者', async function() {
            await withMock(async () => {
                let { s, errs } = mk()
                assert.deepEqual(await poll(s, 'c1', ''), pass)
                let slow = sendPoll(s, 'c1', 'slow:300:')
                await advance(mock, 100, 10)
                assert.deepEqual(await poll(s, 'c1', 'u1'), pass)
                await advance(mock, 400, 10)
                assert.deepEqual(out(slow), denied)
                assert.deepEqual(await poll(s, 'c1', 'u1'), pass)
                assert.deepEqual(errs, [errOwner])
            })
        })

        it('未公開輪詢者: 匿名被拒而不綁定, 有身分者立即可用', async function() {
            await withMock(async () => {
                let { s, errs } = mk({ sysFuncsPublic: ['[sys:getFuncList]'] })
                assert.deepEqual(await poll(s, 'c1', ''), denied)
                assert.deepEqual(await poll(s, 'c1', undefined), denied)
                assert.deepEqual(s.getClients(), [])
                assert.deepEqual(await poll(s, 'c1', 'u1'), pass)
                await advance(mock, 5, 1)
                assert.deepEqual(errs, [{ msg: '[sys:polling] permission denied', err: 'empty userId' }, { msg: '[sys:polling] permission denied', err: 'empty userId' }])
            })
        })

    })

    describe('關卡單元(注入hasClient, 假Date)', function() {

        //mkGate, 建立關卡: online為在線之clientId, n為hasClient之呼叫次數(一次判定只逐一查詢滿10秒之綁定, 故等於各次判定所查之筆數和), p(clientId, userId)輪詢(token即userId)並得是否放行; 被拒者之回傳值須恰為歸屬不符之描述
        let mkGate = (opt = {}) => {
            let g = { online: new Set(), n: 0 }
            g.gate = genPollingGate({
                getUserIdByToken: async (token) => token,
                isPublic: false,
                hasClient: (clientId) => {
                    g.n++
                    return g.online.has(clientId)
                },
                ...opt,
            })
            g.p = async (clientId, userId) => {
                let r = await g.gate.verifyPolling({ clientId, __sysToken__: userId })
                assert.equal(r === true || r === 'clientId belongs to another userId', true, String(r))
                return r === true
            }
            return g
        }

        let withDate = async (fn, now = T0) => {
            mock.timers.enable({ apis: ['Date'], now })
            try {
                await fn((ms) => mock.timers.tick(ms))
            }
            finally {
                mock.timers.reset()
            }
        }

        for (let checkTimeoutMs of [undefined, 1, 50, 3000, 10000, 60000]) {
            it(`不在線之占用(checkTimeoutMs為${checkTimeoutMs}): 第9999毫秒拒, 第10000毫秒放行`, async function() {
                await withDate(async (tick) => {
                    let { p } = mkGate(checkTimeoutMs === undefined ? {} : { checkTimeoutMs })
                    assert.equal(await p('c', 'u1'), true)
                    tick(9999)
                    assert.equal(await p('c', 'u2'), false)
                    tick(1)
                    assert.equal(await p('c', 'u2'), true)
                })
            })
        }

        it('原身分續輪詢者自其最後放行起算; 被拒者不延長占用', async function() {
            await withDate(async (tick) => {
                let { p } = mkGate()
                await p('c', 'u1')
                tick(5000)
                assert.equal(await p('c', 'u1'), true)
                tick(9999)
                assert.equal(await p('c', 'u2'), false)
                tick(1)
                assert.equal(await p('c', 'u2'), true)
            })
            await withDate(async (tick) => {
                let { p } = mkGate()
                await p('c', 'u1')
                let rs = []
                for (let i = 0; i < 10; i++) {
                    tick(1000)
                    rs.push(await p('c', 'u2'))
                }
                assert.deepEqual(rs, [...Array(9).fill(false), true])
            })
        })

        it('滿10秒而仍在線: 不解除, 判定1次; 其後離線, 距該次判定999毫秒拒而不判定, 1000毫秒放行', async function() {
            await withDate(async (tick) => {
                let g = mkGate()
                await g.p('c', 'u1')
                g.online.add('c')
                g.n = 0
                tick(10000)
                assert.deepEqual([await g.p('c', 'u2'), g.n], [false, 1])
                g.online.delete('c')
                tick(999)
                assert.deepEqual([await g.p('c', 'u2'), g.n], [false, 1])
                tick(1)
                assert.deepEqual([await g.p('c', 'u2'), g.n], [true, 2])
            })
        })

        it('判定由另一clientId之輪詢觸發者同: 距該次判定999毫秒拒而不判定, 1000毫秒放行', async function() {
            await withDate(async (tick) => {
                let g = mkGate()
                await g.p('c1', 'u1')
                await g.p('c2', 'u1')
                g.online.add('c1')
                g.n = 0
                tick(10000)
                assert.deepEqual([await g.p('c2', 'u2'), g.n], [true, 2]) //c1、c2皆滿10秒, 各查1筆
                g.online.delete('c1')
                tick(999)
                assert.deepEqual([await g.p('c1', 'u2'), g.n], [false, 2])
                tick(1)
                assert.deepEqual([await g.p('c1', 'u2'), g.n], [true, 3]) //c2已改綁而未滿10秒, 不查
            })
        })

        for (let isOnline of [false, true]) {
            it(`300個clientId每毫秒放行一個而各於恰滿10秒時由他身分輪詢(${isOnline ? '皆仍在線' : '皆已離線'}): 恰判定1次而只查當時滿10秒之1筆; 距該次判定滿1000毫秒後再判定亦恰1次, 滿10秒者各查1筆`, async function() {
                await withDate(async (tick) => {
                    let g = mkGate()
                    for (let i = 0; i < 300; i++) {
                        await g.p(`c${i}`, 'u1')
                        if (isOnline) {
                            g.online.add(`c${i}`)
                        }
                        tick(1)
                    }
                    g.n = 0
                    tick(9700)
                    let nPass = 0
                    for (let i = 0; i < 300; i++) {
                        nPass += await g.p(`c${i}`, 'u2') ? 1 : 0
                        tick(1)
                    }
                    assert.deepEqual([g.n, nPass], [1, isOnline ? 0 : 1])
                    tick(700)
                    g.n = 0
                    nPass = 0
                    for (let i = 0; i < 300; i++) {
                        nPass += await g.p(`c${i}`, 'u2') ? 1 : 0
                    }
                    assert.deepEqual([g.n, nPass], isOnline ? [300, 0] : [299, 300]) //已離線者之第1個已於前次改綁而未滿10秒
                })
            })
        }

        it('系統時間往回調1小時: 往回調前後放行而離線者, 皆於其後滿10秒可由他身分使用, 殘留照常清除', async function() {
            await withDate(async (tick) => {
                let g = mkGate()
                tick(4000000)
                await g.p('c1', 'u1')
                tick(5000)
                mock.timers.setTime(Date.now() - 3600000)
                assert.equal(await g.p('c1', 'u2'), false)
                await g.p('c2', 'u1')
                await g.p('c4', 'u1')
                tick(9999)
                assert.deepEqual([await g.p('c1', 'u2'), await g.p('c2', 'u2')], [false, false])
                tick(1)
                assert.deepEqual([await g.p('c1', 'u2'), await g.p('c2', 'u2')], [true, true])

                //殘留清除: 逾期而不在線之c4於建立新綁定時已刪, 其後改回報在線亦不影響他身分
                tick(20000)
                await g.p('c3', 'u1')
                g.online.add('c4')
                assert.equal(await g.p('c4', 'u2'), true)
            })
        })

        it('往回調之前仍在線者於往回調之後亦不被取代: 往回調後滿10秒而仍在線者拒絕', async function() {
            await withDate(async (tick) => {
                let g = mkGate()
                tick(4000000)
                await g.p('c1', 'u1')
                g.online.add('c1')
                mock.timers.setTime(Date.now() - 3600000)
                assert.equal(await g.p('c1', 'u2'), false)
                tick(10000)
                assert.equal(await g.p('c1', 'u2'), false)
                assert.equal(await g.p('c1', 'u1'), true)
            })
        })

        it('原身分於滿10秒後續輪詢: 不判定即放行並重新起算', async function() {
            await withDate(async (tick) => {
                let g = mkGate()
                await g.p('c', 'u1')
                g.n = 0
                tick(20000)
                assert.deepEqual([await g.p('c', 'u1'), g.n], [true, 0])
                assert.deepEqual([await g.p('c', 'u2'), g.n], [false, 0])
            })
        })

        it('殘留清理: 連續50個新clientId之間至多判定1次, 逾期而不在線者已刪(其後改回報在線, 他身分仍可用)', async function() {
            await withDate(async (tick) => {
                let g = mkGate()
                await g.p('c1', 'u1')
                tick(10000)
                g.n = 0
                for (let i = 0; i < 50; i++) {
                    await g.p(`n${i}`, 'u1')
                }
                assert.equal(g.n, 1)
                g.online.add('c1')
                assert.deepEqual([await g.p('c1', 'u2'), g.n], [true, 1])
            })
        })

        //依據: 在途之反查各有一筆停止用之紀錄, 反查結束即移除, 不隨輪詢次數累積(rulebook R29). 該紀錄不對外, 以回收後之堆積增量驗證: 移除者每次約0位元組, 不移除者約500位元組
        it('反查結束後不留紀錄: 連續5000次輪詢後之堆積增量平均每次不滿200位元組', async function() {
            v8.setFlagsFromString('--expose-gc')
            let gc = vm.runInNewContext('gc')
            let heap = async () => {
                for (let i = 0; i < 3; i++) {
                    await new Promise((resolve) => setImmediate(resolve))
                    gc()
                }
                return process.memoryUsage().heapUsed
            }
            let g = mkGate()
            let go = async (n) => {
                for (let i = 0; i < n; i++) {
                    await g.p('c', 'u1')
                }
            }
            await go(500) //先執行數次, 使函數編譯等一次性之配置不計入
            let h0 = await heap()
            await go(5000)
            let per = (await heap() - h0) / 5000
            assert.equal(per < 200, true, `每次${Math.round(per)}位元組`)
            assert.equal(await g.p('c', 'u1'), true) //關卡仍在使用, 其狀態未被整體回收
        })

        it('匿名改綁(公開): 不判定即改綁, 其後他身分與匿名皆拒; 10秒自改綁時起算', async function() {
            await withDate(async (tick) => {
                let g = mkGate({ isPublic: true })
                assert.equal(await g.p('c', ''), true)
                g.n = 0
                tick(9000)
                assert.deepEqual([await g.p('c', 'u1'), await g.p('c', 'u2'), await g.p('c', ''), await g.p('c', 'u1'), g.n], [true, false, false, true, 0])
                tick(9999)
                assert.equal(await g.p('c', 'u2'), false)
                tick(1)
                assert.equal(await g.p('c', 'u2'), true)
            })
        })

        //依據: 匿名之綁定只准由進入關卡晚於其序號之有身分輪詢改綁; 序號於綁定建立時取得, 同身分刷新者距上次放行未滿10秒即沿用, 滿10秒則取新序號
        //  較早進入而反查較慢者完成時, 該clientId可能已由後來之匿名者使用中, 改綁會使在線者之後續輪詢被拒
        //不推進時刻之案: 先後須以進入之次序判定, 同一毫秒內亦須可分
        //slow與slowAnon之反查於測試指定時才完成: enter使有身分者進入關卡, kpDone['slowAnon']('')使匿名者之反查完成
        let kpSeize = [
            ['匿名首次綁定於其進入之後', async ({ g, enter }) => {
                enter()
                assert.equal(await g.p('c', ''), true)
            }, false],
            ['匿名者較早進入而其綁定於有身分者進入之後才建立', async ({ g, enter, kpDone }) => {
                let r = g.p('c', 'slowAnon')
                enter()
                kpDone['slowAnon']('')
                assert.equal(await r, true)
            }, false],
            ['匿名之綁定於其進入之前建立而未再刷新', async ({ g, enter }) => {
                assert.equal(await g.p('c', ''), true)
                enter()
            }, true],
            ['匿名之綁定於其進入之前建立, 其後刷新(同一毫秒內)', async ({ g, enter }) => {
                assert.equal(await g.p('c', ''), true)
                enter()
                assert.equal(await g.p('c', ''), true)
            }, true],
            ['匿名之綁定於其進入之前建立, 其後兩次刷新各距上次放行9999毫秒', async ({ g, enter, tick }) => {
                assert.equal(await g.p('c', ''), true)
                enter()
                for (let i = 0; i < 2; i++) {
                    tick(9999)
                    assert.equal(await g.p('c', ''), true)
                }
            }, true],
            ['匿名之綁定於其進入之前建立, 其後刷新時距上次放行滿10000毫秒', async ({ g, enter, tick }) => {
                assert.equal(await g.p('c', ''), true)
                enter()
                tick(10000)
                assert.equal(await g.p('c', ''), true)
            }, false],
        ]
        for (let [name, play, isPass] of kpSeize) {
            it(`有身分者之反查較慢, ${name}: ${isPass ? '放行並改綁' : '該次拒絕而匿名者照常, 其後進入者即放行並改綁'}`, async function() {
                await withDate(async (tick) => {
                    let kpDone = {}
                    let g = mkGate({
                        isPublic: true,
                        getUserIdByToken: (token) => {
                            if (!token.startsWith('slow')) {
                                return token
                            }
                            return new Promise((resolve) => {
                                kpDone[token] = resolve
                            })
                        },
                    })
                    let r = null
                    let enter = () => {
                        r = g.p('c', 'slow')
                    }
                    await play({ g, enter, tick, kpDone })
                    assert.equal(typeof kpDone.slow, 'function') //前提: 反查在途
                    kpDone.slow('u1')
                    assert.equal(await r, isPass)
                    if (!isPass) {
                        assert.equal(await g.p('c', ''), true)
                        assert.equal(await g.p('c', 'u1'), true)
                    }
                    assert.deepEqual([await g.p('c', ''), await g.p('c', 'u2'), await g.p('c', 'u1')], [false, false, true])
                    assert.equal(g.n, 0) //改綁與拒絕皆不查詢在線, 首次綁定時之清理亦無滿10秒者可查
                })
            })
        }

        it('原身分離線後, 匿名者接手而在線, 原身分較早送出之慢反查才完成: 該次拒絕, 匿名者每輪照常; 有身分者之綁定不受此規則影響', async function() {
            await withDate(async (tick) => {
                let resolves = []
                let g = mkGate({
                    isPublic: true,
                    getUserIdByToken: (token) => {
                        return token === 'slow' ? new Promise((resolve) => resolves.push(resolve)) : token
                    },
                })
                assert.equal(await g.p('c', 'u1'), true)
                tick(1000)
                let r1 = g.p('c', 'slow')
                let r2 = g.p('d', 'slow')
                tick(9100)
                assert.equal(await g.p('c', ''), true) //u1滿10秒且不在線, 由匿名者接手
                assert.equal(await g.p('d', 'u1'), true) //另一clientId由同一身分之較晚輪詢綁定
                g.online.add('c')
                g.online.add('d')
                tick(400)
                resolves[0]('u1')
                resolves[1]('u1')
                assert.equal(await r1, false)
                assert.equal(await r2, true, '同身分者不論進入之先後皆放行')
                for (let i = 0; i < 8; i++) {
                    tick(2000)
                    assert.equal(await g.p('c', ''), true, `第${i}輪`)
                }
                assert.equal(await g.p('c', 'u1'), true)
            })
        })

        it('停止: 在途之反查得stopped, 其後一律stopped; 回傳物件恰有verifyPolling、stop、isStopped', async function() {
            let n = 0
            let gate = genPollingGate({
                getUserIdByToken: (token) => {
                    n++
                    return token === 'slow' ? new Promise(() => {}) : token
                },
                isPublic: false,
            })
            assert.deepEqual(Object.keys(gate).sort(), ['isStopped', 'stop', 'verifyPolling'])
            let a = gate.verifyPolling({ clientId: 'c', __sysToken__: 'slow' })
            let b = gate.verifyPolling({ clientId: 'd', __sysToken__: 'slow' })
            await flush()
            assert.equal(gate.isStopped(), false)
            gate.stop()
            assert.equal(gate.isStopped(), true)
            assert.deepEqual(await Promise.all([a, b]), ['stopped', 'stopped'])
            assert.equal(await gate.verifyPolling({ clientId: 'c', __sysToken__: 'u1' }), 'stopped')
            assert.equal(n, 3)
        })

    })

})
