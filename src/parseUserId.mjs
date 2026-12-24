/**
 * 判定getUserIdByToken之結果, 供資料通道(Exec)與輪詢關卡(genPollingGate)共用, 不讀取其屬性故永不拋錯
 *
 * 字串原樣(空字串為無身分); undefined、null視為空字串; 其他(物件、陣列、數字、布林、函數、Symbol、BigInt、包裝字串等)為不合, 呼叫端須拒絕該次呼叫, 不可當成無身分而放行
 *
 * @param {*} v 輸入getUserIdByToken之結果
 * @returns {Object} 回傳{ ok: true, userId }或{ ok: false, userId: '' }
 */
function parseUserId(v) {
    if (v === undefined || v === null) {
        return { ok: true, userId: '' }
    }
    if (typeof v !== 'string') {
        return { ok: false, userId: '' }
    }
    return { ok: true, userId: v }
}


export default parseUserId
