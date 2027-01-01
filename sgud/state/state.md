# 狀態(現況)

本檔只記現況(各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證),過程寫入 `sgud/exp/experience.md`.接續工作先讀本檔;完成一項功能或結束一輪工作時更新.

- 更新:2026-12-30.
- 套件版本:`package.json` 為 1.1.108(版號與發布由使用者／發布工具處理);相依 `w-serv-broadcast ^1.1.95`、`w-sync-webdata ^1.1.81`、`wsemi ^1.9.131`,其餘見 `package.json`.本檔所載含晚於 1.1.108 之內容.

## 一、功能現況

| 功能 | 現況 | 規則帳本 | 測試檔 | 缺口/待辦 |
|---|---|---|---|---|
| 資料通道表操作授權(authorizeExec 預設拒絕) | 已完成 | R1、R4 | `unit-authorizeExec`、`api-authorizeExec` | — |
| 設定檢查(建構任何元件之前拋錯、無副作用) | 已完成:兩端選項一律經 wsemi `getOptReader` 讀取、每鍵一次;必要之鍵無效即拒絕(訊息固定為 `invalid opt.<鍵>: must be <說明>`),〈取預設之鍵〉給錯者取預設並於 `opt.debug: true` 時提示;`kpFunExt` 以自有可列舉之字串鍵走訪,每值只讀一次並用快照;通訊物件具所需函數(含繼承而來)即為有效;`kpOrm` 各表之實體讀取拋錯者拋固定訊息,原因只見診斷輸出 | R2、R3、R5、R12、R57 | `unit-WServWebdataServer`、`unit-authorizeExec`、`unit-optDefaults`、`unit-startupNotice`、`unit-checkEmitter`、`unit-diagmask` | — |
| 檢查函數與拒絕值 | 已完成:`getUserIdByToken`、`authorizeExec` 限時(`checkTimeoutMs`,預設 10 秒);反查回傳 `undefined`、`null` 以外之非字串者拒絕;非 Error 之拒絕值原樣回前端,Error 對前端只回固定訊息並發 error 事件(`kpFunExt` 之 Error 照舊回前端);token 至多 16384 個 UTF-16 碼元,每次呼叫至多 1000 個參數,超過者皆不反查即拒絕;回應必送出一次,且先於其 error 事件(8 個站點皆有案,並由測試共用輔助檢查) | R7、R8、R9、R15 S7、R26、R29 | `unit-checkFun`、`unit-authorizeExec`、`api-authorizeExec` | `operOrm`、`kpFunExt` 沒有時限(文件載明);`kpFunExt` 之存取宣告另案 |
| 資料同步(時間戳、廣播)與釋放 | 已完成:建構完成後之 `genTag` 失敗時以內建產生器之值照常推播並發 error 事件;前端建構途中拋錯時先停止已建之元件;時間戳以表名之自有鍵讀取,表名可含 `.`、`[]`;`useDbOrm` 為 `false` 者之 `tableNamesSync` 於建構時取副本,給錯者略過 | R2、R12、R13、R58 | `unit-WServWebdataServer`、`unit-WServWebdataClient`、`unit-genTag`、`unit-clientHook`、`unit-tableNames`、`api-servdata` | — |
| 執行中加入資料表(伺服端 `addTables`) | 已完成:同步函數,檢查與建構時為同一組,全部通過才生效,失敗時狀態與呼叫前相同;兩鍵之讀法與錯誤訊息皆與建構時相同;使用端函數所拋之錯誤經遮罩,本套件之固定訊息原樣拋出;生效後廣播一則 `{ mode: 'syncFuncs' }`(不含表名);`clearSync` 一併移除其監聽 | R31、R13 | `unit-addTables`、`api-addTables` | 不提供移除資料表;只及於本行程(L27);舊版前端對新加入之同步表每次同步發一則 error(L26) |
| 前端重取函數清單與時間戳、補綁 | 已完成:`syncFuncs`、`missed` 觸發,一次一個在途而其間觸發者恰再做一次;`getServerMethods` 恰一次,其後補綁於同一物件並發 `addServerMethods`;本套件自身之請求未得到回覆者(函數清單、時間戳、同步表之 `select`,含取得 token 失敗或逾時)於下一次輪詢成功、連線或廣播時再取,伺服端已回覆而拒絕者不重試;重取不重抓同一時間戳仍在途或已被拒絕之表,惟首次連線、`missed`、加入資料表觸發當下已送出者逐表標記,至重取交付時仍未取得者一律重取;連續未完成者隔 1、2、4、8、16、32 次輪詢才再做 | R32、R33 | `unit-clientReload`、`unit-clientReloadPace`、`unit-trace-client`、`api-addTables` | 重取之請求懸置(不斷線亦不回)時,至其結束前不更新,上限為通訊物件之逾時(L28);持續失敗後恢復者至多再隔約 64 秒(L29);自訂 `genTag` 回傳曾用過之值者,遞減可能不歸零(L30);使用端以未保留 `this` 之函數替換 `select` 之表、無權取得時間戳之前端不在自動再取之列(文件載明) |
| 前端取得 token 之時限(`tokenTimeoutMs`) | 已完成:預設 10 秒,輪詢由 w-serv-broadcast 執行(轉交同值),其餘請求由本套件執行;於 `getToken` 之內停止者不建立等待 | R34 | `unit-tokenTimeout`、`unit-optDefaults` | — |
| 前端之 token:可送出之值與輪詢之等候 | 已完成:字串原樣,有限數字以其文字送出,其餘為空字串,輪詢與其他請求相同;輪詢對同一個尚未完成之 Promise 只等候一次;具 `then` 函數而非 Promise 之物件亦等其結果;不可送出之值於 `opt.debug: true` 時提示一次.轉換與等候之函數引用 w-serv-broadcast 者 | R59 | `unit-clientToken`;w-serv-broadcast 之 `unit-client-poll-token` | — |
| 前端停止與中止(clearBroadcast、clearSync、opt.signal) | 已完成;輪詢帶 token 後 `nToken` 於測試輔具扣回 | R14 | `unit-WServWebdataClient`、`unit-WServWebdataClientAbort`、`api-clientStop` | — |
| find 白名單(select/delAll) | 已完成 | R15 | `unit-checkFind`、`api-checkFind` | Q11 已裁示不採(使用者 2026-10-17:通道 `delAll` 與後端語意一致,見規則帳本「delAll 通道語意」);L21(文件外方法名)已載於規則帳本與 JSDoc,是否於 parseOpt 驗證已知方法名待下次任務評估(主控排程第 59 項 2026-10-20 結案不改) |
| **系統函數之身分關卡(`sysFuncsPublic`)** | 已完成:**預設三者皆公開(相容既有行為,主控 Q1②)**;顯式設定時列於其中者空 userId 放行、未列者須非空 userId 否則 `permission denied`＋error 事件;建議使用端於前端改用帶 token 之元件後設為只公開 `[sys:getFuncList]`(嚴格設定);反查 reject 一律拒絕;表操作/kpFunExt 之空 userId 語意不變 | R16 | `unit-sysFuncs`〈R16〉、`unit-WServWebdataServer`、`api-sysFuncs` | 各 w-web-* 之嚴格設定排入其連動輪;w-web-sso 不得採嚴格設定 |
| **輪詢之身分關卡與 clientId 歸屬** | 已完成:w-serv-broadcast `verifyPolling`(`src/genPollingGate.mjs`)+前端 `getToken`;帶鍵者每輪反查 1 次(reject 一律拒),**未帶鍵之舊前端元件不反查、以空身分處理(預設放行/嚴格拒絕)**;首次放行綁定 clientId→userId,**匿名之綁定可由有身分者改綁**(只准進入關卡晚於該綁定之序號者;序號於建立時取得,距上次放行滿 10 秒之放行才更新,故不因匿名輪詢較密而持續被拒);他身分於最後放行滿 10 秒且不在線時接用(以下層之在線清單判定,不靠 `clientLeave` 事件),clearBroadcast 時全部解除;同時在線數上限 `maxClients` 轉交下層;execFun 對運作中之輪詢只略過;**首輪輪詢於前端建構後立即發出(w-serv-broadcast 1.1.84 起):token 須於建構時備妥,或 `getToken` 回傳於備妥時 resolve 之 Promise** | R17、R22、R28、R29、L16、L22、L25、D4 | `unit-sysFuncs`〈R17〉、`unit-pollingBind`、`unit-WServWebdataServer`〈釋放〉、`unit-WServWebdataClient`〈輪詢帶token〉、`unit-firstPollToken`、`api-sysFuncs` | 無待辦;已知限制見 L22 ④⑤⑥⑦、L25 |
| **診斷輸出與遮罩(`logDetail`、`funLog`;wsemi 1.9.31 共用模組 `getDiag` 等,宣告在 `src/genDiag.mjs`、token 簿在 `src/genTokenBook.mjs`)** | 已完成(2026-10-29 mig-webdata 遷移,自寫 `src/getDiag.mjs` 已刪):`src/` 可執行 console 為 0(只由 wsemi 輸出);診斷出口 4 處——讀取 `kpOrm` 各表之實體而拋錯時之提示(level `'error'`,對外只拋固定訊息)、未給 `getUserIdByToken` 之啟動提示(R27,`console.warn`)、前端停止後回調拋錯(`callHook`,level `'error'`)預設只輸出 `('[w-serv-webdata] callback error after stop', { hook, errType, errCode })`,伺服端「非有效物件」提示仍為同一固定文字;`logDetail:true` 還原細節、`funLog(label, safe, detail)` 取代 console;**憑證與 token 遮罩字樣 `***`**(原 `[token]`);**對外錯誤值遮罩**:error 事件、前端 reject、**伺服端回給遠端之 `{ state:'error', msg }`(X62,高嚴重度,修前原樣含後端 reject 值)**、輪詢 `verifyPolling` 拒絕值、建構失敗之 catch 皆經 `diag.err`／`diag.mask`(含秘密者為副本,不含者原樣),本套件自身固定詞彙拒絕值不遮(前端 `msgStop`、伺服端 `ownMsgs`);**token 簿含進行中請求之 token(hold 至請求結束,X54)**,前端與伺服端各一;**伺服端只收反查得非空身分之 token**,該次請求自己之 token 另以該次之遮罩(`genOwnMask`:先套共用者,再套該次者)遮住,共用清單之成員未變時不重建比對器;`logDetail`、`funLog` 型別不對者取預設 | R18、L24 | `unit-diaglog`(接線)、`unit-diagmask`(55,對外錯誤值站點與 token 之列入)、`unit-diagcorpus`(14,共用語料子集)、`api-diaglog`(4,埠 9008~9011) | **下游待同步**:w-serv-hapi 兩檔 JSDoc 字樣(`WServHapiClient.mjs`、`WServHapiServer.mjs`,`[token]`→`***`)與其 `unit-optDoc`(第 3 波);下層(w-serv-broadcast、w-sync-webdata)於無 error 監聽者時 console.error 輸出 error 事件內容(L24 ①);w-serv-broadcast 輪詢 `getToken` 失敗事件之 `err` 非本套件所遮 |
| **計時器相關測試以事件同步(`opt.onTrace`)** | 已完成:前端、伺服端各有選用 `opt.onTrace`,交還 w-serv-broadcast 之事件(伺服端原樣轉交;前端恆給一個包裝,先呼叫使用端之回調,再以其輪詢成功之事件觸發重取;本套件自身只有前端取得 token 之時限計時器;不轉交 w-sync-webdata);測試改以事件同步(`test/tools/tracer.mjs`、`clientHarness.mjs`),`unit-WServWebdataClient`／`Abort`／`sysFuncs`／`diaglog`／`authorizeExec`、`api-sysFuncs`／`diaglog` 之固定等待與 `sleep` 同步點已改;P3／P4 案(五種回調)在 `unit-trace-client`、`unit-trace-server`;無破壞性變更 | R19 | `unit-trace-client`、`unit-trace-server`、上列各檔 | **改造後三種負載試驗未做**(改造前基準已跑:CPU 5 輪、阻塞 5 輪、重度 4 輪;因背景指令逾時失去獨佔鎖,續跑指令見報告 §8,需 `tmp/tm-servwebdata/base` 快照);保留之真實時間見 R19 ⑥(否定觀察窗、10 秒在線逾時、`unit-WServWebdataServer` 三處 `sleep(300)`、`api-servdata` 之範例計時);`api-clientStop` 之牆鐘門檻已改結構指標(R19 ⑦);w-serv-hapi 之 `unit-optDoc` 須補 `@param opt.onTrace`(伺服端與前端兩處) |
| **不可讀之值(已撤銷之 Proxy、陷阱拋錯之 Proxy、`Symbol.toStringTag` 取值拋錯之物件)與 wsemi 判斷函數之連動** | 已完成(2026-11-19 swd492i;2026-12-03 wd844 改用 wsemi `chkReadable`,`src/probeReadable.mjs` 已刪):輪詢關卡(`genPollingGate`)輸入不可讀 reject、`kpOrm` 走訪即拋(有同步表名時)建構拋錯、`$fapi` 末參數不可讀 reject;`callHook` 以 `isGiven` 判未給;`execute` 之不可讀 input／func 走 `invalid token`／`invalid func` | R20 | `unit-unreadable`(25)、`unit-diagmask` | 已知限制:探針與其後判斷函數非原子(有狀態 Proxy 不保證);下游 w-serv-hapi 等整包轉傳者無須改碼 |
| 函數之判定 | 已完成:一律用 wsemi `isCallbackFun`(可讀、為函數、非 async generator),自寫之 `src/isFunUsable.mjs` 已刪;通訊物件之 `emit` 亦驗為函數 | R21 | `unit-callbackFun`(19)、`unit-optDefaults` | 已知限制見 R21(使用端替換之同步表 select 同步拋錯或回傳非 thenable 時該批次不收尾;`removeListener` 拋錯不改試 `off`;同步 generator 函數作回調仍接受) |
| 未給 `getUserIdByToken` 之啟動提示 | 已完成 | R27 | `unit-startupNotice` | — |
| 可呼叫函數對照權限表 | 已完成 | R30 | `unit-permTable` | — |
| 文件(身分驗證責任、系統函數、診斷輸出、Upgrade Notes) | 已完成:類別/參數 JSDoc(含 WServWebdataServer 第 12 點)、README〈Identity verification〉〈Data channel: system functions〉〈Diagnostic output〉〈Upgrade Notes〉 | R16、R17、R18、L10 | — | `docs/`(產製物)、`dist/` 隨發布自動產製,不在本輪 |

## 二、下游連動(主控另輪)

- 診斷輸出(2026-10-28):w-web-* **不須**傳 `funLog`(預設已不含個資,選項為可選);w-serv-hapi 整包轉傳 `{ ...opt }`,碼不須改,但其伺服端與前端 JSDoc 須補 `@param opt.logDetail`、`opt.funLog`(`unit-optDoc` 以本套件 JSDoc 對照,伺服端 `WServHapiServer.mjs` 與前端 `WServHapiClient.mjs` 兩處,否則轉紅);使用端對回傳之事件物件掛 `error` 監聽,避免下層以 console.error 輸出事件內容(L24).

- w-web-sso:維持預設(或顯式列出三者),**不得**採嚴格設定.
- w-web-perm/api/task:於前端改用本版元件之同一版本，設 `sysFuncsPublic: ['[sys:getFuncList]']`(排入各自連動輪).
- w-serv-hapi:轉傳碼不須改(`{ ...opt }`);JSDoc 須補 `@param opt.sysFuncsPublic`(`unit-optDoc` 以本套件 JSDoc 對照,否則轉紅);`api-sync-authorize` 以「中途變更 token」模擬無權限,同一 clientId 的輪詢因歸屬被拒,須改以授權函數(旗標)模擬;其餘測試未補任何設定即綠(複本實測).
- 測試埠:9003~9007 已登記於規則帳本 R11 埠表.

## 二之二、下游連動(mig-webdata,2026-10-29)

- w-serv-hapi(第 3 波):`WServHapiClient.mjs`、`WServHapiServer.mjs` 之 JSDoc 遮罩字樣 `'[token]'` → `'***'`,其 `unit-optDoc` 須同步;轉傳碼不須改.
- 使用端:比對 `[token]` 字樣者改 `***`;伺服端回遠端之 error `msg` 與 error 事件含網址帳密、`password=`／`token=` 鍵值、伺服端收到之 token 者改為遮罩副本(README〈Breaking changes〉).
- 各 w-web-* 與 w-serv-orm 等 ORM 層之遮罩(`diag.err`)為主防線,本套件為再過一層;待其遷移後回遠端之 msg 不再含連線帳密.

## 二之一、下游連動(tm-servwebdata,2026-10-29)

- w-serv-hapi:整包轉傳 `{ ...opt }`,碼不須改;其伺服端與前端 JSDoc 須補 `@param opt.onTrace`(`unit-optDoc` 以本套件 JSDoc 對照,否則轉紅).

## 二之三、下游連動(晚於 1.1.102 之內容)

- w-serv-hapi 須同批配合:七鍵改取預設、固定訊息、`getUserIdByToken` 等之 JSDoc、新選項 `checkTimeoutMs` 與 `maxClients`、匿名改綁;逐字比對本套件訊息之測試同改(清單由主控持有).
- w-web-api、w-web-perm、w-web-task:測試與文件引用 `invalid func[…]`、`kpOrm[<表>] can not listen to change events` 者改字;程式碼不受影響.
- 晚於 1.1.103 者:w-serv-hapi 整包轉傳 `{ ...opt }`,碼不須改,其前端 JSDoc 須補 `@param opt.tokenTimeoutMs`(`unit-optDoc` 以本套件 JSDoc 對照,否則轉紅);`addTables` 由其 `getInstWConverServer()` 所得物件呼叫,不須轉出.

## 二之四、下層連動(晚於 1.1.106 之內容)

- 沒有自有可列舉鍵之通訊物件(R57、L32):須 `w-sync-webdata` 晚於 1.1.79、`w-serv-broadcast` 晚於 1.1.93 者.兩者已發布(1.1.80、1.1.94),本套件之相依下限已升,端到端已生效(以方法全在原型上之包裝經真實 HTTP 核對).
- w-serv-hapi:轉傳碼不須改;逐字比對 `addTables` 之 `tableNamesExec` 訊息之測試須改字.

## 二之五、下游連動(晚於 1.1.107 之內容)

- w-serv-hapi:選項名未增減,轉傳碼與其 JSDoc 之選項清單不須改.其 `useWaitToken: true` 只以非空字串為已登入,回傳數字之 token 者不會開始同步;要與本套件一致者由該套件調整.
- w-web-api、w-web-perm、w-web-sso:`getToken` 取自登入狀態之字串(預設空字串),`tableNamesSync` 皆為陣列,不受影響(2026-12-30 讀碼盤點;w-web-task 未盤點).

## 三、最近一次驗證

- 2027-01-02(晚於 1.1.109;w-serv-broadcast 1.1.98、w-sync-webdata 1.1.82、wsemi 1.9.137;函數類設定不接受同步 generator 函數,替換時鐘之測試改使 `performance.now` 隨 `Date` 而行):全套 `npm test` 1027 passing／0 failing／0 pending.
- 2026-12-30(w-serv-broadcast 1.1.96、w-sync-webdata 1.1.81、wsemi 1.9.132;token 之轉換與輪詢之等候改用 w-serv-broadcast 所供之函數,可等待物件之判定改用 wsemi `isThenable`):全套 `npm test` 1027 passing／0 failing／0 pending(36 個測試檔;`unit-pollToken` 隨函數移至 w-serv-broadcast).
- 2026-12-30(wd1873;w-serv-broadcast 1.1.95、w-sync-webdata 1.1.81、wsemi 1.9.131;參數個數之上限、前端 token 之型別與輪詢之等候、`useDbOrm` 為 `false` 時之 `tableNamesSync`、長度與重試之文件):全套 `npm test` 1032 passing／0 failing／0 pending(37 個測試檔).新增與改寫之案配改前之 `src` 14 案轉紅(另 `unit-pollToken` 6 案與 `readNamesLoose` 1 案之對象於改前不存在);10 項逐項改回皆轉紅;機械變異 115 項殺 108,其餘 4 項由補案或另選之既有測試檔判殺、3 項等價;新舊對拍 2842 格,預期以外之差異 0.
- 2026-12-29(sw1768;w-serv-broadcast 1.1.93、w-sync-webdata 1.1.79、wsemi 1.9.129;通訊物件之判定、表名之讀取、設定錯誤與拒絕值之遮罩、`checkFind` 之選項、`addTables` 之訊息):全套 `npm test` 1009 passing／0 failing／0 pending(35 個測試檔).改前之 `src` 配最終測試 23 案轉紅;12 項逐項改回皆轉紅;機械變異 152 項殺 145,其餘 4 項補案後轉為被殺、3 項等價;有效輸入新舊對拍 682 案不同 0.
- 2026-12-29(發布前驗收;升 w-serv-broadcast 1.1.94、w-sync-webdata 1.1.80):以真實 HTTP 之隨機程式核對(12 個表名,含 `a.b`、`a[0]`、`toString`、`length`、`valueOf`;執行中加表;1～4 個前端;通訊物件為原物件與「方法全在原型上」之包裝兩種)共 6 組亂數,各前端之同步資料、表操作結果與伺服端相符,不符 0;1.1.106 對後一種包裝於前端建構即拋錯.
- 2026-12-25(w-serv-broadcast 1.1.91、wsemi 1.9.127;發布前):全套 `npm test` 978 passing／0 failing／0 pending(33 個測試檔).
- 2026-12-25(同下版本;須重取之表由單一旗標改為逐表標記):測試檔共 33 個,受影響之 21 個逐檔單獨執行,合計 573 passing／0 failing／0 pending(其中 7 個 `api-*` 於複本以只綁 `127.0.0.1` 之方式執行);其餘 12 個只涉及伺服端而未重跑.新增與改寫之案配改動前之 `src` 轉紅、逐項改回之變異除 3 項等價者外皆被抓;獨立參考模型 2000 組,各次交付之表不符 0;隨機傳輸失敗之情境 7 種各 150 組,前端最終資料皆與伺服端一致;正常情形之請求與已發布之 1.1.103 逐則相同(數字見規則帳本〈測試對照〉末).**以 `npm test` 平行跑全套尚未執行**.
- 2026-12-25(同下版本;因待重取而做之重取不重抓未失敗之表、連續未完成者遞減):測試檔共 33 個,受影響之 21 個逐檔單獨執行,合計 556 passing／0 failing／0 pending(其中 7 個 `api-*` 於複本以只綁 `127.0.0.1` 之方式執行);其餘 12 個只涉及伺服端而未重跑.新增與改寫之案配改動前之 `src` 轉紅、逐項改回之變異除 2 項等價者外皆被抓;隨機傳輸失敗之情境 7 種各 150 組,前端最終資料皆與伺服端一致;正常情形之請求與已發布之 1.1.103 逐則相同(數字見規則帳本〈測試對照〉末).**以 `npm test` 平行跑全套尚未執行**.
- 2026-12-25(w-serv-broadcast 1.1.91、wsemi 1.9.127;執行中加入資料表、前端重取、取得 token 之時限):32 個測試檔逐檔單獨執行,合計 926 passing／0 failing／0 pending(其中既有之 6 個 `api-*` 於複本以只綁 `127.0.0.1` 之方式執行);新增之案配改動前之 `src` 轉紅、逐項改回之變異皆被抓(數字見規則帳本〈測試對照〉末);以隨機傳輸失敗之情境 4 種各 60 組檢查,前端最終資料皆與伺服端一致;輪詢關卡改用 `hasClient` 前後以隨機操作 200 組共 60000 步對拍,0 處不同;與已發布之 1.1.103 互為前後端之四種組合實跑,結果同規則帳本 L26(此兩項為重取之觸發加輪詢成功之前所跑).**以 `npm test` 平行跑全套尚未執行**.
- 2026-12-25(w-serv-broadcast 1.1.90、wsemi 1.9.127;定稿版):全套 `npm test` 767 passing／0 failing／0 pending.
- 2026-12-24(w-serv-broadcast 1.1.90、wsemi 1.9.126):全套 `npm test` 705 passing／0 failing.
- 2026-12-25(w-serv-broadcast 1.1.90、wsemi 1.9.127;其後之改動:共用遮罩清單、兩層遮罩之先後、匿名改綁之先後與綁定序號之更新時機、`kpFunExt` 之走訪、回應先於事件之檢查):受影響之 16 個測試檔逐檔單獨執行皆 0 failing(案數見規則帳本〈測試對照〉);各改動逐項改回之變異皆轉紅;輪詢綁定以固定種子之隨機交錯 2 組各 1000 序列(完整伺服端)與 2 組各 3000 序列(關卡對獨立模型),洩漏、搶占、未驗證而放行、卡住、在線之持有者被誤拒、較晚進入之有身分者被拒皆為 0.**全套尚未重跑**.
- 待辦:變異檢查(抽樣)未跑完 `WServWebdataServerExec.mjs`(前次 67 項中只跑 3 項,其後另跑本次改動之各項)、`readOpt.mjs`(23 項中跑 0 項).
- 歷次驗證見 `sgud/exp/experience.md` E52.
