// 2026-12-12 第十批：潛能／結晶的「只顯示」殘餘（型態／隊長條件的隊友能力值、N% 存活、AD 計量表、不受詛咒影響、AS 結晶條件句、刻印…）。
// 規則用維基原文；引擎案例各一個。推測處在 potfx.js／engine.js 的註解標了「推測」。
import test from "node:test";
import assert from "node:assert/strict";
import { buildParty, startBattle, runTurn, maxHp, atkOf, endHeal } from "../engine.js";
import { parsePotential as P } from "../potfx.js";
import { parseBig, parseAS } from "../skillfx.js";

const card = (o = {}) => ({ name: "x", short: "x", attr: ["火"], base: { hp: 100000, atk: 10000 }, potentials: [], lPotentials: [],
  as1: { fx: [{ type: "asDamage", target: "single", eff: 0 }] }, as2: { fx: [] }, ss1: { cd: 3, fx: [] }, ss2: { cd: 99, fx: [] }, ...o });
const mk = (cards, { crystals = {}, enemies = [{ pos: "左", hp: 1e12, attr: "火" }], rules = {}, spec = {} } = {}) => {
  const st = buildParty({ team: Object.keys(cards).map((c) => ({ card: c, crystals: spec[c]?.crystals || [], ...(spec[c] || {}) })) }, { cards, crystals }, { normalAttackEff: 0, rand: 1, ...rules });
  startBattle(st, { enemies }, 1);
  return st;
};
const PN = (t) => (/】：/.test(t) || /^[^：【「（]{1,12}：/.test(t) ? P(t) : P("名：" + t)); // 實際走法：「名稱：說明」，說明裡有全形冒號也不能被切錯
const cr = (text) => { const r = PN(text); assert.equal(r.applied, true, `${text} → ${r.label}`); return { fx: r.fx }; };
const hit = (dmg, extra = {}) => ({ pos: "左", hp: 1e12, attr: "火", cycle: [[{ type: "attackAll", dmg }]], ...extra });

// ---------- 解析：原文 → fx ----------
const R10 = [
  // 型態／隊長條件的隊友能力值
  ["特殊技能型態的水屬性全體隊友HP上升200點、攻擊力上升500點", (r) => assert.deepEqual(r.fx.map((f) => [f.stat, f.value, f.filter]), [["hp", 200, { attr: "水", form: "ss" }], ["atk", 500, { attr: "水", form: "ss" }]])],
  ["特殊技能型態的水屬性全體隊友攻擊力上升350點、COST-7", (r) => assert.deepEqual(r.fx.map((f) => [f.stat, f.value]), [["atk", 350]])],
  ["特殊技能型態的全體隊友攻擊力和HP上升200點", (r) => assert.deepEqual(r.fx.map((f) => f.stat), ["atk", "hp"])],
  ["特殊技能型態的全體隊友HP上升200點，裝備此結晶的精靈若為EX-AS型態，又再上升200點", (r) => assert.deepEqual(r.fx[0].ownerForm, { form: "ex", add: 200 })],
  ["EX-AS型態的全體隊友HP上升200點，若自己為特殊技能型態時又再上升200點", (r) => assert.deepEqual([r.fx[0].filter, r.fx[0].ownerForm], [{ form: "ex" }, { form: "ss", add: 200 }])],
  ["全體隊友攻擊力上升1200點，若自己為特殊技能型態時又再上升500點", (r) => assert.deepEqual([r.fx[0].value, r.fx[0].ownerForm], [1200, { form: "ss", add: 500 }])],
  ["水屬性隊友的HP上升1000點，若自己為特殊技能型態時又再上升200點", (r) => assert.deepEqual([r.fx[0].filter, r.fx[0].ownerForm.add], [{ attr: "水" }, 200])],
  ["複屬性為光屬性的全體隊友HP上升200點，裝備此結晶之精靈若為特殊技能型態，又再上升200點", (r) => assert.deepEqual([r.fx[0].filter, r.fx[0].ownerForm], [{ subAttr: "光" }, { form: "ss", add: 200 }])],
  ["「主屬性：火、複屬性：雷」的全體隊友HP上升200點，裝備此結晶之精靈若為特殊技能型態，再提升100點", (r) => assert.deepEqual([r.fx[0].filter, r.fx[0].ownerForm.add], [{ mainAttr: "火", subAttr: "雷" }, 100])],
  ["提升水屬性全體隊友150點攻擊力，裝備此結晶之精靈若為隊長或援助者，則攻擊力上升300點", (r) => assert.deepEqual([r.fx[0].value, r.fx[0].leaderValue, r.fx[0].filter], [150, 300, { attr: "水" }])],
  ["火屬性全體隊友的HP上升150點，裝備此結晶之精靈若為隊長或援助者，則HP上升300點", (r) => assert.deepEqual([r.fx[0].stat, r.fx[0].leaderValue], ["hp", 300])],
  ["提升隊伍中術士種族的全體隊友150點HP，裝備此結晶之精靈若為隊長或援助者，則HP上升300點", (r) => assert.deepEqual([r.fx[0].filter, r.fx[0].leaderValue], [{ races: ["術士"] }, 300])],
  ["提升隊伍中戰士或術士種族的隊長或援助者3000點攻擊力，裝備此結晶之精靈若不為隊長或援助者，則攻擊力下降1500點", (r) => assert.deepEqual([r.fx[0].filter, r.fx[0].ownerNotLeader], [{ races: ["戰士", "術士"], leaderish: true }, -1500])],
  // N% 機率存活
  ["剩餘HP在10%以上時，即使遭受致命傷害，也有30%的機率存活（對已具有九死一生潛在能力的精靈無效）", (r) => assert.deepEqual(r.fx, [{ type: "surviveRoll", hpPct: 10, p: 0.3 }])],
  ["剩餘HP在6%以上時，即使遭受致命傷害，也有66%的機率存活", (r) => assert.deepEqual(r.fx, [{ type: "surviveRoll", hpPct: 6, p: 0.66 }])],
  ["剩餘HP在1%以上時，即使遭受致命傷害，也有99%的機率存活（對已具有九死一生潛在能力的精靈無效）", (r) => assert.equal(r.fx[0].p, 0.99)],
  // AD計量表（名稱裡有全形冒號：冒號在【】裡不能當成名稱與說明的分界）
  ["異寶碎片【減輕：火】：依照AD計量表減輕火屬性傷害（B段位以上：5）", (r) => assert.deepEqual(r.fx, [{ type: "dmgTakenMult", attrs: ["火"], byAd: [[1, 5]] }])],
  ["依照AD計量表減輕火屬性傷害（B段位：5，A段位以上：7）", (r) => assert.deepEqual(r.fx[0].byAd, [[1, 5], [2, 7]])],
  ["依照AD計量表減輕火屬性傷害（B段位：5，A段位：7，S段位：10）", (r) => assert.deepEqual(r.fx[0].byAd, [[1, 5], [2, 7], [3, 10]])],
  ["依照AD計量表減輕魔法生物敵人造成的傷害（A段位：8，S段位：12）", (r) => assert.deepEqual(r.fx, [{ type: "dmgTakenMult", races: ["魔法生物"], byAd: [[2, 8], [3, 12]] }])],
  ["依照AD計量表減輕魔法生物敵人造成的傷害（S段位：15）", (r) => assert.deepEqual(r.fx[0].byAd, [[3, 15]])],
  ["依照AD計量表有機率使敵方技能的毒攻擊、屬性弱化失效（B段位：50，A段位：75，S段位：100）", (r) => assert.deepEqual(r.fx, [{ type: "immune", what: ["poison", "attrWeaken"], byAd: [[1, 50], [2, 75], [3, 100]] }])],
  // 不受詛咒影響／不會因詛咒解除
  ["裝備此結晶之火屬性精靈的HP提升能力數值效果不受詛咒影響", (r) => assert.deepEqual(r.fx, [{ type: "curseKeep", stats: ["hp"], attr: "火" }])],
  ["裝備此結晶之水屬性精靈的攻擊力及HP提升能力數值效果不受詛咒影響", (r) => assert.deepEqual(r.fx[0].stats, ["atk", "hp"])],
  ["裝備此結晶之精靈的攻擊力及HP提升能力數值效果不受詛咒影響", (r) => assert.equal(r.fx[0].attr, undefined)],
  ["特殊技能「強化傷害・連」不會因詛咒解除，初期效果值上升280點，上限值提升600點，裝備此結晶之精靈的主屬性若為火、光屬性，則初期效果值上升680點，上限值提升1000點。", (r) => assert.deepEqual([r.fx[0], r.fx.find((f) => f.field === "cap").mainValue, r.fx.find((f) => !f.field && f.type === "ssBoost").mainValue], [{ type: "curseProof", skills: ["強化傷害・連"] }, 1000, 680]),],
  // AS 結晶的條件句
  ["答題技能「精神抖擻攻擊」的效果值上升600點，裝備此結晶之精靈的主屬性若為火屬性，則效果值上升1000點", (r) => assert.deepEqual([r.fx[0].value, r.fx[0].mainAttrs, r.fx[0].mainValue], [600, ["火"], 1000])],
  ["答題技能「瀕死攻擊」的效果值上升500點，裝備此結晶之精靈若為隊長或援助者，則效果值上升1000點", (r) => assert.deepEqual([r.fx[0].value, r.fx[0].leaderValue], [500, 1000])],
  // SS 的其他欄位
  ["任務開始時，特殊技能「蓄積解放大魔術‧破」以累積100％的狀態開始", (r) => assert.deepEqual(r.fx, [{ type: "gaugeStart", skills: ["蓄積解放大魔術‧破"], pct: 100 }])],
  ["任務開始時，特殊技能「強化蓄積解放‧聖」以蓄積10％的狀態開始", (r) => assert.equal(r.fx[0].pct, 10)],
  ["任務開始時，特殊技能「蓄積解放大魔術‧聖」以蓄積10％的狀態開始", (r) => assert.deepEqual(r.fx[0].skills, ["蓄積解放大魔術‧聖"])],
  ["特殊技能「統一大魔術」的複屬性效果值上升500點", (r) => assert.deepEqual(r.fx, [{ type: "ssBoost", skills: ["統一大魔術"], field: "unifySub", value: 500 }])],
  ["特殊技能「統一大魔術」的主屬性效果值上升500點，複屬性效果值上升750點", (r) => assert.deepEqual(r.fx.map((f) => [f.field, f.value]), [["unifyMain", 500], ["unifySub", 750]])],
  ["特殊技能「炸裂大魔術」的效果值下降100點，對鄰近敵人的效果值上升500點", (r) => assert.deepEqual(r.fx.map((f) => [f.field, f.value]), [["mainOnly", -100], ["nbr", 500]])],
  ["特殊技能「反動大魔術‧蝕」的封印延長1回合，效果值上升精靈數x80點", (r) => assert.deepEqual(r.fx.map((f) => [f.field, f.value]), [["seal", 1], ["perAlive", 80]])],
  ["特殊技能「反動大魔術‧蝕」的封印延長2回合，效果值上升精靈數x100點", (r) => assert.equal(r.fx[1].value, 100)],
  // 紋章（打倒張數）
  ["每當打倒敵人時，賦予自己答題攻擊傷害提升的效果（打倒10張卡片達上限值：2000，持續回合數：永續），打倒10張卡片後再賦予提升基礎能力數值的效果（攻擊力：5000、HP：5000、持續回合數：10）（提升基礎能力數值的效果不受敵方技能「詛咒」影響，亦不重複）", (r) => assert.deepEqual(r.fx, [{ type: "killScale", n: 10, ss: 0, as: 2000, base: { atk: 5000, hp: 5000, turns: 10 } }])],
  ["每當打倒敵人時，賦予自己提升攻擊特殊技能傷害的效果（打倒10張卡片達上限值：3000，持續回合數：永續）（攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，「比例削減」、「虛無之瞳」則不列為對象），打倒10張卡片後再賦予提升基礎能力數值的效果（攻擊力：5000、HP：5000、持續回合數：10）（提升基礎能力數值的效果不受敵方技能「詛咒」影響，亦不重複）", (r) => assert.deepEqual([r.fx[0].ss, r.fx[0].as], [3000, 0])],
  ["每當打倒敵人時，賦予自己提升攻擊特殊技能傷害及答題攻擊傷害的效果（打倒10張卡片達上限值：2000、1000，持續回合數：永續）（攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，「比例削減」、「虛無之瞳」則不列為對象），打倒10張卡片後再賦予提升基礎能力數值的效果（攻擊力：5000、HP：5000、持續回合數：10）（提升基礎能力數值的效果不受敵方技能「詛咒」影響，亦不重複）", (r) => assert.deepEqual([r.fx[0].ss, r.fx[0].as], [2000, 1000])],
  ["每當打倒敵人時，賦予自己答題攻擊傷害提升的效果（打倒20張卡片達上限值：1200，持續回合數：永續），打倒20張卡片後再賦予提升基礎能力數值的效果（攻擊力：3000、HP：3000、持續回合數：10）（提升基礎能力數值的效果不受敵方技能「詛咒」影響，亦不重複）", (r) => assert.deepEqual([r.fx[0].n, r.fx[0].as, r.fx[0].base.atk], [20, 1200, 3000])],
  ["每當打倒敵人時，賦予自己提升攻擊特殊技能傷害的效果（打倒10張卡片達上限值：2400，持續回合數：永續）（攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，「比例削減」、「虛無之瞳」則不列為對象），打倒10張卡片後再賦予提升基礎能力數值的效果（攻擊力5000、HP：5000、持續回合數：10）（提升基礎能力數值的效果不受敵方技能「詛咒」影響，亦不重複）", (r) => assert.equal(r.fx[0].base.atk, 5000)],
  ["金剛：【效果】賦予自己傷害和技能的效果（部份技能效果除外）失效的刻印3回合/【條件】「強敵出現」或是「經過5回合」時可發動（於復活、分裂、增援下出現的強敵則非條件對象）", (r) => assert.deepEqual(r.fx, [{ type: "inscription", kind: "金剛", turns: 3 }])],
  ["會心：【效果】賦予自己答題攻擊必定爆擊的刻印3回合/【條件】「強敵出現」或是「經過5回合」時可發動（於復活、分裂、增援下出現的強敵則非條件對象）", (r) => assert.deepEqual(r.fx, [{ type: "inscription", kind: "會心", turns: 3 }])],
  ["反擊：【效果】賦予自己對敵方的行動進行反擊（效果值：2000）的刻印3回合/【條件】「強敵出現」或是「經過5回合」時可發動（於復活、分裂、增援下出現的強敵則非條件對象）", (r) => assert.deepEqual(r.fx, [{ type: "inscription", kind: "反擊", turns: 3, eff: 2000 }])],
  ["金剛：【效果】對目標種族的單一隊友賦予傷害和技能的效果（部份技能效果除外）失效的刻印2回合/【目標種族】龍族、物質、天使、戰士、術士、道具、鬥士/【條件】「強敵出現」或是「經過5回合」時可發動（於復活、分裂、增援下出現的強敵則非條件對象）", (r) => assert.deepEqual([r.fx[0].kind, r.fx[0].turns, r.fx[0].races], ["金剛", 2, ["龍族", "物質", "天使", "戰士", "術士", "道具", "鬥士"]])],
  ["會心：【效果】對目標種族的單一隊友賦予答題攻擊必定爆擊的刻印1回合/【目標種族】神族、魔法生物、戰士、術士、天使、AbCd、鬥士/【條件】「強敵出現」或是「經過5回合」時可發動（於復活、分裂、增援下出現的強敵則非條件對象）", (r) => assert.deepEqual([r.fx[0].kind, r.fx[0].races.length], ["會心", 7])],
  ["反擊：【效果】對目標種族的單一隊友賦予對敵方的行動進行反擊（效果值：1200）的刻印2回合/【目標種族】魔族、妖精、亞人、戰士、術士、道具/【條件】「強敵出現」或是「經過5回合」時可發動（於復活、分裂、增援下出現的強敵則非條件對象）", (r) => assert.deepEqual([r.fx[0].eff, r.fx[0].races[0]], [1200, "魔族"])],
  // 傳奇型態時的限時效果
  ["傳奇型態時僅自己必定爆擊3回合", (r) => assert.deepEqual(r.fx, [{ type: "onLEnter", fx: [{ type: "selfCrit", turns: 3, rate: 1 }] }])],
  ["傳奇型態時必定爆擊5回合（僅自己）", (r) => assert.equal(r.fx[0].fx[0].turns, 5)],
  ["傳奇型態時必定爆擊2回合（僅自己）。使用EXAS時無效。", (r) => assert.deepEqual(r.fx[0].fx[0], { type: "selfCrit", turns: 2, rate: 1, noEx: true })],
  ["傳奇型態時僅自己有極低機率發動爆擊2回合", (r) => assert.equal(r.fx[0].fx[0].rate, "low")],
  ["傳奇型態時僅自己有80%的機率發動爆擊1回合", (r) => assert.equal(r.fx[0].fx[0].rate, 0.8)],
  ["傳奇型態時僅自己有極低機率發動爆擊5回合", (r) => assert.deepEqual([r.fx[0].fx[0].turns, r.fx[0].fx[0].rate], [5, "low"])],
  ["傳奇型態時僅自己可迴避敵人的攻擊3回合", (r) => assert.deepEqual(r.fx[0].fx[0], { type: "dodge", turns: 3, rate: 1, self: true })],
  ["傳奇型態時僅自己可迴避敵人的攻擊1回合", (r) => assert.equal(r.fx[0].fx[0].turns, 1)],
  ["傳奇型態時，全隊有30%機率迴避敵人的攻擊3回合。", (r) => assert.deepEqual(r.fx[0].fx[0], { type: "dodge", turns: 3, rate: 0.3 })],
  ["傳奇型態時有25%機率使攻擊延遲1回合", (r) => assert.deepEqual(r.fx[0].fx[0], { type: "delay", turns: 1, p: 0.25 })],
  ["傳奇型態時有極低機率使攻擊延遲1回合", (r) => assert.equal(r.fx[0].fx[0].p, 0.05)],
  ["傳奇型態時，使敵方單體對全屬性的防禦力弱化1回合（效果值：50）", (r) => assert.deepEqual(r.fx[0].fx[0], { type: "attrWeaken", attr: "all", value: 50, turns: 1, single: true })],
  ["傳奇型態時，使敵方單體對全屬性的防禦力弱化2回合（效果值：10）", (r) => assert.equal(r.fx[0].fx[0].value, 10)],
  ["傳奇型態時3回合後使敵方單體化為虛無（對部分敵方無效）", (r) => assert.deepEqual(r.fx[0].fx[0], { type: "timedKill", after: 3 })],
  ["傳奇型態時、3回合後使敵方單體化為虛無（對部分敵方無效）", (r) => assert.equal(r.fx[0].fx[0].after, 3)],
  ["傳奇型態時，100回合後使敵方全體化為虛無（對部分敵方無效）", (r) => assert.deepEqual(r.fx[0].fx[0], { type: "timedKill", after: 100, all: true })],
  ["傳奇型態時，在7回合之內，將自己的AS攻擊次數提升為2次，並提升自己的攻擊力（效果值：700）", (r) => assert.deepEqual(r.fx[0].fx.map((f) => f.type), ["asExtra", "atkBuff"])],
  ["傳奇型態時，在5回合之內將自己的AS攻擊次數提升為2次", (r) => assert.deepEqual(r.fx[0].fx, [{ type: "asExtra", who: null, owner: true, times: 1, turns: 5 }])],
  ["傳奇型態時ATK提升3000、受到的傷害增加5%、任何回復失效", (r) => assert.deepEqual(r.fx, [{ type: "lSelfStat", stat: "atk", value: 3000 }, { type: "lTaken", value: 1.05 }, { type: "lNoHeal" }])],
  ["傳奇型態時ATK提升2500、受到的傷害1.2倍、任何回復失效", (r) => assert.equal(r.fx[1].value, 1.2)],
  ["傳奇型態時，戰鬥結束後回復全體隊友35％HP", (r) => assert.deepEqual(r.fx, [{ type: "endHeal", pct: 35, onlyL: true }])],
  // AS 的短寫法、被動爆擊、系列回復、頭目戰開場、SS 追加效果、持續回合數減少
  ["屬性特效傷害的效果值上升500點", (r) => assert.deepEqual(r.fx, [{ type: "asBoost", kinds: ["onlyAttr"], value: 500 }])],
  ["連擊傷害的效果值上升500點", (r) => assert.deepEqual(r.fx[0].kinds, ["combo"])],
  ["連擊數增加2", (r) => assert.deepEqual(r.fx, [{ type: "asBoost", kinds: ["combo"], value: 0, hits: 2 }])],
  ["精神抖擻攻擊的效果值上升500點", (r) => assert.deepEqual(r.fx[0].kinds, ["highHp"])],
  ["回復的效果值上升3點", (r) => assert.deepEqual(r.fx[0].kinds, ["heal"])],
  ["強化複屬性攻擊之對於複屬性效果值上升80點", (r) => assert.deepEqual(r.fx[0].kinds, ["subBonus"])],
  ["強化種族攻擊之對於種族效果值上升80點", (r) => assert.deepEqual(r.fx[0].kinds, ["perRace"])],
  ["有20％的機率發動爆擊（提升爆擊機率的效果可重複）", (r) => assert.deepEqual(r.fx, [{ type: "passiveCrit", rate: 0.2 }])],
  ["戰鬥結束後，回復「黃昏無夢者」精靈10%HP", (r) => assert.deepEqual(r.fx, [{ type: "endHeal", pct: 10, names: ["黃昏無夢者"] }])],
  ["戰鬥結束後，回復「家扶系列」精靈10%HP", (r) => assert.deepEqual(r.fx[0].names, ["家扶系列"])],
  ["進入頭目戰時，賦予隊伍全體精靈特殊技能使用次數+1的效果5回合（部分任務中無效；效果不會重複）", (r) => assert.deepEqual(r.fx, [{ type: "onBossEnter", fx: [{ type: "ssCountPlus", turns: 5, by: 1 }] }])],
  ["進入頭目戰時，賦予隊伍全體精靈特殊技能使用次數+2的效果2回合", (r) => assert.equal(r.fx[0].fx[0].by, 2)],
  ["進入頭目戰時，使隊伍全體精靈的技能充填全滿", (r) => assert.deepEqual(r.fx[0].fx, [{ type: "chargeTeam", value: 999 }])],
  ["進入頭目戰時，在2回合之內，將全體隊友AS攻擊次數提升為2次，再給予提升攻擊力的效果（效果值：300）（部分任務中無效；效果不會重複）", (r) => assert.deepEqual(r.fx[0].fx.map((f) => f.type), ["asExtra", "atkBuff"])],
  ["進入頭目戰時，在10回合之內，提升全體隊友攻擊力與HP的基礎能力數值（效果值：1500、15000）（提升基礎能力數值的效果不受詛咒影響，亦不重複）", (r) => assert.deepEqual(r.fx[0].fx, [{ type: "baseStatUp", atk: 1500, hp: 15000, turns: 10 }])],
  ["賦予特殊技能「強化精靈」的效果，並逐漸回復全體隊友的HP4回合(效果值：10)", (r) => assert.deepEqual(r.fx[0].fx, [{ type: "regen", pct: 10, turns: 4 }])],
  ["賦予特殊技能「強化精靈」的效果，並提升全體隊友的攻擊力4回合(效果值：50)", (r) => assert.deepEqual(r.fx[0].fx, [{ type: "atkBuff", value: 50, turns: 4 }])],
  ["賦予特殊技能「強化精靈」的效果之外，再賦予全體隊友攻擊力提升的效果2回合（效果值：500）", (r) => assert.deepEqual(r.fx[0].fx, [{ type: "atkBuff", value: 500, turns: 2 }])],
  ["賦予特殊技能「強化精靈」的效果之外，再賦予全體隊友防禦減輕的效果2回合（效果值：15）", (r) => assert.deepEqual(r.fx[0].fx, [{ type: "teamReduce", value: 15, turns: 2 }])],
  ["賦予特殊技能「強化精靈」的效果之外，再賦予全體隊友持續回復HP以及攻擊力提升的效果2回合(效果值：5、50)", (r) => assert.deepEqual(r.fx[0].fx, [{ type: "regen", pct: 5, turns: 2 }, { type: "atkBuff", value: 50, turns: 2 }])],
  ["特殊技能「強化反轉・聖」、「強化反轉・邪」、「強化反轉・聖邪」的持續回合數最多減少6", (r) => assert.deepEqual(r.fx, [{ type: "ssTurns", skills: ["強化反轉・聖", "強化反轉・邪", "強化反轉・聖邪"], value: -6 }])],
  ["特殊技能「強化反轉‧聖」、「強化反轉‧邪」、「強化反轉‧聖邪」的持續回合數減少2", (r) => assert.equal(r.fx[0].value, -2)],
  // 其他：牌組中的屬性數、複種族的自己能力值
  ["根據牌組中包含的屬性數量，提升火屬性全體隊友的攻擊力（1個以上：100，3個以上：250，5個：500）", (r) => assert.deepEqual(r.fx, [{ type: "teamStat", stat: "atk", byAttrs: [[1, 100], [3, 250], [5, 500]], filter: { attr: "火" } }])],
  ["根據牌組中包含的屬性數量，提升雷屬性全體隊友的HP（1個以上：100，3個以上：250，5個：500）", (r) => assert.equal(r.fx[0].stat, "hp")],
  ["龍族與戰士種族的攻擊力及HP上升200點", (r) => assert.deepEqual(r.fx.map((f) => [f.stat, f.races]), [["atk", ["龍族", "戰士"]], ["hp", ["龍族", "戰士"]]])],
  // 賦予雙重AS／阻隔傷害／隊友的弱化大魔術／協力戰鬥
  ["在特殊技能「賦予雙重AS」的效果中，再賦予提升攻擊力的效果（效果值：25）", (r) => assert.deepEqual(r.fx, [{ type: "ssBoost", skills: ["賦予雙重AS"], field: "asEff", value: 25 }])],
  ["在特殊技能「賦予雙重AS」的效果中，再賦予提升攻擊力的效果（效果值：300），持續回合數增加2，裝備此結晶之精靈的主屬性若為水屬性，再增加提升攻擊力的效果（效果值：250）", (r) => assert.deepEqual([r.fx.find((f) => f.field === "asEff"), r.fx.find((f) => f.type === "ssTurns").value], [{ type: "ssBoost", skills: ["賦予雙重AS"], field: "asEff", value: 300, mainAttrs: ["水"], mainValue: 550 }, 2]) ],
  ["特殊技能「阻隔傷害」的阻隔效果提升300，持續回合數增加1", (r) => assert.deepEqual(r.fx.map((f) => [f.type, f.field, f.value]), [["ssTurns", undefined, 1], ["ssBoost", "block", 300]])],
  ["隊友的特殊技能「弱化大魔術」的弱化效果值上升65點，裝備此結晶之精靈的主屬性若為雷、闇屬性，再上升35點", (r) => assert.deepEqual(r.fx, [{ type: "ssBoost", skills: ["弱化大魔術"], field: "weaken", value: 65, mainAttrs: ["雷", "闇"], mainValue: 100, team: true }])],
  ["特殊技能「提昇」的傷害上升效果值上升300點，持續回合數增加1。裝備此結晶之精靈的主屬性若為火屬性，則效果值再上升100點", (r) => assert.deepEqual(r.fx.find((f) => f.type === "ssBoost"), { type: "ssBoost", skills: ["提昇"], value: 300, mainAttrs: ["火"], mainValue: 400 })],
  ["特殊技能「反動大魔術」的封印延長2回合，效果值上升400點", (r) => assert.deepEqual(r.fx.map((f) => [f.field, f.value]), [["seal", 2], [undefined, 400]])],
  ["特殊技能「突破極限・光」的持續回合數增加2，提升傷害的效果值提升350點", (r) => assert.equal(r.fx[1].value, 350)],
  ["給予敵方最後一擊時，隊友的HP回復15%", (r) => assert.deepEqual(r.fx, [{ type: "lastHitHeal", pct: 15 }])],
  ["協力戰鬥中即使遭受致命傷害，也可使隊友以100%HP狀態回復＆復活（僅限一次），並在戰鬥開始時提升隊友2000HP和攻擊力", (r) => assert.deepEqual(r.fx, [{ type: "coop", pct: 100, stat: 2000 }])],
  ["傳奇型態時，在10回合之內，將自己的AS攻擊次數提升為2次，並提升自己的攻擊力(效果值：1000)", (r) => assert.equal(r.fx[0].fx[1].value, 1000)],
  ["每當打倒5個敵人時，提升自己的攻擊力2回合（效果值：100）。使用EXAS時無效。", (r) => assert.deepEqual([r.fx[0].noEx, r.fx[0].n, r.fx[0].fx[0].value], [true, 5, 100])],
];
test("潛能／結晶：第十批原文 → fx（全部完整）", () => {
  for (const [t, check] of R10) { const r = PN(t); assert.equal(r.applied, true, `${t} → ${r.label}`); check(r); }
});

// ---------- 引擎 ----------
test("引擎：特殊技能型態的隊友才拿到能力值；自己為某型態時再加（inForm）", () => {
  const c1 = cr("特殊技能型態的全體隊友攻擊力上升1000點");
  const st = mk({ a: card(), b: card() }, { crystals: { c1 }, spec: { a: { crystals: ["c1"] } } });
  const base = atkOf(st, st.party[1]);
  st.party[1].charge = 3; // SS1 充滿＝特殊技能型態（推測）
  assert.equal(atkOf(st, st.party[1]), base + 1000);
  assert.equal(atkOf(st, st.party[0]), base, "a 自己沒充滿，不在型態");
  const c2 = cr("全體隊友攻擊力上升1200點，若自己為特殊技能型態時又再上升500點");
  const s2 = mk({ a: card(), b: card() }, { crystals: { c2 }, spec: { a: { crystals: ["c2"] } } });
  assert.equal(atkOf(s2, s2.party[1]), base + 1200);
  s2.party[0].charge = 3;
  assert.equal(atkOf(s2, s2.party[1]), base + 1700, "擁有者為特殊技能型態：再 +500");
  const c3 = cr("EX-AS型態的全體隊友HP上升200點，若自己為特殊技能型態時又再上升200點");
  const s3 = mk({ a: card(), b: card() }, { crystals: { c3 }, spec: { a: { crystals: ["c3"] } } });
  const hb = maxHp(s3, s3.party[1]);
  assert.equal(maxHp(s3, s3.party[1]), hb, "沒人在 EX-AS 型態");
  s3.party[1].exLeft = 2;
  assert.equal(maxHp(s3, s3.party[1]), hb + 200);
  s3.party[0].charge = 3;
  assert.equal(maxHp(s3, s3.party[1]), hb + 400);
});
test("引擎：隊長／援助者條件（leaderValue 取代、ownerNotLeader 扣減）", () => {
  const c1 = cr("提升水屬性全體隊友150點攻擊力，裝備此結晶之精靈若為隊長或援助者，則攻擊力上升300點");
  const water = () => card({ attr: ["水"] });
  const lead = mk({ a: water(), b: water() }, { crystals: { c1 }, spec: { a: { crystals: ["c1"] } } });
  const notLead = mk({ a: water(), b: water() }, { crystals: { c1 }, spec: { b: { crystals: ["c1"] } } });
  assert.equal(atkOf(lead, lead.party[1]) - atkOf(notLead, notLead.party[0]), 150, "裝備者是隊長 300、不是隊長 150");
  const c2 = cr("提升隊伍中戰士或術士種族的隊長或援助者3000點攻擊力，裝備此結晶之精靈若不為隊長或援助者，則攻擊力下降1500點");
  const w = () => card({ race: "戰士" });
  const s2 = mk({ a: w(), b: w() }, { crystals: { c2 }, spec: { b: { crystals: ["c2"] } } });
  const base = card().base.atk + 200;
  assert.equal(atkOf(s2, s2.party[0]), base + 1500, "隊長拿到 3000−1500");
  assert.equal(atkOf(s2, s2.party[1]), base, "非隊長不在對象裡");
  const s3 = mk({ a: w(), b: w() }, { crystals: { c2 }, spec: { a: { crystals: ["c2"] } } });
  assert.equal(atkOf(s3, s3.party[0]), base + 3000, "裝備者是隊長：全額");
});
test("引擎：N% 機率存活（rules.surviveRoll；剩餘 HP 門檻）", () => {
  const c1 = cr("剩餘HP在10%以上時，即使遭受致命傷害，也有30%的機率存活（對已具有九死一生潛在能力的精靈無效）");
  const run = (rules, hp) => { const st = mk({ a: card() }, { crystals: { c1 }, spec: { a: { crystals: ["c1"] } }, enemies: [hit(1e9)], rules }); if (hp) st.party[0].hp = hp; runTurn(st, { answer: { color: "火" } }); return st.party[0]; };
  assert.equal(run({}).dead, true, "預設不靠運氣：不存活");
  assert.equal(run({ surviveRoll: 0 }).dead, false, "roll 0 < 0.3：存活");
  assert.equal(run({ surviveRoll: 0 }).hp, 1);
  assert.equal(run({ surviveRoll: 0.5 }).dead, true, "roll 0.5 ≥ 0.3：倒下");
  assert.equal(run({ surviveRoll: 0 }, 5000).dead, true, "剩餘 HP 不到 10%：不適用");
});
test("引擎：AD 計量表（rules.adRank 預設 0＝不計）減傷、機率失效", () => {
  const c1 = cr("依照AD計量表減輕火屬性傷害（B段位：5，A段位以上：7）");
  const lost = (rules) => { const st = mk({ a: card() }, { crystals: { c1 }, spec: { a: { crystals: ["c1"] } }, enemies: [hit(10000)], rules }); const h = st.party[0].hp; runTurn(st, { answer: { color: "火" } }); return h - st.party[0].hp; };
  assert.equal(lost({}), 10000);
  assert.equal(lost({ adRank: 1 }), 9500);
  assert.equal(lost({ adRank: 3 }), 9300);
  const c2 = cr("依照AD計量表減輕魔法生物敵人造成的傷害（A段位：8，S段位：12）");
  const lost2 = (rules, race) => { const st = mk({ a: card() }, { crystals: { c2 }, spec: { a: { crystals: ["c2"] } }, enemies: [hit(10000, { race })], rules }); const h = st.party[0].hp; runTurn(st, { answer: { color: "火" } }); return h - st.party[0].hp; };
  assert.equal(lost2({ adRank: 3 }, "魔法生物"), 8800);
  assert.equal(lost2({ adRank: 1 }, "魔法生物"), 10000, "B 段位沒有這一檔");
  assert.equal(lost2({ adRank: 3 }, "龍族"), 10000, "不是魔法生物敵人");
  const c3 = cr("依照AD計量表有機率使敵方技能的毒攻擊、屬性弱化失效（B段位：50，A段位：75，S段位：100）");
  const imm = (rules) => mk({ a: card() }, { crystals: { c3 }, spec: { a: { crystals: ["c3"] } }, rules }).party[0].immune.has("poison");
  assert.equal(imm({}), false, "adRank 0");
  assert.equal(imm({ adRank: 1 }), true, "roll 0 < 50%");
  assert.equal(imm({ adRank: 1, immuneRoll: 0.6 }), false);
  assert.equal(imm({ adRank: 3, immuneRoll: 0.99 }), true, "S：100%");
});
test("引擎：不受詛咒影響（curseKeep）／特殊技能不會因詛咒解除（curseProof；statUp 類）", () => {
  const curse = [{ pos: "左", hp: 1e12, attr: "火", cycle: [[{ type: "curse", statDown: 100 }]] }];
  const c1 = cr("裝備此結晶之火屬性精靈的HP提升能力數值效果不受詛咒影響");
  const st = mk({ a: card(), b: card({ attr: ["水"] }) }, { crystals: { c1 }, spec: { a: { crystals: ["c1"] }, b: { crystals: ["c1"] } }, enemies: curse });
  st.party.forEach((u) => { u.statUp = { hp: 700, atk: 900 }; });
  runTurn(st, { answer: { color: "火" } });
  assert.deepEqual(st.party[0].statUp, { hp: 700, atk: 0 }, "火屬性精靈：HP 保留、攻擊清掉");
  assert.deepEqual(st.party[1].statUp, { hp: 0, atk: 0 }, "水屬性精靈：結晶無效");
  const c2 = cr("特殊技能「強化蓄積解放‧聖」不會因詛咒解除，持續回合數增加10");
  const ss = { cd: 1, type: "強化蓄積解放‧聖", fx: [{ type: "statUp", value: 300, cap: 300 }] };
  const run = (crys) => { const s = mk({ a: card({ ss1: ss }) }, { crystals: { c2 }, spec: { a: { crystals: crys } }, enemies: curse }); s.party[0].charge = 1; runTurn(s, { ss: [{ pos: 1 }], answer: null }); return s.party[0].statUp; };
  assert.equal(run(["c2"]).atk, 300, "有結晶：詛咒後 statUp 還在");
  assert.equal(run([]).atk, 0, "沒結晶：被詛咒清掉");
});
test("引擎：AS 結晶效果值的隊長／援助者條件（取代：推測）", () => {
  const c1 = cr("答題技能「強化攻擊」的效果值上升700點，裝備此結晶之精靈若為隊長或援助者，則效果值上升1000點");
  const as = { fx: [{ type: "asDamage", target: "single", eff: 0 }] };
  const lost = (who) => { const st = mk({ a: card({ as1: as }), b: card({ as1: as, attr: ["水"] }) }, { crystals: { c1 }, spec: { [who]: { crystals: ["c1"] } } }); runTurn(st, { answer: { color: "火" } }); return 1e12 - st.enemies[0].hp; };
  // 單看 a（隊長）有結晶 vs b 有結晶：差在 a 的那一下是 (100+1000) 還是 (100+700)（b 的傷害同為基準）
  assert.ok(lost("a") > lost("b"), "隊長裝備：+1000；非隊長：+700（該卡 AS 的「強化攻擊」kind 為 atk）");
});

// ---------- SS 的其他欄位：引擎 ----------
const castOne = (ssType, ssFx, crystalText, { enemies, attr = ["火"] } = {}) => {
  const crystals = crystalText ? { c: cr(crystalText) } : {};
  const st = mk({ a: card({ attr, ss1: { cd: 1, type: ssType, fx: ssFx } }) }, { crystals, spec: { a: { crystals: crystalText ? ["c"] : [] } }, enemies });
  st.party[0].charge = 1; runTurn(st, { ss: [{ pos: 1 }], answer: null });
  return st;
};
test("引擎：蓄積解放類的開場計量表（gaugeStart → st.counters 預設到 cap×N%）", () => {
  const ss = { cd: 1, type: "蓄積解放大魔術‧破(全體)", fx: [{ type: "damage", target: "all", attrs: ["火"], pct: 100, byCounter: [{ counter: "extraDmg", cap: 600000, max: 9000 }] }] };
  const mkG = (t) => { const st = mk({ a: card({ ss1: ss }) }, { crystals: { c: cr(t) }, spec: { a: { crystals: ["c"] } } }); return st.counters?.extraDmg; };
  assert.equal(mkG("任務開始時，特殊技能「蓄積解放大魔術‧破」以累積100％的狀態開始"), 600000);
  assert.equal(mkG("任務開始時，特殊技能「蓄積解放大魔術‧破」以累積10％的狀態開始"), 60000);
  assert.equal(mkG("任務開始時，特殊技能「蓄積解放大魔術‧聖」以蓄積10％的狀態開始"), undefined, "不同的 SS：不動");
  // 計量表滿＝傷害用滿 max（9000）
  const full = castOne(ss.type, ss.fx, "任務開始時，特殊技能「蓄積解放大魔術‧破」以累積100％的狀態開始");
  const none = castOne(ss.type, ss.fx, null);
  assert.ok(full.enemies[0].hp < none.enemies[0].hp, "開場滿計量表：傷害更高");
});
test("引擎：統一大魔術的主／複屬性效果值（caps）", () => {
  const ss = [{ type: "damage", target: "all", attrs: ["火", "光"], pct: 0, extraByUnify: { caps: [1500, 1500] } }];
  // caster 同時是火、光：火、光屬性精靈各 1 隻
  const lost = (t) => { const st = castOne("統一大魔術", ss, t, { attr: ["火", "光"] }); return 1e12 - st.enemies[0].hp; };
  const b = lost(null), sub = lost("特殊技能「統一大魔術」的複屬性效果值上升500點"), both = lost("特殊技能「統一大魔術」的主屬性效果值上升500點，複屬性效果值上升750點");
  assert.ok(sub > b && both > sub);
});
test("引擎：炸裂大魔術本體 −100、鄰近 +500；反動大魔術封印延長", () => {
  const ss = [{ type: "damage", target: "single", attrs: ["火"], pct: 700 }, { type: "damage", target: "neighbors", attrs: ["火"], pct: 700 }];
  const en = [{ pos: "左", hp: 1e12, attr: "無" }, { pos: "中", hp: 1e12, attr: "無" }, { pos: "右", hp: 1e12, attr: "無" }];
  const loss = (t) => { const st = castOne("炸裂大魔術", ss, t, { enemies: en }); return st.enemies.map((e) => 1e12 - e.hp); };
  const b = loss(null), c = loss("特殊技能「炸裂大魔術」的效果值下降100點，對鄰近敵人的效果值上升500點");
  assert.ok(c.some((x, i) => x < b[i]), "本體傷害下降");
  assert.ok(c.some((x, i) => x > b[i]), "鄰近傷害上升");
  assert.equal(c.filter((x, i) => x > b[i]).length, 2, "左右兩隻鄰近");
  const seal = (t) => castOne("反動大魔術‧蝕", [{ type: "damage", target: "all", attrs: ["火"], pct: 100 }, { type: "selfSeal", turns: 1 }], t).party[0].sealed;
  assert.equal(seal("特殊技能「反動大魔術‧蝕」的封印延長2回合，效果值上升精靈數x100點") - seal(null), 2);
});

test("引擎：紋章（killScale）AS／SS 傷害依打倒張數累積、N 張後限時基礎能力；noEx 的 onKill", () => {
  const t = "每當打倒敵人時，賦予自己提升攻擊特殊技能傷害及答題攻擊傷害的效果（打倒10張卡片達上限值：2000、1000，持續回合數：永續），打倒10張卡片後再賦予提升基礎能力數值的效果（攻擊力：5000、HP：5000、持續回合數：10）";
  const crystals = { c: { fx: PN(t).fx } };
  const mkK = (kills) => { const st = mk({ a: card({ ss1: { cd: 1, type: "x", fx: [{ type: "damage", target: "all", attrs: ["火"], pct: 100 }] } }) }, { crystals, spec: { a: { crystals: ["c"] } } }); st.kills = kills; return st; };
  const asLost = (k) => { const st = mkK(k); runTurn(st, { answer: { color: "火" } }); return 1e12 - st.enemies[0].hp; };
  assert.ok(Math.abs(asLost(5) / asLost(0) - 6) < 1e-6, "打倒 5/10 張：AS 傷害 +500 → ×(100+500)/100");
  assert.ok(Math.abs(asLost(10) / asLost(0) - 11) < 1e-6);
  assert.ok(Math.abs(asLost(99) / asLost(0) - 11) < 1e-6, "夾在上限");
  const ssLost = (k) => { const st = mkK(k); st.party[0].charge = 1; runTurn(st, { ss: [{ pos: 1 }], answer: null }); return 1e12 - st.enemies[0].hp; };
  assert.ok(ssLost(10) > ssLost(0) * 10, "SS 傷害 +2000（效果值 100 → 2100）");
  // N 張：限時基礎能力
  const st = mk({ a: card() }, { crystals, spec: { a: { crystals: ["c"] } }, enemies: [{ pos: "左", hp: 1, attr: "火" }, { pos: "中", hp: 1e12, attr: "火" }] });
  const a0 = atkOf(st, st.party[0]); st.kills = 9;
  runTurn(st, { answer: { color: "火" } });
  assert.equal(st.kills, 10);
  assert.equal(atkOf(st, st.party[0]), a0 + 5000);
  // 擊破・強化攻擊：使用 EX-AS 時無效
  const kc = { k: { fx: P("名：每當打倒5個敵人時，提升自己的攻擊力2回合（效果值：100）。使用EXAS時無效。").fx } };
    const buffs = (ex) => { const s2 = mk({ a: card() }, { crystals: kc, spec: { a: { crystals: ["k"] } }, enemies: [{ pos: "左", hp: 1, attr: "火" }, { pos: "中", hp: 1e12, attr: "火" }] }); s2.kills = 4; if (ex) s2.party[0].exLeft = 3; runTurn(s2, { answer: { color: "火" } }); return (s2.team.buffs || []).length; };
  assert.equal(buffs(false), 1);
  assert.equal(buffs(true), 0, "EX-AS 中：無效");
});

test("引擎：刻印（第 5 回合／開場強敵發動；金剛、會心、反擊、目標種族）", () => {
  const cond = "/【條件】「強敵出現」或是「經過5回合」時可發動（於復活、分裂、增援下出現的強敵則非條件對象）";
  const mkI = (eff, { who = "a", enemies = [hit(1000)], race } = {}) => { const crystals = { i: cr(eff + cond) }; return mk({ a: card({ race }), b: card({ race: race || "魔族" }) }, { crystals, spec: { [who]: { crystals: ["i"] } }, enemies }); };
  // 金剛：T5 起 3 回合敵方傷害失效
  const kon = mkI("金剛：【效果】賦予自己傷害和技能的效果（部份技能效果除外）失效的刻印3回合");
  const losses = []; for (let i = 0; i < 9; i++) { const h = kon.party[0].hp; runTurn(kon, { answer: { color: "火" } }); losses.push(h - kon.party[0].hp); }
  assert.deepEqual(losses.map((x) => x > 0), [true, true, true, true, false, false, false, true, true]);
  // 會心：自己的答題攻擊 T5 起 ×1.5（rules.critMult 預設）
  const run9 = (st) => { const dm = []; for (let i = 0; i < 9; i++) { const h = st.enemies[0].hp; runTurn(st, { answer: { color: "火" } }); dm.push(h - st.enemies[0].hp); } return dm; };
  const e1 = [{ pos: "左", hp: 1e12, attr: "火" }];
  const withI = run9(mkI("會心：【效果】賦予自己答題攻擊必定爆擊的刻印3回合", { enemies: e1 })), base = run9(mk({ a: card(), b: card() }, { enemies: e1 }));
  assert.deepEqual(withI.map((x, i) => Math.round(x / base[i] * 100) / 100), [1, 1, 1, 1, 1.25, 1.25, 1.25, 1, 1], "T5–T7：兩隻裡只有 a 爆擊（×1.5）→ 合計 1.25；T8 結束");
  // 反擊：直接給 counter
  const ctr = mkI("反擊：【效果】賦予自己對敵方的行動進行反擊（效果值：2000）的刻印3回合");
  for (let i = 0; i < 4; i++) runTurn(ctr, { answer: { color: "火" } });
  assert.equal(ctr.party[0].counter, undefined);
  runTurn(ctr, { answer: { color: "火" } });
  assert.equal(ctr.party[0].counter?.eff, 2000);
  // 對目標種族的單一隊友：第一位符合的（b 是魔族）
  const tg = mkI("反擊：【效果】對目標種族的單一隊友賦予對敵方的行動進行反擊（效果值：1200）的刻印2回合/【目標種族】魔族、妖精", { race: undefined });
  for (let i = 0; i < 5; i++) runTurn(tg, { answer: { color: "火" } });
  assert.equal(tg.party[0].counter, undefined, "a 沒有種族");
  assert.equal(tg.party[1].counter?.eff, 1200);
  // 強敵出現：開場有 boss 的敵人時第 1 回合就發動
  const bs = mkI("會心：【效果】賦予自己答題攻擊必定爆擊的刻印3回合", { enemies: [{ pos: "左", hp: 1e12, attr: "火", boss: true }] });
  runTurn(bs, { answer: { color: "火" } });
  assert.equal(bs.party[0].inscr?.["會心"], 2, "T1 發動、回合結束 −1");
});

// ---------- 傳奇型態時的限時效果：引擎 ----------
const mkL = (text, { enemies = [{ pos: "左", hp: 1e12, attr: "火" }], as2 = { fx: [] }, crystal = true, race } = {}) => {
  const crystals = crystal ? { c: cr(text) } : {};
  const st = mk({ a: card({ race, ss2: { cd: 2, fx: [] }, as2, lPotentials: [] }) }, { crystals, spec: { a: { crystals: crystal ? ["c"] : [] } }, enemies });
  st.party[0].charge = 2; // SS2 充滿 → 第一題進 L（onLEnter）
  return st;
};
test("引擎：傳奇型態時的自己爆擊（期望值／必定）、EX-AS 時無效", () => {
  // 進 L 的那一題（AS 先結算）不算；看第 2 題
  const dm = (text, pre) => { const st = mkL(text, { crystal: !!text }); pre?.(st); runTurn(st, { answer: { color: "火" } }); const h = st.enemies[0].hp; runTurn(st, { answer: { color: "火" } }); return h - st.enemies[0].hp; };
  const base = dm(null);
  assert.ok(Math.abs(dm("傳奇型態時僅自己必定爆擊3回合") / base - 1.5) < 1e-9);
  assert.ok(Math.abs(dm("傳奇型態時僅自己有80%的機率發動爆擊1回合") / base - 1.4) < 1e-6, "期望值 1+0.8×0.5（1 回合：進 L 後的第一題）");
  assert.equal(dm("傳奇型態時僅自己有極低機率發動爆擊2回合") / base, 1, "極低機率＝rules.critRate（預設 0）");
  assert.ok(Math.abs(dm("傳奇型態時必定爆擊2回合（僅自己）。使用EXAS時無效。") / base - 1.5) < 1e-9);
  const withEx = (() => { const st = mkL("傳奇型態時必定爆擊2回合（僅自己）。使用EXAS時無效。"); st.party[0].card.ex = { fx: [{ type: "note" }], turns: "L" }; runTurn(st, { answer: { color: "火" } }); const h = st.enemies[0].hp; runTurn(st, { answer: { color: "火" } }); return h - st.enemies[0].hp; })();
  assert.ok(Math.abs(withEx / base - 1) < 1e-9, "EX-AS 生效中：這條無效");
});
test("引擎：傳奇型態時的迴避（自己必定／全隊期望值）、攻擊延遲（rules.procRoll）", () => {
  const lost = (text, rules) => { const st = mkL(text); Object.assign(st.rules, rules); const h = st.party[0].hp; runTurn(st, { answer: { color: "火" } }); return h - st.party[0].hp; };
  const en = [hit(1000)];
  const run = (text, rules) => { const st = mkL(text, { enemies: [hit(1000)] }); Object.assign(st.rules, rules); const h = st.party[0].hp; runTurn(st, { answer: { color: "火" } }); return h - st.party[0].hp; };
  assert.equal(run("傳奇型態時僅自己可迴避敵人的攻擊3回合"), 0);
  assert.equal(run("傳奇型態時，全隊有30%機率迴避敵人的攻擊3回合。"), 700);
  assert.equal(run("傳奇型態時有25%機率使攻擊延遲1回合"), 0, "procRoll 0 < 25%：延遲，敵人沒動");
  assert.equal(run("傳奇型態時有25%機率使攻擊延遲1回合", { procRoll: 0.5 }), 1000);
  assert.ok(en && lost);
});
test("引擎：傳奇型態時的敵單體弱化、化為虛無、AS 2 次＋攻擊", () => {
  const e2 = [{ pos: "左", hp: 1e12, attr: "火" }, { pos: "中", hp: 1e12, attr: "火" }];
  const w = mkL("傳奇型態時，使敵方單體對全屬性的防禦力弱化2回合（效果值：50）", { enemies: e2 });
  runTurn(w, { answer: { color: "火" } });
  assert.deepEqual(w.enemies.map((e) => e.weaken["火"]).sort(), [50, undefined], "只有一隻（單體：優先打的那隻）");
  const k = mkL("傳奇型態時3回合後使敵方單體化為虛無（對部分敵方無效）", { enemies: [{ pos: "左", hp: 1e12, attr: "火" }, { pos: "右", hp: 1e12, attr: "火", boss: true }] });
  for (let i = 0; i < 4; i++) runTurn(k, { answer: { color: "火" } });
  assert.equal(k.enemies[0].dead, true); assert.equal(k.enemies[1].dead, false, "Boss 無效");
  const x = mkL("傳奇型態時，在7回合之內，將自己的AS攻擊次數提升為2次，並提升自己的攻擊力（效果值：700）");
  runTurn(x, { answer: { color: "火" } });
  assert.equal(x.team.asExtras?.length, 1); assert.equal(x.team.buffs?.[0].value, 700);
});
test("引擎：傳奇型態時 ATK／受傷倍率／回復失效、戰鬥結束回復", () => {
  const t = "傳奇型態時ATK提升3000、受到的傷害增加5%、任何回復失效";
  const st = mkL(t, { enemies: [hit(1000)], as2: { fx: [{ type: "asHeal", pct: 50 }] } }), base = mkL(null, { crystal: false, enemies: [hit(1000)], as2: { fx: [{ type: "asHeal", pct: 50 }] } });
  for (const q of [st, base]) q.party[0].hp = 50000;
  const a0 = atkOf(base, base.party[0]);
  runTurn(st, { answer: { color: "火" } }); runTurn(base, { answer: { color: "火" } });
  assert.equal(atkOf(st, st.party[0]), a0 + 3000, "L 中 ATK +3000");
  assert.ok(base.party[0].hp > 50000 + 1000, "對照組：AS 回復有效");
  assert.equal(st.party[0].hp, 50000 - 1050, "回復失效、受傷 ×1.05");
  const e = mkL("傳奇型態時，戰鬥結束後回復全體隊友35％HP");
  runTurn(e, { answer: { color: "火" } }); // 進 L
  assert.equal(e.party[0].inL, true);
  e.party[0].hp = 10000; e.enemies[0].hp = 1; const mx = maxHp(e, e.party[0]);
  runTurn(e, { answer: { color: "火" } }); // 打倒：戰鬥結束時仍在 L
  endHeal(e); // run() 在戰鬥清場後呼叫
  assert.equal(e.party[0].hp, 10000 + Math.floor(mx * 0.35));
});

test("刻印：說明自帶小標題「會心：【效果】…」（名稱：小標題：說明）也認得", () => {
  const r = P("鎧甲【刻印】：會心：【效果】賦予自己答題攻擊必定爆擊的刻印3回合/【條件】「強敵出現」或是「經過5回合」時可發動（於復活、分裂、增援下出現的強敵則非條件對象）");
  assert.equal(r.applied, true); assert.deepEqual(r.fx, [{ type: "inscription", kind: "會心", turns: 3 }]);
});
test("引擎：SS 追加效果（強化精靈＋回復／攻擊提升／減傷）、持續回合數減少", () => {
  const cast = (text, fx = [], type = "強化精靈") => { const st = castOne(type, fx, text); return st; };
  const a = cast("賦予特殊技能「強化精靈」的效果，並逐漸回復全體隊友的HP4回合(效果值：10)");
  assert.deepEqual(a.team.regens.map((r) => r.pct), [10]); // turns 4 → 回合結束後 3
  const b = cast("賦予特殊技能「強化精靈」的效果之外，再賦予全體隊友持續回復HP以及攻擊力提升的效果2回合(效果值：5、50)");
  assert.equal(b.team.regens.length, 1); assert.equal(b.team.buffs[0].value, 50);
  const c = cast("賦予特殊技能「強化精靈」的效果之外，再賦予全體隊友防禦減輕的效果2回合（效果值：15）");
  assert.equal(c.team.reduces[0].value, 15);
  assert.deepEqual(cast(null).team.regens ?? [], [], "沒結晶：沒有追加");
  const d = cast("特殊技能「強化反轉・聖」、「強化反轉・邪」、「強化反轉・聖邪」的持續回合數最多減少6", [{ type: "atkBuff", value: 100, turns: 10 }], "強化反轉・聖");
  assert.equal(d.team.buffs[0].turns, 3, "10 − 6 ＝ 4，回合結束後 3");
  const e = cast("特殊技能「強化反轉‧聖」、「強化反轉‧邪」、「強化反轉‧聖邪」的持續回合數減少2", [{ type: "atkBuff", value: 100, turns: 4 }], "強化反轉‧聖");
  assert.equal(e.team.buffs[0].turns, 1, "4 − 2 ＝ 2，回合結束後 1");
});
test("引擎：AS 短寫法結晶（精神抖擻攻擊／回復）、被動爆擊、系列回復", () => {
  const dmg = (t, asFx) => { const st = mk({ a: card({ as1: { fx: asFx } }) }, { crystals: t ? { c: cr(t) } : {}, spec: { a: { crystals: t ? ["c"] : [] } } }); runTurn(st, { answer: { color: "火" } }); return 1e12 - st.enemies[0].hp; };
  const hi = [{ type: "asDamage", target: "single", eff: 0, cond: { hpAbove: 50 } }];
  assert.ok(Math.abs(dmg("精神抖擻攻擊的效果值上升500點", hi) / dmg(null, hi) - 6) < 1e-6);
  assert.ok(Math.abs(dmg("有20％的機率發動爆擊（提升爆擊機率的效果可重複）", hi) / dmg(null, hi) - 1.1) < 1e-6, "期望值 1+0.2×0.5");
  const heal = (t) => { const st = mk({ a: card({ as1: { fx: [{ type: "asHeal", pct: 10 }] } }) }, { crystals: t ? { c: cr(t) } : {}, spec: { a: { crystals: t ? ["c"] : [] } } }); st.party[0].hp = 1; runTurn(st, { answer: { color: "火" } }); return st.party[0].hp; };
  assert.ok(heal("回復的效果值上升3點") > heal(null));
  // 系列回復：卡名含「黃昏無夢者」的精靈
  const st = mk({ a: card({ name: "黃昏無夢者・卡" }), b: card({ name: "別人" }) }, { crystals: { c: cr("戰鬥結束後，回復「黃昏無夢者」精靈10%HP") }, spec: { a: { crystals: ["c"] } } });
  st.party.forEach((u) => { u.hp = 1000; });
  endHeal(st);
  assert.equal(st.party[0].hp, 1000 + Math.floor(maxHp(st, st.party[0]) * 0.1)); assert.equal(st.party[1].hp, 1000);
});
test("引擎：進入頭目戰時（onBossEnter：SS 次數 +N、充填全滿、基礎能力、AS 2 次）", () => {
  const mkB = (t, boss) => mk({ a: card(), b: card() }, { crystals: { c: cr(t) }, spec: { a: { crystals: ["c"] } }, enemies: [{ pos: "左", hp: 1e12, attr: "火", ...(boss ? { boss: true } : {}) }] });
  const s1 = mkB("進入頭目戰時，賦予隊伍全體精靈特殊技能使用次數+2的效果2回合", true);
  assert.deepEqual([s1.team.ssPlus, s1.team.ssPlusBy], [2, 2]);
  s1.party[0].card.ss1 = { cd: 1, fx: [] }; s1.party[0].charge = 1; runTurn(s1, { ss: [{ pos: 1 }], answer: null });
  assert.equal(s1.ssUsedTotal, 3, "放 1 次 SS ＝ 算 1+2 次");
  assert.equal(mkB("進入頭目戰時，賦予隊伍全體精靈特殊技能使用次數+2的效果2回合", false).team.ssPlus, undefined, "不是頭目戰：不發動");
  const s2 = mkB("進入頭目戰時，使隊伍全體精靈的技能充填全滿", true);
  assert.deepEqual(s2.party.map((u) => u.charge), [99, 99], "充填到最大（ss2 cd 99）");
  const s3 = mkB("進入頭目戰時，在10回合之內，提升全體隊友攻擊力與HP的基礎能力數值（效果值：1500、15000）（提升基礎能力數值的效果不受詛咒影響，亦不重複）", true);
  assert.equal(atkOf(s3, s3.party[1]), 10200 + 1500);
  const s4 = mkB("進入頭目戰時，在2回合之內，將全體隊友AS攻擊次數提升為2次，再給予提升攻擊力的效果（效果值：300）（部分任務中無效；效果不會重複）", true);
  assert.equal(s4.team.asExtras.length, 1); assert.equal(s4.team.buffs[0].value, 300);
});
test("引擎：牌組屬性數的隊友能力值、龍族與戰士種族的自己能力值", () => {
  const c1 = cr("根據牌組中包含的屬性數量，提升火屬性全體隊友的攻擊力（1個以上：100，3個以上：250，5個：500）");
  const st = mk({ a: card(), b: card({ attr: ["水"] }) }, { crystals: { c1 }, spec: { a: { crystals: ["c1"] } } });
  assert.equal(atkOf(st, st.party[0]), 10200 + 100, "2 種屬性：1 個以上");
  assert.equal(atkOf(st, st.party[1]), 10200, "水屬性不在對象");
  const c2 = cr("龍族與戰士種族的攻擊力及HP上升200點");
  const s2 = mk({ a: card({ race: "戰士" }), b: card({ race: "魔族" }) }, { crystals: { c2 }, spec: { a: { crystals: ["c2"] }, b: { crystals: ["c2"] } } });
  assert.equal(atkOf(s2, s2.party[0]), 10400); assert.equal(atkOf(s2, s2.party[1]), 10200);
});

test("大結晶：使全體隊友「強制前進」N 回合＝NOOP（附原因，推測只是跳過一波）", () => {
  for (const [t, n] of [["使全體隊友「強制前進」2回合", 2], ["使全體隊友「強制前進」5回合", 5]]) {
    const r = parseBig(t);
    assert.equal(r.status, "full"); assert.equal(r.fx.length, 1);
    assert.deepEqual([r.fx[0].type, r.fx[0].noop], ["note", true]);
    assert.ok(r.fx[0].why.includes(`${n} 回合`) && r.fx[0].why.includes("不建模"));
  }
});

test("引擎：賦予雙重AS 追加 AS 效果值、阻隔傷害的阻隔值", () => {
  const eff = (attr, t) => castOne("賦予雙重AS", [{ type: "asExtra", who: null, times: 1, turns: 3 }], t, { attr: [attr] }).team.asExtras[0].eff;
  const t = "在特殊技能「賦予雙重AS」的效果中，再賦予提升攻擊力的效果（效果值：300），持續回合數增加2，裝備此結晶之精靈的主屬性若為水屬性，再增加提升攻擊力的效果（效果值：250）";
  assert.equal(eff("火", t), 300); assert.equal(eff("水", t), 550, "主屬性水：再增加 250"); assert.equal(eff("火", null), 0);
  const blk = (t) => castOne("阻隔傷害", [{ type: "allyBlock", value: 1000, turns: 3 }], t).team.allyBlock;
  assert.equal(blk("特殊技能「阻隔傷害」的阻隔效果提升300，持續回合數增加1"), 1300); assert.equal(blk(null), 1000);
});
test("引擎：隊友的特殊技能「弱化大魔術」弱化 +N（結晶在別的隊友身上；主屬性看裝備者）", () => {
  const t = "隊友的特殊技能「弱化大魔術」的弱化效果值上升65點，裝備此結晶之精靈的主屬性若為雷、闇屬性，再上升35點";
  const ss = { cd: 1, type: "弱化大魔術(單體)", fx: [{ type: "attrWeaken", attr: "all", value: 50, turns: 3 }] };
  const w = (holderAttr, crystals = { c: cr(t) }) => { const st = mk({ a: card({ attr: [holderAttr] }), b: card({ ss1: ss }) }, { crystals, spec: { a: { crystals: Object.keys(crystals) } } }); st.party[1].charge = 1; runTurn(st, { ss: [{ pos: 2 }], answer: null }); return st.enemies[0].weaken["火"]; };
  assert.equal(w("火"), 50 + 65); assert.equal(w("雷"), 50 + 100, "裝備者主屬性雷：65+35"); assert.equal(w("火", {}), 50);
});
test("引擎：協力戰鬥（rules.coop；預設不計）致命傷害 N%HP 復活一次＋開場能力值", () => {
  const t = "協力戰鬥中即使遭受致命傷害，也可使隊友以100%HP狀態回復＆復活（僅限一次），並在戰鬥開始時提升隊友2000HP和攻擊力";
  const run = (rules) => { const st = mk({ a: card() }, { crystals: { c: cr(t) }, spec: { a: { crystals: ["c"] } }, enemies: [hit(1e9)], rules }); const a0 = atkOf(st, st.party[0]); runTurn(st, { answer: { color: "火" } }); return [st.party[0].dead, atkOf(st, st.party[0]) - 10200, a0]; };
  assert.deepEqual(run({}).slice(0, 2), [true, 0], "單人任務：不計");
  assert.deepEqual(run({ coop: true }).slice(0, 2), [false, 2000], "協力：復活一次、能力 +2000");
});

test("引擎：最後一擊時全隊回復 N%（自己的答題攻擊打倒敵人）", () => {
  const t = "給予敵方最後一擊時，隊友的HP回復15%";
  const run = (crystals) => { const st = mk({ a: card(), b: card() }, { crystals, spec: { a: { crystals: Object.keys(crystals) } }, enemies: [{ pos: "左", hp: 1, attr: "火" }] }); st.party[1].hp = 1000; runTurn(st, { answer: { color: "火" } }); return st.party[1].hp; };
  const base = run({}); assert.ok(base <= 1000); assert.ok(run({ c: cr(t) }) > base + 100);
});
