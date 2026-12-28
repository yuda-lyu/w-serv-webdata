import each from 'lodash-es/each.js'
import isestr from 'wsemi/src/isestr.mjs'


//pickTables, 由時間戳簿取出指定各表之時間戳(濾除非非空字串者); 表名為使用端所給之任意字串, 只以自有鍵讀取: 含'.'或'[]'者不解析為路徑, 與Object.prototype成員同名者不取得繼承之值
let pickTables = (tableNames, nowTableTags) => {
    let r = {}
    let o = Object(nowTableTags) //null與undefined為空物件
    each(tableNames, (v) => {
        let value = Object.prototype.hasOwnProperty.call(o, v) ? o[v] : ''
        if (isestr(value)) {
            r[v] = value
        }
    })
    return r
}


export default pickTables
