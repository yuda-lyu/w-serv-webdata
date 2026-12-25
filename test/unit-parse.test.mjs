import assert from 'assert/strict'
import getDiag from 'wsemi/src/getDiag.mjs'
import getDiagSecrets from 'wsemi/src/getDiagSecrets.mjs'
import parseToken from '../src/parseToken.mjs'
import parseUserId from '../src/parseUserId.mjs'
import { genOwnMask } from '../src/genDiag.mjs'


//資料通道與輪詢關卡共用之三個內部函數之回傳形狀: 兩處皆依回傳之各鍵行事, 缺鍵者不會於呼叫端拋錯而是靜默走錯分支
describe('unit-parse', function() {

    it('parseToken: 16384字以內回{ ok: true, token }, 非字串先轉字串; 超過者回{ ok: false, token: \'\' }', function() {
        let max = 'a'.repeat(16384)
        assert.deepEqual(parseToken('abc'), { ok: true, token: 'abc' })
        assert.deepEqual(parseToken(12), { ok: true, token: '12' })
        assert.deepEqual(parseToken(undefined), { ok: true, token: '' })
        assert.deepEqual(parseToken(max), { ok: true, token: max })
        assert.deepEqual(parseToken(`${max}a`), { ok: false, token: '' })
    })

    it('parseUserId: 未給者為空身分, 字串原樣, 其他型別回{ ok: false, userId: \'\' }', function() {
        assert.deepEqual(parseUserId(undefined), { ok: true, userId: '' })
        assert.deepEqual(parseUserId(null), { ok: true, userId: '' })
        assert.deepEqual(parseUserId(''), { ok: true, userId: '' })
        assert.deepEqual(parseUserId('u1'), { ok: true, userId: 'u1' })
        for (let v of [0, 7, false, true, {}, [], ['u1']]) {
            assert.deepEqual(parseUserId(v), { ok: false, userId: '' })
        }
    })

    it('genOwnMask: token為空字串時mask與err皆為共用者; 有token時另遮該token', function() {
        let diag = getDiag({}, { secrets: getDiagSecrets({ values: ['shared-secret-1'] }) })
        let own = genOwnMask(diag, '')
        assert.deepEqual(own.mask('x shared-secret-1 y'), 'x *** y')
        assert.deepEqual(own.err(new Error('x shared-secret-1 y')).message, 'x *** y')
        own = genOwnMask(diag, 'own-token-22')
        assert.deepEqual(own.mask('shared-secret-1 own-token-22 y'), '*** *** y')
        assert.deepEqual(own.err(new Error('shared-secret-1 own-token-22 y')).message, '*** *** y')
    })

})
