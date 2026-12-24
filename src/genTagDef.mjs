import now2str from 'wsemi/src/now2str.mjs'
import genID from 'wsemi/src/genID.mjs'


/**
 * 內建之時間戳產生器, 供opt.genTag未給或型別不對時, 與執行期opt.genTag拋錯或回傳值不合時使用
 *
 * @returns {String} 回傳時間戳字串, 格式為'<現在時間>|<6字隨機碼>'
 */
function genTagDef() {
    return now2str() + '|' + genID(6)
}


export default genTagDef
