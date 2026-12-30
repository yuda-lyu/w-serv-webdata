import assert from 'assert/strict'
import cvToken from '../src/cvToken.mjs'
import genPollToken from '../src/genPollToken.mjs'
import { drain } from './tools/tracer.mjs'
import { genDefer, tokenKinds } from './tools/tokenKinds.mjs'


//前端取得token之兩個內部函數: cvToken(getToken所得之值轉為送出之token)與genPollToken(供輪詢取得token, 對同一個尚未完成之Promise只等候一次)
//  規格: 規則帳本R59〈前端之token〉; 前端元件之行為見unit-clientToken
describe('unit-pollToken', function() {

    describe('cvToken', function() {

        it('字串原樣, 有限數字轉為文字, 其餘為空字串', function() {
            for (let { name, value, token } of tokenKinds()) {
                assert.equal(cvToken(value), token, name)
            }
            assert.equal(cvToken(-0), '0') //同經JSON傳輸後之值
        })

    })

    describe('genPollToken', function() {

        it('不是Promise者同步交還轉換後之值, 每次呼叫getToken一次, 拋錯原樣向上', function() {
            let n = 0
            let f = genPollToken(() => ++n, (v) => `<${v}>`)
            assert.deepEqual([f(), f(), n], ['<1>', '<2>', 2])
            let err = new Error('boom')
            let f2 = genPollToken(() => {
                throw err
            }, String)
            assert.throws(f2, (e) => e === err)
        })

        it('同一個尚未完成之Promise: 1,000輪只等候1次, 完成後以最後一輪交出', async function() {
            let d = genDefer()
            let f = genPollToken(() => d.pm, (v) => `<${v}>`)
            let settled = []
            for (let i = 0; i < 1000; i++) {
                f().then((v) => {
                    settled.push([i, v])
                })
            }
            await drain(3)
            assert.equal(d.n, 1)
            assert.deepEqual(settled, [])
            d.resolve('tok')
            await drain(3)
            assert.equal(d.n, 1)
            assert.deepEqual(settled, [[999, '<tok>']]) //先前各輪皆已逾時, 其結果無人使用
        })

        it('同一個已完成之Promise: 每輪照常取得', async function() {
            let d = genDefer()
            let f = genPollToken(() => d.pm, cvToken)
            d.resolve('tok')
            for (let i = 1; i <= 3; i++) {
                assert.equal(await f(), 'tok')
                assert.equal(d.n, i)
            }
        })

        it('尚未完成時換成另一個Promise: 等候新者, 舊者其後完成不影響新者', async function() {
            let a = genDefer()
            let b = genDefer()
            let now = a
            let f = genPollToken(() => now.pm, cvToken)
            let got = []
            f().then((v) => got.push(['a', v]))
            now = b
            f().then((v) => got.push(['b1', v]))
            await drain(3)
            assert.deepEqual([a.n, b.n], [1, 1])
            a.resolve('tokA')
            await drain(3)
            assert.deepEqual(got, [['a', 'tokA']])
            f().then((v) => got.push(['b2', v])) //舊者完成後, 新者仍視為等候中
            await drain(3)
            assert.equal(b.n, 1)
            b.resolve('tokB')
            await drain(3)
            assert.deepEqual(got, [['a', 'tokA'], ['b2', 'tokB']])
        })

        it('同一個尚未完成之Promise其後被拒絕: 最後一輪以原錯誤拒絕, 沒有未處理之拒絕; 再取得者照常等候', async function() {
            let un = []
            let onUn = (r) => {
                un.push(r)
            }
            process.on('unhandledRejection', onUn)
            try {
                let d = genDefer()
                let f = genPollToken(() => d.pm, cvToken)
                let got = []
                for (let i = 0; i < 3; i++) {
                    f().then(() => got.push([i, null]), (e) => got.push([i, e]))
                }
                let err = new Error('boom')
                d.reject(err)
                await drain(3)
                assert.equal(d.n, 1)
                assert.equal(got.length, 1)
                assert.equal(got[0][0], 2)
                assert.ok(got[0][1] === err)
                await assert.rejects(f, (e) => e === err)
                assert.equal(d.n, 2)
                await drain(3)
                assert.deepEqual(un, [])
            }
            finally {
                process.off('unhandledRejection', onUn)
            }
        })

    })

})
