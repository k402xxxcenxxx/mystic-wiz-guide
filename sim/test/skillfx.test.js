// 技能解析：用維基快照的原文，結果要跟手建（已實測）的 cards.json 一致；再加上幾個新效果的引擎小測試。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseSS, parseAS } from "../skillfx.js";
import { parsePotential } from "../potfx.js";
import { buildParty, startBattle, runTurn, maxHp } from "../engine.js";
import { loadDb, SIM_ROOT } from "../load-node.js";

const db = loadDb();
// 維基快照不進 repo；沒有快照時（先跑 node sim/tools/wiki-snapshot.js）跳過用到原文的測試
const SNAP = fs.existsSync(path.join(SIM_ROOT, "data/wiki/ss.json"));
const W = (f) => (SNAP ? JSON.parse(fs.readFileSync(path.join(SIM_ROOT, "data/wiki", f + ".json"), "utf8")) : {});
const ss = W("ss"), ss2 = W("ss2"), as = W("as");
const snapTest = (name, fn) => test(name, { skip: !SNAP && "沒有維基快照（node sim/tools/wiki-snapshot.js）" }, fn);
const norm = (fx) => JSON.parse(JSON.stringify(fx, (k, v) => (k === "ignoreReflect" || k === "target" && v === "all" || k === "hits" && v === 1 ? undefined : v)));
const same = (got, want, msg) => assert.deepEqual(norm(got), norm(want), msg);

// 卡片 → 技能名（維基 Card/Data）
const NAMES = {
  15359: { ss1: "Fulgratio Astri", ss2: "Fulgratio Astri", as1: "Fulgor Cruentus" },
  15375: { ss1: "想影pureness", ss2: "想影pureness" },
  13395: { ss1: "震撼、感動心靈之物", ss2: "震撼、感動心靈之物" },
  14208: { ss1: "神聖彩虹的帶釘球棒", ss2: "神聖彩虹的帶釘球棒" },
  14979: { ss1: "血鬥sinless", ss2: "血鬥sinless", as1: "人外魔裝限定顯現" },
};

for (const [id, names] of Object.entries(NAMES)) {
  const card = db.cards[id];
  snapTest(`${card.short}：維基 SS 原文解析＝手建資料`, () => {
    for (const k of ["ss1", "ss2"]) {
      const src = (k === "ss1" ? ss : ss2)[names[k]];
      const r = parseSS(src.info, { type: src.type });
      assert.equal(r.status, "full", `${k} 有沒解析到的：${r.rest}`);
      same(r.fx, card[k].fx, `${k} ${src.type}`);
    }
  });
}

snapTest("幫手 AS1：依連鎖數傷害＋依屬性數回復", () => {
  const r = parseAS(as["Fulgor Cruentus"].info);
  assert.equal(r.status, "full", r.rest);
  same(r.fx.filter((f) => f.type === "asHeal"), db.cards[15359].as1.fx.filter((f) => f.type === "asHeal"));
  same(r.fx.find((f) => f.type === "asDamage").eff, db.cards[15359].as1.fx.find((f) => f.type === "asDamage").eff);
});

test("常見句型", () => {
  const d = parseSS("無視技能反彈給予敵方全體火屬性傷害（效果值：800），並給予雷、光屬性敵方特效傷害（效果值：900）；剩餘HP在20%以下時再加重傷害（效果值：2200）");
  assert.equal(d.status, "full", d.rest);
  assert.deepEqual(d.fx[0].special, { attrs: ["雷", "光"], except: false, eff: 900 });
  assert.deepEqual(d.fx[0].extra, [{ cond: { hpBelow: 20 }, value: 2200 }]);
  const p = parseSS("賦予問題類型增加連鎖數的效果（效果值：1），問題類型擁有2種顏色以上時又再提升（效果值：4），3種顏色以上時又再提升（效果值：10）");
  assert.deepEqual(p.fx, [{ type: "panelSpecial", c1: { chain: 1 }, c2: { chain: 5 }, c3: { chain: 15 } }]);
  const a = parseAS("對水屬性敵方單體發動特攻5連擊（效果值：250），20連鎖時又再提升（效果值：1000）");
  assert.equal(a.status, "full", a.rest);
  assert.deepEqual(parsePotential("秘技超結晶【大魔術】：特殊技能「大魔術」的效果值上升400點").fx, [{ type: "ssBoost", skills: ["大魔術"], value: 400 }]);
});

// 引擎：用一張假卡測新效果
function rig(ss1) {
  const card = { id: 1, name: "測試", short: "測試", attr: ["火"], base: { hp: 10000, atk: 10000 }, potentials: [], ss1: { name: "測試 SS", cd: 1, ...ss1 } };
  const cards = { 1: card };
  const st = buildParty({ team: [{ card: 1, pots: 0 }] }, { cards, crystals: {} });
  startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "雷", hp: 1e9 }, { pos: "左", attr: "水", hp: 1e9 }] }, 1);
  st.party[0].charge = 1;
  return st;
}
test("引擎：特效大魔術對符合屬性的敵人加效果值並 +100", () => {
  const st = rig({ type: "特效大魔術(全體)", fx: parseSS("給予敵方全體火屬性傷害（效果值：400），並給予雷屬性敵方特效傷害（效果值：1000）").fx });
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  const [mid, left] = st.enemies;
  // 中（雷）：(400+1000+100)% × 火打雷 1.5 ；左（水）：(400+100)% × 火打水 0.5
  assert.equal(1e9 - mid.hp, 10200 * 15 * 1.5);
  assert.equal(1e9 - left.hp, 10200 * 5 * 0.5);
});
test("引擎：回復、延遲、毒", () => {
  const st = rig({ fx: parseSS("使攻擊延遲3回合，並回復全體隊友的HP（效果值：50）").fx });
  st.enemies[0].cycle = [[{ type: "attackAll", dmg: 1000 }]];
  st.party[0].hp = 100;
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.ok(st.party[0].hp > 100 + maxHp(st, st.party[0]) * 0.49, "回 50%");
  assert.equal(st.enemies[0].delay, 2, "延遲 3 回合，這回合已用掉 1");
  const st2 = rig({ fx: parseSS("給予敵方全體毒攻擊傷害3回合（效果值：5000）").fx });
  runTurn(st2, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st2.enemies[0].hp, 1e9 - 5000);
});

// ---------- 機制類（2026-11-30）----------
function team(cards, enemies = [{ pos: "中", attr: "雷", hp: 1e9 }]) {
  const db = { cards: {}, crystals: {} };
  cards.forEach((c, i) => { db.cards[i + 1] = { id: i + 1, name: "卡" + (i + 1), short: "卡" + (i + 1), attr: ["火"], race: "戰士", base: { hp: 10000, atk: 10000 }, potentials: [], ...c }; });
  const st = buildParty({ team: cards.map((_, i) => ({ card: i + 1, pots: 0 })) }, db);
  startBattle(st, { name: "t", enemies }, 1);
  st.party.forEach((u) => { u.charge = 9; });
  return st;
}
const dealt = (st) => 1e9 - st.enemies[0].hp;
const asOnly = { as1: { fx: parseAS("提升給予敵方單體的傷害（效果值：100）").fx } };

test("引擎：AS 倍率強化依同屬性精靈數放大（上限 3 倍、5 隻＝3 倍）", () => {
  const base = team(Array(5).fill(asOnly));
  runTurn(base, { ss: [], answer: { color: "火" } });
  const st = team([{ ...asOnly, ss1: { name: "倍率", cd: 1, fx: parseSS("隊伍中＜主屬性：火、複屬性：不限＞精靈的AS攻擊倍率提升5回合，火屬性的精靈越多則又再提升（上限值：3倍）").fx } }, ...Array(4).fill(asOnly)]);
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.ok(Math.abs(dealt(st) / dealt(base) - 3) < 1e-9);
});
test("引擎：雙重 AS 讓 AS 多打一次", () => {
  const base = team([asOnly]);
  runTurn(base, { ss: [], answer: { color: "火" } });
  const st = team([{ ...asOnly, ss1: { name: "雙重", cd: 1, fx: parseSS("隊伍中＜主屬性：火、複屬性：不限＞精靈的AS攻擊次數+1效果持續3回合").fx } }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.ok(Math.abs(dealt(st) / dealt(base) - 2) < 1e-9);
});
test("引擎：虛無之瞳 N 回合後秒殺，Boss 無效", () => {
  const ss1 = { name: "虛無", cd: 1, fx: parseSS("1回合後使敵方單體化為虛無（對部分敵方無效）").fx };
  const st = team([{ ss1 }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.enemies[0].dead, true);
  const st2 = team([{ ss1 }], [{ pos: "中", attr: "雷", hp: 1e9, boss: true }]);
  runTurn(st2, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st2.enemies[0].dead, false);
});
test("引擎：咒印降低敵人攻擊與偷竊、回合結束比例傷害到下限為止", () => {
  const fx = parseSS("咒印（攻擊力下降：20%、傷害：10%，下限值：HP95%，持續回合數：3）").fx;
  assert.deepEqual(fx, [{ type: "enemyCurse", atkDown: 20, pct: 10, floor: 95, turns: 3 }]);
  const st = team([{ ss1: { name: "咒印", cd: 1, fx } }], [{ pos: "中", attr: "無", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 1000 }]] }]);
  st.rules.rand = () => 1;
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.enemies[0].hp, 0.95e9, "比例傷害 10% 被下限 95% 擋住");
  assert.ok(st.log.some((l) => l.msg.includes("全體 800")), "攻擊 1000 × 0.8");
});
test("引擎：物理反擊在被打時反擊攻擊者", () => {
  const st = team([{ ss1: { name: "反擊", cd: 1, fx: parseSS("技能反擊待機3回合，且物理反擊時加重傷害（效果值：300）").fx } }], [{ pos: "中", attr: "無", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 100 }]] }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(dealt(st), 10200 * 4); // ATK（含瑪那 200）× (100+300)%
});
test("引擎：技能複製重放隊友上一個 SS", () => {
  const st = team([{ ss1: { name: "大魔術", cd: 1, fx: parseSS("給予敵方全體火屬性傷害（效果值：100）").fx } }, { ss1: { name: "複製", cd: 1, fx: parseSS("發動隊友前一次發動的特殊技能").fx } }], [{ pos: "中", attr: "無", hp: 1e9 }]);
  runTurn(st, { ss: [{ pos: 1 }, { pos: 2 }], answer: null });
  assert.equal(dealt(st), 10200 * 2);
});
test("引擎：統一強化依同屬性精靈數（5 隻＝上限）、融合強化依屬性數", () => {
  const st = team(Array(5).fill({ ss1: { name: "統一", cd: 1, fx: parseSS("隊伍中「主屬性：火、複屬性：雷」精靈越多，賦予「主屬性：火、複屬性：雷」全體隊友提升能力數值的效果（攻擊力＆HP：3000）（上限值：3000）").fx } }).map((c) => ({ ...c, attr: ["火", "雷"] })));
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.party[0].statUp.atk, 3000);
  const st2 = team([{ ss1: { name: "融合", cd: 1, fx: parseSS("隊伍中精靈持有的屬性越多，提升火屬性隊友越多攻擊力和HP的能力數值（上限值：3500、4000）").fx } }]);
  runTurn(st2, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st2.party[0].statUp.hp, 4000 * 0.1); // 只有 1 種屬性 → 10%
});
// 不出手的單屬性隊友（AS 沒有攻擊的精靈答對時也會普通攻擊，所以用不同屬性讓牠不發動）
const idle = { attr: ["水"] };
test("引擎：悲嘆的憤怒依倒下隊友數、吸收依傷害回血", () => {
  const grief = { as1: { fx: parseAS("依照無法戰鬥的夥伴數巨幅提升攻擊力 [x130%]").fx } };
  const a = team([grief, idle]); runTurn(a, { ss: [], answer: { color: "火" } });
  const b = team([grief, idle]); b.party[1].dead = true; runTurn(b, { ss: [], answer: { color: "火" } });
  assert.ok(Math.abs(dealt(b) / dealt(a) - 1.3) < 1e-9);
  const c = team([{ as1: { fx: parseAS("吸收敵人特大量HP（效果值：27）").fx } }]);
  c.party[0].hp = 1;
  runTurn(c, { ss: [], answer: { color: "火" } });
  assert.ok(c.party[0].hp > 1);
});

test("引擎：AS 句型變體——句中連鎖條件、擁有複屬性再提升、單屬性越多越強", () => {
  const buff = { as1: { fx: parseAS("7連鎖時提升全體隊友的攻擊力（效果值：100），擁有複屬性的精靈又再提升（效果值：100）").fx } };
  const hit = { as1: { fx: parseAS("提升給予敵方單體的傷害（效果值：100）").fx }, attr: ["火", "水"] };
  // 句型解析的檢查：打開「攻擊力提升加到 AS」（預設關，塔 2、3 實測沒加）
  const on = (st) => { st.rules = { ...st.rules, teamAtkBuffToAS: true, normalAttackEff: 0 }; return st; };
  const low = on(team([buff, hit])); low.chain = 0; runTurn(low, { ss: [], answer: { color: "火" } });
  const high = on(team([buff, hit])); high.chain = 10; runTurn(high, { ss: [], answer: { color: "火" } });
  // 連鎖 ≥7 時：隊友 +100，再加複屬性 +100 → 效果值 100 → 300；連鎖倍率另計
  assert.ok(Math.abs(dealt(high) / dealt(low) - (400 / 200) * (1.11 / 1.01)) < 1e-9);
  const pure = { as1: { fx: parseAS("提升給予敵方單體的傷害（效果值：100），隊伍中單屬性的精靈越多則再加重傷害（效果值：50）（上限：5階段）").fx } };
  const p = team([pure, idle, idle]); p.chain = 0; runTurn(p, { ss: [], answer: { color: "火" } });
  const base = team([{ as1: { fx: parseAS("提升給予敵方單體的傷害（效果值：100）").fx } }, idle, idle]); base.chain = 0; runTurn(base, { ss: [], answer: { color: "火" } });
  assert.ok(Math.abs(dealt(p) / dealt(base) - 350 / 200) < 1e-9); // 3 隻單屬性 × 50
});

test("融合大魔術：文字只寫上限 3500，實測 5 屬性 ≈ ATK×4000%（基本 500）", () => {
  const d = parseSS("無視技能反彈給予敵方全體雷屬性傷害，隊伍中精靈持有的屬性越多則再加重傷害（上限值：5屬性3500）").fx[0];
  assert.equal(d.pct + d.extraByAttrs, 4000);
});

// ---------- 覆蓋率提升（2026-12-11）：維基原文 → fx；每條新規則至少一個斷言 ----------
const asFx = (t) => { const r = parseAS(t); assert.equal(r.status, "full", `${t} → ${r.rest}`); return r.fx; };
const ssFx = (t) => { const r = parseSS(t); assert.equal(r.status, "full", `${t} → ${r.rest}`); return r.fx; };

test("AS 覆蓋：回復＋並提升攻擊力（同對象）、隊長再減輕", () => {
  const a = asFx("回復水屬性隊友的HP（效果值：5），並提升攻擊力（效果值：30），複屬性為光屬性時又再提升（效果值：50）");
  assert.deepEqual(a[1], { type: "asTeamBuff", value: 30, filter: { attrs: ["水"] }, subBonus: { attr: "光", except: false, value: 50 } });
  const b = asFx("回復全體隊友的HP（效果值：11），並減輕5％全屬性傷害，若為隊長時再減輕5%");
  assert.deepEqual(b[2], { type: "asPartyReduce", value: 10, stages: 1, cap: 10, cond: { leader: true } });
});
test("AS 覆蓋：敵方種族／自己種族加成、進一步提升、範圍、方括號、頓號分段", () => {
  assert.deepEqual(asFx("4連鎖時可提升給予敵方的傷害（效果值：300），敵方若為天使或魔族時又再提升（效果值：350）")[0].raceSpecial, { races: ["天使", "魔族"], eff: 350 });
  assert.deepEqual(asFx("提升雷屬性隊友的攻擊力（效果值：30），若為神族或術士時又再提升（效果值：60）")[0].raceBonus, { races: ["神族", "術士"], eff: 60 });
  assert.deepEqual(asFx("提升給予敵方單體的傷害（效果值：500），10連鎖時又再提升（效果值：500），20連鎖時又再進一步提升（效果值：500）")[0].eff, { byChain: [[0, 500], [10, 1000], [20, 1500]] });
  assert.deepEqual(asFx("連續攻擊敵方單體3次 [共 120~150% ?]")[0], { type: "asDamage", target: "single", eff: 50, hits: 3 });
  assert.deepEqual(asFx("大幅提升水屬性隊友的攻擊力 [+20% ?]")[0], { type: "asTeamBuff", value: 20, filter: { attrs: ["水"] } });
  assert.deepEqual(asFx("依照連鎖數連續攻擊敵方單體5次（效果值：100、10ch以上：800、20ch以上：1500）")[0].eff, { byChain: [[0, 100], [10, 800], [20, 1500]] });
  assert.deepEqual(asFx("3連鎖且問題類型擁有2種顏色，可提升給予敵方的傷害（效果值：200）；擁有3種顏色時又再提升（效果值：100）")[0], { type: "asDamage", target: "single", eff: 200, cond: { chainAtLeast: 3, colorsAtLeast: 2 }, extra: [{ cond: { colorsAtLeast: 3 }, eff: 100 }] });
});
test("AS 覆蓋：依顏色回復、低 HP 回復更多、詛咒減傷、純屬性提升攻擊、憑運氣、特效（‧）", () => {
  assert.deepEqual(asFx("依照問題類型的顏色數量回復火、水屬性全體隊友的HP（效果值：12，2種顏色以上：19）")[0], { type: "asHeal", pct: { byColors: [[1, 12], [2, 19]] }, filter: { attrs: ["火", "水"] } });
  assert.deepEqual(asFx("問題類型擁有2種或3種顏色時，可回復火、雷屬性全體隊友的HP（效果值：30、34）")[0].pct, { byColors: [[1, 0], [2, 30], [3, 34]] });
  assert.deepEqual(asFx("回復雷屬性隊友的HP，剩餘HP在20%以下時回復更多 [11%, 36%]")[0], { type: "asHeal", pct: 11, filter: { attrs: ["雷"] }, extra: [{ cond: { hpBelow: 20 }, eff: 25 }] });
  const r = asFx("回復全體隊友的HP（效果值：10）。減輕全體隊友的全屬性傷害（效果值：5，處於詛咒或異常狀態時：10）");
  assert.deepEqual(r[2], { type: "asPartyReduce", value: 10, stages: 1, cap: 10, cond: { cursed: true } });
  assert.deepEqual(asFx("減輕8%全屬性傷害，隊伍中單屬性的精靈越多，水屬性隊友提升越多攻擊力（效果值：15）（上限：5階段）")[1], { type: "asTeamBuff", value: 0, perCount: [{ who: { anyPure: true }, eff: 15 }], filter: { attrs: ["水"] } });
  assert.equal(asFx("憑運氣提升給予敵方的傷害（效果值：500~1000）")[0].eff, 750);
  assert.deepEqual(asFx("7連鎖時可給予火‧闇屬性敵方單體特效傷害（效果值：800）")[0].onlyAttr, { attrs: ["火", "闇"], except: false });
  assert.equal(asFx("依照問題類型的顏色數量，提升給予敵方單體的傷害（效果值：100，2色：800，3色：1500）")[0].eff.byColors[2][1], 1500);
  assert.equal(asFx("極大幅提升給予敵方單體的傷害 [125%]")[0].eff, 25);
});
test("SS 覆蓋：方括號寫法（毒、回復、持續回復、攻擊提升、連續傷害）", () => {
  assert.deepEqual(ssFx("給予敵方全體毒攻擊傷害3回合 [每回合 800 ?]")[0], { type: "enemyPoison", target: "all", value: 800, turns: 3 });
  assert.deepEqual(ssFx("回復全體隊友中量HP [50% ?]")[0], { type: "heal", pct: 50 });
  assert.deepEqual(ssFx("回復全體隊友中量HP，並回復異常狀態 [50%]")[0], { type: "heal", pct: 50 });
  assert.deepEqual(ssFx("逐漸回復全體隊友的HP4回合 [每回合 10% ?]")[0], { type: "regen", pct: 10, turns: 4 });
  assert.deepEqual(ssFx("大幅提升雷屬性隊友的攻擊力 [+30%, 持續 3 回合]")[0], { type: "atkBuff", value: 30, turns: 3, filter: { attrs: ["雷"] } });
  assert.deepEqual(ssFx("提升火屬性隊友的攻擊力3回合 [+50%]")[0], { type: "atkBuff", value: 50, turns: 3, filter: { attrs: ["火"] } });
  assert.deepEqual(ssFx("大幅提升自己的攻擊力1回合 [+200%]")[0], { type: "atkBuff", self: true, value: 200, turns: 1 });
  const d = ssFx("給予敵方單體連續10次火屬性傷害 [共 180%]")[0];
  assert.equal(d.pct, 180); assert.equal(d.hits, 10);
  assert.equal(ssFx("無視技能反彈給予敵方全體火、闇屬性傷害 [分別共 150%]")[0].pct, 150);
});
test("SS 覆蓋：盤面（連鎖數加N、3 色以上、依顏色數）、加重上限融合（水、光）", () => {
  assert.deepEqual(ssFx("賦予問題類型連鎖數加2的效果")[0], { type: "panelSpecial", c1: { chain: 2 }, c2: { chain: 2 }, c3: { chain: 2 } });
  assert.deepEqual(ssFx("賦予問題類型提升攻擊力的效果（效果值：30），問題類型擁有3種顏色以上時又再提升（效果值：270）")[0].c3, { atk: 300 });
  assert.deepEqual(ssFx("依照問題類型顏色數量賦予問題類型增加連鎖數及技能充填的效果（1種顏色效果值：2、1）（2種顏色效果值：3、1）（3種顏色效果值：5、2）")[0].c3, { chain: 5, charge: 2 });
  assert.deepEqual(ssFx("賦予問題類型增加連鎖數與技能充填的效果（效果值：1、1），問題類型的顏色越多時則又再提升（上限值：3、2）")[0].c3, { chain: 3, charge: 2 });
  const f = ssFx("無視技能反彈給予敵方全體水、光屬性傷害，隊伍中精靈持有的水、光屬性越多則再加重傷害（上限值：2000、250）")[0];
  assert.deepEqual(f.extraByUnify, { caps: [2000, 250] });
});
test("SS 覆蓋：延遲＋傷害、連擊（單體）、全屬性弱化、HP100% 加重、回答越快、復活變體", () => {
  const a = ssFx("使敵方單體的攻擊延遲1回合，並給予雷屬性傷害（效果值：800）");
  assert.deepEqual(a[1], { type: "damage", target: "single", attrs: ["雷"], pct: 800, ignoreReflect: false });
  const b = ssFx("無視技能反彈給予敵方單體雷、闇屬性的5連擊（效果值：380），再依照連擊數增加連鎖數");
  assert.equal(b[0].hits, 5); assert.deepEqual(b[1], { type: "chainAdd", value: 10 });
  const w = ssFx("無視技能反彈給予敵方全體雷屬性傷害（效果值：300），再使敵方對光、闇屬性的防禦力弱化5回合（效果值：150）");
  assert.deepEqual(w.slice(1).map((x) => x.attr), ["光", "闇"]);
  assert.equal(ssFx("無視技能反彈給予敵方全體水屬性傷害（效果值：1000），再使敵方對全屬性的防禦力弱化5回合（效果值：50）")[1].attr, "all");
  const h = ssFx("無視技能反彈給予敵方全體水、光屬性傷害（效果值：150），HP100%時消耗全體隊友MAXHP的50%，再加重傷害（效果值：1500）");
  assert.deepEqual(h[0].extra, [{ cond: { hpAbove: 100 }, value: 1500 }]);
  assert.deepEqual(h[1], { type: "teamDamagePct", pct: 50 });
  const q = ssFx("無視技能反彈給予敵方單體雷屬性傷害（效果值：1000）；若5題問答的回答時間越快則再加重傷害（效果值：500）（上限值：4階段）");
  assert.deepEqual(q[0].extra, [{ cond: { fastAnswer: true }, value: 2000 }]);
  assert.deepEqual(ssFx("犧牲自己使其他隊友以75%HP狀態復活"), [{ type: "revive", pct: 75 }, { type: "selfDamagePct", pct: 100 }]);
  assert.deepEqual(ssFx("3回合內，使遭受致命傷害的隊友精靈以80%HP狀態復活（僅限一次）"), [{ type: "guts", pct: 80, turns: 3 }]);
  assert.equal(ssFx("無視技能反彈，於一次任務中，僅限10次無視技能反彈，發動火、闇屬性的5連擊（效果值：650），再依照連擊數增加連鎖數").length, 2);
  assert.equal(parseSS("刪除1個答案選項，消耗4連鎖可找出答案").status, "full");
  assert.equal(parseSS("使敵方的異常狀態攻擊失效2回合，消耗5連鎖時又再失效3回合").status, "full");
});
test("SS 覆蓋：每回合消耗自己 MAXHP＋自我攻擊提升（含消耗連鎖加成）", () => {
  const r = parseSS("每回合消耗MAXHP的15%，提升攻擊力5回合（效果值：600），消耗5連鎖時又再提升（效果值：600），並有極低機率發動爆擊");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx.find((f) => f.type === "hpDrain"), { type: "hpDrain", pct: 15, self: true });
  assert.deepEqual(r.fx.find((f) => f.type === "atkBuff"), { type: "atkBuff", self: true, value: 600, turns: 5, extra: [{ cond: { consumeChain: 5 }, value: 600 }] });
});

test("AS 覆蓋：連鎖回復更多、顏色數前置條件、種族夥伴數、以外特效、敵方種族加重、吸收＆", () => {
  assert.deepEqual(asFx("回復雷屬性隊友的HP，7連鎖時回復更多 [8%, 15%]")[0], { type: "asHeal", pct: 8, filter: { attrs: ["雷"] }, extra: [{ cond: { chainAtLeast: 7 }, eff: 7 }] });
  assert.deepEqual(asFx("問題類型擁有2種顏色以上時，回復雷屬性隊友的HP（效果值：17）")[0].cond, { colorsAtLeast: 2 });
  assert.deepEqual(asFx("依照戰士夥伴數中幅提升給予敵方的傷害 [x30%]")[0].perRace, { races: ["戰士"], eff: 30 });
  assert.deepEqual(asFx("提升給予敵方單體的傷害（效果值：100），並依照天使與妖精夥伴數又再提升（效果值：100）")[0].perRace, { races: ["天使", "妖精"], eff: 100 });
  assert.deepEqual(asFx("給予雷屬性以外的敵方單體特效傷害（效果值：375）")[0].onlyAttr, { attrs: ["雷"], except: true });
  assert.deepEqual(asFx("給予敵方全體傷害（效果值：20），敵方若為戰士時再加重傷害（效果值：150）")[0].raceSpecial, { races: ["戰士"], eff: 150 });
  assert.equal(asFx("給予雷屬性敵方單體特效傷害（效果值：250），並依照無法戰鬥的夥伴數提升攻擊力（效果值：600）＆吸收敵人的HP（效果值：4）")[0].lifesteal, 4);
  assert.deepEqual(asFx("提升給予敵方單體的傷害（效果值：800），問題類型擁有3種以上的顏色時又再加重傷害（效果值：1200）")[0].extra, [{ cond: { colorsAtLeast: 3 }, eff: 1200 }]);
  assert.equal(asFx("憑運氣提升給予敵方的傷害（效果值：50～100）")[0].eff, 75);
});
test("SS 覆蓋：逐漸回復＋減傷／強化＋發動中無法行動；賦予雙重 AS（<>、提升為2次）", () => {
  assert.deepEqual(ssFx("逐漸回復全體隊友的HP5回合（效果值：20），並提升250攻擊力和HP（上限值：3000）（發動中無法行動）"), [{ type: "regen", pct: 20, turns: 5 }, { type: "statUp", value: 250, cap: 3000 }, { type: "selfSeal", turns: 5 }]);
  assert.deepEqual(ssFx("逐漸回復全體隊友的HP6回合並減輕傷害（效果值：20、20），又再提升500攻擊力和HP（上限值：3000）（發動中無法行動）")[2], { type: "statUp", value: 500, cap: 3000 });
  assert.deepEqual(ssFx("逐漸回復全體隊友的HP4回合並減輕傷害（效果值：20、10）（發動中無法行動）").map((f) => f.type), ["regen", "teamReduce", "selfSeal"]);
  assert.equal(ssFx("蓄力1回合後，逐漸回復全體隊友的HP3回合，並減輕傷害，又再提升攻擊力（效果值：30、10、150）(發動中無法行動)")[4].type, "selfSeal");
  assert.deepEqual(ssFx("提升隊友的攻擊力4回合，並減輕傷害（效果值：150、20）（發動中無法行動）").map((f) => f.type), ["atkBuff", "teamReduce", "selfSeal"]);
  assert.deepEqual(ssFx("隊伍中「主屬性：水、複屬性：雷」精靈的AS攻擊次數提升為2次，持續3回合，並提升同屬性精靈的攻擊力（效果值：350）")[0], { type: "asExtra", who: { main: "水", sub: "雷" }, times: 1, turns: 3, eff: 350 });
  assert.equal(ssFx("隊伍中<主屬性：光、複屬性：雷>精靈的AS攻擊次數+1效果持續10回合，並提升同屬性精靈的攻擊力（效果值：500）")[0].turns, 10);
});

test("AS 覆蓋：隊長／種族再提升方括號、特效連擊、連鎖回復（多屬性）、顏色回復（全體）、回答快上限、N 色時", () => {
  assert.deepEqual(asFx("提升水屬性隊友的攻擊力，若為隊長時又再提升 [+30%, +40%]")[0], { type: "asTeamBuff", value: 30, filter: { attrs: ["水"] }, extra: [{ cond: { leader: true }, eff: 10 }] });
  assert.deepEqual(asFx("大幅提升水屬性隊友的攻擊力，若為戰士時又再提升 [+20% ?, +40% ?]")[0].raceBonus, { races: ["戰士"], eff: 20 });
  assert.deepEqual(asFx("對火屬性敵方單體發動特效2連擊 [共 400%]")[0], { type: "asDamage", target: "single", eff: 300, hits: 2, onlyAttr: { attrs: ["火"], except: false } });
  assert.deepEqual(asFx("依照連鎖數回復水、雷屬性全體隊友的HP（效果值：14，20ch以上：33）")[0], { type: "asHeal", pct: { byChain: [[0, 14], [20, 33]] }, filter: { attrs: ["水", "雷"] } });
  assert.deepEqual(asFx("依照問題類型的顏色數量回復全體隊友的HP（效果值：12，2種顏色以上：18）")[0].pct, { byColors: [[1, 12], [2, 18]] });
  assert.deepEqual(asFx("4連鎖時可提升給予敵方的傷害（效果值：250），若回答快則又再提升（效果值：50）（上限值：200）")[0].extra, [{ cond: { fastAnswer: true }, eff: 200 }]);
  assert.deepEqual(asFx("提升給予敵方單體的傷害（效果值：700），問題類型擁有3種顏色時又再提升（效果值：1000）")[0].extra, [{ cond: { colorsAtLeast: 3 }, eff: 1000 }]);
  assert.deepEqual(asFx("提升給予敵方單體的傷害（效果值：50），問題類型擁有2種顏色時又再加重傷害（效果值：1200）")[0].extra, [{ cond: { colorsAtLeast: 2 }, eff: 1200 }]);
});
test("SS 覆蓋：鄰近精靈縮短回合、全體隊友縮短＋延遲、回復異常狀態 [N%]", () => {
  assert.deepEqual(ssFx("使鄰近精靈縮短發動特殊技能回合數3回合"), [{ type: "chargeNeighbors", value: 3 }]);
  assert.deepEqual(ssFx("縮短全體隊友發動特殊技能回合數1回合，並使敵方全體的攻擊延遲3回合"), [{ type: "delay", turns: 3 }, { type: "chargeTeam", value: 1 }]);
  assert.deepEqual(ssFx("縮短發動特殊技能回合數1回合，並使敵方全體攻擊延遲1回合").map((f) => f.type).sort(), ["chargeTeam", "delay"]);
  assert.deepEqual(ssFx("回復全體隊友的HP，並回復異常狀態 [50%]"), [{ type: "heal", pct: 50 }]);
});

test("每回合消耗（自己 HP／連鎖）、攻擊全部失效、回合結束後傷害、複製左方 AS", () => {
  const a = parseSS("每回合消耗MAXHP的15%，提升攻擊力5回合（效果值：1200），並有極低機率發動爆擊");
  assert.equal(a.status, "full");
  assert.deepEqual(a.fx, [{ type: "hpDrain", pct: 15, self: true }, { type: "atkBuff", self: true, value: 1200, turns: 5 }]);
  assert.deepEqual(parseSS("每回合消耗2連鎖，提升隊友的攻擊力10回合（效果值：200）").fx[0], { type: "chainDrain", value: 2 });
  assert.equal(parseSS("使攻擊或異常狀態攻擊等效果失效3回合（技能發動中無法行動）").fx[0].type, "allyBlock");
  const d = parseSS("無視技能反彈，在回合結束後給予敵方全體火屬性傷害（效果值：70）；消耗全部連鎖並依照消耗數再加重傷害（上限值：50連鎖1500）");
  assert.equal(d.status, "full"); assert.equal(d.fx[0].atTurnEnd, true);
  assert.deepEqual(parseAS("發動左方相鄰精靈的答題技能").fx, [{ type: "asCopyLeft" }]);
});

test("使一位隊友縮短、N連鎖時再追加傷害、依顏色／HP 改變連擊數", () => {
  assert.deepEqual(parseSS("使一位隊友縮短發動特殊技能回合數1回合").fx, [{ type: "chargeOne", value: 1 }]);
  const d = parseSS("無視技能反彈給予敵方單體連續5次火、水屬性傷害（效果值：400），20連鎖時再追加5次傷害（效果值：800）");
  assert.equal(d.status, "full"); assert.deepEqual(d.fx[1].cond, { chainAtLeast: 20 }); assert.equal(d.fx[1].pct, 800);
  const a = parseAS("連續攻擊敵方單體3次（效果值：100），問題類型擁有2種以上的顏色時則連續攻擊5次，並提升連擊傷害（效果值：1500）").fx[0];
  assert.deepEqual(a.hitsAlt, { cond: { colorsAtLeast: 2 }, hits: 5 });
});
