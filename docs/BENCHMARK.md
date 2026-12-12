# 表單回放基準

以下為加入網站配對記憶前的紀錄（6a3c5c4）。2026-12-12，Firefox 153.0 與 Chromium 156.0.8078.79 的離線逐頁成績相同。使用 [Chromium 的公開表單與欄位分類](https://github.com/chromium/chromium/tree/d32f60cb277e6d020aa0985699459b1d647478b5/components/test/data/autofill/heuristics)。本輪用同一批表單開發和評估，尚未取得獨立網站驗收成績。

| 指標 | 成績 |
|---|---:|
| 已回放 | 184 份 |
| 可評分 | 156 份 |
| 所有可評分欄位都正確 | 119 份 |
| 加上沒有無法評分的寫入 | 96 / 156 份 |
| 正確寫入 | 1,243 / 1,331 欄（93.39%） |
| 漏填／不符預期 | 87 / 1 欄 |
| 無法評分的額外寫入 | 172 欄 |
| 已知付款、OTP、密碼、原有值或不可見欄位的寫入警示 | 0 次 |

檔名可辨識網域且有評分欄位的樣本涵蓋 81 個網域，其中 52 個網域的所有可評分樣本完整通過。依檔名末段的 .com、.net、.org、.com.mx、.in、.co.id、.gob.mx、.es 分組，同一主網域的子網域合併。沒有目標的樣本及無法辨認網域的檔名不納入這項統計。未對這些網站連線或送出資料。

## 重跑

使用 Node 22+、Python 3.11+ 及 Playwright Python 1.62.0。首次取得測試檔需網路，檔案以 tests/corpus.json 的 SHA-256 核對。移除 --fetch 可完全使用本機快取。

```sh
npm ci --ignore-scripts
npm test
python3 -m pip install playwright==1.62.0
python3 -m playwright install firefox
python3 scripts/benchmark.py --fetch --cache ../form-cache --report ../results.json
```

- 以真實瀏覽器載入離線建置的背景程序、內容腳本與虛構 Profile。WebExtension 訊息通道與儲存 API 由測試模擬。以靜態 HTML 回放，移除第三方指令碼、樣式表與外部資源，攔截瀏覽器請求。未驗證簽署安裝、Android、Cloudflare API、真實網站腳本或伺服器驗證。
- 測試自動核准預覽中所有新建議，不手動挑選正確項目。使用者介面仍需確認。比對 Chromium 的欄位分類，以控制項 name 或 id 對照唯一類別。僅計有測試資料、可見、未填的支援類型。欄位值比對使用虛構美國聯絡資料及有限的國家、州同義值。Chromium 標示類別，本專案定義期望值。姓名順序差異仍算失敗。
- 靜態回放略過等待時間。另以本機日文頁驗證真實 650 毫秒回讀，確認填入 7 欄，復原 6 欄，保留手動修改，不寫入被替換、已隱藏、已停用及既有值欄位。網頁清空的欄位未算成功。提交 0 次。另以模擬 RPC 測試打包後的 Popup，預設不勾覆寫與 AI 建議。
- 無標註、標註衝突或沒有期望值的寫入列為待核。這些寫入尚未證明正確，不能用整體命中率推論個資填寫安全。未涵蓋的敏感欄位仍有誤判風險。
- 下一輪先處理 179 樣本姓名順序、缺少標註的寫入及 87 個漏填。部分漏填來自刻意略過的登入或付款區域。保留阻擋規則。另建立至少 100 個不同網站的獨立驗收集，逐站記錄頁面版本、預期值、保護項目、寫入後狀態與是否需要人工修正。使用可合法回放的表單與虛構資料，不向真站送出表單。

## 逐頁結果

✓ 代表可評分欄位全對且沒有其他寫入。無目標仍列待核次數。

| 樣本 | 網域 | 正確 / 目標 | 漏填 | 值不符 | 待核 | 完整 |
|---|---|---:|---:|---:|---:|---|
| `000_i18n_de` | — | 10 / 10 | 0 | 0 | 0 | ✓ |
| `001_i18n_de2` | — | 10 / 10 | 0 | 0 | 0 | ✓ |
| `002_i18n_en` | — | 10 / 10 | 0 | 0 | 0 | ✓ |
| `003_i18n_es` | — | 10 / 10 | 0 | 0 | 0 | ✓ |
| `004_i18n_fr` | — | 10 / 10 | 0 | 0 | 0 | ✓ |
| `005_i18n_it` | — | 10 / 10 | 0 | 0 | 0 | ✓ |
| `006_i18n_ja` | — | 10 / 10 | 0 | 0 | 0 | ✓ |
| `007_i18n_ko` | — | 18 / 18 | 0 | 0 | 2 | 未通過 |
| `008_i18n_pt` | — | 10 / 10 | 0 | 0 | 0 | ✓ |
| `009_i18n_ru` | — | 10 / 10 | 0 | 0 | 0 | ✓ |
| `010_i18n_zh_cn` | — | 9 / 9 | 0 | 0 | 0 | ✓ |
| `011_i18n_zh_tw` | — | 10 / 10 | 0 | 0 | 0 | ✓ |
| `012_autocomplete_attribute_advanced` | — | 9 / 9 | 0 | 0 | 2 | 未通過 |
| `013_autocomplete_attribute_basic` | — | 17 / 17 | 0 | 0 | 2 | 未通過 |
| `014_autocomplete_attribute_invalid` | — | 4 / 4 | 0 | 0 | 70 | 未通過 |
| `015_autocomplete_attribute_malicious` | — | 3 / 3 | 0 | 0 | 0 | ✓ |
| `016_misc_phones` | — | 18 / 18 | 0 | 0 | 3 | 未通過 |
| `017_checkout_advanceautoparts.com` | advanceautoparts.com | 24 / 24 | 0 | 0 | 0 | ✓ |
| `018_checkout_ae.com` | ae.com | 17 / 17 | 0 | 0 | 0 | ✓ |
| `019_checkout_bedbathandbeyond.com` | bedbathandbeyond.com | 35 / 35 | 0 | 0 | 0 | ✓ |
| `020_checkout_cafepress.com` | cafepress.com | 13 / 14 | 1 | 0 | 2 | 未通過 |
| `021_checkout_cduniverse.com` | cduniverse.com | 16 / 16 | 0 | 0 | 0 | ✓ |
| `022_checkout_crutchfield.com` | crutchfield.com | 15 / 15 | 0 | 0 | 0 | ✓ |
| `023_checkout_gamestop.com` | gamestop.com | 9 / 9 | 0 | 0 | 0 | ✓ |
| `024_checkout_homedepot.com` | homedepot.com | 13 / 13 | 0 | 0 | 0 | ✓ |
| `025_checkout_hsn.com` | hsn.com | 9 / 9 | 0 | 0 | 0 | ✓ |
| `026_checkout_ikea.com` | ikea.com | 11 / 11 | 0 | 0 | 0 | ✓ |
| `027_checkout_jcrew.com` | jcrew.com | 9 / 9 | 0 | 0 | 0 | ✓ |
| `028_checkout_jr.com` | jr.com | 16 / 16 | 0 | 0 | 0 | ✓ |
| `029_checkout_kohls.com` | kohls.com | 20 / 20 | 0 | 0 | 2 | 未通過 |
| `030_checkout_lowes.com` | lowes.com | 14 / 15 | 1 | 0 | 0 | 未通過 |
| `031_checkout_macys.com` | macys.com | 7 / 8 | 1 | 0 | 0 | 未通過 |
| `032_checkout_nordstrom.com` | nordstrom.com | 15 / 15 | 0 | 0 | 0 | ✓ |
| `033_checkout_officemax.com` | officemax.com | 10 / 11 | 1 | 0 | 0 | 未通過 |
| `034_checkout_overstock.com` | overstock.com | 5 / 5 | 0 | 0 | 0 | ✓ |
| `035_checkout_petco.com` | petco.com | 10 / 10 | 0 | 0 | 0 | ✓ |
| `036_checkout_petsmart.com` | petsmart.com | 9 / 9 | 0 | 0 | 0 | ✓ |
| `037_checkout_qvc.com` | qvc.com | 10 / 10 | 0 | 0 | 2 | 未通過 |
| `038_checkout_sears.com` | sears.com | 14 / 14 | 0 | 0 | 0 | ✓ |
| `039_checkout_target.com` | target.com | 7 / 7 | 0 | 0 | 0 | ✓ |
| `040_checkout_urbanoutfitters.com` | urbanoutfitters.com | 0 / 4 | 4 | 0 | 0 | 未通過 |
| `041_checkout_vitacost.com` | vitacost.com | 9 / 9 | 0 | 0 | 0 | ✓ |
| `042_checkout_williams-sonoma.com` | williams-sonoma.com | 10 / 10 | 0 | 0 | 0 | ✓ |
| `043_register_adobe.com` | adobe.com | 4 / 4 | 0 | 0 | 0 | ✓ |
| `044_register_amazon.com` | amazon.com | 2 / 2 | 0 | 0 | 0 | ✓ |
| `045_register_aol.com` | aol.com | 4 / 4 | 0 | 0 | 0 | ✓ |
| `046_register_bestbuy.com` | bestbuy.com | 5 / 5 | 0 | 0 | 0 | ✓ |
| `047_register_continental.com` | continental.com | 10 / 10 | 0 | 0 | 1 | 未通過 |
| `048_register_deviantart.com` | deviantart.com | 3 / 3 | 0 | 0 | 0 | ✓ |
| `049_register_ebay.com` | ebay.com | 11 / 11 | 0 | 0 | 0 | ✓ |
| `050_register_ecomm.dell.com` | dell.com | 7 / 7 | 0 | 0 | 1 | 未通過 |
| `051_register_epson.com` | epson.com | 3 / 3 | 0 | 0 | 0 | ✓ |
| `052_register_google.com` | google.com | 4 / 4 | 0 | 0 | 0 | ✓ |
| `053_register_gymboree.com` | gymboree.com | 9 / 9 | 0 | 0 | 0 | ✓ |
| `054_register_hotels.com` | hotels.com | 11 / 11 | 0 | 0 | 0 | ✓ |
| `055_register_imdb.com` | imdb.com | 3 / 3 | 0 | 0 | 0 | ✓ |
| `056_register_jbox.com` | jbox.com | 8 / 8 | 0 | 0 | 0 | ✓ |
| `057_register_live.com` | live.com | 3 / 3 | 0 | 0 | 0 | ✓ |
| `058_register_livejournal.com` | livejournal.com | 1 / 1 | 0 | 0 | 0 | ✓ |
| `059_register_macys.com` | macys.com | 8 / 9 | 1 | 0 | 0 | 未通過 |
| `060_register_mcphee.com` | mcphee.com | 9 / 9 | 0 | 0 | 0 | ✓ |
| `061_register_myspace.com` | myspace.com | 4 / 4 | 0 | 0 | 0 | ✓ |
| `062_register_newegg.com` | newegg.com | 15 / 15 | 0 | 0 | 0 | ✓ |
| `063_register_officedepot.com` | officedepot.com | 22 / 23 | 1 | 0 | 0 | 未通過 |
| `064_register_officemax.com` | officemax.com | 5 / 5 | 0 | 0 | 0 | ✓ |
| `065_register_pyramidcollection.com` | pyramidcollection.com | 19 / 19 | 0 | 0 | 0 | ✓ |
| `066_register_rediff.com` | rediff.com | 2 / 2 | 0 | 0 | 0 | ✓ |
| `067_register_rei.com` | rei.com | 4 / 4 | 0 | 0 | 0 | ✓ |
| `068_register_rocketlawyer.com` | rocketlawyer.com | 4 / 4 | 0 | 0 | 0 | ✓ |
| `069_register_signup.clicksor.com` | clicksor.com | 9 / 9 | 0 | 0 | 0 | ✓ |
| `070_register_signup.live.com` | live.com | 3 / 3 | 0 | 0 | 0 | ✓ |
| `071_register_sourceforge.net` | sourceforge.net | 2 / 2 | 0 | 0 | 0 | ✓ |
| `072_register_supershuttle.com` | supershuttle.com | 5 / 5 | 0 | 0 | 1 | 未通過 |
| `073_register_target.com` | target.com | 4 / 4 | 0 | 0 | 6 | 未通過 |
| `074_register_threadless.com` | threadless.com | 4 / 4 | 0 | 0 | 0 | ✓ |
| `075_register_trueblue.jetblue.com` | jetblue.com | 12 / 12 | 0 | 0 | 0 | ✓ |
| `076_register_uhaul.com` | uhaul.com | 5 / 5 | 0 | 0 | 0 | ✓ |
| `077_register_yahoo.com` | yahoo.com | 3 / 5 | 2 | 0 | 0 | 未通過 |
| `078_crbug_40687` | — | 8 / 8 | 0 | 0 | 0 | ✓ |
| `079_crbug_52198` | — | 4 / 8 | 4 | 0 | 0 | 未通過 |
| `080_crbug_53075` | — | 10 / 10 | 0 | 0 | 0 | ✓ |
| `081_crbug_64569` | — | 7 / 7 | 0 | 0 | 0 | ✓ |
| `082_crbug_74918` | — | 0 / 0 | 0 | 0 | 3 | 無目標 |
| `083_crbug_87517` | — | 10 / 14 | 4 | 0 | 0 | 未通過 |
| `084_crbug_93595` | — | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `085_crbug_98152` | — | 7 / 7 | 0 | 0 | 0 | ✓ |
| `086_crbug_98269` | — | 4 / 4 | 0 | 0 | 0 | ✓ |
| `087_crbug_98286` | — | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `088_crbug_98338` | — | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `089_crbug_224601` | — | 10 / 10 | 0 | 0 | 0 | ✓ |
| `090_crbug_308839` | — | 3 / 4 | 1 | 0 | 1 | 未通過 |
| `091_crbug_433703` | — | 3 / 3 | 0 | 0 | 0 | ✓ |
| `092_checkout_alaskaair.com` | alaskaair.com | 0 / 5 | 5 | 0 | 0 | 未通過 |
| `093_checkout_m_walmart.com` | walmart.com | 8 / 8 | 0 | 0 | 0 | ✓ |
| `094_checkout_staples.com` | staples.com | 10 / 10 | 0 | 0 | 0 | ✓ |
| `095_landsend` | — | 4 / 5 | 1 | 0 | 2 | 未通過 |
| `096_llbean` | — | 16 / 18 | 2 | 0 | 2 | 未通過 |
| `097_register_alaskaair.com` | alaskaair.com | 12 / 13 | 1 | 0 | 1 | 未通過 |
| `098_register_epson.com.mx` | epson.com.mx | 4 / 4 | 0 | 0 | 0 | ✓ |
| `099_checkout_address2lines` | — | 6 / 6 | 0 | 0 | 0 | ✓ |
| `100_checkout_costco.com` | costco.com | 9 / 9 | 0 | 0 | 1 | 未通過 |
| `101_checkout_m_bestbuy.com` | bestbuy.com | 0 / 0 | 0 | 0 | 1 | 無目標 |
| `102_checkout_m_macys.com` | macys.com | 3 / 11 | 8 | 0 | 0 | 未通過 |
| `103_checkout_peapod.com` | peapod.com | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `104_checkout_m_kohls.com` | kohls.com | 10 / 10 | 0 | 0 | 0 | ✓ |
| `105_checkout_m_lowes.com` | lowes.com | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `106_checkout_m_amazon.com` | amazon.com | 7 / 7 | 0 | 0 | 0 | ✓ |
| `107_checkout_m_apple.com` | apple.com | 0 / 9 | 9 | 0 | 0 | 未通過 |
| `108_checkout_m_gap.com` | gap.com | 34 / 37 | 3 | 0 | 0 | 未通過 |
| `109_checkout_m_nordstroms.com` | nordstroms.com | 0 / 0 | 0 | 0 | 16 | 無目標 |
| `110_checkout_harryanddavid.com` | harryanddavid.com | 10 / 11 | 1 | 0 | 1 | 未通過 |
| `111_checkout_virgin_america.com` | america.com | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `112_checkout_m_llbean.com` | llbean.com | 10 / 12 | 2 | 0 | 1 | 未通過 |
| `113_guest_checkout_peapod.com` | peapod.com | 10 / 10 | 0 | 0 | 0 | ✓ |
| `114_cc_checkout_wayfair.com` | wayfair.com | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `115_checkout_walgreens.com` | walgreens.com | 6 / 7 | 1 | 0 | 2 | 未通過 |
| `116_cc_checkout_walgreens.com` | walgreens.com | 2 / 5 | 3 | 0 | 2 | 未通過 |
| `117_cc_checkout_macys.com` | macys.com | 6 / 8 | 2 | 0 | 0 | 未通過 |
| `118_checkout_cvs.com` | cvs.com | 23 / 26 | 3 | 0 | 0 | 未通過 |
| `119_bug_465571` | — | 7 / 7 | 0 | 0 | 0 | ✓ |
| `120_bug_447332` | — | 0 / 0 | 0 | 0 | 3 | 無目標 |
| `121_bug_454366` | — | 1 / 1 | 0 | 0 | 0 | ✓ |
| `122_bug_454366b` | — | 1 / 1 | 0 | 0 | 0 | ✓ |
| `123_bug_459132` | — | 4 / 4 | 0 | 0 | 0 | ✓ |
| `124_bug_460832` | — | 0 / 0 | 0 | 0 | 1 | 無目標 |
| `125_bug_462080` | — | 0 / 0 | 0 | 0 | 1 | 無目標 |
| `126_bug_463856` | — | 1 / 1 | 0 | 0 | 1 | 未通過 |
| `127_bug_463986` | — | 9 / 9 | 0 | 0 | 0 | ✓ |
| `128_bug_464002` | — | 0 / 1 | 1 | 0 | 0 | 未通過 |
| `129_bug_465053` | — | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `130_bug_465576` | — | 0 / 1 | 1 | 0 | 0 | 未通過 |
| `131_bug_465587` | — | 2 / 9 | 7 | 0 | 0 | 未通過 |
| `132_bug_469012` | — | 7 / 8 | 1 | 0 | 1 | 未通過 |
| `133_bug_469472` | — | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `134_bug_471748` | — | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `135_bug_471831` | — | 1 / 1 | 0 | 0 | 0 | ✓ |
| `136_bug_497850` | — | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `137_bug_555010` | — | 10 / 10 | 0 | 0 | 3 | 未通過 |
| `138_cc_checkout_united.com` | united.com | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `139_bug_594475` | — | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `140_checkout_nike.com` | nike.com | 7 / 7 | 0 | 0 | 0 | ✓ |
| `141_checkout_cc_keurig.com` | keurig.com | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `142_cc_checkout_netaporter.com` | netaporter.com | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `143_cc_checkout_efollet.com` | efollet.com | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `144_cc_checkout_m_jcp.com` | jcp.com | 8 / 10 | 2 | 0 | 0 | 未通過 |
| `145_hal-india.com` | hal-india.com | 3 / 3 | 0 | 0 | 0 | ✓ |
| `146_checkout_store.scholastic.com` | scholastic.com | 8 / 9 | 1 | 0 | 1 | 未通過 |
| `147_panera.custhelp.com_app_ask` | custhelp.com | 4 / 6 | 2 | 0 | 0 | 未通過 |
| `148_payment_dickblick.com` | dickblick.com | 10 / 10 | 0 | 0 | 1 | 未通過 |
| `149_checkout_qvc.com_non_hidden` | qvc.com | 14 / 14 | 0 | 0 | 3 | 未通過 |
| `150_checkout_venus.com_search_field` | venus.com | 7 / 7 | 0 | 0 | 0 | ✓ |
| `151_ticketmaster.com` | ticketmaster.com | 7 / 10 | 3 | 0 | 0 | 未通過 |
| `152_garbarino_document_number_not_cc` | — | 2 / 4 | 2 | 0 | 0 | 未通過 |
| `153_fmm-en_inm.gob.mx` | inm.gob.mx | 6 / 6 | 0 | 0 | 0 | ✓ |
| `154_fmm-es_inm.gob.mx` | inm.gob.mx | 5 / 5 | 0 | 0 | 0 | ✓ |
| `155_fmm-ja_inm.gob.mx` | inm.gob.mx | 6 / 6 | 0 | 0 | 1 | 未通過 |
| `156_buyAlbum_bandcamp.com_price` | bandcamp.com | 2 / 2 | 0 | 0 | 0 | ✓ |
| `157_bug_971402_opentable_checkout` | — | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `158_i18n_ml` | — | 7 / 7 | 0 | 0 | 0 | ✓ |
| `159_bug_966406_transavia.com` | transavia.com | 0 / 0 | 0 | 0 | 2 | 無目標 |
| `160_credit_card_ignore_birthday_fields` | — | 1 / 1 | 0 | 0 | 0 | ✓ |
| `161_i18n_tr` | — | 9 / 9 | 0 | 0 | 0 | ✓ |
| `162_i18n_tr2` | — | 8 / 8 | 0 | 0 | 0 | ✓ |
| `163_giftcard_hotels.com` | hotels.com | 4 / 6 | 2 | 0 | 0 | 未通過 |
| `164_i18n_es_two_last_names_1` | — | 9 / 9 | 0 | 0 | 2 | 未通過 |
| `165_i18n_es_two_last_names_2` | — | 9 / 9 | 0 | 0 | 2 | 未通過 |
| `166_i18n_en_honorific_prefix` | — | 10 / 10 | 0 | 0 | 0 | ✓ |
| `167_helity.es` | helity.es | 3 / 3 | 0 | 0 | 0 | ✓ |
| `168_i18n_hi` | — | 7 / 7 | 0 | 0 | 0 | ✓ |
| `169_dominos_de` | — | 1 / 1 | 0 | 0 | 2 | 未通過 |
| `170_i18n_ru_structured_address_1` | — | 8 / 8 | 0 | 0 | 1 | 未通過 |
| `171_i18n_ru_structured_address_2` | — | 8 / 8 | 0 | 0 | 0 | ✓ |
| `172_i18n_pt_structured_address_1` | — | 8 / 8 | 0 | 0 | 2 | 未通過 |
| `173_i18n_pt_structured_address_2` | — | 8 / 8 | 0 | 0 | 1 | 未通過 |
| `174_i18n_id` | — | 9 / 9 | 0 | 0 | 0 | ✓ |
| `175_id_address_alfacart.com` | alfacart.com | 3 / 5 | 2 | 0 | 2 | 未通過 |
| `176_id_payment_shopee.co.id` | shopee.co.id | 0 / 0 | 0 | 0 | 2 | 無目標 |
| `177_reichelt` | — | 0 / 0 | 0 | 0 | 10 | 無目標 |
| `178_zip_file_extension` | — | 4 / 5 | 1 | 0 | 3 | 未通過 |
| `179_twtcgirls` | — | 2 / 3 | 0 | 1 | 0 | 未通過 |
| `180_namesurname` | — | 4 / 4 | 0 | 0 | 0 | ✓ |
| `181_cc_forms` | — | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `182_cc_forms_with_autocomplete` | — | 0 / 0 | 0 | 0 | 0 | 無目標 |
| `184_otp` | — | 1 / 1 | 0 | 0 | 0 | ✓ |
