# Zoff 日本站客服表單回放

2026-12-12 補測，使用 Inazuma `dcf2777` 的離線 Firefox 建置與 Firefox 153.0。這次單頁紀錄獨立於 [184 份歷史基準](BENCHMARK.md)，沒有併入舊成績。

取自 [Zoff 日本站公開客服表單](https://www.zoff.co.jp/shop/contact/contact.aspx?subject_id=00000003)。會員註冊頁需先同意條款，這次未進入註冊流程。

| 檢查項目 | 結果 |
|---|---|
| 姓、名（name、name2） | 2 欄正確 |
| 電話（tel） | 1 欄正確 |
| 電子郵件及確認（mail、cmail） | 2 欄正確 |
| 額外寫入 | 0 欄 |
| 復原 | 5 欄全部回到原值 |
| Cloudflare 請求、表單提交 | 均為 0 次 |

以虛構 Profile 執行本機預覽，核准所有建議，等待回讀再比對並復原。使用 scripts/benchmark.py 的 bootstrap 與 mount 模擬擴充套件通訊及儲存，移除網站腳本、樣式與外部連結，攔截網路請求。客服內容與訂單編號未填。5 欄全對只代表這份靜態表單的個資欄位，不涵蓋全站、即時驗證或表單送出。
