// 回歸測試：每一條都是 2026-11-29 HARD 5-1／5-2 實戰量到的數字。
// 跑法：node --test sim/test/
import test from "node:test";
import assert from "node:assert/strict";
import { buildParty, startBattle, runTurn, applyStart, maxHp, atkOf, simulate, questOf, swapToHelper } from "../engine.js";
import { parseHands } from "../notation.js";
import { loadDb, loadStage, loadJson, SIM_ROOT } from "../load-node.js";
import fs from "node:fs";
import path from "node:path";

const db = loadDb();
const run = loadJson(path.join(SIM_ROOT, "runs/k402x-thunder.json"));
const party = () => { const st = buildParty(run, db); swapToHelper(st, 1); return st; }; // 秋辛吃蛋糕換上幫手（實戰在第 1 回合前）
const stage = loadStage("rethread-hard5");
const NAMES = ["幫手莉菲爾", "純粹夢魔", "伊萊恩", "拉吉特", "美幌"];
const full = (st) => st.party.forEach((u) => { u.statUp = { hp: 24000, atk: 24000 }; u.hp = maxHp(st, u); });
const byName = (st, n) => st.party.find((u) => u.name === n);

test("戰鬥 HP 與隊伍畫面／戰鬥畫面一致（融強 24000）", () => {
  const st = party();
  assert.deepEqual(st.party.map((u) => u.name), NAMES);
  full(st);
  assert.deepEqual(st.party.map((u) => maxHp(st, u)), [35825, 36405, 36903, 34605, 34835]);
});

test("ATK：傳奇型態的 L 潛能與煌眼（實測 41066/37900/36545/40679/40721、伊萊恩非 L 35045）", () => {
  const st = party();
  full(st);
  st.party.forEach((u) => { u.inL = true; });
  assert.deepEqual(st.party.map((u) => atkOf(st, u)), [41066, 37900, 36545, 40679, 40721]);
  byName(st, "伊萊恩").inL = false;
  assert.equal(atkOf(st, byName(st, "伊萊恩")), 35045);
});

test("開場不會觸發神雷（還沒答對過題目），幫手首次充能 8", () => {
  const st = party();
  startBattle(st, stage.battles.b1, 1);
  assert.equal(byName(st, "幫手莉菲爾").charge, 8);
  assert.ok(st.party.every((u) => !u.inL));
});

function b1Ready() {
  const st = party();
  startBattle(st, stage.battles.b1, 1);
  full(st);
  st.answers = 3; st.chain = 5;
  st.team.adversity = 18; st.team.limitBreak = 9;
  st.enemies.forEach((e) => { e.barrier = {}; }); // T2 天穹已破結界
  byName(st, "幫手莉菲爾").charge = 0;            // 幫手剛放過 SS
  return st;
}

test("第 1 戰：SS 階段用結晶彈連中間一起殺 → 偷竊 37,500，只剩拉吉特（實測）", () => {
  const st = b1Ready();
  byName(st, "拉吉特").charge = 3;
  runTurn(st, { ss: [{ pos: 4, which: 1 }], answer: {} });
  const alive = st.party.filter((u) => !u.dead).map((u) => u.name);
  assert.deepEqual(alive, ["拉吉特"]);
});

test("第 1 戰：答 3 色題時用 AS 殺中間 → 偷竊 ≤33,750，全員存活（實測約 3 萬 4）", () => {
  const st = b1Ready();
  applyStart(st, { enemies: { 左上: { dead: true, hp: 0 }, 右上: { dead: true, hp: 0 }, 左下: { dead: true, hp: 0 }, 右下: { dead: true, hp: 0 }, 中: { hp: 2220000, barrier: {} } } });
  byName(st, "純粹夢魔").charge = 5;
  applyStart(st, { team: { reserve: 2 } });
  runTurn(st, { ss: [{ pos: 2, which: 2 }], answer: { color: "ALL", colors: 6 } });
  assert.ok(st.enemies.every((e) => e.dead), "中間要被 AS 打死");
  assert.ok(st.party.every((u) => !u.dead), "全員存活");
  const steal = st.log.map((l) => l.msg).find((m) => m.includes("偷竊"));
  assert.match(steal, /最多 33,750/);
});

test("5-1 實戰手順第 1～2 戰：全員存活；兩發神雷一起收掉上二，右上詛咒不發動（實測）", () => {
  const hands = parseHands(fs.readFileSync(path.join(SIM_ROOT, "runs/k402x-hard5-1.txt"), "utf8")).map((s) => s.turns);
  const r = simulate(run, db, questOf(stage, "HARD5-1"), hands.slice(0, 2), { rules: { chargeOnce: false } }); // 這場依對話重建，T3～T4 的充能跟 chargeOnce 對不上，見 QUESTIONS 21
  assert.ok(r.battles[0].cleared && r.battles[1].cleared);
  assert.deepEqual(r.battles[1].dead, []);
  assert.ok(!r.log.some((l) => l.battle === 2 && l.msg.includes("詛咒")), "第 2 戰不該有詛咒");
});

test("第 2 戰：伊萊恩 30,878 HP 時死中打不穿 1500 萬阻隔；少 1 萬以上就打得穿（實測）", () => {
  for (const [hp, kills] of [[30878, false], [26900, true]]) {
    const st = party();
    startBattle(st, stage.battles.b2, 2);
    full(st);
    st.answers = 10; st.chain = 9; st.team.adversity = 17; st.team.limitBreak = 8;
    st.party.forEach((u) => { u.inL = true; });
    applyStart(st, { allies: { 伊萊恩: { hp, charge: 5 } }, enemies: { 左上: { dead: true, hp: 0 }, 右上: { dead: true, hp: 0 }, 左下: { dead: true, hp: 0 }, 右下: { dead: true, hp: 0 }, 中: { barrier: {} } } });
    assert.equal(st.enemies.find((e) => e.pos === "中").block, 15000000);
    runTurn(st, { ss: [{ pos: 3, which: 2 }], answer: null });
    assert.equal(st.enemies.find((e) => e.pos === "中").dead, kills, `伊萊恩 HP ${hp}`);
  }
});

test("5-2 Boss（K14 補上敵方 AS 特殊變化＋盤面自傷後）：T1 神雷、T2 回滿、T3 全隊被自傷＋中攻擊打倒", () => {
  const quest = questOf(stage, "HARD5-2");
  const hands = parseHands(fs.readFileSync(path.join(SIM_ROOT, "runs/k402x-hard5-2-boss.txt"), "utf8"))[0].turns;
  const st = party();
  startBattle(st, quest.battles[3], 4);
  full(st);
  applyStart(st, {
    allies: {
      幫手莉菲爾: { hp: 21634, charge: 8, inL: true }, 純粹夢魔: { hp: 22293, charge: 5, inL: true },
      伊萊恩: { hp: 22196, charge: 0, inL: false }, 拉吉特: { hp: 21651, charge: 10, inL: true },
      美幌: { hp: 21968, charge: 5, k: 5, inL: true },
    },
    team: { adversity: 15, limitBreak: 3, reserve: 2 }, chain: 30, answers: 20, maxColors: 3,
  });
  const L = () => st.enemies.find((e) => e.pos === "左");
  // K14：這場原本敵方「盤面 ALL＋自傷 50」「AS 特殊變化」沒模擬，舊結果（T4 收掉三隻、全員存活、最低 755 HP）作廢。
  // 新結果：T1 末左盤面 ALL＋自傷 50 蓋掉我方盤面（特殊效果的「全員充能 +7」隨之消失）；T2 開頭的「保留問題類型」是 2 格盤面轉換，蓋掉敵方盤面（T2 不自傷、也沒有 +7 充能，T3 的 SS 充能不夠）；
  // T2 末右的盤面 ALL＋自傷 50 留到 T3 答題：全員扣 MAXHP 50%，再吃中的全體攻擊，全倒。待玩家確認 T2 的實際盤面（見 K14 回報）。
  runTurn(st, hands[0]);
  assert.ok(Math.abs(L().hp - 27500000) < 100, "T1 神雷後左 2750 萬");
  assert.equal(st.panel.selfDmg.pct, 50, "T1 末敵左的盤面（自傷 50）蓋掉我方盤面");
  runTurn(st, hands[1]);
  assert.equal(L().hp, 29000000, "T2 敵人回滿");
  assert.ok(st.party.every((u) => !u.dead), "T2 沒有自傷（保留問題類型蓋掉敵方盤面），全員活著");
  runTurn(st, hands[2]);
  const hit = st.events.filter((e) => e.kind === "damage" && e.turn === 3 && /敵方盤面/.test(e.cause || ""));
  assert.equal(hit.length, 5, "T3 答題後全員吃一次敵方盤面自傷");
  assert.match(hit[0].cause, /敵方盤面（敵右 盤面 ALL 屬性化）/);
  assert.ok(st.party.filter((u) => u.dead).length >= 4, "T3 至少 4 人倒下（自傷 50% 後再吃中的全體攻擊；回復取整與煌眼回復後拉吉特剩一點血）");
});

test("5-2 第 1 戰 T1（2026-12-03 實測）：開場 HP／ATK、屬性多重結界全擋、AS 回復取整、自動選有利目標", () => {
  const st = buildParty(run, db);
  assert.deepEqual(st.party.map((u) => [u.hp, atkOf(st, u)]), [[10097, 14682], [12405, 13200], [12903, 10345], [10605, 13979], [10835, 14021]], "幫手在候補時潛能也算（+1800）");
  const quest = questOf(stage, "HARD5-2");
  startBattle(st, quest.battles[0], 1);
  runTurn(st, parseHands("1戰\n1.1P換幫手、1PSS2、2PSS1、3PSS1→答雷題")[0].turns[0]);
  const t1 = st.events.filter((e) => e.battle === 1 && e.turn === 1);
  const asDmg = t1.filter((e) => e.kind === "damage" && e.dmgKind === "as");
  assert.ok(asDmg.length && asDmg.every((e) => e.amount === 0), "結界還有層數時所有 AS 傷害都是 0");
  const pure = asDmg.filter((e) => e.src.name === "純粹夢魔");
  assert.deepEqual(pure.map((e) => e.tgt.pos), [..."中中中中中", ..."右上右上右上右上右上".match(/右上/g)], "雷 5 下打水屬的中，打完再用副屬性火 5 下打雷屬的右上（實測）");
  const heals = t1.filter((e) => e.kind === "heal" && e.raw > 7000 && e.raw < 9000).map((e) => e.raw);
  assert.deepEqual(heals.slice(0, 5), [7862, 8053, 8217, 7459, 7535], "幫手 AS 回復 floor(21×1.6)=33%，量也取整（實測）");
  assert.deepEqual(t1.filter((e) => e.kind === "heal" && e.phase === "回合結束").map((e) => e.raw), [9530, 9762, 9961, 9042, 9134], "美幌進 L（SS 模式 SS2 充滿）時煌眼回復 floor(25×1.6)=40%（實測）");
  assert.ok(st.party.every((u) => u.hp === maxHp(st, u)), "T1 結束全隊滿血（實測）");
  // T2（只放 SS 的履歷）：幫手 SS1 自充 8 → SS 階段就進 L、神雷被結界全擋；天穹打到無屬那下打破結界，剩 4 下各約 47.7 萬（實測 44.3～50.7 萬，合計 188.5 萬）
  st.knowledgeDrive = true;
  runTurn(st, parseHands("1戰\n1.1PSS1、1PSS2、5PSS2→答ALL題 答錯 8秒內")[0].turns[0]);
  const t2 = st.events.filter((e) => e.battle === 1 && e.turn === 2 && e.phase === "我方SS" && e.kind === "damage");
  assert.deepEqual(t2.filter((e) => e.src.name === "幫手莉菲爾").map((e) => e.amount), [0, 0, 0, 0, 0], "神雷在 SS 階段、被屬性多重結界擋下");
  const sky = t2.filter((e) => e.src.name === "美幌" && e.amount > 0);
  assert.deepEqual(sky.map((e) => e.tgt.pos), ["中", "右下", "左上", "右上"], "無屬第一下打左下消掉最後一層");
  assert.ok(sky.every((e) => Math.abs(e.amount - 476637) < 2), "天穹用 L 的攻擊力算（放完才離開 L）");
  // T2 答 ALL 轉換格、答錯（知識驅動：AS 照放、不加 +1 充能）、超過 7 秒：SP+3 給全員；美幌／拉吉特進 L（實測 T3 開場畫面）
  assert.deepEqual(st.party.map((u) => atkOf(st, u)), [38166, 37500, 34645, 40279, 40321], "T2 結束 ATK（實測）");
  assert.deepEqual(st.party.map((u) => [u.charge, !!u.inL]), [[3, false], [4, false], [4, false], [10, true], [2, true]], "充能與 L（實測：純粹夢魔、伊萊恩 1→4，拉吉特可放 SS2）");
  const asT2 = st.events.filter((e) => e.turn === 2 && e.phase === "答題" && e.kind === "damage");
  assert.equal(asT2.find((e) => e.src.name === "幫手莉菲爾").amount >= 1, true, "效果值扣到負也至少 1（實測 1）");
  assert.ok(asT2.every((e) => !e.mods?.副屬性), "超過 4 秒：複屬性封印，沒有副屬性那一輪");
  assert.ok(Math.abs(asT2.find((e) => e.src.name === "拉吉特").amount / 1472426 - 1) < 0.1, "拉吉特 T2 實測 1,472,426（上一場 1,641,868）：D 段 ALL 英語題沒吃知識驅動（面板紅底）；法則反轉下『連鎖 −10』變 +10 → ×1.10；效果值 2300−500；AS 攻擊力÷2、吃逆境 ×1.2");
  assert.equal(st.chain, 10, "法則反轉【連鎖】：7 秒以上的『連鎖 −10』變成 +10（實測 T2 結束顯示 10）");
  // T3（E 段，理科題 ×0.75，1.5 秒答對）：答對 −1 → 9
  runTurn(st, parseHands("1戰\n1.→答雷題 2秒內 AS倍率0.75")[0].turns[0]);
  assert.equal(st.chain, 9, "答對 −1（實測 T3 結束顯示 9）");
  const asOfT = (t) => { const xs = st.events.filter((e) => e.turn === t && e.kind === "damage" && e.dmgKind === "as"); return [xs, (n, sub) => xs.filter((e) => e.src.name === n && !!e.mods.副屬性 === sub)]; };
  const near = (v, g) => Math.abs(v / g - 1) < 0.12; // 遊戲傷害有亂數浮動（同招實測約 ±10%）
  const avg = (xs) => xs.reduce((a, e) => a + e.amount, 0) / xs.length;
  const [t3, of] = asOfT(3);
  assert.deepEqual(of("幫手莉菲爾", true).map((e) => [e.tgt.pos, e.attr]), [["右下", "光"]], "副屬性光打闇屬的右下（實測）");
  assert.deepEqual(of("伊萊恩", true).map((e) => e.tgt.pos).sort(), ["中", "右上", "右下", "左上", "左下"].sort(), "伊萊恩全體：副屬性闇也打全體（實測）");
  assert.deepEqual(of("拉吉特", true).map((e) => e.tgt.pos), ["左下"], "拉吉特副屬性闇打光屬的左下");
  assert.deepEqual(of("純粹夢魔", true).map((e) => e.tgt.pos), Array(5).fill("右上"), "副屬性火 5 下打右上");
  assert.ok(of("美幌", true)[0].tgt.pos === "左上", "美幌副屬性水打火屬的左上");
  // 實測（第二場 T3，28 筆）：幫手 64,117／31,164、純粹夢魔雷平均 74,810／火平均 37,618、拉吉特 1,551,802／882,414、美幌 10,114／4,488
  for (const [n, sub, g] of [["幫手莉菲爾", false, 64117], ["幫手莉菲爾", true, 31164], ["拉吉特", false, 1551802], ["拉吉特", true, 882414], ["美幌", false, 10114], ["美幌", true, 4488]]) assert.ok(near(of(n, sub)[0].amount, g), `T3 ${n}${sub ? " 副" : ""}：${Math.round(of(n, sub)[0].amount)} vs 實測 ${g}`);
  assert.ok(near(avg(of("純粹夢魔", false)), 74810) && near(avg(of("純粹夢魔", true)), 37618), "連擊數 5、傷害 1150：(100+1150)/5 平分到每一下");
  assert.ok(Math.abs(t3.reduce((a, e) => a + e.amount, 0) / 4093722 - 1) < 0.05, "T3 AS 合計（實測 9,093,722 扣掉純粹夢魔進 L 的潛在 500 萬）");
  // T4（E 段 ×0.75，答右下雷題）：純粹夢魔已在 L，AS2 1750 吻合
  runTurn(st, parseHands("1戰\n1.→答雷題 2秒內 AS倍率0.75")[0].turns[0]);
  const [t4, of4] = asOfT(4);
  for (const [n, sub, g] of [["幫手莉菲爾", false, 61713], ["幫手莉菲爾", true, 28462], ["拉吉特", false, 1462702], ["拉吉特", true, 785462], ["美幌", false, 10106], ["美幌", true, 5107]]) assert.ok(near(of4(n, sub)[0].amount, g), `T4 ${n}${sub ? " 副" : ""}：${Math.round(of4(n, sub)[0].amount)} vs 實測 ${g}`);
  assert.ok(near(avg(of4("純粹夢魔", false)), 111638) && near(avg(of4("純粹夢魔", true)), 54924), "純粹夢魔 L：AS2 1750");
  assert.ok(Math.abs(t4.reduce((a, e) => a + e.amount, 0) / 4391553 - 1) < 0.08, "T4 AS 合計（實測 4,391,553）");
});
test("敵人打我方也吃相剋：偶像ω喵 封魔級 Boss 戰（實測 2026-12-25，傷害履歷 20 筆）", () => {
  const card = { id: 1, name: "水", short: "水", attr: ["水"], race: "術士", base: { hp: 100000, atk: 1000 }, potentials: [] };
  const lost = (attr, dmg) => {
    const st = buildParty({ team: [{ card: 1, pots: 0 }] }, { cards: { 1: card }, crystals: {} });
    startBattle(st, { name: "t", enemies: [{ pos: "中", attr, hp: 1e9, cycle: [[{ type: "attackAll", dmg }]] }] }, 1);
    const hp0 = st.party[0].hp; runTurn(st, { ss: [], answer: null }); return hp0 - st.party[0].hp;
  };
  const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  // 塔妲絲露伊特 AS 減傷 10% 生效中；她自己另有減傷潛能，不列入
  for (const [attr, dmg, got] of [["雷", 1000, [1219, 1356, 1346, 1448, 1266, 1389, 1238, 1301]], ["雷", 2000, [2908, 2766, 2787, 2817]], ["火", 1000, [441, 441, 472, 434]]])
    assert.ok(Math.abs(lost(attr, dmg) * 0.9 / avg(got) - 1) < 0.06, `${attr} ${dmg}：模擬 ${lost(attr, dmg) * 0.9}／實測平均 ${avg(got)}`);
});

test("偶像ω喵 絕級 第 1 輪（實測 2026-12-26，照實際走法）：回合數、每一下、恐慌吶喊、怒之後的攻擊", () => {
  const zr = JSON.parse(fs.readFileSync(new URL("../runs/wiztester-purewater.json", import.meta.url))), zdb = { cards: { ...db.cards, ...zr.cards }, crystals: db.crystals };
  const zs = JSON.parse(fs.readFileSync(new URL("../data/stages/idolcats-1.json", import.meta.url))), q = questOf(zs, "普通絕級"), st = buildParty(zr, zdb);
  const H = parseHands("1戰\n1.2PSS1→3PSS1→答水題\n2戰\n1.答水題\n3戰\n1.答水題\n4戰\n1.4PSS1→答水題 集火右\n2.1PSS1→答光題\n3.答光題\n4.1PSS1"); // T2 放①SS1 會被恐慌擋下
  const hits = (b, t, who) => st.events.filter((e) => e.battle === b && e.turn === t && e.kind === "damage" && e.src?.name?.startsWith(who));
  const near = (got, want, what) => assert.ok(Math.abs(got / want - 1) < 0.1, `${what}：模擬 ${Math.round(got)}／實測 ${want}`);
  for (const b of [1, 2, 3]) { startBattle(st, q.battles[b - 1], b); runTurn(st, H[b - 1].turns[0]); assert.ok(st.enemies.every((e) => e.dead), `第 ${b} 戰 1 回合全滅（實測）`); }
  assert.equal(new Set(hits(2, 1, "埃利安娜").map((e) => e.tgt.pos)).size, 2, "多段 AS：打死一隻，剩下的打別隻");
  startBattle(st, q.battles[3], 4); runTurn(st, H[3].turns[0]);
  near(hits(4, 1, "塔妲").find((e) => e.dmgKind === "as").amount, 16642, "塔妲進 L 仍吃到芙繆 SS 的 +100");
  near(hits(4, 1, "埃利安娜").filter((e) => e.dmgKind === "as").reduce((a, e) => a + e.amount, 0) / 6, 16784, "埃利安娜每下");
  assert.deepEqual([...new Set(hits(4, 1, "埃利安娜").filter((e) => e.dmgKind === "as").map((e) => e.tgt.pos))].sort(), ["中", "左"], "沒集火：分到兩隻火屬");
  const left = (t) => st.events.filter((e) => e.battle === 4 && e.turn === t && e.kind === "damage" && e.src?.pos === "左" && e.tgt?.pos === 3)[0].amount;
  near(left(1), 783, "左 怒之後全體（塔妲減傷 10%）");
  runTurn(st, H[3].turns[1]); near(left(2), 952, "左 第 2 回合"); assert.ok(st.warnings.some((w) => /恐慌吶喊中/.test(w)), "第 2 回合不能放 SS");
  runTurn(st, H[3].turns[2]); const n = st.warnings.length;
  runTurn(st, H[3].turns[3]); assert.equal(st.warnings.length, n, "第 4 回合恐慌已解除"); assert.ok(st.enemies.every((e) => e.dead), "拉茲瑪 SS1 收尾");
});
test("偶像ω喵 神曲級（實測 2026-12-26，照實際走法）：開場數值、鐵壁只有爆擊打得破、必定爆擊只有自己、SS2 收尾", () => {
  const zr = JSON.parse(fs.readFileSync(new URL("../runs/wiztester-water-crit.json", import.meta.url))), zdb = { cards: { ...db.cards, ...zr.cards }, crystals: db.crystals };
  const zs = JSON.parse(fs.readFileSync(new URL("../data/stages/idolcats-1.json", import.meta.url))), q = questOf(zs, "神曲級"), st = buildParty(zr, zdb);
  assert.deepEqual(st.party.map((u) => [u.hp, atkOf(st, u)]), [[7595, 9501], [10165, 6700], [6115, 9997], [7135, 13251], [10265, 7001]], "遊戲畫面的開場 HP／攻擊");
  const H = parseHands("R1\n1. 2PSS1→3PSS1→答火題\n2. 5PSS1→答水題\n3. 答闇題\n4. 5PSS1→答水題\n5. 1PSS1→2PSS1→3PSS1→答水題")[0].turns;
  startBattle(st, q.battles[0], 1); const [L, C, R] = st.enemies;
  runTurn(st, H[0]); assert.equal(L.hp + R.hp, 20000, "沒人出手");
  runTurn(st, H[1]); assert.ok(L.dead, "左 的鐵壁被爆擊打破"); // 右 實測剩 15.6%：模擬固定打有利的第一隻，沒有隨機
  assert.deepEqual([...new Set(st.events.filter((e) => e.kind === "damage" && e.turn === 2 && e.tgt?.pos === "左" && e.amount > 1).map((e) => e.src.name))], ["卡多琳‧G‧U"], "鐵壁只有卡多琳打得進去");
  for (const t of [2, 3, 4]) runTurn(st, H[t]);
  assert.ok(st.party.every((u) => !u.dead), "全員存活");
  runTurn(st, parseHands("R1\n1. 答闇題")[0].turns[0]);
  C.hp = 2200000 * 0.612; C.angry = false; C.barrier = {}; // 實測第 7 回合開始時剩 61.2%
  runTurn(st, parseHands("R1\n1. 4PSS2")[0].turns[0]); assert.ok(C.dead, "④SS2 一發收掉 135 萬");
});

// 偶像ω喵 後篇（實測 2026-12-26）：每一關只有一戰，SS 充滿開場。play(隊伍, 任務, 手順) → simulate 的結果
const paradise = (team, quest, text, rand = 1) => {
  const zr = JSON.parse(fs.readFileSync(new URL(`../runs/wiztester-${team}.json`, import.meta.url)));
  return simulate(zr, { cards: { ...db.cards, ...zr.cards }, crystals: db.crystals }, questOf(loadStage("idolcats-2"), quest), parseHands("R1\n" + text).map((b) => b.turns), { rules: { rand } });
};
test("後篇 開場：SS 充滿＝已在傳奇型態、HP 全滿；詛咒 2000 只扣 HP（遊戲畫面的 10 個數字）", () => {
  const r = paradise("purefire", "困難正夢級", "1. 答闇題");
  assert.deepEqual(r.battles[0].start.allies.map((u) => [u.hp, u.atk]), [[6495, 12401], [9515, 8315], [10615, 7971], [5345, 17924], [9465, 8201]]);
});
test("後篇 困難Smile級：沒集火就先打死小怪，王怒、20,000 貫穿全滅（實測輸過一次）；集火中就 1 回合過關（實測）", () => {
  const lost = paradise("purewater", "困難Smile級", "1. 4PSS2→答水題");
  assert.ok(!lost.battles[0].cleared && lost.st.party.every((u) => u.dead), "沒集火：全滅");
  const won = paradise("purewater", "困難Smile級", "1. 4PSS2→答水題集火中");
  assert.ok(won.battles[0].cleared && won.allAlive && won.battles[0].turns.length === 1, "集火中：1 回合、全員存活");
});
test("後篇 困難正夢級：回復反轉中答火題，HP 代價和「回復」先扣全隊，沒有人攻擊就全滅（實測輸過三次）", () => {
  const dead = (r) => !r.battles[0].cleared && r.st.party.every((u) => u.dead);
  for (const rand of [0.9, 1.1]) {
    assert.ok(dead(paradise("purefire", "困難正夢級", "1. 2PSS2→1PSS2→答火題集火右", rand)), `第 1 回合答火題（亂數 ${rand}）`);
    const r = paradise("purefire", "困難正夢級", "1. 2PSS2→1PSS2→答錯集火右\n2. 4PSS2→答火題", rand); // 敵人都只剩 1 滴血，還是輸
    assert.ok(r.battles[0].turns[0].allies.every((u) => u.hp > 0) && dead(r), `第 2 回合答火題（亂數 ${rand}）`);
  }
});
test("後篇 困難正夢級：第 1 回合接著放 4PSS2 壓到 1 滴血再答火題＝1 回合過關、全員存活（實測）", () => {
  for (const rand of [0.9, 1.1]) {
    const r = paradise("purefire", "困難正夢級", "1. 2PSS2→1PSS2→4PSS2→答火題集火右", rand), b = r.battles[0];
    assert.ok(b.cleared && b.turns.length === 1 && r.st.party.every((u) => u.hp > 0), `亂數 ${rand}`);
    // 傷害履歷：1 號 上限 10495，割合 6297、代價 1049、「回復」1049＋1574；戰後 3 人各回復 1049
    assert.equal(Math.round(r.st.party[0].hp), 10495 - 6297 - 1049 - 1049 - 1574 + 3 * 1049);
  }
});
test("後篇 困難Smile級（雷隊）：延遲照樣生效，但引發技能反彈，全隊挨一次貫穿 20,000（實測每人約 9,400）", () => {
  const r = paradise("thunder-cat", "困難Smile級", "1. 2PSS2→4PSS2→答錯"), b = r.battles[0].turns[0];
  assert.deepEqual(b.allies.map((u) => Math.round(u.hp)), [11695, 14215, 15815, 12287, 14665].map((max) => max - 10000)); // 挨反彈時的 HP 上限 − 10,000；敵人這回合都沒行動
  assert.ok(r.st.enemies.every((e) => e.delay === 2) && r.st.warnings.some((w) => w.includes("技能反彈")));
});
test("後篇 困難Smile級（雷隊）：整場實戰重跑——第 24 回合的 HP 差 5% 以內、全員存活過關；怒王延遲醒來第一下就是貫穿", () => {
  const text = fs.readFileSync(new URL("../runs/idolcats-2/困難Smile級-雷-實戰.txt", import.meta.url), "utf8").replace(/^R1\r?\n/, "");
  for (const rand of [0.9, 1.1]) {
    const r = paradise("thunder-cat", "困難Smile級", text, rand), T = r.battles[0].turns;
    [10405, 14715, 14815, 11457, 14665].forEach((hp, i) => assert.ok(Math.abs(T[23].allies[i].hp - hp) < hp * 0.05, `第 ${i + 1} 位 ${T[23].allies[i].hp}`));
    assert.ok(r.battles[0].cleared && r.allAlive);
    if (rand === 0.9) assert.ok(T[26].allies[0].hp - T[27].allies[0].hp > 5000); // 第 28 回合醒來：貫穿 10,000，不是普通攻擊 700（在輸掉的那場量到）
  }
});
test("SS2 充滿後只能放 SS2（實測：面板只剩一個「發動技能」）", () => {
  const r = paradise("purefire", "困難正夢級", "1. 1PSS1→答闇題");
  assert.ok(r.warnings.some((w) => /SS2 已充滿/.test(w)));
});
