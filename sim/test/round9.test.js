// 2026-12-11 第九批：上限值提升條件、計量表、累計傷害、AS 清單類句型（維基原文）＋引擎案例。推測處在 skillfx.js／engine.js 的註解標了「推測」。
import test from "node:test";
import assert from "node:assert/strict";
import { parseSS, parseAS } from "../skillfx-more.js";
import { buildParty, startBattle, runTurn, maxHp, atkOf } from "../engine.js";

const card = (o = {}) => ({ name: "x", short: "x", attr: ["火"], base: { hp: 100000, atk: 10000 }, potentials: [], lPotentials: [],
  as1: { fx: [{ type: "asDamage", target: "single", eff: 0 }] }, as2: { fx: [] }, ss1: { cd: 1, fx: [] }, ss2: { cd: 99, fx: [] }, ...o });
const mk = (cards, enemies = [{ pos: "左", hp: 1e12, attr: "火" }], rules = {}) => {
  const st = buildParty({ team: Object.keys(cards).map((c) => ({ card: c })) }, { cards, crystals: {} }, { normalAttackEff: 0, rand: 1, ...rules });
  startBattle(st, { enemies }, 1);
  return st;
};
const castSS = (st, fx, i = 0) => { st.party[i].card.ss1 = { cd: 1, fx }; st.party[i].charge = 1; runTurn(st, { ss: [{ pos: i + 1 }], answer: null }); };
const lost = (st, e = 0) => 1e12 - st.enemies[e].hp;
const ans = (st, a = { color: "火" }) => runTurn(st, { answer: a });

const dm = (r) => r.fx.find((f) => f.type === "damage");
const cr = (r) => r.fx.find((f) => f.capRaise)?.capRaise;
// ---------- 解析：原文 → fx ----------
const R9 = [
  ["無視技能反彈給予敵方全體水屬性傷害，單水屬性的精靈越多則再加重傷害（上限值：3500）；HP100%時消耗全體隊友MAXHP的50%，將上限值提升至7000", "full", (r) => assert.deepEqual(cr(r), [{ cond: { hpAbove: 100 }, vals: [7000] }])],
  ["無視技能反彈給予敵方全體雷屬性傷害，單雷屬性的精靈越多則再加重傷害（上限值：3500），並回復全體隊友的HP（效果值：25）；消耗10連鎖時上限值提升至6000，並回復全體隊友全部HP", "full", (r) => assert.deepEqual(cr(r), [{ cond: { consumeChain: 10 }, vals: [6000] }])],
  ["無視技能反彈給予敵方全體火、水屬性傷害，隊伍中精靈持有的火、水屬性越多則再加重傷害（上限值：1500、1500）。20連鎖時火、水屬性傷害上限值提升至3000，40連鎖時火、水屬性傷害上限值提升至4500", "full", (r) => assert.deepEqual(cr(r), [{ cond: { chainAtLeast: 20 }, vals: [3000], attr: "火水" }, { cond: { chainAtLeast: 40 }, vals: [4500], attr: "火水" }])],
  ["無視技能反彈給予敵方全體火、闇屬性傷害，隊伍內火、闇屬性越多則再加重傷害（上限值：3500、750）。剩餘HP在50%以下時火屬性上限值提升至4000，闇屬性上限值提升至2750", "full", (r) => assert.deepEqual(cr(r), [{ cond: { hpBelow: 50 }, vals: [4000], attr: "火" }, { cond: { hpBelow: 50 }, vals: [2750], attr: "闇" }])],
  ["無視技能反彈給予敵方全體雷、闇屬性傷害，隊伍中雷、闇屬性的精靈越多則再加重傷害（上限值：1000、5500），剩餘HP在20%以下時闇屬性傷害上限值提升至8000，並回復全體隊友全部HP", "full", (r) => assert.deepEqual(cr(r), [{ cond: { hpBelow: 20 }, vals: [8000], attr: "闇" }])],
  ["隊伍中「純屬性：闇」的精靈越多，賦予「純屬性：闇」的全體隊友提升能力數值的效果（攻擊力＆HP：11000、上限值：11000），並賦予兩側隊友技能充填的效果（效果值：2），處於突破極限狀態時上限值提升至22000", "full", (r) => assert.deepEqual([r.fx.find((f) => f.type === "statUp").cap, cr(r)], [11000, [{ cond: { limitBreak: true }, vals: [22000] }]])],
  ["隊伍中擁有複屬性的精靈越多，提升自己的AS攻擊倍率4回合（上限值：3倍），消耗10連鎖時上限值提升至4倍", "full", (r) => assert.deepEqual([r.fx.find((f) => f.type === "asMult").self, cr(r)], [true, [{ cond: { consumeChain: 10 }, vals: [4] }]])],
  ["回復全體隊友全部HP；水屬性隊友每回合HP減少500，隊伍中水屬性精靈越多，賦予提升AS攻擊倍率的效果5回合（上限值：2倍），15連鎖時上限值提升至4倍，30連鎖時又再提升至5倍", "full", (r) => assert.deepEqual(r.fx.slice(1), [{ type: "drainFlat", value: 500, turns: 5, filter: { attrs: ["水"] } }, { type: "asMult", who: { hasAttr: "水" }, max: 2, turns: 5, capRaise: [{ cond: { chainAtLeast: 15 }, vals: [4] }, { cond: { chainAtLeast: 30 }, vals: [5] }] }])],
  ["將問題類型化為火、光屬性，並賦予增加連鎖數及提升攻擊力的效果，「主屬性：火、複屬性：光」的精靈越多又再提升（上限值：6、350），40連鎖以上時上限值提升至12、700", "full", (r) => assert.deepEqual(r.fx.at(-1), { type: "panelSpecial", c1: {}, c2: {}, c3: {}, perWho: { who: { main: "火", sub: "光" }, keys: ["chain", "atk"], caps: [6, 350], scale: "unify" }, capRaise: [{ cond: { chainAtLeast: 40 }, vals: [12, 700] }] })],
  ["將問題類型化為火、水、雷屬性，並賦予技能充填的效果，隊伍中精靈持有的屬性越多，效果值又再提升（上限值：5），隊伍中持有1名以上的EX-AS精靈時，上限值提升為7", "full", (r) => assert.deepEqual([r.fx.at(-1).perWho, cr(r)], [{ attrs: true, keys: ["charge"], caps: [5], scale: "unify" }, [{ cond: { exAs: 1 }, vals: [7] }]])],
  ["將問題類型化為火、水、雷屬性，並賦予增加連鎖數和技能充填的效果，隊伍中「純屬性：水」的精靈越多，效果值又再提升（上限值：4、1），攻擊力和HP的能力數值達到30000以上時，上限值提升為12、3", "full", (r) => assert.deepEqual([r.fx.at(-1).perWho.scale, cr(r)], ["attr", [{ cond: { statAtLeast: 30000 }, vals: [12, 3] }]])],
  ["將問題類型化為光、闇屬性，並賦予提升攻擊力及技能充填的效果，「主屬性：水、複屬性：光‧闇」與「主屬性：光‧闇、複屬性：水」的精靈越多又再提升（上限值：350、3），任務中回答的問題類型顏色數量為5種顏色以上時上限值提升至700、3，10種顏色以上時上限值提升至1400、3", "full", (r) => assert.deepEqual(cr(r), [{ cond: { counterAtLeast: { colorsTotal: 5 } }, vals: [700, 3] }, { cond: { counterAtLeast: { colorsTotal: 10 } }, vals: [1400, 3] }])],
  ["無視技能反彈，在回合結束後給予敵方全體雷屬性傷害（效果值：100）；消耗全部連鎖並依照消耗數再加重傷害（上限值：30連鎖8500），陷入詛咒狀態或異常狀態時，上限值提升為10000", "full", (r) => assert.deepEqual(cr(r), [{ cond: { abnormal: true }, vals: [10000] }])],
  ["無視技能反彈給予敵方全體雷屬性傷害（效果值：100），消耗隊伍中全體隊友的全部回答正確數（可累積至特殊技能的所需答對數上限），並依照消耗數再加重傷害（上限值：40回答正確數7000），剩餘HP在20%以下時上限值提升至10000，並回復全體隊友全部HP", "full", (r) => assert.deepEqual(cr(r), [{ cond: { hpBelow: 20 }, vals: [10000] }])],
  ["隊伍中「純屬性：雷」精靈越多，賦予「純屬性：雷」全體隊友提升傷害（上限值：200、持續回合數：4）和提升能力數值的效果（攻擊力：4000、HP：4000）（上限值：5500），若為隊長時上限值提升至6500", "full", (r) => assert.deepEqual(cr(r), [{ cond: { leader: true }, vals: [6500] }])],
  ["無視技能反彈給予敵方全體雷屬性傷害，「純屬性：雷」的精靈越多則再加重傷害（上限值：6500）；剩餘HP在20%以下時上限值提升至10000，並回復全體隊友全部HP", "full", (r) => assert.deepEqual(dm(r).extraByPure, { attr: "雷", max: 6500 })],
  ["隊伍中「純屬性：光」的精靈越多，賦予「純屬性：光」的全體隊友提升能力數值的效果（攻擊力＆HP：7500、上限值：7500），並賦予自己技能充填的效果（效果值：3），處於突破極限狀態時上限值提升至15000", "full", (r) => assert.deepEqual(cr(r), [{ cond: { limitBreak: true }, vals: [15000] }])],
  // 計量表
  ["無視技能反彈給予敵方全體火屬性傷害（效果值：100），並依照給予敵方的屬性傷害次數增減計量表（每一次火屬性：1；火屬性以外：-10），再依照計量表的計數加重傷害（上限值：計量表100時9000），計量表若達上限時則再貫穿屬性吸收", "full", (r) => assert.deepEqual(dm(r).gauge.pierce, { kinds: ["barrier"] })],
  ["無視技能反彈給予敵方全體闇屬性傷害（效果值：100），並依照給予敵方的屬性傷害次數增減計量表（每給予一次闇屬性：7、闇屬性以外：-5），再依照計量表的計數加重傷害（上限值：計量表70時11000）計量表達上限時，若處於複屬性封印狀態則再貫穿屬性免疫・屬性吸收", "full", (r) => assert.deepEqual(dm(r).gauge.pierce, { kinds: ["barrier"], cond: { subSealed: true } })],
  ["無視技能反彈給予敵方全體無屬性傷害（效果值：100），並依照給予敵方的屬性傷害次數增減計量表（每給予一次無屬性：7、無屬性以外：-5），再依照計量表的計數加重傷害（上限值：計量表70時11000），計量表若達上限則再貫穿多層防護・鐵壁防禦", "full", (r) => assert.deepEqual(dm(r).gauge.pierce.kinds, ["barrier", "ironwall"])],
  ["給予敵方全體光屬性傷害（效果值：100），並依照給予敵方的屬性傷害次數增減計量表（每給予一次光屬性：3、光屬性以外：-30），再依照計量表的計數加重傷害（上限值：計量表100時11000），若處於複屬性封印狀態則無視技能反彈", "full", (r) => assert.deepEqual([dm(r).ignoreReflect, dm(r).reflectIf], [false, { subSealed: true }])],
  ["給予敵方全體無屬性傷害（效果值：100），並依照給予敵方的屬性傷害次數增減計量表（每一次無屬性：3；無屬性以外：-30），再依照計量表的計數加重傷害（上限值：計量表100時11000），若處於詛咒狀態則無視技能反彈", "full", (r) => assert.deepEqual(dm(r).reflectIf, { cursed: true })],
  ["無視技能反彈給予敵方單體雷屬性傷害（效果值：100），並依照隊友在答題攻擊中給予敵方最後一擊的次數（每達一次計量表：6），以及一次給予10萬以上傷害的次數（每達一次計量表：3），再加重傷害（上限值：計量表100時18000，40ch以上：22000）", "full", (r) => assert.deepEqual(dm(r).gaugeSum, { parts: [{ counter: "lastHits", per: 6 }, { counter: "big100000", per: 3 }], cap: 100, max: 18000, alt: { cond: { chainAtLeast: 40 }, max: 22000 } })],
  ["無視技能反彈給予敵方全體水、闇屬性傷害（效果值：100），並依照任務中的解答隊友給予敵方最後一擊的次數（每達一次計量表：6），或一次給予25萬以上傷害的次數（每達一次計量表：3），再加重傷害（上限值：計量表100時6000），隊伍中「主屬性：水、複屬性：闇」精靈越多，則再提升傷害上限值（效果值：200）", "full", (r) => assert.deepEqual(dm(r).gaugeSum.maxPer, { who: { main: "水", sub: "闇" }, per: 200 })],
  // 累計傷害
  ["在4回合之內賦予火、光、闇屬性全體隊友「於答題攻擊給予敵人一定累計傷害，或累計追加傷害（累計傷害：300萬、累計追加傷害：25萬）時，技能充填（效果值：1）（技能充填可重複）」的效果", "full", (r) => assert.deepEqual(r.fx, [{ type: "dmgCharge", turns: 4, total: 3000000, value: 1, filter: { attrs: ["火", "光", "闇"] } }])],
  ["5回合之內，領域內「『主屬性：闇』的隊友每次造成一定以上的累計屬性傷害時，賦予增加連鎖數的效果（效果值：3）」//【答題攻擊】闇屬性傷害：25萬、1回合內的連鎖數增加上限：360//【攻擊特殊技能】闇屬性傷害：25萬、1回合內的連鎖數增加上限：600", "full", (r) => assert.deepEqual(r.fx, [{ type: "dmgField", turns: 5, who: { or: [{ main: "闇" }] }, value: 3, thr: { as: { 闇: 250000 }, ss: { 闇: 250000 } }, cap: { as: 360, ss: 600 } }])],
  ["3回合之內，領域內「『主屬性：雷、闇；複屬性：闇、雷』的隊友每次造成一定以上的累計屬性傷害時，賦予增加連鎖數的效果（效果值：2）」//【答題攻擊】雷屬性傷害：70萬、闇屬性傷害：70萬、1回合內的連鎖數增加上限：200//【攻擊特殊技能】雷屬性傷害：70萬、闇屬性傷害：70萬、1回合內的連鎖數增加上限：350", "full", (r) => assert.deepEqual(r.fx[0].who, { or: [{ main: "雷", sub: "闇" }, { main: "闇", sub: "雷" }] })],
];
test("特殊技能：第九批規則（維基原文）", () => {
  for (const [t, status, check] of R9) {
    const r = parseSS(t);
    assert.equal(r.status, status, `${t} → ${r.status} 剩：${r.rest}`);
    check(r);
  }
});

// ---------- 傷害＋爆擊率＋回合結束消耗 MAXHP ----------
const R9b = [
  ["依照累計承受傷害次數賦予提升全體隊友的傷害和爆擊率，並於回合結束後消耗MAXHP的效果20回合（效果值：350、5%、5%）（40次以上：700、10%、3%）（80次以上：1050、15%、1%）", (r) => assert.deepEqual(r.fx, [{ type: "dmgCritCost", turns: 20, tiers: [{ atk: 350, crit: 5, cost: 5 }, { cond: { hitsTakenAtLeast: 40 }, atk: 700, crit: 10, cost: 3 }, { cond: { hitsTakenAtLeast: 80 }, atk: 1050, crit: 15, cost: 1 }] }])],
  ["依照累計承受傷害次數提升光屬性全體隊友的傷害和爆擊率，並賦予回合結束後消耗MAXHP的效果2回合（效果值：210、20%、50%）（40次以上：250、30%、50%）", (r) => assert.deepEqual(r.fx[0].filter, { attrs: ["光"] })],
  ["賦予提升單一隊友的傷害和爆擊率，並於回合結束後消耗MAXHP的效果3回合（效果值：900、5%、15%）", (r) => assert.deepEqual([r.fx[0].self, r.fx[0].tiers], [true, [{ atk: 900, crit: 5, cost: 15 }]])],
  ["賦予提升全體隊友的傷害和爆擊率，並於回合結束後消耗MAXHP的效果20回（效果值：350、5%、5%）（處於複屬性封印狀態時：350、40%、5%）", (r) => assert.deepEqual(r.fx[0].tiers[1], { cond: { subSealed: true }, atk: 350, crit: 40, cost: 5 })],
  ["依照連鎖數賦予提升自己的傷害和爆擊率，並於回合結束後消耗MAXHP的效果5回合（效果值：1000、20%、15%）（20ch以上：1000、40%、15%）（40ch以上：2000、60%、15%）", (r) => assert.deepEqual(r.fx[0].tiers.map((t) => t.cond?.chainAtLeast), [undefined, 20, 40])],
  ["依照連鎖消耗數賦予提升自己的傷害和爆擊率，並於回合結束後消耗MAXHP的效果4回合（效果值：900、5%、15%）（消耗5ch時：1400、10%、15%）", (r) => assert.deepEqual(r.fx[0].tiers[1], { cond: { consumeChain: 5 }, atk: 1400, crit: 10, cost: 15 })],
  ["賦予提升全體隊友的傷害和爆擊率，並於回合結束後消耗MAXHP的效果10回合（效果值：300、20%、10%）（處於詛咒狀態時：600、40%、10%）", (r) => assert.deepEqual(r.fx[0].tiers[1].cond, { cursed: true })],
];
test("特殊技能：傷害＋爆擊率＋消耗 MAXHP（維基原文）", () => {
  for (const [t, check] of R9b) { const r = parseSS(t); assert.equal(r.status, "full", `${t} → ${r.rest}`); check(r); }
});

// ---------- 蓄力免除、稀有機率 ----------
const R9c = [
  ["全體隊友蓄力1回合後，回答時間停止8回合，若處於複屬性封印狀態則全體隊友不用蓄力即可發動（部分特殊問題類型除外）", (r) => assert.deepEqual(r.fx.find((f) => f.type === "chargeUp"), { type: "chargeUp", turns: 1, skipIf: { subSealed: true } })],
  ["全體隊友蓄力1回合後，賦予領域內「『純屬性：水』全體隊友答對問答時增加特殊技能所需答對數累積次數，答錯問答時減少累積次數的效果（答對時：+1，動漫和遊戲、生活常識：+2，答錯時：-1）」5回合，若處於突破極限狀態則不用蓄力即可發動（使對象精靈的技能充填及消除技能充填的效果失效）", (r) => assert.deepEqual(r.fx.find((f) => f.type === "chargeUp").skipIf, { limitBreak: true }), "partial"],
  ["全體隊友蓄力1回合後，反轉隊伍中「主屬性：水、複屬性：闇」的精靈屬性20回合，並提升基礎能力數值（攻擊力：2.5倍，HP：1.5倍），若裝備中的潛在結晶為0個，則全體隊友不用蓄力即可發動", (r) => assert.deepEqual(r.fx.find((f) => f.type === "chargeUp").skipIf, { crystalsAtMost: 0 }), "partial"],
  ["全體隊友蓄力1回合後，保護連鎖數15回合，若處於複屬性轉換狀態則全體隊友不用蓄力即可發動（※不適用依隊友技能發動的連鎖效果）", (r) => assert.deepEqual(r.fx.find((f) => f.type === "chargeUp").skipIf, { attrChanged: true })],
  ["隨機賦予問題類型減輕傷害、技能充填、連鎖及提升攻擊力其中之一的效果（效果值：25、1、2、50），並有極低機率中獎（效果值：65、5、10、300）", (r) => assert.deepEqual(r.fx.at(-1), { type: "panelSpecial", c1: { reduce: 6.25, charge: 0.25, chain: 0.5, atk: 12.5 }, c2: { reduce: 6.25, charge: 0.25, chain: 0.5, atk: 12.5 }, c3: { reduce: 6.25, charge: 0.25, chain: 0.5, atk: 12.5 }, jackpot: { t: { reduce: 16.25, charge: 1.25, chain: 2.5, atk: 75 } } })],
  ["將所有問題類型化為火、水、雷屬性，並隨機賦予回復HP、減輕傷害、連鎖及技能充填其中之一的效果3回合（效果值：50、25、2、1），並有15%機率中獎（效果值：80、75、40、8）", (r) => assert.deepEqual([Object.keys(r.fx.at(-1).c1), r.fx.at(-1).jackpot.p], [["heal", "reduce", "chain", "charge"], 0.15])],
  ["將所有問題類型化為火、水、雷屬性，並隨機賦予回復HP、提升攻擊、增加連鎖數及技能充填其中之一的效果3回合（效果值：80、800、40、8），並有15%機率沒中獎（效果值：15、150、2、1）", (r) => assert.deepEqual([r.fx.at(-1).jackpot.lose, r.fx.at(-1).jackpot.t.atk], [true, 37.5])],
];
test("特殊技能：蓄力免除條件、稀有機率（維基原文）", () => {
  for (const [t, check, st] of R9c) { const r = parseSS(t); assert.equal(r.status, st || "full", `${t} → ${r.status} ${r.rest}`); check(r); }
});

// ---------- 答題技能（AS）----------
const A9 = [
  ["【持續回合數：1回合】依照隊伍中「主屬性：水、複屬性：闇」的精靈數賦予全體隊友特殊效果（1名：減輕全屬性傷害「效果值：5」、2名：回復「效果值：10」、3名：阻隔傷害「效果值：1000」、4名：增加連鎖數「效果值：3」、5名：提升能力數值「攻擊力＆HP：500、上限：7500」）", (r) => assert.deepEqual(r.fx, [{ type: "asTier", who: { main: "水", sub: "闇" }, tiers: [[{ type: "asPartyReduce", value: 5, stages: 1, cap: 5 }], [{ type: "asHeal", pct: 10 }], [{ type: "asAllyBlock", value: 1000, turns: 1 }], [{ type: "asChain", value: 3 }], [{ type: "asStatUp", atk: 500, hp: 500, cap: 7500 }]] }])],
  ["【持續回合數：達成條件時】依照隊伍中「純屬性：雷」的精靈數賦予全體隊友特殊效果（1名：回復「效果值：5」、2名：減輕全屬性傷害「效果值：10」、3名：阻隔傷害「效果值：1000」、4名：增加連鎖數「效果值：5」、5名：反擊「效果值：300」）", (r) => assert.deepEqual(r.fx[0].tiers[4], [{ type: "asCounter", who: "team", turns: 1, eff: 300 }])],
  ["【持續回合數：達成條件時】依照隊伍中「主屬性：火、複屬性：水」的精靈數賦予全體隊友特殊效果（1名：回復「效果值：5」、2名：減輕全屬性傷害「效果值：10」、3名：提升能力數值「攻擊力＆HP：500、上限：6000」）、4名：增加連鎖數「效果值：5」、5名：提升能力數值「攻擊力：1500、HP：500、上限：12000」）", (r) => assert.deepEqual(r.fx[0].tiers[4], [{ type: "asStatUp", atk: 1500, hp: 500, cap: 12000 }])],
  ["【持續回合數：2回合】問題類型是3色時，發動2次AS。依照隊伍中「主屬性：雷、複屬性：光」的精靈數賦予全體隊友特殊效果（1名：減輕全屬性傷害「效果值：10」、2名：強化傷害「效果值：100」、3名：增加連鎖數「效果值：2」、4名：阻隔傷害「效果值：1500」、5名：起死回生「效果值：50」）", (r) => assert.deepEqual([r.fx.find((f) => f.type === "asRepeat"), r.fx.find((f) => f.type === "asTier").tiers[4], r.fx.find((f) => f.type === "asTier").tiers[1]], [{ type: "asRepeat", times: 2, cond: { colorsExactly: 3 } }, [{ type: "asGuts", pct: 50, turns: 2 }], [{ type: "asTeamBuff", value: 100 }]])],
  ["依照累積回復量提升給予敵方單體的傷害（效果值：100、10萬以上：1500、20萬以上：3000）（上限累積回復量：20萬）。依照累積回復量回復火屬性全體隊友的HP（效果值：7、5萬以上：16）（上限累積回復量：5萬）", (r) => assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: { byCtr: { k: "healed", table: [[0, 100], [100000, 1500], [200000, 3000]] } } }, { type: "asHeal", pct: { byCtr: { k: "healed", table: [[0, 7], [50000, 16]] } }, filter: { attrs: ["火"] } }])],
  ["按照累積回復量增加連鎖數（效果值：5，10萬以上：7，20萬以上：9）（上限累積回復量：20萬）。依照連鎖數，回復水屬性全體隊友的HP（效果值：13，20ch以上：19，100ch以上：29）。依照連鎖數提升給予敵方單體的傷害（10ch以上效果值：1100，20ch以上：2600，100ch以上：5100）", (r) => assert.deepEqual(r.fx[0], { type: "asChain", value: { byCtr: { k: "healed", table: [[0, 5], [100000, 7], [200000, 9]] } } }), "partial"],
  ["賦予敵方單體全屬性弱化1回合（效果值：100，持續回合數：4），若未處於死亡秒針狀態則再使全體隊友以及對領域、連鎖造成的技能效果縮短3回合", (r) => assert.deepEqual(r.fx.find((f) => f.type === "asShorten"), { type: "asShorten", turns: 3, cond: { noDeathClock: true } })],
  ["1回合以內，將2格問題類型化為雷、光屬性（持續回合數：2），並使全體隊友的技能效果縮短1回合", (r) => assert.deepEqual(r.fx.find((f) => f.type === "asShorten"), { type: "asShorten", turns: 1 })],
  ["依照回答的問題類型的顏色總數量提升給予敵方單體的傷害（上限值：15種顏色4000），顏色數量5以下時賦予左方相鄰隊友技能充填的效果（效果值：1）（技能充填效果可重複）", (r) => assert.deepEqual(r.fx.find((f) => f.type === "asChargeSide"), { type: "asChargeSide", side: -1, value: 1, cond: { colorsAtMost: 5 } }), "partial"],
  ["【持續回合數：3回合】使敵方全體的行動（部份除外）集中於自己，減輕全屬性傷害（效果值：30），並依照承受敵方行動的次數提升攻擊力能力數值（效果值：500）（上限值：12000）。僅使遭受致命傷害的自己復活一次（效果值：50）", (r) => assert.deepEqual(r.fx, [{ type: "asTaunt", turns: 3, stat: "atk", per: 500, cap: 12000 }, { type: "asPartyReduce", value: 30, stages: 1, cap: 30 }, { type: "asGuts", pct: 50, turns: 3, self: true }])],
  ["使敵方全體的行動（部份除外）集中於自己，減輕30%全屬性傷害，依照承受敵方行動的次數提升攻擊力能力數值3回合（效果值：500）（上限值：12000），並僅使遭受致命傷害的自己以50%HP狀態復活（僅限一次）", (r) => assert.deepEqual(r.fx.map((f) => f.type), ["asTaunt", "asPartyReduce", "asGuts"])],
  ["【持續回合數：3回合】使敵方全體的行動（部份除外）集中於自己，減輕全屬性傷害（效果值：30），依照承受敵方行動的次數提升HP能力數值（效果值：500）（上限值：12000）。僅使遭受致命傷害的自己復活一次（效果值：50）", (r) => assert.equal(r.fx[0].stat, "hp")],
  ["依照累計承受傷害次數提升給予敵方單體的傷害（上限值：40次1500），處於提升基礎能力數值或強化反轉狀態時對象轉為敵方全體。依照回答時間進行連續攻擊（4秒內：2次、3秒內：3次、2秒內：4次、1秒內：5次）", (r) => assert.deepEqual(r.fx.find((f) => f.secTiers).secTiers, [{ sec: 4, hits: 2 }, { sec: 3, hits: 3 }, { sec: 2, hits: 4 }, { sec: 1, hits: 5 }]), "partial"],
  ["依照回答時間對敵方單體發動連續攻擊2次（效果值：1000，4秒內：3次、1250；3秒內：4次、1500；2秒內：5次、1750；1秒內：6次、2000）。依照連鎖數提升給予水屬性以外敵方單體的特效傷害（效果值：700、20連鎖以上：1200、40連鎖以上：2000）", (r) => assert.deepEqual([r.fx[0].hits, r.fx[0].eff, r.fx[0].secTiers.at(-1)], [2, 1000, { sec: 1, hits: 6, eff: 2000 }]), "partial"],
  ["依照回答時間進行提升給予敵方全體的傷害（3秒以上：100，3秒內：275，2秒內：450，1秒內：625）", (r) => assert.deepEqual(r.fx[0].secTiers.map((t) => t.eff), [100, 275, 450, 625])],
  ["【持續回合數：4回合】回答時間在2秒內時，連續發動AS（2秒內：2次、1秒內：3次）。提升全體隊友的能力數值（攻擊力：1000、HP：1000）（上限值：12240）", (r) => assert.deepEqual(r.fx.find((f) => f.type === "asRepeat").bySecs, [{ sec: 2, times: 2 }, { sec: 1, times: 3 }]), "partial"],
];
test("答題技能：第九批規則（維基原文）", () => {
  for (const [t, check, st] of A9) {
    const r = parseAS(t);
    if (st !== "partial") assert.equal(r.status, "full", `${t} → ${r.status} 剩：${r.rest}`);
    check(r);
  }
});

const asCard = (fx, o = {}) => card({ as1: { fx }, ...o });
