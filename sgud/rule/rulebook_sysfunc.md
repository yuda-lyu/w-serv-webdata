# 規則帳本:系統函數與輪詢之身分關卡

本檔由 `rulebook_auth.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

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
