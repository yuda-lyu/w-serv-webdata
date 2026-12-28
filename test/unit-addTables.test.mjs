import assert from 'assert/strict'
import fs from 'fs'
import evem from 'wsemi/src/evem.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import WServWebdataServer from '../src/WServWebdataServer.mjs'
import { drain } from './tools/tracer.mjs'
import { sendExec, sendPoll, waitReply, out, ok, fail, watchUnhandled, captureConsole } from './tools/serverHarness.mjs'


//伺服端於執行中加入資料表(addTables): 檢查與建構時同一套, 全部通過才生效, 生效後廣播恰一則不含表名之告知
//  規格: WServWebdataServer之JSDoc〈addTables〉, 規則帳本R31
//  以evem建構(不開埠), 以輪詢取得廣播; 每案之前端c1先輪詢一次而在線
describe('unit-addTables', function() {

    //fdTmp, 本測試暫存檔之專用資料夾, 測完即刪
    let fdTmp = './test/_tmp/unit-addTables'
    let nFile = 0

    //cleans, 測完須停止之伺服端
    let cleans = []

    before(function() {
        fs.mkdirSync(fdTmp, { recursive: true })
    })

    beforeEach(function() {
        getOptReader.resetWarned() //提示於同一行程內每鍵只輸出一次, 逐案重置
    })

    after(function() {
        for (let f of cleans) {
            f()
        }
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    //mk, 建立伺服端: tabA可操作且同步, tabB只可操作; kpOrm為使用端持有之物件, 其後可加入新表之實體; genTag依序產生t1、t2…
    let mk = (optExt = {}) => {
        let fp = `${fdTmp}/tableTags-${nFile++}.json`
        let n = 0
        let calls = { auth: [], orm: [] }
        let kpOrm = { tabA: evem(), tabB: evem(), tabC: evem(), tabD: evem() }
        let opt = {
            fpTableTags: fp,
            getUserIdByToken: (token) => token,
            useDbOrm: true,
            kpOrm,
            operOrm: (...args) => {
                calls.orm.push(args)
                return ['row']
            },
            tableNamesExec: ['tabA', 'tabB'],
            tableNamesSync: ['tabA'],
            methodsExec: ['select', 'save'],
            authorizeExec: (...args) => {
                calls.auth.push(args)
                return args[0].userId === 'u1'
            },
            kpFunExt: { ext: () => 'ext-done' },
            genTag: () => `t${++n}`,
            ...optExt,
        }
        let s = new WServWebdataServer(evem(), opt)
        cleans.push(() => {
            s.clearBroadcast()
            s.clearSync()
        })
        let errs = []
        s.on('error', (err) => {
            errs.push(err)
        })
        return { s, errs, calls, kpOrm: opt.kpOrm, fp }
    }

    //call, 呼叫資料通道之函數並取其結果
    let call = async (s, func, args = [], token = 'u1') => {
        return out(await waitReply(sendExec(s, func, args, token)))
    }

    //poll, 前端c1輪詢一次, 回傳取得之廣播內容
    let poll = async (s) => {
        let r = out(await waitReply(sendPoll(s, 'c1', 'u1')))
        assert.equal(r[0], 'resolve')
        return r[1].map((v) => v.data)
    }

    //pollUntil, 輪詢至取得廣播為止(時間戳之推播由w-sync-webdata合併約200毫秒)
    let pollUntil = async (s) => {
        for (let i = 0; i < 300; i++) {
            let r = await poll(s)
            if (r.length > 0) {
                return r
            }
            await new Promise((resolve) => setTimeout(resolve, 10))
        }
        throw new Error('no broadcast')
    }

    //snap, 失敗前後須逐項相等之狀態: 函數清單、時間戳(對外者與內部全部)、時間戳檔、各實體與通訊物件之監聽數
    let snap = async ({ s, kpOrm, fp }) => {
        let n = {}
        for (let k of Object.keys(kpOrm)) {
            let ev = kpOrm[k]
            n[k] = ev && typeof ev.listenerCount === 'function' ? ev.listenerCount('change') : null
        }
        return {
            funcs: (await call(s, '[sys:getFuncList]'))[1].msg,
            tags: (await call(s, '[sys:getTableTags]'))[1].msg,
            tagsAll: { ...s.getTableTags() },
            file: fs.existsSync(fp) ? fs.readFileSync(fp, 'utf8') : null,
            nChange: n,
            nChangeTableTags: s.listenerCount('changeTableTags'),
            nExecute: s.listenerCount('execute'),
        }
    }

    let funcs0 = ['tabA.select', 'tabA.save', 'tabB.select', 'tabB.save', 'ext']

    describe('生效', function() {

        it('加入可操作且同步之表: 函數清單、時間戳、時間戳檔與監聽皆含新表, 既有各表之時間戳不變, 廣播恰一則而不含表名', async function() {
            let r = mk()
            let { s, errs, fp } = r
            assert.deepEqual(await poll(s), [])
            let a = await snap(r)
            assert.deepEqual([a.funcs, a.tags.data, a.nChange.tabC], [funcs0, { tabA: 't1' }, 0]) //前提

            assert.equal(s.addTables({ tableNamesExec: ['tabC'], tableNamesSync: ['tabC'] }), undefined)
            let b = await snap(r)
            assert.deepEqual(b, {
                ...a,
                funcs: [...funcs0, 'tabC.select', 'tabC.save'],
                tags: { mode: 'syncKpTable', data: { tabA: 't1', tabC: 't2' } },
                tagsAll: { tabA: 't1', tabC: 't2' },
                file: b.file,
                nChange: { ...a.nChange, tabC: 1 },
            })
            assert.deepEqual(JSON.parse(fs.readFileSync(fp, 'utf8')), { tabA: 't1', tabC: 't2' })
            assert.deepEqual(await poll(s), [{ mode: 'syncFuncs' }])
            assert.deepEqual(await poll(s), [])
            assert.deepEqual(errs, [])
        })

        it('新表之表操作經同一授權函數與operOrm; 新表資料變更時推播含新表之時間戳', async function() {
            let { s, calls, kpOrm } = mk()
            await poll(s)
            s.addTables({ tableNamesExec: ['tabC'], tableNamesSync: ['tabC'] })
            await poll(s)
            assert.deepEqual(await call(s, 'tabC.select', [{ id: 'x' }]), ok(['row']))
            assert.deepEqual(calls.auth, [[{ userId: 'u1', tableName: 'tabC', methodName: 'select', input: { id: 'x' } }]])
            assert.deepEqual(calls.orm, [['u1', 'tabC', 'select', { id: 'x' }]])
            assert.deepEqual(await call(s, 'tabC.select', [], 'u2'), fail('permission denied')) //未獲授權者照常拒絕
            assert.deepEqual(await call(s, 'tabC.del'), fail('can not find function')) //不在建構時之方法清單
            assert.equal(calls.orm.length, 1)
            kpOrm.tabC.emit('change')
            assert.deepEqual(await pollUntil(s), [{ mode: 'syncKpTable', data: { tabA: 't1', tabC: 't3' } }])
        })

        it('一次加入多表, 名稱重複者只加入一次; 只加入表操作者不同步', async function() {
            let r = mk()
            let { s, kpOrm } = r
            await poll(s)
            s.addTables({ tableNamesExec: ['tabC', 'tabD', 'tabC'], tableNamesSync: ['tabD', 'tabD'] })
            let b = await snap(r)
            assert.deepEqual(b.funcs, [...funcs0, 'tabC.select', 'tabC.save', 'tabD.select', 'tabD.save'])
            assert.deepEqual(b.tags.data, { tabA: 't1', tabD: 't2' })
            assert.deepEqual([kpOrm.tabC.listenerCount('change'), kpOrm.tabD.listenerCount('change')], [0, 1])
            assert.deepEqual(await poll(s), [{ mode: 'syncFuncs' }])
        })

        it('已加入者略過: 狀態不變, 沒有任何新增者不廣播; 與新增者並列時既有者之時間戳與監聽數不變', async function() {
            let r = mk()
            let { s } = r
            await poll(s)
            let a = await snap(r)
            for (let args of [[], [null], [{}], [{ tableNamesExec: [], tableNamesSync: [] }], [{ tableNamesExec: ['tabA', 'tabB'], tableNamesSync: ['tabA'] }], [{ tableNamesSync: ['tabA'] }]]) {
                s.addTables(...args)
                assert.deepEqual(await snap(r), a, JSON.stringify(args))
                assert.deepEqual(await poll(s), [])
            }
            s.addTables({ tableNamesExec: ['tabA', 'tabC'], tableNamesSync: ['tabA', 'tabC'] })
            let b = await snap(r)
            assert.deepEqual([b.tags.data, b.nChange.tabA, b.nChangeTableTags], [{ tabA: 't1', tabC: 't2' }, 1, 1])
            assert.deepEqual(await poll(s), [{ mode: 'syncFuncs' }])
            s.addTables({ tableNamesExec: ['tabC'], tableNamesSync: ['tabC'] }) //執行中所加入者再次加入
            assert.deepEqual(await snap(r), b)
            assert.deepEqual(await poll(s), [])
        })

        it('已同步之表其實體已自kpOrm移除, 而與新表一併列入者: 只檢查新增之表, 照常加入', async function() {
            let r = mk()
            let { s, kpOrm } = r
            await poll(s)
            delete kpOrm.tabA
            s.addTables({ tableNamesExec: ['tabA', 'tabC'], tableNamesSync: ['tabA', 'tabC'] })
            let b = await snap(r)
            assert.deepEqual([b.funcs, b.tags.data, b.nChange.tabC], [[...funcs0, 'tabC.select', 'tabC.save'], { tabA: 't1', tabC: 't2' }, 1])
            assert.deepEqual(await poll(s), [{ mode: 'syncFuncs' }])
        })

        it('原只有表操作之表可於其後加入同步: 函數清單不變, 廣播恰一則', async function() {
            let r = mk()
            let { s, kpOrm } = r
            await poll(s)
            s.addTables({ tableNamesSync: ['tabB'] })
            let b = await snap(r)
            assert.deepEqual([b.funcs, b.tags.data, b.nChange.tabB], [funcs0, { tabA: 't1', tabB: 't2' }, 1])
            assert.deepEqual(await poll(s), [{ mode: 'syncFuncs' }])
            kpOrm.tabB.emit('change')
            assert.deepEqual(await pollUntil(s), [{ mode: 'syncKpTable', data: { tabA: 't1', tabB: 't3' } }])
        })

        for (let [name, ext] of [['未給tableNamesSync', { tableNamesSync: undefined }], ['tableNamesSync為空陣列', { tableNamesSync: [] }], ['kpOrm為空物件而不同步', { kpOrm: {} }]]) {
            it(`建構時沒有同步表(${name})者可於其後加入同步, 分兩次加入時推播只掛一個監聽`, async function() {
                let r = mk(ext)
                let { s, kpOrm, fp } = r
                await poll(s)
                assert.deepEqual([s.listenerCount('changeTableTags'), fs.existsSync(fp)], [0, false]) //前提
                kpOrm.tabA = evem()
                kpOrm.tabC = evem()
                s.addTables({ tableNamesSync: ['tabA'] })
                s.addTables({ tableNamesExec: ['tabC'], tableNamesSync: ['tabC'] })
                assert.deepEqual((await call(s, '[sys:getTableTags]'))[1].msg, { mode: 'syncKpTable', data: { tabA: 't1', tabC: 't2' } })
                assert.deepEqual(JSON.parse(fs.readFileSync(fp, 'utf8')), { tabA: 't1', tabC: 't2' })
                assert.equal(s.listenerCount('changeTableTags'), 1)
                assert.deepEqual(await poll(s), [{ mode: 'syncFuncs' }, { mode: 'syncFuncs' }])
                kpOrm.tabA.emit('change')
                assert.deepEqual(await pollUntil(s), [{ mode: 'syncKpTable', data: { tabA: 't3', tabC: 't2' } }])
            })
        }

        it('加表當下另有尚未推播之資料變更: 該變更照常推播, 且晚於加表之告知', async function() {
            let { s, kpOrm } = mk()
            await poll(s)
            kpOrm.tabA.emit('change')
            s.addTables({ tableNamesExec: ['tabC'], tableNamesSync: ['tabC'] })
            assert.deepEqual(await poll(s), [{ mode: 'syncFuncs' }])
            assert.deepEqual(await pollUntil(s), [{ mode: 'syncKpTable', data: { tabA: 't2', tabC: 't3' } }])
        })

        it('clearSync一併移除其後加入者之監聽, 其後之變更不再改變時間戳', async function() {
            let { s, kpOrm } = mk()
            s.addTables({ tableNamesExec: ['tabC'], tableNamesSync: ['tabC', 'tabB'] })
            assert.deepEqual([kpOrm.tabA, kpOrm.tabB, kpOrm.tabC].map((v) => v.listenerCount('change')), [1, 1, 1])
            s.clearSync()
            assert.deepEqual([kpOrm.tabA, kpOrm.tabB, kpOrm.tabC].map((v) => v.listenerCount('change')), [0, 0, 0])
            assert.equal(s.listenerCount('changeTableTags'), 0)
        })

    })

    describe('失敗時狀態不變', function() {

        //useOrm, 把kpOrm之tabC換為指定之實體
        let throwOn = (when) => {
            let ev = evem()
            let on = ev.on
            ev.on = function(name, h) {
                if (when === 'after') {
                    on.call(ev, name, h)
                }
                throw new Error('on failed')
            }
            return ev
        }
        let kC = { tableNamesExec: ['tabC'], tableNamesSync: ['tabC'] }
        let kCD = { tableNamesExec: ['tabC', 'tabD'], tableNamesSync: ['tabD', 'tabC'] }
        class Klass {}

        //cases, [失敗點, 輸入, 訊息, 建構選項, 於建構後對kpOrm之改動]
        //  genTag之建構選項為函數(n)=>值, n為addTables期間第幾次呼叫(自1起)
        let cases = [
            ['輸入為陣列', ['tabC'], 'invalid opt: must be a readable object'],
            ['輸入為字串', 'tabC', 'invalid opt: must be a readable object'],
            ['輸入為類別實例', new Klass(), 'invalid opt: must be a readable object'],
            ['tableNamesExec非陣列', { tableNamesExec: 'tabC' }, 'invalid opt.tableNamesExec: must be an array of non-empty strings when opt.useDbOrm is true'],
            ['tableNamesExec之元素為空字串', { tableNamesExec: ['tabC', ''] }, 'invalid opt.tableNamesExec[1]: must be a non-empty string'],
            ['tableNamesSync非陣列', { tableNamesExec: ['tabC'], tableNamesSync: { 0: 'tabC' } }, 'invalid opt.tableNamesSync: must be an array of non-empty strings'],
            ['tableNamesSync之元素非字串', { tableNamesExec: ['tabC'], tableNamesSync: ['tabC', 5] }, 'invalid opt.tableNamesSync[1]: must be a non-empty string'],
            ['tableNamesSync讀取拋錯', Object.defineProperty({ tableNamesExec: ['tabC'] }, 'tableNamesSync', {
                enumerable: true,
                get: () => {
                    throw new Error('getter')
                },
            }), 'invalid opt.tableNamesSync: must be an array of non-empty strings'],
            ['函數名無法綁定', { tableNamesExec: ['tabC', '__proto__'] }, 'table operation[__proto__.select] can not be bound by the client'],
            ['與kpFunExt衝突', { tableNamesExec: ['tabC', 'ext'] }, 'kpFunExt[ext] conflicts with the table operations of table[ext]'],
            ['與既有函數同一路徑', { tableNamesExec: ['["tabA"]'] }, 'table operation[["tabA"].select] conflicts with table operation[tabA.select] on the client binding path'],
            ['與既有函數互為前綴', { tableNamesExec: ['tabA.select'] }, 'table operation[tabA.select.select] conflicts with table operation[tabA.select] on the client binding path'],
            ['同步表無表操作', { tableNamesExec: ['tabC'], tableNamesSync: ['tabA', 'tabC', 'tabD'] }, 'invalid opt.tableNamesSync[2]: must be in opt.tableNamesExec with \'select\' in opt.methodsExec'],
            ['方法清單無select', { tableNamesExec: ['tabC'], tableNamesSync: ['tabC'] }, 'invalid opt.tableNamesSync[0]: must be in opt.tableNamesExec with \'select\' in opt.methodsExec', { methodsExec: ['save'], tableNamesSync: [] }],
            ['同步表於kpOrm無實體', kC, 'invalid opt.kpOrm[tabC]: must be an EventEmitter', {}, (kpOrm) => {
                delete kpOrm.tabC
            }],
            ['同步表之實體無法監聽', kC, 'invalid opt.kpOrm[tabC]: must be an EventEmitter', {}, (kpOrm) => {
                kpOrm.tabC = { on: 'x' }
            }],
            ['kpOrm為空物件', kC, 'invalid opt.kpOrm[tabC]: must be an EventEmitter', { kpOrm: {} }],
            ['genTag拋錯', kC, 'tag failed', {
                genTag: () => {
                    throw new Error('tag failed')
                },
            }],
            ['第2個表之genTag拋錯', kCD, 'tag failed', {
                genTag: (n) => {
                    if (n === 2) {
                        throw new Error('tag failed')
                    }
                    return 'x'
                },
            }],
            ['genTag回傳空字串', kC, 'invalid opt.genTag: must return a non-empty string', { genTag: () => '' }],
            ['genTag回傳會拒絕之Promise', kC, 'invalid opt.genTag: must return a non-empty string', { genTag: () => Promise.reject(new Error('async tag')) }],
            ['第2個表掛監聽拋錯', kCD, 'kpOrm[tabC] can not listen to change events', {}, (kpOrm) => {
                kpOrm.tabC = throwOn('before')
            }],
            ['第2個表掛上監聽後才拋錯', kCD, 'kpOrm[tabC] can not listen to change events', {}, (kpOrm) => {
                kpOrm.tabC = throwOn('after')
            }],
            ['建構時無同步表而第2個表掛監聽拋錯', kCD, 'kpOrm[tabC] can not listen to change events', { tableNamesSync: [] }, (kpOrm) => {
                kpOrm.tabC = throwOn('after')
            }],
        ]

        for (let [name, input, message, ext = {}, change = () => {}] of cases) {
            it(`${name}: 拋出${message}, 函數清單、時間戳、時間戳檔與監聽數不變, 不廣播, 其後仍可加入`, async function() {
                let state = { fail: false, n: 0, total: 0 }
                let { genTag, ...optExt } = ext
                let r = mk({
                    ...optExt,
                    genTag: () => {
                        state.total++
                        if (state.fail && genTag !== undefined) {
                            state.n++
                            return genTag(state.n)
                        }
                        return `t${state.total}`
                    },
                })
                let { s, errs, kpOrm } = r
                await poll(s)
                let keep = { ...kpOrm }
                change(kpOrm)
                let a = await snap(r)
                let err = null
                state.fail = true
                let reasons = await watchUnhandled(async () => {
                    try {
                        s.addTables(input)
                    }
                    catch (e) {
                        err = e
                    }
                    await drain()
                })
                state.fail = false
                assert.equal(err && err.message, message)
                assert.deepEqual(reasons, [])
                assert.deepEqual(await snap(r), a)
                assert.deepEqual(await poll(s), [])
                assert.deepEqual(errs, [])

                //其後仍可加入(失敗不留下執行中之狀態), 且本次失敗者未被記為已加入
                Object.assign(kpOrm, keep, { tabC: evem() })
                s.addTables(ext.methodsExec ? { tableNamesExec: ['tabC'] } : kC)
                assert.equal((await snap(r)).funcs.includes('tabC.save'), true)
                assert.equal(kpOrm.tabC.listenerCount('change'), ext.methodsExec ? 0 : 1)
                assert.deepEqual(await poll(s), [{ mode: 'syncFuncs' }])
            })
        }

        it('掛監聽之當下即發出change而其後失敗者: 時間戳不變, 其後不推播', async function() {
            let r = mk()
            let { s, kpOrm } = r
            await poll(s)
            let on = kpOrm.tabD.on
            kpOrm.tabD.on = function(name, h) {
                on.call(this, name, h)
                h()
            }
            kpOrm.tabC = throwOn('before')
            let a = await snap(r)
            assert.throws(() => s.addTables(kCD), { message: 'kpOrm[tabC] can not listen to change events' })
            assert.deepEqual(await snap(r), a)
            await new Promise((resolve) => setTimeout(resolve, 400)) //超過推播之合併時間(200毫秒)
            assert.deepEqual(await snap(r), a)
            assert.deepEqual(await poll(s), [])
        })

        it('kpOrm於建構後變為不可讀: 拋出建構時之訊息, 狀態不變, 恢復可讀後仍可加入', async function() {
            let isFail = false
            let r = mk({
                kpOrm: new Proxy({ tabA: evem(), tabB: evem(), tabC: evem() }, {
                    ownKeys: (t) => {
                        if (isFail) {
                            throw new Error('ownKeys failed')
                        }
                        return Reflect.ownKeys(t)
                    },
                }),
            })
            let { s } = r
            await poll(s)
            let a = await snap(r)
            isFail = true
            assert.throws(() => s.addTables(kC), { message: 'invalid opt.kpOrm: must be a readable object when opt.useDbOrm is true' })
            isFail = false
            assert.deepEqual(await snap(r), a)
            assert.deepEqual(await poll(s), [])
            s.addTables(kC)
            assert.deepEqual(await poll(s), [{ mode: 'syncFuncs' }])
        })

        //throwIn, 使用端程式之各拋錯處: 回傳[於建構後之改動, 建構選項]
        let lock = { on: false }
        let throwMsg = (msg) => {
            if (lock.on) {
                throw new Error(msg)
            }
        }
        let throwIn = {
            'genTag': (msg) => [() => {}, {
                genTag: () => {
                    throwMsg(msg)
                    return 't'
                },
            }],
            '通訊物件之on(首次有同步表時註冊)': (msg) => [(kpOrm, s) => {
                let on = s.on
                s.on = (...args) => {
                    if (args[0] === 'changeTableTags') {
                        throwMsg(msg)
                    }
                    return on.apply(s, args)
                }
            }, { tableNamesSync: [] }],
        }

        for (let where of Object.keys(throwIn)) {
            it(`${where}所拋者含近期token時以***取代, 不含者為原錯誤`, async function() {
                for (let [msg, expect] of [['read failed for tk-user-1', 'read failed for ***'], ['read failed', 'read failed']]) {
                    lock.on = false
                    let [change, ext] = throwIn[where](msg)
                    let r = mk(ext)
                    assert.deepEqual((await call(r.s, '[sys:getFuncList]', [], 'tk-user-1'))[0], 'resolve') //使該token記為近期所取得者
                    change(r.kpOrm, r.s)
                    lock.on = true
                    assert.throws(() => r.s.addTables(kC), { message: expect })
                }
                lock.on = false
            })
        }

        //kpOrm之實體無法讀取: 對外為固定訊息, 原錯誤只經診斷輸出(R18)
        let getters = {
            'kpOrm之存取器': (kpOrm, boom) => Object.defineProperty(kpOrm, 'tabC', { enumerable: true, configurable: true, get: boom }),
            '實體之on存取器': (kpOrm, boom) => {
                kpOrm.tabC = Object.defineProperty({}, 'on', { get: boom })
            },
        }
        for (let where of Object.keys(getters)) {
            it(`${where}拋錯: 拋固定訊息, 原錯誤只交給診斷輸出1則且憑證與近期token以***取代`, async function() {
                let calls = []
                let r = mk({ funLog: (...args) => calls.push(args) })
                assert.deepEqual((await call(r.s, '[sys:getFuncList]', [], 'tk-user-1'))[0], 'resolve') //使該token記為近期所取得者
                getters[where](r.kpOrm, () => {
                    throw Object.assign(new Error('connect postgres://admin:pw-9f3c@db.example.com/app failed for tk-user-1'), { code: 'ECONNREFUSED' })
                })
                assert.throws(() => r.s.addTables(kC), { message: 'invalid opt.kpOrm[tabC]: must be an EventEmitter' })
                assert.deepEqual(calls.map((v) => v.slice(0, 2)), [['[w-serv-webdata] can not read opt.kpOrm', { errType: 'Error', errCode: 'ECONNREFUSED' }]])
                assert.equal(calls[0][2].message, 'connect postgres://***@db.example.com/app failed for ***')
                assert.deepEqual(r.errs, [])
                Object.defineProperty(r.kpOrm, 'tabC', { value: evem(), enumerable: true, configurable: true })
                r.s.addTables(kC) //失敗者未被記為已加入
                assert.equal(r.kpOrm.tabC.listenerCount('change'), 1)
            })
        }

        it('本套件之固定訊息原樣拋出, 不因近期token恰為其中之字串而被取代', async function() {
            let r = mk({ genTag: () => (lock.on ? '' : 't') })
            lock.on = false
            let { s, kpOrm } = r
            for (let token of ['must', 'tabC', 'opt.', 'addTables', 'listen', 'non-empty']) {
                assert.deepEqual((await call(s, '[sys:getFuncList]', [], token))[0], 'resolve')
            }
            lock.on = true
            let msgOf = (input) => {
                try {
                    s.addTables(input)
                }
                catch (err) {
                    return err.message
                }
            }
            let rs = [msgOf(['tabC']), msgOf({ tableNamesExec: 'tabC' }), msgOf(kC)]
            let ev = kpOrm.tabC
            delete kpOrm.tabC
            rs.push(msgOf(kC))
            lock.on = false
            kpOrm.tabC = throwOn('before')
            rs.push(msgOf(kC))
            kpOrm.tabC = ev
            s.clearSync()
            rs.push(msgOf(kC))
            assert.deepEqual(rs, [
                'invalid opt: must be a readable object',
                'invalid opt.tableNamesExec: must be an array of non-empty strings when opt.useDbOrm is true',
                'invalid opt.genTag: must return a non-empty string',
                'invalid opt.kpOrm[tabC]: must be an EventEmitter',
                'kpOrm[tabC] can not listen to change events',
                'can not add tables after clearBroadcast or clearSync',
            ])
        })

        it('使用端函數所拋之錯誤含憑證者以***取代', function() {
            let isFail = false
            let { s } = mk({
                genTag: () => {
                    if (isFail) {
                        throw new Error('connect mongodb://admin:pw-9f3c@127.0.0.1 failed')
                    }
                    return 't'
                },
            })
            isFail = true
            assert.throws(() => s.addTables(kC), (err) => err.message.includes('***') && !err.message.includes('pw-9f3c'))
        })

    })

    describe('不可加入之情形', function() {

        let kC = { tableNamesExec: ['tabC'], tableNamesSync: ['tabC'] }
        let msgStop = 'can not add tables after clearBroadcast or clearSync'
        let msgBusy = 'can not add tables while another addTables is in progress'

        it('useDbOrm不為true', function() {
            let s = new WServWebdataServer(evem(), { fpTableTags: `${fdTmp}/x.json`, getUserIdByToken: () => '' })
            cleans.push(() => {
                s.clearBroadcast()
                s.clearSync()
            })
            for (let input of [kC, {}, undefined]) {
                assert.throws(() => s.addTables(input), { message: 'can not add tables when opt.useDbOrm is not true' })
            }
        })

        for (let name of ['clearBroadcast', 'clearSync']) {
            it(`只呼叫${name}後即不可加入, 沒有新增者亦同`, function() {
                let { s, kpOrm } = mk()
                s[name]()
                for (let input of [kC, {}]) {
                    assert.throws(() => s.addTables(input), { message: msgStop })
                }
                assert.equal(kpOrm.tabC.listenerCount('change'), 0)
            })

            for (let where of ['genTag', 'on']) {
                it(`於${where}內呼叫${name}: 拋出固定訊息, 函數清單不變而不留監聽`, async function() {
                    let s = null
                    let r = mk({
                        genTag: () => {
                            if (s !== null && where === 'genTag') {
                                s[name]()
                            }
                            return 't'
                        },
                    })
                    let on = r.kpOrm.tabC.on
                    let nOn = 0
                    r.kpOrm.tabC.on = function(...args) {
                        nOn++
                        let v = on.apply(this, args)
                        if (where === 'on') {
                            s[name]()
                        }
                        return v
                    }
                    s = r.s
                    assert.throws(() => s.addTables(kC), { message: msgStop })
                    assert.equal(nOn, where === 'on' ? 1 : 0) //genTag內停止者不再呼叫實體之on
                    assert.equal(r.kpOrm.tabC.listenerCount('change'), 0)
                    assert.deepEqual((await call(s, '[sys:getFuncList]'))[1].msg, funcs0)
                    assert.deepEqual(s.getTableTags(), { tabA: 't' })
                })
            }
        }

        for (let where of ['genTag', 'on']) {
            it(`於${where}內再次呼叫: 內層拋出固定訊息; 使用端攔下者外層照常完成`, async function() {
                let s = null
                let msgs = []
                let again = () => {
                    try {
                        s.addTables({ tableNamesExec: ['tabD'] })
                    }
                    catch (err) {
                        msgs.push(err.message)
                    }
                }
                let r = mk({
                    genTag: () => {
                        if (s !== null && where === 'genTag') {
                            again()
                        }
                        return 't'
                    },
                })
                let on = r.kpOrm.tabC.on
                r.kpOrm.tabC.on = function(...args) {
                    if (where === 'on') {
                        again()
                    }
                    return on.apply(this, args)
                }
                await poll(r.s)
                s = r.s
                s.addTables(kC)
                assert.deepEqual(msgs, [msgBusy])
                assert.deepEqual((await call(s, '[sys:getFuncList]'))[1].msg, [...funcs0, 'tabC.select', 'tabC.save'])
                assert.deepEqual(await poll(s), [{ mode: 'syncFuncs' }])
            })
        }

    })

    describe('輸入之讀法同建構時', function() {

        let kC = { tableNamesExec: ['tabC'], tableNamesSync: ['tabC'] }

        //kinds, 難以列舉或描述自有鍵之設定物件: 建構時與addTables須同樣讀到或同樣拋錯, 訊息全同; [名稱, 包裝, 訊息(null為照常加入)]
        let boom = () => {
            throw new Error('trap')
        }
        let kinds = [
            ['列舉自有鍵即拋錯', (o) => new Proxy(o, { ownKeys: boom }), null],
            ['兩鍵不可列舉', (o) => {
                let r = { ...o }
                for (let k of ['tableNamesExec', 'tableNamesSync']) {
                    Object.defineProperty(r, k, { enumerable: false })
                }
                return r
            }, null],
            ['描述tableNamesExec即拋錯', (o) => new Proxy(o, {
                getOwnPropertyDescriptor: (t, k) => k === 'tableNamesExec' ? boom() : Reflect.getOwnPropertyDescriptor(t, k),
            }), 'invalid opt.tableNamesExec: must be an array of non-empty strings when opt.useDbOrm is true'],
            ['tableNamesExec非陣列', (o) => ({ ...o, tableNamesExec: 'tabC' }), 'invalid opt.tableNamesExec: must be an array of non-empty strings when opt.useDbOrm is true'],
            ['tableNamesExec之元素為空字串', (o) => ({ ...o, tableNamesExec: ['tabC', ''] }), 'invalid opt.tableNamesExec[1]: must be a non-empty string'],
            ['tableNamesSync非陣列', (o) => ({ ...o, tableNamesSync: 'tabC' }), 'invalid opt.tableNamesSync: must be an array of non-empty strings'],
            ['描述tableNamesSync即拋錯', (o) => new Proxy(o, {
                getOwnPropertyDescriptor: (t, k) => k === 'tableNamesSync' ? boom() : Reflect.getOwnPropertyDescriptor(t, k),
            }), 'invalid opt.tableNamesSync: must be an array of non-empty strings'],
        ]

        for (let [name, wrap, message] of kinds) {
            for (let debug of [false, true]) {
                it(`${name}(opt.debug為${debug}): ${message === null ? '照常加入' : '拋錯而狀態不變'}`, async function() {

                    //建構時
                    let n = 0
                    let build = () => {
                        let s = new WServWebdataServer(evem(), wrap({
                            fpTableTags: `${fdTmp}/ctor-${nFile++}.json`,
                            getUserIdByToken: (token) => token,
                            useDbOrm: true,
                            kpOrm: { tabC: evem() },
                            operOrm: () => [],
                            methodsExec: ['select', 'save'],
                            authorizeExec: () => true,
                            genTag: () => `g${++n}`,
                            ...kC,
                        }))
                        cleans.push(() => {
                            s.clearBroadcast()
                            s.clearSync()
                        })
                        return s
                    }

                    let r = mk({ debug, funLog: () => {} })
                    let { s } = r
                    await poll(s)
                    if (message === null) {
                        assert.deepEqual(build().getTableTags(), { tabC: 'g1' })
                        s.addTables(wrap(kC))
                        let b = await snap(r)
                        assert.deepEqual([b.funcs, b.tags.data], [[...funcs0, 'tabC.select', 'tabC.save'], { tabA: 't1', tabC: 't2' }])
                        assert.deepEqual(await poll(s), [{ mode: 'syncFuncs' }])
                        return
                    }
                    assert.throws(build, { message })
                    let a = await snap(r)
                    assert.throws(() => s.addTables(wrap(kC)), { message })
                    assert.deepEqual(await snap(r), a)
                    assert.deepEqual(await poll(s), [])
                })
            }
        }

        it('兩鍵為存取器者各只讀取一次', async function() {
            let { s } = mk({ debug: true, funLog: () => {} })
            let reads = []
            let input = {}
            for (let k of ['tableNamesExec', 'tableNamesSync']) {
                Object.defineProperty(input, k, {
                    enumerable: true,
                    get: () => {
                        reads.push(k)
                        return ['tabC']
                    },
                })
            }
            s.addTables(input)
            assert.deepEqual(reads, ['tableNamesExec', 'tableNamesSync'])
        })

    })

    describe('未宣告之鍵', function() {

        let input = { tableNamesExec: ['tabC'], tableNameSync: ['tabC'], debug: true, funLog: 5 }
        let msg = '[w-serv-webdata addTables] invalid opt.tableNameSync: unknown option, ignored'

        it('建構時之opt.debug為true時提示1則(不含值), 有opt.funLog者只交給它', async function() {
            let { s } = mk({ debug: true })
            let { logs } = await captureConsole(() => s.addTables(input))
            assert.deepEqual(logs, [['warn', msg]])
            getOptReader.resetWarned()
            let got = []
            let r = mk({ debug: true, funLog: (...args) => got.push(args) })
            let c = await captureConsole(() => r.s.addTables(input))
            assert.deepEqual([c.logs, got.map((v) => v[0])], [[], [msg]])
        })

        it('建構時未給opt.debug者不提示, 不由addTables之輸入決定', async function() {
            let { s } = mk()
            let { logs } = await captureConsole(() => s.addTables(input))
            assert.deepEqual(logs, [])
            assert.deepEqual((await call(s, '[sys:getTableTags]'))[1].msg.data, { tabA: 't1' })
        })

    })

})
