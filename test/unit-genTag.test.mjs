import assert from 'assert/strict'
import fs from 'fs'
import evem from 'wsemi/src/evem.mjs'
import WServWebdataServer from '../src/WServWebdataServer.mjs'
import { drain, genTracer } from './tools/tracer.mjs'
import { isTagDef } from './tools/tagDef.mjs'
import { sendPoll, waitReply, out, plainErr, errLike, genMk, watchUnhandled } from './tools/serverHarness.mjs'


//執行期之opt.genTag(kpOrm發出change時呼叫)失敗: 改用內建產生器之值照常推播, 並發1則error事件; 不拋回使用端之emit
//  建構期之失敗則使建構拋錯(見unit-WServWebdataServer)
//  規格: 規則帳本R2、R9
describe('unit-genTag', function() {

    //fdTmp, 本測試暫存檔之專用資料夾, 測完即刪
    let fdTmp = './test/_tmp/unit-genTag'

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

    let errReturn = errLike('invalid opt.genTag: must return a non-empty string')

    let kp = [
        ['拋Error', () => {
            throw new Error('tag boom')
        }, errLike('tag boom')],
        ['拋含憑證之Error', () => {
            throw new Error('tag boom password=abc123')
        }, errLike('tag boom password=***')],
        ['拋非Error之值', () => {
            // eslint-disable-next-line no-throw-literal
            throw 'tag boom' //刻意拋字串
        }, 'tag boom'],
        ['回傳7', () => 7, errReturn],
        ['回傳空字串', () => '', errReturn],
        ['回傳null', () => null, errReturn],
        ['回傳undefined', () => undefined, errReturn],
        ['回傳resolve之Promise', () => Promise.resolve('tag-async'), errReturn],
        ['回傳reject之Promise', () => Promise.reject(new Error('tag boom')), errReturn],
    ]
    for (let [name, bad, err] of kp) {
        it(`執行期genTag${name}: change之派發不拋錯, 以內建產生器之值推播, error事件1則; 其後恢復者用其值`, async function() {
            let reasons = await watchUnhandled(async () => {
                let gen = () => 'tag-init'
                let tabA = evem()
                let { s, errs } = mk({ kpOrm: { tabA }, tableNamesSync: ['tabA'], genTag: () => gen() })
                assert.deepEqual(s.getTableTags(), { tabA: 'tag-init' })
                assert.deepEqual(out(await waitReply(sendPoll(s, 'c1', 'u1'))), ['resolve', []])

                //tr, w-sync-webdata將約200ms內之更新合併後才推播, 故等其changeTableTags事件; 本監聽註冊於建構之後, 觸發時推播已入佇列
                let tr = genTracer()
                s.on('changeTableTags', () => tr.onTrace({ type: 'changed' }))

                gen = bad
                tabA.emit('change') //拋錯者此處即拋出
                await tr.wait({ type: 'changed' }, 1)
                await drain()
                let r = await waitReply(sendPoll(s, 'c1', 'u1'))
                assert.equal(r.state, 'resolve')
                assert.equal(r.value.length, 1)
                let tag = r.value[0].data.data.tabA
                assert.equal(isTagDef(tag), true, String(tag))
                assert.deepEqual(r.value, [{ mode: 'broadcast', data: { mode: 'syncKpTable', data: { tabA: tag } } }])
                assert.deepEqual(s.getTableTags(), { tabA: tag })
                assert.deepEqual(errs.map(plainErr), [{ msg: 'genTag error', err }])

                gen = () => 'tag-next'
                tabA.emit('change')
                await tr.wait({ type: 'changed' }, 2)
                await drain()
                assert.deepEqual((await waitReply(sendPoll(s, 'c1', 'u1'))).value, [{ mode: 'broadcast', data: { mode: 'syncKpTable', data: { tabA: 'tag-next' } } }])
                assert.equal(errs.length, 1)
            })
            assert.deepEqual(reasons, [])
        })
    }

    it('未給genTag: 建構時與執行期皆用內建產生器, 每次不同, 無error事件', async function() {
        let tabA = evem()
        let { s, errs } = mk({ kpOrm: { tabA }, tableNamesSync: ['tabA'] })
        let tags = [s.getTableTags().tabA]
        for (let i = 0; i < 3; i++) {
            tabA.emit('change')
            await drain()
            tags.push(s.getTableTags().tabA)
        }
        assert.deepEqual(tags.map(isTagDef), [true, true, true, true])
        assert.equal(new Set(tags).size, 4)
        assert.deepEqual(errs, [])
    })

})
