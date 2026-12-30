import cstr from 'wsemi/src/cstr.mjs'


//TOKEN_LEN_MAX, token之長度上限(以length計, 同w-serv-broadcast對輪詢token字串之上限): token會記入遮罩清單而留存, 其長度須有界
const TOKEN_LEN_MAX = 16384


/**
 * 取得請求所帶token(固定鍵__sysToken__之值)之字串並檢查長度, 供資料通道(Exec)與輪詢關卡(genPollingGate)共用
 *
 * 非字串者以cstr轉換後計長度; 超過16384個UTF-16碼元(length)者為不合, 呼叫端須於記錄token與反查身分之前拒絕
 *
 * @param {*} v 輸入固定鍵__sysToken__之值
 * @returns {Object} 回傳{ ok, token }: ok為長度是否在上限之內, token為轉換後之字串(不合者為空字串)
 */
function parseToken(v) {
    let token = cstr(v)
    if (token.length > TOKEN_LEN_MAX) {
        return { ok: false, token: '' }
    }
    return { ok: true, token }
}


export default parseToken
