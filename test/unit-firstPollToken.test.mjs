import assert from 'assert'
import fs from 'fs'
import genPm from 'wsemi/src/genPm.mjs'
import { drain } from './tools/tracer.mjs'
import { genScenario } from './tools/firstPollScenario.mjs'


//前端建構時token尚未就緒(首輪輪詢帶空字串, 其後帶token)之端到端行為(w-serv-broadcast 1.1.84起首輪於建構子回傳後立即發出, 前端建構時token須已可取得, 見WServWebdataClient之opt.getToken):
//  前端為真正之WServWebdataClient, 後端為真正之WServWebdataServer(含輪詢之身分關卡genPollingGate), 以記憶體假通訊層相連(不開埠)
//  本檔釘住現行行為(含「首輪匿名放行並綁定clientId, 其後帶token者被拒至在線逾時」之已知後果), 不表達此後果為理想行為; 規則與已知限制見sgud之規則帳本R22、L25
//  同步一律以事件: 「token尚未就緒」定義為第1輪輪詢結果之前(見./tools/firstPollScenario.mjs), 與首輪發出之時點無關, 故同一情境於w-serv-broadcast 1.1.83(首輪約2秒時)與1.1.84(首輪立即)得同一序列
//  規格依據(各案註解標明): genPollingGate之JSDoc〈關卡依序①②③〉與〈綁定之生命週期〉(首次放行時綁定; 被拒絕之輪詢不建立、不刷新綁定; 逾時離線時解除); WServWebdataClient opt.getToken之JSDoc(輪詢每輪呼叫getToken、首輪須帶可用token)
//  真實時間: 在線逾時為w-serv-broadcast固定之10秒(時間即規格, 等clientLeave事件而非等N毫秒); 輪詢間隔2秒(timePolling不由本套件轉傳); 防懸置上限msCap只防懸置
describe('unit-firstPollToken', function() {

    //fdTmp, 本測試暫存檔之專用資料夾, 測完即刪
    let fdTmp = './test/_tmp/unit-firstPollToken'

    //cleans, 測完須停止之前後端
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

    //lookups, 伺服端getUserIdByToken之幾種實作: ''對空token回何者, tokU1回u1
    let lookupAnon = (token) => (token === 'tokU1' ? 'u1' : '') //空token反查得空字串(匿名), 有效token得u1
    let lookupConst = () => '' //恆回空字串(token簽發方之作法: 不以token決定執行身分)
    let lookupFailClosed = (token) => { //空token reject(fail-closed之作法), 有效token得u1
        if (token === 'tokU1') {
            return 'u1'
        }
        return Promise.reject('errEmptyToken')
    }

    let msgDenied = '[sys:polling] permission denied'
    let errDenied = { msg: '[sys:polling] error', err: msgDenied } //前端見到之輪詢失敗(固定訊息, 不含拒絕原因)

    describe('token尚未就緒(首輪帶空字串, 其後帶token)', function() {

        //依據: genPollingGate〈關卡②③〉與〈綁定之生命週期〉: 空身分於公開時放行並綁定clientId→'', 其後以u1輪詢同一clientId即拒(clientId belongs to another userId), 被拒絕者不刷新綁定, 須待在線逾時(10秒, 期間無被放行之輪詢)發出clientLeave解除
        //後果(使用端可觀察): 首輪成功(openOnce、取函數清單與時間戳皆照常, 資料通道各請求帶token而以u1執行), 其後輪詢被拒至逾時, 前端每輪發出一則輪詢失敗之error, 期間後端廣播(同步表之時間戳推播)遺失(傳遞為至多一次, 逾時離線時佇列隨之丟棄), 恢復後前端不補同步, 須待下一次變更
        it('公開輪詢且空token反查得匿名: 首輪匿名放行並綁定, 其後帶token之輪詢被拒至在線逾時, 期間之廣播遺失且恢復後不補', async function() {
            this.timeout(60000)
            let s = genScenario({ fp: `${fdTmp}/a.json`, lookup: lookupAnon, tokenFirst: '', tokenLater: 'tokU1' }, cleans)

            //首輪: 帶空字串, 匿名放行(openOnce、綁定、同步第1批資料)
            await s.tr.wait({ type: 'result', n: 1, ok: true })
            assert.strict.equal(s.calls[0], '', '首輪輪詢帶空字串token')
            await s.tr.wait({ type: 'recv' }) //openOnce後取函數清單(帶token)、取時間戳、同步取資料
            assert.strict.deepEqual(s.recv, [{ tableName: 'tabA', v: 0 }], '首輪放行後資料通道照常同步')
            assert.strict.deepEqual(s.cliErrors, [])
            assert.strict.deepEqual(s.srvErrors, [])

            //第2輪起帶token(u1): 與匿名綁定不同身分, 被拒絕
            let r2 = await s.tr.wait({ type: 'result', n: 2 })
            assert.strict.equal(r2.ok, false, '帶token之輪詢被拒絕')
            await s.tr.wait({ type: 'cliError' })
            assert.strict.deepEqual(s.cliErrors[0], errDenied, '前端見固定訊息')
            assert.strict.deepEqual(s.srvErrors[0], { msg: msgDenied, err: 'clientId belongs to another userId' }, '伺服端error事件含原因')
            assert.strict.deepEqual(s.leaves, [], '尚未逾時')

            //逾時窗內後端資料變更並推播(時間戳廣播入該clientId之佇列, 被拒絕之輪詢取不走)
            s.ver.n = 1
            s.tabA.emit('change')

            //在線逾時: 被拒絕之輪詢不刷新在線身分, 自首輪放行起滿10秒發出clientLeave, 綁定隨之解除, 佇列(含上述廣播)丟棄
            let tLeave = await s.tr.wait({ type: 'leave' })
            assert.strict.equal(s.leaves.length, 1)
            assert.strict.equal(tLeave.id, s.leaves[0])

            //恢復: 其後第一個被放行之輪詢(u1重新綁定), 前端轉為連線(open再發一次)
            await s.tr.wait((e) => e.type === 'result' && e.ok === true && e.n > 1)
            await s.tr.wait({ type: 'open' }, 2)
            let nRej = s.rounds.filter((r) => r.n > 1 && r.ok === false).length
            assert.strict.ok(nRej >= 1, `逾時前被拒絕之輪詢數: ${nRej}`)
            let ms = s.rounds.find((r) => r.n > 1 && r.ok === true).at - s.rounds.find((r) => r.n === 1).at
            assert.strict.ok(ms >= 9000, `自首輪放行至恢復之時間(毫秒)須不短於在線逾時(固定10秒): ${ms}`)
            assert.strict.equal(s.cliErrors.length, nRej, '每個被拒絕之輪詢發出一則error')
            for (let e of s.cliErrors) {
                assert.strict.deepEqual(e, errDenied)
            }
            assert.strict.equal(s.srvErrors.every((e) => e.msg === msgDenied && e.err === 'clientId belongs to another userId'), true)

            //窗內之廣播遺失: 恢復後前端未收到版本1之資料(不補同步)
            await drain()
            assert.strict.deepEqual(s.recv, [{ tableName: 'tabA', v: 0 }], '窗內之推播遺失, 恢復後不補')

            //其後之變更照常送達(綁定已為u1)
            s.ver.n = 2
            s.tabA.emit('change')
            await s.tr.wait({ type: 'recv', v: 2 })
            assert.strict.deepEqual(s.recv, [{ tableName: 'tabA', v: 0 }, { tableName: 'tabA', v: 2 }])
        })

        //依據: 同上, 但伺服端反查對任何token恆回空字串(token簽發方之作法), 身分恆為匿名, 首輪與其後之綁定一致, 不產生落差
        it('公開輪詢且反查恆回空字串: 首輪與其後之身分一致, 無拒絕', async function() {
            this.timeout(60000)
            let s = genScenario({ fp: `${fdTmp}/b.json`, lookup: lookupConst, tokenFirst: '', tokenLater: 'tokU1' }, cleans)
            await s.tr.wait({ type: 'result', n: 2 })
            assert.strict.deepEqual(s.rounds.slice(0, 2).map((r) => r.ok), [true, true])
            assert.strict.deepEqual(s.calls.slice(0, 2), ['', 'tokU1'], '首輪帶空字串, 第2輪帶token, 反查皆得匿名')
            assert.strict.deepEqual(s.cliErrors, [])
            assert.strict.deepEqual(s.srvErrors, [])
            assert.strict.deepEqual(s.leaves, [])
        })

        //依據: genPollingGate〈關卡①〉帶token鍵者每輪反查1次, 拋錯或reject一律拒絕(含公開者); 被拒絕之輪詢不建立綁定, 故其後帶token之輪詢即放行
        it('空token反查reject(公開或嚴格皆然): 首輪被拒一次(不綁定), 下一輪(帶token)即放行', async function() {
            this.timeout(60000)
            for (let [tag, sysFuncsPublic] of [['c', null], ['e', ['[sys:getFuncList]']]]) {
                let s = genScenario({ fp: `${fdTmp}/${tag}.json`, lookup: lookupFailClosed, tokenFirst: '', tokenLater: 'tokU1', sysFuncsPublic }, cleans)
                await s.tr.wait({ type: 'result', n: 2 })
                assert.strict.deepEqual(s.rounds.slice(0, 2).map((r) => r.ok), [false, true], tag)
                await s.tr.wait({ type: 'recv' }) //第2輪放行後openOnce, 取函數清單與時間戳, 同步取資料
                assert.strict.deepEqual(s.recv, [{ tableName: 'tabA', v: 0 }], tag)
                assert.strict.deepEqual(s.cliErrors, [errDenied], `${tag}: 前端只見首輪一則輪詢失敗`)
                assert.strict.deepEqual(s.srvErrors, [{ msg: '[sys:polling] verifyPolling error', err: 'errEmptyToken' }], `${tag}: 伺服端error事件含拒絕值`)
                assert.strict.deepEqual(s.leaves, [], `${tag}: 未綁定故無離線事件`)
                assert.strict.deepEqual(s.calls.slice(0, 2), ['', 'tokU1'], tag)
            }
        })

        //依據: genPollingGate〈關卡②〉空身分須[sys:polling]列於sysFuncsPublic方放行(嚴格設定下首輪被拒, 不綁定), 其後帶token之輪詢放行
        it('嚴格設定且空token反查得空字串: 首輪被拒一次(不綁定), 下一輪(帶token)即放行', async function() {
            this.timeout(60000)
            let s = genScenario({ fp: `${fdTmp}/d.json`, lookup: lookupAnon, tokenFirst: '', tokenLater: 'tokU1', sysFuncsPublic: ['[sys:getFuncList]'] }, cleans)
            await s.tr.wait({ type: 'result', n: 2 })
            assert.strict.deepEqual(s.rounds.slice(0, 2).map((r) => r.ok), [false, true])
            await s.tr.wait({ type: 'recv' })
            assert.strict.deepEqual(s.recv, [{ tableName: 'tabA', v: 0 }])
            assert.strict.deepEqual(s.cliErrors, [errDenied])
            assert.strict.deepEqual(s.srvErrors, [{ msg: msgDenied, err: 'empty userId' }])
            assert.strict.deepEqual(s.leaves, [])
        })

    })

    describe('getToken回傳於token備妥時才resolve之Promise', function() {

        //依據: WServWebdataClient opt.getToken(sync或async皆可, 回傳值原樣交給w-serv-broadcast前端); w-serv-broadcast之前端前一輪未結束時略過其後之輪詢(onTrace之tick帶skipped)
        //後果(使用端可觀察): 建構時token未備妥者可先建立前端, 首輪等候getToken結算後帶token發出, 嚴格與公開設定皆無拒絕
        it('首輪等候token, 期間不發出任何輪詢, resolve後首輪即帶token放行', async function() {
            this.timeout(60000)
            for (let [tag, sysFuncsPublic] of [['g1', null], ['g2', ['[sys:getFuncList]']]]) {
                let pmToken = genPm()
                let s = genScenario({ fp: `${fdTmp}/${tag}.json`, lookup: lookupAnon, tokenFirst: pmToken, tokenLater: 'tokU1', sysFuncsPublic }, cleans)

                //首輪等待中, 週期之輪詢因前一輪未結束而略過, 後端未收到任何輪詢
                await s.tr.wait({ type: 'tick', skipped: true })
                assert.strict.deepEqual(s.calls, [], `${tag}: token未備妥時不發出輪詢`)
                assert.strict.deepEqual(s.rounds, [], tag)

                pmToken.resolve('tokU1')
                await s.tr.wait({ type: 'recv' })
                assert.strict.equal(s.rounds[0].ok, true, tag)
                assert.strict.equal(s.calls[0], 'tokU1', `${tag}: 首輪即帶token`)
                assert.strict.equal(s.calls.every((t) => t === 'tokU1'), true, tag)
                assert.strict.deepEqual(s.recv, [{ tableName: 'tabA', v: 0 }], tag)
                assert.strict.deepEqual(s.cliErrors, [], tag)
                assert.strict.deepEqual(s.srvErrors, [], tag)
            }
        })

    })

    describe('token於建構時已就緒(首輪即帶token)', function() {

        //依據: WServWebdataClient opt.getToken之JSDoc: 首輪輪詢亦呼叫getToken; 首輪帶可反查出身分之token時, 公開與嚴格設定皆放行、無任何error
        it('公開與嚴格設定皆首輪放行, 無error、無拒絕', async function() {
            this.timeout(60000)
            for (let [tag, sysFuncsPublic] of [['f1', null], ['f2', ['[sys:getFuncList]']]]) {
                let s = genScenario({ fp: `${fdTmp}/${tag}.json`, lookup: lookupAnon, tokenFirst: 'tokU1', tokenLater: 'tokU1', sysFuncsPublic }, cleans)
                await s.tr.wait({ type: 'recv' })
                assert.strict.equal(s.rounds[0].ok, true, tag)
                assert.strict.equal(s.calls[0], 'tokU1', `${tag}: 首輪輪詢即帶token`)
                assert.strict.equal(s.calls.every((t) => t === 'tokU1'), true, tag)
                assert.strict.deepEqual(s.recv, [{ tableName: 'tabA', v: 0 }], tag)
                assert.strict.deepEqual(s.cliErrors, [], tag)
                assert.strict.deepEqual(s.srvErrors, [], tag)
            }
        })

    })

})
