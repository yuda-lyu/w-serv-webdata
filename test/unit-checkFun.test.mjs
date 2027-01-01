import assert from 'assert/strict'
import fs from 'fs'
import { mock } from 'node:test'
import evem from 'wsemi/src/evem.mjs'
import WServWebdataServer from '../src/WServWebdataServer.mjs'
import WServWebdataServerExec from '../src/WServWebdataServerExec.mjs'
import genPollingGate from '../src/genPollingGate.mjs'
import { flush, drain } from './tools/tracer.mjs'
import { send, sendExec, sendPoll, waitReply, out, ok, fail, deny, plainErr, errLike, genMk, nCalls, countTimers, watchUnhandled } from './tools/serverHarness.mjs'
import './tools/monoFollowDate.mjs'


//使用端之檢查函數與後端函數(getUserIdByToken、authorizeExec、operOrm、kpFunExt)之失敗處置: 時限、反查結果之型別、對遠端之固定訊息、error事件, 以及token長度上限
//  規格: 主控規格〈服務端之檢測原則〉(檢查須有時限、結果型別不符即拒、對遠端只回固定訊息而詳情入error事件); 規則帳本R7、R8、R16、R17與〈檢查函數之時限〉
describe('unit-checkFun', function() {

    //fdTmp, 本測試暫存檔之專用資料夾, 測完即刪
    let fdTmp = './test/_tmp/unit-checkFun'

    //cleans, 測完須停止之伺服端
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

    let mk = genMk(WServWebdataServer, `${fdTmp}/tableTags.json`, cleans)

    //never, 永不結束之函數
    let never = () => new Promise(() => {})

    //errTimeout, 逾時之錯誤(plainErr之形狀)
    let errTimeout = (name, ms) => errLike(`${name} timeout[${ms}ms]`, { code: 'TIMEOUT', timeout: ms })

    //mkExec, 直接建構資料通道(不含廣播, 故無在線偵測之常駐計時器, 可一次推進很長之假時間)
    let mkExec = (optExt) => {
        let inst = evem()
        let errs = []
        inst.on('error', (err) => {
            errs.push(err)
        })
        new WServWebdataServerExec(inst, {
            getUserIdByToken: (token) => token,
            useDbOrm: true,
            operOrm: () => ['row'],
            tableNames: ['tabA'],
            authorizeExec: () => true,
            ...optExt,
        })
        return { s: inst, errs }
    }

    //withMock, 於假時鐘內執行
    let withMock = async (fn) => {
        mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1000000 })
        try {
            await fn()
        }
        finally {
            mock.timers.reset()
        }
    }

    describe('檢查函數之時限(opt.checkTimeoutMs)', function() {

        it('authorizeExec永不結束: 於時限回permission denied, 不呼叫operOrm, error事件恰1則', async function() {
            let { s, errs, calls } = mk({ checkTimeoutMs: 50, authorizeExec: never })
            let r = await waitReply(sendExec(s, 'tabA.select'), 200)
            assert.deepEqual(out(r), fail('permission denied'))
            assert.deepEqual(nCalls(calls), { user: 1, auth: 1, orm: 0, ext: 0 })
            assert.deepEqual(errs.map(plainErr), [{ msg: 'authorizeExec error', func: 'tabA.select', err: errTimeout('authorizeExec', 50) }])
            assert.equal(r.n, 1)
        })

        for (let func of ['tabA.select', 'ext', '[sys:getFuncList]']) {
            it(`getUserIdByToken永不結束 × ${func}: 於時限回permission denied, 不執行任何函數, error事件恰1則`, async function() {
                let { s, errs, calls } = mk({ checkTimeoutMs: 50, getUserIdByToken: never })
                let r = await waitReply(sendExec(s, func), 200)
                assert.deepEqual(out(r), fail('permission denied'))
                assert.deepEqual(nCalls(calls), { user: 1, auth: 0, orm: 0, ext: 0 })
                assert.deepEqual(errs.map(plainErr), [errTimeout('getUserIdByToken', 50)])
                assert.equal(r.n, 1)
            })
        }

        //真實時鐘: 關卡之時限先於w-serv-broadcast自有之時限到期(計時器較早建立), 事件為本套件之逾時錯誤; 假時鐘於同一次推進內連續觸發兩者, 事件不同, 故事件全等只用真實時鐘
        it('getUserIdByToken永不結束 × 輪詢: 於時限拒絕, error事件恰1則; 不綁定, 他身分輪詢同一clientId成功', async function() {
            let { s, errs } = mk({ checkTimeoutMs: 50, getUserIdByToken: (token) => (token === 'slow' ? never() : token) })
            let r = await waitReply(sendPoll(s, 'c1', 'slow'), 200)
            assert.deepEqual(out(r), deny('[sys:polling] permission denied'))
            assert.deepEqual(errs.map(plainErr), [{ msg: '[sys:polling] verifyPolling error', err: errTimeout('getUserIdByToken', 50) }])
            assert.equal(r.n, 1)
            assert.deepEqual(out(await waitReply(sendPoll(s, 'c1', 'u2'))), ['resolve', []])
            assert.equal(errs.length, 1)
        })

        it('逾時後才得到true、userId或才拒絕: 不執行operOrm, 不綁定clientId, 不成為unhandledRejection', async function() {
            let late = []
            let hold = () => new Promise((resolve, reject) => {
                late.push({ resolve, reject })
            })
            let reasons = await watchUnhandled(async () => {
                let a = mk({ checkTimeoutMs: 30, authorizeExec: hold })
                let b = mk({ checkTimeoutMs: 30, getUserIdByToken: (token) => (token === 'slow' ? hold() : token) })
                let rs = [
                    sendExec(a.s, 'tabA.select'),
                    sendExec(a.s, 'tabA.select'),
                    sendExec(b.s, 'tabA.select', [], 'slow'),
                    sendExec(b.s, 'tabA.select', [], 'slow'),
                    sendPoll(b.s, 'c1', 'slow'),
                    sendPoll(b.s, 'c2', 'slow'),
                ]
                for (let r of rs) {
                    await waitReply(r, 500)
                }
                let expects = [fail('permission denied'), fail('permission denied'), fail('permission denied'), fail('permission denied'), deny('[sys:polling] permission denied'), deny('[sys:polling] permission denied')]
                assert.deepEqual(rs.map(out), expects)

                //逾時後才有結果
                assert.equal(late.length, 6)
                late[0].resolve(true)
                late[1].reject(new Error('late'))
                late[2].resolve('u1')
                late[3].reject(new Error('late'))
                late[4].resolve('u1')
                late[5].reject(new Error('late'))
                await drain()
                assert.deepEqual(rs.map(out), expects)
                assert.deepEqual(rs.map((r) => r.n), [1, 1, 1, 1, 1, 1])
                assert.deepEqual(nCalls(a.calls), { user: 2, auth: 2, orm: 0, ext: 0 })
                assert.deepEqual(nCalls(b.calls), { user: 4, auth: 0, orm: 0, ext: 0 })
                assert.equal(a.errs.length, 2)
                assert.equal(b.errs.length, 4)

                //未綁定: 他身分可用
                assert.deepEqual(out(await waitReply(sendPoll(b.s, 'c1', 'u2'))), ['resolve', []])
                assert.deepEqual(out(await waitReply(sendPoll(b.s, 'c2', 'u2'))), ['resolve', []])
            })
            assert.deepEqual(reasons, [])
        })

        //值與採用值: 1至2147483647之整數(含數字字串)採用, 其餘(含未給、null)取10000
        let kpMs = [
            ['未給', undefined, 10000],
            ['null', null, 10000],
            ['1', 1, 1],
            ['\'5000\'', '5000', 5000],
            ['30000', 30000, 30000],
            ['2147483647', 2147483647, 2147483647],
            ['0', 0, 10000],
            ['-1', -1, 10000],
            ['1.5', 1.5, 10000],
            ['2147483648', 2147483648, 10000],
            ['Infinity', Infinity, 10000],
            ['\'abc\'', 'abc', 10000],
            ['{}', {}, 10000],
        ]
        for (let [name, value, ms] of kpMs) {

            it(`checkTimeoutMs為${name}: 兩個檢查函數皆於第${ms}毫秒回覆而前1毫秒未回覆`, async function() {
                await withMock(async () => {
                    let opt = value === undefined ? {} : { checkTimeoutMs: value }
                    let a = mkExec({ ...opt, getUserIdByToken: never })
                    let b = mkExec({ ...opt, authorizeExec: never })
                    let rs = [sendExec(a.s, 'tabA.select'), sendExec(b.s, 'tabA.select')]
                    await flush()
                    mock.timers.tick(ms - 1)
                    await flush()
                    assert.deepEqual(rs.map(out), [['pending', undefined], ['pending', undefined]])
                    mock.timers.tick(1)
                    await flush()
                    assert.deepEqual(rs.map(out), [fail('permission denied'), fail('permission denied')])
                    assert.deepEqual(a.errs.map(plainErr), [errTimeout('getUserIdByToken', ms)])
                    assert.deepEqual(b.errs.map(plainErr), [{ msg: 'authorizeExec error', func: 'tabA.select', err: errTimeout('authorizeExec', ms) }])
                })
            })

            //轉交之值: 輪詢之反查開始時, 關卡與w-serv-broadcast各設一個時限計時器, 兩者皆為採用值(不轉交者後者恆為10000而先切斷較大之值)
            it(`checkTimeoutMs為${name}: 輪詢之時限與轉交w-serv-broadcast者皆為${ms}`, async function() {
                let { s } = mk({ checkTimeoutMs: value, getUserIdByToken: never })
                let st = globalThis.setTimeout
                let mss = []
                let r
                globalThis.setTimeout = (fn, t, ...args) => {
                    mss.push(t)
                    return st(fn, t, ...args)
                }
                try {
                    r = sendPoll(s, 'c1', 'u1')
                    await flush()
                }
                finally {
                    globalThis.setTimeout = st
                }
                s.clearBroadcast()
                await waitReply(r)
                let got = mss.filter((t) => t > 1 || ms === 1) //1毫秒者另含事件之脫勾派發
                assert.deepEqual([...new Set(got)], [ms])
                assert.equal(ms === 1 ? got.length >= 2 : got.length === 2, true, `時限計時器數: ${got.length}`)
            })
        }

        for (let [value, ms] of [[undefined, 10000], [1, 1], [3000, 3000], [30000, 30000]]) {
            it(`輪詢之反查永不結束, checkTimeoutMs為${value}: 於第${ms}毫秒拒絕而前1毫秒未回覆`, async function() {
                await withMock(async () => {
                    let { s } = mk({ checkTimeoutMs: value, getUserIdByToken: never })
                    let r = sendPoll(s, 'c1', 'u1')
                    await flush()
                    mock.timers.tick(ms - 1)
                    await flush()
                    assert.deepEqual(out(r), ['pending', undefined])
                    mock.timers.tick(1)
                    await flush()
                    assert.deepEqual(out(r), deny('[sys:polling] permission denied'))
                    s.clearBroadcast()
                })
            })
        }

        it('輪詢反查在途時停止廣播: 得[sys:polling] stopped, 無計時器殘留, 無error事件; 反查其後才有結果亦不影響', async function() {
            await drain()
            let n0 = countTimers()
            let resolveLate = null
            let { s, errs } = mk({
                getUserIdByToken: () => new Promise((resolve) => {
                    resolveLate = resolve
                }),
            })
            let r = sendPoll(s, 'c1', 'u1')
            await flush()
            assert.equal(countTimers() > n0, true)
            s.clearBroadcast()
            await waitReply(r)
            assert.deepEqual(out(r), deny('[sys:polling] stopped'))
            assert.equal(countTimers(), n0)
            resolveLate('u1')
            await drain()
            assert.equal(r.n, 1)
            assert.deepEqual(errs, [])
        })

        //依據: 時限只及不結束者, 時限內之結果不變
        it('時限內之同步值、async、thenable與同步拋null: 結果同未設時限', async function() {
            let thenable = (v) => ({
                then: (resolve) => {
                    resolve(v)
                },
            })
            let throwNull = () => {
                // eslint-disable-next-line no-throw-literal
                throw null //刻意拋非Error之值: 拒絕值原樣回給前端
            }
            let kp = [
                ['同步值', (v) => v],
                ['async', async (v) => v],
                ['thenable', thenable],
            ]
            for (let [name, f] of kp) {
                let { s, errs, calls } = mk({ getUserIdByToken: (token) => f(token), authorizeExec: () => f(true) })
                assert.deepEqual(out(await waitReply(sendExec(s, 'tabA.select'))), ok(['row']), name)
                assert.equal(calls.auth[0][0].userId, 'u1', name)
                assert.deepEqual(out(await waitReply(sendPoll(s, 'c1', 'u1'))), ['resolve', []], name)
                assert.deepEqual(errs, [], name)
            }
            let a = mk({ getUserIdByToken: throwNull })
            assert.deepEqual(out(await waitReply(sendExec(a.s, 'tabA.select'))), fail(null))
            assert.deepEqual(a.errs, [null])
            assert.deepEqual(nCalls(a.calls), { user: 1, auth: 0, orm: 0, ext: 0 })
            let b = mk({ authorizeExec: throwNull })
            assert.deepEqual(out(await waitReply(sendExec(b.s, 'tabA.select'))), fail(null))
            assert.deepEqual(b.errs, [])
            assert.deepEqual(nCalls(b.calls), { user: 1, auth: 1, orm: 0, ext: 0 })
        })

    })

    describe('輪詢身分關卡之新選項皆未給(genPollingGate直接呼叫)', function() {

        it('放行、拒絕與停止之結果不變', async function() {
            let gate = genPollingGate({ getUserIdByToken: (token) => token, isPublic: false })
            assert.equal(await gate.verifyPolling({ clientId: 'c1', __sysToken__: 'u1' }), true)
            assert.equal(await gate.verifyPolling({ clientId: 'c1', __sysToken__: 'u2' }), 'clientId belongs to another userId')
            assert.equal(await gate.verifyPolling({ clientId: 'c2', __sysToken__: '' }), 'empty userId')
            assert.equal(await gate.verifyPolling({ clientId: 'c2' }), 'empty userId')
            assert.equal(gate.isStopped(), false)
            gate.stop()
            assert.equal(gate.isStopped(), true)
            assert.equal(await gate.verifyPolling({ clientId: 'c2', __sysToken__: 'u1' }), 'stopped')
        })

        it('反查永不結束: 於第10000毫秒拒絕而前1毫秒未結束', async function() {
            await withMock(async () => {
                let gate = genPollingGate({ getUserIdByToken: never, isPublic: false })
                let r = null
                gate.verifyPolling({ clientId: 'c1', __sysToken__: 'u1' }).then((v) => {
                    r = { resolve: v }
                }, (err) => {
                    r = { reject: plainErr(err) }
                })
                await flush()
                mock.timers.tick(9999)
                await flush()
                assert.equal(r, null)
                mock.timers.tick(1)
                await flush()
                assert.deepEqual(r, { reject: errTimeout('getUserIdByToken', 10000) })
            })
        })

    })

    describe('反查結果之型別: undefined、null以外之非字串者拒絕', function() {

        let bads = [
            ['{}', {}],
            ['{ id }', { id: 'uid-secret-77' }],
            ['[]', []],
            ['[\'u1\']', ['uid-secret-77']],
            ['0', 0],
            ['123', 123],
            ['NaN', NaN],
            ['true', true],
            ['false', false],
            ['函數', () => 'uid-secret-77'],
            ['Symbol', Symbol('uid-secret-77')],
            ['BigInt', 10n],
            ['new String', new String('uid-secret-77')], // eslint-disable-line no-new-wrappers
            ['讀取標籤即拋錯之物件', {
                get [Symbol.toStringTag]() {
                    throw new Error('uid-secret-77')
                },
            }],
        ]
        let event = (func) => ({ msg: 'invalid userId: must be a string', func })

        for (let [name, value] of bads) {
            it(`${name}: 資料通道與輪詢皆拒絕, 下游函數0次, 事件不含該值`, async function() {
                let { s, errs, calls } = mk({ getUserIdByToken: () => value })
                for (let func of ['tabA.select', 'ext', '[sys:getFuncList]']) {
                    errs.length = 0
                    let r = await waitReply(sendExec(s, func))
                    assert.deepEqual(out(r), fail('permission denied'), func)
                    assert.deepEqual(errs, [event(func)], func)
                }
                assert.deepEqual(nCalls(calls), { user: 3, auth: 0, orm: 0, ext: 0 })
                errs.length = 0
                assert.deepEqual(out(await waitReply(sendPoll(s, 'c1', 'tok'))), deny('[sys:polling] permission denied'))
                assert.deepEqual(errs, [{ msg: '[sys:polling] permission denied', err: 'invalid userId: must be a string' }])
                assert.deepEqual(s.getClients(), [])
            })
        }

        for (let [name, value] of [['undefined', undefined], ['null', null], ['空字串', '']]) {
            it(`${name}: 照舊為空身分`, async function() {
                let { s, errs, calls } = mk({ getUserIdByToken: () => value })
                assert.deepEqual(out(await waitReply(sendExec(s, 'tabA.select'))), ok(['row']))
                assert.equal(calls.auth[0][0].userId, '')
                assert.deepEqual(calls.orm[0], ['', 'tabA', 'select', undefined])
                assert.deepEqual(out(await waitReply(sendExec(s, 'ext', [7]))), ok('ext-done'))
                assert.deepEqual(calls.ext, [['', 7]])
                assert.deepEqual(out(await waitReply(sendExec(s, '[sys:getFuncList]'))), ok(['tabA.select', 'tabA.save', 'ext']))
                assert.deepEqual(out(await waitReply(sendPoll(s, 'c1', 'tok'))), ['resolve', []])
                assert.deepEqual(errs, [])
            })
        }

    })

    describe('對遠端之固定訊息', function() {

        for (let [name, func] of [['一般名', 'noSuchFunction'], ['含角括號之名', '<img src=x>'], ['繼承自Object.prototype之名', 'constructor'], ['1萬字之名', 'x'.repeat(10000)]]) {
            it(`不存在之函數(${name}): can not find function, 不含所送之名, 無error事件`, async function() {
                let { s, errs } = mk()
                assert.deepEqual(out(await waitReply(sendExec(s, func))), fail('can not find function'))
                assert.deepEqual(errs, [])
            })
        }

        it('輸入之存取器拋錯: can not execute function, 原錯誤只進error事件(1則)', async function() {
            let { s, errs, calls } = mk()
            let input = {
                __sysToken__: 'u1',
                get __sysInputArgs__() {
                    throw new Error('inner detail')
                },
            }
            let r = await waitReply(send(s, 'tabA.select', input))
            assert.deepEqual(out(r), fail('can not execute function'))
            assert.deepEqual(errs.map(plainErr), [{ msg: 'can not execute function', func: 'tabA.select', err: errLike('inner detail') }])
            assert.deepEqual(nCalls(calls), { user: 0, auth: 0, orm: 0, ext: 0 })
            assert.equal(r.n, 1)
        })

        it('參數陣列之迭代器拋錯: can not execute function, 原錯誤只進error事件(1則)', async function() {
            let { s, errs, calls } = mk()
            let args = [1]
            args[Symbol.iterator] = () => {
                throw new Error('inner detail')
            }
            let r = await waitReply(sendExec(s, 'ext', args))
            assert.deepEqual(out(r), fail('can not execute function'))
            assert.deepEqual(errs.map(plainErr), [{ msg: 'can not execute function', func: 'ext', err: errLike('inner detail') }])
            assert.deepEqual(nCalls(calls), { user: 1, auth: 0, orm: 0, ext: 0 })
            assert.equal(r.n, 1)
        })

        //依據: R15 S7, 參數至多1000個, 超過者於呼叫任何使用端函數之前以固定訊息拒絕, 不發事件(遠端可任意觸發): 過多時呼叫層之堆疊用盡, 其後之檢查即不能得到正確之判定
        //對所有函數一致, 故含不存在之函數與系統函數; 1000個以內者照常執行, 各參數原樣交給函數
        let msgMaxArgs = 'invalid input: must be an array with at most 1000 elements'
        for (let func of ['tabA.select', 'ext', '[sys:getTableTags]', '[sys:getFuncList]', 'nope']) {
            it(`參數個數之上限(${func}): 1000個以內照常, 超過者一律以固定訊息拒絕, 不呼叫使用端函數、不發事件`, async function() {
                let { s, errs, calls } = mk()
                for (let n of [1001, 1002, 20000, 62392, 300000]) {
                    let r = await waitReply(sendExec(s, func, new Array(n).fill({})))
                    assert.deepEqual(out(r), fail(msgMaxArgs), `${n}`)
                    assert.equal(r.n, 1, `${n}`)
                }
                assert.deepEqual(errs, [])
                assert.deepEqual(nCalls(calls), { user: 0, auth: 0, orm: 0, ext: 0 })

                let r = await waitReply(sendExec(s, func, new Array(1000).fill({})))
                assert.equal(r.value.msg === msgMaxArgs, false)
                assert.equal(r.value.state, func === 'nope' ? 'error' : 'success')
                assert.deepEqual(errs, [])
                assert.deepEqual(nCalls(calls), { user: 1, auth: func === 'tabA.select' ? 1 : 0, orm: func === 'tabA.select' ? 1 : 0, ext: func === 'ext' ? 1 : 0 })
                if (func === 'ext') {
                    assert.equal(calls.ext[0].length, 1001) //userId與全部參數
                }
            })
        }

        //依據: 同上; 系統函數執行時拋錯者不是使用端函數之結果, 處置同呼叫層之失敗
        it('系統函數執行時拋錯: can not execute function, 原錯誤只進error事件(1則), 不當成kpFunExt之錯誤', async function() {
            let { s, errs, calls } = mk()
            s.getTableTags = () => {
                throw new Error('inner detail')
            }
            let r = await waitReply(sendExec(s, '[sys:getTableTags]'))
            assert.deepEqual(out(r), fail('can not execute function'))
            assert.deepEqual(errs.map(plainErr), [{ msg: 'can not execute function', func: '[sys:getTableTags]', err: errLike('inner detail') }])
            assert.deepEqual(nCalls(calls), { user: 1, auth: 0, orm: 0, ext: 0 })
            assert.equal(r.n, 1)
        })

        it('參數個數之上限先於token以外之檢查: 沒有有效身分者亦得同一訊息, 不反查', async function() {
            let { s, errs, calls } = mk({ getUserIdByToken: () => Promise.reject('denied') })
            assert.deepEqual(out(await waitReply(sendExec(s, 'tabA.select', new Array(1001).fill(1), ''))), fail(msgMaxArgs))
            assert.equal(calls.user.length, 0)
            assert.deepEqual(errs, [])
        })

    })

    //依據: 拋Error代表檢查或後端操作本身失敗, 對遠端只回固定訊息(kpFunExt為請求端要求執行之程式, 其Error為結果內容而照舊回給請求端); 非Error之拒絕值為刻意回給前端者, 原樣
    describe('使用端函數拋出Error', function() {

        //kpFn, 四種函數: 選項鍵(ext為kpFunExt之函數)、所呼叫之後端函數、對遠端之固定訊息(null為原樣)、事件
        let kpFn = {
            getUserIdByToken: { func: 'tabA.select', msg: 'permission denied', event: (err) => err },
            authorizeExec: { func: 'tabA.select', msg: 'permission denied', event: (err) => ({ msg: 'authorizeExec error', func: 'tabA.select', err }) },
            operOrm: { func: 'tabA.select', msg: 'can not execute function', event: (err) => ({ msg: 'operOrm error', func: 'tabA.select', err }) },
            ext: { func: 'ext', msg: null, event: (err) => ({ msg: 'kpFunExt error', func: 'ext', err }) },
        }
        let genErr = (message, ext = {}) => Object.assign(new Error(message), ext)

        //errs, 拋出之Error與其遮罩後之形狀
        let kpErr = [
            ['一般Error', () => genErr('db down'), errLike('db down')],
            ['含憑證之Error', () => genErr('connect fail password=abc123'), errLike('connect fail password=***')],
            ['reason為cancelled之Error', () => genErr('user cancelled', { reason: 'cancelled' }), errLike('user cancelled', { reason: 'cancelled' })],
        ]

        for (let key of Object.keys(kpFn)) {
            let { func, msg, event } = kpFn[key]
            for (let [name, gen, expect] of kpErr) {
                for (let isAsync of [false, true]) {

                    //kpFunExt之async函數以reason為cancelled之值拒絕者, pm2resolve轉為cancelled之結果, 維持此行為而不發事件
                    let isCancelled = key === 'ext' && isAsync && expect.reason === 'cancelled'

                    it(`${key === 'ext' ? 'kpFunExt之函數' : key} ${isAsync ? 'async' : '同步'}拋${name}`, async function() {
                        let fn = isAsync
                            ? async () => {
                                throw gen()
                            }
                            : () => {
                                throw gen()
                            }
                        let { s, errs } = mk({ [key]: fn })
                        let r = await waitReply(sendExec(s, func))
                        if (isCancelled) {
                            assert.deepEqual(out(r), ['resolve', { state: 'cancelled', msg: '' }])
                            assert.deepEqual(errs, [])
                            return
                        }
                        if (msg !== null) {
                            assert.deepEqual(out(r), fail(msg))
                        }
                        else {
                            assert.deepEqual(plainErr({ err: r.value.msg }), { err: expect })
                            assert.equal(r.value.state, 'error')
                        }
                        assert.deepEqual(errs.map(plainErr), [event(expect)])
                        assert.equal(r.n, 1)
                    })
                }
            }
        }

        it('並發呼叫各拋不同之Error: 各得自己之func與err', async function() {
            let rejects = {}
            let hold = (name) => new Promise((resolve, reject) => {
                rejects[name] = () => {
                    reject(new Error(`err-${name}`))
                }
            })
            let { s, errs } = mk({ operOrm: (userId, tableName, methodName) => hold(methodName), ext: () => hold('ext') })
            let rs = [sendExec(s, 'tabA.select'), sendExec(s, 'tabA.save'), sendExec(s, 'ext')]
            await drain()

            //三者皆在途後才依與呼叫相反之先後拒絕
            assert.deepEqual(Object.keys(rejects).sort(), ['ext', 'save', 'select'])
            for (let name of ['ext', 'save', 'select']) {
                rejects[name]()
                await flush()
            }
            for (let r of rs) {
                await waitReply(r)
            }
            assert.deepEqual(rs.slice(0, 2).map(out), [fail('can not execute function'), fail('can not execute function')])
            assert.deepEqual(plainErr({ err: rs[2].value.msg }), { err: errLike('err-ext') })
            assert.deepEqual(errs.map(plainErr), [
                { msg: 'kpFunExt error', func: 'ext', err: errLike('err-ext') },
                { msg: 'operOrm error', func: 'tabA.save', err: errLike('err-save') },
                { msg: 'operOrm error', func: 'tabA.select', err: errLike('err-select') },
            ])
        })

        it('並發之授權檢查各拋不同之Error: 事件之func與err對應', async function() {
            let { s, errs } = mk({
                authorizeExec: async ({ methodName }) => {
                    await flush()
                    throw new Error(`deny-${methodName}`)
                },
            })
            let rs = [sendExec(s, 'tabA.select'), sendExec(s, 'tabA.save')]
            for (let r of rs) {
                await waitReply(r)
            }
            assert.deepEqual(rs.map(out), [fail('permission denied'), fail('permission denied')])
            assert.deepEqual(errs.map(plainErr).sort((a, b) => (a.func < b.func ? -1 : 1)), [
                { msg: 'authorizeExec error', func: 'tabA.save', err: errLike('deny-save') },
                { msg: 'authorizeExec error', func: 'tabA.select', err: errLike('deny-select') },
            ])
        })

        //依據: 非Error之拒絕值原樣到達前端; getUserIdByToken之拒絕另發1則事件(值同), 其餘三種不發
        let vals = [['字串', 'errNoPermission'], ['物件', { code: 'errNoPermission' }], ['undefined', undefined], ['null', null], ['false', false], ['0', 0], ['空字串', '']]
        for (let key of Object.keys(kpFn)) {
            it(`${key === 'ext' ? 'kpFunExt之函數' : key}以非Error之值拒絕(同步拋與reject): 原樣回給前端`, async function() {
                for (let [name, value] of vals) {
                    let fns = [
                        () => {
                            throw value
                        },
                        () => Promise.reject(value),
                    ]
                    for (let fn of fns) {
                        let { s, errs } = mk({ [key]: fn })
                        assert.deepEqual(out(await waitReply(sendExec(s, kpFn[key].func))), fail(value), name)
                        assert.deepEqual(errs, key === 'getUserIdByToken' ? [value] : [], name)
                    }
                }
            })
        }

        //依據: 使用端函數之拒絕值須到達前端, 讀取即拋錯者亦同(不得成為呼叫層之失敗); 已撤銷之Proxy之任何讀取(含取原型)皆拋錯, 故不以比對函數比對其值
        it('kpFunExt之函數以已撤銷之Proxy拒絕(同步拋與reject): 回應為該函數之拒絕結果, 不發事件', async function() {
            let genRevoked = () => {
                let p = Proxy.revocable({}, {})
                p.revoke()
                return p.proxy
            }
            let fns = [
                () => {
                    throw genRevoked()
                },
                () => Promise.reject(genRevoked()),
            ]
            for (let fn of fns) {
                let { s, errs } = mk({ ext: fn })
                let r = await waitReply(sendExec(s, 'ext'))
                assert.ok(r.state === 'resolve' && r.value.state === 'error', '須為error之結果')
                assert.ok(typeof r.value.msg !== 'string', '不得為呼叫層失敗之固定訊息')
                assert.equal(errs.length, 0)
                assert.equal(r.n, 1)
            }
        })

        it('authorizeExec、operOrm以非Error之{ reason: \'cancelled\' }拒絕: 結果為cancelled, 不發事件', async function() {
            for (let key of ['authorizeExec', 'operOrm']) {
                let { s, errs } = mk({ [key]: () => Promise.reject({ reason: 'cancelled' }) })
                assert.deepEqual(out(await waitReply(sendExec(s, 'tabA.select'))), ['resolve', { state: 'cancelled', msg: '' }], key)
                assert.deepEqual(errs, [], key)
            }
        })

        it('authorizeExec回傳非嚴格true之值: permission denied, 不呼叫operOrm, 不發事件', async function() {
            for (let value of [1, false, 'true', undefined, null, {}]) {
                let { s, errs, calls } = mk({ authorizeExec: () => value })
                assert.deepEqual(out(await waitReply(sendExec(s, 'tabA.select'))), fail('permission denied'))
                assert.deepEqual(nCalls(calls), { user: 1, auth: 1, orm: 0, ext: 0 })
                assert.deepEqual(errs, [])
            }
        })

    })

    //依據: error事件一律於回應送出之後發出, 監聽者為同步執行, 先發事件則監聽者之耗時與異常會延後或影響回應
    //全集: 資料通道發出error事件之站點共8處, 逐處觸發一次(authorizeExec與operOrm為同一處); 另由共用輔助(serverHarness之waitReply)對其他各案檢查同一規則
    describe('error事件之各站點: 事件發出時該次回應已送出', function() {

        let boom = () => {
            throw new Error('db down')
        }
        let iterBoom = () => {
            let args = [1]
            args[Symbol.iterator] = boom
            return args
        }
        let sites = [
            ['反查拋錯', 1, { getUserIdByToken: boom }, 'tabA.select', {}, 'permission denied', null],
            ['反查結果之型別不符', 2, { getUserIdByToken: () => 5 }, 'tabA.select', {}, 'permission denied', 'invalid userId: must be a string'],
            ['系統函數而無身分', 3, { sysFuncsPublic: [] }, '[sys:getFuncList]', { token: '' }, 'permission denied', 'permission denied'],
            ['參數展開拋錯', 4, {}, 'tabA.select', { gen: iterBoom }, 'can not execute function', 'can not execute function'],
            ['authorizeExec拋錯', 5, { authorizeExec: boom }, 'tabA.select', {}, 'permission denied', 'authorizeExec error'],
            ['operOrm拋錯', 5, { operOrm: boom }, 'tabA.select', {}, 'can not execute function', 'operOrm error'],
            ['系統函數拋錯(未標記階段之Error)', 6, { kpFunSys: { '[sys:getTableTags]': boom } }, '[sys:getTableTags]', {}, 'can not execute function', 'can not execute function'],
            ['kpFunExt之函數拋錯', 7, { kpFunExt: { ext: boom } }, 'ext', {}, null, 'kpFunExt error'],
            ['輸入之存取器拋錯(收尾)', 8, {}, 'tabA.select', { isGetter: true }, 'can not execute function', 'can not execute function'],
        ]

        for (let [name, , opt, func, { token = 'u1', gen = () => [], isGetter = false }, reply, event] of sites) {
            it(name, async function() {
                let { s } = mkExec(opt)
                let r = null
                let evs = []
                s.on('error', (err) => {
                    evs.push([r === null ? 'none' : r.state, event === null ? err.message : err.msg])
                })
                let input = { __sysToken__: token, __sysInputArgs__: gen() }
                if (isGetter) {
                    Object.defineProperty(input, '__sysInputArgs__', { get: boom, enumerable: true })
                }

                //getUserIdByToken等為同步函數者亦至少隔一個微任務才回應, 故事件發出時r已指定
                r = send(s, func, input)
                await waitReply(r)
                assert.deepEqual(evs, [['resolve', event === null ? 'db down' : event]])
                if (reply !== null) {
                    assert.deepEqual(out(r), fail(reply))
                }
            })
        }

        //共用輔助之檢查自驗: 植入先發事件後回應者須被指出; 先回應後發事件、並發而另一請求未回應、輪詢之事件皆不誤報
        it('共用輔助之先後檢查: 事件先於回應者waitReply拒絕, 其餘不誤報', async function() {
            let play = async (fn, funcs = ['f']) => {
                let s = evem()
                s.on('execute', (func, input, pm) => {
                    fn(s, func, pm)
                })
                let rs = funcs.map((func) => sendExec(s, func))
                let errs = []
                for (let r of rs) {
                    await waitReply(r, 20).catch((err) => errs.push(err))
                }
                return errs.map((err) => err.message.split('\n')[0])
            }
            let early = ['回應須先於error事件']
            assert.deepEqual(await play((s, func, pm) => {
                s.emit('error', { msg: 'x', func })
                pm.resolve(1)
            }), early)
            assert.deepEqual(await play((s, func, pm) => {
                s.emit('error', new Error('raw'))
                pm.resolve(1)
            }), early)
            assert.deepEqual(await play(async (s, func, pm) => {
                s.emit('error', undefined)
                await null
                pm.resolve(1)
            }), early)
            assert.deepEqual(await play((s, func, pm) => {
                pm.resolve(1)
                s.emit('error', { msg: 'x', func })
            }), [])
            assert.deepEqual(await play((s, func, pm) => {
                if (func === 'b') {
                    pm.resolve(1)
                    s.emit('error', { msg: 'x', func })
                }
            }, ['a', 'b']), [])
            assert.deepEqual(await play((s, func, pm) => {
                s.emit('error', { msg: '[sys:polling] permission denied', err: 'x' })
                pm.resolve(1)
            }), [])
        })

        it('站點全集: 原始碼內發出error事件之處共8處, 上表逐處皆有案', function() {
            let src = fs.readFileSync('./src/WServWebdataServerExec.mjs', 'utf8')
            let lines = src.split(/\r?\n/).filter((v) => /^\s*emitErr\(/.test(v)) //呼叫站點皆自成一列; 定義列為let emitErr =
            assert.equal(lines.length, 8)
            assert.deepEqual([...new Set(sites.map((v) => v[1]))], [1, 2, 3, 4, 5, 6, 7, 8])
        })

    })

    describe('token之長度上限(16384)', function() {

        it('資料通道: 16384照常反查, 16385者不反查而回invalid token, 不發事件', async function() {
            let { s, errs, calls } = mk({ getUserIdByToken: () => 'u1' })
            let t0 = 'a'.repeat(16384)
            assert.deepEqual(out(await waitReply(sendExec(s, 'tabA.select', [], t0))), ok(['row']))
            assert.deepEqual(calls.user, [[t0]])
            for (let func of ['tabA.select', 'ext', '[sys:getFuncList]', '[sys:getTableTags]', 'noSuchFunction']) {
                assert.deepEqual(out(await waitReply(sendExec(s, func, [], `${t0}a`))), fail('invalid token'), func)
            }
            assert.deepEqual(nCalls(calls), { user: 1, auth: 1, orm: 1, ext: 0 })
            assert.deepEqual(errs, [])
        })

        it('資料通道: 非字串之token轉為字串後計長度', async function() {
            let { s, errs, calls } = mk({ getUserIdByToken: () => 'u1' })
            assert.deepEqual(out(await waitReply(sendExec(s, 'tabA.select', [], 123))), ok(['row']))
            assert.deepEqual(calls.user, [['123']])
            for (let token of [new String('a'.repeat(16385)), 10n ** 19999n]) { // eslint-disable-line no-new-wrappers
                assert.deepEqual(out(await waitReply(sendExec(s, 'tabA.select', [], token))), fail('invalid token'))
            }
            assert.equal(calls.user.length, 1)
            assert.deepEqual(errs, [])
        })

        //依據: 遮罩以收到之token為秘密; 被拒之過長token不記錄, 不影響其後他人之訊息
        it('被拒之過長token不記錄: 其後另一使用者之錯誤鍵原樣', async function() {
            let { s } = mk({ authorizeExec: () => Promise.reject(`key-${'b'.repeat(16385)}`) })
            assert.deepEqual(out(await waitReply(sendExec(s, 'tabA.select', [], 'b'.repeat(16385)))), fail('invalid token'))
            assert.deepEqual(out(await waitReply(sendExec(s, 'tabA.select', [], 'u2'))), fail(`key-${'b'.repeat(16385)}`))
        })

        it('輪詢: 過長之字串由w-serv-broadcast先拒(無事件), 過長之非字串由關卡於反查之前拒絕(事件1則)', async function() {
            let { s, errs, calls } = mk({ getUserIdByToken: () => 'u1' })
            assert.deepEqual(out(await waitReply(sendPoll(s, 'c1', 'a'.repeat(40000)))), deny('[sys:polling] invalid token'))
            assert.deepEqual(errs, [])
            for (let token of [new String('a'.repeat(16385)), 10n ** 19999n]) { // eslint-disable-line no-new-wrappers
                errs.length = 0
                assert.deepEqual(out(await waitReply(sendPoll(s, 'c1', token))), deny('[sys:polling] permission denied'))
                assert.deepEqual(errs, [{ msg: '[sys:polling] permission denied', err: 'invalid token' }])
            }
            assert.equal(calls.user.length, 0)
            assert.deepEqual(out(await waitReply(sendPoll(s, 'c1', 'a'.repeat(16384)))), ['resolve', []])
            assert.equal(calls.user.length, 1)
        })

    })

})
