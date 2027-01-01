# 規則帳本:表操作之授權、find 白名單與表名

本檔由 `rulebook_auth.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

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

### R58 表名以自有鍵讀取,不解析為路徑(2026-12-28)

- 規則:以使用端所給之名稱(表名、函數名、欄名)作鍵取值時,只讀自有鍵(`Object.prototype.hasOwnProperty.call`),不用 lodash 之 `get`、`set`、`has`、`pick`、`omit`(含 `.` 或 `[]` 者可解析為路徑,繼承之值亦會取得);以此類名稱為鍵之物件以名稱清單走訪,不用 lodash 之 `each`(名稱為 `length` 而值為非負整數者會被當成陣列,值為 0 時整個走訪略過).
- 理由:時間戳簿以表名為鍵.表名須能為任意非空字串(只受 R5 對函數名路徑之限制),取得與否須只由該鍵決定.
- 單一擁有者:`src/pickTables.mjs`(時間戳簿之取值);`src/funcPath.mjs`(函數名之路徑,R5).
- 盤點:`git grep -nE "lodash-es/(get|set|has|hasIn|pick|omit|unset|update|result|invoke|at|toPath)\.js" -- src`(4 處:Client、Exec、Sync 之 `get`,`funcPath` 之 `toPath`);`git grep -nE "\bget\(" -- src` 之可執行行,第 2 個引數皆為固定之鍵名,其餘為 `Map` 之 `get`.
- 站點:`pickTables`(已套;伺服端之初始時間戳與變更推播共用);Sync 之 `genTableTags` 檢查(已套,以表名走訪);Exec 之函數查找(已套,R6);`checkFind` 之欄名(已套,以 `Object.keys` 走訪);Sync 之 `kpOrm[表名]`(刻意不套自有鍵之限制:`kpOrm` 可為由原型或存取器提供實體之物件;同為直接取鍵而不解析路徑,取得後另驗其 `on` 為函數,故與 Object.prototype 成員同名而未給實體者照樣拒絕);前端以函數名綁定與取值(刻意不套:函數名本以路徑定位,只沿自有屬性,R5);Exec 合併函數清單之 `each`(刻意不套:其鍵為 `<表>.<方法>` 與 `[sys:…]`,不會為 `length`).
- 表名含 `.`、`[]` 而與函數名之分段相衝者,建構時即拋固定訊息(R5):同時給 `a` 與 `a.select`,或同時給 `a.b` 與 `a[b]` 者 `… conflicts with …`;任一段為 `constructor` 等者 `… can not be bound by the client`;`kpFunExt` 之頂層名為表名之第一段者 `… conflicts with the table operations of table[…]`.未開啟資料通道者表名不成為函數名,不受此限.
- 測試:`test/unit-tableNames.test.mjs`.

## 〔delAll 通道語意(使用者裁示)〕

- 使用者 2026-10-17:經資料通道呼叫之 `delAll` **與後端語意一致**(不給條件即全刪),**不另加通道專屬限制**(原第 57 項 Q11「delAll 須至少 1 個條件」不採),避免用法歧異造成開發者誤解.
- `checkFind` 之 `requireKey` 選項通道不使用;是否移除(避免他人誤用成另一種語意)併排程第 59 項.
- **JSDoc 須載明 delAll 使用須知**:不給條件即刪除全部、傳非條件物件會 reject、白名單外形狀會 reject、須審慎使用非必要不用(併第 59 項;全文見 `主控跨套件規格〈w-orm系列條件語法支援盤點〉`〈一之三〉).
- **狀態:已套**(2026-10-19,第 33 項批 3;方案 `主控任務 20261017093849 之〈run01-審計與方案〉` §6.2、§6.3,D13):
  - 位置: `src/WServWebdataServer.mjs` 類別 JSDoc 第 10 點(select 之 find 規則句與 delAll 使用須知句)、`@param opt.methodsExec`(列出 `delAll` 處)、`src/checkFind.mjs` JSDoc 之 `opt.requireKey` 說明;`README.md`「Data channel: find whitelist」之 delAll 條.
  - 內容: ①經資料通道呼叫之 delAll 與後端語意一致,不另加通道專屬限制,以免用法歧異;②不給條件即刪除全部數據(措辭須分清傳輸形狀,外審 sol F3: 前端省略參數或傳 `{}`,即伺服端收到之 find 為 `undefined` 或 `{}`;前端顯式傳入 `undefined` 經 JSON 成為 `null`,以 `invalid find[notObject]` 拒絕,既有句子保留);③delAll 為破壞性操作,須審慎使用、非必要不用,建議於 `authorizeExec` 限制可呼叫者;④條件須符合 w-orm 系列白名單,傳非條件物件或白名單外運算子由 ORM 整批 reject;⑤前端通道另以 `checkFind` 限縮為等值純量與單鍵 `$in`,未通過者以 `invalid find[原因碼]` 拒絕(通道最小集契約不變,D13 不重構);⑥select 之 find 規則同(§6.3).
  - 盤點指令: Grep `src/*.mjs`、`README.md` 搜 `審慎使用`(應命中 `src/WServWebdataServer.mjs` 2 行(第 10 點、methodsExec 之 `@param`)、`src/checkFind.mjs` 1 行(requireKey)、`README.md` 1 行);Grep `src/` 搜 `delAll請於authorizeExec限制`(舊句,應為 0 處).
  - 未變: 程式行為、`checkFind` 白名單與原因碼、reason code、測試斷言字串(無測試斷言 JSDoc 文字).`requireKey` 選項保留(通道不使用),其 JSDoc 補註通道不使用,避免誤以為通道有另一種 delAll 語意.
