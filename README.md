# w-serv-webdata
An operator for data control and synchronization between nodejs and browser.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-serv-webdata.svg?style=flat)](https://npmjs.org/package/w-serv-webdata) 
[![license](https://img.shields.io/npm/l/w-serv-webdata.svg?style=flat)](https://npmjs.org/package/w-serv-webdata) 
[![npm download](https://img.shields.io/npm/dt/w-serv-webdata.svg)](https://npmjs.org/package/w-serv-webdata) 
[![npm download](https://img.shields.io/npm/dm/w-serv-webdata.svg)](https://npmjs.org/package/w-serv-webdata)
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-serv-webdata.svg)](https://www.jsdelivr.com/package/npm/w-serv-webdata)

## 定位
供前端呼叫後端函數、操作資料表並同步表資料之資料通道套件

## 何時用 / 不適用
- 適用:
  - 已有通訊物件(例如 `w-conver-hapi`),要讓前端像呼叫函數一樣呼叫後端函數(`kpFunExt`)
  - 要讓前端經 `authorizeExec` 授權操作資料表(`useDbOrm`、`kpOrm`);經 `kpOrm` 之ORM實例寫入 `tableNamesSync` 所列之表時,前端自動收到最新資料(前端須有該表之 `select` 權限)
- 不適用:
  - 要連同Hapi伺服器一次建好:用 `w-serv-hapi`
  - 只需伺服端向前端廣播:用 `w-serv-broadcast`
  - 只需資料表之更新同步、傳輸與取資料自行接線:用 `w-sync-webdata`
  - 伺服端資料表寫入之稽核欄位、輸入檢查與多人編輯控制:用 `w-serv-orm`
  - 由前端下任意查詢條件:`select`、`delAll` 之條件僅限固定白名單,較豐富之查詢改以 `kpFunExt` 實作並自行把關
  - 由套件代為驗證token:本套件只呼叫使用端注入之驗證函數(見〈Identity verification〉)

## API 一覽
<!-- wpt:api:start files=WServWebdataServer.mjs,WServWebdataClient.mjs,checkFind.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WServWebdataServer | instWConverServer, [opt], [opt.debug], [opt.useDbOrm], [opt.kpOrm], [opt.operOrm], [opt.tableNamesExec], [opt.tableNamesSync], [opt.methodsExec], [opt.authorizeExec], [opt.getUserIdByToken], [opt.checkTimeoutMs], [opt.maxClients], [opt.sysFuncsPublic], [opt.kpFunExt], [opt.fpTableTags], [opt.genTag], [opt.logDetail], [opt.funLog], [opt.onTrace] | 伺服器端之資料控制與同步器 |
| WServWebdataClient | instWConverClient, [opt], [opt.debug], [opt.getToken], [opt.tokenTimeoutMs], opt.getServerMethods, opt.recvData, [opt.getRefreshState], [opt.getRefreshTable], [opt.getBeforeUpdateTableTags], [opt.getAfterUpdateTableTags], [opt.logDetail], [opt.funLog], [opt.onTrace] | 瀏覽器端之資料控制與同步器 |
| checkFind | find, [opt], [opt.requireKey] | 檢核資料通道前端所送之find(表操作select、delAll之查詢條件)是否在白名單內 |

<!-- wpt:api:end -->

## Parts
`w-serv-webdata` includes 2 parts: 
* `w-serv-webdata-server`: for nodejs server
* `w-serv-webdata-client`: for nodejs and browser client

## Data channel: find whitelist
資料通道(`useDbOrm: true`)開放表操作給前端時，`select`、`delAll` 之 find(前端所送第1個參數，即查詢條件)來自不可信之客戶端，於呼叫 `authorizeExec` 與 `operOrm` 之前先經固定之白名單檢核(不提供放寬之設定)：
* find 須為未給或一般物件；各鍵須為識別字(Unicode 字母、組合符號、數字、底線，非數字開頭，長度不超過 128 個 UTF-16 碼元，至多 64 個鍵)，故以 `$` 開頭、含點號、為 `Object.prototype` 之成員名(例如 `__proto__`、`constructor`)、為 `prototype` 或 `length`(暫行)之鍵皆不可。
* 各值須為純量(字串不超過 1024 個 UTF-16 碼元且不含 NUL、有限數字、布林，不含 `null`)，或恰含單鍵 `$in` 之物件(值為純量之陣列)，且整個 find 之 `$in` 元素總數(跨鍵合計，非逐鍵)至多 1000 個，超過以 `invalid find[tooManyIn]` 拒絕。
* 因此 `null`、陣列、字串、數字、布林、二進位等非條件物件，運算子(例如 `$or`、`$where`、`$regex`、`$gt`)與巢狀物件一律拒絕，前端收到字串 `invalid find[原因碼]`，不呼叫 `authorizeExec` 與 `operOrm`(先驗後授權)；需要更豐富之查詢者請改用 `kpFunExt` 並自行把關，可引用 `import checkFind from 'w-serv-webdata/src/checkFind.mjs'` 檢核。
* 通過者以全新且凍結之複本取代，`authorizeExec` 與 `operOrm` 收到同一份，授權所見即交給 ORM 者；`authorizeExec` 之 `input` 僅供判斷，就地修改不生效(嚴格模式下拋 `TypeError`，非嚴格模式靜默忽略)；`operOrm` 與 w-serv-orm 之 `addFunCheck`、`addFunPreProcessing` 收到之亦為此複本，需補條件請建新物件(例如 `{ ...input, ownerId: userId }`)。
* 通訊內容經 JSON 序列化，值為 `undefined` 之物件鍵會消失(例如 `{ ownerId: undefined }` 伺服端只見 `{}`，`select` 會回全表、`delAll` 會全刪)，顯式傳入 `undefined` 之 find 會成為 `null` 而被拒絕，前端勿傳 `undefined` 之條件值。
* `delAll` 與後端(w-orm-*、w-serv-orm)語意一致，不另加通道專屬限制，以免用法歧異造成誤解：不給條件(前端省略參數或傳 `{}`，即伺服端收到之 find 為 `undefined` 或 `{}`；前端顯式傳入 `undefined` 經 JSON 成為 `null` 而被拒絕，見上一條)與 `select` 同規則放行，其語意為刪除全部數據，不另行確認；`delAll` 為破壞性操作，**須審慎使用、非必要不用**(非必要請勿將 `delAll` 列入 `methodsExec`)，列入時請於 `authorizeExec` 限制可呼叫者；條件須符合 w-orm 系列白名單，傳非條件物件或白名單外運算子由 ORM 整批 reject，本通道另以上述白名單限縮為等值純量與單鍵 `$in`，未通過者以 `invalid find[原因碼]` 拒絕；`select` 之 find 規則同(省略參數或傳 `{}`，即伺服端收到之 find 為 `undefined` 或 `{}`，回傳全部數據)；`insert`、`save`、`del`、`mix` 之 `input` 不檢核形狀；第1個參數之後之參數(例如 order、limit)丟棄；前端所送之參數(`__sysInputArgs__`)須為陣列，否則回應 `{ state: 'error', msg: 'invalid input' }`。
* 檢核通過不代表後端安全：字串值之語意(例如大小寫、數字字串、陣列欄位之包含)由各 ORM 後端決定；w-serv-orm 之 `procOrm` 對字串型主鍵之 `id` 條件，會把有限數字(含 `$in` 之元素)轉為字串後才交後端，`authorizeExec` 收到的仍是數字，依 `id` 判斷時請以 `String()` 正規化後再比較。
* 長度一律以 UTF-16 碼元計(JavaScript 之 `length`)：一般中英文字各計 1，表情符號與罕用漢字等每個計 2 以上，故 1024 之上限可能只容 512 個表情符號。
* 每次呼叫至多 1000 個參數(對全部函數)，超過者以 `invalid input: must be an array with at most 1000 elements` 拒絕，不呼叫任何使用端之函數；大量資料請放於單一陣列或物件參數。
* find 檢核依方法名精確比對 `select` 與 `delAll`(大小寫、空白皆視為不同名)；`methodsExec` 若列入文件所列以外之方法名(例如 w-orm-* 另有之帶條件方法)，其 `input` 不經檢核，須由 `authorizeExec` 或自訂之 `operOrm` 把關，建議只列文件所列之方法。

## Identity verification
身分驗證責任：本套件不驗證 token，只於各關卡呼叫使用方注入之函數；未注入時之預設為放行或無身分(`getUserIdByToken` 預設回空字串，`sysFuncsPublic` 預設三者皆公開以相容已發布之前端元件，建議使用端改用帶 token 之前端元件後設為只公開函數名稱清單)。使用方須自行完整驗證——通訊層(例如 w-conver-hapi 之 `verifyConn`)驗連線之 token(含本系統使用者存在、啟用、部署方授權)；`getUserIdByToken` 反查執行身分，**即驗證身分之步驟**，須與通訊層同等完整(token 有效、本系統使用者存在且啟用、部署方授權)，**不可只解碼或只查 id**；`authorizeExec` 授權表操作(預設拒絕)；`apis` 路由與 `kpFunExt` 各自把關，含函數層級之角色或成員檢查。

伺服端對檢查函數與前端輸入之規則：
* **時限 `opt.checkTimeoutMs`**(正整數，單位毫秒，預設 10000)：`getUserIdByToken`(含輪詢之反查)與 `authorizeExec` 每次呼叫各別計時，逾時即拒絕，其後才得到之結果捨棄(不執行 `operOrm`、不綁定 `clientId`)。時限只及非同步之等待，同步執行中之函數無法中斷。`operOrm` 與 `kpFunExt` 之函數為執行工作而非檢查，不設時限，須由使用端自行控制。
* **回傳型別**：`getUserIdByToken` 須回傳字串，`undefined` 與 `null` 視同空字串(無身分)；回傳數字、物件、布林等其他值者拒絕該次呼叫，並發出 error 事件 `{ msg: 'invalid userId: must be a string', func }`(不含該值)。`authorizeExec` 須嚴格等於 `true` 才放行。
* **拒絕之表達**：以非 `Error` 之值(例如語系鍵字串)reject 者原樣到達前端(例外：`authorizeExec`、`operOrm`、`kpFunExt` 以 `{ reason: 'cancelled' }` 形狀之物件拒絕者，前端得空字串)；檢查函數拋出 `Error` 或逾時者，前端只收到 `permission denied`，原錯誤只進 error 事件。
* **未給 `getUserIdByToken`**(含拼錯鍵名)者照舊放行，但於建構完成後以 `console.warn` 提示一次(有給 `opt.funLog` 者只交給它)：`[w-serv-webdata] no verification is set, anyone who can connect can use this service; set opt.getUserIdByToken to require it`。
* **`kpFunExt` 之函數不經任何授權檢查**：空身分時照常執行(第 1 參數 `userId` 為空字串)，須於函數內自行檢查。
* **上限**：同時在線之前端數至多 `opt.maxClients`(正整數，預設 10000)，已滿時新前端之輪詢以 `[sys:polling] too many clients` 拒絕而不反查，已在線者不受影響；token 至多 16384 個 UTF-16 碼元(JavaScript 之 `length`)，超過者不反查即拒絕(`invalid token`)。同時在途之反查筆數不受此限，由部署方以通訊層之限流控制。
* **前端之 `opt.getToken` 回傳字串或有限數字**(數字以其文字送出)，或以之完成之 `Promise`(其他具 `then` 函數之物件亦可)；沒有 token 時回傳空字串、`undefined` 或 `null`。輪詢與函數呼叫依同一規則送出。等候登入者可於每次呼叫回傳同一個尚未完成之 `Promise`。
* **前端之 `opt.getToken` 有時限 `opt.tokenTimeoutMs`**(正整數，單位毫秒，預設 10000)：回傳之 `Promise` 逾時者，該輪輪詢不送出而發出 error 事件 `{ msg: '[sys:polling] error', err }`，該次函數呼叫不送出而被拒絕，`err` 與拒絕值皆為訊息 `getToken timeout` 之 `Error`；下一輪輪詢與其後之呼叫重新呼叫 `getToken`。只限取得 token，不限函數執行之時間。

## Retries
通訊物件於傳輸失敗時會重試(例如 `WConverhpClient` 之 `opt.retryMain`，預設 3 次)。**重試會使後端函數再執行一次**：伺服端已執行而回應未送達者亦重試，故同一次呼叫可能執行多次。不可重複執行之操作(例如以伺服端產生主鍵之新增、累加、寄信)由使用端自行避免重複(例如由前端帶入操作識別碼，伺服端見過者不再執行)，或把重試次數設為 0(`retryMain: 0`，失敗即拒絕)；該設定對同一通訊物件之全部呼叫生效。

## Data channel: system functions
資料通道有三個系統函數，依作用分類(只回公開資訊者可公開；會回資料或改變狀態者須身分)：
* `[sys:getFuncList]`：回函數名稱清單，可公開(`getUserIdByToken` 得空字串亦放行)。
* `[sys:getTableTags]`：回同步表名與時間戳，建議須身分。
* `[sys:polling]`：由 w-serv-broadcast 處理，會建立在線身分並取走該 `clientId` 佇列內之全部廣播(含同步表時間戳廣播與部署方 `broadcast()` 之內容)，建議須身分。

伺服端選項 `sysFuncsPublic` 列出無須身分即可呼叫者。**預設三者皆公開**(`['[sys:getFuncList]', '[sys:polling]', '[sys:getTableTags]']`，相容既有行為：已發布之前端元件其輪詢不帶 token，預設收緊會使其即時同步失效、未登入頁不可用；框架預設多為放行，使用方須自行設定)；**建議使用端將前端改用本版元件(輪詢帶 `__sysToken__`)後，設為 `['[sys:getFuncList]']`**，使無身分者取不到同步表時間戳與廣播。列於 `sysFuncsPublic` 者，`getUserIdByToken` 得空字串亦放行；未列者須得非空字串 userId，否則回應 `{ state: 'error', msg: 'permission denied' }`(輪詢：前端見固定訊息 `[sys:polling] permission denied`)、不執行，並發出 error 事件(`{ msg: 'permission denied', func }`；輪詢為 w-serv-broadcast 之 `{ msg: '[sys:polling] permission denied', err: 原因 }`，反查拋錯、reject 或逾時為 `{ msg: '[sys:polling] verifyPolling error', err: 原拒絕值或逾時錯誤 }`)。`getUserIdByToken` 拋錯、reject、逾時，或回傳 `undefined`、`null` 以外之非字串者一律拒絕(含列於 `sysFuncsPublic` 者)；`undefined` 與 `null` 視同空字串，公開時放行。`sysFuncsPublic` 只放寬系統函數之空 userId，表操作與 `kpFunExt` 之空 userId 語意不變(交 `authorizeExec` 或函數自行把關)。

輪詢之身分關卡以 w-serv-broadcast 1.1.11 起之 `verifyPolling` 注入：前端 `getToken` 之值於每輪輪詢放於 `__sysToken__`，伺服端以 `getUserIdByToken` 反查；**`clientId` 須歸屬該身分**——首次放行時綁定 `clientId` 與 userId，其後以不同身分輪詢同一 `clientId` 即拒。「歸屬」之保證為綁定存活期間內 userId 一致、先到先綁，並非證明初次輪詢者原本擁有該 `clientId`。帶 `__sysToken__` 鍵之輪詢(含空字串)每輪恰呼叫 `getUserIdByToken` 一次，拋錯、reject、逾時，或回傳 `undefined`、`null` 以外之非字串者一律拒絕(含公開者)，`undefined` 與 `null` 視同空字串，公開時放行；未帶該鍵之輪詢(已發布之舊前端元件，輸入恰為 `{ clientId }`)未出示 token，以空身分處理而不反查——公開(預設)時放行，嚴格設定時拒絕。

`clientId` 綁定之改變與解除：
* **匿名之綁定可由有身分者改綁**：公開輪詢時，前端首輪 token 未備妥而以匿名放行者，下一輪帶 token 即放行並改綁為該身分，其間之廣播照常取得。只限匿名之綁定建立之後才送達之輪詢，較早送達而反查較慢者該次拒絕；匿名者持續輪詢不影響其放行，但距上次被放行滿 10 秒才再輪詢者，視同重新建立。限制：匿名前端之 `clientId` 若為他人所知，可被持有有效身分者接手，接手者續輪詢期間原前端被拒絕且收不到廣播，重建前端(新 `clientId`)即恢復；不接受匿名輪詢者請採下方例 2 之嚴格設定。
* **有身分者在線期間，其他身分(含匿名)一律拒絕**：前端身分改變(例如登出再以他人登入)而 `clientId` 未變者，輪詢被拒絕至舊綁定解除為止，通常約 10～12 秒，其間另有其他前端進出時約 13 秒；反查很慢而前端曾短暫離線者可能更久(實測約 20 秒)。重建前端(新 `clientId`)則無此延遲。
* 解除之時機：該 `clientId` 最後一次被放行滿 10 秒後，由他身分來輪詢時判定，已離線者解除並改由該身分綁定；伺服端 `clearBroadcast` 時全部解除。

```alias
// 例1：預設(不設 sysFuncsPublic)，相容已發布之前端元件；getUserIdByToken 固定回空字串之部署(如 w-web-sso)，未登入前端須能呼叫三個系統函數，維持預設即可
new WServWebdataServer(inst, {
    getUserIdByToken: async () => '',
    // ...
})

// 例2：前端皆已改用帶 token 之元件後，建議之嚴格設定(只公開函數名稱清單；無身分者之輪詢與時間戳被拒)
new WServWebdataServer(inst, {
    getUserIdByToken: async (token) => { /* 須完整驗證，見上方 Identity verification */ },
    sysFuncsPublic: ['[sys:getFuncList]'],
    // ...
})
```

## Adding tables at run time
伺服端可於執行中加入資料表，在線之前端毋須重新載入即可呼叫其表操作並收到同步資料(`useDbOrm: true` 時適用)：

```alias
// 伺服端：kpOrm 為建構時所給之同一物件，先放入新表之實體再呼叫
kpOrm.tabC = new WOrm({ url: './db.json', db: 'demo', cl: 'tabC' })
srv.addTables({
    tableNamesExec: ['tabC'],
    tableNamesSync: ['tabC'],
})

// 前端：getServerMethods 所給之物件即時補上 fapi.tabC.select 等函數；需要得知者監聽 addServerMethods
cli.on('addServerMethods', ({ names }) => {
    console.log(names) // [ 'tabC.select', 'tabC.insert', 'tabC.save', 'tabC.del' ]
})
```

伺服端 `addTables({ tableNamesExec, tableNamesSync })`，掛於 `WServWebdataServer` 回傳之物件，同步函數，無回傳值：
* 兩鍵之意義、檢查規則與錯誤訊息同建構時之同名選項；方法清單 `methodsExec` 與授權 `authorizeExec` 沿用建構時之設定，不得另給。`authorizeExec` 採預設拒絕，須認得新表名才會放行。
* **全部通過才生效**：檢查、`genTag` 或掛監聽任一失敗即拋錯，函數清單、時間戳、時間戳檔與監聽皆與呼叫前相同。既有各表之時間戳不因加入新表而改變。
* 已加入者略過；原只有表操作之表可於其後加入同步；建構時沒有同步表者亦可其後加入。沒有任何新增者不作用。不提供移除資料表。
* 下列情形拋出固定訊息：`useDbOrm` 不為 `true`(`can not add tables when opt.useDbOrm is not true`)、`clearBroadcast` 或 `clearSync` 任一已被呼叫(`can not add tables after clearBroadcast or clearSync`)、於 `genTag` 或資料表實體之 `on` 內再次呼叫(`can not add tables while another addTables is in progress`)。
* 只及於本行程：重新啟動時，須由使用端於建構時將先前加入者一併給予。
* 以 `w-serv-hapi` 建立伺服器者，通訊物件由其 `getInstWConverServer()` 取得：`(await ev.getInstWConverServer()).addTables({ … })`。

前端如何得知：
* 伺服端生效後對全部在線者廣播恰一則 `{ mode: 'syncFuncs' }`，**不含表名**(收到廣播者未必有權得知)。前端收到後重新取得函數清單，把新增之函數補綁於 `getServerMethods` 所給之**同一物件**，發出事件 `addServerMethods`(`{ names }`，新增之函數名陣列；沒有新增者不發出)，再取時間戳並同步。
* **`getServerMethods` 仍恰呼叫一次**，故使用端須保留該物件本身；以展開(`{ ...fapi }`)等方式複製者不會得到新函數。
* 只補綁尚無成員之位置：使用端已替換或刪除之函數不動；新函數名與既有成員衝突者略過，發出 error 事件 `{ msg: 'can not bind server method', err, name }`(同名只通知一次)。伺服端已無之函數不移除，呼叫時由伺服端拒絕。
* **廣播可能遺失時走同一流程**：伺服端重新啟動、前端離線過久、輪詢之回覆於途中遺失時(w-serv-broadcast 前端之 `missed` 事件)，前端自行補取函數清單與時間戳，不待其後之寫入。
* **未得到伺服端之回覆者自動再取**(含首次取得)：函數清單、時間戳或同步表之資料因傳輸失敗、取得 token 失敗或逾時而未取得者，發出 error 事件，於下一次**輪詢成功**、再次連線、`missed` 或收到廣播時重新取得函數清單與時間戳，未取得之表隨之重新取資料。伺服端已執行而其結果無法傳回者(例如結果無法序列化)亦屬未得到回覆。伺服端已回覆而拒絕者(例如 `permission denied`)發出 error 事件，不因此再做。
* **重取時不重抓未失敗之表**：就同一時間戳取資料仍在途，或伺服端已回覆而拒絕者，該次略過，至該請求未得到回覆而結束時才再取。惟 `missed` 或加入資料表發生時已送出者，可能出自原伺服端或原權限，於其後之重取交付時仍未取得者，一律重新取資料(其間已取得者不再取)；其後才送出者(例如取時間戳期間由廣播所起)照常略過。下載期間收到一般之時間戳廣播者不在此限：仍在途之表亦重新取資料。
* **連續未完成者逐輪拉長間隔**：首次失敗後於下一次輪詢成功(約每 2 秒一輪)即再做；同一批未完成者連續重取 n 輪仍未完成者，隔 `min(2^(n-1), 32)` 次成功之輪詢才再做，即依序隔 1、2、4、8、16、32 次，其後皆為 32 次(約 64 秒)。間隔大於 1 次時，不因收到廣播而提前。全部完成、出現新的未完成項目、再次連線、`missed` 或加入資料表時重新計算。
* **不在自動再取之列者**：
  - 使用端自行呼叫之函數。
  - 使用端以未保留 `this` 之函數(例如箭頭函數)替換 `select` 之表(要保留者以 `function (...args) { return select.apply(this, args) }` 包裝)：其失敗不引起重取，待下一次收到時間戳之廣播(任一同步表變更)時才重新取資料；因其他原因重取時一併重新取資料。
  - `[sys:getTableTags]` 被伺服端拒絕(無權取得時間戳)之前端之同步表資料：未得到回覆者照常引起重取，即重新取得函數清單與時間戳而再得一則 `permission denied`，但得不到時間戳而不會取得該表，該表待下一次收到時間戳之廣播時才重新取資料。
* 一次只有一個重取在途。其中某一請求懸置(連線不斷亦無回覆)時，至該請求結束前不另做，待重取所得之更新隨之延後(已認得之表仍依廣播同步)；每次嘗試之上限為通訊物件之逾時(`WConverhpClient` 之 `opt.timeout`，預設 5 分鐘)，其後另依其重試次數。同步表取資料之請求懸置者亦同，惟收到時間戳之廣播或 `missed` 時照常重新取資料。

**保留之 `mode`**：廣播內容之 `mode` 為 `syncFuncs` 與 `syncKpTable` 者供本套件自用，使用端自行 `broadcast()` 時不可使用。

各版混用：
* 新前端連舊伺服端、舊前端連新伺服端皆照常運作。
* 不認得 `syncFuncs` 之舊前端，既有各表不受影響；對其後加入之**同步**表，每次同步發出一則 error 事件(該前端沒有該表之表操作)，至重新載入為止。只加入表操作而不同步者，舊前端於重新載入後才能呼叫，期間沒有 error。

## Diagnostic output
本套件自身之診斷輸出與遮罩**一律由 wsemi 之共用模組提供**(`getDiag`、`maskDiagText`、`maskDiagCopy`、`maskDiagErr`、`getDiagSecrets`、`getDiagBriefErr`；用法與規則以 wsemi 各函數之 JSDoc 與其規則帳本 R-DIAG-01 為準，跨套件規格為〈診斷輸出與遮罩〉)，本套件只宣告秘密來源(`opt.getToken` 所得之 token)與 `safe` 鍵(`hook`、`fn`、`reason`，見 `src/genDiag.mjs`)，**預設只輸出固定標籤與不含資料值、使用者 id、token 及錯誤原文之摘要**。目前共四處：
* 前端：回調函數(`getServerMethods`、`recvData`、`getRefreshState`、`getRefreshTable`、`getBeforeUpdateTableTags`、`getAfterUpdateTableTags`)於停止後才拋錯或拒絕(停止後不再發出 error 事件，改以 `console.error` 輸出，使用端程式之錯誤不可無聲)。預設輸出 `'[w-serv-webdata] callback error after stop'` 與 `{ hook, errType, errCode }`——回調函數名稱、錯誤類別(僅內建錯誤類別名，使用端自訂之類別名一律為 `Error`)與錯誤代碼(僅 wsemi 白名單內之系統與 Node 具名代碼，如 `ENOENT`、`ECONNREFUSED`、`EAI_AGAIN`、`ERR_INVALID_ARG_TYPE`，不收整數與任意樣式之字串)，**不輸出錯誤訊息文字**(其可能夾帶資料值、使用者 id 或 token)。
* 伺服端：`instWConverServer` 非有效物件而改建事件物件時，`console.log` 固定文字(不含資料值)，先於其餘設定檢查。
* 伺服端：未給 `getUserIdByToken` 時之啟動提示，建構完成後 `console.warn` 固定文字(全文見〈Identity verification〉)與 `{ fn: 'w-serv-webdata', reason: 'noGetUserIdByToken' }`，每次建構一則，不受 `logDetail` 與 `debug` 影響。
* 伺服端：建構時或 `addTables` 讀取 `kpOrm` 各表之實體而拋錯時，`console.error` 輸出 `'[w-serv-webdata] can not read opt.kpOrm'` 與 `{ errType, errCode }`(意義同上列前端者)；該表視為給錯，拋出者為固定訊息 `invalid opt.kpOrm[<表>]: must be an EventEmitter`。

相關之建構選項(前端 `WServWebdataClient` 與伺服端 `WServWebdataServer` 皆有)：
* `logDetail`(布林，預設 `false`)：`true` 時 `console` 輸出還原為完整細節(含錯誤原文與其附帶之資料，供除錯)。
* `funLog(label, safe, detail)`(函數，預設無)：給予時診斷輸出只交給它而**不寫 console**；`label` 為固定標籤，`safe` 為不含資料值之摘要，`detail` 為完整細節(錯誤之拷貝，無細節者不傳)，供使用端遮罩或轉送至自己的日誌。其拋錯與回傳 promise 之 reject 皆被吞下，不影響本套件流程。
* `debug`(布林，預設 `false`)：恰為 `true` 時，選項給錯而取預設者提示一則，見下方〈選項給錯之提示〉。

**憑證與 token 一律遮罩為 `***`**(預設、`logDetail`、`funLog` 皆然；遮罩由 wsemi 提供)：
* `opt.getToken` 所得者(前端含輪詢所取)，伺服端為 `getUserIdByToken` 得非空字串之 `__sysToken__`(未通過驗證之 token 不列入共用遮罩清單)：近期至多記住 128 個，**加上進行中請求之 token(保留至請求結束，不被 128 個之上限淘汰)**；以子字串比對，**長度不足 4 字元之 token 不遮**(過短者會切碎無關文字)。
* 鍵名含 `password`、`secret`、`token`、`cookie`、`authorization`、`api-key` 等憑證鍵名者之值(含 Symbol 鍵、Map 之鍵)，與 `Bearer` 憑證。
* 字串內網址帳密(`scheme://帳:密@主機` 之帳密段)，與 `token=…`、`password=…`、`"__sysToken__":"…"`、`Authorization: Basic …`、`x-api-key=…` 等鍵值形式之值。

細節(`funLog` 之 `detail`、`logDetail` 之輸出)為遮罩後之拷貝，不改動原物件、不執行使用端之 getter 與 Proxy 陷阱(可偵測時)、不沿用使用端原型；函數、二進位資料、Promise、過深或過大者以標記字串代替，循環參照以 `[Circular]` 代替，細節規則以 wsemi 之 `maskDiagCopy` 為準。**無法辨識之任意文字中的其他秘密不保證**(例如不在上述清單內、也不以上述鍵值或網址形式出現者；後端連線之裸字串密碼由 ORM 層負責遮罩)。

診斷輸出本身不會使流程拋錯(`console` 或 `funLog` 拋錯一律吞下)。

**選項給錯之提示**：下列選項給了而型別不對，或讀取時拋錯者，視為未給而取預設，**不拋錯**；預設沒有任何提示，要察覺給錯者設 `debug: true`。`null` 與 `undefined` 視為未給，不提示。
* 兩端：`logDetail`、`funLog`、`onTrace`。
* 伺服端：`genTag`、`checkTimeoutMs`、`maxClients`。
* 伺服端：`useDbOrm`，僅限未另給資料通道或資料同步之設定時(資料通道維持關閉)；另給者拋錯。
* 前端：`getRefreshState`、`getRefreshTable`、`getBeforeUpdateTableTags`、`getAfterUpdateTableTags`。

提示之全文如下，不含傳入之值；同一鍵每行程只提示一次。有給有效之 `funLog` 者只交給它(引數為全文與 `{ fn, reason, key }`)，否則以 `console.warn` 輸出。未宣告之鍵(例如拼錯鍵名)不提示。

```alias
[w-serv-webdata WServWebdataServer] invalid opt.genTag: must be a function, using default the built-in random tag generator
[w-serv-webdata WServWebdataClient] invalid opt.getRefreshState: must be a function, using default none
```

其餘選項給錯者於建構任何元件之前拋錯，訊息為 `invalid opt.<鍵>: must be …`，見〈Breaking changes〉。

**對外之錯誤值亦遮罩憑證與 token**(`error` 事件之錯誤引數、前端請求之 reject 值、伺服端回給遠端之 `{ state: 'error', msg }`)：
* 這些值來自後端函數、授權函數、`getUserIdByToken`、通訊層或使用端回調(外來值)，含上述憑證或 token 者改為遮罩後之副本(Error 保留類別與 `code`，`instanceof` 不變)，**不含者原樣交出(身分不變)**；`data` 等呼叫端自身之輸入不在此列。
* 伺服端回給遠端之 `msg`(`state` 為 `error` 者；成功之資料不遮)為再過一層：後端連線帳密(如資料庫密碼)之遮罩由 ORM 層負責(`w-orm-*` 之 `diag.err`)，此處以網址帳密、憑證鍵值與已知 token 補強。
* 本套件自身以固定詞彙組成之拒絕訊息(`permission denied`、`invalid find[…]`、`invalid token`、`invalid input`、`stopped by clearBroadcast or clearSync` 等)**不經遮罩**。

只涵蓋本套件自身之診斷輸出，**不含**：
* 下層套件之輸出：回傳之事件物件**無 `error` 監聽者**時，w-serv-broadcast 與 w-sync-webdata 會以 `console.error` 輸出該 error 事件之內容；`error` 監聽器自身拋錯時，wsemi 亦會 `console.error` 輸出該拋出值；w-serv-broadcast 輪詢之 `getToken` 失敗事件(`{ msg: '[sys:polling] error', err }`)之 `err` 亦由其交出。使用端請對回傳之事件物件掛 `error` 監聽，且監聽器不可拋錯。
* 事件之 `data` 引數(如 `permission denied` 事件之 `func`)等呼叫端自身之輸入，與使用端函數之輸出。

前端回調函數為 `async` 者，其 Promise 被拒絕時與同步拋錯相同：運作中發出 error 事件，停止後改以上述診斷輸出。本套件不等待該 Promise，同步流程照常進行。

```alias
// 預設：只輸出標籤與摘要
new WServWebdataClient(inst, { /* ... */ })

// 除錯：還原完整細節(token 仍遮罩)
new WServWebdataClient(inst, { logDetail: true, /* ... */ })

// 轉送至自己的日誌(自行遮罩個資)
new WServWebdataClient(inst, {
    funLog: (label, safe, detail) => {
        logger.error(label, safe) // detail 含完整細節，需要時自行遮罩後再記錄
    },
    // ...
})
```

## Observation callback (onTrace)
前端 `WServWebdataClient` 與伺服端 `WServWebdataServer` 皆有選用之觀察回調 `opt.onTrace`(函數，格式 `(e) => {}`，預設無)，供測試與診斷以**事件**(而非等待毫秒)同步：
* 本套件自身只有前端取得 token 之時限計時器(不另發觀察事件)，`onTrace` 收到者為所包之 w-serv-broadcast(前端、伺服端各一，1.1.14 起)之事件，**不增不減**，欄位與時機以其 JSDoc 為準；**不含** w-sync-webdata 之 `onTrace`。前端本身亦以其中之 `result` 得知輪詢成功而再取未取得者(見〈Adding tables at run time〉)，先呼叫 `onTrace` 再判斷。
* 前端事件：`start`(輪詢計時器建立)、`tick`(計時器每次觸發)、`request`(發出第 n 輪輪詢)、`result`(第 n 輪結果)、`stop`(`clearBroadcast` 首次呼叫完成)，另有兩端共用之 `emit`(事件已排定於 1ms 後派發)、`deliver`(事件已派發而監聽器皆已呼叫完)、`report`(改以 error 事件或 `console.error` 通報)。
* 伺服端事件：`alive`(在線偵測之 `enter`／`leave`／`tick`／`stop`，種類欄位為 `evType`)、`prune`(修剪佇列)、`stop`，另有兩端共用之 `emit`、`deliver`、`report`。
* 語意：回調同步呼叫、不帶接收者；`e` 為凍結之 `{ type, ... }` 物件、欄位皆為原始值；回調拋錯與回傳之 rejection 一律忽略，不影響本套件；未給或非函數時忽略。停止後除停止當下已在進行之那次派發外不再通知。
* 經資料通道之 `execute` 所發出的 `error` 事件(拒絕表操作、系統函數等)為同步派發，不經 `emit`／`deliver`；輪詢被拒絕(`verifyPolling`)之 `error` 事件經 `emit`／`deliver`。

```alias
let events = []
let client = new WServWebdataClient(instWConverClient, {
    onTrace: (e) => {
        events.push(e) // { type: 'result', n: 1, ok: true, reason: 'ok', msgs: 0 } ...
    },
    // ...
})
```

## Installation

### Using npm(ES6 module):
```alias
npm i w-serv-webdata
```

#### Example for w-serv-webdata-server:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-serv-webdata/blob/master/srv.mjs)]
```alias
// import fs from 'fs'
import _ from 'lodash-es'
import WConverhpServer from 'w-conver-hapi/src/WConverhpServer.mjs'
// import WOrm from 'w-orm-mongodb/src/WOrmMongodb.mjs' //自行選擇引用ORM
import WOrm from 'w-orm-lowdb/src/WOrmLowdb.mjs' //自行選擇引用ORM
import WServWebdataServer from './src/WServWebdataServer.mjs'

let ms = []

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
    console.log('saveData cl', cl, r)
    ms.push({ 'saveData before': { cl, data: JSON.stringify(r) } })

    //save
    await w.save(r, { autoInsert: true })
        .then(function(msg) {
            console.log('save then', cl, msg)
            ms.push({ 'saveData after': { cl, data: JSON.stringify(msg) } })
        })
        .catch(function(err) {
            console.log('save catch', cl, err)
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
console.log('saveData tabA')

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
console.log('saveData tabB')

let n = 0
let t = setInterval(async () => {
    n++
    console.log('update tabA', n)
    r = {
        id: 'id-tabA-peter',
        name: 'peter',
        value: `peter-n[${n}]`,
    }
    ms.push({ 'timer update tabA before': n, r })
    await saveData('tabA', r)
    ms.push({ 'timer update tabA after': n, r })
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
            console.log('uploadFile', userId, name, _.size(u8a))
            ms.push({ 'uploadFile before': { name, size: _.size(u8a) } })
            // fs.writeFileSync(name, Buffer.from(u8a))
            ms.push({ 'uploadFile after': { name, size: _.size(u8a) } })
            console.log('uploadFile writeFileSync finish')
            return { name, size: _.size(u8a) }
        },
        add: (userId, input) => {
            console.log('add', input)
            let r = input.pa + input.pb
            ms.push({ 'kpFunExt add': { input: JSON.stringify(input), output: JSON.stringify(r) } })
            return r
        },
        //...
    },
    // fpTableTags: 'tableTags-serv-webdata.json',
})

//error
instWConverServer.on('error', (err) => {
    console.log('error', err)
})

//sync會通過broadcast給前端還需要時間處理, 故不能於滿足條件就stop
setTimeout(() => {
    instWConverServer.clearBroadcast()
    instWConverServer.clearSync()
    instWConverServer.stop()
    console.log('ms', ms)
}, 14000)
// => ms [
//   {
//     'saveData before': {
//       cl: 'tabA',
//       data: '[{"id":"id-tabA-peter","name":"peter","value":123},{"id":"id-tabA-rosemary","name":"rosemary","value":123.456},{"id":"id-tabA-kettle","name":"kettle","value":456}]'
//     }
//   },
//   {
//     'saveData after': {
//       cl: 'tabA',
//       data: '[{"n":1,"nInserted":1,"nModified":0,"ok":1},{"n":1,"nInserted":1,"nModified":0,"ok":1},{"n":1,"nInserted":1,"nModified":0,"ok":1}]'
//     }
//   },
//   {
//     'saveData before': {
//       cl: 'tabB',
//       data: '[{"id":"id-tabB-peter","name":"peter","value":123},{"id":"id-tabB-rosemary","name":"rosemary","value":123.456}]'
//     }
//   },
//   {
//     'saveData after': {
//       cl: 'tabB',
//       data: '[{"n":1,"nInserted":1,"nModified":0,"ok":1},{"n":1,"nInserted":1,"nModified":0,"ok":1}]'
//     }
//   },
//   {
//     'timer update tabA before': 1,
//     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[1]' }
//   },
//   {
//     'saveData before': {
//       cl: 'tabA',
//       data: '{"id":"id-tabA-peter","name":"peter","value":"peter-n[1]"}'
//     }
//   },
//   {
//     'saveData after': { cl: 'tabA', data: '[{"n":1,"nInserted":0,"nModified":1,"ok":1}]' }
//   },
//   {
//     'timer update tabA after': 1,
//     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[1]' }
//   },
//   {
//     'timer update tabA before': 2,
//     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[2]' }
//   },
//   {
//     'saveData before': {
//       cl: 'tabA',
//       data: '{"id":"id-tabA-peter","name":"peter","value":"peter-n[2]"}'
//     }
//   },
//   {
//     'saveData after': { cl: 'tabA', data: '[{"n":1,"nInserted":0,"nModified":1,"ok":1}]' }
//   },
//   {
//     'timer update tabA after': 2,
//     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[2]' }
//   },
//   {
//     'timer update tabA before': 3,
//     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[3]' }
//   },
//   {
//     'saveData before': {
//       cl: 'tabA',
//       data: '{"id":"id-tabA-peter","name":"peter","value":"peter-n[3]"}'
//     }
//   },
//   {
//     'saveData after': { cl: 'tabA', data: '[{"n":1,"nInserted":0,"nModified":1,"ok":1}]' }
//   },
//   {
//     'timer update tabA after': 3,
//     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[3]' }
//   },
//   {
//     'timer update tabA before': 4,
//     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[4]' }
//   },
//   {
//     'saveData before': {
//       cl: 'tabA',
//       data: '{"id":"id-tabA-peter","name":"peter","value":"peter-n[4]"}'
//     }
//   },
//   {
//     'saveData after': { cl: 'tabA', data: '[{"n":1,"nInserted":0,"nModified":1,"ok":1}]' }
//   },
//   {
//     'timer update tabA after': 4,
//     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[4]' }
//   },
//   {
//     'timer update tabA before': 5,
//     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[5]' }
//   },
//   {
//     'saveData before': {
//       cl: 'tabA',
//       data: '{"id":"id-tabA-peter","name":"peter","value":"peter-n[5]"}'
//     }
//   },
//   {
//     'saveData after': { cl: 'tabA', data: '[{"n":1,"nInserted":0,"nModified":1,"ok":1}]' }
//   },
//   {
//     'timer update tabA after': 5,
//     r: { id: 'id-tabA-peter', name: 'peter', value: 'peter-n[5]' }
//   }
// ]
```

#### Example for w-serv-webdata-client in node.js:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-serv-webdata/blob/master/srv.mjs)]
```alias
import WConverhpClient from 'w-conver-hapi/src/WConverhpClient.mjs' //編譯後axios不適合執行於nodejs, 故需引用原程式碼執行
import WServWebdataClient from './src/WServWebdataClient.mjs'

let ms = []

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
            console.log('getServerMethods', r)
            //Vue.prototype.$fapi = r

            //$fapi
            let $fapi = r

            let core = async() => {

                //select tabA
                await $fapi.tabA.select(({ prog, p, m }) => {
                    console.log('select tabA', prog, p, m)
                })
                    .then((res) => {
                        console.log('tabA.select then', res)
                        ms.push({ 'select tabA': JSON.stringify(res) })
                    })
                    .catch((err) => {
                        console.log('tabA.select catch', err)
                    })

                //select tabB
                await $fapi.tabB.select(({ prog, p, m }) => {
                    console.log('select tabB', prog, p, m)
                })
                    .then((res) => {
                        console.log('tabB.select then', res)
                        ms.push({ 'select tabB': JSON.stringify(res) })
                    })
                    .catch((err) => {
                        console.log('tabB.select catch', err)
                    })

                //add
                ms.push({ 'call add before': '' })
                await $fapi.add({
                    pa: 1,
                    pb: 2.5,
                }, ({ prog, p, m }) => {
                    console.log('add', prog, p, m)
                })
                    .then((res) => {
                        console.log('add then', res)
                        ms.push({ 'call add after': res })
                    })
                    .catch((err) => {
                        console.log('add catch', err)
                    })

                //uploadFile
                ms.push({ 'call uploadFile before': '' })
                await $fapi.uploadFile({
                    name: 'zdata.b1',
                    u8a: new Uint8Array([66, 97, 115]),
                }, ({ prog, p, m }) => {
                    console.log('uploadFile', prog, p, m)
                })
                    .then((res) => {
                        console.log('uploadFile then', res)
                        ms.push({ 'call uploadFile after': res })
                    })
                    .catch((err) => {
                        console.log('uploadFile catch', err)
                    })

            }
            core()
                .catch(() => {})

        },
        recvData: (r) => {
            console.log('recvData', r)
            //Vue.prototype.$store.commit(Vue.prototype.$store.types.UpdateTableData, r)
        },
        getRefreshState: (r) => {
            console.log('getRefreshState', 'needToRefresh', r.needToRefresh)
        },
        getRefreshTable: (r) => {
            console.log('getRefreshTable', 'tableName', r.tableName, 'timeTag', r.timeTag)
        },
        getBeforeUpdateTableTags: (r) => {
            console.log('getBeforeUpdateTableTags', 'needToRefresh', JSON.stringify(r.oldTableTags) !== JSON.stringify(r.newTableTags))
        },
        getAfterUpdateTableTags: (r) => {
            console.log('getAfterUpdateTableTags', 'needToRefresh', JSON.stringify(r.oldTableTags) !== JSON.stringify(r.newTableTags))
        },
    })

//error
instWConverClient.on('error', (err) => {
    console.log('error', err)
})

//sync會通過broadcast給前端還需要時間處理, 故不能於滿足條件就stop
setTimeout(() => {
    instWConverClient.clearBroadcast()
    instWConverClient.clearSync()
    console.log('ms', ms)
}, 14000)
// => ms [
//   {
//     'select tabA': '[{"id":"id-tabA-peter","name":"peter","value":123},{"id":"id-tabA-rosemary","name":"rosemary","value":123.456},{"id":"id-tabA-kettle","name":"kettle","value":456}]'
//   },
//   {
//     'select tabB': '[{"id":"id-tabB-peter","name":"peter","value":123},{"id":"id-tabB-rosemary","name":"rosemary","value":123.456}]'
//   },
//   { 'call add before': '' },
//   { 'call add after': 3.5 },
//   { 'call uploadFile before': '' },
//   { 'call uploadFile after': { name: 'zdata.b1', size: 3 } }
// ]
```

### In a browser(UMD module):

Add script for w-serv-webdata-client.
```alias
<script src="https://yuda-lyu.github.io/w-serv-webdata/dist/w-serv-webdata-client.umd.js"></script>
```

#### Example for w-serv-webdata-client in web:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-serv-webdata/blob/master/web.html)]
```alias
<script src="https://yuda-lyu.github.io/w-conver-hapi/dist/w-converhp-client.umd.js"></script>
<script src="https://yuda-lyu.github.io/w-serv-webdata/dist/w-serv-webdata-client.umd.js"></script>

let ms = []

//instWConverClient
let WConverhpClient = window['w-converhp-client']

//instWConverClient
let WServWebdataClient = window['w-serv-webdata-client']

let instWConverClient = new WConverhpClient({
    // FormData,
    url: 'http://localhost:9000',
})

instWConverClient = new WServWebdataClient(
    instWConverClient,
    {
        getToken: () => {
            return '' //Vue.prototype.$store.state.token
        },
        getServerMethods: (r) => {
            console.log('getServerMethods', r)
            //Vue.prototype.$fapi = r
                
            //$fapi
            let $fapi = r

            let core = async() => {

                //select tabA
                await $fapi.tabA.select(({ prog, p, m }) => {
                    console.log('select tabA', prog, p, m)
                })
                    .then((res) => {
                        console.log('tabA.select then', res)
                        ms.push({ 'select tabA': JSON.stringify(res) })
                    })
                    .catch((err) => {
                        console.log('tabA.select catch', err)
                    })

                //select tabB
                await $fapi.tabB.select(({ prog, p, m }) => {
                    console.log('select tabB', prog, p, m)
                })
                    .then((res) => {
                        console.log('tabB.select then', res)
                        ms.push({ 'select tabB': JSON.stringify(res) })
                    })
                    .catch((err) => {
                        console.log('tabB.select catch', err)
                    })

                //add
                ms.push({ 'call add before': '' })
                await $fapi.add({
                    pa: 1,
                    pb: 2.5,
                }, ({ prog, p, m }) => {
                    console.log('add', prog, p, m)
                })
                    .then((res) => {
                        console.log('add then', res)
                        ms.push({ 'call add after': res })
                    })
                    .catch((err) => {
                        console.log('add catch', err)
                    })

                //uploadFile
                ms.push({ 'call uploadFile before': '' })
                await $fapi.uploadFile({
                    name: 'zdata.b1',
                    u8a: new Uint8Array([66, 97, 115]),
                }, ({ prog, p, m }) => {
                    console.log('uploadFile', prog, p, m)
                })
                    .then((res) => {
                        console.log('uploadFile then', res)
                        ms.push({ 'call uploadFile after': res })
                    })
                    .catch((err) => {
                        console.log('uploadFile catch', err)
                    })

            }
            core()
                .catch(() => {})

        },
        recvData: (r) => {
            console.log('sync data', r)
            //Vue.prototype.$store.commit(Vue.prototype.$store.types.UpdateTableData, r)
        },
    }
)

//error
instWConverClient.on('error', function(err) {
    console.log('error', err)
})

//sync會通過broadcast給前端還需要時間處理, 故不能於滿足條件就stop
setTimeout(() => {
    instWConverClient.clearBroadcast()
    instWConverClient.clearSync()
    console.log('ms', ms)
}, 14000)
// => ms [
//   {
//     'select tabA': '[{"id":"id-tabA-peter","name":"peter","value":123},{"id":"id-tabA-rosemary","name":"rosemary","value":123.456},{"id":"id-tabA-kettle","name":"kettle","value":456}]'
//   },
//   {
//     'select tabB': '[{"id":"id-tabB-peter","name":"peter","value":123},{"id":"id-tabB-rosemary","name":"rosemary","value":123.456}]'
//   },
//   { 'call add before': '' },
//   { 'call add after': 3.5 },
//   { 'call uploadFile before': '' },
//   { 'call uploadFile after': { name: 'zdata.b1', size: 3 } }
// ]
```

## 用法
伺服端與前端寫於同一支ES module,以Node.js執行;通訊層用 `w-conver-hapi`、資料庫用 `w-orm-lowdb`(皆須另行安裝),占用本機8080埠,並於工作目錄寫出 `db.json`、`tableTags.json` 與 `uploadTemp` 資料夾.

```alias
import WConverhpServer from 'w-conver-hapi/src/WConverhpServer.mjs'
import WConverhpClient from 'w-conver-hapi/src/WConverhpClient.mjs'
import WOrm from 'w-orm-lowdb/src/WOrmLowdb.mjs'
import WServWebdataServer from 'w-serv-webdata/src/WServWebdataServer.mjs'
import WServWebdataClient from 'w-serv-webdata/src/WServWebdataClient.mjs'

//資料表之ORM實例
let tabA = new WOrm({ url: './db.json', db: 'demo', cl: 'tabA' })
await tabA.save([{ id: 'id-1', name: 'peter' }])

//伺服端: 通訊物件由使用端建立, 再交給WServWebdataServer
//verifyConn示範用全部放行, 正式部署須驗證連線之token
let comm = new WConverhpServer({ port: 8080, apiName: 'api', useInert: false, verifyConn: () => true })
let kpOrm = { tabA }
let srv = new WServWebdataServer(comm, {
    useDbOrm: true, //開啟資料通道
    kpOrm,
    operOrm: (userId, tableName, methodName, input) => kpOrm[tableName][methodName](input),
    authorizeExec: ({ userId, methodName }) => userId === 'user-1' && methodName === 'select', //預設拒絕
    tableNamesExec: ['tabA'],
    tableNamesSync: ['tabA'],
    getUserIdByToken: (token) => (token === 'token-1' ? 'user-1' : ''), //須完整驗證token
    sysFuncsPublic: ['[sys:getFuncList]'], //無身分者取不到同步表時間戳與廣播
})

//前端(Node.js或瀏覽器)
let cli = new WServWebdataClient(new WConverhpClient({ url: 'http://localhost:8080', apiName: 'api' }), {
    getToken: () => 'token-1',
    getServerMethods: () => {},
    recvData: async ({ tableName, data }) => { //同步表之資料: 連線後呼叫一次, 其後該表有變更時再呼叫
        console.log('recvData', tableName, data)

        //停止: 兩端各呼叫clearBroadcast與clearSync, 再停止通訊伺服器
        cli.clearBroadcast()
        cli.clearSync()
        srv.clearBroadcast()
        srv.clearSync()
        await srv.stop()

    },
})

// => recvData tabA [ { id: 'id-1', name: 'peter' } ]
```

## Breaking changes
### 函數類設定不接受同步 generator 函數(晚於 1.1.109)
* **`function*` 視同非函數**(原為接受，隨相依 `wsemi` 1.9.136 之判定改變)：呼叫它只回傳產生器物件而不執行函數本體，接受時該設定靜默失效。處置與 `async function*` 相同：必要之函數於建構時拋錯，`genTag` 與 `onTrace` 視為未給，`$fapi` 末參數作為一般資料參數送出。須配合：改給一般函數或 `async` 函數。

### 可等待物件之 token(晚於 1.1.108)
* **`getToken` 回傳具 `then` 函數而非 `Promise` 之物件者，輪詢與函數呼叫皆等候其結果**(1.1.108 視為沒有 token)：同 `await` 之判定。須配合：無；依 1.1.108 改為 `async` 函數或以 `Promise.resolve()` 包裝者不必改回。

### 參數個數、token 之型別與同步表名(晚於 1.1.107)
每條之「須配合」為使用端須改之處；未列者不必改。
* **每次呼叫至多 1000 個參數**(對全部函數，含 `kpFunExt` 與系統函數)：超過者以 `invalid input: must be an array with at most 1000 elements` 拒絕，不呼叫 `getUserIdByToken` 等使用端之函數，亦不發出 error 事件(原可執行至某個隨環境而異之個數，其上以 `can not execute function` 或其他檢查之訊息拒絕)。須配合：把大量值展開為參數者(`fapi.ext(...rows)`)改為以單一陣列傳入(`fapi.ext(rows)`)，伺服端函數隨之改收陣列。
* **前端 `opt.getToken` 所得為有限數字者，以其文字送出**(原以空字串送出，即沒有 token)：伺服端 `getUserIdByToken` 收到該文字。須配合：無；原以數字表示「沒有 token」(例如 `0`)者改為回傳空字串。
* **輪詢與函數呼叫對 `getToken` 之回傳值採同一判定**：只等候 `Promise`，其他具 `then` 之一般物件視為沒有 token(原輪詢會等候它，而函數呼叫不等候)。須配合：回傳非原生之 `Promise` 者改為 `async` 函數或以 `Promise.resolve()` 包裝。設 `opt.debug: true` 者，回傳其他型別時提示一次。
* **`useDbOrm` 為 `false` 時，`tableNamesSync` 於建構時取副本**：其後改動原陣列不再影響 `[sys:getTableTags]` 所回傳表名之範圍；不是陣列者視為未給，不是非空字串之元素略過，仍不拋錯。須配合：靠就地改動該陣列增減表名者，改為以新設定重建。

### 通訊物件之判定與設定錯誤之訊息(晚於 1.1.106)
每條之「須配合」為使用端須改之處；未列者不必改。
* **傳入之通訊物件，具所需函數者即為有效，函數可為繼承而來**：伺服端為 `emit`、`on`、`off`，前端為 `emit`、`on`、`execute` 與 `removeListener` 或 `off`。原另須有自有可列舉鍵：方法全在原型上而沒有自有鍵之類別實例，伺服端提示後改用內部之事件物件(該實例收不到請求)，前端拋 `instWConverClient is not an effective object`；現直接使用該實例。下層套件之判定亦須相同才會生效，須為晚於 1.1.79 之 `w-sync-webdata` 與晚於 1.1.93 之 `w-serv-broadcast`。未給與不合者之處置不變；以 w-conver-* 或 w-serv-hapi 建立者不受影響。
* **`addTables` 之 `tableNamesExec` 不是陣列時，錯誤訊息與建構時相同**：`invalid opt.tableNamesExec: must be an array of non-empty strings when opt.useDbOrm is true`(原沒有 `when opt.useDbOrm is true`)。須配合：逐字比對此訊息者改字。
* **設定錯誤與前端函數呼叫被拒絕時，錯誤訊息不含連線資訊與權杖**：讀取 `kpOrm` 各表之實體而拋錯者，拋 `invalid opt.kpOrm[<表>]: must be an EventEmitter`，原因見診斷輸出(見〈Diagnostic output〉)。須配合：要取得完整原因者給 `funLog` 或設 `logDetail: true`。
* **`checkFind` 之 `opt` 為 `null` 者視為未給，`opt.requireKey` 讀取時拋錯者取預設(不要求條件)**，皆不影響對 find 之檢核(原一律回 `{ ok: false, reason: 'notObject' }`)。

### 選項檢查、檢查函數之時限、對外訊息與輪詢歸屬(晚於 1.1.102)
每條之「須配合」為使用端須改之處；未列者不必改。

選項：
* **`opt` 須為一般物件**：類別實例、陣列、字串、函數等拋 `invalid opt: must be a readable object`。須配合：以類別實例傳設定者改為物件字面值，**逐一列出用到之各鍵**，寫成類別方法者以箭頭函數包回原物件(見下例)。不可用展開(`{ ...cfg }`)或 `Object.assign({}, cfg)`：寫成類別方法或類別存取器之鍵不在結果內而等同未給，`getUserIdByToken` 遺失者照舊放行任何連線者(只在啟動時提示一則)，`sysFuncsPublic` 遺失者三個系統函數皆公開。

  ```alias
  // cfg 為類別實例，其 getUserIdByToken 等寫成類別方法
  new WServWebdataServer(inst, {
      getUserIdByToken: (token) => cfg.getUserIdByToken(token),
      authorizeExec: (msg) => cfg.authorizeExec(msg),
      operOrm: (...args) => cfg.operOrm(...args),
      sysFuncsPublic: cfg.sysFuncsPublic,
      useDbOrm: cfg.useDbOrm,
      kpOrm: cfg.kpOrm,
      tableNamesExec: cfg.tableNamesExec,
      // 其餘用到之鍵同樣逐一列出
  })
  ```

* **下列選項給了而型別不對，或讀取時拋錯者，不再拋錯而改取預設**：兩端之 `logDetail`、`funLog`、`onTrace`(`onTrace` 型別不對者原即取預設)，伺服端之 `genTag`，前端之 `getRefreshState`、`getRefreshTable`、`getBeforeUpdateTableTags`、`getAfterUpdateTableTags`。例：四個回調給錯者不會被呼叫，而建構照常完成。須配合：原靠拋錯察覺給錯者，設 `opt.debug: true`，由 `funLog` 或 `console.warn` 得知(每行程每鍵一次)；不設者沒有任何提示。另 `useDbOrm` 為 `false` 時不檢查亦不使用 `operOrm`、`tableNamesExec`、`methodsExec`、`authorizeExec`、`kpOrm`，給錯者無作用亦不拋錯；`tableNamesSync` 亦不檢查，給錯者無作用亦不拋錯，給有效陣列者仍作為 `[sys:getTableTags]` 所回傳表名之範圍。
* **其餘選項之錯誤訊息格式改為 `invalid opt.<鍵>: must be …`**，不含傳入之值。例：`invalid opt.kpOrm: must be a readable object when opt.useDbOrm is true`、`invalid opt.tableNamesSync[0]: must be in opt.tableNamesExec with 'select' in opt.methodsExec`、`invalid opt.kpOrm[tabA]: must be an EventEmitter`。須配合：逐字比對舊訊息者改字。
* **`kpFunExt` 須為一般物件**：類別實例與以其他物件為原型者(例如 `Object.create(原型)` 所建者)拒絕(其原型上之函數本就不會被取用)。須配合：改為物件字面值，逐一列出函數(寫成類別方法者以箭頭函數包回原物件，不可用展開)。
* **`kpFunExt` 之各值於建構時各讀取一次**：讀取時拋錯者與非函數同，拋 `invalid opt.kpFunExt[<鍵>]: must be a function`(原拋出該錯誤本身)；含數字之 `length` 鍵者照一般鍵檢查(原可能略過其他函數而照常建構)。須配合：移除非函數之鍵。
* **傳入之通訊物件，其 `emit` 須為函數**(原只檢查有無此鍵)，否則拋 `instWConverServer is not an EventEmitter`、`instWConverClient is not an EventEmitter`。以 w-conver-* 或 w-serv-hapi 建立者不受影響。

檢查與錯誤：
* **`getUserIdByToken` 回傳 `undefined`、`null` 以外之非字串者拒絕**(原當成無身分)：前端收到 `permission denied`，伺服端發出 error 事件 `{ msg: 'invalid userId: must be a string', func }`。須配合：回傳數字 id 者改以 `String(id)` 回傳；取不到使用者時回傳空字串。
* **`getUserIdByToken` 與 `authorizeExec` 有時限**(`opt.checkTimeoutMs`，預設 10 秒)，逾時即拒絕。須配合：檢查需逾 10 秒者調大該值。
* **檢查函數之 `Error` 不再回給前端**，前端只收到 `permission denied`；原錯誤見 error 事件。須配合：要把原因回給前端者，改以字串或非 `Error` 之物件 reject。
* **`operOrm` 之 `Error` 不再回給前端**，前端只收到 `can not execute function`；原錯誤見 error 事件(`{ msg: 'operOrm error', func, err }`)。須配合：同上。`kpFunExt` 之函數之 `Error` 照舊回給前端。
* **函數不在可呼叫清單**者回 `can not find function`(原 `invalid func[函數名]`)；參數展開等呼叫層之內部錯誤回 `can not execute function`；兩者皆不回顯前端所送之內容。須配合：前端比對舊字樣者改字。
* **新增之 error 事件**：`authorizeExec error`、`operOrm error`、`kpFunExt error`、`can not execute function`、`invalid userId: must be a string`、`genTag error`(皆為 `{ msg, … }`)。須配合：以 error 事件計數或告警者納入新種類。
* **未給 `getUserIdByToken` 者啟動時提示一則**(`console.warn` 或 `funLog`)，行為仍為放行。須配合：需要驗證者給該選項；斷言無輸出之測試改寫。
* **執行期 `genTag` 拋錯，或回傳非字串、空字串者**：原本例外傳到 `kpOrm` 之 `emit('change')` 呼叫端，或該值原樣成為時間戳；現不拋出，以內建產生器之值推播，並發出 `genTag error` 事件。須配合：要察覺 `genTag` 之錯誤者改聽 `error` 事件。
* **前端 `async` 回調之拒絕改為 error 事件**(原成為未處理之拒絕)。須配合：以 `unhandledRejection` 收集者改聽 `error` 事件。
* **前端取資料失敗之訊息**：缺該表之表操作者，事件之 `err` 為 `can not find table operations`；`select` 不可用者為 `can not find table operation select`；表名見事件之 `tableName`。須配合：比對舊訊息(`invalid kpExec[表名]`、`kpExec[表名].select is not a function`)者改字。
* **鍵名含 `cookie` 之值一律遮罩為 `***`**(診斷輸出與對外之錯誤值)。
* **伺服端未通過驗證之 token 不列入共用遮罩清單**(原為收到者一律列入)。不須配合。

執行中加入資料表、廣播遺失後之補取，與取得 token 之時限(晚於 1.1.103)：
* **前端 `getToken` 有時限**(`opt.tokenTimeoutMs`，預設 10 秒，原無時限)：逾時者該輪輪詢失敗並發出 error 事件，該次函數呼叫以訊息 `getToken timeout` 之 `Error` 拒絕，下一輪重新呼叫。須配合：`getToken` 回傳之 `Promise` 需逾 10 秒者(例如等候使用者登入)調大該值，或於 token 備妥後才建構前端。
* **廣播可能遺失時，前端自行重新取得函數清單與時間戳**(原須待該表下一次寫入才更新)：伺服端重新啟動、前端離線過久、輪詢之回覆於途中遺失後，伺服端多收到 `[sys:getFuncList]` 與 `[sys:getTableTags]` 各一次；該前端另有未取得而待再取者，至多再多取一次(同一則輪詢回覆既為再次連線又告知廣播可能遺失時，各取兩次)。須配合：`[sys:getTableTags]` 對該前端為拒絕者(未登入，或嚴格設定而無身分)每次多得一則 `permission denied`；以呼叫次數或 error 則數為判斷者改寫。
* **首次取得函數清單或時間戳未得到伺服端之回覆者自動再取**(原不再取：前者須重新載入，後者待任一同步表下一次寫入)：於下一次輪詢成功、再次連線、`missed` 或收到廣播時再做，連續未完成者逐輪拉長間隔(至多隔 32 次輪詢，約 64 秒，見〈Adding tables at run time〉)。`getServerMethods` 於成功時才呼叫，仍恰一次。須配合：以該 error 事件判定為無法連線而自行重建前端者，可改為等待：首次失敗後於下一次輪詢成功(約每 2 秒一輪)即再取，惟該請求懸置而無回覆時，至通訊物件逾時後才再取。
* **同步表取資料未得到伺服端之回覆者自動再取**(原須待再收到該表之同一時間戳，即至任一同步表下一次寫入)：時機與間隔同上，伺服端多收到 `[sys:getFuncList]`、`[sys:getTableTags]` 與未取得之表之 `select`，同一時間戳仍在途之其他表不重送；首次取得時間戳期間已由廣播取資料而仍在途，或伺服端已拒絕之表，亦不因時間戳之回覆重送(原重送一次)；持續未得到回覆者每次再取仍各發一則 error 事件。伺服端已回覆而拒絕者不因此再取。使用端以未保留 `this` 之函數替換 `select` 之表不在自動再取之列，維持原行為。無權取得時間戳之前端亦不會因此取得該表(仍待任一同步表下一次寫入)，惟有表未得到回覆者，其後伺服端多收到 `[sys:getFuncList]` 與 `[sys:getTableTags]` 各一次，該前端多得一則 `permission denied`。須配合：以呼叫次數或 error 則數為判斷者改寫。
* **`getServerMethods` 所給之物件可能於其後增加函數**(伺服端 `addTables`，或重新啟動後函數較多)，並發出新事件 `addServerMethods`，見〈Adding tables at run time〉。須配合：複製該物件者改為保留原物件。
* **新增之 error 事件**：`{ msg: 'can not bind server method', err, name }`(新函數名與使用端自行加於該物件之成員衝突)。
* **`mode` 為 `syncFuncs` 之廣播保留為本套件自用**。須配合：自行廣播此值者改名。

由下層 w-serv-broadcast 1.1.91 帶入(晚於 1.1.103)：
* **輪詢之輸入多一鍵 `mark`**(判斷廣播是否遺失之記號)，回覆可能含 `mode` 為 `mark` 之一則，不以 `broadcast` 事件發出。須配合：自寫通訊物件或測試替身而逐鍵比對輪詢輸入者改寫。

由下層 w-serv-broadcast 1.1.90 帶入：
* **同時在線之前端數預設至多 10000**(原無上限)。須配合：超過者以 `opt.maxClients` 調大。
* **`clientId` 限 1 至 128 個 UTF-16 碼元**(JavaScript 之 `length`)：前端於通訊物件自訂之 `clientId` 超過者改用隨機值。須配合：自訂較長識別碼者縮短。
* **token 限 16384 個 UTF-16 碼元**(JavaScript 之 `length`)，超過者每次請求皆被拒絕。須配合：不把大量資料放入 token。
* **`clientEnter`、`clientLeave` 與 `getClients()` 之 `data` 只有 `{ clientId }`**。須配合：由其中取其他欄位者改由自己之資料取得。
* **伺服端停止時，在途之輪詢得 `[sys:polling] stopped`**；驗證期間離線又重新進入者，該輪被拒絕，下一輪照常。

輪詢之 `clientId` 歸屬：
* **公開輪詢時，匿名放行之 `clientId` 可由其後送達之有身分者之輪詢直接接用**(原被拒約 10 秒且期間之廣播遺失)。前端首輪 token 未備妥者不必改。
* 因此，匿名前端之 `clientId` 為他人所知而被有身分者接用時，原前端被拒且收不到廣播，重建前端(新 `clientId`)即恢復。須配合：依賴「匿名與有身分者互不可用同一 `clientId`」者，改設 `sysFuncsPublic: ['[sys:getFuncList]']` 使匿名不能輪詢。
* 換身分而 `clientId` 未變者仍被拒絕至舊綁定解除(時間見〈Data channel: system functions〉)，建議重建前端(新 `clientId`)。
* 本套件不再於傳入之事件物件掛 `clientLeave` 監聽。須配合：以監聽數判斷本套件狀態者改寫。

### 診斷輸出與遮罩改用 wsemi 之共用模組
診斷輸出與遮罩改用 wsemi 1.9.31 之共用模組(`getDiag` 等，不再有本套件自寫之 `src/getDiag.mjs`；不留舊版相容)，對外行為變化如下，使用端須配合之處標「須配合」：
* **遮罩字樣由 `[token]` 改為 `***`**(`funLog` 之 `detail`、`logDetail` 之輸出)：以字串比對 `[token]` 者須改。**須配合**：下游 w-serv-hapi 之 JSDoc 字樣(`WServHapiClient.mjs`、`WServHapiServer.mjs`)與其 `unit-optDoc` 須同步。
* **遮罩範圍擴大為憑證**：除 `opt.getToken` 所得之 token 外，網址帳密、`password`／`secret` 等憑證鍵名之值亦遮罩；鍵名含 `token` 者之值整體遮罩不看內容(原即如此)。長度不足 4 字元之 token 不遮(原不設下限)。
* **預設摘要 `{ hook, errType, errCode }` 之規則改為白名單**：`errType` 僅內建錯誤類別名(使用端自訂之類別名一律為 `Error`，原列出建構子名稱)；`errCode` 僅 wsemi 之系統與 Node 具名代碼(原為 `E…`、`ERR_…` 樣式與整數；現不收整數與任意樣式之字串，`EAI_AGAIN` 等具名代碼則收)。
* **細節拷貝改為 wsemi 之 `maskDiagCopy`**：副本之原型為內建(不再沿用使用端原型)，不執行 `Proxy` 陷阱(可偵測時)，`Map`／`Set` 複製並遮罩，循環參照以 `[Circular]` 代替，超過 20,000 字元之字串截斷並接 `…(len=原長)`；`funLog` 回傳之一般 thenable 不再被呼叫 `then`(僅原生 Promise 標記為已處理)。
* **對外之錯誤值遮罩憑證與 token**：`error` 事件之錯誤引數、前端請求之 reject 值(伺服端回覆之 error 訊息、通訊層錯誤、`getToken` 之拋錯)、伺服端回給遠端之 `{ state: 'error', msg }` 含憑證或 token 者改為遮罩後之副本(Error 保留類別與 `code`)，不含者原樣(身分不變)；原即依契約「原錯誤值原樣交出」者，現僅含秘密時有異。進行中請求之 token 保留至請求結束，不被近期 128 個之上限淘汰。
* 選項 `logDetail`、`funLog` 給錯者之處置已於上一節改變：不再拋錯，改取預設。

## Upgrade Notes
使用端須配合之處：
* **相依 `wsemi` 升為 `^1.9.96`(其 `isfun` 改以 `typeof` 判定)，一般用法不受影響、無須改碼**：函數類之設定(回調函數、通訊物件之方法、`kpOrm` 各表之 `on`、`kpFunExt` 之值等)仍不接受已撤銷或讀取即拋錯之 `Proxy` 與 async generator 函數(`async function*`)。僅下列少見值之處置改變：陷阱拋錯但可呼叫之函數 `Proxy`、帶自訂 `Symbol.toStringTag` 之函數改為接受；`$fapi` 末參數為 `has` 陷阱拋錯之物件者改作一般資料參數送出(原 reject)；`kpOrm` 為深層陷阱或原型鏈逾 1000 層者改為拋 `invalid opt.kpOrm: must be a readable object when opt.useDbOrm is true`。
* **新選項 `onTrace`(前端與伺服端)，無破壞性變更**：選用，未給時行為不變；相依升為 `w-serv-broadcast ^1.1.14`、`w-sync-webdata ^1.1.10`、`wsemi ^1.9.30`，無須改設定。
* **新選項 `logDetail`、`funLog`(前端與伺服端)，預設不輸出錯誤原文**：前端回調函數於停止後才拋錯時，`console.error` 原輸出 `(標籤, 錯誤本身)`，現預設只輸出 `(標籤, { hook, errType, errCode })`；需要原輸出者設 `logDetail: true`，或以 `funLog` 取得完整細節。事件、回傳值與 reject 內容不變；既有部署不必改設定。
* **新選項 `sysFuncsPublic`，預設三者皆公開(與升級前行為相同，既有部署不必改設定)**：已發布之前端元件其輪詢不帶 token，預設收緊會使其即時同步失效、未登入頁(如 w-web-sso 登入頁)不可用；框架預設多為放行，使用方須自行設定。與舊前端元件(輪詢輸入恰為 `{ clientId }`)組合時，綁定、同步、輪詢皆正常，該輪詢不反查。
* **建議**：使用端將前端改用本版元件(輪詢帶 `__sysToken__`)的同一版本中，將伺服端設為 `sysFuncsPublic: ['[sys:getFuncList]']`，使無身分者取不到同步表時間戳與廣播；此嚴格設定下，`[sys:getTableTags]`、`[sys:polling]` 須 `getUserIdByToken` 得非空字串，否則 `permission denied`，且未帶 token 之舊前端元件被拒絕(空身分)。
* **未登入須能進登入頁者(如 w-web-sso)**：維持預設，或顯式列出 `['[sys:getFuncList]', '[sys:getTableTags]', '[sys:polling]']`；若採嚴格設定，前端會因輪詢被拒絕而無法綁定 `$fapi`，伺服端會見到 error 事件(`func` 為 `[sys:getTableTags]`，或 `msg` 為 `[sys:polling] permission denied`)。
* **前端輪詢亦帶 token**：`getToken` 於輪詢亦被呼叫(建構後立即一次，其後約每 2 秒一次，每輪重新取得)；伺服端對帶 token 之輪詢每輪多一次 `getUserIdByToken`(快取與撤銷延遲之取捨由使用方決定，本套件不快取)。
* **相依 w-serv-broadcast 升為 `^1.1.11`**：輪詢由其 `verifyPolling` 與前端 `getToken` 鉤子驗證，資料通道對運作中之輪詢只略過；`execute` 監聽器仍為廣播與資料通道各 1 個。
* **`getUserIdByToken` 即驗證身分之步驟**：須完整驗證(token 有效、本系統使用者存在且啟用、部署方授權)，不可只解碼或只查 id；拒絕以 reject 表達。
* **輪詢之 `clientId` 歸屬**：不同身分輪詢同一 `clientId` 被拒絕；前端登出再以他人登入時，若 `clientId` 未變(通訊物件上自訂 `clientId` 或未重建前端)，輪詢被拒絕至舊綁定解除(通常約 10～12 秒，其間另有其他前端進出時約 13 秒，反查很慢而前端曾短暫離線者可能更久)，重建前端(新 `clientId`)則無此延遲。
* **相依 w-serv-broadcast 升為 `^1.1.84`：前端建構後立即輪詢一次**(於建構子回傳後之計時器階段發出，其後照約 2 秒之週期)，`openOnce`、取函數清單與資料同步早約一個週期；**監聽須於 `new` 之後同步掛上**。首輪即呼叫 `getToken`，故**建構時 token 須已可取得**(例如登入後才建構，或使用 w-serv-hapi 之 `useWaitToken: true`)，或 `getToken` 回傳於 token 備妥時才 resolve 之 `Promise`(首輪即等候其結果，期間不另發輪詢；等候逾 `opt.tokenTimeoutMs` 者該輪失敗，下一輪重新呼叫)，否則首輪帶空字串：伺服端拒絕空身分者(嚴格設定，或 `getUserIdByToken` 對空字串 reject)拒絕該輪並發出一則 `[sys:polling] error`，下一輪起帶 token 即放行；伺服端公開輪詢且 `getUserIdByToken` 對空字串得空字串、對有效 token 得非空 userId 者，首輪匿名放行，下一輪帶 token 即放行並改綁為該身分，其間之廣播照常取得；`getUserIdByToken` 恆回空字串者(如 w-web-sso)不受影響。
* 未變：表操作與 `kpFunExt` 之空 userId 語意(交 `authorizeExec` 或函數自行把關)。

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-serv-webdata/WServWebdataServer.html).