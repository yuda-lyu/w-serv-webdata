import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import last from 'lodash-es/last.js'
import dropRight from 'lodash-es/dropRight.js'
import genPm from 'wsemi/src/genPm.mjs'
import pmTimeout from 'wsemi/src/pmTimeout.mjs'
import evEmit from 'wsemi/src/evEmit.mjs'
import isobj from 'wsemi/src/isobj.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import ispm from 'wsemi/src/ispm.mjs'
import isThenable from 'wsemi/src/isThenable.mjs'
import isCallbackFun from 'wsemi/src/isCallbackFun.mjs'
import chkReadable from 'wsemi/src/chkReadable.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import WSyncWebdataClient from 'w-sync-webdata/src/WSyncWebdataClient.mjs'
import WServBroadcastClient from 'w-serv-broadcast/src/WServBroadcastClient.mjs'
import cvToken from 'w-serv-broadcast/src/cvToken.mjs'
import genPollToken from 'w-serv-broadcast/src/genPollToken.mjs'
import { bindFuncByPath, addFuncByPath, getFuncByPath } from './funcPath.mjs'
import checkEmitter from './checkEmitter.mjs'
import removeListeners from './removeListeners.mjs'
import { readRequired } from './readOpt.mjs'
import { checkOptLog, genDiag } from './genDiag.mjs'
import genTokenBook from './genTokenBook.mjs'


//OPT_KEYS, 本端全部選項: 建構時依序各讀取一次(業務鍵在前, 診斷鍵在後), 其後opt被改寫不影響
//getToken、getServerMethods、recvData給了而無效者拋錯, 不可靜默改用預設; 其餘型別不對者視為未給而取預設, opt.debug為true時提示
const OPT_KEYS = ['getToken', 'tokenTimeoutMs', 'getServerMethods', 'recvData', 'getRefreshState', 'getRefreshTable', 'getBeforeUpdateTableTags', 'getAfterUpdateTableTags', 'onTrace', 'logDetail', 'funLog']


//isGiven, 有給(不為undefined與null)
let isGiven = (v) => {
    return v !== undefined && v !== null
}


/**
 * 瀏覽器端之資料控制與同步器
 *
 * 設定錯誤(instWConverClient未給、非事件物件(emit、on非函數，或無removeListener與off)或無execute函數，opt給了而非一般物件，getServerMethods、recvData非函數，或getToken有給但非函數)於建構任何元件之前拋錯；其餘回調函數、onTrace、logDetail與funLog給了而型別不對或讀取拋錯者視為未給而取預設，不拋錯，opt.debug為true時提示；執行環境須內建AbortController(停止時中止在途請求所需)，缺者於設定檢查之後、建構任何元件之前拋'AbortController is not available'。連線後先取得可呼叫函數清單並綁定，綁定完成前收到之同步廣播一律略過，綁定後即以當下全部資料表時間戳同步，不會遺漏。某表取資料失敗(例如表操作select被拒絕、傳輸失敗，或前端缺該表之表操作)時不呼叫recvData、不推進該表時間戳，前端既有資料維持不變，並發出error事件(內容為{msg,err,tableName,timeTag}，err為原拒絕值)，之後再收到同一時間戳(例如任一同步表變更之推播)時重抓。取資料失敗中，前端缺該表之表操作者err為'can not find table operations'，表名見tableName。各回調函數拋錯或(回傳Promise者)拒絕時改發出error事件，不中斷同步，本套件不等待其Promise完成。建構途中(擴充通訊物件或註冊監聽時)拋錯者，先停止輪詢並移除已掛之監聽再拋出原錯誤。
 *
 * 重取：伺服端於執行中加入資料表(見WServWebdataServer之addTables，以mode為'syncFuncs'之廣播告知)，或廣播可能遺失(w-serv-broadcast前端之missed事件，例如伺服端重新啟動、離線過久、輪詢之回覆於途中遺失)時，自動重新取得函數清單與全部資料表時間戳並同步，毋須重新載入，亦不待其後之寫入。新增之函數補綁於getServerMethods所給之同一物件，補綁後發出addServerMethods事件(內容為{ names }，names為新增之函數名陣列；沒有新增者不發出，首次綁定者亦不發出)，getServerMethods仍恰呼叫一次，故使用端須保留該物件本身，以展開等方式複製者不會得到新函數。補綁只及尚無成員之位置：既有成員(含使用端已替換或刪除者)皆不動；新函數名與既有成員衝突者略過並發出error事件(內容為{ msg: 'can not bind server method', err, name }，name為函數名，同一函數名只通知一次)；伺服端已無之函數不移除，呼叫時由伺服端拒絕。一次只有一個重取在途，期間再收到告知者(不論幾次)於結束後恰再做一次；期間已認得之表照常同步，尚不認得之表由重取取得而不發出error事件。函數清單、時間戳或同步表資料未得到伺服端之回覆者(例如傳輸失敗、取得token失敗或逾時)發出error事件，並於下一次輪詢成功、再次連線(w-serv-broadcast前端之open事件)、missed事件或收到廣播時再做：重新取得函數清單與時間戳，未取得之表隨之重新取資料；首次取得亦同(成功時才首次呼叫getServerMethods)。伺服端已回覆而拒絕者(例如permission denied)發出error事件，不因此再做。重取不重抓未失敗之表：就同一時間戳取資料仍在途，或伺服端已回覆而拒絕者，該次略過(亦不列於該次getRefreshState等回調函數所得之時間戳)；惟missed事件或加入資料表發生時已送出者，可能出自原伺服端或原權限，於其後之重取交付時仍未取得者一律重新取資料(其間已取得者不再取)，其後才送出者(例如取時間戳期間由廣播所起)照常略過。連續未完成者逐輪拉長間隔：第一次失敗後於下一次輪詢成功即再做，同一批未完成者連續重取n輪仍未完成者，隔min(2^(n-1), 32)次成功之輪詢才再做(依序為1、2、4、8、16、32次，其後皆為32次；輪詢約每2秒一次)，間隔大於1次時不因收到廣播而提前；全部完成、出現新的未完成項目、再次連線、missed事件或加入資料表時重新計算。不在自動再取之列者有三：①使用端自行呼叫之函數。②使用端以未保留this之函數(例如箭頭函數)替換表操作select之表：其失敗不引起重取，待下一次收到時間戳之廣播(任一同步表變更)時才重新取資料，惟因其他原因重取時一併重新取資料。③[sys:getTableTags]被伺服端拒絕(無權取得時間戳)之前端之同步表資料：其未得到回覆者照常引起重取，即重新取得函數清單與時間戳而再得一則permission denied，但得不到時間戳而不會取得該表，該表待下一次收到時間戳之廣播時才重新取資料。重取之某一請求懸置(連線不斷亦無回覆)者，至該請求結束前不另做，待重取所得之更新隨之延後(已認得之表仍依廣播同步)，每次嘗試之上限為通訊物件之逾時(例如WConverhpClient之opt.timeout，預設5分鐘)，其後另依通訊物件之重試次數。
 *
 * 函數之判定：函數類之設定(instWConverClient之emit、on、execute、removeListener與off，opt.getToken、getServerMethods、recvData、各回調函數與onTrace)須為可讀且非generator函數(async與sync)之函數(以typeof判定為函數，含函數之Proxy與帶偽標籤之函數)。讀取即拋錯者(例如已撤銷之Proxy)與generator函數(async function*與function*，呼叫它只回傳產生器物件而不執行函數本體)視同非函數：getToken、getServerMethods、recvData拋該鍵之設定錯誤，其餘回調函數與onTrace視為未給，removeListener、off須至少一者可用。$fapi等請求之末參數為可用之函數者作為進度回調(不送出)，generator函數(async與sync)同其他值作為一般資料參數送出，不可讀者reject 'invalid args[<i>]: must be a readable value'且不送出。同步表之select(取自getServerMethods所提供之物件)被使用端替換為不可用之函數者，該表以'can not find table operation select'失敗。
 *
 * 身分驗證責任：本套件不驗證token，只依opt.getToken於每個請求(含輪詢)帶使用方提供之token；驗證一律由伺服端使用方注入之函數負責(getUserIdByToken反查執行身分，即驗證身分，須完整驗證，不可只解碼或只查id)，前端不可視為已驗證。
 *
 * 回傳之事件物件即傳入之通訊物件，其上之error事件另含w-serv-broadcast之輪詢失敗({msg:'[sys:polling] error',err}，例如伺服端已停止廣播或通訊服務，或輪詢被伺服端以'[sys:polling] permission denied'拒絕)與通訊物件自身之錯誤(例如WConverhpClient每次嘗試失敗之訊息)。
 *
 * 停止時呼叫clearBroadcast與clearSync(兩者皆須呼叫，皆可重複呼叫)。任一者被呼叫後，本套件即移除其掛於通訊物件之監聽，不再重取，不再呼叫getServerMethods、recvData與getRefreshState等回調函數，不再發出本套件之error與addServerMethods事件，亦不再送出本套件之請求(取得函數清單、時間戳與同步表資料，含停止時尚在等待getToken者與於getToken之內停止者，其等待隨即結束而不留計時器)；停止時已交給通訊物件之本套件請求一併中止(經通訊物件execute之opt.signal)，通訊物件不再為其重試、不再發出其各次嘗試失敗之error，亦不再為其呼叫通訊物件之getToken；中止前已發出之error不收回，伺服端已開始之處理照常完成而其結果忽略。通訊物件之execute不支援opt.signal者(例如w-conver-hapi 2.1.8之前之WConverhpClient)無法中止，停止前已交給它之請求於其重試期間仍會發出各次嘗試失敗之error，於停止後才回到之結果一律忽略。停止前已被呼叫之回調函數於停止後才拋錯或拒絕者改以診斷輸出(console.error)，預設只輸出固定標籤與不含資料值之摘要(回調函數名稱、錯誤類別與代碼)，不輸出錯誤原文，見opt.logDetail與opt.funLog。w-serv-broadcast之事件(openOnce、broadcast與輪詢之error等)於clearBroadcast後、w-sync-webdata之事件於clearSync後才停止，故只呼叫其一時，另一下層依其自身之規則繼續(例如只呼叫clearBroadcast時，停止時在途之同步表資料請求被中止(通訊物件不支援opt.signal者為其於停止後失敗時)，由w-sync-webdata以其拒絕值為err發出帶表名之error，中止者之拒絕值為'stopped by clearBroadcast or clearSync'(執行環境不支援abort(reason)者為name為AbortError之錯誤)；於停止後才派發之取資料因無監聽者而由其結束並發出error)。兩者皆呼叫後可於同一通訊物件重建；只呼叫其一即重建時，未停止之下層仍屬舊實體而與新實體並存。中止只及於本套件自身之請求：同一通訊物件上w-serv-broadcast之輪詢依其自身之停止規則，使用端自行呼叫之函數(getServerMethods所提供者，其仍會呼叫getToken)不受停止影響，照常完成或依通訊物件之重試失敗。getServerMethods所提供之物件，本套件同步時亦由之取用表操作select；使用端替換其函數而未保留this者，該表之同步請求不再視為本套件之請求(停止時不中止，未得到回覆時不自動再取，見〈重取〉)。
 *
 * @class
 * @param {Object} instWConverClient 輸入通訊服務實體物件，須為具emit、on、execute與removeListener或off函數之eventemitter3事件物件(例如WConverhpClient所建立者)，各函數可為繼承而來，未給、非事件物件(emit、on非函數，或無removeListener與off)或無execute函數時拋錯。通訊物件之重試(例如WConverhpClient之opt.retryMain，預設3次)會使後端函數再執行一次：伺服端已執行而回應未送達者亦重試；不可重複執行之操作由使用端自行避免重複，或把重試次數設為0(失敗即拒絕)
 * @param {Object} [opt={}] 輸入設定物件，預設{}；須為一般物件，給了類別實例、陣列、字串、函數等時拋錯('invalid opt: must be a readable object')。各選項只於建構時讀取一次，其後改動opt不影響
 * @param {Boolean} [opt.debug=false] 輸入是否提示給錯之選項，預設false。恰為true時，getToken所得不是可送出之值者提示一則；tokenTimeoutMs、getRefreshState、getRefreshTable、getBeforeUpdateTableTags、getAfterUpdateTableTags、onTrace、logDetail、funLog給了而型別不對或讀取拋錯、致取預設者各提示一則(同一鍵每行程只提示一次)，全文如'[w-serv-webdata WServWebdataClient] invalid opt.getRefreshState: must be a function, using default none'，不含傳入之值；有給有效之opt.funLog時只交給它(全文, { fn, reason, key })，否則以console.warn輸出。未宣告之鍵(例如拼錯鍵名)不提示
 * @param {Function} [opt.getToken=()=>''] 輸入取得使用者token的回調函數，可使用sync或async函數，有給但非函數時拋錯，預設()=>''。須回傳字串或有限數字(數字以其文字送出)，或以之完成之Promise(其他具then函數之物件亦可)；沒有token時回傳空字串、undefined或null，以空字串送出；輪詢與函數呼叫依同一規則送出。回傳Promise者每次等候有時限(opt.tokenTimeoutMs，預設10秒)：逾時者該輪輪詢不送出而發出error事件{ msg: '[sys:polling] error', err }，該次函數呼叫不送出而被拒絕，err與拒絕值皆為訊息'getToken timeout'之Error，其後才得到之token不使用；下一輪輪詢與其後之呼叫重新呼叫本函數。token長度上限為16384個UTF-16碼元(JavaScript之length；由伺服端檢查，前端不檢查)，超過者每次請求皆被伺服端以'invalid token'拒絕(輪詢為'[sys:polling] invalid token')。其回傳值放於每個請求(含w-serv-broadcast之輪詢，由其opt.getToken於每輪輪詢前呼叫，故輪詢亦會呼叫本函數)之固定鍵__sysToken__，供伺服端opt.getUserIdByToken驗證身分(此即驗證身分之步驟，須完整驗證，見WServWebdataServer)；伺服端未將[sys:polling]列於sysFuncsPublic(嚴格設定，伺服端預設則三者皆公開)時，輪詢須帶可反查出非空userId之token，否則被拒絕(固定訊息'[sys:polling] permission denied')而不連線，error事件為{ msg: '[sys:polling] error', err }；使用本版元件(輪詢帶token)者，建議伺服端設為只公開['[sys:getFuncList]']。首輪輪詢即需token：w-serv-broadcast 1.1.84起前端建構後立即輪詢一次(於建構子回傳後之計時器階段發出，不等滿一個輪詢週期；其後約每2秒一次)，首輪即呼叫本函數，故token須於建構時即可取得(例如登入後才建構，或使用w-serv-hapi之useWaitToken為true)，或本函數回傳於token備妥時才resolve之Promise(首輪即等候其結果，期間不另發輪詢；等候逾opt.tokenTimeoutMs者該輪失敗而發出一則error，下一輪重新呼叫本函數)，否則首輪帶空字串：伺服端驗證輪詢身分而拒絕空身分者(sysFuncsPublic不含[sys:polling]，或getUserIdByToken對空字串reject)拒絕該輪並發出一則{ msg: '[sys:polling] error', err }，下一輪起帶token而放行；伺服端公開輪詢且getUserIdByToken對空字串得空字串(匿名)而對有效token得非空userId者，首輪以匿名放行，下一輪帶token即放行並改綁為該身分，其間之廣播照常取得；getUserIdByToken對任何token皆回空字串者身分恆為匿名。token隨請求明文送出，傳輸安全由使用端與通訊層負責
 * @param {Integer} [opt.tokenTimeoutMs=10000] 輸入每次等候getToken所回傳Promise之時限正整數，單位為毫秒ms，須在1至2147483647之內，數字字串亦可，無效值取預設，opt.debug為true時提示。適用於本套件之各請求(取得函數清單、時間戳與同步表資料)與使用端呼叫之函數，同值轉交w-serv-broadcast前端供輪詢使用；逾時之處置見opt.getToken。只限取得token，不限函數執行之時間；同步執行中之函數無法中斷，預設10000
 * @param {Function} opt.getServerMethods 輸入提供操作物件的回調函數，前後端通訊先取得可呼叫函數清單，映射完之後，後端函數都將依函數名之路徑放入物件當中(例如'tabA.select'放入為obj.tabA.select)，並通過回調函數提供該物件，恰呼叫一次，其後新增之函數補綁於同一物件(見上方〈重取〉)，必填，非函數時拋錯
 * @param {Function} opt.recvData 輸入取得變更表資料的回調函數，必填，非函數時拋錯
 * @param {Function} [opt.getRefreshState=null] 輸入取得資料表時間戳是否需更新之回調函數，給了而非函數者視為未給，取預設，opt.debug為true時提示，預設null
 * @param {Function} [opt.getRefreshTable=null] 輸入取得資料表即將更新之回調函數，給了而非函數者視為未給，取預設，opt.debug為true時提示，預設null
 * @param {Function} [opt.getBeforeUpdateTableTags=null] 輸入取得更新資料表時間戳前之回調函數，給了而非函數者視為未給，取預設，opt.debug為true時提示，預設null
 * @param {Function} [opt.getAfterUpdateTableTags=null] 輸入取得更新資料表時間戳後之回調函數，給了而非函數者視為未給，取預設，opt.debug為true時提示，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入診斷輸出是否還原為完整細節(含資料值與錯誤原文，供除錯)，給了而非布林者視為未給，取預設，opt.debug為true時提示，預設false。本套件僅有一處診斷輸出(停止後才拋錯或拒絕之回調函數，console.error)，預設只輸出固定標籤'[w-serv-webdata] callback error after stop'與摘要{ hook, errType, errCode }(回調函數名稱、錯誤類別與代碼)，不輸出錯誤原文；設為true時再輸出該錯誤之完整內容。憑證與token一律遮罩為'***'(logDetail與funLog亦然，由wsemi之getDiag提供，規則見其R-DIAG-01)：opt.getToken所得者(含輪詢所取，近期至多128個加上進行中請求者，字串內以子字串比對，長度不足4字元者不遮)、名稱含password、secret、token、cookie、authorization或api-key之鍵的值、Bearer憑證、網址內之帳密，以及字串內token=、"__sysToken__":"…"等鍵值形式之值；無法辨識之任意文字中的其他token不保證；摘要中的錯誤類別(僅內建錯誤類別名，其餘為Error)與代碼(自有屬性code，限系統與Node之具名錯誤代碼如ENOENT、ECONNREFUSED、ERR_*之內建代碼，不收整數與任意樣式)由wsemi之白名單決定。對外之錯誤值亦遮罩：error事件之錯誤引數與$fapi等請求之拒絕值(伺服端回覆之error訊息、通訊層之錯誤、getToken之拋錯與reject)含上述憑證與token者以'***'取代，不含者原樣(身分不變)；本套件自身以固定詞彙組成之拒絕值(如'stopped by clearBroadcast or clearSync')不經遮罩。只涵蓋本套件自身之輸出，不含w-serv-broadcast與w-sync-webdata等下層之輸出
 * @param {Function} [opt.funLog=null] 輸入診斷輸出函數(label, safe, detail)，給了而非函數者視為未給，取預設(寫console)，opt.debug為true時提示，預設null。給予時診斷輸出只交給它而不寫console：label為固定標籤，safe為不含資料值之摘要，detail為完整細節(該錯誤之拷貝，含資料值與錯誤原文，token已遮罩；無細節者不傳)，供使用端遮罩或轉送；拷貝時函數、二進位資料、Promise、過深或過大者以標記字串代替，不執行getter與Proxy陷阱(可偵測時)，副本之原型為內建(不沿用使用端原型)，循環參照以'[Circular]'代替；其拋錯與回傳promise之reject皆被吞下，不影響本套件流程
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，預設null(未給、非函數或讀取拋錯時忽略；給了而無效者於opt.debug為true時提示)，供測試與診斷以事件(而非等待毫秒)同步。本套件自身只有取得token之時限計時器(不另發觀察事件)，本回調收到者為所包之w-serv-broadcast前端(1.1.14起)之opt.onTrace事件，不增不減、欄位與時機以其JSDoc為準；本套件自身亦以其中之result事件得知輪詢成功(見上方〈重取〉)，先呼叫本回調再判斷；回調同步呼叫、不帶接收者，e為凍結之事件物件{ type, ... }(欄位皆為原始值)，其拋錯與回傳之rejection皆忽略，不影響輪詢與同步。type有：start(輪詢計時器建立，ms為輪詢間隔)、tick(計時器每次觸發，n為已開始之輪數，skipped為前一輪在途而略過)、request(發出第n輪輪詢，token為輸入是否帶token)、result(第n輪結果，ok、reason為'ok'、'invalid'或'error'，早於對應事件之派發)、emit(w-serv-broadcast之事件已排定於1ms後派發，name為事件名，如openOnce、open、broadcast、error)、deliver(事件已派發而監聽器皆已呼叫完，name為事件名，ok為監聽器是否皆未拋錯)、report(改以error事件或console.error通報，src為'listener'或'error'，via為'event'或'console')、stop(clearBroadcast首次呼叫完成，inflight為停止時是否有在途之輪詢)。停止後除停止當下已在進行之那次派發之deliver與report外不再通知。w-sync-webdata之opt.onTrace不轉交
 * @returns {Object} 回傳事件物件，可監聽error事件與addServerMethods事件(見上方〈重取〉)，可使用函數clearBroadcast(停止輪詢)、clearSync(釋放資料同步)停止(見上方說明)
 * @example
 *
 * import WConverhpClient from 'w-conver-hapi/src/WConverhpClient.mjs' //編譯後axios不適合執行於nodejs, 故需引用原程式碼執行
 * import WServWebdataClient from './src/WServWebdataClient.mjs'
 *
 * let ms = []
 *
 * //instWConverClient
 * let instWConverClient = new WConverhpClient({
 *     //url: window.location.origin + window.location.pathname,
 *     url: 'http://localhost:9000',
 * })
 *
 * //instWConverClient
 * instWConverClient = new WServWebdataClient(
 *     instWConverClient,
 *     {
 *         getToken: () => {
 *             return '' //Vue.prototype.$store.state.userToken
 *         },
 *         getServerMethods: (r) => {
 *             console.log('getServerMethods', r)
 *             //Vue.prototype.$fapi = r
 *
 *             //$fapi
 *             let $fapi = r
 *
 *             let core = async() => {
 *
 *                 //select tabA
 *                 await $fapi.tabA.select(({ prog, p, m }) => {
 *                     console.log('select tabA', prog, p, m)
 *                 })
 *                     .then((res) => {
 *                         console.log('tabA.select then', res)
 *                         ms.push({ 'select tabA': JSON.stringify(res) })
 *                     })
 *                     .catch((err) => {
 *                         console.log('tabA.select catch', err)
 *                     })
 *
 *                 //select tabB
 *                 await $fapi.tabB.select(({ prog, p, m }) => {
 *                     console.log('select tabB', prog, p, m)
 *                 })
 *                     .then((res) => {
 *                         console.log('tabB.select then', res)
 *                         ms.push({ 'select tabB': JSON.stringify(res) })
 *                     })
 *                     .catch((err) => {
 *                         console.log('tabB.select catch', err)
 *                     })
 *
 *                 //add
 *                 ms.push({ 'call add before': '' })
 *                 await $fapi.add({
 *                     pa: 1,
 *                     pb: 2.5,
 *                 }, ({ prog, p, m }) => {
 *                     console.log('add', prog, p, m)
 *                 })
 *                     .then((res) => {
 *                         console.log('add then', res)
 *                         ms.push({ 'call add after': res })
 *                     })
 *                     .catch((err) => {
 *                         console.log('add catch', err)
 *                     })
 *
 *                 //uploadFile
 *                 ms.push({ 'call uploadFile before': '' })
 *                 await $fapi.uploadFile({
 *                     name: 'zdata.b1',
 *                     u8a: new Uint8Array([66, 97, 115]),
 *                 }, ({ prog, p, m }) => {
 *                     console.log('uploadFile', prog, p, m)
 *                 })
 *                     .then((res) => {
 *                         console.log('uploadFile then', res)
 *                         ms.push({ 'call uploadFile after': res })
 *                     })
 *                     .catch((err) => {
 *                         console.log('uploadFile catch', err)
 *                     })
 *
 *             }
 *             core()
 *                 .catch(() => {})
 *
 *         },
 *         recvData: (r) => {
 *             console.log('recvData', r)
 *             //Vue.prototype.$store.commit(Vue.prototype.$store.types.UpdateTableData, r)
 *         },
 *         getRefreshState: (r) => {
 *             console.log('getRefreshState', 'needToRefresh', r.needToRefresh)
 *         },
 *         getRefreshTable: (r) => {
 *             console.log('getRefreshTable', 'tableName', r.tableName, 'timeTag', r.timeTag)
 *         },
 *         getBeforeUpdateTableTags: (r) => {
 *             console.log('getBeforeUpdateTableTags', 'needToRefresh', JSON.stringify(r.oldTableTags) !== JSON.stringify(r.newTableTags))
 *         },
 *         getAfterUpdateTableTags: (r) => {
 *             console.log('getAfterUpdateTableTags', 'needToRefresh', JSON.stringify(r.oldTableTags) !== JSON.stringify(r.newTableTags))
 *         },
 *     })
 *
 * //error
 * instWConverClient.on('error', (err) => {
 *     console.log('error', err)
 * })
 *
 * //sync會通過broadcast給前端還需要時間處理, 故不能於滿足條件就stop
 * setTimeout(() => {
 *     instWConverClient.clearBroadcast()
 *     instWConverClient.clearSync()
 *     console.log('ms', ms)
 * }, 14000)
 * // => ms [
 * //   {
 * //     'select tabA': '[{"id":"id-tabA-peter","name":"peter","value":123},{"id":"id-tabA-rosemary","name":"rosemary","value":123.456},{"id":"id-tabA-kettle","name":"kettle","value":456}]'
 * //   },
 * //   {
 * //     'select tabB': '[{"id":"id-tabB-peter","name":"peter","value":123},{"id":"id-tabB-rosemary","name":"rosemary","value":123.456}]'
 * //   },
 * //   { 'call add before': '' },
 * //   { 'call add after': 3.5 },
 * //   { 'call uploadFile before': '' },
 * //   { 'call uploadFile after': { name: 'zdata.b1', size: 3 } }
 * // ]
 *
 */
function WServWebdataClient(instWConverClient, opt = {}) {
    let kpExec = {} //交給使用端之操作物件, 全程為同一物件, 其後新增之函數補綁於其上
    let isBound = false //可呼叫函數是否已綁定, 綁定完成前略過同步廣播
    let isStopped = false //是否已停止(clearBroadcast或clearSync任一被呼叫), 停止後本套件不再呼叫回調函數、不再發出error事件、不再送出本套件之請求, 已交給通訊物件者以acSelf中止(通訊物件不支援opt.signal者其結果一律忽略)
    let msgStop = 'stopped by clearBroadcast or clearSync' //停止之拒絕值: 等待getToken期間停止、refreshTable內停止與中止之reason同一值

    //check, 須為可輪詢之通訊物件(具emit、on與execute之事件物件), 於建構任何元件之前檢查: w-serv-broadcast前端亦於建構時檢查同三者, 但本套件先建構之WSyncWebdataClient已擴充傳入之物件, 故前移至此
    //另須具removeListener或off: 停止時以之移除本套件之監聽(見clearBroadcast, clearSync之包裝), 缺者移除靜默失敗, 重建後舊實體之監聽仍會先處理新實體之事件
    //各函數可為繼承而來(見checkEmitter); 不具者之訊息依有無自有可列舉鍵而分
    if (!checkEmitter(instWConverClient, ['emit', 'on', 'removeListener']) && !checkEmitter(instWConverClient, ['emit', 'on', 'off'])) {
        throw new Error(iseobj(instWConverClient) ? `instWConverClient is not an EventEmitter` : `instWConverClient is not an effective object`)
    }
    if (!isCallbackFun(instWConverClient.execute)) {
        throw new Error(`instWConverClient.execute is not a function`)
    }

    //rd, 選項讀取器, 全部選項皆由此讀取, 不直接讀opt
    let rd = getOptReader('w-serv-webdata WServWebdataClient', opt, { keys: OPT_KEYS })

    //getToken, 有給須為函數; 為第一個嚴格之鍵, opt給了而非一般物件者於此拋出
    let getToken = rd.strict('getToken', () => {
        return ''
    }, isCallbackFun, 'a function')

    //logDetail, funLog, 診斷輸出之設定(見genDiag), 型別不對者取預設
    let optLog = checkOptLog(rd)

    //tokenBook, 近期取得之token(至多128個)與進行中請求之token(保留至請求結束), 供診斷輸出與對外錯誤值遮罩: 本套件請求取得token後記錄並保留至請求結束(executeShell), 輪詢之token於取得後記錄(交給w-serv-broadcast前端之getToken); 兩處皆不改變getToken之呼叫次數與拋錯
    let book = genTokenBook()

    //toToken, getToken所得之值轉為送出之token(見w-serv-broadcast之cvToken), 輪詢與其他請求共用, 故兩者送出者相同; 給了而不可用者於opt.debug為true時提示(每行程一次, 不含值), undefined與null為沒有token之正常表示(例如尚未登入)而不提示
    let toToken = (v) => {
        let token = cvToken(v)
        if (token === '' && v !== '' && isGiven(v)) {
            rd.warn('getToken', 'a function that returns or resolves to a string or a finite number', 'an empty token')
        }
        return token
    }

    //diag, 診斷輸出(wsemi getDiag之實例, 另帶diag.brief、diag.err); 對外之錯誤值(error事件、reject)為後端、通訊層或使用端回調所給之外來值, 一律經diag.err遮罩token(不含token者原樣交出, 身分不變)
    let diag = genDiag(optLog, book)

    //errsOwn, 本套件自身以固定詞彙組成之錯誤物件(見waitToken)
    let errsOwn = new WeakSet()

    //toOut, 對外交出之錯誤值: 本套件自身以固定詞彙組成之拒絕值(msgStop, 亦為中止之reason經通訊層原樣回到本套件者; 以及errsOwn)不經遮罩(固定字串經遮罩挖空會讓缺口反推短token), 其餘皆為外來值, 經diag.err
    let toOut = (v) => {
        return v === msgStop || errsOwn.has(v) ? v : diag.err(v)
    }

    //tokenTimeoutMs, 每次取得token之時限, 讀法與預設同w-serv-broadcast前端: 輪詢由其執行(轉交同值), 本套件之請求由waitToken執行
    let tokenTimeoutMs = rd.int('tokenTimeoutMs', 10000, { use: 'timer', min: 1 }, 'an integer from 1 to 2147483647')

    //getServerMethods, 必填, 於建構任何元件之前拋錯(原為建構中emit, 呼叫端此時尚未能監聽而遺失)
    let getServerMethods = readRequired(rd, 'getServerMethods', isCallbackFun, 'a function')

    //recvData, 必填
    let recvData = readRequired(rd, 'recvData', isCallbackFun, 'a function')

    //getRefreshState, getRefreshTable, getBeforeUpdateTableTags, getAfterUpdateTableTags, onTrace, 型別不對者視為未給, 取null
    let kpHook = {}
    each(['getRefreshState', 'getRefreshTable', 'getBeforeUpdateTableTags', 'getAfterUpdateTableTags', 'onTrace'], (k) => {
        kpHook[k] = rd(k, null, isCallbackFun, 'a function', 'none')
    })
    let { getRefreshState, getRefreshTable, getBeforeUpdateTableTags, getAfterUpdateTableTags, onTrace } = kpHook

    //emitError, 本套件之error事件經evEmit發出, 隔離監聽者之拋錯; 停止後不再發出(例如停止前已送出之請求於停止後才失敗)
    let emitError = (err) => {
        if (isStopped) {
            return
        }
        evEmit(instWConverClient, 'error', [toOut(err)])
    }

    //failHook, 回調函數失敗(同步拋錯或非同步拒絕)之單一出口: 以失敗到達時是否已停止判定
    //回調於自身內停止後才拋錯者, 停止後不再發出error事件, 改以診斷輸出(console.error): 使用端程式之錯誤不可無聲(同w-serv-broadcast停止後之監聽器拋錯)
    //診斷輸出預設只含回調函數名稱name與錯誤之類別與代碼, 錯誤原文可能夾帶資料值或token, 僅logDetail或funLog收得(見genDiag)
    let failHook = (name, err) => {
        if (isStopped) {
            diag('[w-serv-webdata] callback error after stop', { hook: name, ...diag.brief(err) }, () => err, 'error')
            return
        }
        emitError(err)
    }

    //callHook, 呼叫使用端之回調函數, 拋錯時改發出error事件, 不中斷本套件之流程(例如refreshTable之pm須照常結束); 停止後不再呼叫
    //回傳Promise者(例如async回調)只掛拒絕處理, 不等待其完成
    let callHook = (name, fn, ...args) => {
        //未給(null)者略過; 型別不對者建構時已取預設null, 以isGiven判未給而不再判型: 建構後才不可讀(如已撤銷之Proxy)者於下方呼叫時拋錯而走emitError, 不被判型之false靜默略過(R20)
        if (isStopped || !isGiven(fn)) {
            return
        }
        try {
            let r = fn(...args)
            if (ispm(r)) {
                (async () => {
                    await r
                })().catch((err) => {
                    failHook(name, err)
                })
            }
        }
        catch (err) {
            failHook(name, err)
        }
    }

    //check, 執行環境須內建AbortController(本套件之acSelf與w-serv-broadcast 1.1.9起之輪詢中止皆需要), 缺者以與w-serv-broadcast前端相同之訊息拋錯
    //於opt之檢查之後(設定錯誤之訊息不被環境錯誤蓋過)、建構任何元件之前(只靠下層之檢查時, WSyncWebdataClient已先擴充傳入之物件)
    if (typeof AbortController !== 'function') {
        throw new Error(`AbortController is not available`)
    }

    //acSelf, 本實體自身之請求(見selfs)之中止控制器, 停止時中止(見clearBroadcast, clearSync之包裝), 使通訊物件不再為其重試、發出error與呼叫getToken; 每實體一個, 於同一通訊物件重建者另有自己的; 使用端呼叫$fapi不帶
    let acSelf = new AbortController()

    //kpClear0, 建構前即存在於通訊物件之停止函數(例如於停止後之同一通訊物件重建時, 舊實體所留者), 不屬本次建構
    let kpClear0 = {
        clearBroadcast: instWConverClient.clearBroadcast,
        clearSync: instWConverClient.clearSync,
    }

    //build, 執行一個建構步驟: 拋錯時先停止本次已建之元件(輪詢之計時器、已掛之監聽與在途之請求)再拋出原錯誤, 否則呼叫端攔下錯誤後輪詢仍持續而無從停止; 收尾本身拋錯者略過, 不蓋掉原錯誤
    //自此至全部監聽註冊完成, 凡可能拋錯之步驟皆經此
    let build = (fun) => {
        try {
            return fun()
        }
        catch (err) {
            each(['clearBroadcast', 'clearSync'], (k) => {
                try {
                    let clear = instWConverClient[k]
                    if (clear !== kpClear0[k]) {
                        clear()
                    }
                }
                catch (e) {}
            })
            throw diag.err(err)
        }
    }

    //擴充同步資料功能
    instWConverClient = build(() => {
        return new WSyncWebdataClient(instWConverClient)
    })

    //擴充廣播功能, getToken交給w-serv-broadcast前端(1.1.11起opt.getToken), 使輪詢亦帶token(固定鍵__sysToken__), 供伺服端opt.verifyPolling驗證身分(見WServWebdataServer);
    //輪詢每輪重新呼叫getToken(與停止之關係: 輪詢依w-serv-broadcast之生命週期, 見clearBroadcast, 只呼叫clearSync時輪詢續行而仍帶token); 同一個尚未完成之Promise只等候一次(見genPollToken)
    //why: 其餘請求每次各等候一次而不去重(waitToken), 其次數等於請求數; 輪詢則於等候登入期間無限進行
    //onTrace, 觀察w-serv-broadcast前端之事件: 使用端有給opt.onTrace者先原樣交還(事件不增不減), 其回傳值交還下層, 拋錯與回傳之拒絕皆由下層吞下; 本套件另以第n輪輪詢成功(type為'result'且ok為true)得知伺服端可連線, 重做未完成者
    //why: open只於前一輪失敗後再成功時才發出, 輪詢一直成功而只有其他請求失敗者不會再有open; 故不可只靠open、missed與廣播重做
    instWConverClient = build(() => {
        return new WServBroadcastClient(instWConverClient, {
            getToken: genPollToken(getToken, (v) => {
                book.note(v)
                return toToken(v)
            }),
            tokenTimeoutMs,
            onTrace: (e) => {
                try {
                    return onTrace === null ? undefined : onTrace(e)
                }
                finally {
                    if (e.type === 'result' && e.ok === true) {
                        reloadPending()
                    }
                }
            },
        })
    })

    //on, 註冊本套件於通訊物件之監聽並記錄, 停止時移除(掛的人負責移除): 下層皆允許停止後於同一事件物件重建, 舊實體之監聽若留著會先於新實體處理同一事件
    let hs = []
    let on = (name, h) => {
        hs.push({ ev: instWConverClient, name, h }) //先記錄再註冊, 註冊後才拋錯者亦移除
        build(() => {
            instWConverClient.on(name, h)
        })
    }

    //stopsToken, 本套件自身之請求等待token期間之停止用Promise, 停止時結束其等待, 使時限之計時器不留存(見waitToken)
    let stopsToken = new Set()

    //clearBroadcast, clearSync, 包裝下層之同名函數: 先標記已停止、中止本套件在途之請求並移除本套件之監聽, 再呼叫下層; 任一被呼叫即停止本套件(下層之事件仍依各自之停止函數, 故停止時兩者皆須呼叫), 可重複呼叫(abort第二次起無作用)
    //why: 下層於停止後皆不再派發事件(含已排定與在途者), 本套件原無停止狀態, 停止前已啟動之流程(取得函數清單→getServerMethods→取時間戳→同步)於停止後照常呼叫回調、發出error並續送請求;
    //已交給通訊物件之請求原無從中止, 通訊物件於停止後照常重試並逐次發出error, Node行程須待重試結束, w-conver-hapi 2.1.8起以opt.signal中止(其中止之拒絕皆非同步, 不同步回呼本套件)
    build(() => {
        each(['clearBroadcast', 'clearSync'], (k) => {
            let clearCore = instWConverClient[k]
            instWConverClient[k] = () => {
                isStopped = true
                acSelf.abort(msgStop)
                for (let pmStop of stopsToken) {
                    pmStop.resolve(null)
                }
                removeListeners(hs)
                hs = []
                clearCore()
            }
        })
    })

    //selfs, 本套件自身之請求(取得函數清單、時間戳, 與同步表之select)一律以genSelf所建之物件為this呼叫executeShell所建之函數, 使停止時尚在等待getToken者不送出, 已交給通訊物件者帶acSelf之signal而於停止時中止; 使用端呼叫$fapi時this為其所在物件或undefined, 不受影響
    //每次請求各建一個, 其值為該請求之結果, 供發出者於結束後分辨: 'ok'為伺服端已回覆成功, 'refused'為伺服端已回覆而拒絕(例如permission denied), 'lost'為未得到伺服端之回覆(傳輸失敗, 取得token失敗或逾時, 回覆缺state), ''為未經executeShell
    //同步表之select取自交給使用端之kpExec, 使用端替換其函數者(例如以箭頭函數包裝)this不再為該物件, 該表之同步請求即視為使用端之請求, JSDoc載明(業主裁示: 不另建內部函數表, 以免使用端刻意替換之select被同步忽略)
    let selfs = new WeakMap()
    let genSelf = () => {
        let me = {}
        selfs.set(me, '')
        return me
    }

    //waitToken, 等待getToken所回傳之Promise, 至多tokenTimeoutMs毫秒, 逾時以固定訊息拒絕(訊息同w-serv-broadcast前端之輪詢); 逾時後才得到之token不使用, 但仍記錄供遮罩: 其後之錯誤可能含該字串
    //self為true者(本套件自身之請求)於停止時立即結束等待而回傳空字串, 其後由呼叫端之停止判斷拒絕; 使用端之請求不受停止影響
    //結果先轉為不會reject之值才競速, 故只有逾時會使pmTimeout拒絕(使用端之getToken可能亦以同類之逾時錯誤拒絕, 須分開)
    let waitToken = async (pmToken, self) => {
        let isEnd = false
        let pm = (async () => {
            try {
                let token = await pmToken
                if (isEnd) {
                    book.note(token)
                }
                return { ok: true, token }
            }
            catch (err) {
                return { ok: false, err }
            }
        })()

        //check, 於getToken之內停止者(停止時尚無pmStop可結束)不再等待, 不建立時限之計時器; 其Promise之拒絕已由上方接住
        if (self && isStopped) {
            isEnd = true
            return ''
        }

        let pmStop = genPm()
        if (self) {
            stopsToken.add(pmStop)
        }
        let r = null
        try {
            r = await pmTimeout(Promise.race([pm, pmStop]), tokenTimeoutMs)
        }
        catch (e) {
            let err = new Error('getToken timeout')
            errsOwn.add(err)
            throw err
        }
        finally {
            isEnd = true
            stopsToken.delete(pmStop)
        }
        if (r === null) {
            return ''
        }
        if (!r.ok) {
            throw r.err
        }
        return r.token
    }

    function executeShell(func) {
        //通過instWConverClient.execute調用後端函數func
        async function f() {

            //self, 是否為本套件自身之請求(見selfs)
            let self = selfs.has(this)

            //setResult, 本套件自身之請求記錄其結果(見selfs): 先記為未得到回覆, 伺服端回覆時才改寫
            let setResult = (v) => {
                if (self) {
                    selfs.set(this, v)
                }
            }
            setResult('lost')

            //pm
            let pm = genPm()

            //args
            let args = [...arguments]
            // console.log('args1', args)

            //fprog
            let fprog = () => {}
            let argLast = last(args) //若最後一個參數是函數, 因前端對後端無法使用回調函數, 故一定為監聽上下傳的進度函數
            // console.log('argLast', argLast)

            //check, 末參數須可讀(wsemi之chkReadable), 不可讀者本地拒絕(reject固定訊息, 不帶值), 不呼叫getToken、不送出請求:
            //若不檢查, 不可讀之末參數(已撤銷之Proxy、讀取內部標籤即拋錯之值)不是可用之函數, 會被當成一般資料參數送出(已撤銷之函數Proxy經JSON序列化成為null)(R20)
            if (chkReadable(argLast) !== '') {
                throw new Error(`invalid args[${args.length - 1}]: must be a readable value`)
            }

            //generator函數(async與sync)不視為進度回調(呼叫它不執行本體), 同一般資料參數送出(R21)
            if (isCallbackFun(argLast)) {
                fprog = argLast
                args = dropRight(args) //剔除最後的監聽上下傳的進度函數
            }
            // console.log('args2', args)

            //token, getToken拋錯或reject之值為使用端回調所給之外來值, 經toOut遮罩token後再拋出(不含token者原樣, 身分不變); 回傳Promise或其他具then函數之物件者限時等待
            let token
            try {
                token = getToken()
                if (isThenable(token)) { //判定同輪詢(genPollToken)
                    token = await waitToken(token, self)
                }
            }
            catch (err) {
                throw toOut(err)
            }

            //release, 記錄取得之token供診斷輸出與對外錯誤值遮罩(只記錄, 不改變token), 保留至本請求結束(finally), 使進行中請求之token不被近期上限(128個)淘汰而漏遮; 以轉換前之值記錄, 不送出之包裝字串亦遮罩
            let release = book.hold(token)

            try {

                //check, 本套件自身之請求於等待token期間已停止者不送出: 尚未交給通訊物件, 送不送由本套件決定; 支援opt.signal之通訊物件其入口亦以已中止之signal拒絕而不送出, 此檢查供不支援者(例如w-conver-hapi 2.1.8之前), 否則伺服器已停時觸發其重試與逐次error
                if (self && isStopped) {
                    pm.reject(msgStop)
                    return pm
                }

                //input, token經toToken恆為字串
                let input = { __sysInputArgs__: args, __sysToken__: toToken(token) }

                //execute, 本套件自身之請求帶acSelf之signal(停止時中止, 以msgStop拒絕, 通訊物件不再為其重試、發出error與呼叫getToken); 使用端之請求不帶(給undefined, w-conver-hapi取其預設{}), 不受停止影響
                //通訊物件不支援opt.signal者(execute只收3參數)忽略之, 行為同未中止前
                //拒絕值(伺服端回覆之error訊息、通訊層之錯誤)為外來值, 經diag.err遮罩token(含token者才改為副本); execute同步拋錯者轉為拒絕, 與非同步之拒絕同由下方catch交出
                let pmExec
                try {
                    pmExec = instWConverClient.execute(func, input, fprog, self ? { signal: acSelf.signal } : undefined)
                }
                catch (err) {
                    pmExec = Promise.reject(err)
                }
                await pmExec
                    .then((r) => {
                        // console.log('instWConverClient.execute then', r)
                        let res = r.msg
                        if (r.state === 'success') {
                            setResult('ok')
                            pm.resolve(res)
                        }
                        else {
                            if (isestr(r.state)) {
                                setResult('refused')
                            }
                            pm.reject(toOut(res))
                        }
                    })
                    .catch((err) => {
                        // console.log('instWConverClient.execute catch', err)
                        pm.reject(toOut(err))
                    })

                return pm
            }
            finally {
                release()
            }
        }
        return f
    }

    //namesBound, 已綁定之函數名, 其後不再綁定(使用端替換或刪除者維持其所為); namesConflict, 因與既有成員衝突而未綁定, 且已通知者
    let namesBound = new Set()
    let namesConflict = new Set()

    function bindFuncs(funcs) {
        //將函數清單自動綁定至物件kpExec, 首次綁定後以getServerMethods交給使用端(恰一次), 其後只補綁新增者

        //首次, 依函數名之路徑綁定, 解析與後端之函數名檢查同一套(見funcPath.mjs), 只沿自有屬性前進
        if (!isBound) {
            each(funcs, (func) => {
                bindFuncByPath(kpExec, func, executeShell(func))
                namesBound.add(func)
            })

            //isBound, 先標記已綁定再交給使用端, 使用端回調函數拋錯不影響其後之同步
            isBound = true

            //getServerMethods
            callHook('getServerMethods', getServerMethods, kpExec)

            return
        }

        //其後, 補綁於已交給使用端之同一物件, 不覆蓋既有成員; 伺服端已無之函數不移除, 呼叫時由伺服端拒絕
        let names = []
        each(funcs, (func) => {
            if (namesBound.has(func)) {
                return
            }
            let r = addFuncByPath(kpExec, func, executeShell(func))
            if (r === 'bound') {
                namesBound.add(func)
                names.push(func)
            }
            else if (r === 'conflict' && !namesConflict.has(func)) {
                namesConflict.add(func) //同一函數名只通知一次, 其後每次重取仍會再試
                emitError({ msg: 'can not bind server method', err: 'conflicts with an existing member', name: func })
            }
        })

        //addServerMethods, 有新增者才發出, 監聽者之拋錯與拒絕同回調函數之處理; 發出衝突之error時使用端可能已停止
        if (names.length > 0 && !isStopped) {
            evEmit(instWConverClient, 'addServerMethods', [{ names }], {
                funError: (err) => {
                    failHook('addServerMethods', err)
                },
            })
        }

    }

    function updateSyncTable(data) {
        //當收到後端broadcast

        //check, 停止後不再交付同步(例如停止前已送出之取時間戳於停止後才回到)
        if (isStopped) {
            return
        }

        //check, 當mode='syncKpTable'代表為資料同步器發送訊息(各資料表時間戳), 調用instWConverClient.updateTableTags(傳入時間戳), 會觸發instWConverClient.refreshTable事件, 於內呼叫API來更新資料
        if (get(data, 'mode') === 'syncKpTable') {
            // console.log('syncKpTable', data)

            //kpSel, 時間戳已不同之表, 其前一次之取資料不再代表該表之現況(w-sync-webdata改取新時間戳, 或以既有資料為準而不採用在途者)
            each(listTags(data), ([tableName, timeTag]) => {
                if (kpSel.has(tableName) && kpSel.get(tableName).timeTag !== timeTag) {
                    kpSel.delete(tableName)
                }
            })

            //updateTableTags, 其回傳之promise須接catch, 否則reject時成為unhandledRejection
            instWConverClient.updateTableTags(get(data, 'data'))
                .catch((err) => {
                    emitError(err)
                })

        }

    }

    //isLoading, 取函數清單與時間戳之流程(load)是否在途; isAgain, 在途期間是否又收到觸發
    //isPending, 是否有本套件自身之請求(函數清單、時間戳、同步表之select)未得到伺服端之回覆而尚未再做, 於下一次輪詢成功、open、missed或廣播時再做load: 重取之時間戳使未推進之表重新取資料
    let isLoading = false
    let isAgain = false
    let isPending = false

    //itemsOpen, 未完成之項目(函數名): 未得到回覆者記入, 至得到伺服端之回覆才移除, 故含已再送出而仍在途者
    //nRound, 未完成者至今連續重取之輪數; nPoll, 待重取期間已成功之輪詢次數
    let itemsOpen = new Set()
    let nRound = 0
    let nPoll = 0

    //resetRound, 重新計算連續未完成之輪數
    let resetRound = () => {
        itemsOpen.clear()
        nRound = 0
        nPoll = 0
    }

    //getGap, 待重取者隔幾次成功之輪詢才再做: 首次失敗後與重取1輪仍未完成者為1, 其後逐輪加倍至32
    //why: 伺服端必然失敗之查詢(例如結果無法序列化, 逾時之大表)每次再做皆執行一次整表查詢, 不可每次輪詢皆做而不停止
    let getGap = () => {
        return Math.min(2 ** Math.max(nRound - 1, 0), 32)
    }

    //markLost, 項目未得到回覆而待重取; 為新出現之未完成項目者重新計算輪數
    let markLost = (func) => {
        if (!itemsOpen.has(func)) {
            nRound = 0
            nPoll = 0
            itemsOpen.add(func)
        }
        isPending = true
    }

    //markDone, 項目已得到回覆(含拒絕); 全部完成者不再待重取, 並重新計算輪數
    let markDone = (func) => {
        itemsOpen.delete(func)
        if (itemsOpen.size === 0) {
            resetRound()
            isPending = false
        }
    }

    //kpSel, 各同步表最後一次送出之取資料{ timeTag, state, last, isRedo }: 時間戳相同而接連送出數次者(例如missed或廣播所致)為同一筆, last為其中最後一次之請求身分(見selfs); isRedo為是否須重取(見reloadAll), 再送出時解除; state為'busy'(在途)、'ok'(已取得)、'refused'(伺服端已回覆而拒絕)、'lost'(未得到回覆)或''(使用端替換之select自行拒絕, 不知伺服端有無回覆)
    let kpSel = new Map()

    //isHeld, 該表是否已就此時間戳取資料而不須再取: 仍在途, 或伺服端已回覆而拒絕, 且未標為須重取
    //why: w-sync-webdata對時間戳未推進之表一律重新取資料, 不分辨在途者; 慢速連線下只要有一表失敗, 重抓其餘下載中之表會使流量加倍, 甚至使全部之表循環逾時
    let isHeld = (tableName, timeTag) => {
        let s = kpSel.get(tableName)
        return s !== undefined && !s.isRedo && s.timeTag === timeTag && (s.state === 'busy' || s.state === 'refused')
    }

    //endSelect, 屬s之一次取資料(身分為me)結束時更新該表之狀態; 其後已交付不同時間戳者(s已不在kpSel), 其結果與該表之現況無關
    //同一筆有數個在途時, 任一取得即為已取得(w-sync-webdata依序號提交), 其餘結果只認最後送出者
    let endSelect = (tableName, s, me, state) => {
        if (kpSel.get(tableName) !== s) {
            return
        }
        if (state === 'ok') {
            s.state = 'ok'
        }
        else if (s.last === me && s.state === 'busy') {
            s.state = state
        }
        else {
            return
        }
        if (state === 'lost') {
            markLost(`${tableName}.select`)
        }
        else {
            markDone(`${tableName}.select`)
        }
    }

    //tagsSeen, 取時間戳在途期間, 已由廣播交付同步之各表時間戳, 不在途時為null
    let tagsSeen = null

    //isKnownTable, 前端是否已有該表之表操作物件, 判定同refreshTable
    let isKnownTable = (tableName) => {
        return iseobj(getFuncByPath(kpExec, tableName))
    }

    //listTags, 自時間戳訊息取各表時間戳[[表名, 時間戳], ...], 不是時間戳訊息或時間戳不是物件者為空陣列
    let listTags = (data) => {
        let tags = get(data, 'mode') === 'syncKpTable' ? get(data, 'data') : null
        return isobj(tags) ? Object.entries(tags) : []
    }

    //pickTags, 自時間戳訊息只留符合fun(tableName, timeTag)之各表, 皆符合者原樣, 否則回傳新訊息(原訊息與使用端之監聽共用, 不可改); 不合格式者原樣, 由updateSyncTable與w-sync-webdata處理
    let pickTags = (data, fun) => {
        let ts = listTags(data)
        let rs = ts.filter(([tableName, timeTag]) => fun(tableName, timeTag))
        return rs.length === ts.length ? data : { ...data, data: Object.fromEntries(rs) }
    }

    //callSys, 呼叫系統函數, 為本套件自身之請求(見selfs); 回傳{ ok, msg, isAnswered }而不拒絕, 失敗者已由此發出error; isAnswered為伺服端是否已回覆, 未回覆者已記為待重取
    let callSys = async (func) => {
        let me = genSelf()
        try {
            let msg = await executeShell(func).call(me)
            // console.log(func, msg)
            markDone(func)
            return { ok: true, msg, isAnswered: true }
        }
        catch (err) {
            let isAnswered = selfs.get(me) !== 'lost'
            if (isAnswered) {
                markDone(func)
            }
            else {
                markLost(func)
            }
            emitError(err)
            return { ok: false, msg: null, isAnswered }
        }
    }

    //loadFuncs, 取得可用函數清單並綁定, 回傳伺服端是否已回覆; 停止後才回到者不綁定
    let loadFuncs = async () => {
        let r = await callSys('[sys:getFuncList]')
        if (r.ok && !isStopped) {
            bindFuncs(r.msg)
        }
        return r.isAnswered
    }

    //load, 取函數清單、綁定、取時間戳、交付同步, 首次與其後之重取皆經此, 不拒絕
    //1.調用[sys:getFuncList]與[sys:getTableTags]不能保證回傳順序, 得要強制await; 有函數清單才能綁定kpExec, 才能以表操作select取資料
    //2.updateSyncTable內是通過updateTableTags去觸發w-sync-webdata前端之refreshTable, refreshTable再通過kpExec之該表select()去撈資料庫資料
    //3.停止時尚在等待getToken之請求不送出(見selfs); 已交給通訊物件者以acSelf中止; 通訊物件不支援opt.signal者無法中止, 於停止後才回到者一律忽略; 本流程非監聽, 停止時移除監聽不會中斷它, 故每次等待之後皆須檢查
    let load = async () => {
        isPending = false
        nPoll = 0
        if (itemsOpen.size > 0) {
            nRound++
        }

        //loadFuncs, 未得到回覆者待下次重取; 被拒絕而尚未綁定者無表操作可取資料, 已綁定者仍取時間戳, 使已認得之表照常更新
        let isAnswered = await loadFuncs()
        if (isStopped || !isAnswered || !isBound) {
            return
        }

        try {
            tagsSeen = new Map()

            //getTableTags
            let r = await callSys('[sys:getTableTags]')
            if (isStopped || !r.ok) {
                return
            }

            //check, 時間戳含不認得之表者, 可能為兩次請求之間伺服端才加入: 再取一次函數清單, 其必已含該表之表操作; 仍不認得者由refreshTable拒絕而發出error, 惟該次未得到回覆者(isListed為false)略過而待下次重取
            let isListed = true
            if (listTags(r.msg).some(([tableName]) => !isKnownTable(tableName))) {
                isListed = await loadFuncs()
                if (isStopped) {
                    return
                }
            }

            //updateSyncTable, 在途期間已由廣播交付同步之表, 時間戳不同者以廣播為準: 本回覆可能早於該廣播, 其值若為前端已有之時間戳, 會使該表進行中之取資料失效而留下舊資料; 本回覆較新者其後必另有廣播
            //isHeld, 不重抓未失敗之表
            updateSyncTable(pickTags(r.msg, (tableName, timeTag) => {
                return (!tagsSeen.has(tableName) || tagsSeen.get(tableName) === timeTag) && (isListed || isKnownTable(tableName)) && !isHeld(tableName, timeTag)
            }))

        }
        finally {
            tagsSeen = null
        }

    }

    //reload, 啟動load; 一次只有一個在途, 在途期間再收到之觸發(不論幾次)於結束後恰再做一次
    let reload = () => {

        //check, 於本次派發中已停止者不啟動(例如使用端於建構前即掛之openOnce監聽內停止; 停止時本套件之監聽已移除, 其後之事件不會進來)
        if (isStopped) {
            return
        }
        if (isLoading) {
            isAgain = true
            return
        }

        //core
        let core = async () => {
            isLoading = true
            try {
                do {
                    isAgain = false
                    await load()
                    if (isStopped) {
                        break
                    }
                } while (isAgain)
            }
            finally {
                isLoading = false
            }
        }
        core()
            .catch((err) => {
                emitError(err)
            })

    }

    //reloadAll, 首次連線, 廣播可能遺失或加入資料表時之重取: 可能換了伺服端或權限, 故把至此已送出之各表取資料標為須重取(不論在途或已被拒絕), 至該表再送出為止; 並重新計算連續未完成之輪數
    //why: 逐表標記, 不以單一旗標表示下一次全部交付: 觸發之後才送出者(例如取時間戳在途時由廣播所起)不須重送, 且旗標於取時間戳未得到回覆或被拒絕時會留到其後無關之重取; 兩者於慢速連線下皆使流量加倍
    let reloadAll = () => {
        for (let s of kpSel.values()) {
            s.isRedo = true
        }
        resetRound()
        reload()
    }

    //reloadPending, 輪詢成功時重做未完成者(見onTrace), 連續未完成者隔數次才做(見getGap); 已有在途者不另排: 其結束後仍未完成者由其後之輪詢成功再做
    let reloadPending = () => {
        if (!isPending || isLoading) {
            return
        }
        nPoll++
        if (nPoll >= getGap()) {
            reload()
        }
    }

    //isFirstOpen, 首次之open與openOnce屬同一則輪詢回覆, 不作為再次連線
    let isFirstOpen = true

    //openOnce, 第1次完成通過execute調用[sys:polling]後才會觸發
    on('openOnce', () => {
        // console.log('instWConverClient: openOnce')
        reloadAll()
    })

    //open, 再次連線時重做未完成者, 不待其間隔
    on('open', () => {
        if (isFirstOpen) {
            isFirstOpen = false
            return
        }
        resetRound()
        if (isPending) {
            reload()
        }
    })

    //missed, 廣播可能遺失(w-serv-broadcast前端判定: 伺服端重新啟動、離線過久或回覆於途中遺失): 遺失者可能含資料變更與加入資料表之告知, 故全部重取
    on('missed', () => {
        reloadAll()
    })

    on('broadcast', (data) => {
        // console.log('instWConverClient: broadcast', data)

        //syncFuncs, 伺服端加入了資料表(見WServWebdataServer之addTables), 不含表名
        if (get(data, 'mode') === 'syncFuncs') {
            reloadAll()
            return
        }

        //check, 綁定完成前略過同步廣播: 此時尚無表操作可取資料, 照常處理只會使各表取資料失敗而發出error(時間戳不推進, 資料不會遺失); 綁定後load會以[sys:getTableTags]取得當下全部時間戳, 不會遺漏
        if (isBound) {

            //重取在途或待重取時, 已認得之表照常同步, 不認得之表略過(不發出error, 不推進時間戳), 其由重取之時間戳涵蓋
            if (isLoading || isPending) {
                data = pickTags(data, isKnownTable)
            }

            //tagsSeen, 記錄取時間戳在途期間交付同步者
            if (tagsSeen !== null) {
                for (let [tableName, timeTag] of listTags(data)) {
                    tagsSeen.set(tableName, timeTag)
                }
            }

            updateSyncTable(data)
        }

        //isPending, 收到廣播代表已可連線, 重做未完成者; 連續未完成而須隔數次輪詢者不因廣播提前, 否則廣播頻繁時等於不隔
        if (isPending && getGap() === 1) {
            reload()
        }

    })

    // //setTableTags, 前端先不暫存時間戳於localStorage
    // instWConverClient.setTableTags(tableTagsCl)

    //refreshState
    on('refreshState', (msg) => {
        // console.log('refreshState needToRefresh', msg.needToRefresh)
        callHook('getRefreshState', getRefreshState, msg)
    })

    //refreshTable, 收到資料表時間戳有變更通知, 各路徑皆須以pm.resolve或pm.reject結束input.pm; 失敗一律reject, 由w-sync-webdata發出帶表名與時間戳之error並不推進該表時間戳, 再收到同一時間戳時重抓, 故本套件不另發error
    on('refreshTable', (input) => {
        // console.log('refreshTable', input)

        //exec, 以與bindFuncs相同之路徑解析取得該表之表操作物件
        let exec = getFuncByPath(kpExec, input.tableName)

        //check, 缺表(綁定前由使用端直接呼叫updateTableTags, 或已綁定而前後端版本不一致等情形; 伺服端已檢查同步表須有表操作select)
        if (!iseobj(exec)) {
            input.pm.reject('can not find table operations') //固定訊息, 表名見w-sync-webdata所發error事件之tableName
            return
        }

        //getRefreshTable
        callHook('getRefreshTable', getRefreshTable, input)

        //funSelect
        let funSelect = get(exec, 'select')

        //check, select可能為使用端替換之函數: 不可用者(已撤銷之Proxy、generator函數(async與sync))若照呼叫, 會於監聽內拋錯而pm永不結束
        if (!isCallbackFun(funSelect)) {
            input.pm.reject('can not find table operation select')
            return
        }

        //check, 於本次派發中已停止者(例如getRefreshTable內停止; 停止時本監聽已移除, 其後之refreshTable不會進來)不再送出select, 以msgStop拒絕(w-sync-webdata未停止時由其發出帶表名之error)
        if (isStopped) {
            input.pm.reject(msgStop)
            return
        }

        //select, 失敗(例如授權拒絕、傳輸失敗)時以原拒絕值reject, 不可以空資料結束, 否則前端該表被清空且記下時間戳, 到該表下次變動前不重抓; 未得到回覆者記為待重取(見endSelect); 本套件自身之請求(見selfs), 停止時在途者被中止而以msgStop拒絕(只呼叫clearBroadcast時由仍運作之w-sync-webdata發出帶表名之error)
        // console.log('getAPIData before: ', input.tableName)
        let me = genSelf()
        let s = kpSel.get(input.tableName)
        if (s === undefined || s.timeTag !== input.timeTag) {
            s = { timeTag: input.timeTag }
            kpSel.set(input.tableName, s)
        }
        s.state = 'busy'
        s.last = me
        s.isRedo = false
        try {
            funSelect.call(me) //沒限制{isActive:'y'}, 後端須基於權限給予適合數據
                .then((data) => {
                    // console.log('getAPIData after: ', input.tableName, data)
                    endSelect(input.tableName, s, me, 'ok')
                    input.pm.resolve(data)
                }, (err) => {
                    // console.log(`${input.tableName}.select: catch`, err)
                    let r = selfs.get(me)
                    endSelect(input.tableName, s, me, r === 'ok' ? '' : r) //伺服端已回覆成功而仍拒絕者, 為使用端替換之函數自行拒絕
                    input.pm.reject(toOut(err)) //select可能為使用端替換之函數, 其拒絕值亦為外來值; 停止時在途者之拒絕值為msgStop(固定詞彙)
                })
        }
        catch (err) {
            endSelect(input.tableName, s, me, '') //使用端替換之函數同步拋錯或非回傳Promise, 由w-sync-webdata結束input.pm
            throw err
        }

    })

    //getData
    on('getData', (data) => {
        // console.log('getData', data)

        //recvData
        callHook('recvData', recvData, data)

    })

    //beforeUpdateTableTags, afterUpdateTableTags, beforePollingTableTags, afterPollingTableTags
    on('beforeUpdateTableTags', (msg) => {
        // console.log('client: beforeUpdateTableTags', msg)
        callHook('getBeforeUpdateTableTags', getBeforeUpdateTableTags, msg)
    })
    on('afterUpdateTableTags', (msg) => {
        // console.log('client: afterUpdateTableTags', msg)
        callHook('getAfterUpdateTableTags', getAfterUpdateTableTags, msg)
    })

    return instWConverClient
}


export default WServWebdataClient
