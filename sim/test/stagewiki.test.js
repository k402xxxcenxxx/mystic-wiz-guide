import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseStagePage, enemyIds, cardDataInfo, fmtTurn, parseTurn } from "../stagewiki.js";
import { buildParty, startBattle, runTurn } from "../engine.js";

// 維基「活動任務/神龍降臨Ⅱ/關卡資訊Ⅲ」上級那一段（CC-BY-SA）
const wt = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/wiki-stage-dragon.txt"), "utf8");

test("維基關卡資訊 → 關卡 JSON：任務、站位、先制、行動順序、怒、cd", () => {
  const s = parseStagePage(wt, "活動任務/神龍降臨Ⅱ/關卡資訊Ⅲ", { 7451: { name: "雷龍", attr: "雷", race: "龍族" } });
  assert.deepEqual(Object.keys(s.quests), ["上級 發狂的雷龍"]);
  const ids = s.quests["上級 發狂的雷龍"];
  assert.deepEqual(ids.map((id) => s.battles[id].name), ["上級 發狂的雷龍 R1", "上級 發狂的雷龍 R2", "上級 發狂的雷龍 R3", "上級 發狂的雷龍 Boss"]);
  const boss = s.battles[ids[3]].enemies;
  assert.deepEqual(boss.map((e) => e.pos), ["左", "中", "右"]);
  const [left, mid, right] = boss;
  assert.equal(mid.attr, "雷"); assert.equal(mid.hp, 500000); assert.equal(mid.boss, true);
  // 先制技反→毒→全體攻擊↺，憤怒後，先制殘滅大魔術→(全體攻擊→蓄力→全體攻擊)↺
  assert.deepEqual(mid.preemptive, [{ type: "reflect" }]);
  assert.deepEqual(mid.cycle, [[{ type: "allyPoison", value: 1500, turns: 3 }], [{ type: "attackAll", dmg: 2000 }]]);
  assert.deepEqual(mid.anger.cond, { type: "hpBelowPct", value: 50 });
  assert.equal(mid.anger.preemptive[0].type, "note"); // 殘滅大魔術：引擎還沒有
  assert.deepEqual(mid.anger.cycle.map((t) => t[0].type), ["attackAll", "note", "attackAll"]);
  // (連擊*2→全屬盾)↺
  assert.deepEqual(right.cycle.map((t) => t[0].type), ["attack", "attack", "note"]);
  assert.deepEqual(right.cycle[0][0], { type: "attack", dmg: 1000, hits: 3, targets: 3 });
  // cd=2{{初始CD|2}}：第 2 回合起每 2 回合一次
  assert.equal(left.attrGuess, true);
  assert.deepEqual(left.cycle, [[], [{ type: "attackAll", dmg: 1333, note: "火屬性特效" }], []]);
  assert.equal(left.repeatFrom, 1);
  assert.ok(enemyIds(wt).includes("7451"));
  assert.deepEqual(cardDataInfo("{{ Card/Data/{{{data}}}\n|id=2162\n|prop=雷\n|breed=龍族\n|name=迅雷白翼飛龍\n}}"), { name: "迅雷白翼飛龍", attr: "雷", race: "龍族" });
});

test("編輯器行動文字：格式化與解析互逆，看不懂的會報錯", () => {
  for (const line of ["全體攻擊 1500＋中毒 1000", "攻擊 2000 連擊3 對象2", "鐵壁 黃金", "結界 層數2 自身", "封印 回合3 對象3", "變換盤面 火水 回合2", "（待機）", "備註 殘滅大魔術 雷"]) assert.equal(fmtTurn(parseTurn(line)), line);
  assert.throws(() => parseTurn("亂寫"), /看不懂的行動/);
});

test("引擎：敵人單體連擊打前排、封印讓隊友不能放 SS", () => {
  const db = { cards: { 1: { id: 1, name: "甲", short: "甲", attr: ["火"], race: "戰士", base: { hp: 10000, atk: 1000 }, potentials: [], ss1: { name: "s", cd: 1, fx: [] } }, 2: { id: 2, name: "乙", short: "乙", attr: ["火"], race: "戰士", base: { hp: 10000, atk: 1000 }, potentials: [] } }, crystals: {} };
  const st = buildParty({ team: [{ card: 1, pots: 0 }, { card: 2, pots: 0 }] }, db);
  startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "水", hp: 1e9, preemptive: [{ type: "seal", turns: 2, targets: 1 }], cycle: [[{ type: "attack", dmg: 1000, hits: 3 }]] }] }, 1);
  const hp0 = st.party.map((u) => u.hp);
  st.party[0].charge = 9;
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.ok(st.warnings.some((w) => /封印中/.test(w)));
  assert.ok(hp0[0] - st.party[0].hp >= 2999 && st.party[1].hp === hp0[1]);
});

test("維基關卡資訊：「共通小怪」＋各自的 boss 小段 → 多個任務共用小怪", () => {
  const card = (r, hp) => `{{關卡數據/卡片|round=${r}|id=X|hp=${hp}|attack=100|cd=1|note=}}`;
  const wt = ["== 第2章 甲 ==", "=== 共通小怪 ===", "{{關卡數據}}", card(1, 10), card(2, 20), "{{關卡數據/結束}}",
    "=== 2-1 乙 ===", "{{關卡數據}}", card("boss", 30), "{{關卡數據/結束}}", "=== 2-2 丙 ===", "{{關卡數據}}", card("boss", 40), "{{關卡數據/結束}}",
    "== 第3章 丁 ==", "{{關卡數據}}", card(1, 50), card("boss", 60), "{{關卡數據/結束}}"].join("\n");
  const s = parseStagePage(wt, "t");
  assert.deepEqual(Object.keys(s.quests), ["第2章 甲／2-1 乙", "第2章 甲／2-2 丙", "第3章 丁"]);
  const hp = (q) => s.quests[q].map((id) => s.battles[id].enemies[0].hp);
  assert.deepEqual(hp("第2章 甲／2-1 乙"), [10, 20, 30]);
  assert.deepEqual(hp("第2章 甲／2-2 丙"), [10, 20, 40]);
  assert.deepEqual(s.quests["第2章 甲／2-1 乙"].slice(0, 2), s.quests["第2章 甲／2-2 丙"].slice(0, 2)); // 同一份小怪
  assert.deepEqual(hp("第3章 丁"), [50, 60]);
});

test("引擎：答錯＝連鎖歸零、AS 不發動、不加充能", () => {
  const db = { cards: { 1: { id: 1, name: "甲", short: "甲", attr: ["火"], race: "戰士", base: { hp: 10000, atk: 1000 }, potentials: [], as1: { fx: [{ type: "asDamage", target: "single", eff: 100 }] }, ss1: { name: "s", cd: 9, fx: [] } } }, crystals: {} };
  const st = buildParty({ team: [{ card: 1, pots: 0 }] }, db);
  startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "水", hp: 1e9, cycle: [[]] }] }, 1);
  st.chain = 10; const c0 = st.party[0].charge;
  runTurn(st, { ss: [], answer: { color: "火", wrong: true } });
  assert.equal(st.chain, 0); assert.equal(st.enemies[0].hp, 1e9); assert.equal(st.party[0].charge, c0);
});

test("方案比較：每戰回合數、合計、最低 HP、倒下", async () => {
  const { planSummary } = await import("../web/plans.js");
  const s = planSummary({ battles: [
    { index: 1, cleared: true, dead: [], turns: [{ allies: [{ name: "甲", hp: 50, max: 100, dead: false }] }, { allies: [{ name: "甲", hp: 20, max: 100, dead: false }] }] },
    { index: 2, cleared: false, dead: ["乙"], turns: [{ allies: [{ name: "乙", hp: 0, max: 100, dead: true }, { name: "甲", hp: 90, max: 100, dead: false }] }] },
  ] });
  assert.deepEqual(s.battles, [{ index: 1, turns: 2, cleared: true }, { index: 2, turns: 1, cleared: false }]);
  assert.equal(s.total, 3); assert.equal(s.ok, false); assert.deepEqual(s.low, { name: "甲", hp: 20, max: 100 }); assert.deepEqual(s.dead, ["乙"]);
});

test("蛋糕換人：換上幫手、幫手帶蛋糕可換回；候補中不充能、不被打、狀態保留", async () => {
  const { swapToHelper } = await import("../engine.js");
  const cake = { name: "蛋糕", fx: [{ type: "swapToHelper" }], active: true };
  const mk = (id, name) => ({ id, name, short: name, attr: ["火"], race: "戰士", base: { hp: 10000, atk: 1000 }, potentials: [] });
  const db = { cards: { 1: mk(1, "甲"), 2: mk(2, "乙"), 9: mk(9, "幫") }, crystals: { 蛋糕: cake } };
  const st = buildParty({ team: [{ card: 1, pots: 0, crystals: ["蛋糕"] }, { card: 2, pots: 0 }], helper: { card: 9, pots: 0, crystals: ["蛋糕"] } }, db);
  startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "水", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 1000 }]] }] }, 1);
  const a = st.party[0];
  runTurn(st, { ss: [{ pos: 1, swap: true }], answer: { color: "火" } });
  assert.equal(st.party[0].name, "幫");
  const hpA = a.hp, chA = a.charge;
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.equal(a.hp, hpA); assert.equal(a.charge, chA); // 候補中：沒被打、沒充能
  runTurn(st, { ss: [{ pos: 1, swap: true }], answer: { color: "火" } }); // 幫手也帶蛋糕 → 換回
  assert.equal(st.party[0], a);
  runTurn(st, { ss: [{ pos: 2, swap: true }], answer: { color: "火" } }); // 乙沒帶蛋糕
  assert.ok(st.warnings.some((w) => /乙 沒帶換人的結晶/.test(w)));
});
