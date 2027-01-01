# 規則帳本:函數開放面與關卡之通則

本檔為 `rulebook.md` 之分冊(2026-12-26 起,只搬移),總說明與〈分冊索引〉見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依〈分冊索引〉找到所在之檔.

本檔於 2026-12-30 續拆為 `rulebook_auth.md`(本檔)、`rulebook_table.md`、`rulebook_sysfunc.md`(只搬移,標題與內容不變);各條所在之檔見 `rulebook.md` 之索引,或以條號 Grep 本資料夾.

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
- 站點:Exec 函數查找(已套);Exec `haskey(input, '__sysToken__')`、`haskey(input, '__sysInputArgs__')`(刻意不套:判斷協定鍵是否存在);`genPollingGate` 之 `haskey(input, '__sysToken__')`(刻意不套:同上).事件物件之判定另見 R57(函數可為繼承而來,故含繼承屬性為刻意).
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
- 站點:getUserIdByToken 之 catch(已套);authorizeExec、operOrm 之 catch(buildFuncs,已套);函數呼叫之 pm2resolve(已套);內層 catch(只由參數展開失敗等呼叫層拋錯觸發,回 `can not execute function` 並發事件);表操作與系統函數之結果為未標記階段之 Error 者(系統函數執行時拋錯等,於 pm2resolve 內拋錯而成為結果,不進內層 catch;以 kpFunExt 之函數名快照 `namesExt` 分辨),處置同內層 catch(已套);kpFunExt 之函數遇此情形無從與其自身之 Error 分辨,依③處置(刻意不套);外層 catch(協定鍵取值拋錯等,同上).
- 測試:`test/unit-checkFun.test.mjs`(各函數 × Error／非 Error／逾時之回應與事件);〈授權流程〉reject 各型別;〈getUserIdByToken之拒絕〉全部;api tabKey、tabErr、getUserIdByToken.

### R9 getUserIdByToken 之取值

- 規則:結果(原生 Promise 與其他 thenable 一致,經 `callCheck` 取得)以 `src/parseUserId.mjs` 判定:字串原樣(空字串為無身分);`undefined`、`null` 視為空字串;**其他值(數字、布林、物件、陣列、函數、包裝字串等)拒絕該次呼叫**(2026-12-24 起;原一律視為空字串而繼續執行,身分反查寫錯者會靜默變成匿名).拒絕時前端得 `permission denied`(輪詢為固定訊息),事件為 `{ msg:'invalid userId: must be a string', func }`,不帶該值.
- 單一擁有者:`src/parseUserId.mjs`(Exec 與 genPollingGate 共用).
- 盤點:`git grep -n "parseUserId(" -- src`(呼叫 2 處).
- 測試:`test/unit-checkFun.test.mjs`〈反查結果之型別〉;「回傳非原生Promise之thenable時以其結果為userId」.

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

### R30 可呼叫之函數對照權限表

- 規則:伺服端實際可被遠端呼叫之函數全集,須與權限表相符;新增一類函數而未列入表者轉紅.表之內容:表操作由 `authorizeExec` 決定(預設拒絕),`kpFunExt` 交函數自行把關,系統函數依 `sysFuncsPublic`.
- 單一擁有者:權限表在 `test/unit-permTable.test.mjs`;函數全集取自伺服端實體而非手列.
- 測試:`test/unit-permTable.test.mjs`(16 條).

### 服務端之檢測原則 D1～D6 之現況(主控 dspec〈服務端之檢測原則〉;2026-12-24)

| 規則 | 現況 | 依據 |
|---|---|---|
| D1 只有 `true` 才放行、非同步檢查有時限 | 滿足 | R1、R17 ②(`verifyPolling` 回 `true` 才放行)、R26 |
| D2 自訂路由須宣告誰能使用 | 不適用(本套件不收自訂路由);`kpFunExt` 為函數表,其存取宣告之格式另案,現況由函數自行把關並於文件載明 | R28 |
| D3 驗證前不讀本體 | 不適用(本體之讀取與大小屬傳輸層) | R28 |
| D4 未給驗證函數時放行但提示;給了非函數即拒 | 滿足 | R27、R2 |
| D5 單一錯誤出口、不帶例外文字與請求內容 | 滿足,但有一例外:`kpFunExt` 之函數所拋 Error 為遠端要求執行之程式之結果,照舊回給前端(經遮罩)並另發事件 | R7 |
| D6 以實際可呼叫者對照權限表 | 滿足 | R30 |
