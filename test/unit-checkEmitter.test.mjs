import assert from 'assert/strict'
import fs from 'fs'
import evem from 'wsemi/src/evem.mjs'
import WServWebdataServer from '../src/WServWebdataServer.mjs'
import WServWebdataServerExec from '../src/WServWebdataServerExec.mjs'
import WServWebdataServerSync from '../src/WServWebdataServerSync.mjs'
import WServWebdataClient from '../src/WServWebdataClient.mjs'
import checkEmitter from '../src/checkEmitter.mjs'
import { sendExec, waitReply, out, ok, captureConsole } from './tools/serverHarness.mjs'
import { linkCtl } from './tools/clientHarness.mjs'


//通訊物件之判定(規則帳本R57): 具所需函數(含繼承而來)之物件即為有效, 不以有無自有可列舉鍵判定
//  下層(w-sync-webdata、w-serv-broadcast)亦各自檢查傳入之物件: 本檔對沒有自有鍵之實例只斷言本套件之處置(提示與錯誤訊息), 端到端以「方法首次讀取時才產生自有鍵」之實例驗
describe('unit-checkEmitter', function() {

    //fdTmp, 本測試暫存檔之專用資料夾, 測完即刪
    let fdTmp = './test/_tmp/unit-checkEmitter'

    //cleans, 測完須停止之伺服端與前端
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

    //HINT, 伺服端改用evem時本套件之提示
    let HINT = 'instWConverServer is not an effective object, and set instWConverServer to an EventEmitter'

    //genProto, 方法全在原型上而沒有自有可列舉鍵之事件物件: 內部以私有欄位存evem; names為須缺少之方法名, base為另加之方法
    let genProto = (names = [], base = {}) => {
        class Link {
            #ev = evem()
            emit(...args) {
                return this.#ev.emit(...args)
            }

            on(...args) {
                this.#ev.on(...args)
                return this
            }

            off(...args) {
                this.#ev.off(...args)
                return this
            }

            removeListener(...args) {
                this.#ev.removeListener(...args)
                return this
            }
        }
        for (let name of names) {
            delete Link.prototype[name]
        }
        Object.assign(Link.prototype, base)
        return new Link()
    }

    //genLazy, 方法全在原型上, 首次讀取emit時才產生自有可列舉鍵之事件物件
    let genLazy = (base = {}) => {
        class Lazy {
            get emit() {
                if (!Object.prototype.hasOwnProperty.call(this, 'inner')) {
                    this.inner = evem()
                }
                return (...args) => this.inner.emit(...args)
            }

            on(...args) {
                this.inner.on(...args)
                return this
            }

            off(...args) {
                this.inner.off(...args)
                return this
            }

            removeListener(...args) {
                this.inner.removeListener(...args)
                return this
            }

            listeners(...args) {
                return this.inner.listeners(...args)
            }

            listenerCount(...args) {
                return this.inner.listenerCount(...args)
            }
        }
        Object.assign(Lazy.prototype, base)
        return new Lazy()
    }

    describe('checkEmitter', function() {

        let names = ['emit', 'on', 'off']
        let boom = () => {
            throw new Error('read failed')
        }
        let f = () => {}
        let revoked = Proxy.revocable({}, {})
        revoked.revoke()

        it('具所需函數之物件為true: 自有、繼承、無原型、帶自訂標籤者', function() {
            let tagged = genProto()
            Object.defineProperty(tagged, Symbol.toStringTag, { value: 'Link' })
            let kp = {
                'evem': evem(),
                '方法全在原型上': genProto(),
                '首次讀取才產生自有鍵': genLazy(),
                '一般物件': { emit: f, on: f, off: f },
                '沒有原型': Object.assign(Object.create(null), { emit: f, on: f, off: f }),
                '自訂標籤': tagged,
            }
            for (let k of Object.keys(kp)) {
                assert.equal(checkEmitter(kp[k], names), true, k)
            }
        })

        it('缺任一函數、非函數、非物件、讀取即拋錯者為false而不拋錯', function() {
            let fn = () => {}
            Object.assign(fn, { emit: f, on: f, off: f })
            let kp = {
                undefined,
                'null': null,
                '字串': 'abc',
                '數字': 5,
                '布林': true,
                '空物件': {},
                '函數': fn,
                '缺emit': genProto(['emit']),
                '缺on': genProto(['on']),
                '缺off': genProto(['off']),
                'on非函數': { emit: f, on: 1, off: f },
                '存取器拋錯': {
                    emit: f,
                    get on() {
                        return boom()
                    },
                    off: f
                },
                'has陷阱拋錯而取值正常': new Proxy({ emit: f, on: f, off: f }, { has: boom }),
                '已撤銷之Proxy': revoked.proxy,
            }
            for (let k of Object.keys(kp)) {
                assert.equal(checkEmitter(kp[k], names), false, k)
            }
        })

        it('只檢查所列之名稱', function() {
            assert.equal(checkEmitter(genProto(['off']), ['emit', 'on']), true)
            assert.equal(checkEmitter(genProto(['off']), ['emit', 'on', 'removeListener']), true)
            assert.equal(checkEmitter(genProto(['removeListener']), ['emit', 'on', 'removeListener']), false)
        })

    })

    describe('伺服端', function() {

        //build, 以funLog收集本套件之診斷輸出(下層之提示直接寫console, 不在其內), 回傳{ s, hints, err }
        let build = async (inst) => {
            let hints = []
            let s = null
            let err = null
            await captureConsole(() => {
                try {
                    s = new WServWebdataServer(inst, {
                        fpTableTags: `${fdTmp}/tableTags.json`,
                        getUserIdByToken: (token) => token,
                        kpFunExt: { add: (userId, a, b) => a + b },
                        funLog: (label) => hints.push(label),
                    })
                    cleans.push(() => {
                        s.clearBroadcast()
                        s.clearSync()
                    })
                }
                catch (e) {
                    err = e
                }
            })
            return { s, hints, err }
        }

        it('方法全在原型上而沒有自有鍵之實例: 本套件不提示改用evem', async function() {
            let { hints, err } = await build(genProto())
            assert.deepEqual([hints, err], [[], null])
        })

        it('首次讀取才產生自有鍵之實例: 直接使用該物件, 可呼叫函數', async function() {
            let inst = genLazy()
            assert.deepEqual(Object.keys(inst), []) //前提: 傳入時沒有自有鍵
            let { s, hints, err } = await build(inst)
            assert.deepEqual([hints, err, s === inst], [[], null, true])
            assert.deepEqual(out(await waitReply(sendExec(s, 'add', [1, 2]))), ok(3))
        })

        it('未給、非物件、空物件與缺函數而沒有自有鍵者: 提示後改用evem', async function() {
            for (let inst of [undefined, null, 'abc', {}, genProto(['off']), genProto(['on']), genProto(['emit'])]) {
                let { s, hints, err } = await build(inst)
                assert.deepEqual([hints, err], [[HINT], null])
                assert.notEqual(s, inst)
                assert.deepEqual(out(await waitReply(sendExec(s, 'add', [1, 2]))), ok(3))
            }
        })

        it('有自有鍵而缺函數或讀取拋錯者: 拋固定訊息', async function() {
            let f = () => {}
            let boom = () => {
                throw new Error('connect postgres://admin:pw-9f3c@db.example.com/app failed')
            }
            for (let inst of [{ a: 1 }, { emit: f, on: f }, { emit: f, off: f }, { on: f, off: f }, {
                emit: f,
                get on() {
                    return boom()
                },
                off: f
            }]) {
                let { hints, err } = await build(inst)
                assert.deepEqual([hints, err.message], [[], 'instWConverServer is not an EventEmitter'])
            }
        })

    })

    describe('前端', function() {

        //msgOf, 建構所拋之訊息(未拋錯者為空字串); 下層之提示直接寫console, 一併收走
        let msgOf = async (inst) => {
            let msg = ''
            await captureConsole(() => {
                try {
                    let cl = new WServWebdataClient(inst, {})
                    cleans.push(() => {
                        cl.clearBroadcast()
                        cl.clearSync()
                    })
                }
                catch (err) {
                    msg = err.message
                }
            })
            return msg
        }

        it('首次讀取才產生自有鍵之實例: 可取得函數清單並呼叫', async function() {
            let { cl } = linkCtl({ funcs: ['add'], tags: {} })
            let inst = genLazy({ execute: cl.execute })
            assert.deepEqual(Object.keys(inst), [])
            let c = null
            let fapi = await new Promise((resolve) => { //不經genRun: 其改寫execute而使該物件有自有鍵
                c = new WServWebdataClient(inst, { getServerMethods: resolve, recvData: () => {} })
                cleans.push(() => {
                    c.clearBroadcast()
                    c.clearSync()
                })
            })
            assert.equal(c === inst, true)
            assert.deepEqual(await fapi.add(), [{ id: 'row-of-add' }])
        })

        it('方法全在原型上而沒有自有鍵之實例: 不因沒有自有鍵被拒', async function() {
            let { cl } = linkCtl()
            for (let names of [[], ['off'], ['removeListener']]) {
                assert.notEqual(await msgOf(genProto(names, { execute: cl.execute })), 'instWConverClient is not an effective object')
            }
            assert.equal(await msgOf(genProto()), 'instWConverClient.execute is not a function')
        })

        it('缺函數者: 沒有自有鍵為not an effective object, 有自有鍵為not an EventEmitter', async function() {
            let { cl } = linkCtl()
            let f = () => {}
            for (let names of [['emit'], ['on'], ['off', 'removeListener']]) {
                assert.equal(await msgOf(genProto(names, { execute: cl.execute })), 'instWConverClient is not an effective object')
            }
            for (let inst of [{ emit: f, on: f }, { emit: f, off: f }, { on: f, off: f }]) {
                assert.equal(await msgOf({ ...inst, execute: cl.execute }), 'instWConverClient is not an EventEmitter')
            }
        })

    })

    describe('直接建構之元件', function() {

        it('方法全在原型上而沒有自有鍵之實例可用; 缺函數者照舊拒絕', function() {
            let inst = genProto()
            assert.equal(new WServWebdataServerExec(inst, {}) === inst, true)
            inst = genProto([], { clearSync: () => {} })
            assert.equal(new WServWebdataServerSync(inst, [], null) === inst, true)
            for (let names of [['emit'], ['on'], ['off']]) {
                assert.throws(() => new WServWebdataServerExec(genProto(names), {}), { message: 'invalid instWConverServer' })
                assert.throws(() => new WServWebdataServerSync(genProto(names), [], null), { message: 'invalid instWConverServer' })
            }
        })

        it('有自有鍵者照舊可用: 不因缺該元件未使用之函數而被拒', function() {
            let f = () => {}
            let inst = { on: f, emit: f }
            assert.equal(new WServWebdataServerExec(inst, {}) === inst, true)
            inst = { clearSync: f }
            assert.equal(new WServWebdataServerSync(inst, [], null) === inst, true)
        })

    })

})
