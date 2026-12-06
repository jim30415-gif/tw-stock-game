# 少年股神

虛擬台灣歷史股票交易模擬網頁遊戲（繁體中文），支援手機與桌面瀏覽器即開即玩。

👉 **線上遊玩**：https://tw-stock-game.vercel.app/（GitHub Pages 舊網址會自動導向此處）

## 遊戲特色

- **15 檔多元市場標的**：12 檔台灣產業代表股（航運、醫療生科、塑化、半導體、電子遊戲、電腦 3C、綠能環保、鋼鐵業、食品公司、銀行保險、建材營造、數位雲端），加上 **寶島權值 ETF（0058）**、**國際黃金現貨（AU99）**、**美國 20 年公債（US20）**。
- **獨立房地產 NPC（富邸地產）**：
  - 支援 **成屋**（每月收租與持有稅費）與 **預售屋**（20% 自備款 5 倍槓桿、可換約轉售或到期完工交屋結算；若交屋／轉售時房價下跌超過自備款，超額虧損將全額追繳扣除現金或轉入銀行負債）。
  - 房市具備真實雙向多空波動（受央行升息、限貸打炒房、景氣修正等政策與週期影響）；同標的持倉自動彙總成單張卡片，支援自選購買戶數或一鍵滿倉。
- **隨機歷史大盤走勢與 ±10% 漲跌停鎖單**：每 20 個交易日為一月、三個月為一季，跨季跨年無縫銜接真實歷史台股節奏；每日 ±10% 漲跌停並依買賣力道動態鎖死或大單敲開。
- **財經早報 & 小道消息**：開盤前閱讀當日財經早報與每月／每季小道消息（80% 準確、20% 雜訊），判斷真偽與盤勢方向。
- **多元交易機制與隨機政策**：
  - 現股買賣、**當沖做多 / 當沖放空**（當沖證交稅減半，收盤統一原子結算平倉）、**條件單**（目標價自動買賣）
  - **NPC 銀行融資借貸**（常態 5 倍淨資產上限、季利率 3%；隨機出現 10 倍寬鬆／降息或 2 倍緊縮／升息事件，利率同步反映至股債房市；借款買進標的跌 ≥15% 觸發強制平倉）
  - **NPC 券商整張借券放空**（依標的流動性與政策調整可借池）與買回還券
  - **打工系統**（擔任警察，月薪 7 萬元補充資金，工作當日跳過無法交易）
- **雙模式體驗**：起始頁可切換「一般模式」與「🥬 韭留美模式」（借錢、借券不設上限），各自獨立自動存檔。
- **預設折線圖總覽 & 獨立標的頁**：預設以 15 檔即時折線圖呈現並可切換分類與列表；點擊標的進入獨立交易頁面，支援即時調整時間倍率、深淺色主題切換與手機右滑返回。
- **跨裝置 Google 雲端存檔 & 好友榜單**：中離自動保留盤中進度，主畫面「開市」可無縫續玩，旁附返回重製鍵；支援 **Google 一鍵登入（OAuth）＋ Google 雲端硬碟專屬隱藏空間（`appDataFolder`）**，跨手機與電腦同步一般模式、韭留美模式與好友績效排行。

## 啟用 Google 帳號跨裝置雲端存檔（只需設定一次）

本專案採用純前端無伺服器架構（Google Identity Services + Google Drive API v3 `appDataFolder`），玩家存檔直接備份於各自的 Google 雲端硬碟專屬隱藏區，無法存取玩家其他檔案：

1. 前往 [Google Cloud Console](https://console.cloud.google.com/) 建立或選擇專案。
2. 至 **APIs & Services → Library** 搜尋並啟用 **Google Drive API**。
3. 至 **Google Auth Platform（OAuth 同意畫面）** 完成基本設定（User Type 選 External，於 Scopes 加入 `.../auth/drive.appdata`、`openid`、`email`、`profile`；測試階段可加入自己與好友的 Gmail，或直接點「發佈應用程式」供所有玩家使用）。
4. 至 **Credentials → Create Credentials → OAuth client ID**（類型選 **Web application**），於 **Authorized JavaScript origins** 填入正式網站來源（例如 `https://tw-stock-game.vercel.app`；本地測試可另加 `http://localhost:4173`）。
5. 複製取得的 **Client ID**（`xxxx.apps.googleusercontent.com`），到 Vercel 專案 **Settings → Environment Variables** 新增：
   - Key: `GOOGLE_CLIENT_ID`
   - Value: 貼上你的 Client ID
   並點擊 **Redeploy**，全體玩家即自動啟用「使用 Google 帳號登入並雲端同步」（亦可在網頁右上角選單內直接貼上 Client ID 即時測試）。

## 部署至 Vercel

專案已內建 `vercel.json`（自動執行 `npm run build` 並僅發佈 `dist/` 靜態產物，內含 CSP 與安全標頭）：

1. 前往 https://vercel.com/new 並以 GitHub 帳號登入。
2. 選擇 `jim30415-gif/tw-stock-game`，點擊 **Import**。
3. （選填）於 Environment Variables 加入 `GOOGLE_CLIENT_ID` 以啟用跨裝置雲端存檔，點擊 **Deploy** 即可完成上線。

## 本地開發與建置（需要 Node.js ≥ 20）

```bash
npm install
npm run build   # 編譯 Tailwind CSS v4，輸出正式版 dist/index.html（以及 GitHub Pages 導向頁根目錄 index.html）
npm run preview # 啟動本地靜態預覽伺服器（http://localhost:4173，提供 dist/）
npm test        # 執行交易引擎與 Google 雲端同步自動化測試
```

> 備註：完整遊戲頁面建置於 `dist/index.html`（由 Vercel 發佈）；倉庫根目錄的 `index.html` 僅作為 GitHub Pages 舊網址自動導向正式網站之轉址頁。
