import each from 'lodash-es/each.js'
import isarr from 'wsemi/src/isarr.mjs'
import isestr from 'wsemi/src/isestr.mjs'


//本檔為嚴格之鍵(給了而無效即拒絕)與名稱清單之共用讀法, rd皆為wsemi之getOptReader所建之讀取器; 訊息只含鍵名、索引與程式常數, 不含傳入之值


/**
 * 讀取必填之鍵: 未給、讀取拋錯、型別不對皆拋'invalid opt.<鍵>: must be <說明>'
 *
 * @param {Function} rd 輸入選項讀取器
 * @param {String} key 輸入鍵名
 * @param {Function} check 輸入檢測函數
 * @param {String} desc 輸入須為何物之說明
 * @returns {*} 回傳該鍵之值
 */
function readRequired(rd, key, check, desc) {
    let v = rd.strict(key, null, check, desc)
    if (v === null) {
        throw new Error(`invalid opt.${key}: must be ${desc}`)
    }
    return v
}


/**
 * 讀取陣列之鍵: 未給回傳null(必填者拋錯); 給了而不是陣列, 或讀取(含複製元素)拋錯者拋錯; 先複製再逐一檢查元素, 回傳該複本(檢查之值即使用之值, 其後外部修改原陣列不影響)
 *
 * @param {Function} rd 輸入選項讀取器
 * @param {String} key 輸入鍵名
 * @param {Object} cfg 輸入設定物件
 * @param {String} [cfg.name=key] 輸入訊息所用之對外參數名(直接建構Exec時, 其鍵名與對外參數名不同)
 * @param {Boolean} [cfg.required=false] 輸入是否必填
 * @param {String} cfg.desc 輸入須為何物之說明
 * @param {Function} cfg.checkItem 輸入元素之檢測函數
 * @param {String} cfg.descItem 輸入元素須為何物之說明
 * @returns {Array|null} 回傳陣列之複本, 未給時為null
 */
function readList(rd, key, { name = key, required = false, desc, checkItem, descItem }) {
    if (!required && rd.status(key) === 'absent') {
        return null
    }
    let r = null
    try {
        let v = rd.read(key) //讀取拋錯者得undefined
        if (isarr(v)) {
            r = [...v]
        }
    }
    catch (err) {}
    if (r === null) {
        throw new Error(`invalid opt.${name}: must be ${desc}`)
    }
    each(r, (v, i) => {
        if (!checkItem(v)) {
            throw new Error(`invalid opt.${name}[${i}]: must be ${descItem}`)
        }
    })
    return r
}


/**
 * 讀取名稱陣列之鍵(表名清單與方法清單, 建構時與執行中加入資料表時共用): 同readList, 各元素須為非空字串
 *
 * @param {Function} rd 輸入選項讀取器
 * @param {String} key 輸入鍵名
 * @param {Object} [cfg={}] 輸入設定物件, name、required與desc同readList, desc預設'an array of non-empty strings'
 * @returns {Array|null} 回傳陣列之複本, 未給時為null
 */
function readNames(rd, key, cfg = {}) {
    return readList(rd, key, {
        desc: 'an array of non-empty strings',
        ...cfg,
        checkItem: isestr,
        descItem: 'a non-empty string',
    })
}


/**
 * 讀取名稱陣列之鍵, 給錯者不拋錯: 不是陣列、讀取或複製拋錯者視為未給, 不是非空字串之元素略過
 *
 * @param {Function} rd 輸入選項讀取器
 * @param {String} key 輸入鍵名
 * @returns {Array} 回傳陣列之複本(其後外部修改原陣列不影響), 未給時為空陣列
 */
function readNamesLoose(rd, key) {
    try {
        let v = rd.read(key) //讀取拋錯者得undefined
        return isarr(v) ? [...v].filter(isestr) : []
    }
    catch (err) {
        return []
    }
}


/**
 * 讀取可被操作之表名清單(建構時、直接建構Exec時與執行中加入資料表時共用): 訊息恆以對外參數名tableNamesExec, 且三處全同
 *
 * @param {Function} rd 輸入選項讀取器
 * @param {String} key 輸入鍵名
 * @param {Boolean} required 輸入是否必填
 * @returns {Array|null} 回傳陣列之複本, 未給時為null
 */
function readTableNamesExec(rd, key, required) {
    return readNames(rd, key, {
        name: 'tableNamesExec',
        required,
        desc: 'an array of non-empty strings when opt.useDbOrm is true',
    })
}


export { readRequired, readList, readNames, readNamesLoose, readTableNamesExec }
