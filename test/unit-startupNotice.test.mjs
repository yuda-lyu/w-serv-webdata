import assert from 'assert/strict'
import fs from 'fs'
import evem from 'wsemi/src/evem.mjs'
import WServWebdataServer from '../src/WServWebdataServer.mjs'
import { genMk, captureConsole } from './tools/serverHarness.mjs'


//伺服端未設身分反查(opt.getUserIdByToken)時之啟動提示: 建構完成後恰1則, 不受opt.debug與opt.logDetail影響; 建構失敗者0則
//  規格: 主控規格〈服務端之檢測原則〉D4; 規則帳本〈啟動提示〉
describe('unit-startupNotice', function() {

    //fdTmp, 本測試暫存檔之專用資料夾, 測完即刪
    let fdTmp = './test/_tmp/unit-startupNotice'
    let fpTableTags = `${fdTmp}/tableTags.json`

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

    let mk = genMk(WServWebdataServer, fpTableTags, cleans)

    //notice, 提示之全文與第2引數
    let notice = [
        '[w-serv-webdata] no verification is set, anyone who can connect can use this service; set opt.getUserIdByToken to require it',
        { fn: 'w-serv-webdata', reason: 'noGetUserIdByToken' },
    ]
    let hint = 'instWConverServer is not an effective object, and set instWConverServer to an EventEmitter'

    let kpAbsent = [
        ['未給', { getUserIdByToken: undefined }],
        ['null', { getUserIdByToken: null }],
        ['拼錯鍵名', { getUserIdByToken: undefined, getUserIdByTokens: () => 'u1' }],
    ]
    for (let [name, optExt] of kpAbsent) {

        it(`getUserIdByToken${name}: 以console.warn提示恰1則`, async function() {
            for (let ext of [{}, { debug: true }, { logDetail: true }, { funLog: 'x' }]) {
                let { logs } = await captureConsole(() => {
                    mk({ ...optExt, ...ext })
                })
                assert.deepEqual(logs, [['warn', ...notice]], JSON.stringify(ext))
            }
        })

        it(`getUserIdByToken${name}且有opt.funLog: 只交給funLog恰1則, 不寫console`, async function() {
            let calls = []
            let { logs } = await captureConsole(() => {
                mk({ ...optExt, funLog: (...args) => calls.push(args) })
            })
            assert.deepEqual(calls, [notice])
            assert.deepEqual(logs, [])
        })

    }

    //未開啟資料通道(只給fpTableTags)者亦提示: [sys:getFuncList]等系統函數仍可呼叫
    it('只給fpTableTags: 恰1則; instWConverServer亦未給者先有其原提示1則', async function() {
        for (let [inst, expect] of [[evem(), []], [undefined, [['log', hint]]]]) {
            let { logs } = await captureConsole(() => {
                let s = new WServWebdataServer(inst, { fpTableTags })
                cleans.push(() => {
                    s.clearBroadcast()
                    s.clearSync()
                })
            })
            assert.deepEqual(logs, [...expect, ['warn', ...notice]])
        }
    })

    it('給了函數(含恆回空字串者): 0則', async function() {
        for (let getUserIdByToken of [(token) => token, () => '', async () => '']) {
            let calls = []
            let { logs } = await captureConsole(() => {
                mk({ getUserIdByToken })
                mk({ getUserIdByToken, funLog: (...args) => calls.push(args) })
            })
            assert.deepEqual(logs, [])
            assert.deepEqual(calls, [])
        }
    })

    it('建構失敗者0則: 設定無效、genTag拋錯、ORM之on拋錯(getUserIdByToken有給與未給)', async function() {
        let badOrm = evem()
        badOrm.on = () => {
            throw new Error('on boom')
        }
        let genTagThrow = () => {
            throw new Error('genTag boom')
        }
        let sync = { kpOrm: { tabA: evem() }, tableNamesSync: ['tabA'] }
        let kpBad = [
            [{ fpTableTags: '' }, 'invalid opt.fpTableTags: must be a non-empty string'],
            [{ getUserIdByToken: 'x' }, 'invalid opt.getUserIdByToken: must be a function'],
            [{ ...sync, genTag: genTagThrow }, 'genTag boom'],
            [{ ...sync, genTag: () => 7 }, 'invalid opt.genTag: must return a non-empty string'],
            [{ ...sync, kpOrm: { tabA: badOrm } }, 'kpOrm[tabA] can not listen to change events'],
        ]
        for (let getUserIdByToken of [undefined, () => 'u1']) {
            for (let [optExt, message] of kpBad) {
                let { logs } = await captureConsole(() => {
                    assert.throws(() => mk({ getUserIdByToken, ...optExt }), { message })
                })
                assert.deepEqual(logs, [], message)
            }
        }
    })

})
