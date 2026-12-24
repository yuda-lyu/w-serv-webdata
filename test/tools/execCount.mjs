import { registerHooks } from 'node:module'
import getDiag from 'wsemi/src/getDiag.mjs'


//計次「只含自己token之遮罩」之建立(R18 ⑤): 另載入一份src/WServWebdataServerExec.mjs與src/genDiag.mjs, 其中genDiag.mjs所匯入之wsemi getDiag改為本檔之計次包裝(行為不變)
//  Exec收到diag與book者不自建診斷實例, 故其getDiag之呼叫只來自genOwnMask


//TAG, 網址後綴, 使另一份模組與測試共用者分開載入
const TAG = '?own-count'


let n = 0


//getDiagCount, 計次後原樣轉交
let getDiagCount = (...args) => {
    n++
    return getDiag(...args)
}


//loadExecCount, 回傳{ Exec, nOwn }: Exec為另一份之建構函數, nOwn()為至今建立之遮罩數
let loadExecCount = async () => {
    let hooks = registerHooks({
        resolve(spec, ctx, next) {
            if (typeof ctx.parentURL === 'string' && ctx.parentURL.endsWith(TAG)) {
                if (spec === 'wsemi/src/getDiag.mjs') {
                    return { url: import.meta.url, shortCircuit: true }
                }
                if (spec === './genDiag.mjs') {
                    let r = next(spec, ctx)
                    return { ...r, url: `${r.url}${TAG}` }
                }
            }
            return next(spec, ctx)
        },
    })
    try {
        let m = await import(`../../src/WServWebdataServerExec.mjs${TAG}`)
        return { Exec: m.default, nOwn: () => n }
    }
    finally {
        hooks.deregister()
    }
}


export { loadExecCount }
export default getDiagCount
