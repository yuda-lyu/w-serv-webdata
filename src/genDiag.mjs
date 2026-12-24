import isbol from 'wsemi/src/isbol.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import getDiag from 'wsemi/src/getDiag.mjs'
import getDiagSecrets from 'wsemi/src/getDiagSecrets.mjs'


//診斷輸出與遮罩一律由wsemi之getDiag提供(規則見wsemi sgud/rule/rulebook_diag.md R-DIAG-01, 跨套件規格為主控dspec〈診斷輸出與遮罩〉), 本檔只有本套件之宣告, src內除wsemi外不得直接呼叫console(R18)


//SAFE_KEYS, 本套件之safe會用到之鍵(白名單外之鍵由getDiag丟棄; errType、errCode恆含): hook為前端停止後才拋錯之回調函數名稱;
//  fn與reason為伺服端啟動提示之套件名與原因(鍵名同wsemi之getOptReader交給funLog之{ fn, reason, key }, 使用端可用同一個鍵篩選)
const SAFE_KEYS = ['hook', 'fn', 'reason']


function checkOptLog(rd) {
    //讀取診斷輸出之設定, 供WServWebdataServer與WServWebdataClient建構時使用; rd為該端之選項讀取器(wsemi之getOptReader), 不拋錯
    //型別不對或讀取拋錯者視為未給而取預設, opt.debug恰為true時由rd各提示一次
    //logDetail: 布林(僅原生布林值), 預設false; true時console輸出還原為含資料值與錯誤原文的完整細節(供除錯), 憑證仍遮罩
    //funLog: 函數(label, safe, detail), 預設無; 給予時診斷輸出只交給它(不寫console), detail為完整細節(含資料值與錯誤原文, 憑證已遮罩), 供使用端遮罩或轉送
    //回傳固定快照{ logDetail, funLog }, 其後各路徑共用此快照, 不再讀取使用端的opt(getter可能前後不同)
    return {
        logDetail: rd('logDetail', false, isbol, 'a boolean', 'false'),
        funLog: rd('funLog', null, isfun, 'a function', 'none'),
    }
}


function genDiag(optLog, book) {
    //回傳wsemi之診斷輸出實例diag(label, safe, getDetail, level), 另帶diag.brief、diag.mask、diag.err、diag.copy、diag.with(見wsemi getDiag)
    //秘密為book(genTokenBook)記住之token, 每次輸出時取當下清單; 所有診斷輸出皆經此(R18), 對外之錯誤值與回給遠端之訊息亦經diag.err與diag.mask
    return getDiag(optLog, {
        secrets: () => {
            return book.secrets()
        },
        safeKeys: SAFE_KEYS,
    })
}


function genOwnMask(diag, token) {
    //回傳單次請求之遮罩{ mask, err }: 先套共用者(diag), 再套只含該請求token之遮罩; 供token尚未(或終不)列入共用清單時, 該請求自己之回應與事件仍遮住自己之token
    //先後不得對調(規則帳本R18)
    //不含應遮罩者身分不變, 同diag.mask與diag.err; 只含一個token之遮罩於首次用到才建立(成功而無須遮罩之請求不建立)
    //why: 不用diag.with, 其每次把共用清單與該token合併為新的一份, 使整份共用清單之比對器隨每次失敗之請求重建
    if (token === '') {
        return { mask: diag.mask, err: diag.err }
    }
    let own = null
    let getOwn = () => {
        if (own === null) {
            own = getDiag({}, { secrets: getDiagSecrets({ values: [token] }) })
        }
        return own
    }
    return {
        mask: (v) => {
            return getOwn().mask(diag.mask(v))
        },
        err: (v) => {
            return getOwn().err(diag.err(v))
        },
    }
}


export { checkOptLog, genDiag, genOwnMask }
