// 2026-12-11 第三批：多段機制（簡單模型，皆為「依說明」推測；原文取自 COVERAGE.tsv）
import test from "node:test";
import assert from "node:assert/strict";
import { parseAS, parseSS } from "../skillfx-more.js";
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
