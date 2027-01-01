# 規則帳本:設定錯誤、事件、診斷與不可讀之值

本檔為 `rulebook.md` 之分冊(2026-12-26 起,只搬移),總說明與〈分冊索引〉見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依〈分冊索引〉找到所在之檔.

### R2 設定錯誤於建構任何元件之前拋錯,不留副作用

- 規則:
  - WServWebdataServer 先以 `parseOpt` 解析並檢查全部設定,通過後才依序建構 WSyncWebdataServer → WServBroadcastServer → Exec → Sync(execute 監聽器之順序須廣播先於 Exec).設定錯誤時:不擴充傳入之事件物件、不註冊監聽、不寫時間戳檔、不呼叫使用端 genTag、不在使用端 kpOrm 掛監聽.建構使用 parseOpt 之結果(陣列為快照),不重讀原始 opt.
  - 檢查內容:未指定 useDbOrm(非布林)卻給了 operOrm、tableNamesExec、methodsExec、authorizeExec、kpOrm、tableNamesSync 任一者;`useDbOrm=true` 時 operOrm、authorizeExec 須為函數,tableNamesExec 須為陣列,kpOrm 須為可讀之物件,methodsExec(未給或 null 取預設 select/insert/save/del)、tableNamesSync 有給須為陣列,三份清單之元素須為非空字串;同步啟用時各同步表須在 kpOrm 中且有 `on` 函數,並須在 tableNamesExec 中且 methodsExec 含 select(只認經授權之表操作,kpFunExt 提供之 select 不算);getUserIdByToken 有給須為函數;fpTableTags 有給須為非空字串;kpFunExt 有給須為一般物件(`isobj` 且 `isPlainObj`:類別實例與以其他物件為原型者,其原型上之函數不會被走訪,接受即靜默遺失;模組命名空間物件 `isPlainObj` 為真,故併用 `isobj` 拒絕)、其值皆須為函數(走訪以 `Object.keys` 取自有可列舉之字串鍵,每鍵只讀一次並存入無原型之快照,其後只用快照;讀取拋錯者同非函數,訊息不帶原錯誤;不以 lodash 之 `each` 走訪,其以數字 `length` 鍵判為類陣列而改走索引,其餘鍵靜默遺失);sysFuncsPublic 有給須為陣列且元素須為三個系統函數名之一(R16,與 useDbOrm 無關);函數名規則見 R5.明示 `useDbOrm:false` 時不檢查資料通道與同步之設定.`opt` 本身須為一般物件(類別實例、陣列、字串、函數等拒絕).
  - 讀法:兩端之選項一律經 wsemi `getOptReader` 所建之 `rd` 讀取,每鍵於建構時恰讀一次(鍵與順序見各檔之 `OPT_KEYS`,業務鍵在前、診斷鍵在後),存取器拋錯者同無效,原錯誤不外拋.上列「給了而無效即拒絕」之鍵(前端為 getToken、getServerMethods、recvData)用 `rd.strict` 或 `readRequired`、`readList`、`readNames`(表名與方法名清單).
  - **取預設之鍵**(2026-12-24,K3):伺服端 genTag、checkTimeoutMs、maxClients、onTrace、logDetail、funLog;前端 tokenTimeoutMs、四個 `get…` 回調、onTrace、logDetail、funLog.給了而型別不對或讀取拋錯者視為未給、不拋錯;`opt.debug` 恰為 `true` 時由 `rd` 提示一則(`[w-serv-webdata <函數名>] invalid opt.<鍵>: must be <說明>, using default <預設>`,每行程每鍵一次,不含傳入之值;有給有效之 funLog 者只交給它,否則 `console.warn`).
  - **`useDbOrm` 不為 `true` 時之 `tableNamesSync`**(2026-12-30):仍決定 `[sys:getTableTags]` 所回傳表名之範圍,以 `readNamesLoose` 讀取——建構時取副本(其後改動原陣列不影響);不是陣列、讀取或複製拋錯者視為未給,不是非空字串之元素略過;不拋錯亦不提示(README 載明給錯者無作用).
  - 訊息格式(2026-12-24 起):型別或格式錯誤一律 `invalid opt.<對外參數名>[<索引或鍵>]: must be <說明>`,不含傳入之值,條件寫在說明內(例如 `invalid opt.operOrm: must be a function when opt.useDbOrm is true`、`invalid opt.useDbOrm: must be a boolean when opt.<鍵> is given`、`invalid opt.kpOrm[<表>]: must be an EventEmitter`、`invalid opt.genTag: must return a non-empty string`);kpOrm 之 `on` 於註冊時拋錯者為執行期異常,訊息 `kpOrm[<表>] can not listen to change events`;函數名衝突用描述式(見 R5).
  - 執行期異常(使用端 genTag 拋錯或回傳非非空字串、kpOrm 之 on 拋錯):Sync 先算時間戳並檢查,再逐表掛監聽並註冊 changeTableTags(任一失敗即移除已掛者),全部成功才寫時間戳檔;WServWebdataServer 之 try/catch 依序 clearBroadcast、clearSync(見 R13).此時傳入之事件物件已被擴充,文件註明不可再以同一事件物件重建.
  - 建構完成後之 genTag(kpOrm 發出 change 時呼叫):拋錯或回傳非非空字串(含 Promise)者,不拋回發出 change 之處,以內建產生器(`src/genTagDef.mjs`)之值照常推播並發 error 事件 `{ msg:'genTag error', err }`(`WServWebdataServer` 之 `genTagSafe`;回傳之 Promise 另接拒絕).建構期之檢查用未包裝之 genTag.
- 單一擁有者:資料通道之規則在 Exec 之 `parseOpt`;同步之規則在 Sync 之 `checkOpt`(同步是否啟用亦由其回傳);跨兩者之規則(useDbOrm、kpOrm、tableNamesSync 型別、同步表須有 select)與 fpTableTags、genTag、maxClients、onTrace 在 WServWebdataServer 之 `parseOpt`,其中同步表之檢查為 `checkTablesSync`,函數名之檢查為 Exec 之 `checkFuncNames`(兩者執行中加入資料表時共用,R31);必填鍵與陣列鍵之讀法在 `src/readOpt.mjs`(`readRequired`、`readList`、`readNames`、`readNamesLoose`);`kpFunExt` 之走訪與快照在 Exec 之 `readFuncs`.Exec、Sync 建構時仍呼叫自己的檢查函數(同一函數,非重寫).
- 盤點:`git grep -n "throw new Error" -- src`;`git grep -n "parseOpt\|checkOpt" -- src`;`git grep -n "clearBroadcast" -- src`;`git grep -n "getOptReader(" -- src`(5 處:兩端建構子、Exec,與 addTables 之輸入 2 處,R31);`git grep -nE "\bopt\.[a-zA-Z]+" -- src` 之可執行行應只有內部參數(選項不直接讀 opt).
- 站點:上列各檢查(已套);`src/WServWebdataServerSync.mjs` checkOpt 之 `if (!iseobj(kpOrm)) return false`(刻意不套:kpOrm 為內部函數之一般參數,空物件代表無同步事件物件而不需同步,業主裁示);instWConverServer 不具所需函數而沒有自有可列舉鍵者(未給、非物件、空物件)改建 evem(判定見 R57;刻意不套:既有設計,有 log〔webdata-run01 起經 `diag`,時機不變,R18〕,w-sync-webdata 1.1.7 與 w-serv-broadcast 1.1.8 之伺服端仍同型;evem 可作不連線之伺服端,與前端不同,見 R12 ⓪);instWConverServer 須有 emit、on 與 off 函數(已套;2026-12-24 起 emit 亦驗為可用之函數,原只查鍵存在而於擴充傳入物件之後才由下層拋錯;off 供 w-serv-broadcast 之 clearBroadcast 移除監聽,缺者原會於停止或建構失敗之 catch 內拋 TypeError,後者蓋掉原錯誤並略過 clearSync;w-serv-broadcast 1.1.8 起其伺服端亦於建構時、副作用之前檢查同三者,但本套件先建構之 WSyncWebdataServer 已擴充傳入之物件,故本套件之前移檢查仍必要).
- 測試:`test/unit-WServWebdataServer.test.mjs`〈設定錯誤於建構任何元件之前拋錯且不留副作用〉(以建構前後比對自有鍵、方法參照、execute 監聽數、計時器數、使用端 ORM 監聽數、既有時間戳檔內容,並斷言 genTag 0 次)、〈資料同步〉;`test/unit-authorizeExec.test.mjs`〈建構檢查〉;`test/unit-optDefaults.test.mjs`(取預設之鍵、提示、每鍵讀一次、`opt` 與 kpFunExt 之型別);`test/unit-genTag.test.mjs`(建構完成後之 genTag).

### R8 回應必送出一次,事件監聽器不可 reject

- 規則:依 w-conver-hapi 契約(2.1.7 之 `WConverhpServer.mjs:681` @returns;2.1.6 為 :663),execute 監聽器為同步函數;各分支皆 settle pm(例外:廣播運作中之 `[sys:polling]` 由 w-serv-broadcast 以 verifyPolling 非同步結算,execFun 只略過、不回應、不回傳 pm,R17 ⑤);先 settle 再發事件(伺服端一律經 Exec 之 `emitErr`);同一次失敗恰一則事件;本套件之 error 事件一律經 wsemi `evEmit`(隔離監聽者之拋錯).
- 伺服端資料通道之 error 事件全集:getUserIdByToken 之拒絕或逾時為其拒絕值本身;其餘為 `{ msg, func[, err] }`,`msg` 為 `invalid userId: must be a string`、`permission denied`(系統函數無身分)、`authorizeExec error`、`operOrm error`、`kpFunExt error`、`can not execute function`;另有 `{ msg:'genTag error', err }`(R2).**不發事件者**:非 Error 之拒絕值、授權未放行、不在清單之函數、find 不合白名單、協定鍵缺漏、token 過長(後四者遠端可任意觸發,事件數不得由遠端決定).
- 單一擁有者:Exec 之監聽器與 execFun;前端之 `emitError`.
- 盤點:`git grep -n "on('execute'" -- src`;`git grep -n "\.emit('error'" -- src`(應為 0);`git grep -n "err.message" -- src`(應為 0);`git grep -nE "^\s*emitErr\(" -- src/WServWebdataServerExec.mjs`(8 處).
- 站點:Exec 之 execute 監聽器(已套);前端各 error(已套).
- 測試:〈execute監聽器之契約〉2 條;「reject undefined時仍回應error而不懸置」;`test/unit-checkFun.test.mjs`(每案斷言事件之則數與內容;〈error事件之各站點〉逐處觸發 8 個站點並釘住站點數);回應先於事件由 `test/tools/serverHarness.mjs` 之 `waitReply` 對凡以 `send` 派發之案一律檢查.

### R18 診斷輸出與遮罩(依主控 dspec〈診斷輸出與遮罩〉;實作與規則帳本在 wsemi R-DIAG-01)

- 依據:跨套件規格 `主控跨套件規格〈診斷輸出與遮罩〉`(D1 單一實作、D2 預設不輸出資料值、D3 對外錯誤值不含憑證、D4 永不拋錯且有界、D5 共用語料;裁定 Q1～Q4、P1～P9)與 wsemi `sgud/rule/rulebook_diag.md` R-DIAG-01(wsemi 1.9.31 起;帳本在 wsemi,**本套件不重述其內容,也不得另寫等價實作**).來由:Gitea issue #12(2026-10-28 webdata-run01,原各套件自寫 `src/getDiag.mjs`)→ 排程第 161 項抽成 wsemi 共用(本套件 2026-10-29 mig-webdata 遷移,舊自寫 `getOptLog`／`getDiag`／`getBriefErr`／`cpDetail`／`maskStr`／`swallow` 全刪,`genTokenBook` 留本套件).
- 規則(本套件須做到的,細則以 wsemi 為準):
  - ①診斷輸出一律經 wsemi `getDiag` 之實例(`src/genDiag.mjs` 的 `genDiag(optLog, book)`);src 內不直接呼叫 console(`unit-diaglog`〈盤點〉自動檢查),不得另寫遮罩或摘要.
  - ②本套件只宣告:`secrets`=token 簿(`book.secrets()`,即 `getDiagSecrets({ values })`,近期 128 個＋進行中請求之 token;伺服端只收反查得非空身分者,⑤)、`safeKeys: ['hook', 'fn', 'reason']`(後二者供啟動提示,R27);不宣告 `codes`／`types`／`nested`／`patterns`／`paths`(無儲存路徑與帳號).
  - ③外來值(後端函數、授權函數、`getUserIdByToken`、通訊層、使用端回調所給之拒絕值或拋錯)於站點經 `diag.err`(事件、reject、throw)或 `diag.mask`(回給遠端之 `msg`);**本套件自身以固定詞彙組成之拒絕值不包**(固定字串經遮罩挖空會反推短 token;前端 `msgStop`、伺服端 `ownMsgs`〔`permission denied`、`invalid find[…]`〕與直接回應之固定字串〔`can not find function` 等〕例外).`data` 等呼叫端自身之輸入不在規則內.
  - ④`isErr` 換為 `level`(`'error'`=console.error;其他任何值=console.log);label 只用固定字串字面值,safe 之鍵限 `safeKeys`.
  - ⑤token 之記錄時點與保留:
    - 前端:`executeShell` 取得 token 後即 `book.hold(token)`,`finally` 釋放(X54);輪詢之 token 於取得後 `book.note(v)`(`genPollToken` 之 `toToken`,R59).
    - 伺服端(2026-12-25 改;原為收到即記錄):**`getUserIdByToken` 得非空身分之後**才列入 token 簿——資料通道為 `book.hold(token)` 並保留至請求結束(`finally` 釋放,X54,不得改為只 `note`),輪詢關卡為 `book.note(token)`(其後同步結束,無須保留).反查失敗、逾時、型別不符、空身分者自始至終不列入.理由:共用清單作用於全部使用者之訊息,其內容須來自已確認之身分.
    - 該次請求自己之回應與事件在任何時點皆遮住自己之 token:取得 token 後以 `genOwnMask(diag, token)` 建該次之遮罩 `own`(先套共用者,再套只含該 token 之遮罩;**先後不得對調**,對調後共用者之完整值可能認不出),其後之站點一律用 `own.mask`／`own.err`,不用 `diag.mask`／`diag.err`;成功而無須遮罩之請求不建立只含該 token 之遮罩,有須遮罩者每次請求恰一份(以建立次數驗).代價:自己之 token 包含某共用 token 時,自己之回應留下自己 token 之殘段(接受).
    - 不用 `diag.with({ values: [token] })`:其每次把共用清單併成新的一份,使整份比對器隨每次失敗之請求重建.
    - 共用清單之成員(近期與進行中之聯集)未增減時,`book.secrets()` 沿用同一份凍結物件(比對器以其身分快取):同一 token 重複請求、請求結束而仍在近期清單者皆不換份.
  - ⑥選項 `logDetail`、`funLog` 由 `genDiag.mjs` 之 `checkOptLog(rd)` 讀取,型別不對者視為未給、取預設(R2〈取預設之鍵〉;2026-12-24 前為拋錯);其回傳之固定快照交給 wsemi `getDiag`.選項給錯之提示由 wsemi `getOptReader` 輸出,不經 `getDiag`,只含鍵名與種類描述.
  - ⑦遮罩字樣 `***`(原 `[token]`);長度不足 4 之 token 不遮(wsemi reject 清單門檻);回遠端之 `msg` 為再過一層(後端連線帳密由 ORM 層 `diag.err` 負責).
- 單一擁有者:wsemi `getDiag` 等 8 函數;本套件之宣告 `src/genDiag.mjs`(`checkOptLog`、`genDiag`、`genOwnMask`)、`src/genTokenBook.mjs`(token 簿,含 `note`／`hold`／`list`／`secrets`);呼叫站點見下表.
- 盤點指令(repo 根):
  - `git grep -n "console" -- src`,可執行行必須為 0(自動檢查:`unit-diaglog`〈盤點: src內診斷輸出之出口〉).
  - `git grep -n "diag(" -- src` → 診斷出口站點(Client 1、Server 3,自動檢查:label 為字串字面值).
  - `git grep -nE "reject\(|throw |evEmit\(|state: 'error'|(diag|own|genOwnMask\(.*\))\.(err|mask)" -- src` → 對外錯誤值站點全集,逐行對下表.
- 站點全集(2026-10-29 mig-webdata,HEAD `62bbd97` 之後;`src/` 可執行 console 0 處):

| # | 站點 | 值之來源 | 處置 |
|---|---|---|---|
| 1 | `WServWebdataClient.mjs` `emitError`(回調拋錯或拒絕、`updateTableTags` 拒絕、openOnce 流程拒絕)→ `evEmit(…'error', [toOut(err)])` | 外來(使用端回調、w-sync-webdata、通訊層) | `diag.err`(經 `toOut`) |
| 2 | 同上 `failHook` 停止後拋錯或拒絕 → `diag(label, { hook, ...diag.brief(err) }, () => err, 'error')` | 診斷出口 | wsemi `getDiag`:level `'error'`、safeKeys `['hook', 'fn', 'reason']`、detail 經 `maskDiagCopy` |
| 3 | 同上 `executeShell` getToken 拋錯／reject → `throw diag.err(err)` | 外來(使用端回調) | `diag.err` |
| 4 | 同上 `executeShell` 等 token 期間停止 → `pm.reject(msgStop)` | 固定詞彙 | 原樣 |
| 5 | 同上 `execute` 回覆 `state≠success` → `pm.reject(toOut(res))` | 外來(伺服端回覆之 msg) | `diag.err` |
| 6 | 同上 `execute` 拒絕(同步拋錯者轉為拒絕,走同一出口) → `pm.reject(toOut(err))` | 外來(通訊層);中止之 reason 為 `msgStop`(固定,`toOut` 例外) | `diag.err`(`msgStop` 原樣) |
| 7 | 同上 `refreshTable` 缺表／select 非函數 → `pm.reject('can not find table operations'／'can not find table operation select')` | 固定詞彙 | 原樣 |
| 8 | 同上 `refreshTable` 停止 → `pm.reject(msgStop)` | 固定詞彙 | 原樣 |
| 9 | 同上 `refreshTable` select 拒絕 → `input.pm.reject(toOut(err))` | 外來(select 可被使用端替換) | `diag.err` |
| 10 | 同上建構期 `throw new Error('…')`(通訊物件檢查、`invalid opt.*`、AbortController);`build` 之 catch → `throw diag.err(err)`(通訊物件之 `on` 等所拋) | 固定詞彙;外來 | 原樣;`diag.err` |
| 11 | `WServWebdataServer.mjs` `diag('instWConverServer is not an effective object, …')`;啟動提示 `diag('[w-serv-webdata] no verification is set, …', { fn, reason }, undefined, 'warn')`(R27);讀取 `kpOrm` 各表之實體而拋錯 `diag('[w-serv-webdata] can not read opt.kpOrm', { ...diag.brief(err) }, () => err, 'error')`(`recvErrOrm`,交給 Sync 之 `checkOpt`);執行期 genTag 失敗 → `evEmit(…'error', [{ msg:'genTag error', err: diag.err(err) }])` | 診斷出口 3 站,標籤皆為固定文字(level 依序為預設 log、`'warn'`、`'error'`);讀取所拋之值與事件之 err 為外來 | wsemi `getDiag`(前兩站無 detail,第 3 站之 detail 經遮罩);`diag.err` |
| 12 | 同上建構期 `throw new Error(…)`(非 EventEmitter 等) | 固定詞彙 | 原樣 |
| 13 | 同上建構失敗之 catch → `throw diag.err(err)` | 混合(使用端 `genTag`／`kpOrm.on` 之外來值＋固定詞彙 Error);建構期 token 簿為空,僅套通用憑證樣式 | `diag.err`(不含憑證者原樣,身分不變) |
| 14 | `WServWebdataServerExec.mjs` `buildFuncs` → `Promise.reject(ownMsg('invalid find[…]'／'permission denied'))` | 固定詞彙(`ownMsgs` 登錄) | 原樣(`maskResult` 不遮) |
| 15 | 同上 `execFunCore` 固定回應 `invalid func`／`invalid token`(含過長)／`invalid input`／`invalid input: must be an array with at most 1000 elements` | 固定詞彙 | 原樣 |
| 16 | 同上 `getUserIdByToken` 拒絕 → Error 與逾時回固定 `permission denied`,非 Error 為 `own.mask(err)`;＋ `emitErr(own.err(err))`;結果型別不符 → `permission denied` ＋ `emitErr({ msg:'invalid userId: must be a string', func })` | 外來(使用端回調) | 固定詞彙或 `own.mask`(回遠端)、`own.err`(事件) |
| 17 | 同上 `permission denied`(系統函數無身分)→ `{ msg:'permission denied' }` ＋ `emitErr({ msg, func })` | 固定詞彙＋`func`(呼叫端輸入,屬 data 類) | 原樣 |
| 18 | 同上函數不在清單 → `can not find function` | 固定詞彙(不回顯所送之名稱) | 原樣 |
| 19 | 同上函數結果:authorizeExec、operOrm 之 Error → 固定訊息(`kpStageMsg`)＋ `emitErr({ msg:'<階段> error', func, err: own.err(err) })`;表操作與系統函數之未標記階段之 Error → `can not execute function` ＋ `emitErr({ msg, func, err: own.err(r.msg) })`;其餘 → `pm.resolve(maskResult(r, own))`(非 Error 之拒絕值、kpFunExt 之拒絕值),kpFunExt 之 Error 另 `emitErr({ msg:'kpFunExt error', … })` | 外來(後端、使用端);X62 高嚴重度 | 固定詞彙或 `own.mask`(`state≠success` 者;成功之資料不遮;`ownMsgs` 不遮);事件 `own.err` |
| 20 | 同上呼叫層拋錯(參數展開等)之 catch → `can not execute function` ＋ `emitErr({ msg, func, err: own.err(err) })` | 外來文字只進事件 | 固定詞彙;`own.err` |
| 21 | 同上 `execFun` 收尾之 catch → 同 #20,用 `req.own.err`(取得 token 之前為共用之 `diag`) | 同上 | 同上 |
| 22 | 同上 parseOpt／建構期 `throw new Error(…)` | 固定詞彙 | 原樣 |
| 23 | `genPollingGate.mjs` `verifyPolling` 內反查拋錯／reject／逾時 → `throw genOwnMask(diag, token).err(err)`(w-serv-broadcast 以之發 `[sys:polling] verifyPolling error` 事件) | 外來(使用端回調) | 先 `diag.err`,再遮該次之 token |
| 24 | `genPollingGate.mjs` 回傳之描述字串(`stopped`／`empty userId`／`clientId belongs to another userId`／`invalid token`／`invalid userId: must be a string`) | 固定詞彙 | 原樣 |
| 25 | `WServWebdataServerSync.mjs` `throw new Error('invalid opt.kpOrm[…]: must be an EventEmitter'…)`、`throw err`(回滾後重拋上列固定 Error);讀取 `kpOrm` 各表之實體或其 `on` 而拋錯者亦拋前者,原錯誤只交給 #11 之第 3 站 | 固定詞彙 | 原樣 |
| 26 | 結果物件之逐筆 `err` | 本套件無此類結果物件 | 不適用 |
| 27 | `WServWebdataServer.mjs` `callUser` 之 catch → `throw diag.err(err)`:只包使用端程式(交給 Sync 之 `genTag`;首次有同步表時呼叫通訊物件之 `on` 註冊 `changeTableTags`) | 外來(使用端程式) | `diag.err` |
| 28 | 同上 `addTables`、`addTablesCore`、`checkRunning` 與其所呼叫之檢查所拋者 | 固定詞彙 | 原樣(`addTables` 不另以 catch 遮罩:執行期之 token 簿有值,整體遮罩會挖空固定訊息) |

- 範圍外(下層,見 README〈Diagnostic output〉):w-serv-broadcast 輪詢 `getToken` 失敗之 `{ msg:'[sys:polling] error', err }` 事件之 `err`、無 `error` 監聽者時之 `console.error`;wsemi `evEmit` 監聽器拋錯之 `console.error`.
- 測試:`test/unit-diaglog.test.mjs`(接線:選項檢核、預設摘要、funLog、logDetail、事件契約、伺服端固定文字、`genTokenBook` 含 `hold`／`secrets`、盤點)、`test/unit-diagmask.test.mjs`(對外錯誤值之站點:前端 7 條〔含 select 被替換、固定詞彙原樣、X54〕、伺服端 12 條〔含 X62、execFun 收尾、不可讀之輸入、建構失敗、輪詢、固定詞彙、X54 二條、Exec 直接建構〕、〈只有反查得非空身分之token列入共用之遮罩清單〉35 條〔兩個入口 × 五種未得身分之結果、反查進行中、有效 token 之留存與淘汰、有效身分輪詢他人之 clientId 被拒、兩層遮罩之先後、自己之 token、共用遮罩器與自己之遮罩之建立次數〕)、`test/unit-diagcorpus.test.mjs`(共用語料 `wsemi/src/_diagCases.mjs` 之適用子集,14 案,不適用者與理由見檔頭)、`test/api-diaglog.test.mjs`(真 HTTP,埠 9008~9011,第 4 條 X62 經 `WConverhpClient` 取回原始回覆)。
- 測試要點:敏感值用 `util.inspect({ showHidden: true, customInspect: false })` 完整傾印比對;形態類案不在本套件重寫(先入 wsemi 語料再修實作);站點接線案須「修前紅(舊版原樣交出外來值)、修後綠」並過變異(漏包一個站點、誤包固定詞彙、`hold` 改 `note`、提前釋放、兩層遮罩對調、`maskResult` 不遮).進行中請求之 token 是否保留,須以**他人**之回應與事件驗:該請求自己者另由其自己之遮罩遮住,分辨不出.
- 修前紅與變異:見 `主控任務 20261029002013 之〈mig-webdata-修正報告〉`.

### R20 不可讀之值與判斷函數之連動(wsemi 1.9.69 起判斷函數對不可讀之值回 false 而不拋錯;1.9.96 起 isfun 以 typeof 判定)

- 依據:wsemi 1.9.69(排程第 492 項第 8 批,wsemi 帳本 `sgud/rule/rulebook_judge_nothrow.md` R-JUDGE-NOTHROW-01:`is*` 對任何輸入不拋錯,型別無法判定回 `false`;`haskey` 之 `in` 判斷拋錯回 `false`;`iseobj` 之可列舉鍵走訪拋錯回 `false`;`cstr` 對函數類之已撤銷或全陷阱拋錯之 Proxy 回 `''`,其餘不可讀者仍拋)與 dspec〈輸入參數之檢測機制〉§5.3 C2;來由為連動之跟跑(`unit-diagmask` 之 Proxy 案轉紅,2026-11-19 swd492i).2026-12-03 wd844(排程第 844 項):wsemi 1.9.96 之 `isfun` 改為 `typeof v === 'function'`(第 836 項),不讀標籤、不觸發陷阱,**已撤銷之函數 Proxy 與 async generator 函數由 `false` 變 `true`**;依 dspec〈輸入參數之檢測機制〉§3.6 F1、§4 V11「讀取拋錯即無效」處置(函數之判定見 R21).「不可讀之值」指已撤銷之 Proxy、陷阱拋錯之 Proxy、`Symbol.toStringTag` 取值即拋錯之物件.
- 規則:
  - ①本套件**不倚賴判斷函數之拋錯或回 false 成立防線**:凡「不可讀之值須走失敗通道(拒絕或拋錯)」者,於站點以 wsemi `chkReadable`(可讀性探針之單一擁有者,不另寫等價實作)明確判定(函數站點經 wsemi `isCallbackFun`,R21);不可讀者依該站點**原失敗通道**回固定訊息(不帶值).本套件原自寫之 `src/probeReadable.mjs` 已刪(2026-12-03,wsemi `chkReadable` 涵蓋其用途;不留相容層,原則 14).
  - ②其餘站點判斷函數之 `false` 本即走既定之失敗(拋 `invalid opt.*` 等固定訊息、身分反查結果之拒絕)或預設(R2〈取預設之鍵〉、token 非字串→空字串)通道,不另加探針,逐站點見下表(判準:修後之去向是否仍是**最低權限或拒絕**).
  - ③不可讀之 `execute` 輸入(`func` 或 `input`)於鍵檢查即被判無效,回固定詞彙 `invalid func`／`invalid token`(不遮罩、不含陷阱訊息、不發 error 事件,同其他無效 token),屬較早之拒絕;execFun 收尾之 catch 與函數呼叫之 catch 仍可由其他輸入觸發(鍵取值拋錯之 Proxy、`__sysInputArgs__` 取值拋錯之存取器、參數展開拋錯之迭代器),其遮罩斷言(`password=***`、`postgres://***@…`)不變(`unit-diagmask`).
  - ④各站點之 `chkReadable` 讀取範圍須與其所守護之判斷同源:函數與 `$fapi` 末參數用預設(只讀型別標籤);輪詢關卡 `has: ['__sysToken__']`(同 `haskey`);`kpOrm` `ownKeys: true`(自有鍵與原型鏈描述子,為 `iseobj` 之 for...in 之超集).不用 `fun: true`(其供仍以標籤判函數型者;`isfun` 已不讀).改用 `chkReadable` 前後對拍(62 案:11 種敵意值＋20 種一般值×`has`／`ownKeys`):僅 1 差——「第 2 個鍵起之 `getOwnPropertyDescriptor` 陷阱才拋」之 Proxy 由可讀變不可讀(較嚴).另一差(外審提出、實測屬實):原型鏈超過 1000 層之 `kpOrm`,`chkReadable` 視為不可讀(`keys are unreadable`)而拒收,原探針可讀(屬 `chkReadable` 之上限,不另處理).
  - ⑤讀取條件須與判斷函數相同:`kpOrm` 之鍵走訪只在有同步表名時才做(`checkSyncOpt` 於無同步表名時不讀 kpOrm),不對未使用之 kpOrm 多拋錯;`callHook` 以 `isGiven` 而非判型判未給(建構時已驗為函數,建構後才不可讀者經呼叫拋錯走 `emitError`,不被判型之 `false` 靜默略過).
- 站點全集(2026-12-28,下列〈盤點指令〉之輸出;行號為該日):

| # | 站點(檔:行) | 判定之值(來源) | 不可讀時之去向 | 處置 | 測試(`unit-unreadable` 除註明) |
|---|---|---|---|---|---|
| 1 | Exec:433 `isestr(func)` | func(遠端) | `invalid func`(固定詞彙) | 刻意不套(較早之拒絕,無洩漏) | `unit-diagmask`〈不可讀之輸入〉 |
| 2 | Exec:450 `haskey(input,'__sysToken__')`、:466 `haskey(input,'__sysInputArgs__')` | input(遠端) | `invalid token`、`invalid input` | 刻意不套(同上) | `unit-diagmask`〈不可讀之輸入〉 |
| 3 | parseToken:17 `cstr(v)`(Exec 與 genPollingGate 共用) | token(遠端) | 函數類 Proxy→`''`(空 token);其餘仍拋(Exec→execFun catch;關卡→reject);轉換後過長者拒絕(R29) | 刻意不套(空 token 為既有語意,身分由 getUserIdByToken 決定) | 〈__sysToken__為標籤不可讀之值〉(關卡) |
| 4 | parseUserId(Exec 與 genPollingGate 共用;只用 `typeof` 與相等比較,不讀屬性) | getUserIdByToken 之回傳(使用端回調) | 拒絕該次呼叫:Exec 回 `permission denied` 並發 error 事件;關卡回 `invalid userId: must be a string`(R9);`await` 時讀 `then` 即拋者於 await 處即走拒絕通道 | 已套(2026-12-24;原當成無身分) | 〈getUserIdByToken回傳不可讀之值〉 |
| 5 | Exec:357 `isobj(r)`(maskResult) | r 為 `pm2resolve` 自造之 `{state,msg}` | 恆可讀;msg 之不可讀由 `diag.mask`(永不拋)處理 | 不適用 | — |
| 6 | 容器與元素:readOpt:47 `isarr` 與元素之檢測(tableNamesExec、tableNamesSync、methodsExec、sysFuncsPublic);Exec:278 `isobj`＋`isPlainObj`(kpFunExt)、:317 `iseobj`＋`checkEmitter`;Sync:34 `iseobj`、:63 `iseobj`＋`checkEmitter`;Client:209 `checkEmitter`、:210 `iseobj` | 設定之容器與元件 | 拋固定訊息之 `invalid opt.*` 等(有給卻無效,不靜默改用預設) | 已套 | 〈設定站點之失敗通道不變〉(伺服端、前端) |
| 7 | Server:93 `isbol(useDbOrm)`;Server、Exec 之 `rd('useDbOrm')` | useDbOrm | `false`→預設 `false`(資料通道關閉,R3;另給資料通道設定時拋 `invalid opt.useDbOrm: must be a boolean when opt.<鍵> is given`) | 刻意不套(最低權限) | 〈useDbOrm為不可讀之值〉 |
| 8 | Server:498 `checkEmitter`(讀取拋錯回 `false`)、:499 `iseobj(instWConverServer)` | 通訊物件(使用端) | 標籤與可列舉鍵皆可讀者拋 `not an EventEmitter`,其餘固定文字提示後改建 evem(R2、R57) | 刻意不套(R2) | 〈instWConverServer為不可讀之值〉 |
| 9 | Server:56 `chkReadable(kpOrm, { ownKeys: true })`,其前 Server:107 `isobj`(`readRequired`)、其後 Sync:34 `iseobj`、:41 起之逐表讀取 | kpOrm(使用端) | 標籤不可讀者於 :107 拋;鍵走訪拋錯者(`iseobj` 回 false 而會當空物件靜默不同步)於 :57 拋同一訊息 `invalid opt.kpOrm: must be a readable object when opt.useDbOrm is true`(後者只在有同步表名時) | 已套 | 〈kpOrm〉4 條 |
| 10 | genPollingGate:133 `chkReadable(input, { has: ['__sysToken__'] })` | 關卡輸入(w-serv-broadcast 交入之深複製快照) | reject `invalid input: must be a readable object`,不反查、不綁定(否則被當成未帶鍵之舊前端以空身分放行) | 已套 | 〈輪詢身分關卡〉3 條 |
| 11 | Client:481 `chkReadable(argLast)`、:486 `isCallbackFun` | `$fapi` 呼叫之末參數(使用端) | 不可讀者 reject `invalid args[<i>]: must be a readable value`,不呼叫 getToken、不送請求;可讀者依 R21 | 已套 | 〈前端$fapi〉末參數 3 條;`unit-callbackFun`〈前端$fapi之末參數〉 |
| 12 | Client:516 `isestr(token)` | getToken 之回傳(使用端) | `''`(空 token),伺服端為權威 | 刻意不套 | 〈getToken回傳不可讀之值〉 |
| 13 | 函數站點(R21 站點表) | 回調函數、事件物件之方法、擴充函數 | 同非函數:拋固定訊息／取預設(R2〈取預設之鍵〉)／略過 | 已套 | `unit-callbackFun`;`unit-optDefaults`;〈設定站點之失敗通道不變〉 |
| 14 | Client 之 `callHook` 之 `fn` | 使用端回調(建構時已驗為函數;建構後才撤銷者) | 呼叫時拋錯經 try 走 `failHook`(以 `!isGiven(fn)` 判未給) | 已套 | 〈建構後才不可讀之回調〉 |
| 15 | Client:285 `ispm(r)`(回調之回傳)、:496 `ispm(token)`(getToken 之回傳);Server:523 `ispm(r)`、Sync:89 `ispm(v)`(genTag 之回傳) | 使用端函數之回傳 | 不拋(wsemi 自帶 try) | 不適用 | — |
| 16 | pickTables:11 `isestr(value)` | 本套件自有之時間戳簿 | 濾除 | 不適用 | — |

- 盤點指令:`git grep -nE "\b(isobj|iseobj|isarr|isestr|isbol|cstr|haskey|chkReadable|isCallbackFun)\(" -- src`(可執行行逐行對上表與 R21 站點表;註解行不計);`git grep -n "chkReadable(" -- src` 之可執行行 3 處(Server、genPollingGate、Client 各 1).`rd(...)`、`readRequired`、`readList` 以引數傳入之檢測函數不帶括號,上列指令不命中,以 `git grep -nE "rd\(|rd\.(strict|int)\(|readRequired\(|readList\(" -- src` 列出.wsemi 升版時以 `test/tools/unreadable.mjs` 之 11 種值重跑 `unit-unreadable`、`unit-callbackFun`,轉紅者即行為改變之站點.
- 測試:`test/unit-unreadable.test.mjs`(25 條:資料通道 1、輪詢關卡 3、kpOrm 4、前端 5、設定站點伺服端 7／前端 5;建構案經 `test/tools/buildTracked.mjs` 斷言建構失敗時不遺留 interval 並清除)、`test/unit-diagmask.test.mjs`(改寫 1、新增 1,同前);敵意值集 `test/tools/unreadable.mjs`(11 種:標籤不可讀 6、`has` 陷阱拋錯 2、可列舉鍵走訪拋錯 3).
- 已知限制:①可讀性探針只讀型別標籤、指定鍵之 `in`、鍵之走訪,不展開值之內容(巢狀值之不可讀由下游序列化器負責);探針與其後之判斷函數各讀一次,非原子——對「第 N 次讀取才拋錯」之有狀態 Proxy 不保證(kpOrm 靜默不同步、關卡把帶 `__sysToken__` 之輸入當成舊前端以空身分放行〔降為匿名,非升權〕;輪詢關卡之輸入為 w-serv-broadcast 交入之深複製快照,遠端不可能構造,kpOrm 與末參數為使用端自身之值,取捨同 L24 ⑦);②`unit-unreadable` 之敵意值為本套件自有一份,不取用 wsemi 之 `test/tools/hostileValues.mjs`;③已撤銷之 Proxy 無從於 `execute` 輸入中真實出現(通訊層以 JSON 解析),本規則為防禦縱深;④輪詢關卡於探針之前先讀 `input.clientId`,`get` 陷阱一律拋錯之輸入拋出陷阱原錯誤而非固定訊息(仍為 reject、不反查;修前同;輸入為深複製快照,實務不可達).

### R21 函數之判定(wsemi `isCallbackFun`):可讀、為函數、非 generator 函數(async 與 sync)

- 依據:dspec〈輸入參數之檢測機制〉§3.6 F1(函數為 `typeof v === 'function'`)、§4 V11(讀取拋錯即無效)、§5.2 之「較嚴之 fail-closed 判準須於帳本載明理由並以行為案釘住」(同 §3.6 O1 例外②之作法);2026-12-03 wd844(排程第 844 項)建立本條;2026-12-24 起判定改用 wsemi 之 `isCallbackFun`,原自寫之 `src/isFunUsable.mjs` 已刪(27 種值對拍結果全同;不留相容層,原則 14).
- 規則:
  - ①本套件對外來函數之判定一律經 `isCallbackFun`,不另寫等價實作;唯 `opt.funLog` 用 `isfun`(與 w-serv-broadcast、w-serv-hapi 同鍵同讀法;其呼叫與失敗由 wsemi `getDiag` 處理).
  - ②**不可讀者視同非函數**:已撤銷之 Proxy、讀取標籤即拋錯之函數 Proxy.只靠 `isfun` 時它通過設定檢查,於建構途中(w-serv-broadcast 前端已啟動輪詢 interval 之後,呼叫通訊物件之 `on` 時)才拋錯.
  - ③**async generator 函數(含 bound 與其 Proxy)視同非函數**(較 F1 之 `typeof` 嚴):呼叫它只回傳產生器物件而不執行函數本體,本套件之函數皆呼叫後取其作用或回傳值——接受則 `recvData` 之資料、回調之通知靜默遺失,`getUserIdByToken` 靜默失效(牴觸「有給卻無效者拋錯,不靜默忽略」).同步 generator 函數(`function*`)同樣不執行本體,wsemi 1.9.136 起亦視同非函數(其前為接受).
  - ④**以 `typeof` 判定為函數而可讀者一律接受**:函數之 Proxy(含 `has` 等陷阱拋錯而可呼叫者)、帶偽標籤之真函數.
  - ⑤`$fapi` 末參數:不可讀者 reject(R20);可用之函數為進度回調;async generator 函數同其他值作資料參數送出.
- 單一擁有者:wsemi `isCallbackFun`(本套件只使用).
- 盤點:`git grep -n "isCallbackFun" -- src`(含以引數傳入者);`git grep -nw "isfun" -- src`(只應在 `src/genDiag.mjs` 之匯入與 funLog 之讀法,2 行);`git grep -nE "typeof [^ ]+ (===|!==) 'function'" -- src`(Client 之 AbortController 與 `funcPath` 之走訪,非本規則站點).
- 站點(全部已套,2026-12-28 行號):

| 檔:行 | 值 | 不可用時 |
|---|---|---|
| Client:209(經 `checkEmitter`,R57) | instWConverClient 之 emit、on;removeListener、off 須至少一者可用 | 拋 `instWConverClient is not an EventEmitter`;沒有自有可列舉鍵者拋 `instWConverClient is not an effective object` |
| Client:212 | instWConverClient 之 execute | 拋 `instWConverClient.execute is not a function` |
| Client:220、245、248 | opt.getToken、getServerMethods、recvData | 拋 `invalid opt.<鍵>: must be a function` |
| Client:253 | opt 之四個 `get…` 回調、onTrace | 取預設(R2〈取預設之鍵〉) |
| Client:486 | `$fapi` 末參數 | 作資料參數(不可讀者先於 :481 reject) |
| Client:964 | 同步表之 select(使用端可替換) | `input.pm.reject('can not find table operation select')` |
| removeListeners:14、17 | 外部事件物件之 removeListener、off | 試下一者;皆不可用則不呼叫 |
| Server:89、123 | opt.genTag、onTrace | 取預設 |
| Server:498(經 `checkEmitter`,R57);Exec:317、Sync:63(直接建構時) | instWConverServer 之 emit、on、off | 拋 `instWConverServer is not an EventEmitter`,沒有自有可列舉鍵者改建 evem;直接建構時拋 `invalid instWConverServer` |
| Sync:44 | kpOrm 各表之 on | 拋 `invalid opt.kpOrm[<表>]: must be an EventEmitter` |
| Sync:69 | genTag(內部參數) | 改用 `genTagDef`(只於直接建構 Sync 而未給時) |
| Exec:243、251、273、157 | getUserIdByToken、operOrm、authorizeExec、kpFunExt 之值 | 拋 `invalid opt.<鍵>: must be a function…` |
| Exec:332、341 | 內部選項(isSysPollingActive、diag、book) | 預設／拋(無外來來源) |

- 測試:`test/unit-callbackFun.test.mjs`(19 條:判定本身 3、前端建構 5、伺服端 7、onTrace 1、`$fapi` 1、同步 select 1、敵意值前提 1);取預設之鍵見 `test/unit-optDefaults.test.mjs`.
- 已知限制:①async generator 之辨識依內部標籤,可被偽造或改變(使用端刻意構造);②標籤可讀但 `apply` 陷阱拋錯之函數 Proxy 仍通過,呼叫時才拋;標籤讀取於第 2 次起才拋錯之函數 Proxy 亦通過(原自寫檔讀兩次而拒絕);③使用端替換之同步表 select 為可用之函數但呼叫即同步拋錯、回傳非 thenable 或其 `call` 被改寫時,`refreshTable` 監聽內拋錯、`input.pm` 永不結束;④`removeListeners` 於 `removeListener` 呼叫拋錯時不再改試 `off`.(原載之「前端建構子沒有建構失敗之 catch」由 R13 ⑤ 解決,「`emit` 只查鍵存在」由 2026-12-24 起亦驗為函數解決.)

### R57 通訊物件之判定:具所需函數者即為有效(2026-12-28)

- 規則:
  - ①傳入之通訊物件,為物件(`typeof` 為 `'object'` 而非 `null`)且具各所需函數者即為有效,函數可為繼承而來;**不以有無自有可列舉鍵(wsemi `iseobj`)判定**.方法全在原型上而狀態存於私有欄位之類別實例沒有自有鍵,以 `iseobj` 判定會被當成未給:伺服端靜默改用內部之事件物件,該實例收不到請求.
  - ②所需函數:伺服端 `emit`、`on`、`off`;前端 `emit`、`on` 與 `removeListener` 或 `off`,另須 `execute`.各函數之判定同 R21.
  - ③`in` 判斷或讀取即拋錯者為不合,不拋出其原文.
  - ④不合者之處置不變:伺服端有自有可列舉鍵者拋 `instWConverServer is not an EventEmitter`,其餘(未給、非物件、空物件)提示後改用 evem;前端依序為 `instWConverClient is not an effective object`(沒有自有可列舉鍵)、`instWConverClient is not an EventEmitter`(有)、`instWConverClient.execute is not a function`.`iseobj` 於此只用以選訊息.
  - ⑤直接建構 Exec、Sync 者照舊只要求有效物件(`iseobj`)或具三函數,不合者拋 `invalid instWConverServer`.
- 單一擁有者:`src/checkEmitter.mjs`(兩端共用).
- 盤點:`git grep -n "checkEmitter(" -- src`(定義 1;呼叫 4 行 5 次:Client 1 行 2 次,Server、Exec、Sync 各 1).
- 下層:`w-sync-webdata` 與 `w-serv-broadcast` 各自檢查同一物件,其判定亦須相同才端到端生效(L32).
- 測試:`test/unit-checkEmitter.test.mjs`;不可讀之值見 `test/unit-unreadable.test.mjs`.
