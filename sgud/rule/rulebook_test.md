# 規則帳本:測試與範例

本檔為 `rulebook.md` 之分冊(2026-12-26 起,只搬移),總說明與〈分冊索引〉見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依〈分冊索引〉找到所在之檔.

### R10 範例與文件同步

- 規則:伺服端設定於 `srv.mjs`、README 伺服端範例、`src/WServWebdataServer.mjs` JSDoc 範例、`test/api-servdata.test.mjs` 四處一致(`useDbOrm: true`＋`authorizeExec` 只開放 select);Node 前端於 `scl.mjs`、README Node 範例、`src/WServWebdataClient.mjs` JSDoc 範例三處一致(`new WConverhpClient({ url })`).停止段落一律伺服端 `clearBroadcast()`→`clearSync()`→`stop()`、前端 `clearBroadcast()`→`clearSync()`(含 web.html 與 README web 範例、兩支 api 測試).資料通道之授權、拒絕、命名、設定錯誤與停止之規則集中寫於 WServWebdataServer 之類別說明;前端之設定檢查、同步時序、取資料失敗與停止寫於 WServWebdataClient 之類別說明.
- 盤點:`git grep -n "authorizeExec" -- srv.mjs README.md src/WServWebdataServer.mjs test/api-servdata.test.mjs`;`git grep -n "FormData\|form-data" -- . ':!package-lock.json'`;`git grep -n -A1 "clearBroadcast()" -- README.md srv.mjs scl.mjs web.html src test/api-*.mjs`(每處下一行須為 clearSync,src 內另含建構失敗之 catch).
- 站點:web.html 與 README web 範例之 `// FormData,`(已註解,刻意保留).

### R11 測試配置

- 規則:檔名前綴 `unit-`/`api-`;`npm test` 為 mocha --parallel;伺服器埠固定(api-servdata 9000、api-authorizeExec 8301、api-clientStop 9001、api-checkFind 9002,新增者另取 ≥8000 之固定埠,由主控登記避免與他套件衝突;8300–8399 為 w-conver-hapi 測試之區段,新增者不取,本套件 8301 為既有);前端時序測試以記憶體假通訊層相連,不開埠;假通訊層兩種並存且只定義一次(`test/tools/clientHarness.mjs`):`linkCtl` 只取 func、忽略 execute 之第 4 參數,代表不支援 opt.signal 之通訊物件,為停止閘門(R14)之觀察者,既有〈停止〉各條一律用之;`linkSig` 依 w-conver-hapi 2.1.8 之契約處理 `opt.signal`(呼叫時已中止者以 `signal.reason` 拒絕且不記入 sent;在途時中止者立即以 reason 拒絕),中止之新行為用之——不可把 `linkCtl` 整體改為依 signal,否則 `:313` 等閘門之變異存活(2026-10-13 獨立審查之變異實測);測試輔助(`run`、`extraHooks` 等)一律取自同檔,不在測試檔內另寫近似實作;暫存落 `test/_tmp/<案名>/`(含 WConverhpServer 之 `pathUploadTemp`),after 刪除;以 evem 建構之實體與前端於 after `clearBroadcast()`(前端時序測試另 `clearSync()`).缺陷重現測試須於舊碼紅(以逾時競賽避免懸置),行為鎖定測試須於舊碼綠.需量測「停止後行程自然結束」者以子行程執行前端(伺服端在測試行程,其延遲計時器不影響量測),輔助檔放 `test/tools/`(不帶 `.test.`).
- **埠表**(本套件測試用固定埠之登記;新增者續取下一號並登記於此,避開 8300–8399 與他套件):

| 埠 | 測試檔 | 用途 |
|---|---|---|
| 8301 | `api-authorizeExec` | 授權與拒絕語意 |
| 9000 | `api-servdata` | 範例回歸 |
| 9001 | `api-clientStop` | 前端停止(前端於子行程) |
| 9002 | `api-checkFind` | find 白名單 |
| 9003 | `api-sysFuncs` | perm 型,嚴格設定(只公開 `[sys:getFuncList]`) |
| 9004 | `api-sysFuncs` | sso 型,顯式列出三者 |
| 9005 | `api-sysFuncs` | sso 型,未設 `sysFuncsPublic`(預設;新、舊前端元件) |
| 9006 | `api-sysFuncs` | sso 型,嚴格設定(前端不綁定) |
| 9007 | `api-sysFuncs` | perm 型,未設 `sysFuncsPublic`(預設;`getUserIdByToken` 對空 token 拒絕;新、舊前端元件) |
| 9008 | `api-diaglog` | 診斷輸出,預設(連線全程 console 不含個資) |
| 9009 | `api-diaglog` | 診斷輸出,`funLog`(前端與伺服端) |
| 9010 | `api-diaglog` | 診斷輸出,`logDetail`(token 遮罩) |
| 9011 | `api-diaglog` | 診斷輸出,X62 後端 reject 含密碼與 token 之遠端 msg(原始回覆) |
| (空埠) | `api-addTables` | 執行中加入資料表、同一埠重建、回覆遺失;以外部 Hapi 伺服器只綁 `127.0.0.1` 之埠 0,重建者沿用同一埠,轉送器亦同,故不占固定埠 |

- 站點:`test/unit-*.test.mjs`、`test/api-authorizeExec.test.mjs`、`test/api-clientStop.test.mjs`(已套);`test/api-servdata.test.mjs` 與 `srv.mjs` 寫 repo 根之 `db.json`、`tableTags.json`、`./uploadTemp`(未套,既有).

### R19 計時器相關之測試以事件同步(觀察回調 `opt.onTrace`),不以等待毫秒

- 依據:主控制式規格 `主控跨套件規格〈計時器相關函數之觀察回調與測試〉`(P1～P7)與全域技能 role-coder-for-test §8／`references/timer-tests.md`;本套件 2026-10-29 tm-servwebdata.本條只摘要,細則以規格與技能為準.
- 規則:
  - ①本套件自身只有前端取得 token 之時限計時器(R34;其結束即為該次呼叫之拒絕,可直接等待),**不自造事件**:前端 `WServWebdataClient` 與伺服端 `WServWebdataServer` 各有選用之 `opt.onTrace`(非函數時忽略),交還所包之 w-serv-broadcast 前端／伺服端之 `opt.onTrace` 事件(1.1.14 起),事件不增不減;伺服端為原樣轉交,**前端恆給一個包裝**:先呼叫使用端之回調並交還其回傳值(拋錯與拒絕由下層吞下),再以 `type` 為 `result` 且 `ok` 為 `true` 得知輪詢成功(R33 ①);所依賴之型別與欄位以真 w-serv-broadcast 釘住(`test/unit-trace-client.test.mjs`),上游改變時轉紅.事件定義(type、欄位、時機)單一擁有者為 w-serv-broadcast(兩端 JSDoc),本套件 JSDoc 與 README〈Observation callback (onTrace)〉列舉並指回;**不轉交** w-sync-webdata 之 `onTrace`(`queued`／`flush`／`timeout`／`delayStart`／`delayEnd`).
  - ②測試以「等第 N 個事件」同步:`test/tools/tracer.mjs`(`genTracer`:`wait(cond, n, from)`、`until(fn)`、`count`、`mark`;防懸置上限用模組載入時保存之真實計時器,只防懸置)、`flush()`(讓出一個 macrotask)、`drain(n)`(否定斷言前,在最後一個肯定事件之後讓微任務鏈與 n 層「1ms 脫勾派發」跑完:同為 1ms 之計時器依建立順序觸發,其後建立者必晚於已排定者,與負載無關).
  - ③前端時序測試之假通訊層與輔具(`test/tools/clientHarness.mjs`):`run` 把 `opt.onTrace` 與輔具自身事件記入 `log.tr`(每個 `run` 一個記錄器)——`hook`(回調被呼叫,呼叫前記錄)、`error`、`exec`／`execEnd`(假通訊層 `linkCtl`／`linkSig` 收到請求／回應或被中止,經其訂閱者清單 `__subs` 轉給各 `run` 之記錄器,同一通訊物件重建者不混入舊實體之事件);`linkCtl`、`linkSig` 另回傳自己的 `tr`,供不經 `run` 之測試等 `sent`、`inputs` 之狀態.**輔具不對 getToken 與 execute 回傳之 promise 掛任何處理**(掛了即視為已處理,會掩蓋本套件漏接 rejection 之缺陷),非同步 getToken 之結束由測試自備之實作記 `tokenEnd`.肯定部分等事件,**停止後之否定斷言**等該鏈最後一個肯定事件後 `drain`;**停止時機以因果(請求送出、getToken 呼叫、回調被呼叫)而非 `setTimeout(…, 50)`**.
  - ④伺服端時序測試:`unit-sysFuncs` 之 `exec`／`poll` 於請求結算後等已排定之事件送達(`emit` 與 `deliver` 成對,輪詢放行者另等在線偵測之 `alive enter`;名稱為 `Object.prototype` 屬性者〔`constructor`、`__proto__` 等〕wsemi `alive` 以 `in` 判斷而不發 enter,為下層行為,改由 `drain` 涵蓋);`api-*` 伺服器就緒等 `WConverhpServer` 之 `ready`(w-conver-hapi 2.1.12 起,恆 resolve 之 `Promise<boolean>`),不以固定等待;`waitFor` 為狀態條件(`tr.until`),上限只防懸置.
  - ⑤每個加 `onTrace` 之自有函數(前端、伺服端)有 P3／P4 案:`test/unit-trace-client.test.mjs`、`test/unit-trace-server.test.mjs`——五種回調(未傳、紀錄器、拋錯、回傳 rejection〔含 async 函數拋錯〕、非函數〔字串、數字、物件、true、null〕)同一情境結果相同且無 unhandledRejection;事件凍結、欄位原始值、`this` 為 undefined、種類皆屬 w-serv-broadcast(不含 w-sync-webdata 事件)、`report` 原樣交還.前端另驗使用端之回調先於本套件之重取,且其拋錯、拒絕與未給皆不影響恢復.
  - ⑥保留之真實時間:`unit-WServWebdataClient`〈首次輪詢成功前停止〉為**否定觀察窗**(2.6 秒,大於輪詢間隔 2 秒;缺陷版之首輪計時器〔w-serv-broadcast 1.1.84 起建構後立即〕或週期計時器到期早於窗結束,與負載無關,另斷言 `stop` 事件與 `tick` 為 0);`unit-sysFuncs`〈在線逾時回收後解除綁定〉為 10 秒在線逾時(等 `clientLeave` 事件,時間即規格,未改假時鐘;其餘涉及 10 秒與檢查時限者在 `unit-pollingBind`、`unit-checkFun`,以假時鐘);`unit-firstPollToken` 之匿名案自 2026-12-24 起下一輪即放行,不再等在線逾時;`unit-WServWebdataServer` 三處 `sleep(300)` 為 w-sync-webdata 合併窗口之否定觀察窗(其 `onTrace` 未轉交,未列入明細表);`api-servdata` 原之固定 14／15 秒等待已改事件定序(2026-12-20:第 2 次定時更新待前端首輪呼叫全部完成才放行,停止等前端收到最後一次更新),結果與首輪輪詢何時發出無關,真實時間只剩範例自身之 2000ms 更新週期.
  - ⑥'倚賴首輪時點之測試不得靠「首輪晚於某事件」之競態,須以事件明定先後,且結果於新舊下層(首輪滿一週期、首輪立即)皆同(2026-12-20;`api-servdata` 之第一版改寫只靠「前端建構後立即輪詢」,配 1.1.83 即紅,由新舊並排跑抓出).
  - ⑦(d)類(效能時限):`api-clientStop` 原斷言「停止至子行程自然結束 `exitDelay < 500ms`」(牆鐘門檻,負載下誤失敗),依規格 P6 改量結構:子行程於目標請求交給通訊物件後的微任務內停止(取代 `setTimeout(stop, 50)`),停止後一個 macrotask 時在途請求數須為 0(`inFlightAfterFlush`,缺陷版之未中止請求仍在伺服端延遲 3 秒中),再讓兩層 1ms 計時器跑完並讓出一個 macrotask 後 `process.getActiveResourcesInfo()` 不得殘留 `Timeout`(`activeAfterDrain`;殘留者行程無法立即結束),另保留「無看門狗＝自然結束」;`exitDelay` 仍記錄但不作斷言.伺服器就緒改等 `ready`.
- 單一擁有者:`src/WServWebdataClient.mjs`、`src/WServWebdataServer.mjs`(各一處轉交);測試工具 `test/tools/tracer.mjs`、`test/tools/clientHarness.mjs`;負載執行器 `test/tools/loadTrial.mjs`、`test/tools/loadPreload.mjs`(複製自 w-serv-broadcast,加 `exitLagMs`:報告寫出至行程自行結束之間隔,測完不自行結束者不以 `--exit` 掩蓋).
- 盤點指令:`git grep -n "sleep(\|setTimeout(" -- test`(測試內剩餘之等待,逐一歸類:測試替身之延遲、否定觀察窗、時間即規格);`git grep -n "onTrace" -- src`(src 應只有伺服端之轉交、前端之包裝 1 處與 JSDoc).
- 測試:見上;變異與負載試驗見 `主控任務 20261029050859 之〈tm-servwebdata-修正報告〉`.

## 2. 測試對照

| 測試檔 | 區塊 | 條數 | 對應規則 |
|---|---|---|---|
| `test/unit-addTables.test.mjs` | 生效、失敗時狀態不變(24 個失敗點,前後之函數清單、時間戳、時間戳檔與監聽數逐項相等,其後仍可加入;另驗生效前之 `change` 不作用、所拋錯誤之遮罩)、不可加入之情形、未宣告之鍵、兩鍵之讀法與建構時逐項對照、只遮罩使用端函數所拋者而固定訊息原樣拋出、既有表之實體已移除、`kpOrm` 變為不可讀、`genTag` 內停止時不註冊監聽;`kpOrm` 之存取器拋錯者拋固定訊息而原因只見診斷輸出 | 69 | R31、R13、R18 #25 |
| `test/unit-clientReload.test.mjs` | 補綁與同步、在途、未得到回覆者之恢復(觸發含輪詢成功;同步表之取資料與其取得 token 失敗;回覆缺 `state`;恢復後不再多取)、停止(假通訊層由測試逐次回覆,先後與時間無關) | 61 | R32、R33、R14 |
| `test/unit-clientReloadPace.test.mjs` | (假時鐘)重取時各表是否再送:在途與已被拒絕之表不重抓、解除;觸發當下逐表標記(首次連線、`missed`、加入資料表;該次取時間戳未得到回覆或被拒絕、觸發時正在重取、標記後於交付前才被拒絕、同一時間戳有兩個在途);再次連線與一般廣播不標記;使用端替換之 `select`、無權取得時間戳之前端;連續未完成者之間隔與各種歸零、一般廣播不提前、快慢不同之兩表;六表共用頻寬而只失敗一次時之總耗時(取資料、首次取時間戳、首次取時間戳被拒絕後之取資料) | 52 | R33 ②⑦⑧ |
| `test/unit-tokenTimeout.test.mjs` | 前端取得 token 之時限:兩類請求、遮罩、時限之值、計時器、停止(含於 `getToken` 之內停止時不留計時器且接住其拒絕;使用端之請求不受影響) | 18 | R34 |
| `test/api-addTables.test.mjs` | (真 HTTP,只綁 `127.0.0.1` 之空埠)兩個前端於執行中得到新表並互通;同一埠重建後不做任何寫入即補取;廣播之回覆於途中遺失後補取;只切斷指定函數之回應或 `getToken` 拋錯而輪詢照常者(首次函數清單、重取函數清單、時間戳、同步表之 `select`、取得 token),通訊層重試 0 次與 3 次各一案,其後不寫入亦恢復 | 5 | R31、R32、R33 |
| `test/unit-trace-client.test.mjs` | 前端 `opt.onTrace` 之五種回調、使用端之回調先於本套件之重取、輪詢成功與失敗時事件之型別與欄位(真 w-serv-broadcast 前端) | 8 | R19 ①⑤、R33 ① |
| `test/unit-authorizeExec.test.mjs` | 建構檢查 | 18 | R2、R3、R5、R6 |
| 同上 | 授權流程 | 12 | R1、R4、R7、R9 |
| 同上 | getUserIdByToken之拒絕 | 8 | R7、R8、R9 |
| 同上 | execute監聽器之契約 | 2 | R8 |
| 同上 | 可呼叫之函數 | 4 | R6、既有行為 |
| `test/unit-WServWebdataServer.test.mjs` | 設定錯誤不留副作用 | 9(含 sysFuncsPublic 無效／合法各 1) | R2、R16 |
| 同上 | 函數名之路徑衝突 | 4 | R5 |
| 同上 | 資料同步 | 6 | R2(含業主裁示之行為鎖定、執行期回滾) |
| 同上 | 釋放 | 6(含不於事件物件掛 clientEnter、clientLeave 監聽 1,註冊失敗時停止廣播 1) | R13、R17 ⑦ |
| `test/unit-WServWebdataClient.test.mjs` | 設定檢查／同步／路徑綁定 | 8 | R12、R5 |
| 同上 | 停止 | 15 | R14(14 條)、L16(1 條,伺服端第 9 點) |
| 同上 | 輪詢帶token | 1 | R17 ⑥(輪詢輸入恰為 clientId、mark 與 `__sysToken__`、每輪重新取得、sync/async/非字串/未給) |
| `test/unit-WServWebdataClientAbort.test.mjs` | 中止(linkSig)／建構檢查(AbortController)／先註冊之使用端監聽內停止(linkCtl) | 9 | R14 ②③④⑥⑦、R12 ①' |
| `test/api-authorizeExec.test.mjs` | (真 HTTP,埠 8301) | 8 | R1、R4、R6、R7 |
| `test/api-clientStop.test.mjs` | (真 HTTP,埠 9001,前端於子行程) | 4 | R14 ②③④ |
| `test/api-servdata.test.mjs` | 範例回歸(埠 9000) | 1 | R10 |
| `test/unit-checkFind.test.mjs` | checkFind(純函數) | 21 | R15 S1、S2、S3(含 `$in` 元素總數合計上限)、S4(`opt` 為 `null` 或讀取拋錯)、S5、S6(requireKey) |
| 同上 | 資料通道(evem,不開網路) | 14 | R15 S4～S8、R1(先驗後授權、既有拒絕語意不變) |
| `test/unit-checkEmitter.test.mjs` | 通訊物件之判定:判定函數本身(收、拒、只檢查所列名稱)、伺服端(不提示、直接使用、改用 evem、拋固定訊息)、前端(可呼叫、不因沒有自有鍵被拒、兩種訊息之分界)、直接建構(含有自有鍵者照舊可用) | 12 | R57、R12 ⓪ |
| `test/unit-tableNames.test.mjs` | 表名 `a.b`、`a[0]`、`toString`、`length`、`constructor` 之時間戳(伺服端回應、變更推播、前端端到端),沒有該自有鍵者不取得,`genTag` 之回傳檢查;含路徑字元之表名之表操作;`useDbOrm` 為 `false` 時 `tableNamesSync` 之副本與給錯者 | 12 | R58、R5、R2 |
| `test/api-checkFind.test.mjs` | (真 HTTP,埠 9002,真 w-orm-lowdb;自寫客戶端直送加官方客戶端 `$fapi`) | 14 | R15 S1～S8、D2、D3 |
| `test/unit-sysFuncs.test.mjs` | R16 系統函數之身分關卡(evem,不開網路) | 15 | R16(含預設三者公開、嚴格設定、預設 getUserIdByToken、舊前端元件相容、falsy 拒絕值) |
| 同上 | R17 輪詢之身分關卡 | 7 | R17 ①②⑤、R16 |
| 同上 | R17 輪詢之clientId歸屬 | 11 | R17 ③④(含 10 秒在線逾時回收、genPollingGate 單元、連續被拒、任意字串 clientId、非字串 clientId) |
| `test/unit-diaglog.test.mjs` | 選項檢查／預設摘要／funLog／logDetail／契約不變／伺服端固定文字／genTokenBook／盤點(接線測試;形態類案改由共用語料,見 unit-diagcorpus) | 37 | R18(預設不含個資、funLog 收完整細節、logDetail 還原、token 遮罩為 `***`、回傳與事件契約、src 不直接呼叫 console、diag 站點全集) |
| `test/unit-diagmask.test.mjs` | 對外錯誤值之站點接線:前端(通訊層拒絕、伺服端回覆、回調拋錯、getToken 拋錯、select 被使用端替換、固定詞彙原樣、X54)、伺服端(X62 遠端 msg、Error 副本、execFun 收尾與呼叫 catch、建構失敗 catch、輪詢、成功資料不遮、固定詞彙原樣、X54、Exec 直接建構、直接建構而 `diag`／`book` 只給部分)、只有反查得非空身分之 token 列入共用之遮罩清單(含兩層遮罩之先後、自己之 token、共用遮罩器與自己之遮罩之建立次數) | 58(含下列〈R20 連動〉) | R18(③⑤、站點表 #1、3、5、6〔含 `execute` 同步拋錯〕、9、11、13～23、25)、R29 |
| `test/unit-diagcorpus.test.mjs` | wsemi 共用語料 `_diagCases` 之適用子集(T01、T07、K01、K09、V02、E01、E07、P01、S07、C01、R01、R04×2、O15) | 14 | R18(形態類案;不適用案與理由見檔頭) |
| `test/unit-unreadable.test.mjs` | 不可讀之值(R20):getUserIdByToken 回傳、輪詢關卡、kpOrm、前端 `$fapi` 末參數與 token、建構後才不可讀之回調、設定站點之失敗通道(伺服端、前端;建構失敗不遺留 interval) | 25 | R20(站點表 #3、4、6～14;敵意值集 `test/tools/unreadable.mjs`) |
| `test/unit-callbackFun.test.mjs` | 函數之判定(R21):判定本身、前端與伺服端函數站點之收拒、停止時移除監聽、onTrace、`$fapi` 末參數、同步 select 被替換、敵意值前提 | 19 | R21(逐站點);建構案經 `test/tools/buildTracked.mjs` |
| `test/unit-checkFun.test.mjs` | 檢查函數之時限、反查結果之型別、使用端函數拋出 Error、對遠端之固定訊息、token 之長度上限、輪詢關卡之新選項皆未給、參數個數之上限、系統函數執行時拋錯、error 事件之 8 個站點之先後與站點全集、以已撤銷之 Proxy 拒絕 | 118 | R26、R9、R8、R7、R6、R29 |
| `test/unit-pollingBind.test.mjs` | 綁定之建立與解除(廣播為真正者,假時鐘)、匿名改綁、關卡單元(注入 hasClient、系統時間往回調、反查結束後不留紀錄、有身分者之反查較慢)、同時在線數上限 | 53 | R17 ③④⑦、R29 |
| `test/unit-clientToken.test.mjs` | 前端送出之 token:輪詢與其他請求相同(各種值,直接回傳與以 Promise 回傳)、等候登入期間只等候 1 次、數字之遮罩、具 `then` 函數之物件、`opt.debug` 之提示 | 8 | R59、R18 ⑤ |
| `test/unit-startupNotice.test.mjs` | 未給 getUserIdByToken 之提示:則數、出口、給了者與建構失敗者 0 則 | 9 | R27 |
| `test/unit-genTag.test.mjs` | 建構完成後之 genTag:拋錯、回傳非非空字串、回傳 Promise 時照常推播並發 error 事件 | 10 | R2(執行期之 genTag) |
| `test/unit-clientHook.test.mjs` | 前端回調之非同步拒絕(運作中、停止後)、取資料失敗之訊息、建構途中拋錯之收尾 | 25 | R12 ③④、R13 ⑤ |
| `test/unit-optDefaults.test.mjs` | 取預設之鍵、`opt.debug` 之提示、每鍵讀一次、設定檢查之訊息全文、`opt` 與 `kpFunExt` 之型別、`kpFunExt` 之走訪與讀取次數、`emit` 須為函數 | 171 | R2、R12 ⓪①、R18 ⑥、R34 |
| `test/unit-permTable.test.mjs` | 可呼叫之函數對照權限表 | 16 | R30 |
| `test/unit-diagmask.test.mjs`〈R20 連動〉 | 改寫 1(execFun 收尾與函數呼叫之 catch 改以鍵取值拋錯、`__sysInputArgs__` 取值拋錯、參數展開拋錯觸發)、新增 1(不可讀之 input／func 走 `invalid token`／`invalid func`,回遠端之 msg 與 error 事件無洩漏) | 2 | R20 規則③、站點表 #1、2、R18 #15、20、21 |
| `test/unit-firstPollToken.test.mjs` | 首輪輪詢時 token 就緒與否(真 Server＋真 Client,記憶體假通訊層) | 6 | R22、R17 ③ |
| `test/api-diaglog.test.mjs` | (真 HTTP,埠 9008~9011;連線全程擷取本行程 console) | 4 | R18(預設／funLog／logDetail 三組;同步與 `$fapi` 結果不變;X62 遠端 msg 不含密碼與 token) |
| `test/api-sysFuncs.test.mjs` | (真 HTTP,埠 9003~9007,見 R11 埠表) | 14 | R16、R17(輪詢實際帶 token;嚴格設定下持標頭 token 之匿名者、他人身分與舊前端元件被拒;sso 型三者/預設可綁定、嚴格設定不綁定;perm 型預設下新、舊前端元件皆可綁定同步) |

輔助(不帶 `.test.`):`test/tools/clientHarness.mjs`(前端測試共用之 `sleep`、`hookNames`、`extraHooks`、`zeros`、`genRun`、`linkCtl`、`linkSig`;token 之各種值與可控之 Promise 在 `test/tools/tokenKinds.mjs`;2026-10-24 起 `genRun` 之 `nToken` 於通訊物件見 `[sys:polling]` 時扣回——w-serv-broadcast 1.1.11 前端輪詢每輪亦呼叫 getToken,`nToken` 只計本套件自身與使用端之請求,各〈停止〉測試之語意不變;`linkCtl` 另回傳 `inputs`〔與 `sent` 同序之輸入〕)、`test/tools/clientStopChild.mjs`(真 HTTP 停止測試之前端子行程)、`test/tools/firstPollScenario.mjs`(R22 之情境:真 Server＋真 Client 經記憶體假通訊層相連)、`test/tools/serverHarness.mjs`(伺服端測試共用;`waitReply` 另斷言該次回應先於其 error 事件,R8)、`test/tools/tagDef.mjs`(內建時間戳之格式)、`test/tools/execCount.mjs`(另載入一份 Exec 以計次只含自己 token 之遮罩之建立,R18 ⑤).

2026-10-13:`npm test` 80 passing(配合 w-sync-webdata 1.1.7 與 w-serv-broadcast 1.1.7 後).
2026-10-13(第六輪):`npm test` 95 passing(配合 w-serv-broadcast 1.1.8、w-conver-hapi 2.1.7、w-package-tools 1.1.17、wsemi 1.9.14 與前端停止之修正後).真 HTTP 之停止驗收原不入 `npm test`(子行程量測行程結束時間,每情境約 3～14 秒),作法見 E25.
2026-10-13(第七輪,中止):原載「真 HTTP 之停止驗收不入 `npm test`」改為入:中止後停止即可結束,每情境約 2-3 秒,以 `test/api-clientStop.test.mjs`(埠 9001)納入;`npm test` 結果見下行.
2026-10-13(第七輪):`npm test` 107 passing、1m12s(新增 unit-WServWebdataClientAbort 8 條、api-clientStop 4 條;既有 95 條之斷言不變,其輔助改取自 `test/tools/clientHarness.mjs`,於修前之 src 快照仍 22/22 綠).分辨力:新增 12 條於修前之 src 快照(`git archive HEAD src`)紅 7 綠 5——紅者皆為中止之新行為(本套件請求帶 signal、取函數清單在途／取時間戳在途／select 在途時停止當下即中止、重建之新實體自帶 signal、真 HTTP 取時間戳與 select 在途時停止後 4 則 `timeout of 1000ms exceeded`),綠者皆為行為鎖定(`$fapi` 照常、先註冊之使用端 broadcast／getData 監聽內停止、取得函數清單後即停止、真 HTTP 之 `$fapi`).變異測試(`tmp/run02/mut/runMut.mjs`,以定稿為底):8 個閘門(executeShell 取得 token 後、updateSyncTable、core 綁定後、openOnce 入口、refreshTable 之 select 前、emitError、callHook 入口、callHook 之 catch)與中止相關 5 個(拿掉 abort、abort 不給 reason、不帶 signal、`$fapi` 亦帶 signal、控制器移至模組層)之變異各至少一條紅;另以 api-clientStop 跑拿掉 abort、不帶 signal(各紅 2)、全帶 signal(紅 1).
2026-10-14(第七輪,配合 w-serv-broadcast 1.1.9):相依升至 ^1.1.9(node_modules 之 3 個 src 檔與其 repo 提交 `6d64700` 逐檔相同);升級後現行碼 `npm test` 107 passing;依 R12 ①' 加 AbortController 之檢查(訊息同下層)並新增〈建構檢查〉1 條後 108 passing、1m12s.單元變異於 1.1.9 下重跑結果見 run03 之報告(`tmp/run03/mut-run.log`).探針 C6(伺服器先停、停止當下輪詢在途):定稿 0 則、0 行重試訊息、停止後 2 毫秒結束(1.1.8 時為輪詢之 3 則、約 6 秒);修前碼剩本套件取時間戳之 4 則、約 9 秒.

2026-10-17(第八輪 run03,資料通道 find 白名單,R15):`npm test` 153 passing、1m12s(新增 unit-checkFind 32 條、api-checkFind 13 條;既有 108 條之斷言不變).分辨力:新增 45 條於修前之 src 快照(`git archive HEAD src`,另放替身 `src/checkFind.mjs` 提供常數使測試檔可載入;純函數 18 條因修前無 `checkFind` 不適用)中,資料通道與真 HTTP 之 27 條紅 16 綠 11——紅者皆為缺陷本身(白名單外之 find 放行、非陣列參數放行、顯式 undefined 放行、先驗後授權、複本與凍結、授權函數可就地改 input、官方客戶端送白名單外之 find 未被拒),綠者皆為行為鎖定(白名單內放行並得到正確之列、`{}`/未給之 delAll、條件值 undefined 之鍵消失、多餘參數丟棄、insert 類不檢、既有授權拒絕語意).變異測試(`tmp/run03/mut.mjs`,對正式 src,最終 60 個變異:沿用 run02 之 32 個並依正式碼更新錨點、新增 28 個含上限常數、陣列自有屬性、拒絕值型別、陣列檢查之位置與範圍、requireKey 之判斷方式、原因碼、拒絕訊息回顯,以及外審後補之 M47～M59):第一輪存活 2 個(M10 識別字不含組合符號——推論為測試所用字元是預組字元而未真正測到組合符號,改以 `String.fromCodePoint(0x301)` 組字;M43 requireKey 以真值判斷——未測未給之 find 配真值但非 true 者),補強測試後重跑存活 0.聚焦外審(opus、sol)指出之測試漏洞(首位 NUL、非 ASCII 數字、`$in` 與 `length` 讀一次、最大合法值之完整保留、非 id 欄位之 `$in`、`[sys:getTableTags]` 之 S7、被拒時之 error/log、洞與額外屬性並存、檢視時拋錯)以 M47～M59 共 13 個變異證實:於外審前之測試(39 條全綠)全數存活,補強後(45 條)全數被抓,最終 60 個變異存活 0.

2026-10-17(第九輪 run04,`$in` 元素總數合計封頂,R15 S3/L18/B6):`npm test` 155 passing、1m13s(基準 108,run03 後 153;新增 unit-checkFind 純函數 1 條、api-checkFind 1 條,另延伸既有資料通道 1 條之斷言).修前紅:新測試於逐鍵計之舊碼 3 紅(純函數「整個 find 之 `$in` 元素總數上限」、資料通道「拒絕訊息」含 2 鍵各 600 於 select/delAll、真 HTTP「整個 find 之 `$in` 元素總數上限」)44 綠.變異 64 個(M22 改為 `total >= MAX_IN`;新增 M60 改回逐鍵計、M61 以含 `$in` 之鍵數計、M62 單鍵最多計 400、M63 起算差一)存活 0.

2026-10-24(webdata-run01,系統函數與輪詢之身分關卡,R16、R17,配合 w-serv-broadcast 1.1.11):`npm test` 198 passing、約 1m17s(基準 155〔換裝 1.1.11、src 未動時同為 155 綠〕;新增 unit-sysFuncs 29、api-sysFuncs 9、unit-WServWebdataServer 4、unit-WServWebdataClient 1 條,共 43;既有 155 條斷言不變,僅 `clientHarness` 之 `nToken` 於見輪詢時扣回〔11 條〈停止〉測試之語意不變〕,與「綁定完成前收到同步廣播」一條改以第 2 次 getToken 呼叫製造延遲〔輪詢已占第 1 次〕).分辨力:新增 43 條於修前之 src(`git archive HEAD src`,另放替身 `src/genPollingGate.mjs` 使測試可載入)紅 30 綠 13——紅者皆為新行為(系統函數須身分與預設、sysFuncsPublic 設定與檢核、輪詢身分關卡與歸屬、鉤子注入、execFun 略過、clearBroadcast 後 invalid token、真 HTTP 輪詢帶 token 與被拒、clientLeave 監聽移除),綠者皆為行為鎖定(表操作與 kpFunExt 空 userId 語意、反查 reject 不執行、協定鍵缺漏、不存在之函數、函數清單內容、clientEnter 之 data 不含 token、非字串 clientId、部署方 broadcast 由已驗證前端收到、標頭 token 錯誤由通訊層拒絕、其他系統函數於本體 token 無效時被拒、sso 型已設 sysFuncsPublic 可綁定、合法 sysFuncsPublic 可建構).變異 37 個(`tmp/webdata-run01/mut/runMut.mjs`,於 `./tmp` 副本施變異,每個變異先 `node --check`;已隨修正報告附件留存)存活 0:含任務指定之拿掉鉤子注入〔M01〕、拿掉 clientId 歸屬檢查〔M02〕、sysFuncsPublic 改全公開〔M03〕,及 execFun 不略過輪詢、空身分放行、公開時反查 reject 放行、falsy 拒絕值視為匿名、release/stop/快照/型別/元素檢查、預設值、前端不交 getToken、clientLeave 監聽於 try 外註冊、isBound 閘門等.外審 sol(gpt-6.1-sol max)12 條逐條核對:6 條補測試、2 條改碼、1 條改設計、1 條實測屬實並記 L22 ③、1 條文件限定、1 條修既有測試(詳修正報告〈外審評分表〉).w-serv-hapi 測試複本(src 與 test 複製自其 repo,node_modules/w-serv-webdata 換成本套件最終 src,hapi repo 未動):基準(HEAD src)111 綠;本套件最終 src 100 綠 11 紅〔api-client-stop 4、api-error-listener 1、api-options 3、api-sync-authorize 2、unit-optDoc 1〕;依修正報告〈w-serv-hapi 須補設定之測試〉補設定後 111 綠.

2026-10-24(webdata-run02,預設改為三者皆公開〔主控改裁 Q1②〕、未帶鍵之舊前端元件相容,R16、R17 ②):`npm test` 206 passing、約 1m17s 測試時間(基準 198;unit-sysFuncs 29→32、api-sysFuncs 9→14;其餘不變).修前紅:對 webdata-run01 檢查點(HEAD,預設收緊)之 `src` 跑本輪新增/改寫之 15 條(unit-sysFuncs 9、api-sysFuncs 6)紅 8 綠 7——紅者為預設相容(矩陣、預設三者公開、未給 getUserIdByToken、舊前端元件〔unit 與 perm 預設、sso 預設〕、輪詢矩陣之無鍵不反查、嚴格設定下舊前端元件之拒絕原因為 `empty userId`),綠者皆為行為鎖定(顯式嚴格設定之既有拒絕語意).變異 40 個(M01~M40;含 M13「預設改回只公開 `[sys:getFuncList]`」、M39/M40「預設缺 polling/缺 getTableTags」、M16「無鍵亦反查」、M38「無鍵一律拒絕」)存活 0.真實舊前端元件(`git archive 3259a8d src` 之 `WServWebdataClient`,輪詢輸入恰為 `{clientId}`)對最終碼伺服端真 HTTP 實跑:perm 預設(getUserIdByToken 對空 token reject)可綁定、同步、收廣播,sso 預設可綁定並呼叫 getWebInfor,嚴格設定下被拒而不綁定.w-serv-hapi 測試複本(hapi repo 未動,未補任何設定):109 綠 2 紅〔`api-sync-authorize` 1:測試中途換 token 使身分改變,同一 clientId 輪詢因歸屬被拒;`unit-optDoc` 1:其 JSDoc 缺 `@param opt.sysFuncsPublic`〕,僅改此二處後 111 綠(見修正報告).

2026-12-24(配合 w-serv-broadcast 1.1.90、wsemi 1.9.126):`npm test` 705 passing、0 failing(改前 329 案,其中 1 紅為 wsemi 遮罩鍵名含 `cookie` 之值所致).新增與改寫之 9 個測試檔對改前之 src 紅 312、綠 71;綠者為對照(權限表、維持不變之語意).變異檢查(抽樣)已跑完:`WServWebdataClient.mjs`、`WServWebdataServer.mjs`、`genPollingGate.mjs`、`callCheck.mjs`、`parseToken.mjs`、`parseUserId.mjs`、`genDiag.mjs`、`removeListeners.mjs`、`WServWebdataServerSync.mjs`,無未處置之存活;未跑完:`WServWebdataServerExec.mjs`(67 項中只跑 3 項)、`readOpt.mjs`(23 項中跑 0 項).

2026-12-25(配合 w-serv-broadcast 1.1.91、wsemi 1.9.127;R31～R34):32 個測試檔逐檔單獨執行合計 878 passing、0 failing、0 pending.新測試配改前之 `src` 轉紅:`unit-addTables` 47／47、`unit-clientReload` 44／45、`unit-tokenTimeout` 8／9、`api-addTables` 3／3(綠者為對照).變異 74 項全數被抓(首輪存活 1 項〔停止後才回到之函數清單仍綁定〕,補不支援中止之通訊物件 2 案後被抓).

2026-12-25(同上版本;重取之觸發加輪詢成功、同步表之取資料列入待重取、`getToken` 內停止、`addTables` 之讀法與遮罩範圍):32 個測試檔逐檔單獨執行合計 926 passing、0 failing、0 pending.最終測試配本項改動前之 `src`:紅 `unit-tokenTimeout` 7／18、`unit-trace-client` 4／8、`unit-addTables` 9／63、`unit-clientReload` 9／61、`api-addTables` 2／5,紅者皆為新增或改寫之案.變異 48 項全數被抓(首輪存活 3 項〔輪詢失敗亦觸發、使用端之請求取得 token 失敗亦列為待重取、使用端之請求亦因停止而不等待〕,補案後被抓).以隨機傳輸失敗之情境各 60 組對拍,前端最終資料落後於伺服端者:改動前函數清單與時間戳 5、取得 token 3、`select` 3、輪詢 0,改動後皆為 0.易偶發之新案另重跑:`unit-tokenTimeout`、`unit-trace-client`、`api-addTables` 各 6 次,`unit-clientReload`、`unit-addTables` 各 4 次,皆 0 failing.

2026-12-25(同上版本;因待重取而做之重取不重抓未失敗之表、連續未完成者遞減):受影響之 21 個測試檔逐檔單獨執行合計 556 passing、0 failing、0 pending(`unit-*` 14 檔 506、`api-*` 7 檔 50,後者於複本以只綁 `127.0.0.1` 之方式執行);其餘 12 檔只涉及伺服端,本項未改伺服端,未重跑.最終測試配本項改動前之 `src`:紅 `unit-clientReloadPace` 20／35、`unit-clientReload` 1／61(改寫之案),綠者為對照(維持不變之行為).變異 59 項:首輪存活 8 項,補案後 57 項被抓,2 項等價——全部完成時不另歸零(未完成之集合已空,下一次未完成必為新項目而歸零)、取資料時不比時間戳(時間戳不同之表於交付時已刪除,且 w-sync-webdata 對同一時刻之同表請求只派發最新者).隨機傳輸失敗之情境 7 種各 150 組,前端最終資料皆與伺服端一致;正常情形之隨機情境 150 組,請求與已發布之 1.1.103 逐則相同.六表共用頻寬而只失敗一次之模擬:改動前於觀察期內有一表未取得、送出 348 次,改動後 21 秒取得全部、送出 7 次(無失敗時為 21 秒、6 次).一表需 20 秒、另一表持續失敗 5 分鐘:較慢之表由送出 11 次改為 1 次,被拒絕之表由 150 次改為 1 次,失敗之表由 150 次改為 10 次.`unit-clientReloadPace`、`unit-clientReload` 另各重跑 20 次,皆 0 failing.

2026-12-25(同上版本;須重取之表由單一旗標改為逐表標記):受影響之 21 個測試檔逐檔單獨執行合計 573 passing、0 failing、0 pending(`unit-*` 14 檔 523、`api-*` 7 檔 50,後者於複本以只綁 `127.0.0.1` 之方式執行);其餘 12 檔只涉及伺服端,本項未改伺服端,未重跑.最終測試配本項改動前之 `src`:紅 `unit-clientReloadPace` 9／52(皆為新增或改寫之案),其餘匯入前端而另跑之 5 檔皆不轉紅;綠者為對照(維持不變之行為).變異 72 項:首輪存活 5 項,補 2 案後 69 項被抓,3 項等價——全部完成時不另歸零、取資料時不比時間戳(理由同上一段)、首次連線不經標記(其時尚無已送出者);等價者另以隨機劇情 120 組逐則比對請求、回覆與事件,不同 0(同一比對對「再送出不解除標記」有 34 組不同;該劇情不含再次連線).獨立參考模型 2000 組(其中 1000 組含取時間戳被拒絕),各次交付之表與模型不符 0(另有 2 組多做一次函數清單與時間戳之請求而未重送任何表,改動前之 `src` 於此 2 組亦然);同一模型對改動前之 `src` 60 組中有 24 組不符.隨機傳輸失敗之情境 7 種各 150 組,前端最終資料皆與伺服端一致;正常情形之隨機情境 150 組,請求與已發布之 1.1.103 逐則相同.六表共用頻寬之模擬,取得全部表之時刻與逾時次數:首次取時間戳未得到回覆而同一次輪詢另有廣播者,改動前 149 秒、48 次,改動後 23 秒、0 次(1.1.103 為 23 秒);首次取時間戳被拒絕、其後一次取資料未得到回覆者,改動前 153 秒、44 次,改動後 25 秒、0 次(1.1.103 為 22 秒而該表未取得).不在此限:各表下載期間另收到時間戳廣播者,w-sync-webdata 對未推進之表一律重新取資料,同一模擬中首次取時間戳未得到回覆者改動前後皆為 151 秒、48 次(1.1.103 該次未再取時間戳,廣播時才首次取資料,為 25 秒);首次即取得時間戳者,1.1.103 於觀察期 30 分鐘內一表都未取得,本版為 151 秒.`unit-clientReloadPace`、`unit-clientReload` 另各重跑 20 次,皆 0 failing.

2026-12-30(配合 w-serv-broadcast 1.1.96、w-sync-webdata 1.1.81、wsemi 1.9.132;R59 之兩支函數移至 w-serv-broadcast):全套 `npm test` 1027 passing、0 failing、0 pending(36 個測試檔);`unit-pollToken` 之案移至該套件.

2026-12-30(配合 w-serv-broadcast 1.1.95、w-sync-webdata 1.1.81、wsemi 1.9.131;R2、R15 S7、R59):全套 `npm test` 1032 passing、0 failing、0 pending(37 個測試檔).最終測試配改前之 `src`:紅 `unit-clientToken` 6／7、`unit-tableNames` 2／11、`unit-checkFun` 6／118;綠者為對照(跨執行環境之 Promise、含路徑字元之表名之表操作、`constructor` 之時間戳、系統函數執行時拋錯)與未改之案.機械變異須選 `unit-pollToken`、`unit-clientToken`、`unit-tableNames`、`unit-checkFun`、`unit-diaglog`、`unit-optDefaults`,並加 `unit-callbackFun`(送出之參數)與 `unit-addTables`(建構時沒有同步表).
