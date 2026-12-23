# Soulstep Class Compass

請建立一個可實際運作的全端網站，名稱「靈魂所在｜家長補課管理系統」，使用繁體中文（台灣用語）、手機優先的響應式介面。這是街舞教室家長使用的外部網站，必須有獨立持久化資料庫，不使用 Google Sheets。

核心需求：
1. 家長端：家長以手機號碼 OTP 驗證登入；登入後只可看到已綁定自己帳號的孩子。可查看每位孩子剩餘堂數、已使用堂數與課堂紀錄；可查看開放補課時段並提交補課申請；可查看申請狀態（待審核／已核准／未核准／已完成／已取消）。一個家長帳號可綁定多位孩子。
2. 老師管理後台：獨立管理員登入與權限；儀表板顯示學生數、待審核申請、近期補課。可新增／編輯／停用學生資料、綁定家長手機、設定堂數與調整紀錄；可建立與管理補課時段（日期、開始時間、結束時間、名額、地點、備註）；可審核／拒絕／取消預約；可登記到課、未到、完成補課。
3. 堂數規則：所有堂數異動必須寫入不可任意覆寫的異動紀錄（增加、一般課程扣堂、補課完成、人工調整、撤銷／退回）；申請送出或核准時不要重複扣堂，依老師確認補課完成的事件扣除相應堂數；取消或未到的堂數處理要保留可由管理員設定的規則，預設不自動扣堂，並留下紀錄。不可讓家長自行修改堂數。
4. 資料表至少包含 profiles/users、students、parent_student_links、class_balance_transactions、makeup_slots、makeup_bookings、attendance_records；使用關聯與時間戳記。
5. 安全性：資料庫啟用 Row Level Security；家長只能讀取已綁定孩子的資料與自己的預約，不能讀取其他家庭資料；家長不可呼叫管理員功能或直接改堂數；所有管理員寫入操作需在伺服器端驗證管理員角色。不要將服務金鑰放前端。
6. 初始展示：建立精緻、清楚、溫暖專業的教室風格，不要過度童趣。家長首頁突出「剩餘堂數」和「預約補課」；後台以表格與狀態標籤清楚管理。使用示範資料時明確標示為示範，不能混淆真實學生資料。
7. 提供基本表單驗證、空狀態、載入狀態、錯誤提示、成功提示、手機版操作體驗。預約時需防止同一時段超額，使用安全的伺服器端檢查避免競爭條件。
8. 建立清楚的初次設定說明：手機 OTP 供應商／簡訊服務如需金鑰或驗證設定，標示需要在部署設定中完成，不可假裝已完成。建立第一位管理員的安全設定步驟。尚未有真實資料前不要假設學生名單或堂數。

請先建立完整可預覽的第一版介面、資料庫結構、登入與權限基礎及核心流程。不要發布為公開正式網站，先提供預覽與編輯入口，待我檢查後再部署。

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/c1c98918-8264-49d4-bfd5-f1af912eb2c2).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
