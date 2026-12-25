# 回饋(提案紀錄)

本檔只增不改:任務中發現之自有套件、全域技能、全域設定之調整與抽提提案;處置結果另記一列並寫明承接哪一列.實際修改仍走全域設定 §5.2、§13 之通報管道.

| # | 日期 | 類別 | 對象 | 內容 | 依據 |
|---|---|---|---|---|---|
| 1 | 2026-11-19 | 自有套件 | wsemi | 判斷函數改為不拋錯(1.9.69)後,原借其拋錯成立之防線須以「可讀性探針」補回;w-conver-hapi 與本套件各自寫了一份 `probeReadable`(前者深探序列化會走到之物件,後者淺探型別標籤、指定鍵之 `in`、可列舉鍵走訪),選項與細節(例如 `isfun` 對函數判型另讀 `Symbol.toStringTag` 之 `in`)各自踩坑.建議評估於 wsemi 提供共用探針(例如 `probeReadable(v, { hasKeys, ownKeys, deep })`,回空字串或原因),下游不再各寫一份 | `src/probeReadable.mjs`;`w-conver-hapi 之 src/probeReadable.mjs`;wsemi `sgud/rule/rulebook_judge_nothrow.md` R-JUDGE-NOTHROW-01 規則 5;`sgud/rule/rulebook.md` R20 |
| 2 | 2026-11-19 | 全域技能 | role-coder-for-validate | Step 1 之輸入空間表已有「相依大版升級:舊版預設會自動做、新版移除者」一軸;建議再加一軸「舊版拋錯、新版回布林或預設值者」(判斷函數、轉型函數改為不拋錯之類升版),作法:以 `npm pack <舊版>` 解到 `./tmp/` 與新版並排,對同一敵意值集逐函數呼叫,只列行為改變之組合,再逐站點問「防線是否借此拋錯而成立」;本次實測出讀碼易漏之組合(`isfun` 對 `has` 陷阱、`iseobj` 與 `isobj` 之分歧、`cstr` 僅函數類) | `sgud/exp/experience.md` E47;`sgud/rule/rulebook.md` R20 站點表 #3、9、10、11 |
| 3 | 2026-12-03 | 自有套件 | wsemi | 承接列 1:wsemi 已提供 `chkReadable`,本套件改用並刪除自寫之 `src/probeReadable.mjs`(列 1 結案) | `sgud/rule/rulebook.md` R20 ① |
| 4 | 2026-12-03 | 自有套件 | w-serv-broadcast | 1.1.67(最新版)之建構檢查以 wsemi `isfun` 判通訊物件之方法與回調;配 wsemi 1.9.96(`typeof` 判定),前端以已撤銷之函數 Proxy 作 `on`、`execute`、`opt.getToken` 皆建構成功並啟動輪詢 interval;伺服端以其作 `off` 亦建構成功,`clearBroadcast` 拋錯而 interval 停不掉.建議檢查時併判可讀(`chkReadable`),並明訂 async generator 函數之處置.本套件於交給下層之前已自行拒收,不受影響 | 以探針實測 1.1.67:`client on/execute/getToken: built; liveIntervals=1`、`server off: built`,`clearBroadcast threw Cannot perform 'apply' on a proxy that has been revoked` |
| 5 | 2026-12-03 | 自有套件 | wsemi | `isfun` 改 `typeof` 後,以「呼叫即執行本體」為前提之下游(回調函數)須各自辨識 async generator 函數(本套件讀內部標籤);多個套件同受影響.建議評估由 wsemi 提供判斷函數,避免各套件自寫標籤比對而口徑分歧 | `src/isFunUsable.mjs`;wsemi 第 836 項之下游影響清單(w-guidechart、w-conver-hapi、本套件) |
| 6 | 2026-12-03 | 全域技能 | role-coder-for-test | ①`mocha --parallel` 以終止 worker 收尾,遺留之計時器不會使 `npm test` 懸置:同一缺陷單檔跑則行程不結束、平行跑 10 秒即結束.「測試行程正常結束」須以單檔或 `--no-parallel` 驗,建議寫入 §5.②建構子中途拋錯時呼叫端拿不到實體,其計時器無從停止;建構類測試之收尾作法(建構期間記錄 interval、失敗時清除並斷言遺留數為 0)建議寫入 §8 | 本套件實測(wd844):改前碼配 wsemi 1.9.96,單檔逾時 90 秒終止;`--parallel` 兩檔 4 failing、10 秒結束;`test/tools/buildTracked.mjs` |
| 7 | 2026-12-20 | 全域技能 | role-coder-for-test | §8(計時器、時序相關測試)建議加一條:把靠時序競態之測試改為事件定序者,須於新舊兩種時序(例如下層新舊版本)各跑一次;只在新版綠代表仍倚賴新時序.本次第一版改寫(等某事件完成才建立前端)配舊版下層即紅 | 本套件實測(sw1409):`api-servdata` 第一版改寫於下層 1.1.83 紅(31 passing／1 failing)、1.1.84 綠;改為雙向閘門後兩版皆綠;`sgud/exp/experience.md` E49 |
| 8 | 2026-12-24 | 自有套件 | wsemi | 承接列 5:wsemi 已提供 `isCallbackFun`,本套件改用並刪除自寫之 `src/isFunUsable.mjs`(27 種值對拍全同;列 5 結案) | `sgud/rule/rulebook.md` R21 |
| 9 | 2026-12-24 | 自有套件 | w-sync-webdata | `updateTableTag` 對 `genTag` 之結果無檢查:執行期 `genTag` 拋錯會傳到發出 `change` 之處,回傳非字串者原樣成為時間戳.本套件已於自身包裝,單獨使用該套件者仍受影響,建議於該套件檢查 | `sgud/rule/rulebook.md` R2〈建構完成後之 genTag〉;`test/unit-genTag.test.mjs` 對改前碼之紅案 |
| 10 | 2026-12-24 | 自有套件 | wsemi | `alive` 以系統時間(`Date.now()`)判定逾時:系統時間往回調時,往回調之前最後一次回報者之離線判定延後至時鐘追上.建議改用單調時鐘(如 `performance.now()`)計間隔;本套件之綁定已依下層之在線與否判斷,只剩此延後 | `sgud/rule/rulebook.md` L22 ⑥ |
| 11 | 2026-12-25 | 全域技能 | role-handler-for-command-windows | 建議加一條:Git Bash 之 `sed -i` 會把 CRLF 檔整檔改為 LF(實測;只改一處亦然,加 `-b` 者保留),而只查「同一檔混用兩種換行」之檢查看不出.改 CRLF 檔以 Edit 或自行還原換行之腳本為之;驗收比對改前改後之換行格式,不只查是否混用 | 本次以 `sed -i` 改規則帳本一處,整檔由 CRLF 成為 LF,由逐檔比對改前副本發現後還原 |
