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
  assert.equal(mid.preemptive[0].type, "reflect"); assert.match(JSON.stringify(mid.preemptive[0].action), /殘滅|3000/);
  assert.deepEqual(mid.cycle, [[{ type: "allyPoison", value: 1500, turns: 3 }], [{ type: "attackAll", dmg: 2000 }]]);
  assert.deepEqual(mid.anger.cond, { type: "hpBelowPct", value: 50 });
  assert.deepEqual(mid.anger.preemptive[0], { type: "allyDot", dmg: 3000, attr: "雷", turns: 3 }); // 殘滅大魔術
  assert.deepEqual(mid.anger.cycle.map((t) => t[0].type), ["attackAll", "charge", "attackAll"]); // 蓄力已有引擎行動
  // (連擊*2→全屬盾)↺
  assert.deepEqual(right.cycle.map((t) => t[0].type), ["attack", "attack", "defense"]);
  assert.deepEqual(right.cycle[2][0], { type: "defense", rate: 25, turns: 3, all: true }); // 全屬盾|25%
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

test("引擎：答錯＝連鎖減半、AS 不發動、不加充能", () => {
  const db = { cards: { 1: { id: 1, name: "甲", short: "甲", attr: ["火"], race: "戰士", base: { hp: 10000, atk: 1000 }, potentials: [], as1: { fx: [{ type: "asDamage", target: "single", eff: 100 }] }, ss1: { name: "s", cd: 9, fx: [] } } }, crystals: {} };
  const st = buildParty({ team: [{ card: 1, pots: 0 }] }, db);
  startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "水", hp: 1e9, cycle: [[]] }] }, 1);
  st.chain = 10; const c0 = st.party[0].charge;
  runTurn(st, { ss: [], answer: { color: "火", wrong: true } });
  assert.equal(st.chain, 5); assert.equal(st.enemies[0].hp, 1e9); assert.equal(st.party[0].charge, c0);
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

// ---------- e3 批敵技：分裂／蓄力／亡者的怨念／盜取／貫穿防禦／奪取結晶／AS 特殊變化／反轉力場／暴亂／AD／類型變化 ----------
import { skillToAction, templates } from "../stagewiki.js";
const mk3 = (id, name, attr = "火", extra = {}) => ({ id, name, short: name, attr: [attr], race: "戰士", base: { hp: 100000, atk: 1000 }, potentials: [], ...extra });
const team3 = (cards, crystals = {}, specs) => buildParty({ team: specs || cards.map((c) => ({ card: c, pots: 0 })) }, { cards: Object.fromEntries(cards.map((c) => [c, mk3(c, "隊" + c, c === 2 ? "水" : "火", { ss1: { name: "s", cd: 9, fx: [] } })])), crystals }, { enemyAffinity: false }); // 只驗單一效果，不算相剋
const foe = (o) => ({ pos: "中", attr: "水", hp: 1e9, cycle: [[]], ...o });
const hpLoss = (u) => 100200 - u.hp; // mana 200
const wk = (s) => skillToAction(templates(s).list[0], { attack: 700 });

test("e3 分裂：先制分裂出同循環的第 2 隻（HP＝來源 HP、當回合不行動、只分裂一次）", () => {
  const st = team3([1]);
  startBattle(st, { name: "t", enemies: [foe({ hp: 5000, preemptive: [{ type: "split" }], cycle: [[{ type: "split" }, { type: "attack", dmg: 1000 }]] })] }, 1);
  assert.equal(st.enemies.length, 2); assert.equal(st.enemies[1].hp, 5000); assert.equal(st.enemies[1].pos, "中分");
  runTurn(st, { ss: [], answer: null });
  assert.equal(hpLoss(st.party[0]), 1000); // 分裂體當回合不行動
  runTurn(st, { ss: [], answer: null });
  assert.equal(st.enemies.length, 2); assert.equal(hpLoss(st.party[0]), 3000);
});

test("e3 蓄力：下一次攻擊 ×倍率，只吃一次", () => {
  const st = team3([1]);
  startBattle(st, { name: "t", enemies: [foe({ cycle: [[{ type: "charge", mult: 300 }], [{ type: "attackAll", dmg: 1000 }], [{ type: "attackAll", dmg: 1000 }]] })] }, 1);
  for (let i = 0; i < 3; i++) runTurn(st, { ss: [], answer: null });
  assert.equal(hpLoss(st.party[0]), 4000);
  assert.deepEqual(wk("{{Monster/Skill|蓄力|200%}}"), { type: "charge", mult: 200 });
});

test("e3 亡者的怨念：打倒越多越痛（perDead）；維基對應", () => {
  const st = team3([1]);
  startBattle(st, { name: "t", enemies: [foe({ cycle: [[{ type: "attackAll", dmg: 1000, perDead: 500 }]] }), foe({ pos: "左" })] }, 1);
  st.enemies[1].dead = true;
  runTurn(st, { ss: [], answer: null });
  assert.equal(hpLoss(st.party[0]), 1500);
  assert.deepEqual(wk("{{Monster/Skill|亡者的怨念|500|attack=1000|target=5}}"), { type: "attackAll", dmg: 1000, perDead: 500 });
});

test("e3 盜取：被盜取的精靈打倒盜取者之前不能放 SS", () => {
  const st = team3([1]);
  startBattle(st, { name: "t", enemies: [foe({ preemptive: [{ type: "ssSteal", dmg: 100 }] }), foe({ pos: "左" })] }, 1);
  assert.equal(hpLoss(st.party[0]), 100);
  st.party[0].charge = 9;
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.ok(st.warnings.some((w) => /盜取/.test(w))); assert.equal(st.party[0].charge, 9);
  st.enemies[0].dead = true;
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.party[0].charge, 0);
  assert.deepEqual(wk("{{Monster/Skill|盜取|attack=800|target=1}}"), { type: "ssSteal", dmg: 800, targets: 1 });
});

test("e3 貫穿防禦攻擊：無視我方減傷與阻隔（單體、全體）", () => {
  const st = team3([1, 2]);
  startBattle(st, { name: "t", enemies: [foe({ cycle: [[{ type: "attack", dmg: 1000 }, { type: "pierceAttack", dmg: 1000 }, { type: "pierceAttackAll", dmg: 1000 }]] })] }, 1);
  st.team.reduces = [{ value: 50, turns: 5 }]; st.team.allyBlock = 5000; st.team.allyBlockTurns = 5; st.team.allyBlockMode = "threshold";
  runTurn(st, { ss: [], answer: null });
  // 前排：一般攻擊被減傷／阻隔吃掉，貫穿單體 1000＋貫穿全體 1000；後排只吃貫穿全體
  assert.equal(hpLoss(st.party[0]), 2000); assert.equal(hpLoss(st.party[1]), 1000);
  assert.deepEqual(wk("{{Monster/Skill|貫穿防禦攻擊|attack=900|target=1}}"), { type: "pierceAttack", dmg: 900 });
  assert.deepEqual(wk("{{Monster/Skill|貫穿防禦攻擊|attack=900|target=5}}"), { type: "pierceAttackAll", dmg: 900 });
});

test("e3 強制奪取潛在結晶：結晶失效，打倒奪取者後恢復", () => {
  const st = team3([1], { 晶: { fx: [], releasable: true } }, [{ card: 1, pots: 0, crystals: ["晶"] }]);
  startBattle(st, { name: "t", enemies: [foe({ preemptive: [{ type: "crystalSteal", dmg: 100, count: 1 }] }), foe({ pos: "左" })] }, 1);
  assert.equal(st.party[0].crystals[0].active, false);
  st.enemies[0].dead = true;
  runTurn(st, { ss: [], answer: null });
  assert.equal(st.party[0].crystals[0].active, true);
  assert.deepEqual(wk("{{Monster/Skill|強制奪取潛在結晶|2|attack=300|target=1}}"), { type: "crystalSteal", dmg: 300, count: 2, targets: 1 });
});

test("e3 AS 特殊變化：依回答秒數扣連鎖／損 HP，答得快不中", () => {
  const run = (time) => {
    const st = team3([1]);
    startBattle(st, { name: "t", enemies: [foe({ preemptive: [{ type: "asSpecial", turns: 2, tiers: [{ sec: 4, effDown: 100 }, { sec: 5, chainDown: 2 }, { sec: 7, hpPct: 10 }] }] })] }, 1);
    st.chain = 10;
    runTurn(st, { ss: [], answer: { color: "火", time } });
    return st;
  };
  let st = run(3); assert.equal(st.chain, 11); assert.equal(hpLoss(st.party[0]), 0);
  st = run(6); assert.equal(st.chain, 9); assert.equal(hpLoss(st.party[0]), 0);
  st = run(8); assert.equal(st.chain, 9); assert.ok(Math.abs(hpLoss(st.party[0]) - 10020) < 1);
  assert.deepEqual(wk("{{Monster/Skill|AS特殊變化|buff_round=3}}"), { type: "asSpecial", turns: 3, tiers: [] });
});

test("e3 反轉力場：對象屬性精靈答對充能 −1、答錯 −2，且不吃技能放電；期滿解除", () => {
  const st = team3([1, 2]);
  startBattle(st, { name: "t", enemies: [foe({ preemptive: [{ type: "reverseField", attrs: ["火"], turns: 1, right: 1, wrong: 2 }], cycle: [[{ type: "skillDischarge" }]] })] }, 1);
  st.party.forEach((u) => { u.charge = 0; });
  const [fire, water] = st.party;
  fire.charge = 5; water.charge = 5;
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.equal(water.charge, 1); // 水：被放電，只剩基本充能
  assert.equal(fire.charge, 5); // 火：不吃放電；基本充能 +1 再被扣 1
  assert.equal(st.team.field, null);
});

test("e3 暴亂：打其他敵人（無視鐵壁）與我方全體（無視減傷／阻隔），之後攻擊力上升", () => {
  const st = team3([1]);
  startBattle(st, { name: "t", enemies: [foe({ pos: "左", hp: 1e6 }), foe({ cycle: [[{ type: "riot", enemyDmg: 500, allyDmg: 1000, atkUp: 50, turns: 2 }, { type: "attackAll", dmg: 1000 }]] })] }, 1);
  st.enemies[0].ironwall = true; st.team.reduces = [{ value: 90, turns: 5 }]; st.team.allyBlock = 99999; st.team.allyBlockTurns = 5; st.team.allyBlockMode = "threshold";
  runTurn(st, { ss: [], answer: null });
  assert.equal(st.enemies[0].hp, 1e6 - 500); assert.equal(st.enemies[1].hp, 1e9);
  assert.equal(hpLoss(st.party[0]), 1000); // 暴亂 1000；全體攻擊被減傷／阻隔吃掉
  assert.equal(st.enemies[1].riotAtk, 50);
  assert.deepEqual(wk("{{Monster/Skill|暴亂|50|attack=1000|buff_round=1}}"), { type: "riot", enemyDmg: 1000, allyDmg: 1000, atkUp: 50, turns: 1 });
});

test("e3 AD 計量表／上升率、類型變化：只記錄、不報未模擬", () => {
  const st = team3([1]);
  startBattle(st, { name: "t", enemies: [foe({ preemptive: [{ type: "adGauge", value: 30 }, { type: "adGauge", value: -10 }, { type: "adRate", pct: 50, turns: 2 }, { type: "typeChange", turns: 3, text: "左上=運動" }] })] }, 1);
  assert.equal(st.ad.pt, 20); assert.equal(st.ad.rate, 50);
  assert.deepEqual([...st.unsupported], []);
  assert.deepEqual(wk("{{Monster/Skill|AD計量表下降|30}}"), { type: "adGauge", value: -30 });
  assert.deepEqual(wk("{{Monster/Skill|AD上升率提升|50|buff_round=3}}"), { type: "adRate", pct: 50, turns: 3 });
  assert.deepEqual(wk("{{Monster/Skill|類型變化|buff_round=3}}"), { type: "typeChange", turns: 3 });
  assert.deepEqual(wk("{{Monster/Skill|反轉力場|火|水|buff_round=6}}"), { type: "reverseField", attrs: ["火", "水"], right: 1, wrong: 2, turns: 6 });
  assert.deepEqual(wk("{{Monster/Skill|分裂}}"), { type: "split" });
});

test("e3 編輯器文字：新行動格式化與解析互逆", () => {
  for (const line of ["分裂", "分裂 5000", "蓄力 200%", "貫穿攻擊 1000 連擊2 對象2", "盜取 800 對象2", "奪取結晶 300 數量2 全體", "AD計量表 30", "AD計量表 -10", "AD上升率 50% 回合3", "AS特殊變化 回合6 4秒:傷害-100 5秒:連鎖-2 7秒:HP-10%", "類型變化 回合3 左上=運動", "類型變化", "反轉力場 火水 回合6 答對-1 答錯-2", "暴亂 敵500 我1000 攻擊上升50% 回合2"]) assert.equal(fmtTurn(parseTurn(line)), line);
  assert.deepEqual(parseTurn("AS特殊變化 回合6 4秒:傷害-100 7秒:HP-10%")[0].tiers, [{ sec: 4, effDown: 100 }, { sec: 7, hpPct: 10 }]);
});

// ---------- 敵方防禦／反擊類行動（e2） ----------
const e2db = { cards: { 1: { id: 1, name: "甲", short: "甲", attr: ["火"], race: "戰士", base: { hp: 100000, atk: 1000 }, potentials: [], as1: { fx: [{ type: "asDamage", target: "single", eff: 100 }] }, ss1: { name: "s", cd: 1, fx: [{ type: "damage", target: "single", attrs: ["火"], pct: 100, hits: 1, ignoreReflect: false }] } } }, crystals: {} };
// 跑幾回合（答題 AS，可加放 SS）：回傳 { st, e（第一隻敵人）, dmg（第一隻敵人掉的 HP）, loss（甲掉的 HP）, losses（每回合） }
function e2run(enemy, { ss = false, turns = 1, extra = [] } = {}) {
  const st = buildParty({ team: [{ card: 1, pots: 0 }] }, e2db);
  startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "火", hp: 1e9, cycle: [[]], ...enemy }, ...extra] }, 1);
  const e = st.enemies[0], a = st.party[0], hp0 = a.hp, losses = [];
  for (let i = 0; i < turns; i++) { const h = a.hp; if (ss) a.charge = 9; runTurn(st, { ss: ss ? [{ pos: 1 }] : [], answer: { color: "火" } }); losses.push(h - a.hp); }
  return { st, e, dmg: 1e9 - e.hp, loss: hp0 - a.hp, losses };
}
const e2pre = (...preemptive) => ({ preemptive });
test("鐵壁防禦：每一下傷害降為 1（不是 0）", () => {
  const r = e2run(e2pre({ type: "ironwall" })); assert.equal(r.dmg, 1);
  assert.equal(e2run(e2pre({ type: "ironwall" }), { ss: true }).dmg, 2); // AS 1 ＋ SS 1
});
test("阻隔傷害：門檻以下的傷害失效；全體阻隔連同伴一起", () => {
  assert.equal(e2run(e2pre({ type: "damageBlock", value: 1e8 })).dmg, 0);
  const r = e2run(e2pre({ type: "damageBlock", value: 1e8, all: true }), { extra: [{ pos: "左", attr: "火", hp: 1e9, cycle: [[]] }] });
  assert.equal(r.st.enemies[1].block, 1e8);
});
test("物理反擊：被 AS 打到才反擊；多重式次數隨被打回合數增加", () => {
  assert.equal(e2run(e2pre({ type: "asCounter", dmg: 500 })).loss, 500);
  assert.equal(e2run(e2pre({ type: "asCounter", dmg: 500 }), { ss: true }).loss, 500); // 每回合只有 AS 觸發，SS 不另外反擊
  const r = e2run(e2pre({ type: "asCounterMulti", dmg: 500 }), { turns: 3 });
  assert.deepEqual(r.losses, [500, 1000, 1500]);
  assert.equal(e2run(e2pre({ type: "asCounter", dmg: 500, turns: 1 }), { turns: 3 }).loss, 500); // 持續 1 回合
});
test("技能反彈：SS 不生效並執行反彈行動；AS 不受影響", () => {
  const base = e2run({}).dmg;
  const r = e2run(e2pre({ type: "reflect", action: { type: "attack", dmg: 700 } }), { ss: true });
  assert.equal(r.loss, 700); assert.equal(r.dmg, base); // 只有 AS 的傷害
  assert.equal(e2run(e2pre({ type: "reflect" }), { ss: true }).loss, 0);
});
test("能力數值重置：解除自身的毒、詛咒、弱化、延遲", () => {
  const st = buildParty({ team: [{ card: 1, pots: 0 }] }, e2db);
  startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "火", hp: 1e9, cycle: [[{ type: "statReset" }]] }] }, 1);
  const e = st.enemies[0]; e.poison = 99; e.weaken = { 火: 50 }; e.weakenTurns = { 火: 3 }; e.curse = { turns: 3, pct: 10, floor: 0, atkDown: 0 };
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.equal(e.poison, 0); assert.equal(e.curse, null); assert.deepEqual(e.weaken, {});
});
test("SS抗性＆AS弱化／AS抗性＆SS弱化：傷害倍率、回合到期", () => {
  const base = e2run({}, { ss: true }).dmg;
  const a = e2run(e2pre({ type: "ssResist", rate: 50, weak: 100, turns: 1 }), { ss: true });
  const b = e2run(e2pre({ type: "asResist", rate: 50, weak: 100, turns: 1 }), { ss: true });
  assert.ok(a.dmg !== base && b.dmg !== base && a.dmg !== b.dmg);
  assert.equal(a.e.ssTaken, 1); // 1 回合後到期
});
test("AS／SS弱化領域：我方攻擊效果值下降，敵方得虛無之瞳", () => {
  const base = e2run({}), as = e2run(e2pre({ type: "asDomain", attr: "火", value: 50, turns: 3 }));
  assert.ok(as.dmg < base.dmg); assert.equal(as.st.team.timed.length, 1); assert.equal(as.st.team.timed[0].after, 2); // 3 回合，先制那回合結束已扣 1
  const ss = e2run(e2pre({ type: "ssDomain", attr: "火", value: 50, turns: 3, all: true }), { ss: true, extra: [{ pos: "左", attr: "火", hp: 1e9, cycle: [[]] }] });
  assert.ok(ss.dmg < e2run({}, { ss: true }).dmg); assert.equal(ss.st.team.timed.length, 2);
});
test("防禦：屬性別減輕；物理（反擊）另算；回合到期", () => {
  const base = e2run({}).dmg;
  assert.ok(Math.abs(e2run(e2pre({ type: "defense", rate: 50, attrs: ["火"] })).dmg - base / 2) < 1);
  assert.equal(e2run(e2pre({ type: "defense", rate: 50, attrs: ["水"] })).dmg, base);
  assert.equal(e2run(e2pre({ type: "defense", rate: 50, phys: true })).dmg, base);
  assert.equal(e2run(e2pre({ type: "defense", rate: 50, turns: 1 })).e.defs.length, 0);
});
test("復甦：被擊倒時回復 HP，每回合次數用完才倒下", () => {
  const r = e2run({ hp: 1, ...e2pre({ type: "resurrect", pct: 50 }) }); assert.equal(r.e.dead, false); assert.equal(r.e.hp, 0.5);
  const r2 = e2run({ hp: 1, ...e2pre({ type: "resurrect", pct: 50 }) }, { ss: true }); assert.equal(r2.e.dead, true); // 同回合第二次擊倒
});
test("屬性結界（實測 ReReChord3 5-1 王）：還沒打破前別的屬性也是 0；打破的那擊不進本體", () => {
  const base = e2run({}).dmg;
  assert.equal(e2run(e2pre({ type: "barrier", mode: "amount", value: 1e12, attrs: ["火"] })).dmg, 0);
  assert.equal(e2run(e2pre({ type: "barrier", mode: "amount", value: 1e12, attrs: ["水"] })).dmg, 0);
  assert.ok(base > 1); assert.equal(e2run(e2pre({ type: "barrier", mode: "amount", value: 1, attrs: ["火"] })).dmg, 0);
});
test("敵方防禦類行動：文字格式互逆、維基招式對應", () => {
  for (const line of ["阻隔 5000 全體 回合2", "物理反擊 800 回合3", "多重式物理反擊 800", "技能反擊", "技能反擊 反彈:攻擊 700", "能力重置", "SS耐性 輕減25% 弱體50% 回合3 全體", "AS耐性 輕減20% 弱體50%", "AS弱化領域 火 100 回合3", "SS弱化領域 火 500 回合3 全體", "防禦 火水 減輕99% 回合98", "防禦 減輕50% 物理", "復甦 50% 每回合2次 等待1", "結界 數值1000 屬性火雷", "結界 層數1 屬性水闇 自身"]) assert.equal(fmtTurn(parseTurn(line)), line);
  const sk = (name, extra = [], named = {}) => skillToAction({ name: "Monster/Skill", pos: [name, ...extra], named });
  assert.deepEqual(sk("全體阻隔", [], { const: "3000" }), { type: "damageBlock", value: 3000, all: true });
  assert.deepEqual(sk("多重式物理反擊", [], { attack: "900", buff_round: "2" }), { type: "asCounterMulti", dmg: 900, turns: 2 });
  assert.deepEqual(sk("SS抗性＆AS弱體化", ["25", "50"], { buff_round: "3" }), { type: "ssResist", rate: 25, weak: 50, turns: 3 });
  assert.deepEqual(sk("AS耐性＆SS弱化", ["20", "50"]), { type: "asResist", rate: 20, weak: 50 });
  assert.deepEqual(sk("SS弱化領域", ["火", "500"], { buff_round: "3", target: "5" }), { type: "ssDomain", attr: "火", value: 500, turns: 3, all: true });
  assert.deepEqual(sk("屬性多重結界", ["水闇", "1"]), { type: "barrier", mode: "layers", value: 1, attrs: ["水", "闇"] });
  assert.deepEqual(sk("防禦", ["火", "99"], { buff_round: "98" }), { type: "defense", rate: 99, attrs: ["火"], turns: 98 });
  assert.deepEqual(sk("能力數值重置"), { type: "statReset" });
  assert.deepEqual(sk("復甦", ["50"]), { type: "resurrect", pct: 50 });
});

// ---------- 敵技 e1：我方狀態類（強制前進、死亡秒針、時間跳躍、回復反轉、封印三種、毒、反轉屬性、重新開始、恐慌吶喊、恐怖、詛咒、法則反轉）----------
const e1Unit = (id, attr, extra = {}) => ({ id, name: "甲乙"[id - 1], short: "甲乙"[id - 1], attr, race: "戰士", base: { hp: 10000, atk: 1000 }, potentials: [], as1: { fx: [{ type: "asDamage", target: "single", eff: 100 }] }, ss1: { name: "s", cd: 5, fx: [] }, ...extra });
// 甲＝火光雙屬性，乙＝水單色；敵人：preemptive（開場先制）／cycle（每回合一組，答題後行動）
function e1St(enemy, units = [e1Unit(1, ["火", "光"]), e1Unit(2, ["水"])], pos = ["中"]) {
  const db = { cards: Object.fromEntries(units.map((c) => [c.id, c])), crystals: {} };
  const st = buildParty({ team: units.map((c) => ({ card: c.id, pots: 0 })) }, db);
  startBattle(st, { name: "t", enemies: pos.map((p) => ({ pos: p, attr: "雷", hp: 1e9, cycle: [[]], ...enemy })) }, 1);
  return st;
}
const e1Turn = (st, t = {}) => runTurn(st, { ss: [], answer: { color: "火" }, ...t });
const maxHpOf = (st, i) => st.party[i].cardHp;

test("敵技：封印／特殊技能封印／答題技能封印 三種各自封對東西", () => {
  const sealed = (what) => { const st = e1St({ cycle: [[{ type: "seal", ...(what ? { what } : {}), turns: 1 }]] }); e1Turn(st); st.party[0].charge = 9; const hp0 = st.enemies[0].hp; e1Turn(st, { ss: [{ pos: 1 }] }); return { ssUsed: st.party[0].charge <= 1, asHit: st.enemies[0].hp < hp0 }; }; // 放過 SS＝充能歸零（再加答對的 1）
  assert.deepEqual(sealed("ss"), { ssUsed: false, asHit: true });
  assert.deepEqual(sealed("as"), { ssUsed: true, asHit: false });
  assert.deepEqual(sealed(), { ssUsed: false, asHit: false });
});

test("敵技：毒有回合數，到期自動解除", () => {
  const st = e1St({ preemptive: [{ type: "allyPoison", value: 100, turns: 2 }] });
  const hp0 = st.party[1].hp;
  e1Turn(st); e1Turn(st); e1Turn(st);
  assert.equal(hp0 - st.party[1].hp, 200); assert.equal(st.party[1].poison, 0);
});

test("敵技：強制前進（效果回合 −N、SS 充能 +N、死亡秒針倒數）與死亡秒針", () => {
  const st = e1St({ preemptive: [{ type: "seal", turns: 3 }, { type: "deathClock", turns: 3, targets: 1 }, { type: "forceAdvance", turns: 2 }] });
  assert.equal(st.party[0].sealed, 2); assert.equal(st.party[0].charge, 2); assert.equal(st.party[0].doom, 1);
  e1Turn(st); // 死亡秒針剩 1 → 這回合結束倒下
  assert.equal(st.party[0].dead, true); assert.equal(st.party[1].dead, false);
  const st2 = e1St({ preemptive: [{ type: "deathClock", turns: 2, targets: 1 }, { type: "forceAdvance", turns: 2 }] });
  assert.equal(st2.party[0].dead, true); // 強制前進讓死亡秒針立刻到
});

test("敵技：時間跳躍推進敵人（毒 5 回合 → 跳 2 加回合經過 → 剩 2）與隊友效果", () => {
  const st = e1St({ cycle: [[{ type: "timeJump", turns: 2, targets: ["enemy", "ally"] }]] });
  st.enemies[0].poison = 1; st.enemies[0].poisonTurns = 5; st.party[1].poison = 1; st.party[1].poisonTurns = 5;
  e1Turn(st);
  assert.equal(st.enemies[0].poisonTurns, 2); assert.equal(st.party[1].poisonTurns, 2);
  const st2 = e1St({ cycle: [[{ type: "timeJump", turns: 2, targets: ["enemy"] }]] }); // 只推敵人：隊友的毒只經過 1 回合
  st2.party[1].poison = 1; st2.party[1].poisonTurns = 5; e1Turn(st2);
  assert.equal(st2.party[1].poisonTurns, 4);
});

test("敵技：回復反轉把回復變傷害，複屬性光／闇不受影響，發動的敵人倒下就停", () => {
  const st = e1St({ preemptive: [{ type: "healReverse" }] });
  st.team.regen = { pct: 10, turns: 9 };
  st.party[0].hp = 5000; st.party[1].hp = 5000;
  e1Turn(st);
  assert.ok(st.party[0].hp > 5000); assert.ok(st.party[1].hp < 5000);
  st.enemies[0].dead = true; const hp = st.party[1].hp;
  st.enemies.push({ ...st.enemies[0], dead: false, pos: "左", hp: 1e9 }); e1Turn(st);
  assert.ok(st.party[1].hp > hp);
});

test("敵技：恐怖依屬性封 SS／AS，直到敵人倒下", () => {
  const st = e1St({ preemptive: [{ type: "fear", attrs: ["水"], seal: "ss" }, { type: "fear", attrs: ["火"], seal: "as" }, { type: "fear", attrs: ["雷"], seal: "ss", hpBelow: 1 }] });
  st.party.forEach((u) => { u.charge = 9; });
  const hp0 = st.enemies[0].hp;
  e1Turn(st, { ss: [{ pos: 1 }, { pos: 2 }] });
  assert.equal(st.party[1].charge, 5); // 乙 SS 被封：沒放成（充能維持滿）
  assert.ok(st.party[0].charge <= 1); // 甲 SS 沒被封：放了
  assert.equal(st.enemies[0].hp, hp0); // 答題色火：甲 AS 被封
  st.enemies[0].dead = true; assert.equal(st.party[1].fearSS.dead, true);
});

test("敵技：反轉屬性互換主複屬性，單色不受影響，到期還原", () => {
  const st = e1St({ preemptive: [{ type: "swapAttr", turns: 2 }] });
  assert.deepEqual(st.party[0].attrs, ["光", "火"]); assert.deepEqual(st.party[1].attrs, ["水"]);
  e1Turn(st); assert.deepEqual(st.party[0].attrs, ["光", "火"]);
  e1Turn(st); e1Turn(st); assert.deepEqual(st.party[0].attrs, ["火", "光"]);
});

test("敵技：重新開始＝復活、HP 全滿、效果清除、充能回開場，連鎖不變", () => {
  const st = e1St({ cycle: [[{ type: "restart" }]] });
  st.party[1].dead = true; st.party[0].poison = 50; st.party[0].statUp = { hp: 9, atk: 9 }; st.party[0].hp = 1; st.party[0].charge = 3;
  e1Turn(st);
  assert.equal(st.party[1].dead, false); assert.equal(st.party[1].hp, maxHpOf(st, 1));
  assert.equal(st.party[0].poison, 0); assert.deepEqual(st.party[0].statUp, { hp: 0, atk: 0 }); assert.equal(st.party[0].hp, maxHpOf(st, 0)); assert.equal(st.party[0].charge, 1); // 開場 0＋回合結束答對 +1
  assert.equal(st.chain, 1);
});

test("敵技：恐慌吶喊不能放 SS；答題攻擊分散到活著的敵人，集火無效（實測 2026-12-26 偶像ω喵 困難絕級）", () => {
  const st = e1St({ cycle: [[{ type: "panicShout" }]] }, undefined, ["左", "右"]);
  e1Turn(st);
  st.party[0].charge = 9; const [l, r] = st.enemies.map((e) => e.hp);
  e1Turn(st, { ss: [{ pos: 1 }], answer: { color: "火", target: "左" } });
  assert.ok(st.warnings.some((w) => /恐慌吶喊中/.test(w)));
  assert.ok(st.enemies[0].hp < l && st.enemies[1].hp < r);
});

test("敵技：詛咒【能力數值】只降能力值，詛咒【解除效果】只解除效果", () => {
  const run = (mode) => { const st = e1St({ cycle: [[{ type: "curse", mode, statDown: 300 }]] }); st.party[0].statUp = { hp: 500, atk: 500 }; e1Turn(st); return st.party[0]; };
  const s = run("stat"), d = run("dispel"), both = run(undefined);
  assert.equal(s.curse, 300); assert.equal(s.statUp.atk, 500);
  assert.equal(d.curse, 0); assert.equal(d.statUp.atk, 0);
  assert.equal(both.curse, 300); assert.equal(both.statUp.atk, 0);
});

test("敵技：法則反轉【能力數值】讓提升變下降、【連鎖】讓連鎖增減逆轉", () => {
  const ss = { ss1: { name: "強化", cd: 1, fx: [{ type: "statUp", atk: 100, hp: 100 }] } };
  const st = e1St({ cycle: [[{ type: "lawReverse", what: "stat" }]] }, [e1Unit(1, ["火"], ss)]);
  e1Turn(st); st.party[0].charge = 9; e1Turn(st, { ss: [{ pos: 1 }] });
  assert.equal(st.party[0].statUp.atk, -100);
  const st2 = e1St({ cycle: [[{ type: "lawReverse", what: "chain" }]] });
  e1Turn(st2); assert.equal(st2.chain, 1); e1Turn(st2); assert.equal(st2.chain, 0); // 答對 +1 變 −1
});

test("敵技：e1 行動的編輯器文字互逆，維基招式名對得上", async () => {
  for (const line of ["中毒 1000 回合3", "特殊技能封印 回合2", "答題技能封印 回合3 對象2", "封印 回合1", "強制前進 2", "死亡秒針 回合3 對象2", "時間跳躍 2", "時間跳躍 3 敵人 領域", "回復反轉", "恐怖 火水 特殊 HP以下5000", "恐怖 答題 HP以上100", "反轉屬性 回合3", "重新開始", "恐慌吶喊 回合2", "法則反轉 能力數值 回合2", "法則反轉 連鎖", "詛咒 能力數值 500", "詛咒 解除效果", "詛咒 500"]) assert.equal(fmtTurn(parseTurn(line)), line);
  const { skillToAction, templates } = await import("../stagewiki.js");
  const sk = (s) => skillToAction(templates(s).list[0]);
  assert.deepEqual(sk("{{Monster/Skill|答題技能封印|target=5|buff_round=3}}"), { type: "seal", what: "as", turns: 3 });
  assert.deepEqual(sk("{{Monster/Skill|技能封印|target=5|buff_round=2}}"), { type: "seal", what: "ss", turns: 2 });
  assert.deepEqual(sk("{{Monster/Skill|封印|target=5|buff_round=2}}"), { type: "seal", turns: 2 });
  assert.deepEqual(sk("{{Monster/Skill|死亡秒針|target=5|buff_round=3}}"), { type: "deathClock", turns: 3 });
  assert.deepEqual(sk("{{Monster/Skill|強制進行|2}}"), { type: "forceAdvance", turns: 2 });
  assert.deepEqual(sk("{{Monster/Skill|時間跳躍|2}}"), { type: "timeJump", turns: 2 });
  assert.deepEqual(sk("{{Monster/Skill|詛咒【解除效果】}}"), { type: "curse", mode: "dispel" });
  assert.deepEqual(sk("{{Monster/Skill|詛咒【能力數值】|800}}"), { type: "curse", mode: "stat", statDown: 800 });
  assert.deepEqual(sk("{{Monster/Skill|法則反轉【連鎖】|buff_round=2}}"), { type: "lawReverse", what: "chain", turns: 2 });
  assert.deepEqual(sk("{{Monster/Skill|反轉法則【數值】|buff_round=2}}"), { type: "lawReverse", what: "stat", turns: 2 });
  assert.deepEqual(["回復翻轉", "反轉屬性", "重新開始", "恐慌吶喊"].map((n) => sk(`{{Monster/Skill|${n}}}`).type), ["healReverse", "swapAttr", "restart", "panicShout"]);
  assert.deepEqual(sk("{{Monster/Skill|恐怖|火|答題技能封印}}"), { type: "fear", seal: "as", attrs: ["火"] });
});

test("狀態圖示：強化精靈＋結晶＝每人 4 條；覆蓋不算；被詛咒解除後回合結束補回再算", async () => {
  const { parseSS } = await import("../skillfx.js");
  const { parsePotential } = await import("../potfx.js");
  const ss = { name: "神器", type: "強化精靈", cd: 1, fx: parseSS("賦予全體隊友持續回復和減輕全屬性傷害的效果4回合（效果值：15、10），並賦予提升攻擊力和HP各400的效果（上限值：4000）").fx };
  const cr = { 謀反: { name: "謀反", active: true, ...parsePotential("謀反的愛莉葉塔星人：特殊技能<強化精靈>的效果之外，再賦予全體隊友持續回復以及攻擊力提升的效果2回合（效果值：5、50）") } };
  const mk = (id, extra = {}) => ({ id, name: "卡" + id, short: "卡" + id, attr: ["水"], race: "神族", base: { hp: 10000, atk: 1000 }, potentials: [], ...extra });
  const db = { cards: { 1: mk(1, { ss1: ss }), 2: mk(2) }, crystals: cr };
  const st = buildParty({ team: [{ card: 1, pots: 0, crystals: ["謀反"] }, { card: 2, pots: 0 }] }, db);
  startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "火", hp: 1e9, cycle: [[], [{ type: "curse", mode: "dispel" }], []] }] }, 1);
  const icons = () => st.counters?.statusIcons || 0;
  st.party[0].charge = 9;
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "水" } }); // T1：放 SS → 每人 4 條（持續回復 15＋5 合一、減傷、能力提升、加攻）
  assert.equal(icons(), 8);
  assert.equal(st.team.regen.pct, 20);
  st.party[0].charge = 9;
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "水" } }); // T2：再放（覆蓋，不算）；敵人詛咒解除 → 回合結束強化精靈補回 → 每人再 4 條
  assert.equal(icons(), 16);
  assert.ok(st.team.reduces.length > 0 && st.party[1].statUp.atk > 0);
});

test("打完整戰的回合：buff 回合數不減、debuff 照減", async () => {
  const { parseSS } = await import("../skillfx.js");
  const mk = (id, extra = {}) => ({ id, name: "卡" + id, short: "卡" + id, attr: ["水"], race: "神族", base: { hp: 10000, atk: 1000 }, potentials: [], ...extra });
  const buff = { name: "強化", cd: 1, fx: [...parseSS("提升全體隊友的攻擊力3回合（效果值：500）").fx, { type: "damage", target: "all", attrs: ["水"], pct: 100, hits: 1 }] };
  const db = { cards: { 1: mk(1, { ss1: buff }), 2: mk(2) }, crystals: {} };
  const st = buildParty({ team: [{ card: 1, pots: 0 }, { card: 2, pots: 0 }] }, db);
  startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "火", hp: 1, cycle: [[]] }] }, 1);
  st.party[0].charge = 9; st.party[1].sealed = 3;
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "水" } }); // SS 打死唯一的敵人
  assert.equal(st.team.buffs[0].turns, 3);
  assert.equal(st.party[1].sealed, 2);
});

test("L 狀態的 EX-AS 精靈上不了 SS 給的狀態（減傷），其他隊友照吃", async () => {
  const { parseSS } = await import("../skillfx.js");
  const mk = (id, extra = {}) => ({ id, name: "卡" + id, short: "卡" + id, attr: ["水"], race: "神族", base: { hp: 100000, atk: 1000 }, potentials: [], ...extra });
  const db = { cards: { 1: mk(1, { ss1: { name: "減傷", cd: 1, fx: parseSS("賦予全體隊友減輕全屬性傷害的效果3回合（效果值：50）").fx } }), 2: mk(2) }, crystals: {} };
  const st = buildParty({ team: [{ card: 1, pots: 0 }, { card: 2, pots: 0 }] }, db, { enemyAffinity: false });
  startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "火", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 10000 }]] }] }, 1);
  st.party[0].charge = 9; st.party[1].inL = st.party[1].exas = true;
  const hp0 = st.party.map((u) => u.hp);
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(hp0[0] - st.party[0].hp, 5000);
  assert.equal(hp0[1] - st.party[1].hp, 10000);
  st.party[1].exas = false; st.party[1].inL = true; // 一般模式進 L：照吃（實測：偶像ω喵 絕級 塔妲）
  const hp1 = st.party[1].hp;
  runTurn(st, { ss: [], answer: null });
  assert.equal(hp1 - st.party[1].hp, 5000);
});

// ---------- H1：單體 SS 預設目標／資產魔法手動／變身 ----------
test("單體 SS 預設目標：挑釁 > 手順集火 > 被剋制者中 HP 最少 > HP 最少", () => {
  const mk = (id, extra = {}) => ({ id, name: "卡" + id, short: "卡" + id, attr: ["火"], race: "戰士", base: { hp: 100000, atk: 1000 }, potentials: [], ...extra });
  const ss = { name: "單", cd: 1, fx: [{ type: "damage", target: "single", attrs: ["火"], pct: 100, hits: 1 }] };
  const db = { cards: { 1: mk(1, { ss1: ss }) }, crystals: {} };
  const run = (answer, foes) => { const st = buildParty({ team: [{ card: 1, pots: 0 }] }, db); startBattle(st, { name: "t", enemies: foes }, 1); st.party[0].charge = 9; runTurn(st, { ss: [{ pos: 1 }], answer }); return st.enemies.map((e) => e.hp < e.maxHp); };
  const foes = () => [{ pos: "左", attr: "水", hp: 1e6, cycle: [[]] }, { pos: "中", attr: "雷", hp: 9e6, cycle: [[]] }, { pos: "右", attr: "雷", hp: 5e6, cycle: [[]] }];
  assert.deepEqual(run(null, foes()), [false, false, true], "火剋雷：雷裡 HP 最少的右");
  assert.deepEqual(run({ target: "中" }, foes()), [false, true, false], "手順集火優先");
  assert.deepEqual(run(null, foes().map((e) => ({ ...e, attr: "水" }))), [true, false, false], "沒有被剋制者：HP 最少");
  const t = foes(); t[1].taunt = 3;
  assert.deepEqual(run({ target: "右" }, t), [false, true, false], "挑釁最優先");
});

test("資產魔法：達成後燈亮、手順「NP資產魔法」才施放、施放後重新累積", async () => {
  const { parseTurn, formatTurn } = await import("../notation.js");
  assert.deepEqual(parseTurn("2P資產魔法→答題").ss, [{ pos: 2, asset: true }]);
  assert.equal(formatTurn(parseTurn("2P資產魔法")), "2P資產魔法");
  const { parsePotential, setAssetMagic } = await import("../potfx.js");
  setAssetMagic({ 99: { cond: "達成「正確答題2次」", ss: "賦予我方全體提升能力數值效果（攻擊力＆HP：100、上限值：1000）", name: "魔" } });
  const pot = parsePotential("資產魔法：詳細敘述請見[[資產魔法]]頁面", { cardId: 99 });
  assert.equal(pot.fx[0].manual, true);
  const db = { cards: { 1: { id: 99, name: "甲", short: "甲", attr: ["火"], race: "戰士", base: { hp: 100000, atk: 1000 }, potentials: [pot], ss1: { name: "s", cd: 99, fx: [] } } }, crystals: {} };
  const st = buildParty({ team: [{ card: 1, pots: 1 }] }, db);
  startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "水", hp: 1e9, cycle: [[]] }] }, 1);
  runTurn(st, { ss: [], answer: { color: "火" } });
  const u = st.party[0];
  assert.ok(!u.assetReady);
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.ok(u.assetReady, "2 題後燈亮");
  assert.equal(u.statUp.atk, 0, "沒有自動施放");
  runTurn(st, { ss: [{ pos: 1, asset: true }], answer: { color: "火" } });
  assert.ok(!u.assetReady); assert.ok(u.statUp.atk > 0);
  const snap = runTurn(st, { ss: [{ pos: 1, asset: true }], answer: { color: "火" } });
  assert.ok(st.warnings.some((w) => /資產魔法還沒達成/.test(w)));
  assert.equal(snap.allies[0].asset.need, 2);
});

test("單挑：達成後只燈亮，手順「NP單挑」才進入決鬥，對象＝集火的敵人（玩家確認 2026-12-31）", async () => {
  const { parseTurn, formatTurn } = await import("../notation.js");
  assert.equal(formatTurn(parseTurn("3P單挑")), "3P單挑");
  const { parsePotential } = await import("../potfx.js");
  const pot = parsePotential("單挑**：【條件】「正確答題1次」達成1次/【效果】無視技能反彈，與敵方單體進入決鬥狀態，並賦予自己減輕全屬性傷害與持續回復的效果（效果值：30、60）（持續至自己或對方其中一方被打倒為止）");
  const db = { cards: { 1: { id: 1, name: "甲", short: "甲", attr: ["火"], race: "戰士", base: { hp: 100000, atk: 1 }, potentials: [pot], ss1: { name: "s", cd: 99, fx: [] } } }, crystals: {} };
  const st = buildParty({ team: [{ card: 1, pots: 1 }] }, db);
  startBattle(st, { name: "t", enemies: ["左", "右"].map((pos) => ({ pos, attr: "水", hp: 1e9, cycle: [[]] })) }, 1);
  const go = (s) => { const t = parseTurn(s); t.answer.color ??= "火"; if (/單挑/.test(s)) t.answer.target = "右"; runTurn(st, t); };
  const u = st.party[0];
  go("1P單挑→答題"); assert.ok(st.warnings.some((w) => /單挑還沒達成/.test(w)));
  go("答題"); assert.ok(u.assetReady); assert.ok(!u.duelE, "沒有自動發動");
  go("1P資產魔法→答題"); assert.ok(!u.duelE, "資產魔法指令放不出單挑");
  go("1P單挑→答題"); assert.equal(u.duelE.pos, "右");
});

test("ARES 困難 4-2：全火不怒；主屬性火 ≤4 名就怒；維基寫法轉得出來", async () => {
  const { loadStage } = await import("../load-node.js"); const { questOf, simulate } = await import("../engine.js"); const { templates, enemyFromCard } = await import("../stagewiki.js");
  const q = questOf(loadStage("ares-blazing-hard-4-2"), "4-2"), card = (id, attr) => ({ id, name: "卡" + id, short: "卡" + id, attr: [attr], race: "戰士", base: { hp: 1e6, atk: 1 }, potentials: [], as1: { fx: [] } });
  const db = { cards: { 1: card(1, "火"), 2: card(2, "水") }, crystals: {} }, go = (ids) => simulate({ team: ids.map((card) => ({ card, pots: 0 })) }, db, q, [[{ ss: [], answer: { color: "火" } }]]).battles[0].turns[0].enemies[0].angry;
  const { fmtTurn, parseTurn } = await import("../stagewiki.js"), w = q.battles[0].enemies[0];
  for (const t of [[w.preemptive[2]], w.cycle[1], w.anger.preemptive]) assert.deepEqual(parseTurn(fmtTurn(t)), t); // 關卡編輯器文字格式來回不變
  assert.equal(go([1, 1, 1, 1, 1]), false); assert.equal(go([1, 1, 1, 1, 2]), true);
  const e = enemyFromCard(templates("{{關卡數據/卡片|hp=1|cd=1|note={{Monster/Skill|先制|{{Monster/Skill|防護牆|100}}}}{{Monster/Skill|憤怒|隊伍中主屬性為火的卡片≦4|buff_round=∞}}}}").list[0]);
  assert.deepEqual(e.anger?.cond, { type: "mainAttrAtMost", attr: "火", value: 4 });
});

test("刻印「強敵出現」：有 boss:true 的敵人就在開戰時算", () => {
  const db = { cards: { 1: { id: 1, name: "甲", short: "甲", attr: ["火"], race: "戰士", base: { hp: 1000, atk: 1 }, potentials: [{ fx: [{ type: "onBossEnter", fx: [{ type: "chargeTeam", value: 999 }] }] }], ss1: { name: "s", cd: 5, fx: [] } } }, crystals: {} };
  const st = buildParty({ team: [{ card: 1, pots: 1 }] }, db);
  startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "水", hp: 1e9, boss: true, cycle: [[]] }] }, 1);
  assert.equal(st.party[0].charge, 5);
  const st2 = buildParty({ team: [{ card: 1, pots: 1 }] }, db);
  startBattle(st2, { name: "t", enemies: [{ pos: "中", attr: "水", hp: 1e9, cycle: [[]] }] }, 1);
  assert.equal(st2.party[0].charge, 0);
});

test("變身：L 狀態＋form2 才能 NP變身，換成 form2 的能力，解除要先解答 1 題，之後等 1 回合", async () => {
  const { parsePotential } = await import("../potfx.js");
  const { parseTurn, formatTurn } = await import("../notation.js");
  assert.deepEqual(parseTurn("3P變身").ss, [{ pos: 3, transform: true }]);
  assert.equal(formatTurn({ ss: [{ pos: 3, transform: true }], answer: { implicit: true } }), "3P變身");
  const tp = parsePotential("變身：傳奇型態時可任意變身，並使能力變化（解答1題後可任意解除變身，解除變身後無法立刻變身）", { isL: true });
  assert.deepEqual(tp.fx, [{ type: "transform" }]);
  const form2 = { id: "1-2", name: "乙", short: "乙", attr: ["水"], race: "戰士", base: { hp: 200000, atk: 5000 }, potentials: [], ss1: { name: "s2", cd: 3, fx: [] } };
  const db = { cards: { 1: { id: 1, name: "甲", short: "甲", attr: ["火"], race: "戰士", base: { hp: 100000, atk: 1000 }, potentials: [], lPotentials: [tp], ss1: { name: "s", cd: 5, fx: [] }, form2 } }, crystals: {} };
  const st = buildParty({ team: [{ card: 1, pots: 0 }] }, db);
  startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "水", hp: 1e9, cycle: [[]] }] }, 1);
  const u = st.party[0], T = { ss: [{ pos: 1, transform: true }], answer: { color: "火" } };
  runTurn(st, T);
  assert.ok(!u.transformed && st.warnings.some((w) => /要在傳奇型態才能變身/.test(w)));
  u.inL = true; u.hp = u.hp / 2; const r = u.hp / 100200;
  runTurn(st, { ss: [{ pos: 1, transform: true }], answer: null });
  assert.ok(u.transformed); assert.equal(u.card, form2); assert.deepEqual(u.attrs, ["水"]);
  assert.equal(u.cardHp, 200200); assert.ok(Math.abs(u.hp / 200200 - r) < 1e-9, "HP 依比例");
  runTurn(st, { ss: [{ pos: 1, transform: true }], answer: null }); // 還沒解答過
  assert.ok(u.transformed);
  runTurn(st, { ss: [], answer: { color: "水" } });
  runTurn(st, { ss: [{ pos: 1, transform: true }], answer: null });
  assert.ok(!u.transformed && u.card.id === 1);
  u.inL = true;
  runTurn(st, { ss: [{ pos: 1, transform: true }], answer: null }); // 解除的回合結束後已過 1 回合，這回合可再變
  assert.ok(u.transformed);
});
test("維基對應：詛咒寫 hp=N 讀得到數值；技能反擊保留被反彈時的行動", () => {
  const act = (s) => skillToAction(templates(s).list[0]);
  assert.deepEqual(act("{{Monster/Skill|詛咒|hp=1000|buff_round=2}}"), { type: "curse", statDown: 1000 });
  assert.deepEqual(act("{{Monster/Skill|技能反擊|{{Monster/Skill|答題技能封印|target=3|buff_round=4}}|buff_round=100}}"), { type: "reflect", action: { type: "seal", what: "as", turns: 4, targets: 3 } });
  assert.deepEqual(act("{{Monster/Skill|技能反擊|buff_round=100}}"), { type: "reflect" });
});
