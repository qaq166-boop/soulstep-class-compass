# 家長手機＋密碼登入改版計畫

## 目標與本次範圍

本次只讀取程式、查詢資料庫與查閱官方文件，不修改程式、資料庫、Auth 設定，不寄送 SMS、不建立測試帳號、不發布。以下是後續實作計畫，不代表功能已完成或通過實測。

目標流程：老師建立學生與家長手機 → 家長用已登記台灣手機設定密碼 → 首次 SMS OTP 驗證 → 手機＋密碼登入 → 持續登入。多位孩子沿用同一個家長帳號，不讓家長自行新增學生或指定綁定對象。

## 一、檢查結果

### 現有程式

| 檔案 | 已確認現況 | 計畫調整 |
| --- | --- | --- |
| `src/routes/auth.tsx` | 第 59 行呼叫 `signInWithOtp({ phone })`；第 79 行以 `verifyOtp(... type: "sms")` 登入，沒有密碼欄位 | 改為「登入／首次註冊」；日常登入只呼叫手機＋密碼登入；OTP 只出現在首次驗證及受控的例外流程 |
| `src/routes/admin-login.tsx` | 老師使用 email＋password，註冊後處理確認信 | 保留；若全專案啟用 CAPTCHA，老師註冊與登入也必須傳入 CAPTCHA token |
| `src/lib/admin.functions.ts` | `addParentLink` 在伺服器正規化手機、查管理員角色後新增；`removeParentLink` 管理員解除 | 增加受控的家長啟用、換號、停用／復原管理；不允許只憑手機重新接管已綁帳號 |
| `src/routes/_authenticated/admin/students/$studentId.tsx` | 綁定欄位已有手機及關係；以 `parent_user_id` 是否存在顯示「家長已登入過」 | 改成「已登記／待驗證／已啟用／已停用」等實際狀態；提供老師處理換號與復原的入口 |
| `src/lib/format.ts` | 已接受 `09…`、`8869…`、`+8869…`，資料庫存無 `+` 的 886 格式 | 保留既有儲存格式；Auth 呼叫使用 `+886…`，各入口共用正規化 |
| `src/integrations/supabase/client.ts` | `persistSession: true`、`autoRefreshToken: true` | 已有持續登入基礎，不須每次重發 OTP；屬平台產生檔，不直接修改 |
| `src/integrations/supabase/previewAuthStorage.ts` | 一般頁面保存於 localStorage，編輯器預覽使用登入保存橋接；儲存受阻時可能僅留記憶體 | 保留產生檔；若提供「不記住我」，以自有儲存包裝處理並驗證預覽相容性 |
| `src/routes/__root.tsx`、`src/hooks/use-sign-out.ts` | 有 Auth 狀態監聽、登出前清除查詢快取 | 保留並補測；復原／換號過程不讓舊快取露出孩子資料 |
| `src/routes/_authenticated/route.tsx` | 以 `getUser()` 擋未登入者 | 增加家長帳號啟用狀態的畫面導引；真正資料保護仍在 RLS／伺服器 |
| `src/lib/parent.functions.ts`、`src/lib/queries.ts` | 家長操作走受驗證伺服器函式與資料庫 RPC；資料直接讀取依賴 RLS | 維持流程，讓新的授權狀態同時涵蓋直接讀取、RPC 與操作 |
| `src/routes/setup.tsx` | 目前描述每次簡訊登入與設定步驟 | 更新首次驗證、密碼登入、復原／換號及簡訊設定說明 |
| `src/test/format.test.ts` | 已有手機正規化測試 | 延伸；新增登入狀態機與權限測試 |

### 現有資料與政策

唯讀查詢確認：9 張 public 資料表均啟用 RLS；目前學生、家長連結、profiles、手機 Auth 帳號數均為 0。本次未測試真實登入、寄送或跨家庭攻擊。

- `parent_student_links` 已有 `(student_id, parent_phone)` 唯一索引，以及手機、使用者／學生索引。同一支手機可登記多位孩子，適合保留。
- `handle_auth_user_sync()` 在 Auth 新增及 `phone / phone_confirmed_at` 更新時執行：只在手機已驗證時同步 `profiles.phone`，並依手機更新全部相符的家長連結。
- `resolve_link_parent()` 在老師新增或更改連結手機時，卻從 `profiles.phone` 尋找帳號，而不是直接確認 Auth 已驗證手機。
- `profiles` 的 `Update own profile` 只限制 `id = auth.uid()`；實際權限查詢確認 authenticated 可 UPDATE `phone`。

**需要優先修正的信任來源風險：**家長可以自行修改 `profiles.phone`，而後續老師建立相符手機連結時，`resolve_link_parent()` 會信任該值。這是可被利用的授權路徑，雖然目前沒有資料，仍不能帶著它上線。不能只改登入畫面。

學生、堂數紀錄、預約與出席的讀取政策以 `parent_user_id = auth.uid()` 判定；家長不能直接新增／修改這些紀錄。`request_makeup_booking`、`cancel_my_booking` 也查同一個綁定條件，必須同步套用新授權規則。現有管理員角色檢查及扣堂規則不在本次改版範圍，不更動。

## 二、原生 API 可行性與限制

**Supabase Auth 原生支援所需三個 API。** 官方文件明確列出手機＋密碼註冊、SMS 確認及手機＋密碼登入；本專案安裝的 SDK 實作也包含 phone 分支。[1](https://supabase.com/docs/guides/auth/passwords)

```text
首次：signUp({ phone: "+886…", password, options: { channel: "sms", captchaToken } })
確認：verifyOtp({ phone: "+886…", token, type: "sms" })
日常：signInWithPassword({ phone: "+886…", password, options: { captchaToken } })
重寄首次驗證：resend({ phone: "+886…", type: "sms", options: { captchaToken } })
```

- 不改成虛構 email，不自建密碼雜湊／OTP，不把密碼存進 profiles 或其他 public 表。
- 手機驗證必須開啟，不能啟用 Auto-confirm SMS。未確認前不進家長首頁。
- OTP 成功後會取得 session；建議再以已設定密碼登入後取得完整家長存取權，避免把「持有 SMS 驗證 session」當成長期授權。
- 成功的密碼登入本身不需要寄 SMS；「只驗證一次」指正常使用，不包含重寄、換號、帳號復原等例外。
- Lovable Cloud 文件主要介紹手機 OTP，沒有完整承諾 phone/password、Auth Hooks 的設定入口；SDK 支援不等於此專案所有設定已就緒。本次讀取公開 Auth settings 未成功，無法確認現行 phone 開關、SMS 供應商、CAPTCHA、OTP 時效與限額。[Lovable 手機文件](https://docs.lovable.dev/features/phone-auth)

## 三、實作順序

### 1. 先驗證 Auth 安全能力，作為開工／上線門檻

核准實作後先用明確標記的測試帳號驗證：phone/password 註冊、確認、登入、首次 OTP 重寄；檢查手機驗證、密碼規則、SMS 限額及 CAPTCHA 設定。

嚴格登記限制不能靠前端「先查手機是否存在」或只包一層伺服器函式，因為匿名者仍能直接呼叫 Auth `/signup`、`/otp`、`/resend`。

- 首選 `Before User Created` Hook，在 Auth 建立前拒絕未登記手機；只檢查 phone 帳號，不破壞老師 email 帳號流程。Supabase 文件支援此 Hook，但本次未確認 Lovable Cloud 可設定，不能直接承諾可用。[2](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook)
- 若無 Hook 入口，評估透過遷移加入 Auth 使用者建立時的資料庫驗證，拒絕未登記 phone；以直呼 Auth 的測試確認拒絕時不建立帳號、不寄 SMS，失敗訊息可用。既有 AFTER INSERT 同步觸發器不能當成這個限制已存在。
- 初始建帳限制不等於後續 OTP 寄送限制。另查 `Send SMS` Hook 是否能拒絕不允許的 OTP／復原／換號請求。若不可設定，不假裝前端能關掉既有 Auth OTP API。[3](https://supabase.com/docs/guides/auth/auth-hooks)
- 特別驗證既有 phone/password 帳號經 SMS OTP 登入後，能否繞過目前密碼直接 `updateUser({ password })`。不能把手機 OTP session 當成 email `type=recovery` session，不能在未測試前承諾 `require_current_password` 的豁免或保護。

若原生設定無法阻止直接 API 繞過「老師批准復原」的規則，先回報具體測試結果及限制，不交付成「已杜絕手機回收接管」。也不擅自改用其他身分系統。

### 2. 修正資料授權與綁定

- 移除家長對 `profiles.phone` 的更新權限，僅允許修改必要的顯示名稱；手機由已驗證 Auth 狀態同步。RLS 只限制列不足以限制欄位，需同時處理 UPDATE grants／欄位限制。
- 重寫 `resolve_link_parent()`：只信任 Auth 的 canonical phone 與 `phone_confirmed_at`，不信任 public profile 或可自行編輯的 metadata。
- 重寫 `handle_auth_user_sync()`：首次驗證可綁老師已登記的相符連結；後續不因手機更改而自動取得另一家庭孩子，也不覆寫已被其他帳號認領的連結。
- 增加獨立 `parent_account_access` 表：使用者 UUID、授權狀態（待啟用／啟用／停用／待復原）、老師核准／異動時間與操作者。此為安全授權狀態，不是可自行修改的 profile 屬性；家長只讀本人狀態、不能寫，管理員可透過受驗證流程管理。
- 既有連結仍以 `parent_user_id` 作穩定身分，不以手機號碼作永久帳號主鍵。先鎖定再認領，避免並行請求或重試造成覆寫。
- 帳號已啟用後，老師可把新登記的同手機孩子加入同一帳號；必須確認已驗證身分及不存在其他認領者。
- 若資料在實作前增加，先查現有值／重複／不一致，再制定補正，不擅自清空、重新分配或更動帳號 UUID。

### 3. 統一 RLS 與 RPC 授權

建立共用、最小權限的「有效家長授權」判定：已啟用帳號、有效且已驗證的綁定，必要時檢查 session 的密碼驗證方式（實測 JWT `amr` 後決定）。不能以 user_metadata 指定角色或啟用狀態。

| 表／函式 | 政策調整 |
| --- | --- |
| `profiles` | 保留本人／管理員讀取；一般家長不能更新 phone |
| `parent_account_access`（新增） | RLS 開啟；本人只讀自己的狀態、管理員依角色管理，匿名無存取權 |
| `parent_student_links` | 家長只讀有效本人連結；建立、解除、重綁仍限管理員；不增加匿名手機查詢政策 |
| `students` | 家長 SELECT 加入有效授權；管理員分支與寫入權限保留 |
| `class_balance_transactions`、`makeup_bookings`、`attendance_records` | 同步強化 SELECT，繼續禁止家長直接寫入 |
| `makeup_slots` | 家長須有有效授權連結才可讀取；管理員分支保留 |
| `request_makeup_booking`、`cancel_my_booking` | RPC 內也檢查有效授權，避免 RLS 改了但 SECURITY DEFINER 仍放行 |

授權函式若使用 SECURITY DEFINER，固定 search_path、限制 execute grants，避免洩漏 Auth 私人欄位與 RLS 遞迴。匿名註冊檢查只能回一般結果，不回傳學生名單、帳號存在與否、堂數或電話名冊。

### 4. 家長登入與持續登入

- `/auth` 預設手機＋密碼登入；另提供首次註冊、設定／確認密碼、SMS 驗證、重寄倒數、錯誤與成功狀態。
- 伺服器與 Auth 層重複檢查登記資格；前端檢查只改善操作，不能作安全邊界。
- 密碼預設規劃至少 12 字元，提供顯示／隱藏，接受密碼管理器；實作時同步 Auth 密碼政策，不自行套用老師現有的 72 字元上限。
- 未登記、密碼錯誤、帳號不存在使用不洩漏名冊的提示；已登入但無有效綁定顯示聯絡老師，不顯示其他孩子。
- 預設保留現在的持續登入，頁面標示私人裝置適用；不保存密碼、不承諾永久登入。
- 若提供「記住我」切換：勾選跨重開保存，不勾選僅此分頁 session；自有儲存包裝須保留預覽登入橋接且不能切換後殘留舊 token。登出清除 token、記住選項與孩子快取。

### 5. 忘記密碼、換號與回收風險

**建議第一版預設採老師協助的受控復原，不提供只憑 SMS 即重設的自助流程。**

- 純手機帳號不能使用 `resetPasswordForEmail`。原生 SMS OTP 驗證會登入既有帳號，不是隔離的「只能改密碼」復原權限；直接做 SMS → updateUser 會放大號碼回收風險。
- 老師先核對家長身分再批准一次性、有期限的復原；期間停用資料授權，完成後恢復，留下紀錄。需驗證原生 Auth 是否能支持且無直接 API 旁路；否則不推出自助復原。不要讓老師知道家長密碼。
- 已登入的密碼變更收集目前密碼，呼叫 `updateUser({ password, current_password })`；無目前密碼改走受控復原，不默默關閉保護。
- 換手機：先以目前密碼確認、老師批准新登記號碼，再 `updateUser({ phone })`、`verifyOtp({ type: "phone_change" })`；驗證前舊號保持有效。驗證成功後受控更新既有孩子連結，不自動接管新號碼原來的家庭。[4](https://supabase.com/docs/guides/auth/phone-login/update-phone-number)
- 拿不到舊手機／不知道密碼：由老師核對身分，不以新號 SMS 自動重綁。新號已有另一帳號則停止自動合併，老師個別處理。
- 換號、解除、復原後撤銷可撤銷的舊 session；已發出的 access token 未必立刻消失，因此 RLS 讀取即時授權狀態仍必要。
- 手機 OTP 只能證明當下持有手機，無法證明是原家長。首次註冊若登記久未確認，也存在回收風險；建議老師重新確認舊登記或以額外私下邀請／核對降低風險。僅「已登記號碼＋OTP」不能完全消除此風險。官方亦提醒電話回收並建議 MFA；非 SMS 第二因素可作後續選項，不默默增加首次流程。[1](https://supabase.com/docs/guides/auth/passwords)

## 四、SMS、CAPTCHA 與台灣 Twilio

### 限額與防濫用

Supabase 官方預設值包括：全專案 SMS 每小時 30 則、同號 OTP 約 60 秒間隔；具體限制與此專案設定不同時，以實際設定為準。本次未確認其 live 值，不把文件預設當作現況。[5](https://supabase.com/docs/guides/auth/rate-limits)

- CAPTCHA 選 Cloudflare Turnstile；先接好所有受影響的家長與老師流程再啟用。前端倒數不是伺服器限制，token 過期須重取，不能用測試 bypass 上線。[Lovable CAPTCHA 文件](https://docs.lovable.dev/features/captcha)
- 限制 Auth 發送、驗證與登入請求；過期／錯碼／429 顯示不同可行操作。若代送 Auth，評估 IP 計數與代理設定，避免所有家長被算成同一伺服器 IP。
- 不自行加不可靠的伺服器記憶體 rate limiter；優先 Auth 原生限制及 Twilio 防濫用。精確 SMS 限額調整入口需在實作第一步確認，Cloud 文件未列出全部設定。
- Twilio 開啟 SMS Geo Permissions（只允許需要的台灣）、SMS Pumping Protection、預算通知與寄送監控；確認防詐功能額外費用。

### Twilio 設定與成本

本次查不到可用的 Twilio connector；這不代表 Auth 裡一定未設定 Twilio。**原生 Auth SMS 優先由 More → Users → Settings → Sign in methods → Phone 設定供應商，不必為此新增一般 Twilio connector。** 私密憑證只填供應商設定或 Project Settings → Secrets，不貼聊天、不放前端。

台灣 Twilio 官方要求短信開頭標示已登記的品牌／組織名稱，需提交品牌登記；發件號碼可能被電信端改寫，台灣不支援雙向 SMS。模板建議「靈魂所在：您的驗證碼是 {{ .Code }}」，正式寄送前先完成品牌登記；不放網址、短網址或 LINE／WhatsApp 連結。簡訊 API 成功不代表家長實際收到，要用台灣手機收訊驗證。[6](https://www.twilio.com/en-us/guidelines/tw/sms)

查到的台灣 Programmable SMS 公開牌價：每個 outbound segment **US$0.0842**，按段而非登入次數計費。100 位新家長每人一次、每則一段約 **US$8.42**；1,000 位約 **US$84.20**。這只是示例，不是實際使用者數或報價；重寄、復原、換號、中文分段、租號、可能電信附加費／稅與防詐費用另計。Failed 處理費頁面列 US$0.001／則；SMS Pumping Protection 頁面列 US$0.025，實際計價範圍應確認帳號。Twilio Verify 是另一產品，不以這個價格估算。[7](https://www.twilio.com/en-us/sms/pricing/tw)

日常手機＋密碼登入與 token refresh 不走 SMS，降低的是日常簡訊量，不代表所有 Auth／Cloud 運行成本為零。

## 五、新增檔案與測試交付

預計新增 `src/lib/parent-auth.functions.ts`（註冊資格與受控啟用／復原／換號協調）、必要的 `*.server.ts` 安全輔助；`src/routes/parent-recovery.tsx`、`src/routes/_authenticated/account.tsx`；自有 session 儲存包裝（僅在實作記住我切換時需要）；與 Auth／綁定相關測試。資料庫變更以正式遷移工具套用，產生型別與 route tree 不手改。上述是規劃的新檔案，不是現有檔案。

測試至少包括：

1. 台灣各手機格式一致；海外、室內電話、格式錯誤拒絕；前後端皆驗證。
2. 已登記首次註冊 → 未驗證不可讀孩子 → OTP 成功 → 密碼登入；重寄、錯码、過期、重複送出與重複註冊。
3. 日常登入、頁面重整、token refresh 不產生 SMS；重新開啟瀏覽器、未記住我、儲存受阻、編輯器預覽與登出快取。
4. 陌生號碼直接呼叫 signup／otp／resend 不能繞過登記限制；無資料洩漏；不允許的發送不增加 Twilio 費用。
5. 家長不能修改 profiles.phone、帳號狀態、角色或連結；偽造 metadata 無效；老師後加連結不能信任假 profile 手機。
6. 同家長兩位孩子都可看；兩家庭不能交叉讀學生、堂數、預約、出席、開放時段或呼叫彼此 RPC；匿名皆無資料。
7. 直接使用 SMS-only session 登入既有密碼帳號、直接重設密碼、繞過老師復原審核等攻擊路徑；權限不因只隱藏按鈕而通過。
8. 換號未驗證、已驗證、號碼已占用、移除連結、並行認領、手機回收模擬；不自動轉移另一家庭資料。
9. 停用／待復原帳號，包括仍持舊 access token 者，資料與操作立即受新授權規則限制。
10. CAPTCHA 缺失／過期／失敗、Auth 429、SMS 限額及 Twilio 失敗；老師 email 登入與註冊不被全域 CAPTCHA 破壞。
11. 真實台灣 SMS 小量收訊驗證，先確認收件測試者、發送次數與費用；不用真實學生資料跑破壞性測試。
12. 保留預約名額競爭條件、完成才扣堂、不可覆寫異動紀錄與管理員權限回歸測試。

驗收以「SDK 功能、Auth 直呼防繞過、RLS／RPC 跨家庭隔離、台灣收訊」分開報告。純前端測試或通過型別檢查不能代表上述全部安全。未確認的 Hook／SMS 復原能力與未實測收訊必須明列，不先公開發布。
