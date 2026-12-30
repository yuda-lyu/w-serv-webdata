import getDiagSecrets from 'wsemi/src/getDiagSecrets.mjs'
import cvToken from 'w-serv-broadcast/src/cvToken.mjs'


//前端與伺服端各記住之近期token數上限(超過者捨棄最舊者): 每次呼叫皆不同之token(例如帶時間戳)不使記憶體無限成長; 進行中請求之token另以hold保留至請求結束, 不受此上限淘汰
const N_TOKENS = 128


function noop() {
    //沒有可記錄之token時hold所回傳之release
}


function unboxString(v) {
    //包裝字串(含跨realm者)取其字串值, 不執行使用端程式(內建valueOf以內部槽判定, Proxy與一般物件拋TypeError); 非包裝字串回傳null
    try {
        return String.prototype.valueOf.call(v)
    }
    catch (e) {
        return null
    }
}


function toStr(t) {
    //單一值轉為可記錄之字串: 會送出之token(見cvToken, 有限數字為其文字); 包裝字串不送出, 仍取其字串值記錄(錯誤內可能含之); 其餘與空字串回傳''
    let s = cvToken(t)
    if (s === '' && t !== null && typeof t === 'object') {
        s = unboxString(t) || ''
    }
    return s
}


function genTokenBook() {
    //token的紀錄(供診斷輸出與回給遠端之訊息遮罩): 近期至多N_TOKENS個(最近使用者留存), 加上進行中請求之token(hold至請求結束, 不被淘汰, 使請求結束前其token必在遮罩清單內)
    //  note: 記錄單一值(數字取其文字, 包裝字串取其字串值, 見toStr); hold: 記錄並保留至回傳之release被呼叫, 回傳release(可重複呼叫)
    //  list: 近期與進行中之token(不重複); secrets: 回傳getDiagSecrets({ values: list() })之結果(wsemi getDiag之cfg.secrets函數形式), 清單成員未變時沿用同一份凍結結果(wsemi之比對器以此物件之身分快取, 換一份即整份重建)
    //  伺服端只於token反查得非空身分之後才記錄(見WServWebdataServerExec、genPollingGate), 前端於取得token時記錄(見WServWebdataClient)
    let tokens = []
    let held = new Map()
    let rev = 0 //清單成員變動之版本: 只於list()之成員(近期與進行中之聯集)增減時遞增, 重複取得而移至尾端、同一token再次hold或release者皆不算
    let cache = null
    let note = (t) => {
        let s = toStr(t)
        if (s === '') {
            return
        }
        let i = tokens.indexOf(s)
        if (i >= 0) {
            tokens.splice(i, 1) //重複取得者移至尾端(視為最近使用)
        }
        else if (!held.has(s)) {
            rev++
        }
        tokens.push(s)
        if (tokens.length > N_TOKENS) {
            let old = tokens.shift()
            if (!held.has(old)) {
                rev++
            }
        }
    }
    let hold = (t) => {
        let s = toStr(t)
        if (s === '') {
            return noop
        }
        note(s) //其後s必在近期清單, 故加入held不改變成員
        held.set(s, (held.get(s) || 0) + 1)
        let done = false
        return () => {
            if (done) {
                return
            }
            done = true
            let m = held.get(s) - 1
            if (m > 0) {
                held.set(s, m)
            }
            else {
                held.delete(s)
                if (!tokens.includes(s)) {
                    rev++
                }
            }
        }
    }
    let list = () => {
        let r = [...tokens]
        for (let s of held.keys()) {
            if (!tokens.includes(s)) {
                r.push(s)
            }
        }
        return r
    }
    let secrets = () => {
        if (cache === null || cache.rev !== rev) {
            cache = { rev, ss: getDiagSecrets({ values: list() }) }
        }
        return cache.ss
    }
    return { tokens, note, hold, list, secrets }
}


export default genTokenBook
