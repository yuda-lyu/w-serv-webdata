import assert from 'assert/strict'
import evem from 'wsemi/src/evem.mjs'
import WServWebdataClient from '../src/WServWebdataClient.mjs'
import { genRun, drain } from './tools/clientHarness.mjs'
import { watchUnhandled } from './tools/serverHarness.mjs'


//前端重取(收到syncFuncs或missed): 取函數清單、補綁新增者、發出addServerMethods、取時間戳、交付同步, 以及未得到回覆時之恢復
//  規格: WServWebdataClient之JSDoc, 規則帳本R32、R33
//  以逐次由測試回覆之假通訊層相連(不開埠), 使在途之先後由測試決定而與時間無關; syncFuncs、missed與open直接於通訊物件發出, 其由真實輪詢發出者見〈由輪詢〉與〈未得到回覆者之恢復〉之輪詢成功各案, 真實傳輸者見api-addTables, 重取之間隔與不重抓未失敗之表見unit-clientReloadPace(假時鐘)
describe('unit-clientReload', function() {

    let cleans = []
    let run = genRun(WServWebdataClient, cleans)

    after(function() {
        for (let f of cleans) {
            f()
        }
    })

    let LIST = '[sys:getFuncList]'
    let TAGS = '[sys:getTableTags]'
    let POLL = '[sys:polling]'
    let funcs0 = ['tabA.select', 'tabA.save', 'tabB.select', 'ext.f']
    let funcsC = [...funcs0, 'tabC.select', 'tabC.save']

    //genLink, 假通訊層: 每次請求待測試以ok、refuse、raw、fail回覆; signal中止者以其reason拒絕, isAbortable為false者代表不支援opt.signal之通訊物件
    //輪詢: 首輪即時成功, 其後各輪懸置而待測試結束(log.poll、log.pollFail), 否則輪詢成功隨時間自行發生而混入各案; 給了poll者改為每輪即時以其值回覆
    let genLink = ({ poll = null, isAbortable = true } = {}) => {
        let reqs = []
        let polls = []
        let cl = evem()
        cl.execute = (func, input, fprog, opt) => {
            if (func === POLL) {
                if (poll !== null) {
                    return Promise.resolve(poll(input))
                }
                return new Promise((resolve, reject) => {
                    polls.push({ resolve, reject })
                    if (polls.length === 1) {
                        resolve([])
                    }
                })
            }
            return new Promise((resolve, reject) => {
                let signal = isAbortable && opt && opt.signal ? opt.signal : null
                reqs.push({
                    func,
                    args: input.__sysInputArgs__,
                    signal,
                    ok: (msg) => resolve({ state: 'success', msg }),
                    refuse: (msg) => resolve({ state: 'error', msg }),
                    raw: resolve,
                    fail: reject,
                })
                if (signal) {
                    signal.addEventListener('abort', () => reject(signal.reason))
                }
            })
        }
        return { cl, reqs, polls }
    }

    //tagsOf, 時間戳回覆之內容
    let tagsOf = (data) => {
        return { mode: 'syncKpTable', data }
    }

    //start, 建立前端, added收集addServerMethods; req(func,n)等第n次該函數之請求, names為至今之請求函數名
    let start = (opt = {}, optLink = {}) => {
        let link = genLink(optLink)
        let log = run(link.cl, opt)
        log.added = []
        log.cl.on('addServerMethods', (msg) => {
            log.added.push(msg)
            log.tr.onTrace({ type: 'added' })
        })
        log.reqs = link.reqs
        log.names = () => link.reqs.map((v) => v.func)
        log.count = (func) => link.reqs.filter((v) => v.func === func).length
        log.req = async (func, n = 1) => {
            await log.tr.wait({ type: 'exec', func }, n)
            return link.reqs.filter((v) => v.func === func)[n - 1]
        }

        //poll, pollFail, 使下一輪輪詢(約每2秒一輪)成功或失敗, 至其事件皆已派發
        let nPoll = 1
        let endPoll = async (name, v) => {
            let n = ++nPoll
            await log.tr.wait({ type: 'exec', func: POLL }, n)
            link.polls[n - 1][name](v)
            await log.tr.wait({ type: 'result', n })
            await drain()
        }
        log.poll = (msgs = []) => endPoll('resolve', msgs)
        log.pollFail = () => endPoll('reject', 'poll-down')
        return log
    }

    //boot, 建立前端並完成首次同步: tabA、tabB皆已取得資料
    let boot = async (opt = {}, optLink = {}) => {
        let log = start(opt, optLink)
        let req = await log.req(LIST)
        req.ok(funcs0)
        req = await log.req(TAGS)
        req.ok(tagsOf({ tabA: 'a1', tabB: 'b1' }))
        for (let t of ['tabA', 'tabB']) {
            req = await log.req(`${t}.select`)
            req.ok([`${t}-1`])
        }
        await log.tr.wait({ type: 'hook', name: 'recvData' }, 2)
        await drain()
        assert.deepEqual([log.names(), log.errors, log.hooks.getServerMethods], [[LIST, TAGS, 'tabA.select', 'tabB.select'], [], 1])
        return log
    }

    //rowsOf, 某表至今收到之資料
    let rowsOf = (log, tableName) => {
        return log.recv.filter((v) => v.tableName === tableName).map((v) => v.data[0])
    }

    //syncFuncs, missed, open, 自通訊物件發出之事件
    let syncFuncs = (log) => log.cl.emit('broadcast', { mode: 'syncFuncs' })
    let missed = (log) => log.cl.emit('missed')
    let open = (log) => log.cl.emit('open')

    describe('補綁與同步', function() {

        for (let [name, trigger] of [['syncFuncs', syncFuncs], ['missed', missed]]) {
            it(`${name}: 新函數補綁於同一物件, 發出addServerMethods恰一次後才取時間戳, 只取有變更之表; getServerMethods恰一次`, async function() {
                let log = await boot()
                let { fapi } = log
                let selectA = fapi.tabA.select
                trigger(log)
                let req = await log.req(LIST, 2)
                assert.equal(log.count(TAGS), 1) //得到函數清單之前不取時間戳
                let seen = null
                log.cl.on('addServerMethods', () => {
                    seen = [log.count(TAGS), typeof fapi.tabC.select, typeof fapi.tabC.save]
                })
                req.ok(funcsC)
                req = await log.req(TAGS, 2)
                assert.deepEqual(log.added, [{ names: ['tabC.select', 'tabC.save'] }])
                assert.deepEqual(seen, [1, 'function', 'function'])
                req.ok(tagsOf({ tabA: 'a1', tabB: 'b2', tabC: 'c1' }))
                let reqB = await log.req('tabB.select', 2)
                let reqC = await log.req('tabC.select')
                reqB.ok(['tabB-2'])
                reqC.ok(['tabC-1'])
                await log.tr.wait({ type: 'hook', name: 'recvData' }, 4)
                await drain()
                assert.deepEqual([rowsOf(log, 'tabB'), rowsOf(log, 'tabC'), log.count('tabA.select')], [['tabB-1', 'tabB-2'], ['tabC-1'], 1])
                assert.equal(log.fapi, fapi)
                assert.equal(fapi.tabA.select, selectA)
                assert.equal(log.hooks.getServerMethods, 1)
                assert.deepEqual(log.errors, [])
                let pm = fapi.tabC.save({ id: 'x' })
                req = await log.req('tabC.save')
                assert.deepEqual(req.args, [{ id: 'x' }])
                req.ok('saved')
                assert.equal(await pm, 'saved')
            })

            it(`${name}: 沒有新函數者不發出addServerMethods, 仍取時間戳並更新有變更之表`, async function() {
                let log = await boot()
                trigger(log)
                let req = await log.req(LIST, 2)
                req.ok(funcs0)
                req = await log.req(TAGS, 2)
                req.ok(tagsOf({ tabA: 'a2', tabB: 'b1' }))
                req = await log.req('tabA.select', 2)
                req.ok(['tabA-2'])
                await log.tr.wait({ type: 'hook', name: 'recvData' }, 3)
                await drain()
                assert.deepEqual([rowsOf(log, 'tabA'), log.added, log.errors, log.hooks.getServerMethods], [['tabA-1', 'tabA-2'], [], [], 1])
            })
        }

        it('由輪詢: 伺服端告知廣播可能遺失者重取一次', async function() {
            let n = 0
            let log = await boot({}, {
                poll: () => {
                    n++
                    return [{ mode: 'mark', data: n === 1 ? { mark: 'm1' } : n === 2 ? { mark: 'm2', missed: true } : { mark: 'm2' } }]
                },
            })
            let req = await log.req(LIST, 2) //第2輪輪詢約2秒後
            req.ok(funcsC)
            req = await log.req(TAGS, 2)
            req.ok(tagsOf({ tabA: 'a1', tabB: 'b1' }))
            await drain()
            assert.deepEqual([log.count(LIST), log.added.length, log.errors], [2, 1, []])
        })

        it('使用端已替換、刪除或加入之成員皆不覆蓋; 衝突者略過而發一則error, 其餘照綁; 同名衝突只通知一次, 移除衝突者後補綁', async function() {
            let log = await boot()
            let { fapi } = log
            let mine = async () => ['mine']
            fapi.tabA.select = mine
            delete fapi.tabB
            fapi.tabC = { save: 'own' }
            fapi.tabD = 5
            let funcs = [...funcsC, 'tabD.select', 'tabE.select']
            let reload = async (n) => {
                syncFuncs(log)
                let req = await log.req(LIST, n)
                req.ok(funcs)
                req = await log.req(TAGS, n)
                req.ok(tagsOf({ tabA: 'a1' }))
                await drain()
            }
            let errOf = (name) => {
                return { msg: 'can not bind server method', err: 'conflicts with an existing member', name }
            }
            await reload(2)
            assert.equal(fapi.tabA.select, mine)
            assert.deepEqual([Object.hasOwn(fapi, 'tabB'), fapi.tabC.save, typeof fapi.tabC.select, fapi.tabD, typeof fapi.tabE.select], [false, 'own', 'function', 5, 'function'])
            assert.deepEqual(log.added, [{ names: ['tabC.select', 'tabE.select'] }])
            assert.deepEqual(log.rawErrors, [errOf('tabC.save'), errOf('tabD.select')])
            await reload(3)
            assert.deepEqual([log.added.length, log.rawErrors.length], [1, 2])
            delete fapi.tabC.save
            await reload(4)
            assert.equal(typeof fapi.tabC.save, 'function')
            assert.deepEqual([log.added[1], log.rawErrors.length], [{ names: ['tabC.save'] }, 2])
        })

        it('使用端凍結該物件: 新函數皆視為衝突而各發一則error, 已綁定者之同步照常', async function() {
            let log = await boot()
            Object.freeze(log.fapi)
            missed(log)
            let req = await log.req(LIST, 2)
            req.ok(funcsC)
            req = await log.req(TAGS, 2)
            req.ok(tagsOf({ tabA: 'a2', tabB: 'b1' }))
            req = await log.req('tabA.select', 2)
            req.ok(['tabA-2'])
            await log.tr.wait({ type: 'hook', name: 'recvData' }, 3)
            assert.deepEqual([log.rawErrors.map((v) => v.name), log.added, rowsOf(log, 'tabA')], [['tabC.select', 'tabC.save'], [], ['tabA-1', 'tabA-2']])
        })

        it('使用端替換之表操作select於同步時沿用, 其資料交給recvData', async function() {
            let log = await boot()
            log.fapi.tabA.select = async () => ['mine']
            missed(log)
            let req = await log.req(LIST, 2)
            req.ok(funcsC)
            req = await log.req(TAGS, 2)
            req.ok(tagsOf({ tabA: 'a2', tabB: 'b1' }))
            await log.tr.wait({ type: 'hook', name: 'recvData' }, 3)
            assert.deepEqual([rowsOf(log, 'tabA'), log.count('tabA.select')], [['tabA-1', 'mine'], 1])
        })

        it('伺服端已無之函數不移除, 呼叫時由伺服端拒絕', async function() {
            let log = await boot()
            let f = log.fapi.ext.f
            missed(log)
            let req = await log.req(LIST, 2)
            req.ok(['tabA.select'])
            req = await log.req(TAGS, 2)
            req.ok(tagsOf({ tabA: 'a1' }))
            await drain()
            assert.equal(log.fapi.ext.f, f)
            let pm = f()
            req = await log.req('ext.f')
            req.refuse('can not find function')
            await assert.rejects(pm, (err) => err === 'can not find function')
        })

        it('addServerMethods之監聽拋錯或拒絕: 改發error, 其後之同步照常', async function() {
            let log = await boot()
            log.cl.on('addServerMethods', () => {
                throw new Error('listener-throw')
            })
            log.cl.on('addServerMethods', async () => {
                throw new Error('listener-reject')
            })
            let reasons = await watchUnhandled(async () => {
                syncFuncs(log)
                let req = await log.req(LIST, 2)
                req.ok(funcsC)
                req = await log.req(TAGS, 2)
                req.ok(tagsOf({ tabA: 'a1', tabB: 'b1', tabC: 'c1' }))
                req = await log.req('tabC.select')
                req.ok(['tabC-1'])
                await log.tr.wait({ type: 'hook', name: 'recvData' }, 3)
            })
            assert.deepEqual([reasons, log.errors.slice().sort(), rowsOf(log, 'tabC')], [[], ['listener-reject', 'listener-throw'], ['tabC-1']])
        })

        it('兩次請求之間伺服端才加入之表(時間戳有而函數清單無): 再取一次函數清單後才同步, 不發error', async function() {
            let log = await boot()
            missed(log)
            let req = await log.req(LIST, 2)
            req.ok(funcs0)
            req = await log.req(TAGS, 2)
            req.ok(tagsOf({ tabA: 'a1', tabB: 'b1', tabC: 'c1' }))
            req = await log.req(LIST, 3)
            assert.equal(log.count('tabC.select'), 0)
            req.ok(funcsC)
            req = await log.req('tabC.select')
            req.ok(['tabC-1'])
            await log.tr.wait({ type: 'hook', name: 'recvData' }, 3)
            await drain()
            assert.deepEqual([rowsOf(log, 'tabC'), log.errors, log.added.length, log.count(LIST)], [['tabC-1'], [], 1, 3])
        })

        it('再取仍無該表之表操作者, 以既有出口發出error, 其餘表照常', async function() {
            let log = await boot()
            missed(log)
            let req = await log.req(LIST, 2)
            req.ok(funcs0)
            req = await log.req(TAGS, 2)
            req.ok(tagsOf({ tabA: 'a2', tabB: 'b1', tabX: 'x1' }))
            req = await log.req(LIST, 3)
            req.ok(funcs0)
            req = await log.req('tabA.select', 2)
            req.ok(['tabA-2'])
            await log.tr.wait({ type: 'hook', name: 'recvData' }, 3)
            await log.tr.wait({ type: 'error' })
            await drain()
            assert.deepEqual([rowsOf(log, 'tabA'), log.rawErrors.map((v) => [v.err, v.tableName]), log.count(LIST)], [['tabA-1', 'tabA-2'], [['can not find table operations', 'tabX']], 3])
        })

    })

    describe('在途', function() {

        it('一次只有一個在途; 在途期間再觸發數次, 結束後恰再做一次', async function() {
            let log = await boot()
            syncFuncs(log)
            let req = await log.req(LIST, 2)
            syncFuncs(log)
            missed(log)
            await drain()
            assert.equal(log.count(LIST), 2)
            req.ok(funcs0)
            req = await log.req(TAGS, 2)
            syncFuncs(log)
            await drain()
            assert.deepEqual([log.count(LIST), log.count(TAGS)], [2, 2])
            req.ok(tagsOf({ tabA: 'a1', tabB: 'b1' }))
            req = await log.req(LIST, 3)
            req.ok(funcsC)
            req = await log.req(TAGS, 3)
            req.ok(tagsOf({ tabA: 'a1', tabB: 'b1' }))
            await drain(4)
            assert.deepEqual([log.count(LIST), log.count(TAGS), log.added.length, log.hooks.getServerMethods, log.errors], [3, 3, 1, 1, []])
        })

        it('首次取得在途時觸發: 首次完成後恰再做一次, getServerMethods恰一次', async function() {
            let log = start()
            let req = await log.req(LIST)
            syncFuncs(log)
            missed(log)
            req.ok(funcs0)
            req = await log.req(TAGS)
            req.ok(tagsOf({}))
            req = await log.req(LIST, 2)
            req.ok(funcsC)
            req = await log.req(TAGS, 2)
            req.ok(tagsOf({}))
            await drain(4)
            assert.deepEqual([log.count(LIST), log.count(TAGS), log.hooks.getServerMethods, log.added], [2, 2, 1, [{ names: ['tabC.select', 'tabC.save'] }]])
        })

        it('取函數清單在途時之時間戳廣播: 已認得之表立即同步, 不認得之表不發error, 其後由重取取得資料', async function() {
            let log = await boot()
            syncFuncs(log)
            let reqList = await log.req(LIST, 2)
            let msg = tagsOf({ tabA: 'a2', tabB: 'b1', tabC: 'c1' })
            log.cl.emit('broadcast', msg)
            let req = await log.req('tabA.select', 2) //未等函數清單
            req.ok(['tabA-2'])
            await log.tr.wait({ type: 'hook', name: 'recvData' }, 3)
            await drain()
            assert.deepEqual([rowsOf(log, 'tabA'), log.errors, log.count(TAGS)], [['tabA-1', 'tabA-2'], [], 1])
            assert.deepEqual(msg, tagsOf({ tabA: 'a2', tabB: 'b1', tabC: 'c1' })) //與使用端之監聽共用, 不改動
            reqList.ok(funcsC)
            req = await log.req(TAGS, 2)
            req.ok(tagsOf({ tabA: 'a2', tabB: 'b1', tabC: 'c1' })) //同一時間戳仍視為新表, 代表前次未推進
            req = await log.req('tabC.select')
            req.ok(['tabC-1'])
            await log.tr.wait({ type: 'hook', name: 'recvData' }, 4)
            await drain()
            assert.deepEqual([rowsOf(log, 'tabC'), log.errors, log.count('tabA.select')], [['tabC-1'], [], 2])
        })

        it('取函數清單在途時之時間戳廣播, 其後函數清單傳輸失敗: 已認得之表之變更不漏', async function() {
            let log = await boot()
            syncFuncs(log)
            let reqList = await log.req(LIST, 2)
            log.cl.emit('broadcast', tagsOf({ tabA: 'a2', tabB: 'b1' }))
            reqList.fail('link-down')
            let req = await log.req('tabA.select', 2)
            req.ok(['tabA-2'])
            await log.tr.wait({ type: 'hook', name: 'recvData' }, 3)
            assert.deepEqual([rowsOf(log, 'tabA'), log.errors], [['tabA-1', 'tabA-2'], ['link-down']])
        })

        //伺服端之時間戳廣播一律含當下全部表, 故回覆較新者(a3)其後必另有廣播
        for (let [name, tag, last] of [['較舊(前端已有之時間戳)', 'a1', 'a2'], ['較舊(前端未見過之時間戳)', 'a1x', 'a2'], ['與廣播相同', 'a2', 'a2'], ['較新', 'a3', 'a3']]) {
            it(`取時間戳在途時有新寫入, 其回覆${name}: 最後之資料為最新, 廣播未含之新表仍依回覆取得`, async function() {
                let log = await boot()
                missed(log)
                let req = await log.req(LIST, 2)
                req.ok(funcsC)
                let reqTags = await log.req(TAGS, 2)
                log.cl.emit('broadcast', tagsOf({ tabA: 'a2', tabB: 'b1' }))
                let reqA = await log.req('tabA.select', 2) //新寫入之取資料在途
                reqTags.ok(tagsOf({ tabA: tag, tabB: 'b1', tabC: 'c1' }))
                let reqC = await log.req('tabC.select')
                await drain()
                reqC.ok(['tabC-1'])
                reqA.ok(['tabA-a2'])
                await log.tr.wait({ type: 'hook', name: 'recvData' }, 4)
                await drain()
                if (last === 'a3') {
                    log.cl.emit('broadcast', tagsOf({ tabA: 'a3', tabB: 'b1', tabC: 'c1' }))
                    await log.req('tabA.select', 3)
                }
                for (let r of log.reqs.filter((v) => v.func === 'tabA.select').slice(2)) {
                    r.ok([`tabA-${last}`]) //再取者所得為當下之最新
                }
                await drain(4)
                assert.deepEqual([rowsOf(log, 'tabA').at(-1), rowsOf(log, 'tabC'), log.errors], [`tabA-${last}`, ['tabC-1'], []])
                //其後同一時間戳之廣播不再取資料, 代表已推進至最新
                let n = log.count('tabA.select')
                log.cl.emit('broadcast', tagsOf({ tabA: last, tabB: 'b1', tabC: 'c1' }))
                await drain(4)
                assert.equal(log.count('tabA.select'), n)
            })
        }

    })

    describe('未得到回覆者之恢復', function() {

        //triggers, 使待重取者再做之四種觸發; 廣播之內容不拘
        let triggers = [
            ['輪詢成功', (log) => log.poll()],
            ['open', open],
            ['missed', missed],
            ['廣播', (log) => log.cl.emit('broadcast', { mode: 'other' })],
        ]

        for (let [name, trigger] of triggers) {
            it(`首次取函數清單傳輸失敗: 於下一次${name}再做, 成功時才首次呼叫getServerMethods`, async function() {
                let log = start()
                let req = await log.req(LIST)
                req.fail('link-down')
                await log.tr.wait({ type: 'error' })
                await drain(4)
                assert.deepEqual([log.names(), log.hooks.getServerMethods, log.errors], [[LIST], 0, ['link-down']]) //不自行重試
                await trigger(log)
                req = await log.req(LIST, 2)
                req.ok(funcs0)
                req = await log.req(TAGS)
                req.ok(tagsOf({ tabA: 'a1' }))
                req = await log.req('tabA.select')
                req.ok(['tabA-1'])
                await log.tr.wait({ type: 'hook', name: 'recvData' })
                assert.deepEqual([log.hooks.getServerMethods, log.added, log.errors], [1, [], ['link-down']]) //首次綁定者不發addServerMethods
                await trigger(log)
                await drain(4)
                assert.equal(log.count(LIST), name === 'missed' ? 3 : 2) //已完成者只有missed再做
            })

            it(`重取時取函數清單與取時間戳先後傳輸失敗: 各於下一次${name}再做, 期間不認得之表不發error`, async function() {
                let log = await boot()
                syncFuncs(log)
                let req = await log.req(LIST, 2)
                req.fail('list-down')
                await log.tr.wait({ type: 'error' })
                await drain()
                assert.equal(log.count(TAGS), 1)
                await trigger(log)
                req = await log.req(LIST, 3)
                req.ok(funcsC)
                req = await log.req(TAGS, 2)
                req.fail('tags-down')
                await log.tr.wait({ type: 'error' }, 2)
                await drain()
                await trigger(log)
                req = await log.req(LIST, 4)
                req.ok(funcsC)
                req = await log.req(TAGS, 3)
                req.ok(tagsOf({ tabA: 'a1', tabB: 'b1', tabC: 'c1' }))
                req = await log.req('tabC.select')
                req.ok(['tabC-1'])
                await log.tr.wait({ type: 'hook', name: 'recvData' }, 3)
                assert.deepEqual([log.errors, rowsOf(log, 'tabC'), log.added.length, log.hooks.getServerMethods], [['list-down', 'tags-down'], ['tabC-1'], 1, 1])
            })
        }

        //answer, 依序回覆一次重取之函數清單、時間戳與tabA之資料, 各為第nList、nTags、nSelect次該請求
        let answer = async (log, nList, nTags, nSelect, row) => {
            let req = await log.req(LIST, nList)
            req.ok(funcs0)
            req = await log.req(TAGS, nTags)
            req.ok(tagsOf({ tabA: 'a1' }))
            if (nSelect === null) {
                return
            }
            req = await log.req('tabA.select', nSelect)
            req.ok([row])
            await log.tr.wait({ type: 'hook', name: 'recvData' })
        }

        //fails, 輪詢一直成功而只有某一請求未得到回覆: [名稱, 各請求之結果]; raw者為回覆缺state
        let fails = []
        for (let func of [LIST, TAGS, 'tabA.select']) {
            fails.push([`${func}傳輸失敗`, func, (req) => req.fail('link-down'), 'link-down'])
            fails.push([`${func}之回覆缺state`, func, (req) => req.raw({ msg: 'no-state' }), 'no-state'])
        }
        for (let [name, func, fail, err] of fails) {
            it(`輪詢一直成功而${name}: 不再有open, 於下一次輪詢成功再做而取得資料, 其後之輪詢成功不再多取`, async function() {
                let log = start()
                let req = await log.req(LIST)
                let done = { [LIST]: 0, [TAGS]: 0, 'tabA.select': 0 }
                for (let [k, msg] of [[LIST, funcs0], [TAGS, tagsOf({ tabA: 'a1' })], ['tabA.select', null]]) {
                    req = await log.req(k)
                    done[k]++
                    if (k === func) {
                        fail(req)
                        break
                    }
                    req.ok(msg)
                }
                await log.tr.wait({ type: 'error' })
                await drain(4)
                let errOf = () => log.rawErrors.map((v) => v.err ?? v) //同步取資料者由w-sync-webdata發出, 原拒絕值在err
                assert.deepEqual([log.reqs.length, errOf(), rowsOf(log, 'tabA')], [done[LIST] + done[TAGS] + done['tabA.select'], [err], []]) //不自行重試
                await log.poll()
                await answer(log, 2, done[TAGS] + 1, done['tabA.select'] + 1, 'tabA-1')
                assert.deepEqual(rowsOf(log, 'tabA'), ['tabA-1'])
                let n = log.reqs.length
                await log.poll()
                await drain(4)
                assert.deepEqual([log.reqs.length, errOf(), log.hooks.getServerMethods], [n, [err], 1])
                assert.equal(log.tr.count({ type: 'emit', name: 'open' }), 1) //只有首次連線者, 證明恢復不靠open
            })
        }

        it('輪詢一直成功而同步取資料時getToken拋錯: 於下一次輪詢成功再做而取得資料', async function() {
            let isDown = false
            let log = start({
                getToken: () => {
                    if (isDown) {
                        throw new Error('no token')
                    }
                    return 'tok'
                },
                getRefreshTable: () => {
                    isDown = log.tr.count({ type: 'hook', name: 'getRefreshTable' }) === 1 //只使第一次之select取不到token
                },
            })
            let req = await log.req(LIST)
            req.ok(funcs0)
            req = await log.req(TAGS)
            req.ok(tagsOf({ tabA: 'a1' }))
            await log.tr.wait({ type: 'error' })
            isDown = false
            await drain(4)
            assert.deepEqual([log.count('tabA.select'), log.rawErrors.map((v) => [v.err.message, v.tableName]), log.count(LIST)], [0, [['no token', 'tabA']], 1])
            await log.poll()
            await answer(log, 2, 2, 1, 'tabA-1')
            assert.deepEqual([rowsOf(log, 'tabA'), log.tr.count({ type: 'emit', name: 'open' })], [['tabA-1'], 1])
        })

        it('同步取資料被伺服端拒絕: 只發一則error, 不因輪詢成功、open與廣播重試, 亦不因其他表之重取而再取同一時間戳; missed時再取', async function() {
            let log = start()
            let tags = tagsOf({ tabA: 'a1', tabB: 'b1' })
            let req = await log.req(LIST)
            req.ok(funcs0)
            req = await log.req(TAGS)
            req.ok(tags)
            let reqB = await log.req('tabB.select')
            req = await log.req('tabA.select')
            req.refuse('permission denied')
            await log.tr.wait({ type: 'error' })
            await drain()
            await log.poll()
            open(log)
            log.cl.emit('broadcast', { mode: 'other' })
            await drain(4)
            let errsA = () => log.rawErrors.filter((v) => v.tableName === 'tabA').map((v) => v.err)
            assert.deepEqual([log.count(LIST), log.count('tabA.select'), errsA()], [1, 1, ['permission denied']])
            reqB.fail('link-down')
            await log.tr.wait({ type: 'error' }, 2)
            await drain()
            await log.poll()
            req = await log.req(LIST, 2)
            req.ok(funcs0)
            req = await log.req(TAGS, 2)
            req.ok(tags)
            req = await log.req('tabB.select', 2)
            req.ok(['tabB-1'])
            await log.tr.wait({ type: 'hook', name: 'recvData' })
            await drain(4)
            assert.deepEqual([log.count('tabA.select'), errsA(), rowsOf(log, 'tabB')], [1, ['permission denied'], ['tabB-1']])
            missed(log)
            req = await log.req(LIST, 3)
            req.ok(funcs0)
            req = await log.req(TAGS, 3)
            req.ok(tags)
            req = await log.req('tabA.select', 2)
            req.ok(['tabA-1'])
            await log.tr.wait({ type: 'hook', name: 'recvData' }, 2)
            assert.deepEqual([rowsOf(log, 'tabA'), log.count('tabB.select')], [['tabA-1'], 2])
        })

        it('使用端自己呼叫之函數、使用端以箭頭函數包裝之select未得到回覆(含取得token失敗): 不屬本套件之請求, 輪詢成功時不重取', async function() {
            let isDown = false
            let log = await boot({
                getToken: () => {
                    if (isDown) {
                        throw new Error('no token')
                    }
                    return 'tok'
                },
            })
            let { fapi } = log
            for (let f of [() => fapi.tabA.select(), () => fapi.tabA.save()]) {
                let n = log.reqs.length
                let pm = f()
                log.reqs[n].fail('user-down')
                await assert.rejects(pm, (err) => err === 'user-down')
                isDown = true
                pm = f()
                isDown = false
                await assert.rejects(pm, { message: 'no token' })
                assert.equal(log.reqs.length, n + 1) //取得token失敗者未送出
            }
            await log.poll()
            await drain(4)
            assert.deepEqual([log.count(LIST), log.errors], [1, []])
            let select = fapi.tabB.select
            fapi.tabB.select = (...args) => select(...args)
            log.cl.emit('broadcast', tagsOf({ tabA: 'a1', tabB: 'b2' }))
            let req = await log.req('tabB.select', 2)
            req.fail('wrap-down')
            await log.tr.wait({ type: 'error' })
            await drain()
            await log.poll()
            await drain(4)
            assert.deepEqual([log.count(LIST), log.rawErrors.map((v) => [v.err, v.tableName])], [1, [['wrap-down', 'tabB']]])
        })

        it('重取在途時之輪詢成功不另做一次', async function() {
            let log = await boot()
            log.cl.emit('broadcast', tagsOf({ tabA: 'a2', tabB: 'b1' }))
            let reqA = await log.req('tabA.select', 2)
            missed(log)
            let req = await log.req(LIST, 2)
            reqA.fail('link-down') //重取在途而另有待重取者
            await log.tr.wait({ type: 'error' })
            await log.poll()
            req.ok(funcs0)
            req = await log.req(TAGS, 2)
            req.ok(tagsOf({ tabA: 'a2', tabB: 'b1' }))
            req = await log.req('tabA.select', 3) //未推進之表由該次重取之時間戳再取
            req.ok(['tabA-2'])
            await log.tr.wait({ type: 'hook', name: 'recvData' }, 3)
            await drain(4)
            assert.deepEqual([log.count(LIST), log.count(TAGS), rowsOf(log, 'tabA')], [2, 2, ['tabA-1', 'tabA-2']])
        })

        it('同步取資料未得到回覆, 而其後之重取含不認得之表且再取函數清單成功仍無者: 照既有出口發出error', async function() {
            let log = await boot()
            log.cl.emit('broadcast', tagsOf({ tabA: 'a2', tabB: 'b1' }))
            let reqA = await log.req('tabA.select', 2)
            missed(log)
            let req = await log.req(LIST, 2)
            req.ok(funcs0)
            req = await log.req(TAGS, 2)
            reqA.fail('link-down') //待重取者為該表之取資料, 與函數清單是否取得無關
            await log.tr.wait({ type: 'error' })
            req.ok(tagsOf({ tabA: 'a2', tabB: 'b1', tabX: 'x1' }))
            req = await log.req(LIST, 3)
            req.ok(funcs0)
            await log.tr.wait({ type: 'error' }, 2)
            assert.deepEqual(log.rawErrors.map((v) => [v.err, v.tableName]), [['link-down', 'tabA'], ['can not find table operations', 'tabX']])
        })

        it('待重取時輪詢失敗: 不重取, 其後之輪詢成功才再做', async function() {
            let log = await boot()
            syncFuncs(log)
            let req = await log.req(LIST, 2)
            req.fail('list-down')
            await log.tr.wait({ type: 'error' })
            await log.pollFail()
            await drain(4)
            assert.equal(log.count(LIST), 2)
            await log.poll()
            await answer(log, 3, 2, null)
            await drain(4)
            assert.deepEqual([log.count(LIST), log.count(TAGS)], [3, 2])
        })

        it('待重取時, 同一則輪詢回覆為再次連線且告知廣播可能遺失: 至多再多取一次', async function() {
            let log = await boot()
            syncFuncs(log)
            let req = await log.req(LIST, 2)
            req.fail('list-down')
            await log.tr.wait({ type: 'error' })
            await log.pollFail()
            await log.poll([{ mode: 'mark', data: { mark: 'm2', missed: true } }])
            assert.deepEqual([log.tr.count({ type: 'emit', name: 'open' }), log.tr.count({ type: 'emit', name: 'missed' }), log.count(LIST)], [2, 1, 3]) //前提
            await answer(log, 3, 2, null)
            await answer(log, 4, 3, null)
            await drain(4)
            await log.poll()
            await drain(4)
            assert.deepEqual([log.count(LIST), log.count(TAGS)], [4, 3])
        })

        it('待重取期間之時間戳廣播: 已認得之表立即同步並啟動重取, 不認得之表不發error而由重取取得', async function() {
            let log = await boot()
            syncFuncs(log)
            let req = await log.req(LIST, 2)
            req.fail('list-down')
            await log.tr.wait({ type: 'error' })
            await drain()
            log.cl.emit('broadcast', tagsOf({ tabA: 'a2', tabB: 'b1', tabC: 'c1' }))
            let reqList = await log.req(LIST, 3)
            req = await log.req('tabA.select', 2)
            req.ok(['tabA-2'])
            await log.tr.wait({ type: 'hook', name: 'recvData' }, 3)
            reqList.ok(funcsC)
            req = await log.req(TAGS, 2)
            req.ok(tagsOf({ tabA: 'a2', tabB: 'b1', tabC: 'c1' }))
            req = await log.req('tabC.select')
            req.ok(['tabC-1'])
            await log.tr.wait({ type: 'hook', name: 'recvData' }, 4)
            await drain()
            assert.deepEqual([log.errors, rowsOf(log, 'tabA'), rowsOf(log, 'tabC')], [['list-down'], ['tabA-1', 'tabA-2'], ['tabC-1']])
        })

        it('取得token失敗者未送達伺服端, 同樣待重取', async function() {
            let isDown = false
            let log = await boot({
                getToken: () => {
                    if (isDown) {
                        throw new Error('no token')
                    }
                    return 'tok'
                },
            })
            isDown = true
            syncFuncs(log)
            await log.tr.wait({ type: 'error' })
            await drain()
            assert.deepEqual([log.count(LIST), log.errors], [1, ['no token']])
            isDown = false
            open(log)
            let req = await log.req(LIST, 2)
            req.ok(funcsC)
            await log.req(TAGS, 2)
            assert.equal(log.added.length, 1)
        })

        it('首次取函數清單於首次open之前即失敗(取得token拋錯): 首次open屬同一則輪詢回覆, 不立即重試', async function() {
            let n = 0
            let log = start({
                getToken: () => {
                    n++
                    if (n === 2) { //第1次為首輪輪詢, 第2次為取函數清單
                        throw new Error('no token')
                    }
                    return 'tok'
                },
            })
            await log.tr.wait({ type: 'emit', name: 'open' })
            await drain(4)
            assert.deepEqual([log.count(LIST), log.errors], [0, ['no token']])
            open(log)
            await log.req(LIST)
        })

        it('因不認得之表而再取函數清單時傳輸失敗: 該表不發error, 其餘表照常, 於下一次open取得', async function() {
            let log = await boot()
            missed(log)
            let req = await log.req(LIST, 2)
            req.ok(funcs0)
            req = await log.req(TAGS, 2)
            req.ok(tagsOf({ tabA: 'a2', tabB: 'b1', tabC: 'c1' }))
            req = await log.req(LIST, 3)
            req.fail('list-down')
            req = await log.req('tabA.select', 2)
            req.ok(['tabA-2'])
            await log.tr.wait({ type: 'hook', name: 'recvData' }, 3)
            await drain()
            assert.deepEqual([log.errors, rowsOf(log, 'tabA')], [['list-down'], ['tabA-1', 'tabA-2']])
            open(log)
            req = await log.req(LIST, 4)
            req.ok(funcsC)
            req = await log.req(TAGS, 3)
            req.ok(tagsOf({ tabA: 'a2', tabB: 'b1', tabC: 'c1' }))
            await log.req('tabC.select')
            assert.deepEqual(log.errors, ['list-down'])
        })

        for (let [name, func] of [['函數清單', LIST], ['時間戳', TAGS]]) {
            it(`伺服端已回覆而拒絕${name}: 發出一則error, 不因open與廣播重試, missed時仍再取`, async function() {
                let log = start()
                let reply = async (n) => {
                    let req = await log.req(LIST, n)
                    if (func === LIST) {
                        req.refuse('permission denied')
                        return
                    }
                    req.ok(funcs0)
                    req = await log.req(TAGS, n)
                    req.refuse('permission denied')
                }
                await reply(1)
                await log.tr.wait({ type: 'error' })
                await drain()
                open(log)
                log.cl.emit('broadcast', { mode: 'other' })
                await drain(4)
                assert.deepEqual([log.count(LIST), log.errors, log.hooks.getServerMethods], [1, ['permission denied'], func === LIST ? 0 : 1])
                missed(log)
                await reply(2)
                await log.tr.wait({ type: 'error' }, 2)
                await drain(4)
                assert.deepEqual([log.count(LIST), log.errors], [2, ['permission denied', 'permission denied']])
            })
        }

        it('已綁定而重取時函數清單被拒絕: 仍取時間戳, 已認得之表照常更新', async function() {
            let log = await boot()
            missed(log)
            let req = await log.req(LIST, 2)
            req.refuse('permission denied')
            req = await log.req(TAGS, 2)
            req.ok(tagsOf({ tabA: 'a2', tabB: 'b1' }))
            req = await log.req('tabA.select', 2)
            req.ok(['tabA-2'])
            await log.tr.wait({ type: 'hook', name: 'recvData' }, 3)
            assert.deepEqual([log.errors, rowsOf(log, 'tabA')], [['permission denied'], ['tabA-1', 'tabA-2']])
        })

        it('沒有待重取者, open與其他廣播不重取', async function() {
            let log = await boot()
            open(log)
            log.cl.emit('broadcast', { mode: 'other' })
            log.cl.emit('broadcast', 'text')
            log.cl.emit('broadcast', null)
            await drain(4)
            assert.deepEqual([log.count(LIST), log.errors], [1, []])
        })

    })

    describe('停止', function() {

        for (let k of ['clearBroadcast', 'clearSync']) {
            for (let func of [LIST, TAGS]) {
                it(`${k}: ${func}在途時停止, 該請求中止, 不再重取、不發事件、不留監聽`, async function() {
                    let log = await boot()
                    syncFuncs(log)
                    let req = await log.req(LIST, 2)
                    if (func === TAGS) {
                        req.ok(funcs0)
                        req = await log.req(TAGS, 2)
                    }
                    missed(log) //在途期間之觸發, 停止後不再做
                    let n = log.reqs.length
                    let nToken = log.nToken
                    let reasons = await watchUnhandled(async () => {
                        log.cl[k]()
                        assert.equal(req.signal.aborted, true)
                        syncFuncs(log)
                        missed(log)
                        open(log)
                        await drain(4)
                    })
                    assert.deepEqual([reasons, log.reqs.length, log.added, log.errors, log.nToken], [[], n, [], [], nToken])
                    for (let name of ['openOnce', 'open', 'missed', 'broadcast', 'refreshTable', 'getData']) {
                        assert.equal(log.cl.listenerCount(name), 0, name)
                    }
                })
            }

            it(`${k}: 通訊物件不支援中止而函數清單於停止後才回到, 已交給使用端之物件不變, 不取時間戳`, async function() {
                let log = await boot({}, { isAbortable: false })
                syncFuncs(log)
                let req = await log.req(LIST, 2)
                log.cl[k]()
                req.ok(funcsC)
                await drain(4)
                assert.deepEqual([Object.keys(log.fapi), log.count(TAGS), log.added, log.errors], [['tabA', 'tabB', 'ext'], 1, [], []])
            })

            it(`${k}: 於addServerMethods之監聽內停止, 不再取時間戳`, async function() {
                let log = await boot()
                log.cl.on('addServerMethods', () => log.cl[k]())
                syncFuncs(log)
                let req = await log.req(LIST, 2)
                req.ok(funcsC)
                await log.tr.wait({ type: 'added' })
                let nToken = log.nToken
                await drain(4)
                assert.deepEqual([log.count(TAGS), log.errors, log.nToken], [1, [], nToken])
            })

            it(`${k}: 於衝突之error監聽內停止, 不發出addServerMethods`, async function() {
                let log = await boot()
                log.fapi.tabC = 5
                log.cl.on('error', () => log.cl[k]())
                syncFuncs(log)
                let req = await log.req(LIST, 2)
                req.ok([...funcsC, 'tabD.select'])
                await log.tr.wait({ type: 'error' })
                await drain(4)
                assert.deepEqual([log.count(TAGS), log.added, log.rawErrors.length], [1, [], 1]) //同一批之其餘衝突亦不再通知
            })
        }

        it('待重取時只呼叫clearSync(輪詢續行), 其後之輪詢成功不重取', async function() {
            let log = await boot()
            syncFuncs(log)
            let req = await log.req(LIST, 2)
            req.fail('list-down')
            await log.tr.wait({ type: 'error' })
            await drain()
            log.cl.clearSync()
            let nToken = log.nToken
            await log.poll()
            await drain(4)
            assert.deepEqual([log.count(LIST), log.nToken, log.errors], [2, nToken, ['list-down']])
        })

        it('待重取時停止, 其後之open、missed與廣播皆不重取', async function() {
            let log = await boot()
            syncFuncs(log)
            let req = await log.req(LIST, 2)
            req.fail('list-down')
            await log.tr.wait({ type: 'error' })
            await drain()
            log.cl.clearBroadcast()
            log.cl.clearSync()
            open(log)
            missed(log)
            syncFuncs(log)
            await drain(4)
            assert.equal(log.count(LIST), 2)
        })

    })

})
