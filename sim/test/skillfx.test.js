// 技能解析：用維基快照的原文，結果要跟手建（已實測）的 cards.json 一致；再加上幾個新效果的引擎小測試。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseSS, parseAS } from "../skillfx.js";
import { parsePotential } from "../potfx.js";
import { buildParty, startBattle, runTurn, maxHp, condOK, atkOf, toggleTransform } from "../engine.js";
import { loadDb, SIM_ROOT } from "../load-node.js";

const db = loadDb();
// 維基快照不進 repo；沒有快照時（先跑 node sim/tools/wiki-snapshot.js）跳過用到原文的測試
const SNAP = fs.existsSync(path.join(SIM_ROOT, "data/wiki/ss.json"));
const W = (f) => (SNAP ? JSON.parse(fs.readFileSync(path.join(SIM_ROOT, "data/wiki", f + ".json"), "utf8")) : {});
const ss = W("ss"), ss2 = W("ss2"), as = W("as");
const snapTest = (name, fn) => test(name, { skip: !SNAP && "沒有維基快照（node sim/tools/wiki-snapshot.js）" }, fn);
const norm = (fx) => JSON.parse(JSON.stringify(fx, (k, v) => (k === "ignoreReflect" || k === "partial" || k === "target" && v === "all" || k === "hits" && v === 1 ? undefined : v)));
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
  const k2 = { chain: 2 };
  const p2 = parseSS("使用全體隊友MAXHP的50%，賦予問題類型連鎖數加2的效果", { type: "特殊變換問題類型【連鎖數增加】" });
  assert.equal(p2.status, "full", p2.rest);
  assert.deepEqual(p2.fx, [{ type: "panelSpecial", c1: k2, c2: k2, c3: k2 }, { type: "teamDamagePct", pct: 50 }]);
  const k1 = { charge: 1 };
  const p3 = parseSS("將問題類型化為水屬性，並賦予問題類型技能充填加1的效果（效果在使用特殊技能前不會重複）");
  assert.equal(p3.status, "full", p3.rest);
  assert.deepEqual(p3.fx, [{ type: "panelSpecial", c1: k1, c2: k1, c3: k1 }, { type: "panelSet", colors: ["水"] }]);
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
  const st = buildParty({ team: cards.map((_, i) => ({ card: i + 1, pots: 0 })) }, db, { basicAttack: false, enemyAffinity: false }); // 只驗單一技能，不讓隊友的普通攻擊混進來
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
test("引擎：悲嘆的憤怒依倒下隊友數、吸收依傷害回血", () => {
  const grief = { as1: { fx: parseAS("依照無法戰鬥的夥伴數巨幅提升攻擊力 [x130%]").fx } };
  const a = team([grief, {}]); runTurn(a, { ss: [], answer: { color: "火" } });
  const b = team([grief, {}]); b.party[1].dead = true; runTurn(b, { ss: [], answer: { color: "火" } });
  assert.ok(Math.abs(dealt(b) / dealt(a) - 1.3) < 1e-9);
  const c = team([{ as1: { fx: parseAS("吸收敵人特大量HP（效果值：27）").fx } }]);
  c.party[0].hp = 1;
  runTurn(c, { ss: [], answer: { color: "火" } });
  assert.ok(c.party[0].hp > 1);
});

test("引擎：AS 句型變體——句中連鎖條件、擁有複屬性再提升、單屬性越多越強", () => {
  const buff = { as1: { fx: parseAS("7連鎖時提升全體隊友的攻擊力（效果值：100），擁有複屬性的精靈又再提升（效果值：100）").fx } };
  const hit = { as1: { fx: parseAS("提升給予敵方單體的傷害（效果值：100）").fx }, attr: ["火", "水"] };
  const low = team([buff, hit]); low.chain = 0; runTurn(low, { ss: [], answer: { color: "火" } });
  const high = team([buff, hit]); high.chain = 10; runTurn(high, { ss: [], answer: { color: "火" } });
  // 連鎖 ≥7 時：隊友 +100，再加複屬性 +100 → 效果值 100 → 300；連鎖倍率另計
  assert.ok(Math.abs(dealt(high) / dealt(low) - (400 / 200) * (1.11 / 1.01)) < 1e-9);
  const pure = { as1: { fx: parseAS("提升給予敵方單體的傷害（效果值：100），隊伍中單屬性的精靈越多則再加重傷害（效果值：50）（上限：5階段）").fx } };
  const p = team([pure, {}, {}]); p.chain = 0; runTurn(p, { ss: [], answer: { color: "火" } });
  const base = team([{ as1: { fx: parseAS("提升給予敵方單體的傷害（效果值：100）").fx } }, {}, {}]); base.chain = 0; runTurn(base, { ss: [], answer: { color: "火" } });
  assert.ok(Math.abs(dealt(p) / dealt(base) - 350 / 200) < 1e-9); // 3 隻單屬性 × 50
});

test("AS 複屬性加成：擁有複屬性／指定複屬性／回復更多", () => {
  const a = parseAS("回復火、雷屬性全體隊友的HP（效果值：10），並提升攻擊力（效果值：30），擁有複屬性的精靈又再提升（效果值：50）");
  assert.equal(a.status, "full");
  assert.deepEqual(a.fx.find((f) => f.type === "asTeamBuff"), { type: "asTeamBuff", value: 30, subBonus: { any: true, value: 50 } });
  const b = parseAS("回復火屬性隊友的HP（效果值：13），並提升攻擊力（效果值：30）；複屬性為光屬性時又再提升（效果值：30）");
  assert.deepEqual(b.fx.find((f) => f.type === "asTeamBuff").subBonus, { attr: "光", except: false, value: 30 });
  const c = parseAS("回復水屬性隊友的HP（效果值：9），複屬性為光屬性時回復更多（效果值：8）");
  assert.equal(c.status, "full");
  assert.deepEqual(c.fx[0].subBonus, { attrs: ["光"], except: false, value: 8 });
});

test("AS 減傷的隊長加成：若為隊長時再減輕5%", () => {
  const r = parseAS("回復全體隊友的HP（效果值：11），並減輕5％全屬性傷害，若為隊長時再減輕5%");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[1], { type: "asPartyReduce", value: 5, stages: 1, cap: 5, extra: [{ cond: { leader: true }, eff: 5 }] });
});
test("犧牲連鎖強化：每回合消耗N連鎖 → atkBuff.drain，引擎每回合扣連鎖", () => {
  const r = parseSS("每回合消耗2連鎖，提升隊友的攻擊力10回合（效果值：200）", { type: "犧牲連鎖強化" });
  assert.deepEqual(r.fx, [{ type: "atkBuff", value: 200, turns: 10, drain: 2 }]);
  assert.equal(r.status, "full");
  const st = team([{ ss1: { name: "犧牲", cd: 1, fx: r.fx } }]);
  st.chain = 10;
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.chain, 8);
});
test("最後一擊追加：隊友給予敵方最後一擊時又再提升 → atkBuff.perKill，答題攻擊擊殺時強化增加（有上限）", () => {
  const r = parseSS("提升全體隊友的攻擊力50回合（效果值：50），隊友給予敵方最後一擊時又再提升（效果值：100；上限值：120）", { type: "強化" });
  assert.deepEqual(r.fx, [{ type: "atkBuff", value: 50, turns: 50, perKill: { value: 100, cap: 120 } }]);
  assert.equal(r.status, "full");
  const st = team([{ ...asOnly, ss1: { name: "強化", cd: 1, fx: r.fx } }], [{ pos: "中", attr: "雷", hp: 1 }, { pos: "左", attr: "雷", hp: 1e9 }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.equal(st.team.buffs[0].value, 120);
});
test("捕食大魔術：消耗隊友全部充能 → damage.drainCharge，引擎吃掉隊友充能並線性加重", () => {
  const r = parseSS("無視技能反彈給予敵方單體火屬性傷害（效果值：100），消耗隊伍中隊友的全部回答正確數（可累積至特殊技能的所需答對數上限），並依照消耗數再加重傷害（上限值：40回答正確數9000）", { type: "捕食大魔術(單體)" });
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].drainCharge, { cap: 40, max: 9000 });
  const hit = (mate) => {
    const st = team([{ ss1: { name: "捕食", cd: 1, fx: r.fx } }, {}]);
    st.party[1].charge = mate;
    runTurn(st, { ss: [{ pos: 1 }], answer: null });
    return [dealt(st), st.party[1].charge];
  };
  const [d0] = hit(0), [d1, left] = hit(20);
  assert.equal(left, 0);
  assert.ok(Math.abs(d1 / d0 - 46) < 0.01); // (100 + 9000×20/40) ÷ 100
});

test("解析：變換問題類型的盤面效果（回復／減傷／連鎖／攻擊／消耗 HP／依顏色數）", () => {
  const P = (t) => parseSS(t);
  let p = P("依照問題類型顏色數量賦予問題類型增加連鎖數及技能充填的效果（1種顏色效果值：2、1）（2種顏色效果值：3、1）（3種顏色效果值：5、2）");
  assert.equal(p.status, "full");
  assert.deepEqual(p.fx, [{ type: "panelSpecial", c1: { chain: 2, charge: 1 }, c2: { chain: 3, charge: 1 }, c3: { chain: 5, charge: 2 } }]);
  p = P("將問題類型化為水、光屬性，並賦予回復HP的效果（效果值：40）");
  assert.equal(p.status, "full");
  assert.deepEqual(p.fx[0].c1, { heal: 40 });
  assert.deepEqual(P("將問題類型化為火、水、雷屬性，並賦予減輕25%傷害和回復HP的效果（效果值：40）").fx[0].c1, { reduce: 25, heal: 40 });
  assert.deepEqual(P("將問題類型化為火、水、雷屬性，並賦予減輕全屬性傷害和回復的效果（效果值：25、40）").fx[0].c1, { reduce: 25, heal: 40 });
  assert.deepEqual(P("將問題類型化為火、闇屬性，並賦予連鎖數加2和提升攻擊力的效果（效果值：80）").fx[0].c1, { chain: 2, atk: 80 });
  p = P("將問題類型化為火、水、雷屬性，並賦予減輕全屬性傷害、技能充填及消耗HP的效果（效果值：35、1、15）");
  assert.equal(p.status, "full");
  assert.deepEqual(p.fx[0].c1, { reduce: 35, charge: 1, hpCost: 15 });
  p = P("賦予問題類型提升攻擊力的效果（效果值：30），問題類型擁有3種顏色以上時又再提升（效果值：270）");
  assert.equal(p.status, "full");
  assert.deepEqual([p.fx[0].c2, p.fx[0].c3], [{ atk: 30 }, { atk: 300 }]);
  p = P("賦予問題類型增加連鎖數與技能充填的效果（效果值：1、1），問題類型的顏色越多時則又再提升（上限值：3、2）");
  assert.equal(p.status, "full");
  assert.deepEqual(p.fx[0].c3, { chain: 3, charge: 2 });
  assert.deepEqual(P("賦予問題類型連鎖數加2的效果").fx[0].c1, { chain: 2 });
  assert.equal(P("隨機賦予問題類型減輕傷害、技能充填、連鎖及提升攻擊力其中之一的效果（效果值：25、1、2、50）").status, "full"); // 隨機四選一：期望值（各 ÷4），見 r8 測試
});

test("引擎：盤面效果 heal／hpCost", () => {
  const st = team([{ ss1: { name: "盤", cd: 1, fx: parseSS("將問題類型化為火、水屬性，並賦予減輕全屬性傷害、技能充填及消耗HP的效果（效果值：35、1、15）").fx } }]);
  st.party[0].hp = maxHp(st, st.party[0]) * 0.5;
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.ok(st.party[0].hp <= maxHp(st, st.party[0]) * 0.35 + 1e-6); // 消耗 15% MAXHP（敵方反擊可能再扣）
  const h = team([{ ss1: { name: "盤", cd: 1, fx: parseSS("將問題類型化為火屬性，並賦予回復HP的效果（效果值：40）").fx } }]);
  h.party[0].hp = maxHp(h, h.party[0]) * 0.5;
  runTurn(h, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.ok(Math.abs(h.party[0].hp - maxHp(h, h.party[0]) * 0.9) < 1e-6);
});

test("SS：消耗問題類型依屬性種類數放大傷害（解析＋引擎）", () => {
  const a = parseSS("無視技能反彈，消耗問題類型（部份特殊問題類型除外），依照消耗的問題類型屬性種類數給予敵方全體傷害（效果值：550×消耗數），隊伍中持有的屬性越多則再加重傷害（效果值：100）（上限：5階段）");
  assert.deepEqual(a.fx[0], { type: "damage", target: "all", attrs: ["self"], pct: 550, perConsume: true, ignoreReflect: true });
  const b = parseSS("無視技能反彈，消耗問題類型（部份特殊問題類型除外），依照消耗的問題類型屬性種類數給予敵方全體傷害（效果值：200）");
  assert.equal(b.status, "full");
  assert.equal(b.fx[0].perConsume, true);
  const run = (k) => { const st = team([{ ss1: { name: "消耗", cd: 1, fx: b.fx } }]); st.panel = k > 1 ? { colors: ["火", "水", "雷"].slice(0, k), turns: 1, src: "t" } : null; runTurn(st, { ss: [{ pos: 1 }], answer: null }); return dealt(st); };
  assert.ok(Math.abs(run(3) / run(1) - 3) < 1e-9);
});

test("SS 句型：統一大魔術兩個上限值、延遲後的傷害、N連鎖以上可再加重、自身提升攻擊力", () => {
  const u = parseSS("無視技能反彈給予敵方全體水、光屬性傷害，隊伍中精靈持有的水、光屬性越多則再加重傷害（上限值：2000、250）", { type: "統一大魔術" });
  assert.equal(u.status, "full");
  assert.deepEqual(u.fx[0].extraByUnify, { caps: [2000, 250] });
  const d = parseSS("使敵方單體的攻擊延遲1回合，並給予雷屬性傷害（效果值：800）", { type: "延遲大魔術(單體)" });
  assert.equal(d.status, "full");
  assert.deepEqual(d.fx.map((f) => f.type), ["delay", "damage"]);
  assert.equal(d.fx[1].pct, 800);
  const e = parseSS("給予敵方單體雷屬性傷害（效果值：400），並給予水、闇屬性敵方特效傷害（效果值：5600），5連鎖以上可無視技能反彈再加重傷害（效果值：3000）", { type: "特效大魔術(單體)" });
  assert.equal(e.status, "full");
  assert.deepEqual(e.fx[0].extra, [{ cond: { chainAtLeast: 5 }, value: 3000 }]);
  const b = parseSS("每回合消耗MAXHP的15%，提升攻擊力5回合（效果值：1200），並有極低機率發動爆擊", { type: "提昇(自身)" });
  assert.deepEqual(b.fx.find((f) => f.type === "atkBuff"), { type: "atkBuff", self: true, value: 1200, turns: 5 });
});

test("解析：AS 句子碎片（進一步提升／敵方若為／提升給予屬性特效／給予種族為）整句吃掉", () => {
  let r = parseAS("提升給予敵方單體的傷害（效果值：500），10連鎖時又再提升（效果值：500），20連鎖時又再進一步提升（效果值：500）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].eff, { byChain: [[0, 500], [10, 1000], [20, 1500]] });
  r = parseAS("3連鎖時可提升給予敵方的傷害（效果值：250），敵方若為闇屬性時又再提升（效果值：200）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].special, { attrs: ["闇"], eff: 200 });
  assert.deepEqual(r.fx[0].cond, { chainAtLeast: 3 });
  r = parseAS("4連鎖時提升給予火屬性敵方單體特效傷害（效果值：500）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].cond, { chainAtLeast: 4 });
  r = parseAS("給予種族為魔法生物的敵方單體傷害（效果值：250）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].raceSpecial, { races: ["魔法生物"], eff: 250 });
  r = parseAS("提升給予敵方單體的傷害 [150%]");
  assert.equal(r.status, "full");
  assert.equal(r.fx[0].eff, 50);
});

test("技能解析：回合時機（每回合自損、回合結束後、N回合以內）", () => {
  const a = parseSS("每回合消耗MAXHP的15%，提升攻擊力5回合（效果值：1200），並有極低機率發動爆擊");
  assert.equal(a.status, "full");
  assert.deepEqual(a.fx, [{ type: "hpDrain", self: true, pct: 15 }, { type: "atkBuff", self: true, value: 1200, turns: 5 }]);
  const b = parseSS("無視技能反彈，消耗全體隊友MAXHP的80%，給予敵方全體火屬性傷害（效果值：100），並在回合結束後再給予火屬性傷害5回合（效果值：2000）");
  assert.equal(b.status, "full");
  assert.ok(b.fx.some((f) => f.type === "dot" && f.turns === 5 && f.pct === 2000));
  const c = parseSS("無視技能反彈，在回合結束後給予敵方全體火屬性傷害（效果值：70）");
  assert.equal(c.status, "full");
  assert.equal(c.fx[0].atTurnEnd, true);
  const d = parseSS("2回合以內，將2格問題類型化為雷屬性，並賦予增加連鎖數的效果（效果值：3）");
  assert.equal(d.status, "full");
  assert.equal(d.fx[0].turns, 2);
  assert.notEqual(parseSS("2回合以內，每遭到敵人的技能攻擊便讓技能充填+1").status, "full");
});

test("引擎：每回合消耗自己 MAXHP（只扣施放者）", () => {
  const st = team([{ ss1: { name: "x", cd: 1, fx: parseSS("每回合消耗MAXHP的15%，提升攻擊力2回合（效果值：100）").fx } }, {}]);
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.ok(st.party[0].hp < maxHp(st, st.party[0]));
  assert.equal(st.party[1].hp, maxHp(st, st.party[1]));
});

test("解析：AS 顏色數／連鎖條件接到後面的效果", () => {
  const A = (t) => parseAS(t);
  let r = A("依照連鎖數提升給予敵方單體的傷害（效果值：100，6ch以上：500，15ch以上：1150）。問題類型擁有2種顏色以上時，提升給予敵方的傷害（效果值：1150）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[1].cond, { colorsAtLeast: 2 });
  r = A("問題類型擁有2種顏色以上時，回復雷屬性隊友的HP（效果值：17）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].cond, { colorsAtLeast: 2 });
  r = A("10連鎖時，提升給予敵方單體的傷害（效果值：200），隊伍中單屬性的精靈越多則再加重傷害（效果值：140）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].cond, { chainAtLeast: 10 });
  r = A("連續攻擊敵方單體3次（效果值：100），問題類型擁有2種以上的顏色時則連續攻擊5次，並提升連擊傷害（效果值：1500）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].hits, { byColors: [[1, 3], [2, 5]] }); assert.deepEqual(r.fx[0].extra, [{ cond: { colorsAtLeast: 2 }, eff: 1500 }]);
  r = A("問題類型擁有2種或3種顏色時，可回復水、雷屬性隊友的HP（效果值：30、34）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].pct, { byColors: [[2, 30], [3, 34]] });
  r = A("問題類型擁有2種或3種顏色時，可給予火屬性敵方單體特效傷害（效果值：400、550）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].eff, { byColors: [[2, 400], [3, 550]] });
  r = A("5連鎖時可提升給予敵方的傷害，10連鎖時再加重傷害[300%,500%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].eff, { byChain: [[0, 0], [5, 200], [10, 400]] });
  r = A("3連鎖且問題類型擁有2種顏色，可提升給予敵方的傷害；擁有3種顏色時又再提升[100%,400%,550%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].cond, { chainAtLeast: 3 });
});

test("解析：每回合消耗鄰近／一名隊友 MAXHP 換攻擊、全體固定扣 HP 換 AS 倍率", () => {
  let r = parseSS("每回合消耗鄰近精靈MAXHP的10%，提升鄰近精靈的攻擊力4回合（效果值：350），並有極低機率發動爆擊");
  assert.deepEqual(r.fx, [{ type: "hpDrain", who: "neighbors", pct: 10 }, { type: "atkBuff", to: "neighbors", value: 350, turns: 4 }]);
  r = parseSS("每回合消耗單一隊友MAXHP的15%，提升單一隊友的攻擊力1回合（效果值：1500），並有20%的機率發動爆擊");
  assert.deepEqual(r.fx.map((f) => f.who || f.to), ["one", "one"]);
  r = parseSS("在4回合之內，每回合消耗自己與鄰近隊友MAXHP的10%，賦予自己與鄰近隊友提升傷害的效果（效果值：1200），並有10%機率發動爆擊");
  assert.deepEqual(r.fx[1], { type: "atkBuff", to: "selfNeighbors", value: 1200, turns: 4, crit: 10 });
  r = parseSS("全體隊友每回合HP減少500，隊伍中精靈越多，賦予提升AS攻擊倍率的效果3回合（上限值：1.5倍），剩餘HP在20%以下時上限值提升至3倍");
  assert.deepEqual(r.fx, [{ type: "hpDrain", flat: 500 }, { type: "asMult", who: null, max: 1.5, turns: 3, alt: { cond: { hpBelow: 20 }, max: 3 } }]);
});

test("引擎：消耗鄰近精靈 MAXHP，只有鄰近者扣血並吃到攻擊強化", () => {
  const st = team([{}, { ss1: { name: "x", cd: 1, fx: parseSS("每回合消耗鄰近精靈MAXHP的10%，提升鄰近精靈的攻擊力4回合（效果值：350）").fx } }, {}, {}]);
  runTurn(st, { ss: [{ pos: 2 }], answer: { color: "火" } });
  const hp = (i) => st.party[i].hp / maxHp(st, st.party[i]);
  assert.ok(hp(0) < 1 && hp(2) < 1 && hp(1) === 1 && hp(3) === 1);
  assert.deepEqual(st.team.buffs[0].units, [st.party[0], st.party[2]]);
});

test("AS 顏色數：多種措辭轉 byColors 階層", () => {
  const A = (t) => parseAS(t);
  let r = A("依照問題類型的顏色數量，提升給予敵方單體的傷害（效果值：100，2色：800，3色：1500）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].eff, { byColors: [[1, 100], [2, 800], [3, 1500]] });
  r = A("依照問題類型的顏色數量，連續攻擊敵方單體4次（效果值：350、2色：1100、3色：1850）");
  assert.equal(r.status, "full"); assert.equal(r.fx[0].hits, 4); assert.deepEqual(r.fx[0].eff, { byColors: [[1, 350], [2, 1100], [3, 1850]] });
  r = A("依照問題類型的顏色數量連續攻擊敵方單體2次（效果值：100，2種顏色以上：1150）");
  assert.equal(r.status, "full"); assert.equal(r.fx[0].hits, 2); assert.deepEqual(r.fx[0].eff, { byColors: [[1, 100], [2, 1150]] });
  r = A("依照問題類型的顏色數量回復全體隊友的HP（效果值：12，2種顏色以上：18）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].pct, { byColors: [[1, 12], [2, 18]] });
  r = A("依照問題類型的顏色數量回復火、水屬性全體隊友的HP（效果值：12，2種顏色以上：17）");
  assert.deepEqual(r.fx[0].pct, { byColors: [[1, 12], [2, 17]] }); assert.deepEqual(r.fx[0].filter.attrs, ["火", "水"]);
  r = A("問題類型擁有2種、3種顏色時回復全體隊友的HP（效果值：30、34）");
  assert.deepEqual(r.fx[0].pct, { byColors: [[2, 30], [3, 34]] });
  r = A("回復全體隊友的HP（效果值：14），問題類型擁有2種顏色時回復更多（效果值：4），擁有3種顏色時追加回復（效果值：10）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra.map((x) => [x.cond.colorsAtLeast, x.eff]).sort(), [[2, 4], [3, 10]]);
  r = A("回復全體隊友的HP（效果值：10），問題類型的顏色增加時又提升（效果值：50、80）");
  assert.equal(r.fx[0].extra?.length, 2);
});
test("解析：AS 多段連鎖（byChain／連擊數隨連鎖）", () => {
  const A = (t) => parseAS(t);
  let r = A("減輕10%全屬性傷害，4連鎖時消耗全體隊友MAXHP的10%提升給予敵方單體的傷害（效果值：450），15連鎖時又再提升（效果值：1200），30連鎖時又再提升（效果值：1500）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "asDamage").eff, { byChain: [[0, 0], [4, 450], [15, 1650], [30, 3150]] });
  assert.deepEqual(r.fx.find((f) => f.type === "asTeamCost").cond, { chainAtLeast: 4 });
  r = A("提升水屬性全體隊友的攻擊力（效果值：90），擁有複屬性的精靈又再提升（效果值：60）。4連鎖時可提升給予敵方單體的傷害（效果值：350），10連鎖時又再提升（效果值：450），20連鎖時又再進一步提升（效果值：700）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].eff, { byChain: [[0, 0], [4, 350], [10, 800], [20, 1500]] });
  r = A("給予火、水屬性敵方單體特效3連擊（效果值：200），20連鎖時可4連擊，並加重特效傷害（效果值：1700）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].hits, { byChain: [[0, 3], [20, 4]] }); assert.deepEqual(r.fx[0].extra, [{ cond: { chainAtLeast: 20 }, eff: 1700 }]);
  r = A("連續攻擊敵方單體3次（效果值：50），10連鎖時再加重連擊傷害（效果值：700）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra, [{ cond: { chainAtLeast: 10 }, eff: 700 }]);
  r = A("提升火、雷屬性全體隊友的攻擊力（效果值：50），7連鎖時又再提升（效果值：70），15連鎖時又再進一步（效果值：150）");
  assert.equal(r.status, "full"); assert.equal(r.fx[0].extra.length, 2);
  r = A("連續攻擊敵方單體3次，4連鎖時再加重傷害 [共 200%, 300%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].eff, { byChain: [[0, 100], [4, 200]] }); assert.equal(r.fx[0].hits, 3);
  r = A("回復全屬性隊友的HP（效果值：20）。連續攻擊敵方單體3次（效果值：400），10連鎖時提升為5次並加重傷害（效果值：1500），20連鎖時提升為7次再加重傷害（效果值：2000）。40連鎖時提升給予敵方單體的傷害（效果值：1500），60連鎖時再提升（效果值：1700），80連鎖時又再提升（效果值：2000）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[2].hits, { byChain: [[0, 3], [10, 5], [20, 7]] }); assert.deepEqual(r.fx[0].eff, { byChain: [[0, 0], [40, 1500], [60, 3200], [80, 5200]] });
  r = A("提升雷屬性全體隊友的攻擊力（效果值：90），6連鎖時可對雷屬性以外敵方單體發動特效4連擊（效果值：800），15連鎖時再加重特效傷害（效果值：750）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1].extra, [{ cond: { chainAtLeast: 15 }, eff: 750 }]);
  r = A("連續攻擊敵方單體3次（效果值：100），並回復全體隊友的HP（效果值：10），6連鎖時恢復更多（效果值：4）");
  assert.deepEqual(r.fx.find((f) => f.type === "asHeal").extra, [{ cond: { chainAtLeast: 6 }, eff: 4 }]);
});

// ---- 盤面狀態 ----
const pn = (st) => st.log.filter((l) => /盤面：/.test(l.msg)).pop().msg;
const dealtOf = (st) => 1e9 - st.enemies[0].hp;
const asDmg = { as1: { fx: parseAS("提升給予敵方單體的傷害（效果值：100）").fx } };
const setSS = (text) => ({ ss1: { name: "x", cd: 1, fx: parseSS(text).fx } });

test("解析：panelSet（整盤／N格／全屬性／多色）與 panelBias", () => {
  assert.deepEqual(parseSS("將問題類型化為水屬性").fx, [{ type: "panelSet", colors: ["水"] }]);
  assert.deepEqual(parseSS("將問題類型化為全屬性").fx, [{ type: "panelSet", colors: "ALL" }]);
  assert.deepEqual(parseSS("將所有問題類型化為火、水、雷屬性5回合").fx, [{ type: "panelSet", colors: ["火", "水", "雷"], turns: 5 }]);
  assert.deepEqual(parseSS("將2格問題類型化為雷屬性").fx, [{ type: "panelSet", colors: ["雷"], partial: 2 }]);
  assert.deepEqual(parseSS("將上面2格問題類型化為全屬性4回合").fx[0], { type: "reservePanels", turns: 4, partial: 2 });
  assert.equal(parseSS("將問題類型重新洗牌").fx.length, 0);
  const p = parsePotential("問題類型屬性提昇Ⅳ‧雷：雷屬性問題類型較容易出現（效果值：４）");
  assert.deepEqual(p.fx, [{ type: "panelBias", attr: "雷", value: 4 }]);
});

test("盤面：SS 設成水 → 水卡 AS 出手；手順明寫顏色優先", () => {
  const mk = () => team([{ attr: ["水"], ...asDmg, ...setSS("將問題類型化為水屬性") }, { attr: ["火"] }]);
  const st = mk();
  runTurn(st, { ss: [{ pos: 1 }], answer: {} });
  assert.match(pn(st), /水（轉換格，技能/);
  assert.ok(dealtOf(st) > 0);
  const st3 = mk();
  runTurn(st3, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.match(pn(st3), /火（手順指定/);
  assert.equal(dealtOf(st3), 0);
});

test("盤面：N 格轉色不決定答題顏色（走預設）", () => {
  const st = team([{ attr: ["水"], ...setSS("將2格問題類型化為水屬性") }, { attr: ["火"] }, { attr: ["火"] }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: {} });
  assert.match(pn(st), /火（自然單色/);
});

test("盤面：敵人 panelChange 蓋掉同回合我方保留盤面，下一題生效", () => {
  const st = team([{ attr: ["水"], ss1: { name: "x", cd: 1, fx: [{ type: "reservePanels", turns: 3 }] } }, { attr: ["火"] }],
    [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "panelChange", attr: "火", turns: 1 }]] }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: {} });
  assert.match(pn(st), /全屬性（轉換格，保留盤面/);
  assert.deepEqual(st.panel.colors, ["火"]);
  runTurn(st, { ss: [], answer: {} });
  assert.match(pn(st), /火（轉換格，中行動/);
});

test("盤面：潛能「較容易出現」決定預設顏色，沒有則取主屬性最多", () => {
  const bias = { potentials: [{ fx: [{ type: "panelBias", attr: "光", value: 3 }] }] };
  const st = team([{ attr: ["火"] }, { attr: ["火"] }, { attr: ["水"], ...bias }]);
  st.party.forEach((u) => { u.spec.pots = 10; });
  runTurn(st, { ss: [], answer: {} });
  assert.match(pn(st), /光（預設/);
  const st2 = team([{ attr: ["火"] }, { attr: ["火"] }, { attr: ["水"] }]);
  runTurn(st2, { ss: [], answer: {} });
  assert.match(pn(st2), /火（預設/);
});

test("盤面：保留 2 回合後轉換格仍在，答轉換題才消耗，用完特殊效果消失；自然題不消耗", () => {
  const st = team([{ attr: ["火"], ...setSS("2回合以內，將2格問題類型化為雷屬性，並賦予增加連鎖數的效果（效果值：3）") }, { attr: ["雷"] }]);
  const gain = [];
  const go = (ss, answer) => { const c = st.chain; runTurn(st, { ss, answer }); gain.push(st.chain - c); };
  go([{ pos: 1 }], { converted: true }); go([], { converted: true }); // 保留中：不消耗
  assert.equal(st.panel.cells, 2);
  go([], {});                       // 自然題：不吃轉換格、沒有盤面效果
  assert.equal(st.panel.cells, 2);
  go([], { converted: true }); go([], { converted: true }); // 各消耗 1 格
  assert.equal(st.panel, null);
  go([], { converted: true });
  assert.deepEqual(gain, [4, 4, 1, 4, 4, 1]); // 答題 +1，轉換格特殊效果 +3
  assert.equal(st.team.panelSpecial, null);
});

test("盤面：notation 答轉換題／答SP題＝converted；不寫顏色就不指定", async () => {
  const { parseTurn } = await import("../notation.js");
  assert.equal(parseTurn("1PSS→答轉換題").answer.converted, true);
  assert.equal(parseTurn("答SP題").answer.converted, true);
  assert.equal(parseTurn("1PSS→答題").answer.color, undefined);
});

test("連鎖加回合：消耗／達到連鎖時又再失效／減輕／延遲／縮短 → 前一效果的 extra", () => {
  const a = parseSS("減輕25%火屬性傷害2回合，消耗3連鎖時又再減輕2回合");
  assert.equal(a.status, "full");
  assert.deepEqual(a.fx, [{ type: "teamReduce", value: 25, turns: 2, attrs: ["火"], extra: [{ cond: { consumeChain: 3 }, turns: 2 }] }]);
  assert.deepEqual(parseSS("使600以下的全屬性傷害失效3回合，消耗5連鎖時又再失效2回合").fx[0].extra, [{ cond: { consumeChain: 5 }, turns: 2 }]);
  assert.deepEqual(parseSS("使攻擊延遲2回合，20連鎖時又再延遲1回合").fx[0].extra, [{ cond: { chainAtLeast: 20 }, turns: 1 }]);
  assert.deepEqual(parseSS("使全體隊友縮短發動特殊技能回合數1回合，消耗3連鎖時又再縮短1回合").fx[0].extra, [{ cond: { consumeChain: 3 }, value: 1 }]);
  assert.equal(parseSS("使敵方的異常狀態攻擊失效2回合，消耗5連鎖時又再失效3回合").status, "full");
  assert.equal(parseSS("刪除1個答案選項，消耗4連鎖可找出答案").status, "full");
});

test("連鎖加回合（引擎）：連鎖夠才加回合，不夠則不加", () => {
  const run = (chain) => {
    const st = team([{ attr: ["火"], ...setSS("減輕25%全屬性傷害2回合，消耗3連鎖時又再減輕2回合") }]);
    st.chain = chain; runTurn(st, { ss: [{ pos: 1 }], answer: {} });
    return st.team.reduces[0].turns;
  };
  assert.ok(run(5) > run(1));
});

test("解析：任務累積回復量／解答給予傷害／追加傷害量／計量表", () => {
  const h = parseSS("提升全體隊友的攻擊力10回合（效果值：350），任務中的累積回復量越多則又再提升（上限值：25萬回復1650）");
  assert.equal(h.status, "full");
  assert.deepEqual(h.fx[0].byCounter, [{ counter: "healed", cap: 250000, max: 1650 }]);
  const p = parseSS("提升全體隊友的攻擊力50回合（效果值：50），於任務中解答給予傷害時又再提升（效果值：10；上限值：1800）");
  assert.equal(p.status, "full");
  assert.deepEqual(p.fx[0].perHit, { value: 10, cap: 1800 });
  const x = parseSS("給予敵方全體雷屬性傷害（效果值：100），並依照任務中的解答所給予的累積追加傷害量，再加重傷害（上限值：60萬追加傷害，即為7000）");
  assert.deepEqual(x.fx[0].byCounter, [{ counter: "extraDmg", cap: 600000, max: 7000 }]);
  const m = parseSS("無視技能反彈給予敵方單體水、雷屬性傷害（效果值：100），並依照任務中的解答隊友給予敵方最後一擊的次數（每達一次計量表：6），或一次給予25萬以上傷害的次數（每達一次計量表：3），再加重傷害（上限值：計量表100時11000）");
  assert.equal(m.status, "full");
  assert.deepEqual(m.fx[0].byCounter, [{ counter: "meter", cap: 100, max: 11000, parts: [{ counter: "asKills", per: 6 }, { counter: "big250000", per: 3 }] }]);
});
test("引擎：解答給予傷害時強化攻擊逐題 +N；計量表加重傷害", () => {
  const st = team([{ ...asOnly, ss1: { name: "強化", cd: 1, fx: parseSS("提升全體隊友的攻擊力50回合（效果值：50），於任務中解答給予傷害時又再提升（效果值：10；上限值：60）").fx } }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } });
  runTurn(st, { ss: [], answer: { color: "火" } });
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.equal(st.team.buffs[0].value, 60); // 50→60（上限）
  const b = { byCounter: [{ counter: "meter", cap: 100, max: 1000, parts: [{ counter: "asKills", per: 6 }, { counter: "big100000", per: 3 }] }] };
  const s2 = team([{ ss1: { name: "d", cd: 1, fx: [{ type: "damage", target: "all", attrs: ["火"], pct: 0, hits: 1, ...b }] } }]);
  s2.counters = { asKills: 5, big100000: 10 }; // 計量表 60
  runTurn(s2, { ss: [{ pos: 1 }], answer: {} });
  const s3 = team([{ ss1: { name: "d", cd: 1, fx: [{ type: "damage", target: "all", attrs: ["火"], pct: 600, hits: 1 }] } }]);
  runTurn(s3, { ss: [{ pos: 1 }], answer: {} });
  assert.ok(Math.abs(dealt(s2) / dealt(s3) - 1) < 1e-6); // pct 0 + 1000*0.6 = 600
});

test("解析：q4 鐵壁‧極／自己行動反擊／使一位隊友充填／使用次數+1／必定爆擊", () => {
  let r = parseSS("使攻擊或異常狀態攻擊等效果失效3回合（技能發動中無法行動）");
  assert.deepEqual(r.fx, [{ type: "allyBlock", value: 1e12, turns: 3 }]); assert.equal(r.status, "full");
  r = parseSS("自己行動物理反擊待機5回合，且物理反擊時加重傷害（效果值：550）（發動中無法行動）");
  assert.deepEqual(r.fx, [{ type: "counter", turns: 5, eff: 550 }]); assert.equal(r.status, "full");
  r = parseSS("使一位隊友縮短發動特殊技能回合數3回合");
  assert.deepEqual(r.fx, [{ type: "chargeTeam", value: 3, one: true }]); assert.equal(r.status, "full");
  r = parseSS("蓄力3回合後，賦予全體隊友特殊技能使用次數+1的效果3回合（特殊技能使用次數增加的效果不會重複）");
  assert.deepEqual(r.fx, [{ type: "chargeUp", turns: 3 }, { type: "ssReuse", uses: 1, turns: 3, to: "all" }]);
  assert.equal(parseSS("賦予鄰近隊友特殊技能使用次數+1的效果3回合（特殊技能使用次數增加的效果不會重複）").fx[0].to, "neighbors");
  r = parseSS("攻擊方向毫無章法，但必定會發動爆擊5回合"); assert.deepEqual(r.fx, [{ type: "atkBuff", self: true, value: 0, crit: 100, turns: 5 }]); assert.equal(r.status, "full");
});

test("引擎：鐵壁‧極讓敵方攻擊 0 傷害；使一位隊友只充右邊；使用次數+1 讓下一次 SS 不扣充能", () => {
  const st = team([{ ss1: { name: "鐵壁", cd: 1, fx: parseSS("使攻擊或異常狀態攻擊等效果失效3回合").fx } }, { attr: ["水"] }], [{ pos: "中", attr: "無", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 5000 }]] }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.party[1].hp, maxHp(st, st.party[1]));
  const s2 = team([{ ss1: { name: "充", cd: 1, fx: parseSS("使一位隊友縮短發動特殊技能回合數3回合").fx } }, { attr: ["水"], ss1: { name: "y", cd: 9, fx: [] } }, { attr: ["水"], ss1: { name: "y", cd: 9, fx: [] } }]);
  s2.party.forEach((u) => { u.charge = 0; }); s2.party[0].charge = 9;
  runTurn(s2, { ss: [{ pos: 1, to: 2 }], answer: null }); // 手順 1PSS→2：指定隊友
  assert.ok(s2.party[1].charge >= 3 && s2.party[2].charge < 3);
  const s3 = team([{ ss1: { name: "再", cd: 1, fx: [] } }]);
  s3.party[0].ssReuse = { uses: 1, turns: 3 };
  runTurn(s3, { ss: [{ pos: 1 }], answer: null });
});

// ---- q3：SS 傷害句型 ----
const Q3 = {
  consume: "無視技能反彈給予敵方全體水屬性傷害（效果值：100），依照消耗1連鎖的次數，再提升攻擊次數及效果值（上限次數：20次、效果上限值：350）",
  decay: "無視技能反彈給予敵方全體火屬性傷害（效果值：5000），自己以外的隊友精靈每次發動攻擊特殊技能時，效果值減少至1/3（下限值：2次555），攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象",
  thresh: "無視技能反彈給予敵方全體連續15次雷屬性傷害（效果值：750），20連鎖時再追加5次傷害（效果值：850）",
  fast5: "無視技能反彈給予敵方單體雷屬性傷害（效果值：1000）；若5題問答的回答時間越快則再加重傷害（效果值：500）（上限值：4階段）",
  fast3: "無視技能反彈給予敵方單體雷屬性傷害（效果值：1500）；若3題問答的回答時間越快則再加重傷害（效果值：750）（上限：3階段）",
  hp100: "無視技能反彈給予敵方全體水、光屬性傷害（效果值：150），HP100%時消耗全體隊友MAXHP的50%，再加重傷害（效果值：1500）",
  heal50: "回復全體隊友的HP、回復異常狀態 [50%]",
  revive50: "回復全體隊友HP，並使火屬性隊友以30%HP狀態復活，20連鎖時則以100%HP狀態復活 [50%]",
};
test("解析：q3 各句型", () => {
  for (const [k, t] of Object.entries(Q3)) assert.equal(parseSS(t).status, "full", k + " " + parseSS(t).rest);
  assert.deepEqual(parseSS(Q3.consume).fx[0].consumeEach, { per: 1, maxHits: 20, max: 350 });
  assert.deepEqual(parseSS(Q3.decay).fx[0].allyDecay, { factor: 1 / 3, times: 2 });
  assert.deepEqual(parseSS(Q3.thresh).fx[0].hits, { byChain: [[0, 15], [20, 20]] });
  assert.deepEqual(parseSS(Q3.thresh).fx[0].extra, [{ cond: { chainAtLeast: 20 }, value: 850 }]);
  assert.deepEqual(parseSS(Q3.fast5).fx[0].extra, [{ cond: { fastAnswer: true }, value: 2000 }]);
  assert.deepEqual(parseSS(Q3.fast3).fx[0].extra, [{ cond: { fastAnswer: true }, value: 2250 }]);
  assert.deepEqual(parseSS(Q3.hp100).fx.map((f) => f.type), ["teamDamagePct", "damage"]);
  assert.deepEqual(parseSS(Q3.hp100).fx[1].extra, [{ cond: { hpAbove: 100 }, value: 1500 }]);
  assert.deepEqual(parseSS(Q3.heal50).fx, [{ type: "heal", pct: 50 }]);
  assert.deepEqual(parseSS(Q3.revive50).fx.map((f) => f.type), ["heal", "revive"]);
});
test("引擎：消耗連鎖＝攻擊次數，效果值線性提升", () => {
  const run = (chain) => { const st = team([setSS(Q3.consume)]); st.chain = chain; runTurn(st, { ss: [{ pos: 1 }], answer: {} }); return st; };
  const a = run(0), b = run(20);
  assert.ok(dealt(b) > dealt(a) * 3, "20 連鎖消耗後效果值 350 vs 100");
  assert.ok(b.chain < 5, "連鎖被消耗");
});
test("引擎：奇襲大魔術隊友放攻擊 SS 後效果值縮為 1/3，2 次為止", () => {
  const hit = setSS("給予敵方全體火屬性傷害（效果值：100）");
  const st = team([setSS(Q3.decay), hit, hit]);
  runTurn(st, { ss: [{ pos: 2 }, { pos: 3 }, { pos: 1 }], answer: {} });
  assert.equal(st.party[0].allyAtkSS, 2);
  const solo = team([setSS(Q3.decay), hit, hit]); runTurn(solo, { ss: [{ pos: 1 }], answer: {} });
  assert.ok(solo.party[0].allyAtkSS === 0 || solo.party[0].allyAtkSS === undefined);
});
test("引擎：連鎖 20 追加連擊、回答快加重", () => {
  const t = (txt, chain) => { const st = team([setSS(txt)]); st.chain = chain; runTurn(st, { ss: [{ pos: 1 }], answer: {} }); return dealt(st); };
  assert.ok(t(Q3.thresh, 20) > t(Q3.thresh, 0));
  assert.ok(t(Q3.fast5, 0) > 2 * t("無視技能反彈給予敵方單體雷屬性傷害（效果值：1000）", 0));
});

// ---- q5：隊伍組成加成（perCount / who / subBonus）----
test("解析：隊伍組成加成的各種寫法", () => {
  let r = parseAS("減輕10％全屬性傷害，隊伍中單屬性的精靈越多，提升越多攻擊力（效果值：15）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1], { type: "asTeamBuff", value: 0, perCount: [{ who: { anyPure: true }, eff: 15 }] });
  r = parseAS("3連鎖時減輕10%全屬性傷害，且隊伍中單屬性的精靈越多，雷屬性隊友提升越多攻擊力（效果值：20）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1].filter, { attrs: ["雷"] }); assert.deepEqual(r.fx[1].cond, { chainAtLeast: 3 });
  r = parseAS("提升火屬性隊友的攻擊力（效果值：130），隊伍中純屬性的精靈越多時再提升攻擊力（效果值：20）（上限：5階段）。減輕全體隊友的全屬性傷害（效果值：10）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].perCount, [{ who: { anyPure: true }, eff: 20 }]);
  r = parseAS("提升給予敵方單體的傷害（效果值：100），隊伍中「主屬性：雷、複屬性：水」的精靈越多則再加重傷害（效果值：140）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].perCount, [{ who: { main: "雷", sub: "水" }, eff: 140 }]);
  r = parseAS("回復全屬性隊友的HP（效果值：10）；提升全屬性隊友的攻擊力（效果值：100），擁有複屬性的精靈又再依照隊伍中的「主屬性：水、複屬性：光・闇」與「主屬性：光・闇、複屬性：水」的精靈愈多提升愈多（效果值：40）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx.find((f) => f.type === "asTeamBuff").perCount, [{ who: { or: [{ main: "水", sub: "光" }, { main: "水", sub: "闇" }, { main: "光", sub: "水" }, { main: "闇", sub: "水" }] }, eff: 40, forSub: true }]);
  r = parseAS("提升雷屬性全體隊友的攻擊力（效果值：90），「純屬性：雷」時又再提升（效果值：180）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].subBonus, { pure: "雷", value: 180 });
  r = parseAS("回復火、雷屬性隊友的HP（效果值：4），隊伍中精靈持有的屬性越多則回復更多（效果值：2）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].perCount, [{ attrs: true, eff: 2 }]);
  r = parseAS("回復全體隊友的HP（效果值：10），隊伍中單屬性的精靈越多則回復更多（效果值：1）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].perCount, [{ who: { anyPure: true }, eff: 1 }]);
  r = parseAS("提升全體隊友的攻擊力（效果值：30），隊伍中持有的屬性越多則又再提升（效果值：20）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].perCount, [{ attrs: true, eff: 20 }]);
});
test("引擎：AS 回復依單屬性精靈數加成", () => {
  const heal = { as1: { fx: parseAS("回復全體隊友的HP（效果值：10），隊伍中單屬性的精靈越多則回復更多（效果值：1）（上限：5階段）").fx } };
  const st = team([heal, { attr: ["火"] }, { attr: ["火", "水"] }]);
  st.party.forEach((u) => { u.hp = 1000; });
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.ok(Math.abs(st.party[1].hp - (1000 + maxHp(st, st.party[1]) * 0.12)) < 1e-6); // 單屬性 2 隻 → 10+2
});
test("引擎：forSub 的 perCount 只給複屬性精靈、subBonus.pure 只給純屬性精靈", () => {
  const run = (text, attr) => { const s = team([{ as1: { fx: parseAS(text).fx } }, { attr, ...asOnly }]); runTurn(s, { ss: [], answer: { color: "火" } }); return dealt(s); };
  const t1 = "提升全體隊友的攻擊力（效果值：0），擁有複屬性的精靈又再依照隊伍中的「主屬性：火、複屬性：水」的精靈愈多提升愈多（效果值：100）";
  const t0 = "提升全體隊友的攻擊力（效果值：0）"; // 對照：同一張卡不加成
  assert.ok(Math.abs(run(t1, ["火", "水"]) / run(t0, ["火", "水"]) - 1.5) < 1e-9);
  assert.equal(run(t1, ["火"]), run(t0, ["火"]));
  const t2 = "提升全體隊友的攻擊力（效果值：0），「純屬性：火」時又再提升（效果值：100）";
  assert.ok(Math.abs(run(t2, ["火"]) / run(t0, ["火"]) - 1.5) < 1e-9);
  assert.equal(run(t2, ["火", "水"]), run(t0, ["火", "水"]));
});

// ---------- q6：AS 殘句（固定值減傷、‧ 分隔屬性、＆、連鎖＋顏色、HP 以下、連鎖分段連擊、左方 AS、幅度加成）----------
test("AS：固定值減傷「減輕全體隊友受到的N點全屬性傷害」→ asAllyBlock", () => {
  let r = parseAS("回復全體隊友的HP（效果值：15），並減輕全體隊友受到的1500點全屬性傷害；10連鎖時可提升給予敵方的傷害（效果值：600）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx.find((f) => f.type === "asAllyBlock"), { type: "asAllyBlock", value: 1500, turns: 1 });
  r = parseAS("減輕全體隊友受到的全屬性傷害（效果值：800），連續攻擊敵方單體5次（效果值：200）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx.find((f) => f.type === "asAllyBlock"), { type: "asAllyBlock", value: 800, turns: 1 });
});
test("AS：「‧」「・」分隔的屬性（雷‧闇）", () => {
  const r = parseAS("4連鎖時可給予雷‧闇屬性敵方單體特效傷害（效果值：550），並減輕12％全屬性傷害");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].onlyAttr, { attrs: ["雷", "闇"], except: false });
  assert.deepEqual(parseAS("給予火・光屬性敵方單體特效傷害（效果值：500）").fx[0].onlyAttr.attrs, ["火", "光"]);
});
test("AS：「＆」併句——傷害＆吸收", () => {
  let r = parseAS("剩餘HP在90%以上時，可提升給予敵方的傷害＆吸收敵人的HP [360%, 12%]");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: 260, lifesteal: 12, cond: { hpAbove: 90 } }]);
  r = parseAS("剩餘HP在85%以上時，可提升給予敵方的傷害（效果值：600）＆吸收敵人的HP（效果值：15）");
  assert.equal(r.status, "full");
  assert.equal(r.fx[0].lifesteal, 15);
});
test("AS：3連鎖且2種顏色——cond 同時放 chainAtLeast 與 colorsAtLeast，引擎兩項都要成立", () => {
  const r = parseAS("3連鎖且問題類型擁有2種顏色，可提升給予敵方的傷害（效果值：200）；擁有3種顏色時又再提升（效果值：100）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: 200, cond: { chainAtLeast: 3, colorsAtLeast: 2 }, extra: [{ cond: { colorsAtLeast: 3 }, eff: 100 }] }]);
  const mk = (chain, colors) => { const st = team([{ as1: { fx: r.fx } }]); st.chain = chain; runTurn(st, { ss: [], answer: { color: "火", colors } }); return dealt(st); };
  assert.equal(mk(0, 2), 0);  // 連鎖不夠
  assert.equal(mk(5, 1), 0);  // 顏色不夠
  assert.ok(mk(5, 2) > 0);
});
test("AS：剩餘HP在X%以下時——條件掛到效果", () => {
  let r = parseAS("連續攻擊敵方單體3次（效果值：100，HP在50%以上時：800）。剩餘HP在50%以下時提升給予敵方的傷害（效果值：1500）");
  assert.deepEqual(r.fx.find((f) => f.cond), { type: "asDamage", target: "single", eff: 1500, cond: { hpBelow: 50 } });
  r = parseAS("提升給予敵方單體的傷害（效果值：300），剩餘HP在25%以下時則又再加重（效果值：1500）");
  assert.deepEqual(r.fx[0].extra, [{ cond: { hpBelow: 25 }, eff: 1500 }]);
  // 「剩餘HP在X%以下時可連續攻擊N次且再加重」仍走原本的分段規則
  assert.equal(parseAS("連續攻擊敵方單體3次（效果值：50），剩餘HP在50%以下時可連續攻擊5次且再加重傷害（效果值：200）").status, "full");
});
test("AS：依照連鎖數連擊數與傷害都分段", () => {
  let r = parseAS("依照連鎖數對敵方單體進行連續攻擊（連擊數：3、傷害：300、10ch以上：連擊數：4、傷害：1500、20ch以上：連擊數：4、傷害：2900）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: { byChain: [[0, 300], [10, 1500], [20, 2900]] }, hits: { byChain: [[0, 3], [10, 4], [20, 4]] } }]);
  r = parseAS("依照連鎖數對敵方單體進行連續攻擊（連擊數：6、傷害：250）（15ch以上的連擊數：7、傷害：1050）（30ch以上的連擊數：8、傷害：2050）");
  assert.deepEqual(r.fx[0].hits, { byChain: [[0, 6], [15, 7], [30, 8]] });
});
test("AS：大幅／巨幅提升屬性隊友攻擊力的括號數值（沒數字的舊版不支援）", () => {
  assert.deepEqual(parseAS("中幅提升雷屬性隊友的攻擊力 [+15% ?]").fx, [{ type: "asTeamBuff", value: 15, filter: { attrs: ["雷"] } }]);
  assert.equal(parseAS("大幅提升水屬性隊友的攻擊力 [+?%]").status, "none");
  assert.equal(parseAS("巨幅提升雷屬性隊友的攻擊力 [+30% ?]").status, "full");
});
test("引擎：發動左方相鄰精靈的答題技能＝多打一次左邊的 AS", () => {
  assert.deepEqual(parseAS("發動左方相鄰精靈的答題技能"), { fx: [{ type: "asCopyLeft" }], status: "full", rest: "", note: [] });
  const copy = { as1: { fx: parseAS("發動左方相鄰精靈的答題技能").fx } };
  const base = team([asOnly]); runTurn(base, { ss: [], answer: { color: "火" } });
  const st = team([asOnly, copy]); runTurn(st, { ss: [], answer: { color: "火" } });
  assert.ok(Math.abs(dealt(st) / dealt(base) - 2) < 1e-9);
  const lone = team([copy]); runTurn(lone, { ss: [], answer: { color: "火" } }); // 左邊沒人：無效
  assert.equal(dealt(lone), 0);
});

// ---- r2：施放者代價與使用限制 ----
test("SS：發動中僅自己無法行動／僅自己封印／犧牲自己復活／自身MAXHP消耗／任務次數／協力備註", () => {
  let r = parseSS("賦予全體隊友減輕全屬性傷害的效果4回合（效果值：40）（發動中僅自己無法行動）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "teamReduce", value: 40, turns: 4 }, { type: "selfSeal", turns: 4 }]);
  r = parseSS("無視技能反彈，給予敵方全體火屬性傷害（效果值：900）（使用技能後，僅自己陷入封印狀態1回合）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx.at(-1), { type: "selfSeal", turns: 1, team: false });
  r = parseSS("犧牲自己使其他隊友以75%HP狀態復活");
  assert.deepEqual([r.status, r.fx], ["full", [{ type: "revive", pct: 75 }, { type: "selfSacrifice" }]]);
  r = parseSS("犧牲自己使其他全體隊友完全復活");
  assert.deepEqual(r.fx, [{ type: "revive", pct: 100 }, { type: "selfSacrifice" }]);
  r = parseSS("犧牲自己來回復其他隊友全部HP，並回復異常狀態，又再使水屬性隊友以50%HP狀態復活");
  assert.deepEqual([r.status, r.fx], ["full", [{ type: "heal", pct: 100 }, { type: "revive", pct: 50, filter: { attrs: ["水"] } }, { type: "selfSacrifice" }]]);
  r = parseSS("無視技能反彈，消耗自身MAXHP的50%，給予敵方單體火屬性傷害（效果值：4000）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0], { type: "selfDamagePct", pct: 50 });
  r = parseSS("於一次任務中，僅限3次無視技能反彈給予敵方全體雷屬性傷害（效果值：精靈數×1850）（使用技能後全體隊友陷入封印狀態10回合）");
  assert.equal(r.status, "full");
  assert.ok(r.fx.some((f) => f.type === "ssLimit" && f.max === 3));
  r = parseSS("賦予全體隊友持續回復的效果4回合（效果值：40）（※在協力戰鬥及部分任務中無效）");
  assert.ok(r.note.some((x) => /協力戰鬥/.test(x)) && !/協力/.test(r.rest));
});
test("AS：使用自己MAXHP的N%（可帶連鎖條件）", () => {
  const r = parseAS("3連鎖時可使用MAXHP的15%，連續攻擊敵方單體3次（效果值：200）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx.find((f) => f.type === "asSelfCost"), { type: "asSelfCost", pct: 15, cond: { chainAtLeast: 3 } });
});
test("引擎：犧牲自己復活他人、SS 任務限用 N 次、僅自己封印、AS 自身 MAXHP 消耗", () => {
  const sac = parseSS("犧牲自己使其他隊友以75%HP狀態復活").fx;
  const st = team([{ ss1: { name: "犧", cd: 1, fx: sac } }, { attr: ["水"] }]);
  st.party[1].dead = true; st.party[1].hp = 0;
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.ok(st.party[0].dead && !st.party[1].dead);
  assert.ok(Math.abs(st.party[1].hp - maxHp(st, st.party[1]) * 0.75) < 1);
  const lim = team([{ ss1: { name: "限", cd: 1, fx: [{ type: "ssLimit", max: 1 }, { type: "damage", target: "single", attrs: ["火"], pct: 100, hits: 1 }] } }]);
  runTurn(lim, { ss: [{ pos: 1 }], answer: null });
  const d1 = dealt(lim); lim.party[0].charge = 9;
  runTurn(lim, { ss: [{ pos: 1 }], answer: null });
  assert.ok(d1 > 0 && dealt(lim) === d1, "第二次不能放");
  const sl = team([{ ss1: { name: "封", cd: 1, fx: [{ type: "selfSeal", turns: 2, team: false }] } }, { attr: ["水"] }]);
  runTurn(sl, { ss: [{ pos: 1 }], answer: null });
  assert.ok(sl.party[0].sealed > 0 && !(sl.party[1].sealed > 0));
  const ast = team([{ as1: { fx: [{ type: "asSelfCost", pct: 15 }, { type: "asDamage", target: "single", eff: 100 }] } }]);
  runTurn(ast, { ss: [], answer: { color: "火" } });
  assert.ok(Math.abs(ast.party[0].hp - maxHp(ast, ast.party[0]) * 0.85) < 1);
});
// ---- r7：爆擊 ----
test("解析：強化附帶爆擊率（N%／必定／傷害和爆擊率）", () => {
  let r = parseSS("每回合消耗隊友MAXHP的20%，提升隊友的攻擊力5回合（效果值：1200），並有50%機率發動爆擊");
  assert.equal(r.fx.find((f) => f.type === "atkBuff").crit, 50);
  r = parseSS("每回合消耗鄰近精靈MAXHP的10%，提升鄰近精靈的攻擊力5回合（效果值：500），並有中等機率(10%)發動爆擊");
  assert.equal(r.fx.find((f) => f.type === "atkBuff").crit, 10);
  r = parseSS("回復全體隊友全部HP，每回合消耗隊友MAXHP的30%，提升隊友的攻擊力3回合（效果值：300），並必定發動爆擊");
  assert.equal(r.fx.find((f) => f.type === "atkBuff").crit, 100);
  r = parseSS("賦予提升全體隊友的傷害和爆擊率，並於回合結束後消耗MAXHP的效果20回合（效果值：350、5%、5%）");
  assert.deepEqual(r.fx, [{ type: "hpDrain", pct: 5 }, { type: "atkBuff", value: 350, crit: 5, turns: 20 }]); assert.equal(r.status, "full");
  r = parseSS("賦予提升單一隊友的傷害和爆擊率，並於回合結束後消耗MAXHP的效果3回合（效果值：900、5%、15%）");
  assert.deepEqual(r.fx.map((f) => f.who || f.to), ["one", "one"]);
  assert.equal(parseSS("提升隊友的攻擊力5回合（效果值：400），並有極低機率發動爆擊").fx[0].crit, undefined);
});
test("引擎：爆擊率＝天然盤面（2色20／3色以上40，轉換格 0）＋強化，期望值 ×(1＋p×2)，上限 100%", () => {
  const run = (text, ans, prep) => { const st = team([{ ...asOnly, ss1: { name: "x", cd: 1, fx: text ? parseSS(text).fx : [] } }]); prep?.(st); runTurn(st, { ss: text ? [{ pos: 1 }] : [], answer: ans }); return dealt(st); };
  const one = run("", { color: "火" });
  assert.ok(Math.abs(run("", { color: "火", colors: 2 }) / one - 1.4) < 1e-9);
  assert.ok(Math.abs(run("", { color: "火", colors: 3 }) / one - 1.8) < 1e-9);
  assert.ok(Math.abs(run("", { color: "ALL" }) / one - 1.8) < 1e-9);
  assert.ok(Math.abs(run("", {}, (st) => { st.panel = { colors: ["火", "水", "雷"], turns: 2, cells: 4, src: "測試" }; }) / one - 1) < 1e-9); // 轉換出來的 3 色題：沒有天然爆擊
  const b0 = run("提升隊友的攻擊力5回合（效果值：1200）", { color: "火" });
  assert.ok(Math.abs(run("提升隊友的攻擊力5回合（效果值：1200），並有20%機率發動爆擊", { color: "火" }) / b0 - 1.4) < 1e-9);
  assert.ok(Math.abs(run("提升隊友的攻擊力5回合（效果值：1200），並有80%機率發動爆擊", { color: "ALL" }) / b0 - 3) < 1e-9); // 80+40 → 上限 100%
});
test("引擎：鐵壁只有爆擊打得進去，黃金鐵壁連爆擊也擋", () => {
  const run = (wall, colors) => { const st = team([asOnly]); st.enemies[0].ironwall = wall; runTurn(st, { ss: [], answer: { color: "火", colors } }); return dealt(st); };
  const one = run(false, 1);
  assert.equal(run(true, 1), 1); // 鐵壁：每次傷害降為 1
  assert.ok(Math.abs(run(true, 2) / one - 0.6) < 1e-9); // 20% × 3 倍
  assert.equal(run("gold", 2), 1); // 黃金鐵壁：爆擊也貫穿不了（仍是每下 1）
});
// ---- r6：連擊／分散／累計承受傷害次數 ----
test("AS：連擊段升級（7連擊並提升、則連續攻擊N次、又再連續攻擊N次、HP以下連續攻擊）與連鎖分段", () => {
  let r = parseAS("對敵方單體進行6次連續攻擊（效果值：250），15連鎖時可7連擊，並提升連擊傷害（效果值：800），30連鎖時可8連擊，並提升連擊傷害（效果值：1000）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].hits, { byChain: [[0, 6], [15, 7], [30, 8]] });
  assert.deepEqual(r.fx[0].extra, [{ cond: { chainAtLeast: 15 }, eff: 800 }, { cond: { chainAtLeast: 30 }, eff: 1000 }]);
  r = parseAS("對敵方單體進行4次連續攻擊（效果值：100），15連鎖時連擊傷害提升（效果值：1000），30連鎖時又再提升（效果值：1000）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].extra, [{ cond: { chainAtLeast: 15 }, eff: 1000 }, { cond: { chainAtLeast: 30 }, eff: 1000 }]);
  r = parseAS("4連鎖時連續攻擊敵方單體6次（效果值：350），15連鎖時則連續攻擊10次，並提升連擊傷害（效果值：800），30連鎖時則連續攻擊15次，再提升連擊傷害（效果值：1150）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].hits, { byChain: [[0, 6], [15, 10], [30, 15]] });
  r = parseAS("4連鎖時連續攻擊敵方單體6次（效果值：300），15連鎖時可連續攻擊10次且再加重傷害（效果值：700）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].hits, { byChain: [[0, 6], [15, 10]] });
  r = parseAS("連續攻擊敵方單體3次（效果值：200），10連鎖時又再連續攻擊3次，且提升給予敵方的傷害（效果值：550）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: 200, hits: { byChain: [[0, 3], [10, 6]] }, extra: [{ cond: { chainAtLeast: 10 }, eff: 550 }] }]);
  r = parseAS("連續攻擊敵方單體3次（效果值：50），HP20%以下時可連續攻擊10次且再加重傷害（效果值：1000）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].hitsIf, { cond: { hpBelow: 20 }, hits: 10 });
});
test("引擎：hitsIf 在 HP 夠低時改打 10 連擊並加重", () => {
  const fx = parseAS("連續攻擊敵方單體3次（效果值：50），HP20%以下時可連續攻擊10次且再加重傷害（效果值：1000）").fx;
  const run = (hp) => { const st = team([{ as1: { fx } }]); st.party[0].hp = hp; runTurn(st, { ss: [], answer: { color: "火" } }); return dealt(st); };
  assert.ok(run(1000) > run(10000) * 7); // (100+1000+50)% 分 10 下 對 150% 分 3 下
});
test("AS：分散攻擊[300%平均分散]＝全體平分的 200% 加成", () => {
  const r = parseAS("3連鎖時可對敵方全體發動分散攻擊 [300% 平均分散]");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asDamage", target: "spread", eff: 200, cond: { chainAtLeast: 3 } }]);
});
test("AS：連鎖為20次以上再加重、複屬性封印・詛咒再加重連擊、2種顏色再提升特效傷害", () => {
  let r = parseAS("提升給予敵方全體的傷害（效果值：500），連鎖為20次以上時再加重傷害（效果值：700），40次以上時又再加重（效果值：700）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].extra, [{ cond: { chainAtLeast: 20 }, eff: 700 }, { cond: { chainAtLeast: 40 }, eff: 700 }]);
  r = parseAS("對敵方單體進行5次連續攻擊（效果值：300），若處於複屬性封印・詛咒狀態則再加重連擊傷害（效果值：1000），20連鎖時連擊傷害提升（效果值：1500），40連鎖時又再提升（效果值：2000）；並提升給予水屬性以外敵方單體的特效傷害（效果值：800）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].extra, [{ cond: { cursed: true }, eff: 1000 }, { cond: { chainAtLeast: 20 }, eff: 1500 }, { cond: { chainAtLeast: 40 }, eff: 2000 }]);
  assert.equal(r.fx[1].extra, undefined);
  r = parseAS("提升給予火、水、雷屬性敵方單體的特效傷害（效果值：600），問題類型擁有2種顏色，則再提升特效傷害（效果值：300），擁有3種顏色時又再提升（效果值：750）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].extra, [{ cond: { colorsAtLeast: 3 }, eff: 750 }, { cond: { colorsAtLeast: 2 }, eff: 300 }]);
});
test("AS：依照累計承受傷害次數（上限值）線性提升、N次以上對象變全體；賦予增加連鎖數", () => {
  const r = parseAS("消耗全體隊友MAXHP的5％，依照累計承受傷害次數提升給予敵方單體的傷害（上限值：40次1700），50次以上則對象變為敵方全體，100次以上則再賦予自己起死回生效果（效果值：20）");
  assert.equal(r.status, "full"); // k2：起死回生＝asGuts（自己、N 次以上）
  assert.deepEqual(r.fx[1], { type: "asDamage", target: "single", eff: 0, byCounter: [{ counter: "hitsTaken", cap: 40, max: 1700 }], allAt: { hitsTakenAtLeast: 50 } });
  assert.deepEqual(r.fx[2], { type: "asGuts", pct: 20, cond: { hitsTakenAtLeast: 100 } });
  const run = (hits, enemies) => { const st = team([{ as1: { fx: [r.fx[1]] } }], enemies); st.counters = { hitsTaken: hits }; st.hitsTaken = hits; runTurn(st, { ss: [], answer: { color: "火" } }); return st; };
  assert.ok(dealt(run(40)) > dealt(run(20)) * 1.5);
  const two = [{ pos: "左", attr: "雷", hp: 1e9 }, { pos: "右", attr: "雷", hp: 1e9 }];
  assert.equal(run(49, two).enemies[1].hp, 1e9); // 不到 50 次：只打單體
  assert.ok(run(50, two).enemies[1].hp < 1e9);
  const c = parseAS("依照累計承受傷害次數賦予增加連鎖數的效果（效果值：2，40次以上：6，80次以上：12）");
  assert.equal(c.status, "full");
  assert.deepEqual(c.fx, [{ type: "asChainAdd", value: { byHitsTaken: [[0, 2], [40, 6], [80, 12]] } }]);
  const st = team([{ as1: { fx: c.fx } }]); st.hitsTaken = 45; const ch0 = st.chain;
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.equal(st.chain, ch0 + 1 + 6); // 答題 +1，再 +6
});

// ---- r5：回復範圍寫法／以外／敵人／種族 ----
test("AS：回復範圍寫法 [基本,條件總量]（HP／連鎖／隊長／顏色／種族）", () => {
  let r = parseAS("回復雷屬性隊友的HP，剩餘HP在20%以下時回復更多[11%,36%]");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asHeal", pct: 11, filter: { attrs: ["雷"] }, extra: [{ cond: { hpBelow: 20 }, eff: 25 }] }]);
  assert.deepEqual(parseAS("回復火屬性隊友的HP，7連鎖時回復更多[8%,13%]").fx[0].extra, [{ cond: { chainAtLeast: 7 }, eff: 5 }]);
  assert.deepEqual(parseAS("回復雷屬性隊友超大量HP，若為隊長時回復更多[11%,13%]").fx[0].extra, [{ cond: { leader: true }, eff: 2 }]);
  assert.deepEqual(parseAS("回復水屬性隊友的HP，問題類型的顏色增加時回復更多[11%,15%,17%]").fx[0].extra, [{ cond: { colorsAtLeast: 2 }, eff: 4 }, { cond: { colorsAtLeast: 3 }, eff: 2 }]);
  r = parseAS("回復全體隊友的HP，若為妖精或天使時回復更多[11%,17%]");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asHeal", pct: 11, raceBonus: { races: ["妖精", "天使"], eff: 6 } }]);
});
test("引擎：回復的種族加成逐人比對（被回復者是妖精才多回）", () => {
  const heal = { as1: { fx: parseAS("回復全體隊友的HP，若為妖精時回復更多[10%,30%]").fx } };
  const st = team([{ ...heal, race: "戰士" }, { race: "妖精" }]);
  st.party.forEach((u) => { u.hp = 1; });
  runTurn(st, { ss: [], answer: { color: "火" } });
  const [a, b] = st.party;
  assert.ok(Math.abs((b.hp - a.hp) - 0.2 * maxHp(st, a)) < 1);
});
test("SS：複屬性為雷屬性時回復更多（效果值）→ heal.subBonus", () => {
  const r = parseSS("回復水屬性隊友的HP（效果值：40），複屬性為雷屬性時回復更多（效果值：40）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "heal", pct: 40, filter: { attrs: ["水"] }, subBonus: { attr: "雷", except: false, value: 40 } }]);
});
test("AS：「以外」屬性特效（以外的敵方單體／以外敵方的）與依 SS 使用次數分段", () => {
  const want = (eff) => [{ type: "asDamage", target: "single", eff, onlyAttr: { attrs: ["雷"], except: true } }];
  assert.deepEqual(parseAS("給予雷屬性以外的敵方單體特效傷害（效果值：375）").fx, want(375));
  assert.deepEqual(parseAS("提升給予雷屬性以外敵方的特效傷害（效果值：375）").fx, want(375));
  const r = parseAS("依照特殊技能的使用次數提升給予光屬性以外敵方的特效傷害（效果值：700，10次以上：1150，20次以上：2150）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: { bySsUsed: [[0, 700], [10, 1150], [20, 2150]] }, onlyAttr: { attrs: ["光"], except: true } }]);
});
test("AS：提升給予水、闇屬性敵方的特效傷害／給予雷屬性敵方單體大量傷害", () => {
  const r = parseAS("依照連鎖數連續攻擊敵方單體4次（效果值：100，20ch以上：1500）。提升給予水、闇屬性敵方的特效傷害（效果值：900）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].special, { attrs: ["水", "闇"], eff: 900 });
  assert.deepEqual(parseAS("5連鎖時可給予雷屬性敵方單體大量傷害（效果值：450）").fx, [{ type: "asDamage", target: "single", eff: 450, onlyAttr: { attrs: ["雷"] }, cond: { chainAtLeast: 5 } }]);
});
test("AS：提升給予敵人的傷害＝加到前一個攻擊的條件加成；敵方若為天使或魔族＝多種族特效", () => {
  const r = parseAS("依照連鎖數提升給予敵方單體的傷害（效果值：100，10ch以上：720）。剩餘HP在50%以上時提升給予敵人的傷害（效果值：720）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].extra, [{ cond: { hpAbove: 50 }, eff: 720 }]);
  const q = parseAS("4連鎖時可提升給予敵方的傷害（效果值：300），敵方若為天使或魔族時又再提升（效果值：350）");
  assert.equal(q.status, "full");
  assert.deepEqual(q.fx[0].raceSpecial, { races: ["天使", "魔族"], eff: 350 });
  const mk = (race) => { const st = team([{ as1: { fx: parseAS("提升給予敵方單體的傷害（效果值：100），敵方若為天使或魔族時又再提升（效果值：400）").fx } }], [{ pos: "中", attr: "雷", hp: 1e9, race }]); runTurn(st, { ss: [], answer: { color: "火" } }); return dealt(st); };
  assert.ok(mk("魔族") > mk("龍族") * 1.5);
});
test("AS：提升戰士隊友的攻擊力→ asTeamBuff.filter.race，引擎只加給該種族", () => {
  const r = parseAS("提升戰士隊友的攻擊力（效果值：100）");
  assert.deepEqual(r.fx, [{ type: "asTeamBuff", value: 100, filter: { race: "戰士" } }]);
  const mk = (race) => { const st = team([{ as1: { fx: r.fx } }, { ...asOnly, race }]); runTurn(st, { ss: [], answer: { color: "火" } }); return dealt(st); };
  assert.ok(Math.abs(mk("戰士") / mk("術士") - 1.5) < 1e-9); // (100+100+100)% ÷ (100+100)%
});

// ---------- r3：HP 門檻分段與被切斷的句子 ----------
test("SS：剩餘HP在X%以下時又再賦予減輕Y%傷害＝盤面減傷的低 HP 替代值", () => {
  let r = parseSS("將問題類型化為水屬性，並賦予減輕25%傷害的效果；剩餘HP在35%以下時又再賦予減輕45%傷害的效果");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[1], { type: "panelSpecial", c1: { reduce: 25 }, c2: { reduce: 25 }, c3: { reduce: 25 }, alt: { cond: { hpBelow: 35 }, reduce: 45 } });
  r = parseSS("將問題類型化為火、水、雷屬性，並賦予回復HP的效果（效果值：25）；剩餘HP在35%以下時又再賦予減輕50%傷害的效果");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx.find((f) => f.type === "panelSpecial").alt, { cond: { hpBelow: 35 }, reduce: 50 });
});
test("引擎：低 HP 時盤面減傷改用替代值", () => {
  const fx = parseSS("將問題類型化為水屬性，並賦予減輕25%傷害的效果；剩餘HP在35%以下時又再賦予減輕45%傷害的效果").fx;
  const reduceAt = (hpFrac) => {
    const st = team([{ ss1: { name: "護壁", cd: 1, fx } }]);
    st.party[0].hp = maxHp(st, st.party[0]) * hpFrac;
    runTurn(st, { ss: [{ pos: 1 }], answer: { color: "水" } });
    return st.log.map((x) => x.msg).join("\n").match(/減傷 (\d+)%/)?.[1];
  };
  assert.equal(reduceAt(1), "25");
  assert.equal(reduceAt(0.3), "45");
});
test("SS：剩餘HP在X%以下時上限值提升至Y＝前面「越多越加重」的上限改值", () => {
  const t = "無視技能反彈給予敵方全體火屬性傷害（效果值：100），單火屬性的精靈越多則再加重傷害（上限值：3500）；剩餘HP在20%以下時上限值提升至7000，並回復全體隊友全部HP";
  const r = parseSS(t);
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx.find((f) => f.type === "damage").extraByPure, { attr: "火", max: 3500, alt: { cond: { hpBelow: 20 }, max: 7000 } });
  const run = (hpFrac) => {
    const st = team(Array(5).fill({ ss1: { name: "無影腳", cd: 1, fx: r.fx } }));
    st.party.forEach((u) => { u.hp = maxHp(st, u) * hpFrac; });
    runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } });
    return dealt(st);
  };
  assert.ok(Math.abs(run(0.1) / run(1) - 7100 / 3600) < 0.01);
  // 爾雅：5屬性上限（extraByAttrs 是純數字）與 無名魔法：消耗回答正確數
  assert.deepEqual(parseSS("無視技能反彈給予敵方單體水屬性傷害，隊伍中精靈持有的屬性越多則再加重傷害（上限值：5屬性8000），剩餘HP在50%以下時上限值提升至15000").fx[0].extraByAttrsAlt, { cond: { hpBelow: 50 }, max: 15000 });
  assert.equal(parseSS("無視技能反彈給予敵方全體雷屬性傷害（效果值：100），消耗隊伍中全體隊友的全部回答正確數（可累積至特殊技能的所需答對數上限），並依照消耗數再加重傷害（上限值：40回答正確數7000），剩餘HP在20%以下時上限值提升至10000，並回復全體隊友全部HP").fx[0].drainCharge.alt.max, 10000);
});
test("SS：剩餘HP在X%以下時又再縮短／延遲Y回合＝前一個效果的條件加成", () => {
  let r = parseSS("使全體隊友縮短發動特殊技能回合數2回合，剩餘HP在25%以下時又再縮短4回合");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "chargeTeam", value: 2, extra: [{ cond: { hpBelow: 25 }, value: 4 }] }]);
  r = parseSS("使敵方單體的攻擊延遲2回合，剩餘HP在25%以下時又再延遲2回合");
  assert.deepEqual(r.fx, [{ type: "delay", turns: 2, extra: [{ cond: { hpBelow: 25 }, turns: 2 }] }]);
  assert.equal(r.status, "full");
});
test("SS：被切斷的主詞——使敵方單體／全體攻擊延遲、使鄰近精靈縮短、全體隊友技能物理反擊待機", () => {
  assert.equal(parseSS("縮短發動特殊技能回合數1回合，並使敵方單體攻擊延遲1回合").status, "full");
  assert.equal(parseSS("縮短發動特殊技能回合數1回合，並使敵方全體攻擊延遲1回合").status, "full");
  const r = parseSS("使鄰近精靈縮短發動特殊技能回合數3回合");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "chargeNeighbors", value: 3 }]);
  const c = parseSS("全體隊友技能物理反擊待機6回合，且物理反擊時加重傷害（效果值：1000）");
  assert.equal(c.status, "full");
  assert.deepEqual(c.fx, [{ type: "counter", turns: 6, eff: 1000 }]);
});
test("AS：HP 分段——50%以下時又再提升／再更進一步提升（省略「剩餘HP在」）", () => {
  const r = parseAS("提升給予敵方單體的傷害（效果值：100），剩餘HP在75%以下時再提升（效果值：700），50%以下時又再提升（效果值：700），25%以下時再更進一步提升（效果值：2000）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].extra, [{ cond: { hpBelow: 75 }, eff: 700 }, { cond: { hpBelow: 50 }, eff: 700 }, { cond: { hpBelow: 25 }, eff: 2000 }]);
  const r2 = parseAS("憑運氣提升給予敵方的傷害（效果值：400～1200）。HP在75%以下時提升給予敵方單體的傷害（效果值：1000），50%以下時又再提升（效果值：2000）");
  assert.deepEqual(r2.fx.find((f) => f.cond), { type: "asDamage", target: "single", eff: 1000, cond: { hpBelow: 75 }, extra: [{ cond: { hpBelow: 50 }, eff: 2000 }] });
});
test("AS：剩餘HP在50%以下時再減輕5%＝減傷的低 HP 加成", () => {
  const r = parseAS("減輕12％全屬性傷害，剩餘HP在50%以下時再減輕5%。提升全屬性隊友的攻擊力（效果值：300）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx.find((f) => f.type === "asPartyReduce"), { type: "asPartyReduce", value: 12, stages: 1, cap: 12, extra: [{ cond: { hpBelow: 50 }, eff: 5 }] });
});
test("AS：（效果值：100，HP75%以上時：1150）＝基本值＋HP 達標的差額", () => {
  const r = parseAS("連續攻擊敵方單體2次（效果值：100，HP75%以上時：1150）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: 100, hits: 2, extra: [{ cond: { hpAbove: 75 }, eff: 1050 }] }]);
  const hi = team([{ as1: { fx: r.fx } }]); runTurn(hi, { ss: [], answer: { color: "火" } });
  const lo = team([{ as1: { fx: r.fx } }]); lo.party[0].hp = maxHp(lo, lo.party[0]) * 0.5; runTurn(lo, { ss: [], answer: { color: "火" } });
  assert.ok(dealt(hi) > dealt(lo) * 5);
});
test("AS：被切斷的條件——若剩餘HP在X%以下時／若處於詛咒狀態時／5連鎖且剩餘HP在90%以上時／更加提升", () => {
  let r = parseAS("使用隊友MAXHP的15%連續攻擊敵方單體5次（效果值：700），若剩餘HP在35%以下時再加重傷害（效果值：900）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[1].extra, [{ cond: { hpBelow: 35 }, eff: 900 }]);
  r = parseAS("對敵方全體發動分散攻擊（效果值：100），若處於詛咒狀態時再加重傷害（效果值：250）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].extra, [{ cond: { cursed: true }, eff: 250 }]);
  r = parseAS("5連鎖且剩餘HP在90%以上時，可提升給予敵方的傷害（效果值：600）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: 600, cond: { chainAtLeast: 5, hpAbove: 90 } }]);
  r = parseAS("提升給予敵方單體的傷害（效果值：500），問題類型擁有2種以上的顏色時又再提升（效果值：1100），10連鎖時更加提升（效果值：300）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].extra, [{ cond: { colorsAtLeast: 2 }, eff: 1100 }, { cond: { chainAtLeast: 10 }, eff: 300 }]);
  r = parseAS("3連鎖時對敵方全體造成傷害（效果值：100），10連鎖時又再提升（效果值：150），20連鎖時又再提升（效果值：250）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asDamage", target: "all", eff: { byChain: [[0, 0], [3, 100], [10, 250], [20, 500]] } }]);
});
// ---- r1：消耗N連鎖的條件加成 ----
test("解析：依照消耗5連鎖的次數＝每 5 連鎖 1 次攻擊（引擎：不足 5 不消耗、20 連鎖消耗）", () => {
  const t = "無視技能反彈給予敵方全體雷屬性傷害（效果值：500），依照消耗5連鎖的次數，再提升攻擊次數及效果值（上限次數：20次、效果上限值：700）";
  const r = parseSS(t);
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].consumeEach, { per: 5, maxHits: 20, max: 700 });
  const run = (chain) => { const st = team([setSS(t)]); st.chain = chain; runTurn(st, { ss: [{ pos: 1 }], answer: {} }); return st; };
  const a = run(4), b = run(20);
  assert.equal(a.chain, 5, "不足 5 連鎖不消耗（只加上答題的 +1）");
  assert.ok(b.chain < 5 && dealt(b) > dealt(a) * 1.05); // 效果值 500→540（20 連鎖消耗 4 次）
});
test("解析：消耗N連鎖時再減少M%HP（比例第二刀）／無視反彈", () => {
  let r = parseSS("無視技能反彈減少敵方單體20%HP，消耗10連鎖時再減少10%HP [目前血量]");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "ratioDamage", target: "single", pct: 20, extra: [{ cond: { consumeChain: 10 }, pct: 10 }] }]);
  const run = (chain) => { const st = team([setSS("減少敵方單體20%HP，消耗5連鎖時再減少15%HP [目前血量]")]); st.chain = chain; runTurn(st, { ss: [{ pos: 1 }], answer: {} }); return st; };
  assert.ok(Math.abs(1e9 - run(0).enemies[0].hp - 2e8) < 1e3);
  assert.ok(Math.abs(1e9 - run(5).enemies[0].hp - (2e8 + 8e8 * 0.15)) < 1e3);
  r = parseSS("減少敵方單體20%HP，並消耗10連鎖無視技能反彈 [目前血量]");
  assert.equal(r.status, "full");
  r = parseSS("使用MAXHP的50%給予敵方全體傷害（效果值：200），消耗10連鎖時無視技能反彈");
  assert.equal(r.status, "full");
  assert.equal(r.fx.find((f) => f.type === "damage").ignoreReflectAt, 10);
  assert.equal(r.fx.find((f) => f.type === "damage").ignoreReflect, false);
});
test("引擎：消耗10連鎖才無視反彈", () => {
  const t = "使用MAXHP的50%給予敵方全體傷害（效果值：200），消耗10連鎖時無視技能反彈";
  const run = (chain) => { const st = team([setSS(t)], [{ pos: "中", attr: "雷", hp: 1e9 }]); st.enemies[0].reflect = true; st.chain = chain; runTurn(st, { ss: [{ pos: 1 }], answer: {} }); return st; };
  assert.equal(dealt(run(0)), 0);
  const b = run(10); assert.ok(dealt(b) > 0 && b.chain <= 1);
});
test("解析：消耗N連鎖時又再延長／失效更高門檻／提升回合／弱化", () => {
  let r = parseSS("2回合內即使遭受致命傷害，也可以10%HP狀態復活（僅限一次），消耗5連鎖時又再延長2回合，並以80%HP狀態復活");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].upgrade, { cond: { consumeChain: 5 }, addTurns: 2, pct: 80 });
  r = parseSS("使全體隊友500以下的全屬性傷害失效1回合，消耗3連鎖時又再使全體隊友3000以下的全屬性傷害失效2回合");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "allyBlock", value: 500, turns: 1, upgrade: { cond: { consumeChain: 3 }, value: 3000, turnsTo: 2 } }]);
  r = parseSS("使1000以下的全屬性傷害失效3回合，消耗5連鎖時又再延長2回合");
  assert.deepEqual(r.fx[0].upgrade, { cond: { consumeChain: 5 }, addTurns: 2 });
  r = parseSS("提升自己的攻擊力2回合（效果值：750），消耗5連鎖時又再提升3回合（效果值：750）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].upgrade, { cond: { consumeChain: 5 }, addTurns: 3, value: 750 });
  r = parseSS("無視技能反彈給予敵方單體雷屬性傷害（效果值：400），再使敵方防禦力弱化5回合（效果值：20），消耗5連鎖時又再弱化（效果值：10）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[1].extra, [{ cond: { consumeChain: 5 }, value: 10 }]);
});
test("引擎：upgrade／弱化加成要消耗連鎖才生效", () => {
  const t = "使500以下的全屬性傷害失效1回合，消耗3連鎖時又再使2500以下的全屬性傷害失效";
  const run = (chain) => { const st = team([setSS(t)]); st.chain = chain; runTurn(st, { ss: [{ pos: 1 }], answer: {} }); return st; };
  assert.equal(run(0).team.allyBlock, 500);
  const b = run(3); assert.equal(b.team.allyBlock, 2500); assert.ok(b.chain <= 1);
  const w = (chain) => { const st = team([setSS("給予敵方單體雷屬性傷害（效果值：400），再使敵方防禦力弱化5回合（效果值：20），消耗5連鎖時又再弱化（效果值：10）")]); st.chain = chain; runTurn(st, { ss: [{ pos: 1 }], answer: {} }); return st.enemies[0].weaken["火"]; };
  assert.equal(w(0), 20); assert.equal(w(5), 30);
});
test("解析：消耗N連鎖時再加重（精靈數×N／[各A%,B%]／[+A%,+B%]）與又再回復HP", () => {
  let r = parseSS("無視技能反彈給予敵方全體水屬性傷害（效果值：精靈數×160），消耗3連鎖時再加重傷害（效果值：精靈數×40），使用技能後全體隊友陷入封印狀態1回合");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx.find((f) => f.type === "damage").extraPerAlive, [{ cond: { consumeChain: 3 }, value: 40 }]);
  const run = (chain) => { const st = team([setSS("給予敵方全體水屬性傷害（效果值：精靈數×160），消耗3連鎖時再加重傷害（效果值：精靈數×40）")]); st.chain = chain; runTurn(st, { ss: [{ pos: 1 }], answer: {} }); return dealt(st); };
  assert.ok(Math.abs(run(3) / run(0) - 200 / 160) < 1e-6);
  r = parseSS("無視技能反彈給予敵方全體雷、光屬性傷害，消耗5連鎖時再加重傷害 [各 150%/300%]");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].extra, [{ cond: { consumeChain: 5 }, value: 150 }]);
  r = parseSS("提升雷屬性隊友的攻擊力3回合，消耗5連鎖時又再提升 [+60%, +100%]");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "atkBuff", value: 60, turns: 3, filter: { attrs: ["雷"] }, extra: [{ cond: { consumeChain: 5 }, value: 40 }] }]);
  r = parseSS("回復全體隊友的異常狀態，消耗3連鎖時又再回復全體隊友的HP（效果值：50）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "heal", pct: 0, extra: [{ cond: { consumeChain: 3 }, value: 50 }] }]);
});
test("解析：消耗N連鎖時無視技能反彈再加重傷害", () => {
  const r = parseSS("給予敵方單體火屬性傷害（效果值：400），並給予雷屬性敵方特效傷害（效果值：2100），消耗5連鎖時無視技能反彈再加重傷害（效果值：2500）");
  assert.equal(r.status, "full");
  assert.equal(r.fx[0].ignoreReflectAt, 5);
  assert.deepEqual(r.fx[0].extra, [{ cond: { consumeChain: 5 }, value: 2500 }]);
});

// ---------- r8：詠唱多重／回答時間／反轉屬性／連結問題 等 ----------
{
  const R8 = (t) => parseSS(t);
  const fxOf = (t) => R8(t).fx;
  const ss1of = (t, cd = 1) => ({ ss1: { name: "x", cd, fx: fxOf(t) } });

  test("r8 解析：詠唱多重大魔術——連擊數＝答對數、屬性輪流", () => {
    const r = R8("無視技能反彈，依照回答正確的回答數輪流給予敵方單體連續的雷、光屬性傷害（效果值：180）（上限：15階段）");
    assert.equal(r.status, "full");
    assert.deepEqual(r.fx, [{ type: "damage", target: "single", attrs: ["雷", "光"], pct: 180, hitsByK: 15, alternate: true, ignoreReflect: true }]);
  });
  test("r8 引擎：詠唱多重——每擊 180%、擊數＝所需答對數（上限 15）", () => {
    const t = "依照回答正確的回答數輪流給予敵方單體連續的雷、光屬性傷害（效果值：180）（上限：15階段）";
    const run = (cd) => { const st = team([ss1of(t, cd)], [{ pos: "中", attr: "無", hp: 1e9 }]); st.party[0].charge = 99; runTurn(st, { ss: [{ pos: 1 }], answer: null }); return dealt(st); };
    assert.ok(Math.abs(run(4) / run(2) - 2) < 1e-9);
    assert.ok(Math.abs(run(20) / run(2) - 15 / 2) < 1e-9, "上限 15 擊");
  });

  test("r8 解析：隊友承受傷害 5 次減少所需答對數", () => {
    const r = R8("無視技能反彈給予敵方全體闇屬性傷害（效果值：30000），隊友承受傷害5次時，減少所需答對數（減少值：1，下限值：10）（不會成為敵方技能「盜取」、特殊技能「技能複製」的對象）");
    assert.equal(r.status, "full");
    assert.deepEqual(r.fx[1], { type: "cdReduce", per: 5, by: 1, min: 10 });
  });
  test("r8 引擎：承受傷害次數換算所需答對數（cd 12 → 5 次後 11，下限 10）", () => {
    const fx = [...fxOf("給予敵方全體火屬性傷害（效果值：100）"), ...fxOf("隊友承受傷害5次時，減少所需答對數（減少值：1，下限值：10）")];
    const st = team([{ ss1: { name: "x", cd: 12, fx } }], [{ pos: "中", attr: "無", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 1 }]] }]);
    const u = st.party[0];
    u.charge = 11;
    runTurn(st, { ss: [{ pos: 1 }], answer: null });
    assert.equal(dealt(st), 0, "cd 12、充能 11 還不能放");
    for (let i = 0; i < 5; i++) runTurn(st, { ss: [], answer: null }); // 敵人每回合打一下
    assert.ok(u.cdHits >= 5, "累計承受次數");
    u.charge = 11;
    runTurn(st, { ss: [{ pos: 1 }], answer: null });
    assert.ok(dealt(st) > 0, "5 次後 cd 11，充能 11 可以放");
    u.cdHits = 99; u.charge = 9;
    const b = dealt(st); runTurn(st, { ss: [{ pos: 1 }], answer: null });
    assert.equal(dealt(st), b, "下限 10：充能 9 仍不能放");
  });

  test("r8 解析：隨機賦予問題類型效果 → rand 選項（K7：手順指定抽到哪個，不再用期望值）", () => {
    let r = R8("隨機賦予問題類型減輕傷害、技能充填、連鎖及提升攻擊力其中之一的效果（效果值：25、1、2、50），並有極低機率中獎（效果值：65、5、10、300）");
    assert.equal(r.status, "full");
    assert.deepEqual(r.fx, [{ type: "panelSpecial", rand: [{ name: "減傷", key: "reduce", v: 25, jack: 65 }, { name: "充填", key: "charge", v: 1, jack: 5 }, { name: "連鎖", key: "chain", v: 2, jack: 10 }, { name: "攻擊", key: "atk", v: 50, jack: 300 }] }]);
    r = R8("將問題類型化為雷屬性，並隨機賦予減輕傷害、技能充填、連鎖及提升攻擊力其中之一的效果（效果值：25、1、2、50）");
    assert.equal(r.status, "full"); assert.equal(r.fx[0].rand[3].v, 50);
    assert.deepEqual(R8("隨機賦予問題類型減輕傷害、技能充填、連鎖及提升攻擊力其中之一的效果（效果值：25～35、1～2、2～5、50～150）").fx[0].rand[2], { name: "連鎖", key: "chain", v: [2, 5] });
  });
  test("r8 解析：AS 憑運氣提升傷害 → 區間平均；N連鎖的又再提升", () => {
    assert.deepEqual(parseAS("憑運氣提升給予敵方的傷害（效果值：50～100）").fx, [{ type: "asDamage", target: "single", eff: 75 }]);
    const r = parseAS("4連鎖時可憑運氣提升給予敵方單體的傷害（效果值：200～1000），10連鎖時又再提升（效果值：200～1000）");
    assert.equal(r.status, "full");
    assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: 600, cond: { chainAtLeast: 4 }, extra: [{ cond: { chainAtLeast: 10 }, eff: 600 }] }]);
  });

  test("r8 解析：若平均回答時間越快（加重／特效／追加次數／又再提升）", () => {
    let r = R8("無視技能反彈給予敵方全體火、闇屬性傷害（效果值：120），若平均回答時間越快則再加重傷害（效果值：80）（上限：4階段）");
    assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra, [{ cond: { fastAnswer: true }, value: 320 }]);
    r = R8("給予敵方全體雷屬性傷害（效果值：500），若平均回答時間越快則再給予水屬性敵方特效傷害（效果值：125）（上限值：500）");
    assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].special, { attrs: ["水"], except: false, eff: 500, fast: true });
    r = R8("無視技能反彈給予敵方單體連續2次火、闇屬性傷害（效果值：250），若平均回答時間越快則再追加1次傷害（上限：4階段）");
    assert.equal(r.status, "full"); assert.equal(r.fx[0].fastHits, 4);
    r = R8("每回合消耗隊友MAXHP的10%，提升隊友的攻擊力4回合（效果值：90），若平均回答時間越快則又再提升（效果值：40）（上限值：160）");
    assert.equal(r.status, "full"); assert.deepEqual(r.fx[1].extra, [{ cond: { fastAnswer: true }, value: 160 }]);
  });
  test("r8 引擎：回答快追加傷害／特效傷害只在 assumeFastAnswer 時生效", () => {
    const run = (t, fast) => { const st = team([ss1of(t)], [{ pos: "中", attr: "水", hp: 1e9 }]); st.rules.assumeFastAnswer = fast; runTurn(st, { ss: [{ pos: 1 }], answer: null }); return dealt(st); };
    const hits = "給予敵方單體連續2次火、闇屬性傷害（效果值：250），若平均回答時間越快則再追加1次傷害（上限：4階段）";
    assert.ok(Math.abs(run(hits, true) / run(hits, false) - 3) < 1e-9, "2 擊 → 6 擊");
    const sp = "給予敵方全體雷屬性傷害（效果值：500），若平均回答時間越快則再給予水屬性敵方特效傷害（效果值：125）（上限值：500）";
    assert.ok(run(sp, true) > run(sp, false));
  });

  test("r8 解析＋引擎：依據回答時間賦予特殊效果——依回答秒數取段（預設 4 秒）；沒有一段達標時只付代價", () => {
    const t = "3回合之內依據回答時間賦予特殊效果（3秒內連鎖數增加「效果值：2」；2秒內再減輕傷害「效果值：10」；1秒內再強化傷害「效果值：800」）非EXCELLENT回答時消耗隊友MAXHP的10%";
    const r = R8(t); assert.equal(r.status, "full");
    const o = { chain: 2, reduce: 10, atk: 800 };
    assert.deepEqual(r.fx, [{ type: "panelSpecial", c1: o, c2: o, c3: o, fast: true, byTime: [[3, { chain: 2 }], [2, { chain: 2, reduce: 10 }], [1, o]], slowHpCost: 10, turns: 3 }]);
    const run = (time, fast = true) => { const st = team([ss1of(t)]); st.rules.assumeFastAnswer = fast; runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火", time } }); return st; };
    const a = run(1), c = run(3), b = run(undefined), d = run(1, false);
    assert.equal(a.chain, 3, "1 秒內：答 1 題 +1，加上 +2"); assert.equal(a.party[0].hp, maxHp(a, a.party[0]));
    assert.equal(c.chain, 3, "3 秒內也有連鎖 +2");
    assert.equal(b.chain, 1, "預設 4 秒：沒有一段達標"); assert.ok(b.party[0].hp < maxHp(b, b.party[0]), "慢：付 10% MAXHP");
    assert.equal(d.chain, 1, "關掉「答得快」＝都慢");
    // 又再＝累加；不同種類各自算；回復異常狀態沒有數值
    const r2 = R8("3回合之內依據回答時間賦予特殊效果（4秒內減輕全屬性傷害「效果值：10」；3秒內又再減輕「效果值：15」；2秒內又再減輕「效果值：25」；1秒內又再減輕「效果值：25」）");
    assert.equal(r2.status, "full"); assert.equal(r2.fx[0].c1.reduce, 75);
    const r3 = R8("3回合之內依據回答時間賦予特殊效果（4秒內連鎖數增加「效果值：2」；3秒內再回復「效果值：30」；2秒內再回復異常狀態；1秒內再減輕所受傷害「效果值：50」），非EXCELLENT回答時消耗全體隊友MAXHP的10%");
    assert.equal(r3.status, "full"); assert.deepEqual(r3.fx[0].c1, { chain: 2, heal: 30, reduce: 50 });
  });

  test("r8 解析：蓄積解放大魔術——累積承受傷害量加重傷害", () => {
    const r = R8("無視技能反彈給予敵方全體闇屬性傷害（效果值：100），當回合數累積的技能為此時，依照累積的承受傷害量再加重傷害（上限值：18萬傷害7000）");
    assert.equal(r.status, "full");
    assert.deepEqual(r.fx[0].byCounter, [{ counter: "damageTaken", cap: 180000, max: 7000 }]);
  });

  test("r8 解析＋引擎：給予自己以外的某主屬性隊友固定傷害（貫穿防禦）", () => {
    const t = "無視技能反彈給予敵方全體雷屬性傷害（效果值：5000），並給予自己以外的「主屬性：雷」的全體隊友雷屬性貫穿防禦固定傷害（傷害值：10000）";
    const r = R8(t); assert.equal(r.status, "full");
    assert.deepEqual(r.fx[1], { type: "allyFixedDmg", who: { main: "雷" }, exceptSelf: true, attr: "雷", value: 10000 });
    const st = team([{ attr: ["雷"], ss1: { name: "x", cd: 1, fx: r.fx } }, { attr: ["雷"] }, { attr: ["水"] }]);
    const hp0 = st.party.map((u) => u.hp);
    runTurn(st, { ss: [{ pos: 1 }], answer: null });
    assert.deepEqual(st.party.map((u, i) => hp0[i] - u.hp), [0, 10000, 0]);
    const r2 = R8("給予自己以外的「主屬性：雷」的全體隊友雷屬性貫穿防禦固定大量傷害（傷害值：10000），再給予「主屬性：雷」以外的全體隊友雷屬性貫穿防禦固定少量傷害（傷害值：500）");
    assert.equal(r2.status, "full"); assert.deepEqual(r2.fx[1], { type: "allyFixedDmg", who: { main: "雷" }, not: true, attr: "雷", value: 500 });
  });

  test("r8 解析＋引擎：強化反轉——主複屬性對調 N 回合、基礎能力數值倍率，到期還原", () => {
    const r = R8("反轉隊伍中＜主屬性：水、複屬性：光＞精靈的屬性8回合，並提升基礎能力數值（首次發動2倍，6次上限值2.5倍）");
    assert.equal(r.status, "full");
    assert.deepEqual(r.fx, [{ type: "attrSwap", who: { main: "水", sub: "光" }, turns: 8, first: 2, capAt: 6, cap: 2.5 }]);
    const st = team([{ attr: ["水", "光"], ss1: { name: "x", cd: 1, fx: r.fx } }, { attr: ["火"] }]);
    const u = st.party[0], hp0 = maxHp(st, u);
    runTurn(st, { ss: [{ pos: 1 }], answer: null });
    assert.deepEqual(u.attrs, ["光", "水"]); assert.deepEqual(st.party[1].attrs, ["火"]);
    assert.ok(Math.abs(maxHp(st, u) / hp0 - 2) < 0.01, "HP 約 ×2（瑪那不倍）");
    for (let i = 0; i < 8; i++) runTurn(st, { ss: [], answer: null });
    assert.deepEqual(u.attrs, ["水", "光"]); assert.equal(maxHp(st, u), hp0);
    const rr = R8("反轉隊伍中＜主屬性：雷、複屬性：光＞精靈的屬性8回合，並提升基礎能力數值（首次發動2倍，3次上限值3倍），再賦予持續回復的效果（效果值：15）");
    assert.equal(rr.status, "full"); assert.deepEqual(rr.fx[1], { type: "regen", pct: 15, turns: 8 });
  });

  test("r8 解析＋引擎：賦予 AS 倍率強化的效果（盤面特殊）——該題 AS 倍率相加", () => {
    const r = R8("將問題類型化為光屬性，並賦予AS倍率強化的效果（效果值：2倍）");
    assert.equal(r.status, "full");
    assert.deepEqual(r.fx[0], { type: "panelSpecial", c1: { asMult: 2 }, c2: { asMult: 2 }, c3: { asMult: 2 } });
    const base = team([{ attr: ["光"], ...asOnly }]); runTurn(base, { ss: [], answer: { color: "光" } });
    const st = team([{ attr: ["光"], ...asOnly, ss1: { name: "x", cd: 1, fx: r.fx } }]); runTurn(st, { ss: [{ pos: 1 }], answer: {} });
    assert.ok(Math.abs(dealt(st) / dealt(base) - 2) < 1e-9);
    assert.equal(R8("將問題類型化為光屬性，並賦予AS倍率強化的效果（效果值：1.2倍）").fx[0].c1.asMult, 1.2);
  });

  test("r8 解析：縮短全體隊友發動特殊技能回合數1回合", () => {
    const r = R8("縮短全體隊友發動特殊技能回合數1回合，並使敵方單體的攻擊延遲1回合");
    assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "delay", turns: 1 }, { type: "chargeTeam", value: 1 }]);
  });

  test("r8 解析：連結同屬性問題——每題答對傷害減少（減傷）／提升（攻擊）", () => {
    let r = R8("連結2個同屬性問題3回合；每1題回答正確時造成的傷害會減少（效果值：40）（※在協力戰鬥及部分任務中無效）");
    assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "panelSpecial", c1: { reduce: 40 }, c2: { reduce: 40 }, c3: { reduce: 40 }, turns: 3 }, { type: "panelLink", count: 2, turns: 3 }]);
    r = R8("連結2個同屬性問題3回合（每1題回答正確時造成的傷害會減少「效果值：20」）（※在部分任務中無效）");
    assert.equal(r.status, "full"); assert.equal(r.fx[0].c1.reduce, 20);
    assert.equal(R8("連結2個同屬性問題1回合；每1題回答正確時造成的傷害會提升（效果值：50）（※在協力戰鬥及部分任務中無效）").fx[0].c1.atk, 50);
  });
}

// ---------- r4：隊伍組成（EX-AS／傳奇精靈數、指定屬性組合、鄰近同屬性、純／單屬性、屬性數、累計顏色）----------
test("SS 解析：EX-AS 的精靈越多提升的數值越大（基礎＋效果值×精靈數，上限值）", () => {
  const r = parseSS("提升水屬性全體隊友500攻擊力和HP，EX-AS的精靈越多，提升的數值越大（效果值：1000）（上限值：4500）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "statUp", filter: { attr: "水" }, base: 500, per: 1000, cap: 4500, scale: "perCount", perWho: { legend: true } }]);
});
test("SS 解析：依照傳奇型態的精靈數提升攻擊力和HP（沿用前一個能力提升的上限值）", () => {
  const r = parseSS("提升全體隊友1000攻擊力和HP（上限值：6000），並回復全體隊友的HP（效果值：25），再依照傳奇型態的精靈數提升1000攻擊力和HP（上限：5階段）");
  assert.equal(r.status, "full");
  same(r.fx.filter((f) => f.type === "statUp"), [{ type: "statUp", value: 1000, cap: 6000 }, { type: "statUp", per: 1000, cap: 6000, scale: "perCount", perWho: { legend: true } }]);
  assert.equal(parseSS("賦予全體隊友提升能力數值的效果（攻擊力＆HP：500）（上限值：4500），並回復全體隊友的HP（效果值：25），再依照傳奇型態的精靈數提升數值（攻擊力＆HP：700）（上限：5階段）").status, "full");
});
test("引擎：EX-AS 精靈數＝有傳奇型態條件的卡；基礎 500＋1000×2＝2500", () => {
  const ex = { lCondition: { type: "answers", n: 99 } };
  const st = team([{ ...ex, ss1: { name: "x", cd: 1, fx: parseSS("提升全體隊友500攻擊力和HP，EX-AS的精靈越多，提升的數值越大（效果值：1000）（上限值：4500）").fx } }, ex, {}]);
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.party[2].statUp.atk, 2500);
  assert.equal(st.party[2].statUp.hp, 2500);
});
test("SS 解析：依隊伍中某主複屬性組合的精靈數提升初期效果值", () => {
  const r = parseSS("無視技能反彈給予敵方單體連續5次水、光屬性傷害（效果值：175），再依照隊伍中「主屬性：光、複屬性：水」的精靈數提升初期效果值（效果值：20）（上限：5階段），每次發動效果值提升2倍（上限：4階段）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].perCount, [{ who: { main: "光", sub: "水" }, eff: 20 }]);
});
test("引擎：SS 傷害依「主屬性：火、複屬性：水」精靈數加初期效果值", () => {
  const dmg = { ss1: { name: "x", cd: 1, fx: parseSS("給予敵方單體火屬性傷害（效果值：100），再依照隊伍中「主屬性：火、複屬性：水」的精靈數提升初期效果值（效果值：100）（上限：5階段）").fx } };
  const run = (extra) => { const s = team([dmg, ...extra]); runTurn(s, { ss: [{ pos: 1 }], answer: null }); return dealt(s); };
  assert.ok(Math.abs(run([{ attr: ["火", "水"] }, { attr: ["火", "水"] }]) / run([{}, {}]) - 3) < 1e-9); // 100＋100×2 ＝ 3 倍
});
test("SS 解析：＜主屬性：水、複屬性：闇＞的精靈越多又再提升（上限值）→ 盤面特效依精靈數放大", () => {
  const r = parseSS("將問題類型化為水、闇屬性，並賦予提升攻擊力的效果，＜主屬性：水、複屬性：闇＞的精靈越多又再提升（上限值：400）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[1], { type: "panelSpecial", unify: { key: "atk", who: { main: "水", sub: "闇" }, cap: 400 } });
});
test("引擎：panelSpecial unify 依精靈數取上限比例（5 隻＝全額、1 隻＝10%）", () => {
  const mk = (n) => { const wd = { attr: ["水", "闇"] }, s = team([{ ...wd, ss1: { name: "x", cd: 1, fx: parseSS("賦予提升攻擊力的效果，＜主屬性：水、複屬性：闇＞的精靈越多又再提升（上限值：400）").fx } }, ...Array(n - 1).fill(wd)]); runTurn(s, { ss: [{ pos: 1 }], answer: { converted: true } }); return s.team.panelAtk; }; // 答轉換格時盤面特效生效
  assert.equal(mk(1), 40); assert.equal(mk(5), 400);
});
test("SS 解析：與自己鄰近的同屬性隊友越多（1名／2名）", () => {
  let r = parseSS("無視技能反彈，消耗自身MAXHP的50%給予敵方全體火屬性傷害（效果值：200），與自己鄰近的同屬性隊友越多則再加重傷害（1名：300、2名：1700）");
  assert.deepEqual(r.fx.find((f) => f.type === "damage").byNeighbor, [300, 1700]);
  r = parseSS("提升鄰近隊友的攻擊特殊技能效果值1回合（效果值：100），與自己鄰近的同屬性隊友越多效果值提升越多（1名：400、2名：2900），攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，「比例削減」、「虛無之瞳」則不列為對象");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "ssAmp", turns: 1, value: 100, byNeighbor: [400, 2900] }]);
});
test("引擎：鄰近同屬性隊友數決定攻擊 SS 加成；ssAmp 只給鄰近隊友、當回合有效", () => {
  const atk = { ss1: { name: "a", cd: 1, fx: parseSS("給予敵方單體火屬性傷害（效果值：100）").fx } };
  const amp = { ss1: { name: "b", cd: 1, fx: parseSS("提升鄰近隊友的攻擊特殊技能效果值1回合（效果值：100），與自己鄰近的同屬性隊友越多效果值提升越多（1名：400、2名：2900），攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，「比例削減」、「虛無之瞳」則不列為對象").fx } };
  const run = (cards, ss) => { const s = team(cards); runTurn(s, { ss, answer: null }); return dealt(s); };
  const base = run([atk, {}, {}], [{ pos: 1 }]);
  assert.ok(Math.abs(run([atk, amp, {}], [{ pos: 2 }, { pos: 1 }]) / base - 30) < 1e-9); // 兩名同屬性鄰居：100＋2900
  assert.ok(Math.abs(run([atk, amp, { attr: ["水"] }], [{ pos: 2 }, { pos: 1 }]) / base - 5) < 1e-9); // 1 名：100＋400
  assert.equal(run([atk, {}, amp], [{ pos: 3 }, { pos: 1 }]), base); // 不鄰近：沒加成
  const dmg = { ss1: { name: "d", cd: 1, fx: parseSS("無視技能反彈，消耗自身MAXHP的50%給予敵方全體火屬性傷害（效果值：200），與自己鄰近的同屬性隊友越多則再加重傷害（1名：300、2名：1700）").fx } };
  const d0 = run([dmg, { attr: ["水"] }], [{ pos: 1 }]), d1 = run([dmg, {}], [{ pos: 1 }]);
  assert.ok(Math.abs(d1 / d0 - 2.5) < 1e-9); // 200 → 200＋300
});
test("AS 解析：隊伍中純屬性／單屬性的精靈越多（攻擊力、連擊傷害、連擊數、各種接續詞）", () => {
  let r = parseAS("給予水屬性敵方單體特效3連擊（效果值：300），隊伍中單屬性的精靈越多則再提升特效傷害（效果值：30）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].perCount, [{ who: { anyPure: true }, eff: 30 }]);
  r = parseAS("連續攻擊敵方單體3次（效果值：100），隊伍中純屬性的精靈越多時在提升連擊傷害（效果值：140）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].perCount, [{ who: { anyPure: true }, eff: 140 }]);
  r = parseAS("連續攻擊敵方單體5次（效果值：150），隊伍中單屬性的精靈越多則再增加連擊數（效果值：1）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].perCount, [{ who: { anyPure: true }, hits: 1 }]);
  r = parseAS("連續攻擊敵方單體5次（效果值：100），隊伍中單屬性的精靈越多則再提升連擊數，加重連擊傷害（效果值：1、70）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].perCount, [{ who: { anyPure: true }, hits: 1, eff: 70 }]);
  r = parseAS("連續攻擊敵方單體3次（效果值：100），隊伍中純屬性的精靈越多，效果值更加提升（連擊數：1、傷害：140）（上限：5階段）");
  assert.deepEqual(r.fx[0].perCount, [{ who: { anyPure: true }, hits: 1, eff: 140 }]);
  r = parseAS("提升給予水屬性敵方單體的特效傷害（效果值：1000），隊伍中純屬性精靈越多則更加提升（效果值：90）（上限：5階段）。回復雷屬性全體隊友的HP（效果值：7），隊伍中純屬性精靈越多則回復更多（效果值：2）（上限：5階段）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx.find((f) => f.type === "asHeal").perCount, [{ who: { anyPure: true }, eff: 2 }]);
  assert.deepEqual(r.fx.find((f) => f.type === "asDamage").perCount, [{ who: { anyPure: true }, eff: 90 }]);
});
test("引擎：單屬性精靈越多再增加連擊數／加重連擊傷害（每隻一次，單屬性＝沒有複屬性）", () => {
  const run = (text, cards) => { const s = team([{ as1: { fx: parseAS(text).fx } }, ...cards]); runTurn(s, { ss: [], answer: { color: "火" } }); return dealt(s); };
  const base = run("連續攻擊敵方單體2次（效果值：100）", [{}, {}]); // 2 次 × (100＋100)
  assert.ok(Math.abs(run("連續攻擊敵方單體2次（效果值：100），隊伍中單屬性的精靈越多則再增加連擊數（效果值：1）（上限：5階段）", [{}, { attr: ["火", "水"] }]) / base - 2) < 1e-9); // 單屬性 2 隻：2 次 → 4 次
  const t = "連續攻擊敵方單體2次（效果值：100），隊伍中單屬性的精靈越多則再提升連擊數，加重連擊傷害（效果值：1、100）（上限：5階段）";
  assert.ok(Math.abs(run(t, [{}, {}]) / base - (5 * (200 + 300)) / (2 * 200)) < 1e-9); // 3 隻單屬性：5 次 × (100＋100＋100×3)
});
test("AS 解析：X 是隊伍內擁有的屬性，X 數量越多又再提升特效傷害", () => {
  const r = parseAS("依照連鎖數提升給予X屬性敵方單體的特效傷害（效果值：400，10ch以上：850）（X是隊伍內擁有的屬性），X數量越多，則又再提升特效傷害（效果值：150）（上限：5階段）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: { byChain: [[0, 400], [10, 850]] }, onlyAttr: { party: true }, perPartyAttr: 150 }]);
});
test("引擎：onlyAttr.party 只打隊伍擁有屬性的敵人；X 數量＝隊伍中持有該屬性的精靈數", () => {
  const t = "依照連鎖數提升給予X屬性敵方單體的特效傷害（效果值：400）（X是隊伍內擁有的屬性），X數量越多，則又再提升特效傷害（效果值：150）";
  const run = (cards, attr) => { const s = team([{ as1: { fx: parseAS(t).fx } }, ...cards], [{ pos: "中", attr, hp: 1e9 }]); runTurn(s, { ss: [], answer: { color: "火" } }); return dealt(s); };
  assert.equal(run([{}], "水"), 0); // 隊伍沒有水
  const one = run([{ attr: ["水"] }], "水"), two = run([{ attr: ["水"] }, { attr: ["水"] }], "水"); // 水：1 隻／2 隻 → 400＋150／400＋300
  assert.ok(Math.abs(two / one - (100 + 700) / (100 + 550)) < 1e-9);
});
test("AS 解析＋引擎：隊伍中包含的屬性越多則減輕更多（每種屬性 +N%）", () => {
  const r = parseAS("回復全體隊友的HP（效果值：10），隊伍中持有的屬性越多則回復更多（效果值：1）（上限：5階段）。減輕全體隊友的全屬性傷害，隊伍中包含的屬性越多則減輕更多（效果值：1）（上限：5階段）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[1], { type: "asPartyReduce", value: 0, stages: 1, cap: 0, perCount: [{ attrs: true, eff: 1 }] });
  const s = team([{ as1: { fx: r.fx } }, { attr: ["水"] }, { attr: ["雷", "光"] }]);
  runTurn(s, { ss: [], answer: { color: "火" } });
  assert.equal(s.team.asReduce, 4); // 火水雷光 4 種
});
test("AS 解析＋引擎：任務中回答的問題類型的顏色數量（累計）達 5／10 種時提升連擊傷害", () => {
  const t = "對敵方單體進行3次連續攻擊（效果值：100），任務中回答的問題類型的顏色數量為5種顏色以上時提升連擊傷害（效果值：500），10種顏色以上時又再提升（效果值：500）";
  const r = parseAS(t);
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].extra, [{ cond: { colorsTotalAtLeast: 5 }, eff: 500 }, { cond: { colorsTotalAtLeast: 10 }, eff: 500 }]);
  const s = team([{ as1: { fx: r.fx } }]);
  const d = []; let prev = 0;
  for (let i = 0; i < 3; i++) { runTurn(s, { ss: [], answer: { color: "ALL", colors: 5 } }); d.push(dealt(s) - prev); prev = dealt(s); }
  // 第 1 題累計 5 色：+500；第 2 題累計 10 色：+1000；（連鎖加成逐題變大，所以比對 (100+eff) 的比例要除掉連鎖倍率）
  const k = (i) => (1 + (i + 1) / 100);
  assert.ok(Math.abs(d[1] / k(1) / (d[0] / k(0)) - 1200 / 700) < 1e-6); // (100＋100＋累計加成) 的比例
  assert.ok(Math.abs(d[2] / k(2) / (d[1] / k(1)) - 1) < 1e-6); // 之後都到頂
});

// ---- s4：AS 傷害類型（連擊／攻擊／連鎖攻擊／分散攻擊／顏色數攻擊／賭博攻擊／精神抖擻攻擊）舊式括號與條件加成 ----
test("解析 s4：[A%,B%] 括號寫法（HP、顏色、吸收、連鎖）", () => {
  let r = parseAS("連續答對3題可提升給予敵方的傷害，剩餘HP在80%以上時再加重傷害[200%,300%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0], { type: "asDamage", target: "single", eff: 100, extra: [{ cond: { hpAbove: 80 }, eff: 100 }], cond: { chainAtLeast: 3 } });
  r = parseAS("5連鎖時可連續攻擊敵方單體3次，剩餘HP在50%以下時可連續攻擊5次且再加重傷害[共300%,500%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].hitsIf, { cond: { hpBelow: 50 }, hits: 5 }); assert.equal(r.fx[0].eff, 200);
  r = parseAS("6連鎖時可連續攻擊敵方單體3次，問題類型的顏色增加時再加重傷害[共250%,350%,500%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra, [{ cond: { colorsAtLeast: 2 }, eff: 100 }, { cond: { colorsAtLeast: 3 }, eff: 150 }]);
  r = parseAS("3連鎖時可提升給予敵方的傷害，並吸收敵人的HP，7連鎖時再加重傷害[300%,450%,5%]");
  assert.equal(r.status, "full"); assert.equal(r.fx[0].lifesteal, 5); assert.deepEqual(r.fx[0].extra, [{ cond: { chainAtLeast: 7 }, eff: 150 }]);
  r = parseAS("3連鎖時可提升給予敵方的傷害，7連鎖時又再提升[200%,300%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].eff, { byChain: [[0, 0], [3, 100], [7, 200]] });
});
test("解析 s4：分散攻擊、賭博、形容詞、連續答對＋顏色數", () => {
  let r = parseAS("發動分散攻擊以給予敵方全體大量傷害[150%平均分散]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0], { type: "asDamage", target: "spread", eff: 50 });
  r = parseAS("依照連鎖數對敵方全體發動分散攻擊（效果值：400，10ch以上：1000，20ch以上：1600）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].eff, { byChain: [[0, 400], [10, 1000], [20, 1600]] });
  r = parseAS("憑運氣提升給予敵方的傷害[100~250%]");
  assert.equal(r.status, "full"); assert.equal(r.fx[0].eff, 75);
  r = parseAS("15連鎖且問題類型擁有2種顏色或3種顏色時，可憑運氣提升給予敵方的傷害（效果值：-100～2000、-100～3000）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].eff, { byColors: [[2, 950], [3, 1450]] });
  r = parseAS("大幅提升給予敵方單體的傷害[120%]");
  assert.equal(r.status, "full"); assert.equal(r.fx[0].eff, 20);
  r = parseAS("連續答對3題且問題類型擁有2種顏色，可提升給予敵方的傷害；擁有3種顏色時又再提升[100%,400%,550%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].eff, { byColors: [[1, 0], [2, 300], [3, 450]] });
  r = parseAS("HP全滿時，可提升給予敵方的傷害[300%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].cond, { hpAbove: 100 });
});
test("解析 s4：條件加成（連鎖追加段、隊長、中毒、HP、回答快上限、顏色總數）", () => {
  let r = parseAS("提升給予敵方單體的傷害（效果值：250，若為隊長時：1000）。依照連鎖數提升給予敵方的傷害（15ch以上：1150，30ch以上：2300）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra, [{ cond: { leader: true }, eff: 750 }, { cond: { chainAtLeast: 15 }, eff: 1150 }, { cond: { chainAtLeast: 30 }, eff: 1150 }]);
  r = parseAS("對敵方全體發動分散攻擊（效果值：150），自身處於中毒狀態時再加重傷害（效果值：500）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra, [{ cond: { poisoned: true }, eff: 500 }]);
  r = parseAS("10連鎖時可連續攻擊敵方單體3次（效果值：100），HP20%以下時再加重傷害（效果值：900）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra, [{ cond: { hpBelow: 20 }, eff: 900 }]);
  r = parseAS("連續攻擊敵方單體4次（效果值：100），若回答快則再提升連擊傷害（效果值：70）（上限：4階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra, [{ cond: { fastAnswer: true }, eff: 280 }]);
  r = parseAS("連續攻擊敵方單體5次（效果值：100），15連鎖時再加重傷害並改為連續攻擊10次（效果值：900）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].hits, { byChain: [[0, 5], [15, 10]] });
  r = parseAS("依照回答的問題類型的顏色總數量連續攻擊敵方單體4次（效果值：100，7種顏色以上：1000，15種顏色以上：1750）。減輕全體隊友的全屬性傷害（效果值：10、處於詛咒或複屬性封印狀態時：15）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.hits).extra, [{ cond: { colorsTotalAtLeast: 7 }, eff: 900 }, { cond: { colorsTotalAtLeast: 15 }, eff: 750 }]);
});
test("引擎 s4：中毒條件（poisoned）只在自己中毒時加成", () => {
  const r = parseAS("對敵方全體發動分散攻擊（效果值：100），自身處於中毒狀態時再加重傷害（效果值：500）");
  const base = (poison) => { const s = team([{ as1: { fx: r.fx } }]); s.party[0].poison = poison; runTurn(s, { ss: [], answer: { color: "火" } }); return dealt(s); };
  assert.ok(Math.abs(base(5) / base(0) - 700 / 200) < 1e-6);
});
test("AS 解析（回復系分段值）：隊長／HP／連鎖／結晶／次數／累積量／回答快／中毒", () => {
  let r = parseAS("回復全體隊友的HP（效果值：14，若為隊長時：22）。減輕全體隊友的全屬性傷害（效果值：10，若為隊長時：20）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asHeal", pct: 14, extra: [{ cond: { leader: true }, eff: 8 }] }, { type: "asPartyReduce", value: 10, stages: 1, cap: 10, extra: [{ cond: { leader: true }, eff: 10 }] }]);
  r = parseAS("依照連鎖數回復全體隊友的HP（效果值：10、8ch以上：19）");
  assert.deepEqual(r.fx, [{ type: "asHeal", pct: { byChain: [[0, 10], [8, 19]] } }]);
  r = parseAS("依照裝備中的潛在結晶數回復全體隊友的HP（0個：31，1個：19，2個：14）");
  assert.deepEqual(r.fx, [{ type: "asHeal", pct: { byCrystals: [31, 19, 14] } }]);
  r = parseAS("給予敵方單體2次連續攻擊（效果值：100，HP75%以下時：800，HP50%以下時：1500）。回復火屬性全體隊友的HP（效果值：7，HP75%以下時：16，HP50%以下時：26）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[1].extra, [{ cond: { hpBelow: 75 }, eff: 700 }, { cond: { hpBelow: 50 }, eff: 700 }]);
  r = parseAS("依照累積回復量提升給予敵方單體的傷害（效果值：250、5萬以上：800、10萬以上：1500）（上限累積回復量：10萬）。回復全體隊友的HP（效果值：7）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[1].eff, { byHealed: [[0, 250], [50000, 800], [100000, 1500]] });
  r = parseAS("依照反轉主、複屬性的次數回復全體隊友的HP（效果值：10，15次以上：19，30次以上：29）");
  assert.deepEqual(r.fx[0].pct, { bySwaps: [[0, 10], [15, 19], [30, 29]] });
  r = parseAS("依照回答的問題類型的顏色總數量回復全體隊友的HP（效果值：5，7種顏色以上：15，15種顏色以上：23）");
  assert.deepEqual(r.fx[0].extra, [{ cond: { colorsTotalAtLeast: 7 }, eff: 10 }, { cond: { colorsTotalAtLeast: 15 }, eff: 8 }]);
  r = parseAS("回復全體隊友的HP（效果值：10），回答時間越快則回復更多（效果值：1）（上限：4階段）。減輕全體隊友的全屬性傷害（效果值：5），回答時間越快又再提升（效果值：2）（上限：4階段）");
  assert.equal(r.status, "full");
  assert.deepEqual([r.fx[0].extra, r.fx[1].extra], [[{ cond: { fastAnswer: true }, eff: 4 }], [{ cond: { fastAnswer: true }, eff: 8 }]]);
  r = parseAS("回復全體隊友的HP（效果值：8），自身處於中毒狀態時時回復更多（效果值：30）");
  assert.deepEqual(r.fx[0].extra, [{ cond: { poisoned: true }, eff: 30 }]);
  r = parseAS("回復全體隊友的HP（效果值：10），若為術士時回復更多（效果值：5）；15連鎖時再回復術士的HP（效果值：15）");
  assert.equal(r.status, "full");
  r = parseAS("回復雷屬性隊友的HP（效果值：14），若為隊長時再減輕5％全屬性傷害");
  assert.equal(r.status, "full");
});
test("引擎：poisoned 條件與 byHealed 分段", () => {
  const fx0 = parseAS("回復全體隊友的HP（效果值：10），自身處於中毒狀態時回復更多（效果值：30）").fx;
  const mk = () => { const s = team([{ as1: { fx: fx0 } }, {}]); s.party.forEach((u) => { u.hp = 1; }); return s; };
  const s1 = mk(), s2 = mk();
  s2.party[0].poison = 1;
  runTurn(s1, { ss: [], answer: { color: "火" } }); runTurn(s2, { ss: [], answer: { color: "火" } });
  assert.ok(s2.party[1].hp > s1.party[1].hp * 2); // 中毒時回復 40% 對 10%
  const fx = parseAS("依照累積回復量提升給予敵方單體的傷害（效果值：0、1000以上：500）").fx;
  assert.deepEqual(fx[0].eff, { byHealed: [[0, 0], [1000, 500]] });
  const a = team([{ as1: { fx } }]), b = team([{ as1: { fx } }]);
  b.counters = { healed: 5000 };
  runTurn(a, { ss: [], answer: { color: "火" } }); runTurn(b, { ss: [], answer: { color: "火" } });
  assert.ok(dealt(b) > dealt(a) * 3);
});

// ---- s5：特效／多重／斬擊／時限／反動／大魔術(全體)／統一 ----
test("s5 解析：特效大魔術 [A%,B%]＝效果值A−100、特效值B−A", () => {
  const r = parseSS("給予敵方全體雷屬性傷害，並給予水屬性敵方特效傷害[300%,600%]", { type: "特效大魔術(全體)" });
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0], { type: "damage", target: "all", attrs: ["雷"], pct: 200, hits: 1, ignoreReflect: false, special: { attrs: ["水"], except: false, eff: 300 }, plus100: true });
});
test("s5 解析＋引擎：特效依連鎖數分段、擊殺才加連鎖（chainPerKill 上限階段）", () => {
  const r = parseSS("無視技能反彈給予敵方全體闇屬性傷害（效果值：800），並依照連鎖數提升給予光屬性敵方的特效傷害（效果值：1000，15ch以上：2000），再依照給予敵方最後一擊的次數增加連鎖數（效果值：2）（上限：5階段）", { type: "特效大魔術(全體)" });
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].special.eff, { byChain: [[0, 1000], [15, 2000]] });
  assert.deepEqual(r.fx[1], { type: "chainPerKill", value: 2, max: 5 });
  const run = (chain) => { const s = team([{ attr: ["火"], ss1: { name: "x", cd: 1, fx: r.fx } }], [{ pos: "中", attr: "光", hp: 1e9 }]); s.chain = chain; runTurn(s, { ss: [{ pos: 1 }], answer: { color: "水" } }); return dealt(s); };
  assert.ok(run(15) > run(0)); // 15 連鎖特效值較高
});
test("s5 解析：特效單體 若給予最後一擊再賦予增加連鎖數＝擊殺才加（不是無條件）", () => {
  const r = parseSS("全體隊友蓄力2回合後，無視技能反彈給予敵方單體雷屬性傷害（效果值：1000），並提升給予水屬性敵方的特效傷害（效果值：8000），若給予敵方最後一擊，再賦予增加連鎖數的效果（效果值：20）", { type: "特效大魔術(單體)" });
  assert.deepEqual(r.fx.map((f) => f.type), ["chargeUp", "damage", "chainPerKill"]);
  assert.equal(r.fx[2].value, 20);
});
test("s5 解析：特效 單屬性／持有屬性越多＝perCount；HP 條件特效值", () => {
  const a = parseSS("給予敵方全體火屬性傷害（效果值：400），並提升給予火屬性以外敵方的特效傷害（效果值：600），單屬性的精靈數越多則又再提升（效果值：200）（上限：5階段）", { type: "特效大魔術(全體)" });
  assert.equal(a.status, "full"); assert.deepEqual(a.fx[0].perCount, [{ who: { anyPure: true }, eff: 200 }]);
  const b = parseSS("無視技能反彈，給予敵方全體火屬性傷害（效果值：400），並提升給予雷屬性敵方的特效傷害（效果值：2600，HP50%以上時：4100）", { type: "特效大魔術(全體)" });
  assert.equal(b.status, "full"); assert.deepEqual(b.fx[0].special.alt, { cond: { hpAbove: 50 }, eff: 4100 });
});
test("s5 解析：多重魔術 連續N次[共N%]／又再追加／無視技能反擊", () => {
  const a = parseSS("給予敵方單體連續10次火屬性傷害[共180%]", { type: "多重魔術(單體)" });
  assert.equal(a.status, "full"); assert.deepEqual(a.fx[0], { type: "damage", target: "single", attrs: ["火"], pct: 180, hits: 10, ignoreReflect: false });
  const b = parseSS("無視技能反擊給予敵方單體連續5次水、光屬性傷害（效果值：270），並回復全體隊友的HP（效果值：50）", { type: "多重魔術(單體)" });
  assert.equal(b.status, "full"); assert.equal(b.fx[0].ignoreReflect, true);
  const c = parseSS("無視技能反彈給予敵方單體連續5次雷、水屬性傷害（效果值：500），15連鎖時又再追加5次傷害（效果值：800）", { type: "多重魔術(單體)" });
  assert.equal(c.status, "full"); assert.deepEqual(c.fx[0].hits, { byChain: [[0, 5], [15, 10]] });
});
test("s5 解析＋引擎：斬擊大魔術 N連擊＋依連擊數增加連鎖數（chainPerHit）", () => {
  const r = parseSS("無視技能反彈，發動火、雷屬性的4連擊（效果值：360），與自己鄰近的同屬性精靈越多時再提升連擊數（1名：2、2名：4），再依照連擊數增加連鎖數", { type: "斬擊大魔術" });
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].hitsByNeighbor, [2, 4]);
  const s = team([{ attr: ["火"], ss1: { name: "x", cd: 1, fx: r.fx } }]);
  runTurn(s, { ss: [{ pos: 1 }], answer: { color: "水" } });
  assert.ok(s.chain >= 8); // 4 擊 × 2 屬性
  const q = parseSS("給予敵方單體水屬性的5連擊（效果值：180），再依照連擊數增加連鎖數", { type: "斬擊大魔術" });
  assert.equal(q.status, "full");
});
test("s5 解析＋引擎：時限大魔術 賦予對敵方單體「N回合後依照特殊技能的使用次數給予…」", () => {
  const r = parseSS("無視技能反彈，賦予對敵方單體「2回合後依照特殊技能的使用次數給予火屬性傷害（效果值：3750，15次以上：7500）」的效果（上限設置數：5）", { type: "時限大魔術" });
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0], { type: "timedDamage", target: "single", after: 2, attr: "火", pct: { bySsUsed: [[0, 3750], [15, 7500]] } });
  const w = parseSS("無視技能反彈，賦予對敵方全體「5回合後給予闇屬性傷害（效果值：8250）」的效果（上限設置數：5）", { type: "時限大魔術" });
  assert.equal(w.fx[0].target, "all");
  const s = team([{ attr: ["火"], ss1: { name: "x", cd: 1, fx: w.fx } }], [{ pos: "左", attr: "雷", hp: 1e9 }, { pos: "右", attr: "雷", hp: 1e9 }]);
  runTurn(s, { ss: [{ pos: 1 }], answer: { color: "水" } });
  assert.equal(s.team.timed.length, 2); // 全體：每隻各掛一個
});
test("s5 解析＋引擎：反動大魔術 傷害後封印；HP 以下效果值改變；剩餘HP條件回復", () => {
  const a = parseSS("給予敵方全體雷屬性傷害，使用技能後陷入封印狀態1回合[400%]", { type: "反動大魔術(全體)" });
  assert.equal(a.status, "full"); assert.equal(a.fx[0].pct, 400); assert.deepEqual(a.fx[1], { type: "selfSeal", turns: 1, team: false });
  const b = parseSS("無視技能反彈給予敵方全體火屬性傷害（效果值：3000，HP50%以下時：10000），剩餘HP在50%以下時回復全體隊友的HP（效果值：50）（使用技能後，僅自己陷入封印狀態7回合）", { type: "反動大魔術(全體)" });
  assert.equal(b.status, "full"); assert.deepEqual(b.fx[0].alt, { cond: { hpBelow: 50 }, pct: 10000 }); assert.deepEqual(b.fx[1].cond, { hpBelow: 50 });
  const run = (hpPct) => { const s = team([{ attr: ["火"], ss1: { name: "x", cd: 1, fx: b.fx } }]); s.party[0].hp = maxHp(s, s.party[0]) * hpPct / 100; runTurn(s, { ss: [{ pos: 1 }], answer: { color: "水" } }); return dealt(s); };
  assert.ok(run(40) > run(100) * 2);
});
test("s5 解析＋引擎：大魔術(全體) 依連鎖消耗數／使用次數／顏色總數分段、傷害＋回復括號", () => {
  const r = parseSS("無視技能反彈，並依照連鎖消耗數給予敵方全體火、水屬性傷害（效果值：200，消耗7ch時：1800，消耗15ch時：2800）", { type: "大魔術(全體)" });
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].pct, { byChain: [[0, 200], [7, 1800], [15, 2800]] }); assert.equal(r.fx[0].consumeTiers, true);
  const s = team([{ attr: ["火"], ss1: { name: "x", cd: 1, fx: r.fx } }]); s.chain = 9;
  runTurn(s, { ss: [{ pos: 1 }], answer: { color: "水" } });
  assert.ok(s.chain <= 9 - 7 + 1); // 消耗 7（之後答題 +1）
  const u = parseSS("無視技能反彈，依照特殊技能使用次數給予敵方全體火、雷屬性傷害（效果值：180，15次以上：660，30次以上：1200）", { type: "大魔術(全體)" });
  assert.equal(u.status, "full"); assert.deepEqual(u.fx[0].pct, { bySsUsed: [[0, 180], [15, 660], [30, 1200]] });
  const c = parseSS("依照回答的問題類型顏色總數量給予敵方全體火屬性的傷害（效果值：250、15種顏色以上：2800、30種顏色色以上：4600）", { type: "大魔術(全體)" });
  assert.deepEqual(c.fx[0].pct, { byColorsTotal: [[0, 250], [15, 2800], [30, 4600]] });
  const h = parseSS("給予敵方全體火屬性傷害，並回復全體隊友的HP[120%,15%]", { type: "大魔術(全體)" });
  assert.equal(h.status, "full"); assert.deepEqual(h.fx[1], { type: "heal", pct: 15 });
});
test("s5 解析：統一大魔術 無視技能反彈夾在全體與屬性之間也能解析", () => {
  const r = parseSS("給予敵方全體無視技能反彈火、水屬性傷害，隊伍中精靈持有的火、水屬性越多則再加重傷害（上限值：900、900）", { type: "統一大魔術" });
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extraByUnify, { caps: [900, 900] }); assert.equal(r.fx[0].ignoreReflect, true);
});

// ---- s7：毒／持續回復／回復／延遲／阻隔／比例削減／防禦／反擊／雙重AS／無屬性變化／解除反轉 ----
const full7 = (t) => { const r = parseSS(t); assert.equal(r.status, "full", r.rest); return r.fx; };
test("s7 解析：毒（固定傷害／中毒效果／依連鎖／顏色累計）", () => {
  assert.deepEqual(full7("給予敵方全體毒攻擊固定3000傷害4回合"), [{ type: "enemyPoison", target: "all", value: 3000, turns: 4 }]);
  assert.deepEqual(full7("無視技能反彈，依照連鎖數賦予敵方全體中毒效果5回合（效果值：33000，20ch以上：66000）")[0].value, { byChain: [[0, 33000], [20, 66000]] });
  const p = full7("無視技能反彈賦予敵方全體中毒效果5回合（效果值：55000），任務中回答的問題類型顏色數量為10種顏色以上時提升效果值（效果值：55000），20種顏色以上時持續回合數增加5，再提升效果值（效果值：110000）")[0];
  assert.deepEqual(p.extra, [{ cond: { colorsTotalAtLeast: 10 }, value: 55000 }, { cond: { colorsTotalAtLeast: 20 }, value: 110000 }]);
  assert.deepEqual(p.extraTurns, [{ cond: { colorsTotalAtLeast: 20 }, turns: 5 }]);
  assert.equal(full7("給予敵方全體毒攻擊傷害3回合 [每回合 800 ?]")[0].value, 800);
});
test("s7 引擎：中毒效果值依顏色累計加成、多撐回合", () => {
  const st = team([setSS("賦予敵方全體中毒效果5回合（效果值：1000），任務中回答的問題類型顏色數量為10種顏色以上時提升效果值（效果值：1000），20種顏色以上時持續回合數增加5，再提升效果值（效果值：2000）")]);
  st.counters = { colorsTotal: 20 };
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.equal(st.enemies[0].poison, 4000);
  assert.ok(st.enemies[0].poisonTurns >= 9);
});
test("s7 解析＋引擎：持續回復（效果值／括號／20連鎖再疊一層／低HP回復更多）", () => {
  assert.deepEqual(full7("賦予全體隊友持續回復的效果8回合（效果值：20）"), [{ type: "regen", pct: 20, turns: 8 }]);
  assert.deepEqual(full7("逐漸回復全體隊友的HP4回合 [每回合 10% ?]"), [{ type: "regen", pct: 10, turns: 4 }]);
  const f = full7("逐漸回復全體隊友的HP3回合，20連鎖時又逐漸回復全體隊友的HP5回合 [每回合 15%, 25%]");
  assert.deepEqual(f[1], { type: "regen", pct: 10, turns: 5, stack: true, cond: { chainAtLeast: 20 } });
  assert.deepEqual(full7("逐漸回復全體隊友的HP5回合（效果值：20），剩餘HP在50%以下時回復更多（效果值：10）")[0].extra, [{ cond: { hpBelow: 50 }, value: 10 }]);
  const run = (chain) => { const s = team([setSS("逐漸回復全體隊友的HP3回合（效果值：15），20連鎖時又逐漸回復全體隊友的HP5回合（效果值：10）")]); s.chain = chain; runTurn(s, { ss: [{ pos: 1 }], answer: { color: "火" } }); return s.team.regenPlus?.length || 0; };
  assert.equal(run(0), 0);
  assert.equal(run(25), 1);
});
test("s7 解析＋引擎：回復（固定值／一位隊友全部／括號 ?／單屬性越多）", () => {
  assert.deepEqual(full7("回復全體隊友1000HP"), [{ type: "heal", pct: 0, flat: 1000 }]);
  assert.deepEqual(full7("回復一位隊友全部HP"), [{ type: "heal", pct: 100, one: true }]);
  assert.equal(full7("回復全體隊友中量HP [50% ?]")[0].pct, 50);
  assert.deepEqual(full7("回復全體隊友的HP（效果值：12），隊伍中單屬性的精靈數越多則回復更多（效果值：4）（上限：5階段）")[0].perCount, [{ who: { anyPure: true }, eff: 4 }]);
  const s = team([setSS("回復一位隊友全部HP"), {}]);
  s.party[0].hp = 9000; s.party[1].hp = 1000;
  runTurn(s, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.ok(s.party[0].hp > 9000 && s.party[1].hp < 9000); // K14：手順沒指定對象＝回復施放者自己（原本是最殘血的）
});
test("s7 解析＋引擎：延遲（依連鎖／低HP／中毒時又再）與阻隔傷害（升級門檻）", () => {
  assert.deepEqual(full7("依照連鎖數延遲敵方全體的攻擊回合（效果值：2，20ch以上：4）"), [{ type: "delay", turns: { byChain: [[0, 2], [20, 4]] } }]);
  assert.deepEqual(full7("延遲敵方全體的攻擊回合（效果值：1，HP20%以下時：2）")[0].extra, [{ cond: { hpBelow: 20 }, turns: 1 }]);
  assert.deepEqual(full7("使敵方全體的攻擊延遲2回合，自身處於中毒狀態時又再延遲1回合")[0].extra, [{ cond: { poisoned: true }, turns: 1 }]);
  const d = (chain) => { const s = team([setSS("依照連鎖數延遲敵方全體的攻擊回合（效果值：2，20ch以上：4）")]); s.chain = chain; runTurn(s, { ss: [{ pos: 1 }], answer: { color: "火" } }); return s.enemies[0].delay; };
  assert.ok(d(25) > d(0));
  assert.deepEqual(full7("使全體隊友2000以下的全屬性傷害失效50回合，若處於詛咒狀態時則使全體隊友3000以下的全屬性傷害失效")[0].upgrade, { cond: { cursed: true }, value: 3000 });
  assert.deepEqual(full7("依照連鎖消耗數，賦予全體隊友全屬性傷害失效5回合（效果值：1500、消耗3ch時：3000）")[0].upgrade, { cond: { consumeChain: 3 }, value: 3000 });
});
test("s7 解析＋引擎：比例削減的條件段（再＝多一刀、則＝換較大比例）", () => {
  const a = full7("無視技能反彈減少敵方單體25%HP，剩餘HP在60%以下時再減少15%HP [目前血量]")[0];
  assert.deepEqual(a.extra, [{ cond: { hpBelow: 60 }, pct: 15 }]);
  const b = full7("無視技能反彈減少敵方單體15%HP，若處於詛咒狀態則減少30%HP[目前血量]")[0];
  assert.deepEqual(b.alt, { cond: { cursed: true }, pct: 30 });
  assert.deepEqual(full7("無視技能反彈，依照特殊技能的使用次數減少敵方單體的HP（效果值：15，15次以上：20）")[0].pct, { bySsUsed: [[0, 15], [15, 20]] });
  const s = team([setSS("減少敵方單體15%HP，剩餘HP在50%以上時則減少30%HP")]);
  runTurn(s, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.ok(Math.abs(dealt(s) - 3e8) < 1e7); // HP 滿 → 換成 30%
});
test("s7 解析：防禦（點數／低HP升級／[持續?回合]）", () => {
  assert.deepEqual(full7("減輕5000點全屬性傷害2回合"), [{ type: "allyBlock", mode: "subtract", value: 5000, turns: 2 }]);
  assert.deepEqual(full7("減輕35%全屬性傷害3回合；剩餘HP在20%以下時則減輕60%，並延長5回合")[0].upgrade, { cond: { hpBelow: 20 }, value: 60, addTurns: 5 });
  assert.equal(full7("減輕全體隊友15%全屬性傷害3回合，剩餘HP在60%以下時則再減輕45%全屬性傷害")[0].upgrade.value, 60);
  assert.equal(full7("減輕25%雷屬性傷害 [持續 ? 回合]")[0].turns, 1);
});
test("s7 解析＋引擎：物理反擊（多段式）與反擊加重的低HP段", () => {
  const f = full7("全體隊友技能、多段式物理反擊待機5回合，且物理反擊時加重傷害（效果值：100）；剩餘HP在20%以下時又再加重傷害（效果值：300）");
  assert.deepEqual(f, [{ type: "counter", turns: 5, eff: 100, extra: [{ cond: { hpBelow: 20 }, eff: 300 }] }]);
  assert.equal(full7("技能物理反擊待機3回合，剩餘HP在20%以下時又再多段式物理反擊待機 [100%]")[0].eff, 0);
  const s = team([setSS("全體隊友技能物理反擊待機3回合，且物理反擊時加重傷害（效果值：100）；剩餘HP在20%以下時又再加重傷害（效果值：300）")]);
  s.party[0].hp = 1000; // 10%
  runTurn(s, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.equal(s.party[0].counter.eff, 400);
});
test("s7 解析：賦予雙重AS（同屬性攻擊力／連鎖再提升／全隊）", () => {
  const f = full7("隊伍中＜主屬性：雷、複屬性：闇＞精靈的AS攻擊次數+1效果持續3回合，並提升同屬性精靈的攻擊力（效果值：500），15連鎖時再提升（效果值：500），30連鎖時又再提升（效果值：500）");
  assert.equal(f[0].type, "asExtra"); assert.equal(f[1].type, "atkBuff"); assert.equal(f[1].turns, 3);
  assert.deepEqual(f[1].extra, [{ cond: { chainAtLeast: 15 }, value: 500 }, { cond: { chainAtLeast: 30 }, value: 500 }]);
  const g = full7("隊伍中「主屬性：火、複屬性：雷」精靈的AS攻擊次數提升為2次，持續3回合，並提升同屬性精靈的攻擊力（效果值：350）");
  assert.equal(g[0].times, 1); assert.equal(g[1].value, 350);
  assert.deepEqual(full7("在10回合之內，將全體隊友的AS攻擊次數提升為2次，並提升攻擊力（效果值：1000）").map((x) => x.type), ["asExtra", "atkBuff"]);
  assert.equal(full7("隊伍中「主屬性：火、複屬性：雷」全體隊友提升AS攻擊次數和傷害的效果3回合（攻擊次數：2，傷害：200）")[0].eff, 200);
});
test("s7 解析：無屬性變化（減傷＋攻擊強化＋連鎖再提升）", () => {
  const f = full7("將全體隊友轉為無屬性3回合，並減輕25%傷害，再給予提升攻擊力的效果（效果值：400）");
  assert.deepEqual(f, [{ type: "teamReduce", value: 25, turns: 3 }, { type: "atkBuff", value: 400, turns: 3 }]);
  const g = full7("將全屬性隊友轉為無屬性3回合，並賦予減輕80%闇屬性傷害以及提升攻擊力的效果（效果值：400），15連鎖再提升（效果值：300），30連鎖時又再提升（效果值：300）");
  assert.deepEqual(g[0], { type: "teamReduce", value: 80, turns: 3, attrs: ["闇"] });
  assert.equal(g[1].extra.length, 2);
});
test("s7 解析＋引擎：解除反轉特殊效果（依解除人數取段）", () => {
  const t = "解除全體隊友的反轉屬性，並依照解除反轉屬性的精靈數賦予全體隊友技能充填效果（3名以下效果值：1）（4名效果值：2）（5名效果值：4）";
  assert.deepEqual(full7(t)[0].tiers.map((x) => [x.min, x.fx[0].value]), [[0, 1], [4, 2], [5, 4]]);
  const s = team([setSS(t), {}]);
  s.party[1].swap = { orig: ["水", "火"], turns: 3, mult: 1 }; s.party[1].attrs = ["火", "水"];
  runTurn(s, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.deepEqual(s.party[1].attrs, ["水", "火"]);
  assert.equal(s.party[1].swap, null);
});
test("s7 解析：刪去回答（連鎖消耗／HP條件，答案選項不模擬）", () => {
  full7("依照連鎖消耗數刪除答案選項（選項數量：2個，消耗3ch時：可找出答案）");
  full7("刪除1個答案選項，消耗1連鎖可再刪除1個");
  full7("刪除2個答案選項，剩餘HP在80%以下可找出答案");
  full7("刪除2個答案選項，HP全滿時可找出答案");
});

// ---- s1：屬性特效／種族特效／強化種族攻擊／種族數攻擊 ----
test("s1 解析：屬性特效連擊的效果值分段（連鎖、HP、詛咒）與舊式 [共N%]", () => {
  let r = parseAS("消耗全體隊友MAXHP的10%，依照連鎖數對火屬性以外的敵方單體發動特效5連擊（效果值：800，10ch以上：1550）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asTeamCost", pct: 10 }, { type: "asDamage", target: "single", eff: { byChain: [[0, 800], [10, 1550]] }, hits: 5, onlyAttr: { attrs: ["火"], except: true } }]);
  r = parseAS("對雷屬性以外的敵方單體發動特效2連擊（效果值：700，HP50%以下時：2150）");
  assert.deepEqual(r.fx[0].extra, [{ cond: { hpBelow: 50 }, eff: 1450 }]);
  r = parseAS("連續答對3題可對水屬性敵方單體發動連續3次特攻攻擊[共350%]");
  assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: 250, hits: 3, onlyAttr: { attrs: ["水"] }, cond: { chainAtLeast: 3 } }]);
  r = parseAS("給予雷屬性敵方單體連續3次特效傷害，剩餘HP在80%以上時再加重傷害[300%,450%]");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].extra, [{ cond: { hpAbove: 80 }, eff: 150 }]);
});
test("s1 解析：屬性特效連擊的條件變體（HP全滿、顏色數連擊數、HP以下又再提升、10連鎖時再給予特效傷害）", () => {
  let r = parseAS("HP全滿時，可對雷屬性敵方單體發動特效3連擊（效果值：300）");
  assert.deepEqual(r.fx[0].cond, { hpAbove: 100 });
  r = parseAS("對雷、光屬性敵方單體發動特效3連擊（效果值：300），問題類型擁有2種顏色時則可4連擊，3種顏色時則可5連擊");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].hits, { byColors: [[1, 3], [2, 4], [3, 5]] });
  r = parseAS("對水屬性敵方單體發動特效5連擊（效果值：250），HP30%以下又再提升（效果值：1100）");
  assert.deepEqual(r.fx[0].extra, [{ cond: { hpBelow: 30 }, eff: 1100 }]);
  r = parseAS("使用全體隊友MAXHP的10%，對水屬性以外敵方單體發動特效5連擊（效果值：1000），10連鎖時再給予特效傷害（效果值：500）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[1].extra, [{ cond: { chainAtLeast: 10 }, eff: 500 }]);
});
test("s1 解析：屬性特效（消耗隊友MAXHP、40連鎖降低消耗、回答快上限、吸取、隊長）", () => {
  let r = parseAS("消耗全體隊友MAXHP的10%，提升給予雷屬性以外敵方單體特效傷害（效果值：900），20連鎖時又再提升特效傷害（效果值：1000），40連鎖時HP消耗量降為1%");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0], { type: "asTeamCost", pct: 10, reduced: { chainAtLeast: 40, pct: 1 } });
  r = parseAS("給予雷屬性敵方單體特效傷害（效果值：250），若回答快則再加重傷害（效果值：70）（上限值：4階段）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].extra, [{ cond: { fastAnswer: true }, eff: 280 }]);
  r = parseAS("4連鎖時可給予水屬性敵方單體特效傷害（效果值：500），並吸取敵人的HP（效果值：4）");
  assert.equal(r.fx[0].lifesteal, 4);
  r = parseAS("提升給予水屬性敵方單體的特效傷害（效果值：900），若為隊長時又再提升特效傷害（效果值：670）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].extra, [{ cond: { leader: true }, eff: 670 }]);
  r = parseAS("依照特殊技能的使用次數提升給予火、雷屬性敵方單體的特效傷害（效果值：700、20ch以上：1850）");
  assert.equal(r.status, "full");
});
test("s1 解析：種族特效（敵方若為X時再加重、X以外、全體基本攻擊、[a%,b%]）", () => {
  let r = parseAS("給予敵方全體傷害（效果值：40），敵方若為物質或魔法生物時再加重傷害（效果值：50）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asDamage", target: "all", eff: 40, raceSpecial: { races: ["物質", "魔法生物"], eff: 50 } }]);
  r = parseAS("給予敵方全體傷害，敵方若為魔族、天使時再加重傷害[220%,320%]");
  assert.deepEqual(r.fx, [{ type: "asDamage", target: "all", eff: 120, raceSpecial: { races: ["魔族", "天使"], eff: 100 } }]);
  r = parseAS("提升給予敵方單體的傷害（效果值：300），並提升給予種族為術士以外之敵人的特效傷害（效果值：250）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].raceSpecial, { races: ["術士"], eff: 250, except: true });
  r = parseAS("給予種族為物質的敵方單體特大傷害[350%?]");
  assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: 250, onlyRace: ["物質"] }]);
});
test("s1 解析：強化種族攻擊（多種族又再提升、[+a%,+b%]、多種族隊友）與種族數攻擊", () => {
  let r = parseAS("提升火屬性全體隊友的攻擊力（效果值：50），種族若為神族、術士時又再提升（效果值：50）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "asTeamBuff", value: 50, filter: { attrs: ["火"] }, raceBonus: { races: ["神族", "術士"], eff: 50 } }]);
  r = parseAS("提升火屬性隊友的攻擊力，若為妖精或亞人時又再提升[+20%,+60%]");
  assert.deepEqual(r.fx, [{ type: "asTeamBuff", value: 20, filter: { attrs: ["火"] }, raceBonus: { races: ["妖精", "亞人"], eff: 40 } }]);
  r = parseAS("提升術士、戰士隊友的攻擊力（效果值：90）");
  assert.deepEqual(r.fx, [{ type: "asTeamBuff", value: 90, filter: { races: ["術士", "戰士"] } }]);
  r = parseAS("依照戰士夥伴數大幅提升給予敵方的傷害[x40%]");
  assert.deepEqual(r.fx, [{ type: "asDamage", eff: 0, perRace: { races: ["戰士"], eff: 40 } }]);
  r = parseAS("提升給予敵方單體的傷害（效果值：100），並依照天使與妖精夥伴數又再提升（效果值：100）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].perRace, { races: ["天使", "妖精"], eff: 100 });
});
test("s1 引擎：多種族／以外的 raceSpecial、onlyRace、多種族隊友強化", () => {
  const enemies = [{ pos: "中", attr: "雷", hp: 1e9, race: "魔族" }];
  const run = (text) => { const st = team([{ as1: { fx: parseAS(text).fx } }], enemies); runTurn(st, { ss: [], answer: { color: "火" } }); return dealt(st); };
  const plain = run("提升給予敵方單體的傷害（效果值：100）");
  assert.ok(run("提升給予敵方單體的傷害（效果值：100），並提升給予種族為魔族、天使之敵人的特效傷害（效果值：100）") > plain);
  assert.equal(run("提升給予敵方單體的傷害（效果值：100），並提升給予種族為魔族以外之敵人的特效傷害（效果值：900）"), plain);
  assert.equal(run("給予種族為天使的敵方單體特大傷害[350%?]"), 0);
  assert.ok(run("給予種族為魔族的敵方單體特大傷害[350%?]") > 0);
  // 卡片預設種族是戰士：吃得到「術士、戰士」強化，吃不到「神族、天使」
  const atk = "提升給予敵方單體的傷害（效果值：100）。";
  assert.ok(run(atk + "提升術士、戰士隊友的攻擊力（效果值：100）") > plain);
  assert.equal(run(atk + "提升神族、天使隊友的攻擊力（效果值：100）"), plain);
});

// ---------- s6：強化／提升系列 ----------
test("s6 強化傷害：舊 [+X%] 寫法、連鎖加成、自身條件加成", () => {
  let r = parseSS("中幅提升雷屬性隊友的攻擊力[+20%,持續3回合]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "atkBuff", value: 20, turns: 3, filter: { attrs: ["雷"] } }]);
  r = parseSS("提升水、雷屬性隊友的攻擊力3回合，20連鎖時又再提升3回合[+50%,+200%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "atkBuff", value: 50, turns: 3, extra: [{ cond: { chainAtLeast: 20 }, value: 150 }], filter: { attrs: ["水", "雷"] } }]);
  r = parseSS("提升水、雷屬性隊友的攻擊力3回合（效果值：50），20連鎖時又再提升3回合（效果值：150）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra, [{ cond: { chainAtLeast: 20 }, value: 150 }]);
  r = parseSS("提升雷屬性隊友的攻擊力2回合（效果值：100），20連鎖時又再提升並將效果延長4回合（效果值：150）");
  assert.deepEqual(r.fx[0].upgrade, { cond: { chainAtLeast: 20 }, addTurns: 4 });
  r = parseSS("大幅提升自己的攻擊力4回合，自身處於中毒狀態時又再提升[+300%,+1200%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "atkBuff", self: true, value: 300, turns: 4, extra: [{ cond: { poisoned: true }, value: 900 }] }]);
  r = parseSS("提升自己的攻擊力1回合（效果值：200），自身處於詛咒或異常狀態時又再提升（效果值：800）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra, [{ cond: { cursed: true }, value: 800 }]);
  r = parseSS("提高自身力量2回合[+350%?]"); assert.equal(r.status, "full"); assert.equal(r.fx[0].value, 350);
  r = parseSS("提升雷屬性全體隊友的攻擊力4回合（效果值：100），隊伍中單屬性的精靈數越多則又再提升（效果值：150）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].perCount, [{ who: { anyPure: true }, eff: 150 }]);
});
test("引擎：強化傷害 N 連鎖時又再提升（效果值加成）與 perCount", () => {
  const t = "提升火屬性隊友的攻擊力3回合（效果值：50），5連鎖時又再提升3回合（效果值：150）"; // 連鎖 ≥20 時引擎還有別的 0.8 倍（與本技能無關），所以用 5
  const run = (chain) => { const s = team([{ ...setSS(t), ...asDmg }]); s.chain = chain; runTurn(s, { ss: [{ pos: 1 }], answer: { color: "火" } }); return dealt(s) / (1 + (chain + 1) / 100); };
  assert.ok(Math.abs(run(5) / run(0) - (200 + 200) / (200 + 50)) < 1e-9); // AS 本身 100 ＋ 強化
  const p = "提升火屬性全體隊友的攻擊力4回合（效果值：100），隊伍中持有的屬性越多，則又再提升（效果值：50）（上限：5階段）";
  const s = team([{ ...setSS(p), ...asDmg }, { attr: ["水"] }]); runTurn(s, { ss: [{ pos: 1 }], answer: { color: "火" } });
  const b = team([{ ...asDmg }, { attr: ["水"] }]); runTurn(b, { ss: [], answer: { color: "火" } });
  assert.ok(Math.abs(dealt(s) / dealt(b) - (100 + 100 + 100 + 100) / (100 + 100)) < 1e-9); // 2 種屬性 → +100
});
test("s6 提昇：爆擊率升級段（連鎖／HP／必定／純屬性越多）與累計承受傷害分段", () => {
  let r = parseSS("每回合消耗全體隊友MAXHP的10%，提升全體隊友的攻擊力20回合（效果值：300），且有20%的機率發動爆擊，20連鎖以上爆擊率提升（效果值：20），40連鎖以上又再提升（效果值：20）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1].critExtra, [{ cond: { chainAtLeast: 20 }, value: 20 }, { cond: { chainAtLeast: 40 }, value: 20 }]);
  r = parseSS("每回合消耗全體隊友MAXHP的10%，單水屬性精靈越多，單水屬性精靈的攻擊力提升越多，持續6回合（上限值：1500），並有極低機率發動爆擊；剩餘HP在60%以上時發動則必定爆擊");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1].critExtra, [{ cond: { hpAbove: 60 }, value: 100 }]);
  r = parseSS("每回合消耗全體隊友MAXHP的15%，提升全體隊友的攻擊力4回合（效果值：150），並有5%機率發動爆擊，隊伍中單屬性的精靈越多，則又再提升攻擊力與爆擊率（效果值：150、3）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual([r.fx[1].perCount, r.fx[1].critPerCount], [[{ who: { anyPure: true }, eff: 150 }], [{ who: { anyPure: true }, eff: 3 }]]);
  r = parseSS("每回合消耗全體隊友MAXHP的10%，提升全體隊友的攻擊力4回合（效果值：275），並有5%的機率發動爆擊，剩餘HP在50%以下時提高發動爆擊機率20%");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1].critExtra, [{ cond: { hpBelow: 50 }, value: 20 }]);
  r = parseSS("依照累計承受傷害次數賦予提升全體隊友的傷害和爆擊率，並於回合結束後消耗MAXHP的效果20回合（效果值：350、5%、5%）（40次以上：700、10%、3%）（80次以上：1050、15%、1%）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1].value, { byHitsTaken: [[0, 350], [40, 700], [80, 1050]] }); assert.deepEqual(r.fx[0].pct, { byHitsTaken: [[0, 5], [40, 3], [80, 1]] });
});
test("引擎：必定爆擊（剩餘HP 60%以上）把爆擊率推到 100%", () => {
  const run = (t) => { const s = team([{ ...setSS(t), ...asDmg }]); runTurn(s, { ss: [{ pos: 1 }], answer: { color: "火" } }); return { d: dealt(s), cm: s.rules.critMult }; };
  const a = run("提升全體隊友的攻擊力3回合（效果值：100），並有20%的機率發動爆擊"), b = run("提升全體隊友的攻擊力3回合（效果值：100），並有20%的機率發動爆擊，剩餘HP在60%以上時發動則必定爆擊");
  assert.ok(Math.abs(b.d / a.d - b.cm / (1 + 0.2 * (b.cm - 1))) < 1e-9);
});
test("s6 提升能力數值：詛咒／HP 低加成、減少一項提升另一項、融合強化", () => {
  let r = parseSS("提升全體隊友250攻擊力和HP，並回復HP（效果值：25），自身處於詛咒狀態時，攻擊力和HP再提升2500（上限值：4000）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0], { type: "statUp", value: 250, cap: 4000, extra: [{ cond: { cursed: true }, value: 2500 }] });
  r = parseSS("減少全體隊友2000HP，提升全體隊友4000攻擊力（上限值：4000），並回復HP（效果值：50），剩餘HP在50%以下時則又再提升2000攻擊力和上限值");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0], { type: "statUp", atk: 4000, hp: -2000, cap: 4000, extra: [{ cond: { hpBelow: 50 }, atk: 2000, hp: 0, capAdd: 2000 }] });
  r = parseSS("賦予全體隊友攻擊力能力數值提升與HP能力數值下降的效果（攻擊力：4000，HP：-2000，上限值：4000）（詛咒狀態時：6000，-2000，6000）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra, [{ cond: { cursed: true }, atk: 2000, hp: 0, capAdd: 2000 }]);
  r = parseSS("隊伍中精靈持有的屬性越多，提升全體隊友越多攻擊力和HP的能力數值（上限值：5屬性時8000、8000）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "statUp", atk: 8000, hp: 8000, scale: "attrs" }]);
  r = parseSS("隊伍中持有的屬性越多或EX-AS的精靈越多，賦予全體隊友提升能力數值的效果（EX-AS為0隻的上限值：5屬性4000、4000）（EX-AS為1隻的上限值：5屬性6000、6000）（EX-AS為2隻的上限值：5屬性8000、8000）（EX-AS為3隻以上的上限值：5屬性10000、10000）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].byLegend, [4000, 6000, 8000, 10000]);
  r = parseSS("賦予連鎖數加10的效果，隊伍中精靈持有的屬性越多，全體隊友造成的傷害強化越多5回合（上限值：500），並永續提升攻擊力和HP的能力數值（上限值：5屬性10000、10000）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.map((f) => f.type), ["chainAdd", "atkBuff", "statUp"]);
});
test("引擎：statUp 詛咒加成、HP 專用、融合強化依屬性數", () => {
  const t = "提升全體隊友250攻擊力和HP，自身處於詛咒狀態時再提升1500（上限值：2000）";
  const s = team([setSS(t)]); runTurn(s, { ss: [{ pos: 1 }], answer: null }); assert.equal(s.party[0].statUp.atk, 250);
  const c = team([setSS(t)]); c.party[0].curse = 1; runTurn(c, { ss: [{ pos: 1 }], answer: null }); assert.equal(c.party[0].statUp.atk, 1750);
  const h = team([setSS("提升全體隊友250HP，剩餘HP在20%以下時又再提升2750（上限值：4000）")]); runTurn(h, { ss: [{ pos: 1 }], answer: null });
  assert.equal(h.party[0].statUp.hp, 250); assert.equal(h.party[0].statUp.atk, 0); // HP 專用不加攻擊
  const f = team([setSS("隊伍中精靈持有的屬性越多，提升全體隊友越多攻擊力和HP的能力數值（上限值：5屬性時8000、8000）")]); runTurn(f, { ss: [{ pos: 1 }], answer: null });
  assert.equal(f.party[0].statUp.atk, 800); // 1 種屬性 → 10%
});
test("s6 AS強化領域與連鎖強擊：解析", () => {
  let r = parseSS("賦予領域提升全體隊友以答題攻擊時給予的雷屬性傷害效果值的效果5回合（效果值：100），並依照累積回復量再提升效果值（上限值：25萬回復1400）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "atkBuff", value: 100, turns: 5, filter: { attrs: ["雷"] }, field: true, byCounter: [{ counter: "healed", cap: 250000, max: 1300 }] }]);
  r = parseSS("消耗隊友MAXHP的1%，賦予領域提升全體隊友以答題攻擊時給予的火、水屬性傷害效果值的效果10回合（效果值：200），並依照累計承受傷害次數再提升效果值（上限值：60次3000）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.map((f) => f.type), ["teamDamagePct", "atkBuff"]); assert.deepEqual(r.fx[1].byCounter, [{ counter: "hitsTaken", cap: 60, max: 2800 }]);
  r = parseSS("全體隊友中單雷屬性的精靈於任務中解答給予傷害時，賦予增加連鎖數的效果2回合（效果值：1），此技能效果在1回合內達成增加連鎖數15以上時，持續回合數增加1");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "chainOnHit", who: { pure: "雷" }, turns: 2, value: 1, extendAt: 15, extendBy: 1 }]);
});
test("引擎：連鎖強擊（符合對象的隊友答題攻擊打到傷害時連鎖 +N）", () => {
  const t = "全體隊友中單火屬性的精靈於任務中解答給予傷害時，賦予增加連鎖數的效果2回合（效果值：1）";
  const s = team([{ ...setSS(t), ...asDmg }, { attr: ["水"], ...asDmg }]);
  runTurn(s, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.equal(s.chain, 2); // 答題 +1、單火精靈（只有 1 號）打到傷害 +1
  runTurn(s, { ss: [], answer: { color: "水" } });
  assert.equal(s.chain, 3); // 水屬性題：只有 2 號出手，不符合單火 → 只有答題 +1
});

// ---- s3：強化攻擊系 AS（隊友增益）----
test("s3 解析：依連鎖／顏色／SS 次數分段的回復與強化（extra 差額）", () => {
  let r = parseAS("依照連鎖數回復水屬性全體隊友的HP（效果值：10，5ch以上：14）。依照連鎖數提水屬性全體隊友的攻擊力（效果值：100，5ch以上：140）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx.find((f) => f.type === "asTeamBuff"), { type: "asTeamBuff", value: 100, filter: { attrs: ["水"] }, extra: [{ cond: { chainAtLeast: 5 }, eff: 40 }] });
  r = parseAS("依照特殊技能的使用次數提升火、水屬性全體隊友的攻擊力（效果值：80、10次以上：170），擁有複屬性的精靈又再提升（效果值：60）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra, [{ cond: { ssUsedAtLeast: 10 }, eff: 90 }]);
  r = parseAS("依照問題類型的顏色數量提升雷、光屬性全體隊友的攻擊力，並減輕全屬性傷害（1種顏色效果值：90、10）（2種顏色效果值：160、15）（3種顏色效果值：300、20）");
  assert.equal(r.status, "full"); assert.equal(r.fx[1].extra[1].eff, 5);
  r = parseAS("依照連鎖數連續攻擊敵方單體3次（3ch以上：250，10ch以上：800，20ch以上：1500）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].cond, { chainAtLeast: 3 });
});
test("s3 解析：括號條件值（詛咒／HP／隊長／提升狀態／結晶）", () => {
  let r = parseAS("回復火、闇屬性全體隊友的HP（效果值：9，處於詛咒或異常狀態時：16）。提升全體隊友的攻擊力（效果值：80，若為隊長時：200）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra, [{ cond: { cursed: true }, eff: 7 }]); assert.deepEqual(r.fx[1].extra, [{ cond: { leader: true }, eff: 120 }]);
  r = parseAS("裝備中的潛在結晶為1個以下時，回復火、闇屬性全體隊友的HP（效果值：33）。提升全體隊友的攻擊力（效果值：230，處於詛咒或異常狀態時：130）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "asHeal").cond, { crystalsAtMost: 1 });
  r = parseAS("提升全體隊友的攻擊力（效果值：50），複屬性為水、光屬性時又再提升（效果值：150）。對敵方單體進行連續攻擊（連擊數：3、傷害：100）（基礎能力數值在提升狀態或強化反轉狀態時連擊數：5，傷害：1000）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "asDamage").hitsIf, { cond: { statBoosted: true }, hits: 5 });
});
test("s3 解析：舊式 [+N%] 強化攻擊（隊長／連鎖／顏色分段）", () => {
  let r = parseAS("巨幅提升火屬性隊友的攻擊力，若為隊長時又再提升[+30%,+40%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "asTeamBuff", value: 30, filter: { attrs: ["火"] }, extra: [{ cond: { leader: true }, eff: 10 }] }]);
  r = parseAS("7連鎖時可提升水屬性隊友的攻擊力，20連鎖時又再提升[+80%,+180%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0], { type: "asTeamBuff", value: 80, filter: { attrs: ["水"] }, cond: { chainAtLeast: 7 }, extra: [{ cond: { chainAtLeast: 20 }, eff: 100 }] });
  r = parseAS("大幅提升水屬性隊友的攻擊力，問題類型的顏色增加時又再提升[+20%,+40%,+70%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra, [{ cond: { colorsAtLeast: 2 }, eff: 20 }, { cond: { colorsAtLeast: 3 }, eff: 30 }]);
  r = parseAS("回復雷屬性隊友的HP，並提升雷屬性隊友的攻擊力[11%,+20%]");
  assert.equal(r.status, "full"); assert.equal(r.fx[0].pct, 11); assert.equal(r.fx[1].value, 20);
  r = parseAS("隊伍中雷屬性卡片在3張以下時，可提升水、雷屬性隊友的攻擊力（效果值：80）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].cond, { partyAttrAtMost: { attr: "雷", n: 3 } });
});
test("s3 解析：回復更多／提升更多／兩個值／隊伍組成 perCount", () => {
  let r = parseAS("回復火屬性隊友的HP（效果值：10），7連鎖時不但回復更多（效果值：5），又可提升火屬性隊友的攻擊力（效果值：70），複屬性為水屬性時又再提升（效果值：50）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "asHeal").extra, [{ cond: { chainAtLeast: 7 }, eff: 5 }]);
  r = parseAS("回復全體隊友的HP（效果值：13），並提升水屬性隊友的攻擊力（效果值：40）；10連鎖時提升更多（效果值：120），若為隊長恢復更多（效果值：15）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "asTeamBuff").extra, [{ cond: { chainAtLeast: 10 }, eff: 120 }]);
  r = parseAS("回復全體隊友的HP並提升攻擊力（效果值：5、80），隊伍中精靈持有的屬性越多，效果值提升越多（效果值：1、15）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1].perCount, [{ attrs: true, eff: 15 }]);
  r = parseAS("提升全體隊友的攻擊力（效果值：80），隊伍中種族數越多則又再提升（效果值：40）（上限：5階段）。減輕全體隊友的全屬性傷害，隊伍中種族數越多則減輕更多（效果值：4）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "asPartyReduce").perCount, [{ raceKinds: true, eff: 4 }]);
  r = parseAS("提升火、雷屬性全體隊友的攻擊力（效果值：120）。隊伍中EX-AS的精靈越多，更加減輕全體隊友的全屬性傷害（效果值：5）（上限：4階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].perCount, [{ who: { legend: true }, eff: 5, max: 4 }]);
  r = parseAS("提升全體隊友的攻擊力（效果值：90），並連續攻擊敵方單體2次（效果值：150），隊伍中持有的屬性越多時再提升連擊數，加重連擊傷害（效果值：1、70）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "asDamage").perCount, [{ attrs: true, hits: 1, eff: 70 }]);
  r = parseAS("提升全體隊友的攻擊力（效果值：90）。種族為神族、戰士的精靈越多，連續攻擊敵方單體5次（效果值：200）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "asDamage").perRace, { races: ["神族", "戰士"], eff: 200 });
});
test("s3 引擎：新增條件 ssUsedAtLeast／counterAtLeast／crystalsAtMost／noSameMain／statBoosted／partyAttrAtMost", () => {
  const u = (attrs) => ({ attrs, crystals: [{ active: true }], statUp: { atk: 0, hp: 0 }, hp: 1 });
  const a = u(["火"]), b = u(["水"]);
  const st = { all: [], party: [a, b], chain: 0, counters: { asCount: 3 }, ssUsedTotal: 2, rules: {} };
  assert.ok(condOK(st, a, { ssUsedAtLeast: 2 })); assert.ok(!condOK(st, a, { ssUsedAtLeast: 3 }));
  assert.ok(condOK(st, a, { counterAtLeast: { k: "asCount", n: 3 } })); assert.ok(!condOK(st, a, { counterAtLeast: { k: "asCount", n: 4 } }));
  assert.ok(condOK(st, a, { crystalsAtMost: 1 })); assert.ok(!condOK(st, a, { crystalsAtMost: 0 }));
  assert.ok(condOK(st, a, { noSameMain: true })); st.party.push(u(["火"])); assert.ok(!condOK(st, a, { noSameMain: true }));
  assert.ok(!condOK(st, a, { statBoosted: true })); a.statUp.atk = 1; assert.ok(condOK(st, a, { statBoosted: true }));
  assert.ok(condOK(st, a, { partyAttrAtMost: { attr: "火", n: 2 } })); assert.ok(!condOK(st, a, { partyAttrAtMost: { attr: "火", n: 1 } }));
});

// ---- t1：狀態圖示計數、重擊連鎖領域、守護之幕、屬性數分段解除、反轉持續回合隨精靈數 ----
test("t1 解析：強化精靈（持續回復＆減輕傷害＆能力提升）／強化擊破 perKill", () => {
  let r = parseSS("賦予全體隊友持續回復和減輕全屬性傷害的效果4回合（效果值：15、10），並賦予提升攻擊力和HP各400的效果（上限值：4000）（發動中僅自己無法行動）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "regen", pct: 15, turns: 4 }, { type: "teamReduce", value: 10, turns: 4 }, { type: "statUp", value: 400, cap: 4000 }, { type: "selfSeal", turns: 4 }]);
  r = parseSS("賦予提升全體隊友傷害的效果50回合（效果值：400），隊友給予敵方最後一擊時又再提升效果值（效果值：150、上限值：1800）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "atkBuff", value: 400, turns: 50, perKill: { value: 150, cap: 1800 } }]);
});
test("t1 解析：狀態圖示（cdReduce／AS 特效與減傷分段／右方充填）與敵方合計 HP 連鎖", () => {
  let r = parseSS("無視技能反彈，給予敵方全體火屬性傷害（效果值：30000），隊友每獲得狀態圖示5次時，減少所需答對數（減少值：1、下限值：10）（不會成為敵方技能「盜取」、特殊技能「技能複製」的對象）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1], { type: "cdReduce", per: 5, by: 1, min: 10, counter: "icons" });
  r = parseAS("依照隊友獲得狀態圖示的次數，對雷屬性以外敵方單體發動特效（效果值：700，40次以上：2500，80次以上：4500）。依照隊友獲得狀態圖示的次數，賦予減輕全屬性傷害的效果（效果值：17，40次以上：15，80次以上：10），80次以上時再賦予右方相鄰隊友技能充填的效果（效果值：1）（技能充填效果可重複）。連續攻擊敵方單體3次（效果值：1000）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0], { type: "asDamage", target: "single", eff: { byIcons: [[0, 700], [40, 2500], [80, 4500]] }, onlyAttr: { attrs: ["雷"], except: true } });
  assert.deepEqual(r.fx[1].value, { byIcons: [[0, 17], [40, 15], [80, 10]] });
  assert.deepEqual(r.fx[2], { type: "asChargeRight", value: 1, cond: { iconsAtLeast: 80 } });
  r = parseAS("依照連鎖數連續攻擊敵方單體3次（效果值：100，40ch以上：3000，80ch以上：6000）。依照敵人的合計HP賦予增加連鎖數的效果（未滿1000萬：2、1000萬以上：12）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.at(-1), { type: "asChainAdd", value: { byEnemyHp: [[0, 2], [1e7, 12]] } }); // 攻擊在前、加連鎖在後
  r = parseSS("無視技能反彈給予敵方全體水屬性傷害（效果值：100），並依照隊友獲得狀態圖示的次數再加重傷害（上限值：45次9000）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].byCounter, [{ counter: "statusIcons", cap: 45, max: 9000 }]);
  r = parseAS("依照隊友獲得狀態圖示的次數回復全體隊友的HP（效果值：12，20次以上：21）。依照隊友獲得狀態圖示的次數提升全體隊友的攻擊力（效果值：90，20次以上：180，40次以上：280）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1].extra, [{ cond: { iconsAtLeast: 20 }, eff: 90 }, { cond: { iconsAtLeast: 40 }, eff: 100 }]);
});
test("t1 解析：強化反轉（光・闇）持續回合隨精靈數增加＋回復／減傷／起死回生", () => {
  const r = parseSS("反轉隊伍中「主屬性：水、複屬性：光・闇」的精靈的屬性2回合，並提升基礎能力數值（首次發動2倍，6次上限值2.5倍），再賦予持續回復、減輕傷害、起死回生的效果（效果值：15、10、20），隊伍中「主屬性：水、複屬性：光・闇」的精靈越多，越提升持續回合（效果值：1）（上限：5階段）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx.map((f) => f.type), ["attrSwap", "regen", "teamReduce", "guts"]);
  assert.deepEqual([r.fx[1].pct, r.fx[2].value, r.fx[3].pct, r.fx[3].turns], [15, 10, 20, 2]);
  assert.deepEqual(r.fx[0].turnsPer, { who: { or: [{ main: "水", sub: "光" }, { main: "水", sub: "闇" }] }, value: 1, stages: 5 });
});
test("t1 解析：布蘭迪 AS（連鎖傷害＋自身充填、水屬性強化＋複屬性）", () => {
  const r = parseAS("依照連鎖數提升給予敵方單體的傷害（10ch以上效果值：1000，20ch以上：2500，100ch以上：5000，額外賦予自身技能充填１）。依照連鎖數，提升水屬性全體隊友的攻擊力，擁有複屬性的精靈又再提升（效果值：200、200，20ch以上：250、250、100ch以上：300、300）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].eff, { byChain: [[10, 1000], [20, 2500], [100, 5000]] });
  assert.deepEqual(r.fx[1], { type: "asSelfCharge", value: 1, cond: { chainAtLeast: 100 } });
  assert.deepEqual(r.fx[2].extra, [{ cond: { chainAtLeast: 20 }, eff: 50 }, { cond: { chainAtLeast: 100 }, eff: 50 }]);
  assert.deepEqual(r.fx[3].who, { hasSub: true });
});
test("t1 解析：守護之幕（詛咒）與重擊連鎖領域", () => {
  let r = parseSS("賦予隊伍中「主屬性：水、複屬性：不限」的全體隊友「回合結束時消耗MAXHP的30％，一次性使敵方技能「詛咒」失效的效果」（效果持續至敵方技能失效為止）；100ch以上時，則賦予「回合結束時消耗MAXHP的20％，一次性使敵方技能「詛咒」失效的效果」（效果持續至敵方技能失效為止）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "curseGuard", who: { main: "水", sub: "any" }, pct: 30, alt: { cond: { chainAtLeast: 100 }, pct: 20 } }]);
  r = parseSS("5回合之內，領域內「『主屬性：水、複屬性：不限』的隊友每次造成一定以上的累計屬性傷害時，賦予增加連鎖數的效果（效果值：3）」//【答題攻擊】水屬性傷害：50萬，火、雷、光、闇屬性傷害：50萬、1回合內的連鎖數增加上限：150//【攻擊特殊技能】水屬性傷害：50萬，火、雷、光、闇屬性傷害：50萬、1回合內的連鎖數增加上限：750");
  assert.equal(r.status, "full"); assert.equal(r.fx.length, 1);
  assert.deepEqual([r.fx[0].type, r.fx[0].turns, r.fx[0].value, r.fx[0].cap, r.fx[0].thr.as["火"]], ["fieldChain", 5, 3, { as: 150, ss: 750 }, 500000]);
});
test("t1 解析：希蘿 AS／SS（屬性數分段）", () => {
  let r = parseAS("提升全體隊友的攻擊力（效果值：300），再依照隊伍中持有的屬性數提升（效果值：60）（上限：5階段）。回復全屬性隊友的HP（效果值：15），再依照隊伍中持有的屬性數提升（效果值：1）（上限：5階段）");
  assert.equal(r.status, "full");
  assert.deepEqual([r.fx.find((f) => f.type === "asTeamBuff").perCount, r.fx.find((f) => f.type === "asHeal").perCount], [[{ attrs: true, eff: 60 }], [{ attrs: true, eff: 1 }]]);
  r = parseSS("使用全體隊友MAXHP的10%，無視技能反彈解除敵方全體的防禦、防護牆、阻隔傷害、屬性吸收、鐵壁防禦，並依照隊伍中持有的屬性額外解除效果。//【屬性數4種】再額外解除技能反彈//【屬性數5種】無須消耗全體隊友MAXHP即可發動");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0], { type: "teamDamagePct", pct: 10, cond: { attrsAtMost: 4 } }); assert.deepEqual(r.fx[1].extra, [{ cond: { attrsAtLeast: 4 }, what: "技能反彈" }]);
  r = parseSS("無視技能反彈解除敵方全體的防禦、防護牆、阻隔傷害、屬性吸收，並給予水屬性傷害（效果值：1500），並依照隊伍中持有的屬性額外解除效果並加重傷害。//【屬性數4種】再額外解除屬性免疫、多層防護、鐵壁防禦，給予水屬性傷害（效果值：2500）//【屬性數5種】再額外解除屬性結界、屬性多重結界、SS抗性/AS弱化並給予水屬性傷害（效果值：4000）");
  assert.equal(r.status, "full"); assert.equal(r.fx.length, 2); assert.deepEqual(r.fx[1].extra, [{ cond: { attrsAtLeast: 4 }, value: 1000 }, { cond: { attrsAtLeast: 5 }, value: 1500 }]); // 總值 1500→2500→4000
});
test("t1 引擎：condOK 屬性數／狀態圖示次數", () => {
  const a = { attrs: ["火"], hp: 1, statUp: { atk: 0, hp: 0 } }, b = { attrs: ["水"], hp: 1, statUp: { atk: 0, hp: 0 } };
  const st = { all: [], party: [a, b], chain: 0, counters: { statusIcons: 40 }, rules: {} };
  assert.ok(condOK(st, a, { attrsAtLeast: 2 })); assert.ok(!condOK(st, a, { attrsAtLeast: 3 })); assert.ok(condOK(st, a, { attrsAtMost: 2 })); assert.ok(!condOK(st, a, { attrsAtMost: 1 }));
  assert.ok(condOK(st, a, { iconsAtLeast: 40 })); assert.ok(!condOK(st, a, { iconsAtLeast: 41 }));
});
test("t1 引擎：狀態圖示計數（SS 強化放圖示）→ AS 特效分段、cdReduce、dispel 依屬性數", () => {
  // 放一次全體強化（regen＋減傷，2 隻隊友）→ 4 個圖示
  const st = team([{ ss1: { name: "強化", cd: 1, fx: parseSS("賦予全體隊友持續回復和減輕全屬性傷害的效果4回合（效果值：15、10），並賦予提升攻擊力和HP各400的效果（上限值：4000）").fx } }, { attr: ["水"] }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.counters.statusIcons, 6); // regen、teamReduce、statUp 各 2 隻
  // cdReduce：每 5 次 −1（下限 10）
  const u = st.party[0]; u.card.ss1 = { name: "印", cd: 12, fx: parseSS("無視技能反彈，給予敵方全體火屬性傷害（效果值：100），隊友每獲得狀態圖示5次時，減少所需答對數（減少值：2、下限值：10）").fx };
  runTurn(st, { ss: [], answer: null });
  assert.equal(st.party[0].cdIcons >= 6, true);
  // dispel：屬性數 2 → 只清第一段（防禦），屬性免疫段要 4 種屬性
  const st2 = team([{ ss1: { name: "解除", cd: 1, fx: parseSS("無視技能反彈解除敵方全體的防禦、防護牆、阻隔傷害、屬性吸收，並給予水屬性傷害（效果值：1500），並依照隊伍中持有的屬性額外解除效果並加重傷害。//【屬性數4種】再額外解除屬性免疫、多層防護、鐵壁防禦，給予水屬性傷害（效果值：2500）//【屬性數5種】再額外解除屬性結界、屬性多重結界、SS抗性/AS弱化並給予水屬性傷害（效果值：4000）").fx } }, { attr: ["水"] }]);
  st2.enemies[0].ironwall = true; st2.enemies[0].block = 99; st2.enemies[0].barrier = { 水: { mode: "amount", value: 1e12 } };
  runTurn(st2, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st2.enemies[0].block, 0); assert.equal(st2.enemies[0].ironwall, true, "鐵壁要 4 種屬性才解除");
});
test("t1 引擎：守護之幕擋一次詛咒、重擊連鎖領域依累計傷害加連鎖", () => {
  const st = team([{ attr: ["水"], ss1: { name: "守", cd: 1, fx: parseSS("賦予隊伍中「主屬性：水、複屬性：不限」的全體隊友「回合結束時消耗MAXHP的30％，一次性使敵方技能「詛咒」失效的效果」（效果持續至敵方技能失效為止）").fx } }]);
  st.enemies[0].cycle = [[{ type: "curse", statDown: 5000 }], []];
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.party[0].guard, null, "詛咒被擋掉後效果結束"); assert.equal(st.party[0].curse || 0, 0);
  const st2 = team([{ attr: ["水"], ss1: { name: "領域", cd: 1, fx: parseSS("5回合之內，領域內「『主屬性：水、複屬性：不限』的隊友每次造成一定以上的累計屬性傷害時，賦予增加連鎖數的效果（效果值：3）」//【答題攻擊】水屬性傷害：1萬，火、雷、光、闇屬性傷害：1萬、1回合內的連鎖數增加上限：9//【攻擊特殊技能】水屬性傷害：1萬，火、雷、光、闇屬性傷害：1萬、1回合內的連鎖數增加上限：750").fx }, as1: { fx: parseAS("提升給予敵方單體的傷害（效果值：300）").fx } }]);
  runTurn(st2, { ss: [{ pos: 1 }], answer: { color: "水" } });
  assert.ok(st2.chain >= 3 && st2.chain <= 9 + 3, "AS 單回合加連鎖受上限 9 限制：" + st2.chain);
});

// ---------- x1：EX-AS 模式（隊伍編輯選 EX-AS 就不能放 SS，進 L 看 EX-AS 條件）----------
import { parseLCondition, parseExEffect } from "../potfx.js";
test("x1 條件解析：正確答題／連鎖／隊長／HP 回滿／受傷／2 秒內／累積傷害／任何一個", () => {
  assert.deepEqual(parseLCondition("達成「連鎖數達5次以上」"), { type: "chain", n: 5 });
  assert.deepEqual(parseLCondition("「正確答題」達成5次"), { type: "answers", n: 5 });
  assert.deepEqual(parseLCondition("達成「設為隊長」"), { type: "leader" });
  assert.deepEqual(parseLCondition("「隊友精靈的HP從未滿100%變為100%」達成10次"), { type: "hpFull", n: 10 });
  assert.deepEqual(parseLCondition("達成「隊友精靈受到傷害合計20次」"), { type: "hitsTaken", n: 20 });
  assert.deepEqual(parseLCondition("「在2秒內正確答題1次」"), { type: "fast", sec: 2, n: 1 });
  assert.deepEqual(parseLCondition("達成「答題攻擊所給予的累積追加傷害量達100萬以上」"), { type: "asDmg", n: 1e6 });
  assert.deepEqual(parseLCondition("「正確回答2色以上的問題類型」達成2次"), { type: "colorsAnswered", n: 2, times: 2 });
  assert.deepEqual(parseLCondition("達成「正確答題2次、正確回答3色的問題類型1次」任何一個"), { any: [{ type: "answers", n: 2 }, { type: "colorsAnswered", n: 3, exact: true }] });
  assert.deepEqual(parseLCondition("「正確答題」達成5次，或是「正確回答2色以上的問題類型」達成2次"), { any: [{ type: "answers", n: 5 }, { type: "colorsAnswered", n: 2, times: 2 }] });
  assert.deepEqual(parseLCondition("達成「消耗10連鎖」"), { type: "chainSpend", n: 10 });
});
test("x1 效果解析：若為EX-AS精靈則較大數值、起死回生、持續回合／條件式／全體化＋連續化＋貫穿", () => {
  const a = parseExEffect("【持續回合數：5回合】賦予全體隊友減輕傷害、回復及提升攻擊力的效果（效果值：10、10、175），若為EX-AS精靈則賦予回復及提升攻擊力的效果（效果值：15、15、350）。提升全體隊友1031攻擊力和HP（上限值：12372）。使遭受致命傷害的隊友精靈以70％HP狀態復活（僅限一次）");
  assert.equal(a.turns, 5); assert.deepEqual(a.rest, []);
  assert.deepEqual(a.items, [{ k: "reduce", v: 10 }, { k: "regen", v: 10 }, { k: "atk", v: 175 }, { k: "guts", pct: 70 }]);
  assert.deepEqual(a.exItems, [{ k: "reduce", v: 15 }, { k: "regen", v: 15 }, { k: "atk", v: 350 }]);
  same(a.fx, [{ type: "statUp", value: 1031, cap: 12372 }]);
  const b = parseExEffect("達成條件時，AS範圍轉為全體化且貫穿防禦、阻隔傷害、屬性吸收，並加重傷害（效果值：1000）");
  assert.equal(b.turns, null); assert.deepEqual(b.mods, { all: true, pierce: { def: true, block: true, absorb: true }, eff: 1000 }); assert.deepEqual(b.rest, []);
  const c = parseExEffect("連續2回合發動3次AS，並加重傷害（效果值：100）");
  assert.equal(c.turns, 2); assert.deepEqual(c.mods, { times: 3, eff: 100 });
  const d = parseExEffect("AS範圍轉為全體化2回合，並加重傷害（效果值：500），消耗3連鎖時則又再加重（效果值：2000）");
  assert.deepEqual(d.mods, { all: true, eff: 500, effChain: { n: 3, eff: 2000 } }); assert.equal(d.turns, 2);
});
const exTeam = (cards, flags = [], enemies = [{ pos: "中", attr: "雷", hp: 1e9 }]) => {
  const db = { cards: {}, crystals: {} };
  cards.forEach((c, i) => { db.cards[i + 1] = { id: i + 1, name: "卡" + (i + 1), short: "卡" + (i + 1), attr: ["火"], race: "戰士", base: { hp: 10000, atk: 10000 }, potentials: [], ...c }; });
  const st = buildParty({ team: cards.map((_, i) => ({ card: i + 1, pots: 0, exas: flags[i] ?? true })) }, db);
  startBattle(st, { name: "t", enemies }, 1);
  return st;
};
const exCard = (cond, exText, extra = {}) => ({ as1: { fx: parseAS("提升給予敵方單體的傷害（效果值：100）").fx }, as2: { fx: parseAS("提升給予敵方單體的傷害（效果值：100）").fx, exText }, ss1: { name: "x", cd: 1, fx: parseSS("給予敵方單體火屬性傷害（效果值：100）").fx }, lCondition: cond, ...extra });
const ans = { ss: [], answer: { color: "火" } };
test("x1 引擎：EX-AS 模式不能放 SS（警告、充能不扣）；沒選 EX-AS 的照放", () => {
  const st = exTeam([exCard({ type: "answers", n: 99 }, ""), exCard({ type: "answers", n: 99 }, "")], [true, false]);
  st.party.forEach((u) => { u.charge = 9; });
  runTurn(st, { ss: [{ pos: 1 }, { pos: 2 }], answer: null });
  assert.ok(st.warnings.some((w) => w.includes("EX-AS 模式，不能放 SS")));
  assert.equal(st.party[0].charge, 9); assert.equal(st.party[1].charge, 0);
});
test("x1 引擎：次數型條件（答題 3 次）進 L、持續 2 回合到期離開、計數歸零要再答 3 次", () => {
  const st = exTeam([exCard({ type: "answers", n: 3 }, "【持續回合數：2回合】賦予全體隊友減輕傷害及提升攻擊力的效果（效果值：10、100）")]);
  const u = st.party[0];
  runTurn(st, ans); runTurn(st, ans);
  assert.equal(u.inL, false);
  runTurn(st, ans); // 第 3 題達成，下一回合開始才進 L（持續 2 回合：第 4、5 題）
  assert.equal(u.inL, true); assert.ok(st.counters.lCount >= 1);
  assert.ok(st.team.reduces.some((r) => r.exas && r.exOwner === u), "EX-AS 自己給的減傷 L 狀態也吃得到");
  runTurn(st, ans);
  assert.equal(u.inL, true, "第 4 題是 L 的第 1 回合");
  runTurn(st, ans);
  assert.equal(u.inL, false, "持續回合到期離開");
  assert.equal(st.team.reduces.filter((r) => r.exOwner === u).length, 0);
  runTurn(st, ans); runTurn(st, ans);
  assert.equal(u.inL, false, "離開後從 0 重新計：再答 2 題還沒到 3");
  runTurn(st, ans);
  assert.equal(u.inL, true, "再答到 3 題又進 L");
});
test("EX-AS 答題數條件：下一回合才用傳奇傷害；追擊的弱化、毒整輪打完才附加（玩家確認＋ARES 困難 4-2 實測）", () => {
  const T = "【持續回合數：5回合】發動3次AS。賦予敵方單體火屬性弱化4回合（效果值：500），並賦予中毒效果（效果值：50000，持續回合數：3）";
  const st = exTeam([exCard({ type: "answers", n: 1 }, T), exCard({ type: "answers", n: 99 }, "")]), e = st.enemies[0];
  const as = () => st.events.filter((x) => x.kind === "damage" && x.turn === st.turn && x.dmgKind === "as").reduce((a, x) => a + x.amount, 0);
  runTurn(st, ans); const d1 = as(); assert.equal(e.weaken.火, undefined); assert.ok(Math.abs(1e9 - e.hp - d1) < 1, "第 1 題沒有毒");
  let hp = e.hp; runTurn(st, ans); const d2 = as();
  assert.ok(d2 > d1 * 1.9 && d2 < d1 * 2.2, "第 2 題：3 次＋1 次，還沒吃到弱化"); assert.equal(e.weaken.火, 500);
  assert.ok(Math.abs(hp - e.hp - d2 - 50000) < 1, "毒當回合結束就扣");
  runTurn(st, ans); assert.ok(as() > d2 * 5.5, "第 3 題吃到弱化 ×6");
});
test("EX-AS 連鎖條件：答題前達標這題就用傳奇 AS、這題的 +1 不算；連鎖掉了下一回合開始才解除（玩家確認）", () => {
  const st = exTeam([exCard({ type: "chain", n: 5 }, "達成條件時，發動3次AS")]), u = st.party[0], e = st.enemies[0];
  const as = () => st.events.filter((x) => x.kind === "damage" && x.turn === st.turn && x.dmgKind === "as").length;
  st.chain = 4; runTurn(st, ans); assert.equal(as(), 1, "4 連鎖答這題：還是普通 AS"); assert.equal(u.inL, true, "下一回合開始進 L");
  const s2 = exTeam([exCard({ type: "chain", n: 5 }, "達成條件時，發動3次AS")]);
  s2.chain = 5; runTurn(s2, ans); assert.equal(s2.events.filter((x) => x.dmgKind === "as").length, 3, "答題前已達 5：這題就是傳奇 AS");
  e.cycle = [[{ type: "chainReset" }]]; runTurn(st, ans);
  assert.equal(as(), 3); assert.ok(st.log.findIndex((l) => /離開 EX-AS/.test(l.msg)) > st.log.findIndex((l) => /T3 開始/.test(l.msg)), "敵人清連鎖：T3 開始才解除"); assert.equal(u.inL, false);
});
test("EX-AS 連鎖條件：答題前（SS 消耗連鎖）就掉到門檻下，這題就解除傳奇（玩家確認）", () => {
  const st = exTeam([exCard({ type: "chain", n: 5 }, "達成條件時，發動3次AS"), exCard(null, "", { attr: ["水"], ss1: { name: "耗", cd: 1, fx: parseSS("給予敵方單體水屬性傷害（效果值：100），消耗3連鎖時加重傷害（效果值：200）").fx } })], [true, false]);
  st.chain = 5; runTurn(st, ans); assert.equal(st.party[0].inL, true); // 答完 6 連鎖
  st.party[1].charge = 9; runTurn(st, { ss: [{ pos: 2 }], answer: { color: "火" } });
  assert.equal(st.chain, 4, "6 − 3 ＋ 1");
  assert.equal(st.events.filter((x) => x.turn === 2 && x.dmgKind === "as").length, 1, "這題用普通 AS");
  assert.equal(st.party[0].inL, false);
});
test("追擊：L 中每題重新附加，中途被消除也會補回（玩家確認）", () => {
  const st = exTeam([exCard({ type: "answers", n: 1 }, "【持續回合數：5回合】賦予敵方單體火屬性弱化4回合（效果值：500）")]), e = st.enemies[0];
  runTurn(st, ans); runTurn(st, ans); assert.equal(e.weaken.火, 500);
  e.weaken = {}; e.weakenTurns = {}; runTurn(st, ans); assert.equal(e.weaken.火, 500);
});
test("4-2 三張卡的 EX-AS（芙洛琳、孔秋、青龍）都解析得完整", () => {
  let r = parseExEffect("【持續回合數：5回合】依照答題攻擊給予敵人傷害的次數連續攻擊敵方單體（效果值：3次、800，20次以上：5次、1300，40次以上：5次2000）。依照裝備中的潛在結晶數發動多次AS，並加重傷害（0個：600、3次，1個：300、3次，2個以上：300、2次）。貫穿防禦、防護牆、阻隔傷害、多層防護、屬性吸收、屬性免疫，並依照裝備中的潛在結晶數提升傷害（0個：1400，1個以上：800）");
  assert.deepEqual(r.rest, []); assert.deepEqual(r.mods.effV, { byCrystals: [2000, 1100, 1100] }); assert.deepEqual(r.mods.timesV, { byCrystals: [3, 3, 2] });
  assert.deepEqual(r.mods.combo.byAsHits.map(([n, v]) => [n, v.hits, v.eff]), [[0, 3, 800], [20, 5, 1300], [40, 5, 2000]]); assert.equal(r.mods.pierce.wall, true); assert.equal(r.turns, 5);
  r = parseExEffect("【持續回合數：5回合】貫穿防禦、阻隔傷害、防護牆、屬性吸收，如果答題類型是動漫和遊戲・生活常識，則額外貫穿多層防護。發動2次AS，並加重傷害（效果值：1500），如果答題類型是動漫和遊戲・生活常識則發動3次AS。增加連鎖數5次，5連鎖時提升為7次，10連鎖時提升為9次");
  assert.deepEqual(r.rest, []); assert.equal(r.mods.times, 2); assert.equal(r.mods.eff, 1500); assert.equal(r.mods.when.find((w) => w.times).times, 3);
  r = parseExEffect("【持續回合數：7回合】賦予敵方單體火、光、闇屬性弱化4回合（效果值：500，處於決鬥狀態時：550），並賦予中毒效果（效果值：50000，持續回合數：3）。貫穿防禦、阻隔傷害、屬性免疫、多層防護，加重傷害（效果值：1500），10連鎖時再貫穿屬性吸收，加重傷害（效果值：1000）。賦予增加連鎖數的效果（效果值：5，處於決鬥狀態時：9）");
  assert.deepEqual(r.rest, []); assert.deepEqual(r.fx.map((f) => f.attr || f.type), ["火", "光", "闇", "enemyPoison"]); assert.equal(r.mods.eff, 1500); assert.equal(r.mods.chainTemp, 5); assert.equal(r.mods.pierce.wall, undefined);
});
test("防護牆：只有寫明「貫穿防護牆」的 AS 打得進去；同一次 AS 的兩段單體傷害合成一擊（ARES 4-2 履歷）", () => {
  const go = (ex, as) => { const c = exCard({ type: "chain", n: 0 }, ex); if (as) c.as2.fx = parseAS(as).fx; const st = exTeam([c]); st.enemies[0].barrier = { 任: { mode: "amount", value: 1e9 } }; runTurn(st, ans); return [1e9 - st.enemies[0].hp, st.events.filter((e) => e.dmgKind === "as").length]; };
  assert.equal(go("達成條件時，貫穿多層防護")[0], 0); assert.ok(go("達成條件時，貫穿防護牆")[0] > 0);
  const two = "提升給予敵方單體的傷害（效果值：300）。對水屬性以外的敵方單體發動特效3連擊（效果值：1000）", [d, n] = go("達成條件時，貫穿防護牆", two);
  assert.equal(n, 3); assert.ok(Math.abs(d / go("達成條件時，貫穿防護牆", "提升給予敵方單體的傷害（效果值：1300）")[0] - 1) < 1e-6);
});
test("天音：附帶效果的「持續回合數：2」不是 L 的持續回合", () => {
  assert.equal(parseExEffect("達成條件時，依照任務中回答的問題類型顏色數量加重傷害（上限值：30種顏色3000），所有問題類型化為火、水、雷屬性，並賦予回復及提升攻擊力的效果（效果值：20、500，持續回合數：2），任務中回答的問題類型的顏色數量為15種顏色以上時再貫穿防禦・阻隔傷害").turns, null);
});
test("x1 引擎：狀態型條件（連鎖 ≥3）條件式進 L，連鎖被打斷就離開、連鎖回來再進", () => {
  const st = exTeam([exCard({ type: "chain", n: 3 }, "達成條件時，AS範圍轉為全體化，並加重傷害（效果值：1000）")]);
  const u = st.party[0];
  runTurn(st, ans); runTurn(st, ans);
  assert.equal(u.inL, false);
  runTurn(st, ans);
  assert.equal(u.inL, true); assert.equal(u.ex.left, null, "條件式沒有持續回合");
  runTurn(st, ans);
  assert.equal(u.inL, true, "條件還成立就一直保持 L");
  runTurn(st, { ss: [], answer: { wrong: true } });
  assert.equal(u.inL, false, "連鎖歸零 → 離開");
  for (let i = 0; i < 3; i++) runTurn(st, ans);
  assert.equal(u.inL, true, "連鎖重新達 3 又進 L");
});
test("x1 引擎：全體化＋加重傷害、連續化（發動 N 次 AS）、貫穿鐵壁", () => {
  const foes = () => [{ pos: "左", attr: "雷", hp: 1e9 }, { pos: "中", attr: "雷", hp: 1e9 }];
  const hit = (ex) => { const st = exTeam([exCard({ type: "chain", n: 0 }, ex)], [true], foes()); runTurn(st, ans); return st.enemies.map((e) => 1e9 - e.hp); };
  const plain = hit(""), all = hit("達成條件時，AS範圍轉為全體化，並加重傷害（效果值：1000）");
  assert.ok(plain[0] > 0 && plain[1] === 0, "沒有全體化只打單體");
  assert.ok(all[0] > 0 && all[1] > 0, "全體化打到兩隻"); assert.ok(all[0] > plain[0] * 5, "加重傷害 +1000 效果值");
  const triple = hit("【持續回合數：2回合】發動3次AS");
  assert.ok(Math.abs(triple[0] / plain[0] - 3) < 1e-9, "發動 3 次 AS＝3 倍");
  const wall = (ex) => { const st = exTeam([exCard({ type: "chain", n: 0 }, ex)]); st.enemies[0].ironwall = true; runTurn(st, ans); return 1e9 - st.enemies[0].hp; };
  assert.ok(wall("達成條件時，貫穿防禦、阻隔傷害，並加重傷害（效果值：100）") < wall("") * 1000, "貫穿防禦／阻隔傷害不無視鐵壁（鐵壁每下只剩 1）");
});
test("x1 引擎：「若為EX-AS精靈則」自己拿較大的數值，其他隊友用前面的數值", () => {
  const st = exTeam([exCard({ type: "answers", n: 1 }, "【持續回合數：3回合】賦予全體隊友回復、減輕全屬性傷害以及提升攻擊力的效果（效果值：5、6、30），若為EX-AS的精靈則賦予回復、減輕全屬性傷害以及提升攻擊力的效果（效果值：15、16、100）"), exCard(null, "", { as2: undefined }), exCard({ type: "answers", n: 99 }, "")], [true, false, true]);
  runTurn(st, ans);
  const [u, o] = st.party, atk = st.team.buffs.filter((b) => b.exOwner === u);
  assert.deepEqual(atk.map((b) => [b.value, b.units.map((x) => x.name)]), [[30, [o.name, st.party[2].name]], [100, [u.name]]]);
  assert.deepEqual(st.team.reduces.filter((r) => r.exOwner === u).map((r) => r.value), [6, 16]);
  assert.deepEqual(st.team.regenPlus.filter((r) => r.exOwner === u).map((r) => r.pct), [5, 15]);
});
test("x1 引擎：HP 回滿次數／隊長條件的進度與快照", () => {
  const st = exTeam([exCard({ type: "hpFull", n: 1 }, "達成條件時，AS範圍轉為全體化，並加重傷害（效果值：100）"), exCard({ type: "leader" }, "達成條件時，AS範圍轉為全體化，並加重傷害（效果值：100）")]);
  st.party[1].hp -= 100; // 第 2 位被打到未滿
  const snap0 = runTurn(st, { ss: [], answer: null });
  assert.equal(snap0.allies[0].exProg, "HP 回滿 0/1"); assert.equal(snap0.allies[1].exProg, "隊長 ✗");
  assert.equal(st.party[0].inL, false); assert.equal(st.party[1].inL, false);
  st.party[0].hp -= 100; runTurn(st, { ss: [], answer: null });
  st.party[0].hp = maxHp(st, st.party[0]); runTurn(st, ans); // 補滿 → 計 1 次
  assert.equal(st.party[0].inL, true);
});
test("x1 持續回合：沒標記時取效果文字第一個「N回合」；次數型條件＋條件式沒寫回合＝1 回合；狀態型維持條件式", () => {
  assert.equal(parseExEffect("貫穿防禦、阻隔傷害3回合，並加重傷害（效果值：1200）").turns, 3);
  assert.equal(parseExEffect("提升火屬性全體隊友的攻擊力4回合（效果值：400）").turns, 4);
  assert.equal(parseExEffect("增加連鎖數3次1回合").turns, 1);
  assert.equal(parseExEffect("【持續回合數：達成條件時】貫穿阻隔傷害，並加重傷害（效果值：4000）").turns, null);
  const st = exTeam([exCard({ type: "answers", n: 1 }, "達成條件時，AS範圍轉為全體化，並加重傷害（效果值：100）")]);
  runTurn(st, ans);
  assert.equal(st.party[0].inL, true, "下一回合開始進 L"); runTurn(st, ans);
  assert.equal(st.counters.lCount, 1); assert.equal(st.party[0].inL, false, "進 L 的那一回合結束就到期（1 回合）");
});

// ---------- f1：玩家確認的規則修正（2026-12-01） ----------
import { questOf } from "../engine.js";
import { parseAction, fmtAction, skillToAction as wikiSkill, templates as wikiTpl } from "../stagewiki.js";
const f1Thunder = { lPotentials: [{ fx: [{ type: "onLEnter", fx: [{ type: "fixedDamage", value: 1000, attr: "無" }] }] }], ss2: { name: "y", cd: 1, fx: [] } };
const f1Count = (st, k) => st.log.filter((l) => l.msg.includes(k)).length;
test("f1-1/2 SS 模式的 L：SS2 充滿就進（不看 EX-AS 條件）；神雷只在進入那一下", () => {
  const st = exTeam([exCard({ type: "answers", n: 99 }, "", f1Thunder)], [false]);
  const u = st.party[0]; u.charge = 1;
  runTurn(st, ans);
  assert.equal(u.inL, true, "EX-AS 條件（答 99 題）沒達成也進 L"); assert.equal(f1Count(st, "神雷"), 1);
  runTurn(st, ans); runTurn(st, ans);
  assert.equal(u.inL, true); assert.equal(f1Count(st, "神雷"), 1, "待在 L 裡不再放神雷");
  const old = exTeam([exCard({ type: "answers", n: 99 }, "", f1Thunder)], [false]);
  old.rules.lMode = "ss2AndEx"; old.party[0].charge = 1; runTurn(old, ans);
  assert.equal(old.party[0].inL, false, "舊版規則：還要 EX-AS 條件");
});
test("f1-2 EX-AS 模式：離開 L 再進 L 才會再放神雷", () => {
  const st = exTeam([exCard({ type: "answers", n: 1 }, "達成條件時，AS範圍轉為全體化，並加重傷害（效果值：100）", f1Thunder)], [true]);
  for (let i = 0; i < 5; i++) runTurn(st, ans); // 第 1、3、5 題達成，各在下一回合進 L
  assert.equal(st.counters.lCount, 3); assert.equal(f1Count(st, "神雷"), 3, "每次進入各放一次");
});
test("f1-3 敵方單體行動的 aim：複屬性／HP 最多／最少；文字格式與維基 aim", () => {
  const foes = (a) => [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[a]] }];
  const team = (a, mod) => {
    const st = exTeam([exCard(null, "", { attr: ["火"] }), exCard(null, "", { attr: ["火", "光"] }), exCard(null, "", { attr: ["水", "光"], base: { hp: 20000, atk: 10000 } })], [false, false, false], foes(a));
    mod?.(st); return st;
  };
  const lost = (st) => st.party.map((u) => maxHp(st, u) - u.hp > 0);
  let st = team({ type: "attack", dmg: 100, aim: { sub: "光" } }); runTurn(st, { ss: [], answer: null });
  assert.deepEqual(lost(st), [false, true, false], "複屬性光：前排的符合者");
  st = team({ type: "attack", dmg: 100, aim: "maxhp" }); runTurn(st, { ss: [], answer: null });
  assert.deepEqual(lost(st), [false, false, true], "HP 最多");
  st = team({ type: "seal", turns: 2, targets: 1, aim: "minhp" }, (s) => { s.party[1].hp -= 500; }); runTurn(st, { ss: [], answer: null });
  assert.deepEqual(st.party.map((u) => u.sealed > 0), [false, true, false], "封印也吃 aim：HP 最少");
  st = team({ type: "attack", dmg: 100 }); runTurn(st, { ss: [], answer: null });
  assert.deepEqual(lost(st), [true, false, false], "沒寫 aim＝從前排往後");
  assert.deepEqual(parseAction("攻擊 2000 針對複屬性光"), { type: "attack", dmg: 2000, aim: { sub: "光" } });
  assert.deepEqual(parseAction("封印 回合3 針對HP最多"), { type: "seal", turns: 3, aim: "maxhp" });
  for (const s of ["攻擊 2000 針對複屬性光", "封印 回合3 針對HP最少", "盜取 800 針對屬性闇", "奪取結晶 300 針對HP最多"]) assert.equal(fmtAction(parseAction(s)), s);
  assert.deepEqual(wikiSkill(wikiTpl("{{Monster/Skill|盜取|attack=800|target=1|aim=maxhp}}").list[0]), { type: "ssSteal", dmg: 800, targets: 1, aim: "maxhp" });
});
test("f1-4 答錯：一般關卡連鎖減半、AS 不發動、不充能；知識驅動 AS 照放、連鎖不變、不充能", () => {
  const wrong = { ss: [], answer: { color: "火", wrong: true } };
  const go = (kd, chain) => { const st = exTeam([exCard(null, "")], [false]); st.knowledgeDrive = kd; st.chain = chain; const c0 = st.party[0].charge; runTurn(st, wrong); return [st.chain, 1e9 - st.enemies[0].hp > 0, st.party[0].charge - c0]; };
  assert.deepEqual(go(false, 7), [3, false, 0]);
  assert.deepEqual(go(true, 7), [7, true, 0]);
  const stage = { id: "s", name: "S", quests: { a: ["b"] }, battles: { b: { name: "b", enemies: [] } } };
  assert.equal(questOf(stage, "a").knowledgeDrive, false); assert.equal(questOf({ ...stage, knowledgeDrive: true }, "a").knowledgeDrive, true);
});
test("f1-5 EX-AS「增加連鎖數 N 次」＝一般加連鎖數", () => {
  assert.equal(parseExEffect("【持續回合數：2回合】增加連鎖數3次").mods.chainTemp, 3);
  const st = exTeam([exCard({ type: "chain", n: 0 }, "【持續回合數：2回合】增加連鎖數3次")]);
  runTurn(st, ans);
  assert.equal(st.chain, 4, "答對 +1，EX-AS +3，直接進連鎖");
});
test("f1-6 貫穿只無視寫到的那一類（防禦／阻隔傷害）；鐵壁照擋", () => {
  assert.deepEqual(parseExEffect("達成條件時，貫穿防禦，並加重傷害（效果值：100）").mods.pierce, { def: true, block: false, absorb: false });
  assert.deepEqual(parseExEffect("達成條件時，貫穿阻隔傷害、屬性吸收，並加重傷害（效果值：100）").mods.pierce, { def: false, block: true, absorb: true });
  const hit = (ex, mod) => { const st = exTeam([exCard({ type: "chain", n: 0 }, ex)]); mod?.(st.enemies[0]); runTurn(st, ans); return 1e9 - st.enemies[0].hp; };
  const defs = (e) => { e.defs = [{ rate: 50, left: 9 }]; }, block = (e) => { e.block = 1e12; };
  const D = "達成條件時，貫穿防禦，並加重傷害（效果值：100）", B = "達成條件時，貫穿阻隔傷害，並加重傷害（效果值：100）";
  assert.ok(Math.abs(hit(D, defs) - hit(D)) < 1e-6 * hit(D), "貫穿防禦：不吃敵方防禦減輕");
  assert.ok(hit(B, defs) < hit(B) * 0.6, "貫穿阻隔傷害：防禦照吃");
  assert.equal(hit(D, block), 0, "貫穿防禦：阻隔照擋"); assert.ok(hit(B, block) > 0, "貫穿阻隔傷害：無視阻隔");
});
test("f1-7 同類狀態取大：加攻、強化爆擊率、減傷", () => {
  const dmg = (buffs) => { const st = exTeam([exCard(null, "")], [false]); st.team.buffs = buffs.map((b) => ({ turns: 5, value: 0, ...b })); runTurn(st, ans); return 1e9 - st.enemies[0].hp; };
  assert.ok(Math.abs(dmg([{ value: 100 }, { value: 300 }]) - dmg([{ value: 300 }])) < 1e-6, "加攻取大，不相加");
  assert.ok(dmg([{ value: 300 }]) > dmg([{ value: 100 }]));
  assert.ok(Math.abs(dmg([{ crit: 20 }, { crit: 50 }]) - dmg([{ crit: 50 }])) < 1e-6, "強化爆擊率取大");
  const taken = (reduces) => { const st = exTeam([exCard(null, "")], [false], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 1000 }]] }]); st.team.reduces = reduces.map((value) => ({ value, turns: 5 })); runTurn(st, { ss: [], answer: null }); return maxHp(st, st.party[0]) - st.party[0].hp; };
  assert.ok(Math.abs(taken([10, 30]) - taken([30])) < 1e-6, "減傷取大，不相乘"); assert.ok(taken([30]) < taken([10]));
});
test("f1-8 SS 累積計數放完歸零重算；SS 強化領域解析與引擎", () => {
  const T = "給予敵方全體火屬性傷害（效果值：100），並依照任務中的累積回復量再加重傷害（上限值：25萬回復3000）";
  const r = parseSS(T); assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].byCounter, [{ counter: "healed", cap: 250000, max: 3000 }]);
  const st = exTeam([exCard(null, "", { ss1: { name: "x", cd: 1, fx: r.fx } })], [false], [{ pos: "中", attr: "火", hp: 1e12 }]);
  const u = st.party[0], cast = () => { u.charge = 1; const h = st.enemies[0].hp; runTurn(st, { ss: [{ pos: 1 }], answer: null }); return h - st.enemies[0].hp; };
  st.counters = { healed: 125000 };
  const d1 = cast(), d2 = cast();
  assert.ok(Math.abs(d1 / d2 - 16) < 0.01, "第一次吃全部累積（100+1500），放完歸零：第二次只剩基礎 100");
  st.counters.healed += 250000; assert.ok(Math.abs(cast() / d2 - 31) < 0.01, "之後新增的累積才算（滿 → 100+3000）");
  const D = "賦予領域提升全體隊友使用攻擊特殊技能時給予的火、雷屬性傷害效果值的效果5回合（效果值：510），並依照累積回復量再提升效果值（上限值：25萬回復3000）（攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，「比例削減」、「虛無之瞳」則不列為對象），並再賦予左方相鄰隊友技能充填的效果（效果值：1）；若處於AS倍率強化狀態時，延長回合數到20回合";
  const p = parseSS(D);
  assert.equal(p.status, "full");
  assert.deepEqual(p.fx, [{ type: "ssField", attrs: ["火", "雷"], turns: 5, value: 510, byCounter: [{ counter: "healed", cap: 250000, max: 2490 }], turnsIfAsMult: 20 }, { type: "chargeLeft", value: 1 }]);
  const setup = (asMult) => { const s = exTeam([exCard(null, ""), exCard(null, "", { ss1: { name: "d", cd: 1, fx: p.fx } })], [false, false]); s.counters = { healed: 250000 }; if (asMult) s.team.asMults = [{ mult: 2, turns: 3 }]; s.party[1].charge = 1; s.party[0].charge = 0; runTurn(s, { ss: [{ pos: 2 }], answer: null }); return s; };
  let s = setup(false);
  assert.deepEqual([s.team.ssField[0].value, s.team.ssField[0].left, s.party[0].charge], [3000, 4, 1], "領域值＝510＋累積線性到 3000；本回合已扣 1；左方隊友充能 +1");
  assert.equal(setup(true).team.ssField[0].left, 19, "AS 倍率強化中：持續 20 回合");
  const dmg = (field) => { const t = exTeam([exCard(null, "", { ss1: { name: "x", cd: 1, fx: parseSS("給予敵方全體火屬性傷害（效果值：100）").fx } })], [false], [{ pos: "中", attr: "火", hp: 1e12 }]); t.team.ssField = field; t.party[0].charge = 1; runTurn(t, { ss: [{ pos: 1 }], answer: null }); return 1e12 - t.enemies[0].hp; };
  const base = dmg([]);
  assert.ok(Math.abs(dmg([{ attrs: ["火", "雷"], value: 3000, left: 5 }]) / base - 31) < 0.01, "全體隊友的攻擊 SS 效果值 +3000");
  assert.ok(Math.abs(dmg([{ attrs: ["火"], value: 3000, left: 5 }, { attrs: ["火"], value: 1000, left: 5 }]) / base - 31) < 0.01, "同屬性的領域取大");
  assert.ok(Math.abs(dmg([{ attrs: ["水"], value: 3000, left: 5 }]) / base - 1) < 1e-9, "屬性不符不吃");
});
test("f1-9 敵人逃走：不算打倒（無死亡行動／擊殺）、戰鬥可結束；被盜取的 SS 拿不回來", () => {
  assert.deepEqual(parseAction("準備逃走 回合2"), { type: "escape", turns: 2 }); assert.deepEqual(parseAction("逃走"), { type: "escape" });
  assert.equal(fmtAction({ type: "escape", turns: 2 }), "準備逃走 回合2"); assert.equal(fmtAction({ type: "escape" }), "逃走");
  assert.deepEqual(wikiSkill(wikiTpl("{{Monster/Skill|準備逃走|buff_round=3}}").list[0]), { type: "escape", turns: 3 });
  const st = exTeam([exCard(null, ""), exCard(null, "")], [false, false], [
    { pos: "左", attr: "雷", hp: 1e9, cycle: [[{ type: "ssSteal", dmg: 0, targets: 1 }], [{ type: "escape" }]], onDeath: [{ type: "attackAll", dmg: 5000 }] },
    { pos: "右", attr: "雷", hp: 1e9, cycle: [[]] }]);
  const [e1, e2] = st.enemies;
  runTurn(st, { ss: [], answer: null });
  assert.equal(st.party[0].ssLock, e1);
  runTurn(st, { ss: [], answer: null });
  assert.ok(e1.escaped && e1.dead, "逃走離場"); assert.equal(st.kills, 0, "不算擊殺"); assert.ok(st.party.every((u) => u.hp === maxHp(st, u)), "沒有觸發死亡行動");
  st.party[0].charge = 9; runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.ok(st.warnings.some((w) => w.includes("盜取")), "逃走後 SS 仍被鎖住（整個任務）");
  e2.hp = 1; runTurn(st, ans);
  assert.ok(st.enemies.every((e) => e.dead), "剩下的打倒就結束戰鬥");
  const pre = exTeam([exCard(null, "")], [false], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "escape", turns: 1 }], []] }]);
  runTurn(pre, { ss: [], answer: null }); assert.ok(!pre.enemies[0].escaped, "準備逃走：當回合還在");
  runTurn(pre, { ss: [], answer: null }); assert.ok(pre.enemies[0].escaped, "N 回合後離場");
});

// ---------- g1：引擎機制補完（2026-12-01）----------
const g1Sweep = (poss) => {
  const st = team([{ ss1: { name: "大魔術", cd: 1, fx: parseSS("給予敵方全體火屬性傷害（效果值：100）").fx } }], poss.map((pos) => ({ pos, attr: "火", hp: 1 })));
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  return st.log.filter((l) => /被打倒/.test(l.msg)).map((l) => l.msg.trim().split(" ")[0]);
};
test("g1 全體攻擊結算順序：由左至右、由前至後（3 隻左中右；5 隻左下、中、右下、左上、右上；4 隻左下、右下、左上、右上）", () => {
  assert.deepEqual(g1Sweep(["右", "中", "左"]), ["左", "中", "右"]);
  assert.deepEqual(g1Sweep(["左上", "右上", "左下", "中", "右下"]), ["左下", "中", "右下", "左上", "右上"]);
  assert.deepEqual(g1Sweep(["左上", "右上", "左下", "右下"]), ["左下", "右下", "左上", "右上"]);
});
test("g1 敵技沒寫回合數預設 99 回合（維基解析與引擎）", () => {
  assert.equal(wikiSkill(wikiTpl("{{Monster/Skill|特殊技能封印|target=5}}").list[0]).turns, 99);
  assert.equal(wikiSkill(wikiTpl("{{Monster/Skill|特殊技能封印|target=5|buff_round=3}}").list[0]).turns, 3);
  const st = team([{}], [{ pos: "中", attr: "雷", hp: 1e9, preemptive: [{ type: "lawReverse", what: "chain" }] }]);
  assert.equal(st.team.lawRev.chain, 99 + 1, "先制行動：內部 +1（回合結束先扣一次）");
});
test("g1 領域同一時間只有一個：敵方弱化領域與我方 SS 強化領域後放的蓋掉先放的", () => {
  const ssField = { type: "ssField", attrs: ["火"], turns: 5, value: 1000 };
  const st = team([{ ss1: { name: "領域", cd: 1, fx: [ssField] } }], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[], [{ type: "asDomain", attr: "火", value: 500, turns: 3, all: true }]] }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.team.ssField.length, 1); assert.equal((st.team.domains || []).length, 0);
  runTurn(st, { ss: [], answer: null });
  assert.equal((st.team.ssField || []).length, 0, "敵方領域蓋掉我方的"); assert.equal(st.team.domains.length, 1);
  st.party[0].charge = 9; runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.team.domains.length, 0, "我方後放的又蓋掉敵方的"); assert.equal(st.team.ssField.length, 1);
  // AS 強化領域（atkBuff field）也算同一個領域
  assert.equal(parseSS("賦予領域提升全體隊友以答題攻擊時給予的雷屬性傷害效果值的效果5回合（效果值：100）").fx[0].field, true);
});
test("g1 防禦連鎖：解析（SS「保護連鎖數N回合」）", () => {
  const p = (t) => { const r = parseSS(t, { type: "防禦連鎖" }); assert.equal(r.status, "full", t); return r.fx; };
  assert.deepEqual(p("保護連鎖數3回合"), [{ type: "chainProtect", turns: 3 }]);
  assert.deepEqual(p("賦予連鎖數加2的效果，並保護連鎖數3回合"), [{ type: "chainAdd", value: 2 }, { type: "chainProtect", turns: 3 }]);
  assert.deepEqual(p("賦予連鎖數減5的效果，並保護連鎖數3回合"), [{ type: "chainAdd", value: -5 }, { type: "chainProtect", turns: 3 }]);
  assert.deepEqual(p("保護連鎖數4回合、消耗3連鎖時又再追加3回合"), [{ type: "chainProtect", turns: 4, extra: [{ cond: { consumeChain: 3 }, turns: 3 }] }]);
  assert.deepEqual(p("蓄力2回合後，保護連鎖數50回合，並回復全體隊友全部HP").map((f) => f.type), ["chargeUp", "chainProtect", "heal"]);
  assert.deepEqual(p("賦予增加連鎖數的效果（效果值：2），並保護連鎖數4回合（※不適用依隊友技能發動的連鎖效果）"), [{ type: "chainAdd", value: 2 }, { type: "chainProtect", turns: 4 }]);
  const f = p("消耗全體隊友MAXHP的50%，保護連鎖數3回合，剩餘HP在20%以下時不會消耗HP，保護連鎖數6回合，並回復全體隊友全部HP"); // 毛絨絨
  assert.deepEqual(f.map((x) => [x.type, x.turns ?? x.pct, JSON.stringify(x.cond ?? null)]), [["chainProtect", 3, '{"hpAbove":20}'], ["chainProtect", 6, '{"hpBelow":20}'], ["teamDamagePct", 50, '{"hpAbove":20}'], ["heal", 100, "null"]]);
  const r = parseSS("全體隊友蓄力1回合後，保護連鎖數15回合，若處於複屬性轉換狀態則全體隊友不用蓄力即可發動（※不適用依隊友技能發動的連鎖效果）", { type: "防禦連鎖" });
  assert.equal(r.status, "full"); assert.ok(r.note.some((x) => x.includes("複屬性轉換")));
});
test("g1 防禦連鎖：EX-AS 解析（賦予防禦連鎖，遭受連鎖數封印／解除／減少連鎖時增加連鎖數 N 次）", () => {
  let r = parseExEffect("增加連鎖數4次與賦予防禦連鎖2回合，遭受敵方技能「連鎖數封印」、「連鎖數解除」、「減少連鎖」時增加連鎖數10次");
  assert.deepEqual([r.turns, r.mods.chainTemp, r.fx, r.rest], [2, 4, [{ type: "chainProtect", turns: 1, bonus: 10 }], []]);
  r = parseExEffect("【持續回合數：2回合】賦予增加連鎖數的效果（效果值：4）。賦予防禦連鎖，遭受敵方技能「連鎖數封印」、「連鎖數解除」、「減少連鎖」時，再賦予增加連鎖數的效果（效果值：10）");
  assert.deepEqual([r.turns, r.mods.chainTemp, r.fx[0].bonus, r.rest], [2, 4, 10, []]);
  r = parseExEffect("達成條件時，增加連鎖數1次與賦予防禦連鎖，問題類型擁有3種顏色且遭受敵方技能<連鎖數封印>、<連鎖數解除>、<減少連鎖>時增加連鎖數5次");
  assert.deepEqual([r.mods.chainTemp, r.fx[0].bonus, r.fx[0].colors, r.rest], [1, 5, 3, []]);
  r = parseExEffect("增加連鎖數2次與賦予防禦連鎖2回合，遭受敵方技能「連鎖數封印」、「連鎖數解除」、「減少連鎖」時增加連鎖數4次，問題類型擁有2種以上的顏色時則連鎖數反擊效果值由4提升為8");
  assert.deepEqual([r.fx[0].bonus, r.fx[0].up, r.rest], [4, { colors: 2, value: 8 }, []]);
  r = parseExEffect("達成條件時發動2次AS，賦予防禦連鎖，HP100%且遭受敵方技能「連鎖數封印」、「連鎖數解除」、「減少連鎖」時增加連鎖數20次");
  assert.deepEqual([r.mods.times, r.fx[0].bonus, r.fx[0].hpFull], [2, 20, true]);
});
test("g1 連鎖解除／減少連鎖／連鎖數封印：解析、編輯器文字、引擎（防禦連鎖期間無效，EX-AS 版再加連鎖）", () => {
  const w = (s) => wikiSkill(wikiTpl(s).list[0]);
  assert.deepEqual(w("{{Monster/Skill|連鎖解除}}"), { type: "chainReset" });
  assert.deepEqual(w("{{Monster/Skill|減少連鎖|20}}"), { type: "chainDown", value: 20 });
  assert.equal(w("{{Monster/Skill|減少連鎖|?}}").type, "note");
  assert.deepEqual(w("{{Monster/Skill|連鎖數封印|buff_round=6}}"), { type: "chainLock", turns: 6 });
  assert.deepEqual(w("{{Monster/Skill|連鎖數封印|buff_round=}}"), { type: "chainLock" });
  for (const a of [{ type: "chainReset" }, { type: "chainDown", value: 20 }, { type: "chainLock", turns: 6 }, { type: "chainLock" }]) assert.deepEqual(parseAction(fmtAction(a)), a);
  const run = (act, ssfx = []) => { const st = team([{ ss1: { name: "x", cd: 1, fx: ssfx } }], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[act]] }]); st.chain = 20; runTurn(st, { ss: ssfx.length ? [{ pos: 1 }] : [], answer: null }); return st; };
  assert.equal(run({ type: "chainReset" }).chain, 0);
  assert.equal(run({ type: "chainDown", value: 5 }).chain, 15);
  assert.equal(run({ type: "chainReset" }, [{ type: "chainProtect", turns: 3 }]).chain, 20, "防禦連鎖：連鎖解除無效");
  assert.equal(run({ type: "chainDown", value: 5 }, [{ type: "chainProtect", turns: 3 }]).chain, 20, "減少連鎖無效");
  assert.equal(run({ type: "chainReset" }, [{ type: "chainProtect", turns: 3, bonus: 10 }]).chain, 30, "EX-AS 防禦連鎖擋下時增加連鎖數 10 次");
  const lock = () => { const st = team([{}], [{ pos: "中", attr: "雷", hp: 1e9, preemptive: [{ type: "chainLock", turns: 2 }] }]); st.chain = 5; runTurn(st, { ss: [], answer: { color: "火" } }); return st.chain; };
  assert.equal(lock(), 5, "連鎖數封印：答對連鎖不增加");
  const st = team([{ ss1: { name: "x", cd: 1, fx: [{ type: "chainProtect", turns: 3 }] } }], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[], [{ type: "chainLock", turns: 2 }]] }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: null }); runTurn(st, { ss: [], answer: null });
  assert.ok(!(st.team.chainLock > 0), "防禦連鎖期間連鎖數封印無效");
});
test("g1 殘滅大魔術（allyDot）：解析、編輯器文字、引擎先打一次再每個敵方回合結束持續傷害", () => {
  const w = (s) => wikiSkill(wikiTpl(s).list[0]);
  assert.deepEqual(w("{{Monster/Skill|殘滅大魔術|雷|attack=3000|buff_round=3}}"), { type: "allyDot", dmg: 3000, attr: "雷", turns: 3 });
  assert.deepEqual(w("{{Monster/Skill|殘滅大魔術|attack=2000|atk2=500|buff_round=5}}"), { type: "allyDot", dmg: 2000, dot: 500, turns: 5 });
  assert.equal(w("{{Monster/Skill|殘滅大魔術|attack=|buff_round=}}").type, "note");
  assert.equal(fmtAction({ type: "allyDot", dmg: 3000, attr: "雷", turns: 3 }), "殘滅 雷 3000 回合3");
  for (const a of [{ type: "allyDot", dmg: 3000, attr: "雷", turns: 3 }, { type: "allyDot", dmg: 2000, dot: 500, turns: 5 }, { type: "allyDot", dmg: 100 }]) assert.deepEqual(parseAction(fmtAction(a)), a);
  const st = team([{}], [{ pos: "中", attr: "火", hp: 1e9, preemptive: [{ type: "allyDot", dmg: 1000, dot: 500, attr: "雷", turns: 2 }] }]);
  const max = maxHp(st, st.party[0]), lost = () => max - st.party[0].hp;
  assert.equal(lost(), 1000, "先制：當下打一次");
  runTurn(st, { ss: [], answer: null }); assert.equal(lost(), 1500, "這回合結束再打 500");
  runTurn(st, { ss: [], answer: null }); assert.equal(lost(), 2000);
  runTurn(st, { ss: [], answer: null }); assert.equal(lost(), 2000, "持續 2 回合後結束");
});
test("g1 敵方盾（X盾＝防禦、破X盾＝我方受到該屬性傷害提升）：解析與引擎", () => {
  const w = (s) => wikiSkill(wikiTpl(s).list[0]);
  assert.deepEqual(w("{{Monster/Skill|火盾|25%|buff_round=3}}"), { type: "defense", rate: 25, attrs: ["火"], turns: 3, all: true });
  assert.deepEqual(w("{{Monster/Skill|單體水盾| 50%|buff_round=2}}"), { type: "defense", rate: 50, attrs: ["水"], turns: 2 });
  assert.deepEqual(w("{{Monster/Skill|全屬盾|75%?|buff_round=4}}"), { type: "defense", rate: 75, turns: 4, all: true });
  assert.deepEqual(w("{{Monster/Skill|三屬盾|50%|buff_round=1}}").attrs, ["火", "水", "雷"]);
  assert.deepEqual(w("{{Monster/Skill|闇光盾|50%|buff_round=1}}").attrs, ["闇", "光"]);
  assert.equal(w("{{Monster/Skill|光盾|?%|buff_round=5}}").type, "note");
  assert.deepEqual(w("{{Monster/Skill|破火盾| 50%|target=|buff_round=2}}"), { type: "allyWeaken", rate: 50, attrs: ["火"], turns: 2 });
  assert.deepEqual(w("{{Monster/Skill|破全屬盾|100 %|buff_round=5}}"), { type: "allyWeaken", rate: 100, turns: 5 });
  assert.deepEqual(w("{{Monster/Skill|屬性弱化|火|50%|buff_round=3}}"), { type: "allyWeaken", rate: 50, attrs: ["火"], turns: 3 });
  for (const a of [{ type: "allyWeaken", rate: 50, attrs: ["火"], turns: 2 }, { type: "allyWeaken", rate: 100, turns: 5 }]) assert.deepEqual(parseAction(fmtAction(a)), a);
  const dmgTo = (pre) => { const st = team([{ ss1: { name: "x", cd: 1, fx: parseSS("給予敵方全體火屬性傷害（效果值：100）").fx } }], [{ pos: "中", attr: "雷", hp: 1e9, preemptive: pre }]); runTurn(st, { ss: [{ pos: 1 }], answer: null }); return 1e9 - st.enemies[0].hp; };
  assert.ok(Math.abs(dmgTo([w("{{Monster/Skill|水盾|25%|buff_round=3}}")]) / dmgTo([]) - 1) < 1e-9, "水盾對火屬性傷害沒有影響");
  assert.ok(Math.abs(dmgTo([w("{{Monster/Skill|火盾|25%|buff_round=3}}")]) / dmgTo([]) - 0.75) < 1e-9, "火盾：火屬性傷害 −25%");
  const hurt = (pre) => { const st = team([{}], [{ pos: "中", attr: "雷", hp: 1e9, preemptive: pre, cycle: [[{ type: "attackAll", dmg: 1000 }]] }]); const m = maxHp(st, st.party[0]); runTurn(st, { ss: [], answer: null }); return m - st.party[0].hp; };
  assert.equal(hurt([]), 1000);
  assert.equal(hurt([w("{{Monster/Skill|破雷盾|50%|buff_round=3}}")]), 1500, "破雷盾：雷屬性敵人的攻擊 +50%");
  assert.equal(hurt([w("{{Monster/Skill|破火盾|50%|buff_round=3}}")]), 1000, "破火盾對雷屬性敵人沒有影響");
});
test("g1 挑釁：解析與引擎（我方單體 SS／答題攻擊只能打它）", () => {
  assert.deepEqual(wikiSkill(wikiTpl("{{Monster/Skill|挑釁|buff_round=3}}").list[0]), { type: "taunt", turns: 3 });
  assert.deepEqual(parseAction(fmtAction({ type: "taunt", turns: 3 })), { type: "taunt", turns: 3 });
  const enemies = (taunt = true) => [{ pos: "左", attr: "雷", hp: 1e9 }, { pos: "右", attr: "雷", hp: 1e9, preemptive: taunt ? [{ type: "taunt", turns: 2 }] : [] }];
  const st = team([{ as1: asOnly.as1, ss1: { name: "單體", cd: 1, fx: parseSS("給予敵方單體火屬性傷害（效果值：100）").fx } }], enemies());
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火", target: "左" } });
  assert.equal(st.enemies[0].hp, 1e9, "指定打左邊也被挑釁拉走"); assert.ok(st.enemies[1].hp < 1e9);
  const free = team([{ as1: asOnly.as1 }], enemies(false));
  runTurn(free, { ss: [], answer: { color: "火", target: "左" } });
  assert.ok(free.enemies[0].hp < 1e9 && free.enemies[1].hp === 1e9, "沒挑釁就照指定");
  const gone = team([{ as1: asOnly.as1 }], enemies());
  runTurn(gone, ans); runTurn(gone, ans); runTurn(gone, { ss: [], answer: { color: "火", target: "左" } });
  assert.ok(gone.enemies[0].hp < 1e9, "挑釁 2 回合後結束");
});
test("g1 屬性吸收：解析、編輯器文字、引擎（該屬性傷害變回復；解除屬性吸收後打得進去）", () => {
  const w = (s) => wikiSkill(wikiTpl(s).list[0]);
  assert.deepEqual(w("{{Monster/Skill|屬性吸收|火|100%|buff_round=99}}"), { type: "absorb", pct: 100, attrs: ["火"], turns: 99 });
  assert.deepEqual(w("{{Monster/Skill|屬性吸收|全|500%|buff_round=99}}"), { type: "absorb", pct: 500, turns: 99 });
  assert.deepEqual(w("{{Monster/Skill|全體屬性吸收|光|0%|buff_round=10}}"), { type: "absorb", pct: 0, attrs: ["光"], turns: 10, all: true });
  assert.equal(w("{{Monster/Skill|全體屬性吸收|雷|?%|buff_round=2}}").type, "note");
  for (const a of [{ type: "absorb", pct: 100, attrs: ["火"], turns: 99 }, { type: "absorb", pct: 500, turns: 3, all: true }]) assert.deepEqual(parseAction(fmtAction(a)), a);
  const run = (pre, fx = "給予敵方全體火屬性傷害（效果值：100）") => { const st = team([{ ss1: { name: "x", cd: 1, fx: parseSS(fx).fx } }], [{ pos: "左", attr: "雷", hp: 1e9, preemptive: pre }, { pos: "中", attr: "雷", hp: 1e9 }]); st.enemies.forEach((e) => { e.hp = 5e8; }); runTurn(st, { ss: [{ pos: 1 }], answer: null }); return st; };
  const free = run([]), ab = run([{ type: "absorb", pct: 100, attrs: ["火"], turns: 3 }]), ab0 = run([{ type: "absorb", pct: 0, turns: 3 }]), abW = run([{ type: "absorb", pct: 100, attrs: ["水"], turns: 3 }]);
  const lost = 5e8 - free.enemies[0].hp;
  assert.ok(lost > 0);
  assert.ok(ab.enemies[0].hp > 5e8 && Math.abs(ab.enemies[0].hp - 5e8 - lost) < 1, "火屬性吸收 100%：傷害變回復");
  assert.equal(ab.enemies[1].hp, free.enemies[1].hp, "單體吸收只有自己");
  assert.equal(ab0.enemies[0].hp, 5e8, "吸收 0%：傷害無效、不回復");
  assert.equal(abW.enemies[0].hp, free.enemies[0].hp, "水吸收對火屬性傷害沒有影響");
  assert.ok(run([{ type: "absorb", pct: 100, attrs: ["火"], turns: 3, all: true }]).enemies[1].hp > 5e8, "全體吸收：全體敵人");
  const dis = run([{ type: "absorb", pct: 100, attrs: ["火"], turns: 3 }], "無視技能反彈解除敵方全體的防禦、防護牆、阻隔傷害、屬性吸收，並給予火屬性傷害（效果值：100）");
  assert.ok(dis.enemies[0].hp < 5e8, "解除屬性吸收後傷害打得進去");
});
test("g1 逃走（HP 低於 N%）：解析、編輯器文字、引擎", () => {
  assert.deepEqual(wikiSkill(wikiTpl("{{Monster/Skill|逃走|hp=30%}}").list[0]), { type: "escape", hpBelow: 30 });
  assert.deepEqual(wikiSkill(wikiTpl("{{Monster/Skill|逃走}}").list[0]), { type: "escape" });
  assert.deepEqual(parseAction(fmtAction({ type: "escape", hpBelow: 30 })), { type: "escape", hpBelow: 30 });
  const st = team([{ ss1: { name: "x", cd: 1, fx: parseSS("給予敵方全體火屬性傷害（效果值：100）").fx } }], [{ pos: "中", attr: "雷", hp: 1e5, preemptive: [{ type: "escape", hpBelow: 90 }] }]);
  assert.ok(!st.enemies[0].escaped);
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.ok(st.enemies[0].escaped && st.enemies[0].dead, "HP 低於門檻就逃走");
});
test("g1 復甦：增加行動待機回合數（delay）、效果被繼承（防禦／阻隔等不被清掉）", () => {
  const st = team([{ ss1: { name: "x", cd: 1, fx: parseSS("給予敵方單體火屬性傷害（效果值：100）").fx } }], [{ pos: "中", attr: "雷", hp: 1, preemptive: [{ type: "resurrect", pct: 50, wait: 2 }, { type: "defense", rate: 50, turns: 9 }, { type: "damageBlock", value: 1 }], cycle: [[{ type: "attackAll", dmg: 1000 }]] }]);
  const e = st.enemies[0]; e.maxHp = 1000;
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.ok(!e.dead && e.hp === 500, "復甦 50%"); assert.equal(e.defs.length, 1, "效果被繼承：防禦還在"); assert.equal(e.block, 1);
  assert.equal(e.delay, 1, "等待 2 回合：這回合敵方行動已用掉 1，之後還要等 1 回合");
  assert.deepEqual(parseAction("復甦 50% 等待2"), { type: "resurrect", pct: 50, wait: 2 });
});
test("g1 網頁規則開關有機率型潛能（luckyProc），沒有已被取代的 centerFirst", () => {
  const app = fs.readFileSync(path.join(SIM_ROOT, "web/app.js"), "utf8");
  assert.ok(/luckyProc:\s*"/.test(app)); assert.ok(!/centerFirst/.test(app));
});
test("g2 解析：強化精靈（持續回復系）——回復＋起死回生／強化傷害／減傷＋能力提升", () => {
  same(parseSS("逐漸回復全體隊友的HP5回合（效果值：20），並提升250攻擊力和HP（上限值：3000）（發動中無法行動）").fx, [{ type: "regen", pct: 20, turns: 5 }, { type: "statUp", atk: 250, hp: 250, cap: 3000 }]);
  const a = parseSS("逐漸回復全體隊友的HP5回合，並賦予起死回生、強化傷害的效果（效果值：20、20、350）；又再提升1000攻擊力和HP（上限值：5000）；同時使敵方的異常狀態攻擊失效（發動中無法行動）");
  assert.equal(a.status, "full");
  same(a.fx, [{ type: "regen", pct: 20, turns: 5 }, { type: "guts", pct: 20, turns: 5 }, { type: "atkBuff", value: 350, turns: 5 }, { type: "statUp", atk: 1000, hp: 1000, cap: 5000 }]);
  const b = parseSS("蓄力2回合後，持續回復全體隊友的HP3回合，並賦予減輕全屬性傷害以及提升傷害的效果（效果值：30、30、350）（發動中僅自己無法行動）");
  same(b.fx, [{ type: "chargeUp", turns: 2 }, { type: "regen", pct: 30, turns: 3 }, { type: "teamReduce", value: 30, turns: 3 }, { type: "atkBuff", value: 350, turns: 3 }, { type: "selfSeal", turns: 3 }]);
  same(parseSS("賦予全體隊友持續回復和減輕全屬性傷害的效果3回合（效果值：10、10），再賦予提升能力數值的效果（攻擊力＆HP：500，上限值：3000）（發動中僅自己無法行動）").fx.slice(0, 3), [{ type: "regen", pct: 10, turns: 3 }, { type: "teamReduce", value: 10, turns: 3 }, { type: "statUp", atk: 500, hp: 500, cap: 3000 }]);
  same(parseSS("逐漸回復全體隊友的HP3回合，並減輕傷害（發動中無法行動）[20%,10%]").fx, [{ type: "regen", pct: 20, turns: 3 }, { type: "teamReduce", value: 10, turns: 3 }]);
  same(parseSS("提升隊友的攻擊力4回合，並減輕傷害（效果值：150、20）（發動中無法行動）").fx, [{ type: "atkBuff", value: 150, turns: 4 }, { type: "teamReduce", value: 20, turns: 4 }]);
  assert.equal(parseSS("逐漸回復全體隊友的HP3回合（效果值：15），20連鎖時又逐漸回復全體隊友的HP5回合（效果值：10）").fx.filter((f) => f.stack).length, 1, "疊一層的舊寫法不被搶走");
});
test("g2 解析：遭受致命傷害復活／復活括號／解除物理反擊／詛咒再加重／低HP解除反彈", () => {
  same(parseSS("3回合內，使遭受致命傷害的隊友精靈以80%HP狀態復活（僅限一次）").fx, [{ type: "guts", pct: 80, turns: 3 }]);
  same(parseSS("回復全體隊友的HP，並使火、雷屬性隊友復活[25%,10%]").fx, [{ type: "heal", pct: 25 }, { type: "revive", pct: 10, filter: { attrs: ["火", "雷"] } }]);
  same(parseSS("回復全體隊友的HP，並回復異常狀態，消耗3連鎖時回復更多[25%,50%]").fx, [{ type: "heal", pct: 25, extra: [{ cond: { consumeChain: 3 }, value: 25 }] }]);
  same(parseSS("解除敵方單體的物理反擊").fx, [{ type: "dispel", what: "物理反擊" }]);
  const c = parseSS("無視技能反彈給予敵方全體主、複屬性傷害（效果值：100），若處於詛咒狀態再加重傷害（效果值：1500），反轉屬性精靈越多，則傷害又再提升（效果值：400）（上限：5階段），並解除反轉屬性");
  assert.equal(c.status, "full"); assert.deepEqual(c.fx[0].extra, [{ cond: { cursed: true }, value: 1500 }]);
  const d = parseSS("給予敵方全體火屬性傷害（效果值：100），剩餘HP在40%以下時又再解除技能反彈，並加重傷害（效果值：100）").fx[0];
  assert.deepEqual([d.ignoreReflect, d.ignoreReflectIf, d.extra], [false, { hpBelow: 40 }, [{ cond: { hpBelow: 40 }, value: 100 }]]);
  same(parseSS("提升自己2000攻擊力和HP，並回復全部HP（上限值：6000）").fx, [{ type: "statUp", self: true, atk: 2000, hp: 2000, cap: 6000 }, { type: "heal", pct: 100, self: true }]);
  assert.equal(parseSS("將所有問題類型化為火、水、雷屬性5回合，並賦予減輕全屬性傷害和技能充填的效果（效果值：25、3）").fx[0].c1.reduce, 25);
});
test("g2 解析：AS 回復自己固定值／連擊分段／AS數量／狀態特效／承受傷害次數／結晶減傷", () => {
  same(parseAS("回復自己100點HP").fx, [{ type: "asHeal", pct: 0, flat: 100 }]);
  const a = parseAS("連續攻擊敵方單體3次（效果值：150）；剩餘HP在80%以上時，可連續攻擊敵方單體4次").fx[0];
  assert.deepEqual(a.hitsIf, { cond: { hpAbove: 80 }, hits: 4 });
  const b = parseAS("減輕10％全屬性傷害，並連續攻擊敵方單體4次（效果值：100），10連鎖時可連續攻擊6次並加重傷害（效果值：400）").fx[0];
  assert.deepEqual([b.hitsIf, b.extra], [{ cond: { chainAtLeast: 10 }, hits: 6 }, [{ cond: { chainAtLeast: 10 }, eff: 400 }]]);
  const c = parseAS("提升火、雷屬性全體隊友的攻擊力（效果值：80），並連續攻擊敵方單體3次（效果值：100），發動的AS數量為30個以上時再提升連擊傷害（效果值：700）");
  assert.deepEqual(c.fx.find((f) => f.type === "asDamage").extra, [{ cond: { counterAtLeast: { k: "asCount", n: 30 } }, eff: 700 }]);
  const d = parseAS("提升給予敵方全體的傷害（效果值：30），敵方處於中毒、屬性弱化狀態時則又再提升特效傷害（效果值：1200）");
  assert.equal(d.status, "full"); assert.deepEqual(d.fx.find((f) => f.type === "asDamage").stateSpecial, [{ states: ["中毒", "屬性弱化"], eff: 1200 }]);
  const e = parseAS("消耗全體隊友MAXHP的5%，對敵方全體發動分散攻擊（效果值：550），累計承受傷害次數為40次以上時再提升傷害（效果值：2000），80次以上時HP消耗量降為1%");
  assert.equal(e.status, "full"); assert.deepEqual(e.fx[1].extra, [{ cond: { hitsTakenAtLeast: 40 }, eff: 2000 }]);
  assert.deepEqual(parseAS("依照裝備中的潛在結晶減輕全體隊友的全屬性傷害（0個：10，1個以上：5）").fx[0].value, { byCrystals: [10, 5] });
});
test("g2 解析：EX-AS 中毒／弱化／特效傷害／連鎖分段／持續回合數", () => {
  const a = parseExEffect("連續2回合發動2次AS，並加重傷害（效果值：100），賦予敵方單體中毒效果（效果值：50000，持續回合數：3）");
  assert.deepEqual(a.fx, [{ type: "enemyPoison", target: "single", value: 50000, turns: 3, keepTurns: true }]); assert.equal(a.turns, 2); assert.deepEqual(a.rest, []);
  const b = parseExEffect("減輕10%全屬性傷害，並賦予敵方單體全屬性弱化10回合（效果值：50，持續回合數：4）");
  assert.deepEqual(b.fx, [{ type: "attrWeaken", attr: "all", value: 50, turns: 4, keepTurns: true, one: true }]); assert.equal(b.turns, 10);
  const c = parseExEffect("連續2回合發動2次AS，並提升傷害（效果值：100），敵方若為水、雷屬性時再提升特效傷害（效果值：1500）");
  assert.deepEqual(c.mods, { times: 2, eff: 100, specials: [{ attrs: ["水", "雷"], eff: 1500 }] });
  assert.deepEqual(parseExEffect("連續2回合發動2次AS，並提升給予中毒狀態敵人的特效傷害（效果值：500）").mods.specials, [{ states: ["中毒"], eff: 500 }]);
  assert.equal(parseExEffect("提升給予盜取、屬性免疫以及挑釁狀態敵人的特效傷害（效果值：500）").rest.length, 1, "沒建模的狀態不收");
  const d = parseExEffect("【持續回合數：達成條件時】AS範圍轉為全體化。貫穿防禦，並加重傷害（效果值：2000）。增加連鎖數1次，3連鎖時提升為3次，5連鎖時提升為5次");
  assert.deepEqual([d.mods.chainTemp, d.mods.chainTiers, d.rest], [1, [[3, 3], [5, 5]], []]);
  const e = parseExEffect("【持續回合數：1回合】貫穿防禦、阻隔傷害，並依照連鎖數加重傷害（效果值：700，15ch以上：1700）。賦予增加連鎖數的效果（效果值：3）");
  assert.deepEqual([e.mods.eff, e.mods.effChainAt, e.mods.chainTemp, e.rest], [700, { n: 15, eff: 1000 }, 3, []]);
  const f = parseExEffect("將問題類型化為火、水、雷屬性2回合，並賦予回復的效果（效果值：10、持續回合數：3）");
  assert.deepEqual([f.items, f.turns, f.rest], [[{ k: "regen", v: 10 }], 3, []]);
  assert.equal(parseExEffect("【持續回合數：5回合】全體隊友對敵方的行動進行反擊（效果値：100）").items[0].eff, 100, "「効果値」異體字");
});
test("g2 引擎：解除物理反擊清掉敵方 asCounter；低 HP 才無視反彈", () => {
  const st = exTeam([{ attr: ["火"], ss1: { name: "x", cd: 1, fx: parseSS("解除敵方單體的物理反擊").fx } }], [false]);
  st.enemies[0].asCounter = { dmg: 100, multi: false, left: 5 };
  st.party[0].charge = 9; runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.enemies[0].asCounter, null);
  const run = (hpFrac) => {
    const t = exTeam([{ attr: ["火"], ss1: { name: "x", cd: 1, fx: parseSS("給予敵方全體火屬性傷害（效果值：100），剩餘HP在40%以下時又再解除技能反彈，並加重傷害（效果值：100）").fx } }], [false], [{ pos: "中", attr: "水", hp: 1e12 }]);
    t.enemies[0].reflect = true; t.party[0].hp = maxHp(t, t.party[0]) * hpFrac; t.party[0].charge = 9;
    runTurn(t, { ss: [{ pos: 1 }], answer: null }); return 1e12 - t.enemies[0].hp;
  };
  assert.equal(run(1), 0, "HP 高：被反彈、沒傷害"); assert.ok(run(0.3) > 0, "HP 在 40% 以下：反彈解除，打得進去");
});
test("g2 引擎：EX-AS 特效傷害（狀態／屬性）、連鎖分段、固定回復自己（AS）", () => {
  const dmg = (text, setup) => {
    const t = exTeam([exCard({ type: "chain", n: 0 }, text)], [true], [{ pos: "中", attr: "水", hp: 1e12 }]);
    setup?.(t); runTurn(t, ans); return 1e12 - t.enemies[0].hp;
  };
  const base = dmg("【持續回合數：2回合】發動2次AS");
  assert.ok(dmg("【持續回合數：2回合】發動2次AS。提升給予中毒狀態敵人的特效傷害（效果值：1000）", (t) => { t.enemies[0].poison = 5; }) > base * 3, "中毒的敵人吃特效傷害");
  assert.ok(Math.abs(dmg("【持續回合數：2回合】發動2次AS。提升給予中毒狀態敵人的特效傷害（效果值：1000）") / base - 1) < 1e-9, "沒中毒不加成");
  assert.ok(dmg("【持續回合數：2回合】發動2次AS，並提升傷害（效果值：100），敵方若為水屬性時再提升特效傷害（效果值：1000）") > dmg("【持續回合數：2回合】發動2次AS，並提升傷害（效果值：100），敵方若為火屬性時再提升特效傷害（效果值：1000）") * 3, "屬性符合才加");
  const chainAfter = (text, c0) => { const t = exTeam([exCard({ type: "chain", n: 0 }, text)]); t.chain = c0; runTurn(t, ans); return t.chain; };
  assert.equal(chainAfter("【持續回合數：2回合】增加連鎖數1次，3連鎖時提升為3次", 5) - chainAfter("【持續回合數：2回合】增加連鎖數1次", 5), 2, "連鎖 ≥3：每題改加 3 次");
  assert.equal(chainAfter("【持續回合數：2回合】增加連鎖數1次，3連鎖時提升為3次", 0), chainAfter("【持續回合數：2回合】增加連鎖數1次", 0), "連鎖不到：維持 1 次");
  const h = exTeam([{ attr: ["火"], as1: { fx: parseAS("回復自己100點HP").fx } }], [false]); h.party[0].hp = 1000; runTurn(h, ans);
  assert.equal(h.party[0].hp, 1100, "AS 固定回復自己 100 點");
});
test("h2 解析：AS 點數減傷（自己／對象轉全體／低 HP／X 精靈越多）", () => {
  let r = parseAS("依照亞人夥伴數提升給予敵方的傷害（效果值：100），並減輕1000點全屬性傷害。30連鎖時傷害減免效果對象轉為全體隊友");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.at(-1), { type: "asAllyBlock", value: 1000, turns: 1, self: true, teamAt: { chainAtLeast: 30 } });
  r = parseAS("連續攻擊敵方單體4次（效果值：100）；剩餘HP未滿50%時回復自己的HP1500點，並減輕1500點全屬性傷害");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.at(-1), { type: "asAllyBlock", value: 1500, turns: 1, self: true, cond: { hpBelow: 50 } });
  r = parseAS("減輕全體隊友受到的2500點全屬性傷害，剩餘HP在30%以下時則減輕全體隊友受到的5000點全屬性傷害");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "asAllyBlock", value: 2500, turns: 1, upgrade: { cond: { hpBelow: 30 }, value: 5000 } }]);
  r = parseAS("減輕全屬性傷害並提升攻擊力（效果值：5、100），隊伍中單屬性的精靈越多則效果值提升越多（效果值：1、10）（上限：5階段）；20連鎖時再減輕全體隊友受到的1500點全屬性傷害");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.map((f) => f.type), ["asPartyReduce", "asTeamBuff", "asAllyBlock"]); assert.deepEqual(r.fx[2].cond, { chainAtLeast: 20 });
  r = parseAS("減輕全體隊友受到的800點全屬性傷害，隊伍中的「主屬性：雷、複屬性：闇」精靈越多則減輕越多（效果值：150）（上限：5階段）");
  assert.equal(r.status, "full"); assert.equal(r.fx[0].perCount[0].eff, 150);
});
test("h2 引擎：AS 點數減傷只減自己；N連鎖對象轉全體", () => {
  const hit = (text, chain) => {
    const t = exTeam([{ as1: { fx: parseAS(text).fx } }, { attr: ["水"] }], [false, false], [{ pos: "中", attr: "無", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 1000 }]] }]);
    t.chain = chain; runTurn(t, ans); return t.party.map((u) => maxHp(t, u) - u.hp);
  };
  const a = hit("減輕1000點全屬性傷害。30連鎖時傷害減免效果對象轉為全體隊友", 0);
  assert.equal(a[0], 0); assert.ok(a[1] > 0, "自己以外的隊友照扣");
  assert.equal(hit("減輕1000點全屬性傷害。30連鎖時傷害減免效果對象轉為全體隊友", 40)[1], 0, "30連鎖：全體");
});
test("h2 敵人憤怒：turnEnd／turnAtLeast", () => {
  const run = (cond, turns) => {
    const t = exTeam([{ attr: ["火"] }], [false], [{ pos: "中", attr: "無", hp: 1e9, cycle: [[]], anger: { cond, cycle: [[]] } }]);
    for (let i = 0; i < turns; i++) runTurn(t, ans);
    return t.enemies[0].angry;
  };
  assert.ok(!run({ type: "turnEnd", value: 3 }, 2)); assert.ok(run({ type: "turnEnd", value: 3 }, 3));
  assert.ok(!run({ type: "turnAtLeast", value: 3 }, 2)); assert.ok(run({ type: "turnAtLeast", value: 3 }, 3));
});
test("h2 解析：依致命傷害次數（自己充填／連鎖／回復）", () => {
  let r = parseSS("無視技能反彈給予敵方全體雷屬性傷害（效果值：100），並依照給予敵方致命傷害的次數賦予自己技能充填的效果（效果值：1）（上限：5階段）");
  assert.ok(r.fx.some((f) => f.type === "chargePerKill" && f.self && f.value === 1 && f.max === 5));
  r = parseSS("無視技能反彈給予敵方全體水屬性傷害（效果值：1000），且攻擊的敵方數越多，連鎖數增加越多（每多一張卡片增加連鎖數：1、3、7、15、31），再依照給予敵方致命傷害的次數賦予增加連鎖數的效果（效果值：5）");
  assert.equal(r.status, "full"); assert.ok(r.fx.some((f) => f.type === "chainPerKill" && f.value === 5)); assert.ok(r.fx.some((f) => f.type === "chainByTargets"));
  r = parseSS("無視技能反彈給予敵方全體雷、火屬性傷害（效果值：100），再依照給予敵方致命傷害的次數回復全體隊友的HP（效果值：20）（上限：5階段）（並不會因使用特殊技能而重置次數）");
  assert.equal(r.status, "full"); assert.ok(r.fx.some((f) => f.type === "healPerKill" && f.pct === 20 && f.max === 5));
});
test("h2 解析：回答時間分段／特殊問題類型", () => {
  let r = parseAS("依照回答時間對敵方單體發動連續攻擊2次（效果值：1000，4秒內：3次、1250；3秒內：4次、1500；2秒內：5次、1750；1秒內：6次、2000）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].hits, { byTime: { base: 2, tiers: [[1, 6], [2, 5], [3, 4], [4, 3]] } });
  r = parseAS("依照回答時間進行提升給予敵方全體的傷害（3秒以上：100，3秒內：275，2秒內：450，1秒內：625）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].eff, { byTime: { base: 100, tiers: [[1, 625], [2, 450], [3, 275]] } });
  r = parseAS("對敵方全體造成傷害（效果值：20），若於2秒之內回答則再加重傷害（效果值：75）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra, [{ cond: { fastAnswer: true, within: 2 }, eff: 75 }]);
  r = parseAS("對敵方單體進行2次連續攻擊（效果值：100），回答時間在2秒內則再增加連擊數並加重連擊傷害（效果值：1、500）（上限：2階段）");
  assert.equal(r.status, "full"); assert.equal(r.fx[0].hitsIf.hits, 3);
  r = parseAS("提升全體隊友的攻擊力（效果值：100），回答越快越提升（效果值：60）（上限：4階段）");
  assert.equal(r.status, "full"); assert.equal(r.fx[0].extra[0].eff, 240);
  r = parseAS("問題類型擁有2種、3種顏色時回復全體隊友的HP（效果值：30、34），若為特殊問題類型時再減輕全屬性傷害20%");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.at(-1).cond, { specialQuestion: true });
});
test("h2 引擎：回答時間分段（byTime）與擊殺回復", () => {
  const dmg = (time) => {
    const t = exTeam([{ attr: ["火"], as1: { fx: parseAS("依照回答時間連續攻擊敵方單體2次（4秒以上：100、4秒內：450、3秒內：800、2秒內：1150、1秒內：1500）").fx } }], [false], [{ pos: "中", attr: "水", hp: 1e12 }]);
    runTurn(t, { ss: [], answer: { color: "火", time } }); return 1e12 - t.enemies[0].hp;
  };
  assert.ok(dmg(1) > dmg(3) && dmg(3) > dmg(4), "越快越痛");
  const h = exTeam([{ attr: ["火"], ss1: { name: "x", cd: 1, fx: parseSS("無視技能反彈給予敵方全體火屬性傷害（效果值：100），再依照給予敵方致命傷害的次數回復全體隊友的HP（效果值：10）（上限：5階段）").fx } }], [false], [{ pos: "中", attr: "水", hp: 1 }]);
  h.party[0].hp = 100; h.party[0].charge = 9; runTurn(h, { ss: [{ pos: 1 }], answer: null });
  assert.ok(h.party[0].hp >= 100 + maxHp(h, h.party[0]) * 0.1 - 1, "打倒 1 隻：回復 10%");
});

// ---- k1：計量表（增減計量表／最後一擊計量表）、累計不重置、特殊問題類型 ----
const GAUGE = "無視技能反彈給予敵方全體火屬性傷害（效果值：100），並依照給予敵方的屬性傷害次數增減計量表（每一次火屬性：1；火屬性以外：-10），再依照計量表的計數加重傷害（上限值：計量表100時9000），計量表若達上限時則再貫穿屬性吸收";
test("k1 解析：增減計量表（每屬性 +N／其他 −M、上限值、滿表貫穿）", () => {
  let r = parseSS(GAUGE);
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].gauge, { attr: "火", up: 1, down: -10, cap: 100, max: 9000, pierce: [{ what: ["屬性吸收"] }] });
  // 詛咒時「屬性以外」不扣；滿表在詛咒時才貫穿一串（複屬性封印沒建模，只認詛咒）
  r = parseSS("無視技能反彈給予敵方全體闇屬性傷害（效果值：100），並依照給予敵方的屬性傷害次數增減計量表（每給予一次闇屬性：7、闇屬性以外：-10；若處於詛咒、複屬性封印狀態，每給予一次闇屬性：7、闇屬性以外：-0），再依照計量表的計數加重傷害（上限值：計量表70時12000）。計量表達上限時，若處於詛咒或複屬性封印狀態則再貫穿防禦、防護牆、阻隔傷害、屬性吸收、鐵壁防禦、多層防禦。");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].gauge.downAlt, { cond: { cursed: true }, down: 0 });
  assert.deepEqual(r.fx[0].gauge.pierce, [{ what: ["防禦", "阻隔傷害", "屬性吸收", "鐵壁防禦", "多層防護"], cond: { cursed: true } }]);
  // 【貫穿對象】清單、HP>N 時額外貫穿鐵壁；HP>N 時不扣計量表
  r = parseSS("無視技能反彈，給予敵方全體光屬性傷害（效果值：100），並依照給予敵方的屬性傷害次數增減計量表（每一次光屬性：2；光屬性以外：-10；若HP>40000，光屬性以外傷害不再扣除計量表），再依照計量表的計數加重傷害（上限值：計量表115時18000），計量表若達上限則再貫穿對象狀態，若HP>40000，則額外貫穿鐵壁防禦。//【貫穿對象】屬性吸收、多層防護");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].gauge.downAlt, { cond: { hpOver: 40000 }, down: 0 });
  assert.deepEqual(r.fx[0].gauge.pierce, [{ what: ["屬性吸收", "多層防護"] }, { what: ["鐵壁防禦"], cond: { hpOver: 40000 } }]);
  // 沒有「無視技能反彈」，詛咒時才無視；複屬性封印時無視只留註記
  r = parseSS("給予敵方全體無屬性傷害（效果值：100），並依照給予敵方的屬性傷害次數增減計量表（每一次無屬性：3；無屬性以外：-30），再依照計量表的計數加重傷害（上限值：計量表100時11000），若處於詛咒狀態則無視技能反彈");
  assert.equal(r.status, "full"); assert.equal(r.fx[0].ignoreReflect, false); assert.deepEqual(r.fx[0].ignoreReflectIf, { cursed: true });
  r = parseSS("給予敵方全體光屬性傷害（效果值：100），並依照給予敵方的屬性傷害次數增減計量表（每給予一次光屬性：3、光屬性以外：-30），再依照計量表的計數加重傷害（上限值：計量表100時11000），若處於複屬性封印狀態則無視技能反彈");
  assert.equal(r.status, "full"); assert.equal(r.fx[0].ignoreReflect, false); assert.ok(r.note.some((s) => /複屬性封印/.test(s)));
});
test("k1 引擎：增減計量表依隊伍打敵人的屬性增減、加重傷害隨計量表、放完歸零、滿表貫穿屬性吸收", () => {
  const mk = () => exTeam([{ attr: ["火"], ss1: { name: "g", cd: 1, fx: parseSS(GAUGE).fx } }, { attr: ["水"], ss1: { name: "w", cd: 1, fx: parseSS("給予敵方單體水屬性傷害（效果值：10）").fx } }], [false, false], [{ pos: "中", attr: "無", hp: 1e12 }]);
  const cast = (t, g) => { t.party[0].gauges = { g }; t.party[0].charge = 9; const hp0 = t.enemies[0].hp; runTurn(t, { ss: [{ pos: 1 }], answer: null }); return hp0 - t.enemies[0].hp; };
  const d0 = cast(mk(), 0), d50 = cast(mk(), 50), d100 = cast(mk(), 100);
  assert.ok(d50 > d0 && d100 > d50, "計量表越高越痛");
  assert.ok(Math.abs((d100 - d0) / d0 - 90) < 1, "滿表 +9000%（相對基本 100%）");
  const t = mk(); cast(t, 100);
  assert.equal(t.party[0].gauges.g, 1, "放完歸零，這一發自己打出去的火屬性算 +1");
  const w = mk(); w.party[0].gauges = { g: 50 }; w.party[1].charge = 9; runTurn(w, { ss: [{ pos: 2 }], answer: null });
  assert.equal(w.party[0].gauges.g, 40, "隊友打出水屬性（火以外）：−10");
  w.party[1].charge = 9; w.party[0].gauges.g = 5; runTurn(w, { ss: [{ pos: 2 }], answer: null });
  assert.equal(w.party[0].gauges.g, 0, "下限 0");
  // 屬性吸收：沒滿表被吸收（傷害 0），滿表貫穿
  const ab = (g) => { const t2 = mk(); t2.enemies[0].absorbs = [{ pct: 100 }]; t2.enemies[0].hp = 5e11; return cast(t2, g); };
  assert.ok(ab(50) <= 0, "被吸收（反而回復敵人）"); assert.ok(ab(100) > 0);
});
test("k1 解析＋引擎：最後一擊計量表（40ch 以上改上限、40/60 連鎖兩段、單屬性／某組合精靈越多提升上限）", () => {
  const base = "無視技能反彈給予敵方全體水屬性傷害（效果值：100），並依照任務中的解答隊友給予敵方最後一擊的次數（每達一次計量表：6），或一次給予25萬以上傷害的次數（每達一次計量表：3），再加重傷害（上限值：計量表100時6000）";
  let r = parseSS(base + "，40連鎖時傷害上限值提升至12000，60連鎖時傷害上限值提升至15000");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].byCounter[0].alt, [{ cond: { chainAtLeast: 40 }, max: 12000 }, { cond: { chainAtLeast: 60 }, max: 15000 }]);
  r = parseSS("無視技能反彈給予敵方單體雷屬性傷害（效果值：100），並依照隊友在答題攻擊中給予敵方最後一擊的次數（每達一次計量表：6），以及一次給予10萬以上傷害的次數（每達一次計量表：3），再加重傷害（上限值：計量表100時18000，40ch以上：22000）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].byCounter[0].alt, [{ cond: { chainAtLeast: 40 }, max: 22000 }]);
  r = parseSS(base + "，隊伍中「主屬性：水、複屬性：闇」精靈越多，則再提升傷害上限值（效果值：200）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].byCounter[0].capPer, { who: { main: "水", sub: "闇" }, per: 200, max: 5 });
  r = parseSS(base + "，隊伍中單屬性的精靈越多則再提升傷害上限值（效果值：200）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].byCounter[0].capPer.who, { anyPure: true });
  const dmg = (text, chain, nPure) => {
    const t = exTeam([{ attr: ["水"], ss1: { name: "m", cd: 1, fx: parseSS(text).fx } }, ...Array.from({ length: nPure }, () => ({ attr: ["水"] }))], [false], [{ pos: "中", attr: "無", hp: 1e12 }]);
    t.chain = chain; t.counters = { asKills: 100 }; t.party[0].charge = 9; runTurn(t, { ss: [{ pos: 1 }], answer: null }); return 1e12 - t.enemies[0].hp;
  };
  const t12 = base + "，40連鎖時傷害上限值提升至12000";
  assert.ok(dmg(t12, 40, 0) > dmg(t12, 0, 0) * 1.5, "40 連鎖：上限 6000→12000");
  const tp = base + "，隊伍中單屬性的精靈越多則再提升傷害上限值（效果值：200）（上限：5階段）";
  assert.ok(dmg(tp, 0, 3) > dmg(tp, 0, 0), "單屬性精靈多：上限提高");
});
test("k1 引擎：「並不會因使用特殊技能而重置次數」＝任務累計（noReset），沒寫的放完重算", () => {
  const twice = (extra) => {
    const t = exTeam([{ attr: ["火"], ss1: { name: "l", cd: 1, fx: parseSS("無視技能反彈給予敵方全體火屬性傷害（效果值：100），並依照任務中發動傳奇型態的次數再加重傷害（上限值：20次3000）" + extra).fx } }], [false], [{ pos: "中", attr: "無", hp: 1e12 }]);
    t.counters = { lCount: 20 }; const out = [];
    for (let i = 0; i < 2; i++) { t.party[0].charge = 9; const h = t.enemies[0].hp; runTurn(t, { ss: [{ pos: 1 }], answer: null }); out.push(h - t.enemies[0].hp); }
    return out;
  };
  const keep = twice("（並不會因使用特殊技能而重置次數）"), reset = twice("");
  assert.ok(Math.abs(keep[1] - keep[0]) < 1, "不重置：第二次一樣痛");
  assert.ok(reset[1] < reset[0] / 2, "會重置：第二次只剩基本倍率");
  assert.equal(parseSS("無視技能反彈給予敵方全體火、雷屬性傷害（效果值：100），並依傳奇型態發動次數再加重傷害（上限值：30次7000）（並不會因使用特殊技能而重置次數）").status, "full");
  assert.equal(parseSS("無視技能反彈給予敵方全體雷屬性傷害（效果值：110），並依照累計承受傷害次數再加重傷害（上限值：70次20250），再依照給予敵方致命傷害的次數增加10連鎖數").status, "full");
  const r = parseSS("無視技能反彈給予敵方全體火、雷屬性傷害（效果值：100），發動的AS數量越多，傷害又再提升（上限值：120個6000）（並不會因使用特殊技能而重置次數）");
  assert.deepEqual(r.fx[0].byCounter, [{ counter: "asCount", cap: 120, max: 6000, noReset: true }]);
});
test("k1 解析：無效果值的純加重傷害（持有屬性數／純屬性精靈數）與免蓄力條件", () => {
  let r = parseSS("無視技能反彈給予敵方全體水屬性傷害，隊伍中持有的屬性越多則再加重傷害（上限值：5屬性9000），並依照給予敵方致命傷害的次數賦予自己技能充填的效果（效果值：1）（上限：5階段）");
  assert.equal(r.status, "full"); assert.equal(r.fx.find((f) => f.type === "damage").extraByAttrs, 9000);
  r = parseSS("無視技能反彈，給予敵方全體水屬性傷害，隊伍中「純屬性：水」的精靈越多則再加重傷害（上限值：7500），並依照給予敵方致命傷害的次數賦予自己技能充填的效果（效果值：1）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "damage").extraByPure, { attr: "水", max: 7500 });
  r = parseSS("全體隊友蓄力1回合後，回答時間停止4回合，若處於突破極限狀態則不用蓄力即可發動（部份特殊問題類型除外）");
  assert.equal(r.status, "full"); assert.ok(r.note.some((s) => /免蓄力/.test(s)));
  assert.equal(parseSS("全體隊友蓄力1回合後，回答時間停止8回合，若自身處於詛咒或異常狀態，則全體隊友不用蓄力即可發動（部份特殊問題類型除外）").status, "full");
});
test("k1 解析＋引擎：特殊問題類型時加重傷害／減傷（演藝＝答題標 (演)）；強化狀態時對象轉為敵方全體", () => {
  let r = parseAS("減輕10%全屬性傷害。提升給予敵方單體的傷害（效果值：100），若為演藝、特殊問題類型時再加重傷害（效果值：900）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].extra, [{ cond: { or: [{ catIn: ["演"] }, { specialQuestion: true }] }, eff: 900 }]); // K7：演藝＝手順答題標 (演)
  r = parseAS("依照問題類型的顏色數量回復全體隊友的HP（2種顏色：30，3種顏色：34）。若為特殊問題類型時減輕全體隊友的全屬性傷害（效果值：20）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "asPartyReduce").cond, { specialQuestion: true });
  r = parseAS("依照累計承受傷害次數提升給予敵方單體的傷害（上限值：40次1500），處於提升基礎能力數值或強化反轉狀態時對象轉為敵方全體。依照回答時間進行連續攻擊（4秒內：2次、3秒內：3次、2秒內：4次、1秒內：5次）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].allAt, { statBoosted: true });
  // 引擎：強化狀態（statUp）時打全體
  const hit = (boost) => {
    const t = exTeam([{ attr: ["火"], as1: { fx: parseAS("依照累計承受傷害次數提升給予敵方單體的傷害（上限值：40次1500），處於提升基礎能力數值或強化反轉狀態時對象轉為敵方全體").fx } }], [false], [{ pos: "左", attr: "無", hp: 1e12 }, { pos: "右", attr: "無", hp: 1e12 }]);
    if (boost) t.party[0].statUp.atk = 100; runTurn(t, ans); return t.enemies.filter((e) => e.hp < 1e12).length;
  };
  assert.equal(hit(false), 1); assert.equal(hit(true), 2);
});

// ---------- k2：長尾再一輪（SS／AS／EX-AS）----------
import { whoMatch } from "../engine.js";
test("k2 解析：單一隊友中的連鎖強擊（雷屬性寫法也要認出對象）", () => {
  const r = parseSS("單一隊友中雷屬性的精靈於任務中解答給予傷害時，賦予增加連鎖數的效果1回合（效果值：3），此技能效果在1回合內達成增加連鎖數20以上時，持續回合數增加1");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0], { type: "chainOnHit", who: { main: "雷", sub: "any" }, turns: 1, value: 3, extendAt: 20, extendBy: 1, one: true });
  assert.equal(parseSS("單一隊友中單火屬性的精靈於任務中解答給予傷害時，賦予增加連鎖數的效果1回合（效果值：4），此技能效果在1回合內達成增加連鎖數20以上時，持續回合數增加1").status, "full");
});
test("k2 解析＋引擎：將X屬性隊友轉為無屬性（減傷／強化只給被轉的隊友）、單屬性／主複屬性越多再提升攻擊力與回合", () => {
  let r = parseSS("將雷屬性隊友轉為無屬性1回合，並減輕25%傷害，再給予提升攻擊力的效果（效果值：200）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "teamReduce", value: 25, turns: 1, filter: { attr: "雷" } }, { type: "atkBuff", value: 200, turns: 1, filter: { attr: "雷" } }]);
  r = parseSS("將雷屬性全體隊友轉為無屬性1回合，並給予提升攻擊力的效果（效果值：300）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "atkBuff", value: 300, turns: 1, filter: { attr: "雷" } }]);
  r = parseSS("將全體隊友轉為無屬性1回合，並賦予減輕全屬性傷害以及提升攻擊力的效果（效果值：50、300），隊伍中「主屬性：雷、複屬性：火」的精靈越多再提升攻擊力和持續回合數（效果值：100、1）（上限：5階段）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx[1].perCount, [{ who: { main: "雷", sub: "火" }, eff: 100, max: 5 }]); assert.deepEqual(r.fx[1].turnsPer, { who: { main: "雷", sub: "火" }, value: 1, stages: 5 });
  r = parseSS("將全體隊友轉為無屬性2回合，並賦予減輕全屬性傷害的效果（效果值：30），隊伍中「主屬性：火、複屬性：水」的精靈越多再賦予提升攻擊力的效果（效果值：40）（上限：5階段）");
  assert.equal(r.status, "full"); assert.equal(r.fx[1].value, 0);
  // 引擎：只有火屬性隊友吃到減傷；anyPure 認單屬性
  const st = team([{ ss1: { name: "無", cd: 1, fx: parseSS("將火屬性隊友轉為無屬性2回合，並減輕25%傷害，再給予提升攻擊力的效果（效果值：200）").fx } }, { attr: ["水"] }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.deepEqual(st.team.reduces[0].units.map((x) => x.name), ["卡1"]);
  assert.equal(whoMatch({ attrs: ["火"] }, { anyPure: true }), true); assert.equal(whoMatch({ attrs: ["火", "水"] }, { anyPure: true }), false);
});
test("k2 解析：純屬性強化（隊長／低 HP 再提升、完全回復）、統一強化、融合強化（指定屬性＋EX-AS 越多）", () => {
  let r = parseSS("單雷屬性的精靈越多，單雷屬性精靈造成的傷害強化越多4回合（上限值：100），並永續提升攻擊力和HP的能力數值（上限值：500、500），若為隊長時又再提升（效果值：500、500）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1].extra, [{ cond: { leader: true }, atk: 500, hp: 500 }]);
  r = parseSS("隊伍中「純屬性：火」精靈越多，賦予「純屬性：火」全體隊友提升傷害的效果（上限值：100；持續回合數：4）和提升能力數值的效果（攻擊力：3000、HP：3000）（上限值：5000），剩餘HP在20%以下時再提高提升能力數值的效果（攻擊力：5000、HP：5000），並回復全體隊友的HP（效果值：50）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "statUp").extra, [{ cond: { hpBelow: 20 }, atk: 2000, hp: 2000 }]);
  r = parseSS("隊伍中「純屬性：火」精靈越多，賦予「純屬性：火」全體隊友提升傷害（上限值：500；持續回合數：3）和提升能力數值的效果（攻擊力：3000；HP：8000）（上限值：12000），剩餘HP在20%以下時再提高提升能力數值的效果（攻擊力：12000；HP：12000），並完全回復全體隊友的HP");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "heal"), { type: "heal", pct: 100 });
  r = parseSS("提升隊伍中「主屬性：雷、複屬性：光」全體隊友1000攻擊力和HP，同屬性的精靈越多，提升的數值越大（效果值：1000）（上限值：5000）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "statUp", who: { main: "雷", sub: "光" }, per: 1000, cap: 5000, scale: "perCount" }]);
  r = parseSS("隊伍中「主屬性：水、複屬性：火」精靈越多，賦予「主屬性：水、複屬性：火」全體隊友提升能力數值的效果（攻擊力＆HP：4500、上限值：4500）");
  assert.equal(r.status, "full"); assert.equal(r.fx[0].cap, 4500);
  r = parseSS("隊伍中精靈持有的屬性越多，水屬性隊友造成的傷害強化越多4回合（效果值：100），並永續提升攻擊力和HP的能力數值（上限值：2000、2000）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "atkBuff", value: 100, scale: "attrs", turns: 4, filter: { attr: "水" } }, { type: "statUp", filter: { attr: "水" }, atk: 2000, hp: 2000, scale: "attrs" }]);
  r = parseSS("隊伍中精靈持有的屬性越多，提升水屬性全體隊友越多攻擊力和HP的能力數值（上限值：2000、2000），EX-AS的精靈越多又再提升（效果值：800）（上限：4階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1], { type: "statUp", filter: { attr: "水" }, per: 800, scale: "perCount", perWho: { legend: true }, stages: 4 });
});
test("k2 解析：強化反轉‧邪的攻擊力上升、有中等機率爆擊／不重複／蓄力之後／僅", () => {
  let r = parseSS("反轉隊伍中＜主屬性：火、複屬性：闇＞精靈的屬性8回合，並提升基礎能力數值（首次發動1.5倍，6次上限值2倍），再賦予攻擊力上升的效果（效果值：150）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1], { type: "atkBuff", who: { main: "火", sub: "闇" }, value: 150, turns: 8 });
  assert.equal(parseSS("每回合消耗一名隊友MAXHP的15%，提升一名隊友的攻擊力1回合（效果值：1200），並有中等機率發動爆擊").status, "full");
  assert.equal(parseSS("將問題類型化為水、雷屬性，並賦予技能充填的效果（效果值：1）（效果在使用特殊技能前不會重複）").status, "full");
  assert.equal(parseSS("蓄力5回合之後，使全體隊友縮短發動特殊技能回合數5回合").status, "full");
  assert.equal(parseSS("無視技能反彈，消耗自己MAXHP的75%，給予敵方全體火屬性傷害（效果值：4650），並僅賦予自己技能充填的效果（效果值：3）", { type: "自我犧牲魔術(全體)" }).status, "full");
});
test("k2 解析＋引擎：決鬥（減傷只算自己）、物理反擊（充填）、強化特定AS", () => {
  let r = parseSS("無視技能反射，使敵方單體的行動（部分除外）之對象集中於自己，再減輕傷害50%。並使自己的行動（部分除外）之對象集中於對方（持續至自己或對方其中一方被打倒為止）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "teamReduce", value: 50, turns: 99, selfOnly: true }, { type: "duelLock" }]);
  r = parseSS("回復自己的HP（效果值：50），使敵方單體的行動（部分除外）之對象集中於自己，並使自己的行動（部分除外）之對象集中於對方（持續至自己或對方其中一方被打倒為止）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "duelLock" }, { type: "heal", pct: 50, self: true }]);
  r = parseSS("增加連鎖數5次，並在蓄力2回合後無視技能反彈，使敵方單體的行動（部分除外）之對象集中於自己，再減輕全屬性傷害50％。並使自己的行動（部分除外）之對象集中於對方（持續至自己或對方其中一方被打倒為止）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "chainAdd"), { type: "chainAdd", value: 5 });
  // 物理反擊（充填）：每被打一次自己 +1，詛咒時再 +3；不反擊
  const cf = parseSS("3回合以內，每遭到敵人的技能攻擊便讓技能充填+1，遭到詛咒時則再+3");
  assert.equal(cf.status, "full"); assert.deepEqual(cf.fx, [{ type: "counter", turns: 3, eff: 0, charge: 1, chargeCursed: 3 }]);
  const run = (curse) => { const st = team([{ ss1: { name: "充", cd: 9, fx: cf.fx } }], [{ pos: "中", attr: "無", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 100 }]] }]); st.party[0].curse = curse; runTurn(st, { ss: [{ pos: 1 }], answer: null }); return [st.party[0].charge, 1e9 - st.enemies[0].hp]; };
  const [c0, d0] = run(0), [c1] = run(5);
  assert.equal(c1 - c0, 3, "詛咒時多 +3"); assert.equal(d0, 0, "只充填、不反擊");
  // 強化特定AS：AS 類型有那個名稱才吃（連擊數 +3、傷害 +600；回復 +5）
  const ab = parseSS("在2回合之內，提升水屬性全體隊友的AS「連擊」效果值（連擊數：3、傷害：600），並提升AS「回復」效果值（效果值：5）（※不具備指定的AS時，沒有效果）");
  assert.equal(ab.status, "full"); assert.deepEqual(ab.fx, [{ type: "asBoostTeam", attrs: ["水"], turns: 2, boosts: [{ skill: "連擊", value: 600, hits: 3 }, { skill: "回復", value: 5 }] }]);
  const hit = (type, boost) => { const st = team([{ attr: ["水"], as1: { type, fx: parseAS("連續攻擊敵方單體3次（效果值：100）").fx }, ss1: { name: "強", cd: 1, fx: ab.fx } }]); runTurn(st, { ss: boost ? [{ pos: 1 }] : [], answer: { color: "水" } }); return dealt(st); };
  assert.ok(hit("連擊", true) > hit("連擊", false) * 3, "連擊型吃到 +3 連擊與 +600");
  assert.equal(hit("攻擊", true), hit("攻擊", false), "AS 類型不含「連擊」就沒效果");
  assert.equal(parseSS("在3回合之內，提升雷屬性全體隊友的AS「連鎖攻擊」、「回復」、「防禦」效果值（效果值：500、5、10）（※不具備指定的AS時，沒有效果）").status, "full");
  assert.equal(parseSS("在2回合之內，提升火、水屬性全體隊友的AS「屬性特效」「屬性特效連擊」效果值（傷害：300），並提升AS「防禦」效果值（效果值：5）（※不具備指定的AS時，沒有效果）").fx[0].attrs.length, 2);
});
test("k2 解析：AS 屬性數分段、複屬性／純屬性加成、屬性特效、複屬性封印註記", () => {
  let r = parseAS("依照隊伍中持有的屬性數，提升水屬性全體隊友的攻擊力（效果值：130，3種以上：190，5種：270）。依照連鎖數提升給予水屬性以外敵方單體的特效傷害（效果值：700，20ch以上：2150）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "asTeamBuff"), { type: "asTeamBuff", value: 130, filter: { attrs: ["水"] }, extra: [{ cond: { attrsAtLeast: 3 }, eff: 60 }, { cond: { attrsAtLeast: 5 }, eff: 80 }] });
  r = parseAS("提升雷屬性隊友的攻擊力，複屬性為火屬性時又再提升 [+30%, +80%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "asTeamBuff", value: 30, filter: { attrs: ["雷"] }, subBonus: { attrs: ["火"], value: 50 } }]);
  r = parseAS("提升全體隊友的攻擊力（效果值：50），純屬性的精靈又再提升（效果值：60）。依照累計承受傷害次數提升給予敵方單體的傷害（上限值：40次為1500），依照隊伍中的種族數增加連擊數（上限：6連擊）");
  assert.deepEqual(r.fx[0].subBonus, { noSub: true, value: 60 });
  r = parseAS("給予水屬性敵方單體傷害（效果值：125），剩餘HP在80%以上時再加重傷害（效果值：125）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: 125, onlyAttr: { attrs: ["水"] }, extra: [{ cond: { hpAbove: 80 }, eff: 125 }] }]);
  r = parseAS("提升給予敵方全體的傷害（效果值：100），若處於詛咒或異常狀態時又再提升（效果值：150）。提升給予火、闇屬性敵方的特效傷害（效果值：300），若處於複屬性封印狀態則轉為特效6連擊");
  assert.equal(r.status, "full"); assert.ok(r.note.some((s) => /複屬性封印/.test(s)));
  r = parseAS("提升火屬性全體隊友的攻擊力（效果值：90），若複屬性為水、雷屬性則又再提升攻擊力（效果值：150）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].subBonus, { attrs: ["水", "雷"], except: false, value: 150 });
  r = parseAS("連續答對5題且剩餘HP在90%以上時，可極大幅提升給予敵方的傷害 [300%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].cond, { chainAtLeast: 5, hpAbove: 90 });
});
test("k2 解析＋引擎：AS 賦予自己起死回生、累計承受次數門檻減傷、顏色總數量加重傷害", () => {
  let r = parseAS("消耗全體隊友MAXHP的5％，依照累計承受傷害次數提升給予敵方單體的傷害（上限值：40次1900），30次以上則對象變為敵方全體，60次以上則再賦予自己起死回生效果（效果值：50）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "asGuts"), { type: "asGuts", pct: 50, cond: { hitsTakenAtLeast: 60 } });
  const st = team([{ as1: { fx: [{ type: "asGuts", pct: 50, cond: { hitsTakenAtLeast: 60 } }] } }], [{ pos: "中", attr: "無", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 1e6 }]] }]);
  st.hitsTaken = 60; runTurn(st, { ss: [], answer: { color: "火" } });
  assert.equal(st.party[0].dead, false, "起死回生擋下致命傷害"); assert.ok(Math.abs(st.party[0].hp - maxHp(st, st.party[0]) / 2) < 1); assert.equal(st.party[0].asGuts, 50, "效果留著（一回合最多觸發一次）");
  r = parseAS("依照累計承受傷害次數提升給予敵方單體的傷害（上限值：40次1200），累計承受傷害次數為40次以上時減輕全體隊友的全屬性傷害（效果值：10）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.type === "asPartyReduce").cond, { hitsTakenAtLeast: 40 });
  r = parseAS("依照回答的問題類型的顏色總數量提升給予敵方單體的傷害（上限值：30種顏色5300），顏色數量6以上時，賦予全體隊友減輕全屬性傷害的效果（效果值：10），顏色數量13以上時，額外賦予自身全體化");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0], { type: "asDamage", target: "single", eff: 0, byCounter: [{ counter: "colorsTotal", cap: 30, max: 5300 }], allAt: { colorsTotalAtLeast: 13 } });
  assert.deepEqual(r.fx[1], { type: "asPartyReduce", value: 10, stages: 1, cap: 10, cond: { colorsTotalAtLeast: 6 } });
});
test("k2 解析＋引擎：AS 回復系（顏色 2／3、屬性數越多、單屬性越多、只有自己是X屬性）與種族／EX-AS／主屬性數越多", () => {
  let r = parseAS("問題類型擁有2種或3種顏色時，可回復火、雷屬性全體隊友的HP（效果值：30、34）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "asHeal", pct: { byColors: [[1, 0], [2, 30], [3, 34]] }, filter: { attrs: ["火", "雷"] } }]);
  assert.equal(parseAS("回復全體隊友的HP（效果值：13），隊伍中持有的屬性數越多，則回復更多（效果值：2）（上限：5階段）").status, "full");
  r = parseAS("減輕全屬性傷害（效果值：5），並回復全體隊友的HP（效果值：8），隊伍中單屬性的精靈越多則又再提升（效果值：1、1）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.map((f) => f.perCount), [[{ who: { anyPure: true }, eff: 1, max: 5 }], [{ who: { anyPure: true }, eff: 1, max: 5 }]]);
  r = parseAS("隊伍中只有自己是火屬性時，可提升給予敵方的傷害（效果值：200）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].cond, { onlySelfAttr: "火" });
  const only = (n) => { const st = team(Array.from({ length: n }, () => ({ attr: ["火"] }))); return condOK(st, st.party[0], { onlySelfAttr: "火" }); };
  assert.equal(only(1), true); assert.equal(only(2), false);
  r = parseAS("隊伍中只有自己是火屬性時，回復全體隊友的HP，若為妖精時回復更多，並減輕5%全屬性傷害 [10%, 25%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].raceBonus, { races: ["妖精"], eff: 15 });
  r = parseAS("給予敵方全體傷害（效果值：200），種族為鬥士的精靈越多則再加重傷害（效果值：50）（上限：5階段）");
  assert.deepEqual(r.fx[0].perCount, [{ races: ["鬥士"], eff: 50 }]);
  r = parseAS("回復全屬性隊友的HP（效果值：10）。連續攻擊敵方單體2次（效果值：600），種族為鬥士的精靈越多，效果值又再提升（效果值：1、100）（上限：5階段）");
  assert.deepEqual(r.fx.find((f) => f.hits === 2).perCount, [{ races: ["鬥士"], hits: 1, eff: 100 }]);
  assert.equal(parseAS("連續攻擊敵方單體4次（效果值：200），隊伍中主屬性數量越多則又再提升傷害（效果值：350）（上限：5階段）").fx[0].perCount[0].mainKinds, true);
  assert.deepEqual(parseAS("連續攻擊敵方單體6次（效果值：100），EX-AS的精靈越多又再加重（效果值：100）（上限：5階段）").fx[0].perCount, [{ who: { legend: true }, eff: 100 }]);
  assert.equal(parseAS("提升術士與魔族隊友的攻擊力（效果值：100），4連鎖時又可連續攻擊敵方單體3次（效果值：200），若為隊長時再加重傷害並改為連續攻擊敵方單體5次（效果值：150）").status, "full");
  // 引擎：主屬性種類數越多越痛
  const afx = parseAS("連續攻擊敵方單體4次（效果值：200），隊伍中主屬性數量越多則又再提升傷害（效果值：350）（上限：5階段）").fx;
  const st = team([{ attr: ["火"], as1: { fx: afx } }, { attr: ["水"] }]), st2 = team([{ attr: ["火"], as1: { fx: afx } }, { attr: ["火"] }]);
  runTurn(st, { ss: [], answer: { color: "火" } }); runTurn(st2, { ss: [], answer: { color: "火" } });
  assert.ok(dealt(st) > dealt(st2), "兩種主屬性比一種痛");
});
test("k2 解析：EX-AS 異常狀態再提升／連鎖時再加重／HP 條件加重／阻隔傷害兩種寫法／指定屬性攻擊力", () => {
  let e = parseExEffect("【持續回合數：3回合】貫穿防禦、阻隔傷害、屬性吸收。AS範圍轉為全體化，並加重傷害（效果值：1000），若處於異常狀態，又再提升（效果值：500）。增加連鎖數3次，10連鎖時提升為5次");
  assert.equal(e.mods.eff, 1000); assert.equal(e.mods.effAbn, 500); assert.deepEqual(e.rest, []);
  e = parseExEffect("消耗全體隊友MAXHP的5%，貫穿防禦、阻隔傷害1回合，並加重傷害（效果值：1500），5連鎖時再加重傷害（效果值：1500）");
  assert.deepEqual([e.mods.eff, e.mods.effChainAt, e.rest], [1500, { n: 5, eff: 1500 }, []]);
  e = parseExEffect("AS範圍轉為全體化2回合，剩餘HP在15%以下時加重傷害（效果值：2500）");
  assert.deepEqual([e.mods.eff, e.mods.effHp, e.rest], [undefined, { pct: 15, eff: 2500, below: true }, []]);
  e = parseExEffect("【持續回合數：達成條件時】減輕全體隊友的全屬性傷害（效果值：5）。全體隊友獲得阻隔傷害的效果（效果值：1000）");
  assert.deepEqual(e.items.find((x) => x.k === "block"), { k: "block", v: 1000, mode: "flat" }); assert.deepEqual(e.rest, []);
  e = parseExEffect("減輕全體隊友受到的1500點全屬性傷害，並使全體隊友1500以下的全屬性傷害失效；賦予防禦連鎖3回合，遭受敵方技能「連鎖數封印」、「連鎖數解除」、「減少連鎖」時增加連鎖數10次");
  assert.deepEqual(e.items.filter((x) => x.k === "block").map((x) => [x.v, x.mode]), [[1500, undefined], [1500, "flat"]]); assert.deepEqual(e.rest, []);
  assert.deepEqual(parseExEffect("達成條件時，減輕全體隊友5%全屬性傷害，並使1000以下的全屬性傷害失效").rest, []);
  e = parseExEffect("連續2回合發動2次AS，並提升火屬性全體隊友的攻擊力（效果值：100），複屬性為雷屬性時又再提升（效果值：200）");
  assert.deepEqual(e.items, [{ k: "atk", v: 100, attr: "火" }, { k: "atk", v: 200, attr: "火", sub: "雷" }]); assert.deepEqual(e.rest, []);
  e = parseExEffect("提升全體隊友的攻擊力（效果值：10），擁有複屬性的精靈又再提升（效果值：190）");
  assert.deepEqual(e.items, [{ k: "atk", v: 10 }, { k: "atk", v: 190, hasSub: true }]);
});
test("k2 引擎：EX-AS 異常狀態再加重、指定屬性／複屬性的攻擊力、固定扣阻隔", () => {
  const hit = (ex, mod) => { const st = exTeam([exCard({ type: "chain", n: 0 }, ex)]); mod?.(st); runTurn(st, ans); return [st, 1e9 - st.enemies[0].hp]; };
  const t = "【持續回合數：3回合】加重傷害（效果值：1000），若處於異常狀態，又再提升（效果值：500）";
  const [, plain] = hit(t), [, abn] = hit(t, (st) => { st.party[0].curse = 100; });
  assert.ok(abn > plain * 1.3, "詛咒（異常）時多 +500 效果值");
  const [st] = hit("【持續回合數：3回合】提升火屬性全體隊友的攻擊力（效果值：100），複屬性為雷屬性時又再提升（效果值：200）");
  assert.deepEqual(st.team.buffs.filter((b) => b.exas).map((b) => [b.value, b.units.length]), [[100, 1], [200, 0]], "主屬性火的 1 位吃 100；沒有複屬性雷的就沒人吃 200");
  const [fl] = hit("【持續回合數：3回合】減輕全體隊友受到的1500點全屬性傷害，並使全體隊友1500以下的全屬性傷害失效");
  assert.equal(fl.team.allyBlock, 1500); assert.equal(fl.team.allyBlockMode, "flat", "同值並存只留固定扣");
  const [th] = hit("【持續回合數：3回合】使全體隊友1500以下的全屬性傷害失效");
  assert.equal(th.team.allyBlockMode, "threshold");
});
test("k3 引擎：計量表的擊中——被屬性吸收不算、鐵壁壓成 1 照算", () => {
  const mk = () => exTeam([{ attr: ["火"], ss1: { name: "g", cd: 1, fx: parseSS(GAUGE).fx } }, { attr: ["水"], ss1: { name: "w", cd: 1, fx: parseSS("給予敵方單體水屬性傷害（效果值：10）").fx } }], [false, false], [{ pos: "中", attr: "無", hp: 1e12 }]);
  const run = (set) => { const t = mk(); set(t.enemies[0]); t.party[0].gauges = { g: 50 }; t.party[1].charge = 9; runTurn(t, { ss: [{ pos: 2 }], answer: null }); return t.party[0].gauges.g; };
  assert.equal(run(() => {}), 40, "對照：被打到 −10");
  assert.equal(run((e) => { e.absorbs = [{ pct: 100 }]; }), 50, "被吸收的那擊不算");
  assert.equal(run((e) => { e.ironwall = true; }), 40, "鐵壁只扣 1 也算");
});
test("k3 解析＋引擎：決鬥鎖定——敵人單體打自己、全體攻擊集中成 5 倍單人份，其他敵人照舊", () => {
  const D = "使敵方單體的行動（部分除外）之對象集中於自己，並使自己的行動（部分除外）之對象集中於對方（持續至自己或對方其中一方被打倒為止）";
  const r = parseSS(D);
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "duelLock" }]);
  const st = team([{ ss1: { name: "決鬥", cd: 1, fx: r.fx } }, { attr: ["水"] }], [{ pos: "左", attr: "無", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 1000 }]] }, { pos: "右", attr: "無", hp: 2e9, cycle: [[{ type: "attackAll", dmg: 1000 }]] }]);
  const [a, b] = st.party; const h = [a.hp, b.hp];
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(a.duelE, st.enemies[0], "預設目標：HP 最少的敵人");
  const lossB = h[1] - b.hp; assert.ok(lossB > 0);
  assert.ok(Math.abs((h[0] - a.hp) / lossB - 6) < 1e-6, "自己吃 左 5 倍＋右 1 倍；隊友只吃右");
});
test("k3 引擎：AS 起死回生一回合最多一次、效果留著、隊伍只留最後施放的一個", () => {
  const g = (pct) => ({ as1: { fx: [{ type: "asGuts", pct }] } });
  const st = team([g(50), g(30)], [{ pos: "中", attr: "無", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 1e6 }]] }]);
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.equal(st.party[0].asGuts, 0, "前一個施放者的失效"); assert.equal(st.party[1].asGuts, 30);
  assert.equal(st.party[1].dead, false, "起死回生擋下致命傷害"); assert.equal(st.party[0].dead, true);
  const t2 = team([g(30)], [{ pos: "中", attr: "無", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 1e6 }, { type: "attackAll", dmg: 1e6 }]] }]);
  runTurn(t2, { ss: [], answer: { color: "火" } });
  assert.equal(t2.party[0].dead, true, "同一回合第二次致命傷害不再觸發"); assert.equal(t2.party[0].asGuts, 30, "效果仍留著");
});
test("k3 引擎：決鬥中自己的全體 SS 也只打決鬥對象", () => {
  const st = team([{ ss1: { name: "全", cd: 1, fx: parseSS("給予敵方全體火屬性傷害（效果值：100）").fx } }], [{ pos: "左", attr: "無", hp: 1e9 }, { pos: "右", attr: "無", hp: 1e9 }]);
  st.party[0].duelE = st.enemies[0]; runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.ok(st.enemies[0].hp < 1e9); assert.equal(st.enemies[1].hp, 1e9);
});
test("k3 解析＋引擎：鄰近隊友越少再提升攻擊／加重傷害（含主複屬性完全相同）", () => {
  let r = parseSS("將全體隊友轉為無屬性2回合，並賦予減輕全屬性傷害的效果（效果值：30），與自己鄰近的同屬性隊友越少，再賦予提升攻擊力的效果（效果值：250）（上限：2階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1], { type: "atkBuff", value: 0, turns: 2, fewNeighbors: { per: 250, stages: 2 } });
  r = parseSS("將全體隊友轉為無屬性2回合，並賦予減輕全屬性傷害以及傷害提升的效果（效果值：50、300），與自己的主、複屬性完全相同的鄰近隊友越少則再加重傷害（效果值：500）（上限：2階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1].fewNeighbors, { per: 500, stages: 2, exact: true });
  const mk = (a2) => team([{ ss1: { name: "n", cd: 1, fx: [{ type: "atkBuff", value: 0, turns: 2, fewNeighbors: { per: 250, stages: 2, ...(a2 ? { exact: true } : {}) } }] } }, { attr: ["火", "水"] }, { attr: ["火"] }]);
  const v = (st) => st.team.buffs[0].value;
  let st = mk(false); runTurn(st, { ss: [{ pos: 1 }], answer: null }); assert.equal(v(st), 250, "鄰居只有 1 名同屬性：2−1 階段");
  st = mk(true); runTurn(st, { ss: [{ pos: 1 }], answer: null }); assert.equal(v(st), 500, "鄰居主複屬性不同：0 名完全相同");
});
test("k3 解析＋引擎：突破極限‧光的掩護——隊友技能的 HP 代價由施放者代扣固定值", () => {
  const T = "提升隊伍中「純屬性：光」全體隊友提升能力數值上限值的效果3回合（效果值：2倍），攻擊力能力數值在25000以上時賦予掩護的效果（效果值：500，對象：從隊友承受的傷害）（低於500傷害時無變化），並給予右方相鄰的單一隊友技能充填的效果（效果值：3）";
  const r = parseSS(T);
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx.map((f) => f.type), ["limitBreak", "cover", "chargeSide"]);
  assert.deepEqual(r.fx[1], { type: "cover", value: 500, turns: 3, attr: "光", cond: { statUpAtLeast: { atk: 25000, hp: 0 } } });
  // 玩家確認：掩護掛在隊員自己身上，只把「我方來源」的自己受到的 HP 損失壓到每次最多 500，不替別人承受
  const st = team([{ attr: ["光"], ss1: { name: "掩", cd: 1, fx: [r.fx[1]] } }, { attr: ["光"], ss1: { name: "費", cd: 1, fx: [{ type: "teamDamagePct", pct: 20 }] } }]);
  st.party[0].statUp.atk = 25000;
  runTurn(st, { ss: [{ pos: 1 }, { pos: 2 }], answer: null });
  const [a, b] = st.party;
  assert.ok(Math.abs((maxHp(st, a) - a.hp) - 500) < 1e-6, "有掩護的自己只扣 500");
  assert.ok(Math.abs((maxHp(st, b) - b.hp) - maxHp(st, b) * 0.2) < 1e-6, "能力數值不夠＝沒有掩護，照扣 20%");
});
test("k3 解析＋引擎：突破極限（AS 全體化）、分段追加（AS 數量／傳奇型態）、咒印狀態", () => {
  let r = parseSS("提升隊伍中「純屬性：水」全體隊友提升能力數值上限值的效果3回合（效果值：2倍）和HP能力數值在20000以上時賦予AS範圍轉為全體化，並給予左方相鄰的單一隊友技能充填的效果（效果值：3）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.map((f) => f.type), ["limitBreak", "asAll", "chargeSide"]);
  r = parseSS("無視技能反彈，給予敵方全體雷・闇屬性傷害（效果值：100），發動的AS數量越多傷害再提升（上限值：120個9500），並賦予全屬性弱化的效果（效果值：50、持續回合數：3），60個以上效果再提升（效果值：100、持續回合數：6），90個以上再賦予起死回生的效果（效果值：30，持續回合數：1）（並不會因使用特殊技能而重置次數）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx.filter((f) => f.type === "attrWeaken").map((f) => f.value), [50, 100]);
  assert.deepEqual(r.fx.find((f) => f.type === "guts").cond, { counterAtLeast: { k: "asCount", n: 90 } });
  const st = team([{ ss1: { name: "分段", cd: 1, fx: r.fx } }]);
  (st.counters ||= {}).asCount = 70; runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.enemies[0].weaken["雷"], 100, "70 個：第二階弱化"); assert.ok(!st.team.guts, "未滿 90 個沒有起死回生");
  assert.equal(parseAS("提升給予敵方單體的傷害（效果值：100），敵方處於中毒、屬性弱化、咒印狀態時則又再提升特效傷害（效果值：4000）").status, "full");
  const t2 = team([{}]); assert.equal(condOK(t2, t2.party[0], { statUpAtLeast: { hp: 1e9 } }), false, "HP 上限不夠就不給掩護"); assert.equal(condOK(t2, t2.party[0], { statUpAtLeast: { atk: 1e9 } }), false);
});
test("k3 解析＋引擎：強化複屬性封印——有時效的基礎能力數值、答題傷害／SS 效果值、封印答題複屬性攻擊", () => {
  const T = "提升全體隊友攻擊力與HP的基礎能力數值2回合（效果值：5000、3000），並提升攻擊特殊技能與以任務中的解答攻擊時給予的傷害效果值（效果值：1000、1500），再封印任務中的答題複屬性攻擊（提升基礎能力數值的效果不受詛咒影響，亦不重複）";
  const r = parseSS(T);
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "statUp", atk: 5000, hp: 3000, timed: 2 }, { type: "atkBuff", value: 1500, turns: 2 }, { type: "ssAmpAll", value: 1000, turns: 2 }, { type: "subSeal" }]);
  const st = team([{ attr: ["火", "水"], ss1: { name: "封", cd: 1, fx: r.fx } }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  const u = st.party[0]; assert.equal(u.statUp.atk, 5000); assert.equal(u.subSeal, true);
  assert.equal(st.team.ssAmp.length, 1);
  const hp = st.enemies[0].hp; runTurn(st, { ss: [], answer: { color: "水" } });
  assert.equal(st.enemies[0].hp, hp, "封印複屬性：水色題不再出手");
  assert.equal(u.statUp.atk, 0, "2 回合到期扣回");
  const r2 = parseSS("隊伍中「主屬性：水、複屬性：雷」的精靈越多，越提升水屬性全體隊友基礎能力數值8回合（攻擊力＆HP：1500）（上限：5階段），並賦予提升答題攻擊傷害的效果（效果值：200）（上限：5階段），再封印答題複屬性攻擊（提升基礎能力數值的效果不受敵方技能「詛咒」影響，亦不重複）");
  assert.equal(r2.status, "full"); assert.equal(r2.fx[0].scale, "perCount"); assert.equal(r2.fx[1].perCount[0].eff, 200);
});
test("k5 玩家確認：掩護掛在隊員身上，我方來源的扣血（每回合扣血狀態）最多扣掩護值", () => {
  const st = team([{ attr: ["光"], ss1: { name: "扣血", cd: 1, fx: [{ type: "hpDrain", pct: 30 }] } }, { attr: ["光"] }]);
  st.team.covers = [{ unit: st.party[1], value: 100, turns: 3 }];
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  const [a, b] = st.party;
  assert.ok(Math.abs((maxHp(st, a) - a.hp) - maxHp(st, a) * 0.3) < 1e-6, "沒掩護的照扣 30%");
  assert.ok(Math.abs((maxHp(st, b) - b.hp) - 100) < 1e-6, "有掩護的只扣 100");
});
test("k5 玩家確認：突破極限‧光只對「純屬性：光」生效（複屬性光卡不吃上限倍率）", () => {
  const lb = parseSS("提升隊伍中「純屬性：光」全體隊友提升能力數值上限值的效果3回合（效果值：2倍）和HP能力數值在20000以上時賦予AS範圍轉為全體化");
  const st = team([{ attr: ["光"], ss1: { name: "限", cd: 1, fx: [lb.fx[0], { type: "statUp", value: 9000, cap: 3000 }] } }, { attr: ["光", "水"] }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.party[0].statUp.atk, 6000, "純光：上限 3000×2");
  assert.equal(st.party[1].statUp.atk, 3000, "光／水複屬性：沒有倍率");
});
test("k5 解析＋引擎：突破極限（自己／自己加相鄰純屬性隊友）", () => {
  let r = parseSS("在7回合之內，自己提升能力數值上限值的效果提升（效果值：2倍）和攻擊力能力數值在20000以上時賦予AS範圍轉為全體化，並給予自己技能充填的效果（效果值：3）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.map((f) => f.type).sort(), ["asAll", "chargeSelf", "limitBreak"]);
  assert.deepEqual(r.fx.find((f) => f.type === "limitBreak"),{ type: "limitBreak", turns: 7, mult: 2, self: true });
  const r2 = parseSS("提升自身以及隊伍中「純屬性：光」的相鄰隊友提升能力數值上限值的效果5回合（效果值：2倍）和提升傷害的效果（效果值：500），剩餘HP在50％以上時又再提升（效果值：1000）；攻擊力能力數值在20000且HP能力數值在15000以上時賦予AS範圍轉為全體化的效果，並給予左方相鄰的2名隊友技能充填的效果（效果值：5）");
  assert.equal(r2.status, "full"); assert.deepEqual(r2.fx[0], { type: "limitBreak", turns: 5, mult: 2, adj: true, attr: "光" });
  const st = team([{ attr: ["光"] }, { attr: ["光"], ss1: { name: "限", cd: 1, fx: [r2.fx[0], { type: "statUp", value: 9000, cap: 3000 }] } }, { attr: ["光"] }, { attr: ["光", "水"] }, { attr: ["光"] }]);
  runTurn(st, { ss: [{ pos: 2 }], answer: null });
  assert.deepEqual(st.party.map((u) => u.statUp.atk), [6000, 6000, 6000, 3000, 3000], "自己＋左右相鄰的純光卡 6000；不相鄰的 3000");
});
test("k5 解析＋引擎：生成問題屬性連結（只記錄）、每題提升傷害＋異常狀態時更高", () => {
  let r = parseSS("連結4個同屬性問題5回合（※部分任務中無效）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "panelLink", count: 4, turns: 5 }]);
  r = parseSS("連結4個同屬性問題5回合，每1題回答正確時，提升造成的傷害（效果值：9）若處於詛咒或異常狀態，可造成的傷害更高（效果值：19）");
  assert.equal(r.status, "full"); assert.equal(r.fx[0].alt.atk, 19);
  const st = team([{ ss1: { name: "連", cd: 1, fx: r.fx } }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } });
  const a0 = st.team.panelAtk; assert.equal(a0, 9, "沒有異常：9");
  st.party[0].curse = 3; runTurn(st, { ss: [], answer: { color: "火" } });
  assert.equal(st.team.panelAtk, 19, "詛咒中：19");
});
test("k5 解析＋引擎：「【N次以上】…」分段列表（一階一段、高一階換成更強的）", () => {
  const T = "無視技能反彈給予敵方全體雷屬性傷害（效果值：100），依照傳奇型態發動次數，傷害又再提升（上限值：30次9000），若達到一定次數以上再賦予全體隊友起死回生的效果（並不會因使用特殊技能而重置次數）//【0次以上】起死回生（效果值：20，持續回合數：1）//【10次以上】起死回生（效果值：40，持續回合數：3）//【20次以上】起死回生（效果值：80，持續回合數：5）";
  const r = parseSS(T); assert.equal(r.status, "full");
  const g = r.fx.filter((f) => f.type === "guts"); assert.deepEqual(g.map((f) => f.pct), [20, 40, 80]);
  assert.deepEqual(g[1].cond, { counterAtLeast: { k: "lCount", n: 10 }, counterBelow: { k: "lCount", n: 20 } });
  const st = team([{ ss1: { name: "階", cd: 1, fx: g } }]); (st.counters ||= {}).lCount = 12;
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.team.guts.pct, 40, "12 次：第二階");
  const r2 = parseSS("無視技能反彈給予敵方全體雷屬性傷害（效果值：100），依照傳奇型態發動次數，傷害又再提升（上限值：30次9000），一定次數時再賦予全體隊友持續回復以及傷害提升的效果（並不會因使用特殊技能而重置次數）//【0次以上】持續回復（效果值：10，持續回合數：3）、傷害提升（效果值：350，持續回合數：3）//【10次以上】持續回復（效果值：20，持續回合數：5）、傷害提升（效果值：650，持續回合數：5）");
  assert.equal(r2.status, "full"); assert.deepEqual(r2.fx.filter((f) => f.type === "atkBuff").map((f) => f.value), [350, 650]);
});
test("k5 解析＋引擎：HP 滿時消耗全體 MAXHP 並把加重上限提升至 M、詛咒時 AS 倍率上限改 4 倍", () => {
  const r = parseSS("無視技能反彈給予敵方全體水屬性傷害，單水屬性的精靈越多則再加重傷害（上限值：3500）；HP100%時消耗全體隊友MAXHP的50%，將上限值提升至7000");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.map((f) => f.type), ["damage", "teamDamagePct"], "代價排在傷害之後");
  const run = (hurt) => { const st = team([{ attr: ["水"], ss1: { name: "必中", cd: 1, fx: r.fx } }]); if (hurt) st.party[0].hp -= 1; runTurn(st, { ss: [{ pos: 1 }], answer: null }); return [dealt(st), st.party[0].hp]; };
  const [full, hpAfter] = run(false), [part] = run(true);
  assert.ok(full > part, "HP 滿：上限 7000，加重比較多"); assert.ok(hpAfter < 6000, "付了 50% MAXHP");
  const a = parseSS("隊伍中「主屬性：水、複屬性：火」精靈的AS攻擊倍率提升3回合，同屬性的精靈越多則又再提升（上限值：3倍），若處於詛咒狀態則提升為4倍");
  assert.equal(a.status, "full"); assert.deepEqual(a.fx[0].alt, { cond: { cursed: true }, max: 4 });
});
test("k5 解析＋引擎：突破極限賦予 AS 狀態特效（敵人處於指定狀態時答題攻擊特效傷害 +N）", () => {
  const r = parseSS("提升隊伍中「純屬性：闇」全體隊友提升能力數值上限值的效果3回合（效果值：1.5倍）和攻擊力能力數值在20000以上且HP能力數值在15000以上時賦予AS狀態特效的效果（效果值：2400，對象：中毒、屬性弱化、咒印）（在敵方行動後造成的傷害則不列為對象）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[1], { type: "asStateSp", value: 2400, states: ["中毒", "屬性弱化", "咒印"], turns: 3, attr: "闇", cond: { statUpAtLeast: { atk: 20000, hp: 15000 } } });
  const run = (poison) => {
    const st = team([{ attr: ["闇"], ...asOnly, ss1: { name: "特", cd: 1, fx: [r.fx[1]] } }]);
    st.party[0].statUp = { atk: 20000, hp: 15000 }; if (poison) st.enemies[0].poison = 1;
    runTurn(st, { ss: [{ pos: 1 }], answer: { color: "闇" } }); return dealt(st);
  };
  assert.ok(run(true) > run(false), "敵人中毒：AS 特效傷害較高");
});
test("k6 玩家確認：單一隊友的連鎖強擊只掛在選到的一位（指定 1PSS→3，沒指定＝自己優先、否則最左）", async () => {
  const T1 = "單一隊友中雷屬性的精靈於任務中解答給予傷害時，賦予增加連鎖數的效果1回合（效果值：3），此技能效果在1回合內達成增加連鎖數20以上時，持續回合數增加1";
  let r = parseSS(T1.replace("1回合（效果值：3）", "1回合（效果值：2）").replace("於任務中解答給予傷害時，賦予增加連鎖數的效果", "於「任務中解答給予傷害時，賦予增加連鎖數的效果」"));
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "chainOnHit", who: { main: "雷", sub: "any" }, turns: 1, value: 2, extendAt: 20, extendBy: 1, one: true }]);
  r = parseSS("單一隊友於任務中解答給予傷害時，賦予增加連鎖數的效果2回合（效果值：4），此技能效果在1回合內達成增加連鎖數20以上時，持續回合數增加1");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "chainOnHit", turns: 2, value: 4, extendAt: 20, extendBy: 1, one: true }]);
  const mk = () => team([{ attr: ["火"], ss1: { name: "強擊", cd: 1, fx: parseSS(T1).fx.map((f) => ({ ...f, turns: 3 })) } }, { attr: ["雷"] }, { attr: ["雷"] }]);
  const picked = (to) => { const st = mk(); runTurn(st, { ss: [{ pos: 1, ...(to ? { to } : {}) }], answer: null }); return st.team.chainHits?.[0]?.one?.slot; };
  assert.equal(picked(), 1, "沒指定：施放者不是雷 → 最左的雷（2P）"); assert.equal(picked(3), 2, "指定 3P"); assert.equal(picked(1), 1, "指定的不符合條件 → 預設");
  const { parseTurn, formatTurn } = await import("../notation.js");
  const t = parseTurn("1PSS→3→答水題"); assert.deepEqual(t.ss, [{ pos: 1, to: 3 }]); assert.equal(t.answer.color, "水"); assert.equal(formatTurn(t), "1PSS→3→答水題");
});
test("k6 爆裂連鎖：最後一擊／單次大傷害增加連鎖數（誰吃到依寫法），本技能發動時的附加段", () => {
  const T = "在3回合之內，賦予自己與鄰近隊友「在任務中解答給予敵方最後一擊的次數（每達一次+10），或一次給予10萬以上傷害的次數（每達一次+5）」增加連鎖數的效果，本技能發動時，再依照隊伍中「主屬性：闇、複屬性：水」的精靈數提升增加連鎖數的數值（效果值：2、2）（上限：5階段）";
  const r = parseSS(T, { type: "爆裂連鎖(自身＆鄰近)" });
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "chainOnHit", turns: 3, kill: 10, big: { min: 1e5, v: 5 }, riderPer: { who: { main: "闇", sub: "水" }, kill: 2, big: 2, max: 5 }, scope: "selfNeighbors" }]);
  assert.equal(parseSS("在3回合之內，賦予隊伍中「主屬性：雷、複屬性：水」的單一隊友「在任務中解答給予敵方最後一擊的次數（每達一次+20），或一次給予15萬以上傷害的次數（每達一次+10）」增加連鎖數的效果，本技能發動時，處於HP50%以上會再提升增加連鎖數的數值（效果值：5、5）").fx[0].riderHp.kill, 5);
  const run = (fx, hp) => { const as1 = { fx: parseAS("提升給予敵方單體的傷害（效果值：100）").fx }, st = team([{ attr: ["火"], as1, ss1: { name: "爆", cd: 1, fx } }, { attr: ["火"], as1 }, { attr: ["火"], as1 }], [{ pos: "中", attr: "雷", hp, cycle: [] }]); st.party[1].charge = st.party[2].charge = 0; runTurn(st, { ss: fx.length ? [{ pos: 1 }] : [], answer: { color: "火" } }); return [st.chain, st]; };
  const base = run([], 1)[0], [kill, st] = run(r.fx, 1);
  assert.equal(kill - base, 10, "AS 打倒敵人＝最後一擊 1 次 → +10（第 1 位自己吃到）"); assert.equal(st.team.chainHits[0].units.length, 2, "自己與鄰近 2 位");
  assert.equal(run(r.fx, 1e12)[0] - base, 0, "沒打倒也沒打出 10 萬以上 → 0");
  const c = parseSS("單一隊友於任務中解答給予傷害時，賦予增加連鎖數的效果2回合（效果值：4），此技能效果在1回合內達成增加連鎖數20以上時，持續回合數增加1，並賦予鄰近隊友技能充填效果（效果值：2）");
  assert.equal(c.status, "full"); assert.deepEqual(c.fx[1], { type: "chargeNeighbors", value: 2 });
  const b = parseSS("提升雷屬性單一隊友的攻擊力50回合（效果值：10），於任務中解答給予傷害時又再提升（效果值：15；上限值：3000）");
  assert.equal(b.status, "full"); assert.deepEqual(b.fx, [{ type: "atkBuff", value: 10, turns: 50, filter: { attrs: ["雷"] }, to: "one", perHit: { value: 15, cap: 3000 } }]);
  const sb = team([{ attr: ["火"], ss1: { name: "強", cd: 1, fx: b.fx } }, { attr: ["雷"] }, { attr: ["雷"] }]); runTurn(sb, { ss: [{ pos: 1, to: 3 }], answer: null });
  assert.deepEqual(sb.team.buffs[0].units, [sb.party[2]], "只有指定的 3P 吃到");
});
test("k6 解析：純屬性越多再加重（炸裂大魔術主目標／鄰近各自）、固定 AS 倍率、顏色總數量加重＋條件阻隔", () => {
  let r = parseSS("無視技能反彈給予敵方單體雷屬性傷害（效果值：5000），並給予鄰近敵人雷屬性傷害（效果值：3300），隊伍中純屬性的精靈越多則再加重傷害（效果值：460、260）（上限：5階段）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.map((f) => f.perCount), [[{ who: { anyPure: true }, eff: 460 }], [{ who: { anyPure: true }, eff: 260 }]]);
  r = parseSS("增加連鎖數的效果（效果值：15），再將問題類型化為水、光屬性，並賦予提升答題攻擊倍率的效果（效果值：1.3倍）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[2], { type: "asMult", who: null, max: 1.3, fixed: true, once: true, turns: 1 });
  const st = team([{ attr: ["火"], ss1: { name: "倍", cd: 1, fx: [{ ...r.fx[2], turns: 3 }] } }]); runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.team.asMults[0].mult, 1.3);
  r = parseSS("無視技能反彈給予敵方全體水、光屬性傷害（效果值：100），並依照回答的問題類型的顏色總數量加重傷害（上限值：30種顏色3600），並賦予全體隊友阻隔傷害的效果（效果值：900，10種顏色以上：1800）（持續回合數：2）（並不會因使用特殊技能而重置次數）");
  assert.equal(r.status, "full"); assert.equal(r.fx[0].byCounter[0].counter, "colorsTotal");
  const blk = (n10) => { const s = team([{ attr: ["火"], ss1: { name: "壁", cd: 1, fx: r.fx.slice(1) } }]); s.counters = { ...s.counters, colorsTotal: n10 }; runTurn(s, { ss: [{ pos: 1 }], answer: null }); return s.team.allyBlock; };
  assert.equal(blk(3), 900); assert.equal(blk(12), 1800, "10 種顏色以上 → 1800");
});
test("k6 解析＋引擎：AS 次數大魔術的分段（異常狀態失效、弱化升級、虛無之瞳、回復分段）", () => {
  let r = parseSS("無視技能反彈給予敵方全體火、雷屬性傷害（效果值：100），發動的AS數量越多，傷害又再提升（上限值：120個3600），20個以上再賦予異常狀態失效的效果（持續回合數：2、40個以上：5）（並不會因使用特殊技能而重置次數）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.filter((f) => f.type === "abnImmune"), [{ type: "abnImmune", turns: 2, cond: { counterAtLeast: { k: "asCount", n: 20 }, counterBelow: { k: "asCount", n: 40 } } }, { type: "abnImmune", turns: 5, cond: { counterAtLeast: { k: "asCount", n: 40 } } }]);
  const st = team([{ attr: ["火"], ss1: { name: "免", cd: 1, fx: [{ type: "abnImmune", turns: 2 }] } }], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "curse", statDown: 5000 }]] }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: null }); assert.equal(st.party[0].statUp.atk, 0, "詛咒被擋下"); assert.equal(st.team.abnImmune, 1);
  r = parseSS("無視技能反彈，給予敵方全體水屬性傷害（效果值：100），發動的AS數量越多，傷害又再提升（上限值：120個9500），並賦予全屬性弱化的效果（效果值：15、持續回合數：3），60個以上弱化效果值提升為75，持續回合數提升為5，120個以上再賦予虛無之瞳的效果（回合數：5）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.filter((f) => f.type === "attrWeaken").map((f) => [f.value, f.turns]), [[15, 3], [75, 5]]); assert.deepEqual(r.fx.find((f) => f.type === "timedKill"), { type: "timedKill", after: 5, all: true, cond: { counterAtLeast: { k: "asCount", n: 120 } } });
  r = parseSS("無視技能反彈給予敵方全體火、雷屬性傷害（效果值：100），發動的AS數量越多，回復全體隊友的HP又再提升（效果值：50、60個以上：100），並加重傷害（上限值：120個3600）（並不會因使用特殊技能而重置次數）");
  const sw = team([{ attr: ["火"], ss1: { name: "x", cd: 1, fx: [] } }], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "seal", what: "all", turns: 2 }, { type: "deathClock", turns: 3 }]] }]);
  sw.party[0].immune.add("ssSeal"); sw.party[0].immune.add("asSeal"); sw.party[0].immune.add("deathTimer"); sw.party[0].card = { ...sw.party[0].card, ss1: { name: "x", cd: 1, fx: [] } };
  runTurn(sw, { ss: [], answer: null }); assert.ok(!sw.party[0].sealed && !sw.party[0].doom, "封印與死亡秒針被指定敵方技能失效擋下");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.filter((f) => f.type === "heal").map((f) => f.pct), [50, 100]); assert.equal(r.fx.find((f) => f.type === "damage").byCounter[0].cap, 120);
});
test("k7-0 引擎：轉換問題後的固定答題攻擊倍率只套用那一題（用掉就沒）", () => {
  const mk = (once) => team([{ ...asOnly, ss1: { name: "倍", cd: 1, fx: [{ type: "asMult", who: null, max: 2, fixed: true, turns: 5, ...(once ? { once: true } : {}) }] } }]);
  const a = mk(true), b = mk(false);
  runTurn(a, { ss: [{ pos: 1 }], answer: { color: "火" } }); runTurn(b, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.equal(dealt(a), dealt(b)); assert.equal((a.team.asMults || []).length, 0, "once 用掉就移除"); assert.equal(b.team.asMults.length, 1);
});
test("k7-1 爆裂連鎖：20／40 連鎖附加段（放 SS 當下判斷、兩段疊加），主屬性水‧火＝水或火", () => {
  const r = parseSS("在3回合之內，賦予隊伍中「主屬性：水‧火、複屬性：闇」的全體隊友「在任務中解答給予敵方最後一擊的次數（每達一次+6），或一次給予20萬以上傷害的次數（每達一次+3）」增加連鎖數的效果，本技能發動時，20連鎖以上再提升增加連鎖數的數值（效果值：5、5），40連鎖時又再提升增加連鎖數的數值（效果值：5、5）");
  assert.equal(r.status, "full", r.rest);
  assert.deepEqual(r.fx[0].who, { or: [{ main: "水", sub: "闇" }, { main: "火", sub: "闇" }] });
  assert.deepEqual(r.fx[0].riders, [{ cond: { chainAtLeast: 20 }, kill: 5, big: 5 }, { cond: { chainAtLeast: 40 }, kill: 5, big: 5 }]);
  const got = (chain) => { const st = team([{ ss1: { name: "爆", cd: 1, fx: r.fx } }]); st.chain = chain; runTurn(st, { ss: [{ pos: 1 }], answer: null }); const b = st.team.chainHits[0]; return [b.kill, b.big.v]; };
  assert.deepEqual(got(10), [6, 3]); assert.deepEqual(got(25), [11, 8]); assert.deepEqual(got(45), [16, 13]);
});
test("k7-2 若攻擊力能力數值在N以上：用最終攻擊力（放 SS 當下）", () => {
  const r = parseSS("在7回合之內，賦予自己「依照在答題攻擊給予敵方最後一擊的次數（每達一次+10），或一次給予15萬以上傷害的次數（每達一次+5）增加連鎖數」的效果，並回復全體隊友的HP（效果值：25），本技能發動時，若攻擊力能力數值在30000以上，會再提升增加連鎖數的數值（效果值：5、5）", { type: "爆裂連鎖(自身)" });
  assert.equal(r.status, "full", r.rest);
  assert.deepEqual(r.fx[0].riders, [{ cond: { atkAtLeast: 30000 }, kill: 5, big: 5 }]);
  const got = (atk) => { const st = team([{ base: { hp: 10000, atk }, ss1: { name: "爆", cd: 1, fx: r.fx } }]); runTurn(st, { ss: [{ pos: 1 }], answer: null }); const b = st.team.chainHits[0]; return [b.kill, b.big.v]; };
  assert.deepEqual(got(10000), [10, 5]); assert.deepEqual(got(31000), [15, 10]);
});
snapTest("k7-3 AS次數大魔術的分段 AS倍率強化（純屬性光越多上限越高、若HP>30000＝施放者 HP 上限）", () => {
  const w = W("ss2"), r = parseSS(w["這裡可以下水喔～"].info, { type: w["這裡可以下水喔～"].type });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx.find((f) => f.type === "noDef"), { type: "noDef", who: { pure: "光" }, turns: 2, what: ["防禦", "屬性吸收", "屬性免疫", "多層防護", "防護牆"], plus: 1000, cond: { counterAtLeast: { k: "asCount", n: 60 } } }, "K8-4：60 次以上額外無防禦");
  const am = r.fx.filter((f) => f.type === "asMult");
  assert.deepEqual(am.map((f) => [f.max, f.turns, f.alt.max, f.alt.turns]), [[1.5, 2, 1.75, 3], [2, 2, 2.5, 3]]);
  assert.equal(r.fx.filter((f) => f.type === "chargeSide").length, 2, "相鄰＝左右各一");
  assert.equal(r.fx.find((f) => f.type === "damage").byCounter[0].noReset, true);
  const run = (asCount, hp) => {
    const st = team([{ attr: ["光"], base: { hp, atk: 10000 }, ss1: { name: "x", cd: 1, fx: r.fx.filter((f) => f.type !== "damage") } }, { attr: ["光"], ss1: { name: "y", cd: 5, fx: [] } }]);
    st.counters = { ...st.counters, asCount }; st.party[1].charge = 0; runTurn(st, { ss: [{ pos: 1 }], answer: null });
    return [st.team.asMults?.[0]?.mult, st.team.asMults?.[0]?.turns, st.party[1].charge];
  };
  const ratio = (cnt) => 1 + 0.5 * 0.15; // 2 隻純屬性光＝15%（UNIFY_SCALE）：1.5 倍上限 → 1+0.5×0.15
  assert.deepEqual(run(0, 10000), [ratio(), 1, 1]); // （turns 已在回合結束扣 1）0～29：低 HP 上限 1.5 倍／2 回合，鄰居充能 +1
  assert.ok(Math.abs(run(0, 40000)[0] - (1 + 0.75 * 0.15)) < 1e-9); assert.equal(run(0, 40000)[1], 2, "HP 上限 40000 > 30000 → 1.75 倍／3 回合");
  assert.ok(Math.abs(run(35, 40000)[0] - (1 + 1.5 * 0.15)) < 1e-9); assert.equal(run(35, 10000)[2], 0, "30 次以上沒有充能");
});
test("k7-4 雙重施放：攻擊 SS 連續發動 2 次（第 2 次效果值×0.5、重新選目標、附帶效果全部再觸發）", () => {
  let r = parseSS("若隊伍中持有5種屬性，賦予雷屬性全體隊友攻擊特殊技能連續發動2次的效果4回合（※第2次的效果值為原本的技能效果值0.5倍）", { type: "雙重施放" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx, [{ type: "ssTwice", turns: 4, mult: 0.5, filter: { attrs: ["雷"] }, cond: { attrsAtLeast: 5 } }]);
  r = parseSS("在反轉領域【能力數值】或法則反轉【能力數值】下，賦予水屬性全體隊友攻擊特殊技能連續發動2次的效果4回合（※第2次的效果值為原本的技能效果值0.5倍，本技能發動時，剩餘HP在20%以下時1倍）", { type: "雙重施放" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx[0].alt, { cond: { hpBelow: 20 }, mult: 1 }); assert.deepEqual(r.fx[0].cond, { lawStat: true });
  r = parseSS("若隊伍中持有5種屬性，賦予全體隊友攻擊特殊技能連續發動2次的效果5回合（※第2次的效果值為原本的技能效果值0.8倍）", { type: "雙重施放" });
  assert.equal(r.status, "full"); assert.equal(r.fx[0].mult, 0.8); assert.equal(r.fx[0].filter, undefined);
  const hit = { name: "斬", cd: 1, fx: [{ type: "damage", target: "single", attrs: ["self"], pct: 100, hits: 1, ignoreReflect: true }, { type: "selfDamagePct", pct: 10 }, { type: "chargeTeam", value: 2 }] };
  const mk = (twice) => { const st = team([{ attr: ["雷"], ss1: hit }, { attr: ["火"], ss1: { name: "雙", cd: 1, fx: [{ type: "ssTwice", turns: 4, mult: 0.5, filter: { attrs: ["雷"] } }] } }], [{ pos: "中", attr: "光", hp: 1e9 }]); st.party.forEach((u) => (u.charge = 9)); runTurn(st, { ss: twice ? [{ pos: 2 }, { pos: 1 }] : [{ pos: 1 }], answer: null }); return st; };
  const a = mk(false), b = mk(true);
  assert.ok(Math.abs(dealt(b) / dealt(a) - 1.5) < 1e-9, "第 2 次 ×0.5");
  const M = maxHp(a, a.party[0]); assert.ok(Math.abs((M - b.party[0].hp) / (M - a.party[0].hp) - 1.5) < 1e-6, "自傷也再觸發一次（×0.5）");
  // 重新選目標：第 1 次打死前面那隻，第 2 次換下一隻
  const st = team([{ attr: ["雷"], ss1: hit }, { attr: ["火"], ss1: { name: "雙", cd: 1, fx: [{ type: "ssTwice", turns: 4, mult: 1 }] } }], [{ pos: "中", attr: "光", hp: 1 }, { pos: "左下", attr: "光", hp: 1e9 }]);
  st.party.forEach((u) => (u.charge = 9)); runTurn(st, { ss: [{ pos: 2 }, { pos: 1 }], answer: null });
  assert.ok(st.enemies[0].dead && st.enemies[1].hp < 1e9, "第 2 次打到另一隻");
});
test("k7-5 隨機效果：解析各種寫法（沒中獎／命中／括號／N回合）", () => {
  let r = parseSS("將所有問題類型化為火、水、雷屬性，並隨機賦予回復HP、提升攻擊、增加連鎖數及技能充填其中之一的效果3回合（效果值：80、800、40、8），並有15%機率沒中獎（效果值：15、150、2、1）");
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx[0].rand.map((o) => [o.name, o.v, o.miss]), [["回復", 80, 15], ["攻擊", 800, 150], ["連鎖", 40, 2], ["充填", 8, 1]]); assert.equal(r.fx[0].turns, 3);
  r = parseSS("將所有問題類型化為火、水、雷屬性，並隨機賦予減輕全屬性傷害、提升攻擊力、增加連鎖及技能充填其中之一的效果3回合（效果值：25、150、2、1），有15%機率命中（效果值：75、800、40、8）");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].rand[1], { name: "攻擊", key: "atk", v: 150, jack: 800 });
  r = parseSS("將問題類型化為水、雷屬性，並隨機賦予減輕傷害、技能充填、連鎖及提升攻擊力其中之一的效果[20%,+1,+2,+30%]");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx.find((f) => f.rand).rand.map((o) => o.v), [20, 1, 2, 30]);
  r = parseSS("在3回合內，將所有問題類型化為火、水、雷屬性，並隨機賦予回復、減輕全屬性傷害、增加連鎖數、技能充填的效果（效果值：20、15、2、1），並有15%機率中獎（效果值：60、45、25、5），無屬性變化狀態時中獎機率提升30%");
  assert.equal(r.status, "full", r.rest); assert.equal(r.fx.find((f) => f.type === "panelSet").turns, 3); assert.equal(r.fx.find((f) => f.rand).turns, 3);
});
test("k7-5 隨機效果：手順指定（1PSS(連鎖)、(中獎連鎖)、(連鎖5)）；沒指定取第一個、範圍取下限並警告", async () => {
  const { parseHands, formatTurn } = await import("../notation.js");
  const a = parseHands("1.1PSS(連鎖)→答題\n2.1PSS2(中獎攻擊)\n3.1PSS(沒中獎連鎖)、2PSS(連鎖5)→3\n4.1PSS(減傷10)")[0].turns;
  assert.deepEqual(a[0].ss, [{ pos: 1, rnd: { name: "連鎖" } }]); assert.deepEqual(a[1].ss, [{ pos: 1, which: 2, rnd: { name: "攻擊", jack: true } }]);
  assert.deepEqual(a[2].ss, [{ pos: 1, rnd: { name: "連鎖", miss: true } }, { pos: 2, rnd: { name: "連鎖", value: 5 }, to: 3 }]); assert.equal(a[3].ss[0].rnd.value, 10);
  assert.equal(formatTurn(a[1]), "1PSS2(中獎攻擊)"); assert.equal(formatTurn(a[2]), "1PSS(沒中獎連鎖)、2PSS(連鎖5)→3");
  const fx = parseSS("將問題類型化為雷屬性，並隨機賦予問題類型減輕傷害、技能充填、連鎖及提升攻擊力其中之一的效果（效果值：25～35、1～2、2～5、50～150），並有極低機率中獎（效果值：65、5、10、300）").fx;
  // K8-7：施放那一回合的抽籤＝1PSS(…)（之後每回合各抽一次，見 k8-7 測試）；這裡答一題看這回合抽到什麼
  const eff = (st) => st.log.filter((l) => /盤面效果/.test(l.msg)).map((l) => l.msg.replace(/^.*盤面效果：/, "")).join("｜");
  const run = (rnd) => { const st = team([{ ss1: { name: "隨機", cd: 1, fx } }]); runTurn(st, { ss: [{ pos: 1, ...(rnd ? { rnd } : {}) }], answer: { color: "雷" } }); return st; };
  assert.equal(eff(run({ name: "連鎖" })), "連鎖 +2"); assert.equal(eff(run({ name: "攻擊", jack: true })), "攻擊 +300");
  assert.equal(eff(run({ name: "充填", value: 4 })), "全員充能 +4");
  const d = run(null); assert.equal(eff(d), "減傷 25%"); assert.ok(d.warnings.some((w) => /隨機效果這回合未指定/.test(w)), "沒指定要警告");
  assert.ok(!run({ name: "連鎖" }).warnings.some((w) => /隨機效果/.test(w)));
});
snapTest("k7-5 隨機效果：固定＋隨機且狀態改組（殺心狂亂／做為船長的資質）、不原諒任何一個人", () => {
  const ssd = W("ss"), g = (k) => parseSS(ssd[k].info, { type: ssd[k].type });
  const r = g("殺心狂亂");
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx.filter((f) => f.rand).map((f) => [f.base, f.rand.length, f.cond]), [[{ chain: 5 }, 3, { noSubSeal: true }], [{ chain: 5, atk: 800, asMult: 1.5 }, 2, { subSeal: true }]]);
  const run = (fx, setup) => { const st = team([{ ss1: { name: "x", cd: 1, fx } }]); setup?.(st); runTurn(st, { ss: [{ pos: 1, rnd: { name: "減傷" } }], answer: { color: "雷" } }); return st.log.filter((l) => /盤面效果/.test(l.msg)).map((l) => l.msg.replace(/^.*盤面效果：/, "")).join("｜"); };
  assert.equal(run(r.fx), "減傷 20%、連鎖 +5"); assert.equal(run(r.fx, (st) => { st.party[0].subSeal = true; }), "減傷 20%、連鎖 +5、攻擊 +800、AS 倍率 ×1.5");
  const c = g("做為船長的資質");
  assert.equal(c.status, "full", c.rest); assert.equal(run(c.fx), "減傷 10%、全員充能 +2、攻擊 +800、AS 倍率 ×1.5");
  assert.equal(run(c.fx, (st) => { st.party[0].statUp.atk = 100; }), "減傷 15%、全員充能 +3、攻擊 +1200、AS 倍率 ×2");
  const w = W("ss2")["不原諒任何一個人！"], p = parseSS(w.info, { type: w.type });
  assert.equal(p.status, "full"); assert.deepEqual(p.fx[0].rand.map((o) => [o.name, o.key, o.v]), [["充填", "charge", 1], ["回復", "heal", 10]]);
  const q = W("ss")["傳遞給大家，思念的氣球！"]; assert.equal(parseSS(q.info, { type: q.type }).status, "full");
});
snapTest("k7-6 起死回生（單體）：1PSS→3 指定、只有那位有、觸發一次就沒；沒指定＝施放者自己並警告", () => {
  const r = parseSS(W("ss")["原初紅翼"].info, { type: "起死回生(單體)" });
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "guts", pct: 50, turns: 4, one: true }]);
  assert.equal(parseSS("4回合內即使遭受致命傷害，也可以50%HP狀態復活（僅限一次）").fx[0].one, undefined, "不是單體的不受影響");
  const kill = [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 99999999 }]] }];
  const mk = () => team([{ ss1: { name: "紅翼", cd: 1, fx: r.fx } }, {}, {}], kill);
  const to3 = mk(); runTurn(to3, { ss: [{ pos: 1, to: 3 }], answer: null });
  assert.deepEqual(to3.party.map((u) => u.dead), [true, true, false], "只有 3P 起死回生");
  assert.ok(to3.party[2].hp > 0 && to3.team.guts === null, "觸發一次就沒");
  const dflt = mk(); runTurn(dflt, { ss: [{ pos: 1 }], answer: null });
  assert.deepEqual(dflt.party.map((u) => u.dead), [false, true, true], "沒指定＝施放者自己"); assert.ok(dflt.warnings.some((w) => /沒指定對象/.test(w)));
});
test("k7-7 佩刀結晶：隊友技能拆結晶（結晶彈、結晶解放強化）→ 弱化發動技能的那位隊友；解析結晶解放強化", () => {
  const r = parseSS("使全體隊友裝備中的潛在結晶在該場戰鬥中全部無效化，潛在結晶無效化期間，依照無效化的數量賦予隊伍中「主屬性：火、複屬性：闇」或是「主屬性：闇、複屬性：火」全體隊友基礎能力數值提升的效果（攻擊力＆HP：600×無效化數量）", { type: "結晶解放強化" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx, [{ type: "crystalNullify", max: 99, who: { or: [{ main: "火", sub: "闇" }, { main: "闇", sub: "火" }] }, per: 600 }]);
  assert.equal(parseSS("使全體隊友裝備中的潛在結晶在該場戰鬥中無效化（單一精靈單次最多無效化兩個），潛在結晶無效化期間，依照本次無效化的數量賦予隊伍中「主屬性：水、複屬性：闇」或是「主屬性：闇、複屬性：水」全體隊友基礎能力數值提升的效果（攻擊力＆HP：1000×無效化數量）").fx[0].max, 2);
  const sword = [{ type: "dmgTakenMult", value: 1.15 }, { type: "swordWeak", enemy: 100 }];
  const mk = (cards) => { const d = { cards: {}, crystals: { 佩刀: { fx: sword }, 普通: { fx: [] } } };
    cards.forEach((c, i) => { d.cards[i + 1] = { id: i + 1, name: "卡" + (i + 1), short: "卡" + (i + 1), attr: ["火", "闇"], race: "戰士", base: { hp: 10000, atk: 10000 }, potentials: [], ...c.card }; });
    const st = buildParty({ team: cards.map((c, i) => ({ card: i + 1, pots: 0, mana: 0, crystals: c.crystals || [] })) }, d); startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "雷", hp: 1e9 }] }, 1); st.party.forEach((u) => { u.charge = 9; }); return st; };
  const nul = { ss1: { name: "解放", cd: 1, fx: r.fx } };
  const st = mk([{ card: nul }, { card: {}, crystals: ["佩刀"] }, { card: {}, crystals: ["普通"] }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.party[0].takenMult, 2.0, "發動拆結晶技能的 1P 被弱化 100（受傷 ×2）"); assert.equal(st.party[1].takenMult, 1.15, "佩刀持有者自己的 15% 保留");
  assert.ok(st.party.every((u) => u.crystals.every((c) => !c.active)), "結晶都被無效化"); assert.equal(st.party[0].statUp.atk, 1200, "無效化 2 個 × 600");
  const bomb = mk([{ card: { ss1: { name: "彈", cd: 1, fx: [{ type: "crystalBomb", attr: "闇", base: 100, teamThreshold: 1, teamPct: 300 }] } }, crystals: [] }, { card: {}, crystals: ["佩刀"] }]);
  runTurn(bomb, { ss: [{ pos: 1 }], answer: null });
  assert.equal(bomb.party[0].takenMult, 2.0, "結晶彈解放隊友的佩刀結晶 → 弱化發動的 1P");
});
test("k7-8 回答類別：手順 (文) 標記、引擎累計（任務中、不因 SS 重置）、AS 分段與 SS 加重傷害", async () => {
  const { parseHands, formatTurn } = await import("../notation.js");
  const a = parseHands("1.1PSS→答水題(文)\n2.1P(理)\n3.答(動漫和遊戲) 3秒內\n4.答題")[0].turns;
  assert.equal(a[0].answer.cat, "文"); assert.equal(a[0].answer.color, "水"); assert.equal(a[1].answer.cat, "理"); assert.ok(a[1].answer.implicit, "只標類別＝照常答題"); assert.equal(a[2].answer.cat, "動"); assert.equal(a[2].answer.time, 3); assert.equal(a[3].answer.cat, undefined);
  assert.equal(formatTurn(a[0]), "1PSS→答水題(文)"); assert.equal(formatTurn(a[2]), "答題(動) 3秒內");
  // AS：依照回答文科、理科類別的次數提升傷害（分段）→ byCats；只有標了類別的題才算
  const r = parseAS("依照回答文科、理科類別的次數提升給予敵方單體的傷害（效果值：100，2次以上：300，3回以上：500）");
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: { byCats: { cats: ["文", "理"], tiers: [[0, 100], [2, 300], [3, 500]] } }, hits: 1 }]);
  assert.deepEqual(parseAS("依照回答文科、理科類別的次數，回復光屬性全體隊友（效果值：10，3次以上：21）").fx[0].pct, { byCats: { cats: ["文", "理"], tiers: [[0, 10], [3, 21]] } });
  const st = team([{ as1: { fx: r.fx } }]);
  const one = (k) => { const t = team([{ as1: { fx: r.fx } }]); t.counters = { ...t.counters, "cat:文": k }; runTurn(t, { ss: [], answer: { color: "火", cat: "文" } }); return dealt(t); };
  assert.ok(Math.abs(one(1) / one(0) - 400 / 200) < 1e-9 && Math.abs(one(2) / one(0) - 600 / 200) < 1e-9, "這題算進去：1 次→100、2 次→300、3 次→500（AS 倍率＝100％＋效果值）");
  runTurn(st, { ss: [], answer: { color: "火", cat: "文" } }); runTurn(st, { ss: [], answer: { color: "火", cat: "理" } }); runTurn(st, { ss: [], answer: { color: "火", cat: "文" } });
  assert.equal(st.counters["cat:文"], 2); assert.equal(st.counters["cat:理"], 1);
  // 不標類別的題不算；錯題不算
  runTurn(st, { ss: [], answer: { color: "火" } }); runTurn(st, { ss: [], answer: { wrong: true, cat: "文" } }); assert.equal(st.counters["cat:文"], 2);
  // SS：依照回答X類別的次數再加重傷害（上限值：N次為M）＝任務累計
  const s = parseSS("無視技能反彈，給予敵方全體火屬性傷害（效果值：100），並依照回答動漫和遊戲、生活常識類別的次數，再加重傷害（上限值：10次為1000）", { type: "類型次數大魔術" });
  assert.equal(s.status, "full", s.rest); assert.deepEqual(s.fx[0].byCounter, [{ parts: [{ counter: "cat:動", per: 1 }, { counter: "cat:生", per: 1 }], cap: 10, max: 1000, noReset: true }]);
  const cast = (k) => { const t = team([{ ss1: { name: "類", cd: 1, fx: s.fx } }]); t.counters = { ...t.counters, "cat:動": k, "cat:生": k }; runTurn(t, { ss: [{ pos: 1 }], answer: null }); return dealt(t); };
  assert.ok(Math.abs(cast(5) / cast(0) - 11) < 1e-9, "動＋生 共 10 次＝滿：100→1100");
  // K1：「若為演藝、特殊問題類型時再加重傷害」演藝＝手順標 (演)
  const m = parseAS("減輕10%全屬性傷害。提升給予敵方單體的傷害（效果值：100），若為演藝、特殊問題類型時再加重傷害（效果值：900）");
  const t2 = (cat) => { const t = team([{ as1: { fx: m.fx } }]); runTurn(t, { ss: [], answer: { color: "火", ...(cat ? { cat } : {}) } }); return dealt(t); };
  assert.ok(t2("演") > t2(null) * 5, "標 (演) 才有加成"); assert.equal(t2("文"), t2(null));
  // EX-AS：類型為演藝…時全體能力數值提升
  const { parseExEffect } = await import("../potfx.js");
  const ex = parseExEffect("【持續回合數：2回合】AS範圍轉為全體化，並加重傷害（效果值：500）。類型為演藝、動漫和遊戲、生活常識時，提升全體隊友的能力數值（攻擊力：2000、HP：2000）（上限值：12000）");
  assert.deepEqual(ex.rest, []); assert.deepEqual(ex.mods.catStat, { cats: ["演", "動", "生"], atk: 2000, hp: 2000, cap: 12000 });
  const e = team([{}, {}]); e.party[0].inL = true; e.party[0].ex = { mods: { catStat: ex.mods.catStat } };
  runTurn(e, { ss: [], answer: { color: "火", cat: "文" } }); assert.equal(e.party[1].statUp.atk, 0, "文科不算");
  runTurn(e, { ss: [], answer: { color: "火", cat: "演" } }); assert.equal(e.party[1].statUp.atk, 2000);
  for (let i = 0; i < 9; i++) runTurn(e, { ss: [], answer: { color: "火", cat: "動" } }); assert.equal(e.party[1].statUp.atk, 12000, "上限 12000");
});

test("k8-1 突破極限「攻擊力能力數值在N以上」＝最終攻擊力（atkOf）", () => {
  const t = team([{}]), u = t.party[0], a = atkOf(t, u);
  assert.ok(a > 1 && u.statUp.atk === 0);
  assert.equal(condOK(t, u, { statUpAtLeast: { atk: a } }), true, "卡面攻擊力已達標，不需技能提升");
  assert.equal(condOK(t, u, { statUpAtLeast: { atk: a + 1 } }), false);
});

test("k8-2/3 攻擊特殊技能＝維基攻擊型類型表；連續發動第 2 次算一次 SS 發動（計數）", async () => {
  const { setAtkSsTypes, isAtkSS } = await import("../engine.js");
  const types = JSON.parse(fs.readFileSync(path.join(SIM_ROOT, "data/atk-ss-types.json"), "utf8"));
  assert.ok(types.includes("毒") && types.includes("大魔術(全體)") && types.length === 113, "81 類攻擊型＋K9 補上有傷害 fx 的類型（類型次數／解除效果大魔術等 31 類）＋K10 能力數值犧牲大魔術");
  setAtkSsTypes(types);
  try {
    assert.equal(isAtkSS({ type: "毒", fx: [] }), true, "表內類型：沒有傷害 fx 也算");
    assert.equal(isAtkSS({ type: "回復", fx: [{ type: "damage" }] }), false, "表外類型：有傷害 fx 也不算");
    assert.equal(isAtkSS({ fx: [{ type: "damage" }] }), true, "沒有 type：退回有傷害 fx");
    const hit = { name: "斬", type: "大魔術(單體)", cd: 1, fx: [{ type: "damage", target: "single", attrs: ["self"], pct: 100, hits: 1 }] };
    const tw = { name: "雙", cd: 1, fx: [{ type: "ssTwice", turns: 4, mult: 0.5 }] };
    const run = (twice) => { const st = team([{ attr: ["雷"], ss1: hit }, { attr: ["火"], ss1: tw }, { attr: ["水"] }], [{ pos: "中", attr: "光", hp: 1e9 }]); st.party.forEach((u) => (u.charge = 9)); runTurn(st, { ss: twice ? [{ pos: 2 }, { pos: 1 }] : [{ pos: 1 }], answer: null }); return st; };
    const a = run(false), b = run(true);
    assert.equal(b.ssUsedTotal - a.ssUsedTotal, 2, "多放一次雙重施放，加上第 2 次");
    assert.equal(b.counters["ss:大魔術"] - a.counters["ss:大魔術"], 1, "SS 類型計數：第 2 次也算（多 1）");
    assert.equal(b.party[0].ssCount, 2);
    assert.equal(b.party[2].allyAtkSS, 2, "隊友放過攻擊 SS：第 2 次也算");
    assert.equal(b.party[0].charge, 0, "充能只歸零一次");
    // 表外類型的 SS 不會被雙重施放
    const st = team([{ attr: ["雷"], ss1: { ...hit, type: "回復" } }, { attr: ["火"], ss1: tw }], [{ pos: "中", attr: "光", hp: 1e9 }]);
    st.party.forEach((u) => (u.charge = 9)); runTurn(st, { ss: [{ pos: 2 }, { pos: 1 }], answer: null });
    assert.equal(st.party[0].ssCount, 1);
  } finally { setAtkSsTypes(null); }
});
test("k8-3 「AS與攻擊特殊技能狀態特效」解析＋攻擊 SS 也吃特效傷害", async () => {
  const T = "提升隊伍中「純屬性：闇」全體隊友提升能力數值上限值的效果3回合（效果值：2倍），攻擊力能力數值達到25000以上時賦予AS與攻擊特殊技能狀態特效的效果（效果值：3000，對象：狀態異常），並賦予自己技能充填的效果（效果值：4）";
  const r = parseSS(T, { type: "突破極限‧闇" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx[2], { type: "asStateSp", value: 3000, states: ["狀態異常"], ss: true, turns: 3, attr: "闇", cond: { statUpAtLeast: { atk: 25000, hp: 0 } } });
  const r2 = parseSS("在8回合之內，自己提升能力數值上限值的效果提升（效果值：2.5倍）和攻擊力能力數值在25000以上時賦予AS與攻擊特殊技能狀態特效的效果（效果值：8000、對象：異常狀態），並賦予自身技能充填的效果（效果值：2）（攻擊特殊技能為技能列表的攻擊「單體」、攻擊「全體」，比例傷害、在敵方行動後造成的傷害則不列為對象）", { type: "突破極限‧闇" });
  assert.equal(r2.status, "full", r2.rest);
  const hit = { name: "斬", cd: 1, fx: [{ type: "damage", target: "single", attrs: ["self"], pct: 100, hits: 1 }] };
  const run = (poison) => {
    const st = team([{ attr: ["闇"], ss1: hit }], [{ pos: "中", attr: "光", hp: 1e9 }]);
    st.team.asStateSp = [{ units: [st.party[0]], states: ["異常狀態"], eff: 300, turns: 3, ss: true }];
    if (poison) st.enemies[0].poison = 1; st.party[0].charge = 9;
    runTurn(st, { ss: [{ pos: 1 }], answer: null }); return 1e9 - st.enemies[0].hp;
  };
  assert.ok(run(true) > run(false) * 1.5, "敵人中毒：攻擊 SS 倍率 +300%");
});

test("k8-4 無防禦：解析（各種對象／貫穿後加重／複屬性轉換貫穿對象）＋引擎（AS 貫穿、貫穿後 +N、承受傷害貫穿減傷）", () => {
  let r = parseSS("賦予隊伍中「主屬性：雷、複屬性：水」的全體隊友「發動AS時貫穿敵方防禦、屬性吸收、屬性免疫、多層防護、防護牆，若貫穿後又再提升傷害（效果值：1500）」的效果5回合，在無防禦期間承受傷害會貫穿防禦，不會發動爆擊（僅會心的刻印有效）", { type: "無防禦" });
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "noDef", who: { main: "雷", sub: "水" }, turns: 5, what: ["防禦", "屬性吸收", "屬性免疫", "多層防護", "防護牆"], plus: 1500 }]);
  r = parseSS("賦予「純屬性：火」的自身「AS發動時貫穿敵人的防禦，物理反擊，多重式物理反擊」的效果3回合，在無防禦期間承受傷害會貫穿防禦，不會發動爆擊（僅會心的刻印有效）", { type: "無防禦" });
  assert.equal(r.status, "full"); assert.deepEqual(r.fx, [{ type: "noDef", self: true, who: { pure: "火" }, turns: 3, what: ["防禦", "物理反擊", "多重式物理反擊"] }]);
  r = parseSS("賦予隊伍中「純屬性：光」的全體隊友「發動AS時貫穿敵方防禦、屬性吸收、屬性免疫、多層防護、防護牆，若貫穿後又再提升傷害（效果值：811）」的效果4回合，並賦予自身技能充填的效果（效果值：2），在無防禦期間承受傷害會貫穿防禦，不會發動爆擊（僅會心的刻印有效）", { type: "無防禦" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx.map((f) => f.type), ["noDef", "chargeSelf"]); assert.equal(r.fx[0].plus, 811);
  r = parseSS("賦予隊伍中「主屬性：火、光、闇、複屬性：光、闇、火」的全體隊友「發動AS時貫穿敵方防禦、屬性吸收、屬性免疫、多層防護、防護牆、多重物理反擊，若貫穿後又再提升傷害（效果值：1500）」的效果5回合，在無防禦期間承受傷害會貫穿防禦，不會發動爆擊（僅會心的刻印有效）；剩餘HP在61％以上時，會額外消耗61%全體HP，額外貫穿物理反擊，且貫穿後提升傷害值為（效果值：1700）；剩餘HP在61％以下時，會額外恢復20%HP", { type: "無防禦" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx[0].hpSplit, { at: 61, cost: 61, plus: 1700, heal: 20 });
  r = parseSS("20回合之內，賦予自己以及「主屬性：水、複屬性：火」相鄰隊友將複屬性轉換為光屬性的效果，並賦予全體隊友無防禦（持續回合數：20）和反轉屬性無效（持續回合數：20）的效果，且再賦予自己技能充填的效果（效果值：3）//【貫穿對象】防禦、阻隔傷害", { type: "複屬性轉換" });
  assert.deepEqual(r.fx[0], { type: "noDef", turns: 20, what: ["防禦", "阻隔傷害"] });
  // 引擎：自身無防禦 → AS 不吃防禦減輕、貫穿後 +1000%；承受傷害無視我方減傷
  const fx = [{ type: "noDef", self: true, turns: 3, what: ["防禦", "屬性吸收", "阻隔傷害"], plus: 1000 }];
  const run = (noDef, mod) => {
    const st = team([{ attr: ["闇"], ...asOnly, ss1: { name: "無", cd: 1, fx: noDef ? fx : [] } }], [{ pos: "中", attr: "光", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 1000 }]] }]);
    st.party[0].takenMult = 0.5; mod?.(st.enemies[0]); runTurn(st, { ss: [{ pos: 1 }], answer: { color: "闇" } });
    return { dmg: 1e9 - st.enemies[0].hp, taken: maxHp(st, st.party[0]) - st.party[0].hp };
  };
  const defs = (e) => { e.defs = [{ rate: 50, left: 9 }]; };
  assert.ok(run(true, defs).dmg > run(false, defs).dmg * 2, "貫穿防禦＋貫穿後加重");
  assert.ok(run(false, defs).dmg < run(false).dmg * 0.6, "沒無防禦時防禦照吃");
  assert.equal(run(true).dmg < run(true, defs).dmg, true, "敵人有東西可貫穿才加重（沒防禦的敵人不加）");
  assert.ok(run(true).taken > run(false).taken * 1.5, "無防禦期間承受傷害貫穿我方減傷（takenMult 0.5 無效）");
});

test("k8-7 持續 N 回合的隨機效果：每回合各抽一次（手順 抽(連鎖)；沒標＝第一個效果下限並警告）", async () => {
  const { parseHands, formatTurn } = await import("../notation.js");
  const a = parseHands("1.1PSS→答水題\n2.抽(連鎖)→答題\n3.抽(中獎攻擊)\n4.抽(連鎖5)、答題\n5.答題")[0].turns;
  assert.deepEqual(a[1].rnd, { name: "連鎖" }); assert.deepEqual(a[2].rnd, { name: "攻擊", jack: true }); assert.deepEqual(a[3].rnd, { name: "連鎖", value: 5 }); assert.equal(a[4].rnd, undefined);
  assert.equal(formatTurn(a[2]), "抽(中獎攻擊)"); assert.equal(formatTurn(a[1]), "抽(連鎖)→答題"); assert.equal(formatTurn(a[3]), "抽(連鎖5)→答題");
  const fx = parseSS("將問題類型化為雷屬性，並隨機賦予問題類型減輕傷害、技能充填、連鎖及提升攻擊力其中之一的效果3回合（效果值：25～35、1～2、2～5、50～150），並有極低機率中獎（效果值：65、5、10、300）").fx;
  const st = team([{ ss1: { name: "隨機", cd: 1, fx } }]);
  const eff = () => st.log.filter((l) => /盤面效果/.test(l.msg)).map((l) => l.msg.replace(/^.*盤面效果：/, ""));
  const ans = { converted: true }; // 答轉換格（盤面有轉換時特殊效果只在轉換格上）
  assert.equal(st.team.panelSpecial, null);
  runTurn(st, { ss: [{ pos: 1, rnd: { name: "連鎖" } }], answer: ans });          // 施放那回合：1PSS(連鎖)
  runTurn(st, { ss: [], answer: ans, rnd: { name: "攻擊", jack: true } });          // 第 2 回合：抽到中獎攻擊
  runTurn(st, { ss: [], answer: ans });                                             // 第 3 回合：沒標＝第一個（減傷 25）並警告
  assert.deepEqual(eff(), ["連鎖 +2", "攻擊 +300", "減傷 25%"]);
  assert.equal(st.warnings.filter((w) => /這回合未指定/.test(w)).length, 1);
});

test("k8-8/9 題目類別 11 種（動生文理算演國運時英特）、關卡題目類別選項（最多 6）、特殊問題類型＝手順 (特) 或盤面有特殊效果", async () => {
  const { parseHands, formatTurn, CATS } = await import("../notation.js");
  assert.equal(Object.keys(CATS).length >= 11, true);
  const a = parseHands("1.答水題(國)\n2.答題(運動)\n3.1P(時)\n4.答(英語)\n5.答題(特殊問題類型（活動）)\n6.答題(特)")[0].turns;
  assert.deepEqual(a.map((t) => t.answer.cat), ["國", "運", "時", "英", "特", "特"]); assert.equal(formatTurn(a[0]), "答水題(國)");
  assert.deepEqual(parseAS("依照回答國語、運動類別的次數，回復光屬性全體隊友（效果值：10，3次以上：21）").fx[0].pct.byCats.cats, ["國", "運"]);
  // 關卡選項：questOf 帶出 cats；手順標了不在選項內的類別要警告
  assert.deepEqual(questOf({ id: "x", name: "x", quests: { q: ["b"] }, battles: { b: { name: "b", enemies: [] } }, cats: ["文", "理"] }, "q").cats, ["文", "理"]);
  const st = team([{}]); st.cats = ["文", "理"];
  runTurn(st, { ss: [], answer: { color: "雷", cat: "文" } }); assert.equal(st.warnings.filter((w) => /題目類別/.test(w)).length, 0);
  runTurn(st, { ss: [], answer: { color: "雷", cat: "國" } }); assert.equal(st.warnings.filter((w) => /題目類別 .*國|\(國\)/.test(w)).length, 1);
  const free = team([{}]); runTurn(free, { ss: [], answer: { color: "雷", cat: "國" } }); assert.equal(free.warnings.filter((w) => /題目類別/.test(w)).length, 0, "沒設選項＝不限制");
  // 特殊問題類型：手順標 (特) 或盤面有特殊效果，兩者任一
  const q = team([{}]); assert.equal(condOK(q, q.party[0], { specialQuestion: true }), false);
  q.curCat = "特"; assert.equal(condOK(q, q.party[0], { specialQuestion: true }), true);
  q.curCat = null; q.team.panelSpecial = { turns: 1 }; assert.equal(condOK(q, q.party[0], { specialQuestion: true }), true);
  assert.equal(condOK(q, q.party[0], { catIn: ["特"] }), true);
});

test("k8-10 佩刀結晶：只有佩刀自己被拆才觸發；拆結晶後裝的先拆（裝 1→2 拆 2→1）", () => {
  const sword = [{ type: "dmgTakenMult", value: 1.15 }, { type: "swordWeak", enemy: 100 }];
  const mk = (crystals, a) => {
    const d = { cards: {}, crystals: { 佩刀: { fx: sword }, 甲: { fx: [] }, 乙: { fx: [] } } };
    d.cards[1] = { id: 1, name: "卡1", short: "卡1", attr: ["火"], race: "戰士", base: { hp: 10000, atk: 10000 }, potentials: [] };
    const st = buildParty({ team: [{ card: 1, pots: 0, mana: 0, crystals }] }, d);
    startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "crystalSteal", count: a }]] }] }, 1); return st;
  };
  const steal = (crystals, count) => { const st = mk(crystals, count); runTurn(st, { ss: [], answer: { color: "雷" } }); return st; };
  const act = (st) => st.party[0].crystals.map((c) => c.active);
  let st = steal(["佩刀", "甲"], 1);
  assert.deepEqual(act(st), [true, false], "後裝的（甲）先被奪"); assert.ok(!st.enemies[0].weaken["火"], "佩刀沒被拆＝不觸發");
  st = steal(["甲", "佩刀"], 1);
  assert.deepEqual(act(st), [true, false], "佩刀在第 2 格＝先被拆"); assert.equal(st.enemies[0].weaken["火"], 100, "佩刀被拆：弱化發動的敵人");
  st = steal(["佩刀", "甲", "乙"], 2);
  assert.deepEqual(act(st), [true, false, false]); assert.ok(!st.enemies[0].weaken["火"], "三顆拆 2 顆：乙、甲，佩刀（第 1 格）還在");
  st = steal(["佩刀", "甲", "乙"], 3);
  assert.equal(st.enemies[0].weaken["火"], 100, "拆 3 顆：3→2→1，佩刀最後也被拆");
});

test("k8-11 智慧的引導：領域內標了指定類別且答對的題答題攻擊加連鎖；HP 低時起死回生／答題攻擊貫穿阻隔傷害（連鎖 30 以上再貫穿多層防護）", () => {
  const T = (cat, tail) => `賦予領域內「四選一問答選項變成二選一，若在${cat}中回答正確，則賦予答題攻擊增加連鎖數的效果（效果值：4），此技能發動時，若HP在30％以下，再賦予${tail}」的效果8回合，並賦予自己技能充填的效果（效果值：4）`;
  let r = parseSS(T("動漫和遊戲，生活常識類別", "全體起死回生的效果（效果值：30）"), { type: "智慧的引導" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx, [{ type: "catChain", cats: ["動", "生"], value: 4, turns: 8 }, { type: "guts", pct: 30, turns: 8, cond: { hpBelow: 30 } }, { type: "chargeSelf", value: 4 }]);
  r = parseSS(T("任意類別", "【我方全體答題攻擊貫穿阻隔傷害，當連鎖30ch以上時額外貫穿多層防禦】").replace("則賦予答題", "則賦予我方全體答題"), { type: "智慧的引導" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx.slice(0, 2), [{ type: "catChain", cats: "any", value: 4, turns: 8 }, { type: "asPierce", what: ["阻隔傷害"], chainWhat: { n: 30, what: ["多層防護"] }, turns: 8, cond: { hpBelow: 30 } }]);
  r = parseSS(T("文科，理科類別", "答題攻擊貫穿阻隔傷害，且連鎖30ch以上時額外貫穿多層防禦的效果"), { type: "智慧的引導" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx[0].cats, ["文", "理"]); assert.equal(r.fx[1].type, "asPierce");
  r = parseSS(T("文科，理科類別", "連鎖數反擊的效果（效果值：10）").replace("30％", "20％"), { type: "智慧的引導" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx.slice(0, 2), [{ type: "catChain", cats: ["文", "理"], value: 4, turns: 8 }, { type: "chainCounter", eff: 10, turns: 8, cond: { hpBelow: 20 } }]); // K9-1
  // 引擎：只有標了指定類別的題加連鎖；任意類別每題都加
  const chainAfter = (fx, cat) => { const st = team([{ ss1: { name: "智", cd: 1, fx }, ...asOnly }]); runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火", ...(cat ? { cat } : {}) } }); return st.chain; };
  const base = chainAfter([], null);
  assert.equal(chainAfter([{ type: "catChain", cats: ["文", "理"], value: 4, turns: 8 }], "文") - base, 4);
  assert.equal(chainAfter([{ type: "catChain", cats: ["文", "理"], value: 4, turns: 8 }], "動") - base, 0, "類別不符不加");
  assert.equal(chainAfter([{ type: "catChain", cats: ["文", "理"], value: 4, turns: 8 }], null) - base, 0, "沒標類別不加");
  assert.equal(chainAfter([{ type: "catChain", cats: "any", value: 4, turns: 8 }], null) - base, 4, "任意類別");
  // 貫穿：阻隔傷害（HP 30% 以下才賦予）；連鎖 30 以上再貫穿多層防護
  const hit = (pierce, chain, enemy) => { const st = team([{ ss1: { name: "貫", cd: 1, fx: pierce }, ...asOnly }]); st.party[0].hp = 100; st.chain = chain; enemy(st.enemies[0]); runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } }); return 1e9 - st.enemies[0].hp; };
  const P = [{ type: "asPierce", what: ["阻隔傷害"], chainWhat: { n: 30, what: ["多層防護"] }, turns: 8, cond: { hpBelow: 30 } }];
  const block = (e) => { e.block = 1e12; }, layers = (e) => { e.barrier = { 火: { value: 99, mode: "layers" }, 水: { value: 99, mode: "layers" }, 雷: { value: 99, mode: "layers" }, 光: { value: 99, mode: "layers" }, 闇: { value: 99, mode: "layers" } }; };
  assert.equal(hit([], 0, block), 0); assert.ok(hit(P, 0, block) > 0, "貫穿阻隔傷害");
  assert.equal(hit(P, 0, layers), 0, "連鎖不到 30 不貫穿多層防護"); assert.ok(hit(P, 40, layers) > 0, "連鎖 30 以上額外貫穿多層防護");
  const hp = team([{ ss1: { name: "貫", cd: 1, fx: P }, ...asOnly }]); runTurn(hp, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.ok(!(hp.team.noDefs || []).length, "HP 沒到 30% 不賦予");
});

test("k8-12 抽籤 [一般/中獎/大中獎, …]（大海原連神都能夠吞噬）：解析、手順 (大中獎連鎖)、引擎取對應值", async () => {
  const { parseHands, formatTurn } = await import("../notation.js");
  const T = "將問題類型化為水、闇屬性並抽籤（隨機賦予回復HP、減輕傷害、技能充填、連鎖及提升攻擊力其中之一的效果） [1%/50%/100%, 1%/50%/100%, +50, +1/+25/+50, +1%/+500%/+2000%]";
  const r = parseSS(T, { type: "特殊變換問題類型【隨機】" });
  assert.equal(r.status, "full", r.rest);
  assert.deepEqual(r.fx[0].rand.map((o) => [o.name, o.v, o.jack, o.big]), [["回復", 1, 50, 100], ["減傷", 1, 50, 100], ["充填", 50, undefined, undefined], ["連鎖", 1, 25, 50], ["攻擊", 1, 500, 2000]]);
  const a = parseHands("1.1PSS(大中獎連鎖)\n2.抽(大中獎攻擊)\n3.抽(中獎回復)")[0].turns;
  assert.deepEqual(a[0].ss[0].rnd, { name: "連鎖", big: true }); assert.deepEqual(a[1].rnd, { name: "攻擊", big: true }); assert.equal(formatTurn(a[0]), "1PSS(大中獎連鎖)"); assert.equal(formatTurn(a[1]), "抽(大中獎攻擊)");
  const run = (rnd) => { const st = team([{ ss1: { name: "籤", cd: 1, fx: r.fx } }]); runTurn(st, { ss: [{ pos: 1, rnd }], answer: { converted: true } }); return st; };
  const eff = (st) => st.log.filter((l) => /盤面效果/.test(l.msg)).map((l) => l.msg.replace(/^.*盤面效果：/, "")).join("");
  assert.equal(eff(run({ name: "連鎖", big: true })), "連鎖 +50"); assert.equal(eff(run({ name: "連鎖", jack: true })), "連鎖 +25"); assert.equal(eff(run({ name: "連鎖" })), "連鎖 +1");
  assert.equal(eff(run({ name: "攻擊", big: true })), "攻擊 +2000");
  const fixed = run({ name: "充填", big: true }); assert.equal(eff(fixed), "全員充能 +50"); assert.ok(fixed.warnings.some((w) => /沒有中獎／沒中獎的另一組效果值/.test(w)), "沒有大中獎值的效果警告後照一般值算");
});

test("k9-1 連鎖數反擊：解析＋引擎（敵方減少／封印連鎖無效、隊友得到反擊）", () => {
  const T = "賦予領域內「四選一問答選項變成二選一，若在文科，理科類別中回答正確，則賦予答題攻擊增加連鎖數的效果（效果值：4），此技能發動時，若HP在20％以下，再賦予連鎖數反擊的效果（效果值：10）」的效果8回合，並賦予自己技能充填的效果（效果值：4）";
  const r = parseSS(T, { type: "智慧的引導" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx[1], { type: "chainCounter", eff: 10, turns: 8, cond: { hpBelow: 20 } });
  const run = (hpPct) => { const st = team([{ ss1: { name: "x", cd: 1, fx: [{ type: "chainCounter", eff: 10, turns: 3, cond: { hpBelow: 20 } }] } }], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "chainDown", value: 5 }]] }]); st.chain = 20; st.party[0].hp = maxHp(st, st.party[0]) * hpPct / 100; runTurn(st, { ss: [{ pos: 1 }], answer: null }); return st; };
  assert.equal(run(10).chain, 20, "連鎖數反擊期間減少連鎖無效"); assert.ok(run(10).party[0].counter?.turns > 0 && run(10).party[0].counter.eff === 10, "隊友得到反擊");
  assert.equal(run(90).chain, 15, "HP 沒到 20% 不賦予");
});

test("k9-3 漩渦穴位破消耗 HP：發動者最低留 1，其他隊友照死；k9-5 突破極限 HP 門檻看 maxHp", () => {
  const fx = [{ type: "noDef", self: true, turns: 3, what: ["防禦"], hpSplit: { at: 10, cost: 90, plus: 1700, heal: 20 } }];
  const st = team([{ ss1: { name: "漩", cd: 1, fx } }, {}]);
  st.party[0].hp = maxHp(st, st.party[0]) / 2; st.party[1].hp = 100; runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.party[0].dead, false); assert.equal(st.party[0].hp, 1, "發動者最低留 1"); assert.equal(st.party[1].dead, true, "其他隊友 HP 太低照樣死");
  const t = team([{}]), u = t.party[0], m = maxHp(t, u);
  assert.equal(condOK(t, u, { statUpAtLeast: { hp: m } }), true); assert.equal(condOK(t, u, { statUpAtLeast: { hp: m + 1 } }), false);
});

test("k9-類別次數分段：一定次數以上再賦予…//【N次以上】（毒／封印失效／弱化／提昇／解除效果／AS倍率強化）＋突破極限倍率＋能力數值上限升階", () => {
  const CW = { cond: { catsAtLeast: { cats: ["文", "理"], n: 5 } } };
  let r = parseSS("無視技能反彈，給予敵方全體闇屬性傷害（效果值：100），並依照回答文科、理科類別的次數，再加重傷害（上限值：10次5400），一定次數以上再賦予敵方全體特殊效果//【0次以上】毒（效果值：33000，持續回合數：5）//【5次以上】毒（效果值：99000，持續回合數：5）", { type: "類型次數大魔術" });
  assert.equal(r.status, "full", r.rest); assert.equal(r.fx[0].cond.catsBelow.n, 5); assert.equal(r.fx[1].value, 99000); assert.deepEqual(r.fx[1].cond, { catsAtLeast: { cats: ["文", "理"], n: 5 } }); assert.equal(r.fx[2].byCounter[0].max, 5400);
  r = parseSS("無視技能反彈，給予敵方全體水屬性傷害（效果值：100），並依照回答動漫和遊戲、生活常識類別的次數，再加重傷害（上限值：15次為13500），一定次數以上再賦予全體隊友和敵方全體特殊效果//【0次以上】答題技能封印失效（持續回合數：2）//【5次以上】答題技能封印失效，特殊技能封印失效（持續回合數：2）。水屬性弱化（效果值：75，持續回合數：1）//【10次以上】異常狀態失效（持續回合數：2）。水屬性弱化（效果值：150，持續回合數：1）", { type: "類型次數大魔術" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx.filter((f) => f.type === "sealImmune").map((f) => f.what), [["as"], ["as", "ss"]]);
  r = parseSS("無視技能反彈，給予敵方全體光屬性傷害（效果值：100，並依照回答文科、理科類別的次數，再加重傷害（上限值：10次5400），一定次數以上再賦予全體隊友特殊效果（並不會因使用特殊技能而重置次數）//【3次以上】提昇（傷害：300，會心：10%，自傷：10%，持續回合數：6）//【7次以上】提昇（傷害：650，會心：10%，自傷：10%，持續回合數：6）", { type: "類型次數大魔術" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx[1], { type: "atkBuff", value: 300, crit: 10, turns: 6, cond: { catsAtLeast: { cats: ["文", "理"], n: 3 }, catsBelow: { cats: ["文", "理"], n: 7 } } }); assert.equal(r.fx[0].type, "hpDrain");
  r = parseSS("消耗全體隊友最大HP10%，無視技能反彈解除敵方全體的防禦、阻隔傷害、屬性吸收，並依照回答文科、理科類別的次數，有不同的效果。//【4次以上】額外解除技能反彈//【8次以上】改為消耗全體隊友最大HP5%，並再額外解除屬性結界", { type: "解除效果大魔術" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx.map((f) => f.type), ["teamDamagePct", "teamDamagePct", "dispel"]); assert.equal(r.fx[2].extra[1].what, "屬性結界");
  r = parseSS("無視技能反彈解除敵方全體的防禦、阻隔傷害、屬性吸收，並給予水屬性傷害（效果值：1500），並依照回答文科、理科類別的次數，有不同的效果。//【4次以上】再解除多重反擊、鐵壁防禦，並加重傷害（效果值：700）//【8次以上】再額外解除SS抗性/AS弱化並再加重傷害（效果值：700）", { type: "解除效果大魔術" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx[1].extra.map((x) => x.value), [700, 700]);
  r = parseSS("無視技能反彈，給予敵方全體火屬性傷害（效果值：100），並依照回答動漫和遊戲、生活常識、文科、理科、計算類別的次數，再加重傷害（上限值：15次為20000），一定次數以上再賦予「純屬性：火」的全體隊友AS倍率強化（「純屬性：火」的精靈越多則提升上限)，以及全體隊友提升AS攻擊次數和傷害的效果//【0次以上】AS倍率強化（上限：2.5倍，持續回合數：2；ATK大於25000時，提升上限：3倍，持續回合數：3）。提升AS攻擊次數和傷害（攻擊次數：2、傷害：500、持續回合數：2）//【5次以上】AS倍率強化（「上限：3倍，持續回合數：4；ATK大於25000時，提升上限：3.5倍，持續回合數：4）。提升AS攻擊次數和傷害（攻擊次數：2、傷害：1000、持續回合數：4）//【10次以上】AS倍率強化（提升上限：3.5倍，持續回合數：5；ATK大於25000時，提升上限：4倍，持續回合數：5）。提升AS攻擊次數和傷害（攻擊次數：2、傷害：1500、持續回合數：4）", { type: "類型次數大魔術" });
  assert.equal(r.status, "full", r.rest); assert.equal(r.fx.filter((f) => f.type === "asMult").length, 3); assert.deepEqual(r.fx[0].alt, { cond: { statUpAtLeast: { atk: 25001 } }, max: 3, turns: 3 }); assert.deepEqual(r.fx[5], { type: "asExtra", who: null, times: 1, eff: 1500, turns: 4, cond: { catsAtLeast: { cats: ["動", "生", "文", "理", "算"], n: 10 } } });
  r = parseSS("依照回答動漫和遊戲、生活常識類別的次數，提升隊伍中「純屬性：水」全體隊友提升能力數值上限值的效果5回合（效果值：2倍，5次以上：2.5倍，10次以上：3倍）和攻擊力＆HP能力數值在20000以上時賦予AS範圍轉為全體化的效果，且再賦予自己技能充填的效果（效果值：4）", { type: "突破極限" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx.filter((f) => f.type === "limitBreak").map((f) => f.mult), [2, 2.5, 3]); assert.deepEqual(r.fx.find((f) => f.type === "asAll").cond, { statUpAtLeast: { atk: 20000, hp: 20000 } });
  r = parseSS("隊伍中「純屬性：光」精靈越多，賦予「純屬性：光」全體隊友提升能力數值的效果（攻擊力：6000，HP：9000），並依照回答文科、理科類別的次數提升上限值（上限值：9000，7次以上：15000，15次以上：21000）", { type: "統一強化" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx[0].extra.map((x) => x.capAdd), [6000, 6000]); assert.equal(r.fx[0].cap, 9000);
  r = parseSS("賦予增加連鎖數的效果（效果值：4），且隊伍中「純屬性：火」的精靈越多，賦予「純屬性：火」的全體隊友提升能力數值的效果（攻擊力＆HP：8000、上限值：8000）", { type: "統一強化" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx[1], { type: "statUp", who: { pure: "火" }, atk: 8000, hp: 8000, scale: "unify", cap: 8000 });
  // 引擎：catsBelow／catsAtLeast 分段只有一階生效；封印失效擋掉敵方封印
  const st = team([{}]), u = st.party[0], two = (x) => condOK(st, u, { catsAtLeast: { cats: ["文"], n: 3 }, catsBelow: { cats: ["文"], n: 7 }, ...x });
  st.counters = { "cat:文": 2 }; assert.equal(two(), false); st.counters["cat:文"] = 3; assert.equal(two(), true); st.counters["cat:文"] = 7; assert.equal(two(), false);
  const sealed = (fx) => { const s = team([{ ss1: { name: "x", cd: 1, fx } }], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "seal", what: "as", turns: 3 }]] }]); runTurn(s, { ss: fx.length ? [{ pos: 1 }] : [], answer: null }); return s.party[0].sealAS > 0; };
  assert.equal(sealed([]), true); assert.equal(sealed([{ type: "sealImmune", what: ["as"], turns: 2 }]), false, "答題技能封印失效");
});

test("k9-將2格問題類型化為…（40連鎖／15色以上時全部）：低一階 cond.not、高一階 cond；引擎只套用符合的一階", () => {
  const T = "將2格問題類型化為水、光屬性，並賦予增加連鎖數和提升攻擊力的效果2回合（效果值：5、100），40連鎖以上時所有問題類型化為水、光屬性，並賦予增加連鎖數和提升攻擊力的效果3回合（效果值：8、200）";
  const r = parseSS(T, { type: "變換問題類型" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx.map((f) => f.type), ["panelSet", "panelSpecial", "panelSet", "panelSpecial"]);
  assert.deepEqual(r.fx[0], { type: "panelSet", colors: ["水", "光"], partial: 2, turns: 2, cond: { not: { chainAtLeast: 40 } } }); assert.deepEqual(r.fx[3].c1, { chain: 8, atk: 200 });
  const panel = (chain) => { const s = team([{ ss1: { name: "x", cd: 1, fx: r.fx } }]); s.chain = chain; runTurn(s, { ss: [{ pos: 1 }], answer: null }); return s.team.panelSpecial; };
  assert.equal(panel(0).c1.chain, 5); assert.equal(panel(50).c1.chain, 8);
  // 累計量加成、自己 AS 攻擊次數、顏色總數量分段
  let q = parseSS("賦予全體隊友的提升傷害的效果10回合（效果值：350），累積回復量越多則又再提升效果值（上限值：25萬回復1650）", { type: "AS強化" });
  assert.equal(q.status, "full", q.rest); assert.deepEqual(q.fx, [{ type: "atkBuff", value: 350, turns: 10, byCounter: [{ counter: "healed", cap: 250000, max: 1300 }] }]);
  q = parseSS("賦予自己提升傷害的效果10回合（效果值：350），累積承受傷害量越多則又再提升效果值（上限值：6萬傷害1650）", { type: "AS強化" });
  assert.equal(q.status, "full", q.rest); assert.deepEqual(q.fx[0], { type: "atkBuff", value: 350, turns: 10, self: true, byCounter: [{ counter: "damageTaken", cap: 60000, max: 1300 }] });
  q = parseSS("無視技能反彈給予敵方全體闇屬性傷害（效果值：100），並依照累積承受傷害量再加重傷害（上限值：15萬傷害13500）", { type: "大魔術(全體)" });
  assert.equal(q.status, "full", q.rest); assert.deepEqual(q.fx[0].byCounter, [{ counter: "damageTaken", cap: 150000, max: 13500 }]);
  q = parseSS("在3回合之內，將自己的AS攻擊次數提升為2次，並提升攻擊力（效果值：1000），40連鎖以上時又再提升（效果值：1000），持續回合數增加3", { type: "雙重AS" });
  assert.equal(q.status, "full", q.rest); assert.deepEqual(q.fx.map((f) => [f.type, f.turns, f.value]), [["asExtra", 3, undefined], ["atkBuff", 3, 1000], ["asExtra", 6, undefined], ["atkBuff", 6, 2000]]);
  q = parseSS("將自己的AS攻擊次數提升為2次，並提升攻擊力4回合（效果值：600），20連鎖以上時又再提升（效果值：300）", { type: "雙重AS" });
  assert.equal(q.status, "full", q.rest); assert.deepEqual(q.fx.map((f) => f.type), ["atkBuff", "asExtra"]); assert.equal(q.fx[1].turns, 4);
  q = parseSS("無視技能反彈給予敵方全體水、光屬性傷害（效果值：100），並依照回答的問題類型的顏色總數量賦予敵方全體全屬性弱化的效果（效果值：10，7種顏色以上：30，15種顏色以上：50）（持續回合數：5），再加重傷害（上限值：30色6000）（並不會因使用特殊技能而重置次數）", { type: "大魔術(全體)" });
  assert.equal(q.status, "full", q.rest); assert.deepEqual(q.fx[1].extra, [{ cond: { colorsTotalAtLeast: 7 }, value: 20 }, { cond: { colorsTotalAtLeast: 15 }, value: 20 }]); assert.deepEqual(q.fx[0].byCounter, [{ counter: "colorsTotal", cap: 30, max: 6000, noReset: true }]);
  q = parseSS("無視技能反彈給予敵方全體火、光屬性傷害（效果值：100），並依照回答的問題類型的顏色總數量回復全體隊友的HP（效果值：50，15種顏色以上：100），再加重傷害（上限值：30色3600）（並不會因使用特殊技能而重置次數）", { type: "大魔術(全體)" });
  assert.equal(q.status, "full", q.rest); assert.deepEqual(q.fx[1], { type: "heal", pct: 50, extra: [{ cond: { colorsTotalAtLeast: 15 }, value: 50 }] });
  q = parseSS("無視技能反彈給予敵方全體火、水屬性傷害（效果值：100），並依照回答的問題類型的顏色數量賦予敵方全體中毒效果（效果值：55000，15種顏色以上：165000）（持續回合數：9），再加重傷害（上限值：30色6000）（並不會因使用特殊技能而重置次數）", { type: "大魔術(全體)" });
  assert.equal(q.status, "full", q.rest); assert.equal(q.fx[1].extra[0].value, 110000);
  // AS：題目類別連鎖、基礎能力提升／強化反轉連擊、HP 階梯、HP 20% 以下
  q = parseAS("依照連鎖數連續攻擊敵方單體5次（效果值：100，40ch以上：3000，80ch以上：6000）。依照問答類型賦予增加連鎖數的效果（效果值：2，文科、理科：7）");
  assert.equal(q.status, "full", q.rest); assert.deepEqual(q.fx.slice(1), [{ type: "asChainAdd", value: 2, cond: { not: { catIn: ["文", "理"] } } }, { type: "asChainAdd", value: 7, cond: { catIn: ["文", "理"] } }]);
  q = parseAS("連續攻擊敵方單體3次（效果值：100，提升基礎能力數值或強化反轉狀態時：800）。提升給予闇屬性以外敵方的特效傷害（效果值：550）");
  assert.equal(q.status, "full", q.rest); assert.deepEqual(q.fx.find((f) => f.hits === 3).extra, [{ cond: { statBoosted: true }, eff: 700 }]);
  q = parseAS("依照連鎖數連續攻擊敵方單體3次（效果值：800、10ch以上：1500、20ch以上：2200）。提升給予敵方的傷害（HP50%以上時：1500，HP75%以上時：1850，HP100%時：2200）");
  assert.equal(q.status, "full", q.rest); assert.deepEqual(q.fx[1].extra.map((x) => [x.cond.hpAbove, x.eff]), [[50, 1500], [75, 350], [100, 350]]);
  q = parseAS("提升給予敵方單體的傷害（效果值：100，基礎能力數值在提升狀態時：1000）");
  assert.equal(q.status, "full", q.rest); assert.deepEqual(q.fx[0].extra, [{ cond: { statBoosted: true }, eff: 900 }]);
  q = parseAS("依照累計承受傷害次數提升給予敵方單體的傷害（上限值：40次1500），80次以上則目標變化為敵方全體，120次以上則進一步僅自己起死回生（效果值：20）。HP20%以下則提升對敵方的傷害（效果值：3000）");
  assert.equal(q.status, "full", q.rest); assert.deepEqual(q.fx[0].extra, [{ cond: { hpBelow: 20 }, eff: 3000 }]);
  const c = parseSS("將2格問題類型化為火、水、雷屬性，並賦予技能充填和提升攻擊力的效果2回合（效果值：1、150），任務中回答的問題類型顏色數量為15種顏色以上時，所有問題化為火、水、雷屬性，並賦予技能充填和提升攻擊力的效果5回合（效果值：3、500）", { type: "變換問題類型" });
  assert.equal(c.status, "full", c.rest); assert.deepEqual(c.fx[2].cond, { colorsTotalAtLeast: 15 }); assert.deepEqual(c.fx[3].c1, { charge: 3, atk: 500 });
});

test("k9 EX-AS：任務中回答的顏色數量 15 種以上時再貫穿防禦・阻隔傷害＝條件式貫穿（不是無條件）", async () => {
  const { parseExEffect } = await import("../potfx.js");
  const r = parseExEffect("達成條件時，AS範圍轉為全體化，依照任務中回答的問題類型的顏色數量加重傷害（上限值：30種顏色3000），任務中回答的問題類型的顏色數量為15種顏色以上時再貫穿防禦・阻隔傷害");
  assert.deepEqual(r.rest, []); assert.deepEqual(r.mods.when, [{ cond: { colorsTotalAtLeast: 15 }, pierce: { def: true, block: true, absorb: false } }]); assert.equal(r.mods.pierce, undefined, "不是無條件貫穿");
});

test("k10 解析＋引擎：生成題型連結——連結期間答對一題＝連續答對 N 題（AS／連鎖／充能依題數，盤面附加效果只一次）", () => {
  let r = parseSS("連結指定的三個同類型問題3回合，並且提升每題回答正確時造成的傷害（效果值：50），若處於我方施加的提升、降低能力數值狀態，則賦予相鄰隊友技能充填（效果值：2）（※部分任務中無效）//【連結類別】動漫和遊戲、生活常識");
  assert.equal(r.status, "full", r.rest);
  assert.deepEqual(r.fx, [{ type: "panelLink", count: 3, turns: 3, cats: ["動", "生"] }, { type: "panelSpecial", c1: { atk: 50 }, c2: { atk: 50 }, c3: { atk: 50 }, cats: ["動", "生"], turns: 3 }, { type: "chargeNeighbors", value: 2, cond: { statChanged: true } }]);
  r = parseSS("連結指定的兩個同類型問題3回合，且提升每題回答正確時造成的傷害（效果值：50）（※部分任務無效）//【連結類別】動漫和遊戲、生活常識");
  assert.equal(r.fx[0].count, 2);
  r = parseSS("依照HP能力數值連結指定的同類型問題3回合，（連結數：2個，HP20000以上時：3個）（※部分任務無效）//【連結類別】文科、理科");
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx, [{ type: "panelLink", count: 2, turns: 3, cats: ["文", "理"], countIf: { cond: { maxHpAtLeast: 20000 }, count: 3 } }]);
  assert.equal(parseSS("依照攻擊力能力數值連結指定的同類型問題3回合，（連結數：2個，攻擊力25000以上時：3個）//【連結類別】文科、理科").fx[0].countIf.cond.atkAtLeast, 25000);
  const cat = { name: "連", cd: 5, fx: [{ type: "panelLink", count: 3, turns: 2, cats: ["動"] }, { type: "panelSpecial", c1: { atk: 50 }, c2: { atk: 50 }, c3: { atk: 50 }, cats: ["動"], turns: 2 }, { type: "chargeNeighbors", value: 2, cond: { statBoosted: true } }] };
  const run = (c) => { const st = team([{ ...asOnly, ss1: cat }, asOnly]); runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火", cat: c } }); return st; };
  const hit = run("動"), miss = run("文");
  assert.equal(hit.chain, 3, "連 3 題：連鎖 +3"); assert.equal(miss.chain, 1, "沒標連結類別：只算一題");
  assert.equal(hit.answers, 3);
  assert.equal(hit.party[0].charge, 3, "充能依題數"); assert.equal(miss.party[0].charge, 1);
  assert.ok(dealt(hit) > dealt(miss) * 3, "每題各自發動 AS，且每題都吃 +50 加傷（沒標類別那題沒有）");
  runTurn(hit, { ss: [], answer: { color: "火", wrong: true, cat: "動" } }); assert.equal(hit.answers, 3, "答錯：連結不觸發");
  runTurn(hit, { ss: [], answer: { color: "火", cat: "動" } }); assert.equal(hit.team.panelLink, null, "連結 2 回合後結束");
  // 盤面附加效果只發動一次：連 4 題、盤面 +10 連鎖 → 只額外 +10
  const st = team([{ ...asOnly, ss1: { name: "鏈", cd: 5, fx: [{ type: "panelLink", count: 4, turns: 2 }, { type: "panelSpecial", c1: { chain: 10 }, c2: { chain: 10 }, c3: { chain: 10 }, turns: 2 }] } }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } }); assert.equal(st.chain, 4 + 10);
  // 連結數依 HP：滿足條件時 3 題
  const s2 = team([{ ss1: { name: "H", cd: 5, fx: [{ type: "panelLink", count: 2, turns: 2, countIf: { cond: { maxHpAtLeast: 9000 }, count: 3 } }] } }]);
  runTurn(s2, { ss: [{ pos: 1 }], answer: { color: "火" } }); assert.equal(s2.chain, 3);
});

test("k10 引擎：夢境解除的魔法 SS2 的多段加重傷害是累加（4 次 +700、8 次再 +700＝共 +1400）", () => {
  const r = parseSS("無視技能反彈解除敵方全體的防禦、阻隔傷害、屬性吸收，並給予火屬性傷害（效果值：1500），並依照回答文科、理科類別的次數，有不同的效果。//【4次以上】再解除多重反擊、鐵壁防禦，並加重傷害（效果值：700）//【8次以上】再額外解除SS抗性/AS弱化並再加重傷害（效果值：700）");
  assert.equal(r.status, "full", r.rest);
  const at = (k) => { const st = team([{ ss1: { name: "夢", cd: 1, fx: r.fx } }], [{ pos: "中", attr: "火", hp: 1e9 }]); (st.counters ||= {})["cat:文"] = k; runTurn(st, { ss: [{ pos: 1 }], answer: null }); return dealt(st); };
  const [d0, d4, d8] = [at(0), at(4), at(8)];
  assert.ok(Math.abs(d4 / d0 - 2200 / 1500) < 1e-9, "4 次：1500+700"); assert.ok(Math.abs(d8 / d0 - 2900 / 1500) < 1e-9, "8 次：1500+700+700（累加，不是取代）");
});

test("k10 解析＋引擎：能力數值犧牲大魔術——2500×精靈數、依發動時 HP 比例三段（消耗／恢復＋能力數值下降）", () => {
  const T = "無視技能反彈，給予敵方全體雷屬性傷害（效果值：2500×精靈數），並按照本技能發動時HP比例，賦予全體隊友能力數值下降的效果。//【HP超過80%】則消耗全體隊友MAXHP的80%，ATK：-500、HP：-2500//【HP80%以下，超過30%】恢復全體隊友MAXHP70%，ATK：-900、HP：-1500//【HP30％以下】改為賦予自身技能充填的效果（效果值：3），ATK：-1300";
  const r = parseSS(T, { type: "能力數值犧牲大魔術" });
  assert.equal(r.status, "full", r.rest);
  assert.deepEqual(r.fx.at(-1), { type: "damage", target: "all", attrs: ["雷"], pct: 0, perAlive: 2500, ignoreReflect: true });
  const run = (hpFrac) => {
    const st = team([{ ss1: { name: "犧牲", cd: 5, fx: r.fx } }, {}], [{ pos: "中", attr: "無", hp: 1e9 }]);
    st.party.forEach((u) => { u.hp = Math.round(maxHp(st, u) * hpFrac); u.charge = 0; }); st.party[0].charge = 9;
    const mx = maxHp(st, st.party[0]);
    runTurn(st, { ss: [{ pos: 1 }], answer: null }); return { st, mx, u: st.party[0] };
  };
  let o = run(1);
  assert.equal(dealt(o.st), atkOf(o.st, o.u) * 2 * 25, "精靈數 2 × 2500%");
  assert.deepEqual(o.u.statUp, { atk: -500, hp: -2500 }, "HP 超過 80%：能力數值下降"); assert.equal(o.u.hp, 1, "消耗 80% 後 MAXHP 再 −2500，HP 最低留 1");
  o = run(0.5); assert.deepEqual(o.u.statUp, { atk: -900, hp: -1500 }, "80% 以下、超過 30%：恢復 70%"); assert.equal(o.u.hp, o.mx - 1500, "恢復 70% 補滿，再 MAXHP −1500");
  o = run(0.2); assert.deepEqual(o.u.statUp, { atk: -1300, hp: 0 }, "30% 以下：只降 ATK"); assert.equal(o.u.charge, 3, "自身技能充填 3");
  const v = parseSS("無視技能反彈，給予敵方全體水屬性傷害（效果值：2500×精靈數），並賦予全體隊友能力數值下降的效果（攻擊力＆HP：5000），本技能發動時，若自己未處於隊友施加的提升、降低能力數值的狀態，再賦予左方相鄰的精靈技能充填的效果（效果值：3）", { type: "能力數值犧牲大魔術" });
  assert.equal(v.status, "full", v.rest);
  const st = team([{ ss1: { name: "x", cd: 5, fx: [] } }, { ss1: { name: "V", cd: 1, fx: v.fx } }]); st.party.forEach((u) => { u.charge = 0; }); st.party[1].charge = 9;
  runTurn(st, { ss: [{ pos: 2 }], answer: null }); assert.equal(st.party[0].charge, 3, "左方相鄰充填 3"); assert.deepEqual(st.party[1].statUp, { atk: -5000, hp: -5000 });
  const types = JSON.parse(fs.readFileSync(path.join(SIM_ROOT, "data/atk-ss-types.json"), "utf8")); assert.ok(types.includes("能力數值犧牲大魔術"));
});

test("k10 引擎：「將2格問題類型化為X，並賦予A的效果N回合」——N 回合內每題答題都吃效果（不只轉換格），被新的盤面轉換蓋掉就消失", () => {
  const r = parseSS("2回合以內，將2格問題類型化為雷屬性，並賦予增加連鎖數的效果（效果值：3）");
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx.map((f) => f.type), ["panelSpecial", "panelSet"]);
  const swap = parseSS("2回合以內，將2格問題類型化為水屬性").fx;
  const st = team([{ ss1: { name: "轉", cd: 1, fx: r.fx } }, { ss1: { name: "換", cd: 1, fx: swap } }]);
  const chainStep = () => { const c0 = st.chain; return c0; };
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } }); assert.equal(st.chain, 1 + 3, "T1：答的是自然火題（不是轉換格），照樣 +3 連鎖");
  runTurn(st, { ss: [], answer: { color: "火" } }); assert.equal(st.chain, 4 + 1 + 3, "T2：仍在 2 回合內");
  runTurn(st, { ss: [], answer: { color: "火" } }); assert.equal(st.chain, 8 + 1, "T3：效果期間結束，自然題不再吃（轉換格才吃）");
  const s2 = team([{ ss1: { name: "轉", cd: 1, fx: r.fx } }, { ss1: { name: "換", cd: 1, fx: swap } }]);
  runTurn(s2, { ss: [{ pos: 1 }, { pos: 2 }], answer: { color: "火" } }); assert.equal(s2.chain, 1, "同回合後放的盤面轉換蓋掉前一個的附帶效果");
});

test("k10 EX-AS：顏色數量多段「再加重傷害」是增量（500／15 色再 +1000／30 色再 +1500＝共 3000）；問題類型擁有 N 種顏色的也是增量", async () => {
  const { parseExEffect } = await import("../potfx.js");
  const T = "AS範圍轉為全體化且貫穿阻隔傷害，並加重傷害（效果值：500），任務中回答的問題類型的顏色數量為15種顏色以上時再貫穿防禦，加重傷害（效果值：1000），30種顏色以上時又再加重傷害（效果值：1500）";
  const r = parseExEffect(T);
  assert.deepEqual(r.rest, []); assert.equal(r.mods.eff, 500);
  assert.deepEqual(r.mods.when, [{ cond: { colorsTotalAtLeast: 15 }, eff: 1000, pierce: { def: true, block: false, absorb: false } }, { cond: { colorsTotalAtLeast: 30 }, eff: 1500 }]);
  const run = (total) => { const st = exTeam([exCard({ type: "chain", n: 0 }, T)]); (st.counters ||= {}).colorsTotal = total; runTurn(st, ans); return dealt(st); };
  const [d0, d15, d30] = [run(0), run(14), run(29)]; // 這題的 1 色會再加進累計
  assert.ok(Math.abs(d15 / d0 - 1700 / 700) < 1e-9, "15 色：500+1000（分母 700＝AS 本身 200＋加重 500）"); assert.ok(Math.abs(d30 / d0 - 3200 / 700) < 1e-9, "30 色：500+1000+1500＝3000");
  let q = parseExEffect("AS範圍轉為全體化1回合，加重傷害（效果值：300），任務中回答的問題類型的顏色數量為15種顏色以上時又再加重傷害（效果值：1200）");
  assert.deepEqual(q.rest, []); assert.equal(q.mods.eff, 300); assert.deepEqual(q.mods.when, [{ cond: { colorsTotalAtLeast: 15 }, eff: 1200 }]);
  q = parseExEffect("AS範圍轉為全體化，並加重傷害（效果值：500），問題類型擁有3種顏色時又再加重（效果值：1500）");
  assert.deepEqual(q.rest, []); assert.deepEqual(q.mods.when, [{ cond: { colorsAtLeast: 3 }, eff: 1500 }]);
  q = parseExEffect("貫穿防禦、防護牆，並加重傷害（效果值：1000），任務中回答的問題類型的顏色數量為5種顏色以上時再貫穿多層防護，8種顏色以上時又再加重傷害（效果值：700）");
  assert.deepEqual(q.rest, []); assert.equal(q.mods.eff, 1000); assert.deepEqual(q.mods.when.map((w) => w.eff), [undefined, 700]);
  // SS 側：問題類型擁有 2／3 種顏色「又再提升」＝增量
  const s = parseSS("賦予問題類型提升攻擊力的效果（效果值：150），問題類型擁有2種顏色時又再提升（效果值：350），問題類型擁有3種顏色時又再提升（效果值：500）");
  assert.equal(s.status, "full", s.rest); assert.deepEqual(s.fx, [{ type: "panelSpecial", c1: { atk: 150 }, c2: { atk: 500 }, c3: { atk: 1000 } }]);
  const s2 = parseSS("賦予問題類型增加連鎖數及提升攻擊力的效果（效果值：1、50），問題類型擁有2種顏色時又再提升（效果值：2、150），問題類型擁有3種顏色時又再提升（效果值：3、200）");
  assert.equal(s2.status, "full", s2.rest); assert.deepEqual(s2.fx[0].c3, { chain: 6, atk: 400 });
});

test("玩家確認：「提升、降低能力數值狀態」提升或下降都算有狀態（statChanged）", async () => {
  const { parseSS } = await import("../skillfx.js");
  const r = parseSS("無視技能反彈，給予敵方全體雷屬性傷害（效果值：2500×精靈數），並賦予全體隊友能力數值下降的效果（攻擊力＆HP：5000），本技能發動時，若自己未處於隊友施加的提升、降低能力數值的狀態，再賦予左方相鄰的精靈技能充填的效果（效果值：3）");
  assert.ok(r.fx.some((f) => f.type === "chargeSide" && f.cond?.statChanged === false));
});

test("k11 複屬性轉換：自己＋符合的相鄰隊友複屬性換色、到期還原；反轉屬性無效擋下敵方反轉", () => {
  const T = "20回合之內，賦予自己以及「主屬性：火、複屬性：水」相鄰隊友將複屬性轉換為雷屬性的效果，並賦予全體隊友提升能力數值（攻擊力＆HP：4500，上限值：4500）與反轉屬性無效（持續回合數：20）的效果，且再賦予自己技能充填的效果（效果值：3）";
  const r = parseSS(T, "複屬性轉換");
  assert.equal(r.status, "full", r.rest);
  assert.deepEqual(r.fx, [{ type: "subConv", who: { main: "火", sub: "水" }, to: "雷", turns: 20 }, { type: "statUp", value: 4500, cap: 4500 }, { type: "swapImmune", turns: 20 }, { type: "chargeSelf", value: 3 }]);
  const r2 = parseSS("20回合之內，賦予自己及「主屬性：水、複屬性：雷」的鄰近隊友將複屬性轉換為闇屬性的效果，並賦予全體隊友無防禦（持續回合數：20）和反轉屬性無效（持續回合數：20）的效果，且再賦予自己技能充填的效果（效果值：3）//【貫穿對象】防禦、多重式物理反擊", "複屬性轉換");
  assert.equal(r2.status, "full", r2.rest); assert.deepEqual(r2.fx.map((f) => f.type), ["noDef", "subConv", "swapImmune", "chargeSelf"]);
  const sub = (b) => team([{ attr: ["水", "火"] }, { attr: ["火", "水"], ss1: { name: "換", cd: 1, fx: [{ type: "subConv", who: { main: "火", sub: "水" }, to: "雷", turns: 2 }, ...b] } }, { attr: ["火", "水"] }, { attr: ["火", "水"] }], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "swapAttr", turns: 5 }]] }]);
  const at = (st) => st.party.map((u) => u.attrs.join(""));
  const st = sub([]); // 沒有無效：轉換後才被敵方反轉；轉換到期時反轉中的卡真正的複屬性換回水
  runTurn(st, { ss: [{ pos: 2 }], answer: null });
  assert.deepEqual(at(st), ["火水", "雷火", "雷火", "水火"], "自己＋右鄰（火水）轉成雷複屬性（再被反轉）；左鄰（水火）與不相鄰的第 4 位不受影響");
  runTurn(st, { ss: [], answer: null });
  assert.deepEqual(at(st), ["火水", "水火", "水火", "水火"]);
  const st2 = sub([{ type: "swapImmune", turns: 3 }]);
  runTurn(st2, { ss: [{ pos: 2 }], answer: null });
  assert.deepEqual(at(st2), ["水火", "火雷", "火雷", "火水"]);
  assert.ok(st2.party.every((u) => !u.swap) && st2.log.some((l) => /被「反轉屬性無效」擋下/.test(l.msg)));
  runTurn(st2, { ss: [], answer: null });
  assert.deepEqual(at(st2), ["水火", "火水", "火水", "火水"], "轉換到期還原；無效期間內沒人被反轉");
});

// ---------- K15：最後一擊增加使用次數／累積追加傷害量／掩護比例／鄰近同屬性／奇襲遞減 ----------
test("k15-13 刃滅大魔術：只可使用 N 次，打死幾隻就加回幾次（剩餘次數上限 5）", () => {
  const T = "對敵方全體造成雷屬性傷害（任務中只可使用2次）（效果值：30000），再依照以此技能給予敵方最後一擊的次數增加技能可使用的次數（每1名1次，保留次數上限：5次）；若HP在30％以下，則對敵方全體造成雷屬性傷害（效果值：40000）";
  const r = parseSS(T, { type: "刃滅大魔術" });
  assert.equal(r.status, "full", r.rest);
  assert.deepEqual(norm(r.fx), [{ type: "damage", attrs: ["雷"], pct: 30000, alt: { cond: { hpBelow: 30 }, pct: 40000 } }, { type: "ssLimit", max: 2, refund: { per: 1, cap: 5 } }]);
  assert.equal(r.fx[0].target, "all");
  const uses = (enemies, cap, tries) => {
    const fx = [{ type: "damage", target: "all", attrs: ["火"], pct: 1000, hits: 1 }, { type: "ssLimit", max: 1, refund: { per: 1, cap } }];
    const st = team([{ ss1: { name: "換", cd: 1, fx } }], enemies);
    for (let i = 0; i < tries; i++) { st.party[0].charge = 9; runTurn(st, { ss: [{ pos: 1 }], answer: null }); }
    return st.party[0];
  };
  const big = { pos: "右", attr: "雷", hp: 1e9 };
  let u = uses([{ pos: "左", attr: "雷", hp: 1 }, { pos: "中", attr: "雷", hp: 1 }, big], 5, 6);
  assert.equal(u.ssUses["換"], 3, "第 1 次打死 2 隻 → 再 2 次，共 3 次；第 4 次起被擋");
  u = uses([{ pos: "左", attr: "雷", hp: 1 }, { pos: "中", attr: "雷", hp: 1 }, { pos: "右", attr: "雷", hp: 1 }, { pos: "後", attr: "雷", hp: 1e9 }], 2, 1);
  assert.equal(u.ssBonus["換"], 2, "打死 3 隻但剩餘次數上限 2");
});

test("k15-14 答題攻擊累積追加傷害量：asDamage 的效果值那一段累計到 extraDmg，AS／SS 的分段加成吃得到", () => {
  const A = "提升給予敵方單體的傷害（效果值：100），答題攻擊所給予的累積追加傷害量達100萬以上時又再提升（效果值：900）";
  const r = parseAS(A);
  assert.equal(r.status, "full", r.rest);
  assert.deepEqual(norm(r.fx), [{ type: "asDamage", target: "single", eff: 100, extra: [{ cond: { counterAtLeast: { k: "extraDmg", n: 1e6 } }, eff: 900 }] }]);
  const r2 = parseAS("依照答題攻擊所給予的累積追加傷害量提升給予雷屬性敵方單體的特效傷害（效果值：800、200萬以上：1900），並依照給予敵方的傷害進行回復（效果值：15）");
  assert.equal(r2.status, "full", r2.rest); assert.deepEqual(r2.fx[0].extra, [{ cond: { counterAtLeast: { k: "extraDmg", n: 2e6 } }, eff: 1100 }]); assert.deepEqual(r2.fx[0].onlyAttr, { attrs: ["雷"] }); assert.equal(r2.fx[0].lifesteal, 15);
  const st = team([{ as1: { fx: r.fx } }]);
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.ok(Math.abs(st.counters.extraDmg - dealt(st) / 2) < 1, "效果值 100 ＝ 100（基礎）＋100（加重）→ 追加傷害占一半");
  const hi = team([{ as1: { fx: r.fx } }]); hi.counters = { extraDmg: 2e6 };
  runTurn(hi, { ss: [], answer: { color: "火" } });
  assert.ok(Math.abs(dealt(hi) / dealt(st) - 1100 / 200) < 1e-9, "累積達 100 萬：效果值 100→1000，倍率 (100+1000)/(100+100)");
  // SS：死中活擊斬「累積追加傷害量未滿 N 萬時敵人 HP 必定剩 1」
  const D = parseSS("無視技能反彈給予敵方全體水屬性傷害（效果值：自己的MAXHP-自己的現在HP、下限值：1、上限值：15000），答題攻擊所給予的累積追加傷害量未滿500萬時敵人HP必定剩1（並不會因為使用特殊技能而重置累積值）", { type: "死中活擊斬" });
  assert.equal(D.status, "full", D.rest); assert.equal(D.fx[0].leaveOneExtra, 5e6);
  const kill = (extra) => { const st2 = team([{ ss1: { name: "斬", cd: 1, fx: [{ type: "damage", target: "all", attrs: ["火"], pct: 1e6, hits: 1, leaveOneExtra: 5e6 }] } }], [{ pos: "中", attr: "光", hp: 1000 }]); st2.counters = { extraDmg: extra }; runTurn(st2, { ss: [{ pos: 1 }], answer: null }); return st2.enemies[0]; };
  assert.equal(kill(0).hp, 1, "未滿 500 萬：留 1 滴血"); assert.ok(kill(6e6).dead, "累積滿 500 萬：打得死");
  // SS：爆擊機率分段、連結問題每題加傷分段
  const C = parseSS("每回合消耗自己MAXHP的15%，並賦予自己提升傷害的效果6回合（效果值：900），且依照答題攻擊所給予的累積追加傷害量使爆擊的機率產生變動（效果值：5，200萬以上：15、400萬以上：30）", { type: "提昇(自身)" });
  assert.equal(C.status, "full", C.rest); const cb = C.fx.find((f) => f.type === "atkBuff"); assert.equal(cb.crit, 5); assert.deepEqual(cb.critExtra.map((x) => x.value), [10, 15]);
  const L = parseSS("連結4個同屬性問題5回合，每1題回答正確時，依照答題攻擊所給予的累積追加傷害量使提升的傷害更高（效果值：5、100萬以上：10、200萬以上：20）", { type: "生成問題屬性連結" });
  assert.equal(L.status, "full", L.rest); assert.deepEqual(L.fx[0].atkTiers.map((x) => x.atk), [10, 20]);
  const link = (extra) => { const s = team([{ ss1: { name: "連", cd: 1, fx: L.fx }, as1: asOnly.as1 }]); s.counters = { extraDmg: extra }; runTurn(s, { ss: [{ pos: 1 }], answer: { color: "火" } }); return dealt(s); };
  assert.ok(Math.abs(link(1.5e6) / link(0) - 210 / 205) < 1e-9, "累積 150 萬：每題加傷 5→10（AS 效果值 100 ＋加傷）");
  // 統御戰爭的王者聖盃：依最後一擊次數全員充填（不再留 rest）
  const K = parseSS("給予敵方全體雷屬性傷害（效果值：100），並依照答題攻擊所給予的累積追加傷害量再加重傷害（上限值：60萬追加傷害9000），再依照給予敵方最後一擊的次數賦予全體隊友（包含自己）技能充填效果（效果值：1）（上限：5階段）", { type: "蓄積解放大魔術‧破(全體)" });
  assert.equal(K.status, "full", K.rest); assert.deepEqual(K.fx.map((f) => f.type), ["damage", "chargePerKill"]); assert.deepEqual(K.fx[0].byCounter, [{ counter: "extraDmg", cap: 6e5, max: 9000 }]);
});

test("k15-15 掩護比例：「將來自隊友的傷害變化為 7% 的比例傷害」＝隊友技能 HP 代價每次最多扣 MAXHP 7%（當題）", () => {
  const T = "提升火屬性全體隊友的攻擊力（效果值：90）。減輕全體隊友的全屬性傷害（效果值：10），並回復火屬性全體隊友的HP（效果值：10），且將來自隊友的傷害變化為7%的比例傷害（低於7%傷害時無變化）";
  const r = parseAS(T, { type: "強化複屬性攻擊・掩護" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx.find((f) => f.type === "asCover"), { type: "asCover", pct: 7 });
  const w = parseAS("減輕水屬性全體隊友的全屬性傷害（效果值：5），水屬性全體隊友來自隊友的傷害變化為10％的比例傷害（低於10％傷害時無變化）");
  assert.deepEqual(w.fx.find((f) => f.type === "asCover"), { type: "asCover", pct: 10, filter: { attrs: ["水"] } });
  const loss = (cover, cost) => { const st = team([{ as1: { fx: [...cover, { type: "asTeamCost", pct: cost }] } }, {}]); runTurn(st, { ss: [], answer: { color: "火" } }); return st.party.map((u) => +(1 - u.hp / maxHp(st, u)).toFixed(6)); };
  assert.deepEqual(loss([], 10), [0.1, 0.1], "沒有掩護：扣 10%");
  assert.deepEqual(loss([{ type: "asCover", pct: 7 }], 10), [0.07, 0.07], "比例化：每次最多 7%");
  assert.deepEqual(loss([{ type: "asCover", pct: 7 }], 5), [0.05, 0.05], "本來就低於 7%：無變化");
});

test("k15-16 鄰近 2 名隊友主複屬性與自己完全相同：強化攻擊 ×3、右方隊友 AS ×0.1、左方充填、發動 2 次 AS", () => {
  const T = "提升全體隊友的攻擊力（效果值：50），擁有複屬性的精靈又再提升（效果值：60）。鄰近的2名隊友的主、複屬性與自己完全相同時，提升自己的複屬性強化攻擊倍率（效果值：3倍），降低右方相鄰隊友的答題攻擊倍率（效果值：0.1倍），再賦予左方相鄰隊友技能充填的效果（效果值：1）（技能充填效果可重複）";
  const r = parseAS(T, { type: "強化複屬性攻擊・整合（強化複屬性攻擊）" });
  assert.equal(r.status, "full", r.rest);
  const NB = { neighborsSame: true };
  assert.deepEqual(r.fx.filter((f) => f.cond), [{ type: "asTeamBuffMult", k: 3, cond: NB }, { type: "asRightNeighborMult", value: 0.1, cond: NB }, { type: "asChargeLeft", value: 1, cond: NB }]);
  const R = parseAS("依照回答的問題類型的顏色總數量提升給予敵方單體的傷害（上限值：15種顏色1850），鄰近的2名隊友的主、複屬性與自己完全相同時發動2次AS。對敵方進行連續攻擊（效果值：3次，處於複屬性封印狀態時：6次）", { type: "問題類型屬性次數攻擊・連擊" });
  assert.equal(R.status, "full", R.rest); assert.deepEqual(R.fx.find((f) => f.type === "asRepeat"), { type: "asRepeat", times: 2, cond: NB }); assert.equal(R.fx[0].hits, 3); assert.deepEqual(R.fx[0].hitsIf, { cond: { subSeal: true }, hits: 6 });
  const fxMid = (mult) => [{ type: "asTeamBuff", value: 50 }, ...(mult ? [{ type: "asTeamBuffMult", k: 3, cond: NB }] : []), { type: "asRightNeighborMult", value: 0.1, cond: NB }, { type: "asChargeLeft", value: 1, cond: NB }];
  const run = (right, mult) => { const st = team([{ attr: ["火", "水"], ss1: { name: "充", cd: 5, fx: [] } }, { attr: ["火", "水"], as1: { fx: fxMid(mult) } }, { attr: right, ...asOnly }], [{ pos: "中", attr: "光", hp: 1e9 }]); st.party.forEach((u) => { u.charge = 0; }); runTurn(st, { ss: [], answer: { color: "火" } }); return st; };
  const same = run(["火", "水"], true), diff = run(["火", "雷"], true), base = run(["火", "水"], false);
  assert.equal(same.party[0].charge - diff.party[0].charge, 1, "左方相鄰隊友充填 +1（條件成立才有）");
  assert.ok(Math.abs(dealt(same) / dealt(base) - 350 / 250) < 1e-9, "強化攻擊 50 ×3＝150（右方 AS 效果值 100＋150 對 100＋50）");
  assert.ok(Math.abs(dealt(same) / dealt(diff) - 0.1 * 350 / 250) < 1e-9, "條件成立：右方相鄰隊友 AS ×0.1、強化 ×3；不成立：都不變");
  const rep = (right) => { const st = team([{ attr: ["火", "水"] }, { attr: ["火", "水"], as1: { fx: [...asOnly.as1.fx, { type: "asRepeat", times: 2, cond: NB }] } }, { attr: right }]); runTurn(st, { ss: [], answer: { color: "火" } }); return dealt(st); };
  assert.ok(Math.abs(rep(["火", "水"]) / rep(["火", "雷"]) - 2) < 1e-9, "條件成立：AS 發動 2 次");
  const st = team([{ attr: ["火", "水"] }, { attr: ["火", "水"] }, { attr: ["火", "水"] }]);
  assert.ok(condOK(st, st.party[1], NB) && !condOK(st, st.party[0], NB) && !condOK(st, st.party[2], NB), "邊上的精靈沒有 2 名相鄰隊友");
});

test("k15-17 奇襲大魔術：自己以外的隊友每次發動攻擊 SS，效果值 ×(1−1/20)，最多 50 次", () => {
  const T = "無視技能反彈，依照特殊技能的使用次數給予敵方全體光屬性傷害（效果值：6500，15次以上：8000，30次以上：9500），自己以外的隊友精靈每次發動攻擊特殊技能時，效果值依照減少值下降（減少值：現在效果值的1/20，減少次數：50次為止），攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象";
  const r = parseSS(T, { type: "奇襲大魔術" });
  assert.equal(r.status, "full", r.rest); assert.deepEqual(r.fx[0].allyDecay, { factor: 0.95, times: 50 });
  const r2 = parseSS("無視技能反彈，依照特殊技能的使用次數給予敵方全體水屬性傷害（效果值：5000，15次以上：6500，30次以上：8000），自己以外的隊友精靈每次發動攻擊特殊技能時，效果值依照減少值下降（減少值：現在效果值的1/20，減少次數：50次為止）（攻擊特殊技能以技能列表的攻擊（單體）與攻擊（全體）為對象）", { type: "奇襲大魔術" });
  assert.equal(r2.status, "full", r2.rest); assert.deepEqual(r2.fx[0].allyDecay, { factor: 0.95, times: 50 });
  const hit = (n) => { const st = team([{ ss1: { name: "奇", cd: 1, fx: [{ type: "damage", target: "all", attrs: ["火"], pct: 1000, hits: 1, allyDecay: { factor: 0.95, times: 50 } }] } }]); st.party[0].allyAtkSS = n; runTurn(st, { ss: [{ pos: 1 }], answer: null }); return dealt(st); };
  assert.ok(Math.abs(hit(2) / hit(0) - 0.95 ** 2) < 1e-9 && Math.abs(hit(80) / hit(0) - 0.95 ** 50) < 1e-9, "每次 ×0.95，50 次為止");
});

// ---------- K14：5-2 敵技（盤面自傷／AS 特殊變化）＋規則確認 ----------
const k14Foe = (cycle, extra = {}) => ({ pos: "中", attr: "雷", hp: 1e9, cycle, ...extra });
const k14Panel = { type: "panelChange", colors: "ALL", turns: 99, selfDmgPct: 50 };
const k14Hp = (st) => st.party.map((u) => Math.round(u.hp / maxHp(st, u) * 100));
test("k14 敵方盤面「ALL 屬性化＋自傷 50」：下一題答完全員扣 MAXHP 50%；掩護擋、可致死、起死回生照常；我方盤面轉換蓋掉就不扣", () => {
  const mk = () => { const st = team([{}, {}], [k14Foe([[k14Panel], []])]); runTurn(st, { ss: [], answer: { color: "火" } }); return st; }; // T1 末敵方行動設盤面
  let st = mk();
  assert.equal(st.panel.selfDmg.pct, 50); assert.equal(st.panel.turns, 99, "沒寫回合數的敵技 99 回合（行動當回合結束先扣 1，剩 99 蓋到下一題起）");
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.deepEqual(k14Hp(st), [50, 50]);
  const ev = st.events.filter((e) => e.kind === "damage" && /敵方盤面/.test(e.cause || ""));
  assert.equal(ev.length, 2); assert.equal(ev[0].cause, "敵方盤面（敵中 盤面 ALL 屬性化）");
  st = mk(); st.party[0].hp = maxHp(st, st.party[0]) * 0.4; // 致死：沒有起死回生就倒下
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.ok(st.party[0].dead && !st.party[1].dead);
  st = mk(); st.party[0].hp = maxHp(st, st.party[0]) * 0.4; st.team.guts = { pct: 30, turns: 2 }; // 有起死回生就觸發
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.ok(!st.party[0].dead && k14Hp(st)[0] === 30);
  st = mk(); st.team.covers = [{ unit: st.party[0], value: 1000, turns: 3 }]; // 掩護上限
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.deepEqual(k14Hp(st), [90, 50]);
  st = mk(); st.party[0].charge = 9; st.party[0].card.ss1 = { name: "換盤", cd: 1, fx: [{ type: "panelSet", colors: ["火"], turns: 0 }] }; // 我方盤面轉換覆蓋
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.deepEqual(k14Hp(st), [100, 100]); assert.ok(!st.panel?.selfDmg);
});
test("k14 敵方 AS 特殊變化：3 秒以上傷害降低、4 秒以上複屬性封印（僅當題）、5 秒以上減連鎖、7 秒以上消耗 MAXHP", () => {
  const tiers = [{ sec: 3, effDown: 500 }, { sec: 4, subSeal: true }, { sec: 5, chainDown: 10 }, { sec: 7, hpPct: 20 }];
  const asWater = { attr: ["火", "水"], as1: { fx: parseAS("提升給予敵方單體的傷害（效果值：1000）").fx } };
  const mk = () => { const st = team([asWater], [k14Foe([], { preemptive: [{ type: "asSpecial", turns: 99, tiers }] })]); st.chain = 20; return st; };
  const run = (st, time, color = "水") => { const d0 = dealt(st); runTurn(st, { ss: [], answer: { color, time } }); return dealt(st) - d0; };
  let st = mk(); assert.ok(run(st, 2) > 0 && st.chain === 21 && k14Hp(st)[0] === 100, "答得快：沒有任何效果");
  st = mk(); assert.equal(run(st, 5), 0, "4 秒以上：複屬性封印，只認主屬性（火），答水題 AS 不發動");
  assert.ok(run(st, 2) > 0, "封印只限當題：下一題答得快 AS 照常");
  st = mk(); assert.equal(run(st, 8), 0, "傷害 −500 後仍被封印，無傷害"); assert.equal(st.chain, 11, "5 秒以上減 10 連鎖（再 +1 答對）"); assert.equal(k14Hp(st)[0], 80, "7 秒以上消耗 MAXHP 20%");
  assert.ok(st.team.asEffDown === 500);
  st = mk(); assert.ok(run(st, 8, "火") > 0, "主屬性顏色不受複屬性封印影響");
});
test("k14 stagewiki：變換盤面 ALL＋自傷、AS特殊變化（含複封）可寫回／讀入，維基招式可匯入", async () => {
  const { fmtAction, parseAction, skillToAction, templates } = await import("../stagewiki.js");
  for (const a of [k14Panel, { type: "asSpecial", turns: 99, tiers: [{ sec: 3, effDown: 500 }, { sec: 4, subSeal: true }, { sec: 5, chainDown: 10 }, { sec: 7, hpPct: 20 }] }]) assert.deepEqual(parseAction(fmtAction(a)), a, fmtAction(a));
  const wk = (s) => skillToAction(templates(s).list[0], {});
  assert.deepEqual(wk("{{Monster/Skill|變換問題類型|ALL|自傷50}}"), { type: "panelChange", colors: "ALL", selfDmgPct: 50 });
  assert.deepEqual(wk("{{Monster/Skill|AS特殊變化|3秒以上：傷害降低（效果值：500）|4秒以上：複屬性封印|5秒以上：減少連鎖數（效果值：10）|7秒以上：消耗HP（效果值：20）}}").tiers, [{ sec: 3, effDown: 500 }, { sec: 4, subSeal: true }, { sec: 5, chainDown: 10 }, { sec: 7, hpPct: 20 }]);
});
test("k14 規則：單色卡被複屬性轉換＝多一個複屬性；詛咒解除、變身都讓轉換消失；提升能力數值永久", () => {
  const sc = { type: "subConv", who: { main: "火" }, to: "雷", turns: 5 };
  let st = team([{ ss1: { name: "換", cd: 1, fx: [sc] } }], [k14Foe([[], [{ type: "curse", mode: "dispel" }]])]);
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.deepEqual(st.party[0].attrs, ["火", "雷"], "單色卡多一個複屬性");
  runTurn(st, { ss: [], answer: null });
  assert.deepEqual(st.party[0].attrs, ["火"], "詛咒解除也解除複屬性轉換");
  st = team([{ ss1: { name: "換", cd: 1, fx: [sc] }, lPotentials: [{ fx: [{ type: "transform" }] }], form2: { id: 9, name: "二", attr: ["火"], base: { hp: 10000, atk: 10000 }, potentials: [] } }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.deepEqual(st.party[0].attrs, ["火", "雷"]);
  st.party[0].inL = true;
  toggleTransform(st, 1);
  assert.deepEqual(st.party[0].attrs, ["火"], "變身時轉換消失");
  st = team([{ ss1: { name: "強", cd: 1, fx: [{ type: "statUp", value: 1000, cap: 5000 }] } }]);
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  for (let i = 0; i < 6; i++) runTurn(st, { ss: [], answer: null });
  assert.equal(st.party[0].statUp.atk, 1000, "提升能力數值沒有回合限制");
});
test("k14 連鎖數反擊：隊友得到的反擊持續回合＝連鎖數反擊剩餘的持續回合（不是 1 回合）", () => {
  const st = team([{}], [k14Foe([[{ type: "chainDown", value: 3 }]])]);
  st.team.chainCounterTurns = 4; st.team.chainCounterEff = 10;
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.equal(st.party[0].counter.turns, 4, "敵方行動給 剩餘 4＋1，回合結束扣 1");
});
test("k14 EX-AS 復活「HP20%以下時：M」：受致命傷前 HP 在 20% 以下改用 M", async () => {
  const { parseExEffect } = await import("../potfx.js");
  const r = parseExEffect("【持續回合數：3回合】全體隊友對敵方的行動進行反擊（效果值：1000）。使遭受致命傷害的隊友精靈復活（僅限一次）（效果值：60，HP20%以下時：100）");
  assert.deepEqual(r.items.find((x) => x.k === "guts"), { k: "guts", pct: 60, low: 100 });
  const hit = (hp0) => { const st = team([{}, {}], [k14Foe([[{ type: "attackAll", dmg: 1e6 }]])]); st.team.guts = { pct: 60, low: 100, turns: 3, exas: true }; st.party[0].hp = hp0; runTurn(st, { ss: [], answer: null }); return k14Hp(st)[0]; };
  assert.equal(hit(1500), 100, "HP 15%：改用 M");
  assert.equal(hit(5000), 60, "HP 50%：用 N");
});
test("k14 使強制前進失效結晶：只有帶結晶的那一位不受影響；純屬性強化 HP 低的追加不超出上限；回復一位隊友預設回復施放者", () => {
  const st = team([{}, {}], [k14Foe([[{ type: "deathClock", turns: 3 }, { type: "forceAdvance", turns: 3 }]])]);
  st.party[0].immune.add("forceAdvance");
  runTurn(st, { ss: [], answer: null });
  assert.ok(!st.party[0].dead && st.party[1].dead, "強制前進讓死亡秒針立刻到，但只有 2 號中招");
  const su = { type: "statUp", who: { pure: "火" }, atk: 3000, hp: 3000, scale: "pure", cap: 5000, extra: [{ cond: { hpBelow: 20 }, atk: 2000, hp: 2000 }] };
  const s2 = team([{ ss1: { name: "強", cd: 1, fx: [su] } }]); s2.party[0].hp = 1000;
  runTurn(s2, { ss: [{ pos: 1 }], answer: null });
  assert.ok(s2.party[0].statUp.atk <= 5000 && s2.party[0].statUp.hp <= 5000, "加完 clamp 到上限");
  const s3 = team([{ ss1: { name: "回", cd: 1, fx: [{ type: "heal", pct: 100, one: true }] } }, {}]);
  s3.party[0].hp = 9000; s3.party[1].hp = 1000;
  runTurn(s3, { ss: [{ pos: 1 }], answer: null });
  assert.ok(s3.party[0].hp > 9000 && s3.party[1].hp < 2000, "沒指定對象＝回復施放者自己");
});
