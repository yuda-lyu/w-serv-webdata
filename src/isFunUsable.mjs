import isfun from 'wsemi/src/isfun.mjs'
import chkReadable from 'wsemi/src/chkReadable.mjs'


//isAsyncGenFun, 是否為async generator函數(內部標籤), 讀取標籤即拋錯者視為是(不可用)
let isAsyncGenFun = (v) => {
    try {
        return Object.prototype.toString.call(v) === '[object AsyncGeneratorFunction]'
    }
    catch (err) {
        return true
    }
}


/**
 * 判斷是否為本套件可用之函數: 本套件對外來函數(回調函數、擴充函數、事件物件之on、off、removeListener與execute)之唯一判定(帳本R20、R21), 永不拋錯
 *
 * 可用須同時符合三者:
 * 1. 可讀(wsemi之chkReadable回''): 已撤銷之Proxy、讀取內部標籤即拋錯之函數Proxy不可用。wsemi自1.9.96起isfun以typeof判定, 對此類值回true, 只靠isfun會使其通過設定檢查, 於建構途中(元件與輪詢計時器已建立後)才拋錯
 * 2. 為函數(wsemi之isfun)
 * 3. 非async generator函數(async function*): 呼叫它只回傳產生器物件而不執行函數本體, 本套件之函數皆呼叫後取其作用或回傳值, 接受即使回調與資料靜默遺失(有給卻無效之設定不可被吞)
 *
 * @param {*} v 輸入任意值
 * @returns {Boolean} 回傳是否為可用之函數
 */
function isFunUsable(v) {
    return chkReadable(v) === '' && isfun(v) && !isAsyncGenFun(v)
}


export default isFunUsable
