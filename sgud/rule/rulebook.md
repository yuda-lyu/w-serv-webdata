# 規則帳本

本檔為套件設計與開發階段之規則帳本,為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.

- 盤點指令一律於 repo 根執行;`git grep` 只搜追蹤中檔案,避開 node_modules 與資料目錄.
- 跑單一測試檔:`npx mocha --no-parallel "test/<檔名>" --timeout 180000`;全部:`npm test`.
- 站點判準三種:已套/未套/刻意不套(附理由).

## 0. 軸(輸入空間)

| 軸 | 成員 | 取得方式 |
|---|---|---|
| func 類別 | 表操作(`表名.方法`,方法為 methodsExec 所列,如 select/insert/save/del/delAll/mix)、kpFunExt、系統函數(`[sys:getFuncList]` 於 Exec 處理、`[sys:getTableTags]` 由 kpFunSys 提供、`[sys:polling]` 屬 w-serv-broadcast,身分關卡經其 verifyPolling 鉤子,見 R16、R17)、不存在之名稱、Object.prototype 繼承名 | `git grep -n "sys:" -- src`;`node_modules/w-serv-broadcast/src/WServBroadcastServer.mjs` |
| 關卡(依序) | 通訊層 verifyConn(w-conver-hapi/w-serv-hapi,非本套件)→ 協定鍵 `__sysToken__` → token 長度(R29)→ `__sysInputArgs__` → getUserIdByToken(限時,R26)→ 結果型別(R9)→(系統函數)須身分除非列於 sysFuncsPublic(R16)→ 函數清單(R6)→ find 白名單(R15)→ authorizeExec(僅表操作,限時)→ operOrm 或 kpFunExt 之函數;`[sys:polling]` 另走:verifyConn → 廣播之 verifyPolling(getUserIdByToken、sysFuncsPublic、clientId 歸屬,R17) | `src/WServWebdataServerExec.mjs` 之 execFun 與 buildFuncs;`src/genPollingGate.mjs` |
| 系統函數身分(R16、R17) | 系統函數{getFuncList、getTableTags、polling}×token 狀態{有效、空字串、無效〔反查得空〕、反查回非字串、反查 reject、反查同步拋錯、反查逾時、超過長度上限、未帶鍵〔僅輪詢,舊前端〕}×sysFuncsPublic{未給、null、空陣列、各子集、三者}×輪詢 clientId 歸屬{身分 A/B/匿名,含匿名改綁為有身分}×有身分之輪詢進入關卡{早於、晚於匿名綁定之建立}×匿名綁定之刷新{無、距上次放行未滿 10 秒、滿 10 秒}×{首次、其後、並發、離線、離線後重新進入、滿額、系統時間往回調、clearBroadcast、反查期間停止} | `test/unit-sysFuncs.test.mjs` 之 configs、tokenStates;`git grep -n "sysFuncsPublic\|verifyPolling" -- src` |
| 拒絕值型別 | 字串、物件、Error、null、undefined、不可序列化(見 D1)、`{reason:'cancelled'}` | R7 |
| 建構設定 | 每個 opt 鍵 × {未給、有給且有效、有給但無效(外層型別/元素/值)、存取器拋錯} × useDbOrm{未指定、false、true} × 同步是否啟用 × 去向{拋錯、取預設(`opt.debug` 時提示)} | `src/WServWebdataServer.mjs` 之 parseOpt、Exec 之 parseOpt、Sync 之 checkOpt |
| 通訊物件 | 伺服端{非有效物件(改建 evem)、無 emit、無 on、無 off、有效};前端{未給或非有效物件、無 emit、無 on、無 execute、有效} | 兩建構子開頭之檢查;下層各自之檢查(`node_modules/w-serv-broadcast/src/*.mjs`、`node_modules/w-sync-webdata/src/*.mjs` 之 check 段) |
| 副作用(設定錯誤時皆須為無) | 傳入之事件物件被擴充或掛監聽、廣播計時器、時間戳檔寫入、呼叫使用端 genTag、使用端 kpOrm 被掛監聽 | R2 |
| 函數名路徑 | 可綁定與否(空、空段、守衛名)、保留前綴、表名命名空間、別名(不同名同路徑)、前綴(葉與父)、字面鍵、以 Object.prototype 名為父節點 | `src/funcPath.mjs` |
| 前端時序 | 綁定前／後收到同步廣播、綁定前使用端直接呼叫 updateTableTags、已綁定而缺表／缺 select、select 成功／失敗、失敗後再收到同一時間戳、使用端回呼拋錯 | `src/WServWebdataClient.mjs` |
| 前端之重取(R32、R33) | 觸發{syncFuncs、missed、輪詢成功、open、其他廣播} × 階段{首次、已綁定而無在途、取函數清單在途、取時間戳在途、待重取、已停止} × 請求{函數清單、時間戳、同步表之 select、使用端自行呼叫者} × 結果{成功、未得到回覆(傳輸失敗、取得 token 失敗或逾時、回覆缺 `state`、懸置)、伺服端已回覆而拒絕} × 通訊層之重試{0 次、3 次} × 函數{已綁定、使用端已替換或刪除、新增、與既有成員衝突、伺服端已無} × 表{已認得、不認得、時間戳有而函數清單無} × 其間之時間戳廣播{無、較回覆新、相同、較回覆舊} × 該表同一時間戳之前一次取資料{無、在途、已取得、伺服端拒絕、未得到回覆、使用端替換之 select 自行拒絕} × 觸發(首次連線、missed、syncFuncs)與該次取資料之先後{觸發前已送出、觸發後才送出、觸發時正在重取} × 連續未完成之輪數{0、1、2 以上、間隔達上限} | `src/WServWebdataClient.mjs` 之 load、reload、executeShell、endSelect、getGap;`test/unit-clientReload.test.mjs`、`test/unit-clientReloadPace.test.mjs`、`test/api-addTables.test.mjs` |
| 執行中加入資料表(R31) | 表{新表、已有表操作、已同步} × 加入{只表操作、只同步、兩者、重複、無新增} × 建構時之同步{有、無、kpOrm 為空物件} × 失敗點{輸入型別、元素、函數名、衝突、缺 select、缺實體、genTag、第 n 個監聽(註冊前、註冊後才拋錯)、停止、再次呼叫、輸入之自有鍵不可列舉或描述即拋錯、kpOrm 變為不可讀} | `src/WServWebdataServer.mjs` 之 addTables;`test/unit-addTables.test.mjs` |
| 生命週期(伺服端) | 建構成功(同步啟用／未啟用)、設定錯誤、執行期異常(Exec、Sync 之 genTag／kpOrm.on／註冊 changeTableTags／initTableTags)、停止(clearBroadcast、clearSync、重複 clearSync、釋放後 kpOrm 之變更、只 clearBroadcast 而未停通訊服務)、執行中加入資料表(R31) × 資源(廣播計時器、w-sync-webdata 之待推播與時間戳檔、kpOrm 監聽) | `src/WServWebdataServer.mjs` 之 try/catch、`src/WServWebdataServerSync.mjs` |
| 生命週期(前端) | 停止呼叫{只 clearBroadcast、只 clearSync、兩者任意順序、重複} × 時機{首次輪詢成功前、openOnce 內、取函數清單在途、getServerMethods 內、取時間戳在途(成功／失敗)、select 在途(成功／失敗)、本套件請求於通訊物件內之階段(等待其 getToken、HTTP 在途、失敗後退避、於其 error 監聽器內重入、回應已到而續行未執行)、先於本套件註冊之使用端監聽(openOnce/broadcast/getData 等)內、停止後之推播、停止後使用端呼叫 updateTableTags 或 $fapi、停止後於同一通訊物件重建} × 輸出{本套件掛於通訊物件之監聽、各回調函數、本套件之 error、w-sync-webdata 之事件(含無 error 監聽者時之 console.error)、w-serv-broadcast 之事件、w-conver-hapi 逐次 error 與重試訊息、停止後送出之本套件請求(含重試)、行程存活(停止至行程自然結束)、$fapi 之結算} | `src/WServWebdataClient.mjs` 之 isStopped、acSelf(R14);各下層之 clear 函數 |
| 通訊物件之種類與本套件請求之身分(前端) | execute 支援 opt.signal(w-conver-hapi ≥2.1.8)／不支援(w-conver-hapi ≤2.1.7、w-conver-ws、w-conver-socketio 之 execute 只收 3 參數,第 4 參數被忽略);本套件請求之身分(`this` 為 `genSelf` 所建之物件)／使用端替換 getServerMethods 所給物件之函數(同步 select 不再被視為本套件之請求,R14 ⑧) | 各通訊物件 `src/*Client.mjs` 之 execute 簽名;`src/WServWebdataClient.mjs` 之 `selfs` |
| find 輸入形狀(資料通道 select/delAll,R15) | 方法{select、delAll、其餘}×參數位置{`__sysInputArgs__` 之型別、args[0]=find、args[1..]多餘參數、授權函數所見之 input、operOrm 所收之 input}×形狀群{W 白名單內、N 非條件物件(null/陣列/字串/數字/布林/二進位)、O 頂層運算子鍵($where/$expr/$or…)、F 欄位層運算子($regex/$gt/$nin…)、V 值與鍵形狀及規模(`length`、Object.prototype 成員名、自有 `__proto__`、點號、超長字串、NUL、`$in` 邊界、重複混型)、P 協定與位置}×JSON 往返後可到達之型別(undefined/函數/Symbol 之鍵消失、Date→字串、NaN→null、二進位標記還原、自有 `__proto__` 鍵)×ORM 後端{lmdb、level、lowdb、mongodb、reladb、postgresql、mdb} | run02 審查之 87 案×5 後端實跑(`tmp/vin02/cases.mjs`、`tmp/vin02/out/`,暫存不入版控);下游實際用法:`git grep` w-web-perm/api/task 之資料通道設定(皆 `methodsExec:['select']`、授權函數不讀 input、客戶端只送無參數 `select()`) |
| 不可讀之值(R20) | 值{已撤銷之 Proxy〔物件、函數、陣列〕、全陷阱拋錯之 Proxy、`Symbol.toStringTag` 取值拋錯之物件、`has` 陷阱拋錯之 Proxy〔物件、函數〕、可列舉鍵走訪拋錯之 Proxy〔ownKeys、getPrototypeOf、getOwnPropertyDescriptor〕}×站點{execute 之 func 與 input、getUserIdByToken 與 getToken 之回傳、輪詢關卡之輸入與 token、kpOrm、`$fapi` 之末參數、各設定鍵與元素、通訊物件}×去向{拒絕、拋固定訊息、最低權限之預設、不適用} | `test/tools/unreadable.mjs`;`git grep -nE "\b(isobj\|iseobj\|isarr\|isestr\|isbol\|cstr\|haskey\|chkReadable\|isCallbackFun)\(" -- src` |
| 函數之判定(R21) | 值{一般／箭頭／async／generator／class／bound／方法、帶偽標籤之真函數、函數之 Proxy〔可讀、has 陷阱拋錯〕、async generator 函數〔直接、bound、Proxy〕、已撤銷之函數 Proxy、全陷阱拋錯之函數 Proxy、非函數〔含偽造 Function 標籤之物件〕}×站點{前端 on／execute／removeListener／off、getToken、getServerMethods、recvData、四個回調、onTrace、`$fapi` 末參數、同步 select;伺服端 on／off、genTag、getUserIdByToken、operOrm、authorizeExec、kpFunExt 之值、onTrace、kpOrm 各表之 on 與 removeListener／off}×去向{接受、拋固定訊息、取預設、作資料參數、reject、`can not find table operation select`、不呼叫} | `git grep -n "isCallbackFun" -- src`;`test/unit-callbackFun.test.mjs` |
| 其他 | 並發、前端參數個數、input 參照、error 事件 | — |

## 1. 規則

### R1 表操作預設拒絕授權

- 規則:buildFuncs 所建之每個表操作函數,呼叫 operOrm 前必 `await authorizeExec({ userId, tableName, methodName, input })`,僅回傳值 `=== true` 放行;否則 `return Promise.reject('permission denied')`(必為字串).`select`、`delAll` 之 input 於授權之前先經 R15 之 find 白名單(授權函數與 operOrm 收到者為檢核後之凍結複本).
- 單一擁有者:`src/WServWebdataServerExec.mjs` buildFuncs.
- 盤點:`git grep -n "operOrm(" -- src` → 只應有 buildFuncs 內一處呼叫,且其前為授權判斷.
- 站點:buildFuncs 之 operOrm 呼叫(已套).
- 測試:`test/unit-authorizeExec.test.mjs`〈授權流程〉全部;`test/api-authorizeExec.test.mjs` 前 5 條.

### R2 設定錯誤於建構任何元件之前拋錯,不留副作用

- 規則:
  - WServWebdataServer 先以 `parseOpt` 解析並檢查全部設定,通過後才依序建構 WSyncWebdataServer → WServBroadcastServer → Exec → Sync(execute 監聽器之順序須廣播先於 Exec).設定錯誤時:不擴充傳入之事件物件、不註冊監聽、不寫時間戳檔、不呼叫使用端 genTag、不在使用端 kpOrm 掛監聽.建構使用 parseOpt 之結果(陣列為快照),不重讀原始 opt.
  - 檢查內容:未指定 useDbOrm(非布林)卻給了 operOrm、tableNamesExec、methodsExec、authorizeExec、kpOrm、tableNamesSync 任一者;`useDbOrm=true` 時 operOrm、authorizeExec 須為函數,tableNamesExec 須為陣列,kpOrm 須為可讀之物件,methodsExec(未給或 null 取預設 select/insert/save/del)、tableNamesSync 有給須為陣列,三份清單之元素須為非空字串;同步啟用時各同步表須在 kpOrm 中且有 `on` 函數,並須在 tableNamesExec 中且 methodsExec 含 select(只認經授權之表操作,kpFunExt 提供之 select 不算);getUserIdByToken 有給須為函數;fpTableTags 有給須為非空字串;kpFunExt 有給須為一般物件(`isobj` 且 `isPlainObj`:類別實例與以其他物件為原型者,其原型上之函數不會被走訪,接受即靜默遺失;模組命名空間物件 `isPlainObj` 為真,故併用 `isobj` 拒絕)、其值皆須為函數(走訪以 `Object.keys` 取自有可列舉之字串鍵,每鍵只讀一次並存入無原型之快照,其後只用快照;讀取拋錯者同非函數,訊息不帶原錯誤;不以 lodash 之 `each` 走訪,其以數字 `length` 鍵判為類陣列而改走索引,其餘鍵靜默遺失);sysFuncsPublic 有給須為陣列且元素須為三個系統函數名之一(R16,與 useDbOrm 無關);函數名規則見 R5.明示 `useDbOrm:false` 時不檢查資料通道與同步之設定.`opt` 本身須為一般物件(類別實例、陣列、字串、函數等拒絕).
  - 讀法:兩端之選項一律經 wsemi `getOptReader` 所建之 `rd` 讀取,每鍵於建構時恰讀一次(鍵與順序見各檔之 `OPT_KEYS`,業務鍵在前、診斷鍵在後),存取器拋錯者同無效,原錯誤不外拋.上列「給了而無效即拒絕」之鍵(前端為 getToken、getServerMethods、recvData)用 `rd.strict` 或 `readRequired`、`readList`、`readNames`(表名與方法名清單).
  - **取預設之鍵**(2026-12-24,K3):伺服端 genTag、checkTimeoutMs、maxClients、onTrace、logDetail、funLog;前端 tokenTimeoutMs、四個 `get…` 回調、onTrace、logDetail、funLog.給了而型別不對或讀取拋錯者視為未給、不拋錯;`opt.debug` 恰為 `true` 時由 `rd` 提示一則(`[w-serv-webdata <函數名>] invalid opt.<鍵>: must be <說明>, using default <預設>`,每行程每鍵一次,不含傳入之值;有給有效之 funLog 者只交給它,否則 `console.warn`).
  - 訊息格式(2026-12-24 起):型別或格式錯誤一律 `invalid opt.<對外參數名>[<索引或鍵>]: must be <說明>`,不含傳入之值,條件寫在說明內(例如 `invalid opt.operOrm: must be a function when opt.useDbOrm is true`、`invalid opt.useDbOrm: must be a boolean when opt.<鍵> is given`、`invalid opt.kpOrm[<表>]: must be an EventEmitter`、`invalid opt.genTag: must return a non-empty string`);kpOrm 之 `on` 於註冊時拋錯者為執行期異常,訊息 `kpOrm[<表>] can not listen to change events`;函數名衝突用描述式(見 R5).
  - 執行期異常(使用端 genTag 拋錯或回傳非非空字串、kpOrm 之 on 拋錯):Sync 先算時間戳並檢查,再逐表掛監聽並註冊 changeTableTags(任一失敗即移除已掛者),全部成功才寫時間戳檔;WServWebdataServer 之 try/catch 依序 clearBroadcast、clearSync(見 R13).此時傳入之事件物件已被擴充,文件註明不可再以同一事件物件重建.
  - 建構完成後之 genTag(kpOrm 發出 change 時呼叫):拋錯或回傳非非空字串(含 Promise)者,不拋回發出 change 之處,以內建產生器(`src/genTagDef.mjs`)之值照常推播並發 error 事件 `{ msg:'genTag error', err }`(`WServWebdataServer` 之 `genTagSafe`;回傳之 Promise 另接拒絕).建構期之檢查用未包裝之 genTag.
- 單一擁有者:資料通道之規則在 Exec 之 `parseOpt`;同步之規則在 Sync 之 `checkOpt`(同步是否啟用亦由其回傳);跨兩者之規則(useDbOrm、kpOrm、tableNamesSync 型別、同步表須有 select)與 fpTableTags、genTag、maxClients、onTrace 在 WServWebdataServer 之 `parseOpt`,其中同步表之檢查為 `checkTablesSync`,函數名之檢查為 Exec 之 `checkFuncNames`(兩者執行中加入資料表時共用,R31);必填鍵與陣列鍵之讀法在 `src/readOpt.mjs`(`readRequired`、`readList`、`readNames`);`kpFunExt` 之走訪與快照在 Exec 之 `readFuncs`.Exec、Sync 建構時仍呼叫自己的檢查函數(同一函數,非重寫).
- 盤點:`git grep -n "throw new Error" -- src`;`git grep -n "parseOpt\|checkOpt" -- src`;`git grep -n "clearBroadcast" -- src`;`git grep -n "getOptReader(" -- src`(5 處:兩端建構子、Exec,與 addTables 之輸入 2 處,R31);`git grep -nE "\bopt\.[a-zA-Z]+" -- src` 之可執行行應只有內部參數(選項不直接讀 opt).
- 站點:上列各檢查(已套);`src/WServWebdataServerSync.mjs` checkOpt 之 `if (!iseobj(kpOrm)) return false`(刻意不套:kpOrm 為內部函數之一般參數,空物件代表無同步事件物件而不需同步,業主裁示);instWConverServer 非物件時改建 evem(刻意不套:既有設計,有 log〔webdata-run01 起經 `diag`,時機不變,R18〕,w-sync-webdata 1.1.7 與 w-serv-broadcast 1.1.8 之伺服端仍同型;evem 可作不連線之伺服端,與前端不同,見 R12 ⓪);instWConverServer 須有 emit、on 與 off 函數(已套;2026-12-24 起 emit 亦驗為可用之函數,原只查鍵存在而於擴充傳入物件之後才由下層拋錯;off 供 w-serv-broadcast 之 clearBroadcast 移除監聽,缺者原會於停止或建構失敗之 catch 內拋 TypeError,後者蓋掉原錯誤並略過 clearSync;w-serv-broadcast 1.1.8 起其伺服端亦於建構時、副作用之前檢查同三者,但本套件先建構之 WSyncWebdataServer 已擴充傳入之物件,故本套件之前移檢查仍必要).
- 測試:`test/unit-WServWebdataServer.test.mjs`〈設定錯誤於建構任何元件之前拋錯且不留副作用〉(以建構前後比對自有鍵、方法參照、execute 監聽數、計時器數、使用端 ORM 監聽數、既有時間戳檔內容,並斷言 genTag 0 次)、〈資料同步〉;`test/unit-authorizeExec.test.mjs`〈建構檢查〉;`test/unit-optDefaults.test.mjs`(取預設之鍵、提示、每鍵讀一次、`opt` 與 kpFunExt 之型別);`test/unit-genTag.test.mjs`(建構完成後之 genTag).

### R3 useDbOrm 預設 false

- 規則:WServWebdataServer 與 Exec 之預設一致為 false;開啟資料通道須使用端明示(未指定卻給設定時拋錯,見 R2).
- 盤點:`git grep -n "useDbOrm = " -- src` → 兩處皆 false.
- 測試:「未給opt時不拋錯且無表操作」、「useDbOrm未給或非布林且未給資料通道設定時視同false」、「useDbOrm未給或非布林卻給了資料通道或資料同步之設定時拋錯」、「useDbOrm=false時…皆不拋錯」、「明示useDbOrm=false時不檢查」.

### R4 授權只作用於表操作

- 規則:authorizeExec 只在 buildFuncs 之表操作內呼叫.系統函數無授權函數,其身分要求見 R16(sysFuncsPublic)、R17(輪詢).
- 站點:表操作(已套);kpFunExt(刻意不套:逐一手寫之明示開放,各自把關,含函數層級之角色或成員檢查);`[sys:getFuncList]`、`[sys:getTableTags]`(刻意不套 authorizeExec:系統函數,改依 R16 之身分關卡);`[sys:polling]`(刻意不套 authorizeExec,改依 R17 之身分關卡).
- 測試:「kpFunExt與系統函數不經授權函數」;api「kpFunExt不經授權函數」.

### R5 函數名之路徑規則(前後端共用單一模組)

- 規則:前端依函數名之路徑把後端函數綁成物件(例如 `tabA.select` 綁為 `$fapi.tabA.select`).解析(lodash `toPath`)、綁定與取值(只沿自有屬性,不讀寫繼承屬性)、衝突檢查全部集中在 `src/funcPath.mjs`,前端 bindFuncs／refreshTable 與後端檢查共用.後端對全部表操作與 kpFunExt 檢查:①路徑不得為空、不得有空段、各段不得為 `__proto__`、`constructor`、`prototype`;②kpFunExt 不得以 `[sys:` 開頭;③kpFunExt 之頂層名不得為任一表操作之頂層名(表名),`tabA`、`tabA.count`、`tabA[select]` 皆不可;④不同函數名不得解析為同一路徑(例如 `a.b` 與 `a["b"]`、`tools.run` 與 `tools[run]`),亦不得互為前綴(例如 `a` 與 `a.b`;表名 `a` 與 `a.select` 時其 select 互為前綴),完全同名者視為同一函數.系統函數以 `kpFunSys` 傳入,不受②～④限制.
- 理由:③防止 kpFunExt 覆蓋或看似表操作而不經授權;④前端綁定時後者會覆蓋前者,或同步取錯表;只沿自有屬性是避免以 Object.prototype 之名稱(例如 `toString`)為父節點時把函數寫到內建函數上,並避免字面鍵(例如 `["a.b"].other`)遮蔽路徑.
- 訊息:`table operation[<名>] can not be bound by the client`、`kpFunExt[<名>] can not be bound by the client`、`kpFunExt[<名>] can not use the reserved prefix [sys:`、`kpFunExt[<名>] conflicts with the table operations of table[<表>]`、`<table operation|kpFunExt>[<後者>] conflicts with <table operation|kpFunExt>[<前者>] on the client binding path`.
- 單一擁有者:`src/funcPath.mjs`(解析、綁定、補綁〔`addFuncByPath`,不覆蓋既有成員,R32〕、取值、衝突);Exec 之 `checkFuncNames` 呼叫之(建構時與執行中加入資料表時共用,R31).
- 盤點:`git grep -n "funcPath" -- src`;`git grep -n "lodash-es/set\|lodash-es/toPath" -- src`(只應出現於 funcPath.mjs).
- 站點(2026-10-13 讀碼):perm、api、task 之 kpFunExt 皆為扁平名稱,不與表名同名,彼此不互為前綴(已套,不會拋錯);sso 為 useDbOrm false.
- 測試:`test/unit-WServWebdataServer.test.mjs`〈函數名之路徑衝突〉;`test/unit-WServWebdataClient.test.mjs`〈函數名之路徑綁定〉;`test/unit-authorizeExec.test.mjs`〈建構檢查〉命名相關.

### R6 前端可呼叫者只限 funcs 之自有屬性

- 規則:函數查找用 `Object.prototype.hasOwnProperty.call(funcs, func)`;不可用 wsemi `haskey`(其為 `key in obj`,含繼承屬性).
- 不在清單內者回固定訊息 `can not find function`,不回顯所送之名稱、不發事件(遠端可任意觸發).
- 盤點:`git grep -n "haskey(" -- src`.
- 站點:Exec 函數查找(已套);Exec `haskey(input, '__sysToken__')`、`haskey(input, '__sysInputArgs__')`(刻意不套:判斷協定鍵是否存在);WServWebdataServer/Client `haskey(inst, 'emit')`(刻意不套:判斷事件物件,其後另以 `isCallbackFun` 驗 emit).
- 測試:「Object.prototype之名稱不可呼叫」(unit 6 名、api 3 名).

### R7 各關卡之非 Error 拒絕值原樣成為前端拒絕值,Error 改回固定訊息(kpFunExt 除外)

- 規則(2026-12-24 起依拒絕值是否為 Error〔wsemi `isErr`〕而分;原一律原樣):
  - ①**非 Error 之值**(語系鍵字串、一般物件等)為使用端刻意給前端者,原樣成為回應之 msg,不因來自何關卡而異.
  - ②**Error**(含檢查逾時)代表檢查或資料庫操作本身失敗,對前端只回固定訊息,原錯誤只進 error 事件:getUserIdByToken、authorizeExec 為 `permission denied`,operOrm 為 `can not execute function`.
  - ③**kpFunExt 之函數**為前端要求執行之程式,其 Error 屬結果內容,照舊回給前端,另發一則事件.
  - ④authorizeExec、operOrm 之 Error 於 buildFuncs 內包成 `StageError`(只在 Exec 內流通)以帶出階段,其餘值不包;execFunCore 依階段取 `kpStageMsg` 之固定訊息.
  - ⑤套件自訂之拒絕訊息一律字串.
  - ⑥**檢查函數不經 pm2resolve**,一律經 `src/callCheck.mjs`:pm2resolve 把 `{ reason:'cancelled' }` 形狀之拒絕值換成空字串,與①不合(原載「把同步 `throw null` 視為成功」於 wsemi 1.9.126 已不成立,得 `{ state:'error', msg:null }`).函數本體(表操作之外層包裝、kpFunExt)仍經 pm2resolve,故此形狀之拒絕值成為 `{ state:'cancelled', msg:'' }` 而不發事件.
- 2026-10-29 起(R18):「原樣」指**不含憑證或 token 者原樣**;含者(網址帳密、password／token 等鍵值、該次請求自己之 token、已反查得身分之 token,見 R18 ⑤)經該次請求之遮罩(`own.mask`／`maskResult`)遮為 `***`;本套件自身之固定詞彙拒絕訊息(`ownMsgs`)不遮;成功之資料不遮.
- 序列化後前端所見(實測):字串 → 原字串;物件 → 原物件;Error → `'Error: 訊息'`(wsemi `obj2stru8arr.mjs:123-124`);undefined → undefined;null → null.不支援之格式見 D1.
- 盤點:`git grep -n "pm.resolve(" -- src/WServWebdataServerExec.mjs`.
- 站點:getUserIdByToken 之 catch(已套);authorizeExec、operOrm 之 catch(buildFuncs,已套);函數呼叫之 pm2resolve(已套);內層 catch(只由參數展開失敗等呼叫層拋錯觸發,回 `can not execute function` 並發事件);表操作與系統函數之結果為未標記階段之 Error 者(參數個數過多時,展開後之呼叫於 pm2resolve 內拋錯而成為結果,不進內層 catch;以 kpFunExt 之函數名快照 `namesExt` 分辨),處置同內層 catch(已套);kpFunExt 之函數遇此情形無從與其自身之 Error 分辨,依③處置(刻意不套);外層 catch(協定鍵取值拋錯等,同上).
- 測試:`test/unit-checkFun.test.mjs`(各函數 × Error／非 Error／逾時之回應與事件);〈授權流程〉reject 各型別;〈getUserIdByToken之拒絕〉全部;api tabKey、tabErr、getUserIdByToken.

### R8 回應必送出一次,事件監聽器不可 reject

- 規則:依 w-conver-hapi 契約(2.1.7 之 `WConverhpServer.mjs:681` @returns;2.1.6 為 :663),execute 監聽器為同步函數;各分支皆 settle pm(例外:廣播運作中之 `[sys:polling]` 由 w-serv-broadcast 以 verifyPolling 非同步結算,execFun 只略過、不回應、不回傳 pm,R17 ⑤);先 settle 再發事件(伺服端一律經 Exec 之 `emitErr`);同一次失敗恰一則事件;本套件之 error 事件一律經 wsemi `evEmit`(隔離監聽者之拋錯).
- 伺服端資料通道之 error 事件全集:getUserIdByToken 之拒絕或逾時為其拒絕值本身;其餘為 `{ msg, func[, err] }`,`msg` 為 `invalid userId: must be a string`、`permission denied`(系統函數無身分)、`authorizeExec error`、`operOrm error`、`kpFunExt error`、`can not execute function`;另有 `{ msg:'genTag error', err }`(R2).**不發事件者**:非 Error 之拒絕值、授權未放行、不在清單之函數、find 不合白名單、協定鍵缺漏、token 過長(後四者遠端可任意觸發,事件數不得由遠端決定).
- 單一擁有者:Exec 之監聽器與 execFun;前端之 `emitError`.
- 盤點:`git grep -n "on('execute'" -- src`;`git grep -n "\.emit('error'" -- src`(應為 0);`git grep -n "err.message" -- src`(應為 0);`git grep -nE "^\s*emitErr\(" -- src/WServWebdataServerExec.mjs`(8 處).
- 站點:Exec 之 execute 監聽器(已套);前端各 error(已套).
- 測試:〈execute監聽器之契約〉2 條;「reject undefined時仍回應error而不懸置」;`test/unit-checkFun.test.mjs`(每案斷言事件之則數與內容;〈error事件之各站點〉逐處觸發 8 個站點並釘住站點數);回應先於事件由 `test/tools/serverHarness.mjs` 之 `waitReply` 對凡以 `send` 派發之案一律檢查.

### R9 getUserIdByToken 之取值

- 規則:結果(原生 Promise 與其他 thenable 一致,經 `callCheck` 取得)以 `src/parseUserId.mjs` 判定:字串原樣(空字串為無身分);`undefined`、`null` 視為空字串;**其他值(數字、布林、物件、陣列、函數、包裝字串等)拒絕該次呼叫**(2026-12-24 起;原一律視為空字串而繼續執行,身分反查寫錯者會靜默變成匿名).拒絕時前端得 `permission denied`(輪詢為固定訊息),事件為 `{ msg:'invalid userId: must be a string', func }`,不帶該值.
- 單一擁有者:`src/parseUserId.mjs`(Exec 與 genPollingGate 共用).
- 盤點:`git grep -n "parseUserId(" -- src`(呼叫 2 處).
- 測試:`test/unit-checkFun.test.mjs`〈反查結果之型別〉;「回傳非原生Promise之thenable時以其結果為userId」.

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

### R12 前端之設定檢查與同步時序

- 規則:⓪instWConverClient 須為有效物件、具 emit 與 on、具 removeListener 或 off、具 execute,(2026-12-24 起 emit 亦驗為可用之函數)違反即於建構任何元件之前依序拋 `instWConverClient is not an effective object`／`instWConverClient is not an EventEmitter`／`instWConverClient.execute is not a function`(與 w-serv-broadcast 前端同訊息,1.1.8 起其亦於建構時檢查 on;removeListener 或 off 為本套件停止時移除監聽所需,2026-10-13 第六輪加;本套件之檢查須先於 WSyncWebdataClient 之建構,且先於 opt 之檢查);不改用 evem(前端無 execute 即無法輪詢);①getServerMethods、recvData 必須為函數,getToken 有給須為函數,違反即於建構任何元件(含輪詢)之前拋 `invalid opt.<名>: must be a function`;getRefreshState、getRefreshTable、getBeforeUpdateTableTags、getAfterUpdateTableTags 給了而非函數者視為未給,取預設(R2〈取預設之鍵〉);①'執行環境須內建 AbortController(本套件之 acSelf 與 w-serv-broadcast 1.1.9 起之輪詢中止皆需要),缺者於 opt 之檢查之後、建立 acSelf 與建構任何元件之前拋 `AbortController is not available`(與 w-serv-broadcast 1.1.9 前端同訊息;2026-10-13 第七輪,配合 1.1.9);②函數清單綁定完成前略過同步廣播,綁定後 core 以 `[sys:getTableTags]` 取得當下全部時間戳;③refreshTable 之失敗路徑(缺表、缺 select、select 失敗)一律 `input.pm.reject(...)`:缺表／缺 select 以固定字串 `can not find table operations`／`can not find table operation select`(不帶表名,同一事件已有 `tableName`),select 失敗以原拒絕值;由 w-sync-webdata 發出一則 `{msg:'can not get table data: <表>', err, tableName, timeTag}` 之 error 並不推進該表時間戳,本套件不另發 error;禁止以 `resolve([])` 結束失敗;重取之處置見 R32、R33(未得到回覆者另記為待重取);④使用端回呼一律經 `callHook`(同步拋錯與 `async` 回呼之拒絕皆經 `failHook`:運作中改發 error、停止後改診斷輸出,依失敗到達時是否已停止判定;不等待其 Promise,不中斷同步;停止後不呼叫,見 R14);⑤`updateTableTags` 之回傳 promise 接 catch(w-sync-webdata 1.1.7 起恆 resolve,保留為防禦).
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

### R15 資料通道對 select/delAll 之 find 做形狀與運算子白名單,授權所見即交給 ORM 者

- 規則:資料通道是 input 來自不可信客戶端之唯一處(procOrm 同時服務伺服端程式,不宜放客戶端白名單),故 buildFuncs 對 `methodsFind = ['select', 'delAll']` 之表操作,於 `authorizeExec` **之前**以 `src/checkFind.mjs` 之 `checkFind` 檢核 find(`__sysInputArgs__[0]`);通過者以全新複本取代之,授權函數與 operOrm 收到同一份.白名單為固定集合,不開 opt(需要更豐富查詢者走 kpFunExt,自行呼叫 procOrm 並把關).規格句(測試註解以 `R15 S<n>` 標註):
  - **S1** find 僅可為未給(`undefined`)或一般物件(原型為 `Object.prototype` 或 `null`,無 Symbol 鍵、無不可列舉之自有屬性);`null`、陣列、字串、數字、布林、二進位、Date、RegExp、Map、Set、函數、Symbol、BigInt、類別實例一律拒絕(理由:非條件物件在 lmdb/level/lowdb/reladb 被當成無條件而回全表,違反 dspec〈一之一〉).
  - **S2** 鍵須為識別字(`/^[\p{L}_][\p{L}\p{M}\p{N}_]*$/u`),長度 ≤128,故 `$` 開頭(`$where`、`$expr`、`$function`、`$or`、`$custom`…)、點號、空白、符號、數字開頭皆拒;**不得為 `Object.prototype` 之成員名**(`k in Object.prototype`:含 `__proto__`、`constructor`、`toString`、`hasOwnProperty`…,與 reladb `cvFind.mjs` 同法)、不得為 `prototype`、**暫行不得為 `length`**(w-serv-orm 之 `castIdFind` 以 lodash `each` 迭代使用端物件,具整數 `length` 者被當陣列樣物件而條件整個消失:select 回全表、delAll 全刪、寫入列遺失且主鍵被改;該缺陷另案修正中,**本暫行規則保留至另行裁示**,移除須同時升 w-serv-orm 相依下限,屬下游 w-web-* 之事);鍵數 ≤64.
  - **S3** 值須為純量(字串 ≤1024 字元且不含 NUL、**有限**數字、布林;**不含 null**)或「恰含單鍵 `$in` 之物件,其值為純量之密集陣列(無額外屬性、無稀疏洞),且**整個 find 之 `$in` 元素總數 ≤1000**(跨鍵合計,不逐鍵計;超過以 `tooManyIn` 拒絕,2026-10-17 run04 由逐鍵計改為合計)」;`$in` 不限欄位(通道不知主鍵名);巢狀物件/陣列之等值、`$in` 以外之運算子、`$in` 與他鍵並存、非純量元素一律拒;空 `{}` 與空 `$in:[]` 通過(空 `$in` 不占額度,等值之純量值亦不計).元素總數上限 1000 依實測:mingo 系 `$in` 成本 ∝ 列數×元素數(8000 列×10000 元素 4.85 s;×1000 元素 216 ms),且逐鍵計時 64 鍵並存可達 64,000 元素(外審 opus 實測 2000 列各條件皆命中:1 鍵×1000 元素 54 ms,64 鍵×1000 元素 2896 ms,約 54 倍),故以合計封頂.
  - **S4** 不合者以**字串** `invalid find[<原因碼>]` 拒絕(`Promise.reject`,原因碼:notObject、badKey、badOperator、badValue、badIn、tooManyKeys、tooManyIn;不回顯客戶端值),不呼叫授權函數與 operOrm;**先驗後授權**(授權函數只見白名單形狀,未授權者僅多得到不含資料之 `invalid find[…]`).被拒形狀不發 error 事件、不輸出 log(同 L5;`unit-checkFind` 以 `inst.on('error')` 計數與攔截 console 驗證);日後若加結構化 log,不得含客戶端值.`checkFind` 不拋出:檢視客戶端所送之值時拋錯(getter 拋錯、已撤銷之 Proxy、反射陷阱拋錯,皆非 JSON 可達,供 kpFunExt 作者於行程內傳入任意值之契約)一律以 `notObject` 拒絕.
  - **S5** 通過者交授權函數與 operOrm 之 input 為**全新且凍結**之複本(同一份;頂層值與 `$in` 之元素各只讀一次,故 getter/Proxy 無從在檢核與使用之間換值);授權所見即交給 ORM 者(**ORM 邊界以內**:operOrm 收到同一份;其下 w-serv-orm 之 procOrm 對字串型主鍵之 `id` 條件把有限數字(含 `$in` 元素)轉為字串(`getMapOrm.mjs` 之 `castIdValue`,R-ID-02,文件 `WServOrm.mjs:20`)才交後端,授權函數收到的仍是數字,故依 `id` 判斷之授權函數須以 `String()` 正規化後比較——為 w-serv-orm 既有且有意之正規化,不在本套件處理,README 與 JSDoc 載明).複本為凍結物件:就地修改不生效(嚴格模式下拋 TypeError,非嚴格模式靜默忽略),operOrm 與 w-serv-orm 之 `addFunCheck`、`addFunPreProcessing` 收到之亦為此複本,需補條件須建新物件.
  - **S6** 適用於 methodsExec 中之 `select`、`delAll`,**delAll 與 select 同規則**(未給與 `{}` 放行;`checkFind` 之 `requireKey` 選項保留但**預設關**,供「delAll 須至少 1 個條件」之政策取捨——Q11 已由使用者 2026-10-17 裁示不採: delAll 與後端一致,不給條件即全刪,不另加通道專屬限制,見〈delAll 通道語意〉);其餘方法暫不檢(insert/save/del/mix 之形狀檢核與「未給 methodsExec 之預設改 `['select']`」為破壞性,另立排程第 59 項).
  - **S7** `__sysInputArgs__` 須為陣列(對所有函數,含 kpFunExt 與系統函數),否則 `{state:'error', msg:'invalid input'}`,不呼叫 getUserIdByToken 與任何下游(原字串被展開成逐字參數,物件/數字/null 以內部錯誤文字回應).
  - **S8** 第 1 參數之後之參數不交給授權函數與 operOrm(D3,維持丟棄,不拒絕).
- 理由:run02 審查以真 HTTP 經本套件、真 w-serv-orm、五個真後端實送 87 案(435 格),最小白名單外 63 案通道拒收 0.MongoDB 後端會執行客戶端字串 `$where`/`$function`(delAll `{$where:'true'}` 刪 3/3 列);mingo 系 `$regex`/`$expr` 被接受;`$in` 與深度巢狀為同步阻塞成本;`length` 使條件消失.授權函數若依 input 判斷,則「授權所見」須等於「ORM 所收」才有意義,故以凍結複本取代.白名單**不統一各後端語意**(陣列欄位包含、數字字串、大小寫由各後端決定,dspec 一),授權函數若以嚴格字串比對 input 須知此差異.
- 單一擁有者:`src/checkFind.mjs`(純函數,回傳 `{ok, find|reason}`,常數 `MAX_KEYS`、`MAX_KEY_LEN`、`MAX_STR`、`MAX_IN`、`REG_KEY`、`KEYS_DENY` 隨檔匯出;可由 `w-serv-webdata/src/checkFind.mjs` 引用,供 kpFunExt 作者重用,Q12);`src/WServWebdataServerExec.mjs` 之 `methodsFind`、buildFuncs 函數首段(S4–S6)、execFun 於 `input = input.__sysInputArgs__` 之後(S7).
- 盤點:`git grep -n "checkFind\|methodsFind" -- src`(Exec 內:import 1、`methodsFind` 宣告 1、buildFuncs 內 `includes` 與呼叫各 1);`git grep -n "operOrm(" -- src`(仍只 1 處,其前依序為 find 類方法之 checkFind 與 authorizeExec);`git grep -n "Array.isArray(input)" -- src/WServWebdataServerExec.mjs`(S7,1 處);`git grep -n "invalid find\[" -- src`(S4 組字,1 處);`git grep -n "\.\.\.input" -- src/WServWebdataServerExec.mjs`(展開處只在 S7 之後).
- 站點全集與判準:
  - select、delAll(已套).
  - insert、save、del、mix(刻意不套:Q8,下游只開 select、w-serv-orm 已檢各列須為物件;形狀檢核與預設值改動排程第 59 項;測試以行為鎖定標註).
  - methodsExec 文件所列(select、insert、save、del、delAll,另有 mix)以外之方法名,例如 w-orm-* 實例另有之 `selectByPk`、`insertBulk`(2026-10-17 讀 `w-orm-lowdb/src/WOrmLowdb.mjs:1053-1060`;w-serv-orm 的 procOrm 只認 select/insert/save/del/delAll/mix,故只有使用端自訂 operOrm 才可達):刻意不套,其 input 非 find 條件,與 insert 類同屬 Q8 另案.
  - kpFunExt(刻意不套:R4 逐一手寫之明示開放,各自把關;checkFind 可由 `src/checkFind.mjs` 重用,kpFunExt 收到原始 `...input` 為旁路).
  - 系統函數(`[sys:getFuncList]`、`[sys:getTableTags]`;find 檢核不適用,S7 之陣列檢查已套).
  - 同步表之 select(前端不帶參數,`__sysInputArgs__=[]`,find 為未給,通過).
  - find 以外之參數(order、sort、limit 等):D3 丟棄,不可達 ORM(`getMapOrm.mjs` 只傳 find 給 `wo.select`).
- 測試:`test/unit-checkFind.test.mjs`(純函數 + evem 不開網路)、`test/api-checkFind.test.mjs`(真 HTTP 埠 9002,自寫客戶端以 `WConverhpClient.execute` 直送,驗 JSON/二進位往返後之形狀);既有 `test/unit-authorizeExec.test.mjs`、`test/api-authorizeExec.test.mjs` 之斷言不變.缺陷重現者於舊碼紅、行為鎖定者於舊碼綠(紅綠與變異結果見 run03 修正報告與〈測試對照〉).

### R16 系統函數之身分關卡(sysFuncsPublic)

- 依據:跨套件原則 `主控跨套件規格〈使用者身分驗證原則〉` §二2(getUserIdByToken 即驗證身分之步驟)、§二7(系統函數:只回公開資訊者可公開,會回資料或改變狀態者須身分);使用者 2026-10-23 裁示(函數名稱清單可公開,其餘框架函數應驗身分者一律 token);主控裁定 Q1(webdata-run01 原採①預設只公開 `[sys:getFuncList]`;**2026-10-24 改裁②:預設三者皆公開、嚴格設定由使用端顯式 `['[sys:getFuncList]']`**,理由:已發布之 w-web-perm/api/task/sso 前端建置檔用舊前端元件〔輪詢不帶 token〕,預設收緊會使其即時同步失效、sso 登入頁不可用;跨套件原則:框架預設多為放行,使用方須自行設定;見 decisions.tsv `webdata-run01-receipt`)、Q3(因無身分被拒時發 error 事件);審計 `主控任務 20261023213314 之〈webdata-inv01-審計報告〉`.
- 規則:
  - ①系統函數全集 `sysFuncs = ['[sys:getFuncList]', '[sys:getTableTags]', '[sys:polling]']`(Exec 模組常數;亦是 `sysFuncsPublic` 元素之合法集合,與 R5 ② 之保留前綴 `[sys:` 對應).
  - ②`opt.sysFuncsPublic`(**預設 `['[sys:getFuncList]', '[sys:polling]', '[sys:getTableTags]']`**,即升級前行為;建議使用端在前端改用帶 token 之元件後設為 `['[sys:getFuncList]']`):列於其中之系統函數,`getUserIdByToken` 得空字串亦放行;未列者須得非空字串 userId,否則回 `{state:'error', msg:'permission denied'}`(固定鍵、不回顯 token)、不執行,並發 error 事件 `{ msg:'permission denied', func }`(系統函數無使用端授權函數可記錄,error 事件為唯一觀察點).
  - ③反查拋錯、reject、逾時或結果型別不符一律拒絕(含公開者與表操作、kpFunExt):回應依 R7(非 Error 原樣,Error 與逾時為 `permission denied`)與 R9,error 事件為原拒絕值.
  - ④`sysFuncsPublic` 只放寬系統函數之空 userId.**表操作與 kpFunExt 之空 userId 語意不變**(交 authorizeExec 或函數自行把關;sso 全部 kpFunExt 依賴此語意).
  - ⑤設定檢核同 R2:有給須為陣列,元素須為三個系統函數名之一,否則於建構任何元件之前拋 `invalid opt.sysFuncsPublic: must be an array of …`／`invalid opt.sysFuncsPublic[<索引>]: must be one of …`;快照(建構後修改原陣列不生效);與 useDbOrm 無關(不列入「未指定 useDbOrm 卻給設定」之檢查).
  - ⑥協定鍵缺漏(無 `__sysToken__`/`__sysInputArgs__`)、token 過長(R29)、參數非陣列於反查之前即拒絕(B5).不存在之函數名亦先反查再判斷(不變).
- 單一擁有者:Exec 之 `parseOpt`(檢核、預設與快照)與 execFun 之身分檢查(單點);WServWebdataServer 之 `parseOpt` 只讀取並轉交給 Exec 之 `parseOpt`.
- 盤點:`git grep -n "sysFuncsPublic" -- src`;`git grep -n "sysFuncs\b" -- src/WServWebdataServerExec.mjs`.
- 站點全集(系統函數 3 × 預設公開/建議須身分):`[sys:getFuncList]` 預設公開、建議亦公開(已套;內容只含函數名稱,L2);`[sys:getTableTags]` 預設公開(相容)、建議嚴格設定時須身分(回同步表名與時間戳);`[sys:polling]` 預設公開(相容)、建議嚴格設定時須身分(經 R17 之鉤子).下游設定:w-web-sso(`getUserIdByToken` 固定回空字串、`useDbOrm:false`,未登入前端依序呼叫此三者〔審計實測〕)維持預設或顯式列出三者,**不得**採嚴格設定;w-web-perm/api/task(`getUserIdByToken` fail-closed、前端 `useWaitToken:true`)於前端改用本版元件之同一版本設為嚴格設定(排入各自連動輪);w-serv-hapi 之測試伺服器因預設相容,未補任何設定即可(`unit-optDoc` 仍須其 JSDoc 補 `@param opt.sysFuncsPublic`,見修正報告).
- 測試:`test/unit-sysFuncs.test.mjs`〈R16 系統函數之身分關卡〉15 條(矩陣:2 系統函數×9 token 狀態×11 設定〔sysFuncsPublic 之 8 個子集＋未給＋null＋重複〕;預設相容、嚴格設定、舊前端元件之相容);`test/unit-WServWebdataServer.test.mjs`〈設定錯誤…〉2 條(含自訂迭代器之快照順序);`test/api-sysFuncs.test.mjs`(perm 型嚴格/預設、sso 型三者/預設/嚴格,新舊前端元件).

### R17 輪詢([sys:polling])之身分關卡、略過與 clientId 歸屬

- 依據:同 R16;主控裁定 Q2 採 2c(不取出 w-serv-broadcast 之監聽,改用其 1.1.11 起之正式鉤子 `verifyPolling` 與前端 `getToken`);L12(提供鉤子後其輪詢回覆為非同步,同一事件物件上同步回應輪詢之監聽會搶先結算).
- 規則:
  - ①輪詢輸入為 `{ clientId, mark, __sysToken__ }`(非資料通道之協定;`mark` 為 w-serv-broadcast 1.1.91 起判斷廣播是否遺失之記號,本套件不讀),由 w-serv-broadcast 在資料通道之前處理;本套件以 `opt.verifyPolling` 注入身分關卡(`src/genPollingGate.mjs`),execute 監聽器數量與順序不變(廣播先於 Exec).
  - ②鉤子:**輸入有 `__sysToken__` 鍵者**(含空字串;非字串以 `cstr` 轉換,同資料通道)每輪呼叫 `getUserIdByToken` 恰 1 次;**無該鍵者〔已發布之舊前端元件,輪詢輸入恰為 `{ clientId }`〕未出示 token,以空身分處理而不反查**(公開時放行,嚴格設定時回 `'empty userId'`):webdata-run01 曾因外審 sol #3 改為「無鍵以空字串反查」,webdata-run02 因預設改為三者公開〔主控改裁 Q1②〕須相容舊前端——perm/api/task 之 `getUserIdByToken` 對空 token fail-closed 地 reject,若無鍵亦反查,舊前端輪詢會被拒而即時同步失效;無鍵不構成繞過(無鍵＝無身分＝與反查得空字串同,是否放行只看 `sysFuncsPublic`);反查拋錯、reject(含 falsy 值 undefined、null、false、0、空字串)或逾時(R26)→ 鉤子拋出(廣播以固定訊息 `[sys:polling] permission denied` 拒絕,error 事件為 `{ msg:'[sys:polling] verifyPolling error', err:<原拒絕值或逾時錯誤> }`);`undefined`、`null` 視為空字串,其他非字串回 `'invalid userId: must be a string'`(R9);非字串之 token 經 `cstr` 後過長者回 `'invalid token'`(字串已由廣播先拒,R29);空字串且 `[sys:polling]` 未列於 sysFuncsPublic → 回 `'empty userId'`(拒絕);廣播要求嚴格 `true` 才放行,拒絕時回描述字串(另有 `'empty userId'`、`'clientId belongs to another userId'`、`'stopped'`)供其 error 事件 `{ msg:'[sys:polling] permission denied', err }` 稽核,前端只見固定訊息.
  - ③clientId 歸屬:首次放行時綁定 clientId→userId(公開時匿名者為空字串),其後以不同 userId 輪詢同一 clientId 即拒;**唯匿名之綁定可由有身分者直接改綁**(2026-12-24;反向與換成他人身分不可),且**只准進入關卡晚於該綁定之序號者**(2026-12-25;輪詢進入關卡時、綁定之序號更新時各取一個遞增序號,以序號比先後,不用時刻:同一毫秒內之先後亦須可分).綁定之序號**只在建立(含改綁、解除後重新建立)或距上次放行已滿 10 秒之放行時更新**,同身分刷新而未滿 10 秒者沿用原序號:連續刷新之匿名綁定,其使用者自建立起未變,每次刷新都更新會使有身分者於匿名輪詢較密時持續被拒;要防的是原綁定已解除或其使用者可能已離線而由後來者進入.較早進入而反查較慢者完成時,該 clientId 可能已由後來之匿名者使用中,改綁會使在線者其後之輪詢被拒而收不到廣播,故該次拒絕;進入時綁定已建立而匿名者持續輪詢者,反查完成之該輪即放行.改綁之理由:公開輪詢而前端首輪 token 未備妥者,原被拒約 10 秒且其間之廣播遺失;匿名者取得之廣播本就公開,改綁不擴大可見範圍,代價見 L25.檢查與綁定在反查之 await 之後同步執行(`claim`,其後不得再有 await;並發時先完成者勝).保證範圍為**綁定存活期間內 userId 一致、先到先綁**,並非證明初次輪詢者原本擁有該 clientId(連線識別由伺服端產生並綁定已驗證身分者才有該保證,對標 Socket.IO、SignalR;本套件沿用前端自訂 clientId 之既有協定,外審 sol #5);clientId 為任意非空字串,大小寫視為不同,`__proto__`、`constructor`、含點或括號者皆為一般識別(綁定用 Map).
  - ④綁定之生命週期(2026-12-24 改寫;原靠 `clientLeave` 事件解除):只記 `{ userId, t, n }`,`t` 為該 clientId 最後一次**被本關卡放行**之時刻,`n` 為綁定之序號(③).他身分來輪詢時:距 `t` 未滿 10 秒(w-serv-broadcast 之在線逾時)者拒絕;滿 10 秒者以廣播之 `hasClient(clientId)` 判定,不在線者解除而改由他身分綁定,仍在線者拒絕且不改 `t`.一次判定處理全部滿 10 秒之綁定;**兩次判定至少相隔 1 秒**,未滿者不判定而拒絕(一次判定逐一查詢全部滿 10 秒之綁定,成本與綁定數成正比,不得由遠端決定次數;2026-12-25 起改用 `hasClient`,不再以 `getClients()` 複製全部在線者,綁定與解除之行為不變).建立新綁定時每 10 秒至多清理一次殘留之綁定,不另設計時器.系統時間往回調者,晚於現在之時刻改為現在(只使等待重新起算).`clearBroadcast` 時全部解除並結束在途之反查,其後不再綁定;被本關卡拒絕之輪詢不建立、不刷新綁定(放行後才被下層拒絕者見 L22 ⑤).
    - 10 秒不可改短:放行到廣播記為在線之間有數個微任務,短於此者兩個身分會同時被放行.
    - 不靠事件之理由:收到 `clientLeave` 時該 clientId 可能已由原身分重新進入;使用端先註冊之監聽拋錯時本套件收不到.
    - 前端身分改變而 clientId 未變者被拒至舊綁定解除,時間見 D4.
  - ⑤execFun 對 `[sys:polling]`:廣播運作中**只略過**(不回應,且不可回傳 pm:async 函數回傳 pm 會跟隨其狀態,廣播 `pm.reject` 時 execute 監聽器之 catch 會多發一則 error);廣播已停止(包裝後之 clearBroadcast 已呼叫)或未建構(單獨建構 Exec)回 `{state:'error', msg:'invalid token'}`,不反查(L16).
  - ⑥前端:`WServWebdataClient` 把 `getToken` 交給 w-serv-broadcast 前端(`new WServBroadcastClient(inst, { getToken, tokenTimeoutMs })`),輪詢每輪呼叫並放於 `__sysToken__`;不加停止閘門(輪詢之生命週期依 w-serv-broadcast,R14 ⑥:只 clearSync 時輪詢續行而仍帶 token).
  - ⑦伺服端 `clearBroadcast` 為包裝:先 `gate.stop()`(解除綁定、結束在途之反查與其時限計時器),再呼叫廣播之 clearBroadcast;建構之執行期異常之 catch 亦經之.本套件**不於事件物件掛 `clientEnter`、`clientLeave` 監聽**.
- 單一擁有者:`src/genPollingGate.mjs`(鉤子、綁定、解除、停止);`src/WServWebdataServer.mjs`(接線、`hasClient` 之交付、clearBroadcast 包裝);Exec(略過,`isSysPollingActive` 內部選項);Client(getToken 交付).
- 盤點:`git grep -n "verifyPolling\|genPollingGate\|isSysPollingActive\|hasClient" -- src`;`git grep -n "on('client" -- src`(應為 0);`git grep -n "sys:polling" -- src`;`git grep -n "new WServBroadcast" -- src`(Server 傳 verifyPolling、Client 傳 getToken,各 1 處).
- 站點:鉤子注入(已套);Exec 略過(已套);前端 getToken 交付(已套);clearBroadcast 包裝(已套).
- 測試:`test/unit-sysFuncs.test.mjs`〈R17 輪詢之身分關卡〉7 條(矩陣:10 token 狀態〔含無鍵〕×10 設定)、〈R17 輪詢之clientId歸屬〉;`test/unit-pollingBind.test.mjs`(綁定之建立與解除〔廣播為真正者,假時鐘〕、匿名改綁、關卡單元〔注入 hasClient、系統時間往回調、有身分者之反查較慢而匿名綁定先於或晚於其進入、匿名者先進入而後綁定、刷新距上次放行 9999 與 10000 毫秒〕、匿名輪詢密於反查耗時、滿額);`test/unit-WServWebdataServer.test.mjs`〈釋放〉;`test/unit-WServWebdataClient.test.mjs`〈輪詢帶token〉1 條;`test/api-sysFuncs.test.mjs`.變異驗證見〈測試對照〉.

### R18 診斷輸出與遮罩(依主控 dspec〈診斷輸出與遮罩〉;實作與規則帳本在 wsemi R-DIAG-01)

- 依據:跨套件規格 `主控跨套件規格〈診斷輸出與遮罩〉`(D1 單一實作、D2 預設不輸出資料值、D3 對外錯誤值不含憑證、D4 永不拋錯且有界、D5 共用語料;裁定 Q1～Q4、P1～P9)與 wsemi `sgud/rule/rulebook_diag.md` R-DIAG-01(wsemi 1.9.31 起;帳本在 wsemi,**本套件不重述其內容,也不得另寫等價實作**).來由:Gitea issue #12(2026-10-28 webdata-run01,原各套件自寫 `src/getDiag.mjs`)→ 排程第 161 項抽成 wsemi 共用(本套件 2026-10-29 mig-webdata 遷移,舊自寫 `getOptLog`／`getDiag`／`getBriefErr`／`cpDetail`／`maskStr`／`swallow` 全刪,`genTokenBook` 留本套件).
- 規則(本套件須做到的,細則以 wsemi 為準):
  - ①診斷輸出一律經 wsemi `getDiag` 之實例(`src/genDiag.mjs` 的 `genDiag(optLog, book)`);src 內不直接呼叫 console(`unit-diaglog`〈盤點〉自動檢查),不得另寫遮罩或摘要.
  - ②本套件只宣告:`secrets`=token 簿(`book.secrets()`,即 `getDiagSecrets({ values })`,近期 128 個＋進行中請求之 token;伺服端只收反查得非空身分者,⑤)、`safeKeys: ['hook', 'fn', 'reason']`(後二者供啟動提示,R27);不宣告 `codes`／`types`／`nested`／`patterns`／`paths`(無儲存路徑與帳號).
  - ③外來值(後端函數、授權函數、`getUserIdByToken`、通訊層、使用端回調所給之拒絕值或拋錯)於站點經 `diag.err`(事件、reject、throw)或 `diag.mask`(回給遠端之 `msg`);**本套件自身以固定詞彙組成之拒絕值不包**(固定字串經遮罩挖空會反推短 token;前端 `msgStop`、伺服端 `ownMsgs`〔`permission denied`、`invalid find[…]`〕與直接回應之固定字串〔`can not find function` 等〕例外).`data` 等呼叫端自身之輸入不在規則內.
  - ④`isErr` 換為 `level`(`'error'`=console.error;其他任何值=console.log);label 只用固定字串字面值,safe 之鍵限 `safeKeys`.
  - ⑤token 之記錄時點與保留:
    - 前端:`executeShell` 取得 token 後即 `book.hold(token)`,`finally` 釋放(X54);輪詢之 token 由 `book.watch` 記錄.
    - 伺服端(2026-12-25 改;原為收到即記錄):**`getUserIdByToken` 得非空身分之後**才列入 token 簿——資料通道為 `book.hold(token)` 並保留至請求結束(`finally` 釋放,X54,不得改為只 `note`),輪詢關卡為 `book.note(token)`(其後同步結束,無須保留).反查失敗、逾時、型別不符、空身分者自始至終不列入.理由:共用清單作用於全部使用者之訊息,其內容須來自已確認之身分.
    - 該次請求自己之回應與事件在任何時點皆遮住自己之 token:取得 token 後以 `genOwnMask(diag, token)` 建該次之遮罩 `own`(先套共用者,再套只含該 token 之遮罩;**先後不得對調**,對調後共用者之完整值可能認不出),其後之站點一律用 `own.mask`／`own.err`,不用 `diag.mask`／`diag.err`;成功而無須遮罩之請求不建立只含該 token 之遮罩,有須遮罩者每次請求恰一份(以建立次數驗).代價:自己之 token 包含某共用 token 時,自己之回應留下自己 token 之殘段(接受).
    - 不用 `diag.with({ values: [token] })`:其每次把共用清單併成新的一份,使整份比對器隨每次失敗之請求重建.
    - 共用清單之成員(近期與進行中之聯集)未增減時,`book.secrets()` 沿用同一份凍結物件(比對器以其身分快取):同一 token 重複請求、請求結束而仍在近期清單者皆不換份.
  - ⑥選項 `logDetail`、`funLog` 由 `genDiag.mjs` 之 `checkOptLog(rd)` 讀取,型別不對者視為未給、取預設(R2〈取預設之鍵〉;2026-12-24 前為拋錯);其回傳之固定快照交給 wsemi `getDiag`.選項給錯之提示由 wsemi `getOptReader` 輸出,不經 `getDiag`,只含鍵名與種類描述.
  - ⑦遮罩字樣 `***`(原 `[token]`);長度不足 4 之 token 不遮(wsemi reject 清單門檻);回遠端之 `msg` 為再過一層(後端連線帳密由 ORM 層 `diag.err` 負責).
- 單一擁有者:wsemi `getDiag` 等 8 函數;本套件之宣告 `src/genDiag.mjs`(`checkOptLog`、`genDiag`、`genOwnMask`)、`src/genTokenBook.mjs`(token 簿,含 `hold`／`list`／`secrets`／`watch`);呼叫站點見下表.
- 盤點指令(repo 根):
  - `git grep -n "console" -- src`,可執行行必須為 0(自動檢查:`unit-diaglog`〈盤點: src內診斷輸出之出口〉).
  - `git grep -n "diag(" -- src` → 診斷出口站點(Client 1、Server 2,自動檢查:label 為字串字面值).
  - `git grep -nE "reject\(|throw |evEmit\(|state: 'error'|(diag|own|genOwnMask\(.*\))\.(err|mask)" -- src` → 對外錯誤值站點全集,逐行對下表.
- 站點全集(2026-10-29 mig-webdata,HEAD `62bbd97` 之後;`src/` 可執行 console 0 處):

| # | 站點 | 值之來源 | 處置 |
|---|---|---|---|
| 1 | `WServWebdataClient.mjs` `emitError`(回調拋錯或拒絕、`updateTableTags` 拒絕、openOnce 流程拒絕)→ `evEmit(…'error', [toOut(err)])` | 外來(使用端回調、w-sync-webdata、通訊層) | `diag.err`(經 `toOut`) |
| 2 | 同上 `failHook` 停止後拋錯或拒絕 → `diag(label, { hook, ...diag.brief(err) }, () => err, 'error')` | 診斷出口 | wsemi `getDiag`:level `'error'`、safeKeys `['hook', 'fn', 'reason']`、detail 經 `maskDiagCopy` |
| 3 | 同上 `executeShell` getToken 拋錯／reject → `throw diag.err(err)` | 外來(使用端回調) | `diag.err` |
| 4 | 同上 `executeShell` 等 token 期間停止 → `pm.reject(msgStop)` | 固定詞彙 | 原樣 |
| 5 | 同上 `execute` 回覆 `state≠success` → `pm.reject(toOut(res))` | 外來(伺服端回覆之 msg) | `diag.err` |
| 6 | 同上 `execute` 拒絕 → `pm.reject(toOut(err))` | 外來(通訊層);中止之 reason 為 `msgStop`(固定,`toOut` 例外) | `diag.err`(`msgStop` 原樣) |
| 7 | 同上 `refreshTable` 缺表／select 非函數 → `pm.reject('can not find table operations'／'can not find table operation select')` | 固定詞彙 | 原樣 |
| 8 | 同上 `refreshTable` 停止 → `pm.reject(msgStop)` | 固定詞彙 | 原樣 |
| 9 | 同上 `refreshTable` select 拒絕 → `input.pm.reject(toOut(err))` | 外來(select 可被使用端替換) | `diag.err` |
| 10 | 同上建構期 `throw new Error('…')`(通訊物件檢查、`invalid opt.*`、AbortController);`build` 之 catch → `throw diag.err(err)`(通訊物件之 `on` 等所拋) | 固定詞彙;外來 | 原樣;`diag.err` |
| 11 | `WServWebdataServer.mjs` `diag('instWConverServer is not an effective object, …')`;啟動提示 `diag('[w-serv-webdata] no verification is set, …', { fn, reason }, undefined, 'warn')`(R27);執行期 genTag 失敗 → `evEmit(…'error', [{ msg:'genTag error', err: diag.err(err) }])` | 診斷出口 2 站,固定文字(level 分別為預設 log、`'warn'`);事件之 err 為外來 | wsemi `getDiag`(無 detail);`diag.err` |
| 12 | 同上建構期 `throw new Error(…)`(非 EventEmitter 等) | 固定詞彙 | 原樣 |
| 13 | 同上建構失敗之 catch → `throw diag.err(err)` | 混合(使用端 `genTag`／`kpOrm.on` 之外來值＋固定詞彙 Error);建構期 token 簿為空,僅套通用憑證樣式 | `diag.err`(不含憑證者原樣,身分不變) |
| 14 | `WServWebdataServerExec.mjs` `buildFuncs` → `Promise.reject(ownMsg('invalid find[…]'／'permission denied'))` | 固定詞彙(`ownMsgs` 登錄) | 原樣(`maskResult` 不遮) |
| 15 | 同上 `execFunCore` 固定回應 `invalid func`／`invalid token`(含過長)／`invalid input` | 固定詞彙 | 原樣 |
| 16 | 同上 `getUserIdByToken` 拒絕 → Error 與逾時回固定 `permission denied`,非 Error 為 `own.mask(err)`;＋ `emitErr(own.err(err))`;結果型別不符 → `permission denied` ＋ `emitErr({ msg:'invalid userId: must be a string', func })` | 外來(使用端回調) | 固定詞彙或 `own.mask`(回遠端)、`own.err`(事件) |
| 17 | 同上 `permission denied`(系統函數無身分)→ `{ msg:'permission denied' }` ＋ `emitErr({ msg, func })` | 固定詞彙＋`func`(呼叫端輸入,屬 data 類) | 原樣 |
| 18 | 同上函數不在清單 → `can not find function` | 固定詞彙(不回顯所送之名稱) | 原樣 |
| 19 | 同上函數結果:authorizeExec、operOrm 之 Error → 固定訊息(`kpStageMsg`)＋ `emitErr({ msg:'<階段> error', func, err: own.err(err) })`;表操作與系統函數之未標記階段之 Error → `can not execute function` ＋ `emitErr({ msg, func, err: own.err(r.msg) })`;其餘 → `pm.resolve(maskResult(r, own))`(非 Error 之拒絕值、kpFunExt 之拒絕值),kpFunExt 之 Error 另 `emitErr({ msg:'kpFunExt error', … })` | 外來(後端、使用端);X62 高嚴重度 | 固定詞彙或 `own.mask`(`state≠success` 者;成功之資料不遮;`ownMsgs` 不遮);事件 `own.err` |
| 20 | 同上呼叫層拋錯(參數展開等)之 catch → `can not execute function` ＋ `emitErr({ msg, func, err: own.err(err) })` | 外來文字只進事件 | 固定詞彙;`own.err` |
| 21 | 同上 `execFun` 收尾之 catch → 同 #20,用 `req.own.err`(取得 token 之前為共用之 `diag`) | 同上 | 同上 |
| 22 | 同上 parseOpt／建構期 `throw new Error(…)` | 固定詞彙 | 原樣 |
| 23 | `genPollingGate.mjs` `verifyPolling` 內反查拋錯／reject／逾時 → `throw genOwnMask(diag, token).err(err)`(w-serv-broadcast 以之發 `[sys:polling] verifyPolling error` 事件) | 外來(使用端回調) | 先 `diag.err`,再遮該次之 token |
| 24 | `genPollingGate.mjs` 回傳之描述字串(`stopped`／`empty userId`／`clientId belongs to another userId`／`invalid token`／`invalid userId: must be a string`) | 固定詞彙 | 原樣 |
| 25 | `WServWebdataServerSync.mjs` `throw new Error('invalid opt.kpOrm[…]: must be an EventEmitter'…)`、`throw err`(回滾後重拋上列固定 Error) | 固定詞彙 | 原樣 |
| 26 | 結果物件之逐筆 `err` | 本套件無此類結果物件 | 不適用 |
| 27 | `WServWebdataServer.mjs` `callUser` 之 catch → `throw diag.err(err)`:只包使用端程式(交給 Sync 之 `genTag`;執行中加入資料表時讀取 `kpOrm[表名]` 與其實體之 `on`,可能為存取器;首次有同步表時呼叫通訊物件之 `on` 註冊 `changeTableTags`) | 外來(使用端程式) | `diag.err` |
| 28 | 同上 `addTables`、`addTablesCore`、`checkRunning` 與其所呼叫之檢查所拋者 | 固定詞彙 | 原樣(`addTables` 不另以 catch 遮罩:執行期之 token 簿有值,整體遮罩會挖空固定訊息) |

- 範圍外(下層,見 README〈Diagnostic output〉):w-serv-broadcast 輪詢 `getToken` 失敗之 `{ msg:'[sys:polling] error', err }` 事件之 `err`、無 `error` 監聽者時之 `console.error`;wsemi `evEmit` 監聽器拋錯之 `console.error`.
- 測試:`test/unit-diaglog.test.mjs`(接線:選項檢核、預設摘要、funLog、logDetail、事件契約、伺服端固定文字、`genTokenBook` 含 `hold`／`secrets`、盤點)、`test/unit-diagmask.test.mjs`(對外錯誤值之站點:前端 7 條〔含 select 被替換、固定詞彙原樣、X54〕、伺服端 12 條〔含 X62、execFun 收尾、不可讀之輸入、建構失敗、輪詢、固定詞彙、X54 二條、Exec 直接建構〕、〈只有反查得非空身分之token列入共用之遮罩清單〉35 條〔兩個入口 × 五種未得身分之結果、反查進行中、有效 token 之留存與淘汰、有效身分輪詢他人之 clientId 被拒、兩層遮罩之先後、自己之 token、共用遮罩器與自己之遮罩之建立次數〕)、`test/unit-diagcorpus.test.mjs`(共用語料 `wsemi/src/_diagCases.mjs` 之適用子集,14 案,不適用者與理由見檔頭)、`test/api-diaglog.test.mjs`(真 HTTP,埠 9008~9011,第 4 條 X62 經 `WConverhpClient` 取回原始回覆)。
- 測試要點:敏感值用 `util.inspect({ showHidden: true, customInspect: false })` 完整傾印比對;形態類案不在本套件重寫(先入 wsemi 語料再修實作);站點接線案須「修前紅(舊版原樣交出外來值)、修後綠」並過變異(漏包一個站點、誤包固定詞彙、`hold` 改 `note`、提前釋放、兩層遮罩對調、`maskResult` 不遮).進行中請求之 token 是否保留,須以**他人**之回應與事件驗:該請求自己者另由其自己之遮罩遮住,分辨不出.
- 修前紅與變異:見 `主控任務 20261029002013 之〈mig-webdata-修正報告〉`.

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

### R20 不可讀之值與判斷函數之連動(wsemi 1.9.69 起判斷函數對不可讀之值回 false 而不拋錯;1.9.96 起 isfun 以 typeof 判定)

- 依據:wsemi 1.9.69(排程第 492 項第 8 批,wsemi 帳本 `sgud/rule/rulebook_judge_nothrow.md` R-JUDGE-NOTHROW-01:`is*` 對任何輸入不拋錯,型別無法判定回 `false`;`haskey` 之 `in` 判斷拋錯回 `false`;`iseobj` 之可列舉鍵走訪拋錯回 `false`;`cstr` 對函數類之已撤銷或全陷阱拋錯之 Proxy 回 `''`,其餘不可讀者仍拋)與 dspec〈輸入參數之檢測機制〉§5.3 C2;來由為連動之跟跑(`unit-diagmask` 之 Proxy 案轉紅,2026-11-19 swd492i).2026-12-03 wd844(排程第 844 項):wsemi 1.9.96 之 `isfun` 改為 `typeof v === 'function'`(第 836 項),不讀標籤、不觸發陷阱,**已撤銷之函數 Proxy 與 async generator 函數由 `false` 變 `true`**;依 dspec〈輸入參數之檢測機制〉§3.6 F1、§4 V11「讀取拋錯即無效」處置(函數之判定見 R21).「不可讀之值」指已撤銷之 Proxy、陷阱拋錯之 Proxy、`Symbol.toStringTag` 取值即拋錯之物件.
- 規則:
  - ①本套件**不倚賴判斷函數之拋錯或回 false 成立防線**:凡「不可讀之值須走失敗通道(拒絕或拋錯)」者,於站點以 wsemi `chkReadable`(可讀性探針之單一擁有者,不另寫等價實作)明確判定(函數站點經 wsemi `isCallbackFun`,R21);不可讀者依該站點**原失敗通道**回固定訊息(不帶值).本套件原自寫之 `src/probeReadable.mjs` 已刪(2026-12-03,wsemi `chkReadable` 涵蓋其用途;不留相容層,原則 14).
  - ②其餘站點判斷函數之 `false` 本即走既定之失敗(拋 `invalid opt.*` 等固定訊息、身分反查結果之拒絕)或預設(R2〈取預設之鍵〉、token 非字串→空字串)通道,不另加探針,逐站點見下表(判準:修後之去向是否仍是**最低權限或拒絕**).
  - ③不可讀之 `execute` 輸入(`func` 或 `input`)於鍵檢查即被判無效,回固定詞彙 `invalid func`／`invalid token`(不遮罩、不含陷阱訊息、不發 error 事件,同其他無效 token),屬較早之拒絕;execFun 收尾之 catch 與函數呼叫之 catch 仍可由其他輸入觸發(鍵取值拋錯之 Proxy、`__sysInputArgs__` 取值拋錯之存取器、參數展開拋錯之迭代器),其遮罩斷言(`password=***`、`postgres://***@…`)不變(`unit-diagmask`).
  - ④各站點之 `chkReadable` 讀取範圍須與其所守護之判斷同源:函數與 `$fapi` 末參數用預設(只讀型別標籤);輪詢關卡 `has: ['__sysToken__']`(同 `haskey`);`kpOrm` `ownKeys: true`(自有鍵與原型鏈描述子,為 `iseobj` 之 for...in 之超集).不用 `fun: true`(其供仍以標籤判函數型者;`isfun` 已不讀).改用 `chkReadable` 前後對拍(62 案:11 種敵意值＋20 種一般值×`has`／`ownKeys`):僅 1 差——「第 2 個鍵起之 `getOwnPropertyDescriptor` 陷阱才拋」之 Proxy 由可讀變不可讀(較嚴).另一差(外審提出、實測屬實):原型鏈超過 1000 層之 `kpOrm`,`chkReadable` 視為不可讀(`keys are unreadable`)而拒收,原探針可讀(屬 `chkReadable` 之上限,不另處理).
  - ⑤讀取條件須與判斷函數相同:`kpOrm` 之鍵走訪只在有同步表名時才做(`checkSyncOpt` 於無同步表名時不讀 kpOrm),不對未使用之 kpOrm 多拋錯;`callHook` 以 `isGiven` 而非判型判未給(建構時已驗為函數,建構後才不可讀者經呼叫拋錯走 `emitError`,不被判型之 `false` 靜默略過).
- 站點全集(2026-12-24,下列〈盤點指令〉之輸出;行號為該日):

| # | 站點(檔:行) | 判定之值(來源) | 不可讀時之去向 | 處置 | 測試(`unit-unreadable` 除註明) |
|---|---|---|---|---|---|
| 1 | Exec:381 `isestr(func)` | func(遠端) | `invalid func`(固定詞彙) | 刻意不套(較早之拒絕,無洩漏) | `unit-diagmask`〈不可讀之輸入〉 |
| 2 | Exec:398 `haskey(input,'__sysToken__')`、:411 `haskey(input,'__sysInputArgs__')` | input(遠端) | `invalid token`、`invalid input` | 刻意不套(同上) | `unit-diagmask`〈不可讀之輸入〉 |
| 3 | parseToken:17 `cstr(v)`(Exec 與 genPollingGate 共用) | token(遠端) | 函數類 Proxy→`''`(空 token);其餘仍拋(Exec→execFun catch;關卡→reject);轉換後過長者拒絕(R29) | 刻意不套(空 token 為既有語意,身分由 getUserIdByToken 決定) | 〈__sysToken__為標籤不可讀之值〉(關卡) |
| 4 | parseUserId(Exec 與 genPollingGate 共用;只用 `typeof` 與相等比較,不讀屬性) | getUserIdByToken 之回傳(使用端回調) | 拒絕該次呼叫:Exec 回 `permission denied` 並發 error 事件;關卡回 `invalid userId: must be a string`(R9);`await` 時讀 `then` 即拋者於 await 處即走拒絕通道 | 已套(2026-12-24;原當成無身分) | 〈getUserIdByToken回傳不可讀之值〉 |
| 5 | Exec:329 `isobj(r)`(maskResult) | r 為 `pm2resolve` 自造之 `{state,msg}` | 恆可讀;msg 之不可讀由 `diag.mask`(永不拋)處理 | 不適用 | — |
| 6 | 容器與元素:readOpt:46 `isarr` 與元素之檢測(tableNamesExec、tableNamesSync、methodsExec、sysFuncsPublic);Exec:198 `isobj`＋`isPlainObj`(kpFunExt)、:292 `iseobj`;Sync:28、48 `iseobj`;Client:203 `iseobj` | 設定之容器與元件 | 拋固定訊息之 `invalid opt.*` 等(有給卻無效,不靜默改用預設) | 已套 | 〈設定站點之失敗通道不變〉(伺服端、前端) |
| 7 | Server:46 `isbol(useDbOrm)`;Server、Exec 之 `rd('useDbOrm')` | useDbOrm | `false`→預設 `false`(資料通道關閉,R3;另給資料通道設定時拋 `invalid opt.useDbOrm: must be a boolean when opt.<鍵> is given`) | 刻意不套(最低權限) | 〈useDbOrm為不可讀之值〉 |
| 8 | Server:471 `iseobj(instWConverServer)` | 通訊物件(使用端) | 固定文字提示後改建 evem(R2);`in` 判斷拋錯者通過此檢查而於 :477 拋 `not an EventEmitter` | 刻意不套(R2) | 〈instWConverServer為不可讀之值〉 |
| 9 | Server:89 `chkReadable(kpOrm, { ownKeys: true })`,其前 Server:61 `isobj`(`readRequired`)、其後 Sync:28 `iseobj` | kpOrm(使用端) | 標籤不可讀者於 :61 拋;鍵走訪拋錯者(`iseobj` 回 false 而會當空物件靜默不同步)於 :90 拋同一訊息 `invalid opt.kpOrm: must be a readable object when opt.useDbOrm is true`(後者只在有同步表名時) | 已套 | 〈kpOrm〉4 條 |
| 10 | genPollingGate:125 `chkReadable(input, { has: ['__sysToken__'] })` | 關卡輸入(w-serv-broadcast 交入之深複製快照) | reject `invalid input: must be a readable object`,不反查、不綁定(否則被當成未帶鍵之舊前端以空身分放行) | 已套 | 〈輪詢身分關卡〉3 條 |
| 11 | Client:392 `chkReadable(argLast)`、:397 `isCallbackFun` | `$fapi` 呼叫之末參數(使用端) | 不可讀者 reject `invalid args[<i>]: must be a readable value`,不呼叫 getToken、不送請求;可讀者依 R21 | 已套 | 〈前端$fapi〉末參數 3 條;`unit-callbackFun`〈前端$fapi之末參數〉 |
| 12 | Client:427 `isestr(token)` | getToken 之回傳(使用端) | `''`(空 token),伺服端為權威 | 刻意不套 | 〈getToken回傳不可讀之值〉 |
| 13 | 函數站點(R21 站點表) | 回調函數、事件物件之方法、擴充函數 | 同非函數:拋固定訊息／取預設(R2〈取預設之鍵〉)／略過 | 已套 | `unit-callbackFun`;`unit-optDefaults`;〈設定站點之失敗通道不變〉 |
| 14 | Client 之 `callHook` 之 `fn` | 使用端回調(建構時已驗為函數;建構後才撤銷者) | 呼叫時拋錯經 try 走 `failHook`(以 `!isGiven(fn)` 判未給) | 已套 | 〈建構後才不可讀之回調〉 |
| 15 | Client:277 `ispm(r)`(回調之回傳)、:407 `ispm(token)`(getToken 之回傳);Server:493 `ispm(r)`(genTag 之回傳) | 使用端函數之回傳 | 不拋(wsemi 自帶 try) | 不適用 | — |
| 16 | pickTables:11 `isestr(value)` | 本套件自有之時間戳簿 | 濾除 | 不適用 | — |

- 盤點指令:`git grep -nE "\b(isobj|iseobj|isarr|isestr|isbol|cstr|haskey|chkReadable|isCallbackFun)\(" -- src`(可執行行逐行對上表與 R21 站點表;註解行不計);`git grep -n "chkReadable(" -- src` 之可執行行 3 處(Server、genPollingGate、Client 各 1).`rd(...)`、`readRequired`、`readList` 以引數傳入之檢測函數不帶括號,上列指令不命中,以 `git grep -nE "rd\(|rd\.(strict|int)\(|readRequired\(|readList\(" -- src` 列出.wsemi 升版時以 `test/tools/unreadable.mjs` 之 11 種值重跑 `unit-unreadable`、`unit-callbackFun`,轉紅者即行為改變之站點.
- 測試:`test/unit-unreadable.test.mjs`(25 條:資料通道 1、輪詢關卡 3、kpOrm 4、前端 5、設定站點伺服端 7／前端 5;建構案經 `test/tools/buildTracked.mjs` 斷言建構失敗時不遺留 interval 並清除)、`test/unit-diagmask.test.mjs`(改寫 1、新增 1,同前);敵意值集 `test/tools/unreadable.mjs`(11 種:標籤不可讀 6、`has` 陷阱拋錯 2、可列舉鍵走訪拋錯 3).
- 已知限制:①可讀性探針只讀型別標籤、指定鍵之 `in`、鍵之走訪,不展開值之內容(巢狀值之不可讀由下游序列化器負責);探針與其後之判斷函數各讀一次,非原子——對「第 N 次讀取才拋錯」之有狀態 Proxy 不保證(kpOrm 靜默不同步、關卡把帶 `__sysToken__` 之輸入當成舊前端以空身分放行〔降為匿名,非升權〕;輪詢關卡之輸入為 w-serv-broadcast 交入之深複製快照,遠端不可能構造,kpOrm 與末參數為使用端自身之值,取捨同 L24 ⑦);②`unit-unreadable` 之敵意值為本套件自有一份,不取用 wsemi 之 `test/tools/hostileValues.mjs`;③已撤銷之 Proxy 無從於 `execute` 輸入中真實出現(通訊層以 JSON 解析),本規則為防禦縱深;④輪詢關卡於探針之前先讀 `input.clientId`,`get` 陷阱一律拋錯之輸入拋出陷阱原錯誤而非固定訊息(仍為 reject、不反查;修前同;輸入為深複製快照,實務不可達).

### R21 函數之判定(wsemi `isCallbackFun`):可讀、為函數、非 async generator 函數

- 依據:dspec〈輸入參數之檢測機制〉§3.6 F1(函數為 `typeof v === 'function'`)、§4 V11(讀取拋錯即無效)、§5.2 之「較嚴之 fail-closed 判準須於帳本載明理由並以行為案釘住」(同 §3.6 O1 例外②之作法);2026-12-03 wd844(排程第 844 項)建立本條;2026-12-24 起判定改用 wsemi 之 `isCallbackFun`,原自寫之 `src/isFunUsable.mjs` 已刪(27 種值對拍結果全同;不留相容層,原則 14).
- 規則:
  - ①本套件對外來函數之判定一律經 `isCallbackFun`,不另寫等價實作;唯 `opt.funLog` 用 `isfun`(與 w-serv-broadcast、w-serv-hapi 同鍵同讀法;其呼叫與失敗由 wsemi `getDiag` 處理).
  - ②**不可讀者視同非函數**:已撤銷之 Proxy、讀取標籤即拋錯之函數 Proxy.只靠 `isfun` 時它通過設定檢查,於建構途中(w-serv-broadcast 前端已啟動輪詢 interval 之後,呼叫通訊物件之 `on` 時)才拋錯.
  - ③**async generator 函數(含 bound 與其 Proxy)視同非函數**(較 F1 之 `typeof` 嚴):呼叫它只回傳產生器物件而不執行函數本體,本套件之函數皆呼叫後取其作用或回傳值——接受則 `recvData` 之資料、回調之通知靜默遺失,`getUserIdByToken` 靜默失效(牴觸「有給卻無效者拋錯,不靜默忽略」).**同步 generator 函數(`function*`)同樣不執行本體,但接受**(既有行為,與 `isCallbackFun` 同).
  - ④**以 `typeof` 判定為函數而可讀者一律接受**:函數之 Proxy(含 `has` 等陷阱拋錯而可呼叫者)、帶偽標籤之真函數.
  - ⑤`$fapi` 末參數:不可讀者 reject(R20);可用之函數為進度回調;async generator 函數同其他值作資料參數送出.
- 單一擁有者:wsemi `isCallbackFun`(本套件只使用).
- 盤點:`git grep -n "isCallbackFun" -- src`(含以引數傳入者);`git grep -nw "isfun" -- src`(只應在 `src/genDiag.mjs` 之匯入與 funLog 之讀法,2 行);`git grep -nE "typeof [^ ]+ (===|!==) 'function'" -- src`(Client 之 AbortController 與 `funcPath` 之走訪,非本規則站點).
- 站點(全部已套,2026-12-24 行號):

| 檔:行 | 值 | 不可用時 |
|---|---|---|
| Client:207 | instWConverClient 之 emit、on;removeListener、off 須至少一者可用 | 拋 `instWConverClient is not an EventEmitter` |
| Client:210 | instWConverClient 之 execute | 拋 `instWConverClient.execute is not a function` |
| Client:220、237、240 | opt.getToken、getServerMethods、recvData | 拋 `invalid opt.<鍵>: must be a function` |
| Client:245 起 | opt 之四個 `get…` 回調、onTrace | 取預設(R2〈取預設之鍵〉) |
| Client:397 | `$fapi` 末參數 | 作資料參數(不可讀者先於 :392 reject) |
| Client:589 | 同步表之 select(使用端可替換) | `input.pm.reject('can not find table operation select')` |
| removeListeners:14、17 | 外部事件物件之 removeListener、off | 試下一者;皆不可用則不呼叫 |
| Server:42、81 | opt.genTag、onTrace | 取預設 |
| Server:477 | instWConverServer 之 emit、on、off | 拋 `instWConverServer is not an EventEmitter` |
| Sync:36 | kpOrm 各表之 on | 拋 `invalid opt.kpOrm[<表>]: must be an EventEmitter` |
| Sync:59 | genTag(內部參數) | 改用 `genTagDef`(只於直接建構 Sync 而未給時) |
| Exec:152、160、193、201 | getUserIdByToken、operOrm、authorizeExec、kpFunExt 之值 | 拋 `invalid opt.<鍵>: must be a function…` |
| Exec:307、316 | 內部選項(isSysPollingActive、diag、book) | 預設／拋(無外來來源) |

- 測試:`test/unit-callbackFun.test.mjs`(19 條:判定本身 3、前端建構 5、伺服端 7、onTrace 1、`$fapi` 1、同步 select 1、敵意值前提 1);取預設之鍵見 `test/unit-optDefaults.test.mjs`.
- 已知限制:①async generator 之辨識依內部標籤,可被偽造或改變(使用端刻意構造);②標籤可讀但 `apply` 陷阱拋錯之函數 Proxy 仍通過,呼叫時才拋;標籤讀取於第 2 次起才拋錯之函數 Proxy 亦通過(原自寫檔讀兩次而拒絕);③使用端替換之同步表 select 為可用之函數但呼叫即同步拋錯、回傳非 thenable 或其 `call` 被改寫時,`refreshTable` 監聽內拋錯、`input.pm` 永不結束;④`removeListeners` 於 `removeListener` 呼叫拋錯時不再改試 `off`.(原載之「前端建構子沒有建構失敗之 catch」由 R13 ⑤ 解決,「`emit` 只查鍵存在」由 2026-12-24 起亦驗為函數解決.)

### R22 首輪輪詢之時點與 token 就緒(w-serv-broadcast 1.1.84 起建構後立即輪詢)

- 依據:w-serv-broadcast 1.1.84 之前端於建構子回傳後之計時器階段即輪詢一次(其 `src/WServBroadcastClient.mjs` 之 `tFirst`),首輪即呼叫本套件交下之 `getToken`(R17 ⑥);原首輪於滿一個週期(2000 ms)後,token 在此期間備妥者不受影響,現須於建構時備妥.
- 規則:
  - ①使用端使首輪帶得出 token 之兩法(皆不改本套件行為):token 備妥後才建構前端;或 `getToken` 回傳於 token 備妥時才 resolve 之 Promise(下層於前一輪未結束時略過其後輪詢,故等待期間不發任何輪詢;等候逾 `tokenTimeoutMs` 者該輪失敗而發一則 error,下一輪重新呼叫,R34).
  - ②首輪帶空字串時依 R17 之既有規則:反查拋錯／reject,或嚴格設定 → 首輪拒一次(不綁定),下一輪放行;公開且反查空字串得匿名、有效 token 得非空 userId → 首輪匿名放行並綁定,**下一輪帶 token 即放行並改綁**(R17 ③),其間之廣播照常取得(2026-12-24 起;原被拒至匿名綁定之在線逾時,約 10 秒);反查恆回空字串 → 無影響.
  - ③首輪仍以當時之 token 立即送出,本套件不延後首輪、不於 token 備妥時補送;要首輪即為已驗證身分者依 ①.
- 單一擁有者:`src/WServWebdataClient.mjs`(`getToken` 原樣交下)、`src/genPollingGate.mjs`(綁定);JSDoc(`opt.getToken`、genPollingGate 檔頭)與 README〈Upgrade Notes〉載明.
- 測試:`test/unit-firstPollToken.test.mjs`(6 條:匿名綁定後下一輪即放行且其間之變更送達、反查恆匿名、反查 reject、嚴格設定、`getToken` 回傳 Promise、建構時已就緒),情境輔助 `test/tools/firstPollScenario.mjs`;首輪時點以事件定義(第 1 輪結果之前／之後),同一情境於 w-serv-broadcast 1.1.83 與 1.1.84 得同一結果(兩版各實跑).

### R26 檢查函數之時限(`opt.checkTimeoutMs`)

- 依據:主控 dspec〈服務端之檢測原則〉D1;2026-12-24 使用者裁示之輪次.
- 規則:①`getUserIdByToken`、`authorizeExec` 之每次呼叫經 `callCheck` 限時,預設 10000 毫秒,可給 1 至 2147483647 之整數(型別不對者取預設,R2),不能關閉.②逾時視同該函數拋 Error:資料通道回 `permission denied` 並發 error 事件(R7);輪詢由關卡拋出,廣播以固定訊息拒絕.③逾時只代表不再等待,該函數仍在背景跑完而其結果捨棄(不成為未處理之拒絕);同步函數執行中無法中斷,時限對其無效.④輪詢另有下層對 `verifyPolling` 之時限:本套件轉交同一值,否則較大之時限會先被下層切斷.⑤只限兩個檢查函數;`operOrm`、`kpFunExt` 沒有時限(文件載明);前端之 `getToken` 另有時限(R34).
- 不用 `pm2resolve` 之理由:它把 `{ reason: 'cancelled' }` 形狀之拒絕值換成空字串,而非 Error 之拒絕值須原樣回前端(R7).
- 單一擁有者:`src/callCheck.mjs`.
- 盤點:`git grep -n "callCheck(" -- src`(呼叫 3 處:Exec 之 getUserIdByToken 與 authorizeExec、genPollingGate 之 getUserIdByToken);`git grep -nE "(getUserIdByToken|authorizeExec)\(" -- src` 之可執行行應為 0(不得直接呼叫).
- 測試:`test/unit-checkFun.test.mjs`〈檢查函數之時限〉〈輪詢身分關卡之新選項皆未給〉.

### R27 啟動提示

- 規則:①未給 `getUserIdByToken`(含拼錯鍵名、`undefined`、`null`)者照舊放行,於建構完成後提示恰一則 `[w-serv-webdata] no verification is set, anyone who can connect can use this service; set opt.getUserIdByToken to require it`,detail 為 `{ fn, reason: 'noGetUserIdByToken' }`.②不受 `opt.debug`、`opt.logDetail` 影響;有 `funLog` 者只交給它,否則 `console.warn`.③建構失敗者不提示.④給了而不是函數者拒絕(R2),不提示.
- 單一擁有者:`src/WServWebdataServer.mjs` 建構子末段(經 `diag`,R18).
- 盤點:`git grep -n "noGetUserIdByToken" -- src`(程式 1 處,JSDoc 另提及).
- 測試:`test/unit-startupNotice.test.mjs`.

### R28 各檢查由哪一層負責

- 規則:同一檢查只由一層負責,本套件不重做下層已做者,亦不假設下層做了未載明者.

| 檢查 | 負責之層 | 本套件 |
|---|---|---|
| 連線之 token、請求本體之大小、跨來源 | 通訊層(`verifyConn` 等) | 不做;文件載明須由使用端設定 |
| 輪詢輸入之型別、`clientId` 之型別與長度(1 至 128 字)、輪詢 token 字串之長度 | w-serv-broadcast | 不重做;非字串之 token 轉換後過長者由關卡拒絕(R29) |
| 輪詢之身分、`clientId` 之歸屬 | 本套件之 `genPollingGate`(經下層之 `verifyPolling`) | R17 |
| 輪詢身分檢查之時限 | 本套件(R26);下層另有同值之時限 | 轉交 `checkTimeoutMs` |
| 前端取得 token 之時限 | 輪詢為 w-serv-broadcast 前端;其餘請求為本套件之 `waitToken` | 讀取與檢查後以同值轉交(R34) |
| 廣播是否可能遺失 | w-serv-broadcast(前端之 `missed` 事件) | 不自行判斷,收到即重取(R32) |
| 同時在線數上限 | w-serv-broadcast(`maxClients`) | 讀取與檢查後轉交;滿額之拒絕與彙總事件由下層發出 |
| 資料通道之 token 長度、身分、系統函數之公開、函數清單、`find` 之形狀、表操作之授權 | 本套件之 Exec | R29、R9、R16、R6、R15、R1 |
| `kpFunExt` 各函數之身分與參數 | 使用端之該函數 | 只交付 `userId`(可能為空字串),不代為拒絕;文件載明每支函數須自行檢查 |
| 自訂路由 | 傳輸層 | 不收自訂路由 |

- 盤點:`git grep -n "new WServBroadcastServer" -- src`(轉交之鍵:`verifyPolling`、`checkTimeoutMs`、`maxClients`、`onTrace`).
- 測試:`test/unit-checkFun.test.mjs`(時限、token)、`test/unit-pollingBind.test.mjs`〈同時在線數上限〉、`test/unit-permTable.test.mjs`.

### R29 遠端能使之增加之狀態須有界

- 規則:凡遠端之請求能使其增加之狀態,須有不依賴遠端配合之界限;被拒絕之請求不得留下狀態.

| 狀態 | 界限 |
|---|---|
| `clientId` 綁定表(`genPollingGate`) | 只由放行之輪詢建立;滿 10 秒而不在線者於他身分輪詢、或建立新綁定時清理(R17 ④),故不無限累積,大小隨在線數(`maxClients`)與近期放行之筆數,非固定值 |
| 在途之反查(`genPollingGate` 之 `stops`) | 每筆至多等 `checkTimeoutMs`(R26),結束即移除;停止時全部結束 |
| token 紀錄簿(遮罩用,`genTokenBook`) | 近期 128 個＋進行中請求之 token;每個至多 16384 字,過長者於反查之前拒絕(`parseToken`).伺服端只收反查得非空身分者(R18 ⑤):未通過者不留下任何狀態,亦不使共用之遮罩器重建 |
| 在線判定之次數(逐一查詢滿 10 秒之綁定) | 兩次判定至少相隔 1 秒(R17 ④) |
| error 事件 | 函數不存在、token 過長等遠端可任意觸發且無診斷價值者不發事件;滿額由下層彙總 |
| 在線清單與廣播佇列 | 下層(`maxClients`) |

- 理由(token 長度):每次請求皆以該 token 建遮罩並可能記入紀錄簿,其成本隨長度而增;上限與下層對輪詢 token 字串之上限同值.
- 單一擁有者:`src/parseToken.mjs`(上限 `TOKEN_LEN_MAX`)、`src/genPollingGate.mjs`、`src/genTokenBook.mjs`.
- 盤點:`git grep -n "parseToken(" -- src`(呼叫 2 處:Exec、genPollingGate);`git grep -nE "book\.(hold|note)\(" -- src/WServWebdataServerExec.mjs src/genPollingGate.mjs`(2 處,其前皆為 `parseUserId` 後之 `userId !== ''`);`git grep -n "new Map()\|new Set()" -- src`(genPollingGate 2、genTokenBook 1 對上表;Exec 之 `ownMsgs`、`namesExt` 與 funcPath 為建構期固定大小者;Sync 之 `synced` 只由使用端之 addTables 增加;前端之 `namesBound`、`namesConflict` 以伺服端之函數清單為界,`stopsToken` 隨請求結束移除,`tagsSeen` 隨該次重取結束捨棄).
- 測試:`test/unit-checkFun.test.mjs`〈token之長度上限(16384)〉、`test/unit-pollingBind.test.mjs`〈關卡單元〉〈同時在線數上限〉、`test/unit-diagmask.test.mjs`〈只有反查得非空身分之token列入共用之遮罩清單〉.

### R30 可呼叫之函數對照權限表

- 規則:伺服端實際可被遠端呼叫之函數全集,須與權限表相符;新增一類函數而未列入表者轉紅.表之內容:表操作由 `authorizeExec` 決定(預設拒絕),`kpFunExt` 交函數自行把關,系統函數依 `sysFuncsPublic`.
- 單一擁有者:權限表在 `test/unit-permTable.test.mjs`;函數全集取自伺服端實體而非手列.
- 測試:`test/unit-permTable.test.mjs`(16 條).

### R31 執行中加入資料表(伺服端 `addTables`)

- 依據:裁定 2026-12-25;建表、授權規則與畫面屬使用端,本套件只負責表操作、同步清單與前端綁定.
- 規則:
  - ①形式:掛於 `WServWebdataServer` 回傳物件之同步函數,無回傳值,參數為物件,鍵名同建構時之選項(位置參數之第二個漏給時會靜默成為不同步).方法清單與授權沿用建構時之設定,不得另給.
  - ②檢查與建構時為**同一組函數**:清單讀法 `readNames`、函數名 `checkFuncNames`(以「既有加新增」之全部表名檢查)、同步表 `checkTablesSync`.差異只有兩處:kpOrm 之實體只查新增之同步表(於呼叫當下讀取建構時所給之同一物件);kpOrm 為空物件者仍逐表檢查而拋錯(建構時視為不需同步),不可靜默不同步.兩鍵由**原輸入**直接讀取(同建構時,每鍵一次):不得由列舉所得之複本讀取,否則列舉即拋錯者與不可列舉之鍵會當成未給而靜默不加入;未宣告之鍵另由 `rest` 之複本依建構時之 `debug`、`funLog` 提示.
  - ③**全部通過才生效**,三段依序:讀取與檢查(不改變狀態)→ 產生時間戳並掛監聽(`prepare`,呼叫使用端之 `genTag` 與實體之 `on`,任一失敗即移除本次所掛者)→ 生效(`commit`,不呼叫使用端之函數;表操作先於時間戳,使取得新表時間戳之前端必已能取得其函數名).失敗時函數清單、時間戳、時間戳檔與監聽數皆與呼叫前相同.生效前收到之 `change` 不作用.
  - ④已加入者略過(不重掛監聽、不改時間戳);原只有表操作者可其後加入同步;建構時沒有同步表者亦可.既有各表之時間戳不因加表而改變.
  - ⑤固定訊息三則:`useDbOrm` 不為 true、停止後(`clearBroadcast` 或 `clearSync` 任一)、執行中再次呼叫.使用端可於 `genTag` 或 `on` 內停止,故於兩者之後各再檢查一次(`genTag` 內停止者不再呼叫實體之 `on`).只有使用端程式所拋之外來值經 `diag.err` 遮罩,於呼叫處以 `callUser` 為之;本套件之固定訊息原樣拋出(R18 #27、#28).
  - ⑥生效後廣播恰一則 `{ mode: 'syncFuncs' }`,**不含表名**(廣播給全部在線者,不得藉此列出表名);沒有任何新增者不廣播.`syncFuncs` 與 `syncKpTable` 為本套件保留之 `mode`.
  - ⑦`clearSync` 一併移除其後加入者之監聽(R13);不提供移除資料表.
- 單一擁有者:`src/WServWebdataServer.mjs` 之 `addTables`(順序、停止與再次呼叫之檢查、廣播);`src/WServWebdataServerExec.mjs` 之 `planTables`(表操作);`src/WServWebdataServerSync.mjs` 之 `planTables`(同步).後兩者以內部選項 `recvPlanTables` 交出,不對外.
- 盤點:`git grep -n "recvPlanTables\|planTables" -- src`;`git grep -n "syncFuncs" -- src`(可執行行:伺服端廣播 1、前端判斷 1);`git grep -n "callUser" -- src`(`WServWebdataServer.mjs` 定義 1、使用 3:`genTag`、交給 Sync、`checkTablesSync` 轉交 Sync 之 `checkOpt`;`WServWebdataServerSync.mjs` 使用 2:`checkOpt` 之逐表檢查、`listen` 之 `changeTableTags`);`git grep -n "checkFuncNames(\|checkTablesSync(" -- src`(各為定義 1、呼叫 2).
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

### 服務端之檢測原則 D1～D6 之現況(主控 dspec〈服務端之檢測原則〉;2026-12-24)

| 規則 | 現況 | 依據 |
|---|---|---|
| D1 只有 `true` 才放行、非同步檢查有時限 | 滿足 | R1、R17 ②(`verifyPolling` 回 `true` 才放行)、R26 |
| D2 自訂路由須宣告誰能使用 | 不適用(本套件不收自訂路由);`kpFunExt` 為函數表,其存取宣告之格式另案,現況由函數自行把關並於文件載明 | R28 |
| D3 驗證前不讀本體 | 不適用(本體之讀取與大小屬傳輸層) | R28 |
| D4 未給驗證函數時放行但提示;給了非函數即拒 | 滿足 | R27、R2 |
| D5 單一錯誤出口、不帶例外文字與請求內容 | 滿足,但有一例外:`kpFunExt` 之函數所拋 Error 為遠端要求執行之程式之結果,照舊回給前端(經遮罩)並另發事件 | R7 |
| D6 以實際可呼叫者對照權限表 | 滿足 | R30 |

## 2. 測試對照

| 測試檔 | 區塊 | 條數 | 對應規則 |
|---|---|---|---|
| `test/unit-addTables.test.mjs` | 生效、失敗時狀態不變(24 個失敗點,前後之函數清單、時間戳、時間戳檔與監聽數逐項相等,其後仍可加入;另驗生效前之 `change` 不作用、所拋錯誤之遮罩)、不可加入之情形、未宣告之鍵、兩鍵之讀法與建構時逐項對照、只遮罩使用端函數所拋者而固定訊息原樣拋出、既有表之實體已移除、`kpOrm` 變為不可讀、`genTag` 內停止時不註冊監聽 | 63 | R31、R13 |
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
| `test/unit-checkFind.test.mjs` | checkFind(純函數) | 19 | R15 S1、S2、S3(含 `$in` 元素總數合計上限)、S5、S6(requireKey) |
| 同上 | 資料通道(evem,不開網路) | 14 | R15 S4～S8、R1(先驗後授權、既有拒絕語意不變) |
| `test/api-checkFind.test.mjs` | (真 HTTP,埠 9002,真 w-orm-lowdb;自寫客戶端直送加官方客戶端 `$fapi`) | 14 | R15 S1～S8、D2、D3 |
| `test/unit-sysFuncs.test.mjs` | R16 系統函數之身分關卡(evem,不開網路) | 15 | R16(含預設三者公開、嚴格設定、預設 getUserIdByToken、舊前端元件相容、falsy 拒絕值) |
| 同上 | R17 輪詢之身分關卡 | 7 | R17 ①②⑤、R16 |
| 同上 | R17 輪詢之clientId歸屬 | 11 | R17 ③④(含 10 秒在線逾時回收、genPollingGate 單元、連續被拒、任意字串 clientId、非字串 clientId) |
| `test/unit-diaglog.test.mjs` | 選項檢查／預設摘要／funLog／logDetail／契約不變／伺服端固定文字／genTokenBook／盤點(接線測試;形態類案改由共用語料,見 unit-diagcorpus) | 36 | R18(預設不含個資、funLog 收完整細節、logDetail 還原、token 遮罩為 `***`、回傳與事件契約、src 不直接呼叫 console、diag 站點全集) |
| `test/unit-diagmask.test.mjs` | 對外錯誤值之站點接線:前端(通訊層拒絕、伺服端回覆、回調拋錯、getToken 拋錯、select 被使用端替換、固定詞彙原樣、X54)、伺服端(X62 遠端 msg、Error 副本、execFun 收尾與呼叫 catch、建構失敗 catch、輪詢、成功資料不遮、固定詞彙原樣、X54、Exec 直接建構、直接建構而 `diag`／`book` 只給部分)、只有反查得非空身分之 token 列入共用之遮罩清單(含兩層遮罩之先後、自己之 token、共用遮罩器與自己之遮罩之建立次數) | 54(含下列〈R20 連動〉) | R18(③⑤、站點表 #1、3、5、6、9、13～23)、R29 |
| `test/unit-diagcorpus.test.mjs` | wsemi 共用語料 `_diagCases` 之適用子集(T01、T07、K01、K09、V02、E01、E07、P01、S07、C01、R01、R04×2、O15) | 14 | R18(形態類案;不適用案與理由見檔頭) |
| `test/unit-unreadable.test.mjs` | 不可讀之值(R20):getUserIdByToken 回傳、輪詢關卡、kpOrm、前端 `$fapi` 末參數與 token、建構後才不可讀之回調、設定站點之失敗通道(伺服端、前端;建構失敗不遺留 interval) | 25 | R20(站點表 #3、4、6～14;敵意值集 `test/tools/unreadable.mjs`) |
| `test/unit-callbackFun.test.mjs` | 函數之判定(R21):判定本身、前端與伺服端函數站點之收拒、停止時移除監聽、onTrace、`$fapi` 末參數、同步 select 被替換、敵意值前提 | 19 | R21(逐站點);建構案經 `test/tools/buildTracked.mjs` |
| `test/unit-checkFun.test.mjs` | 檢查函數之時限、反查結果之型別、使用端函數拋出 Error、對遠端之固定訊息、token 之長度上限、輪詢關卡之新選項皆未給、參數個數由少至過多、error 事件之 8 個站點之先後與站點全集、以已撤銷之 Proxy 拒絕 | 113 | R26、R9、R8、R7、R6、R29 |
| `test/unit-pollingBind.test.mjs` | 綁定之建立與解除(廣播為真正者,假時鐘)、匿名改綁、關卡單元(注入 hasClient、系統時間往回調、反查結束後不留紀錄、有身分者之反查較慢)、同時在線數上限 | 53 | R17 ③④⑦、R29 |
| `test/unit-startupNotice.test.mjs` | 未給 getUserIdByToken 之提示:則數、出口、給了者與建構失敗者 0 則 | 9 | R27 |
| `test/unit-genTag.test.mjs` | 建構完成後之 genTag:拋錯、回傳非非空字串、回傳 Promise 時照常推播並發 error 事件 | 10 | R2(執行期之 genTag) |
| `test/unit-clientHook.test.mjs` | 前端回調之非同步拒絕(運作中、停止後)、取資料失敗之訊息、建構途中拋錯之收尾 | 25 | R12 ③④、R13 ⑤ |
| `test/unit-optDefaults.test.mjs` | 取預設之鍵、`opt.debug` 之提示、每鍵讀一次、設定檢查之訊息全文、`opt` 與 `kpFunExt` 之型別、`kpFunExt` 之走訪與讀取次數、`emit` 須為函數 | 171 | R2、R12 ⓪①、R18 ⑥、R34 |
| `test/unit-permTable.test.mjs` | 可呼叫之函數對照權限表 | 16 | R30 |
| `test/unit-diagmask.test.mjs`〈R20 連動〉 | 改寫 1(execFun 收尾與函數呼叫之 catch 改以鍵取值拋錯、`__sysInputArgs__` 取值拋錯、參數展開拋錯觸發)、新增 1(不可讀之 input／func 走 `invalid token`／`invalid func`,回遠端之 msg 與 error 事件無洩漏) | 2 | R20 規則③、站點表 #1、2、R18 #15、20、21 |
| `test/unit-firstPollToken.test.mjs` | 首輪輪詢時 token 就緒與否(真 Server＋真 Client,記憶體假通訊層) | 6 | R22、R17 ③ |
| `test/api-diaglog.test.mjs` | (真 HTTP,埠 9008~9011;連線全程擷取本行程 console) | 4 | R18(預設／funLog／logDetail 三組;同步與 `$fapi` 結果不變;X62 遠端 msg 不含密碼與 token) |
| `test/api-sysFuncs.test.mjs` | (真 HTTP,埠 9003~9007,見 R11 埠表) | 14 | R16、R17(輪詢實際帶 token;嚴格設定下持標頭 token 之匿名者、他人身分與舊前端元件被拒;sso 型三者/預設可綁定、嚴格設定不綁定;perm 型預設下新、舊前端元件皆可綁定同步) |

輔助(不帶 `.test.`):`test/tools/clientHarness.mjs`(前端測試共用之 `sleep`、`hookNames`、`extraHooks`、`zeros`、`genRun`、`linkCtl`、`linkSig`;2026-10-24 起 `genRun` 之 `nToken` 於通訊物件見 `[sys:polling]` 時扣回——w-serv-broadcast 1.1.11 前端輪詢每輪亦呼叫 getToken,`nToken` 只計本套件自身與使用端之請求,各〈停止〉測試之語意不變;`linkCtl` 另回傳 `inputs`〔與 `sent` 同序之輸入〕)、`test/tools/clientStopChild.mjs`(真 HTTP 停止測試之前端子行程)、`test/tools/firstPollScenario.mjs`(R22 之情境:真 Server＋真 Client 經記憶體假通訊層相連)、`test/tools/serverHarness.mjs`(伺服端測試共用;`waitReply` 另斷言該次回應先於其 error 事件,R8)、`test/tools/tagDef.mjs`(內建時間戳之格式)、`test/tools/execCount.mjs`(另載入一份 Exec 以計次只含自己 token 之遮罩之建立,R18 ⑤).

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

## 3. 設計要求(非問題、非限制)

- D1 通訊內容須為可序列化之格式(JSON 可表達之值,以及 Uint8Array;經 w-conver-hapi 以 wsemi obj2u8arr 傳輸),含各關卡之回傳值與拒絕值、前端傳入之參數.不支援之格式(例如循環參照、BigInt)本就不在設計範圍內,傳了前端必然失敗——w-conver-hapi 回應 `'output can not be serialized'`,前端依其重試設定重送後仍失敗(實測重試 3 次、該次各關卡被執行 4 次),屬預期結果,不列為問題或限制(業主 2026-10-13 定性).

- D2 資料通道之 JSON 不攜帶 `undefined`(同 D1 屬序列化性質,業主 2026-10-17 裁示 Q1):`undefined`、函數、Symbol 之物件鍵於序列化時消失,陣列內之 `undefined` 成為 `null`.故客戶端 `select({ ownerId: v })` 於 `v === undefined` 時伺服端只見 `{}`(select 之上界本即全表;`delAll({ ownerId: v })` 同理即全刪,客戶端作者勿傳 `undefined` 之條件值,README 與 JSDoc 載明);顯式 `select(undefined)` 成為 `[null]`,find 為 null 依 R15 S1 以 `invalid find[notObject]` 拒絕(通道無從區分顯式 undefined 與 null).**不在客戶端剔除尾端 `undefined` 參數**:`delAll(undefined)` 會變成 `delAll()`(全刪),而現況 `delAll(null)` 被 w-serv-orm 擋下(`invalid find of delAll, need an object`),剔除反使其由擋下變全刪.白名單對此無從防.
- D3 表操作函數只收前端第 1 個參數,其後之參數(order、sort、limit 等)丟棄,不交給授權函數與 operOrm,亦不可達 ORM(業主 2026-10-17 裁示 Q7,維持丟棄而非拒絕;`test/unit-authorizeExec.test.mjs`「授權函數與operOrm皆只收到前端第1個參數」鎖定,R15 S8).

- D4 輪詢帶 token 並反查(2026-10-24,R17):前端每輪輪詢多一次 `getToken`,伺服端每輪多一次 `getUserIdByToken`(驗證成本約為通訊層 verifyConn 之兩倍);本套件不快取(撤銷延遲之取捨由使用方決定,可於其 `getUserIdByToken` 內快取);前端身分改變而 clientId 未變者(換成他人身分,或有身分變無身分),輪詢被拒絕至舊綁定解除:通常約 10～12 秒;其間另有其他前端進出時約 13 秒;反查很慢而前端曾短暫離線者可能更久(實測約 20 秒).重建前端(新 clientId)則無此延遲;無身分變有身分者下一輪即放行(R17 ③).屬設計結果,不列問題.

## 4. 已知限制(刻意不修或範圍外)

- L1 布林授權只能放行或拒絕整次呼叫,無法逐筆過濾或限制欄位;同步表之 select 不帶參數,須對所有連線者放行,被拒絕之前端取不到該表資料且每次重抓皆發 error.(原載「前端 select 失敗時以空資料結束並記下時間戳,該表被清空,到下次資料變動前不重抓」,2026-10-13 配合 w-sync-webdata 1.1.7 改為 reject 後不成立,見 R12.)
- L2 `[sys:getFuncList]` 列出全部函數名,不依授權過濾;預設即為公開(`sysFuncsPublic` 預設,R16;函數名稱清單可公開,使用者 2026-10-23 裁示,無 token 仍無法呼叫函數).
- L3 時間戳廣播對所有通過輪詢身分關卡之連線(只含中繼資料,取資料仍經授權);**預設(`sysFuncsPublic` 三者皆公開)匿名亦可輪詢並取得時間戳與部署方 `broadcast()` 內容**(相容既有行為,R17;與升級前同,通訊層 verifyConn 仍把關);採建議之嚴格設定 `['[sys:getFuncList]']` 者須 `getUserIdByToken` 得非空 userId 方可輪詢.
- L4 授權與 operOrm 之執行非原子.
- L5 authorizeExec、operOrm、kpFunExt 以**非 Error 之值**拒絕者視為刻意回給前端之結果,不發 error 事件;拋 Error 者發 error 事件(R7,2026-12-24;原三者一律不發).
- L6 (已改列〈設計要求〉D1,2026-10-13).
- L7 (已依業主決定改為拋錯,見 R2,2026-10-13).
- L8 執行期異常(genTag 拋錯、kpOrm 之 on 拋錯)時,傳入之事件物件已被擴充且仍有資料通道之 execute 監聽(廣播之 execute 監聽 w-serv-broadcast 1.1.7 起由 clearBroadcast 移除),不可再以同一事件物件重建.(原另載「w-serv-broadcast 建構中途失敗(例如事件物件之 newListener 觀察者拋錯)時其計時器無從回收(他套件範圍)」,2026-10-13 配合 w-serv-broadcast 1.1.8 移除:其伺服端先檢查 emit/on/off,再依序指派屬性、註冊 execute 監聽、最後建立計時器,中途失敗不留計時器與監聽;WSyncWebdataServer 建構只掛函數、無計時器與監聽;另 newListener 屬 Node 原生 EventEmitter,不在 eventemitter3 之支援範圍,見 E24.)
- L9 (經查證非問題,已移除,2026-10-13).
- L10 getUserIdByToken 之 token 取自請求內容,與通訊層驗證者不同源;使用端須完整驗證——此即驗證身分之步驟(token 有效、本系統使用者存在且啟用、部署方授權),不可只解碼或只查 id(跨套件原則 §二2;JSDoc 第 6 點、`@param opt.getUserIdByToken`、README〈Identity verification〉已載).
- L11 (已依業主決定改為拋錯,見 R2,2026-10-13).
- L12 函數本體經 wsemi `pm2resolve` 呼叫(wsemi 行為):authorizeExec、operOrm 以非 Error 之 `{ reason: 'cancelled' }` 形狀之值拒絕者,與 kpFunExt 之 async 函數以帶該鍵之值(含 Error)拒絕者,成為 `{ state:'cancelled', msg:'' }` 而不發事件(R7 ⑥).getUserIdByToken 不經此路.(原載「kpFunExt 同步 `throw null` 被視為成功」於 wsemi 1.9.126 已不成立.)
- L13 (已解決:clearSync 移除本套件掛於 kpOrm 之監聽與掛於通訊物件之 changeTableTags 監聽,見 R13,2026-10-13).釋放後傳入之事件物件上仍有資料通道之 execute 監聽,不可以同一事件物件重建(同 L8).(原載「仍有廣播與資料通道之 execute 監聽」,廣播之監聽 w-serv-broadcast 1.1.7 起由 clearBroadcast 移除;changeTableTags 監聽原亦殘留(不作用),第六輪依獨立審查 F4 改由 clearSync 移除;2026-10-13 更正.)
- L14 w-sync-webdata 之 refreshTags 事件本套件不處理(未開 autoPolling,無觸發路徑);使用端若自行呼叫 pollingTableTags,w-sync-webdata 1.1.7 起因無監聽者而以 error 事件結束(原為懸置).
- L15 清單內完全重複之項目不拋錯(表操作同名覆寫為同一函數;同步重複監聽經 debounce 合併).
- L16 伺服端只呼叫 clearBroadcast 而未停止通訊服務時,前端之 `[sys:polling]` 改由資料通道回應 `{state:'error', msg:'invalid token'}`(2026-10-24 起經 `isSysPollingActive`:包裝後之 clearBroadcast 標記停止,execFun 回此值且不反查,輸入帶 `__sysToken__` 時亦然,R17 ⑤);w-serv-broadcast 1.1.8 起前端要求輪詢回應為陣列且元素為具字串 mode 之物件,故每輪(約 2 秒)發出 `{msg:'[sys:polling] error', err:{state:'error', msg:'invalid token'}}` 之 error 並轉為未連線(不發 open),收不到推播(2026-10-13 記憶體假通訊層測試 R51 與真 HTTP 實測).刻意不修:停止須依序 clearBroadcast、clearSync、停止通訊服務(文件第 9 點),無「暫停廣播」之需求.(原載「非陣列,w-serv-broadcast 前端略過而不發 error,前端靜默收不到推播」,為 1.1.7 之行為,2026-10-13 改寫.)
- L17 前端停止時仍不中止之在途請求:①使用端自行呼叫之函數(刻意,R14 ④);②通訊物件不支援 opt.signal 時(w-conver-hapi ≤2.1.7、w-conver-ws、w-conver-socketio)之本套件請求與 w-serv-broadcast 之輪詢.此二者之重試照常並於同一事件物件逐次發出 error,Node 行程須待重試結束.通訊物件支援 opt.signal 時(w-conver-hapi ≥2.1.8),本套件自身之請求(R14 ②③,2026-10-13 第七輪)與 w-serv-broadcast 之輪詢(1.1.9 起由其 clearBroadcast 中止,其 `src/WServBroadcastClient.mjs:92`、`:111-112`、`:137`)皆於停止時中止,兩者皆呼叫後整個通訊物件除使用端之請求外不再發出 error、不再持有計時器與在途之請求.實測(2026-10-13～14,真 HTTP 子行程,伺服端在父行程):取時間戳在途時停止再停伺服器,中止前(1.1.11)停止後 4 則 error——socket hang up 1、ECONNREFUSED 3——行程於停止後約 11 秒結束(含 hapi 停止之 5 秒寬限),中止後 0 則、2-3 毫秒;伺服器先停而停止當下輪詢在途時,w-serv-broadcast 1.1.8 仍有輪詢之 3 則、約 6 秒,1.1.9 起 0 則、2 毫秒(探針 C6).本套件於停止後忽略未中止者之結果、不另發 error(R14).(原載「前端停止前已交給通訊物件之請求…無法中止:w-conver-hapi 前端無中止方法」,2026-10-13 第七輪配合 w-conver-hapi 2.1.8 改寫;①之輪詢 2026-10-14 配合 w-serv-broadcast 1.1.9 移出.)

- L18 白名單內之形狀對單次查詢成本仍無上限:`select({})` 回全表,`$in` 元素於大表之成本 ∝ 列數×元素數(100k 列約 2.7 s 為外推,**推論**).`MAX_IN` 原逐鍵計,64 鍵並存可達 64,000 元素(外審 opus 實測 2000 列、各條件皆命中:1 鍵×1000 元素 54 ms,64 鍵×1000 元素 2896 ms,約 54 倍;任一條件不命中則短路),業主 2026-10-17 裁示(run04)改為**整個 find 之 `$in` 元素總數 ≤1000**(R15 S3),此放大已封;封頂後單次 find 之 `$in` 成本上界同「1 鍵×1000 元素」.其餘(全表讀取、列數×1000 之乘積)屬容量與限流議題(L1、w-conver-hapi 之 `sizeMsg`),不在 R15.
- L19 白名單通過不等於後端安全:字串值之語意不由通道把關,例如 postgresql 之 `{ c: '$x$' }` 被當欄引用(排程第 44 項,靠 w-orm-postgresql 自身 fail-closed),通道不特判(業主 2026-10-17 裁示 Q9).
- L21 R15 之 find 檢核依方法名**精確比對** `methodsFind = ['select', 'delAll']`:methodsExec 若列入文件所列以外之方法名(含大小寫或空白變體如 `'Select'`、`'select '`,以及 w-orm-* 另有之帶條件方法如 w-orm-mongodb 之 `delAllGfs`),其 input 不經檢核而原樣交授權函數與 operOrm(外審 opus 以 `methodsExec:['Select']` 實測;w-serv-orm 之 procOrm 對未知 mode 回 `invalid mode`,故下游三套不受影響,但自訂 operOrm 以 `wo[methodName](input)` 分派者可達);JSDoc 與 README 載明,建議只列文件所列之方法.於 parseOpt 驗證 methodsExec 之元素須為已知方法名(破壞性)一案,已於 2026-10-20 結案不改.
- L20 R15 之 `length` 鍵暫行拒絕待 w-serv-orm 修正發布後另議是否移除(移除須同時升 w-serv-orm 相依下限,屬下游 w-web-* 之事,本套件無 w-serv-orm 相依,故規則保留至另行裁示);delAll 不給條件之語意已由使用者 2026-10-17 裁示與後端一致(全刪),放行 `{}` 與未給(R15 S6、〈delAll 通道語意〉).
- L22 clientId 綁定(R17 ③④).原列之 ①使用端先註冊之 `clientLeave` 監聽拋錯使綁定殘留、②離線事件派發之間隙使綁定誤解除、③離線後至佇列修剪前之縫隙,皆已解決(2026-12-24:綁定不再依 `clientLeave` 事件解除,改以最後放行之時刻與下層在線清單判定;③另由 w-serv-broadcast 1.1.90 離線時即清佇列).仍在者:④歸屬為先到先綁之一致性,非連線所有權之證明(R17 ③);⑤**接受之限制**:原身分離線又重新進入後,若其較早之在途反查較晚才放行(該輪被下層拒絕),綁定之時刻仍以該次放行更新,他身分須等到該次放行滿 10 秒(反查很慢時約 20 秒,D4).只延後換身分,不使他身分提早取得;放行後因滿額被下層拒絕者同此:該 `clientId` 之綁定留至滿 10 秒而有空名額時他身分才可用;⑥**系統時間往回調**:往回調之前仍在線者,下層亦以系統時間計逾時,其離線之判定延後至時鐘追上,期間他身分以同一 `clientId` 輪詢被拒(同一身分續用、重建前端皆不受影響);匿名綁定是否滿 10 秒亦以系統時間計,故往回調之前建立者可能沿用原序號,較早進入之有身分輪詢完成時仍可改綁;⑦較匿名綁定之建立(或其距上次放行滿 10 秒後之再次放行)更早進入而反查較慢之有身分輪詢,該次被拒(R17 ③),前端見一則輪詢失敗之 error 事件;其後進入者即放行.
- L23 輪詢之反查拒絕值不回傳前端:前端只見固定訊息 `[sys:polling] permission denied`(w-serv-broadcast 1.1.11 之設計),原因僅在伺服端 error 事件;使用端無法經輪詢回自己語系鍵(其他函數仍可,R7).
- L24 診斷輸出(R18)只涵蓋本套件自身之輸出:①w-serv-broadcast `src/genEeEmit.mjs:40`(`console.error('[w-serv-broadcast] <msg>', r.err)`)與 w-sync-webdata `src/genEmit.mjs:53`(`console.error('[w-sync-webdata]', msg)`)於回傳之事件物件**無 `error` 監聽者**時以 console.error 輸出 error 事件之內容,其中輪詢身分關卡之拒絕(本套件 `genPollingGate` 的 `getUserIdByToken` 拒絕值,事件為 `{ msg: '[sys:polling] verifyPolling error', err: 原拒絕值 }`)與資料通道之 error 事件(`getUserIdByToken` 拒絕值)可能含使用者 id 或 token;事件內容屬契約不得改,故本套件不處理,文件(README〈Diagnostic output〉、WServWebdataServer JSDoc 第 12 點)載明「請掛 error 監聽」;根治屬下層(w-serv-broadcast、w-sync-webdata 各自之診斷輸出),已列入報告請主控裁示.②wsemi `evEmit` 於監聽器拋錯且無 `error` 監聽者時 `console.error` 輸出該拋出值(使用端監聽器之錯誤).③使用端函數(authorizeExec、operOrm、kpFunExt、回調)自身之輸出;前端回調(`async`)與伺服端 `genTag` 回傳之 Promise 之拒絕已由本套件攔截並改發 error 事件(R12 ④、R2,2026-12-24;原成為未處理之拒絕),`onTrace` 由下層呼叫、`funLog` 由 wsemi 處理;事件、回應與 reject 之內容(契約,原錯誤值原樣交出,例如 `invalid opt.kpFunExt[<名稱>]` 回顯函數名、驗證函數之拒絕值).④所有 token 遮罩只涵蓋本套件輸出之細節(保證範圍見 R18 ④);`funLog` 的 `detail` 為拷貝,使用端轉送前仍須自行遮罩個資(資料值與 id 在 detail 內為完整).⑤預設摘要之 `errType`(建構子名稱)與 `errCode`(自有屬性 `code`)皆由使用端程式決定:以資料動態命名類別、把使用者識別存入 `code` 者不在保證範圍(與 w-serv-orm 同取捨;外審 terra 第 1、2 條列為高,評為設計取捨:建構子名稱為程式識別字、code 限機器代碼樣式,且摘要內之已知 token 仍遮罩).⑥瀏覽器相依 ES2015 之 `Reflect.ownKeys`、`ArrayBuffer.isView`(與必備之 `AbortController` 同為現代環境);缺者細節降為 `[Uncopyable]`.⑦敵意構造不在保證範圍(外審第二輪列舉,評為取捨並載明):對未知鍵讀取即拋錯之 Proxy 形 opt(伺服端先讀 `logDetail`／`funLog`)、`constructor`／species getter 拋錯之 promise 作為 funLog 回傳值(內建 then 未能附上處理器)、Proxy 陷阱(`instanceof` 判型時觸發)、類別上自訂之 `nodejs.util.inspect.custom`(console 以其格式化而不受遮罩)、讀取 `stack` 時 V8 延遲格式化會執行 `name` getter 與 `Error.prepareStackTrace`(與修前 `console.error(err)` 相同,只在 logDetail／funLog 取細節時發生,預設不讀)、稀疏陣列之長度被保留、兩個不同鍵遮罩後同名時後者覆蓋前者、已知 token 本身含 `]` 等字元而與 `Bearer` 樣式部分重疊時以先匹配者為準、已知 token 恰為 `token` 這類字樣時多次遮罩不冪等.
- L25 (已解決,2026-12-24:公開輪詢而首輪 token 未備妥者,匿名之綁定由其後才進入關卡之有身分輪詢直接改綁,下一輪即放行,其間之廣播照常取得,見 R17 ③、R22 ②.)留一項已知限制:**匿名**前端之 `clientId` 為他人所知時,可被有身分者之輪詢接手,原前端其後被拒且收不到廣播,須重建前端(新 `clientId`)恢復;`clientId` 預設為前端隨機產生,匿名者取得之廣播本就公開.不接受者設 `sysFuncsPublic: ['[sys:getFuncList]']` 使匿名不能輪詢.
- L26 不認得 `syncFuncs` 之舊版前端,對其後加入之同步表,每次同步發一則 error(該前端沒有該表之表操作),至重新載入為止;既有各表不受影響.伺服端無從分辨前端之版本,不為此另設廣播.
- L27 `addTables` 只及於本行程:重新啟動後須由使用端於建構時一併給予;不提供移除資料表(R31).
- L28 重取一次只有一個在途(R32 ④):其函數清單或時間戳之請求懸置(連線不斷亦無回覆)時,其後之觸發只記為「結束後再做一次」,待重取所得之更新延後至該請求結束;已認得之表仍依廣播同步.每次嘗試之上限為通訊物件之逾時(`WConverhpClient` 之 `opt.timeout`,預設 5 分鐘),其後另依其重試次數.文件載明,不另設時限.同步表之取資料懸置者亦同:同一時間戳於該請求結束前不因待重取而再取(R33 ⑦),收到時間戳之廣播或 `missed` 時照常再取.
- L29 持續未完成者恢復後,至多再隔 32 次成功之輪詢(約 64 秒)才再取(R33 ⑧);其間有寫入者隨時間戳廣播取得,再次連線、`missed`、加入資料表者立即取得.首次尚未取得函數清單者,[其間有寫入者]一項不適用:綁定完成前之時間戳廣播一律略過(R12),間隔大於 1 次時亦不因廣播提前,故其後雖有寫入,仍須待間隔期滿、再次連線、`missed` 或加入資料表.
- L30 自訂 `opt.genTag` 回傳曾用過之值者(內建產生器不會):某表持續未得到回覆期間,其時間戳退回前端已取得之值時,該表已不須再取,而其未完成之項目不會移除,輪數亦不歸零(R33 ⑧);其後該表換新時間戳而第一次失敗時,視為同一批之延續,可能隔至多 32 次成功之輪詢才再取(其間另有寫入、再次連線、`missed`、加入資料表者不在此限).不改程式:於時間戳一換新時即移除,會使寫入頻繁者等於不遞減.
- L31 下載期間又收到一般之時間戳廣播者,在途之表全部重送(w-sync-webdata 對未推進之表不分辨在途者):慢速連線下曾有一次請求未得到回覆,而其餘之表仍在下載時恰有寫入者,取得全部表之時間可達數倍(虛擬時鐘模擬:六表、每表 3.5 秒、共用頻寬,由約 25 秒增為約 151 秒;最終仍全部取得).沒有未得到回覆者之請求與前一版逐則相同.不改程式:略過在途之表會失去「在途請求懸置時由廣播補救」之途徑,須另行設計.於下載期間加入資料表者同此(觸發前已送出而未取得者一律重送).

## 5. 破壞性變更紀錄

- 2026-10-12(提交 `bf7c36e`):useDbOrm 預設 true → false;useDbOrm=true 時 authorizeExec 必填;kpFunExt 與表操作或表名同名改為拋錯;getUserIdByToken 拒絕時前端收到原拒絕值;Object.prototype 之名稱不再可呼叫;範例不再傳 FormData,移除 devDependency form-data.
- 2026-10-13(提交 `1ed0da8`):kpFunExt 之頂層名不得為表名;kpFunExt 不得以 `[sys:` 開頭;函數路徑含守衛名拋錯;methodsExec 有給但非陣列拋錯;`invalid opt.tableNames …` 改為 `invalid opt.tableNamesExec …`;execute 監聽器改為同步;getUserIdByToken 改以 await 取值;建構失敗時停止廣播計時器;kpOrm 非物件改為拋錯;未指定 useDbOrm 卻給設定改為拋錯.
- 2026-10-13(第三輪,依 w-serv-hapi 建議書與三方獨立審查):設定錯誤改於建構任何元件之前拋錯(不再擴充傳入之事件物件);新增檢查——getUserIdByToken、genTag 有給須為函數,fpTableTags 有給須為非空字串,kpFunExt 有給須為純物件且值皆為函數,tableNamesExec、methodsExec、tableNamesSync 之元素須為非空字串,useDbOrm=true 時 tableNamesSync 有給須為陣列,同步表須有經授權之表操作 select(**原可由 kpFunExt 提供 `<表>.select` 同步,改為拋錯**),不同函數名不得解析為同一路徑或互為前綴(含 kpFunExt 彼此),路徑不得有空段,genTag 須回傳非空字串;instWConverServer 須有 on;前端 getServerMethods／recvData 缺漏由建構中 emit 改為拋錯,getToken 與四個回呼有給須為函數;前端綁定前略過同步廣播;前端綁定改只沿自有屬性.
- 2026-10-13(第四輪,配合 w-sync-webdata 1.1.7):前端取資料失敗(缺表、缺 select、select 被拒絕或傳輸失敗)**不再以空資料呼叫 recvData**,前端既有資料維持、該表時間戳不推進,再收到同一時間戳時重抓;error 事件由前端自發之字串(`invalid kpExec[<表>]`、`kpExec[<表>].select is not a function`;select 失敗原本只 console.log)改為 w-sync-webdata 發出之 `{msg, err, tableName, timeTag}`(err 為原字串或原拒絕值);伺服端 clearSync 一併移除 kpOrm 監聽,建構之執行期異常亦呼叫 clearSync;範例停止段落加 clearSync.
- 2026-10-13(第五輪,配合 w-serv-broadcast 1.1.7 與其建議書):前端 instWConverClient 未給或非有效物件時**不再改用 evem**,改於建構任何元件之前拋 `instWConverClient is not an effective object`;無 on 拋 `instWConverClient is not an EventEmitter`、無 execute 拋 `instWConverClient.execute is not a function`(原皆於建構下層元件後才拋);伺服端 instWConverServer 無 off 改為拋 `instWConverServer is not an EventEmitter`.下層行為(非本套件改動):伺服端 clearBroadcast 起移除輪詢之監聽並釋放在線偵測(補發 clientLeave);前後端 w-serv-broadcast 之 error 事件改為 `{msg, err}`(輪詢失敗為 `msg:'[sys:polling] error'`).
- 2026-10-13(第六輪,配合 w-serv-broadcast 1.1.8 等四相依與 w-serv-hapi 之 `建議w-serv-webdata修正.md`):前端呼叫 clearBroadcast 或 clearSync 任一後,本套件不再呼叫各回調函數、不再發出本套件之 error、不再送出本套件之請求(原於停止前已啟動之流程照常呼叫 getServerMethods、recvData 等、發 error 並續送請求);停止時移除本套件掛於通訊物件之 7 個監聽,兩者皆呼叫後可於同一通訊物件重建(原舊實體之監聽留著,重建後舊實體之回調照常被呼叫、請求加倍);**前端通訊物件須具 removeListener 或 off,缺者建構時拋 `instWConverClient is not an EventEmitter`**(原不檢查);本套件自身之請求於等待 getToken 期間已停止者不送出(原於 token 回來後照常送出);停止前已被呼叫之回調於停止後才拋錯者改以 console.error 輸出(原發 error 事件);伺服端 clearSync 一併移除 Sync 掛於通訊物件之 changeTableTags 監聽(原殘留而不作用);只呼叫 clearSync 時其後之 openOnce 不再取得函數清單(原會綁定並呼叫 getServerMethods);只呼叫 clearBroadcast 時停止後才派發之取資料不送出 select,由 w-sync-webdata 以無監聽者結束並發 error(原會送出 select 並呼叫 recvData).伺服端:Sync 之 removeListeners 移至 `src/removeListeners.mjs` 共用(行為不變);JSDoc 之事件物件用字對齊 eventemitter3.下層行為(非本套件改動):伺服端只 clearBroadcast 而未停通訊服務時,前端由靜默改為每輪發輪詢失敗之 error;兩端 clearBroadcast 後不再派發 w-serv-broadcast 之事件(含已排定與在途);w-serv-broadcast 之 error 於無監聽者時改以 console.error 輸出;前端 timePolling 只收正整數(本套件不傳,取預設).使用端須配合:無(w-serv-hapi 前端之停止轉呼叫本套件之同名函數,其 `kpClear` 於建構後取得者即為包裝後之函數;族內前端皆以 WConverhpClient 建立通訊物件,其為 eventemitter3 而具 removeListener 與 off;2026-10-13 經 w-serv-hapi 原始碼實跑 H1-H4 確認).
- 2026-10-13(第七輪,配合 w-conver-hapi 2.1.8 之 opt.signal 與 `建議w-serv-webdata調整.md`;業主裁示 Q1、Q2、Q6):前端停止時本套件自身之在途請求(取得函數清單、時間戳、同步表之 select)一併中止(原只忽略其結果,通訊物件照常重試、逐次發 error,Node 行程須待重試結束);**只呼叫 clearBroadcast 時,停止時在途之同步表 select 改為被中止,由 w-sync-webdata 發一則 err 為 `'stopped by clearBroadcast or clearSync'` 之帶表名 error**(使用端無 error 監聽者時為 w-sync-webdata 之 console.error;原多半照常完成而無 error);**建構須執行環境提供 AbortController**(瀏覽器端產物之轉譯目標 `'defaults'` 皆內建;Node ≥15;缺者於 opt 之檢查之後、建構任何元件之前拋 `AbortController is not available`,與 w-serv-broadcast 1.1.9 前端同訊息);通訊物件之 execute 須接受第 4 參數 opt.signal 方能中止(w-conver-hapi ≥2.1.8;不支援者忽略之,行為同前);停止之拒絕值收斂為常數(值不變);相依 w-serv-broadcast 升至 ^1.1.9(下層行為:clearBroadcast 起中止其在途之輪詢,伺服器已停時停止後不再有輪詢之重試與 error;前端建構時檢查 AbortController).使用端須配合:無(族內前端以 WConverhpClient 建立通訊物件,升至 w-conver-hapi 2.1.8 即生效;w-serv-hapi 之停止轉呼叫本套件之同名函數,不須改碼).
- 2026-10-17(第八輪 run03,依 run02 審查與主控複審;**對「自寫客戶端直送非白名單 find」者**,官方客戶端只送無參數 `select()` 不受影響):資料通道對 `select`、`delAll` 之 find 加形狀與運算子白名單(R15),不合者以字串 `invalid find[<原因碼>]` 拒絕且不呼叫授權函數與 operOrm.
  - B1 非條件物件 find(`null`、`[]`、字串、數字、布林、二進位)reject(原 lmdb/level/lowdb/reladb 回全表,mongodb 已 reject):依賴「傳 null 取全表」者須改傳 `{}` 或不傳.
  - B2 運算子 reject(`$or/$and/$nor`、`$eq/$ne/$gt/$gte/$lt/$lte/$nin/$not/$regex/$options/$exists`、`$expr`、`$where`、`$custom`…)與非 `$in` 之物件值(原依各後端支援集合接受):這類查詢須改走 kpFunExt(伺服端自行呼叫 procOrm,可重用 `src/checkFind.mjs`).
  - B3 值為 `null`、巢狀物件、陣列(等值)、`$in` 內含 null 或非純量 reject(原後端不一,多為 0 列).
  - B4 顯式 `select(undefined)` 經 JSON 成為 `[null]` 而 reject(原 lmdb 等視為全表,mongodb 已 reject),見 D2.
  - B5 `__sysInputArgs__` 非陣列 reject(`{state:'error', msg:'invalid input'}`,所有函數含 kpFunExt 與系統函數;原字串被展開成逐字參數、其他型別以內部錯誤文字回應).
  - B6 鍵數 >64、鍵長 >128、字串 >1024 字元或含 NUL、整個 find 之 `$in` 元素總數 >1000(跨鍵合計,非逐鍵;run04 自逐鍵計改)reject(原無上限,僅 100MB 本體上限).
  - B7 授權函數與 operOrm 收到之 input 為全新且凍結之複本(原為客戶端送來之原物件):授權函數若就地修改 input(ESM 嚴格模式下拋 TypeError,非嚴格模式靜默忽略)或以參照比對則受影響;operOrm 與 w-serv-orm 之 `addFunCheck`、`addFunPreProcessing` 若就地補條件(例如 `input.ownerId = userId`)同樣拋 TypeError 或不生效,須改建新物件(庫內 w-web-perm/api/task 三份授權函數皆不讀 input、不改寫 input,三者皆未註冊 addFunCheck/addFunPreProcessing,2026-10-17 外審 opus 讀碼核對).
  - B8 欄名語法:僅 Unicode 字母/組合符號/數字/底線且非數字開頭,含連字號、空白、點號、`length`(暫行)、`Object.prototype` 成員名之欄名不可作條件鍵(原依各後端解讀):有此類欄名者須改走 kpFunExt.
  - B9 被拒形狀不經授權函數(授權函數所掛之審計或限流鉤子看不到).
  - B10 錯誤文字:原 ORM 層之固定字串 `failed to select data` 改為通道層 `invalid find[<原因碼>]`(以訊息字串比對之客戶端須配合).
  - 使用端須配合:w-web-perm/api/task 之資料通道只送無參數 `select()`、授權函數不讀 input,2026-10-17 讀其 repo 核對全數通過,不須改碼;未變:第 1 參數之後之參數仍丟棄(D3)、delAll 不給條件仍為全部(S6)、insert/save/del/mix 不檢(Q8 另案).
- 使用端須配合(非缺陷):w-serv-hapi 已改為整包轉傳並同步建構(其工作區 `src/WServHapiServer.mjs:353-360`);w-web-perm/api/task 提供 authorizeExec;各使用端之 kpFunExt、表名經盤點不受新檢查影響.
- 2026-10-24(webdata-run01,依 inv01 審計與主控裁定 Q1～Q3、使用者 2026-10-23 裁示;**對 `getUserIdByToken` 使用預設或固定回空字串者**):系統函數之身分關卡(R16、R17).
  - B1 新選項 `sysFuncsPublic`:列於其中之系統函數,`getUserIdByToken` 得空字串亦放行;未列者須得非空字串 userId,否則回 `permission denied`.**預設三者皆公開(2026-10-24 webdata-run02 起;webdata-run01 原預設只公開 `[sys:getFuncList]`,主控同日改裁 Q1②),即升級前行為,既有部署不必改設定**;建議使用端在前端改用帶 token 之元件後設為 `['[sys:getFuncList]']`(嚴格設定);w-web-sso 維持預設或顯式列出三者.
  - B2 `[sys:polling]` 經身分關卡:前端輪詢帶 `__sysToken__`(`getToken` 每輪輪詢前亦被呼叫);伺服端對帶鍵者以 `getUserIdByToken` 反查,拒絕時前端只見固定訊息 `[sys:polling] permission denied`(原因經伺服端 error 事件);**未帶該鍵之已發布舊前端元件於預設(公開)下不反查而放行**,嚴格設定時被拒絕(既有分頁於伺服端升級並採嚴格設定後失去推播,重新整理並更新前端後恢復).
  - B3 輪詢 clientId 歸屬:同一 clientId 以不同身分輪詢被拒絕(原不檢查,可取走他人佇列之廣播並建立在線身分).
  - B4 新 error 事件:系統函數因無身分被拒為 `{ msg:'permission denied', func }`;輪詢被拒絕由 w-serv-broadcast 發 `{ msg:'[sys:polling] permission denied', err }`／`{ msg:'[sys:polling] verifyPolling error', err }`.
  - B5 相依 w-serv-broadcast 升至 `^1.1.11`(verifyPolling、getToken 鉤子).
  - B6 文件:`getUserIdByToken` 即驗證身分之步驟,須完整驗證(使用者存在、啟用、授權),不可只解碼或只查 id;JSDoc 與 README 加〈身分驗證責任〉、〈系統函數〉與 Upgrade Notes.
  - 使用端須配合:預設相容,**無須設定**(w-serv-hapi 之測試伺服器、w-web-sso 皆維持原樣);採嚴格設定者(各 w-web-* 於前端改用本版元件之同一版本)才須注意 sso 不可採;w-serv-hapi 之 JSDoc 須補 `@param opt.sysFuncsPublic`(其 `unit-optDoc` 以本套件 JSDoc 對照,升相依後轉紅);升 w-serv-broadcast 下限.未變:表操作與 kpFunExt 之空 userId 語意、資料通道 find 白名單、execute 監聽器數量與順序.
- 2026-10-28(webdata-run01 第二個,Gitea issue #12 之連動:w-serv-orm 1.1.20 診斷輸出改單一出口,預設不含個資;**對依賴「前端停止後回調拋錯之 console.error 輸出含錯誤原文」者**,R18):
  - B1 新選項 `logDetail`(布林)、`funLog(label, safe, detail)`(函數),前端與伺服端皆有,語意與 w-serv-orm 一致;型別錯誤於建構任何元件之前拋 `invalid opt.logDetail`／`invalid opt.funLog`(原無此二選項,未知鍵本即被忽略,故既有部署不受影響).
  - B2 **前端回調函數於停止後才拋錯之 `console.error` 輸出改變**:原 `(標籤, 錯誤本身)`,預設改為 `(標籤, { hook, errType, errCode })`,不含錯誤訊息文字、堆疊與其附帶資料;需要原輸出者設 `logDetail: true` 或以 `funLog` 取得完整細節.標籤文字不變.error 事件、回傳值、reject 內容不變.
  - B3 伺服端 instWConverServer 非有效物件之提示:仍為同一固定文字、同一時機(先於其餘設定檢查,其他設定錯誤時仍先輸出再拋錯);`logDetail`／`funLog` 於建構子開頭先解析,無效即拋 `invalid opt.*` 且不輸出(新選項,舊用法不受影響).另:修前提示若 `console.log` 本身拋錯會使建構失敗,現吞下而建構成功(診斷輸出不影響流程,R18 ⑤).
  - B4 token 遮罩:診斷輸出之細節內 token 一律以 `[token]` 取代(含 `logDetail`、`funLog`);前端 `getToken` 被包裝為只記錄(回傳值與呼叫次數不變).
  - 使用端須配合:無(預設相容,不必傳 `funLog`);w-serv-hapi 之 JSDoc 須補 `@param opt.logDetail`、`opt.funLog`(其 `unit-optDoc` 以本套件 JSDoc 對照,同 sysFuncsPublic 之前例);w-web-* 不必傳 `funLog`(本套件預設已不含個資),欲轉送至自己日誌者才傳.

- 2026-10-29(mig-webdata,排程第 161 項:診斷輸出與遮罩改用 wsemi 1.9.31 共用模組;**對比對 `[token]` 字樣、或依賴回傳／事件中後端原錯誤含秘密原文者**,R18):不留舊版相容.
  - B1 遮罩字樣 `[token]` → `***`(`funLog` 之 detail、`logDetail` 之輸出).下游 w-serv-hapi 之 JSDoc(`WServHapiClient.mjs`、`WServHapiServer.mjs`)與其 `unit-optDoc` 須同步(第 3 波).
  - B2 遮罩範圍擴大為憑證(網址帳密、password／secret 等鍵名之值、鍵值對),token 簿加上進行中請求之 token(不被 128 個上限淘汰),長度不足 4 之 token 不遮.
  - B3 預設摘要 `errType` 僅內建類別名(自訂類別名為 `Error`)、`errCode` 僅 wsemi 具名代碼集合(不收整數與任意樣式字串,收 `EAI_AGAIN` 等).
  - B4 細節拷貝為 `maskDiagCopy`:副本原型為內建、不執行 Proxy 陷阱、Map／Set 複製並遮罩、循環 `[Circular]`、字串超過 20,000 字元截斷接 `…(len=n)`;funLog 回傳之一般 thenable 不再被呼叫 then.
  - B5 對外錯誤值遮罩(error 事件、前端 reject、伺服端回遠端之 `{ state:'error', msg }`、輪詢 verifyPolling 之拒絕值):含憑證或 token 者改為遮罩副本(Error 保留類別與 code),不含者原樣;固定詞彙拒絕值不遮.**回遠端之 msg 在修前原樣含後端 reject 值(高嚴重度,X62)**.
  - B6 `src/getDiag.mjs` 刪除(`getOptLog` 型別檢核改為 `genDiag.mjs` 之 `checkOptLog`,行為同;`genTokenBook` 移至 `src/genTokenBook.mjs`);相依 wsemi ^1.9.31.
  - 使用端須配合:比對 `[token]` 字樣者改 `***`;w-serv-hapi 兩檔 JSDoc 字樣與 `unit-optDoc`.

- 2026-11-19(swd492i,連動 wsemi 1.9.69 第 8 批:判斷函數對不可讀之值回 `false` 而不拋錯;**僅影響傳入已撤銷之 Proxy、陷阱拋錯之 Proxy、`Symbol.toStringTag` 取值拋錯之物件者,一般用法不受影響**,R20):
  - B1 `execute` 之不可讀 input／func 回固定詞彙 `invalid token`／`invalid func`,不再落入 execFun 收尾之 catch(原回經遮罩之 `execFun func[…] has an error: …` 並發 error 事件);其他輸入仍可觸發該 catch(鍵取值拋錯、`__sysInputArgs__` 取值拋錯)與函數呼叫之 catch,遮罩不變.
  - B2 設定站點拋出之錯誤由 wsemi 判斷函數之原生錯誤改為固定訊息之 `invalid opt.*`(有給卻無效仍拋錯,不靜默改用預設).
  - B3 新拒絕:輪詢關卡之不可讀輸入 reject `invalid input: must be a readable object`(不反查、不綁定);`kpOrm` 走訪可列舉鍵即拋者建構時拋 `invalid opt.kpOrm when useDbOrm=true`;`$fapi` 之末參數不可讀者 reject `invalid args[<i>]: must be a readable value`(不呼叫 getToken、不送請求).三者於修前亦為拒絕(原拋原生錯誤),此為維持而非新增限制.另:前端回調於建構後才不可讀(已撤銷之函數 Proxy)者,原於 `callHook` 拋錯(自事件派發處),現呼叫時拋錯並發 error 事件.
  - 使用端須配合:無.
- 2026-12-03(wd844,排程第 844 項,配合 wsemi 1.9.96 之 `isfun` 改 `typeof`;**僅影響傳入已撤銷或陷阱拋錯之 Proxy、async generator 函數、帶偽標籤之函數者,一般用法不受影響**,R20、R21):
  - B1 與 wsemi 1.9.95 以前同(維持拒收):已撤銷之函數 Proxy、全陷阱拋錯之函數 Proxy、async generator 函數於各函數站點拋原訊息;`$fapi` 末參數之不可讀者仍 reject,async generator 函數仍作資料參數.
  - B2 改為接受:`has` 等陷阱拋錯但標籤可讀、可呼叫之函數 Proxy,以及帶偽標籤之真函數(原拋 `invalid opt.*`);`$fapi` 末參數為此二者時作進度回調(原:前者 reject、後者作資料參數).
  - B3 `$fapi` 末參數為 `has`／自有性陷阱拋錯之物件者改作資料參數送出(原 reject `invalid args[<i>]: must be a readable value`).
  - B4 `kpOrm` 為「第 2 個鍵起之描述子陷阱才拋」之 Proxy,或原型鏈超過 1000 層者,改為拋 `invalid opt.kpOrm when useDbOrm=true`(原接受;皆非一般用法).
  - 相依 wsemi 下限升為 `^1.9.96`.使用端須配合:無.
- 2026-12-20(sw1409,配合 w-serv-broadcast 1.1.84 之下層行為,本套件 `src/` 之程式未改,只改 JSDoc):前端建構後立即輪詢一次(原滿一個週期約 2000 ms),`openOnce`、取函數清單與資料同步早約一個週期.使用端須配合:首輪即呼叫 `getToken`,token 須於建構時備妥或 `getToken` 回傳 Promise(R22 ①,否則見 L25);`openOnce`、`error` 等監聽須於 `new` 之後同步掛上.
- 2026-12-24(晚於 1.1.102,配合 w-serv-broadcast 1.1.90、wsemi 1.9.127).使用端須配合者之全文見 README〈Breaking changes〉,摘要:
  - 選項:`opt` 須為一般物件;〈取預設之鍵〉給錯者不再拋錯而取預設(`opt.debug: true` 時提示);其餘各鍵訊息改為 `invalid opt.<鍵>: must be <說明>`;`kpFunExt` 為類別實例者拒絕,其值讀取拋錯者與含數字 `length` 鍵者指名該鍵而拒絕;通訊物件之 `emit` 須為函數(R2、R12).
  - 檢查:`getUserIdByToken` 回傳 `undefined`、`null` 以外之非字串者拒絕(R9);兩個檢查函數有時限(R26);未給 `getUserIdByToken` 者啟動時提示(R27);token 至多 16384 字(R29).
  - 對前端之訊息:getUserIdByToken、authorizeExec 之 Error 為 `permission denied`,operOrm 之 Error 為 `can not execute function`,不在清單之函數為 `can not find function`(原 `invalid func[<名稱>]`);前端取資料失敗為 `can not find table operations`、`can not find table operation select`(R6、R7、R12).
  - 事件:新增 `authorizeExec error`、`operOrm error`、`kpFunExt error`、`invalid userId: must be a string`、`genTag error`;`async` 回調之拒絕改為 error 事件(R8、R2、R12).
  - 遮罩:伺服端之共用遮罩清單只收反查得非空身分之 token(原為收到者一律列入;R18 ⑤).
  - 輪詢:匿名之 `clientId` 可由其後才送達之有身分輪詢接用;本套件不再於事件物件掛 `clientLeave` 監聽;同時在線預設至多 10000(`maxClients`)(R17、R28).
- 2026-12-25(晚於 1.1.103,配合 w-serv-broadcast 1.1.91).使用端須配合者之全文見 README〈Breaking changes〉,摘要:
  - 前端 `getToken` 之 Promise 有時限(`tokenTimeoutMs`,預設 10 秒,原無時限;R34).
  - 廣播可能遺失時前端自行重取函數清單與時間戳(原待下一次寫入);函數清單、時間戳、同步表資料未得到伺服端之回覆者,其後自動再取(原依序為不再取、待下一次寫入、待下一次寫入),連續未完成者逐輪拉長間隔(R32、R33).
  - `getServerMethods` 所給之物件其後可能增加函數,新事件 `addServerMethods`,新 error 事件 `can not bind server method`(R32).
  - 伺服端新增 `addTables`;`mode` 為 `syncFuncs` 之廣播保留為本套件自用(R31).
  - 輪詢之輸入多一鍵 `mark`(R17 ①).

## 6. 對標摘要

- 把關位置:同 Supabase(RLS 管 anon/authenticated,service_role 略過)、Firestore(Security Rules 管 client SDK,Admin SDK 略過)、Hasura(依角色,admin 略過)——只管前端直打,伺服端程式(procOrm)不受約束.
- 預設拒絕:三者皆是.粒度差異:三者皆有列級過濾,本套件為布林(L1).
- 自訂函數:kpFunExt 直接呼叫 procOrm,內部沒有任何表層授權,性質近 Supabase 之 SECURITY DEFINER 函數或 Firebase 以 Admin SDK 實作之 callable 函數,須自行把關.
- 外部事件物件上之監聽:VS Code `IDisposable`、RxJS `Subscription.unsubscribe()` 皆由掛的人負責移除且可重複呼叫;本套件 Sync 掛、Sync 包裝之 clearSync 移除(R13).
- 同步資料取得失敗:TanStack Query、SWR 皆保留上次成功之資料、另設 error,下次觸發再抓;本套件 2026-10-13 起同此(R12 ③).
- 前端停止:RxJS `Subscription.unsubscribe()` 後不再遞送 next/error、React effect cleanup(`ignore` 旗標)與 TanStack Query 移除 observer 後不再呼叫回調、Apollo Client `stop()` 停止輪詢並拒絕在途查詢——皆為停止後不再呼叫回調、晚到之結果忽略;族內 w-serv-broadcast 1.1.8 之 clearBroadcast、w-sync-webdata 1.1.7 之 clearSync 同.本套件 2026-10-13 起同此(R14).傳輸層之中止:2026-10-13 第七輪起以 w-conver-hapi 2.1.8 之 opt.signal 中止本套件自身之在途請求——對標 React effect cleanup(「the cleanup function should either abort the fetch or ignore its result」)、TanStack Query(每個 queryFn 一個 AbortSignal,query inactive 時中止;未使用 signal 者照常完成)、axios(「You can cancel several requests with the same cancel token/abort controller」);使用端之請求不中止(同 TanStack Query 之未使用 signal 者);仍不中止者見 L17.
- 前端查詢形狀之把關:Firestore 之客戶端查詢只能由 SDK 組成固定運算子集合(不接受原始查詢語言),PostgREST 之篩選亦為固定運算子集合而不收原始 SQL;本套件資料通道採同向,以固定白名單(欄位等值純量、單鍵 `$in`、`{}`)取代「把客戶端物件原樣交給 ORM」(R15),需要更豐富查詢者由伺服端以 kpFunExt 自行組成.
- 系統函數與輪詢之身分:對標 Socket.IO(連線時以 middleware 驗證,`socket.id` 由伺服端產生)、SignalR(Hub 以 `[Authorize]` 要求身分,connectionId 由伺服端產生並於連線時對應已驗證之使用者)——兩者之連線識別皆由伺服端產生並綁定已驗證身分;本套件沿用前端自訂 clientId 之既有協定(w-serv-broadcast),故於伺服端加「首次放行綁定、不同身分即拒」之歸屬檢查(R17 ③),以補不能由伺服端產生識別之差距.公開與否:函數名稱清單屬公開資訊(類比 API 目錄／OpenAPI 文件可公開而呼叫須 token),會回資料或改變狀態者(同步表時間戳、廣播佇列、在線身分)須身分,預設拒絕,公開以明列設定(R16).以上為依各產品文件所載之概括比較,非逐項實測.
- 設定檢查時機:hapi 於 Core 建構子第一步以 `@hapi/validate` 驗證伺服器選項(`lib/core.js:117`、`:671-676`、`lib/config.js:15-24`),其 schema 不對外匯出;Fastify 以 `lib/initialConfigValidation.js` 驗證初始化選項並拋 `FST_ERR_INIT_OPTS_INVALID`,驗證器亦不對外.本套件同採「建構時先驗證、不對外提供驗證函數」.

## 〔delAll 通道語意(使用者裁示)〕

- 使用者 2026-10-17:經資料通道呼叫之 `delAll` **與後端語意一致**(不給條件即全刪),**不另加通道專屬限制**(原第 57 項 Q11「delAll 須至少 1 個條件」不採),避免用法歧異造成開發者誤解.
- `checkFind` 之 `requireKey` 選項通道不使用;是否移除(避免他人誤用成另一種語意)併排程第 59 項.
- **JSDoc 須載明 delAll 使用須知**:不給條件即刪除全部、傳非條件物件會 reject、白名單外形狀會 reject、須審慎使用非必要不用(併第 59 項;全文見 `主控跨套件規格〈w-orm系列條件語法支援盤點〉`〈一之三〉).
- **狀態:已套**(2026-10-19,第 33 項批 3;方案 `主控任務 20261017093849 之〈run01-審計與方案〉` §6.2、§6.3,D13):
  - 位置: `src/WServWebdataServer.mjs` 類別 JSDoc 第 10 點(select 之 find 規則句與 delAll 使用須知句)、`@param opt.methodsExec`(列出 `delAll` 處)、`src/checkFind.mjs` JSDoc 之 `opt.requireKey` 說明;`README.md`「Data channel: find whitelist」之 delAll 條.
  - 內容: ①經資料通道呼叫之 delAll 與後端語意一致,不另加通道專屬限制,以免用法歧異;②不給條件即刪除全部數據(措辭須分清傳輸形狀,外審 sol F3: 前端省略參數或傳 `{}`,即伺服端收到之 find 為 `undefined` 或 `{}`;前端顯式傳入 `undefined` 經 JSON 成為 `null`,以 `invalid find[notObject]` 拒絕,既有句子保留);③delAll 為破壞性操作,須審慎使用、非必要不用,建議於 `authorizeExec` 限制可呼叫者;④條件須符合 w-orm 系列白名單,傳非條件物件或白名單外運算子由 ORM 整批 reject;⑤前端通道另以 `checkFind` 限縮為等值純量與單鍵 `$in`,未通過者以 `invalid find[原因碼]` 拒絕(通道最小集契約不變,D13 不重構);⑥select 之 find 規則同(§6.3).
  - 盤點指令: Grep `src/*.mjs`、`README.md` 搜 `審慎使用`(應命中 `src/WServWebdataServer.mjs` 2 行(第 10 點、methodsExec 之 `@param`)、`src/checkFind.mjs` 1 行(requireKey)、`README.md` 1 行);Grep `src/` 搜 `delAll請於authorizeExec限制`(舊句,應為 0 處).
  - 未變: 程式行為、`checkFind` 白名單與原因碼、reason code、測試斷言字串(無測試斷言 JSDoc 文字).`requireKey` 選項保留(通道不使用),其 JSDoc 補註通道不使用,避免誤以為通道有另一種 delAll 語意.
