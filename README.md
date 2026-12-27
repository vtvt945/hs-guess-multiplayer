# 爐石戰記猜卡遊戲多人版（Cloudflare Workers 版）

非官方粉絲作品，與 Blizzard 無關。開房拿 6 碼房號，朋友輸入房號＋暱稱加入；
同一題同時作答，不限時、越快分越高。每房上限 20 人。

## 架構

- **Cloudflare Workers**：`/api/*` 路由、抓卡表出題（HearthstoneJSON 繁中 collectible，Cache API 快取 6 小時）。
- **Durable Objects（一房一個）**：房間即時狀態存這裡。選 DO 不選 KV 的原因：KV 是最終一致、寫入傳播要時間，多人同時作答會互相覆蓋；DO 是單一寫入者強一致，還有 **Alarm** 可以在沒人輪詢時自動公布／進下一題。
- **Workers Assets**：`public/` 靜態前端（圖片左、答題右、canvas 像素遮罩）。
- 題庫：`data/questions.json`（冷知識、台灣實況圈梗、歷年環境），可直接編輯。

功能：14 題型、20 人上限、每題 2 秒同步準備、離線 30 秒自動公布、
公布 10 秒自動下一題、計分 100＋速度最高 50＋連對最高 30、答案公布前不送到前端。

## 部署（GitHub → Cloudflare 自動部署，推薦）

1. 把這個專案上傳到你的 GitHub repo（根目錄要有 `wrangler.toml`、`package.json`、`src/`、`public/`、`data/`）。
2. 到 [Cloudflare Dashboard](https://dash.cloudflare.com) 註冊／登入（免費，不用綁卡）。
3. 左側 **Workers & Pages** → **Create** → **Import a repository**（或 Connect to Git），授權 GitHub 後選你的 repo。
4. 設定保持預設即可：Build command 留空或 `npm install`，Deploy command 用 `npx wrangler deploy`。專案名稱會讀 `wrangler.toml` 的 `name`。
5. 按 **Save and Deploy**，等一兩分鐘，拿到 `https://hs-guess-multiplayer.<你的子網域>.workers.dev` 網址。
6. 之後只要 push 到 GitHub，Cloudflare 會自動重新部署，網址不變。

不需要任何環境變數或 API key。Durable Objects 的 migration 已寫在 `wrangler.toml`，第一次部署會自動建立。

## 本機開發

```bash
npm install
npm run dev        # wrangler dev，http://localhost:8787
npm test           # 另開終端機跑煙霧測試（開房→加入→答題→公布）
npm run deploy     # 手動部署（需先 wrangler login）
```

## 免費額度注意事項

- Workers 免費方案：每天 10 萬次請求。遊戲是輪詢同步，一房 20 人打一局約幾千次請求，
  免費額度約可支撐一天十幾局滿房；超過當天額度會暫時無法連線，隔天重置（UTC 午夜）。
- Durable Objects 免費方案可用（SQLite-backed，本專案就是這種），有請求數與儲存額度，
  朋友同樂規模綽綽有餘；房間狀態有持久化，部署更新不會清掉進行中的房間。
- 沒有休眠問題：Workers 按請求執行，朋友點開連結即開即玩，不像 Render 免費版要等喚醒。
- 卡圖即時載入自 HearthstoneJSON，卡表抓取失敗時用內建備援卡（20 張經典卡）仍可玩。

## 檔案

- `src/index.js` — Worker 路由 + Room Durable Object（房間、計分、Alarm 自動推進）
- `src/game.js` — 14 題型出題邏輯、卡表抓取與快取
- `public/` — 前端（index.html / app.js / style.css）
- `data/questions.json` — 固定題庫
- `wrangler.toml` — Workers / Assets / Durable Objects 設定
- `scripts/smoke-test.js` — 煙霧測試
