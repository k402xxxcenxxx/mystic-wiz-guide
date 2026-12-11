// 2026-12-11 第五批：規則（維基原文）＋引擎案例。推測處在 skillfx.js／engine.js 的註解標了「推測」。
import test from "node:test";
import assert from "node:assert/strict";
import { parseAS, parseSS, parseEX } from "../skillfx.js";
import { buildParty, startBattle, runTurn, maxHp } from "../engine.js";
import { parsePotential as P } from "../potfx.js";

const card = (o = {}) => ({ name: "x", short: "x", attr: ["火"], base: { hp: 100000, atk: 10000 }, potentials: [], lPotentials: [],
  as1: { fx: [{ type: "asDamage", target: "single", eff: 0 }] }, as2: { fx: [] }, ss1: { cd: 1, fx: [] }, ss2: { cd: 99, fx: [] }, ...o });
const mk = (cards, enemies = [{ pos: "左", hp: 1e12, attr: "火" }], rules = {}) => {
  const st = buildParty({ team: Object.keys(cards).map((c) => ({ card: c })) }, { cards, crystals: {} }, { normalAttackEff: 0, rand: 1, ...rules });
  startBattle(st, { enemies }, 1);
  return st;
};
const castSS = (st, fx, i = 0) => { st.party[i].card.ss1 = { cd: 1, fx }; st.party[i].charge = 1; runTurn(st, { ss: [{ pos: i + 1 }], answer: null }); };

test("SS：逐漸回復＋提升攻擊力（塔3原文）", () => {
  let r = parseSS("逐漸回復全體隊友的HP4回合，並賦予提升攻擊力的效果（效果值：15、100）（發動中無法行動）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "regen", pct: 15, turns: 4 }, { type: "atkBuff", value: 100, turns: 4 }, { type: "selfSeal", turns: 4 }]);
  r = parseSS("逐漸回復全體隊友的HP4回合，並賦予提升攻擊力的效果（效果值：15、100）");
  assert.equal(r.status, "full");
  assert.deepEqual(r.fx, [{ type: "regen", pct: 15, turns: 4 }, { type: "atkBuff", value: 100, turns: 4 }]);
});
test("引擎：regen 每回合回復 floor(MAXHP×%)（塔3實測 1034/1434/1491/1502/1412，共 4 回合）", () => {
  const hps = [6895, 9565, 9945, 10015, 9415], want = [1034, 1434, 1491, 1502, 1412];
  const st = mk(Object.fromEntries(hps.map((h, i) => ["c" + i, card({ base: { hp: h - 200, atk: 1000 } })])));
  st.party.forEach((u) => { u.hp = 1; });
  const mh = st.party.map((u) => maxHp(st, u)); assert.deepEqual(mh, hps); // 引擎 MAXHP＝base+200
  castSS(st, [{ type: "regen", pct: 15, turns: 4 }]);
  assert.deepEqual(st.party.map((u, i) => u.hp - 1 - 0), st.party.map((u, i) => Math.floor(mh[i] * 0.15)));
  assert.deepEqual(st.party.map((u) => u.hp - 1), want);
  for (let k = 0; k < 3; k++) runTurn(st, { answer: null });
  assert.deepEqual(st.party.map((u) => u.hp - 1), want.map((w) => w * 4));
  runTurn(st, { answer: null });
  assert.deepEqual(st.party.map((u) => u.hp - 1), want.map((w) => w * 4), "第 5 回合不再回復");
});

// ---------- 解析：原文 → fx ----------
const R5 = [
  [parseAS, "提升火、雷屬性全體隊友的攻擊力（效果值：30），種族為神族、戰士時又再提升（效果值：50）", (r) => assert.deepEqual(r.fx[0].raceBonus, { races: ["神族", "戰士"], eff: 50 })],
  [parseAS, "種族為魔族、術士的精靈越多，提升水屬性全體隊友的攻擊力（效果值：90）（上限：5階段）", (r) => assert.deepEqual(r.fx[0].perCount, [{ races: ["魔族", "術士"], eff: 90 }])],
  [parseAS, "種族為魔族以外的精靈越多，提升給予敵方全體的傷害（效果值：60）（上限：5階段）", (r) => assert.equal(r.fx[0].perCount[0].except, true)],
  [parseAS, "種族為神族、術士的精靈越多，連續攻擊敵方單體3次（效果值：200）（上限：5階段）", (r) => assert.equal(r.fx[0].hits, 3)],
  [parseAS, "減輕10%全屬性傷害。給予敵方全體傷害（效果值：200），種族為鬥士的精靈越多則再加重傷害（效果值：50）（上限：5階段）", (r) => assert.equal(r.fx[0].perCount[0].eff, 50)],
  [parseAS, "提升魔族隊友的攻擊力（效果值：60）", (r) => assert.deepEqual(r.fx[0].who, { races: ["魔族"] })],
  [parseAS, "提升術士與龍族隊友的攻擊力（效果值：100）", (r) => assert.deepEqual(r.fx[0].who, { races: ["術士", "龍族"] })],
  [parseAS, "提升種族為神族的全體隊友的攻擊力（效果值：50）", (r) => assert.deepEqual(r.fx[0].who, { races: ["神族"] })],
  [parseAS, "對敵方全體發動分散攻擊（效果值：400），並提升給予種族為物質之敵人的特效傷害（效果值：900）", (r) => assert.deepEqual(r.fx[0].raceSpecial, { races: ["物質"], eff: 900 })],
  [parseAS, "提升給予種族為魔族、天使以外之敵方的特效傷害（效果值：600）", (r) => assert.equal(r.fx[0].raceSpecial.except, true)],
  [parseAS, "提升給予光屬性敵方的特效傷害（效果值：500）", (r) => assert.deepEqual(r.fx[0].special, { attrs: ["光"], eff: 500 })],
  [parseAS, "連續攻擊敵方單體3次（效果值：100，HP50%以上時：800）", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { hpAbove: 50 }, eff: 700 }])],
  [parseAS, "回復全體隊友的HP（效果值：10，HP60%以下時：15，HP40%以下時：25）", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { hpBelow: 60 }, eff: 5 }, { cond: { hpBelow: 40 }, eff: 10 }])],
  [parseAS, "依照連鎖數提升火屬性全體隊友的攻擊力（效果值：130，10ch以上：220）", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { chainAtLeast: 10 }, eff: 90 }])],
  [parseAS, "依照累計承受傷害次數提升給予敵方單體的傷害（上限值：40次1500）", (r) => assert.deepEqual(r.fx[0].byCounter, { counter: "hitsTaken", cap: 40, max: 1500 })],
  [parseAS, "依照回答的問題類型的顏色總數量加重傷害（上限值：30種顏色3000）", (r) => assert.equal(r.fx[0].byCounter.counter, "colorsTotal")],
  [parseAS, "給予敵方單體6次連續攻擊（效果值：100）", (r) => assert.equal(r.fx[0].hits, 6)],
  [parseAS, "對敵方單體進行3次連續攻擊（效果值：50），20連鎖時則連續攻擊6次，並提升連擊傷害（效果值：1400），40連鎖時則連續攻擊9次，再提升連擊傷害（效果值：1500）", (r) => assert.deepEqual(r.fx[0].hitsAlt.map((a) => a.hits), [6, 9])],
  [parseAS, "提升給予敵方單體的傷害（效果值：100），20連鎖時又再提升（效果值：1400），並依照給予敵方的傷害回復HP（效果值：20）", (r) => assert.equal(r.fx[0].lifesteal, 20)],
  [parseAS, "對水屬性以外的敵方單體發動特效3連擊（效果值：700）", (r) => assert.deepEqual(r.fx[0].onlyAttr, { attrs: ["水"], except: true })],
  [parseAS, "依照連鎖數對水屬性以外的敵方單體發動特效3連擊（效果值：1000，10ch以上：1500、20ch以上：2150）", (r) => assert.equal(r.fx[0].extra.length, 2)],
  [parseAS, "提升雷屬性隊友攻擊力（效果值：50）", (r) => assert.equal(r.fx[0].value, 50)],
  [parseAS, "回復全體隊友的HP（效果值：14），問題類型擁有2種顏色時回復更多（效果值：4），擁有3種顏色時追加回復（效果值：10）", (r) => assert.equal(r.fx[0].extra[1].eff, 10)],
  [parseAS, "回復全屬性隊友的HP（效果值：10），若種族為妖精回復更多（效果值：6）", (r) => assert.equal(r.fx[0].raceBonus.eff, 6)],
  [parseSS, "無視技能反彈解除敵方全體的物理反擊，並給予火屬性傷害（效果值：300）；剩餘HP在20%以下時又再解除技能反彈，並加重傷害（效果值：600）", (r) => { assert.equal(r.fx.find((f) => f.type === "damage").pct, 300); assert.deepEqual(r.fx.find((f) => f.type === "damage").alt, { cond: { hpBelow: 20 }, pct: 900 }); }],
  [parseSS, "提升水屬性全體隊友的攻擊力4回合（效果值：100），種族為戰士、天使時又再提升（效果值：350）", (r) => assert.deepEqual(r.fx[0].raceBonus, { races: ["戰士", "天使"], eff: 350 })],
  [parseSS, "將問題類型化為光屬性，並賦予AS倍率強化的效果（效果值：1.2倍）", (r) => assert.equal(r.fx.find((f) => f.type === "asMult").flat, true)],
  [parseSS, "無視技能反彈給予敵方全體水屬性傷害（效果值：250），自身處於中毒狀態時再加重傷害（效果值：4750）", (r) => assert.deepEqual(r.fx[0].alt, { cond: { poisoned: true }, pct: 5000 })],
  [parseSS, "無視技能反射，解除敵方單體的物理反擊", (r) => assert.equal(r.fx[0].single, true)],
  [parseSS, "無視技能反彈給予敵方全體雷屬性傷害（效果值：100），再使敵方的防禦力弱化2回合（效果值：120）", (r) => assert.equal(r.fx.find((f) => f.type === "attrWeaken").value, 120)],
  [parseAS, "依照回答的問題類型的顏色總數量回復全體隊友的HP（效果值：12、15種顏色以上：34）", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { counterAtLeast: { colorsTotal: 15 } }, eff: 22 }])],
  [parseAS, "連續攻擊敵方單體5次（效果值：100），發動的AS數量為30個以上時再提升連擊傷害（效果值：700）", (r) => { assert.equal(r.fx.length, 1); assert.deepEqual(r.fx[0].extra, [{ cond: { counterAtLeast: { asHits: 30 } }, eff: 700 }]); }],
  [parseAS, "5連鎖時提升傷害（效果值：350）", (r) => assert.deepEqual(r.fx[0].cond, { chainAtLeast: 5 })],
  [parseAS, "給予水屬性敵方單體傷害（效果值：125），剩餘HP在80%以上時再加重傷害（效果值：125）", (r) => { assert.equal(r.fx.length, 1); assert.equal(r.fx[0].onlyAttr.attrs[0], "水"); }],
  [parseAS, "回復全體隊友的HP（效果值：7），回答時間越快又再提升（效果值：1）（上限：4階段）", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { fastAnswer: true }, eff: 4 }])],
  [parseAS, "對敵方全體發動分散攻擊（效果值：100），若處於詛咒狀態時再加重傷害（效果值：250）", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { cursed: true }, eff: 250 }])],
  [parseAS, "減輕10%全屬性傷害。減輕1200點全屬性傷害", (r) => assert.equal(r.fx[1].type, "asAllyBlock")],
  [parseAS, "達成條件時，提升雷屬性全體隊友的攻擊力（效果值：200），並使全體隊友1000以下的全屬性傷害失效，若為隊長時使全體隊友2000以下的全屬性傷害失效", (r) => assert.deepEqual(r.fx.at(-1), { type: "asAllyBlock", value: 2000, turns: 1, cond: { leader: true } })],
  [parseAS, "依照連鎖數提升給予X屬性敵方單體的特效傷害（效果值：320，10ch以上：680）（X是隊伍內持有的屬性），X數量越多，則又再提升特效傷害（效果值：120）（上限：5階段）", (r) => assert.equal(r.fx[0].teamSpecial.per, 120)],
  [parseAS, "提升全體隊友的攻擊力（效果值：90）。隊伍中純屬性的精靈越多時效果值更加提升（效果值：1）（上限：5階段）", (r) => assert.equal(r.fx[0].perCount[0].eff, 1)],
  [parseAS, "依照問題類型的顏色數量，提升給予敵方單體的傷害（效果值：100，2色：800，3色：1500）", (r) => assert.ok(r.fx[0].eff.byColors)],
  [parseEX, "【持續回合數：達成條件時】貫穿防禦、阻隔傷害，並加重傷害（效果值：900），15連鎖時又再加重（效果值：1200）", (r) => assert.deepEqual(r.fx.find((f) => f.type === "exEff").extra, [{ cond: { chainAtLeast: 15 }, eff: 1200 }])],
  [parseEX, "AS範圍轉為全體化2回合，HP20%以下時再加重傷害（效果值：900）", (r) => assert.deepEqual(r.fx.find((f) => f.type === "exEff").extra, [{ cond: { hpBelow: 20 }, eff: 900 }])],
  [parseSS, "逐漸回復全體隊友的HP3回合（效果值：15），20連鎖時又逐漸回復全體隊友的HP5回合（效果值：10）", (r) => assert.deepEqual(r.fx.map((f) => f.turns), [5, 3])],
  [parseSS, "無視技能反彈給予敵方全體火、光屬性傷害（效果值：100），並依照回答的問題類型的顏色總數量加重傷害（上限值：30種顏色3600）", (r) => assert.deepEqual(r.fx[0].byCounter, [{ counter: "colorsTotal", cap: 30, max: 3600 }])],
  [parseSS, "使敵方單體的攻擊延遲1回合，並給予水屬性傷害 [50%]", (r) => assert.equal(r.fx[1].pct, 50)],
  [parseSS, "提升全體隊友500HP（上限值：2000），並回復HP [50%]", (r) => assert.equal(r.fx[1].pct, 50)],
];
test("第五批句型：原文解析為 full 且欄位正確", () => {
  for (const [p, t, chk] of R5) { const r = p(t); assert.equal(r.status, "full", `${t} → ${r.rest}`); chk(r); }
});

// ---------- 引擎 ----------
const dealt = (st, f) => { const h = st.enemies[0].hp; f(); return h - st.enemies[0].hp; };
const asDmg = (fx, { cards = {}, enemies, rules, pre } = {}) => { const st = mk({ a: card({ as1: { fx } }), ...cards }, enemies, rules); pre?.(st); return dealt(st, () => runTurn(st, { answer: { color: "火" } })); };
const asFx = (o = {}) => ({ type: "asDamage", target: "single", eff: 0, ...o });

test("引擎：race 的 raceBonus／whoMatch／perCount（含 except）", () => {
  const buff = (extra) => ({ type: "asTeamBuff", value: 100, ...extra });
  // 隊友 b 的種族符合才吃 raceBonus（自己 a 沒有種族）
  const st = mk({ a: card({ as1: { fx: [buff({ raceBonus: { races: ["戰士"], eff: 500 } })] } }), b: card({ race: "戰士" }), c: card({ race: "魔族" }) });
  runTurn(st, { answer: { color: "火" } });
  const [, ub, uc] = st.party;
  assert.ok(Math.abs(atkBuffOf(st, ub) - atkBuffOf(st, uc) - 500) < 1e-9);
  // who.races：只有該種族吃加成
  const st2 = mk({ a: card({ as1: { fx: [buff({ who: { races: ["魔族"] } })] } }), b: card({ race: "戰士" }), c: card({ race: "魔族" }) });
  runTurn(st2, { answer: { color: "火" } });
  assert.equal(atkBuffOf(st2, st2.party[1]), 0); assert.ok(atkBuffOf(st2, st2.party[2]) >= 100);
  // perCount races：符合種族的隊友越多加越多；except 反向
  const per = (except) => asDmg([asFx({ perCount: [{ races: ["魔族"], eff: 100, ...(except ? { except: true } : {}) }] })], { cards: { b: card({ race: "魔族" }), c: card({ race: "魔族" }) } });
  const base = asDmg([asFx()], { cards: { b: card({ race: "魔族" }), c: card({ race: "魔族" }) } });
  assert.ok(Math.abs((per(false) - base) / (per(true) - base) - 2) < 0.01, "2 隻魔族 +200 ＝ 魔族以外 1 隻 +100 的 2 倍");
});
const atkBuffOf = (st, u) => { let v = 0; for (const b of st.team.asTeamBuff || []) { if (b.who?.races && !b.who.races.includes(u.card.race)) continue; v += b.value; if (b.raceBonus && b.raceBonus.races.includes(u.card.race) !== !!b.raceBonus.except) v += b.raceBonus.eff; } return v; };

test("引擎：asHeal raceBonus 只加給符合種族的隊友；tier extra（HP 以下）", () => {
  const st = mk({ a: card({ as1: { fx: [{ type: "asHeal", pct: 10, raceBonus: { races: ["妖精"], eff: 6 } }] } }), b: card({ race: "妖精" }), c: card({ race: "魔族" }) });
  st.party.forEach((u) => { u.hp = 1; });
  runTurn(st, { answer: { color: "火" } });
  const mh = (u) => maxHp(st, u);
  assert.equal(st.party[1].hp - 1, Math.floor(mh(st.party[1]) * 0.16)); assert.equal(st.party[2].hp - 1, Math.floor(mh(st.party[2]) * 0.10));
  const st2 = mk({ a: card({ as1: { fx: [{ type: "asHeal", pct: 10, extra: [{ cond: { hpBelow: 60 }, eff: 5 }, { cond: { hpBelow: 40 }, eff: 10 }] }] } }) });
  st2.party[0].hp = 1; runTurn(st2, { answer: { color: "火" } });
  assert.equal(st2.party[0].hp - 1, Math.floor(maxHp(st2, st2.party[0]) * 0.25));
});

test("引擎：special／raceBonus 的 except、hitsAlt 陣列、byCounter 線性、lifesteal", () => {
  const sp = (race) => asDmg([asFx({ special: { attrs: ["光"], eff: 500, except: true } })], { enemies: [{ pos: "左", hp: 1e12, attr: race }] });
  assert.ok(Math.abs(sp("火") / sp("光") - 6) < 0.01, "光以外的敵人 +500");
  const bc = (taken) => asDmg([asFx({ byCounter: { counter: "hitsTaken", cap: 40, max: 1500 } })], { pre: (st) => { st.hitsTaken = taken; } });
  const b0 = bc(0), b20 = bc(20), b80 = bc(80);
  assert.ok(b20 > b0 && Math.abs((b20 - b0) * 2 - (b80 - b0)) / (b80 - b0) < 0.02, "20 次＝上限的一半；80 次夾在 40 次上限");
  const st = mk({ a: card({ as1: { fx: [asFx({ eff: 100, lifesteal: 10 })] } }) }); st.party[0].hp = 1000;
  const d = dealt(st, () => runTurn(st, { answer: { color: "火" } }));
  assert.ok(st.party[0].hp > 1000 && st.party[0].hp <= 1000 + d * 0.1 + 1);
});

test("引擎：asMult flat 固定倍率、dispel 單體只清第一隻、damage alt poisoned、asChain perCount", () => {
  const st = mk({ a: card() });
  castSS(st, [{ type: "asMult", who: null, max: 1.2, flat: true, turns: 2 }]);
  assert.ok(Math.abs(st.team.asMults[0].mult - 1.2) < 1e-9);
  const e2 = [{ pos: "左", hp: 1e12, attr: "火" }, { pos: "右", hp: 1e12, attr: "火" }];
  const sd = mk({ a: card() }, e2); sd.enemies.forEach((e) => { e.block = 5; }); castSS(sd, [{ type: "dispel", what: "物理反擊", single: true }]);
  assert.equal(sd.enemies[0].block, 0); assert.equal(sd.enemies[1].block, 5);
  const alt = (poison) => { const s = mk({ a: card() }); s.party[0].poison = poison; const h = s.enemies[0].hp; castSS(s, [{ type: "damage", target: "single", attrs: ["火"], pct: 250, alt: { cond: { poisoned: true }, pct: 5000 } }]); return h - s.enemies[0].hp; };
  assert.ok(alt(100) > alt(0) * 5, "中毒時總傷害 5000 > 250");
  const ch = (pc) => asDmg([{ type: "asChain", value: 1, ...(pc ? { perCount: [{ races: ["魔族"], eff: 10 }] } : {}) }, asFx()], { cards: { b: card({ race: "魔族" }), c: card({ race: "魔族" }) } });
  assert.ok(ch(true) > ch(false), "asChain 的 perCount：2 隻魔族 +20 連鎖（只加在當回合 AS 傷害）");
});

test("引擎：regen 可同時有多段（條件成立才加第二段）、teamSpecial（X 屬性隊友越多越強）、colorsTotal byCounter", () => {
  const st = mk({ a: card() }); st.party[0].hp = 1;
  castSS(st, [{ type: "regen", pct: 10, turns: 3 }, { type: "regen", pct: 5, turns: 5, cond: { chainAtLeast: 20 } }]);
  const h1 = st.party[0].hp - 1; // 連鎖不足：只有第一段
  assert.equal(h1, Math.floor(maxHp(st, st.party[0]) * 0.10));
  const st2 = mk({ a: card() }); st2.party[0].hp = 1; st2.chain = 25;
  castSS(st2, [{ type: "regen", pct: 10, turns: 3 }, { type: "regen", pct: 5, turns: 5, cond: { chainAtLeast: 20 } }]);
  assert.ok(st2.party[0].hp - 1 >= h1 + 1, "連鎖 ≥20 時兩段都回復");
  const ts = (n) => asDmg([asFx({ teamSpecial: { eff: 500, per: 100 } })], { cards: Object.fromEntries(Array.from({ length: n - 1 }, (_, i) => ["f" + i, card()])) });
  const plain = asDmg([asFx()]);
  assert.ok(ts(1) > plain && ts(3) > ts(1) && ts(5) > ts(3), "同屬性隊友越多越強");
  const cc = (k) => asDmg([asFx({ byCounter: { counter: "colorsTotal", cap: 30, max: 3000 } })], { pre: (s) => { s.counters = { colorsTotal: k }; } });
  assert.ok(cc(15) > cc(0) && Math.abs((cc(60) - cc(0)) / (cc(30) - cc(0)) - 1) < 1e-9, "夾在上限");
});
test("引擎：asAllyBlock 隊長條件（slot 0）排在後面蓋掉前一個；asPartyReduce leaderValue", () => {
  const blk = [{ type: "asAllyBlock", value: 1000, turns: 1 }, { type: "asAllyBlock", value: 2000, turns: 1, cond: { leader: true } }];
  const st = mk({ a: card({ as1: { fx: blk } }), b: card() });
  runTurn(st, { answer: { color: "火" } });
  assert.equal(st.team.allyBlock, 2000);
  const red = (leader) => { const s2 = mk({ a: card({ as1: { fx: [{ type: "asPartyReduce", value: 5, stages: 1, cap: 10, leaderValue: 10 }] } }), b: card() }); void leader; runTurn(s2, { answer: { color: "火" } }); return s2.team.asReduce; };
  assert.equal(red(), 10);
});
test("引擎：hitsAlt 陣列取最後一個成立的連擊數（連鎖 20／40；鐵壁每一下 1 點＝連擊數）", () => {
  const hitsAt = (chain) => { const st = mk({ a: card({ as1: { fx: [asFx({ eff: 100, hits: 3, hitsAlt: [{ cond: { chainAtLeast: 20 }, hits: 6 }, { cond: { chainAtLeast: 40 }, hits: 9 }] })] } }) }); st.enemies[0].ironwall = true; st.chain = chain; const h = st.enemies[0].hp; runTurn(st, { answer: { color: "火" } }); return h - st.enemies[0].hp; };
  assert.deepEqual([hitsAt(10), hitsAt(25), hitsAt(45)].map((x, i) => x), [3, 6, 9].map((x) => x));
});
test("引擎：SS atkBuff 的 raceBonus 只加給該種族；SS damage perAttr 依隊伍屬性數", () => {
  const run = (race) => { const st = mk({ a: card({ race }) }); castSS(st, [{ type: "atkBuff", value: 100, turns: 3, raceBonus: { races: ["戰士"], eff: 350 } }]); return dealt(st, () => runTurn(st, { answer: { color: "火" } })); };
  assert.ok(run("戰士") > run("魔族") * 1.5);
  const pa = (cards) => { const st = mk({ a: card(), ...cards }); const h = st.enemies[0].hp; castSS(st, [{ type: "damage", target: "single", attrs: ["火"], pct: 100, perAttr: 100 }]); return h - st.enemies[0].hp; };
  assert.ok(pa({ b: card({ attr: ["水"] }), c: card({ attr: ["雷"] }) }) > pa({}) * 1.5);
});
test("潛能：答題技能「逆襲攻擊」效果值上升 → asBoost counterAtk，引擎加在累計承受傷害次數的 AS 傷害上", () => {
  const r = P("測試：答題技能「逆襲攻擊」的效果值上升550點。");
  assert.equal(r.applied, true); assert.deepEqual(r.fx[0].kinds, ["counterAtk"]);
  const f = [asFx({ byCounter: { counter: "hitsTaken", cap: 40, max: 1500 } })];
  const st = mk({ a: card({ as1: { fx: f }, potentials: [], crystals: [] }) }); st.party[0].crystals = [{ active: true, fx: r.fx }];
  const base = asDmg(f);
  const boosted = dealt(st, () => runTurn(st, { answer: { color: "火" } }));
  assert.ok(boosted > base, "+550 效果值");
});
