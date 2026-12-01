# 黑貓維茲 戰鬥模擬器（台版）

用來在給攻略前，把「每回合做了什麼 → 敵我 HP、充能、傳奇型態、怒」先算一遍。
- 規則和每條規則的實測依據：`../tools/MECHANICS.md`
- 回歸測試：重現 2026-11-29 HARD 5-1／5-2 實戰量到的數字。

## 怎麼用
- **網頁**：在 repo 根目錄跑 `python -m http.server 8765`，打開 `http://localhost:8765/sim/web/`。
  - 選卡（每張卡旁邊有維基連結）、選潛能數和結晶 → 選關卡 → 貼手順 → 按「模擬」。
  - 巴哈的攻略原文可以整篇貼上，按「從原文的隊伍組成匯入隊伍」。資料庫沒有的卡和結晶會列出來，並附上維基搜尋連結。
  - 「複製分享連結」會把整份設定放進網址，其他玩家打開就能看到同一份模擬。
- **指令列**：
  ```
  node sim/cli.js <隊伍.json> <關卡id> <任務> <手順.txt> [--log] [--rand=0.95] [--start=狀態.json]
  node sim/cli.js sim/runs/k402x-thunder.json rethread-hard5 HARD5-2 sim/runs/k402x-hard5-2-boss.txt --start=sim/runs/k402x-hard5-2-boss-start.json --log
  ```
  - `--rand=0.95` 用最差亂數重跑，看會不會失敗。
  - `--start` 從實戰中途開始，狀態用 adb 讀畫面取得。
- **測試**：`npm test`。

## 自組隊伍（網頁，資料直接讀中文維基）
- 版面跟遊戲的隊伍編輯頁一樣：五張卡＋幫手一排，每張顯示卡圖、戰鬥 HP／攻、潛能列、兩格結晶。
  - 點**卡圖**：跳出換卡視窗（搜尋維基、或從已建模的卡裡選），並列出這張卡的技能原文和有沒有建模。
  - 點**潛能列**：跳出像維基卡片頁的潛能條目，**點哪一條就開到哪一條**，另有「全部不開」。
  - 點**結晶格**：跳出結晶清單，可以搜尋名稱或效果，也可以取下。
  - 每個視窗左上角 ✕ 關閉（Esc 或點外面也可以）。
- 選了卡就讀那張卡的一般頁和 `/L` 頁（`wiki.js`，MediaWiki API，只讀選到的卡，存在瀏覽器 7 天）。卡圖和潛能圖示也從維基來。
  - 維基圖片要用 `referrerpolicy="no-referrer"` 才拿得到，否則會被換成防盜連的替代圖。
- **潛能**：每條都顯示原文和模擬器怎麼解讀（`potfx.js`）：
  - 「套用」：效果會算進模擬。
  - 「部分」：有些條件沒模擬，例如技能型態、機率。
  - 「未套用」：只顯示，沒算進模擬。
- **潛在結晶**：維基「潛在結晶/…」各頁約 890 個，用輸入框選。效果的標示同上；跟本地手建結晶同名的，用手建（已實測）的效果。
- **SS／EX-AS 模式**：有 EX-AS 的卡（維基有「傳奇型態條件」或 EX-AS 效果文字）在卡片格上有「SS ⇄ EX-AS」切換（存在隊伍 spec 的 `exas`，匯出入／分享連結都保留）。EX-AS 模式的精靈：
  - **不能放 SS**（手順裡寫了會警告、不扣充能）；進 L 不看 SS2 充能，只看 EX-AS 條件（`potfx.parseLCondition`）。進 L 觸發的潛能、L 計數跟一般 L 一樣。
  - **次數型條件**（正確答題 N 次、答對 N 色以上 N 次、隊友 HP 回滿 N 次、受傷合計 N 次、N 秒內答對、累積傷害）：條件達成就進 L，**離開 L 後計數歸零重新計**；**狀態型**（連鎖數達 N、設為隊長）每次看當下。多個條件「或／任何一個」＝任一達成。
  - **離開 L**：效果有持續回合（`【持續回合數：N回合】`、`N回合發動…`）的到期離開；條件式（`達成條件時`、`【持續回合數：達成條件時】`、沒寫回合）的，條件不成立（例：連鎖斷掉）就離開，成立期間一直是 L。
  - L 期間 AS 用 AS2，並套用 EX-AS 效果（`potfx.parseExEffect`）：進 L 時一次賦予減傷／回復／加攻／阻隔／起死回生／反擊／能力數值（持續回合用 EX-AS 的；「若為EX-AS精靈則…」自己拿較大的數值、其他隊友用前面的數值；EX-AS 自己給的效果不受「L 狀態上不了隊友給的狀態」限制）；答題時全體化、連續化（發動 N 次 AS）、貫穿、加重傷害（含消耗連鎖／HP 條件的再加重）。解析不了的部分在警告裡列出。
  - 手順編輯器的我方卡片顯示「EX-AS」、條件進度（例：答題 3/5）與 L 剩餘回合；點它不會放 SS。
- **SS 模式的 L**：SS2 充滿就進 L，不需要 EX-AS 條件（`rules.lMode`，預設 `"ss2"`；`"ss2AndEx"`＝舊版，另要 EX-AS 條件）。進 L 的神雷等效果只在「進入」那一下發動，待在 L 裡不會再放；離開 L 後再進 L 才會再放一次。
- **同類狀態取大**：隊員身上同一類的 SS 狀態不疊加——加攻（不同屬性對象的也算同一類，套到該精靈時取大）、強化附帶的爆擊率、減傷，都取數值最大的一個；AS 當題的加攻（`asTeamBuff`）與盤面加攻另外相加。
- **累積型計數**：SS 的「依照累積回復量／承受傷害量…再提升效果值」從「這位精靈上次放這個 SS 之後」重算（放完歸零）；AS 的累積型維持任務累計。「SS 強化領域」（`ssField`）是領域效果（全體隊友的攻擊 SS 對指定屬性傷害效果值 +N，同屬性取大），不是隊員狀態；若施放時處於 AS 倍率強化狀態，持續回合延長。
- **貫穿只無視寫到的那一類**：EX-AS「貫穿防禦」只無視敵方防禦（減輕）、「貫穿阻隔傷害」只無視阻隔；「貫穿屬性吸收」目前沒模擬。鐵壁、結界照擋（`mods.pierce = {def, block, absorb}`）。EX-AS「增加連鎖數 N 次」＝一般加連鎖數（L 期間每題每位 EX-AS 精靈各加 N）。
- 下方的「隊伍數值」表會即時算出：卡面 → 加上隊伍潛能與結晶 → 融強後 → 傳奇型態中的 ATK。換下場的精靈（蛋糕）潛能也算進去。
- 只有維基資料的卡，**技能還沒建模**（顯示「未建模」）：模擬時放 SS 只算充能，結果會列出「未模擬」。要模擬技能，照下面「新增一張卡」把 fx 補進 `data/cards.json`。

## 技能自動建模（skillfx.js）
- 從維基讀進來的卡，AS／SS 原文會自動轉成效果：
  - 類型取自維基分類「特殊技能/…」。
  - 規則是一條條句型，例如大魔術、特效、多重魔術、斬擊、炸裂、比例削減、毒、殘滅、時限、弱化、回復、持續回復、技能充填、強化傷害、能力提升、減傷、阻隔、延遲、復活、起死回生、盤面特殊效果。
  - 條件寫成 cond 交給引擎判斷：N 連鎖以上、消耗 N 連鎖、剩餘 HP、詛咒、隊長、題目顏色數。
- 每個技能都標狀態，網頁的技能說明會顯示：
  - 完整
  - 部分：會列出「沒算到」的原文
  - 未建模
  - 模擬時，用到「部分」的技能會出現警告。
- 手建資料（`data/cards.json`，已實測）優先於自動解析。測試會確認：自動解析這 5 張卡的 SS 原文，結果跟手建資料一模一樣。
- **覆蓋率**：`node sim/tools/coverage.js`，可以加 `--type=大魔術(全體) --show=10` 看某一類沒對到的原文。
  - 潛能／結晶：`node sim/tools/pot-coverage.js [--crystal]`（2026-12-01：潛能 完整 89.5%、部分 5.1%、未套用 5.4%；結晶 完整 93.7%；EX-AS 效果完整 67.2%）。
  - 機率型潛能（九死一生、延遲、進頭目戰）：`DEFAULT_RULES.luckyProc` 關（預設）＝只有 100% 才算；開＝50% 以上當作一定發動。
  - 另外 `node sim/tools/leftovers.js SS|AS 40` 會列出最常見的「沒算到」片段（數字換成 N 後歸類），用來決定先補哪個句型。
  - 2026-12-01 第十一版：

    | | 完整 | 部分 | 未建模 |
    |---|---|---|---|
    | SS | 86.2% | 9.0% | 4.8% |
    | AS | 90.3% | 7.2% | 2.5% |
- **維基快照**：`node sim/tools/wiki-snapshot.js` 會把維基的技能／EX-AS／潛能總表（約 1.7 萬筆 SS、1.7 萬筆 AS）存到 `data/wiki/`，供開發和測試用。網頁不讀快照，直接解析讀到的那張卡。
- **潛在結晶的秘技類**：「特殊技能「X」的效果值上升 N 點」會在放類型相符的 SS 時加到效果值上。

## 匯出／匯入隊伍
- 網頁隊伍區下方「匯出隊伍」：產生「隊伍組成」文字＋ JSON（含卡片、潛能、結晶、瑪娜，並附上用到的卡片與結晶資料），複製到剪貼簿並下載 `wiz-team.json`；「匯入隊伍」把貼上的內容（或別人的匯出）套用成目前隊伍。
- 匯出的 JSON 可以直接給 cli 用：`node sim/cli.js wiz-team.json <關卡id> <任務> <手順.txt>`（附上的卡片資料會補進本地資料庫）。

## 手順編輯器（網頁「手順」的「編輯器」分頁）
- 選一戰（R1／R2／R3／Boss）、一回合（T1…，「＋」＝新回合）；畫面是這回合開始前的狀態，敵人卡片會預告下回合行動。
- 點我方＝放 SS（標①②③順序；有 SS2 的再點一下換 SS2，再點取消），點敵人＝集火，下面選答題（自動／指定顏色／天然 2 色、3 色、ALL／轉換格／答錯）與回答時間（預設 <4 秒、3／2／1 秒內、慢答）。
- 每改一下就整場重跑：看這回合結果、警告、逐步紀錄；可以插入、刪除回合。
- 「實戰紀錄」填這回合結束時看到的 HP，跟模擬差 1% 以上會標紅。
- 「方案」：同一關卡＋任務可以把手順另存成好幾份（存在這台瀏覽器），按「比較」並排看每戰回合數、合計、最低 HP、有沒有人倒下。
- 文字仍是正本：編輯器的每個改動都寫回文字（只改那一段，隊伍組成和其他段落不動）。

## 手順記法（notation.js）
- 吃蛋糕換人：`1P換人`（或 `1P換幫手`、`1P吃蛋糕`）：場上那位要帶蛋糕結晶，和候補互換；幫手也帶蛋糕就可以再換回來。候補中的精靈不吃答題充能、不會被打、不受敵人效果影響，HP 與充能保留；換下場的潛能仍有效；中途狀態 JSON 用 `"swap": 1` 表示第 1 位已經換成幫手。
- 資產魔法：`2P資產魔法`。達成條件後精靈「燈亮」（`assetReady`），玩家選時機才施放（對應 SS 效果），施放後條件從頭累積；其他【條件】型達成效果仍自動施放。編輯器：燈亮的精靈下方出現「資產魔法 可用」按鈕（沒亮顯示進度）。
- 變身：`3P變身`（已變身時同一個指令＝解除）。潛能「變身」「化龍」；條件＝L 狀態、有 `form2`（維基「卡片資料/<id>-2」，`wiki.js`／`tools/wiki-card.js` 自動抓，cards.json 手建卡可填 `form2`）、沒冷卻。變身＝換成 form2 的能力／AS／SS／潛能（HP 依比例換算）；變身後解答 1 題才可解除，解除後過 1 回合且在 L 才可再變身。shortcut：離開 L 不會自動解除。編輯器：卡片下方出現「NP 變身／解除變身」按鈕，不可時顯示原因。
- 單體 SS 沒指定目標時（玩家說明）：挑釁的敵人 > 手順「集火X」 > 被施放者主屬性剋制的敵人中 HP 最少 > HP 最少；同 HP 照結算順序。
- 答錯：`答錯`（一般關卡：連鎖減半〔無條件捨去〕、AS 不發動、不加充能；知識驅動關卡〔關卡 JSON `knowledgeDrive: true`，關卡編輯器有勾選〕：AS 照常發動、連鎖數不變、只是 SS 不充能；兩種都照常消耗轉換格，回合效果的持續回合照扣）；天然複色：`答2色題`、`答3色題`；回答時間：`2秒內`、`慢答`（沒寫＝<4 秒）。
- 實戰紀錄：`※實戰 中=2200萬 純粹夢魔=755`（敵人寫位置、我方寫名字）。
- 巴哈式：`1.3PSS、4PSS→答SP+7題`
  - `nPSS` 預設放好了的那一招（SS2 優先）；`nPSS1`／`nPSS2` 指定哪一招。
  - `答SP+7題`：答 3 色以上的特殊盤面；`答SP+3題`：答 2 色以下的特殊盤面。
  - 答題顏色（沒寫顏色時由引擎決定，log 的「盤面：…」會寫來源）：手順明寫（`答水題` 等）＞ 盤面狀態 ＞ 預設。
    - 盤面狀態 `st.panel`：SS「將問題類型化為X屬性」（`panelSet`）、保留問題類型（`reservePanels`）、敵人行動 `panelChange` 會設定，後設定的蓋掉前面（敵人蓋掉我方，含盤面特殊效果）。轉換格與特殊變換效果一起留在盤上：保留（N 回合）期間答題不消耗，保留結束後仍在，每次答轉換格消耗 1 格，用完為止。整盤轉換假設 4 格（shortcut）。
    - 整盤轉換：答題就是轉換格（顏色取盤面）。只轉換 N 格（`將上面N格…`／`將N格…`）：預設答自然單色題，轉換格只記錄；手順寫 `答SP題`／`答SP+N題`／`答轉換題`／`答變換題`／`答ALL題` 才答轉換格並吃到盤面特殊效果。
    - 預設（自然單色題）：隊伍潛能「X屬性問題類型較容易出現（效果值：N）」加總最高的顏色；同分取隊伍主屬性最多者。
  - `答水題`、`答ALL題` 指定題目顏色，`自傷50` 是盤面自傷，`集火中央`／`鎖定左下` 指定 AS 目標。
  - 段落標題：`R1`、`第2戰`、`5-1王關`、`王2`。
- ふて猫式：`1.①→②→解答`。
- 沒寫答題的回合：敵人還活著就照常答（雷色）。

## 資料
| 檔案 | 內容 |
|---|---|
| `data/cards.json` | 卡片：基礎 HP／ATK、屬性、L 條件、AS1/AS2、SS1/SS2、潛能 1～10、L 潛能，全部寫成效果（fx） |
| `data/crystals.json` | 潛在結晶效果 |
| `data/stages/<id>.json` | 關卡：每戰敵人（位置、屬性、HP、先制、行動週期、怒條件、死亡時行動）＋任務組合 |
| `runs/*.json`、`runs/*.txt` | 玩家隊伍、手順、中途狀態 |

### 新增一張卡（從中文維基）
1. 讀 `卡片資料/<編號>` 和 `卡片資料/<編號>/L` 兩頁（擷取方法見 wiz-guide skill 3a）。
2. 照 `cards.json` 現有卡片的格式寫：
   - `base`：維基上的 HP／ATK（不含瑪那）。
   - `lCondition`：維基的「傳奇型態條件」。
   - 潛能照覺醒順序，每一條寫成 fx。
3. 用得到的 fx 種類（引擎裡 `switch` 的 case）：
   - 潛能：`teamStat` `selfStat` `dmgMult` `dmgTakenMult` `quickSkill` `chainStart` `immune`
   - L 潛能：`lSelfStat` `lTeamStat` `onLEnter`(`fixedDamage`)
   - SS：`limitBreak` `statUp` `adversity` `reservePanels` `panelSet` `panelSpecial` `damage` `multiAttrDamage` `crystalBomb` `attrWeaken` `dispel`
   - AS：`asDamage` `asHeal` `asSelfCharge` `asPartyReduce` `asAllyBlock` `asChain`
4. 引擎沒有的技能類型，要在 `engine.js` 的 `ssEffect`／`asEffect` 加一個 case，並在 MECHANICS.md 記下依據。沒實作的效果在模擬結果裡會列成「未模擬：…」，不會悄悄略過。

### 新增一個關卡（從 GameWith／中文維基／巴哈）
- **網頁的「關卡編輯器」**（關卡區塊下方）：
  - 貼上維基「活動任務/…/關卡資訊」頁的網址或標題，按「從維基匯入」，會轉出初稿（`stagewiki.js`）：每個「== 段落 ==」是一個任務，round=1/2/3/boss 是各戰；一章裡有「=== 共通小怪 ===」加上多個只有 boss 的「=== 2-1 … ===」小段時，會自動組成多個任務（共用同一份小怪，改了一起變），敵人屬性／種族從 `Template:Card/Data/<id>` 查。
  - 初稿要人工對照：灰字是維基原文；行動順序是照原文的「A→B↺」「憤怒後，…」排的，維基沒寫的普通攻擊傷害、引擎沒有的招式（殘滅大魔術、蓄力、盾…）會是「備註」，模擬時列成「未模擬」；5 隻敵人的站位是猜的。
  - 編輯畫面先選「任務」，每一戰是一張表：欄是敵人，列是 屬性／HP／先制行動／憤怒（條件、先制、之後循環）／行動／死亡行動。
  - 行動一行一回合，一回合多個行動用「＋」串，例：`全體攻擊 1500＋中毒 1000`、`攻擊 2000 連擊3 對象2`、`（待機）`。
  - 單體類行動（攻擊、封印、盜取、奪取結晶）預設從前排往後選目標（遊戲裡隨機）；可加指定目標：`攻擊 2000 針對複屬性光`、`封印 回合3 針對HP最多`（也可 `針對屬性光`、`針對HP最少`；JSON 的 `aim`：`{sub:"光"}`、`{attr:"光"}`、`"maxhp"`、`"minhp"`；維基 `aim=maxhp|minhp`）。符合的先，不夠再從前排補。
  - `逃走`、`準備逃走 回合N`：敵人離開戰場（不算被打倒：不觸發死亡行動、不算擊殺，戰鬥照樣可以結束）；被它盜取的 SS、奪取的潛在結晶逃走後整個任務都拿不回來。
  - 「儲存」存在這台瀏覽器（關卡選單裡「★」開頭），也可以下載 JSON；要放進內建關卡就把 JSON 放到 `data/stages/` 並加進 `index.json`。
- 手寫 JSON：
- GameWith 的「ボス戦攻略」表格最完整：先制、行動週期、怒條件、死亡時行動都有。
- 中文維基的「活動任務/<活動>/關卡資訊」、巴哈玩家的整理文是台版限定關卡的來源。
- 對照 `stages/rethread-hard5.json` 寫：每隻敵人 `pos` `attr` `hp` `preemptive` `cycle`（每回合一組行動）`repeatFrom` `anger{cond, clear, preemptive, cycle}` `onDeath`。
  - 怒條件：`hpBelowPct` `deadCount` `oneDied` `ssUsed` `chainAtLeast`。
  - 行動：`attackAll` `pierceAttackAll` `steal` `ratioAttack` `healAll` `healSelf` `reviveAll` `barrier`(layers/amount, attrs＝只對指定屬性) `ironwall`(gold＝黃金鐵壁；每次傷害降為 1) `damageBlock`(value, all, turns) `reflect`(action＝被反彈時的行動) `asCounter`／`asCounterMulti`(dmg, turns；物理反擊，被 AS 打到才反擊) `statReset`(能力數值重置) `ssResist`／`asResist`(rate, weak, turns, all) `asDomain`／`ssDomain`(attr, value, turns, all；同時給虛無之瞳) `defense`(rate, attrs|phys, turns, all) `resurrect`(pct, max, wait) `hpUp` `ssTaken` `chargeAllies` `skillDischarge` `curse`(statDown, mode: stat＝只降能力值／dispel＝只解除效果) `allyPoison`(value, turns) `attack`(dmg, hits, targets|all) `escape`(turns＝準備逃走，N 回合後離場) `seal`(turns, targets, what: ss＝特殊技能封印／as＝答題技能封印，沒寫＝全封) `fear`(attrs, seal: as|ss, hpBelow, hpAbove) `forceAdvance`(turns) `timeJump`(turns, targets: enemy|ally|exas|field|answer) `deathClock`(turns, targets) `healReverse` `swapAttr`(turns) `restart` `panicShout`(turns) `lawReverse`(what: stat|chain, turns) `panelChange`(attr|colors, turns, partial) `note`。e3 批：`pierceAttack`(dmg, hits, targets|all；`pierceAttackAll` 也無視我方減傷／阻隔) `split`(hp?) `charge`(mult，下次攻擊倍率) `ssSteal`(dmg, targets|all；打倒該敵人前不能放 SS) `crystalSteal`(dmg, count, targets|all；打倒才還結晶) `asSpecial`(turns, tiers[{sec, effDown, chainDown, hpPct}]，依回答秒數) `reverseField`(attrs, turns, right, wrong) `riot`(enemyDmg, allyDmg, atkUp, turns；無視防禦) `adGauge`(value)／`adRate`(pct, turns)／`typeChange`(turns, text)（後三者只記錄）。g1 批：`allyDot`(dmg, dot?, attr?, turns；殘滅大魔術：對我方全體打 dmg，之後每個敵方回合結束再打 dot〔沒寫＝dmg〕，維基 `殘滅大魔術|屬性|attack=N|buff_round=N`) `taunt`(turns；挑釁：我方單體攻擊／答題攻擊只能打它) `absorb`(pct, attrs?, turns, all；屬性吸收：該屬性傷害變成回復敵人 pct%，貫穿屬性吸收無視；維基 `屬性吸收|火|100%|buff_round=N`、`全體屬性吸收`，「全」＝全屬性) `allyWeaken`(rate, attrs?, turns；我方受到該屬性傷害提升，維基 `破火盾`、`屬性弱化`) `chainReset`／`chainDown`(value)／`chainLock`(turns)（連鎖解除、減少連鎖、連鎖數封印：我方有「防禦連鎖」〔保護連鎖數〕時全部無效；EX-AS 的防禦連鎖擋下時再加連鎖；法則反轉【連鎖】時防禦連鎖與連鎖數封印都失效）。維基 `火盾`、`水盾`…`全屬盾`、`三屬盾`、`闇光盾`＝`defense`（減輕該屬性傷害 N%；沒寫「單體」＝敵方全體）；`破X盾`＝`allyWeaken`；值寫 `?%` 的轉成備註。`escape` 另有 `hpBelow`（HP 低於 N% 時逃走）。**敵技沒寫回合數時預設 99 回合**。全體攻擊的結算順序固定為由左至右、由前至後（3 隻：左中右；5 隻：左下、中、右下、左上、右上；4 隻：左下、右下、左上、右上）。領域（敵方 AS／SS 弱化領域、我方 SS／AS 強化領域、重擊連鎖領域）同一時間只有一個，後放的蓋掉先前的。
- 屬性沒寫的標 `"?"`，打到時點一下敵人確認後再補。

## 還沒驗證的機制（網頁上可以切換）
見 `engine.js` 的 `DEFAULT_RULES`。每次實戰對照模擬結果，有對不上的就修正規則，並把那次實戰加進 `test/regression.test.js`。
