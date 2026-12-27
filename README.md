# 爐石戰記猜卡遊戲多人版

非官方粉絲作品，與 Blizzard 無關。開房拿 6 碼房號，朋友輸入房號＋暱稱加入，同一題同時作答。

## 功能

- 14 種題型可自由勾選：猜種族、種族猜卡、猜卡包、卡包猜卡、看原畫猜卡、卡名猜原畫、效果猜卡名、卡名猜效果、看圖猜身材、費用身材猜卡、猜費用、哪張不合群、冷知識、台灣實況圈梗（39 題）
- 卡牌資料啟動時即時抓 HearthstoneJSON 繁中 collectible 卡表（約 6,500 張量級），卡圖即時載入、不打包圖片；抓不到時自動用內建備援卡表
- 遮擋畫進 canvas 像素（費用／身材／種族／卡包／卡名／效果），手機電腦縮放都不漏
- 每房上限 20 人；不限時作答，計分：答對 100＋速度最高 50（2.5 秒內滿分、25 秒歸零）＋連對加成最高 30
- 每題 2 秒同步準備（題先到、選項鎖定、時間到同時解鎖），避免裝置不同步偷跑秒數
- 全員答完自動公布；有人離線超過 30 秒未答也會自動公布；公布倒數 10 秒自動進下一題
- 答案只在伺服器，公布前 API 回應不含正解

## 架構（為什麼這樣選）

單一 Node.js 服務、**零依賴**（不用 `npm install` 任何套件）、房間狀態存記憶體、前端原生 JS 輪詢同步。

理由：免費部署最簡單——Render／Railway／Fly.io 等任何能跑 Node 的免費方案直接 `npm start` 就上線，不用資料庫、不用建置步驟、不用環境變數設定。代價：服務重啟（免費方案休眠喚醒、重新部署）時進行中的房間會清空，朋友同樂可接受；要長期營運再換 SQLite／Postgres 存房間。

## 本機執行

需要 Node.js 18 以上。

```bash
cd hs-guess-multiplayer
npm start
# 開 http://localhost:3000
```

煙霧測試（另開終端機）：

```bash
PORT=3100 node server.js &
BASE=http://localhost:3100 npm test
```

## 上傳 GitHub

1. 到 github.com 登入 → 右上角 **+** → **New repository**，取個名字（例如 `hs-guess-multiplayer`），選 Public，不要勾 README 初始化。
2. 在專案資料夾執行（把網址換成你的）：

```bash
git init
git add .
git commit -m "爐石猜卡多人版"
git branch -M main
git remote add origin https://github.com/你的帳號/hs-guess-multiplayer.git
git push -u origin main
```

之後改版：`git add . && git commit -m "說明" && git push`，部署平台會自動重新部署（若有開 auto-deploy）。

## 免費部署（Render，推薦）

1. 到 render.com 用 GitHub 帳號登入。
2. **New → Web Service** → 連結剛才的 GitHub repo。
3. 設定：Runtime `Node`、Build Command `npm install`、Start Command `npm start`、Plan `Free`。（repo 內的 `render.yaml` 已寫好這些，Render 會自動帶入。）
4. 按 **Create Web Service**，等幾分鐘，拿到 `https://你的服務.onrender.com` 網址，貼給朋友＋房號就能玩。

其他免費選擇：Railway（連 GitHub repo，自動偵測 Node）、Fly.io（需 CLI）、自己的 VPS／Mac（`npm start` 後用 Cloudflare Tunnel 對外）。

### 環境變數

| 變數 | 說明 | 預設 |
|---|---|---|
| `PORT` | 監聽埠，部署平台通常自動給 | `3000` |

不需要任何 API key 或密鑰。

## 注意事項

- **免費方案休眠**：Render 免費版閒置約 15 分鐘會休眠，下一個人打開要等約 30–60 秒喚醒；喚醒後房間清空，要重新開房。開玩前先自己打開網址喚醒。
- **負荷**：同步靠輪詢（每人約 0.6–1.5 秒一次），20 人滿房約每秒 20–30 個請求，免費方案朋友同樂沒問題；同時很多房滿房未壓測。
- **卡圖來源**：卡圖與卡表來自 HearthstoneJSON（社群資料站），非 Blizzard 官方 CDN；長期可用性不保證。公開散布請保留頁尾的非官方聲明。
- **題庫**：`data/questions.json` 是冷知識／台灣梗／歷年環境題庫，可直接編輯增刪；代表牌組為策展資料（整理自 Vicious Syndicate Data Reaper、Hearthstone Top Decks 等歷年環境報告），不是官方數據。
- **身分**：玩家 token 與 resumeToken 存在瀏覽器 localStorage；同暱稱重入需原裝置的 resumeToken，光知道暱稱不能冒充。房號只給要玩的人。
- 題庫與卡表為快照／即時抓取，新資料片推出後卡表會自動更新（HearthstoneJSON 更新後），固定題需手動補。

## 專案結構

```
server.js            後端：出題、房間、計分、同步（零依賴 Node http）
public/index.html    前端入口
public/app.js        前端：大廳／答題／公布／結算、canvas 像素遮罩、輪詢
public/style.css     樣式（圖片左、答題右，手機直向堆疊）
data/questions.json  冷知識／台灣梗 39 題／歷年環境題庫
scripts/smoke-test.js 本機煙霧測試
render.yaml          Render 免費部署設定
```
