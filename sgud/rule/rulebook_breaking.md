# 規則帳本:已知限制與破壞性變更紀錄

本檔為 `rulebook.md` 之分冊(2026-12-26 起,只搬移),總說明與〈分冊索引〉見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依〈分冊索引〉找到所在之檔.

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
- L32 沒有自有可列舉鍵之通訊物件(方法全在原型上之類別實例,R57):`w-sync-webdata` 1.1.79 以前與 `w-serv-broadcast` 1.1.93 以前仍以有無自有鍵判定,配此等版本時,伺服端由下層提示後改用其自建之事件物件,前端拋 `instWConverClient.execute is not a function`;配其後以函數判定之版本者正常(2026-12-28 以兩者之工作樹實跑:兩端皆直接使用傳入之實例並得到回應).不在本套件另包一層:本套件之回傳物件即傳入者,包裝會改變其身分.有自有鍵者(w-conver-*、w-serv-hapi、wsemi 之 evem)不受影響.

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
- 2026-12-28(sw1768,晚於 1.1.106).使用端須配合者之全文見 README〈Breaking changes〉,摘要:
  - 通訊物件具所需函數(含繼承而來)即為有效(R57;端到端須下層相同之判定,L32).
  - `addTables` 之 `tableNamesExec` 不是陣列時之訊息與建構時逐字相同(R31 ②).
  - 讀取 `kpOrm` 各表之實體而拋錯者拋固定訊息,原因見診斷輸出(R18 #11、#25);前端之 `execute` 同步拋錯與非同步拒絕走同一出口(R18 #6).
  - `checkFind` 之 `opt` 為 `null` 視為未給,`requireKey` 讀取拋錯者取預設(R15 S4).
  - 建構時 `genTag` 之回傳值檢查改以表名走訪:原只在有名稱為 `length` 之表而 `genTag` 回傳 0 時漏檢(R58).
