import assert from 'assert'
import fs from 'fs'
import evem from 'wsemi/src/evem.mjs'
import genPm from 'wsemi/src/genPm.mjs'
import isCallbackFun from 'wsemi/src/isCallbackFun.mjs'
import WServWebdataServer from '../src/WServWebdataServer.mjs'
import WServWebdataClient from '../src/WServWebdataClient.mjs'
import { drain, genRun, linkCtl } from './tools/clientHarness.mjs'
import { genUnreadables } from './tools/unreadable.mjs'
import { buildTracked } from './tools/buildTracked.mjs'
import { isTagDef } from './tools/tagDef.mjs'


//函數站點之判定(帳本R21): 一律以wsemi之isCallbackFun判定: 可讀(dspec〈輸入參數之檢測機制〉§4 V11「讀取即拋錯即無效」)、為函數(§3.6 F1)、且非async generator函數(呼叫它不執行本體);
//  wsemi 1.9.96起isfun以typeof判定, 對已撤銷之函數Proxy與async generator函數回true, 故不可用於函數站點, 本檔逐站點釘住其收拒
describe('unit-callbackFun', function() {

    //fdTmp, 本測試暫存檔之專用資料夾, 測完即刪
    let fdTmp = './test/_tmp/unit-callbackFun'

    //cleans, 測完須停止之輪詢與廣播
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

    let run = genRun(WServWebdataClient, cleans)

    //syncGens, sync generator函數之三種形態: 同async generator函數, 呼叫它不執行本體
    let syncGens = () => {
        let sg = function* () {}
        return [
            { name: 'sync-generator', value: sg },
            { name: 'bound-sync-generator', value: sg.bind(null) },
            { name: 'proxy-of-sync-generator', value: new Proxy(sg, {}) },
        ]
    }

    //asyncGens, async generator函數之三種形態
    let asyncGens = () => {
        let ag = async function* () {}
        return [
            { name: 'async-generator', value: ag },
            { name: 'bound-async-generator', value: ag.bind(null) },
            { name: 'proxy-of-async-generator', value: new Proxy(ag, {}) },
        ]
    }

    //unusables, wsemi 1.9.96之isfun回true而本套件不可用者: async generator函數、已撤銷與全陷阱拋錯之函數Proxy
    let unusables = () => [
        ...asyncGens(),
        ...genUnreadables().filter((u) => u.kind === 'tag' && typeof u.value === 'function'),
    ]

    //forgedTagFun, 帶不可寫之偽標籤之真函數(以typeof判定仍為函數)
    let forgedTagFun = (f = () => {}) => {
        Object.defineProperty(f, Symbol.toStringTag, { value: 'Foo' })
        return f
    }

    //nListeners, 事件物件上之監聽總數
    let nListeners = (ev) => ev.eventNames().reduce((s, e) => s + ev.listenerCount(e), 0)

    describe('判定本身(本套件對wsemi之isCallbackFun所依賴之收拒)', function() {

        it('各種函數(一般、箭頭、async、class、bound、方法)、帶偽標籤之真函數、函數之Proxy(含has陷阱拋錯者)為可用', function() {
            let plain = function() {}
            let cases = [
                function() {},
                () => {},
                async () => {},
                class {},
                plain.bind(null),
                { m() {} }.m,
                forgedTagFun(),
                new Proxy(function() {}, {}),
                new Proxy(function() {}, {
                    has: () => {
                        throw new Error('has')
                    },
                }),
            ]
            for (let i = 0; i < cases.length; i++) {
                assert.ok(isCallbackFun(cases[i]) === true, `第${i}個應為可用`)
            }
        })

        it('generator函數(async與sync, 含bound與其Proxy)、不可讀者、非函數(含偽造函數標籤之物件)為不可用, 皆不拋錯', function() {
            let cases = [
                ...unusables(),
                ...syncGens(),
                ...genUnreadables().filter((u) => u.kind === 'tag'),
                { name: 'forged-function-tag-object', value: { [Symbol.toStringTag]: 'Function' } },
                { name: 'undefined', value: undefined },
                { name: 'null', value: null },
                { name: 'number', value: 1 },
                { name: 'string', value: 'a' },
                { name: 'object', value: {} },
                { name: 'array', value: [] },
            ]
            for (let u of cases) {
                assert.ok(isCallbackFun(u.value) === false, `${u.name}應為不可用`)
            }
        })

        it('第2次起讀取標籤才拋錯之函數Proxy: 可用(判定只讀標籤一次)', function() {
            let n = 0
            let v = new Proxy(function() {}, {
                get: (t, k, r) => {
                    if (k === Symbol.toStringTag) {
                        n++
                        if (n > 1) {
                            throw new Error('second read')
                        }
                    }
                    return Reflect.get(t, k, r)
                },
            })
            assert.ok(isCallbackFun(v) === true)
        })

    })

    describe('前端建構之函數站點', function() {

        let validBase = () => {
            return { getToken: () => 'tok', getServerMethods: () => {}, recvData: () => {} }
        }

        //expectThrow, 建構須拋msg, 且拋錯當下無遺留之interval(帳本R12: 於建構任何元件之前拋錯)
        let expectThrow = (cl, opt, msg, note) => {
            let r = buildTracked(() => new WServWebdataClient(cl, opt))
            assert.ok(r.err !== null && r.err.message === msg, `${note}: 應拋[${msg}], 實得[${r.err && r.err.message}]`)
            assert.strict.equal(r.nLeft, 0, `${note}: 建構失敗時遺留interval`)
        }

        it('基準設定可建構', function() {
            assert.strict.equal(buildTracked(() => new WServWebdataClient(linkCtl().cl, validBase())).err, null)
        })

        it('四個選填之回調函數為不可用之函數: 視為未給, 首次同步照常完成且無error事件', async function() {
            this.timeout(60000)
            let logs = []
            for (let key of ['getRefreshState', 'getRefreshTable', 'getBeforeUpdateTableTags', 'getAfterUpdateTableTags']) {
                for (let u of unusables()) {
                    logs.push({ note: `${key} × ${u.name}`, log: run(linkCtl().cl, { [key]: u.value }, { raw: [key] }) })
                }
            }
            await Promise.all(logs.map(({ log }) => log.tr.wait({ type: 'hook', name: 'recvData' })))
            await drain()
            for (let { note, log } of logs) {
                assert.strict.deepEqual(log.recv, [{ tableName: 'tabA', data: [{ id: 'row-of-tabA.select' }] }], note)
                assert.strict.deepEqual(log.errors, [], note)
                log.cl.clearBroadcast()
                log.cl.clearSync()
            }
        })

        it('設定鍵getToken、getServerMethods、recvData為不可用之函數: 拋invalid opt.<鍵>', function() {
            let keys = ['getToken', 'getServerMethods', 'recvData']
            for (let key of keys) {
                for (let u of unusables()) {
                    expectThrow(linkCtl().cl, { ...validBase(), [key]: u.value }, `invalid opt.${key}: must be a function`, `${key} × ${u.name}`)
                }
            }
        })

        it('通訊物件之on、execute、removeListener與off(兩者皆)為不可用之函數: 拋對應訊息', function() {
            for (let u of unusables()) {
                let c1 = linkCtl().cl
                c1.on = u.value
                expectThrow(c1, validBase(), 'instWConverClient is not an EventEmitter', `on × ${u.name}`)
                let c2 = linkCtl().cl
                c2.execute = u.value
                expectThrow(c2, validBase(), 'instWConverClient.execute is not a function', `execute × ${u.name}`)
                let c3 = linkCtl().cl
                c3.removeListener = u.value
                c3.off = u.value
                expectThrow(c3, validBase(), 'instWConverClient is not an EventEmitter', `removeListener+off × ${u.name}`)
            }
        })

        //停止時移除本套件之監聽依序試removeListener、off之可用者
        it('removeListener、off其一不可用而另一可用: 照常建構, 停止時以可用者移除全部監聽', function() {
            for (let u of unusables()) {
                for (let key of ['removeListener', 'off']) {
                    let cl = linkCtl().cl
                    cl[key] = u.value //另一者維持原函數(可用)
                    let n0 = nListeners(cl)
                    let c = new WServWebdataClient(cl, validBase())
                    let nBuilt = nListeners(cl)
                    c.clearBroadcast()
                    c.clearSync()
                    assert.ok(nBuilt > n0, `${key} × ${u.name}: 建構後有監聽`)
                    assert.strict.equal(nListeners(cl), n0, `${key} × ${u.name}: 停止後本套件之監聽皆移除`)
                }
            }
        })

    })

    describe('伺服端建構之函數站點', function() {

        let validBase = () => {
            return {
                fpTableTags: `${fdTmp}/tags.json`,
                getUserIdByToken: async() => 'u1',
                useDbOrm: true,
                kpOrm: { tabA: evem() },
                operOrm: async() => [],
                tableNamesExec: ['tabA'],
                methodsExec: ['select'],
                tableNamesSync: ['tabA'],
                authorizeExec: async() => true,
                kpFunExt: { f1: async() => 1 },
            }
        }

        let expectThrow = (inst, opt, msg, note) => {
            let r = buildTracked(() => new WServWebdataServer(inst, opt))
            assert.ok(r.err !== null && r.err.message === msg, `${note}: 應拋[${msg}], 實得[${r.err && r.err.message}]`)
            assert.strict.equal(r.nLeft, 0, `${note}: 建構失敗時遺留interval`)
        }

        it('基準設定可建構', function() {
            assert.strict.equal(buildTracked(() => new WServWebdataServer(evem(), validBase())).err, null)
        })

        it('genTag為不可用之函數: 視為未給, 同步表之時間戳取自內建產生器', function() {
            for (let u of unusables()) {
                let srv = new WServWebdataServer(evem(), { ...validBase(), genTag: u.value })
                let tags = srv.getTableTags()
                srv.clearBroadcast()
                srv.clearSync()
                assert.strict.deepEqual(Object.keys(tags), ['tabA'], u.name)
                assert.strict.equal(isTagDef(tags.tabA), true, `${u.name}: ${tags.tabA}`)
            }
        })

        it('設定鍵與kpFunExt之值為不可用之函數: 拋對應之invalid opt.*', function() {
            let keys = [
                ['getUserIdByToken', 'invalid opt.getUserIdByToken: must be a function'],
                ['operOrm', 'invalid opt.operOrm: must be a function when opt.useDbOrm is true'],
                ['authorizeExec', 'invalid opt.authorizeExec: must be a function when opt.useDbOrm is true'],
            ]
            for (let u of unusables()) {
                for (let [key, msg] of keys) {
                    expectThrow(evem(), { ...validBase(), [key]: u.value }, msg, `${key} × ${u.name}`)
                }
                expectThrow(evem(), { ...validBase(), kpFunExt: { f1: u.value } }, 'invalid opt.kpFunExt[f1]: must be a function', `kpFunExt × ${u.name}`)
            }
        })

        it('通訊物件之on、off與kpOrm各表之on為不可用之函數: 拋對應訊息', function() {
            for (let u of unusables()) {
                for (let key of ['on', 'off']) {
                    let inst = evem()
                    inst[key] = u.value
                    expectThrow(inst, validBase(), 'instWConverServer is not an EventEmitter', `${key} × ${u.name}`)
                }
                let ev = evem()
                ev.on = u.value
                expectThrow(evem(), { ...validBase(), kpOrm: { tabA: ev } }, 'invalid opt.kpOrm[tabA]: must be an EventEmitter', `kpOrm.on × ${u.name}`)
            }
        })

        it('kpOrm各表之removeListener不可用而off可用: clearSync以off移除change監聽', function() {
            for (let u of unusables()) {
                let ev = evem()
                ev.removeListener = u.value
                let srv = new WServWebdataServer(evem(), { ...validBase(), kpOrm: { tabA: ev } })
                let nBuilt = ev.listenerCount('change')
                srv.clearBroadcast()
                srv.clearSync()
                assert.strict.equal(nBuilt, 1, `${u.name}: 建構後有change監聽`)
                assert.strict.equal(ev.listenerCount('change'), 0, `${u.name}: 停止後移除`)
            }
        })

        //兩者皆不可用時皆不呼叫(以apply計數之async generator函數為off, 呼叫它不拋錯故只能由次數觀察)
        it('kpOrm各表之removeListener與off皆不可用: clearSync不呼叫任一者, 停止照常完成', function() {
            let n = 0
            let ev = evem()
            ev.removeListener = new Proxy(async function* () {}, {
                apply: (t, th, args) => {
                    n++
                    return Reflect.apply(t, th, args)
                },
            })
            ev.off = ev.removeListener
            let srv = new WServWebdataServer(evem(), { ...validBase(), kpOrm: { tabA: ev } })
            srv.clearBroadcast()
            srv.clearSync()
            assert.strict.equal(n, 0)
        })

        it('帶偽標籤之真函數與has陷阱拋錯之函數Proxy為可用: 照常建構並實際呼叫', async function() {
            let boom = () => {
                throw new Error('has')
            }
            for (let [name, wrap] of [['forged-tag', (f) => forgedTagFun(f)], ['has-trap', (f) => new Proxy(f, { has: boom })]]) {
                let calls = 0
                let inst = evem()
                let srv = new WServWebdataServer(inst, {
                    ...validBase(),
                    getUserIdByToken: wrap(async() => {
                        calls++
                        return 'u1'
                    }),
                })
                let pm = genPm()
                srv.emit('execute', 'f1', { __sysToken__: 'tk', __sysInputArgs__: [] }, pm)
                let r = await pm
                srv.clearBroadcast()
                srv.clearSync()
                assert.strict.deepEqual(r, { state: 'success', msg: 1 }, name)
                assert.strict.equal(calls, 1, `${name}: getUserIdByToken被呼叫`)
            }
        })

    })

    describe('觀察回調opt.onTrace: 不可用之函數不轉交', function() {

        //counted, 以apply陷阱計呼叫次數(標籤取自目標函數)
        let counted = (target) => {
            let c = { n: 0 }
            c.f = new Proxy(target, {
                apply: (t, th, args) => {
                    c.n++
                    return Reflect.apply(t, th, args)
                },
            })
            return c
        }

        it('前端與伺服端: async generator函數之onTrace不被呼叫(一般函數者被呼叫)', function() {
            let mkClient = (onTrace) => new WServWebdataClient(linkCtl().cl, { getServerMethods: () => {}, recvData: () => {}, onTrace })
            let mkServer = (onTrace) => new WServWebdataServer(evem(), { fpTableTags: `${fdTmp}/tags-trace.json`, onTrace })
            for (let [name, mk] of [['client', mkClient], ['server', mkServer]]) {
                let good = counted(() => {})
                let bad = counted(async function* () {})
                for (let c of [good, bad]) {
                    let inst = mk(c.f)
                    inst.clearBroadcast()
                    inst.clearSync()
                }
                assert.ok(good.n > 0, `${name}: 對照組之onTrace被呼叫`)
                assert.strict.equal(bad.n, 0, `${name}: async generator函數不轉交`)
            }
        })

    })

    describe('前端$fapi之末參數', function() {

        it('async generator函數不視為進度回調(同一般資料參數送出); 帶偽標籤之真函數為進度回調', async function() {
            this.timeout(60000)
            let { cl, inputs } = linkCtl()
            //progs, 使用端之tabA.select(不帶第4參數signal)交給execute之第3參數(進度回調), 須於run之前掛上
            let progs = []
            let execute = cl.execute
            cl.execute = function(func, input, cbProgress, opt) {
                if (func === 'tabA.select' && opt === undefined) {
                    progs.push(cbProgress)
                }
                return execute.call(this, func, input, cbProgress, opt)
            }
            let log = run(cl)
            await log.tr.wait({ type: 'hook', name: 'getServerMethods' })
            let sentArgs = (n) => inputs.slice(n).map((v) => v.__sysInputArgs__).filter((a) => Array.isArray(a) && a.length > 0)
            for (let u of asyncGens()) {
                let n = inputs.length
                await log.fapi.tabA.select({ id: 'a' }, u.value)
                let a = sentArgs(n)
                assert.ok(a.length === 1 && a[0].length === 2 && a[0][1] === u.value, `${u.name}: 資料參數`)
                assert.ok(progs[progs.length - 1] !== u.value, `${u.name}: 不交給execute作進度回調`)
            }
            let n = inputs.length
            let fprog = forgedTagFun()
            await log.fapi.tabA.select({ id: 'a' }, fprog)
            let a = sentArgs(n)
            assert.ok(a.length === 1 && a[0].length === 1, '帶偽標籤之真函數: 進度回調, 不送')
            assert.ok(progs[progs.length - 1] === fprog, '交給execute之進度回調即末參數')
        })

    })

    describe('同步表之select被使用端替換為不可用之函數', function() {

        //若照呼叫, 於refreshTable監聽內拋錯而pm永不結束, 批次不收尾
        it('以字串can not find table operation select結束該表之取資料, 批次照常收尾', async function() {
            this.timeout(200000)
            for (let u of unusables()) {
                let { cl } = linkCtl()
                let log = run(cl, {
                    getServerMethods: (r) => {
                        r.tabA.select = u.value
                    },
                })
                await log.tr.wait({ type: 'hook', name: 'getAfterUpdateTableTags' })
                assert.strict.deepEqual(log.rawErrors, [{ msg: 'can not get table data: tabA', err: 'can not find table operation select', tableName: 'tabA', timeTag: 't1' }], u.name)
                assert.strict.deepEqual(log.recv, [], u.name)
                log.cl.clearBroadcast()
                log.cl.clearSync()
            }
        })

    })

    //前提: 本檔之敵意值確為wsemi 1.9.96之isfun回true者(typeof為function), 否則上述收拒案無鑑別力
    it('前提: 不可用之敵意值typeof皆為function', function() {
        let vs = unusables()
        assert.strict.equal(vs.length, 5, '3種async generator、已撤銷與全陷阱拋錯之函數Proxy')
        for (let u of vs) {
            assert.ok(typeof u.value === 'function', u.name)
        }
    })

})
