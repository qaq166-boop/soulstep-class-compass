# LINE 官方帳號通知設定（Soulstep）

家長在網站上請假、預約補課、預約練習、取消補課或取消練習時，工作室的官方
LINE 帳號會在與家長的 1:1 對話中傳一則確認通知。通知一定不會影響家長的
操作：發送失敗時只會記錄，不會讓請假或預約失敗。

## 一、要先做的三件事（缺一不可）

### 1. 套用資料庫更新 0024

`drizzle/migrations/0024_parent_line_user_id.sql` 只有寫檔案、還沒套用到資料庫。
請用 Lovable 套用它。它會：

- 在 `students` 加 `line_user_id` 欄位（綁定好的家長 LINE 使用者 ID）
- 新增 `parent_line_link_codes` 表（綁定用的短代碼）

在套用之前，通知會自動跳過（查不到欄位），家長首頁的綁定卡片會顯示
「目前無法顯示綁定代碼」，其他功能不受影響。

### 2. 設定環境變數

在 Lovable 專案 → Settings → Environment variables（或 Secrets）設定：

| 變數                  | 值                      | 去哪找                                           |
| --------------------- | ----------------------- | ------------------------------------------------ |
| `LINE_CHANNEL_ID`     | Channel ID（10 位數字） | OA Manager → 設定 → Messaging API → Channel 資訊 |
| `LINE_CHANNEL_SECRET` | Channel Secret          | 同上                                             |

這兩個是發通知和驗證 webhook 用的。不要把值寫進程式碼或貼在聊天室。
沒有設定時，通知會跳過、webhook 驗證會放行（只認有效的綁定代碼）。

不用另外申請長效 token：伺服器每次需要時，會用上面這組 ID + Secret
向 LINE 換一張 30 天效期的 token（`POST api.line.me/oauth2/v2.1/token`），
用完就快取起來、快到期前再換。因為 Developers Console 的 Provider
在目前的登入帳號下看不到，所以不走 Console 領長效 token 的流程。

### 3. 設定 Webhook URL

OA Manager → 設定 → Messaging API → Webhook 網址，填：

```
https://<正式網址>/api/line/webhook
```

`<正式網址>` 是 Soulstep 正式上線後的網域（例如 soulstep-class-compass.lovable.app），
不是 Lovable 預覽網址。填好後把 Webhook 開啟（Use webhook）。目前這個欄位是空的，
所以在填好之前，家長傳代碼不會被收到、綁定不會發生。

## 二、家長怎麼綁定（不用輸入 LINE ID）

LINE 使用者 ID 在 LINE App 裡是看不到的，所以不請家長輸入：

1. 家長登入後，首頁上方有一張「LINE 通知綁定」卡片，上面有一組六碼代碼
   （大寫字母與數字，不含容易看錯的 0/O/1/I）。
2. 家長打開與官方 LINE 帳號的對話，把代碼傳過去。
3. 系統收到後，把寄件人的 LINE 使用者 ID 寫到該家長所有學生的資料上，
   卡片變成「已綁定 LINE」。之後的通知就會傳到家長的 LINE。
4. 代碼只能用一次、30 天後過期；過期或遺失時，家長按「換一組代碼」即可。
   想換綁另一個 LINE 帳號時，按「換綁其他 LINE 帳號」，再傳新代碼。

家長必須先加官方帳號為好友、且在對話中傳過訊息（目前家長們都已加好友
並傳過訊息，符合這個條件）。只有 1:1 對話的訊息會被接受，群組訊息不會
觸發綁定。

## 三、會收到通知的五個動作

| 家長動作             | 通知內容                         |
| -------------------- | -------------------------------- |
| 請假                 | 已收到請假申請，請假不扣堂       |
| 預約補課             | 已預約補課（待老師確認）         |
| 預約練習（單次）     | 已預約練習，練習不扣堂、不限次數 |
| 預約練習（固定每週） | 已預約固定每週練習               |
| 取消補課             | 補課已取消                       |
| 取消練習             | 練習已取消                       |

程式位置：

- 發送與訊息文字：`src/lib/line-notify.server.ts`
- 通知資料查詢：`src/lib/line-notify-targets.server.ts`
- 綁定代碼產生：`src/lib/line-link-code.ts`、查詢與建立：`src/lib/line-link.server.ts`、家長端 server function：`src/lib/line-link.functions.ts`
- Webhook 接收與綁定：`src/lib/line-webhook.server.ts`、路由：`src/routes/api/line/webhook.ts`
- 家長首頁卡片：`src/components/line-link-card.tsx`

## 四、還沒決定的事（open items）

- **環境變數還沒設定**：`LINE_CHANNEL_ID`、`LINE_CHANNEL_SECRET`（見上表）。
- **資料庫更新還沒套用**：0024 號 migration 需由 Lovable 套用（見第一節）。
- **Webhook URL 還沒填**：需等正式網址確定後填入 OA Manager。
- **綁定方式**：已定為「家長傳代碼」流程（本文件第二節），不再用手動輸入
  LINE ID。未來的替代方案（若代碼流程不好用）：在網站內接 LINE Login，
  讓家長用 LINE 帳號登入時直接取得 user ID；或由 webhook 在家長第一次
  傳任意訊息時自動記錄 user ID——後者需要家長先傳訊息才能對應帳號，
  目前不採用。
- **測試**：單元測試覆蓋 token 換發與快取、push 呼叫格式、五種訊息文字、
  無憑證／無綁定時跳過、通知失敗不影響操作、webhook 簽名驗證與代碼綁定
  （見 `src/test/line-*.test.ts`）。正式上線前，建議用真實家長帳號走一次：
  傳代碼綁定 → 請假 → 收到通知。
