# 智慧刀具管理系統

正式版刀具庫存系統，使用 Supabase、LINE LIFF、LINE Messaging API 與 Vercel。

> 請勿直接雙擊 `tool-inventory-system.html`。正式功能需要 `/api/config` 與其他 Vercel Functions，必須使用 Vercel 網址或 `npm run dev` 開啟。

主要功能：

- 刀桿、刀片、鑽頭主檔管理
- 工單領料、退庫、報廢
- LINE 操作人員自動辨識
- QR Code 開啟指定刀具作業頁
- 刀片與鑽頭低庫存 LINE 通知
- 每日 20:00 台北時間庫存日報
- LINE Bot 中文指令查詢與異動庫存
- 手機版操作介面

## 1. 建立 Supabase

1. 到 [Supabase](https://supabase.com/) 建立新專案。
2. 在 Project Settings > API 記下：
   - Project URL
   - `anon public` key
   - `service_role` key
3. 開啟 SQL Editor。
4. 貼上並執行 [supabase/schema.sql](supabase/schema.sql) 全部內容。

Schema 會建立：

- `tools`：刀具主檔
- `issues`：領料、退庫、報廢紀錄
- `users`：LINE 員工資料
- `notifications`：低庫存與日報通知紀錄
- `record_inventory_action()`：原子化庫存異動函式

前端的 Supabase anon key 只有讀取 `tools` 與 `issues` 的權限。新增、修改、刪除與庫存異動均由後端驗證 LINE 身分後，使用 Service Role 執行。

## 2. 設定 LINE Developers

### Messaging API

1. 到 [LINE Developers Console](https://developers.line.biz/console/) 建立 Provider。
2. 建立 Messaging API channel。
3. 在 Messaging API 頁面取得：
   - Channel secret
   - Channel access token
4. 關閉 LINE Official Account Manager 的自動回應訊息，避免與 Webhook 回覆重複。
5. 開啟 `Use webhook`。

部署後，Webhook URL 填：

```text
https://你的-vercel-網域/api/line/webhook
```

按 Verify 確認回傳成功。

### LIFF

1. 在同一個 Provider 建立 LINE Login channel。
2. 到 LIFF 頁面新增 LIFF app。
3. Size 建議選 `Full`。
4. Scope 勾選 `profile` 與 `openid`。
5. Endpoint URL 填：

```text
https://你的-vercel-網域/
```

6. 將 LIFF ID 設定到 Vercel 的 `LIFF_ID`。

本系統每次開啟頁面都會執行：

```js
await liff.init({ liffId: config.liffId });
```

第一次登入會自動建立 `users` 資料。`LINE_MANAGER_USER_ID` 對應的使用者第一次登入時會成為管理員，其他使用者預設為員工。

## 3. 環境變數

複製 `.env.example` 的欄位到 Vercel Project Settings > Environment Variables：

```env
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
LINE_CHANNEL_ACCESS_TOKEN=
LINE_CHANNEL_SECRET=
LINE_MANAGER_USER_ID=
LIFF_ID=
APP_BASE_URL=https://你的-vercel-網域
CRON_SECRET=
```

注意：

- `SUPABASE_ANON_KEY` 可提供給前端。
- `SUPABASE_SERVICE_ROLE_KEY` 與 `LINE_CHANNEL_SECRET` 只能放在 Vercel 後端環境變數。
- 不要把 `.env` 提交到 Git。
- `LINE_MANAGER_USER_ID` 必須是以 `U` 開頭的 LINE userId，不是顯示名稱。
- `CRON_SECRET` 建議使用長隨機字串。

## 4. 部署到 Vercel

安裝依賴並在本機測試：

```bash
npm install
npm run dev
```

部署方式：

1. 將專案推送到 GitHub、GitLab 或 Bitbucket。
2. 在 Vercel 匯入該 Repository。
3. Framework Preset 選 `Other`。
4. 不需要 Build Command。
5. 設定上一節的環境變數。
6. 部署完成後，把正式網址填回 LINE Webhook URL 與 LIFF Endpoint URL。

`vercel.json` 的排程使用 UTC：

```text
0 12 * * *
```

UTC 12:00 等於台北時間每日 20:00。

## 5. LINE Bot 指令測試

先將 LINE Official Account 加為好友，再傳送：

```text
查庫存 CNMG120408
庫存 CNMG120408
領料 CNMG120408 10 工單A123
退庫 CNMG120408 2 工單A123
報廢 CNMG120408 1 崩刀
```

領料與退庫格式：

```text
領料 品號 數量 工單
退庫 品號 數量 工單
```

報廢格式：

```text
報廢 品號 數量 原因
```

Webhook 會驗證 `x-line-signature`，驗證失敗不會處理訊息。

## 6. QR Code 測試

系統產生的內容格式：

```text
https://liff.line.me/{LIFF_ID}?toolId={TOOLS_UUID}
```

使用手機掃描後會：

1. 開啟 LINE LIFF。
2. 執行 `liff.init()`。
3. 取得 LINE userId、displayName、pictureUrl。
4. 直接開啟指定刀具的領料、退庫、報廢表單。

## 7. 通知規則

- 刀片或鑽頭庫存小於等於安全庫存時，建立 `notifications` 紀錄。
- 同一品號、同一管理者、同一天只會發送一次低庫存通知。
- 每日報表同一天只會發送一次。
- 通知發送失敗會保留 `failed` 狀態與錯誤訊息，方便追查。

## 8. 權限

- 管理員：新增、修改、刪除刀具，以及所有領退料作業。
- 員工：查詢庫存、領料、退庫、報廢、列印 QR Code。
- 有歷史 `issues` 紀錄的刀具不能刪除，避免破壞稽核資料。

若要手動指定其他管理員，可在 Supabase Table Editor 將該筆 `users.role` 改為 `admin`。
