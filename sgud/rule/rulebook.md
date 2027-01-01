# 規則帳本

本檔為套件設計與開發階段之規則帳本,為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.

- 盤點指令一律於 repo 根執行;`git grep` 只搜追蹤中檔案,避開 node_modules 與資料目錄.
- 跑單一測試檔:`npx mocha --no-parallel "test/<檔名>" --timeout 180000`;全部:`npm test`.
- 站點判準三種:已套/未套/刻意不套(附理由).

## 分冊索引

2026-12-26 起依類型分冊(只搬移,條號、節號、標題與內容不變).他處所引之「rulebook.md 之某條」依下表找到所在之檔.新增規則時編號續用、寫入所屬分冊,並更新本表.

| 檔 | 內容 | 條號或節 |
|---|---|---|
| `rulebook.md`(本檔) | 總說明、輸入空間之軸、設計要求、對標摘要 | §0 軸、§3 設計要求、§6 對標摘要 |
| `rulebook_auth.md` | 函數名之路徑規則、前端可呼叫之函數、拒絕值、`getUserIdByToken` 之取值、檢查時限、啟動提示、各檢查由哪一層負責、權限表、檢測原則 D1～D6 | R5～R7、R9、R26～R28、R30、〈服務端之檢測原則 D1～D6 之現況〉 |
| `rulebook_table.md` | 表操作預設拒絕、`useDbOrm` 預設、授權之作用範圍、`find` 白名單、表名以自有鍵讀取、delAll 語意 | R1、R3、R4、R15、R58、〈〔delAll 通道語意(使用者裁示)〕〉 |
| `rulebook_sysfunc.md` | 系統函數之身分關卡(`sysFuncsPublic`)、輪詢之身分關卡、略過與 `clientId` 歸屬、遠端可增之狀態 | R16、R17、R29 |
| `rulebook_client.md` | 前端設定檢查與同步時序、釋放、停止、首輪輪詢、執行中加入資料表、重取與恢復、token 時限、token 之值與輪詢之等候 | R12～R14、R22、R31～R34、R59 |
| `rulebook_diag.md` | 建構前拋錯、事件監聽、診斷輸出與遮罩、不可讀之值、函數之判定、通訊物件之判定 | R2、R8、R18、R20、R21、R57 |
| `rulebook_test.md` | 範例與文件同步、測試配置、計時器相關測試、測試對照 | R10、R11、R19、§2 測試對照 |
| `rulebook_breaking.md` | 已知限制(L 編號)、破壞性變更紀錄 | §4 已知限制、§5 破壞性變更紀錄 |

## 0. 軸(輸入空間)

| 軸 | 成員 | 取得方式 |
|---|---|---|
| func 類別 | 表操作(`表名.方法`,方法為 methodsExec 所列,如 select/insert/save/del/delAll/mix)、kpFunExt、系統函數(`[sys:getFuncList]` 於 Exec 處理、`[sys:getTableTags]` 由 kpFunSys 提供、`[sys:polling]` 屬 w-serv-broadcast,身分關卡經其 verifyPolling 鉤子,見 R16、R17)、不存在之名稱、Object.prototype 繼承名 | `git grep -n "sys:" -- src`;`node_modules/w-serv-broadcast/src/WServBroadcastServer.mjs` |
| 關卡(依序) | 通訊層 verifyConn(w-conver-hapi/w-serv-hapi,非本套件)→ 協定鍵 `__sysToken__` → token 長度(R29)→ `__sysInputArgs__` → getUserIdByToken(限時,R26)→ 結果型別(R9)→(系統函數)須身分除非列於 sysFuncsPublic(R16)→ 函數清單(R6)→ find 白名單(R15)→ authorizeExec(僅表操作,限時)→ operOrm 或 kpFunExt 之函數;`[sys:polling]` 另走:verifyConn → 廣播之 verifyPolling(getUserIdByToken、sysFuncsPublic、clientId 歸屬,R17) | `src/WServWebdataServerExec.mjs` 之 execFun 與 buildFuncs;`src/genPollingGate.mjs` |
| 系統函數身分(R16、R17) | 系統函數{getFuncList、getTableTags、polling}×token 狀態{有效、空字串、無效〔反查得空〕、反查回非字串、反查 reject、反查同步拋錯、反查逾時、超過長度上限、未帶鍵〔僅輪詢,舊前端〕}×sysFuncsPublic{未給、null、空陣列、各子集、三者}×輪詢 clientId 歸屬{身分 A/B/匿名,含匿名改綁為有身分}×有身分之輪詢進入關卡{早於、晚於匿名綁定之建立}×匿名綁定之刷新{無、距上次放行未滿 10 秒、滿 10 秒}×{首次、其後、並發、離線、離線後重新進入、滿額、系統時間往回調、clearBroadcast、反查期間停止} | `test/unit-sysFuncs.test.mjs` 之 configs、tokenStates;`git grep -n "sysFuncsPublic\|verifyPolling" -- src` |
| 拒絕值型別 | 字串、物件、Error、null、undefined、不可序列化(見 D1)、`{reason:'cancelled'}` | R7 |
| 建構設定 | 每個 opt 鍵 × {未給、有給且有效、有給但無效(外層型別/元素/值)、存取器拋錯} × useDbOrm{未指定、false、true} × 同步是否啟用 × 去向{拋錯、取預設(`opt.debug` 時提示)} | `src/WServWebdataServer.mjs` 之 parseOpt、Exec 之 parseOpt、Sync 之 checkOpt |
| 通訊物件(R57) | 伺服端{未給、非物件、空物件(改建 evem)、無 emit、無 on、無 off、有效};前端{未給、非物件、空物件、無 emit、無 on、無 removeListener 與 off、無 execute、有效} × 函數之來源{自有、繼承而沒有自有可列舉鍵、首次讀取才產生自有鍵、讀取拋錯} | 兩建構子開頭之檢查;下層各自之檢查(`node_modules/w-serv-broadcast/src/*.mjs`、`node_modules/w-sync-webdata/src/*.mjs` 之 check 段) |
| 副作用(設定錯誤時皆須為無) | 傳入之事件物件被擴充或掛監聽、廣播計時器、時間戳檔寫入、呼叫使用端 genTag、使用端 kpOrm 被掛監聽 | R2 |
| 函數名路徑 | 可綁定與否(空、空段、守衛名)、保留前綴、表名命名空間、別名(不同名同路徑)、前綴(葉與父)、字面鍵、以 Object.prototype 名為父節點 | `src/funcPath.mjs` |
| 前端時序 | 綁定前／後收到同步廣播、綁定前使用端直接呼叫 updateTableTags、已綁定而缺表／缺 select、select 成功／失敗、失敗後再收到同一時間戳、使用端回呼拋錯 | `src/WServWebdataClient.mjs` |
| 前端之重取(R32、R33) | 觸發{syncFuncs、missed、輪詢成功、open、其他廣播} × 階段{首次、已綁定而無在途、取函數清單在途、取時間戳在途、待重取、已停止} × 請求{函數清單、時間戳、同步表之 select、使用端自行呼叫者} × 結果{成功、未得到回覆(傳輸失敗、取得 token 失敗或逾時、回覆缺 `state`、懸置)、伺服端已回覆而拒絕} × 通訊層之重試{0 次、3 次} × 函數{已綁定、使用端已替換或刪除、新增、與既有成員衝突、伺服端已無} × 表{已認得、不認得、時間戳有而函數清單無} × 其間之時間戳廣播{無、較回覆新、相同、較回覆舊} × 該表同一時間戳之前一次取資料{無、在途、已取得、伺服端拒絕、未得到回覆、使用端替換之 select 自行拒絕} × 觸發(首次連線、missed、syncFuncs)與該次取資料之先後{觸發前已送出、觸發後才送出、觸發時正在重取} × 連續未完成之輪數{0、1、2 以上、間隔達上限} | `src/WServWebdataClient.mjs` 之 load、reload、executeShell、endSelect、getGap;`test/unit-clientReload.test.mjs`、`test/unit-clientReloadPace.test.mjs`、`test/api-addTables.test.mjs` |
| 執行中加入資料表(R31) | 表{新表、已有表操作、已同步} × 加入{只表操作、只同步、兩者、重複、無新增} × 建構時之同步{有、無、kpOrm 為空物件} × 失敗點{輸入型別、元素、函數名、衝突、缺 select、缺實體、genTag、第 n 個監聽(註冊前、註冊後才拋錯)、停止、再次呼叫、輸入之自有鍵不可列舉或描述即拋錯、kpOrm 變為不可讀} | `src/WServWebdataServer.mjs` 之 addTables;`test/unit-addTables.test.mjs` |
| 生命週期(伺服端) | 建構成功(同步啟用／未啟用)、設定錯誤、執行期異常(Exec、Sync 之 genTag／kpOrm.on／註冊 changeTableTags／initTableTags)、停止(clearBroadcast、clearSync、重複 clearSync、釋放後 kpOrm 之變更、只 clearBroadcast 而未停通訊服務)、執行中加入資料表(R31) × 資源(廣播計時器、w-sync-webdata 之待推播與時間戳檔、kpOrm 監聽) | `src/WServWebdataServer.mjs` 之 try/catch、`src/WServWebdataServerSync.mjs` |
| 生命週期(前端) | 停止呼叫{只 clearBroadcast、只 clearSync、兩者任意順序、重複} × 時機{首次輪詢成功前、openOnce 內、取函數清單在途、getServerMethods 內、取時間戳在途(成功／失敗)、select 在途(成功／失敗)、本套件請求於通訊物件內之階段(等待其 getToken、HTTP 在途、失敗後退避、於其 error 監聽器內重入、回應已到而續行未執行)、先於本套件註冊之使用端監聽(openOnce/broadcast/getData 等)內、停止後之推播、停止後使用端呼叫 updateTableTags 或 $fapi、停止後於同一通訊物件重建} × 輸出{本套件掛於通訊物件之監聽、各回調函數、本套件之 error、w-sync-webdata 之事件(含無 error 監聽者時之 console.error)、w-serv-broadcast 之事件、w-conver-hapi 逐次 error 與重試訊息、停止後送出之本套件請求(含重試)、行程存活(停止至行程自然結束)、$fapi 之結算} | `src/WServWebdataClient.mjs` 之 isStopped、acSelf(R14);各下層之 clear 函數 |
| 通訊物件之種類與本套件請求之身分(前端) | execute 支援 opt.signal(w-conver-hapi ≥2.1.8)／不支援(w-conver-hapi ≤2.1.7、w-conver-ws、w-conver-socketio 之 execute 只收 3 參數,第 4 參數被忽略);本套件請求之身分(`this` 為 `genSelf` 所建之物件)／使用端替換 getServerMethods 所給物件之函數(同步 select 不再被視為本套件之請求,R14 ⑧) | 各通訊物件 `src/*Client.mjs` 之 execute 簽名;`src/WServWebdataClient.mjs` 之 `selfs` |
| find 輸入形狀(資料通道 select/delAll,R15) | 方法{select、delAll、其餘}×參數位置{`__sysInputArgs__` 之型別、args[0]=find、args[1..]多餘參數、授權函數所見之 input、operOrm 所收之 input}×形狀群{W 白名單內、N 非條件物件(null/陣列/字串/數字/布林/二進位)、O 頂層運算子鍵($where/$expr/$or…)、F 欄位層運算子($regex/$gt/$nin…)、V 值與鍵形狀及規模(`length`、Object.prototype 成員名、自有 `__proto__`、點號、超長字串、NUL、`$in` 邊界、重複混型)、P 協定與位置}×JSON 往返後可到達之型別(undefined/函數/Symbol 之鍵消失、Date→字串、NaN→null、二進位標記還原、自有 `__proto__` 鍵)×ORM 後端{lmdb、level、lowdb、mongodb、reladb、postgresql、mdb} | run02 審查之 87 案×5 後端實跑(`tmp/vin02/cases.mjs`、`tmp/vin02/out/`,暫存不入版控);下游實際用法:`git grep` w-web-perm/api/task 之資料通道設定(皆 `methodsExec:['select']`、授權函數不讀 input、客戶端只送無參數 `select()`) |
| 表名(R58) | {一般、含 `.` 或 `[]`、與 Object.prototype 成員同名(`constructor` 不能為表操作,R5)、`length`} × 站點{以表名取值、以表名為鍵之物件之走訪} | `src/pickTables.mjs`、`src/WServWebdataServerSync.mjs` 之 genTableTags |
| 不可讀之值(R20) | 值{已撤銷之 Proxy〔物件、函數、陣列〕、全陷阱拋錯之 Proxy、`Symbol.toStringTag` 取值拋錯之物件、`has` 陷阱拋錯之 Proxy〔物件、函數〕、可列舉鍵走訪拋錯之 Proxy〔ownKeys、getPrototypeOf、getOwnPropertyDescriptor〕}×站點{execute 之 func 與 input、getUserIdByToken 與 getToken 之回傳、輪詢關卡之輸入與 token、kpOrm、`$fapi` 之末參數、各設定鍵與元素、通訊物件}×去向{拒絕、拋固定訊息、最低權限之預設、不適用} | `test/tools/unreadable.mjs`;`git grep -nE "\b(isobj\|iseobj\|isarr\|isestr\|isbol\|cstr\|haskey\|chkReadable\|isCallbackFun)\(" -- src` |
| 函數之判定(R21) | 值{一般／箭頭／async／generator〔同步者自 wsemi 1.9.136 起視為不可用〕／class／bound／方法、帶偽標籤之真函數、函數之 Proxy〔可讀、has 陷阱拋錯〕、async generator 函數〔直接、bound、Proxy〕、已撤銷之函數 Proxy、全陷阱拋錯之函數 Proxy、非函數〔含偽造 Function 標籤之物件〕}×站點{前端 on／execute／removeListener／off、getToken、getServerMethods、recvData、四個回調、onTrace、`$fapi` 末參數、同步 select;伺服端 on／off、genTag、getUserIdByToken、operOrm、authorizeExec、kpFunExt 之值、onTrace、kpOrm 各表之 on 與 removeListener／off}×去向{接受、拋固定訊息、取預設、作資料參數、reject、`can not find table operation select`、不呼叫} | `git grep -n "isCallbackFun" -- src`;`test/unit-callbackFun.test.mjs` |
| 其他 | 並發、前端參數個數、input 參照、error 事件 | — |

## 1. 規則

本節各條已分冊,所在之檔見〈分冊索引〉.

## 3. 設計要求(非問題、非限制)

- D1 通訊內容須為可序列化之格式(JSON 可表達之值,以及 Uint8Array;經 w-conver-hapi 以 wsemi obj2u8arr 傳輸),含各關卡之回傳值與拒絕值、前端傳入之參數.不支援之格式(例如循環參照、BigInt)本就不在設計範圍內,傳了前端必然失敗——w-conver-hapi 回應 `'output can not be serialized'`,前端依其重試設定重送後仍失敗(實測重試 3 次、該次各關卡被執行 4 次),屬預期結果,不列為問題或限制(業主 2026-10-13 定性).

- D2 資料通道之 JSON 不攜帶 `undefined`(同 D1 屬序列化性質,業主 2026-10-17 裁示 Q1):`undefined`、函數、Symbol 之物件鍵於序列化時消失,陣列內之 `undefined` 成為 `null`.故客戶端 `select({ ownerId: v })` 於 `v === undefined` 時伺服端只見 `{}`(select 之上界本即全表;`delAll({ ownerId: v })` 同理即全刪,客戶端作者勿傳 `undefined` 之條件值,README 與 JSDoc 載明);顯式 `select(undefined)` 成為 `[null]`,find 為 null 依 R15 S1 以 `invalid find[notObject]` 拒絕(通道無從區分顯式 undefined 與 null).**不在客戶端剔除尾端 `undefined` 參數**:`delAll(undefined)` 會變成 `delAll()`(全刪),而現況 `delAll(null)` 被 w-serv-orm 擋下(`invalid find of delAll, need an object`),剔除反使其由擋下變全刪.白名單對此無從防.
- D3 表操作函數只收前端第 1 個參數,其後之參數(order、sort、limit 等)丟棄,不交給授權函數與 operOrm,亦不可達 ORM(業主 2026-10-17 裁示 Q7,維持丟棄而非拒絕;`test/unit-authorizeExec.test.mjs`「授權函數與operOrm皆只收到前端第1個參數」鎖定,R15 S8).

- D4 輪詢帶 token 並反查(2026-10-24,R17):前端每輪輪詢多一次 `getToken`,伺服端每輪多一次 `getUserIdByToken`(驗證成本約為通訊層 verifyConn 之兩倍);本套件不快取(撤銷延遲之取捨由使用方決定,可於其 `getUserIdByToken` 內快取);前端身分改變而 clientId 未變者(換成他人身分,或有身分變無身分),輪詢被拒絕至舊綁定解除:通常約 10～12 秒;其間另有其他前端進出時約 13 秒;反查很慢而前端曾短暫離線者可能更久(實測約 20 秒).重建前端(新 clientId)則無此延遲;無身分變有身分者下一輪即放行(R17 ③).屬設計結果,不列問題.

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
