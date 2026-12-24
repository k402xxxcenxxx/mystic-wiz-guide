# 黑貓維茲攻略研究

問答RPG 魔法使與黑貓維茲（クイズRPG 魔法使いと黒猫のウィズ）的個人攻略筆記。

| 檔案 | 內容 |
|---|---|
| [primer.md](primer.md) | 遊戲機制、組隊九格、主流隊型、常用結晶、敵技對策、找替代卡的思路 |
| [sources.md](sources.md) | 巴哈精華區 / GameWith / 繁中維基 的索引與重點文章 |
| [my-box.md](my-box.md) | 自己有的卡與結晶（填好後攻略才能做替代） |
| [box/](box/) | 用 adb 從遊戲讀出來的卡片清單：`cards.tsv` 持有卡片、`gifts.tsv` 禮物盒裡還沒領的精靈（一個帳號一個資料夾） |
| [guides/](guides/) | 每一關的攻略，一關一檔，照 `_TEMPLATE.md` 寫 |

查詢流程寫成了 skill：`~/.claude/skills/wiz-guide/SKILL.md`。在任何 session 問黑貓的問題，agent 都會照這份流程自己查卡片和關卡資料。

## 用法
問「X 活動 Y 關怎麼打」→ 查 GameWith / 巴哈的攻略與別人隊伍 → 對照 `my-box.md` 找替代 → 寫成 `guides/<活動>-<關卡>.md`。

## 讀帳號有哪些卡
```
python tools/autoplay/box.py cards --acct test    # 持有卡片＋保管庫 → box/test/cards.tsv
python tools/autoplay/box.py gifts --acct test    # 禮物盒的精靈     → box/test/gifts.tsv
```
- 遊戲停在看得到下方選單的畫面就能跑。只看不改：不點卡片、不領禮物；畫面和預期不同就停。
- 做法：截圖裁出頭像，和維基全部卡片的圖示比對，所以不用一張張點開。TSV 直接附 AS／SS 全文，用 grep 就能找卡。
- 第一次（或有新卡認不得時）先更新索引：`node sim/tools/wiki-cards.js`，再 `python tools/autoplay/icons.py`（只補抓缺的）。
- `same_icon`：圖示一樣、分不出來的其他版本（技能可能不同），用之前要在遊戲裡確認。`cost_now` 是畫面上的 Cost（偶爾讀錯一位數）；`cost`／`hp`／`atk` 是維基的滿等基本值。
- 認不得的卡標 `?`，頭像存在同一個資料夾（維基還沒有它的圖示）。
- 會把遊戲的顯示篩選改成「全部顯示」（卡片）和「只看精靈」（禮物盒）。禮物盒超過一頁時會警告，只讀第一頁。
- 讀不到：等級、瑪那、潛能開到哪、裝的結晶。

### 真手機（USB、1440×3120）
```
python tools/autoplay/phone_cards.py record main 1 60 --serial <序號>    # 先自己開到「統一加入我的最愛」第 1 頁；保管庫用 v1～v4，切換用 vault N
python tools/autoplay/phone_cards.py list --acct main main=1794 v1=890   # 截圖 → box/main/cards.tsv，數字填畫面上的「所有數」
python tools/autoplay/phone_gifts.py record 1 797 --serial <序號>        # 先自己開禮物盒、只留「精靈」、停在第 1 頁頂端
python tools/autoplay/phone_gifts.py list --acct main                    # 錄影 → box/main/gifts.tsv
```
- 禮物盒用螢幕錄影讀，一頁 20 張約 2.5 秒，錄影直接傳到電腦，手機上不留檔案。需要 ffmpeg。
- 只會滑動和按「>」；畫面不是預期的樣子就停。最後一頁沒有「>」，工具錄不了，要另外處理。
- `list` 會檢查每頁是不是 20 張，少的頁會列出來；重錄那幾頁再跑一次就會補上。錄影時電腦不要同時跑很重的工作，會掉畫面。
- 認不得的卡用眼睛看過後，寫進 `box/<帳號>/eye.txt`（格式見 `phone_cards.py` 開頭）。
- 離線檢查：在 `tools/autoplay` 跑 `python test_phone.py`。
