import assert from 'assert/strict'
import WServWebdataClient from '../src/WServWebdataClient.mjs'
import { flush, drain, hookNames, extraHooks, genRun, linkCtl, sleep } from './tools/clientHarness.mjs'
import { countTimers, watchUnhandled } from './tools/serverHarness.mjs'


//前端: 使用端回調之非同步拒絕, 取資料失敗之訊息, 建構途中拋錯之收尾
//  規格: 規則帳本R12(建構失敗之收尾)、R14(停止後不發error)、R18(診斷輸出)、L24③
describe('unit-clientHook', function() {

    //cleans, 測完須停止之前端
    let cleans = []

    after(function() {
        for (let f of cleans) {
            f()
        }
    })

    let run = genRun(WServWebdataClient, cleans)

    //hooks, 六個回調皆給(空函數)
    let allHooks = () => ({ ...extraHooks(), getServerMethods: () => {}, recvData: () => {}, getAfterUpdateTableTags: () => {} })

    let label = '[w-serv-webdata] callback error after stop'

    for (let name of hookNames) {

        it(`${name}為async而拒絕, 拒絕時未停止: error事件恰1則, 流程照常完成`, async function() {
            let errHook = new Error(`${name} failed`)
            let calls = []
            let log = null
            let reasons = await watchUnhandled(async () => {
                log = run(linkCtl().cl, {
                    ...allHooks(),
                    [name]: async () => {
                        throw errHook
                    },
                    funLog: (...args) => calls.push(args),
                })
                await log.tr.wait({ type: 'hook', name: 'getAfterUpdateTableTags' })
                await log.tr.wait({ type: 'hook', name: 'recvData' })
                await drain()
            })
            assert.deepEqual(reasons, [])
            assert.deepEqual(log.rawErrors, [errHook])
            assert.equal(log.rawErrors[0], errHook, '不含應遮罩者為原物件')
            assert.deepEqual(log.hooks, Object.fromEntries(hookNames.map((k) => [k, 1])))
            assert.deepEqual(calls, [])
        })

        it(`${name}為async而於停止後才拒絕: 不發error事件, 診斷輸出恰1筆而hook為其名`, async function() {
            let errHook = new Error(`${name} failed`)
            let calls = []
            let log = null
            let reject = null
            let reasons = await watchUnhandled(async () => {
                log = run(linkCtl().cl, {
                    ...allHooks(),
                    [name]: () => new Promise((resolve, _reject) => {
                        reject = _reject
                    }),
                    funLog: (...args) => calls.push(args),
                })
                await log.tr.wait({ type: 'hook', name })
                log.cl.clearBroadcast()
                log.cl.clearSync()
                await flush()
                assert.deepEqual(calls, [])
                reject(errHook)
                await drain()
            })
            assert.deepEqual(reasons, [])
            assert.deepEqual(log.rawErrors, [])
            assert.deepEqual(calls.map(([a, b]) => [a, b]), [[label, { hook: name, errType: 'Error' }]])
            assert.deepEqual([calls.length, calls[0][2].name, calls[0][2].message], [1, 'Error', errHook.message]) //完整細節只交給funLog(遮罩後之拷貝)
        })

    }

    it('回調拒絕之值含進行中之token: error事件遮罩', async function() {
        let log = run(linkCtl().cl, {
            getToken: () => 'token-secret-5521',
            getServerMethods: () => Promise.reject('fail with token-secret-5521'),
        })
        await log.tr.wait({ type: 'hook', name: 'recvData' })
        await drain()
        assert.deepEqual(log.rawErrors, ['fail with ***'])
    })

    it('回調回傳永不結束之Promise、一般值、thenable: 流程不等待, 無事件', async function() {
        for (let value of [new Promise(() => {}), 1, 'x', null, { then: () => {} }, { then: 1 }, Promise.resolve(3)]) {
            let hooks = Object.fromEntries(hookNames.map((k) => [k, () => value]))
            let log = run(linkCtl().cl, hooks)
            await log.tr.wait({ type: 'hook', name: 'getAfterUpdateTableTags' })
            await log.tr.wait({ type: 'hook', name: 'recvData' })
            await drain()
            assert.deepEqual(log.rawErrors, [])
            assert.deepEqual(log.hooks, Object.fromEntries(hookNames.map((k) => [k, 1])))
        }
    })

    it('同步表缺表操作: error事件之err為can not find table operations, tableName仍在', async function() {
        let log = run(linkCtl({ tags: { tabA: 't1', tabB: 't2' } }).cl)
        await log.tr.wait({ type: 'hook', name: 'recvData' })
        await log.tr.wait({ type: 'error' })
        await drain()
        assert.deepEqual(log.rawErrors, [{ msg: 'can not get table data: tabB', err: 'can not find table operations', tableName: 'tabB', timeTag: 't2' }])
        assert.deepEqual(log.recv, [{ tableName: 'tabA', data: [{ id: 'row-of-tabA.select' }] }])
    })

    it('表操作select被換成非函數: error事件之err為can not find table operation select, tableName仍在', async function() {
        for (let value of [5, undefined, null, 'x', {}]) {
            let log = run(linkCtl().cl, {
                getServerMethods: (r) => {
                    r.tabA.select = value
                },
            })
            await log.tr.wait({ type: 'error' })
            await drain()
            assert.deepEqual(log.rawErrors, [{ msg: 'can not get table data: tabA', err: 'can not find table operation select', tableName: 'tabA', timeTag: 't1' }])
            assert.deepEqual(log.recv, [])
        }
    })

    describe('建構途中拋錯之收尾', function() {

        let names = ['openOnce', 'broadcast', 'refreshState', 'refreshTable', 'getData', 'beforeUpdateTableTags', 'afterUpdateTableTags']
        let opt = () => ({ getToken: () => 'tok', getServerMethods: () => {}, recvData: () => {} })

        //tryBuild, 建構並驗: 拋出原錯誤, 其後不再送出請求, 無計時器殘留, 本套件所掛之監聽皆已移除
        let tryBuild = async (link, err, note) => {
            let { cl, sent } = link
            await drain()
            let nTimer = countTimers()
            let got = null
            try {
                new WServWebdataClient(cl, opt())
            }
            catch (e) {
                got = e
            }
            assert.equal(got, err, note)
            assert.equal(countTimers(), nTimer, note)
            let nSent = sent.length
            await sleep(100)
            assert.equal(sent.length, nSent, note)
            assert.deepEqual(names.map((k) => cl.listenerCount(k)), names.map(() => 0), note)
        }

        for (let name of names) {
            it(`通訊物件之on於註冊${name}時拋錯: 拋出原錯誤, 停止輪詢並移除已掛之監聽`, async function() {
                let err = new Error(`on ${name} boom`)
                for (let isAfter of [false, true]) { //false為註冊前拋錯, true為註冊後才拋錯
                    let link = linkCtl()
                    let on = link.cl.on
                    link.cl.on = function(k, h) {
                        if (k === name && !isAfter) {
                            throw err
                        }
                        let r = on.call(this, k, h)
                        if (k === name) {
                            throw err
                        }
                        return r
                    }
                    await tryBuild(link, err, `註冊${isAfter ? '後' : '前'}拋錯`)
                }
            })
        }

        it('收尾本身拋錯: 仍拋出原錯誤, 且另一個停止函數照常執行', async function() {
            let err = new Error('on getData boom')
            for (let k of ['clearBroadcast', 'clearSync']) {
                let link = linkCtl()
                let on = link.cl.on
                link.cl.on = function(name, h) {
                    if (name === 'getData') {
                        throw err
                    }
                    return on.call(this, name, h)
                }

                //停止函數k於真正停止之後拋錯
                let real = null
                Object.defineProperty(link.cl, k, {
                    configurable: true,
                    enumerable: true,
                    get: () => real,
                    set: (fn) => {
                        real = () => {
                            fn()
                            throw new Error('clear boom')
                        }
                    },
                })
                await tryBuild(link, err, k)
            }
        })

        it('下層建構即拋錯: 不呼叫通訊物件上先前實體之停止函數, 先前實體照常運作', async function() {
            let link = linkCtl()
            let log = run(link.cl)
            await log.tr.wait({ type: 'hook', name: 'recvData' })
            let nClear = 0
            for (let k of ['clearBroadcast', 'clearSync']) {
                let fn = link.cl[k]
                link.cl[k] = () => {
                    nClear++
                    fn()
                }
            }
            Object.defineProperty(link.cl, 'updateTableTags', { value: link.cl.updateTableTags, writable: false })
            assert.throws(() => new WServWebdataClient(link.cl, opt()), TypeError)
            assert.equal(nClear, 0)
            assert.equal(link.cl.listenerCount('broadcast'), 1, '先前實體之監聽仍在')
        })

    })

})
