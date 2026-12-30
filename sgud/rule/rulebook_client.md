# 規則帳本:前端設定、同步、停止與恢復

本檔為 `rulebook.md` 之分冊(2026-12-26 起,只搬移),總說明與〈分冊索引〉見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依〈分冊索引〉找到所在之檔.

### R12 前端之設定檢查與同步時序

- 規則:⓪instWConverClient 須具 emit、on、execute 與 removeListener 或 off 各函數(可為繼承而來,判定與三則訊息之分界見 R57),違反即於建構任何元件之前依序拋 `instWConverClient is not an effective object`／`instWConverClient is not an EventEmitter`／`instWConverClient.execute is not a function`(與 w-serv-broadcast 前端同訊息,1.1.8 起其亦於建構時檢查 on;removeListener 或 off 為本套件停止時移除監聽所需,2026-10-13 第六輪加;本套件之檢查須先於 WSyncWebdataClient 之建構,且先於 opt 之檢查);不改用 evem(前端無 execute 即無法輪詢);①getServerMethods、recvData 必須為函數,getToken 有給須為函數,違反即於建構任何元件(含輪詢)之前拋 `invalid opt.<名>: must be a function`;getRefreshState、getRefreshTable、getBeforeUpdateTableTags、getAfterUpdateTableTags 給了而非函數者視為未給,取預設(R2〈取預設之鍵〉);①'執行環境須內建 AbortController(本套件之 acSelf 與 w-serv-broadcast 1.1.9 起之輪詢中止皆需要),缺者於 opt 之檢查之後、建立 acSelf 與建構任何元件之前拋 `AbortController is not available`(與 w-serv-broadcast 1.1.9 前端同訊息;2026-10-13 第七輪,配合 1.1.9);②函數清單綁定完成前略過同步廣播,綁定後 core 以 `[sys:getTableTags]` 取得當下全部時間戳;③refreshTable 之失敗路徑(缺表、缺 select、select 失敗)一律 `input.pm.reject(...)`:缺表／缺 select 以固定字串 `can not find table operations`／`can not find table operation select`(不帶表名,同一事件已有 `tableName`),select 失敗以原拒絕值;由 w-sync-webdata 發出一則 `{msg:'can not get table data: <表>', err, tableName, timeTag}` 之 error 並不推進該表時間戳,本套件不另發 error;禁止以 `resolve([])` 結束失敗;重取之處置見 R32、R33(未得到回覆者另記為待重取);④使用端回呼一律經 `callHook`(同步拋錯與 `async` 回呼之拒絕皆經 `failHook`:運作中改發 error、停止後改診斷輸出,依失敗到達時是否已停止判定;不等待其 Promise,不中斷同步;停止後不呼叫,見 R14);⑤`updateTableTags` 之回傳 promise 接 catch(w-sync-webdata 1.1.7 起恆 resolve,保留為防禦).
- 理由:⓪原於未給時印「改用事件物件」並改建 evem,w-serv-broadcast 1.1.7 起其前端於建構時檢查 execute 而拋下層訊息,此時 WSyncWebdataClient 已擴充傳入之物件;無 on 者則於 w-serv-broadcast 前端啟動輪詢後才在註冊監聽時拋 TypeError,殘留輪詢計時器(2026-10-13 探針實測,1.1.7);下層之檢查須全數前移至本套件建構任何元件之前(1.1.8 起下層亦於建構時檢查 on,但 WSyncWebdataClient 先擴充之事實不變,前移仍必要).①'w-serv-broadcast 1.1.9 起其前端於建構時檢查 AbortController(其 `src/WServBroadcastClient.mjs:67-70`),若只靠它,缺者會在 WSyncWebdataClient 擴充傳入之物件之後才拋;本套件之 acSelf 雖已先 `new AbortController()` 而以 ReferenceError 擋在前面(無副作用),訊息與下層不一致——依 ⓪ 同一原則改為同訊息之明確檢查;置於 opt 之檢查之後,使設定錯誤之訊息不被環境錯誤蓋過(同 2026-10-13 獨立審查 R14 之理由).②改為 reject 後早到之廣播不再遺失資料,閘門改為避免綁定前之無謂請求與 error(原理由:以空資料結束會記下時間戳而綁定後不再重抓,三位審查者實測);③w-sync-webdata 1.1.7 起每表之等待恆 resolve、批次必發 afterUpdateTableTags,reject 不會中斷同步(1.1.6 之 `Promise.all(pms)` 直接等原始 pm,reject 會使整批中斷,此即原碼 `resolve([])` 之理由);以空資料結束則會清空前端該表並記下時間戳,到該表下次變動前不重抓(對標 TanStack Query、SWR:失敗保留舊資料另報錯).
- 單一擁有者:`src/WServWebdataClient.mjs`.
- 盤點:`git grep -n "isBound\|callHook\|emitError" -- src/WServWebdataClient.mjs`;`git grep -n "input.pm.resolve(\[\])\|input.pm.reject(" -- src/WServWebdataClient.mjs`(前者應為 0,後者 4 處:缺表、缺 select、停止〔`msgStop`〕、select 失敗).
- 測試:`test/unit-WServWebdataClient.test.mjs` 全部;①' 見 `test/unit-WServWebdataClientAbort.test.mjs`〈建構檢查〉(刪除全域 AbortController 後建構:設定錯誤仍先拋 `invalid opt.getServerMethods: must be a function`,設定正確時拋 `AbortController is not available` 且通訊物件未擴充、未啟動輪詢;修前碼配 w-serv-broadcast 1.1.9 紅在通訊物件已被擴充,只有 `new AbortController()` 之版本紅在訊息為 `AbortController is not defined`).

### R13 釋放(停止與建構之執行期異常)

- 規則:①Sync 於掛 kpOrm 監聽並註冊 changeTableTags 成功後、寫時間戳檔之前,包裝實例之 `clearSync`:先移除本套件掛於 kpOrm 之 change 監聽與掛於通訊物件之 changeTableTags 監聽(只移除自己掛的,使用端既有之監聽保留;後者 2026-10-13 第六輪依獨立審查 F4 加),再呼叫 w-sync-webdata 之 clearSync(取消待推播、未落檔者寫入、之後不作用);可重複呼叫.②回滾與釋放共用 `removeListeners`(`src/removeListeners.mjs`,紀錄為 `{ev, name, h}`,依序試 removeListener、off,失敗略過;前端停止移除通訊物件上之監聽亦用之,見 R14).③WServWebdataServer 建構之執行期異常 catch 依序 `clearBroadcast()`、`clearSync()` 再拋錯.④`useDbOrm` 為 true 者一律包裝(含建構時未啟用同步者:其後可加入同步表,R31;2026-12-25 前未啟用時不包裝).⑤前端之建構步驟(兩個下層、包裝停止函數、9 個監聽)各經 `build`:途中拋錯時先呼叫本次建構所產生之 clearBroadcast 與 clearSync(停止輪詢計時器、移除已掛之監聽)再拋出原錯誤;建構前即存在於通訊物件之停止函數屬先前實體,不呼叫;收尾本身拋錯者略過(2026-12-24;原遺留輪詢計時器而無從停止).
- 理由:w-sync-webdata 1.1.7 之 clearSync 文件明載「上層掛於ORM等外部物件之監聽須由上層自行移除」「重建前須先呼叫clearSync」;掛的人負責移除(對標 VS Code IDisposable、RxJS unsubscribe).包裝裝在寫檔之前,使其後之異常(實務上 initTableTags 不拋錯,屬防禦)亦可經 clearSync 釋放.
- 單一擁有者:`src/WServWebdataServerSync.mjs`(包裝);`src/removeListeners.mjs`(容錯移除,2026-10-13 第六輪自 Sync 移出供前後端共用);`src/WServWebdataServer.mjs`(catch);`src/WServWebdataClient.mjs` 之 `build`(前端).
- 盤點:`git grep -n "removeListeners\|clearSync" -- src`;`git grep -n "build(" -- src/WServWebdataClient.mjs`(自 WSyncWebdataClient 之建構至全部監聽註冊完成,可能拋錯之步驟皆在其內).
- 站點:Sync 之回滾與包裝(已套);WServWebdataServer 之 catch(已套);w-serv-broadcast 掛於傳入事件物件之 execute 監聽與在線偵測(由其 clearBroadcast 移除與釋放,1.1.7 起;1.1.8 起停止後不再派發其事件,含已排定者,補發 clientLeave 以已送達之 clientEnter 為準);Exec 之 execute 監聽(刻意不移除:不可以同一事件物件重建,見 L8);本機 7 個 w-orm-*(level、lmdb、lowdb、mongodb、postgresql、reladb、mdb)皆回傳 eventemitter3 實例,具 removeListener(2026-10-13 讀碼).
- 測試:`test/unit-WServWebdataServer.test.mjs`〈釋放〉;前端見 `test/unit-clientHook.test.mjs`〈建構途中拋錯之收尾〉.

### R14 前端停止(clearBroadcast、clearSync)後本套件不再作用

- 規則:①前端之監聽(openOnce、open、missed、broadcast、refreshState、refreshTable、getData、beforeUpdateTableTags、afterUpdateTableTags 共 9 個)一律經 `on` 註冊並記錄;於建構下層(WSyncWebdataClient、WServBroadcastClient)之後、註冊監聽之前包裝回傳物件之 `clearBroadcast`、`clearSync`:先設 `isStopped = true`、以 removeListeners 移除已記錄之監聽,再呼叫下層同名函數;任一被呼叫即停止本套件,可重複、依任意順序呼叫;兩者不互相連帶呼叫.②停止後本套件不再呼叫任何使用端之函數(各回調與 getToken)、不再發 error、不再送出自身之請求:callHook 不呼叫;emitError 不發;core 於 bindFuncs 之後(含於 getServerMethods 內停止)不再取時間戳;updateSyncTable 不交付同步;於同一次派發中已停止者(監聽雖已移除仍走完該次,eventemitter3 依派發開始時之清單;例如使用端之監聽先於本套件註冊而於其中停止)openOnce 不啟動、refreshTable 不送出 select 而以字串 `'stopped by clearBroadcast or clearSync'` reject;本套件自身之請求(取得函數清單、時間戳、同步表之 select,一律以 `genSelf` 所建之物件為 this 呼叫 executeShell 所建之函數,每次請求各一個)於等待 getToken 期間已停止者不送出,以同一字串 reject;**已交給通訊物件者一併中止**(2026-10-13 第七輪):於建構檢查之後、建構下層之前建立本實體專用之 AbortController(`acSelf`),本套件自身之請求以 `execute(func, input, fprog, { signal: acSelf.signal })` 送出,使用端之 `$fapi` 給 undefined;兩包裝於 `isStopped = true` 之後、移除監聽之前呼叫 `acSelf.abort(msgStop)`.停止之拒絕值一律為常數 `msgStop`(`'stopped by clearBroadcast or clearSync'`):等待 getToken 期間停止、refreshTable 內停止與中止之 reason 三處同值.③通訊物件支援 opt.signal(w-conver-hapi ≥2.1.8)時,停止時在途之本套件請求被中止:通訊物件不再為其重試、不再發出其各次嘗試失敗之 error、不再印重試訊息、不再為其呼叫通訊物件之 getToken,以 msgStop 拒絕(執行環境不支援 `abort(reason)` 者由 w-conver-hapi 補 name 為 AbortError 之錯誤),core 經 emitError(已停止)結束而不綁定;中止前已發出之 error 不收回,伺服端已開始之處理照常完成而結果忽略.不支援者(w-conver-hapi ≤2.1.7、w-conver-ws、w-conver-socketio 之 execute 只收 3 參數)忽略第 4 參數:停止前已交給它之請求照常結算而結果忽略(停止後才回到之函數清單不綁定;取時間戳成功不交付同步、失敗不發 error),其重試與逐次 error 照常(L17).④使用端自行呼叫之函數($fapi)不受停止影響(仍呼叫 getToken、不帶 signal,照常完成或依通訊物件之重試失敗).⑤停止前已被呼叫之回調於停止後才拋錯者,改以診斷輸出(經 `diag`,R18)`console.error('[w-serv-webdata] callback error after stop', { hook, errType, errCode })` 輸出(webdata-run01 起預設不含錯誤原文;原為 `(標籤, err)`,還原用 `logDetail: true`).⑥只呼叫其一時,另一下層依其自身規則:只 clearBroadcast 時,停止時在途之同步表 select 被中止(通訊物件支援 opt.signal 者),w-sync-webdata 以 msgStop 為 err 發一則帶表名之 error(使用端無 error 監聽者時為其 console.error;業主 2026-10-13 裁示 Q1 接受此行為改變);不支援者,停止前已送出之 select 於停止後失敗時由其以原失敗值發 error;w-sync-webdata 停止後才派發之取資料因無監聽者由其以 `no listener for event[refreshTable]` 結束並發 error;只 clearSync 時輪詢續行.⑦兩者皆呼叫後可於同一通訊物件重建(新實體有自己之 acSelf,不受舊實體之中止影響);只呼叫其一即重建時,未停止之下層仍屬舊實體而與新實體並存(舊輪詢無從停止、或舊實體在途之結果進到新實體),不支援.⑧本套件自身之請求之身分以 `selfs.has(this)` 判定,同步表之 select 取自交給使用端之物件(getServerMethods 所提供者);使用端替換其函數而未保留 this 者,該表之同步請求不再視為本套件之請求(停止時不中止、等待 getToken 期間停止仍送出、未得到回覆時不自動再取),JSDoc 載明而不改碼(業主 2026-10-13 裁示 Q6 (a):內部函數表會使使用端刻意替換之 select 被同步忽略).
- 理由:下層停止後皆不再派發事件(w-serv-broadcast 1.1.8 之 clearBroadcast 含已排定與在途之輪詢結果,1.1.9 起並以其自身之 AbortController 中止在途之輪詢請求;w-sync-webdata 1.1.7 之 clearSync 含在途之取資料結果),本套件原無停止狀態,停止前已啟動之 openOnce 流程於停止後照常呼叫 getServerMethods、發 error、續送請求(w-serv-hapi 之 `建議w-serv-webdata修正.md` 實測一、二;2026-10-13 記憶體測試、真 HTTP 與經 w-serv-hapi 實跑皆重現).移除監聽:掛的人負責移除(同 R13);下層皆允許停止後於同一事件物件重建(兩者 JSDoc「重建前須先呼叫 clear…」),舊實體之監聽若留著會先於新實體處理同一事件——修正前舊實體之回調於重建後照常被呼叫、請求加倍;只加閘門而不移除時,舊實體之 refreshTable 監聽先註冊而以字串拒絕新實體之取資料,新實體同步失敗(2026-10-13 探針實測).等待 getToken 者不送出:請求尚未交給通訊物件,送不送是本套件之選擇;送出則伺服器已停時與建議書實測二同型(獨立審查 F5).停止後回調拋錯改 console.error:停止後不發 error,但使用端程式之錯誤不可無聲(同 w-serv-broadcast 1.1.8 之 genEeEmit;獨立審查 F2).任一觸發:同 w-serv-hapi 前端「等待 token 期間呼叫任一即取消」.不互相連帶:停止本套件與停止下層是兩件事——部分停止時本套件已停止,未被停止之下層依其自身文件繼續(例如只 clearSync 時 w-serv-broadcast 之輪詢與使用端自掛之 broadcast 監聽照常),本套件不代為停止,以免改變下層各函數之語意;文件規定停止時兩者皆呼叫(原載「部分停止不是支援之續行模式」與「保留各自之文件語意」並列而被獨立審查 F8 指為矛盾,2026-10-13 改寫為此).④對稱伺服端:停止廣播與同步後資料通道照常至通訊服務停止.中止(②③,2026-10-13 第七輪):w-conver-hapi 2.1.8 起前端之 execute 接受 opt.signal(其 `src/WConverhpClient.mjs` @returns 之「中止」段),L17 之前提(無中止能力)消失(E22 作法);真 HTTP 實測取時間戳在途時停止,中止前停止後 4 則 error、約 11 秒才結束,中止後 0 則、2-3 毫秒(`建議w-serv-webdata調整.md` 之審計 run01).每實體一個 controller:本套件之請求同生同滅,重建者另有自己的;共用一個 signal 不累積監聽(w-conver-hapi 每次呼叫掛 1 個、結束即移除;Node 24 實測 30 個並發無警告,Node 文件載 AbortSignal 預設不警告),每請求各一個(P2)無可觀察之益處.建立於建構檢查之後:缺 AbortController 之環境不蓋過設定檢查之訊息(獨立審查 R14).reason 用既有停止字串:同一語意同一值(業主裁示 Q2);不在 catch 以停止狀態改寫拒絕值(P1n),否則不支援 opt.signal 之通訊物件於停止後之真實失敗被改寫(既有測試即紅).使用端之 `$fapi` 不中止:可為寫入,中止即「結果未知」;同 TanStack Query 未使用 signal 者照常完成.對標見〈對標摘要〉.
- 單一擁有者:`src/WServWebdataClient.mjs` 之 `isStopped`、`acSelf`、`msgStop`、`on`、`selfs`、`stopsToken`(等待 token 期間停止者立即結束,R34);閘門 14 處:emitError、`failHook`(回調拋錯與拒絕之共同收尾,停止後改由 `diag` 以 console.error 輸出)、callHook 入口、waitToken 於建立時限之計時器前(限本套件之請求;於 getToken 之內停止者,R34 ⑥)、executeShell 於取得 token 後(限本套件之請求)、bindFuncs 之發出 addServerMethods 前、updateSyncTable、loadFuncs 之綁定前、load 於三次等待之後各 1、reload 入口、reload 之再做一次前、refreshTable 之 select 前(皆為「呼叫使用端函數／發 error／送出本套件之請求」之前一刻);中止 1 處:兩包裝內之 `acSelf.abort(msgStop)`;移除用 `src/removeListeners.mjs`.
- 盤點:`git grep -n "isStopped" -- src/WServWebdataClient.mjs` → 程式碼 16 行(宣告 1、設定 1、閘門 14;註解提及者另計);`git grep -n "acSelf" -- src/WServWebdataClient.mjs` → 程式碼 3 處(宣告、abort、execute 帶 signal);`git grep -n "stopped by clearBroadcast" -- src` → 只有 `msgStop` 之定義 1 處(JSDoc 另提及);`git grep -n "genSelf()" -- src/WServWebdataClient.mjs` → 2 處(`callSys`〔取得函數清單、時間戳〕、select);`git grep -n "\.execute(" -- src/WServWebdataClient.mjs` → 1 處(executeShell,本套件請求之單一出口);`git grep -n "instWConverClient.on(" -- src/WServWebdataClient.mjs` → 只有 `on` 內 1 處與 JSDoc 範例 1 處(新增監聽一律經 `on`);新增任何呼叫使用端函數、發 error 或送出本套件請求之處,須經 callHook／emitError、以 `genSelf` 所建之身分呼叫或自行檢查 isStopped.
- 站點:上列(已套);停止前已交給通訊物件之本套件請求(已套,2026-10-13 第七輪:以 acSelf 中止;通訊物件不支援 opt.signal 者仍依其重試,L17);使用端自行呼叫之函數(刻意不套:④);使用端替換 getServerMethods 所給物件之函數(刻意不套:⑧,文件載明);使用端自己掛於回傳物件之監聽(例如 error,刻意不移除:非本套件所掛).
- 測試:`test/unit-WServWebdataClient.test.mjs`〈停止〉共 15 條(R50 12、R52 1、R55 1、R56 1;另 R51 1 條為伺服端第 9 點之半停止,見 L16;「select 在途」一條含 4 子情境、「等待 getToken」一條含 2 子情境),用 `linkCtl`(不支援 opt.signal 之通訊物件),各條另斷言 getToken 之呼叫次數(nToken)使每一閘門皆可觀察;〈設定檢查〉R54 驗 removeListener/off.`test/unit-WServWebdataClientAbort.test.mjs`(2026-10-13 第七輪):以 `linkSig` 驗中止(本套件請求帶 signal 而 `$fapi` 不帶、停止當下即中止(兩者/只其一)、只 clearBroadcast 時 select 被中止之 error、取函數清單在途、`$fapi` 照常、重建),以 `linkCtl` 驗先於本套件註冊之使用端 broadcast/getData 監聽內停止(守 updateSyncTable、callHook 入口兩閘門,不依賴晚到之請求).`test/api-clientStop.test.mjs`(真 HTTP,埠 9001,前端於子行程):停止後通訊物件之 error 0 則、無重試訊息、停止後在途請求皆已中止且不殘留計時器而行程自然結束(原『500ms 內』牆鐘門檻於 2026-10-29 改結構指標,見 R19 ⑦;取時間戳在途、select 在途;取得函數清單後即停止與 `$fapi` 照常為行為鎖定).變異測試:2026-10-13 第六輪(`tmp/upd118/review/mut.mjs`)拿掉任一閘門、移除監聽、SELF 檢查、console.error 分支、建構檢查或 callHook 之 isfun,皆至少一條紅;第七輪重跑結果見〈測試對照〉下之紀錄.

### R22 首輪輪詢之時點與 token 就緒(w-serv-broadcast 1.1.84 起建構後立即輪詢)

- 依據:w-serv-broadcast 1.1.84 之前端於建構子回傳後之計時器階段即輪詢一次(其 `src/WServBroadcastClient.mjs` 之 `tFirst`),首輪即呼叫本套件交下之 `getToken`(R17 ⑥);原首輪於滿一個週期(2000 ms)後,token 在此期間備妥者不受影響,現須於建構時備妥.
- 規則:
  - ①使用端使首輪帶得出 token 之兩法(皆不改本套件行為):token 備妥後才建構前端;或 `getToken` 回傳於 token 備妥時才 resolve 之 Promise(下層於前一輪未結束時略過其後輪詢,故等待期間不發任何輪詢;等候逾 `tokenTimeoutMs` 者該輪失敗而發一則 error,下一輪重新呼叫,R34).
  - ②首輪帶空字串時依 R17 之既有規則:反查拋錯／reject,或嚴格設定 → 首輪拒一次(不綁定),下一輪放行;公開且反查空字串得匿名、有效 token 得非空 userId → 首輪匿名放行並綁定,**下一輪帶 token 即放行並改綁**(R17 ③),其間之廣播照常取得(2026-12-24 起;原被拒至匿名綁定之在線逾時,約 10 秒);反查恆回空字串 → 無影響.
  - ③首輪仍以當時之 token 立即送出,本套件不延後首輪、不於 token 備妥時補送;要首輪即為已驗證身分者依 ①.
- 單一擁有者:`src/WServWebdataClient.mjs`(`getToken` 原樣交下)、`src/genPollingGate.mjs`(綁定);JSDoc(`opt.getToken`、genPollingGate 檔頭)與 README〈Upgrade Notes〉載明.
- 測試:`test/unit-firstPollToken.test.mjs`(6 條:匿名綁定後下一輪即放行且其間之變更送達、反查恆匿名、反查 reject、嚴格設定、`getToken` 回傳 Promise、建構時已就緒),情境輔助 `test/tools/firstPollScenario.mjs`;首輪時點以事件定義(第 1 輪結果之前／之後),同一情境於 w-serv-broadcast 1.1.83 與 1.1.84 得同一結果(兩版各實跑).

### R31 執行中加入資料表(伺服端 `addTables`)

- 依據:裁定 2026-12-25;建表、授權規則與畫面屬使用端,本套件只負責表操作、同步清單與前端綁定.
- 規則:
  - ①形式:掛於 `WServWebdataServer` 回傳物件之同步函數,無回傳值,參數為物件,鍵名同建構時之選項(位置參數之第二個漏給時會靜默成為不同步).方法清單與授權沿用建構時之設定,不得另給.
  - ②檢查與建構時為**同一組函數**:清單讀法 `readNames`(`tableNamesExec` 一律經其包裝 `readTableNamesExec`,建構時、直接建構 Exec 時與執行中加入時之訊息逐字相同)、函數名 `checkFuncNames`(以「既有加新增」之全部表名檢查)、同步表 `checkTablesSync`.差異只有兩處:kpOrm 之實體只查新增之同步表(於呼叫當下讀取建構時所給之同一物件);kpOrm 為空物件者仍逐表檢查而拋錯(建構時視為不需同步),不可靜默不同步.兩鍵由**原輸入**直接讀取(同建構時,每鍵一次):不得由列舉所得之複本讀取,否則列舉即拋錯者與不可列舉之鍵會當成未給而靜默不加入;未宣告之鍵另由 `rest` 之複本依建構時之 `debug`、`funLog` 提示.
  - ③**全部通過才生效**,三段依序:讀取與檢查(不改變狀態)→ 產生時間戳並掛監聽(`prepare`,呼叫使用端之 `genTag` 與實體之 `on`,任一失敗即移除本次所掛者)→ 生效(`commit`,不呼叫使用端之函數;表操作先於時間戳,使取得新表時間戳之前端必已能取得其函數名).失敗時函數清單、時間戳、時間戳檔與監聽數皆與呼叫前相同.生效前收到之 `change` 不作用.
  - ④已加入者略過(不重掛監聽、不改時間戳);原只有表操作者可其後加入同步;建構時沒有同步表者亦可.既有各表之時間戳不因加表而改變.
  - ⑤固定訊息三則:`useDbOrm` 不為 true、停止後(`clearBroadcast` 或 `clearSync` 任一)、執行中再次呼叫.使用端可於 `genTag` 或 `on` 內停止,故於兩者之後各再檢查一次(`genTag` 內停止者不再呼叫實體之 `on`).只有使用端程式所拋之外來值經 `diag.err` 遮罩,於呼叫處以 `callUser` 為之;本套件之固定訊息原樣拋出(R18 #27、#28);讀取 `kpOrm` 各表之實體而拋錯者為該表不合,拋固定訊息,原錯誤只由診斷輸出(R18 #11、#25).
  - ⑥生效後廣播恰一則 `{ mode: 'syncFuncs' }`,**不含表名**(廣播給全部在線者,不得藉此列出表名);沒有任何新增者不廣播.`syncFuncs` 與 `syncKpTable` 為本套件保留之 `mode`.
  - ⑦`clearSync` 一併移除其後加入者之監聽(R13);不提供移除資料表.
- 單一擁有者:`src/WServWebdataServer.mjs` 之 `addTables`(順序、停止與再次呼叫之檢查、廣播);`src/WServWebdataServerExec.mjs` 之 `planTables`(表操作);`src/WServWebdataServerSync.mjs` 之 `planTables`(同步).後兩者以內部選項 `recvPlanTables` 交出,不對外.
- 盤點:`git grep -n "recvPlanTables\|planTables" -- src`;`git grep -n "syncFuncs" -- src`(可執行行:伺服端廣播 1、前端判斷 1);`git grep -n "callUser" -- src`(`WServWebdataServer.mjs` 定義 1、使用 2:`genTag`、交給 Sync;`WServWebdataServerSync.mjs` 使用 1:`listen` 之 `changeTableTags`,其餘為內部選項之讀取與預設);`git grep -n "readTableNamesExec(" -- src`(定義 1、呼叫 2:Exec 之 `parseOpt`、`addTables`);`git grep -n "checkFuncNames(\|checkTablesSync(" -- src`(各為定義 1、呼叫 2).
- 測試:`test/unit-addTables.test.mjs`;`test/api-addTables.test.mjs`.

### R32 前端之重取:函數清單與時間戳

- 規則:
  - ①觸發:廣播 `mode` 為 `syncFuncs`(R31 ⑥),或 w-serv-broadcast 前端之 `missed`(廣播可能遺失:伺服端重新啟動、離線過久、回覆於途中遺失).遺失者可能含資料變更與加表之告知,故不論何者皆取全部.
  - ②步驟(`load`,首次與其後同一段程式):取函數清單 → 綁定 → 有新增者發事件 `addServerMethods`(`{ names }`)→ 取時間戳 → 交付同步.
  - ③`getServerMethods` **恰呼叫一次**(使用端常於此回呼做一次性之初始化,重複呼叫可能使使用中之畫面重置);其後補綁於同一物件,既有成員(含使用端已替換或刪除者)一律不動;與既有成員衝突者略過並發一則 error(同名一次);伺服端已無之函數不移除.
  - ④一次只有一個在途;在途期間再觸發者(不論幾次)於結束後恰再做一次.
  - ⑤在途或待重取期間,已認得之表照常同步,不認得之表略過而不發 error(由其後之取時間戳涵蓋).**不得以暫停全部同步實作**:函數清單取得失敗時,已認得之表會漏掉那一則變更.
  - ⑥時間戳之回覆含不認得之表者(兩次請求之間伺服端才加入),再取一次函數清單後才交付;仍不認得者依 R12 ③ 發 error.
  - ⑦取時間戳在途期間已由廣播交付之表,時間戳不同者以廣播為準:較舊之回覆會使該表進行中之取資料失效而留下舊資料;回覆較新者其後必另有廣播.
  - ⑧停止後不重取、不發事件,在途者以 `acSelf` 中止(R14).
- 單一擁有者:`src/WServWebdataClient.mjs` 之 `reload`、`load`、`bindFuncs`;`src/funcPath.mjs` 之 `addFuncByPath`.
- 盤點:`git grep -n "reloadAll()\|reload()\|await load()" -- src/WServWebdataClient.mjs`(把已送出者標為須重取之 `reloadAll` 呼叫 3 處:openOnce、missed、`syncFuncs`,R33 ⑦;`reload` 呼叫 4 處:`reloadAll` 內、輪詢成功〔`reloadPending`〕、open、其他廣播;`load` 之呼叫 1 處);`git grep -n "'getServerMethods', getServerMethods" -- src`(1 處).
- 測試:`test/unit-clientReload.test.mjs`〈補綁與同步〉〈在途〉〈停止〉;`test/api-addTables.test.mjs`.

### R33 函數清單、時間戳與同步表資料未取得時之恢復

- 規則:
  - ①**未得到伺服端之回覆**者(傳輸失敗、取得 token 失敗或逾時、回覆缺 `state`)發一則 error 並記為待重取.無在途者於下一次**輪詢成功**、`open`(再次連線)、`missed` 或收到任何廣播時再做(連續未完成者之間隔見 ⑧);輪詢成功時另有在途者不另做,待其後之輪詢成功.本套件不自行計時重試.首次取得者同樣適用,成功時才首次呼叫 `getServerMethods`.
  - ②適用於**本套件自身之三種請求**:函數清單、時間戳、同步表之 `select`(以 `genSelf` 所建之身分呼叫者).`select` 不單獨重試,而由重取之時間戳使未推進之表重新取資料(R12 ③).不會自動取得者有二類,文件分開載明:(a)使用端自行呼叫者,與使用端以未保留 `this` 之函數替換之 `select`(R14 ⑧):其失敗**不記為待重取**,不引起重取;替換 `select` 者待下一次時間戳廣播,惟因其他原因重取時一併再取(不知伺服端有無回覆,故不列為已被拒絕).(b)`[sys:getTableTags]` 被拒絕之前端(無權取得時間戳):其同步表之 `select` 未得到回覆者**照常記為待重取**,其後重取函數清單與時間戳各一次而再得一則 `permission denied`;得不到時間戳,故該表不因此再取,待下一次時間戳廣播.
  - ③**伺服端已回覆而拒絕**者(例如 `permission denied`)只發 error,不因輪詢成功、`open` 或廣播重試,亦不因其他項目之重取而再取同一時間戳(⑦);`missed`、`syncFuncs` 時照取(身分或權限可能已改變).
  - ④函數清單被拒而已綁定者,仍取時間戳.
  - ⑤首次之 `open` 與 `openOnce` 屬同一則輪詢回覆,不作為再做之觸發.
  - ⑥恢復後不再多取.同一則輪詢回覆同時為 `open` 與 `missed` 而有待重取者,至多再多取一次.重取在途時另有取資料未得到回覆者,由該次重取之時間戳再取,取得後不再多做.
  - ⑦**重取不得重抓未失敗之表**:交付時間戳前,略過「時間戳與該表最後送出者相同,且未標為須重取」而符合下列任一者:該次取資料仍在途;伺服端已就該時間戳回覆拒絕.該請求未得到回覆而結束時解除.**須重取之標記逐表記錄**:首次連線、`missed`、`syncFuncs` 觸發當下,把已送出之各表取資料標為須重取(可能換了伺服端或權限;不論在途或已被拒絕,在途而於交付前才被拒絕者亦同,於交付前已取得者不再取),該表其後再送出即解除,由重取或廣播所起皆然.故該次重取自身未得到回覆或被拒絕者,標記留至該表再送出為止;觸發之後才送出者不重送(首次連線時尚無已送出者,故首次取時間戳期間由廣播送出者皆不重送);觸發時正在重取者,已送出之表於該次交付時重送一次,結束後所再做者不再送.同一時間戳先後送出數次者,任一取得即為已取得,其餘結果只認最後送出者;其間曾交付不同時間戳者,前一次之結果不再代表該表之現況.略過者亦不列於該次交付(`getBeforeUpdateTableTags` 等所得之時間戳).
  - ⑧**連續未完成者遞減**:同一批未完成項目連續重取 n 輪仍未完成者,隔 min(2^(n-1), 32) 次成功之輪詢才再做(首次失敗後於下一次成功即再做,不延後).項目自未得到回覆起至得到回覆為止皆為未完成,已再送出而仍在途者不視為新的.歸零:全部完成;出現新的未完成項目;`open`、`missed`、`syncFuncs`.間隔大於 1 次時不因一般廣播提前(廣播頻繁時等於不隔).不設計時器與選項.
- 為什麼不重抓未失敗之表:w-sync-webdata 對未推進之表一律重新取資料,不分辨在途者.慢速連線下只要一表失敗即把其餘下載中之表重抓一遍,流量加倍,可能使全部之表循環逾時而一表都取不到;另一表持續失敗時,較慢之表在途數逐輪累積.
- 為什麼以逐表之標記而不以「下一次重取全部交付」之旗標表示:旗標至交付才消耗,取時間戳被拒絕者會一直留到其後無關之重取;且分不出觸發之後才由廣播送出者.兩者皆把下載中之表重抓一遍,與上一條同樣使慢速連線循環逾時.
- 為什麼要遞減:伺服端必然失敗之查詢(結果無法序列化、逾時之大表)在前端與傳輸失敗無從分辨,每次再做皆為一次整表查詢.
- 為什麼觸發須含輪詢成功:`open` 只於前一輪**失敗**後再成功時才發出.輪詢一直成功而只有其他請求失敗(例如中間設備只中斷某一回應)時,不會再有 `open`;其後沒有寫入即沒有廣播,前端便停在未取得之狀態.
- 限制:重取之某一請求懸置時,至該請求結束前不另做(L28).
- 單一擁有者:`src/WServWebdataClient.mjs` 之 `executeShell`(分辨有無回覆,記於該次請求之身分 `selfs`)、`markLost`／`markDone`(未完成之項目與輪數)、`getGap`(間隔)、`kpSel`／`isHeld`／`endSelect`(各同步表最後一次取資料)、`reloadAll`(標為須重取,`isRedo`)、`reloadPending`(輪詢成功,由 `onTrace` 之包裝呼叫,R19 ①).
- 盤點:`git grep -n "isPending = " -- src/WServWebdataClient.mjs`(宣告 1、`markLost` 記入 1、`markDone` 於全部完成時清除 1、`load` 開始時清除 1);`git grep -n "getGap()\|isHeld(" -- src/WServWebdataClient.mjs`(`getGap` 2 處:輪詢成功、一般廣播;`isHeld` 1 處:`load` 之交付);`git grep -n "isRedo" -- src/WServWebdataClient.mjs`(可執行行 3:`isHeld` 讀取、`reloadAll` 標記、`refreshTable` 送出時解除).
- 測試:`test/unit-clientReload.test.mjs`〈未得到回覆者之恢復〉〈停止〉;`test/unit-clientReloadPace.test.mjs`(⑦⑧,假時鐘,含共用頻寬之慢速連線);`test/api-addTables.test.mjs`(真實傳輸,只切斷指定函數之回應,其後不寫入);`test/unit-trace-client.test.mjs`.

### R34 前端取得 token 之時限(`opt.tokenTimeoutMs`)

- 規則:①`getToken` 回傳 Promise 者每次限時,預設 10000 毫秒,可給 1 至 2147483647 之整數(型別不對者取預設,R2);讀法、預設與訊息同 w-serv-broadcast 前端,輪詢由其執行(轉交同值),其餘請求由 `waitToken` 執行.②逾時以訊息 `getToken timeout` 之 Error 拒絕,不送出請求;該訊息為本套件之固定詞彙,不經遮罩(`errsOwn`).③逾時後才得到之 token 不使用,但仍記入紀錄簿供遮罩.④`getToken` 自身之拒絕照原值交出,不與逾時混淆.⑤同步回傳者不起計時器;取得後即清除計時器.⑥停止時,本套件自身之請求立即結束等待而不留計時器,於 `getToken` 之內停止者不建立其後之等待(其 Promise 之拒絕仍接住,其後才得到之 token 仍列入遮罩);使用端之請求不受停止影響.
- 單一擁有者:`src/WServWebdataClient.mjs` 之 `waitToken`.
- 盤點:`git grep -n "tokenTimeoutMs\|waitToken(" -- src/WServWebdataClient.mjs`.
- 測試:`test/unit-tokenTimeout.test.mjs`、`test/unit-optDefaults.test.mjs`.

### R59 前端之 token:可送出之值與輪詢之等候(2026-12-30)

- 規則:
  - ①`getToken` 所得之值(Promise 者為其結果)只由 `cvToken` 轉為送出之 token:字串原樣,有限數字為其文字(同伺服端 `parseToken` 之結果),其餘為空字串.**輪詢與其他請求送出者恆相同**:下層對非字串一律送空字串,故交給它之前先轉換.
  - ②是否等候,兩條路徑同以 wsemi `isThenable` 判定(同語言之 `await`):Promise 與其他具 `then` 函數之物件皆等其結果;讀取 `then` 即拋錯者(含已撤銷之 Proxy)不等候,視為沒有 token.
  - ③給了而不可送出之值於 `opt.debug: true` 時提示一次(`rd.warn`,不含值);`undefined`、`null` 為沒有 token 之正常表示(例如尚未登入),不提示.
  - ④遮罩:`book` 以轉換前之值記錄,`toStr` 取其送出之文字;包裝字串不送出而仍記錄其字串值.
  - ⑤輪詢對**同一個尚未完成之 Promise 只等候一次**(`genPollToken`):其後各輪接手其結果,不在該 Promise 上再掛處理;換成另一個 Promise,或該 Promise 已完成者,照常等候.每輪各得自己之 Promise,故下層逐輪所掛者亦不累積.前提:下層之輪詢不重疊(前一輪未結束時略過),被接手之輪必已逾時.
- 理由:等候登入之前端每約 2 秒一輪,於同一個 Promise 上逐輪加掛者隨等候時間無限增加.
- 單一擁有者:w-serv-broadcast 之 `src/cvToken.mjs`、`src/genPollToken.mjs`(其規則帳本 R19;本套件不另存一份);提示與接線在 `src/WServWebdataClient.mjs` 之 `toToken`.
- 盤點:`git grep -n "getToken()" -- src`(可執行者 1 處:executeShell;輪詢者在 `genPollToken` 內);`git grep -n -e "toToken(" -e "cvToken(" -- src`.
- 站點:輪詢(已套);executeShell(①～④已套;⑤刻意不套:每次請求各等候一次,次數等於請求數,且等候期間輪詢不成功而不會自動再取,R33);伺服端 `callCheck`(刻意不套:每次請求各呼叫一次使用端函數,有時限).
- 測試:`test/unit-clientToken.test.mjs`(前端元件);兩個函數之測試在 w-serv-broadcast 之 `test/unit-client-poll-token.test.mjs`.
