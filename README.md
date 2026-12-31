# 黑貓維茲攻略研究

問答RPG 魔法使與黑貓維茲（クイズRPG 魔法使いと黒猫のウィズ）的個人攻略筆記。

| 檔案 | 內容 |
|---|---|
| [primer.md](primer.md) | 遊戲機制、組隊九格、主流隊型、常用結晶、敵技對策、找替代卡的思路 |
| [sources.md](sources.md) | 巴哈精華區 / GameWith / 繁中維基 的索引與重點文章 |
| [my-box.md](my-box.md) | 自己有的卡與結晶（填好後攻略才能做替代） |
| [box/](box/) | 用 adb 從遊戲讀出來的卡片清單：`cards.tsv` 持有卡片、`gifts.tsv` 禮物盒裡還沒領的精靈（一個帳號一個資料夾） |
| [guides/](guides/) | 每一關的攻略，一關一檔，照 `_TEMPLATE.md` 寫；製作技巧見 [HOWTO.md](guides/HOWTO.md) |

查詢流程寫成了 skill：`~/.claude/skills/wiz-guide/SKILL.md`。在任何 session 問黑貓的問題，agent 都會照這份流程自己查卡片和關卡資料。

## 用法
問「X 活動 Y 關怎麼打」→ 查 GameWith / 巴哈的攻略與別人隊伍 → 對照 `my-box.md` 找替代 → 寫成 `guides/<活動>-<關卡>.md`。

## 工具：一個入口 `python tools/wiz.py`
不加參數會打開網頁工具箱：戰鬥模擬器、卡片與結晶搜尋、題庫搜尋、傷害試算、關卡紀錄，以及巴哈整理文裡其他工具的連結。只有這台電腦連得到。
下面的指令需要 BlueStacks 開著遊戲。

### 自動答題（可以指定秒數）
```
python tools/wiz.py quiz run 10 --at 0.5       # 問答潮（免費練習）連答 10 題，選項出現後 0.5 秒作答
python tools/wiz.py quiz turn 258 1092 --at 1  # 戰鬥中點左上題板，1 秒作答
python tools/wiz.py quiz book                  # 開著結算的「問答手冊」時，把答案學起來
python tools/wiz.py quiz misses                # 遇過但題庫沒有答案的題目
```
- 2026-12-25 實機量到：指定 0.5／0.7／1.0／1.5 秒，誤差約 0.001 秒。最快約 0.3 秒；題庫沒有的題目要多讀選項，約 0.7～0.8 秒。
- 題庫＝中文維基（`wiz.py update` 更新）＋ `tools/autoplay/quiz-learned.jsonl`（維基沒有、實戰學到的）。沒把握的題目會用猜的，結果標成 `known: false`。
- 看圖作答的題目不支援，只能猜。
- 手機上只想要答案提示：用 [Android App「黑貓答題提示」](android/README.md)。

### 關卡狀態紀錄
```
python tools/wiz.py stage act 塔8 answer 1 --at 0.5  # 記錄操作前 → 答左上題板 → 記錄操作後（動作還有 ss N、target N）
python tools/wiz.py stage auto 塔8 5 --attr 水       # 連打 5 回合，只做快速記錄
python tools/wiz.py stage result 塔8                 # 停在結算畫面：成績、最後一回合的傷害、學問答手冊的答案
python tools/wiz.py stage show 塔8                   # 每一步變了什麼（網頁「關卡紀錄」也看得到，附截圖）
python tools/wiz.py stage start 塔8 3                # 第 3 個狀態轉成模擬器的 --start 檔
python tools/wiz.py check 塔8                        # 實際傷害跟模擬器逐下比對
```
- 記錄內容：特殊模式、領域（名稱、數值、剩餘回合）、連鎖、題板、每個敵人（屬性、種族、HP%、攻擊回合、異常與強化狀態）、每隻精靈（HP、攻擊、狀態、充能）、逐下傷害。
- 完整記錄一次約 22 秒，傷害履歷很長時更久；`--quick` 約 10 秒，不讀精靈、選單和傷害。
- 逐下傷害會跟遊戲的合計核對，不符會寫「有漏讀」。敵人 HP 是從血條量的百分比，不是數字。
- 不認得的狀態圖示會把小圖存在紀錄資料夾，用 `stage icon` 命名一次就會記住。
- `check` 目前和實戰有差距（例如連擊的分攤方式），原因見 `tools/MECHANICS.md`。

## 自動收集免費水晶（看故事）
```
python tools/autoplay/crystals.py run 帳號名 --goal 500   # 解鎖過去活動、看有水晶的故事，到 500 顆自動停
python tools/autoplay/crystals.py status 帳號名           # 這個帳號看了幾個活動、拿到幾顆、花多久
python tools/autoplay/crystals.py collect                 # 只領禮物盒的水晶並報總數
```
- 需要：BlueStacks 開著、遊戲已登入且過了教學、機能設定的「略過故事」ON（OFF 也能跑，較慢）、身上有金幣（新帳號先從禮物盒領）。視窗會自動放大、結束還原；縮到最小也會自己打開。BlueStacks 當掉會自己重開。
- 只看故事：不用隊伍、不耗魔力。每解鎖一個活動花 1 金幣；遇到要花水晶的視窗一律不按。
- 隨時可以 Ctrl+C，再跑一次會接著做。卡住會自己重試、重新登入；連續 6 次失敗才停，最後畫面在 `tools/autoplay/data/crystals-stop.png`。
- `crystal-events.json`：每個活動有幾顆（同系列一起看的會平均分）。先跑 2 顆以上的，不夠才跑其他的，沒水晶的活動和故事（`empty`）會跳過。`--survey` 只跑名單上還沒有的活動。`before` 大於 0 表示記錄時已經看過，顆數不明。
- 離線測試：在 `tools/autoplay` 跑 `python test_crystals.py`。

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
