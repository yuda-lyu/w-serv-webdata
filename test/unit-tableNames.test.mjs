import assert from 'assert/strict'
import fs from 'fs'
import evem from 'wsemi/src/evem.mjs'
import WServWebdataServer from '../src/WServWebdataServer.mjs'
import WServWebdataClient from '../src/WServWebdataClient.mjs'
import pickTables from '../src/pickTables.mjs'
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
