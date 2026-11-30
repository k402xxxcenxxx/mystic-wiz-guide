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
  assert.deepEqual(mid.anger.cycle.map((t) => t[0].type), ["attackAll", "charge", "attackAll"]); // 蓄力已有引擎行動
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

// ---------- e3 批敵技：分裂／蓄力／亡者的怨念／盜取／貫穿防禦／奪取結晶／AS 特殊變化／反轉力場／暴亂／AD／類型變化 ----------
import { skillToAction, templates } from "../stagewiki.js";
const mk3 = (id, name, attr = "火", extra = {}) => ({ id, name, short: name, attr: [attr], race: "戰士", base: { hp: 100000, atk: 1000 }, potentials: [], ...extra });
const team3 = (cards, crystals = {}, specs) => buildParty({ team: specs || cards.map((c) => ({ card: c, pots: 0 })) }, { cards: Object.fromEntries(cards.map((c) => [c, mk3(c, "隊" + c, c === 2 ? "水" : "火", { ss1: { name: "s", cd: 9, fx: [] } })])), crystals });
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
