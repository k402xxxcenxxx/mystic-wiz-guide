// 2026-12-11 第三批：多段機制（簡單模型，皆為「依說明」推測；原文取自 COVERAGE.tsv）
import test from "node:test";
import assert from "node:assert/strict";
import { parseAS, parseSS } from "../skillfx.js";
import { buildParty, startBattle, runTurn } from "../engine.js";

const has = (r, type) => r.fx.some((f) => f.type === type);
// [解析器, 原文, 應出現的 fx 型別]；一律要求 status=full
const CASES = [
  [parseSS, "無視技能反彈，消耗問題類型（部份特殊問題類型除外），依照消耗的問題類型屬性種類數給予敵方全體傷害（效果值：200）", "damage"],
  [parseSS, "無視技能反彈給予敵方全體火屬性傷害（效果值：100）；消耗隊伍中隊友的全部回答正確數（可累積至特殊技能的所需答對數上限），並依照消耗數再加重傷害（上限值：40回答正確數9000）", "damage"],
  [parseSS, "無視技能反彈給予敵方全體水屬性傷害（效果值：100），依照消耗1連鎖的次數，再提升攻擊次數及效果值（上限次數：20次、效果上限值：350）", "damage"],
  [parseSS, "給予敵方全體雷屬性傷害（效果值：100），並依照任務中的解答所給予的累積追加傷害量，再加重傷害（上限值：60萬追加傷害9000）", "damage"],
  [parseSS, "提升全體隊友的攻擊力10回合（效果值：350），任務中的累積回復量越多則又再提升（上限值：25萬回復1650）", "atkBuff"],
  [parseSS, "提升隊友的攻擊力30回合（效果值：25），隊友給予敵方最後一擊時又再提升（效果值：20；上限值：700）", "atkBuff"],
  [parseSS, "提升全體隊友的攻擊力50回合（效果值：50），於任務中解答給予傷害時又再提升（效果值：10；上限值：1800）", "atkBuff"],
  [parseSS, "每回合消耗自己MAXHP的40%，提升自己的攻擊力5回合（效果值：1200），並必定發動爆擊", "crit"],
  [parseSS, "使敵方全體的攻擊延遲2回合，20連鎖時又再延遲1回合", "delay"],
  [parseSS, "減輕50％全屬性傷害3回合，消耗3連鎖時又再減輕1回合", "teamReduce"],
  [parseSS, "使全體隊友縮短發動特殊技能回合數1回合，消耗3連鎖時又再縮短1回合", "chargeTeam"],
  [parseSS, "提升水、雷屬性隊友的攻擊力3回合（效果值：50），20連鎖時又再提升3回合（效果值：150）", "atkBuff"],
  [parseSS, "賦予連鎖數加2的效果，並回復水屬性隊友的HP（效果值：40），複屬性為雷屬性時回復更多（效果值：40）", "heal"],
  [parseSS, "自己行動物理反擊待機5回合，且物理反擊時加重傷害（效果值：550）（發動中無法行動）", "counter"],
  [parseSS, "無視技能反彈減少敵方單體20%HP，消耗5連鎖時再減少15%HP [目前血量]", "ratioDamage"],
  [parseSS, "將問題類型化為水、光屬性，並賦予回復HP的效果（效果值：40）", "panelSpecial"],
  [parseSS, "將問題類型化為水屬性，並賦予減輕25%傷害的效果；剩餘HP在35%以下時又再賦予減輕45%傷害的效果", "panelSpecial"],
  [parseSS, "蓄力2回合後，賦予隊友特殊技能使用次數+1的效果3回合（特殊技能使用次數增加的效果不會重複）", "ssCountPlus"],
  [parseSS, "使用MAXHP的50%給予敵方全體傷害（效果值：200），消耗10連鎖時無視技能反彈", "damage"],
  [parseAS, "全體隊友對敵方的行動進行反擊5回合（效果值：100）", "asCounter"],
  [parseAS, "僅自己對敵方的行動進行反擊1回合（效果值：1500），並使遭受致命傷害的隊友精靈以20%HP狀態復活（僅限一次）", "asGuts"],
  [parseAS, "提升給予中毒狀態敵人的特效傷害（效果值：4000）", "asDamage"],
  [parseAS, "依照敵人的合計HP賦予增加連鎖數的效果（未滿1000萬：2、1000萬以上：12）", "asChain"],
  [parseAS, "連續攻擊敵方單體3次（效果值：100），6連鎖時可連續攻擊6次且再加重傷害（效果值：200）", "asDamage"],
  [parseAS, "賦予敵方單體中毒效果2回合（效果值：50000，持續回合數：3）", "asPoison"],
  [parseAS, "減輕10%全屬性傷害，並賦予敵方單體全屬性弱化10回合（效果值：50，持續回合數：4）", "asWeaken"],
  [parseAS, "依照裝備中的潛在結晶數回復全體隊友的HP（0個：31，1個：19，2個：14）", "asHeal"],
];
test("第三批句型：原文解析為 full", () => {
  for (const [p, t, type] of CASES) { const r = p(t); assert.equal(r.status, "full", `${t} → ${r.rest}`); assert.ok(has(r, type), `${t} 缺 ${type}`); }
});

const card = (o = {}) => ({ name: "x", short: "x", attr: ["火"], base: { hp: 100000, atk: 10000 }, potentials: [], lPotentials: [],
  as1: { fx: [{ type: "asDamage", target: "single", eff: 0 }] }, as2: { fx: [] }, ss1: { cd: 1, fx: [] }, ss2: { cd: 99, fx: [] }, ...o });
const mk = (cards, enemyHp = 1e12, rules = {}) => {
  const db = { cards, crystals: {} };
  const st = buildParty({ team: Object.keys(cards).map((c) => ({ card: c })) }, db, { normalAttackEff: 0, rand: 1, ...rules });
  startBattle(st, { enemies: [{ pos: "左", hp: enemyHp, attr: "火" }] }, 1);
  return st;
};
const dealt = (st, f) => { const h = st.enemies[0].hp; f(); return h - st.enemies[0].hp; };
const ss = (fx) => card({ ss1: { cd: 1, fx } });
const castDmg = (fx, pre = () => {}) => { const st = mk({ a: ss(fx), b: card() }); pre(st); st.party[0].charge = 1; return dealt(st, () => runTurn(st, { ss: [{ pos: 1 }], answer: null })); };

test("引擎：perColor＝效果值×隊伍屬性種類數（推測）", () => {
  const one = castDmg([{ type: "damage", target: "single", attrs: ["self"], pct: 0, perColor: 100 }]);
  const two = castDmg([{ type: "damage", target: "single", attrs: ["self"], pct: 0, perColor: 100 }], (st) => { st.party[1].attrs = ["水"]; });
  assert.ok(Math.abs(two / one - 2) < 0.01, `${two / one}`);
});
test("引擎：consumeAnswers 吃掉隊友充能、線性到上限", () => {
  const fx = [{ type: "damage", target: "single", attrs: ["self"], pct: 0, consumeAnswers: { cap: 10, max: 1000 } }];
  const d0 = castDmg(fx), d5 = castDmg(fx, (st) => { st.party[1].charge = 5; });
  const d10 = castDmg(fx, (st) => { st.party[1].charge = 10; }); assert.ok(d5 > 0 && Math.abs(d10 / d5 - 2) < 1e-6);
  const st = mk({ a: ss(fx), b: card() }); st.party[0].charge = 1; st.party[1].charge = 5; runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.party[1].charge, 0); assert.equal(st.counters.answersConsumed, 5);
});
test("引擎：chainScale 消耗連鎖、次數＋1、效果值線性到上限", () => {
  const fx = [{ type: "damage", target: "single", attrs: ["self"], pct: 100, chainScale: { unit: 1, n: 20, max: 350 } }];
  const d0 = castDmg(fx), d10 = castDmg(fx, (st) => { st.chain = 10; });
  assert.ok(Math.abs(d10 / d0 - (100 + 125) / 100) < 1e-6);
  const st = mk({ a: ss(fx), b: card() }); st.chain = 30; st.party[0].charge = 1; runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.chain, 10);
});
test("引擎：byCounter 傷害（追加傷害量）與強化攻擊（累積回復量、最後一擊）", () => {
  const dmg = [{ type: "damage", target: "single", attrs: ["self"], pct: 100, byCounter: [{ counter: "extraDmg", cap: 100, max: 900 }] }];
  const lo = castDmg(dmg), hi = castDmg(dmg, (st) => { st.counters = { extraDmg: 50 }; });
  assert.ok(Math.abs(hi / lo - (100 + 450) / 100) < 1e-9);
  const buff = (extra) => ({ type: "atkBuff", value: 100, turns: 5, ...extra });
  const run = (extra, counters) => {
    const st = mk({ a: ss([buff(extra)]), b: card() }); st.counters = counters || {}; st.party[0].charge = 1;
    runTurn(st, { ss: [{ pos: 1 }], answer: null });
    st.counters = { ...st.counters, ...(counters?.after || {}) };
    const hp = st.enemies[0].hp; st.rules.teamAtkBuffToAS = false; runTurn(st, { answer: { color: "火" } }); return hp - st.enemies[0].hp;
  };
  const base = run({}), c = run({ byCounter: [{ counter: "healed", cap: 100, max: 200 }] }, { healed: 50 });
  assert.ok(c > base, "累積回復量使強化更高");
  const e = run({ perEvent: [{ counter: "lastHits", per: 20, cap: 700 }] }, { after: { lastHits: 5 } });
  assert.ok(e > base, "最後一擊數使強化更高");
});
test("引擎：必定爆擊 ×critMult（預設 1.5）、低機率用 critRate 期望值、回合數用完即止", () => {
  const f = [{ type: "damage", target: "single", attrs: ["self"], pct: 100 }];
  const d = castDmg(f), c = castDmg([{ type: "crit", always: true, turns: 2 }, ...f]);
  assert.ok(Math.abs(c / d - 1.5) < 1e-9);
  const lo = (rate) => { const st = mk({ a: ss([{ type: "crit", always: false, turns: 1 }, ...f]), b: card() }, 1e12, { critRate: rate }); st.party[0].charge = 1; return dealt(st, () => runTurn(st, { ss: [{ pos: 1 }], answer: null })); };
  assert.equal(lo(0), d); assert.ok(Math.abs(lo(0.2) / d - 1.1) < 1e-9);
  const st = mk({ a: ss([{ type: "crit", always: true, turns: 1 }]), b: card() }); st.party[0].charge = 1;
  runTurn(st, { ss: [{ pos: 1 }], answer: null }); assert.equal(st.team.crit, null);
});
test("引擎：條件式追加（20連鎖時又再延遲、消耗3連鎖又再減輕）", () => {
  const st = mk({ a: ss([{ type: "delay", turns: 2 }, { type: "delay", turns: 1, cond: { chainAtLeast: 20 } }]), b: card() }); st.chain = 25; st.party[0].charge = 1;
  runTurn(st, { ss: [{ pos: 1 }], answer: null }); assert.equal(st.enemies[0].delay, 2); // 2+1，敵方回合已扣 1
  const s2 = mk({ a: ss([{ type: "teamReduce", value: 50, turns: 3 }, { type: "teamReduce", extend: 1, cond: { consumeChain: 3 } }]), b: card() }); s2.chain = 4; s2.party[0].charge = 1;
  runTurn(s2, { ss: [{ pos: 1 }], answer: null });
  assert.equal(s2.chain, 1); assert.equal(s2.team.reduces[0].turns, 3); // 回合結束先扣 1：3+1-1
});
test("引擎：heal 的複屬性加成、盤面回復、ssCountPlus、AS 反擊／起死回生／中毒／弱化", () => {
  const st = mk({ a: ss([{ type: "heal", pct: 10, subBonus: { attrs: ["水"], value: 20 } }]), b: card({ attr: ["火", "水"] }) });
  st.party.forEach((u) => { u.hp = 1000; }); st.party[0].charge = 1; runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.ok(st.party[1].hp > st.party[0].hp);
  const p = mk({ a: ss([{ type: "panelSpecial", c1: { heal: 10 }, c2: { heal: 10 }, c3: { heal: 10 } }]), b: card() });
  p.party.forEach((u) => { u.hp = 1000; }); p.party[0].charge = 1; runTurn(p, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.ok(p.party[0].hp > 1000);
  const c = mk({ a: ss([]), b: card() }); c.team.ssPlus = 2; c.party[0].charge = 1; runTurn(c, { ss: [{ pos: 1 }], answer: null });
  assert.equal(c.ssUsedTotal, 2);
  const a = mk({ a: card({ as1: { fx: [{ type: "asCounter", who: "team", turns: 3, eff: 100 }, { type: "asGuts", pct: 20, turns: 3 }, { type: "asPoison", value: 500, turns: 2 }, { type: "asWeaken", value: 50, turns: 2 }] } }), b: card() });
  runTurn(a, { answer: { color: "火" } });
  assert.equal(a.party[1].counter.eff, 100); assert.equal(a.team.guts.pct, 20); assert.equal(a.enemies[0].poison, 500); assert.equal(a.enemies[0].weaken["火"], 50);
});
test("引擎：AS 狀態特效（中毒）、perCountHits、counterAtLeast", () => {
  const as = (f) => { const st = mk({ a: card({ as1: { fx: [{ type: "asDamage", target: "single", eff: 0, ...f }] } }) }); st.enemies[0].poison = 1; return dealt(st, () => runTurn(st, { answer: { color: "火" } })); };
  assert.ok(as({ stateSpecial: [{ state: "poison", eff: 100 }] }) > as({}) * 1.5);
  const st = mk({ a: card({ as1: { fx: [{ type: "asDamage", target: "single", eff: 0, extra: [{ cond: { counterAtLeast: { colorsTotal: 99 } }, eff: 500 }] }] } }) });
  const lo = dealt(st, () => runTurn(st, { answer: { color: "火" } }));
  st.counters.colorsTotal = 99; const hi = dealt(st, () => runTurn(st, { answer: { color: "火" } }));
  assert.ok(hi > lo * 3);
});
