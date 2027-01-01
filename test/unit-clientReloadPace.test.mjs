import assert from 'assert/strict'
import { mock } from 'node:test'
import evem from 'wsemi/src/evem.mjs'
import WServWebdataClient from '../src/WServWebdataClient.mjs'
import { advance } from './tools/serverHarness.mjs'
import './tools/monoFollowDate.mjs'


//前端因待重取而做之重取: 不重抓未失敗之表, 連續未完成者逐輪拉長間隔, 慢速連線下之總耗時
//  規格: WServWebdataClient之JSDoc〈重取〉, 規則帳本R33 ⑦⑧
//  以假時鐘推進(輪詢每2秒一輪, 首輪於建構後立即), 假伺服端依各請求之處置回覆; 逐請求由測試回覆而與時間無關之各案見unit-clientReload
describe('unit-clientReloadPace', function() {

    let LIST = '[sys:getFuncList]'
    let TAGS = '[sys:getTableTags]'
    let POLL = '[sys:polling]'

    let sleep = (ms) => {
        return new Promise((resolve) => {
            setTimeout(resolve, ms) //執行時取假時鐘之setTimeout
        })
    }

    //withClock, 於假時鐘內執行fn(start), 其間所建之前端於還原時鐘之前停止
    let withClock = async (fn) => {
        mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1000000 })
        let cls = []

        //start, 建立前端與假伺服端
        //  tags: 各同步表之時間戳, 可於案中改寫(w.tags); reply(func, n): 第n次該函數之請求之處置(可為Promise), ms為往返毫秒數(預設20), end為'ok'(預設)、'lost'(未得到回覆)或'refused'(伺服端回覆拒絕)
        //  w.polls為至今成功之輪詢次數, w.msgs為下一次輪詢之回覆, w.isDown為真者輪詢失敗
        let start = (tags, reply = () => null, opt = {}) => {
            let t0 = Date.now()
            let w = { tags: { ...tags }, polls: 0, msgs: [], isDown: false, sent: [], recv: [], errs: [] }
            let cl = evem()
            cl.execute = async (func) => {
                if (func === POLL) {
                    if (w.isDown) {
                        return Promise.reject('poll-down')
                    }
                    w.polls++
                    return w.msgs.splice(0)
                }
                w.sent.push({ func, poll: w.polls })
                let { ms = 20, end = 'ok' } = (await reply(func, w.at(func).length)) || {}
                await sleep(ms)
                if (end === 'lost') {
                    return Promise.reject('link-down')
                }
                if (end === 'refused') {
                    return { state: 'error', msg: 'permission denied' }
                }
                if (func === LIST) {
                    return { state: 'success', msg: Object.keys(w.tags).map((v) => `${v}.select`) }
                }
                if (func === TAGS) {
                    return { state: 'success', msg: { mode: 'syncKpTable', data: { ...w.tags } } }
                }
                return { state: 'success', msg: [func] }
            }

            //at, 某函數各次請求送出時, 至今成功之輪詢次數
            w.at = (func) => w.sent.filter((v) => v.func === func).map((v) => v.poll)

            //tagsOf, 某表各次收到資料之時間戳
            w.tagsOf = (tableName) => w.recv.filter((v) => v.tableName === tableName).map((v) => v.timeTag)

            //toPoll, 推進至第n次成功之輪詢後半秒, 其所引發之請求皆已送出
            w.toPoll = async (n) => {
                while (w.polls < n) {
                    await advance(mock, 100, 20)
                }
                await advance(mock, 500, 20)
            }

            //push, 於下一次輪詢送達一則廣播; pushTags者為改寫時間戳並廣播當下全部之時間戳(同伺服端)
            w.push = (data) => {
                w.msgs.push({ mode: 'broadcast', data })
            }
            w.pushTags = (tagsNew = {}) => {
                Object.assign(w.tags, tagsNew)
                w.push({ mode: 'syncKpTable', data: { ...w.tags } })
            }

            w.cl = new WServWebdataClient(cl, {
                getServerMethods: () => {},
                recvData: ({ tableName, timeTag }) => {
                    w.recv.push({ tableName, timeTag, ms: Date.now() - t0 })
                },
                ...opt,
            })
            w.cl.on('error', (err) => {
                w.errs.push(err)
            })
            cls.push(w.cl)
            return w
        }

        try {
            await fn(start)
        }
        finally {
            for (let cl of cls) {
                cl.clearBroadcast()
                cl.clearSync()
            }
            mock.timers.reset()
        }
    }

    //lostAt, 指定函數之指定各次請求未得到回覆, 其餘依rest之處置
    let lostAt = (func, ns, rest = {}) => {
        return (f, n) => {
            if (f === func && ns.includes(n)) {
                return { ...rest[f], end: 'lost' }
            }
            return rest[f]
        }
    }

    describe('不重抓未失敗之表', function() {

        it('一表持續未得到回覆而另一表在途: 在途者只送一次、只交付一次; 已被伺服端拒絕者亦只送一次且只發一則error; 只有略過者不列於該次回調之時間戳', async function() {
            await withClock(async (start) => {
                let olds = []
                let w = start({ tabA: 'a1', tabB: 'b1', tabC: 'c1', tabD: 'd1' }, (f) => {
                    return { 'tabA.select': { end: 'lost' }, 'tabB.select': { ms: 20000 }, 'tabD.select': { end: 'refused' } }[f]
                }, {
                    getBeforeUpdateTableTags: ({ newTableTags }) => {
                        olds.push(newTableTags)
                    },
                })
                await w.toPoll(30)
                assert.ok(w.at('tabA.select').length > 3) //前提: 其間確有數次重取
                assert.deepEqual([w.at('tabB.select'), w.tagsOf('tabB'), w.at('tabD.select')], [[1], ['b1'], [1]])
                assert.equal(w.errs.filter((v) => v.tableName === 'tabD').length, 1)
                assert.deepEqual(olds.slice(0, 2), [{ tabA: 'a1', tabB: 'b1', tabC: 'c1', tabD: 'd1' }, { tabA: 'a1', tabC: 'c1' }]) //tabC已取得, 不在略過之列
            })
        })

        it('多表在途而其一未得到回覆一次: 其餘不重送, 該表再送一次, 各表皆只交付一次', async function() {
            await withClock(async (start) => {
                let rest = { 'tabB.select': { ms: 5000 }, 'tabC.select': { ms: 9000 } }
                let w = start({ tabA: 'a1', tabB: 'b1', tabC: 'c1' }, lostAt('tabA.select', [1], rest))
                await w.toPoll(10)
                assert.deepEqual([w.at('tabA.select'), w.at('tabB.select'), w.at('tabC.select')], [[1, 2], [1], [1]])
                assert.deepEqual([w.tagsOf('tabA'), w.tagsOf('tabB'), w.tagsOf('tabC'), w.errs.length], [['a1'], ['b1'], ['c1'], 1])
            })
        })

        it('曾因在途而略過者, 其後未得到回覆即解除, 於下一次輪詢成功再取', async function() {
            await withClock(async (start) => {
                let w = start({ tabA: 'a1', tabB: 'b1', tabC: 'c1' }, (f, n) => {
                    return { 'tabA.select': { end: n === 1 ? 'lost' : 'ok' }, 'tabB.select': { ms: n === 1 ? 9000 : 20, end: n === 1 ? 'lost' : 'ok' }, 'tabC.select': { ms: 30000 } }[f]
                })
                await w.toPoll(20)
                assert.deepEqual([w.at('tabA.select'), w.at('tabB.select'), w.at('tabC.select')], [[1, 2], [1, 6], [1]]) //第6次輪詢於10秒
                assert.deepEqual([w.tagsOf('tabA'), w.tagsOf('tabB'), w.tagsOf('tabC')], [['a1'], ['b1'], ['c1']])
            })
        })

        //可能換了伺服端或權限, 故觸發當下已送出者全部重新取資料; 該次重取自身未得到回覆者, 其後再做時亦然
        let mark = { mode: 'mark', data: { mark: 'm1', missed: true } }
        let syncFuncs = { mode: 'broadcast', data: { mode: 'syncFuncs' } }
        for (let [name, msg] of [['missed', mark], ['syncFuncs', syncFuncs]]) {
            for (let lost of [null, LIST, TAGS]) {
                it(`${name}所起之重取${lost === null ? '' : `(其${lost}未得到回覆一次)`}: 在途與已被拒絕之表亦重送`, async function() {
                    await withClock(async (start) => {
                        let rest = { 'tabB.select': { ms: 60000 }, 'tabD.select': { end: 'refused' } }
                        let w = start({ tabA: 'a1', tabB: 'b1', tabD: 'd1' }, lostAt(lost, [2], rest))
                        await w.toPoll(2)
                        w.msgs.push(msg)
                        await w.toPoll(8)
                        let n = lost === null ? 3 : 4
                        assert.deepEqual([w.at('tabA.select'), w.at('tabB.select'), w.at('tabD.select')], [[1], [1, n], [1, n]])
                        assert.equal(w.at(LIST).length, lost === null ? 2 : 3)
                    })
                })
            }
        }

        //sentOf, tabA、tabB、tabD各次取資料送出時, 至今成功之輪詢次數
        let sentOf = (w) => ['tabA', 'tabB', 'tabD'].map((v) => w.at(`${v}.select`))

        for (let [name, first, at] of [['時間戳其後回覆', { ms: 5000 }, [1]], ['時間戳其後未得到回覆而再做', { ms: 5000, end: 'lost' }, [1, 4]], ['時間戳已未得到回覆, 而再做與廣播出自同一次輪詢', { end: 'lost' }, [1, 2]]]) {
            it(`首次取時間戳期間由廣播送出者(${name}): 觸發之後才送出, 在途與已被拒絕之表皆不重送`, async function() {
                await withClock(async (start) => {
                    let w = start({ tabA: 'a1', tabB: 'b1', tabD: 'd1' }, (f, n) => {
                        return { [TAGS]: n === 1 ? first : {}, 'tabB.select': { ms: 20000 }, 'tabD.select': { end: 'refused' } }[f]
                    })
                    await w.toPoll(1)
                    w.pushTags()
                    await w.toPoll(15)
                    assert.deepEqual(w.at(TAGS), at) //前提: 第2次輪詢於2秒, 第4次於6秒
                    assert.deepEqual(sentOf(w), [[2], [2], [2]])
                    assert.deepEqual([w.tagsOf('tabA'), w.tagsOf('tabB')], [['a1'], ['b1']])
                })
            })
        }

        for (let [name, nth] of [['首次連線', 1], ['missed', 2]]) {
            it(`${name}時取時間戳被伺服端拒絕, 其後一表未得到回覆一次: 只有該表再送, 在途與已被拒絕之表不重送`, async function() {
                await withClock(async (start) => {
                    let w = start({ tabA: 'a1', tabB: 'b1', tabD: 'd1' }, (f, n) => { //各表之第nth次為寫入後之首次取資料
                        return n === nth ? { [TAGS]: { end: 'refused' }, 'tabA.select': { end: 'lost' }, 'tabB.select': { ms: 20000 }, 'tabD.select': { end: 'refused' } }[f] : null
                    })
                    await w.toPoll(2)
                    if (nth === 2) {
                        w.msgs.push(mark)
                    }
                    await w.toPoll(5)
                    w.pushTags({ tabA: 'a2', tabB: 'b2', tabD: 'd2' })
                    await w.toPoll(20)
                    let olds = nth === 2 ? [1] : []
                    assert.deepEqual(w.at(TAGS), nth === 2 ? [1, 3, 7] : [1, 7]) //前提
                    assert.deepEqual(sentOf(w), [[...olds, 6, 7], [...olds, 6], [...olds, 6]])
                    assert.deepEqual(w.tagsOf('tabB'), nth === 2 ? ['b1', 'b2'] : ['b2'])
                })
            })
        }

        it('missed所起之重取其時間戳被伺服端拒絕: 觸發前已送出者留待其後之重取重送', async function() {
            await withClock(async (start) => {
                let w = start({ tabA: 'a1', tabB: 'b1', tabD: 'd1' }, (f, n) => {
                    return { [TAGS]: { end: n === 2 ? 'refused' : 'ok' }, 'tabA.select': n === 1 ? { ms: 9000, end: 'lost' } : {}, 'tabB.select': { ms: 60000 }, 'tabD.select': { end: 'refused' } }[f]
                })
                await w.toPoll(2)
                w.msgs.push(mark)
                await w.toPoll(10)
                assert.deepEqual(w.at(TAGS), [1, 3, 6]) //前提: tabA於9秒失敗, 第6次輪詢於10秒
                assert.deepEqual(sentOf(w), [[1, 6], [1, 6], [1, 6]])
            })
        })

        for (let busy of [LIST, TAGS]) {
            for (let isPush of [false, true]) {
                it(`重取之${busy}在途時收到missed${isPush ? ', 其後另有時間戳廣播' : ''}: 觸發前已送出者恰重送一次, 其後所做之重取不再送`, async function() {
                    await withClock(async (start) => {
                        let rest = { 'tabB.select': { ms: 60000 }, 'tabD.select': { end: 'refused' } }
                        let w = start({ tabA: 'a1', tabB: 'b1', tabD: 'd1' }, (f, n) => {
                            return f === busy && n === 2 ? { ms: 5000 } : f === 'tabA.select' && n === 1 ? { end: 'lost' } : rest[f]
                        })
                        await w.toPoll(2)
                        w.msgs.push(mark) //第3次輪詢於4秒送達, 在途者於7秒回覆
                        await w.toPoll(3)
                        if (isPush) {
                            w.pushTags()
                        }
                        await w.toPoll(10)
                        assert.deepEqual([w.at(LIST), w.at(TAGS)], [[1, 2, 4], busy === LIST ? [1, 4, 4] : [1, 2, 4]]) //前提: 結束後恰再做一次
                        assert.deepEqual(sentOf(w), [[1, 4], [1, 4], [1, 4]])
                    })
                })
            }
        }

        it('觸發時在途而於交付時間戳之前才被伺服端拒絕: 仍重送', async function() {
            await withClock(async (start) => {
                let w = start({ tabA: 'a1', tabD: 'd1' }, (f, n) => {
                    return { [LIST]: { ms: n === 2 ? 3000 : 20 }, 'tabD.select': { ms: n === 1 ? 5000 : 20, end: 'refused' } }[f]
                })
                await w.toPoll(2)
                w.msgs.push(mark) //第3次輪詢於4秒送達, tabD於5秒被拒絕, 函數清單於7秒回覆
                await w.toPoll(8)
                assert.deepEqual(w.at('tabD.select'), [1, 4])
            })
        })

        it('觸發後已重送者視同一般之取資料: 其後另一表未得到回覆而重取時, 在途與再被拒絕之表不重送', async function() {
            await withClock(async (start) => {
                let w = start({ tabA: 'a1', tabB: 'b1', tabD: 'd1' }, (f, n) => {
                    return { 'tabA.select': [{ ms: 60000 }, { ms: 3000, end: 'lost' }, {}][n - 1], 'tabB.select': { ms: 60000 }, 'tabD.select': { end: 'refused' } }[f]
                })
                await w.toPoll(2)
                w.msgs.push(mark) //第3次輪詢於4秒送達, tabA於7秒失敗, 第5次輪詢於8秒
                await w.toPoll(12)
                assert.deepEqual(sentOf(w), [[1, 3, 5], [1, 3], [1, 3]])
            })
        })

        //以下二者只因待重取而做, 不是可能換了伺服端或權限之觸發
        it('再次連線所起之重取: 在途與已被拒絕之表不重送', async function() {
            await withClock(async (start) => {
                let w = start({ tabA: 'a1', tabB: 'b1', tabD: 'd1' }, (f) => {
                    return { 'tabA.select': { end: 'lost' }, 'tabB.select': { ms: 60000 }, 'tabD.select': { end: 'refused' } }[f]
                })
                await w.toPoll(10)
                w.isDown = true
                await advance(mock, 2000, 20) //一輪輪詢失敗
                w.isDown = false
                await w.toPoll(13)
                assert.deepEqual(sentOf(w), [[1, 2, 3, 5, 9, 11, 12, 13], [1], [1]]) //原待第17次輪詢, 因再次連線而於第11次再做
            })
        })

        it('重取在途時另一表未得到回覆而後收到一般廣播, 結束後再做一次: 在途與已被拒絕之表不重送', async function() {
            await withClock(async (start) => {
                let w = start({ tabA: 'a1', tabB: 'b1', tabC: 'c1', tabD: 'd1' }, (f, n) => {
                    let first = { 'tabA.select': { end: 'lost' }, 'tabC.select': { ms: 3000, end: 'lost' } }
                    return f === LIST && n === 2 ? { ms: 5000 } : { ...(n === 1 ? first : {}), 'tabB.select': { ms: 60000 }, 'tabD.select': { end: 'refused' } }[f]
                })
                await w.toPoll(2) //函數清單於2秒送出, 7秒回覆; tabC於3秒失敗
                w.push({ mode: 'other' })
                await w.toPoll(10)
                assert.deepEqual([w.at(LIST), w.at('tabC.select')], [[1, 2, 4], [1, 4]]) //前提: 廣播使其結束後恰再做一次
                assert.deepEqual(sentOf(w), [[1, 4], [1], [1]])
            })
        })

        it('時間戳已不同者照常取資料, 不論前一次在途或被拒絕', async function() {
            await withClock(async (start) => {
                let rest = { 'tabB.select': { ms: 30000 }, 'tabD.select': { end: 'refused' } }
                let w = start({ tabA: 'a1', tabB: 'b1', tabD: 'd1' }, lostAt('tabA.select', [1], rest))
                await w.toPoll(1)
                Object.assign(w.tags, { tabB: 'b2', tabD: 'd2' })
                await w.toPoll(3)
                assert.deepEqual([w.at('tabA.select'), w.at('tabB.select'), w.at('tabD.select')], [[1, 2], [1, 2], [1, 2]])
            })
        })

        it('在途期間時間戳曾退回已取得者(在途之結果不採用), 其後之重取仍取該表', async function() {
            await withClock(async (start) => {
                let slow = { ms: 30000 }
                let w = start({ tabA: 'a1', tabB: 'b1' }, (f, n) => {
                    return { 'tabA.select': n === 2 ? slow : {}, 'tabB.select': { end: n === 2 ? 'lost' : 'ok' } }[f]
                })
                await w.toPoll(2)
                w.pushTags({ tabA: 'a2' })
                await w.toPoll(4)
                w.pushTags({ tabA: 'a1', tabB: 'b2' })
                await w.toPoll(5)
                w.tags.tabA = 'a2'
                await w.toPoll(6)
                assert.deepEqual([w.at('tabA.select'), w.at('tabB.select')], [[1, 3, 6], [1, 5, 6]])
                assert.deepEqual(w.tagsOf('tabA'), ['a1', 'a2'])
            })
        })

        it('時間戳已換新者, 前一時間戳之請求其後才未得到回覆: 不因此重取', async function() {
            await withClock(async (start) => {
                let w = start({ tabA: 'a1' }, (f, n) => {
                    return f === 'tabA.select' ? { 2: { ms: 5000, end: 'lost' }, 3: { ms: 9000 } }[n] : null
                })
                await w.toPoll(2)
                w.pushTags({ tabA: 'a2' })
                await w.toPoll(3)
                w.pushTags({ tabA: 'a3' })
                await w.toPoll(12)
                assert.deepEqual([w.at('tabA.select'), w.at(LIST), w.tagsOf('tabA')], [[1, 3, 4], [1], ['a1', 'a3']])
            })
        })

        it('同一次輪詢送達兩則不同時間戳: 只取後者一次, 其在途時不重送', async function() {
            await withClock(async (start) => {
                let w = start({ tabA: 'a1', tabB: 'b1' }, (f, n) => {
                    return { 'tabA.select': { ms: n === 1 ? 20 : 30000 }, 'tabB.select': { end: n === 2 ? 'lost' : 'ok' } }[f]
                })
                await w.toPoll(2)
                w.pushTags({ tabA: 'a2' })
                w.pushTags({ tabA: 'a3', tabB: 'b2' })
                await w.toPoll(10)
                assert.deepEqual([w.at('tabA.select'), w.at('tabB.select')], [[1, 3], [1, 3, 4]]) //w-sync-webdata對同一時刻之同表請求只派發最新者
            })
        })

        //同一時間戳有兩個在途(第2、3次請求): 第2輪後之兩次輪詢各送達一則相同之時間戳廣播
        let twice = async (start, second, third, opt) => {
            let w = start({ tabA: 'a1' }, (f, n) => {
                return f === 'tabA.select' ? { 2: second, 3: third }[n] : null
            }, opt)
            await w.toPoll(2)
            w.pushTags({ tabA: 'a2' })
            await w.toPoll(3)
            w.pushTags()
            await w.toPoll(4)
            assert.deepEqual(w.at('tabA.select'), [1, 3, 4]) //前提
            await w.toPoll(12)
            return w
        }

        it('同一時間戳有兩個在途而先送出者未得到回覆: 以最後送出者為準, 不重取', async function() {
            await withClock(async (start) => {
                let w = await twice(start, { ms: 4000, end: 'lost' }, { ms: 9000 })
                assert.deepEqual([w.at('tabA.select'), w.at(LIST), w.tagsOf('tabA')], [[1, 3, 4], [1], ['a1', 'a2']])
            })
        })

        it('同一時間戳有兩個在途而先送出者已取得, 其後送出者才未得到回覆: 已取得而不重取', async function() {
            await withClock(async (start) => {
                let w = await twice(start, { ms: 3000 }, { ms: 5000, end: 'lost' })
                assert.deepEqual([w.at('tabA.select'), w.at(LIST), w.tagsOf('tabA')], [[1, 3, 4], [1], ['a1', 'a2']])
            })
        })

        it('同一時間戳有兩個在途時收到missed: 恰重送一次; 前二者其後未得到回覆不引起重取', async function() {
            await withClock(async (start) => {
                let w = start({ tabA: 'a1' }, (f, n) => {
                    return f === 'tabA.select' ? { 2: { ms: 9000, end: 'lost' }, 3: { ms: 9000, end: 'lost' }, 4: { ms: 12000 } }[n] : null
                })
                await w.toPoll(2)
                w.pushTags({ tabA: 'a2' })
                await w.toPoll(3)
                w.pushTags()
                await w.toPoll(4)
                w.msgs.push(mark)
                await w.toPoll(16)
                assert.deepEqual([w.at('tabA.select'), w.at(LIST), w.tagsOf('tabA')], [[1, 3, 4, 5], [1, 5], ['a1', 'a2']])
            })
        })

        it('同一時間戳有兩個在途而先送出者由使用端替換之select自行拒絕(伺服端已回覆成功), 其後送出者未得到回覆: 仍再取', async function() {
            await withClock(async (start) => {
                let n = 0
                let w = await twice(start, { ms: 3000 }, { ms: 5000, end: 'lost' }, {
                    getServerMethods: (fapi) => {
                        let select = fapi.tabA.select
                        fapi.tabA.select = async function(...args) {
                            let isMine = ++n === 2
                            let rs = await select.apply(this, args)
                            if (isMine) {
                                return Promise.reject('my-check')
                            }
                            return rs
                        }
                    },
                })
                assert.deepEqual([w.at('tabA.select'), w.tagsOf('tabA')], [[1, 3, 4, 7], ['a1', 'a2']]) //第4次輪詢於6秒, 第3次請求於11秒失敗, 第7次輪詢於12秒
            })
        })

        //replace, 使用端以wrap(原函數)替換tabA.select
        let replace = (wrap) => {
            return {
                getServerMethods: (fapi) => {
                    fapi.tabA.select = wrap(fapi.tabA.select)
                },
            }
        }
        let wraps = [
            ['以箭頭函數包裝而未得到回覆', (f) => (...args) => f(...args), 'tabA.select', false],
            ['以保留this之函數包裝而未得到回覆', (f) => function(...args) {
                return f.apply(this, args)
            }, 'tabA.select', true],
        ]
        for (let [name, wrap, func, isAuto] of wraps) {
            it(`使用端替換之select${name}: ${isAuto ? '自動再取' : '不自動再取, 其他表待重取時一併再取'}`, async function() {
                await withClock(async (start) => {
                    let w = start({ tabA: 'a1' }, lostAt(func, [1]), replace(wrap))
                    await w.toPoll(4)
                    assert.deepEqual(w.at('tabA.select'), isAuto ? [1, 2] : [1])
                })
                await withClock(async (start) => {
                    let w = start({ tabA: 'a1', tabB: 'b1' }, (f, n) => {
                        return n === 1 && f !== LIST && f !== TAGS ? { end: 'lost' } : null
                    }, replace(wrap))
                    await w.toPoll(4)
                    assert.deepEqual([w.at('tabA.select'), w.at('tabB.select')], [[1, 2], [1, 2]])
                })
            })
        }

        it('無權取得時間戳之前端, 其同步表未得到回覆一次: 重取函數清單與時間戳各一次而再得一則permission denied, 該表待下一次時間戳廣播才再取', async function() {
            await withClock(async (start) => {
                let w = start({ tabA: 'a1', tabB: 'b1' }, lostAt('tabA.select', [1], { [TAGS]: { end: 'refused' } }))
                await w.toPoll(2)
                w.pushTags()
                await w.toPoll(9)
                assert.deepEqual([w.at(LIST), w.at(TAGS), w.at('tabA.select'), w.at('tabB.select')], [[1, 4], [1, 4], [3], [3]])
                assert.deepEqual(w.errs.map((v) => (v.tableName ? `${v.tableName} ${v.err}` : v)), ['permission denied', 'tabA link-down', 'permission denied'])
                w.pushTags({ tabB: 'b2' })
                await w.toPoll(12)
                assert.deepEqual([w.at('tabA.select'), w.at('tabB.select'), w.tagsOf('tabA'), w.at(LIST)], [[3, 10], [3, 10], ['a1'], [1, 4]])
            })
        })

        it('使用端替換之select於伺服端回覆成功後自行拒絕: 不自動再取, 其他表待重取時一併再取', async function() {
            await withClock(async (start) => {
                for (let isOther of [false, true]) {
                    let n = 0
                    let wrap = (f) => async function(...args) {
                        n++
                        let isFirst = n === 1
                        let rs = await f.apply(this, args)
                        return isFirst ? Promise.reject('my-check') : rs
                    }
                    let w = start(isOther ? { tabA: 'a1', tabB: 'b1' } : { tabA: 'a1' }, lostAt('tabB.select', [1]), replace(wrap))
                    await w.toPoll(4)
                    assert.deepEqual([w.at('tabA.select'), w.at(LIST)], isOther ? [[1, 2], [1, 2]] : [[1], [1]])
                }
            })
        })

        for (let [name, first] of [['同步拋錯', () => {
            throw new Error('my-throw')
        }], ['回傳非Promise', () => 5]]) {
            it(`使用端替換之select第一次${name}: 不視為在途, 其他表待重取時一併再取`, async function() {
                await withClock(async (start) => {
                    let n = 0
                    let wrap = (f) => () => {
                        n++
                        return n === 1 ? first() : f()
                    }
                    let w = start({ tabA: 'a1', tabB: 'b1' }, lostAt('tabB.select', [1]), replace(wrap))
                    await w.toPoll(4)
                    assert.deepEqual([n, w.at('tabA.select'), w.tagsOf('tabA'), w.at('tabB.select')], [2, [2], ['a1'], [1, 2]])
                })
            })
        }

    })

    describe('連續未完成者逐輪拉長間隔', function() {

        for (let func of [LIST, TAGS, 'tabA.select']) {
            it(`${func}持續未得到回覆: 首次失敗後於下一次輪詢成功即再做, 其後依序隔1、2、4、8、16、32、32次`, async function() {
                await withClock(async (start) => {
                    let w = start({ tabA: 'a1' }, (f) => (f === func ? { end: 'lost' } : null))
                    await w.toPoll(100)
                    assert.deepEqual(w.at(func), [1, 2, 3, 5, 9, 17, 33, 65, 97])
                    assert.deepEqual(w.at(LIST), w.at(func)) //每輪重取各請求只送一次
                })
            })
        }

        it('歸零: 全部完成後再有未完成者, 重新自下一次輪詢成功起算; 於間隔內因廣播而完成者不再重取', async function() {
            await withClock(async (start) => {
                let w = start({ tabA: 'a1' }, (f, n) => (f === 'tabA.select' && n !== 6 && n !== 11 ? { end: 'lost' } : null))
                await w.toPoll(19)
                assert.deepEqual([w.at('tabA.select'), w.tagsOf('tabA')], [[1, 2, 3, 5, 9, 17], ['a1']]) //前提: 第6次已取得
                w.pushTags({ tabA: 'a2' })
                await w.toPoll(26)
                assert.deepEqual(w.at('tabA.select').slice(6), [20, 21, 22, 24])
                w.pushTags({ tabA: 'a3' }) //下一次再做為第28次輪詢
                await w.toPoll(32)
                assert.deepEqual([w.at('tabA.select').slice(10), w.at(LIST).slice(6), w.tagsOf('tabA')], [[27], [21, 22, 24], ['a1', 'a3']])
            })
        })

        for (let [name, end] of [['取得', 'ok'], ['被伺服端拒絕', 'refused']]) {
            it(`${LIST}曾未得到回覆而其後${name}: 不再列為未完成, 另一表於間隔內因廣播而完成者不再重取`, async function() {
                await withClock(async (start) => {
                    let w = start({ tabA: 'a1' }, (f, n) => {
                        return { [LIST]: { end: n === 1 ? 'ok' : n === 2 ? 'lost' : end }, 'tabA.select': { end: n >= 2 && n <= 5 ? 'lost' : 'ok' } }[f]
                    })
                    await w.toPoll(2)
                    w.msgs.push({ mode: 'mark', data: { mark: 'm1', missed: true } })
                    await w.toPoll(5)
                    assert.deepEqual(w.at(LIST), [1, 3, 4]) //前提
                    w.pushTags({ tabA: 'a2' })
                    await w.toPoll(10)
                    w.pushTags({ tabA: 'a3' }) //下一次再做為第14次輪詢
                    await w.toPoll(24)
                    assert.deepEqual([w.at('tabA.select'), w.at(LIST), w.tagsOf('tabA')], [[1, 6, 7, 8, 10, 11], [1, 3, 4, 7, 8, 10], ['a1', 'a3']])
                })
            })
        }

        it('歸零: 出現新的未完成項目(另一表一次未得到回覆)', async function() {
            await withClock(async (start) => {
                let w = start({ tabA: 'a1', tabB: 'b1' }, (f, n) => {
                    return f === 'tabA.select' || (f === 'tabB.select' && n === 2) ? { end: 'lost' } : null
                })
                await w.toPoll(9)
                w.pushTags({ tabB: 'b2' }) //時間戳廣播含全部之表, 故未推進之tabA亦隨之再取
                await w.toPoll(27)
                assert.deepEqual([w.at('tabA.select'), w.at('tabB.select')], [[1, 2, 3, 5, 9, 10, 11, 12, 14, 18, 26], [1, 10, 11]])
            })
        })

        let resets = [
            ['再次連線', async (w) => {
                w.isDown = true
                await advance(mock, 2000, 20) //一輪輪詢失敗
                w.isDown = false
            }],
            ['missed', (w) => w.msgs.push({ mode: 'mark', data: { mark: 'm1', missed: true } })],
            ['syncFuncs', (w) => w.push({ mode: 'syncFuncs' })],
        ]
        for (let [name, reset] of resets) {
            it(`歸零: ${name}, 不待間隔立即再做, 其後重新起算`, async function() {
                await withClock(async (start) => {
                    let w = start({ tabA: 'a1' }, (f) => (f === 'tabA.select' ? { end: 'lost' } : null))
                    await w.toPoll(10)
                    await reset(w)
                    await w.toPoll(28)
                    assert.deepEqual(w.at('tabA.select'), [1, 2, 3, 5, 9, 11, 12, 13, 15, 19, 27])
                })
            })
        }

        it('間隔內之一般廣播不提前重取', async function() {
            await withClock(async (start) => {
                let w = start({ tabA: 'a1' }, (f) => (f === 'tabA.select' ? { end: 'lost' } : null))
                for (let i = 1; i <= 20; i++) {
                    await w.toPoll(i)
                    w.push({ mode: 'other' })
                }
                assert.deepEqual(w.at('tabA.select'), [1, 2, 3, 5, 9, 17])
            })
        })

        it('兩表持續未完成而失敗之快慢不同: 重取而仍在途者不視為新的未完成項目, 兩者皆拉長間隔', async function() {
            await withClock(async (start) => {
                let w = start({ tabA: 'a1', tabB: 'b1' }, (f) => {
                    return { 'tabA.select': { end: 'lost' }, 'tabB.select': { ms: 29000, end: 'lost' } }[f]
                })
                await w.toPoll(80)
                //tabB於第15次輪詢後首次失敗(新的未完成項目)而歸零, 其後再送出者各於29秒後失敗, 皆不再歸零
                assert.deepEqual([w.at('tabA.select'), w.at('tabB.select')], [[1, 2, 3, 5, 9, 16, 17, 19, 23, 31, 47, 79], [1, 16, 31, 47, 79]])
            })
        })

    })

    describe('慢速連線', function() {

        //六表共用頻寬: 各表獨占時需3.5秒, 全部同時下載需21秒; 每次嘗試逾30秒即逾時, 通訊層另重試3次. 全部重抓一遍即超過逾時而循環
        let names = ['t0', 't1', 't2', 't3', 't4', 't5']
        let tags = Object.fromEntries(names.map((v) => [v, 'g1']))

        //measure, isCut為真者t0第一次取資料於1秒後未得到回覆; endTags為首次取時間戳之結果, 不為'ok'者另於第2次輪詢送達一則時間戳廣播, 各表由其開始下載
        let measure = async ({ isCut = false, endTags = 'ok' } = {}) => {
            let r = null
            await withClock(async (start) => {
                let jobs = new Set()
                let timeouts = 0
                setInterval(() => { //每100毫秒平均分配頻寬
                    let share = 100 / jobs.size
                    for (let j of [...jobs]) {
                        j.left -= share
                        j.age += 100
                        if (j.left <= 0 || j.age >= 30000) {
                            jobs.delete(j)
                            timeouts += j.left > 0 ? 1 : 0
                            j.end(j.left <= 0)
                        }
                    }
                }, 100)
                let download = async () => {
                    for (let i = 0; i <= 3; i++) {
                        let isOk = await new Promise((resolve) => {
                            jobs.add({ left: 3500, age: 0, end: resolve })
                        })
                        if (isOk) {
                            return {}
                        }
                        await sleep(1000 * 1.8 ** i)
                    }
                    return { end: 'lost' }
                }
                let w = start(tags, (f, n) => {
                    if (f === LIST) {
                        return null
                    }
                    if (f === TAGS) {
                        return { end: n === 1 ? endTags : 'ok' }
                    }
                    return isCut && f === 't0.select' && n === 1 ? { ms: 1000, end: 'lost' } : download()
                })
                if (endTags !== 'ok') {
                    await w.toPoll(1)
                    w.pushTags()
                }
                await advance(mock, 90000, 20)
                r = { ms: Math.max(...w.recv.map((v) => v.ms)), tables: w.recv.map((v) => v.tableName).sort(), n: w.sent.filter((v) => /select/.test(v.func)).length, timeouts }
            })
            return r
        }

        let cases = [
            ['一次取資料未得到回覆', { isCut: true }, 7],
            ['首次取時間戳未得到回覆一次而恰逢廣播', { endTags: 'lost' }, 6],
            ['首次取時間戳被伺服端拒絕, 其後一次取資料未得到回覆', { endTags: 'refused', isCut: true }, 7],
        ]
        for (let [name, kase, n] of cases) {
            it(`只有${name}: 取得全部表之時刻不逾無失敗時加一次重取, 無逾時`, async function() {
                let base = await measure()
                assert.deepEqual([base.tables, base.n, base.timeouts], [names, 6, 0]) //前提
                let r = await measure(kase)
                assert.deepEqual([r.tables, r.n, r.timeouts], [names, n, 0])
                assert.ok(r.ms <= base.ms + 3000, `${r.ms} ${base.ms}`) //一次重取: 該次失敗歷時至多1秒, 其後至多等一輪輪詢2秒
            })
        }

    })

})
