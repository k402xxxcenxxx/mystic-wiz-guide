// 2026-12-11 第八批：特殊技能剩餘片語（維基原文）＋引擎案例。推測處在 skillfx.js／engine.js 的註解標了「推測」。
import test from "node:test";
import assert from "node:assert/strict";
import { parseSS } from "../skillfx-more.js";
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

// ---------- 解析：原文 → fx ----------
const R8 = [
  ["在5回合之內，提升火屬性全體隊友的AS「連擊」效果值（連擊數：7，傷害：300），並提升AS「回復」效果值（效果值：5）（※不具備指定的AS時，沒有效果）", "full", (r) => assert.deepEqual(r.fx, [{ type: "asBoostBuff", turns: 5, attrs: ["火"], names: ["連擊"], hits: 7, value: 300 }, { type: "asBoostBuff", turns: 5, attrs: ["火"], names: ["回復"], hits: 0, value: 0, heal: 5 }])],
  ["在3回合之內，提升火・光・闇屬性全體隊友的AS「強化攻擊」・「強化複屬性攻擊」效果值（效果值：300），並提升AS「連擊」效果值（連擊數：3、傷害：900）（※不具備指定的AS時，沒有效果）", "full", (r) => assert.deepEqual(r.fx.map((f) => [f.attrs, f.names, f.hits, f.value]), [[["火", "光", "闇"], ["強化攻擊", "強化複屬性攻擊"], 0, 300], [["火", "光", "闇"], ["連擊"], 3, 900]])],
  ["在3回合之內，提升火、闇屬性全體隊友的AS「強化攻擊」、「強化複屬性攻擊」、「強化種族攻擊」效果值（效果值：150），並提升AS「防禦」效果值（效果值：5）（※不具備指定的AS時，沒有效果）", "full", (r) => assert.deepEqual(r.fx.at(-1), { type: "asBoostBuff", turns: 3, attrs: ["火", "闇"], names: ["防禦"], hits: 0, value: 0, reduce: 5 })],
  ["在3回合之內，提升自己的AS「屬性特效」、「屬性特效連擊」效果值（效果值：1650）（※不具備指定的AS時，沒有效果）", "full", (r) => assert.deepEqual(r.fx, [{ type: "asBoostBuff", turns: 3, attrs: [], names: ["屬性特效", "屬性特效連擊"], hits: 0, value: 1650, self: true }])],
  ["在3回合之內，提升雷屬性全體隊友的AS「屬性特效」「屬性特效連擊」效果值（傷害：550），並提升AS「防禦」效果值（效果值：5）（※不具備指定的AS時，沒有效果）", "full", (r) => assert.equal(r.fx[0].value, 550)],
  ["全體隊友中「主屬性：不限、複屬性：光」的精靈於任務中解答給予傷害時，賦予增加連鎖數的效果1回合（效果值：1），此技能效果在1回合內達成增加連鎖數20以上時，持續回合數增加1", "full", (r) => assert.deepEqual(r.fx, [{ type: "chainOnHit", turns: 1, scope: "team", who: { sub: "光" }, perLast: 0, big: 1e18, perBig: 0, perHit: 1, ext: { within: 1, chain: 20, turns: 1 } }])],
  ["單一隊友中單雷屬性的精靈於任務中解答給予傷害時，賦予增加連鎖數的效果1回合（效果值：4），此技能效果在1回合內達成增加連鎖數20以上時，持續回合數增加1", "full", (r) => assert.deepEqual([r.fx[0].scope, r.fx[0].who, r.fx[0].perHit], ["one", { pure: "雷" }, 4])],
  ["回復火屬性隊友400點HP", "full", (r) => assert.deepEqual(r.fx, [{ type: "heal", pct: 0, flat: 400, filter: { attrs: ["火"] } }])],
  ["回復全體隊友1000HP", "full", (r) => assert.deepEqual(r.fx, [{ type: "heal", pct: 0, flat: 1000 }])],
  ["回復火屬性隊友全部HP", "full", (r) => assert.deepEqual(r.fx, [{ type: "heal", pct: 100, filter: { attrs: ["火"] } }])],
  ["犧牲自己來回復其他隊友全部HP，並回復異常狀態，又再使水屬性隊友以50%HP狀態復活", "full", (r) => assert.equal(r.fx.find((f) => f.type === "heal").others, true)],
  ["使敵方單體的攻擊延遲2回合，並追加連鎖數3", "full", (r) => assert.deepEqual(r.fx.at(-1), { type: "chainAdd", value: 3 })],
  ["賦予增加連鎖數8次的效果，且每回合消耗全體隊友MAXHP的5%，提升全體隊友的攻擊力1回合（效果值：200），並有15%的機率發動爆擊", "full", (r) => assert.equal(r.fx.find((f) => f.type === "chainAdd").value, 8)],
  ["提升全體隊友500攻擊力和HP（上限值：4000），傳奇型態的精靈數越多則又再提升700攻擊力和HP（上限：5階段）", "full", (r) => assert.deepEqual(r.fx[1], { type: "statUp", per: 700, scale: "perL", cap: 4000 })],
  ["提升全體隊友1000攻擊力（上限值：9000），並回復全體隊友的HP（效果值：30），再依照傳奇型態的精靈數提升1600攻擊力", "full", (r) => assert.deepEqual(r.fx.find((f) => f.scale === "perL"), { type: "statUp", per: 1600, scale: "perL", atkOnly: true, cap: 9000 })],
  ["提升火屬性隊友的攻擊力5回合（效果值：80），複屬性為雷屬性時又再提升（效果值：50）；依照傳奇型態的精靈數又再提升（效果值：30）", "full", (r) => assert.deepEqual(r.fx[0].perCount, [{ legend: true, eff: 30 }])],
  ["提升全體隊友500攻擊力和HP，自身處於詛咒狀態時再提升2500（上限值：3500），並回復全體隊友的HP（效果值：30）", "full", (r) => assert.deepEqual(r.fx.find((f) => f.type === "statUp"), { type: "statUp", value: 500, extra: [{ cond: { cursed: true }, value: 2500 }], cap: 3500 })],
  ["使500以下的全屬性傷害失效1回合，消耗3連鎖時又再使1500以下的全屬性傷害失效", "full", (r) => assert.deepEqual(r.fx, [{ type: "allyBlock", value: 500, turns: 1 }, { type: "allyBlock", value: 1500, turns: 1, cond: { consumeChain: 3 } }])],
  ["使全體隊友500以下的全屬性傷害失效1回合，消耗3連鎖時又再使全體隊友3000以下的全屬性傷害失效2回合", "full", (r) => assert.deepEqual(r.fx, [{ type: "allyBlock", value: 500, turns: 1 }, { type: "allyBlock", value: 3000, turns: 2, cond: { consumeChain: 3 } }])],
  ["使400以下的全屬性傷害失效3回合，剩餘HP在50%以下時又再失效2回合", "full", (r) => assert.deepEqual(r.fx[1], { type: "allyBlock", value: 400, turns: 5, cond: { hpBelow: 50 } })],
  ["使全體隊友2000以下的全屬性傷害失效50回合，若處於詛咒狀態時則使全體隊友3000以下的全屬性傷害失效", "full", (r) => assert.deepEqual(r.fx[1], { type: "allyBlock", value: 3000, turns: 50, cond: { cursed: true } })],
  ["依照連鎖消耗數，賦予全體隊友全屬性傷害失效5回合（效果值：1500、消耗3ch時：3000）", "full", (r) => assert.deepEqual(r.fx[1], { type: "allyBlock", value: 3000, turns: 5, cond: { consumeChain: 3 } })],
  ["減輕35%全屬性傷害3回合，剩餘HP在20%以下時又再減輕3回合", "full", (r) => assert.deepEqual(r.fx[1], { type: "teamReduce", extend: 3, cond: { hpBelow: 20 } })],
  ["使敵方全體的攻擊延遲2回合，自身處於詛咒或異常狀態時又再延遲1回合", "full", (r) => assert.deepEqual(r.fx[1], { type: "delay", turns: 1, cond: { abnormal: true } })],
  ["技能反擊待機5回合，且反擊時加重傷害 [150%]", "full", (r) => assert.deepEqual(r.fx, [{ type: "counter", turns: 5, eff: 50 }])],
  ["技能物理反擊待機3回合，剩餘HP在20%以下並反擊時又再加重傷害（效果值：300）", "full", (r) => assert.deepEqual(r.fx[0].lowHp, { hpBelow: 20, eff: 300 })],
  ["技能物理反擊待機3回合，剩餘HP在20%以下時又再多段式物理反擊待機 [100%]", "full", (r) => assert.deepEqual(r.fx[1], { type: "counter", turns: 3, eff: 0, cond: { hpBelow: 20 } })],
  ["提升火、雷屬性隊友的攻擊力3回合，消耗5連鎖時又再提升 [+60%, +100%]", "full", (r) => assert.deepEqual(r.fx, [{ type: "atkBuff", value: 60, turns: 3, filter: { attrs: ["火", "雷"] }, extra: [{ cond: { consumeChain: 5 }, value: 40 }] }])],
  ["提升全屬性隊友的攻擊力3回合（效果值：50），剩餘HP在50%以下時又再提升（效果值：100）", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { hpBelow: 50 }, value: 100 }])],
  ["將問題類型化為水屬性，並賦予提升攻擊力的效果 [+11%]", "full", (r) => assert.deepEqual(r.fx.at(-1), { type: "panelSpecial", c1: { atk: 11 }, c2: { atk: 11 }, c3: { atk: 11 } })],
  ["無視技能反彈給予敵方全體火屬性傷害（效果值：400），並依照連鎖數提升給予雷屬性敵方的特效傷害（效果值：1600，20ch以上：5100、40ch以上：9100）", "full", (r) => assert.deepEqual(r.fx[0].special, { attrs: ["雷"], except: false, eff: { byChain: [[0, 1600], [20, 5100], [40, 9100]] } })],
  ["無視技能反彈，並依照連鎖消耗數給予敵方全體火、闇屬性傷害（效果值：250，消耗7ch時：1800）", "full", (r) => assert.deepEqual(r.fx[0].pct, { byConsume: [[0, 250], [7, 1800]] })],
  ["無視技能反彈依照連鎖數給予敵方全體火屬性傷害（效果值：100、50ch以上：4200、100ch以上：9000）", "full", (r) => assert.deepEqual(r.fx[0].pct, { byChain: [[0, 100], [50, 4200], [100, 9000]] })],
  ["依照連鎖數延遲敵方單體的攻擊回合（效果值：1，15ch以上：2）", "full", (r) => assert.deepEqual(r.fx, [{ type: "delay", turns: { byChain: [[0, 1], [15, 2]] }, single: true }])],
  ["無視技能反彈，依照回答的問題類型顏色總數量給予敵方全體火屬性的傷害（效果值：250、15種顏色以上：2800、30種顏色色以上：4600）", "full", (r) => assert.deepEqual(r.fx[0].pct, { byCtr: { k: "colorsTotal", table: [[0, 250], [15, 2800], [30, 4600]] } })],
  ["無視技能反彈給予敵方全體火屬性傷害（效果值：100），並依照回答的問題類型的顏色總數量賦予敵方全體全屬性弱化的效果（效果值：10，7種顏色以上：30，15種顏色以上：50）（持續回合數：5），再加重傷害（上限值：30種顏色9000）（並不會因使用特殊技能而重置次數）", "full", (r) => assert.deepEqual(r.fx[1], { type: "attrWeaken", attr: "all", value: { byCtr: { k: "colorsTotal", table: [[0, 10], [7, 30], [15, 50]] } }, turns: 5 })],
  ["無視技能反彈給予敵方全體火、水屬性傷害（效果值：100），並依照回答的問題類型的顏色數量賦予敵方全體中毒效果（效果值：55000，15種顏色以上：165000）（持續回合數：9），再加重傷害（上限值：30色6000）（並不會因使用特殊技能而重置次數）", "full", (r) => assert.deepEqual(r.fx[1], { type: "enemyPoison", target: "all", value: { byCtr: { k: "colorsTotal", table: [[0, 55000], [15, 165000]] } }, turns: 9 })],
  ["無視技能反彈給予敵方全體火、光屬性傷害（效果值：100），並依照回答的問題類型的顏色總數量回復全體隊友的HP（效果值：50，15種顏色以上：100），再加重傷害（上限值：30色3600）（並不會因使用特殊技能而重置次數）", "full", (r) => assert.deepEqual(r.fx[1], { type: "heal", pct: { byCtr: { k: "colorsTotal", table: [[0, 50], [15, 100]] } } })],
  ["無視技能反彈給予敵方全體水、光屬性傷害（效果值：100），並依照回答的問題類型的顏色總數量加重傷害（上限值：30種顏色3600），並賦予全體隊友阻隔傷害的效果（效果值：900，10種顏色以上：1800）（持續回合數：2）（並不會因使用特殊技能而重置次數）", "full", (r) => assert.deepEqual(r.fx.at(-1), { type: "allyBlock", value: { byCtr: { k: "colorsTotal", table: [[0, 900], [10, 1800]] } }, turns: 2, mode: "subtract" })],
  ["無視技能反彈，賦予對敵方單體「2回合後依照特殊技能的使用次數給予火屬性傷害（效果值：3750，15次以上：7500）」的效果（上限設置數：5）", "full", (r) => assert.deepEqual(r.fx, [{ type: "timedDamage", after: 2, attr: "火", pct: { byCtr: { k: "ssUsed", table: [[0, 3750], [15, 7500]] } } }])],
  ["賦予對敵方單體「3回合後給予水屬性傷害（效果值：2100）」的效果", "full", (r) => assert.deepEqual(r.fx, [{ type: "timedDamage", after: 3, attr: "水", pct: 2100 }])],
  ["大幅提升雷屬性隊友的攻擊力 [+30% ?, 持續 ? 回合]", "full", (r) => assert.deepEqual(r.fx, [{ type: "atkBuff", value: 30, turns: 1, guess: true, filter: { attrs: ["雷"] } }])],
  ["無視技能反彈給予敵方全體雷屬性傷害（效果值：3000），並給予自己以外的「主屬性：雷」的全體隊友雷屬性貫穿防禦固定大量傷害（傷害值：10000），再給予「主屬性：雷」以外的全體隊友雷屬性貫穿防禦固定少量傷害（傷害值：500）", "full", (r) => assert.deepEqual(r.fx.slice(1), [{ type: "allyFixedDamage", value: 10000, who: { main: "雷" }, excludeSelf: true }, { type: "allyFixedDamage", value: 500, who: { not: { main: "雷" } } }])],
  ["3回合以內，每遭到敵人的技能攻擊便讓技能充填+1，遭到詛咒時則再+3", "full", (r) => assert.deepEqual(r.fx, [{ type: "hitCharge", turns: 3, per: 1, cursed: 3 }])],
  ["賦予火屬性全體隊友「於答題攻擊給予敵方傷害50次時，技能充填（效果值：1）（技能充填可重複）」的效果4回合", "full", (r) => assert.deepEqual(r.fx, [{ type: "asHitCharge", every: 50, value: 1, turns: 4, filter: { attrs: ["火"] } }])],
  ["在3回合之內，將自己的AS攻擊次數提升為2次，並提升攻擊力（效果值：900）", "full", (r) => assert.deepEqual(r.fx, [{ type: "asExtra", who: null, owner: true, times: 1, turns: 3 }, { type: "atkBuff", self: true, value: 900, turns: 3 }])],
  ["賦予全體隊友異常狀態失效和持續回復的效果4回合（效果值：20）（發動中僅自己無法行動）", "full", (r) => assert.deepEqual(r.fx, [{ type: "ailmentGuard", turns: 4 }, { type: "regen", pct: 20, turns: 4 }, { type: "selfSeal", turns: 4, self: true }])],
  ["無視技能反彈給予敵方全體光屬性傷害（效果值：100），並依照任務中的累積回復量再加重傷害（上限值：35萬回復9000），再依照隊伍中「主屬性：光、複屬性：水」的精靈數提升初期效果值（效果值：400）（上限：5階段）", "full", (r) => assert.deepEqual(r.fx[0].perCount, [{ who: { main: "光", sub: "水" }, eff: 400 }])],
  ["單雷屬性的精靈越多，單雷屬性精靈造成的傷害強化越多4回合（上限值：100），並永續提升攻擊力和HP的能力數值（上限值：500、500），若為隊長時又再提升（效果值：500、500）", "full", (r) => assert.deepEqual(r.fx[1].leaderPlus, { atk: 500, hp: 500 })],
  ["給予敵方全體毒攻擊固定3000傷害4回合", "full", (r) => assert.deepEqual(r.fx, [{ type: "enemyPoison", target: "all", value: 3000, turns: 4 }])],
  ["減輕敵方給予全體隊友的傷害8回合（效果值：25）（發動中無法行動）", "full", (r) => assert.deepEqual(r.fx, [{ type: "teamReduce", value: 25, turns: 8 }, { type: "selfSeal", turns: 8 }])],
  ["隊伍中「主屬性：水、複屬性：火」精靈的AS攻擊倍率提升3回合，同屬性的精靈越多則又再提升（上限值：3倍），若處於詛咒狀態則提升為4倍", "full", (r) => assert.deepEqual(r.fx.find((f) => f.type === "asMult").alt, { cond: { cursed: true }, max: 4 })],
  ["無視技能反彈給予敵方全體光屬性傷害（效果值：200），若處於詛咒狀態再加重傷害（效果值：1500）", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { cursed: true }, value: 1500 }])],
  ["無視技能反彈減少敵方單體15%HP，若處於詛咒狀態則減少30%HP[目前血量]", "full", (r) => assert.deepEqual(r.fx.at(-1), { type: "ratioDamage", target: "single", pct: 15, cond: { cursed: true } })],
  ["無視技能反彈給予敵方全體火屬性傷害（效果值：5000），自己以外的隊友精靈每次發動攻擊特殊技能時，效果值減少至1/3（下限值：2次555），攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象", "full", (r) => assert.deepEqual(r.fx[0].decay, { factor: 1 / 3, max: 2 })],
  ["無視技能反彈給予敵方全體水屬性傷害（效果值：5000），自己以外的隊友精靈每次發動攻擊特殊技能時，效果值減少至1/2（下限值：2次555），攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，再依照給予敵方致命傷害的次數增加3連鎖數", "full", (r) => assert.deepEqual(r.fx.at(-1), { type: "chainPerKill", value: 3 })],
  ["無視技能反彈，依照特殊技能的使用次數給予敵方全體水屬性傷害（效果值：5000，15次以上：6500，30次以上：8000），自己以外的隊友精靈每次發動攻擊特殊技能時，效果值依照減少值下降（減少值：現在效果值的1/20，減少次數：50次為止）（攻擊特殊技能以技能列表的攻擊（單體）與攻擊（全體）為對象）", "full", (r) => assert.deepEqual(r.fx[0].decay, { factor: 0.95, max: 50 })],
  ["單水屬性精靈越多，攻擊力就提升越多，持續4回合（上限值：300）", "full", (r) => assert.deepEqual(r.fx, [{ type: "atkBuff", who: { pure: "水" }, value: 300, scale: "pure", turns: 4 }])],
  ["隊伍中精靈持有的屬性越多，水屬性隊友造成的傷害強化越多4回合（效果值：100），並永續提升攻擊力和HP的能力數值（上限值：2000、2000）", "full", (r) => assert.deepEqual(r.fx.map((f) => [f.type, f.scale, f.filter]), [["statUp", "attrs", { attrs: ["水"] }], ["atkBuff", "attrs", { attrs: ["水"] }]])],
  ["提升水屬性全體隊友500攻擊力和HP，EX-AS的精靈越多，提升的數值越大（效果值：1000）（上限值：4500）", "full", (r) => assert.deepEqual(r.fx, [{ type: "statUp", value: 500, cap: 4500, filter: { attrs: ["水"] } }, { type: "statUp", per: 1000, scale: "perEX", cap: 4500, filter: { attrs: ["水"] } }])],
  ["提升隊伍中「主屬性：水、複屬性：雷」全體隊友500HP，同屬性的精靈越多，提升的數值越大（效果值：500）（上限值：4000）", "full", (r) => assert.deepEqual(r.fx[1], { type: "statUp", per: 500, scale: "perCount", cap: 4000, who: { main: "水", sub: "雷" }, only: "hp" })],
  ["賦予火屬性全體隊友提升能力數值的效果（攻擊力＆HP：1500）（上限值：6000），EX-AS的精靈越多，又再提升能力數值（攻擊力＆HP：1500）（上限：3階段）", "full", (r) => assert.deepEqual(r.fx[1], { type: "statUp", per: 1500, scale: "perEX", cap: 6000, filter: { attrs: ["火"] } })],
  ["提升鄰近隊友的攻擊特殊技能效果值1回合（效果值：100），與自己鄰近的同屬性隊友越多效果值提升越多（1名：400、2名：2900），攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，「比例削減」、「虛無之瞳」則不列為對象", "full", (r) => assert.deepEqual(r.fx, [{ type: "ssBuffNeighbors", value: 100, turns: 1, byNeighbor: [400, 2900] }])],
  ["提升鄰近隊友的攻擊特殊技能效果值3回合（效果值：300），20連鎖以上時發動則再提升（效果值：1300），40連鎖以上時發動則又再提升（效果值：1500），攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，「比例削減」、「虛無之瞳」則不列為對象", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { chainAtLeast: 20 }, value: 1300 }, { cond: { chainAtLeast: 40 }, value: 1500 }])],
  ["無視技能反彈給予敵方全體水屬性傷害（效果值：精靈數×160），消耗3連鎖時再加重傷害（效果值：精靈數×40），使用技能後全體隊友陷入封印狀態1回合", "full", (r) => assert.deepEqual(r.fx[1].extra, [{ cond: { consumeChain: 3 }, perAlive: 40 }])],
  ["給予敵方全體無視技能反彈火、水屬性傷害，隊伍中精靈持有的火、水屬性越多則再加重傷害（上限值：900、900）", "full", (r) => assert.deepEqual(r.fx[0].extraByUnify, { caps: [900, 900] })],
  ["無視技能反彈，3回合後給予敵方單體光屬性傷害（效果值：3000）（上限設置數：5），40連鎖時又再提升（效果值：3000）", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { chainAtLeast: 40 }, value: 3000 }])],
  ["賦予問題類型提升攻擊力的效果（效果值：30）；消耗4連鎖時又再提升（效果值：30）", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { consumeChain: 4 }, add: { atk: 30 } }])],
  ["反轉隊伍中＜主屬性：火、複屬性：闇＞精靈的屬性8回合，並提升基礎能力數值（首次發動1.5倍，6次上限值2倍），再賦予攻擊力上升的效果（效果值：150）", "full", (r) => assert.deepEqual(r.fx[1], { type: "atkBuff", value: 150, turns: 8 })],
  ["反轉隊伍中「主屬性：火、複屬性：闇」的精靈的屬性8回合，並提升基礎能力數值（首次發動1.7倍，6次上限值2倍），再賦予全屬性減輕傷害的效果（效果值：15）", "full", (r) => assert.deepEqual(r.fx[1], { type: "teamReduce", value: 15, turns: 8 })],
  ["反轉隊伍中＜主屬性：火、複屬性：光＞精靈的屬性8回合，並提升基礎能力數值（首次發動2倍，6次上限值2.5倍），再賦予持續回復和提升傷害的效果（效果值：30、300）", "full", (r) => assert.deepEqual(r.fx.slice(1), [{ type: "regen", pct: 30, turns: 8 }, { type: "atkBuff", value: 300, turns: 8 }])],
  ["給予敵方全體水屬性傷害，隊伍中「純屬性：水」的精靈越多則再加重傷害（上限值：7500）", "full", (r) => assert.deepEqual(r.fx[0].extraByPure, { attr: "水", max: 7500 })],
  ["無視技能反彈給予敵方單體連續5次雷、水屬性傷害（效果值：500），15連鎖時又再追加5次傷害（效果值：800）", "full", (r) => assert.deepEqual([r.fx[1].pct, r.fx[1].hits, r.fx[1].cond], [800, 5, { chainAtLeast: 15 }])],
  ["蓄力2回合後給予敵方單體雷屬性傷害（效果值：1000），並給予水屬性敵方特效傷害（效果值：4000）；若給予敵方致命傷害則連鎖數再增加10", "full", (r) => assert.deepEqual(r.fx.at(-1), { type: "chainPerKill", value: 10 })],
  ["提升全體隊友攻擊力與HP的基礎能力數值8回合（效果值：5000、3000），並封印任務中的答題複屬性攻擊（提升基礎能力數值的效果不受詛咒影響，亦不重複）", "full", (r) => assert.deepEqual(r.fx, [{ type: "baseStatUp", atk: 5000, hp: 3000, turns: 8 }, { type: "subSeal", turns: 8 }])],
  ["提升全體隊友攻擊力與HP的基礎能力數值8回合（效果值：5000、3000），並提升攻擊特殊技能與以任務中的解答攻擊時給予的傷害效果值（效果值：1000、1000），再封印任務中的答題複屬性攻擊（提升基礎能力數值的效果不受詛咒影響，亦不重複）", "full", (r) => assert.deepEqual(r.fx.slice(1, 3), [{ type: "ssBuffAll", value: 1000, turns: 8 }, { type: "atkBuff", value: 1000, turns: 8 }])],
  ["提升全體隊友攻擊力的基礎能力數值6回合（效果值：5000），並提升攻擊特殊技能傷害與答題攻擊傷害的效果（效果值：500、500），再封印任務中的答題複屬性攻擊（提升基礎能力數值的效果不受敵方技能「詛咒」影響，亦不重複）", "full", (r) => assert.deepEqual(r.fx[0], { type: "baseStatUp", atk: 5000, hp: 0, turns: 6 })],
  ["提升全體隊友攻擊力與HP的基礎能力數值8回合（效果值：6000、4000），並提升攻擊特殊技能效果值（效果值：1000），再封印任務中的答題複屬性攻擊（提升基礎能力數值的效果不受詛咒影響，亦不重複）", "full", (r) => assert.deepEqual(r.fx[1], { type: "ssBuffAll", value: 1000, turns: 8 })],
  ["提升全體隊友攻擊力與HP的基礎能力數值8回合（效果值：5000、3000），隊伍中精靈持有的屬性越多又再提升以任務中的解答攻擊時給予的傷害效果值（效果值：300）（上限：5階段），並封印任務中的答題複屬性攻擊（提升基礎能力數值的效果不受詛咒影響，亦不重複）", "full", (r) => assert.deepEqual(r.fx[1], { type: "atkBuff", value: 0, turns: 8, perCount: [{ attrs: true, eff: 300 }] })],
  ["提升全體隊友攻擊力與HP的基礎能力數值8回合（效果值：5000、3000），並賦予提升答題攻擊傷害的效果（效果值：1300），再封印任務中的答題複屬性攻擊（提升基礎能力數值的效果不受敵方技能「詛咒」影響，亦不重複）", "full", (r) => assert.deepEqual(r.fx[1], { type: "atkBuff", value: 1300, turns: 8 })],
];
test("特殊技能：第八批規則（維基原文）", () => {
  for (const [t, status, check] of R8) {
    const r = parseSS(t);
    assert.equal(r.status, status, `${t} → ${r.status} 剩：${r.rest}`);
    check(r);
  }
});
