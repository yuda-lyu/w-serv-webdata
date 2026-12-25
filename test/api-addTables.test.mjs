import assert from 'assert/strict'
import fs from 'fs'
import net from 'net'
import Hapi from '@hapi/hapi'
import evem from 'wsemi/src/evem.mjs'
import WConverhpServer from 'w-conver-hapi/src/WConverhpServer.mjs'
import WConverhpClient from 'w-conver-hapi/src/WConverhpClient.mjs'
import WServWebdataServer from '../src/WServWebdataServer.mjs'
import WServWebdataClient from '../src/WServWebdataClient.mjs'
import { genRun, drain } from './tools/clientHarness.mjs'


//以真WConverhpServer與WConverhpClient經HTTP驗證: 執行中加入資料表後已連線之前端得以使用並同步, 以及廣播遺失(伺服端重建、回覆於途中遺失)或前端自身之請求未得到回覆後, 不待其後之寫入即補取
//  規格: 兩端JSDoc〈addTables〉〈重取〉, 規則帳本R31、R32、R33
//  伺服器一律只綁127.0.0.1, 首次以埠0取空埠, 重建者沿用同一埠; 等待以前端之事件(log.tr.until), 不以固定毫秒
describe('api-addTables', function() {

    //fdTmp, 本測試暫存檔之專用資料夾, 測完即刪
    let fdTmp = './test/_tmp/api-addTables'
    let nFile = 0

    before(function() {
        fs.mkdirSync(fdTmp, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    //ends, 各案結束時依序停止者(前端、轉送器、伺服端)
    let ends = []
    afterEach(async function() {
        for (let f of ends.splice(0)) {
            await f()
        }
    })

    let cleans = []
    let run = genRun(WServWebdataClient, cleans)

    //genTable, 記憶體資料表: save寫入一筆後發出change
    let genTable = (rows) => {
        let ev = evem()
        rows = [...rows]
        ev.select = async () => [...rows]
        ev.save = async (row) => {
            rows.push(row)
            ev.emit('change')
            return row
        }
        return ev
    }

    //startServer, 啟動伺服端, 回傳{ srv, port, stop }
    let startServer = async ({ port = 0, kpOrm, tables, sync, fp }) => {
        let hapi = Hapi.server({ host: '127.0.0.1', port })
        let ws = new WConverhpServer({ serverHapi: hapi, verifyConn: () => true, pathUploadTemp: `${fdTmp}/uploadTemp`, funLog: () => {} })
        let srv = new WServWebdataServer(ws, {
            fpTableTags: fp,
            getUserIdByToken: (token) => token,
            useDbOrm: true,
            kpOrm,
            operOrm: (userId, tableName, methodName, input) => kpOrm[tableName][methodName](input),
            tableNamesExec: tables,
            tableNamesSync: sync,
            methodsExec: ['select', 'save'],
            authorizeExec: ({ userId }) => userId === 'u1',
            funLog: () => {},
        })
        assert.equal(await ws.ready, true)
        await hapi.start()
        let isStopped = false
        let stop = async () => {
            if (isStopped) {
                return
            }
            isStopped = true
            srv.clearBroadcast()
            srv.clearSync()
            await hapi.stop({ timeout: 200 })
        }
        return { srv, port: hapi.info.port, stop }
    }

    //startClient, 建立前端並等其完成首次同步
    let startClient = async (port, clientId, opt = {}, optRun = {}) => {
        let cl = new WConverhpClient({ url: `http://127.0.0.1:${port}`, apiName: 'api', ...opt })
        cl.clientId = clientId
        let log = run(cl, { getToken: () => 'u1', ...optRun })
        ends.unshift(cleans.pop())
        log.added = []
        log.cl.on('addServerMethods', (msg) => log.added.push(msg))
        await log.tr.until(() => idsOf(log, 'tabA') !== null)
        return log
    }

    //idsOf, 前端目前所得某表之各列id, 尚未取得者為null
    let idsOf = (log, tableName) => {
        let r = log.recv.filter((v) => v.tableName === tableName).at(-1)
        return r ? r.data.map((v) => v.id) : null
    }
    let isIds = (log, tableName, ids) => {
        return JSON.stringify(idsOf(log, tableName)) === JSON.stringify(ids)
    }

    //startRelay, TCP轉送器: 伺服端之回應到達時, isCut(func)為true者即切斷兩端(伺服端已處理完該次請求, 回應不送達前端); func為該連線最近一次請求之函數名, 取自請求之內容
    let startRelay = async (portServer, isCut) => {
        let socks = new Set()
        let relay = net.createServer((a) => {
            let b = net.connect(portServer, '127.0.0.1')
            let func = ''
            let end = () => {
                a.destroy()
                b.destroy()
            }
            for (let s of [a, b]) {
                socks.add(s)
                s.on('error', end)
                s.on('close', () => {
                    socks.delete(s)
                    end()
                })
            }
            a.on('data', (d) => {
                let m = d.toString('latin1').match(/"(\[sys:\w+\]|\w+\.(?:select|save))"/)
                if (m) {
                    func = m[1]
                }
                b.write(d)
            })
            b.on('data', (d) => {
                if (isCut(func)) {
                    end()
                    return
                }
                a.write(d)
            })
        })
        await new Promise((resolve, reject) => {
            relay.once('error', reject)
            relay.listen(0, '127.0.0.1', resolve)
        })
        let stop = async () => {
            socks.forEach((s) => s.destroy())
            await new Promise((resolve) => relay.close(resolve))
        }
        return { port: relay.address().port, stop }
    }

    it('兩個已連線之前端: 加入資料表後不重新載入即可寫入, 另一前端收到新資料; 加入失敗者前端不受影響', async function() {
        let kpOrm = { tabA: genTable([{ id: 'a-1' }]), tabB: genTable([{ id: 'b-1' }]) }
        let host = await startServer({ kpOrm, tables: ['tabA'], sync: ['tabA'], fp: `${fdTmp}/t${nFile++}.json` })
        ends.push(host.stop)
        let c1 = await startClient(host.port, 'cid-1')
        let c2 = await startClient(host.port, 'cid-2')
        assert.deepEqual([c1.fapi.tabB, c2.fapi.tabB], [undefined, undefined]) //前提

        assert.throws(() => host.srv.addTables({ tableNamesExec: ['tabB', 'tabX'], tableNamesSync: ['tabB', 'tabX'] }), { message: 'invalid opt.kpOrm[tabX]: must be an EventEmitter' })
        assert.deepEqual(host.srv.getMessages(), { 'cid-1': [], 'cid-2': [] }) //未廣播

        host.srv.addTables({ tableNamesExec: ['tabB'], tableNamesSync: ['tabB'] })
        for (let c of [c1, c2]) {
            await c.tr.until(() => isIds(c, 'tabB', ['b-1']))
        }
        assert.deepEqual(await c1.fapi.tabB.save({ id: 'b-2' }), { id: 'b-2' })
        for (let c of [c1, c2]) {
            await c.tr.until(() => isIds(c, 'tabB', ['b-1', 'b-2']))
            assert.deepEqual(c.added, [{ names: ['tabB.select', 'tabB.save'] }])
            assert.deepEqual([c.hooks.getServerMethods, c.rawErrors, idsOf(c, 'tabA')], [1, [], ['a-1']])
        }
    })

    it('伺服端停止期間tabA有變更並加入tabC, 於同一埠重建後不做任何寫入: 兩個前端皆自行取得tabA與tabC之新資料', async function() {
        let kpOrm = { tabA: genTable([{ id: 'a-1' }]), tabC: genTable([{ id: 'c-1' }]) }
        let fp = `${fdTmp}/t${nFile++}.json`
        let host = await startServer({ kpOrm, tables: ['tabA'], sync: ['tabA'], fp })
        ends.push(() => host.stop())
        let { port } = host
        let c1 = await startClient(port, 'cid-1', { retryMain: 0 }) //期間各輪失敗
        let c2 = await startClient(port, 'cid-2') //通訊物件自行重試
        await host.stop()
        await c1.tr.until(() => c1.errors.length > 0) //前提: 停止期間確有輪詢失敗
        await kpOrm.tabA.save({ id: 'a-2' })
        host = await startServer({ port, kpOrm, tables: ['tabA', 'tabC'], sync: ['tabA', 'tabC'], fp })
        for (let c of [c1, c2]) {
            await c.tr.until(() => isIds(c, 'tabA', ['a-1', 'a-2']) && isIds(c, 'tabC', ['c-1']))
            assert.deepEqual([c.added, c.hooks.getServerMethods], [[{ names: ['tabC.select', 'tabC.save'] }], 1])
        }
    })

    it('廣播之回覆於途中遺失(資料變更、加入資料表各一次): 不待其後之寫入, 前端自行取得新資料與新表', async function() {
        let kpOrm = { tabA: genTable([{ id: 'a-1' }]), tabC: genTable([{ id: 'c-1' }]) }
        let host = await startServer({ kpOrm, tables: ['tabA'], sync: ['tabA'], fp: `${fdTmp}/t${nFile++}.json` })
        let left = 0 //尚待切斷之回應數
        let cuts = 0
        let relay = await startRelay(host.port, () => {
            if (left === 0 || host.srv.getMessages()['cid-1'].length > 0) {
                return false //廣播尚在佇列中, 尚未取出
            }
            left--
            cuts++
            return true
        })
        ends.push(relay.stop, host.stop)
        let c = await startClient(relay.port, 'cid-1')
        let missed = 0
        let broadcasts = []
        c.cl.on('missed', () => missed++)
        c.cl.on('broadcast', (data) => broadcasts.push(data.mode))

        //arm, 於廣播放入佇列之同一刻呼叫, 其後取出該廣播之回應即切斷
        let arm = () => {
            assert.equal(host.srv.getMessages()['cid-1'].length, 1)
            left = 1
        }

        host.srv.once('changeTableTags', arm) //晚於本套件之監聽, 故廣播已放入佇列
        await kpOrm.tabA.save({ id: 'a-2' })
        await c.tr.until(() => isIds(c, 'tabA', ['a-1', 'a-2']))
        assert.deepEqual([cuts, missed, broadcasts], [1, 1, []]) //資料係由missed之重取得到, 而非廣播

        host.srv.addTables({ tableNamesExec: ['tabC'], tableNamesSync: ['tabC'] })
        arm()
        await c.tr.until(() => isIds(c, 'tabC', ['c-1']))
        await drain()
        assert.deepEqual([cuts, missed, broadcasts], [2, 2, []])
        assert.deepEqual([c.added, c.hooks.getServerMethods], [[{ names: ['tabC.select', 'tabC.save'] }], 1])
    })

    //只有前端自身之某一請求未得到回覆, 輪詢則一直成功(故不再發出open), 其後不做任何寫入(故不再有廣播): 由輪詢成功恢復
    //  首次取得(isFirst)者為連線後第一次取函數清單, 其餘為執行中加入tabC後之重取; func為null者改以getToken對該請求拋錯, 不經傳輸
    let LIST = '[sys:getFuncList]'
    let kinds = [
        ['首次取函數清單', LIST, true],
        ['重取函數清單', LIST, false],
        ['重取時間戳', '[sys:getTableTags]', false],
        ['新表之同步取資料', 'tabC.select', false],
        ['重取函數清單時getToken拋錯', null, false],
    ]
    for (let retryMain of [0, 3]) {
        it(`輪詢一直成功而函數清單、時間戳、同步取資料、getToken各一未得到回覆(通訊層重試${retryMain}次皆同), 其後不做任何寫入: 前端自行取得資料, getServerMethods恰一次, 恢復後不再多取`, async function() {
            //recover, 一種情境, 各有自己之伺服端、轉送器與前端, 故並行
            let recover = async ([name, func, isFirst]) => {
                let kpOrm = { tabA: genTable([{ id: 'a-1' }]), tabC: genTable([{ id: 'c-1' }]) }
                let tables = isFirst ? ['tabA', 'tabC'] : ['tabA']
                let host = await startServer({ kpOrm, tables, sync: tables, fp: `${fdTmp}/t${nFile++}.json` })
                let calls = [] //伺服端收到之請求, 不含輪詢
                host.srv.on('execute', (f) => {
                    if (f !== '[sys:polling]') {
                        calls.push(f)
                    }
                })
                let left = isFirst ? retryMain + 1 : 0 //尚待切斷之回應數
                let cuts = 0
                let relay = await startRelay(host.port, (f) => {
                    if (f !== func || left === 0) {
                        return false
                    }
                    left--
                    cuts++
                    return true
                })
                ends.push(relay.stop, host.stop)

                //isDown, 前端下一次為自身請求取得token時拋錯; 輪詢之getToken緊接於tick事件之後, 不在此列
                let isDown = false
                let log = null
                let getToken = () => {
                    if (isDown && log.tr.events.at(-1).type !== 'tick') {
                        isDown = false
                        throw new Error('no token')
                    }
                    return 'u1'
                }
                log = await startClient(relay.port, 'cid-1', { retryMain }, { getToken })
                if (!isFirst) {
                    assert.deepEqual(log.errors, [], name) //前提
                    left = func === null ? 0 : retryMain + 1
                    isDown = func === null
                    host.srv.addTables({ tableNamesExec: ['tabC'], tableNamesSync: ['tabC'] })
                }
                await log.tr.until(() => isIds(log, 'tabA', ['a-1']) && isIds(log, 'tabC', ['c-1']))
                assert.deepEqual([cuts, left, isDown], [func === null ? 0 : retryMain + 1, 0, false], name) //前提: 該請求之各次嘗試皆未得到回應
                assert.equal(log.errors.length > 0, true, name)
                assert.deepEqual([log.tr.count({ type: 'result', ok: false }), log.tr.count({ type: 'emit', name: 'open' })], [0, 1], name) //輪詢一直成功, 恢復不靠open

                //恢復後不再多取
                let n = calls.length
                await log.tr.wait({ type: 'result', ok: true }, 2, log.tr.mark())
                await drain()
                assert.deepEqual(calls.slice(n), [], name)
                assert.deepEqual([log.hooks.getServerMethods, log.added], [1, isFirst ? [] : [{ names: ['tabC.select', 'tabC.save'] }]], name)
            }
            await Promise.all(kinds.map(recover))
        })
    }

})
