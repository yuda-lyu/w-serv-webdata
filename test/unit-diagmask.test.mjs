import assert from 'assert'
import fs from 'fs'
import { inspect } from 'util'
import evem from 'wsemi/src/evem.mjs'
import genPm from 'wsemi/src/genPm.mjs'
import WServWebdataServer from '../src/WServWebdataServer.mjs'
import WServWebdataServerExec from '../src/WServWebdataServerExec.mjs'
import WServWebdataClient from '../src/WServWebdataClient.mjs'
import genPollingGate from '../src/genPollingGate.mjs'
import genTokenBook from '../src/genTokenBook.mjs'
import { genDiag } from '../src/genDiag.mjs'
import { genTracer, drain } from './tools/tracer.mjs'
import { genRun, linkCtl, linkSig } from './tools/clientHarness.mjs'
import { genUnreadables } from './tools/unreadable.mjs'
import { loadExecCount } from './tools/execCount.mjs'


//對外之錯誤值不含憑證與token(R-DIAG-01, 跨套件規格為主控dspec〈診斷輸出與遮罩〉D3、P2): 套件以reject、error事件、回給遠端之msg交出之外來值(後端、通訊層、使用端回調所給者)經wsemi之diag.err與diag.mask遮罩;
//  本套件以固定詞彙組成之拒絕值不經遮罩(固定字串經遮罩挖空會讓缺口反推短token, 語料R07); 進行中請求之token保留至請求結束, 不被近期128個之上限淘汰(設計X54)
//本檔為站點接線測試: 每個站點一案, 修前紅(舊版原樣交出外來值)、修後綠; 形態類案見unit-diagcorpus(共用語料)
//站點全集與處置見規則帳本R-DIAG-DEC; 結果物件之逐筆err: 本套件無此類結果物件(不適用)
describe('unit-diagmask', function() {

    //fdTmp, 本測試暫存檔之專用資料夾, 測完即刪
    let fdTmp = './test/_tmp/unit-diagmask'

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

    //敏感值: token、資料庫密碼(後端reject內夾帶)
    let TOKEN = 'tk-SECRET-8841'
    let PWD = 'Pw9xQ7zK-db'
    let DBURL = `postgres://dbuser:${PWD}@db.example.com:5432/app`

    //dump, 完整傾印(含Error之message與stack等不可列舉屬性、Symbol鍵)
    let dump = (v) => {
        return inspect(v, { depth: null, showHidden: true, customInspect: false, maxArrayLength: null, maxStringLength: null, breakLength: Infinity })
    }

    let leaks = (v, list = [TOKEN, PWD]) => {
        let s = dump(v)
        return list.filter((x) => s.includes(x))
    }

    //bound, 前端已綁定可呼叫函數
    let bound = async(log) => {
        await log.tr.wait({ type: 'hook', name: 'getServerMethods' })
    }

    describe('前端: 外來值經diag.err(站點: execute回覆之error訊息、通訊層拒絕、select拒絕、回調拋錯、getToken拋錯)', function() {

        it('通訊層拒絕值(含token與資料庫網址帳密): $fapi之拒絕值與同步之error事件皆已遮罩, 仍為Error且保留類別', async function() {
            this.timeout(60000)
            class NetErr extends Error {}
            let fail = new NetErr(`connect to ${DBURL} failed, token ${TOKEN}`)
            fail.code = 'ECONNREFUSED'
            let { cl } = linkCtl({ fail: { 'tabA.select': fail } })
            let log = run(cl, { getToken: () => TOKEN })
            await bound(log)
            let e = await log.fapi.tabA.select().then(() => null, (err) => err)
            assert.strict.deepEqual(leaks(e), [], '$fapi之拒絕值不含token與密碼')
            assert.strict.equal(e instanceof NetErr, true, 'instanceof同類')
            assert.strict.equal(e.code, 'ECONNREFUSED')
            assert.strict.notEqual(e, fail, '含憑證者為副本')
            assert.strict.equal(e.message, 'connect to postgres://***@db.example.com:5432/app failed, token ***')
            assert.strict.equal(fail.message.includes(TOKEN), true, '原錯誤不被改動')
            await log.tr.wait({ type: 'error' }) //同步表之select失敗, w-sync-webdata發出帶表名之error
            assert.strict.deepEqual(leaks(log.rawErrors), [], 'error事件之err不含token與密碼')
            assert.strict.equal(log.rawErrors[0].tableName, 'tabA')
        })

        it('伺服端回覆之error訊息(字串、Error形狀之物件): reject值已遮罩', async function() {
            this.timeout(60000)
            let msgs = [`denied: password=${PWD} token=${TOKEN}`, { reason: `bad ${TOKEN}`, nested: { url: DBURL } }]
            for (let msg of msgs) {
                let { cl } = linkCtl()
                let org = cl.execute
                cl.execute = (func, ...rest) => {
                    if (func === 'tabA.select') {
                        return Promise.resolve({ state: 'error', msg })
                    }
                    return org(func, ...rest)
                }
                let log = run(cl, { getToken: () => TOKEN })
                await bound(log)
                let e = await log.fapi.tabA.select().then(() => null, (err) => err)
                assert.strict.deepEqual(leaks(e), [], dump(e))
                assert.strict.equal(dump(e).includes('***'), true)
            }
        })

        it('回調拋錯(未停止, 改發error事件): 含token與密碼者遮罩', async function() {
            this.timeout(60000)
            let { cl } = linkCtl()
            let log = run(cl, {
                getToken: () => TOKEN,
                recvData: () => {
                    throw new Error(`recv failed ${DBURL} token=${TOKEN} bare ${TOKEN}`)
                },
            })
            await log.tr.wait({ type: 'error' })
            log.cl.clearBroadcast()
            log.cl.clearSync()
            assert.strict.equal(log.rawErrors.length, 1)
            assert.strict.deepEqual(leaks(log.rawErrors), [])
            assert.strict.equal(log.rawErrors[0].message, 'recv failed postgres://***@db.example.com:5432/app token=*** bare ***')
        })

        it('getToken拋錯: $fapi之拒絕值已遮罩; 不含token者原樣(同一參照)', async function() {
            this.timeout(60000)
            let mode = 'ok'
            let thrown = null
            let { cl } = linkCtl()
            let log = run(cl, {
                getToken: () => {
                    if (mode === 'throw') {
                        throw thrown
                    }
                    return TOKEN
                },
            })
            await bound(log)
            thrown = new Error(`token expired: ${TOKEN}`)
            mode = 'throw'
            let e = await log.fapi.tabA.select().then(() => null, (err) => err)
            assert.strict.deepEqual(leaks(e), [])
            assert.strict.equal(e.message, 'token expired: ***')
            thrown = new Error('GETTOKEN_BOOM')
            let e2 = await log.fapi.tabA.select().then(() => null, (err) => err)
            assert.strict.equal(e2, thrown, '不含token者原樣')
            mode = 'ok'
        })

        //select取自交給使用端之物件, 使用端可替換為自己的函數(其拒絕值未經通訊層之站點), 同步表流程(refreshTable)於select拒絕時再經本套件之站點交給w-sync-webdata
        it('select被使用端替換為會拒絕之函數(同步表流程): w-sync-webdata發出之error事件的err已遮罩', async function() {
            this.timeout(60000)
            let { cl } = linkCtl()
            let log = run(cl, {
                getToken: () => TOKEN,
                getServerMethods: (f) => {
                    f.tabA.select = async function() {
                        throw new Error(`replaced select failed ${DBURL} bare ${TOKEN}`)
                    }
                },
            })
            await log.tr.wait({ type: 'error' })
            log.cl.clearBroadcast()
            log.cl.clearSync()
            assert.strict.equal(log.rawErrors[0].tableName, 'tabA')
            assert.strict.deepEqual(leaks(log.rawErrors), [], dump(log.rawErrors))
            assert.strict.equal(log.rawErrors[0].err.message, 'replaced select failed postgres://***@db.example.com:5432/app bare ***')
        })

        it('通訊物件之execute同步拋錯: 同其拒絕, $fapi之拒絕值與同步之error事件皆已遮罩; 不含token者原樣(同一參照)', async function() {
            this.timeout(60000)
            let bad = new Error(`send failed ${DBURL} bare ${TOKEN}`)
            let { cl } = linkCtl()
            let org = cl.execute
            cl.execute = (func, ...rest) => {
                if (func === 'tabA.select') {
                    throw bad
                }
                return org(func, ...rest)
            }
            let log = run(cl, { getToken: () => TOKEN })
            await bound(log)
            let message = 'send failed postgres://***@db.example.com:5432/app bare ***'
            let e = await log.fapi.tabA.select().then(() => null, (err) => err)
            assert.strict.deepEqual([leaks(e), e.message], [[], message])
            await log.tr.wait({ type: 'error' }) //同步表之select失敗, w-sync-webdata發出帶表名之error
            assert.strict.deepEqual([leaks(log.rawErrors), log.rawErrors[0].err.message], [[], message])
            let plain = new Error('send failed')
            bad = plain
            e = await log.fapi.tabA.select().then(() => null, (err) => err)
            assert.strict.equal(e === plain, true)
        })

        it('固定詞彙之拒絕值原樣(語料R07): token為其子字串時不被切碎(停止之reason經通訊層回到本套件者亦同)', async function() {
            this.timeout(60000)
            let msgStop = 'stopped by clearBroadcast or clearSync'
            //token='stopped'(msgStop之子字串), 只呼叫clearBroadcast: 在途之select被中止, w-sync-webdata以停止之拒絕值發出帶表名之error
            let { cl } = linkSig({ delay: { 'tabA.select': 300 } })
            let c = null
            let log = run(cl, { getToken: () => 'stopped' })
            c = log.cl
            await log.tr.wait({ type: 'exec', func: 'tabA.select' })
            c.clearBroadcast()
            await log.tr.wait({ type: 'error' })
            await drain()
            assert.strict.equal(log.rawErrors.length, 1)
            assert.strict.equal(log.rawErrors[0].err, msgStop, '固定詞彙原樣, 不得成為*** by clearBroadcast…')
            c.clearSync()
        })

        it('進行中請求之token保留至請求結束(X54): 其後128個以上之其他token擠出近期清單, 該請求之error訊息中的token仍被遮罩', async function() {
            this.timeout(60000)
            let T0 = 'INFLIGHT-tok-0001'
            let { cl } = linkCtl({ delay: { 'tabA.select': 0 } })
            let org = cl.execute
            let reply0 = null
            cl.execute = (func, input, ...rest) => {
                if (func === 'tabA.select' && input.__sysToken__ === T0) {
                    return new Promise((resolve) => {
                        reply0 = () => resolve({ state: 'error', msg: `denied for ${T0}` })
                    })
                }
                return org(func, input, ...rest)
            }
            let n = 0
            let useT0 = false
            let log = run(cl, { getToken: () => (useT0 ? T0 : `OTHER-${++n}-xxxx`) })
            await bound(log)
            useT0 = true
            let p0 = log.fapi.tabA.select().then(() => null, (err) => err) //getToken與execute同步呼叫: 此請求以T0在途
            useT0 = false
            assert.strict.equal(typeof reply0, 'function', '請求已交給通訊層而在途')
            for (let i = 0; i < 200; i++) {
                await log.fapi.tabA.select() //其他token各自完成, 近期清單(128)已不含T0
            }
            reply0()
            let e = await p0
            assert.strict.deepEqual(leaks(e, [T0]), [], dump(e))
            assert.strict.equal(e, 'denied for ***')
        })

    })


    describe('伺服端: 回給遠端之msg與error事件經diag.mask與diag.err(站點: getUserIdByToken、表操作與kpFunExt之拒絕值、execFun收尾)', function() {

        let insts = []

        after(function() {
            for (let inst of insts) {
                inst.clearBroadcast()
                inst.clearSync()
            }
        })

        //mk, 建立useDbOrm=true之實體; errs為error事件
        let mk = (optExt = {}) => {
            let errs = []
            let inst = evem()
            let srv = new WServWebdataServer(inst, {
                fpTableTags: `${fdTmp}/tags-${insts.length}.json`,
                getUserIdByToken: async() => 'u1',
                useDbOrm: true,
                kpOrm: {},
                operOrm: async() => [{ id: 'r1' }],
                tableNamesExec: ['tabA'],
                methodsExec: ['select'],
                authorizeExec: async() => true,
                ...optExt,
            })
            insts.push(srv)
            srv.on('error', (e) => {
                errs.push(e)
            })
            return { inst: srv, errs }
        }

        //exec, 模擬w-conver-hapi派發execute事件, 回傳回應
        let exec = async(inst, func, args = [], token = 'tokU1') => {
            let pm = genPm()
            inst.emit('execute', func, { __sysToken__: token, __sysInputArgs__: args }, pm)
            return await pm
        }

        //後端reject夾帶資料庫密碼與請求之token(裸字串)
        let mkBackendErr = (token) => new Error(`connect ${DBURL} failed; password=${PWD}; bad credential ${token}`)

        //kpFunExt之拒絕值回給遠端(遮罩後); operOrm、authorizeExec、getUserIdByToken之Error對遠端只回固定訊息, 原錯誤(遮罩後)只進error事件
        it('X62 後端函數(表操作之operOrm、kpFunExt、authorizeExec、getUserIdByToken)reject含密碼與token: 遠端收到之msg與error事件皆不含', async function() {
            this.timeout(60000)
            let TK = 'tokReq-8841-xx'
            let cases = [
                ['operOrm', { operOrm: async() => Promise.reject(mkBackendErr(TK)) }, 'tabA.select', 'can not execute function'],
                ['kpFunExt', { kpFunExt: { boom: async() => Promise.reject(mkBackendErr(TK)) } }, 'boom'],
                ['kpFunExt同步拋錯', {
                    kpFunExt: {
                        boom: () => {
                            throw mkBackendErr(TK)
                        },
                    },
                }, 'boom'],
                ['kpFunExt字串reject', { kpFunExt: { boom: async() => Promise.reject(`${DBURL} password=${PWD} ${TK}`) } }, 'boom'],
                ['authorizeExec', { authorizeExec: async() => Promise.reject(mkBackendErr(TK)) }, 'tabA.select', 'permission denied'],
                ['getUserIdByToken', { getUserIdByToken: async() => Promise.reject(mkBackendErr(TK)) }, 'tabA.select', 'permission denied'],
            ]
            for (let [name, optExt, func, msgFixed] of cases) {
                let { inst, errs } = mk(optExt)
                let r = await exec(inst, func, [], TK)
                assert.strict.equal(r.state, 'error', name)
                assert.strict.deepEqual(leaks(r, [TK, PWD, 'dbuser:']), [], `${name}: ${dump(r)}`)
                if (msgFixed === undefined) {
                    assert.strict.equal(dump(r.msg).includes('***'), true, name)
                }
                else {
                    assert.strict.equal(r.msg, msgFixed, name)
                    //error事件之錯誤引數亦遮罩
                    assert.strict.equal(errs.length, 1, name)
                    assert.strict.equal(dump(errs).includes('***'), true, `${name}: error事件`)
                }
                assert.strict.deepEqual(leaks(errs, [TK, PWD, 'dbuser:']), [], `${name}: error事件`)
            }
        })

        it('Error形狀之msg: 副本保留類別與code, 遮罩message; 不含憑證者原樣(同一物件)', async function() {
            this.timeout(60000)
            class DbErr extends Error {}
            let e1 = Object.assign(new DbErr(`auth failed ${DBURL}`), { code: 'ECONNREFUSED' })
            let e2 = Object.assign(new DbErr('relation "tabA" does not exist'), { code: '42P01' })
            let { inst } = mk({ kpFunExt: { f1: async() => Promise.reject(e1), f2: async() => Promise.reject(e2) } })
            let r1 = await exec(inst, 'f1', [], 'tokReq-1111')
            assert.strict.equal(r1.msg instanceof DbErr, true)
            assert.strict.equal(r1.msg.code, 'ECONNREFUSED')
            assert.strict.equal(r1.msg.message, 'auth failed postgres://***@db.example.com:5432/app')
            assert.strict.equal(e1.message.includes(PWD), true, '原錯誤不被改動')
            let r2 = await exec(inst, 'f2', [], 'tokReq-1111')
            assert.strict.equal(r2.msg, e2, '不含憑證者原樣, 身分不變')
        })

        //防禦性收尾之catch(輸入之鍵取值拋錯、__sysInputArgs__取值拋錯、參數展開拋錯): 對遠端只回固定訊息, 外來錯誤之文字只進error事件(經diag.err)
        //觸發之輸入須「可讀到進入取值」: wsemi 1.9.69起判斷函數(isobj、haskey)對不可讀之輸入回false而不拋錯, 標籤不可讀或has陷阱拋錯之Proxy於鍵檢查即被判無此鍵(回invalid token, 見下一案),
        //故本案改以「標籤與has皆可讀(has回true)、取值才拋錯」之Proxy、取值拋錯之存取器、自訂迭代器觸發; 遮罩之斷言(password=***、postgres://***@…)不變
        it('execFun收尾與函數呼叫之catch(鍵取值拋錯、__sysInputArgs__取值拋錯、參數展開拋錯): 回遠端者為固定訊息, error事件已遮罩', async function() {
            this.timeout(60000)
            let { inst, errs } = mk({ kpFunExt: { who: () => 'x' } })
            let trap = () => {
                throw new Error(`proxy trap password=${PWD} ${DBURL}`)
            }
            let msg1 = 'can not execute function'
            let evTrap = { msg: msg1, func: 'who', err: new Error('proxy trap password=*** postgres://***@db.example.com:5432/app') }

            //鍵取值(input.__sysToken__)拋錯: 標籤可讀(Symbol鍵回undefined)、has陷阱回true而通過鍵檢查, get陷阱對字串鍵拋錯
            let pm = genPm()
            inst.emit('execute', 'who', new Proxy({}, {
                has: () => true,
                get: (t, k) => (typeof k === 'symbol' ? undefined : trap()),
            }), pm)
            let r1 = await pm
            assert.strict.equal(r1.state, 'error')
            assert.strict.equal(r1.msg, msg1)
            assert.strict.deepEqual(errs, [evTrap])
            assert.strict.deepEqual(leaks(errs), [], 'error事件之錯誤已遮罩')

            //__sysInputArgs__取值拋錯(存取器): 鍵檢查通過(自有可列舉之存取器), 取出參數時拋錯
            let input2 = { __sysToken__: 'tokReq-3333' }
            Object.defineProperty(input2, '__sysInputArgs__', { get: trap, enumerable: true })
            let pm2 = genPm()
            inst.emit('execute', 'who', input2, pm2)
            let r2 = await pm2
            assert.strict.equal(r2.state, 'error')
            assert.strict.equal(r2.msg, msg1)
            assert.strict.deepEqual(errs, [evTrap, evTrap])
            assert.strict.deepEqual(leaks(errs), [], 'error事件之錯誤已遮罩')

            //參數展開拋錯(自訂迭代器): 落入函數呼叫之catch(亦發1則error事件)
            let arr = []
            arr[Symbol.iterator] = () => {
                throw new Error(`iter boom password=${PWD}`)
            }
            let r3 = await exec(inst, 'who', arr, 'tokReq-4444')
            assert.strict.equal(r3.state, 'error')
            assert.strict.equal(r3.msg, 'can not execute function')
            assert.strict.deepEqual(errs, [evTrap, evTrap, { msg: 'can not execute function', func: 'who', err: new Error('iter boom password=***') }])
            assert.strict.deepEqual(leaks(errs), [], 'error事件之錯誤已遮罩')
        })

        //不可讀之輸入(已撤銷之Proxy、陷阱拋錯之Proxy、Symbol.toStringTag取值拋錯之物件、has陷阱拋錯之Proxy): wsemi 1.9.69起判斷函數對其回false而不拋錯,
        //修前(判斷函數拋錯)落入execFun收尾之catch(回遠端之msg為經遮罩之錯誤文字, 並發error事件); 修後於更前段被判為無效(func之isestr為false→invalid func, 鍵檢查之haskey為false→invalid token),
        //回固定詞彙之拒絕值(不經遮罩, 不含陷阱錯誤之文字), 且不發error事件(同其他無效token之處置); 本案斷言此較早之拒絕路徑亦無洩漏(R20)
        it('不可讀之輸入(不可讀之input、不可讀之func): 較早拒絕為固定詞彙invalid token／invalid func, 回遠端之msg與error事件皆不含陷阱訊息中之機密', async function() {
            this.timeout(60000)
            let { inst, errs } = mk({ kpFunExt: { who: () => 'x' } })
            let secrets = [PWD, 'dbuser:', 'proxy trap']
            for (let u of genUnreadables(`proxy trap password=${PWD} ${DBURL}`)) {
                //input不可讀: 原案之Proxy(has、get皆拋錯)亦屬此類
                let pm = genPm()
                inst.emit('execute', 'who', u.value, pm)
                let r = await pm
                let note = `${u.name}: ${dump(r)}`
                assert.strict.deepEqual(r, { state: 'error', msg: 'invalid token' }, note)
                assert.strict.deepEqual(leaks(r, secrets), [], note)

                //func不可讀(僅型別標籤不可讀者: 此時isestr為false; 標籤可讀者非字串之func亦為invalid func)
                let pm2 = genPm()
                inst.emit('execute', u.value, { __sysToken__: 'tokReq-5555', __sysInputArgs__: [] }, pm2)
                let r2 = await pm2
                assert.strict.deepEqual(r2, { state: 'error', msg: 'invalid func' }, note)
                assert.strict.deepEqual(leaks(r2, secrets), [], note)
            }
            assert.strict.equal(errs.length, 0, '較早之拒絕不發error事件')
            assert.strict.deepEqual(leaks(errs, secrets), [])

            //原案之Proxy(has、get皆拋錯): 修前走execFun收尾之catch, 此處明確斷言其現走invalid token
            let trap = () => {
                throw new Error(`proxy trap password=${PWD} ${DBURL}`)
            }
            let pm3 = genPm()
            inst.emit('execute', 'who', new Proxy({}, { has: trap, get: trap }), pm3)
            assert.strict.deepEqual(await pm3, { state: 'error', msg: 'invalid token' })
        })

        it('建構失敗之catch(使用端genTag等拋錯含網址帳密): 拋出之錯誤已遮罩; 不含秘密者原樣(同一參照)', function() {
            let build = (genTag) => {
                return new WServWebdataServer(evem(), {
                    fpTableTags: `${fdTmp}/tags-gen.json`,
                    getUserIdByToken: async() => 'u1',
                    useDbOrm: true,
                    kpOrm: { tabA: evem() },
                    operOrm: async() => [],
                    tableNamesExec: ['tabA'],
                    methodsExec: ['select'],
                    tableNamesSync: ['tabA'],
                    authorizeExec: async() => true,
                    genTag,
                })
            }
            let e1 = new Error(`tag failed ${DBURL}`)
            assert.throws(() => build(() => {
                throw e1
            }), (err) => {
                return err !== e1 && err instanceof Error && err.message === 'tag failed postgres://***@db.example.com:5432/app'
            })
            let plain = new Error('tag failed')
            assert.throws(() => build(() => {
                throw plain
            }), (err) => {
                return err === plain
            })
        })

        it('建構時kpOrm之存取器拋錯含網址帳密: 拋固定訊息, 原錯誤只交給診斷輸出且已遮罩; 不留監聽', function() {
            let build = (kpOrm, calls) => {
                return new WServWebdataServer(evem(), {
                    fpTableTags: `${fdTmp}/tags-orm.json`,
                    getUserIdByToken: async() => 'u1',
                    useDbOrm: true,
                    kpOrm,
                    operOrm: async() => [],
                    tableNamesExec: ['tabA', 'tabB'],
                    methodsExec: ['select'],
                    tableNamesSync: ['tabA', 'tabB'],
                    authorizeExec: async() => true,
                    funLog: (...args) => calls.push(args),
                })
            }
            let boom = () => {
                throw new Error(`connect ${DBURL} failed`)
            }
            let kp = {
                '表之存取器': (kpOrm) => Object.defineProperty(kpOrm, 'tabB', { enumerable: true, get: boom }),
                '實體之on存取器': (kpOrm) => Object.assign(kpOrm, { tabB: Object.defineProperty({}, 'on', { get: boom }) }),
            }
            for (let k of Object.keys(kp)) {
                let calls = []
                let tabA = evem()
                let e = null
                try {
                    build(kp[k]({ tabA }), calls)
                }
                catch (err) {
                    e = err
                }
                assert.strict.equal(e && e.message, 'invalid opt.kpOrm[tabB]: must be an EventEmitter', k)
                assert.strict.deepEqual([leaks(e), leaks(calls)], [[], []], k)
                assert.strict.deepEqual(calls.map((v) => v.slice(0, 2)), [['[w-serv-webdata] can not read opt.kpOrm', { errType: 'Error' }]], k)
                assert.strict.equal(calls[0][2].message, 'connect postgres://***@db.example.com:5432/app failed', k)
                assert.strict.equal(tabA.listenerCount('change'), 0, k)
            }
        })

        it('建構時kpOrm之存取器前次可讀而後拋錯(第2次讀取起): 仍為固定訊息, 原錯誤不外洩', function() {
            for (let nOk of [1, 2]) {
                let calls = []
                let n = 0
                let tabA = evem()
                let e = null
                try {
                    new WServWebdataServer(evem(), {
                        fpTableTags: `${fdTmp}/tags-orm2.json`,
                        getUserIdByToken: async() => 'u1',
                        useDbOrm: true,
                        kpOrm: {
                            get tabA() {
                                n++
                                if (n > nOk) {
                                    throw new Error(`connect ${DBURL} failed`)
                                }
                                return tabA
                            },
                        },
                        operOrm: async() => [],
                        tableNamesExec: ['tabA'],
                        methodsExec: ['select'],
                        tableNamesSync: ['tabA'],
                        authorizeExec: async() => true,
                        funLog: (...args) => calls.push(args),
                    })
                }
                catch (err) {
                    e = err
                }
                assert.strict.equal(e && e.message, nOk === 1 ? 'invalid opt.kpOrm[tabA]: must be an EventEmitter' : 'kpOrm[tabA] can not listen to change events')
                assert.strict.equal(calls.length, nOk === 1 ? 1 : 0)
                assert.strict.deepEqual([leaks(e), leaks(calls)], [[], []])
            }
        })

        it('輪詢之getUserIdByToken拒絕值夾帶token(genPollingGate): error事件之err已遮罩, 遠端只見固定訊息; 不含token者原樣', async function() {
            this.timeout(60000)
            let tr = genTracer()
            let plain = new Error('lookup failed (no secret)')
            let { inst, errs } = mk({
                onTrace: tr.onTrace,
                getUserIdByToken: async(t) => {
                    if (t === 'tokPlain-6666') {
                        throw plain
                    }
                    throw new Error(`lookup failed for ${t} ${DBURL}`)
                },
            })
            let poll = async(token, clientId) => {
                let pm = genPm()
                inst.emit('execute', '[sys:polling]', { clientId, __sysToken__: token }, pm)
                return await pm.then((v) => ({ ok: true, v }), (err) => ({ ok: false, err }))
            }
            let r1 = await poll('tokPoll-5555', 'c1')
            assert.strict.deepEqual(r1, { ok: false, err: '[sys:polling] permission denied' }, '遠端只見固定訊息')
            await tr.until(() => errs.length >= 1) //w-serv-broadcast以1ms脫勾派發error事件
            assert.strict.equal(errs[0].msg, '[sys:polling] verifyPolling error')
            assert.strict.deepEqual(leaks(errs, ['tokPoll-5555', PWD]), [], dump(errs))
            assert.strict.equal(errs[0].err.message, 'lookup failed for *** postgres://***@db.example.com:5432/app')
            await poll('tokPlain-6666', 'c2')
            await tr.until(() => errs.length >= 2)
            assert.strict.equal(errs[1].err, plain, '不含秘密者原樣, 身分不變')
        })

        it('成功之資料不遮罩(契約): 回傳值內含token字樣者原樣', async function() {
            this.timeout(60000)
            let data = { note: `my token is ${'tokReq-2222'}`, list: [DBURL] }
            let { inst } = mk({ kpFunExt: { ok: async() => data } })
            let r = await exec(inst, 'ok', [], 'tokReq-2222')
            assert.strict.deepEqual(r, { state: 'success', msg: data })
            assert.strict.equal(r.msg, data)
        })

        it('固定詞彙之拒絕訊息原樣(語料R07): permission denied、invalid find[…]、invalid token等不被token子字串切碎', async function() {
            this.timeout(60000)
            let { inst } = mk({ authorizeExec: async() => false })
            //token='permission'為'permission denied'之子字串
            let r1 = await exec(inst, 'tabA.select', [], 'permission')
            assert.strict.deepEqual(r1, { state: 'error', msg: 'permission denied' })
            //token='invalid'為'invalid find[badKey]'之子字串; find含不在白名單之鍵
            let r2 = await exec(inst, 'tabA.select', [{ 'bad key': 1 }], 'invalid')
            assert.strict.equal(r2.state, 'error')
            assert.strict.equal(r2.msg.startsWith('invalid find['), true, r2.msg)
            assert.strict.equal(r2.msg.includes('***'), false, r2.msg)
            //系統函數與格式錯誤之固定回應: 無token鍵、輸入非陣列
            let pm = genPm()
            inst.emit('execute', 'tabA.select', { __sysInputArgs__: [] }, pm)
            assert.strict.deepEqual(await pm, { state: 'error', msg: 'invalid token' })
        })

        //依據: 進行中請求之token不受近期128個之上限淘汰, 請求結束後即依近期規則; 以他人所得之回應與事件驗(該請求自己者另由其自己之遮罩遮住, 分辨不出)
        it('進行中請求之token保留至請求結束(X54): 其後200個有效token各呼叫一次, 他人之回應(字串、Error)與事件內之該token仍被遮罩; 請求結束後離開清單', async function() {
            this.timeout(60000)
            let T0 = 'INFLIGHT-srv-0001'
            let tr = genTracer()
            let open = null
            let gate = new Promise((resolve) => {
                open = resolve
            })
            let { inst, errs } = mk({
                kpFunExt: {
                    slow: async() => {
                        tr.onTrace({ type: 'entered' })
                        await gate
                        return 'slow-done'
                    },
                    ok: async() => 'fine',
                    s: async() => Promise.reject(`locked by ${T0}`),
                    e: async() => {
                        throw new Error(`locked by ${T0}`)
                    },
                },
            })

            //ask, 他人呼叫兩函數所得之回應與事件
            let ask = async() => {
                errs.length = 0
                let r1 = await exec(inst, 's', [], 'OTHER-bob-xxxx')
                let r2 = await exec(inst, 'e', [], 'OTHER-bob-xxxx')
                return [r1.msg, r2.msg.message, errs.map((v) => [v.msg, v.func, v.err.message])]
            }

            let p0 = exec(inst, 'slow', [], T0)
            await tr.wait({ type: 'entered' }) //該請求已進入後端函數而在途
            for (let i = 0; i < 200; i++) {
                let r = await exec(inst, 'ok', [], `OTHER-${i}-xxxx`)
                assert.strict.equal(r.state, 'success')
            }
            assert.strict.deepEqual(await ask(), ['locked by ***', 'locked by ***', [['kpFunExt error', 'e', 'locked by ***']]])
            open()
            assert.strict.deepEqual(await p0, { state: 'success', msg: 'slow-done' })
            await drain()
            assert.strict.deepEqual(await ask(), [`locked by ${T0}`, `locked by ${T0}`, [['kpFunExt error', 'e', `locked by ${T0}`]]])
        })

        //依據: 釋放於請求之回應與事件皆送出之後(收尾之遮罩亦須用到共用清單); 以交入之book於回應與事件當下是否仍含該token驗
        it('進行中請求之token於其回應與error事件送出時仍在共用清單, 其後才釋放', async function() {
            this.timeout(60000)
            let T0 = 'INFLIGHT-srv-0002'
            let book = genTokenBook()
            let inst = evem()
            let logs = []
            let see = (name) => {
                logs.push([name, book.list().includes(T0)])
            }
            inst.on('error', (e) => {
                see(e.msg)
            })
            new WServWebdataServerExec(inst, {
                getUserIdByToken: () => 'u1',
                kpFunExt: {
                    boom: () => {
                        for (let i = 0; i < 128; i++) {
                            book.note(`OTHER-${i}-xxxx`) //擠出近期清單
                        }
                        throw new Error(`bad credential ${T0}`)
                    },
                },
                diag: genDiag({ logDetail: false, funLog: null }, book),
                book,
            })
            let pm = genPm()
            inst.emit('execute', 'boom', { __sysToken__: T0, __sysInputArgs__: [] }, {
                resolve: (v) => {
                    see('reply')
                    pm.resolve(v)
                },
                reject: pm.reject,
            })
            let r = await pm
            await drain()
            assert.strict.equal(r.msg.message, 'bad credential ***')
            assert.strict.deepEqual(logs, [['reply', true], ['kpFunExt error', true]])
            assert.strict.equal(book.list().includes(T0), false)
        })

        it('WServWebdataServerExec直接建構(未經WServWebdataServer交入diag與book): 自建預設仍遮罩', async function() {
            this.timeout(60000)
            let inst = evem()
            insts.push(inst)
            inst.clearBroadcast = () => {}
            inst.clearSync = () => {}
            new WServWebdataServerExec(inst, {
                getUserIdByToken: async() => 'u1',
                kpFunExt: { boom: async() => Promise.reject(mkBackendErr('tokReq-3333')) },
            })
            let r = await exec(inst, 'boom', [], 'tokReq-3333')
            assert.strict.equal(r.state, 'error')
            assert.strict.deepEqual(leaks(r, ['tokReq-3333', PWD]), [], dump(r))
        })

        //依據: diag(mask、err)與book(hold)須三者皆可用才採用, 缺一即全部自建(兩者須同源, token才會被遮罩)
        it('WServWebdataServerExec直接建構而diag、book只給部分: 全部自建, 仍遮罩且照常發error事件', async function() {
            this.timeout(60000)
            let book = genTokenBook()
            let diag = genDiag({ logDetail: false, funLog: null }, book)
            let cases = [
                ['未給book', { diag }],
                ['book無hold', { diag, book: {} }],
                ['diag無err', { diag: { mask: diag.mask }, book }],
                ['diag無mask', { diag: { err: diag.err }, book }],
                ['未給diag', { book }],
            ]
            for (let [name, ext] of cases) {
                let inst = evem()
                insts.push(inst)
                inst.clearBroadcast = () => {}
                inst.clearSync = () => {}
                let evs = []
                inst.on('error', (e) => {
                    evs.push(e)
                })
                new WServWebdataServerExec(inst, {
                    getUserIdByToken: async() => 'u1',
                    kpFunExt: { boom: async() => Promise.reject(mkBackendErr('tokReq-4444')) },
                    ...ext,
                })
                let r = await exec(inst, 'boom', [], 'tokReq-4444')
                await drain()
                assert.strict.equal(r.state, 'error', name)
                assert.strict.equal(r.msg instanceof Error, true, `${name}: ${dump(r)}`)
                assert.strict.deepEqual(leaks(r, ['tokReq-4444', PWD]), [], `${name}: ${dump(r)}`)
                assert.strict.deepEqual(evs.map((e) => e.msg), ['kpFunExt error'], name)
                assert.strict.deepEqual(leaks(evs, ['tokReq-4444', PWD]), [], `${name}: ${dump(evs)}`)
            }
        })

        //依據: token之內容由遠端決定. 只有反查得非空身分者才列入共用之遮罩清單, 否則他人之訊息中與其相同之文字(例如錯誤鍵)會被遮掉; 未列入者仍須於該次請求自己之回應與事件內遮住
        describe('只有反查得非空身分之token列入共用之遮罩清單', function() {

            //USER, 有效token之前綴, 其後為userId
            let USER = 'tokUser-'

            //poll, 輪詢並得{ ok, v }; 拒絕時v為遠端所見
            let nPoll = 0
            let poll = async (inst, token, clientId = `c-${nPoll++}`) => {
                let pm = genPm()
                inst.emit('execute', '[sys:polling]', { clientId, __sysToken__: token }, pm)
                return await pm.then((v) => ({ ok: true, v }), (v) => ({ ok: false, v }))
            }

            //kpVia, token送達之兩個入口: 資料通道與輪詢關卡
            let kpVia = {
                '資料通道': (inst, token) => exec(inst, 'ok', [], token),
                '輪詢': (inst, token) => poll(inst, token),
            }

            //kpFail, 未得非空身分之各種結果
            let kpFail = {
                '以字串拒絕': () => Promise.reject('errDenied'),
                '拋Error': () => {
                    throw new Error('lookup failed')
                },
                '逾時': () => new Promise(() => {}),
                '型別不符': () => 5,
                '空身分': () => '',
            }

            //mkUser, 有效token之反查同步得其userId, 其餘交給fail
            let mkUser = (fail, optExt = {}) => {
                return mk({
                    checkTimeoutMs: 30,
                    getUserIdByToken: (token) => (token.startsWith(USER) ? token.slice(USER.length) : fail(token)),
                    kpFunExt: {
                        ok: () => 'fine',
                        k1: () => Promise.reject('errBalanceNotEnough'),
                        k2: () => Promise.reject({ code: 'errVersionConflict', id: 5 }),
                        k3: () => {
                            throw new Error('errStockEmpty of item 7')
                        },
                        ...optExt.kpFunExt,
                    },
                    ...Object.fromEntries(Object.entries(optExt).filter(([k]) => k !== 'kpFunExt')),
                })
            }

            //expectOthers, 有效身分者所得之錯誤鍵與事件皆原樣
            let expectOthers = async ({ inst, errs }, userId, note) => {
                errs.length = 0
                let r = []
                for (let func of ['k1', 'k2', 'k3']) {
                    r.push((await exec(inst, func, [], `${USER}${userId}`)).msg)
                }
                assert.strict.deepEqual(r, ['errBalanceNotEnough', { code: 'errVersionConflict', id: 5 }, new Error('errStockEmpty of item 7')], note)
                assert.strict.deepEqual(errs, [{ msg: 'kpFunExt error', func: 'k3', err: new Error('errStockEmpty of item 7') }], note)
            }

            //words, 恰為他人訊息內文字之無效token
            let words = ['errBalanceNotEnough', 'errVersionConflict', 'errStockEmpty']

            for (let via of Object.keys(kpVia)) {

                for (let kind of Object.keys(kpFail)) {
                    it(`無效token恰為錯誤鍵(${via}, 反查${kind}): 其後他人之錯誤鍵與事件原樣`, async function() {
                        let srv = mkUser(kpFail[kind])
                        await expectOthers(srv, 'u1', '之前')
                        for (let token of words) {
                            await kpVia[via](srv.inst, token)
                        }
                        await expectOthers(srv, 'u1', '同一有效身分')
                        await expectOthers(srv, 'u2', '另一有效身分')
                    })
                }

                it(`無效token之反查進行中(${via}): 同時間他人之錯誤鍵與事件原樣, 其後拒絕者亦同`, async function() {
                    let rejects = []
                    let srv = mkUser(() => new Promise((resolve, reject) => rejects.push(reject)), { checkTimeoutMs: 60000 })
                    let rs = words.map((token) => kpVia[via](srv.inst, token))
                    await drain()
                    assert.strict.equal(rejects.length, 3) //前提: 三個反查皆在途
                    await expectOthers(srv, 'u1', '進行中')
                    for (let reject of rejects) {
                        reject('errDenied')
                    }
                    await Promise.all(rs)
                    await drain()
                    await expectOthers(srv, 'u1', '拒絕之後')
                })

                it(`有效token於其請求結束後仍在共用清單(${via}): 他人之訊息與事件內之該token被遮罩`, async function() {
                    let T = `${USER}alice-7731`
                    let { inst, errs } = mkUser(kpFail['空身分'], {
                        kpFunExt: {
                            s: () => Promise.reject(`conflict with ${T}`),
                            e: () => {
                                throw new Error(`conflict with ${T}`)
                            },
                        },
                    })
                    assert.strict.equal((await exec(inst, 's', [], `${USER}bob`)).msg, `conflict with ${T}`) //對照: 尚未收到該token時原樣
                    await kpVia[via](inst, T)
                    assert.strict.equal((await exec(inst, 's', [], `${USER}bob`)).msg, 'conflict with ***')
                    assert.strict.equal((await exec(inst, 'e', [], `${USER}bob`)).msg.message, 'conflict with ***')
                    assert.strict.deepEqual(errs.map((v) => v.err.message), ['conflict with ***'])

                    //請求結束後即為近期之一員, 其後另有128個有效token者離開清單(不因曾為進行中而永久保留)
                    for (let i = 0; i < 128; i++) {
                        await kpVia[via](inst, `${USER}other-${i}`)
                    }
                    assert.strict.equal((await exec(inst, 's', [], `${USER}other-1`)).msg, `conflict with ${T}`)
                })

            }

            //依據: 列入之條件為反查得非空身分, 與該次輪詢是否放行(clientId之歸屬)無關
            it('有效身分輪詢他人之clientId而被拒: 其token仍列入, 他人之訊息與事件內之該token被遮罩', async function() {
                let T = `${USER}alice-7731`
                let { inst, errs } = mkUser(kpFail['空身分'], {
                    kpFunExt: {
                        s: () => Promise.reject(`conflict with ${T}`),
                        e: () => {
                            throw new Error(`conflict with ${T}`)
                        },
                    },
                })
                assert.strict.deepEqual(await poll(inst, `${USER}bob`, 'c-bob'), { ok: true, v: [] })
                assert.strict.equal((await exec(inst, 's', [], `${USER}bob`)).msg, `conflict with ${T}`) //對照: 尚未收到該token時原樣
                assert.strict.deepEqual(await poll(inst, T, 'c-bob'), { ok: false, v: '[sys:polling] permission denied' })
                await drain()
                assert.strict.deepEqual(errs, [{ msg: '[sys:polling] permission denied', err: 'clientId belongs to another userId' }])
                assert.strict.equal((await exec(inst, 's', [], `${USER}bob`)).msg, 'conflict with ***')
                assert.strict.equal((await exec(inst, 'e', [], `${USER}bob`)).msg.message, 'conflict with ***')
                assert.strict.deepEqual(errs.slice(1).map((v) => [v.msg, v.err.message]), [['kpFunExt error', 'conflict with ***']])
            })

            //依據: 先套共用者, 再套本次請求者(R18 ⑤)
            let TS = 'tokShare-alice-7731-Zq9'
            let textS = `locked by ${TS} now`
            let maskedS = 'locked by *** now'
            let kpPart = {
                '前段': TS.slice(0, 12),
                '中段': TS.slice(6, 18),
                '尾段': TS.slice(-12),
            }
            let showS = (v) => (v instanceof Error ? ['Error', v.message] : v)
            for (let part of Object.keys(kpPart)) {
                let token = kpPart[part]

                //mkShare, TS為有效token且已列入共用清單, 其餘token交給look
                let mkShare = async (look) => {
                    let srv = mk({
                        getUserIdByToken: (t) => (t === TS ? 'alice' : look()),
                        kpFunExt: {
                            ok: () => 'fine',
                            s: () => Promise.reject(textS),
                            e: () => {
                                throw new Error(textS)
                            },
                        },
                    })
                    assert.strict.deepEqual(await exec(srv.inst, 'ok', [], TS), { state: 'success', msg: 'fine' })
                    return srv
                }
                let kpReject = {
                    '字串': [() => Promise.reject(textS), maskedS, maskedS],
                    'Error': [() => {
                        throw new Error(textS)
                    }, 'permission denied', ['Error', maskedS]],
                }

                it(`兩層遮罩之先後(資料通道, ${part}): 回應(字串、Error)與事件皆整段遮住`, async function() {
                    for (let userId of ['', 'bob']) {
                        let { inst, errs } = await mkShare(() => userId)
                        assert.strict.equal((await exec(inst, 's', [], token)).msg, maskedS, `身分[${userId}]`)
                        assert.strict.deepEqual(showS((await exec(inst, 'e', [], token)).msg), ['Error', maskedS], `身分[${userId}]`)
                        assert.strict.deepEqual(errs.map((v) => [v.msg, showS(v.err)]), [['kpFunExt error', ['Error', maskedS]]], `身分[${userId}]`)
                    }
                    for (let [name, [look, msg, ev]] of Object.entries(kpReject)) {
                        let { inst, errs } = await mkShare(look)
                        assert.strict.deepEqual(await exec(inst, 'ok', [], token), { state: 'error', msg }, `反查以${name}拒絕`)
                        assert.strict.deepEqual(errs.map(showS), [ev], `反查以${name}拒絕`)
                    }
                })

                it(`兩層遮罩之先後(輪詢, ${part}): 事件內之反查拒絕值(字串、Error)整段遮住`, async function() {
                    for (let [name, [look, , ev]] of Object.entries(kpReject)) {
                        let { inst, errs } = await mkShare(look)
                        assert.strict.deepEqual(await poll(inst, token), { ok: false, v: '[sys:polling] permission denied' })
                        await drain()
                        assert.strict.deepEqual(errs.map((v) => [v.msg, showS(v.err)]), [['[sys:polling] verifyPolling error', ev]], `反查以${name}拒絕`)
                    }
                })
            }

            //自己之token: 拒絕值與錯誤原文內者一律遮住, 不論反查是否已結束、結果為何
            let T1 = 'tokOwn-5521'
            let genBoom = (token) => () => {
                throw new Error(`bad ${token} here`)
            }
            let kpOwn = {
                '反查拋Error': { token: T1, fail: genBoom(T1), msg: 'permission denied', events: ['bad *** here'] },
                '反查以字串拒絕': { token: T1, fail: () => Promise.reject(`bad ${T1}`), msg: 'bad ***', events: ['bad ***'] },
                '反查以物件拒絕': { token: T1, fail: () => Promise.reject({ code: 'e1', list: [T1] }), msg: { code: 'e1', list: ['***'] }, events: [{ code: 'e1', list: ['***'] }] },
                '反查逾時(token為逾時訊息之文字)': { token: 'timeout', fail: kpFail['逾時'], msg: 'permission denied', events: ['getUserIdByToken ***[30ms]'] },
            }
            for (let name of Object.keys(kpOwn)) {
                let { token, fail, msg, events } = kpOwn[name]
                let show = (v) => (v instanceof Error ? v.message : v)

                it(`${name}: 資料通道之回應與事件皆遮住自己之token`, async function() {
                    let { inst, errs } = mkUser(fail)
                    assert.strict.deepEqual(await exec(inst, 'ok', [], token), { state: 'error', msg })
                    assert.strict.deepEqual(errs.map(show), events)
                    assert.strict.deepEqual(leaks(errs, [token]), [])
                })

                it(`${name}: 輪詢之事件遮住自己之token, 遠端只見固定訊息`, async function() {
                    let { inst, errs } = mkUser(fail)
                    assert.strict.deepEqual(await poll(inst, token), { ok: false, v: '[sys:polling] permission denied' })
                    await drain()
                    assert.strict.deepEqual(errs.map((v) => [v.msg, show(v.err)]), [['[sys:polling] verifyPolling error', events[0]]])
                    assert.strict.deepEqual(leaks(errs, [token]), [])
                })
            }

            it('空身分者所執行之函數以含其token之值拒絕或拋錯(kpFunExt、authorizeExec、operOrm、參數展開): 回應與事件皆遮住', async function() {
                let boom = genBoom(T1)
                let rows = [
                    ['s', {}, 'bad ***', []],
                    ['e', {}, 'bad *** here', [['kpFunExt error', 'bad *** here']]],
                    ['tabA.select', { authorizeExec: boom }, 'permission denied', [['authorizeExec error', 'bad *** here']]],
                    ['tabA.select', { operOrm: boom }, 'can not execute function', [['operOrm error', 'bad *** here']]],
                    ['tabA.select', { operOrm: () => Promise.reject(`bad ${T1}`) }, 'bad ***', []],
                    ['ok', { isIter: true }, 'can not execute function', [['can not execute function', 'bad *** here']]],
                ]
                for (let [func, { isIter, ...ext }, msg, events] of rows) {
                    let { inst, errs } = mkUser(kpFail['空身分'], { ...ext, kpFunExt: { s: () => Promise.reject(`bad ${T1}`), e: boom } })
                    let args = []
                    if (isIter) {
                        args[Symbol.iterator] = boom
                    }
                    let r = await exec(inst, func, args, T1)
                    assert.strict.deepEqual([r.state, r.msg instanceof Error ? r.msg.message : r.msg], ['error', msg])
                    assert.strict.deepEqual(errs.map((v) => [v.msg, v.err.message]), events, func)
                    assert.strict.deepEqual(leaks([r, errs], [T1]), [], func)
                }
            })

            it('空身分者之訊息同時含他人之有效token與自己之token(不重疊): 回應(字串、物件、Error)與事件皆兩處遮住', async function() {
                let text = `session of ${TS} blocks ${T1}`
                let masked = 'session of *** blocks ***'
                let { inst, errs } = mk({
                    getUserIdByToken: (t) => (t === TS ? 'alice' : ''),
                    kpFunExt: {
                        ok: () => 'fine',
                        s: () => Promise.reject(text),
                        o: () => Promise.reject({ code: 'e1', list: [text] }),
                        e: () => {
                            throw new Error(text)
                        },
                    },
                })
                assert.strict.deepEqual(await exec(inst, 'ok', [], TS), { state: 'success', msg: 'fine' })
                assert.strict.equal((await exec(inst, 's', [], T1)).msg, masked)
                assert.strict.deepEqual((await exec(inst, 'o', [], T1)).msg, { code: 'e1', list: [masked] })
                assert.strict.deepEqual(showS((await exec(inst, 'e', [], T1)).msg), ['Error', masked])
                assert.strict.deepEqual(errs.map((v) => [v.msg, showS(v.err)]), [['kpFunExt error', ['Error', masked]]])
            })

            it('取得token後於反查之前即失敗(參數之存取器拋錯): 事件遮住自己之token', async function() {
                let { inst, errs } = mkUser(kpFail['空身分'])
                let input = { __sysToken__: T1 }
                Object.defineProperty(input, '__sysInputArgs__', { get: genBoom(T1), enumerable: true })
                let pm = genPm()
                inst.emit('execute', 'ok', input, pm)
                assert.strict.deepEqual(await pm, { state: 'error', msg: 'can not execute function' })
                assert.strict.deepEqual(errs, [{ msg: 'can not execute function', func: 'ok', err: new Error('bad *** here') }])
            })

            it('系統函數以含自己之token之Error失敗: 事件遮住自己之token', async function() {
                let inst = evem()
                let errs = []
                inst.on('error', (e) => {
                    errs.push(e)
                })
                new WServWebdataServerExec(inst, {
                    getUserIdByToken: () => '',
                    kpFunSys: { '[sys:getTableTags]': genBoom(T1) },
                })
                assert.strict.deepEqual(await exec(inst, '[sys:getTableTags]', [], T1), { state: 'error', msg: 'can not execute function' })
                assert.strict.deepEqual(errs, [{ msg: 'can not execute function', func: '[sys:getTableTags]', err: new Error('bad *** here') }])
            })

            //依據: wsemi之比對器以共用清單之物件身分快取, 換一份即整份重建, 故以交給共用診斷之相異清單數計建立次數, 不以耗時判定
            //mkCount, 共用之診斷只給mask與err: 以diag.with併入該次token者每次皆重建整份, 不得使用
            let mkCount = () => {
                let book = genTokenBook()
                let seen = new Set()
                let d = genDiag({ logDetail: false, funLog: null }, {
                    secrets: () => {
                        let ss = book.secrets()
                        seen.add(ss)
                        return ss
                    },
                })
                return { book, seen, diag: { mask: d.mask, err: d.err } }
            }

            it('共用遮罩器之建立次數(資料通道): 同一有效身分重複呼叫、帶各種無效token之呼叫皆不重建; 新的有效token重建1次', async function() {
                let { book, seen, diag } = mkCount()
                let inst = evem()
                let nEv = 0
                inst.on('error', () => {
                    nEv++
                })
                let kinds = Object.keys(kpFail).filter((v) => v !== '逾時') //逾時與拋Error走同一段程式
                new WServWebdataServerExec(inst, {
                    getUserIdByToken: (token) => (token.startsWith(USER) ? token.slice(USER.length) : kpFail[token.split(':')[0]]()),
                    kpFunExt: {
                        e: () => {
                            throw new Error('db down')
                        },
                    },
                    diag,
                    book,
                })
                for (let i = 0; i < 128; i++) {
                    await exec(inst, 'e', [], `${USER}${i}`) //近期清單填滿
                }
                let n0 = seen.size
                assert.strict.equal(n0, 128) //對照: 每個新的有效token各使清單換一份
                nEv = 0
                for (let i = 0; i < 40; i++) {
                    await exec(inst, 'e', [], `${USER}5`)
                    await exec(inst, 'e', [], `${USER}${i}`)
                    for (let kind of kinds) {
                        await exec(inst, 'e', [], `${kind}:${i}`)
                    }
                }
                assert.strict.equal(nEv, 40 * (2 + kinds.length)) //前提: 每次呼叫皆有錯誤事件而用到遮罩
                assert.strict.equal(seen.size, n0)
                await exec(inst, 'e', [], `${USER}new`)
                assert.strict.equal(seen.size, n0 + 1)
            })

            it('共用遮罩器之建立次數(輪詢關卡): 帶無效token之輪詢與同一有效身分之重複輪詢皆不重建; 新的有效token重建1次', async function() {
                let { book, seen, diag } = mkCount()
                let gate = genPollingGate({
                    getUserIdByToken: (token) => (token.startsWith(USER) ? token.slice(USER.length) : kpFail[token.split(':')[0]]()),
                    isPublic: true,
                    diag,
                    book,
                })
                let ask = (token) => gate.verifyPolling({ clientId: `c-${token}`, __sysToken__: token }).then((v) => v, (err) => ['reject', err])

                //touch, 以拒絕之輪詢使共用遮罩用到當下之清單
                let touch = () => ask('以字串拒絕:x')
                for (let i = 0; i < 128; i++) {
                    assert.strict.equal(await ask(`${USER}${i}`), true)
                }
                assert.strict.deepEqual(await touch(), ['reject', 'errDenied'])
                assert.strict.equal(seen.size, 1)
                for (let i = 0; i < 40; i++) {
                    await ask(`${USER}5`)
                    await ask(`${USER}${i}`)
                    await ask(`以字串拒絕:${i}`)
                    await ask(`拋Error:${i}`)
                    assert.strict.equal(await ask(`型別不符:${i}`), 'invalid userId: must be a string')
                    assert.strict.equal(await ask(`空身分:${i}`), true)
                    await touch()
                }
                assert.strict.equal(seen.size, 1)
                await ask(`${USER}new`)
                await touch()
                assert.strict.equal(seen.size, 2)
            })

            //依據: 只含自己token之遮罩於首次用到才建立, 同一請求只建立一份
            it('只含自己token之遮罩之建立次數: 成功者、只回固定訊息者與空token皆不建立; 有錯誤輸出者每次請求恰1份', async function() {
                let { Exec, nOwn } = await loadExecCount()
                let { book, diag } = mkCount()
                let inst = evem()
                let nEv = 0
                inst.on('error', () => {
                    nEv++
                })
                new Exec(inst, {
                    getUserIdByToken: (token) => (token.startsWith(USER) ? token.slice(USER.length) : ''),
                    kpFunExt: {
                        ok: () => 'fine',
                        e: () => {
                            throw new Error('db down')
                        },
                    },
                    diag,
                    book,
                })
                let n0 = nOwn()
                for (let i = 0; i < 5; i++) {
                    for (let token of [`${USER}${i}`, `tokAnon-${i}`, '']) {
                        assert.strict.deepEqual(await exec(inst, 'ok', [], token), { state: 'success', msg: 'fine' })
                        assert.strict.deepEqual(await exec(inst, 'none', [], token), { state: 'error', msg: 'can not find function' })
                    }
                }
                assert.strict.equal(nOwn() - n0, 0)
                for (let token of [`${USER}5`, 'tokAnon-5']) {
                    let n1 = nOwn()
                    assert.strict.equal((await exec(inst, 'e', [], token)).state, 'error')
                    assert.strict.equal(nOwn() - n1, 1, token) //對照: 回應與事件各遮罩一次而共用一份
                }
                let n2 = nOwn()
                assert.strict.equal((await exec(inst, 'e', [], '')).state, 'error')
                assert.strict.equal(nOwn() - n2, 0)
                assert.strict.equal(nEv, 3) //前提: 三次失敗皆有事件
            })

        })

    })

})
