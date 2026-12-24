// 2026-12-12 第十批：潛能／結晶的「只顯示」殘餘（型態／隊長條件的隊友能力值、N% 存活、AD 計量表、不受詛咒影響、AS 結晶條件句、刻印…）。
// 規則用維基原文；引擎案例各一個。推測處在 potfx.js／engine.js 的註解標了「推測」。
import test from "node:test";
import assert from "node:assert/strict";
import { buildParty, startBattle, runTurn, maxHp, atkOf } from "../engine.js";
import { parsePotential as P } from "../potfx-more.js";
import { parseBig, parseAS } from "../skillfx-more.js";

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

// ---------- SS 的其他欄位：引擎 ----------
const castOne = (ssType, ssFx, crystalText, { enemies, attr = ["火"] } = {}) => {
  const crystals = crystalText ? { c: cr(crystalText) } : {};
  const st = mk({ a: card({ attr, ss1: { cd: 1, type: ssType, fx: ssFx } }) }, { crystals, spec: { a: { crystals: crystalText ? ["c"] : [] } }, enemies });
  st.party[0].charge = 1; runTurn(st, { ss: [{ pos: 1 }], answer: null });
  return st;
};
test("引擎：統一大魔術的主／複屬性效果值（caps）", () => {
  const ss = [{ type: "damage", target: "all", attrs: ["火", "光"], pct: 0, extraByUnify: { caps: [1500, 1500] } }];
  // caster 同時是火、光：火、光屬性精靈各 1 隻
  const lost = (t) => { const st = castOne("統一大魔術", ss, t, { attr: ["火", "光"] }); return 1e12 - st.enemies[0].hp; };
  const b = lost(null), sub = lost("特殊技能「統一大魔術」的複屬性效果值上升500點"), both = lost("特殊技能「統一大魔術」的主屬性效果值上升500點，複屬性效果值上升750點");
  assert.ok(sub > b && both > sub);
});

// ---------- 傳奇型態時的限時效果：引擎 ----------
const mkL = (text, { enemies = [{ pos: "左", hp: 1e12, attr: "火" }], as2 = { fx: [] }, crystal = true, race } = {}) => {
  const crystals = crystal ? { c: cr(text) } : {};
  const st = mk({ a: card({ race, ss2: { cd: 2, fx: [] }, as2, lPotentials: [] }) }, { crystals, spec: { a: { crystals: crystal ? ["c"] : [] } }, enemies });
  st.party[0].charge = 2; // SS2 充滿 → 第一題進 L（onLEnter）
  return st;
};

test("刻印：說明自帶小標題「會心：【效果】…」（名稱：小標題：說明）也認得", () => {
  const r = P("鎧甲【刻印】：會心：【效果】賦予自己答題攻擊必定爆擊的刻印3回合/【條件】「強敵出現」或是「經過5回合」時可發動（於復活、分裂、增援下出現的強敵則非條件對象）");
  assert.equal(r.applied, true); assert.deepEqual(r.fx, [{ type: "inscription", kind: "會心", turns: 3 }]);
});

test("大結晶：使全體隊友「強制前進」N 回合＝NOOP（附原因，推測只是跳過一波）", () => {
  for (const [t, n] of [["使全體隊友「強制前進」2回合", 2], ["使全體隊友「強制前進」5回合", 5]]) {
    const r = parseBig(t);
    assert.equal(r.status, "full"); assert.equal(r.fx.length, 1);
    assert.deepEqual([r.fx[0].type, r.fx[0].noop], ["note", true]);
    assert.ok(r.fx[0].why.includes(`${n} 回合`) && r.fx[0].why.includes("不建模"));
  }
});
