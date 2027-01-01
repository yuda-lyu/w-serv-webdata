import assert from 'assert/strict'
import vm from 'vm'
import { mock } from 'node:test'
import WServWebdataClient from '../src/WServWebdataClient.mjs'
import { flush } from './tools/tracer.mjs'
import { genRun, linkCtl } from './tools/clientHarness.mjs'
import { genDefer, tokenKinds } from './tools/tokenKinds.mjs'
import './tools/monoFollowDate.mjs'


//前端之token: getToken所得之值於輪詢與其他請求依同一規則送出, 等候登入期間輪詢不重複等候同一個Promise
//  規格: 規則帳本R59〈前端之token〉(伺服端之同一規則見parseToken); 兩個內部函數(cvToken、genPollToken)與其測試在w-serv-broadcast
describe('unit-clientToken', function() {

    //cleans, 測完須停止之前端
    let cleans = []

    after(function() {
        for (let f of cleans) {
            f()
        }
    })

    let run = genRun(WServWebdataClient, cleans)

    //toks, 某前端至今送出之各token(不重複)
    let toks = (inputs) => {
        return [...new Set(inputs.map((v) => v.__sysToken__))]
    }

    it('等候登入(同一個尚未完成之Promise)期間輪詢只等候1次, 完成後輪詢帶token', async function() {
        mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] })
        let tick = async (ms) => {
            for (let i = 0; i < ms; i += 100) {
                mock.timers.tick(100)
                await flush()
                await flush()
            }
        }
        let d = genDefer()
        let nCall = 0
        let { cl, sent, inputs } = linkCtl()
        let c = null
        try {
            c = new WServWebdataClient(cl, {
                getToken: () => {
                    nCall++
                    return d.pm
                },
                tokenTimeoutMs: 100,
                getServerMethods: () => {},
                recvData: () => {},
            })
            c.on('error', () => {})
            await tick(60000)
            assert.ok(nCall >= 20, `nCall[${nCall}]`) //前提: 已輪詢多輪
            assert.deepEqual(sent, [])
            assert.equal(d.n, 1)
            d.resolve(94821)
            await tick(4000)
            assert.equal(sent[0], '[sys:polling]')
            assert.deepEqual(toks(inputs), ['94821'])
        }
        finally {
            if (c !== null) {
                c.clearBroadcast()
                c.clearSync()
            }
            mock.timers.reset()
        }
    })

    for (let isAsync of [false, true]) {
        it(`輪詢與其他請求送出之token相同: ${isAsync ? '以Promise回傳' : '直接回傳'}之各種值`, async function() {
            let rs = tokenKinds().map((kind) => {
                let link = linkCtl()
                let log = run(link.cl, { getToken: () => (isAsync ? Promise.resolve(kind.value) : kind.value) })
                return { ...kind, link, log }
            })
            await Promise.all(rs.map(({ log }) => log.tr.wait({ type: 'hook', name: 'recvData' })))
            for (let { name, token, link, log } of rs) {
                for (let func of ['[sys:polling]', '[sys:getFuncList]', '[sys:getTableTags]', 'tabA.select']) {
                    assert.ok(link.sent.includes(func), `${name} ${func}`)
                }
                assert.deepEqual(toks(link.inputs), [token], name)
                assert.deepEqual(log.errors, [], name)
            }
        })
    }

    it('不是Promise而有then函數之物件: 輪詢與其他請求皆等其結果, 每次請求之then恰被呼叫一次', async function() {
        let ns = []
        let { cl, inputs } = linkCtl()
        let log = run(cl, {
            getToken: () => {
                let i = ns.push(0) - 1
                return {
                    then(resolve) {
                        ns[i]++
                        resolve('tok')
                    },
                }
            },
        })
        await log.tr.wait({ type: 'hook', name: 'recvData' })
        assert.deepEqual(toks(inputs), ['tok'])
        assert.ok(ns.length >= 4)
        assert.deepEqual([...new Set(ns)], [1])
    })

    it('具then函數之物件以錯誤結束者: 該次請求以該錯誤拒絕, 不送出', async function() {
        let { cl, sent } = linkCtl()
        let log = run(cl, {
            getToken: () => ({
                then(resolve, reject) {
                    reject(new Error('no login'))
                },
            }),
        })
        await log.tr.wait({ type: 'error' })
        assert.deepEqual(sent, [])
        assert.equal(String((log.rawErrors[0].err || log.rawErrors[0]).message), 'no login')
    })

    it('跨執行環境之Promise照常等候', async function() {
        let { cl, inputs } = linkCtl()
        let log = run(cl, { getToken: vm.runInNewContext('() => Promise.resolve("tok")') })
        await log.tr.wait({ type: 'hook', name: 'recvData' })
        assert.deepEqual(toks(inputs), ['tok'])
    })

    it('數字之token亦遮罩: 錯誤內不含其文字(由請求取得者, 只由輪詢取得過者)', async function() {
        let getErrs = async (func, getToken) => {
            let { cl } = linkCtl({ fail: { [func]: new Error('denied for 948215573') } })
            let log = run(cl, { getToken })
            await log.tr.wait({ type: 'error' })
            return log.rawErrors.map((e) => String((e.err || e).message)) //同步表之select失敗者於err鍵, 取得函數清單失敗者為錯誤本身
        }
        assert.deepEqual(await getErrs('tabA.select', () => 948215573), ['denied for ***'])

        for (let isAsync of [false, true]) {
            let n = 0
            let getToken = () => {
                n++
                let v = n === 1 ? 948215573 : 'other' //首次為輪詢, 其後為取得函數清單之請求
                return isAsync ? Promise.resolve(v) : v
            }
            assert.deepEqual(await getErrs('[sys:getFuncList]', getToken), ['denied for ***'])
        }
    })

    it('opt.debug為true時, 不可用之值提示一次且不含該值; 可用之值、undefined與null不提示', async function() {
        let runDebug = async (value, optExt = {}) => {
            let msgs = []
            let { cl } = linkCtl()
            let log = run(cl, { getToken: () => value, debug: true, funLog: (...args) => msgs.push(args), ...optExt })
            await log.tr.wait({ type: 'hook', name: 'recvData' })
            return msgs
        }
        for (let { name, value } of tokenKinds().filter((v) => !v.isWarn)) {
            assert.deepEqual(await runDebug(value), [], name)
        }
        assert.deepEqual(await runDebug({ a: 'SECRET' }, { debug: false }), [])
        assert.deepEqual(await runDebug({ a: 'SECRET' }), [[
            '[w-serv-webdata WServWebdataClient] invalid opt.getToken: must be a function that returns or resolves to a string or a finite number, using default an empty token',
            { fn: 'w-serv-webdata WServWebdataClient', reason: 'invalid', key: 'getToken' },
        ]])
    })

})
