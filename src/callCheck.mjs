import pmTimeout from 'wsemi/src/pmTimeout.mjs'


/**
 * 呼叫使用端之檢查函數(getUserIdByToken、authorizeExec)並限時: 同步拋錯、reject、thenable一致以promise交回, 拒絕值原樣; 逾時reject(Error, 訊息'<名稱> timeout[<毫秒>ms]')
 *
 * 逾時只代表不再等待: 該函數仍在背景跑完, 其後之結果捨棄(不成為unhandledRejection); 同步函數執行中無法中斷, 時限對其無效
 * 不可改用pm2resolve: 其把{ reason: 'cancelled' }形狀之拒絕值換成空字串, 而本套件須把非Error之拒絕值原樣回給前端
 *
 * @param {String} name 輸入檢查函數之選項名, 供逾時訊息用
 * @param {Function} fn 輸入檢查函數
 * @param {Integer} ms 輸入時限毫秒數, 須為1至2147483647之整數(呼叫端已檢查)
 * @param {Array} args 輸入交給檢查函數之參數陣列
 * @param {Promise} [pmStop=null] 輸入停止用之Promise, 其resolve即結束等待並清除時限計時器(輪詢關卡停止時用), 每次呼叫各給一個, 預設null
 * @returns {Promise} 回傳Promise, resolve為檢查函數之結果, reject為其拒絕值或逾時之Error
 */
function callCheck(name, fn, ms, args, pmStop = null) {
    let pm = (async () => fn(...args))()
    return pmTimeout(pmStop === null ? pm : Promise.race([pm, pmStop]), ms, { label: name })
}


export default callCheck
