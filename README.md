# Decision Formfill — Firefox 專用表單自動填寫 Extension

**v0.2.0 預發行版。請用虛構資料測試。** [查看歷次表單回放成績與限制](docs/BENCHMARK.md)

預設在本機辨識欄位，從已解鎖的 Profile 建立預覽，經使用者確認才寫入。可選用 Cloudflare 輔助處理尚未配對的欄位。**目標支援 Firefox Desktop 140+ 與 Firefox for Android 142+，不使用瀏覽器內建 Autofill。**

## M1 桌面版驗收

本次修正防止把本人的電話等資料填入家屬欄位，改善英文中間名首字母與美國州名選單的辨識，並修正網頁重繪後少算復原欄位的問題。

在 Firefox Desktop 153.0 暫時安裝擴充套件，使用虛構資料在本機 HTTPS 回放表單。六份靜態表單中有五份全部填對，合計 **77/79 欄正確，額外寫入 0 欄，復原 77/77 欄**。漏填的兩個下拉選單只有空白選項。另測動態重繪、連動選單與開放式 Shadow DOM，五欄都正確填入並復原。

這組回歸案例只反映本機回放結果，無法推估陌生網站的成功率。測試期間未啟用外部模型，也沒有送出表單。Firefox for Android 尚待實機驗收。

## 讓 Inazuma 記住這個網站

預覽後展開「校正欄位」。未能自動配對的欄位會排在前面。選擇 Profile 欄位或「在此網站略過這一欄」，按「記住配對並更新預覽」。這一步只會在本機更新建議，不會寫入網頁。確認後再按「填入勾選的欄位」。

- 記憶只適用於相同通訊協定、主機、連接埠及 Profile。下次預覽時先套用記憶，略過的欄位不會交給外部模型。
- 加密備份包含網站來源、Profile ID、欄位特徵的 SHA-256 摘要及配對鍵或略過設定。規則不另存個資值。網站改版後可能需要重新校正。特徵相同而無法區分的欄位不提供記憶。
- 可從「校正欄位」清除此網站在目前 Profile 下的全部配對。刪除 Profile 也會刪除其配對。

### 回訪時一鍵填寫

第一次預覽時可以勾選正確的欄位，再展開「校正欄位」，按「帶入已勾選的本機配對」並儲存。批次帶入限有對應 Profile 欄位的本機建議，排除需拆分或合成且沒有直接對應鍵的值、AI 建議與原本有值的欄位。

下次在相同 HTTPS 網站開啟擴充套件時，核對網站和目前 Profile 後按「一鍵填入已記住的欄位」。這個按鈕會直接寫入符合記憶的空白欄位，不另顯示預覽、不使用外部模型、不套用其他推測，也不送出表單。網站可以立刻讀取寫入值。若想再次確認內容，請使用「預覽目前頁面」。

### 多步驟表單

在已記住配對的 HTTPS 網站按「接續填寫 2 分鐘」。Inazuma 會填入目前的空白欄位，並在同一份文件顯示下一步、展開地址區塊或啟用新欄位時，再找出符合記憶的項目。每個配對最多嘗試一次，整輪最多 8 批，僅使用本機資料。未記住的欄位請用一般預覽校正。請自行按下一步及送出。

關閉擴充套件彈窗後仍會接續填寫。重新開啟可看進度或按「停止接續填寫」。切換分頁、重新載入、鎖定、切換 Profile 或開始其他填寫操作也會結束這一輪。復原僅限仍能辨識且未再更動的欄位。換頁後請在新頁面重新啟動。

## 初次造訪的分欄表單

一般預覽會從第一格的用途、相鄰輸入框及長度限制，辨識三格電話和兩格郵遞區號（3＋3、3＋4、5＋4）。欄位須位於同一表單及容器，且中間沒有隱藏或受保護的控制項。整串數字的長度必須符合分欄總長，或已有可對應的分隔符號。推算出的片段會先列入預覽，無須先設定該網站的規則。

## 設計要求

- **純 Extension**：沒有後端、Native Messaging、原生輔助程式，也不依賴其他瀏覽器。
- **欄位決策**：本機以 autocomplete、標籤、欄位名稱及相鄰欄位進行配對。只有明確勾選才啟用外部模型。
- **多 Provider**：`DecisionProvider` 可替換，第一版實作 `CloudflareClefOmniProvider`。
- **多 Profile**：Profile 含自訂欄位；每份 Profile 可切換。
- **加密**：主密碼 PBKDF2-SHA-256 產生 KEK，包裝隨機 DEK，AES-256-GCM 加密 Profile、Cloudflare API Token 及設定；僅儲存密文。
- **後續金鑰方案**：`KeyProvider` 為獨立介面，未來可換成 Firefox 實際支援的系統金鑰方案。
- **不自動提交**：只填寫欄位，提交由使用者操作。

## 在 Firefox Desktop 試用

從 [v0.2.0 發行頁](https://github.com/amr4u/inazuma/releases/tag/v0.2.0) 下載 `inazuma-v0.2.0-signed.xpi`。在 Firefox 開啟 `about:addons`，點齒輪選單，選擇「從檔案安裝附加元件」並選取 XPI。若尚未出現此檔案，請等待簽署完成。升級前建議先匯出加密備份。

### 從原始碼暫時載入

開發可使用 WXT；本專案的原型簽署流程刻意沿用已測試的 `npm run build:offline` 打包器，輸出 `dist-firefox-offline/`，兩種建置個別檢查。兩者都需要先安裝 lockfile 中的開發依賴。

**Firefox Desktop**：

1. 執行 `npm ci --ignore-scripts && npm run build:offline`（簽署流程的同一個建置），或使用 WXT `npm run build`；找到輸出目錄中的 `manifest.json`。
2. 前往 `about:debugging#/runtime/this-firefox`。
3. 按「Load Temporary Add-on」，選擇建置輸出的 `manifest.json`。
4. 開啟 Extension 的設定頁，建立主密碼；新增 Profile、填入虛構測試資料。Cloudflare Account ID 與 Token 可留空。
5. 開啟一般網站表單，按 Extension 按鈕 → 解鎖 → 選 Profile →「預覽目前頁面」。核對網站、欄位及值，取消不需要的項目，再按「填入勾選的欄位」。

> 臨時載入只適合開發與測試，重新啟動 Firefox 後可能需要再次載入。正常安裝需要 Mozilla 簽署；只有下方簽署工作流程成功產出的 `*-signed.xpi` 才可當作已簽署套件。Android 安裝與實機行為仍待驗證。

本機測試頁面：在專案根目錄執行 `python3 -m http.server 8765`，再開啟 `http://localhost:8765/fixtures/japanese-form.html`。

## 開發與測試

環境：Node.js 22+（release 固定 22.23.5）、lockfile 中的 TypeScript。Release 安全測試另需 Python 3.11+ 與 Git。

```bash
npm ci --ignore-scripts    # 依 package-lock.json 安裝固定依賴
npm test                   # 單元測試 + 背景程序整合模擬 + release 安全檢查
npm run test:usage         # 離線建立 Clef 測試請求，不會連線
npm run dev                # WXT Firefox 開發模式（需 npm install）
npm run build              # WXT Firefox MV2 正式建置
npm run build:offline      # 無 npm 網路時，用 TypeScript 打包到 dist-firefox-offline/
```

`build:offline` 是僅供本專案使用的簡易備援建置器，不是通用 bundler。原型 release 會執行 `npm test` 及固定版本 `web-ext@10.5.0` 的 `lint --self-hosted --warnings-as-errors`。**在 Firefox 安裝後的端到端操作仍待驗證。**

### Clef Omni 用量測試

預設離線，只用虛構欄位，透過現有本機配對及 Cloudflare Adapter 組出請求。requestBytes 是請求大小，usage 為 null 表示沒有取得用量，不能視為零。這個工具不讀取 Firefox 的 Profile 或儲存的憑證。

需要實測時，在本機環境設定 `CLOUDFLARE_ACCOUNT_ID` 與 `CLOUDFLARE_API_TOKEN`，再執行 `npm run test:usage -- --live`。每次最多送出一個請求、一題，可能計費，不自動重試。請勿把憑證寫入程式碼。此模式不會由 `npm test` 或發布流程啟用。

2026-12-12 單次紀錄（填表程式版本 `14c35bc`）使用「姓、名、電話番号、Contact mail」四個虛構欄位。本機辨識前三欄，Clef Omni 收到最後一題的分類提示及四個可選 Profile 鍵。回應 HTTP 200，回報輸入 278 tokens、輸出 0 tokens。模型選擇 email，信心 0.7999，低於預覽採用門檻 0.9。此結果只適用於該請求，不代表整份表單的平均用量。

## Mozilla unlisted 簽署與 GitHub 原型 release

這個流程只在 GitHub Release **published** 時自動簽署，支援 stable 與 prerelease（包含從 draft 發布），不會因 push、tag push、draft、編輯 release 或上傳資產而觸發；本機建置不使用 AMO 憑證。

1. Repository 需已有 **`FIREFOX_AMO_API_KEY`**、**`FIREFOX_AMO_API_SECRET`** Actions secrets；只有簽署步驟將它們映射到 `WEB_EXT_API_KEY` / `WEB_EXT_API_SECRET` 環境變數，不放進參數、log 或 source ZIP。
2. 將審核過的工作流程與 helper 放在 default branch（`main`），再從一般 GitHub UI 或使用者的 `gh` 發布 Release。tag 必須精確等於 `v<package.json version>`，且兩份 manifest 設定的版本和 add-on ID **`decision-formfill@local.example`** 必須一致。Prerelease 是 GitHub Release 的狀態，不是額外加在 manifest-version tag 上的後綴；歷史 `v0.1.0-alpha.1` 不會重用或移動。
3. Trusted automation 獨立 checkout default branch；打包原始碼則 checkout **release tag 解析後的精確 commit**，不是 main。依 lockfile 安裝、測試/建置、self-hosted lint，產生 source-review 與 unpacked ZIP。Source ZIP 僅取該 commit 的 allowlisted Git blobs，包含 lockfile、[審核說明](.github/AMO_REVIEW.md) 和實際工具/OS/commit 的 `BUILD_INFO.json`；不含 automation checkout、未追蹤檔、`.git`、依賴或憑證。
4. 使用 unlisted channel，向 Mozilla 提交同一次建置的 source ZIP 與 reviewer notes。驗證返回 XPI 的 signature markers、ID/版本及與已測試 payload 逐檔位元組一致後，才上傳四份資產到**同一個既有 Release ID**，並下載讀回核對。此路徑不建立 tag/release、不覆寫資產，也不修改 title/body/prerelease/latest 狀態。
5. 既有四份完整資產會先下載，驗證 checksum 清單/摘要、manifest、signed/unpacked payload，以及 source ZIP 與 tag commit 相符，然後**跳過全部建置、簽署和上傳**；舊 tag 無需包含新版 helper。缺少任一資產、重名、額外衝突資產或內容不符都會中止，避免重送 Mozilla。

**觸發限制：** 另一個 workflow 使用 repository `GITHUB_TOKEN` 建立/發布的 Release **不會再觸發此 release workflow**。這類自動發布者須在同一 job 呼叫 signer、使用 reusable signer，或使用經適當授權的 GitHub App/PAT；本次不建立或配置任何新 token。

手動重試僅接受**已發布的既有 release tag**：在 **Sign published Firefox release** 選 default branch，輸入 `tag`，或在此 repository 執行：

```sh
gh workflow run release.yml --ref main -f tag=v0.1.0
```

完整 `v0.1.0` 資產通過上述驗證時，這是只讀檢查，不會重新送 Mozilla；原有 `v0.1.0` 與 `v0.1.0-alpha.1` 的 tag/資產不會變動。缺憑證、驗證/簽署失敗或 15 分鐘內未取得簽署結果都會中止，不發布 unsigned 替代品。若 Mozilla 已接受 submission、簽署逾時或 GitHub 僅收到部分資產，先檢查 AMO submission 與保存的 Actions artifact，由維護者恢復；**不要盲目重送同版本或刪除資產來重試**。

成功時 Actions artifact `inazuma-signed-release` 及原 GitHub release 會有（`<version>` 為該 tag 的實際版本）：

- `inazuma-v<version>-signed.xpi`：Mozilla unlisted 簽署套件。
- `inazuma-v<version>-unpacked.zip`：未簽署、可臨時載入的相同 payload。
- `inazuma-v<version>-source.zip`：同一次提交給 Mozilla 的可重建原始碼。
- `SHA256SUMS.txt`：上述三個檔案的摘要。

本機不簽署的檢查：`npm test` 後執行 `npx --no-install web-ext lint --self-hosted --source-dir dist-firefox-offline --warnings-as-errors`。在精確版本 tag 的乾淨 checkout 執行 `python3 scripts/firefox-release.py prepare`，可產生 source/unpacked ZIP（需尚無 `release/`），不需憑證。

**簽章不是端到端功能證明**：本地檢查 signature markers 不等於獨立驗證憑證鏈；Firefox 安裝時才執行簽章驗證。即使 Mozilla 簽署成功，也不代表 Firefox Android、Cloudflare API 或真實表單填寫已實測。


## 目錄結構

```text
src/common/         PageSnapshot、DecisionPlan、Profile 契約
src/browser/        DOM 擷取、表單值套用、content script bridge
src/decision/       DecisionProvider 介面、驗證及本機值解析
src/providers/      Cloudflare Clef-omni Adapter
src/profile/        ProfileService、ProfileVault、KeyProvider、Repository
src/app/            Firefox background 協調器與 UI RPC
entrypoints/        WXT Firefox content/background/popup/options
scripts/            離線 Firefox MV2 建置器
tests/              單元測試、模擬 API、背景程序整合測試
fixtures/           本機日文表單測試頁
```

參考 [架構設計](docs/ARCHITECTURE.md)、[模組契約與後續開發分工](docs/MODULES.md)、[架構決策紀錄](docs/DECISIONS.md)。

## 本機填寫的邊界

- 僅在 HTTPS 或本機測試頁運作。支援一般文字、電話、Email、數字、日期及單選下拉欄位。日文電話分欄建議以 `03-1234-5678` 這類明確分組的格式儲存。姓名讀音須自行提供。
- 跳過密碼、secret、勾選框、單選鈕、辨識為付款或驗證用途的欄位。既有值與 AI 建議需逐欄勾選。網站可能在送出前就讀到資料，因此需要先核對來源及用途。
- 預覽有效兩分鐘。重新分析會清除上次復原紀錄。寫入後約 650 毫秒回讀一次，頁面後續變更仍需自行核對。兩分鐘內可復原最近一批成功寫入且未更動的欄位。頁面參照及比對用初值保留在內容腳本記憶體最多五分鐘。
- 日文格式函式改編自 [Jev Form Fill](https://github.com/takasek/jev-form-fill/blob/a9cd91323fd8ff225ca40301542550807e493dd8/profile-formats.js)，Copyright (c) 2026 takasek。[MIT 授權原文](public/jev-form-fill-LICENSE.txt) 隨兩種建置及原始碼審查包提供。

## Cloudflare API（選用）

使用者自備 Cloudflare Account ID 與 Workers AI API Token（BYOK）。

- Endpoint: `POST https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/run/@cf/cloudflare/clef-omni`
- 模型欄位：`model: "clef-omni"`
- 格式：`state` 搭配 `questions`，每次最多 64 題。
- 每個未配對且允許填寫的欄位提出一個 `choice` 決策，候選答案為 Profile key／`skip`。
- 請求只帶固定詞彙的提示、標準欄位鍵和結構資訊，不包含 Profile 值、自訂說明、原始標籤、網址或選項文字。這仍可能透露表單用途及有哪些標準資料類別。每批 15 秒逾時，遇限流不自動重試。
- 加密的 API Token 由背景程序在解鎖狀態下讀取，作為 Authorization Bearer 使用。Firefox 權限宣告涵蓋傳送的網站內容、瀏覽資訊和 API 認證資訊（`websiteContent`、`browsingActivity`、`authenticationInfo`）。
- 下拉選單在本機比對，無唯一適用選項即跳過。

官方參考：
- https://developers.cloudflare.com/workers-ai/models/clef-omni/
- https://www.extensionworkshop.com/documentation/develop/developing-extensions-for-firefox-for-android/
- https://wxt.dev/guide/essentials/target-different-browsers

## 已知限制

1. **目前仍是原型**。桌面版驗收未涵蓋正式簽署安裝、線上網站送出流程或 Cloudflare 端到端整合。請勿用於關鍵資料的正式作業。
2. 支援開放式 Shadow DOM 的原生欄位。尚不支援 iframe、封閉式 Shadow DOM 及複雜自訂選單。
   已預覽且起初無有效選項的空白下拉選單會等待選項載入，每批共用約 1.8 秒。一般填寫期間若網頁重建空白欄位，僅在原容器中找到唯一同名、特徵相符且仍空白的替代欄位時接續填寫。若整個表單被替換或已有值，請重新預覽。
3. 只實作一個 Provider，雖然架構允許增加其他 Decision API。
4. 加密 Vault 預設約 15 分鐘閒置後在下一次操作時鎖定。忘記密碼無法直接復原；請定期下載**加密備份**。
5. 密碼加密能保護離線檔案外洩，但不能保護已解鎖的 Extension 執行環境。
6. 跨裝置資料不會自動同步，可下載加密 JSON 備份後在另一台 Firefox 匯入。
7. `storage.local` 可能隨解除安裝而被刪除，因此備份很重要。
