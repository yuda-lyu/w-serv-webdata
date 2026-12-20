import assert from 'assert'
import fs from 'fs'
import _ from 'lodash-es'
import w from 'wsemi'
import WConverhpServer from 'w-conver-hapi/src/WConverhpServer.mjs'
import WConverhpClient from 'w-conver-hapi/src/WConverhpClient.mjs'
// import WOrm from 'w-orm-mongodb/src/WOrmMongodb.mjs' //自行選擇引用ORM
import WOrm from 'w-orm-lowdb/src/WOrmLowdb.mjs' //自行選擇引用ORM
import WServWebdataServer from '../src/WServWebdataServer.mjs'
import WServWebdataClient from '../src/WServWebdataClient.mjs'


//範例回歸(伺服端每2秒更新一次tabA共5次, 前端取資料與同步, 回傳順序與內容須同範例):
//同步一律以事件(狀態條件)而非等待毫秒: 伺服端就緒等WConverhpServer之ready; 前端待第1次定時更新完成後才建立; 第2次定時更新待前端首輪呼叫全部完成後才放行,
//  故前端之呼叫恆落於第1、2次更新之間, 與前端首輪輪詢何時發出無關(w-serv-broadcast 1.1.83首輪滿一個週期、1.1.84起建構後立即, 兩者同結果);
//  (原靠前端首輪輪詢晚於伺服端第1次更新數十毫秒之競態, 首輪提前後該競態消失)
//  停止等前端經同步收到最後一次更新(recvData見peter-n[5])後才進行, 不以固定毫秒等待(sync會通過broadcast給前端還需要時間處理, 故不能於滿足條件就stop)
//  真實時間只剩範例自身之2000ms更新週期(時間即範例行為), 與防懸置上限msCap(只防懸置, 不表達規格)
describe('servdata', function() {

    let msCap = 60000 //防懸置上限(毫秒)

    //withCap, 等待事件但設防懸置上限, 逾時以含說明之錯誤拒絕
    let withCap = (pm, label) => {
        return new Promise((resolve, reject) => {
            let t = setTimeout(() => {
                reject(new Error(`event not reached within ${msCap}ms (${label})`))
            }, msCap)
            pm.then((v) => {
                clearTimeout(t)
                resolve(v)
            }, (err) => {
                clearTimeout(t)
                reject(err)
            })
        })
    }

    let runServer = async () => {

        let ms = []

        //pmUpdate1, 第1次定時更新(含存檔)完成之事件
        let pmUpdate1 = w.genPm()

        //預先刪除w-orm-lowdb資料庫
        try {
            fs.unlinkSync('./db.json')
        }
        catch (err) {}

        //optWOrm
        let optWOrm = {
            // url: 'mongodb://username:password@127.0.0.1:27017',
            // db: 'servdata',
            url: './db.json',
            db: 'servdata',
            cl: '',
        }

        //tableNamesExec, tableNamesSync
        let tableNamesExec = ['tabA', 'tabB']
        let tableNamesSync = ['tabA']

        //kpOrm
        let kpOrm = {}
        for (let k in tableNamesExec) {
            let v = tableNamesExec[k]
            let opt = { ...optWOrm, cl: v }
            let wo = new WOrm(opt)
            kpOrm[v] = wo
        }
        // console.log('kpOrm', kpOrm)

        //saveData
        let saveData = async(cl, r) => {

            //w
            let w = kpOrm[cl] //一定要由kpOrm操作, 否則傳kpOrm進去WServWebdataServer會無法收到change事件
            // console.log('saveData cl', cl, r)
            ms.push({ 'saveData before': { cl, data: JSON.stringify(r) } })

            //save
            await w.save(r, { autoInsert: true })
                .then(function(msg) {
                    // console.log('save then', cl, msg)
                    ms.push({ 'saveData after': { cl, data: JSON.stringify(msg) } })
                })
                .catch(function() {
                    // console.log('save catch', cl, err)
                })

        }

        let r

        r = [
            {
                id: 'id-tabA-peter',
                name: 'peter',
                value: 123,
            },
            {
                id: 'id-tabA-rosemary',
                name: 'rosemary',
                value: 123.456,
            },
            {
                id: 'id-tabA-kettle',
                name: 'kettle',
                value: 456,
            },
        ]

        await saveData('tabA', r)
        // console.log('saveData tabA')

        r = [
            {
                id: 'id-tabB-peter',
                name: 'peter',
                value: 123,
            },
            {
                id: 'id-tabB-rosemary',
                name: 'rosemary',
                value: 123.456,
            },
        ]

        await saveData('tabB', r)
        // console.log('saveData tabB')

        //isHold, 為true時第1次更新後不再更新; 由run於前端首輪呼叫全部完成後放行
        let isHold = true
        let release = () => {
            isHold = false
        }

        let n = 0
        let t = setInterval(async () => {
            if (n === 1 && isHold) {
                return
            }
            n++
            // console.log('update tabA', n)
            r = {
                id: 'id-tabA-peter',
                name: 'peter',
                value: `peter-n[${n}]`,
            }
            ms.push({ 'timer update tabA before': n, r })
            await saveData('tabA', r)
            ms.push({ 'timer update tabA after': n, r })
            if (n === 1) {
                pmUpdate1.resolve(true)
            }
            if (n >= 5) {
                clearInterval(t)
            }
        }, 2000)

        let instWConverServer = new WConverhpServer({
            port: 9000,
        })

        let procCommon = async (userId, tableName, methodName, input) => {
            // console.log('procCommon call', tableName, methodName, input)
            let r = await kpOrm[tableName][methodName](input)
            // console.log('procCommon result', r)
            return r
        }

        instWConverServer = new WServWebdataServer(instWConverServer, {
            getUserIdByToken: async (token) => { //可使用async或sync函數
                return 'id-for-admin'
            },
            useDbOrm: true, //開啟資料通道, 此時operOrm、tableNamesExec、authorizeExec為必填
            kpOrm,
            operOrm: procCommon, //procCommon的輸入為: userId, tableName, methodName, input
            tableNamesExec,
            tableNamesSync,
            authorizeExec: async ({ userId, tableName, methodName, input }) => { //可使用async或sync函數, 預設拒絕, 回傳嚴格等於true才放行
                if (userId !== 'id-for-admin') {
                    return false //取不到使用者(空字串)或非允許之使用者一律拒絕
                }
                return methodName === 'select' //此範例只開放前端讀取, 寫入一律拒絕
            },
            kpFunExt: { //接收參數第1個為userId, 之後才是前端給予參數
                uploadFile: async (userId, { name, u8a }) => {
                    // console.log('uploadFile', userId, name, _.size(u8a))
                    ms.push({ 'uploadFile before': { name, size: _.size(u8a) } })
                    // fs.writeFileSync(name, Buffer.from(u8a))
                    ms.push({ 'uploadFile after': { name, size: _.size(u8a) } })
                    // console.log('uploadFile writeFileSync finish')
                    return { name, size: _.size(u8a) }
                },
                add: (userId, input) => {
                    // console.log('add', input)
                    let r = input.pa + input.pb
                    ms.push({ 'kpFunExt add': { input: JSON.stringify(input), output: JSON.stringify(r) } })
                    return r
                },
                //...
            },
            // fpTableTags: 'tableTags-serv-webdata.json',
        })

        //error
        instWConverServer.on('error', () => {
            // console.log('error', err)
        })

        //伺服端就緒(w-conver-hapi 2.1.12起ready恆resolve, 啟動失敗為false)
        assert.strict.equal(await instWConverServer.ready, true, '伺服器已就緒')

        //stop, 由run於前端停止後呼叫
        let stop = () => {
            clearInterval(t)
            instWConverServer.clearBroadcast()
            instWConverServer.clearSync()
            Promise.resolve(instWConverServer.stop()).catch(() => {})
            // console.log('ms', ms)
        }

        return { ms, pmUpdate1, release, stop }
    }

    let runClient = () => {

        let ms = []

        //pmCoreDone, 前端首輪呼叫(core之各呼叫)全部完成之事件
        let pmCoreDone = w.genPm()

        //pmFinal, 前端經同步收到最後一次更新(tabA之peter為peter-n[5])之事件
        let pmFinal = w.genPm()

        //instWConverClient
        let instWConverClient = new WConverhpClient({
            //url: window.location.origin + window.location.pathname,
            url: 'http://localhost:9000',
        })

        //instWConverClient
        instWConverClient = new WServWebdataClient(
            instWConverClient,
            {
                getToken: () => {
                    return '' //Vue.prototype.$store.state.userToken
                },
                getServerMethods: (r) => {
                    // console.log('getServerMethods', r)
                    //Vue.prototype.$fapi = r

                    //$fapi
                    let $fapi = r

                    let core = async() => {

                        //select tabA
                        await $fapi.tabA.select(({ prog, p, m }) => {
                            // console.log('select tabA', prog, p, m)
                        })
                            .then((res) => {
                                // console.log('tabA.select then', res)
                                ms.push({ 'select tabA': JSON.stringify(res) })
                            })
                            .catch(() => {
                                // console.log('tabA.select catch', err)
                            })

                        //select tabB
                        await $fapi.tabB.select(({ prog, p, m }) => {
                            // console.log('select tabB', prog, p, m)
                        })
                            .then((res) => {
                                // console.log('tabB.select then', res)
                                ms.push({ 'select tabB': JSON.stringify(res) })
                            })
                            .catch(() => {
                                // console.log('tabB.select catch', err)
                            })

                        //add
                        ms.push({ 'call add before': '' })
                        await $fapi.add({
                            pa: 1,
                            pb: 2.5,
                        }, ({ prog, p, m }) => {
                            // console.log('add', prog, p, m)
                        })
                            .then((res) => {
                                // console.log('add then', res)
                                ms.push({ 'call add after': res })
                            })
                            .catch(() => {
                                // console.log('add catch', err)
                            })

                        //uploadFile
                        ms.push({ 'call uploadFile before': '' })
                        await $fapi.uploadFile({
                            name: 'zdata.b1',
                            u8a: new Uint8Array([66, 97, 115]),
                        }, ({ prog, p, m }) => {
                            // console.log('uploadFile', prog, p, m)
                        })
                            .then((res) => {
                                // console.log('uploadFile then', res)
                                ms.push({ 'call uploadFile after': res })
                            })
                            .catch(() => {
                                // console.log('uploadFile catch', err)
                            })

                    }
                    core()
                        .catch(() => {})
                        .then(() => pmCoreDone.resolve(true))

                },
                recvData: (r) => {
                    // console.log('recvData', r)
                    //Vue.prototype.$store.commit(Vue.prototype.$store.types.UpdateTableData, r)
                    if (r.tableName === 'tabA' && _.some(r.data, { id: 'id-tabA-peter', value: 'peter-n[5]' })) {
                        pmFinal.resolve(true)
                    }
                },
                getRefreshState: (r) => {
                    // console.log('getRefreshState', 'needToRefresh', r.needToRefresh)
                },
                getRefreshTable: (r) => {
                    // console.log('getRefreshTable', 'tableName', r.tableName, 'timeTag', r.timeTag)
                },
                getBeforeUpdateTableTags: (r) => {
                    // console.log('getBeforeUpdateTableTags', 'needToRefresh', JSON.stringify(r.oldTableTags) !== JSON.stringify(r.newTableTags))
                },
                getAfterUpdateTableTags: (r) => {
                    // console.log('getAfterUpdateTableTags', 'needToRefresh', JSON.stringify(r.oldTableTags) !== JSON.stringify(r.newTableTags))
                },
            })

        //error
        instWConverClient.on('error', () => {
            // console.log('error', err)
        })

        //stop, 由run於前端經同步收到最後一次更新後呼叫
        let stop = () => {
            instWConverClient.clearBroadcast()
            instWConverClient.clearSync()
            // console.log('ms', ms)
        }

        return { ms, pmCoreDone, pmFinal, stop }
    }

    let run = async () => {

        //伺服端就緒後, 待第1次定時更新完成才建立前端, 其取得之tabA即為第1次更新後之值
        let srv = await runServer()
        await withCap(srv.pmUpdate1.then(() => true), 'server: first timer update')
        let cli = runClient()

        try {

            //前端首輪呼叫全部完成後, 才放行第2次以後之定時更新
            await withCap(cli.pmCoreDone.then(() => true), 'client: first round of calls')
            srv.release()

            //等前端經同步收到最後一次更新(伺服端第5次更新後, 經廣播與輪詢送達), 再停止(前端先於伺服端)
            await withCap(cli.pmFinal.then(() => true), 'client: recvData of peter-n[5]')

        }
        finally {
            cli.stop()
            srv.stop()
        }

        let msAll = [{ client: cli.ms }, { server: srv.ms }]
        // console.log('msAll', JSON.stringify(msAll))
        // fs.writeFileSync('./test_servdata.json', JSON.stringify(msAll), 'utf8')
        return msAll
    }

    let res = [{ 'client': [{ 'select tabA': '[{"id":"id-tabA-peter","name":"peter","value":"peter-n[1]"},{"id":"id-tabA-rosemary","name":"rosemary","value":123.456},{"id":"id-tabA-kettle","name":"kettle","value":456}]' }, { 'select tabB': '[{"id":"id-tabB-peter","name":"peter","value":123},{"id":"id-tabB-rosemary","name":"rosemary","value":123.456}]' }, { 'call add before': '' }, { 'call add after': 3.5 }, { 'call uploadFile before': '' }, { 'call uploadFile after': { 'name': 'zdata.b1', 'size': 3 } }] }, { 'server': [{ 'saveData before': { 'cl': 'tabA', 'data': '[{"id":"id-tabA-peter","name":"peter","value":123},{"id":"id-tabA-rosemary","name":"rosemary","value":123.456},{"id":"id-tabA-kettle","name":"kettle","value":456}]' } }, { 'saveData after': { 'cl': 'tabA', 'data': '[{"n":1,"nInserted":1,"nModified":0,"ok":1},{"n":1,"nInserted":1,"nModified":0,"ok":1},{"n":1,"nInserted":1,"nModified":0,"ok":1}]' } }, { 'saveData before': { 'cl': 'tabB', 'data': '[{"id":"id-tabB-peter","name":"peter","value":123},{"id":"id-tabB-rosemary","name":"rosemary","value":123.456}]' } }, { 'saveData after': { 'cl': 'tabB', 'data': '[{"n":1,"nInserted":1,"nModified":0,"ok":1},{"n":1,"nInserted":1,"nModified":0,"ok":1}]' } }, { 'timer update tabA before': 1, 'r': { 'id': 'id-tabA-peter', 'name': 'peter', 'value': 'peter-n[1]' } }, { 'saveData before': { 'cl': 'tabA', 'data': '{"id":"id-tabA-peter","name":"peter","value":"peter-n[1]"}' } }, { 'saveData after': { 'cl': 'tabA', 'data': '[{"n":1,"nInserted":0,"nModified":1,"ok":1}]' } }, { 'timer update tabA after': 1, 'r': { 'id': 'id-tabA-peter', 'name': 'peter', 'value': 'peter-n[1]' } }, { 'kpFunExt add': { 'input': '{"pa":1,"pb":2.5}', 'output': '3.5' } }, { 'uploadFile before': { 'name': 'zdata.b1', 'size': 3 } }, { 'uploadFile after': { 'name': 'zdata.b1', 'size': 3 } }, { 'timer update tabA before': 2, 'r': { 'id': 'id-tabA-peter', 'name': 'peter', 'value': 'peter-n[2]' } }, { 'saveData before': { 'cl': 'tabA', 'data': '{"id":"id-tabA-peter","name":"peter","value":"peter-n[2]"}' } }, { 'saveData after': { 'cl': 'tabA', 'data': '[{"n":1,"nInserted":0,"nModified":1,"ok":1}]' } }, { 'timer update tabA after': 2, 'r': { 'id': 'id-tabA-peter', 'name': 'peter', 'value': 'peter-n[2]' } }, { 'timer update tabA before': 3, 'r': { 'id': 'id-tabA-peter', 'name': 'peter', 'value': 'peter-n[3]' } }, { 'saveData before': { 'cl': 'tabA', 'data': '{"id":"id-tabA-peter","name":"peter","value":"peter-n[3]"}' } }, { 'saveData after': { 'cl': 'tabA', 'data': '[{"n":1,"nInserted":0,"nModified":1,"ok":1}]' } }, { 'timer update tabA after': 3, 'r': { 'id': 'id-tabA-peter', 'name': 'peter', 'value': 'peter-n[3]' } }, { 'timer update tabA before': 4, 'r': { 'id': 'id-tabA-peter', 'name': 'peter', 'value': 'peter-n[4]' } }, { 'saveData before': { 'cl': 'tabA', 'data': '{"id":"id-tabA-peter","name":"peter","value":"peter-n[4]"}' } }, { 'saveData after': { 'cl': 'tabA', 'data': '[{"n":1,"nInserted":0,"nModified":1,"ok":1}]' } }, { 'timer update tabA after': 4, 'r': { 'id': 'id-tabA-peter', 'name': 'peter', 'value': 'peter-n[4]' } }, { 'timer update tabA before': 5, 'r': { 'id': 'id-tabA-peter', 'name': 'peter', 'value': 'peter-n[5]' } }, { 'saveData before': { 'cl': 'tabA', 'data': '{"id":"id-tabA-peter","name":"peter","value":"peter-n[5]"}' } }, { 'saveData after': { 'cl': 'tabA', 'data': '[{"n":1,"nInserted":0,"nModified":1,"ok":1}]' } }, { 'timer update tabA after': 5, 'r': { 'id': 'id-tabA-peter', 'name': 'peter', 'value': 'peter-n[5]' } }] }]
    it(`should return ${res} when test`, async function() {
        let r = await run()
        let rr = res
        assert.strict.deepEqual(r, rr)
    })

})
