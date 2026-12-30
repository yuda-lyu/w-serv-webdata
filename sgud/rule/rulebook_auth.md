# 規則帳本:授權、函數開放面與身分關卡

本檔為 `rulebook.md` 之分冊(2026-12-26 起,只搬移),總說明與〈分冊索引〉見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依〈分冊索引〉找到所在之檔.

### R1 表操作預設拒絕授權

- 規則:buildFuncs 所建之每個表操作函數,呼叫 operOrm 前必 `await authorizeExec({ userId, tableName, methodName, input })`,僅回傳值 `=== true` 放行;否則 `return Promise.reject('permission denied')`(必為字串).`select`、`delAll` 之 input 於授權之前先經 R15 之 find 白名單(授權函數與 operOrm 收到者為檢核後之凍結複本).
- 單一擁有者:`src/WServWebdataServerExec.mjs` buildFuncs.
- 盤點:`git grep -n "operOrm(" -- src` → 只應有 buildFuncs 內一處呼叫,且其前為授權判斷.
- 站點:buildFuncs 之 operOrm 呼叫(已套).
- 測試:`test/unit-authorizeExec.test.mjs`〈授權流程〉全部;`test/api-authorizeExec.test.mjs` 前 5 條.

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

### R15 資料通道對 select/delAll 之 find 做形狀與運算子白名單,授權所見即交給 ORM 者

- 規則:資料通道是 input 來自不可信客戶端之唯一處(procOrm 同時服務伺服端程式,不宜放客戶端白名單),故 buildFuncs 對 `methodsFind = ['select', 'delAll']` 之表操作,於 `authorizeExec` **之前**以 `src/checkFind.mjs` 之 `checkFind` 檢核 find(`__sysInputArgs__[0]`);通過者以全新複本取代之,授權函數與 operOrm 收到同一份.白名單為固定集合,不開 opt(需要更豐富查詢者走 kpFunExt,自行呼叫 procOrm 並把關).規格句(測試註解以 `R15 S<n>` 標註):
  - **S1** find 僅可為未給(`undefined`)或一般物件(原型為 `Object.prototype` 或 `null`,無 Symbol 鍵、無不可列舉之自有屬性);`null`、陣列、字串、數字、布林、二進位、Date、RegExp、Map、Set、函數、Symbol、BigInt、類別實例一律拒絕(理由:非條件物件在 lmdb/level/lowdb/reladb 被當成無條件而回全表,違反 dspec〈一之一〉).
  - **S2** 鍵須為識別字(`/^[\p{L}_][\p{L}\p{M}\p{N}_]*$/u`),長度 ≤128,故 `$` 開頭(`$where`、`$expr`、`$function`、`$or`、`$custom`…)、點號、空白、符號、數字開頭皆拒;**不得為 `Object.prototype` 之成員名**(`k in Object.prototype`:含 `__proto__`、`constructor`、`toString`、`hasOwnProperty`…,與 reladb `cvFind.mjs` 同法)、不得為 `prototype`、**暫行不得為 `length`**(w-serv-orm 之 `castIdFind` 以 lodash `each` 迭代使用端物件,具整數 `length` 者被當陣列樣物件而條件整個消失:select 回全表、delAll 全刪、寫入列遺失且主鍵被改;該缺陷另案修正中,**本暫行規則保留至另行裁示**,移除須同時升 w-serv-orm 相依下限,屬下游 w-web-* 之事);鍵數 ≤64.
  - **S3** 值須為純量(字串 ≤1024 字元且不含 NUL、**有限**數字、布林;**不含 null**)或「恰含單鍵 `$in` 之物件,其值為純量之密集陣列(無額外屬性、無稀疏洞),且**整個 find 之 `$in` 元素總數 ≤1000**(跨鍵合計,不逐鍵計;超過以 `tooManyIn` 拒絕,2026-10-17 run04 由逐鍵計改為合計)」;`$in` 不限欄位(通道不知主鍵名);巢狀物件/陣列之等值、`$in` 以外之運算子、`$in` 與他鍵並存、非純量元素一律拒;空 `{}` 與空 `$in:[]` 通過(空 `$in` 不占額度,等值之純量值亦不計).元素總數上限 1000 依實測:mingo 系 `$in` 成本 ∝ 列數×元素數(8000 列×10000 元素 4.85 s;×1000 元素 216 ms),且逐鍵計時 64 鍵並存可達 64,000 元素(外審 opus 實測 2000 列各條件皆命中:1 鍵×1000 元素 54 ms,64 鍵×1000 元素 2896 ms,約 54 倍),故以合計封頂.
  - **S4** 不合者以**字串** `invalid find[<原因碼>]` 拒絕(`Promise.reject`,原因碼:notObject、badKey、badOperator、badValue、badIn、tooManyKeys、tooManyIn;不回顯客戶端值),不呼叫授權函數與 operOrm;**先驗後授權**(授權函數只見白名單形狀,未授權者僅多得到不含資料之 `invalid find[…]`).被拒形狀不發 error 事件、不輸出 log(同 L5;`unit-checkFind` 以 `inst.on('error')` 計數與攔截 console 驗證);日後若加結構化 log,不得含客戶端值.`checkFind` 不拋出:檢視客戶端所送之值時拋錯(getter 拋錯、已撤銷之 Proxy、反射陷阱拋錯,皆非 JSON 可達,供 kpFunExt 作者於行程內傳入任意值之契約)一律以 `notObject` 拒絕.`checkFind` 自己之 `opt` 不在此列(2026-12-28):`opt` 為 `null` 視為未給,`requireKey` 讀取拋錯者取預設(不要求),皆不影響對 find 之判定(`needKey`,find 沒有條件時才讀取).
  - **S5** 通過者交授權函數與 operOrm 之 input 為**全新且凍結**之複本(同一份;頂層值與 `$in` 之元素各只讀一次,故 getter/Proxy 無從在檢核與使用之間換值);授權所見即交給 ORM 者(**ORM 邊界以內**:operOrm 收到同一份;其下 w-serv-orm 之 procOrm 對字串型主鍵之 `id` 條件把有限數字(含 `$in` 元素)轉為字串(`getMapOrm.mjs` 之 `castIdValue`,R-ID-02,文件 `WServOrm.mjs:20`)才交後端,授權函數收到的仍是數字,故依 `id` 判斷之授權函數須以 `String()` 正規化後比較——為 w-serv-orm 既有且有意之正規化,不在本套件處理,README 與 JSDoc 載明).複本為凍結物件:就地修改不生效(嚴格模式下拋 TypeError,非嚴格模式靜默忽略),operOrm 與 w-serv-orm 之 `addFunCheck`、`addFunPreProcessing` 收到之亦為此複本,需補條件須建新物件.
  - **S6** 適用於 methodsExec 中之 `select`、`delAll`,**delAll 與 select 同規則**(未給與 `{}` 放行;`checkFind` 之 `requireKey` 選項保留但**預設關**,供「delAll 須至少 1 個條件」之政策取捨——Q11 已由使用者 2026-10-17 裁示不採: delAll 與後端一致,不給條件即全刪,不另加通道專屬限制,見〈delAll 通道語意〉);其餘方法暫不檢(insert/save/del/mix 之形狀檢核與「未給 methodsExec 之預設改 `['select']`」為破壞性,另立排程第 59 項).
  - **S7** `__sysInputArgs__` 須為陣列(對所有函數,含 kpFunExt 與系統函數),否則 `{state:'error', msg:'invalid input'}`,不呼叫 getUserIdByToken 與任何下游(原字串被展開成逐字參數,物件/數字/null 以內部錯誤文字回應).元素數(參數個數)至多 1000(`MAX_ARGS`,同 `$in` 元素總數之上限),超過者回 `invalid input: must be an array with at most 1000 elements`(2026-12-30),同樣先於 getUserIdByToken 與任何下游,不發事件(遠端可任意觸發).
    - 理由:各參數展開於呼叫堆疊,個數接近堆疊上限時,其後之檢查於堆疊用盡時得到錯誤之判定(實測:合法之 find 被 `checkFind` 之 catch 判為 `notObject`),且交界隨執行環境與編譯狀態移動,不能以個別 catch 分辨.故於展開之前以固定個數拒絕,不在各檢查函數內補救.
  - **S8** 第 1 參數之後之參數不交給授權函數與 operOrm(D3,維持丟棄,不拒絕).
- 理由:run02 審查以真 HTTP 經本套件、真 w-serv-orm、五個真後端實送 87 案(435 格),最小白名單外 63 案通道拒收 0.MongoDB 後端會執行客戶端字串 `$where`/`$function`(delAll `{$where:'true'}` 刪 3/3 列);mingo 系 `$regex`/`$expr` 被接受;`$in` 與深度巢狀為同步阻塞成本;`length` 使條件消失.授權函數若依 input 判斷,則「授權所見」須等於「ORM 所收」才有意義,故以凍結複本取代.白名單**不統一各後端語意**(陣列欄位包含、數字字串、大小寫由各後端決定,dspec 一),授權函數若以嚴格字串比對 input 須知此差異.
- 單一擁有者:`src/checkFind.mjs`(純函數,回傳 `{ok, find|reason}`,常數 `MAX_KEYS`、`MAX_KEY_LEN`、`MAX_STR`、`MAX_IN`、`REG_KEY`、`KEYS_DENY` 隨檔匯出;可由 `w-serv-webdata/src/checkFind.mjs` 引用,供 kpFunExt 作者重用,Q12);`src/WServWebdataServerExec.mjs` 之 `methodsFind`、buildFuncs 函數首段(S4–S6)、execFun 於 `input = input.__sysInputArgs__` 之後(S7).
- 盤點:`git grep -n "checkFind\|methodsFind" -- src`(Exec 內:import 1、`methodsFind` 宣告 1、buildFuncs 內 `includes` 與呼叫各 1);`git grep -n "operOrm(" -- src`(仍只 1 處,其前依序為 find 類方法之 checkFind 與 authorizeExec);`git grep -n -e "Array.isArray(input)" -e "MAX_ARGS" -- src/WServWebdataServerExec.mjs`(S7,型別 1 處、個數之宣告 1 與使用 2);`git grep -n "invalid find\[" -- src`(S4 組字,1 處);`git grep -n "\.\.\.input" -- src/WServWebdataServerExec.mjs`(展開處只在 S7 之後).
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
  - ⑥前端:`WServWebdataClient` 把 `getToken`(經 `genPollToken` 包裝,R59)交給 w-serv-broadcast 前端(`new WServBroadcastClient(inst, { getToken, tokenTimeoutMs })`),輪詢每輪呼叫並放於 `__sysToken__`;不加停止閘門(輪詢之生命週期依 w-serv-broadcast,R14 ⑥:只 clearSync 時輪詢續行而仍帶 token).
  - ⑦伺服端 `clearBroadcast` 為包裝:先 `gate.stop()`(解除綁定、結束在途之反查與其時限計時器),再呼叫廣播之 clearBroadcast;建構之執行期異常之 catch 亦經之.本套件**不於事件物件掛 `clientEnter`、`clientLeave` 監聽**.
- 單一擁有者:`src/genPollingGate.mjs`(鉤子、綁定、解除、停止);`src/WServWebdataServer.mjs`(接線、`hasClient` 之交付、clearBroadcast 包裝);Exec(略過,`isSysPollingActive` 內部選項);Client(getToken 交付).
- 盤點:`git grep -n "verifyPolling\|genPollingGate\|isSysPollingActive\|hasClient" -- src`;`git grep -n "on('client" -- src`(應為 0);`git grep -n "sys:polling" -- src`;`git grep -n "new WServBroadcast" -- src`(Server 傳 verifyPolling、Client 傳 getToken,各 1 處).
- 站點:鉤子注入(已套);Exec 略過(已套);前端 getToken 交付(已套);clearBroadcast 包裝(已套).
- 測試:`test/unit-sysFuncs.test.mjs`〈R17 輪詢之身分關卡〉7 條(矩陣:10 token 狀態〔含無鍵〕×10 設定)、〈R17 輪詢之clientId歸屬〉;`test/unit-pollingBind.test.mjs`(綁定之建立與解除〔廣播為真正者,假時鐘〕、匿名改綁、關卡單元〔注入 hasClient、系統時間往回調、有身分者之反查較慢而匿名綁定先於或晚於其進入、匿名者先進入而後綁定、刷新距上次放行 9999 與 10000 毫秒〕、匿名輪詢密於反查耗時、滿額);`test/unit-WServWebdataServer.test.mjs`〈釋放〉;`test/unit-WServWebdataClient.test.mjs`〈輪詢帶token〉1 條;`test/api-sysFuncs.test.mjs`.變異驗證見〈測試對照〉.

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
| token 紀錄簿(遮罩用,`genTokenBook`) | 近期 128 個＋進行中請求之 token;每個至多 16384 個 UTF-16 碼元(`length`),過長者於反查之前拒絕(`parseToken`).伺服端只收反查得非空身分者(R18 ⑤):未通過者不留下任何狀態,亦不使共用之遮罩器重建 |
| 在線判定之次數(逐一查詢滿 10 秒之綁定) | 兩次判定至少相隔 1 秒(R17 ④) |
| error 事件 | 函數不存在、token 過長、參數過多等遠端可任意觸發且無診斷價值者不發事件;滿額由下層彙總 |
| 在線清單與廣播佇列 | 下層(`maxClients`) |

- 理由(token 長度):每次請求皆以該 token 建遮罩並可能記入紀錄簿,其成本隨長度而增;上限與下層對輪詢 token 字串之上限同值.
- 單一擁有者:`src/parseToken.mjs`(上限 `TOKEN_LEN_MAX`)、`src/genPollingGate.mjs`、`src/genTokenBook.mjs`.
- 盤點:`git grep -n "parseToken(" -- src`(呼叫 2 處:Exec、genPollingGate);`git grep -nE "book\.(hold|note)\(" -- src/WServWebdataServerExec.mjs src/genPollingGate.mjs`(2 處,其前皆為 `parseUserId` 後之 `userId !== ''`);`git grep -n "new Map()\|new Set()" -- src`(genPollingGate 2、genTokenBook 1 對上表;Exec 之 `ownMsgs`、`namesExt` 與 funcPath 為建構期固定大小者;Sync 之 `synced` 只由使用端之 addTables 增加;前端之 `namesBound`、`namesConflict` 以伺服端之函數清單為界,`stopsToken` 隨請求結束移除,`tagsSeen` 隨該次重取結束捨棄).
- 測試:`test/unit-checkFun.test.mjs`〈token之長度上限(16384)〉、`test/unit-pollingBind.test.mjs`〈關卡單元〉〈同時在線數上限〉、`test/unit-diagmask.test.mjs`〈只有反查得非空身分之token列入共用之遮罩清單〉.

### R30 可呼叫之函數對照權限表

- 規則:伺服端實際可被遠端呼叫之函數全集,須與權限表相符;新增一類函數而未列入表者轉紅.表之內容:表操作由 `authorizeExec` 決定(預設拒絕),`kpFunExt` 交函數自行把關,系統函數依 `sysFuncsPublic`.
- 單一擁有者:權限表在 `test/unit-permTable.test.mjs`;函數全集取自伺服端實體而非手列.
- 測試:`test/unit-permTable.test.mjs`(16 條).

### R58 表名以自有鍵讀取,不解析為路徑(2026-12-28)

- 規則:以使用端所給之名稱(表名、函數名、欄名)作鍵取值時,只讀自有鍵(`Object.prototype.hasOwnProperty.call`),不用 lodash 之 `get`、`set`、`has`、`pick`、`omit`(含 `.` 或 `[]` 者可解析為路徑,繼承之值亦會取得);以此類名稱為鍵之物件以名稱清單走訪,不用 lodash 之 `each`(名稱為 `length` 而值為非負整數者會被當成陣列,值為 0 時整個走訪略過).
- 理由:時間戳簿以表名為鍵.表名須能為任意非空字串(只受 R5 對函數名路徑之限制),取得與否須只由該鍵決定.
- 單一擁有者:`src/pickTables.mjs`(時間戳簿之取值);`src/funcPath.mjs`(函數名之路徑,R5).
- 盤點:`git grep -nE "lodash-es/(get|set|has|hasIn|pick|omit|unset|update|result|invoke|at|toPath)\.js" -- src`(4 處:Client、Exec、Sync 之 `get`,`funcPath` 之 `toPath`);`git grep -nE "\bget\(" -- src` 之可執行行,第 2 個引數皆為固定之鍵名,其餘為 `Map` 之 `get`.
- 站點:`pickTables`(已套;伺服端之初始時間戳與變更推播共用);Sync 之 `genTableTags` 檢查(已套,以表名走訪);Exec 之函數查找(已套,R6);`checkFind` 之欄名(已套,以 `Object.keys` 走訪);Sync 之 `kpOrm[表名]`(刻意不套自有鍵之限制:`kpOrm` 可為由原型或存取器提供實體之物件;同為直接取鍵而不解析路徑,取得後另驗其 `on` 為函數,故與 Object.prototype 成員同名而未給實體者照樣拒絕);前端以函數名綁定與取值(刻意不套:函數名本以路徑定位,只沿自有屬性,R5);Exec 合併函數清單之 `each`(刻意不套:其鍵為 `<表>.<方法>` 與 `[sys:…]`,不會為 `length`).
- 表名含 `.`、`[]` 而與函數名之分段相衝者,建構時即拋固定訊息(R5):同時給 `a` 與 `a.select`,或同時給 `a.b` 與 `a[b]` 者 `… conflicts with …`;任一段為 `constructor` 等者 `… can not be bound by the client`;`kpFunExt` 之頂層名為表名之第一段者 `… conflicts with the table operations of table[…]`.未開啟資料通道者表名不成為函數名,不受此限.
- 測試:`test/unit-tableNames.test.mjs`.

### 服務端之檢測原則 D1～D6 之現況(主控 dspec〈服務端之檢測原則〉;2026-12-24)

| 規則 | 現況 | 依據 |
|---|---|---|
| D1 只有 `true` 才放行、非同步檢查有時限 | 滿足 | R1、R17 ②(`verifyPolling` 回 `true` 才放行)、R26 |
| D2 自訂路由須宣告誰能使用 | 不適用(本套件不收自訂路由);`kpFunExt` 為函數表,其存取宣告之格式另案,現況由函數自行把關並於文件載明 | R28 |
| D3 驗證前不讀本體 | 不適用(本體之讀取與大小屬傳輸層) | R28 |
| D4 未給驗證函數時放行但提示;給了非函數即拒 | 滿足 | R27、R2 |
| D5 單一錯誤出口、不帶例外文字與請求內容 | 滿足,但有一例外:`kpFunExt` 之函數所拋 Error 為遠端要求執行之程式之結果,照舊回給前端(經遮罩)並另發事件 | R7 |
| D6 以實際可呼叫者對照權限表 | 滿足 | R30 |

## 〔delAll 通道語意(使用者裁示)〕

- 使用者 2026-10-17:經資料通道呼叫之 `delAll` **與後端語意一致**(不給條件即全刪),**不另加通道專屬限制**(原第 57 項 Q11「delAll 須至少 1 個條件」不採),避免用法歧異造成開發者誤解.
- `checkFind` 之 `requireKey` 選項通道不使用;是否移除(避免他人誤用成另一種語意)併排程第 59 項.
- **JSDoc 須載明 delAll 使用須知**:不給條件即刪除全部、傳非條件物件會 reject、白名單外形狀會 reject、須審慎使用非必要不用(併第 59 項;全文見 `主控跨套件規格〈w-orm系列條件語法支援盤點〉`〈一之三〉).
- **狀態:已套**(2026-10-19,第 33 項批 3;方案 `主控任務 20261017093849 之〈run01-審計與方案〉` §6.2、§6.3,D13):
  - 位置: `src/WServWebdataServer.mjs` 類別 JSDoc 第 10 點(select 之 find 規則句與 delAll 使用須知句)、`@param opt.methodsExec`(列出 `delAll` 處)、`src/checkFind.mjs` JSDoc 之 `opt.requireKey` 說明;`README.md`「Data channel: find whitelist」之 delAll 條.
  - 內容: ①經資料通道呼叫之 delAll 與後端語意一致,不另加通道專屬限制,以免用法歧異;②不給條件即刪除全部數據(措辭須分清傳輸形狀,外審 sol F3: 前端省略參數或傳 `{}`,即伺服端收到之 find 為 `undefined` 或 `{}`;前端顯式傳入 `undefined` 經 JSON 成為 `null`,以 `invalid find[notObject]` 拒絕,既有句子保留);③delAll 為破壞性操作,須審慎使用、非必要不用,建議於 `authorizeExec` 限制可呼叫者;④條件須符合 w-orm 系列白名單,傳非條件物件或白名單外運算子由 ORM 整批 reject;⑤前端通道另以 `checkFind` 限縮為等值純量與單鍵 `$in`,未通過者以 `invalid find[原因碼]` 拒絕(通道最小集契約不變,D13 不重構);⑥select 之 find 規則同(§6.3).
  - 盤點指令: Grep `src/*.mjs`、`README.md` 搜 `審慎使用`(應命中 `src/WServWebdataServer.mjs` 2 行(第 10 點、methodsExec 之 `@param`)、`src/checkFind.mjs` 1 行(requireKey)、`README.md` 1 行);Grep `src/` 搜 `delAll請於authorizeExec限制`(舊句,應為 0 處).
  - 未變: 程式行為、`checkFind` 白名單與原因碼、reason code、測試斷言字串(無測試斷言 JSDoc 文字).`requireKey` 選項保留(通道不使用),其 JSDoc 補註通道不使用,避免誤以為通道有另一種 delAll 語意.
