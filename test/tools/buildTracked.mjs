//buildTracked, 建構測試之共用收尾(不帶.test., 不被runner當測試檔)
//  建構子中途拋錯時呼叫端拿不到實體, 無從呼叫clearBroadcast、clearSync, 已啟動之輪詢計時器(interval)會令測試行程無法結束;
//  故建構與停止期間記錄所建之interval, 結束時一律清除仍存活者(成敗皆然, 停止函數拋錯亦然)


//buildTracked, build為回傳實體之建構函數(同步), 建構成功者即停止;
//  回傳{ err, nLeft }: err為建構子拋出之錯誤(未拋為null); nLeft為建構子拋錯當下仍存活之interval數(設定錯誤須於建構任何元件之前拋錯, 帳本R2、R12, 故應為0)
function buildTracked(build) {
    let si = globalThis.setInterval
    let ci = globalThis.clearInterval
    let live = new Set()
    globalThis.setInterval = (...args) => {
        let t = si(...args)
        live.add(t)
        return t
    }
    globalThis.clearInterval = (t) => {
        live.delete(t)
        return ci(t)
    }
    try {
        let inst = null
        let err = null
        let nLeft = 0
        try {
            inst = build()
        }
        catch (e) {
            err = e
            nLeft = live.size
        }
        if (inst) {
            inst.clearBroadcast()
            inst.clearSync()
        }
        return { err, nLeft }
    }
    finally {
        for (let t of live) {
            ci(t)
        }
        globalThis.setInterval = si
        globalThis.clearInterval = ci
    }
}


export { buildTracked }
