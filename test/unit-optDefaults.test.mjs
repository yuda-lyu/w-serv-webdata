import assert from 'assert/strict'
import fs from 'fs'
import evem from 'wsemi/src/evem.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import * as namespaceObj from '../src/funcPath.mjs'
import WServWebdataServer from '../src/WServWebdataServer.mjs'
import WServWebdataServerExec from '../src/WServWebdataServerExec.mjs'
import WServWebdataClient from '../src/WServWebdataClient.mjs'
import { drain, genRun, linkCtl } from './tools/clientHarness.mjs'
import { isTagDef } from './tools/tagDef.mjs'
import { sendExec, sendPoll, waitReply, out, ok, fail, countTimers, captureConsole } from './tools/serverHarness.mjs'


//兩端選項之讀取: 一般之鍵型別不對者視為未給而取預設(opt.debug時提示), 嚴格之鍵給了而無效者拒絕並回固定訊息, opt須為一般物件, 每鍵只讀一次, 建構失敗不留副作用
//  規格: 主控規格〈輸入參數之檢測機制〉; 規則帳本R2、R20、R21
describe('unit-optDefaults', function() {

    //fdTmp, 本測試暫存檔之專用資料夾, 測完即刪
    let fdTmp = './test/_tmp/unit-optDefaults'
    let fpTableTags = `${fdTmp}/tableTags.json`

    //cleans, 測完須停止之前後端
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

    let run = genRun(WServWebdataClient, cleans)

    //TS, TC, TE, 三個入口之提示標籤
    let TS = 'w-serv-webdata WServWebdataServer'
    let TC = 'w-serv-webdata WServWebdataClient'

    //SECRET, 傳入之值與存取器所拋訊息內之字樣, 任何訊息皆不得含之
    let SECRET = 'SECRET-opt-7c30'

    //buildS, buildC, 建構並登記停止
    let track = (inst) => {
        cleans.push(() => {
            inst.clearBroadcast()
            inst.clearSync()
        })
        return inst
    }
    let buildS = (opt, inst = evem()) => track(new WServWebdataServer(inst, opt))
    let buildC = (opt, cl = linkCtl().cl) => track(new WServWebdataClient(cl, opt))

    //validS, validC, validE, 三個入口之有效設定(含全部選項)
    let validS = (ext = {}) => ({
        useDbOrm: true,
        kpOrm: { tabA: evem(), tabB: evem() },
        operOrm: () => ['row'],
        tableNamesExec: ['tabA', 'tabB'],
        tableNamesSync: ['tabA', 'tabB'],
        methodsExec: ['select', 'save'],
        authorizeExec: () => true,
        getUserIdByToken: (token) => token,
        sysFuncsPublic: ['[sys:getFuncList]', '[sys:polling]'],
        kpFunExt: { ext: () => 'ext-done' },
        fpTableTags,
        genTag: () => 'tag-user',
        checkTimeoutMs: 5000,
        maxClients: 5,
        onTrace: () => {},
        logDetail: true,
        funLog: () => {},
        ...ext,
    })
    let validC = (ext = {}) => ({
        getToken: () => 'tok',
        tokenTimeoutMs: 5000,
        getServerMethods: () => {},
        recvData: () => {},
        getRefreshState: () => {},
        getRefreshTable: () => {},
        getBeforeUpdateTableTags: () => {},
        getAfterUpdateTableTags: () => {},
        onTrace: () => {},
        logDetail: true,
        funLog: () => {},
        ...ext,
    })
    let validE = (ext = {}) => ({
        getUserIdByToken: (token) => token,
        useDbOrm: true,
        operOrm: () => ['row'],
        tableNames: ['tabA'],
        methods: ['select'],
        authorizeExec: () => true,
        kpFunExt: { ext: () => 'ext-done' },
        sysFuncsPublic: ['[sys:getFuncList]'],
        checkTimeoutMs: 5000,
        ...ext,
    })

    //withGetter, 複製opt並把key改為存取器
    let withGetter = (opt, key, get) => Object.defineProperty({ ...opt }, key, { configurable: true, enumerable: true, get })
    let boom = () => {
        throw new Error(SECRET)
    }

    //snapshot, 通訊物件於建構前後須相同之狀態
    let events = ['execute', 'error', 'openOnce', 'open', 'missed', 'broadcast', 'refreshState', 'refreshTable', 'getData', 'beforeUpdateTableTags', 'afterUpdateTableTags', 'changeTableTags', 'clientEnter', 'clientLeave']
    let snapshot = (inst) => ({
        keys: Reflect.ownKeys(inst),
        n: events.map((k) => (typeof inst.listenerCount === 'function' ? inst.listenerCount(k) : 0)),
        nTimer: countTimers(),
        file: fs.existsSync(fpTableTags) ? fs.readFileSync(fpTableTags, 'utf8') : null,
    })

    //expectReject, 建構須拋message, 且不擴充通訊物件、不掛監聽、不留計時器、不改時間戳檔
    let expectReject = async (build, inst, message, note = '') => {
        fs.writeFileSync(fpTableTags, 'PRE', 'utf8')
        await drain()
        let s0 = snapshot(inst)
        let err = null
        try {
            build()
        }
        catch (e) {
            err = e
        }
        assert.equal(err && err.message, message, note)
        assert.deepEqual(snapshot(inst), s0, note)
        fs.rmSync(fpTableTags, { force: true })
    }

    async function* asyncGen() {
        yield 1
    }

    //notFuns, 型別不對之值(函數鍵)
    let notFuns = [['字串', 'fn'], ['1', 1], ['0', 0], ['{}', {}], ['[]', []], ['true', true]]
    let unusables = [...notFuns, ['async generator函數', asyncGen]]
    let notBols = [['\'true\'', 'true'], ['1', 1], ['0', 0], ['空字串', ''], ['{}', {}], ['[]', []], ['函數', () => true], ['Object(true)', Object(true)]]

    describe('一般之鍵型別不對者取預設而不提示(未給debug)', function() {

        for (let [name, value] of unusables) {

            it(`伺服端genTag為${name}: 用內建產生器`, async function() {
                let s = null
                let { logs } = await captureConsole(() => {
                    s = buildS(validS({ genTag: value, funLog: undefined }))
                })
                assert.deepEqual(Object.values(s.getTableTags()).map(isTagDef), [true, true])
                assert.deepEqual(logs, [])
            })

            it(`兩端onTrace為${name}: 視為未給, 運作照常`, async function() {
                let s = null
                let log = null
                let { logs } = await captureConsole(async () => {
                    s = buildS(validS({ onTrace: value, funLog: undefined }))
                    assert.deepEqual(out(await waitReply(sendPoll(s, 'c1', 'u1'))), ['resolve', []])
                    log = run(linkCtl().cl, { onTrace: value })
                    await log.tr.wait({ type: 'hook', name: 'recvData' })
                    await drain()
                })
                assert.deepEqual(log.errors, [])
                assert.deepEqual(logs, [])
            })

            it(`前端四個選填之回調為${name}: 視為未給, 首次同步照常完成`, async function() {
                let { logs } = await captureConsole(async () => {
                    for (let key of ['getRefreshState', 'getRefreshTable', 'getBeforeUpdateTableTags', 'getAfterUpdateTableTags']) {
                        let log = run(linkCtl().cl, { [key]: value }, { raw: [key] })
                        await log.tr.wait({ type: 'hook', name: 'recvData' })
                        await drain()
                        assert.deepEqual(log.recv, [{ tableName: 'tabA', data: [{ id: 'row-of-tabA.select' }] }], key)
                        assert.deepEqual(log.rawErrors, [], key)
                    }
                })
                assert.deepEqual(logs, [])
            })

        }

        //stopAndThrow, 前端之診斷輸出: 於回調內停止後拋錯
        let stopAndThrow = async (opt) => {
            let { logs } = await captureConsole(async () => {
                let log = run(linkCtl().cl, {
                    getAfterUpdateTableTags: () => {
                        log.cl.clearBroadcast()
                        log.cl.clearSync()
                        throw new Error(SECRET)
                    },
                    ...opt,
                })
                await log.tr.wait({ type: 'hook', name: 'getAfterUpdateTableTags' })
                await drain()
            })
            return logs
        }
        let label = '[w-serv-webdata] callback error after stop'
        let safe = { hook: 'getAfterUpdateTableTags', errType: 'Error' }

        for (let [name, value] of notBols) {
            it(`logDetail為${name}: 診斷輸出不含細節`, async function() {
                assert.deepEqual(await stopAndThrow({ logDetail: value }), [['error', label, safe]])
                let { logs } = await captureConsole(() => {
                    buildS(validS({ logDetail: value, funLog: undefined }))
                })
                assert.deepEqual(logs, [])
            })
        }

        for (let [name, value] of notFuns) {
            it(`funLog為${name}: 診斷輸出寫console`, async function() {
                assert.deepEqual(await stopAndThrow({ funLog: value }), [['error', label, safe]])
                let { logs } = await captureConsole(() => {
                    buildS(validS({ funLog: value, getUserIdByToken: undefined }))
                })
                assert.deepEqual(logs.map((v) => v[0]), ['warn'])
                assert.deepEqual(logs[0][2], { fn: 'w-serv-webdata', reason: 'noGetUserIdByToken' })
            })
        }

    })

    describe('opt.debug恰為true時每鍵提示1則', function() {

        //kpTip, 各端之鍵、型別不對之值與提示之後半
        let fun = 'must be a function, using default none'
        let int = 'must be an integer from 1 to 2147483647, using default 10000'
        let kpTip = [
            ['S', 'genTag', SECRET, 'must be a function, using default the built-in random tag generator'],
            ['S', 'checkTimeoutMs', SECRET, int],
            ['S', 'maxClients', SECRET, int],
            ['S', 'onTrace', SECRET, fun],
            ['S', 'logDetail', SECRET, 'must be a boolean, using default false'],
            ['S', 'funLog', SECRET, fun],
            ['C', 'tokenTimeoutMs', SECRET, int],
            ['C', 'getRefreshState', SECRET, fun],
            ['C', 'getRefreshTable', SECRET, fun],
            ['C', 'getBeforeUpdateTableTags', SECRET, fun],
            ['C', 'getAfterUpdateTableTags', SECRET, fun],
            ['C', 'onTrace', SECRET, fun],
            ['C', 'logDetail', SECRET, 'must be a boolean, using default false'],
            ['C', 'funLog', SECRET, fun],
        ]

        //notices, 以指定之debug建構1次, 回傳{ logs, calls }
        let notices = async (side, key, isGetter, value, debug, hasFunLog) => {
            let calls = []
            let base = side === 'S' ? validS() : validC()
            base.funLog = hasFunLog ? (...args) => calls.push(args) : undefined
            base.debug = debug
            let opt = isGetter ? withGetter(base, key, boom) : { ...base, [key]: value }
            let { logs } = await captureConsole(() => {
                if (side === 'S') {
                    buildS(opt)
                }
                else {
                    buildC(opt)
                }
            })
            return { logs, calls }
        }

        for (let [side, key, value, tail] of kpTip) {
            let tag = side === 'S' ? TS : TC
            let text = `[${tag}] invalid opt.${key}: ${tail}`

            for (let isGetter of [false, true]) {
                let reason = isGetter ? 'unreadable' : 'invalid'
                it(`${side === 'S' ? '伺服端' : '前端'}${key}${isGetter ? '之存取器拋錯' : '型別不對'}: 恰1則, 不含傳入之值; 同一行程第2次建構不再提示`, async function() {
                    if (key !== 'funLog') {
                        let r = await notices(side, key, isGetter, value, true, true)
                        assert.deepEqual(r.calls, [[text, { fn: tag, reason, key }]])
                        assert.deepEqual(r.logs, [])
                        assert.deepEqual((await notices(side, key, isGetter, value, true, true)).calls, [])
                        getOptReader.resetWarned()
                    }
                    let r = await notices(side, key, isGetter, value, true, false)
                    assert.deepEqual(r.logs, [['warn', text]])
                    assert.deepEqual((await notices(side, key, isGetter, value, true, false)).logs, [])
                })

                it(`${side === 'S' ? '伺服端' : '前端'}${key}${isGetter ? '之存取器拋錯' : '型別不對'}而debug非恰為true: 0則`, async function() {
                    for (let debug of ['true', 1, false, undefined]) {
                        let r = await notices(side, key, isGetter, value, debug, false)
                        assert.deepEqual(r.logs, [], String(debug))
                    }
                })
            }
        }

        it('全部選項有效而debug為true: 0則', async function() {
            let calls = []
            let { logs } = await captureConsole(() => {
                buildS(validS({ debug: true, funLog: (...args) => calls.push(args) }))
                buildC(validC({ debug: true, funLog: (...args) => calls.push(args) }))
            })
            assert.deepEqual([logs, calls], [[], []])
        })

    })

    describe('opt給了而非一般物件', function() {

        class Opt {}
        let revoked = (target) => {
            let r = Proxy.revocable(target, {})
            r.revoke()
            return r.proxy
        }
        let message = 'invalid opt: must be a readable object'

        //genKinds, 九類非一般物件; 可掛屬性者掛上有效設定, 使拒絕只因其種類
        let genKinds = (valid) => [
            ['字串', SECRET],
            ['數字', 1],
            ['布林', true],
            ['陣列', Object.assign([], valid)],
            ['函數', Object.assign(() => {}, valid)],
            ['類別實例', Object.assign(new Opt(), valid)],
            ['Object.create({…})', Object.create(valid)],
            ['Map', Object.assign(new Map(), valid)],
            ['已撤銷之Proxy', revoked(valid)],
        ]

        it('前端: 拋固定訊息, 無副作用', async function() {
            for (let [name, opt] of genKinds(validC())) {
                let { cl, sent } = linkCtl()
                await expectReject(() => new WServWebdataClient(cl, opt), cl, message, name)
                assert.deepEqual(sent, [], name)
            }
        })

        it('伺服端: 拋固定訊息, 無副作用', async function() {
            for (let [name, opt] of genKinds(validS())) {
                let inst = evem()
                await expectReject(() => new WServWebdataServer(inst, opt), inst, message, name)
            }
        })

        it('資料通道直接建構: 拋固定訊息, 無副作用', async function() {
            for (let [name, opt] of genKinds(validE())) {
                let inst = evem()
                await expectReject(() => new WServWebdataServerExec(inst, opt), inst, message, name)
            }
        })

        it('伺服端而instWConverServer未給: 先有其原提示1則; 缺on者先拋其訊息', async function() {
            for (let [name, opt] of genKinds(validS())) {
                let { logs } = await captureConsole(() => {
                    assert.throws(() => new WServWebdataServer(undefined, opt), { message }, name)
                })
                assert.deepEqual(logs, [['log', 'instWConverServer is not an effective object, and set instWConverServer to an EventEmitter']], name)
                let inst = evem()
                inst.on = undefined
                await expectReject(() => new WServWebdataServer(inst, opt), inst, 'instWConverServer is not an EventEmitter', name)
            }
        })

        it('undefined與null視為未給: 伺服端與資料通道建構成功, 前端因必填之回調而拋錯', async function() {
            for (let opt of [undefined, null]) {
                let inst = evem()
                new WServWebdataServerExec(inst, opt)
                assert.deepEqual(out(await waitReply(sendExec(inst, '[sys:getFuncList]'))), ok([]))
                let { cl } = linkCtl()
                await expectReject(() => new WServWebdataClient(cl, opt), cl, 'invalid opt.getServerMethods: must be a function', String(opt))
            }
        })

    })

    describe('每鍵只讀一次, 存取器拋錯者不外洩原文', function() {

        //counting, 全部鍵改為計數之存取器: 第1次回有效值, 其後回不可用之值; ks為讀取之先後
        let counting = (valid) => {
            let n = {}
            let ks = []
            let opt = {}
            for (let k of Object.keys(valid)) {
                n[k] = 0
                Object.defineProperty(opt, k, {
                    enumerable: true,
                    get: () => {
                        n[k]++
                        ks.push(k)
                        return n[k] === 1 ? valid[k] : Symbol('changed')
                    },
                })
            }
            return { opt, n, ks }
        }
        let ones = (valid) => Object.fromEntries(Object.keys(valid).map((k) => [k, 1]))

        //依據: 選項於建構時依固定順序各讀取一次, 業務鍵在前, onTrace、logDetail、funLog依序在最後(validS、validC、validE之鍵序即此順序)
        it('伺服端全部鍵依序恰讀1次, 以第1次之值運作', async function() {
            let valid = validS()
            let { opt, n, ks } = counting(valid)
            let s = buildS(opt)
            assert.deepEqual(n, ones(valid))
            assert.deepEqual(ks, Object.keys(valid))
            assert.deepEqual(ks.slice(-3), ['onTrace', 'logDetail', 'funLog'])
            assert.deepEqual(s.getTableTags(), { tabA: 'tag-user', tabB: 'tag-user' })
            assert.deepEqual(out(await waitReply(sendExec(s, 'tabA.select'))), ok(['row']))
            assert.deepEqual(out(await waitReply(sendExec(s, 'ext'))), ok('ext-done'))
            assert.deepEqual(n, ones(valid))
        })

        it('前端全部鍵依序恰讀1次', async function() {
            let valid = validC()
            let { opt, n, ks } = counting(valid)
            buildC(opt)
            await drain()
            assert.deepEqual(n, ones(valid))
            assert.deepEqual(ks, Object.keys(valid))
            assert.deepEqual(ks.slice(-3), ['onTrace', 'logDetail', 'funLog'])
        })

        it('資料通道直接建構全部鍵依序恰讀1次', async function() {
            let valid = validE()
            let { opt, n, ks } = counting(valid)
            let inst = evem()
            new WServWebdataServerExec(inst, opt)
            assert.deepEqual(out(await waitReply(sendExec(inst, 'tabA.select'))), ok(['row']))
            assert.deepEqual(n, ones(valid))
            assert.deepEqual(ks, Object.keys(valid))
        })

        let sysNames = '\'[sys:getFuncList]\', \'[sys:getTableTags]\', \'[sys:polling]\''
        let kpStrict = {
            fpTableTags: 'must be a non-empty string',
            useDbOrm: 'must be a boolean when opt.operOrm is given',
            kpOrm: 'must be a readable object when opt.useDbOrm is true',
            tableNamesSync: 'must be an array of non-empty strings',
            getUserIdByToken: 'must be a function',
            operOrm: 'must be a function when opt.useDbOrm is true',
            tableNamesExec: 'must be an array of non-empty strings when opt.useDbOrm is true',
            methodsExec: 'must be an array of non-empty strings',
            authorizeExec: 'must be a function when opt.useDbOrm is true',
            kpFunExt: 'must be a plain object',
            sysFuncsPublic: `must be an array of ${sysNames}`,
        }
        for (let key of Object.keys(kpStrict)) {
            it(`伺服端${key}之存取器拋錯: 拋其固定訊息, 不含原文`, async function() {
                let inst = evem()
                await expectReject(() => new WServWebdataServer(inst, withGetter(validS(), key, boom)), inst, `invalid opt.${key}: ${kpStrict[key]}`)
            })
        }

        for (let key of ['getToken', 'getServerMethods', 'recvData']) {
            it(`前端${key}之存取器拋錯: 拋其固定訊息, 不含原文`, async function() {
                let { cl } = linkCtl()
                await expectReject(() => new WServWebdataClient(cl, withGetter(validC(), key, boom)), cl, `invalid opt.${key}: must be a function`)
            })
        }

        //依據: 未開啟資料通道者不檢查其設定; useDbOrm讀不到者同非布林, 只給它時視為未指定
        it('只給useDbOrm而其存取器拋錯: 建構成功, 資料通道關閉', async function() {
            let s = buildS(withGetter({ fpTableTags, getUserIdByToken: (token) => token }, 'useDbOrm', boom))
            assert.deepEqual(out(await waitReply(sendExec(s, '[sys:getFuncList]'))), ok([]))
            assert.deepEqual(out(await waitReply(sendExec(s, 'tabA.select'))), fail('can not find function'))
        })

        it('useDbOrm為false而資料通道各鍵之存取器拋錯: 建構成功, 資料通道關閉', async function() {
            for (let key of ['operOrm', 'tableNamesExec', 'methodsExec', 'authorizeExec', 'kpOrm', 'tableNamesSync']) {
                let s = buildS(withGetter({ fpTableTags, getUserIdByToken: (token) => token, useDbOrm: false }, key, boom))
                assert.deepEqual(out(await waitReply(sendExec(s, '[sys:getFuncList]'))), ok([]), key)
                assert.deepEqual(out(await waitReply(sendExec(s, 'tabA.select'))), fail('can not find function'), key)
            }
        })

    })

    describe('通訊物件之emit須為函數', function() {

        for (let [name, value] of [['1', 1], ['undefined', undefined], ['null', null], ['{}', {}], ['字串', 'x'], ['async generator函數', asyncGen]]) {
            it(`emit為${name}: 兩端皆拋is not an EventEmitter, 不擴充傳入之物件, 不呼叫on`, async function() {
                let nOn = 0
                let gen = (inst) => {
                    let on = inst.on
                    inst.emit = value
                    inst.on = function(...args) {
                        nOn++
                        return on.apply(this, args)
                    }
                    return inst
                }
                let inst = gen(evem())
                await expectReject(() => new WServWebdataServer(inst, validS()), inst, 'instWConverServer is not an EventEmitter')
                let cl = gen(linkCtl().cl)
                await expectReject(() => new WServWebdataClient(cl, validC()), cl, 'instWConverClient is not an EventEmitter')
                assert.equal(nOn, 0)
            })
        }

    })

    describe('設定檢查之訊息(全文), 無副作用', function() {

        let sys = '\'[sys:getFuncList]\', \'[sys:getTableTags]\', \'[sys:polling]\''
        let f = () => {}

        //伺服端各列: [改動之設定, 訊息]
        let kpS = [
            [{ fpTableTags: '' }, 'invalid opt.fpTableTags: must be a non-empty string'],
            [{ fpTableTags: 1 }, 'invalid opt.fpTableTags: must be a non-empty string'],
            [{ useDbOrm: 'true' }, 'invalid opt.useDbOrm: must be a boolean when opt.operOrm is given'],
            [{ useDbOrm: 1, operOrm: undefined }, 'invalid opt.useDbOrm: must be a boolean when opt.tableNamesExec is given'],
            [{ useDbOrm: undefined, operOrm: undefined, tableNamesExec: undefined }, 'invalid opt.useDbOrm: must be a boolean when opt.methodsExec is given'],
            [{ useDbOrm: undefined, operOrm: undefined, tableNamesExec: undefined, methodsExec: undefined }, 'invalid opt.useDbOrm: must be a boolean when opt.authorizeExec is given'],
            [{ useDbOrm: undefined, operOrm: undefined, tableNamesExec: undefined, methodsExec: undefined, authorizeExec: undefined }, 'invalid opt.useDbOrm: must be a boolean when opt.kpOrm is given'],
            [{ useDbOrm: undefined, operOrm: undefined, tableNamesExec: undefined, methodsExec: undefined, authorizeExec: undefined, kpOrm: undefined }, 'invalid opt.useDbOrm: must be a boolean when opt.tableNamesSync is given'],
            [{ kpOrm: undefined }, 'invalid opt.kpOrm: must be a readable object when opt.useDbOrm is true'],
            [{ kpOrm: [] }, 'invalid opt.kpOrm: must be a readable object when opt.useDbOrm is true'],
            [{ kpOrm: new Proxy({ tabA: evem() }, { ownKeys: boom }) }, 'invalid opt.kpOrm: must be a readable object when opt.useDbOrm is true'],
            [{ tableNamesSync: 'tabA' }, 'invalid opt.tableNamesSync: must be an array of non-empty strings'],
            [{ tableNamesSync: ['', 'tabB'] }, 'invalid opt.tableNamesSync[0]: must be a non-empty string'],
            [{ tableNamesSync: ['tabA', 1] }, 'invalid opt.tableNamesSync[1]: must be a non-empty string'],
            [{ tableNamesExec: ['tabB'] }, 'invalid opt.tableNamesSync[0]: must be in opt.tableNamesExec with \'select\' in opt.methodsExec'],
            [{ tableNamesExec: ['tabA'] }, 'invalid opt.tableNamesSync[1]: must be in opt.tableNamesExec with \'select\' in opt.methodsExec'],
            [{ methodsExec: ['save'] }, 'invalid opt.tableNamesSync[0]: must be in opt.tableNamesExec with \'select\' in opt.methodsExec'],
            [{ getUserIdByToken: 'x' }, 'invalid opt.getUserIdByToken: must be a function'],
            [{ operOrm: undefined }, 'invalid opt.operOrm: must be a function when opt.useDbOrm is true'],
            [{ operOrm: {} }, 'invalid opt.operOrm: must be a function when opt.useDbOrm is true'],
            [{ tableNamesExec: undefined }, 'invalid opt.tableNamesExec: must be an array of non-empty strings when opt.useDbOrm is true'],
            [{ tableNamesExec: 'tabA' }, 'invalid opt.tableNamesExec: must be an array of non-empty strings when opt.useDbOrm is true'],
            [{ tableNamesExec: [null, 'tabB'] }, 'invalid opt.tableNamesExec[0]: must be a non-empty string'],
            [{ tableNamesExec: ['tabA', 'tabB', ''] }, 'invalid opt.tableNamesExec[2]: must be a non-empty string'],
            [{ methodsExec: 'select' }, 'invalid opt.methodsExec: must be an array of non-empty strings'],
            [{ methodsExec: [1, 'select'] }, 'invalid opt.methodsExec[0]: must be a non-empty string'],
            [{ methodsExec: ['select', ''] }, 'invalid opt.methodsExec[1]: must be a non-empty string'],
            [{ authorizeExec: undefined }, 'invalid opt.authorizeExec: must be a function when opt.useDbOrm is true'],
            [{ authorizeExec: true }, 'invalid opt.authorizeExec: must be a function when opt.useDbOrm is true'],
            [{ kpFunExt: [] }, 'invalid opt.kpFunExt: must be a plain object'],
            [{ kpFunExt: { a: 1, b: f } }, 'invalid opt.kpFunExt[a]: must be a function'],
            [{ kpFunExt: { a: f, b: null } }, 'invalid opt.kpFunExt[b]: must be a function'],
            [{ sysFuncsPublic: '[sys:polling]' }, `invalid opt.sysFuncsPublic: must be an array of ${sys}`],
            [{ sysFuncsPublic: ['x', '[sys:polling]'] }, `invalid opt.sysFuncsPublic[0]: must be one of ${sys}`],
            [{ sysFuncsPublic: ['[sys:polling]', '[sys:getFuncList]', 'tabA.select'] }, `invalid opt.sysFuncsPublic[2]: must be one of ${sys}`],
            [{ kpOrm: { tabA: evem() } }, 'invalid opt.kpOrm[tabB]: must be an EventEmitter'],
            [{ kpOrm: { tabA: {}, tabB: evem() } }, 'invalid opt.kpOrm[tabA]: must be an EventEmitter'],
        ]
        kpS.forEach(([ext, message], i) => {
            it(`伺服端 #${i + 1}: ${message}`, async function() {
                let inst = evem()
                await expectReject(() => new WServWebdataServer(inst, validS(ext)), inst, message)
            })
        })

        it('資料通道直接建構: 訊息用對外之參數名', async function() {
            for (let [ext, message] of [
                [{ tableNames: undefined }, 'invalid opt.tableNamesExec: must be an array of non-empty strings when opt.useDbOrm is true'],
                [{ tableNames: ['tabA', ''] }, 'invalid opt.tableNamesExec[1]: must be a non-empty string'],
                [{ methods: 'select' }, 'invalid opt.methodsExec: must be an array of non-empty strings'],
                [{ methods: [''] }, 'invalid opt.methodsExec[0]: must be a non-empty string'],
            ]) {
                let inst = evem()
                await expectReject(() => new WServWebdataServerExec(inst, validE(ext)), inst, message)
            }
        })

        it('建構期genTag之回傳值不合: 拋must return a non-empty string', function() {
            for (let value of [7, '', null, undefined, {}, Promise.resolve('x')]) {
                let inst = evem()
                assert.throws(() => new WServWebdataServer(inst, validS({ genTag: () => value })), { message: 'invalid opt.genTag: must return a non-empty string' })
                inst.clearBroadcast()
                inst.clearSync()
            }
        })

        it('前端三鍵', async function() {
            for (let [ext, message] of [
                [{ getToken: 'x' }, 'invalid opt.getToken: must be a function'],
                [{ getServerMethods: undefined }, 'invalid opt.getServerMethods: must be a function'],
                [{ getServerMethods: 1 }, 'invalid opt.getServerMethods: must be a function'],
                [{ recvData: undefined }, 'invalid opt.recvData: must be a function'],
                [{ recvData: {} }, 'invalid opt.recvData: must be a function'],
            ]) {
                let { cl } = linkCtl()
                await expectReject(() => new WServWebdataClient(cl, validC(ext)), cl, message)
            }
        })

    })

    describe('kpFunExt須為一般物件', function() {

        class Funs {

            constructor() {
                this.own = () => 'own'
            }

            onProto() {}

        }

        it('類別實例、Object.create({…})、Map、陣列、函數、模組命名空間物件: 拒絕', async function() {
            for (let kpFunExt of [new Funs(), Object.create({ a: () => {} }), new Map([['a', () => {}]]), [() => {}], () => {}, namespaceObj]) {
                let inst = evem()
                await expectReject(() => new WServWebdataServer(inst, validS({ kpFunExt })), inst, 'invalid opt.kpFunExt: must be a plain object')
            }
        })

        //依據: 走訪自有可列舉之字串鍵, 每鍵只讀一次; 讀取拋錯或非函數者一律指名該鍵而拒絕(不帶原錯誤文字), 不得略過而使函數靜默遺失
        let getterBoom = () => Object.defineProperty({ a: () => 1 }, 'save', { enumerable: true, get: boom })
        let kpBad = [
            ['值之存取器拋錯', getterBoom, 'invalid opt.kpFunExt[save]: must be a function'],
            ['含數字0之length鍵而其他值為函數', () => ({ save: () => 1, length: 0 }), 'invalid opt.kpFunExt[length]: must be a function'],
            ['含數字0之length鍵而其他值亦非函數', () => ({ save: 'x', length: 0 }), 'invalid opt.kpFunExt[save]: must be a function'],
            ['含數字1之length鍵與索引鍵', () => ({ 0: () => 1, length: 1 }), 'invalid opt.kpFunExt[length]: must be a function'],
            ['自有之__proto__鍵(defineProperty)', () => Object.defineProperty({ save: () => 1 }, '__proto__', { enumerable: true, value: () => 2 }), 'kpFunExt[__proto__] can not be bound by the client'],
            ['列舉鍵即拋錯之Proxy', () => new Proxy({ a: () => 1 }, { ownKeys: boom }), 'invalid opt.kpFunExt: must be a plain object'],
        ]
        for (let [name, gen, message] of kpBad) {
            it(`${name}: ${message}`, async function() {
                for (let [Ctor, valid] of [[WServWebdataServer, validS], [WServWebdataServerExec, validE]]) {
                    let inst = evem()
                    await expectReject(() => new Ctor(inst, valid({ kpFunExt: gen() })), inst, message)
                }
            })
        }

        it('值為存取器者只讀一次, 檢查之值即使用之值; length、toString等名之函數照一般鍵; 不可列舉與Symbol鍵不取', async function() {
            for (let [Ctor, valid] of [[WServWebdataServer, validS], [WServWebdataServerExec, validE]]) {
                let n = 0
                let kpFunExt = {
                    length: () => 'length-done',
                    toString: () => 'toString-done',
                    get a() {
                        n++
                        return n === 1 ? () => 'a-done' : 'not a function'
                    },
                    [Symbol('s')]: 1,
                }
                Object.defineProperty(kpFunExt, 'hidden', { enumerable: false, value: 1 })
                let inst = evem()
                let s = new Ctor(inst, valid({ kpFunExt }))
                if (Ctor === WServWebdataServer) {
                    track(s)
                }
                assert.equal(n, 1)
                assert.deepEqual(out(await waitReply(sendExec(inst, 'a'))), ok('a-done'))
                assert.deepEqual(out(await waitReply(sendExec(inst, 'length'))), ok('length-done'))
                let list = (await waitReply(sendExec(inst, '[sys:getFuncList]'))).value.msg
                assert.deepEqual(list.filter((v) => !v.startsWith('tab')).sort(), ['a', 'length', 'toString'])
                assert.equal(n, 1)
            }
        })

        it('Object.create(null)與一般物件: 接受', async function() {
            for (let kpFunExt of [Object.assign(Object.create(null), { a: () => 'a-done' }), { a: () => 'a-done' }]) {
                let s = buildS(validS({ kpFunExt }))
                assert.deepEqual(out(await waitReply(sendExec(s, 'a'))), ok('a-done'))
            }
        })

    })

})
