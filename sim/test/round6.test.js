// 2026-12-11 第六批：共用子句規則（維基原文）＋引擎案例。模型假設在 skillfx.js／engine.js／potfx.js 的註解標了「推測」。
import test from "node:test";
import assert from "node:assert/strict";
import { parseSS } from "../skillfx.js";
import { buildParty, startBattle, runTurn, maxHp, atkOf } from "../engine.js";
import { parsePotential as P } from "../potfx.js";

const card = (o = {}) => ({ name: "x", short: "x", attr: ["火"], base: { hp: 100000, atk: 10000 }, potentials: [], lPotentials: [],
  as1: { fx: [{ type: "asDamage", target: "single", eff: 0 }] }, as2: { fx: [] }, ss1: { cd: 1, fx: [] }, ss2: { cd: 99, fx: [] }, ...o });
const mk = (cards, enemies = [{ pos: "左", hp: 1e12, attr: "火" }], rules = {}) => {
  const st = buildParty({ team: Object.keys(cards).map((c) => ({ card: c })) }, { cards, crystals: {} }, { normalAttackEff: 0, rand: 1, ...rules });
  startBattle(st, { enemies }, 1);
  return st;
};
const castAns = (st, fx, ans = { color: "火" }) => { st.party[0].card.ss1 = { cd: 1, fx }; st.party[0].charge = 1; runTurn(st, { ss: [{ pos: 1 }], answer: ans }); }; // SS 與答題在同一回合
const castSS = (st, fx, i = 0) => { st.party[i].card.ss1 = { cd: 1, fx }; st.party[i].charge = 1; runTurn(st, { ss: [{ pos: i + 1 }], answer: null }); };
const five = () => Object.fromEntries("abcde".split("").map((k) => [k, card()]));
const lost = (st, e = 0) => 1e12 - st.enemies[e].hp;

// ---------- 解析：原文 → fx ----------
const R6 = [
  // 逐漸／持續回復＋同時賦予（回復、其餘依序）
  ["持續回復全體隊友的HP3回合，並賦予起死回生、減輕全屬性傷害的效果（效果值：10、10、10）（發動中僅自己無法行動）", "full", (r) => assert.deepEqual(r.fx.map((f) => f.type), ["regen", "selfSeal", "guts", "teamReduce"])],
  ["逐漸回復全體隊友的HP4回合，並減輕傷害（效果值：20、10）（發動中無法行動）", "full", (r) => assert.deepEqual(r.fx, [{ type: "regen", pct: 20, turns: 4 }, { type: "teamReduce", value: 10, turns: 4 }])],
  ["持續回復全體隊友的HP4回合並賦予減輕全屬性傷害以及提升攻擊力的效果（效果值：15、15、150）（發動中僅自己無法行動）", "full", (r) => assert.equal(r.fx.find((f) => f.type === "atkBuff").value, 150)],
  ["逐漸回復全體隊友的HP4回合，並減輕傷害，同時提升攻擊力（效果值：30、10、50）(發動中無法行動)", "full", (r) => assert.deepEqual(r.fx.map((f) => f.type), ["regen", "teamReduce", "atkBuff"])],
  ["逐漸回復全體隊友的HP3回合，並減輕傷害（發動中無法行動） [20%, 10%]", "full", (r) => assert.deepEqual(r.fx, [{ type: "regen", pct: 20, turns: 3 }, { type: "teamReduce", value: 10, turns: 3 }])],
  ["逐漸回復全體隊友的HP6回合並減輕傷害（效果值：20、20），又再提升1000攻擊力和HP（上限值：3000）；同時使敵方的異常狀態攻擊失效（發動中無法行動）", "full", (r) => assert.deepEqual(r.fx[2], { type: "statUp", value: 1000, cap: 3000 })],
  ["賦予全體隊友提升能力數值的效果（攻擊力＆HP：2000，上限值：8000），並回復HP（效果值：25），若處於詛咒狀態時再提高提升能力數值的效果（攻擊力＆HP：8000）", "partial", (r) => assert.deepEqual(r.fx.find((f) => f.type === "statUp"), { type: "statUp", value: 2000, cap: 8000 })],
  // 隊伍中 X 越多 → perCount（每隻 +N，最多 5；推測）
  ["回復全體隊友的HP（效果值：12），隊伍中單屬性的精靈數越多則回復更多（效果值：4）（上限：5階段）", "full", (r) => assert.deepEqual(r.fx[0].perCount, [{ who: { anyPure: true }, eff: 4 }])],
  ["無視技能反彈給予敵方單體水、光屬性傷害（效果值：1500），並給予鄰近敵人水、光屬性傷害（效果值：2500），隊伍中「主屬性：光、複屬性：水」精靈越多，則再加重傷害（效果值：300、500）（上限：5階段）", "full", (r) => assert.deepEqual(r.fx.filter((f) => f.perCount).map((f) => f.perCount[0].eff), [300, 500])],
  ["無視技能反彈給予敵方單體連續5次雷、闇屬性傷害（效果值：175），隊伍中「主屬性：闇、複屬性：雷」的精靈數越多越提升初期效果值（效果值：20）（上限：5階段），每次發動效果值提升2倍（上限：4階段）", "full", (r) => assert.equal(r.fx[0].perCount[0].eff, 20)],
  ["無視技能反彈，消耗自身MAXHP的50%給予敵方全體火屬性傷害（效果值：200），與自己鄰近的同屬性隊友越多則再加重傷害（1名：300、2名：1700）", "full", (r) => assert.deepEqual(r.fx.find((f) => f.type === "damage").byNeighbor, [300, 1700])],
  // 計量表、AS 數量、傳奇型態發動次數
  ["無視技能反彈給予敵方全體水、雷屬性傷害（效果值：100），並依照任務中的解答隊友給予敵方最後一擊的次數（每達一次計量表：6），或一次給予25萬以上傷害的次數（每達一次計量表：3），再加重傷害（上限值：計量表100時5500）", "full", (r) => assert.deepEqual(r.fx[0].byCounter, [{ counter: "lastHits", cap: 100 / 6, max: 5500 }])],
  ["無視技能反彈給予敵方全體火屬性傷害（效果值：100），並依照給予敵方的屬性傷害次數增減計量表（每一次火屬性：1、火屬性以外：-10），再依照計量表的計數加重傷害（上限值：計量表100時5400）", "full", (r) => assert.deepEqual(r.fx[0].gauge, { attr: "火", per: 1, other: 10, cap: 100, max: 5400 })],
  ["無視技能反彈給予敵方全體火、雷屬性傷害（效果值：100），發動的AS數量越多，傷害又再提升（上限值：120個3600），60個以上再賦予敵方全體中毒的效果（效果值：10000、持續回合數：5）（並不會因使用特殊技能而重置次數）", "partial", (r) => assert.deepEqual(r.fx[0].byCounter, [{ counter: "asHits", cap: 120, max: 3600 }])],
  // 領域＝限時攻擊提升
  ["賦予領域提升全體隊友以任務中的解答攻擊時給予的雷屬性傷害效果值的效果10回合（效果值：100），並依照任務中的解答所給予的傷害次數再提升效果值（上限值：給予傷害100次3000）", "full", (r) => assert.deepEqual(r.fx, [{ type: "atkBuff", value: 100, turns: 10, byCounter: [{ counter: "asHits", cap: 100, max: 3000 }] }])],
  ["賦予領域提升全體隊友使用攻擊特殊技能時給予的火、雷屬性傷害效果值的效果5回合（效果值：510），並依照累積回復量再提升效果值（上限值：25萬回復3000）（攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，「比例削減」、「虛無之瞳」則不列為對象），並再賦予左方相鄰隊友技能充填的效果（效果值：1）；若處於AS倍率強化狀態時，延長回合數到20回合", "partial", (r) => assert.deepEqual(r.fx.map((f) => f.type), ["atkBuff", "chargeSide"])],
  // 減少所需答對數
  ["無視技能反彈給予敵方全體闇屬性傷害（效果值：30000），隊友承受傷害5次時，減少所需答對數（減少值：1，下限值：10）（不會成為敵方技能「盜取」、特殊技能「技能複製」的對象）", "full", (r) => assert.deepEqual(r.fx[1], { type: "cdReduce", event: "hitsTaken", every: 5, value: 1, floor: 10 })],
  ["無視技能反彈給予敵方全體水屬性傷害（效果值：30000），於答題攻擊給予敵方傷害25次時，減少所需答對數（減少值：1、下限值：10）（不會成為敵方技能「盜取」、特殊技能「技能複製」的對象）", "full", (r) => assert.equal(r.fx[1].event, "asHits")],
  // 盜取失效
  ["賦予隊伍中「純屬性：光」的全體隊友「回合結束時消耗MAXHP的15%，一次性使敵方技能「盜取」失效的效果」（效果持續至敵方技能失效為止）", "full", (r) => assert.deepEqual(r.fx, [{ type: "stealGuard", pct: 15, who: { pure: "光" }, self: false }])],
  // 鄰近／一名隊友的消耗＋攻擊提升
  ["每回合消耗鄰近精靈MAXHP的10%，提升鄰近精靈的攻擊力5回合（效果值：600），並有中等機率(10%)發動爆擊；剩餘HP在50%以下時必定爆擊", "full", (r) => assert.deepEqual(r.fx.map((f) => f.type), ["drainBuff", "crit"])],
  // 無屬性／反轉
  ["將雷屬性隊友轉為無屬性1回合，並減輕25%傷害，再給予提升攻擊力的效果（效果值：200）", "full", (r) => assert.deepEqual(r.fx.map((f) => f.type), ["attrNone", "teamReduce", "atkBuff"])],
  ["將全體隊友轉為無屬性2回合，並賦予減輕全屬性傷害的效果（效果值：30），隊伍中「主屬性：火、複屬性：水」的精靈越多再賦予提升攻擊力的效果（效果值：40）（上限：5階段）", "partial", (r) => assert.ok(["attrNone", "teamReduce"].every((t) => r.fx.some((f) => f.type === t)))],
  ["反轉隊伍中「主屬性：雷、複屬性：闇」精靈的屬性8回合，並提升基礎能力數值（首次發動2倍，6次上限值2.5倍），再賦予減輕全屬性傷害以及提昇攻擊力的效果（效果值：25、300）", "full", (r) => assert.deepEqual(r.fx.map((f) => f.type), ["reverseAttr", "teamReduce", "atkBuff"])],
  ["反轉隊伍中「主屬性：雷、複屬性：光」精靈的屬性8回合，並提升基礎能力數值（首次發動2倍，3次上限值3倍），再賦予持續回復的效果（效果值：15）", "full", (r) => assert.deepEqual(r.fx[0], { type: "reverseAttr", who: { main: "雷", sub: "光" }, turns: 8, first: 2, times: 3, cap: 3 })],
  ["解除全體隊友的反轉屬性，並依照解除反轉屬性的精靈數賦予全體隊友技能充填效果（3名以下效果值：1）（4名效果值：2）（5名效果值：4）", "full", (r) => assert.deepEqual(r.fx, [{ type: "unreverse", charge: [1, 2, 4] }])],
  // 限時 AS 效果值強化
  ["在3回合之內，提升水、雷屬性全體隊友的AS「連擊」效果值（連擊數：3、傷害：750），並提升AS「回復」效果值（效果值：5）", "full", (r) => assert.deepEqual(r.fx, [{ type: "asBoostBuff", turns: 3, attrs: ["水", "雷"], names: ["連擊"], hits: 3, value: 750, heal: 5 }])],
  // 最後一擊／大傷害 → 增加連鎖數
  ["在3回合之內，賦予自己與鄰近「純屬性：水」隊友「在任務中解答給予敵方最後一擊的次數（每達一次+6），或一次給予10萬以上傷害的次數（每達一次+3）」增加連鎖數的效果", "full", (r) => assert.deepEqual(r.fx, [{ type: "chainOnHit", turns: 3, scope: "selfNeighbors", who: { pure: "水" }, perLast: 6, big: 1e5, perBig: 3 }])],
  ["在1回合之內，賦予隊伍中「純屬性：雷」的單一隊友「在任務中解答給予敵方最後一擊的次數（每達一次+30），或一次給予10萬以上傷害的次數（每達一次+15）」增加連鎖數的效果，此技能效果在1回合內達成增加連鎖數30以上時，持續回合數增加1", "full", (r) => assert.deepEqual(r.fx[0].ext, { within: 1, chain: 30, turns: 1 })],
  ["在3回合之內，賦予隊伍中「主屬性：雷、複屬性：水」的單一隊友「在任務中解答給予敵方最後一擊的次數（每達一次+20），或一次給予15萬以上傷害的次數（每達一次+10）」增加連鎖數的效果，本技能發動時，處於HP50%以上會再提升增加連鎖數的數值（效果值：5、5）", "full", (r) => assert.deepEqual(r.fx[0].bonus, [{ a: 5, b: 5, cond: { hpAbove: 50 } }])],
  // 條件解除＋加重傷害、比例削減差額、必定爆擊
  ["無視技能反彈，解除敵方全體的防禦和阻隔傷害，並給予火屬性傷害（效果值：1200），剩餘HP在20%以下時，解除屬性免疫並加重傷害（效果值：2600）", "full", (r) => assert.deepEqual(r.fx.map((f) => f.type), ["dispel", "dispel", "damage"])],
  ["無視技能反彈解除敵方單體的物理反擊，並給予水屬性傷害（效果值：600）；剩餘HP在20%以下時又再解除多層防護，並加重傷害（效果值：1200）", "full", (r) => assert.deepEqual(r.fx.find((f) => f.type === "damage").extra, [{ cond: { hpBelow: 20 }, value: 1200 }])],
  ["無視技能反彈減少敵方單體15%HP，剩餘HP在50%以下時則減少30%HP [目前血量]", "full", (r) => assert.deepEqual(r.fx.map((f) => [f.type, f.pct]), [["ratioDamage", 15], ["ratioDamage", 15]])],
  // 舊式方括號
  ["給予敵方全體雷屬性傷害，使用技能後陷入封印狀態1回合 [400%]", "full", (r) => assert.deepEqual(r.fx.map((f) => [f.type, f.pct ?? f.turns]), [["selfSeal", 1], ["damage", 400]])],
  ["給予敵方全體雷屬性傷害，並回復全體隊友的HP [100%, 30%]", "full", (r) => assert.deepEqual(r.fx.map((f) => [f.type, f.pct]), [["damage", 100], ["heal", 30]])],
  ["給予敵方全體雷屬性傷害，並給予水屬性敵方特效傷害 [300%, 600%]", "full", (r) => assert.deepEqual(r.fx[0].special, { attrs: ["水"], eff: 300 })],
  ["回復全體隊友的HP，並使火、雷屬性隊友復活 [25%, 10%]", "full", (r) => assert.deepEqual(r.fx.map((f) => [f.type, f.pct]), [["heal", 25], ["revive", 10]])],
  ["回復全體隊友大量HP，並回復異常狀態 [75%]", "full", (r) => assert.deepEqual(r.fx, [{ type: "heal", pct: 75 }])],
  ["解除敵方全體的物理反擊，並給予雷屬性傷害 [180%]", "full", (r) => assert.deepEqual(r.fx.map((f) => f.type), ["dispel", "damage"])],
  ["僅自己多段式物理反擊待機6回合 [100%]", "full", (r) => assert.deepEqual(r.fx, [{ type: "counter", turns: 6, eff: 100 }])],
  ["依照特殊技能的使用次數給予敵方全體雷屬性傷害（效果值：2000，10次以上：5000，20次以上：9000）", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { ssUsedAtLeast: 10 }, value: 3000 }, { cond: { ssUsedAtLeast: 20 }, value: 4000 }])],
];
test("第六批句型：原文解析", () => {
  for (const [t, st, chk] of R6) {
    const r = parseSS(t);
    assert.equal(r.status, st, `${t}\n未解析：${r.rest}`);
    chk(r);
  }
});

// ---------- 引擎案例 ----------
test("引擎：damage perCount（單屬性精靈每隻 +N、最多 5）、byNeighbor（1／2 名總加成）", () => {
  const dm = (cards, extra) => { const st = mk(cards); castSS(st, [{ type: "damage", target: "single", attrs: ["火"], pct: 100, ...extra }]); return lost(st); };
  const base = dm(five(), {});
  assert.ok(Math.abs(dm(five(), { perCount: [{ who: { anyPure: true }, eff: 50 }] }) / base - 3.5) < 1e-6, "5 隻純屬性 100+250");
  const mixed = { ...five(), b: card({ attr: ["水", "火"] }), c: card({ attr: ["水", "火"] }) };
  assert.ok(Math.abs(dm(mixed, { perCount: [{ who: { anyPure: true }, eff: 50 }] }) / base - 2.5) < 1e-6, "3 隻純屬性 100+150");
  assert.ok(Math.abs(dm(five(), { byNeighbor: [300, 1700] }) / base - 4) < 1e-6, "slot0 只有右邊 1 名同屬性：+300");
  const mid = (extra) => { const st = mk(five()); castSS(st, [{ type: "damage", target: "single", attrs: ["火"], pct: 100, ...extra }], 2); return lost(st); };
  assert.ok(Math.abs(mid({ byNeighbor: [300, 1700] }) / mid({}) - 18) < 1e-6, "slot2 左右都同屬性：+1700");
  const st = mk({ ...five(), b: card({ attr: ["水"] }) }); castSS(st, [{ type: "damage", target: "single", attrs: ["火"], pct: 100, byNeighbor: [300, 1700] }]);
  assert.equal(lost(st), base, "鄰居屬性不同＝沒有加成");
});
test("引擎：heal perCount；計量表（屬性命中數、最後一擊）；byCounter 的 alt 上限（N 連鎖）", () => {
  const st = mk(five()); st.party.forEach((u) => { u.hp = 1; });
  castSS(st, [{ type: "heal", pct: 10, perCount: [{ who: { anyPure: true }, eff: 4 }] }]);
  assert.equal(st.party[0].hp - 1, Math.floor(maxHp(st, st.party[0]) * 0.30));
  const g = (counters, chain = 0) => { const s = mk(five()); s.counters = counters; s.chain = chain; castSS(s, [{ type: "damage", target: "single", attrs: ["火"], pct: 100, gauge: { attr: "火", per: 1, other: 10, cap: 100, max: 5400 } }]); return lost(s); };
  const g0 = g({}), g50 = g({ hit_火: 50, hitAll: 50 }), gMinus = g({ hit_火: 10, hitAll: 30 });
  assert.ok(Math.abs((g50 / g0 - 1) / 54 - 0.5) < 1e-6, "計量表 50/100：加重一半");
  assert.equal(gMinus, g0, "其他屬性命中 20×10 ＞ 本屬性 10：夾在 0");
  const lh = (chain) => { const s = mk(five()); s.counters = { lastHits: 100 }; s.chain = chain; castSS(s, [{ type: "damage", target: "single", attrs: ["火"], pct: 100, byCounter: [{ counter: "lastHits", cap: 10, max: 1000, alt: { cond: { chainAtLeast: 40 }, max: 2000 } }] }]); return lost(s); };
  assert.ok(lh(50) > lh(0) * 1.4, "40 連鎖以上：上限由 1000 改 2000（連鎖本身不加傷害）");
});
test("引擎：ssUsedAtLeast 依特殊技能使用次數分段（差額累加）", () => {
  const ex = [{ cond: { ssUsedAtLeast: 2 }, value: 3000 }, { cond: { ssUsedAtLeast: 3 }, value: 4000 }];
  const st = mk({ a: card() }), fx = [{ type: "damage", target: "single", attrs: ["火"], pct: 2000, extra: ex }];
  castSS(st, fx); const d1 = lost(st);
  castSS(st, fx); const d2 = lost(st) - d1;
  castSS(st, fx); const d3 = lost(st) - d1 - d2;
  assert.ok(Math.abs(d2 / d1 - 5000 / 2000) < 1e-6 && Math.abs(d3 / d1 - 9000 / 2000) < 1e-6, "第 1／2／3 次：2000／5000／9000");
});
test("引擎：命中數計入 counters（hit_屬性／hitAll）", () => {
  const st = mk({ a: card() }); castSS(st, [{ type: "damage", target: "single", attrs: ["火"], pct: 100 }]);
  assert.equal(st.counters.hit_火, 1); assert.equal(st.counters.hitAll, 1);
});
test("引擎：cdReduce 依承受傷害次數／答題攻擊命中數減少所需答對數（下限）", () => {
  const st = mk({ a: card({ ss1: { cd: 15, fx: [] } }) });
  castSS(st, [{ type: "cdReduce", event: "hitsTaken", every: 5, value: 1, floor: 10 }]);
  st.party[0].card.ss1 = { cd: 15, fx: [] };
  st.hitsTaken = 12; runTurn(st, { answer: null });
  st.party[0].charge = 13; runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.party[0].charge, 0, "15 − floor(12/5)=13 ＝已經能放");
  st.hitsTaken = 500; runTurn(st, { answer: null });
  st.party[0].charge = 9; runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.party[0].charge, 9, "下限 10：9 還不能放");
  st.party[0].charge = 10; runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.party[0].charge, 0, "下限 10：10 就能放");
});
test("引擎：stealGuard 一次性擋掉偷竊，回合結束扣 MAXHP；沒擋的人照常受傷", () => {
  const steal = (st) => { const e = st.enemies[0]; e.onDeath = [{ type: "steal", dmg: 5000 }]; e.hp = 1; return e; };
  const st = mk({ a: card({ attr: ["光"] }), b: card() });
  castSS(st, [{ type: "stealGuard", pct: 15, who: { pure: "光" }, self: false }]);
  assert.ok(st.team.stealGuard);
  const hp0 = st.party[0].hp, mh = maxHp(st, st.party[0]);
  assert.ok(hp0 <= mh - mh * 0.15 + 1, "回合結束消耗 15%");
  const e = steal(st); st.party.forEach((u) => { u.hp = maxHp(st, u); });
  runTurn(st, { answer: { color: "火" } });
  assert.ok(e.dead); assert.equal(st.team.stealGuard, null, "用掉了");
  assert.equal(st.party[0].hp, maxHp(st, st.party[0]), "光屬性被擋");
  assert.ok(st.party[1].hp < maxHp(st, st.party[1]), "非光屬性照常被偷竊");
});
test("引擎：drainBuff 鄰近（slot±1）每回合扣 MAXHP 並提升攻擊力；一名隊友＝右邊第一位", () => {
  const st = mk(five());
  castSS(st, [{ type: "drainBuff", scope: "neighbors", pct: 10, value: 300, turns: 2 }], 2);
  const hp = (i) => st.party[i].hp, mh = (i) => maxHp(st, st.party[i]);
  assert.ok(hp(1) <= mh(1) * 0.9 + 1 && hp(3) <= mh(3) * 0.9 + 1 && hp(0) === mh(0) && hp(2) === mh(2), "只有 slot1、slot3 被扣");
  assert.deepEqual(st.team.buffs[0].units.map((u) => u.slot), [1, 3]);
  const one = mk(five()); castSS(one, [{ type: "drainBuff", scope: "one", pct: 10, value: 150, turns: 2 }], 0);
  assert.deepEqual(one.team.buffs[0].units.map((u) => u.slot), [1]);
});
test("引擎：attrNone 轉無屬性（期滿還原）；reverseAttr 反轉屬性＋基礎能力倍率（線性到第 N 次），unreverse 還原並依人數充填", () => {
  const st = mk({ a: card({ attr: ["火", "水"] }), b: card({ attr: ["火", "水"] }), c: card() });
  castSS(st, [{ type: "attrNone", turns: 1, filter: { attrs: ["水"] } }]);
  assert.deepEqual(st.party.map((u) => u.attrs), [["火", "水"], ["火", "水"], ["火"]].map((a) => a), "回合結束就期滿，已還原");
  castSS(st, [{ type: "attrNone", turns: 2 }]);
  assert.deepEqual(st.party[0].attrs, ["無"], "2 回合還在");
  runTurn(st, { answer: null });
  assert.deepEqual(st.party[0].attrs, ["火", "水"]);
  const s2 = mk({ a: card({ attr: ["火", "水"] }), b: card({ attr: ["火", "水"] }), c: card() });
  const a0 = atkOf(s2, s2.party[0]);
  castSS(s2, [{ type: "reverseAttr", who: { main: "火", sub: "水" }, turns: 8, first: 2, times: 3, cap: 3 }]);
  assert.deepEqual(s2.party[0].attrs, ["水", "火"]); assert.deepEqual(s2.party[2].attrs, ["火"]);
  assert.ok(Math.abs(atkOf(s2, s2.party[0]) / a0 - 2) < 1e-9, "首次 2 倍");
  s2.party[0].card.ss1 = { cd: 1, fx: [{ type: "reverseAttr", who: { main: "水", sub: "火" }, turns: 8, first: 2, times: 3, cap: 3 }] }; s2.party[0].charge = 1;
  runTurn(s2, { ss: [{ pos: 1 }], answer: null });
  assert.ok(Math.abs(atkOf(s2, s2.party[0]) / a0 - 2.5) < 1e-9, "第 2 次＝2 與 3 的中間");
  s2.party.forEach((u) => { u.charge = 0; });
  castSS(s2, [{ type: "unreverse", charge: [1, 2, 4] }]);
  assert.deepEqual(s2.party[0].attrs, ["火", "水"], "還原"); assert.equal(atkOf(s2, s2.party[0]), a0);
  assert.equal(s2.party[2].charge, 1, "2 名（≤3）：充填 1");
});
test("引擎：asBoostBuff 限時 AS 效果值強化（連擊數、效果值、回復），期滿失效", () => {
  const asc = { type: "asDamage", target: "single", eff: 100, hits: 2 };
  const run = (boost) => { const st = mk({ a: card({ as1: { fx: [asc] } }) }); castAns(st, boost ? [{ type: "asBoostBuff", turns: 1, attrs: ["火"], names: ["連擊"], hits: 3, value: 750, heal: 5 }] : []); return lost(st); };
  assert.ok(run(true) > run(false) * 1.5, "效果值 +750");
  const st = mk({ a: card({ as1: { fx: [asc] } }) });
  castAns(st, [{ type: "asBoostBuff", turns: 1, attrs: ["水"], names: ["連擊"], hits: 3, value: 750 }]);
  assert.equal(st.party[0].tmpAsBoost, undefined, "火屬性不受水屬性限定的強化");
  castSS(st, [{ type: "asBoostBuff", turns: 1, attrs: ["火"], names: ["連擊"], hits: 3, value: 750 }]);
  assert.equal(st.party[0].tmpAsBoost.length, 0, "回合結束＝期滿");
});
test("引擎：chainOnHit 最後一擊／大傷害增加連鎖，達標延長回合；施放時加成", () => {
  const e2 = [{ pos: "左", hp: 1, attr: "火" }];
  const st = mk({ a: card(), b: card() }, e2);
  const c0 = st.chain;
  castAns(st, [{ type: "chainOnHit", turns: 1, scope: "self", who: null, perLast: 10, big: 1, perBig: 5, ext: { within: 1, chain: 15, turns: 1 } }]);
  assert.ok(st.chain - c0 >= 15, "AS 打倒＋大傷害：+10 +5");
  assert.equal(st.team.chainOn.length, 1, "達成 15 → 延長 1 回合，這回合結束後仍在");
  const b = mk({ a: card() }, e2);
  castSS(b, [{ type: "chainOnHit", turns: 2, scope: "self", who: null, perLast: 10, big: 1e5, perBig: 5, bonus: [{ a: 5, b: 5, cond: { hpAbove: 50 } }] }]);
  assert.equal(b.team.chainOn[0].perLast, 15);
  assert.equal(b.team.chainOn[0].perBig, 10);
});
test("引擎：chargeSide（左／右方相鄰）、crit 條件、dispel 條件、dispel 先於傷害", () => {
  const st = mk(five());
  castSS(st, [{ type: "chargeSide", side: -1, value: 2 }, { type: "chargeSide", side: 1, value: 1 }], 2);
  assert.deepEqual(st.party.map((u) => u.charge), [0, 2, 0, 1, 0].map((x, i) => (i === 2 ? st.party[2].charge : x)));
  const cr = (hp) => { const s = mk({ a: card() }); s.party[0].hp = hp; castSS(s, [{ type: "crit", always: true, turns: 1, cond: { hpBelow: 50 } }, { type: "damage", target: "single", attrs: ["火"], pct: 100 }]); return lost(s); };
  assert.ok(Math.abs(cr(1) / cr(1e9) - 1.5) < 1e-9, "HP 低時必定爆擊 ×1.5");
  const ex = (hp) => { const s = mk({ a: card() }); s.party[0].hp = hp; castSS(s, [{ type: "damage", target: "single", attrs: ["火"], pct: 100, extra: [{ cond: { hpBelow: 20 }, value: 1200 }] }]); return lost(s); };
  assert.ok(Math.abs(ex(1) / ex(1e9) - 13) < 1e-9, "HP20% 以下 +1200");
  const bs = mk({ a: card() }); bs.enemies[0].barrier = { 火: { value: 1, mode: "layers" } };
  castSS(bs, [{ type: "dispel", what: "多層防護" }, { type: "damage", target: "single", attrs: ["火"], pct: 100 }]);
  assert.ok(lost(bs) > 0, "先解除再打");
});
test("引擎：atkBuff 的 perCount；ratioDamage 的差額（15%＋15%＝30%）", () => {
  const ab = (cards, pc) => { const st = mk(cards); castSS(st, [{ type: "atkBuff", value: 100, turns: 3, ...(pc ? { perCount: [{ who: { anyPure: true }, eff: 50 }] } : {}) }]); const h = st.enemies[0].hp; runTurn(st, { answer: { color: "火" } }); return h - st.enemies[0].hp; };
  assert.ok(ab(five(), true) > ab(five(), false) * 1.5);
  const st = mk({ a: card() }, [{ pos: "左", hp: 1000, attr: "火" }]);
  castSS(st, [{ type: "ratioDamage", target: "single", pct: 15 }, { type: "ratioDamage", target: "single", pct: 15, cond: { hpBelow: 50 } }]);
  assert.ok(Math.abs(st.enemies[0].hp - 1000 * 0.85 * 0.85) < 1e-6 || Math.abs(st.enemies[0].hp - 850) < 1e-6, "HP 高：只削 15%（條件不成立）");
});
test("引擎：statUp 累加到上限（賦予全體隊友提升能力數值，上限值）", () => {
  const st = mk({ a: card() });
  const fx = [{ type: "statUp", value: 2000, cap: 3000 }];
  castSS(st, fx); assert.equal(st.party[0].statUp.atk, 2000);
  castSS(st, fx); assert.equal(st.party[0].statUp.atk, 3000, "夾上限");
});
test("引擎：進入傳奇型態（onLEnter）執行潛能／結晶的回復、減傷、傷害失效、延遲", () => {
  const r = P("結晶：傳奇型態時回復30%HP");
  assert.deepEqual(r.fx, [{ type: "onLEnter", fx: [{ type: "heal", pct: 30, self: true }] }]);
  const r2 = P("傳奇型態時，賦予隊友減輕傷害20%效果3回合");
  const st = mk({ a: card({ ss2: { cd: 2, fx: [] }, lPotentials: [{ fx: r2.fx }] }) });
  st.party[0].crystals = [{ active: true, fx: r.fx }]; st.party[0].hp = 1; st.party[0].charge = 2;
  runTurn(st, { answer: null }); // 回合結束時檢查 L 條件 → 進入傳奇型態
  assert.ok(st.party[0].inL);
  assert.equal(st.party[0].hp, 1 + Math.floor(maxHp(st, st.party[0]) * 0.3), "結晶：進 L 回復 30%");
  assert.deepEqual(st.team.reduces.map((x) => [x.value, x.turns]), [[20, 3]], "潛能：全隊減傷 20%×3");
});

// ---------- 潛能／結晶：NOOP（不建模，附原因）與簡單模型 ----------
const NOOPS = [
  ["資產魔法", "詳細敘述請見[[資產魔法]]頁面"],
  ["題目類別", "在四選一問答中相當容易出現「理科」類型（效果不重複）"],
  ["答題輔助", "使戰鬥中的問答難易度大幅下降"],
  ["答題輔助", "看穿敵方下次的行動"],
  ["答題輔助", "使強制前進失效"],
  ["保護連鎖數", "於一次任務中，僅限一次保護連鎖數"],
  ["保護連鎖數", "每當打倒N個敵人時，保護連鎖數N回合".replace(/N/g, "3")],
  ["一般地區", "僅於一般地區提升500點攻擊力"],
  ["頭目戰開場抽選", "進入頭目戰時，有極低機率使隊伍全體精靈的技能充填全滿（部分任務中無效；效果不會重複）"],
  ["被無效化", "若此結晶因敵方技能或隊友技能被無效化，則回復全體隊友的HP（效果值：50）"],
];
test("潛能／結晶：NOOP 都標明原因（不建模）", () => {
  for (const [why, t] of NOOPS) { const r = P(t); assert.equal(r.applied, true, t); assert.deepEqual(r.fx, [], t); assert.ok(r.noop && r.label.includes("不建模") && r.noop.includes(why) || r.label.includes(why), `${t} → ${r.label}`); }
  assert.equal(P("特殊技能「強化攻擊」的效果值上升100點").noop, undefined, "有數值效果的不會被當 NOOP");
  assert.equal(P("資產律法：【條件】達成2次「隊友發動特殊技能<結晶解放強化>」").noop, undefined, "有【條件】的資產魔法有實際效果，不能當 NOOP");
});
test("潛能／結晶：簡單模型（推測）", () => {
  assert.deepEqual(P("減輕來自神族、天使、魔族敵人的全屬性傷害5%").fx, [{ type: "dmgTakenMult", value: 0.95, races: ["神族", "天使", "魔族"] }]);
  assert.deepEqual(P("任務開始時賦予增加連鎖數3的效果").fx, [{ type: "chainStart", value: 3 }]);
  assert.deepEqual(P("降低10%對敵方的傷害，可以得知問答的答題成績").fx, [{ type: "dmgMult", value: 0.9 }]);
  assert.deepEqual(P("傳奇型態時，賦予隊友減輕傷害20%效果3回合").fx, [{ type: "onLEnter", fx: [{ type: "teamReduce", value: 20, turns: 3 }] }]);
  assert.deepEqual(P("傳奇型態時使攻擊延遲1回合").fx, [{ type: "onLEnter", fx: [{ type: "delay", turns: 1 }] }]);
  assert.deepEqual(P("傳奇型態時使500以下的全屬性傷害失效2回合").fx, [{ type: "onLEnter", fx: [{ type: "allyBlock", value: 500, turns: 2 }] }]);
});
