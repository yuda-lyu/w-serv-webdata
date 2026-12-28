import isCallbackFun from 'wsemi/src/isCallbackFun.mjs'


/**
 * 檢查是否為具各指定方法之物件(事件物件之判定, 兩端共用): 方法可為繼承而來, 故方法全在原型上之類別實例(沒有自有可列舉鍵)亦為有效
 * 讀取即拋錯者視為不合, 不拋出其原文; 先以in判斷, in即拋錯之Proxy不讀其屬性
 *
 * @param {*} v 輸入待檢查之值
 * @param {Array} names 輸入須具備之方法名稱陣列
 * @returns {Boolean} 回傳是否皆具備
 */
function checkEmitter(v, names) {
    try {
        return typeof v === 'object' && names.every((name) => name in v && isCallbackFun(v[name]))
    }
    catch (err) {
        return false
    }
}


export default checkEmitter
