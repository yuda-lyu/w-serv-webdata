//tagDef, 辨識內建時間戳產生器之值(不帶.test., 不被runner當測試檔)
//  內建產生器(src/genTagDef.mjs)之格式為'<現在時間>|<6字隨機碼>'; 現在時間為wsemi之now2str


//isTagDef, v是否為內建產生器剛產生之值: 時間段可還原為現在前後60秒內之時刻, 隨機碼為6個英數字
function isTagDef(v) {
    if (typeof v !== 'string') {
        return false
    }
    let s = v.split('|')
    if (s.length !== 2) {
        return false
    }
    let ms = Date.now() - new Date(s[0]).getTime()
    return Math.abs(ms) <= 60000 && /^[0-9a-zA-Z]{6}$/.test(s[1])
}


export { isTagDef }
