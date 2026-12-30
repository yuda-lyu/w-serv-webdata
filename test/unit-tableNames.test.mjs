import assert from 'assert/strict'
import fs from 'fs'
import evem from 'wsemi/src/evem.mjs'
import WServWebdataServer from '../src/WServWebdataServer.mjs'
import WServWebdataClient from '../src/WServWebdataClient.mjs'
import pickTables from '../src/pickTables.mjs'
import { readNamesLoose } from '../src/readOpt.mjs'
import { sendExec, sendPoll, waitReply, out, ok, genMk } from './tools/serverHarness.mjs'
import { linkCtl, genRun } from './tools/clientHarness.mjs'


//表名為使用端所給之任意字串(規則帳本R58): 一律當成單一鍵, 不解析為路徑, 不取得繼承自Object.prototype之值
//  函數名則以路徑定位(R7), 各段為'__proto__'、'constructor'、'prototype'者於設定檢查即拒, 故表名constructor不可用
describe('unit-tableNames', function() {

    //fdTmp, 本測試暫存檔之專用資料夾, 測完即刪
    let fdTmp = './test/_tmp/unit-tableNames'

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

    let mk = genMk(WServWebdataServer, `${fdTmp}/tableTags.json`, cleans)
    let run = genRun(WServWebdataClient, cleans)

    //mkOff, 建構未開啟資料通道(useDbOrm為false)之伺服端; getTags, 前端所得之各表時間戳
    let mkOff = (optExt) => {
        return mk({ useDbOrm: false, kpOrm: undefined, operOrm: undefined, tableNamesExec: undefined, methodsExec: undefined, ...optExt })
    }
    let getTags = async (s) => {
        let r = await waitReply(sendExec(s, '[sys:getTableTags]'))
        assert.equal(r.value.state, 'success')
        return r.value.msg.data
    }

    //NAMES, 含路徑字元與同Object.prototype成員、陣列屬性之表名; tagsOf, 各表之時間戳
    let NAMES = ['tabA', 'a.b', 'a[0]', 'toString', 'length']
    let tagsOf = (names, gen) => {
        return Object.fromEntries(names.map((name) => [name, gen(name)]))
    }

    describe('pickTables', function() {

        it('只取指定各表之自有鍵', function() {
            let tags = tagsOf([...NAMES, 'constructor', 'tabZ'], (name) => `t-${name}`)
            for (let name of [...NAMES, 'constructor']) {
                assert.deepEqual(pickTables([name], tags), { [name]: `t-${name}` })
            }
            assert.deepEqual(pickTables([], tags), {})
        })

        it('沒有該自有鍵者不取得: 路徑所指之巢狀值、繼承之值', function() {
            assert.deepEqual(pickTables(['a.b', 'a[0]'], { a: { b: 'x', 0: 'y' } }), {})
            assert.deepEqual(pickTables(['tabA', 'toString', 'constructor', 'length'], Object.create({ tabA: 'x' })), {})
        })

        it('非非空字串之值濾除, 沒有時間戳簿者為空物件', function() {
            assert.deepEqual(pickTables(['tabA', 'tabB', 'tabC', 'tabD'], { tabA: '', tabB: 1, tabC: null, tabD: 't' }), { tabD: 't' })
            for (let v of [null, undefined]) {
                assert.deepEqual(pickTables(['tabA'], v), {})
            }
        })

    })

    describe('readNamesLoose', function() {

        //依據: R2, 給錯者視為未給(空陣列), 不拋錯; 呼叫端恆得自有之陣列
        it('一律回傳新陣列: 有效者為副本, 不是陣列、讀取或走訪即拋錯者為空陣列', function() {
            let read = (value) => readNamesLoose({ read: (key) => ({ k: value })[key] }, 'k')
            let names = ['tabA', 'a.b']
            let r = read(names)
            assert.deepEqual(r, names)
            assert.ok(r !== names)
            let bad = ['tabA']
            bad[Symbol.iterator] = () => {
                throw new Error('inner detail')
            }
            for (let v of [undefined, null, 'ab', 5, {}, new Set(['tabA']), [], bad]) {
                assert.deepEqual(read(v), [])
            }
            assert.deepEqual(readNamesLoose({
                read: () => {
                    throw new Error('inner detail')
                },
            }, 'k'), [])
        })

    })

    describe('伺服端', function() {

        it('各表名之時間戳與變更推播皆以該表名為鍵: 建構時與執行中加入者', async function() {
            let kpOrm = Object.fromEntries(NAMES.map((name) => [name, evem()]))
            let n = 0
            let { s, errs } = mk({ kpOrm, tableNamesExec: ['tabA'], tableNamesSync: ['tabA'], genTag: () => `t${++n}` })
            await waitReply(sendPoll(s, 'c1', 'u1'))
            s.addTables({ tableNamesExec: NAMES, tableNamesSync: NAMES })
            assert.deepEqual(out(await waitReply(sendExec(s, '[sys:getTableTags]'))), ok({ mode: 'syncKpTable', data: tagsOf(NAMES, (name) => `t${NAMES.indexOf(name) + 1}`) }))

            //各表發出change, 等合併後之時間戳事件
            let pm = new Promise((resolve) => {
                s.on('changeTableTags', resolve)
            })
            for (let name of NAMES) {
                kpOrm[name].emit('change')
            }
            await pm
            let r = await waitReply(sendPoll(s, 'c1', 'u1'))
            let data = tagsOf(NAMES, (name) => `t${NAMES.indexOf(name) + 1 + NAMES.length}`)
            assert.deepEqual(r.value.map((v) => v.data === undefined ? v : v.data).at(-1), { mode: 'syncKpTable', data })
            assert.deepEqual(errs, [])

            //建構時即給全部
            let r2 = mk({ kpOrm: Object.fromEntries(NAMES.map((name) => [name, evem()])), tableNamesExec: NAMES, tableNamesSync: NAMES, genTag: () => 'g' })
            assert.deepEqual(out(await waitReply(sendExec(r2.s, '[sys:getTableTags]'))), ok({ mode: 'syncKpTable', data: tagsOf(NAMES, () => 'g') }))
        })

        it('含路徑字元之表名可操作: 以完整函數名呼叫, operOrm與authorizeExec收到該表名', async function() {
            let auth = []
            let { s, errs, calls } = mk({
                tableNamesExec: ['a.b', 'a[0]'],
                authorizeExec: (msg) => {
                    auth.push([msg.tableName, msg.methodName])
                    return true
                },
            })
            for (let name of ['a.b', 'a[0]']) {
                assert.deepEqual(out(await waitReply(sendExec(s, `${name}.select`, [{ id: 'x' }]))), ok(['row']), name)
            }
            assert.deepEqual(auth, [['a.b', 'select'], ['a[0]', 'select']])
            assert.deepEqual(calls.orm.map((v) => v.slice(1, 3)), [['a.b', 'select'], ['a[0]', 'select']])
            assert.deepEqual(errs, [])
        })

        it('未開啟資料通道時, 同步表名亦以該表名為鍵, 含constructor', async function() {
            let names = [...NAMES, 'constructor']
            let { s, errs } = mkOff({ tableNamesSync: names })
            s.setTableTags(tagsOf([...names, 'tabZ'], (name) => `t-${name}`))
            assert.deepEqual(await getTags(s), tagsOf(names, (name) => `t-${name}`))
            assert.deepEqual(errs, [])
        })

        //useDbOrm為false者不檢查tableNamesSync(R24), 但[sys:getTableTags]之範圍以建構時所給為準
        it('未開啟資料通道時, tableNamesSync於建構時取副本, 其後改動原陣列不影響', async function() {
            let names = ['tabA']
            let { s } = mkOff({ tableNamesSync: names })
            s.setTableTags({ tabA: 'tA', tabB: 'tB' })
            names.push('tabB')
            assert.deepEqual(await getTags(s), { tabA: 'tA' })
            names.splice(0)
            assert.deepEqual(await getTags(s), { tabA: 'tA' })
        })

        it('未開啟資料通道時, tableNamesSync不是陣列者視為未給, 不是非空字串之元素略過, 皆不拋錯', async function() {
            let tags = { tabA: 'tA', tabB: 'tB', a: 't-a', b: 't-b', 0: 't0', 5: 't5', null: 'tn' }
            let bad = ['tabA']
            bad[Symbol.iterator] = () => {
                throw new Error('inner detail')
            }
            let kinds = [
                ['未給', undefined, {}],
                ['null', null, {}],
                ['字串', 'ab', {}],
                ['物件', { 0: 'tabA', length: 1, x: 'tabB' }, {}],
                ['Set', new Set(['tabA']), {}],
                ['走訪即拋錯之陣列', bad, {}],
                ['元素', ['tabA', '', 5, null, undefined, ['tabB'], Object('tabB'), 'b'], { tabA: 'tA', b: 't-b' }],
            ]
            for (let [name, tableNamesSync, r] of kinds) {
                let { s, errs } = mkOff({ tableNamesSync })
                s.setTableTags(tags)
                assert.deepEqual(await getTags(s), r, name)
                assert.deepEqual(errs, [], name)
            }
        })

        it('表名constructor: 其函數名不能被前端綁定, 建構與加入皆拋同一訊息', function() {
            let message = 'table operation[constructor.select] can not be bound by the client'
            let kpOrm = { constructor: evem() }
            assert.throws(() => mk({ kpOrm, tableNamesExec: ['constructor'], tableNamesSync: ['constructor'] }), { message })
            let { s } = mk({ kpOrm })
            assert.throws(() => s.addTables({ tableNamesExec: ['constructor'], tableNamesSync: ['constructor'] }), { message })
        })

        it('genTag回傳非字串: 表名為length者亦拋錯, 不掛監聽', function() {
            for (let name of NAMES) {
                let kpOrm = { [name]: evem() }
                assert.throws(() => mk({ kpOrm, tableNamesExec: [name], tableNamesSync: [name], genTag: () => 0 }), { message: 'invalid opt.genTag: must return a non-empty string' }, name)
                assert.equal(kpOrm[name].listenerCount('change'), 0, name)
            }
        })

    })

    describe('前端', function() {

        it('各表名之函數可呼叫, 同步取得各表之資料', async function() {
            let { cl } = linkCtl({ funcs: NAMES.map((name) => `${name}.select`), tags: tagsOf(NAMES, () => 't1') })
            let log = run(cl)
            await log.tr.wait({ type: 'hook', name: 'getAfterUpdateTableTags' })
            await log.tr.wait({ type: 'hook', name: 'recvData' }, NAMES.length)
            assert.deepEqual(log.recv.map((v) => v.tableName).sort(), [...NAMES].sort())
            for (let { tableName, data } of log.recv) {
                assert.deepEqual(data, [{ id: `row-of-${tableName}.select` }])
            }
            assert.deepEqual(log.errors, [])
            assert.deepEqual(await log.fapi.a.b.select(), [{ id: 'row-of-a.b.select' }])
            assert.deepEqual(await log.fapi.a[0].select(), [{ id: 'row-of-a[0].select' }])
        })

    })

})
