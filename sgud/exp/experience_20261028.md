# 累積經驗(較早之章節)

本檔由 `experience.md` 於 2026-12-26 抽出(只搬移,標題與內容不變),索引見該檔.內文之「本檔」「上節」等為抽出前之說法.

## 七、資料通道 find 白名單(2026-10-17 起,run02 審查與 run03 實作)

### E34 lodash `each`/`map` 作用於「使用端物件」時,具非負整數 `length` 之物件被當陣列樣迭代(2026-10-17,run02 實證)

- 事實:w-serv-orm 之 `castIdFind`/`castIdCond`/`adjustData` 以 lodash `each` 迭代並以 `r[k]=v` 複製使用端物件——`{length:1,name:'alpha'}` 成 `{0:undefined}`(select 回全表、delAll 全刪 3/3 列),含整數 `length` 欄之列經 insert 整列遺失且主鍵被改;自有 `__proto__` 鍵被吞.reladb 之 `cvFind.mjs` 檔頭早已自述同缺陷.此為他套件缺陷(另案修正中),本套件白名單因此**暫行**拒絕鍵 `length`(帳本 R15 S2、L20).
- 做法:迭代使用端物件一律 `Object.keys`,複製不用 `r[k]=v` 對 `__proto__` 設原型;白名單鍵檢核用 `k in Object.prototype` 而非窄名單,並把 `length` 列入暫行拒絕.

### E35 探測語料必含 JS 特殊屬性名,且兩側都要記錄(2026-10-17,E18 的再現)

- 事實:run02 自建之 80 案無 `length`,是獨立審查者從讀 lodash 行為補出的;只比對「授權函數所見 vs operOrm 所收」會漏——須在 ORM 邊界(`wo.select` spy)再記一次「ORM 實際收到」,才看得到 `{0:undefined}`.
- 做法:輸入空間表之鍵語料固定含 `length`、`__proto__`、`constructor`、`toString`、`prototype`、空字串、超長、含 NUL;每個接縫(授權函數、operOrm、ORM)各記一份實參.

### E36 嚴格化提議先以既有測試試行(2026-10-17)

- 事實:「多餘參數拒絕」與「delAll 須帶條件」兩項看似合規格精神,試行即各使既有 `unit-authorizeExec.test.mjs` 之「授權函數與operOrm皆只收到前端第1個參數」與「methodName原樣傳入授權函數(含mix、delAll)」(delAll 傳 `[]`)紅;已列為選項(`checkFind` 之 `requireKey` 保留、預設關),Q11 已由使用者 2026-10-17 裁示不採(見規則帳本〈delAll 通道語意〉).
- 做法:提議嚴格化前,先查既有測試是否已把現況鎖為設計,再決定列預設或選項.

### E37 外審者無回應時的替代(2026-10-17,run02)

- 事實:muse 三次探測(派工腳本 100 s、`opencode run` 90 s/100 s)皆無輸出且 `opencode auth list` 為 0 credentials;改 Agent 子代理(前景、約 22 分),審查包用「唯讀副本目錄+任務書+只准寫 out/」;子代理與主責同模型家族,獨立性有限,但「找漏格+逐條對原始碼」之任務書抓到最重要缺陷(`length`).

### E38 `$in` 成本與 `MAX_IN`(2026-10-17,run02 實測)

- 事實:mingo 系 `$in` 每列重建 HashMap,成本 ∝ 列數×元素數:8000 列×10000 元素 4.85 s、×1000 元素 216 ms(自建 lowdb 夾具、行程內直呼 `wo.select`、元素皆不命中);深度巢狀 `$not` 1500 層單次占用事件迴圈約 400 ms,1900 層由傳輸層 `invalid request packet` 拒收.上限 1000 依此訂,不開 opt.

### E39 實作 R15 之經驗:測試字元的表達、變異首輪存活、lint、與帳本不受版控(2026-10-17,run03)

- 事實:①Edit 工具會把 `new_string` 內的 `\uXXXX` 還原為實際字元(實測:試圖寫 `'́abc'` 結果檔內成了實際組合符號,再改寫 `\\u0301` 則成了兩個反斜線),肉眼也分不出預組字元與「e + U+0301」;「鍵含組合符號」測試首輪未抓到變異 M10(識別字不含 `\p{M}`),推論為所用 `école` 是預組字元(`\p{L}` 即通過;未回頭驗首輪檔之位元組).改以 `String.fromCodePoint(0x301)`、`String.fromCodePoint(0)` 組字元,檔內不留任何實際組合符號(`grep -c` 其位元組 `\314\201` 為 0 確認).②首輪 47 個變異存活 2 個(M10;M43 `opt.requireKey` 以真值判斷——只測了 `requireKey:false` 與 `'true'` 配 `{}`,未測未給之 find 配真值但非 true),補強後整組重跑存活 0——變異結果要在最終版測試檔上再跑一次.③專案 eslint(standard + stroustrup brace-style + quote-props consistent)對測試檔亦生效:一行式 `{ n++; return 'alpha' }`、`"na'me"`、混用引號之物件鍵皆觸發;`eslint --fix` 只改格式,刻意的稀疏陣列 `[, 'a']` 須手加 `// eslint-disable-next-line no-sparse-arrays`.④`.gitignore` 含 `CLAUDE*.md`、`tmp`、`test/_tmp`:帳本與經驗檔不受版控,`git status` 看不到其改動,不能以 diff 審帳本.⑤w-serv-orm 工作樹(未提交)已含 `mapOwn`(R-OBJ-01,不用 lodash `each`、`Object.fromEntries` 建自有屬性、select/delAll 擋自有 `__proto__` 鍵)之修正,但本套件 `length` 之暫行拒絕依業主裁示保留至另行裁示.
- 做法:①測試內需要的特殊字元(NUL、組合符號、孤立代理字元)一律以 `String.fromCodePoint` 組成,不在原始碼內留字面字元或 `\u` 跳脫;②紅綠檢查之替身:修前快照內放一個只匯出常數的 `src/checkFind.mjs`,讓測試檔可載入,純函數測試因修前無該模組不列入紅綠統計;③新檢核類測試於每條 `it` 註解標 `[重現]`/`[鎖定]` 與規格句(`R15 S<n>`),紅綠結果須與標註逐條相符(本次資料通道與真 HTTP 共 27 條:16 紅 11 綠,即 api 7 紅 6 綠、unit 資料通道 9 紅 5 綠).

### E40 聚焦外審之派工與收回(2026-10-17,run03)

- 事實:①派 opus(`claude-opus-5-5`、`--effort xhigh`、`--output-format stream-json --verbose` 使過程有輸出可監看,19.5 分,10 條)與 gpt-6.1-sol(`--config model_reasoning_effort="max"`、`--json`,23.8 分,9 條),皆 `timeoutMs` 3600000、detached 啟動、同時進行;審查包為 diff 與新檔之副本(`tmp/run03/review/pkg/`)加規格句檔,提示詞要求第一行原文引用 `checkFind.mjs` 第 1 行作能力探測(兩者皆通過),探測限在各自輸出目錄之副本.②收回後以 `git status` 核對本 repo、三個下游與 w-serv-orm 無非預期改動(w-serv-orm 之既有未提交改動屬他任務).③兩位審查者共 19 條,合併後 13 格(契約 3、文件 3、測試漏洞 7),測試漏洞類除「缺經真 procOrm 之測試」(本套件無 w-serv-orm 相依,未補)外皆以「新增變異於外審前之測試存活」自行證實(M47～M59 於 39 條全綠之舊測試存活),功能面無一條是會經 JSON 往返放行有害形狀者;實質產出是 (a) `checkFind` 對非 JSON 可達之敵意物件的契約(不拋出、洞與額外屬性並存)、(b) 文件缺漏(id 數字轉型、operOrm/鉤子亦收凍結複本、嚴格模式措辭、方法名精確比對)、(c) 測試補強.④殘留之 `codex.exe`(VS Code ChatGPT 擴充之 app-server,建於 2026/10/14)非本次派出,以 CommandLine 與建立時間確認,未動.
- 做法:①外審提示詞須同時給「已定案不要當缺陷」清單,否則會重提設計要求;②審查者提出之測試漏洞,以「新增變異於舊測試存活、於新測試被抓」逐條證實,不憑其敘述採納;③`MUT_TEST_DIR`、`MUT_IDS` 環境變數可讓 `tmp/run03/mut.mjs` 以舊測試重跑指定變異;④審查者的 stream-json 日誌可達 1.5 MB,不整份讀,以輸出目錄是否出現 `review.md` 與 `result.json` 判斷完成.

### E41 `$in` 上限由逐鍵改為整個 find 合計(2026-10-17,run04)

- 事實:外審 opus 實測 2000 列、各條件皆命中:1 鍵×1000 元素 54 ms、64 鍵×1000 元素 2896 ms(約 54 倍),逐鍵 1000 之上限實際讓單次 find 可帶 64,000 元素;業主裁示改為整個 find 之 `$in` 元素總數 ≤1000(原因碼仍 `tooManyIn`).實作為單點:`checkFind` 內 `total += n` 於逐元素檢查之前累加並與 `MAX_IN` 比較,故宣告長度很大之稀疏陣列不致被迭代;同一 find 內先前鍵已滿額時,後鍵即使為 `new Array(1e9)` 亦先得 `tooManyIn`.空 `$in` 與等值純量不占額度.
- 做法:邊界測試須同時驗「合計恰 MAX_IN 放行且各鍵元素數與內容完整保留」(2 鍵 600+400、4 鍵各 250、64 鍵各 15)與「合計 MAX_IN+1 拒絕」(600+401、滿額一鍵再加 1 元素之另一鍵、64 鍵各 16);變異須含「改回逐鍵計」「以鍵數代元素數」「單鍵計數封頂」「起算差一」.

### E42 系統函數之身分關卡與輪詢(2026-10-24,webdata-run01,w-serv-broadcast 1.1.11)

- 事實:①`[sys:polling]` 輸入為 `{ clientId, __sysToken__ }`,不是資料通道之 `{ __sysInputArgs__, __sysToken__ }`,由 w-serv-broadcast 在資料通道之前處理,審計(inv01)時完全不經 `getUserIdByToken`;1.1.11 起其 `opt.verifyPolling`(伺服端,嚴格回傳 `true` 才放行,其他值、拋錯、reject 一律以固定訊息 `[sys:polling] permission denied` 拒絕,原因只經其 error 事件 `{msg, err}`)與前端 `opt.getToken`(每輪輪詢前呼叫,放於 `__sysToken__`)即為正式鉤子,本套件不再取出其 execute 監聽(審計原型之作法已棄).②有鉤子時其回覆為非同步,同一事件物件上於其後註冊且同步回應 `[sys:polling]` 之監聽(本套件 Exec 原會回 invalid token/invalid input)會搶先結算,故 Exec 須略過(E05).③clientId 由前端自訂,不綁定身分則知道他人 clientId 者可取走其佇列之廣播;綁定 = 首次放行時記 clientId→userId,生命週期同在線身分(clientLeave 解除,clearBroadcast 清除),被拒絕之輪詢不建立或刷新.④w-serv-broadcast 之 error 派發經 1ms 計時器、clientEnter 經在線偵測(50ms),測試斷言事件前須等待(單元測試輪詢輔助等 120ms).⑤真 HTTP 下前端 `error` 事件混雜 w-conver-hapi 每次嘗試失敗之字串(如 `[sys:polling] permission denied`)與 w-serv-broadcast 之 `{msg:'[sys:polling] error', err}`,斷言以 `msg` 找特定來源(同 E24 ④).⑥前端 `WServWebdataClient` 的 `getToken` 直接交給 w-serv-broadcast 前端,輪詢每輪亦呼叫之;測試輔具 `genRun` 的 `nToken` 於通訊物件見輪詢時扣回,各〈停止〉測試之語意不變.
- 做法:①新增「系統函數 × token 狀態 × sysFuncsPublic 設定」之表驅動測試時,預期值寫成人工列出之 pub 表(不由程式推導),避免與實作互為同義反覆.②輪詢之身分關卡獨立成 `src/genPollingGate.mjs`(鉤子與綁定同處),可直接單元測試其綁定/解除/停止;伺服端組裝處(WServWebdataServer)只接線.③變異驗證(於 `./tmp` 副本逐一施變異,不動 repo 之 src):拿掉鉤子注入、拿掉歸屬檢查、sysFuncsPublic 全公開,以及其他項,結果見帳本〈測試對照〉.變異腳本之坑:a.`find` 若只是原行之**前綴**,取代後尾端殘留文字會變成程式碼(如行尾註解被切掉)而造成語法錯誤,變異「被抓到」只是載入失敗——腳本須於施變異後 `node --check`,find 取整行;b.CRLF 檔(本套件僅 `WServWebdataClient.mjs` 為 CRLF,其餘 LF)之多行 find 須轉換換行;c.bash 的 `grep -c $'\r'` 在此環境不可靠,換行判斷用 node 讀檔數 `\r\n`.
- 事實(外審 sol,2026-10-24,12 條):屬實並改碼 2 條(sysFuncsPublic 須先取快照再檢查——自訂迭代器使索引檢查與展開不同〔#4〕;clientLeave 監聽須在 try 內註冊,註冊失敗時由 catch 停止已建構之廣播〔#6〕)、改設計 1 條(輪詢「無 token 鍵不反查」之例外與「反查 reject 一律拒絕」不一致,改為無鍵以空字串反查,每輪恰 1 次〔#3〕)、補測試 6 條(預設 getUserIdByToken 實際呼叫三系統函數〔#7〕、同一他人身分連續被拒不得誤刪原綁定〔#8〕、falsy 拒絕值〔#9〕、sysFuncsPublic 8 個子集〔#10〕、任意字串 clientId 與大小寫〔#12〕、非字串 token〔#1〕)、修既有測試 1 條(#11,見下)、文件限定 1 條(歸屬為先到先綁〔#5〕)、實測屬實並記為已知限制 1 條(#2,離線後至佇列被修剪前〔≤1 秒〕他人可重新綁定並取得離線者遺留之廣播,見 L22 ③,根治在 w-serv-broadcast).
- 做法(#11 的教訓):以「第 N 次 getToken 呼叫」製造時序的既有測試(綁定前廣播),下層新增呼叫 getToken 之處(輪詢每輪)後會**默默失去原本要製造的情境而仍綠**;凡以呼叫次數計時序之測試,下層行為變動後須以變異(拿掉被守護之閘門)確認仍會紅.

### E43 預設相容、嚴格設定由使用端顯式選擇(2026-10-24,webdata-run02,主控改裁 Q1②)

- 事實:①已發布之 w-web-perm/api/task/sso 前端建置檔用的是舊前端元件,其輪詢輸入恰為 `{ clientId }`(不帶 `__sysToken__`);預設收緊(只公開 `[sys:getFuncList]`)會使其即時同步失效、sso 登入頁不可用,故預設改回三者皆公開(`['[sys:getFuncList]','[sys:polling]','[sys:getTableTags]']`),嚴格設定由使用端顯式 `['[sys:getFuncList]']`(建議於其前端改用帶 token 之元件的同一版本設定).②相容的關鍵不只預設值:perm/api/task 之 `getUserIdByToken` 對空 token fail-closed 地 reject,若輪詢「未帶鍵」亦以空字串反查,舊前端輪詢仍會被拒——故 R17 ② 恢復「無鍵不反查、以空身分處理」(webdata-run01 外審 #3 曾改為無鍵亦反查,因此取代);帶鍵者仍每輪恰反查 1 次且 reject 一律拒絕,無鍵不構成繞過(無身分＝與反查得空字串同,放行與否只看 sysFuncsPublic).③「舊前端元件」之測試夾具:官方前端於其通訊物件之 `execute` 剝除輪詢輸入之 `__sysToken__`(線上輸入與舊元件相同);另以 `git archive 3259a8d src`(run01 前)取得真實舊 `WServWebdataClient`,對最終碼伺服端真 HTTP 實跑(perm 預設、sso 預設、嚴格)作一次性驗證.④clientId 歸屬(R17 ③)在預設(公開)下仍作用:w-serv-hapi 之 `api-sync-authorize` 以「測試中途變更 token 使身分由 admin 變空」模擬無權限,同一 clientId 的輪詢因歸屬被拒,預設下仍紅——須改以授權函數(旗標)模擬,屬 hapi 測試設計而非設定,見修正報告.
- 做法:預設值變更後,所有依賴「預設＝嚴格」的既有新測試要逐一改為顯式嚴格設定(輪詢被拒只發一則 error、匿名收不到廣播等),並新增預設相容測試;變異須含「預設改回只公開 getFuncList」「預設缺 polling」「預設缺 getTableTags」「無鍵一律拒絕」「無鍵亦反查」.

### E44 診斷輸出(R18):盤點、單一出口與 token 遮罩(2026-10-28,webdata-run01 第二個,Gitea issue #12 連動)

- 事實:①本套件 `src/` 實際會執行之 console 只有 2 處(前端 `callHook` 之 `console.error(標籤, err)`,伺服端建構開頭之固定文字);其餘 67 行 console 字樣中 25 為已註解掉之程式碼、38 為 JSDoc 範例、2 為說明文字——「有大量 console」不等於「有大量輸出站點」,盤點須逐行分類(code／commented-out／jsdoc-example／prose)而非只計數.②前端 `WServWebdataClient` 會打包進瀏覽器,w-serv-orm 版 `getDiag.mjs` 用 `util.types` 不能照搬;改以 `instanceof Error`、`Object.prototype.toString`、`Array.isArray`、`ArrayBuffer.isView` 與 `Reflect.ownKeys`(`grep` 驗無 Node 內建模組).③本套件沒有「資料值」類的 console,真正會外漏之內容是使用端回調拋出之錯誤原文(可夾帶資料列、使用者 id、token),所以預設摘要只取回調函數名稱、建構子名稱與機器代碼,不取訊息文字與 `name`(可被指定為任意文字).④**下層輸出不在 src 內**:w-serv-broadcast `genEeEmit.mjs:40`、w-sync-webdata `genEmit.mjs:53` 於無 error 監聽者時 console.error 輸出 error 事件內容,wsemi `evEmit` 於監聽器拋錯且無 error 監聽者時 console.error;事件內容屬契約不得改,故只在 README／JSDoc 載明「請掛 error 監聽」並列為 L24,根治屬下層.⑤w-serv-hapi 之 `unit-optDoc`(`test/unit-optDoc.test.mjs`)比對本套件伺服端與前端 JSDoc 之 `@param opt.X` 與其 `src/WServHapiServer.mjs`、`src/WServHapiClient.mjs`:本套件新增選項必使其轉紅,須在報告列為下游動作.
- 做法:①token 遮罩次序是真實的坑(實測紅):若先逐一取代「已知 token」,測試輔具預設 token `'tok'` 會把 `token=…` 字樣前三字換掉,後續鍵值樣式比對落空而**真正的 token 值外漏**;正解是先樣式(Bearer、`token=`、`"__sysToken__":"…"`)再已知 token,已知 token 以單一正規式一次取代(長者優先、元字元跳脫),並以遮罩字樣切段不重掃已插入之 `[token]`(否則短 token 會截入遮罩字樣本身).②前端 `getToken` 包裝只記錄(回傳同一值或同一 promise、呼叫次數不變),須同時交給 w-serv-broadcast 前端(輪詢亦取 token);變異「輪詢之 token 不記錄」「promise 之 token 不記錄」皆需有測試抓到.③診斷輸出測試之敏感值用四種(使用者 id、資料列之值、token、錯誤原文),`hasSecret()` 對整個擷取結果的 JSON 掃描,比逐欄斷言更不易漏;api 層擷取整段連線過程(取函數清單、輪詢、同步、取資料)之全部 console(log/error/warn/info/debug),驗證本行程無任何輸出含敏感值.④修前紅:`git archive HEAD src` 解到 `./tmp/…/old/src`,另放新 `getDiag.mjs` 當替身使測試可載入,把新測試複本跑於其上(最終測試紅 21 綠 23;綠者為模組自身之單元 12 與行為鎖定 11〔契約不變 8、伺服端固定文字 3〕——綠者正是「只動診斷輸出」之證據);既有測試複本改讀該 src(盤點測試改指向複本路徑).⑤quiet-run 排隊等鎖可達 8 分鐘以上(兩槽被其他套件占滿),工具呼叫 590 秒即被移到背景:長指令一律 `run_in_background` 並給 `--timeout`,等待改用背景 until 迴圈(前景 `sleep` 被守門擋).⑦外審(terra max)兩輪共 52 條,教訓:a.**包裝使用端傳入之值要「原樣交還」**:最初對 `getToken` 回傳值 `t.then(note, …)` 或包成新 promise,被實測推翻(對有狀態 thenable 多呼叫一次 then 使實際送出之 token 改變、對自訂 then 回 rejected promise 者多出 unhandledRejection、額外微任務改變停止競態、`instanceof` 觸發 Proxy 陷阱);定稿作法:本套件請求路徑於 `await` 取得後才記錄(不動 getToken 之呼叫與回傳),輪詢路徑只對原生 promise 以 `Promise.prototype.then.call(t, note, noop)` 另附記錄分支並回傳同一個 `t`——審查者用新舊並排夾具(getToken 次數、then 呼叫與讀取次數、送出值、微任務序列、停止競態)證實與修前逐項相同;記錄型別判斷改用 `String.prototype.valueOf.call`(內部槽判定,不觸發陷阱,跨 realm 亦可)而非 `instanceof`.b.遮罩次序與單次掃描:Bearer、鍵值樣式、已知 token 併成一個比對式,順序決定同一位置誰先匹配;Bearer 要判單字邊界(`notBearer`),邊界失敗時其中的已知 token 仍遮罩;巨大單一字面比對式會被 V8 拒絕(`SyntaxError: Invalid regular expression`,200000 字元實測),故過長(>4096)或合計過大(>65536)之已知 token 改以切割取代.c.正規式量測:審查者以 10 萬～100 萬字元之 `token` 後接空白、未結束引號、重複 token 等構造最壞輸入,皆線性(未見災難性回溯).d.「現狀可信、取捨載明」與「改碼」要分清:審查者的高嚴重度中,約三分之一是對抗性構造(Proxy 偵測、自回傳 thenable、species getter),只在 README／L24 ⑦ 載明範圍,不為其改變主流程;能用低風險小改解決者(`typeof` 檢查、跨 realm 拆箱、LRU、反斜線接換行、Symbol 描述、內建 byteLength getter、attach 深度上限)才改,並各補測試與變異.e.測試漏洞:`JSON.stringify` 搜敏感值漏掉 `Error` 之不可列舉 message／stack 與 Symbol,改 `util.inspect({showHidden,customInspect:false})`;被審查者逃過之 4 個變異(email 形 code、6000 字元以上 token、回調多收一個引數、getToken 同步拋錯被吞)各補一條測試.f.最終變異 69 個被抓 66,存活 3 皆有說明:M13(負向預查為冗餘,等價)、M60(被合計上限涵蓋,等價)、M61(合計上限防禦性,V8 對交替式總長無已知上限〔524288 字元可編譯〕,單一字面比對式上限介於 20000～50000 字元)——存活變異要逐個分辨「等價」「防禦性」「測試漏洞」,漏洞者補測試(例:M18 深度上限→補『恰 8 層』斷言).g.等鎖與背景:quiet-run 排隊可達 40 分,背景指令的 `timeout` 要大於預期排隊時間(曾因 30 分被終止);長工作之驗證批次(變異)需「改碼後重跑」,故改碼前先決定是否繼續等,避免舊碼之結果作廢.⑧變異驗證腳本(隨報告附件留存為 `runMut3.mjs`)放 `./tmp/webdata-run01/mut/`(於複本施變異,每個先 `node --check`,find 必須恰出現一次〔`        if (isErr) {` 為 `                if (isErr) {` 之子字串而重複,需帶後一行區別〕,對照組 M00 須綠,以 mocha json reporter 輸出判定).
