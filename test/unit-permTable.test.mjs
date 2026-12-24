import assert from 'assert/strict'
import fs from 'fs'
import WServWebdataServer from '../src/WServWebdataServer.mjs'
import { sendExec, sendPoll, waitReply, out, ok, fail, deny, genMk } from './tools/serverHarness.mjs'


//全部可呼叫之函數對照權限表: 以實際可呼叫者與人工寫出之表逐一相同, 新增或移除可呼叫之函數而未改此表者轉紅
//  規格: 主控規格〈服務端之檢測原則〉D6; 規則帳本〈可呼叫函數對照權限表〉
describe('unit-permTable', function() {

    //fdTmp, 本測試暫存檔之專用資料夾, 測完即刪
    let fdTmp = './test/_tmp/unit-permTable'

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

    //perm, 人工寫出之權限表: 函數名 → 把關者與以空身分呼叫(系統函數皆未公開、authorizeExec恆拒)之結果
    let bySelf = '由函數自行把關'
    let perm = {
        'tabA.select': 'authorizeExec',
        'tabA.insert': 'authorizeExec',
        'tabA.save': 'authorizeExec',
        'tabA.del': 'authorizeExec',
        'tabA.delAll': 'authorizeExec',
        'tabB.select': 'authorizeExec',
        'tabB.insert': 'authorizeExec',
        'tabB.save': 'authorizeExec',
        'tabB.del': 'authorizeExec',
        'tabB.delAll': 'authorizeExec',
        'ext': bySelf,
        'calc.add': bySelf,
        '[sys:getFuncList]': 'sysFuncsPublic',
        '[sys:getTableTags]': 'sysFuncsPublic',
        '[sys:polling]': 'sysFuncsPublic',
    }
    let sysFuncs = ['[sys:getFuncList]', '[sys:getTableTags]', '[sys:polling]']

    let opt = () => ({
        tableNamesExec: ['tabA', 'tabB'],
        methodsExec: ['select', 'insert', 'save', 'del', 'delAll'],
        authorizeExec: () => false,
        ext: (userId, ...args) => ({ userId, args }),
        kpFunExt: { 'calc.add': (userId, a, b) => ({ userId, sum: a + b }) },
        sysFuncsPublic: [],
    })

    it('實際可呼叫之函數與權限表逐一相同', async function() {
        let { s } = mk(opt())
        let r = await waitReply(sendExec(s, '[sys:getFuncList]'))
        assert.equal(r.value.state, 'success')
        assert.equal(r.value.msg.length, 12)
        assert.deepEqual([...r.value.msg, ...sysFuncs].sort(), Object.keys(perm).sort())
    })

    for (let func of Object.keys(perm)) {
        it(`以空身分呼叫${func}(${perm[func]})`, async function() {
            let { s, calls } = mk(opt())
            if (func === '[sys:polling]') {
                assert.deepEqual(out(await waitReply(sendPoll(s, 'c1', ''))), deny('[sys:polling] permission denied'))
                assert.deepEqual(out(await waitReply(sendPoll(s, 'c1', undefined))), deny('[sys:polling] permission denied'))
                return
            }
            let args = perm[func] === bySelf ? [1, 2] : [{}]
            let r = await waitReply(sendExec(s, func, args, ''))
            if (perm[func] === bySelf) {
                assert.deepEqual(out(r), ok(func === 'ext' ? { userId: '', args } : { userId: '', sum: 3 }))
                return
            }
            assert.deepEqual(out(r), fail('permission denied'))
            assert.equal(calls.auth.length, perm[func] === 'authorizeExec' ? 1 : 0)
            assert.deepEqual([calls.orm, calls.ext], [[], []])
        })
    }

})
