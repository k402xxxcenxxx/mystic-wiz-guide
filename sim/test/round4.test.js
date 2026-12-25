// 2026-12-11 第四批：規則（維基原文＝COVERAGE.tsv 的範例）＋引擎案例。
// 引擎行為多為「依說明」的簡單模型，推測處在 engine.js／skillfx.js 的註解標了「推測」。
import test from "node:test";
import assert from "node:assert/strict";
import { parseAS, parseSS, parseBig } from "../skillfx-more.js";
import { parsePotential as P } from "../potfx-more.js";
import { buildParty, startBattle, runTurn, maxHp } from "../engine.js";

const has = (r, type) => r.fx.some((f) => f.type === type);
const CASES = [
  // --- AS：條件抽走（複合條件、題目顏色數）、各種「又再加重／提升」寫法 ---
  [parseAS, "提升給予敵方單體的傷害（效果值：200），並給予種族為天使、魔族的敵人特效傷害（效果值：800），問題類型擁有2種以上的顏色時又再加重傷害（效果值：1100）", "asDamage"],
  [parseAS, "問題類型擁有2種顏色以上時，提升給予敵方單體的傷害（效果值：1100）", "asDamage"],
  [parseAS, "5連鎖且剩餘HP在90%以上時，可提升給予敵方的傷害（效果值：600）", "asDamage"],
  [parseAS, "對雷屬性以外敵方單體發動特效3連擊（效果值：700），10連鎖時再提升特效傷害（效果值：700），20連鎖時又再提升（效果值：700）", "asDamage"],
  [parseAS, "給予種族為龍族的敵方單體特效傷害（效果值：450）", "asDamage"],
  [parseAS, "剩餘HP在50%以上時，提升給予敵方單體的傷害（效果值：200），並給予種族為戰士以外的敵人特效傷害（效果值：700）", "asDamage"],
  [parseAS, "提升火、雷屬性全體隊友的攻擊力（效果值：60），複屬性為火、雷屬性時又再提升（效果值：50），5連鎖時可提升給予敵方單體的傷害（效果值：450），10連鎖時又再提升（效果值：400）", "asDamage"],
  [parseAS, "回復全體隊友的HP（效果值：12），再減輕10%全屬性傷害", "asPartyReduce"],
  [parseAS, "給予敵方全體傷害（效果值：100），並減輕10％全屬性傷害，若為隊長時再減輕10％全屬性傷害", "asPartyReduce"],
  [parseAS, "連續攻擊敵方單體3次（效果值：150），20連鎖時提升傷害（效果值：1000），40連鎖時又再提升（效果值：1000）。60連鎖時提升給予敵方單體的傷害（效果值：1500），80連鎖時再提升（效果值：1500），100連鎖時又再提升（效果值：1500）", "asDamage"],
  [parseAS, "連續攻擊敵方單體3次（效果值：400），10連鎖時提升為5次並加重傷害（效果值：1000），20連鎖時提升為7次再加重傷害（效果值：1000）", "asDamage"],
  // --- AS：EX-AS 版數值、自身代價、多次發動／全體化／貫穿 ---
  [parseAS, "【持續回合數：7回合】賦予全體隊友回復、減輕全屬性傷害以及提升攻擊力的效果（效果值：5、5、30），若為EX-AS的精靈則賦予回復、減輕全屬性傷害以及提升攻擊力的效果（效果值：25、15、150）", "asHeal"],
  [parseAS, "達成條件時，賦予全體隊友減輕全屬性傷害以及提升攻擊力的效果（效果值：2、10），若為EX-AS的精靈則賦予減輕全屬性傷害以及提升攻擊力的效果（效果值：15、300）", "asTeamBuff"],
  [parseAS, "使全體隊友1500以下的全屬性傷害失效10回合，並賦予回復以及提升攻擊力的效果（效果值：2、20），若為EX-AS的精靈則賦予回復以及提升攻擊力的效果（效果值：20、200）", "asAllyBlock"],
  [parseAS, "3連鎖時可使用MAXHP的15%，連續攻擊敵方單體3次（效果值：200）", "asSelfCost"],
  [parseAS, "達成條件時，發動2次AS，並轉為全體化，並加重傷害（效果值：500）", "asRepeat"],
  [parseAS, "消耗全體隊友MAXHP的5%，貫穿防禦、阻隔傷害1回合，並加重傷害（效果值：1500），5連鎖時再加重傷害（效果值：1500）", "asDamage"],
  // --- SS ---
  [parseSS, "無視技能反擊，使敵方單體的攻擊延遲2回合", "delay"],
  [parseSS, "使敵方單體的攻擊延遲2回合，剩餘HP在25%以下時又再延遲2回合", "delay"],
  [parseSS, "提升自己的攻擊力1回合（效果值：200），自身處於詛咒或異常狀態時又再提升（效果值：800）", "atkBuff"],
  [parseSS, "無視技能反彈，消耗自己MAXHP的75%，給予敵方全體火屬性傷害（效果值：4650），並僅賦予自己技能充填的效果（效果值：3）", "chargeSelf"],
  [parseSS, "賦予全體隊友持續回復的效果4回合（效果值：40）（發動中僅自己無法行動）", "regen"],
  [parseSS, "賦予全體隊友提升攻擊力的效果4回合（效果值：650）（發動中僅自己無法行動）", "atkBuff"],
  [parseSS, "逐漸回復全體隊友的HP2回合並減輕傷害，又再提升攻擊力（效果值：5、5、50）", "regen"],
  [parseSS, "減少全體隊友500攻擊力，並提升全體隊友500HP（上限值：2000），並回復HP（效果值：50）", "statUp"],
  [parseSS, "6回合內即使遭受致命傷害，也可以20%HP狀態復活（僅限一次）；消耗5連鎖時又再延長3回合", "guts"],
  [parseSS, "給予敵方單體雷屬性傷害（效果值：400），再使敵方防禦力弱化5回合（效果值：20），消耗5連鎖時又再弱化（效果值：10）", "attrWeaken"],
  [parseSS, "無視技能反彈減少敵方單體25%HP，剩餘HP在60%以下時再減少15%HP [目前血量]", "ratioDamage"],
  [parseSS, "提升全體隊友1000攻擊力和HP（上限值：6000），並回復全體隊友的HP（效果值：25），再依照傳奇型態的精靈數提升1000攻擊力和HP（上限：5階段）", "statUp"],
  [parseSS, "將問題類型化為雷屬性，並隨機賦予減輕傷害、技能充填、連鎖及提升攻擊力其中之一的效果（效果值：25、1、2、50）", "panelSpecial"],
  [parseSS, "將所有問題類型化為火、水、雷屬性5回合，並賦予減輕全屬性傷害和技能充填的效果（效果值：25、3）", "panelSpecial"],
  [parseSS, "給予敵方全體水屬性傷害（效果值：100），再給予水屬性傷害10回合（效果值：100），再依照給予敵方最後一擊的次數連鎖數加1", "chainPerKill"],
  [parseSS, "特大幅提升自己的攻擊力1回合 [+350%]", "atkBuff"],
  [parseSS, "3回合之內依據回答時間賦予特殊效果（3秒內連鎖數增加「效果值：2」；2秒內再減輕傷害「效果值：10」；1秒內再強化傷害「效果值：800」）非EXCELLENT回答時消耗全體隊友MAXHP的10％", "timeBuff"],
  [parseSS, "5回合之內依據回答時間賦予特殊效果（4秒內：增加連鎖數（效果值：3），3秒內：回復（效果值：50），2秒內：回復異常狀態，1秒內：減輕全屬性傷害（效果值：75），非EXCELLENT回答時消耗全體隊友MAXHP的10%）", "timeBuff"],
  [parseSS, "回復全體隊友全部HP，5回合之內依據回答時間賦予特殊效果（4秒內連鎖數增加「效果值：6」；3秒內回復HP「效果值：50」；2秒內又再回復異常狀態；1秒內又再減輕傷害「效果值：50」）", "timeBuff"],
  // --- 第四批後段：HP／累計承受次數條件、固定值減傷、SS 盤面與虛無、平均回答時間 ---
  [parseAS, "連續攻擊敵方單體3次（效果值：200），10連鎖時又再連續攻擊3次，且提升給予敵方的傷害（效果值：550）", "asDamage"],
  [parseAS, "貫穿防禦、阻隔傷害1回合，並加重傷害（效果值：900），15連鎖時又再加重（效果值：1200）", "asDamage"],
  [parseAS, "AS範圍轉為全體化2回合，剩餘HP在15%以下時加重傷害（效果值：2500）", "asDamage"],
  [parseAS, "減輕全體隊友受到的全屬性傷害（效果值：2000）。回復全屬性隊友的HP（效果值：10）。提升全屬性隊友的攻擊力（效果值：100），擁有複屬性的精靈又再提升（效果值：100）", "asAllyBlock"],
  [parseAS, "【持續回合數：達成條件時】減輕全體隊友的全屬性傷害（效果值：5）。全體隊友獲得阻隔傷害的效果（效果值：1000）", "asAllyBlock"],
  [parseAS, "減輕10%全屬性傷害。消耗全體隊友MAXHP的5%，連續攻擊敵方單體3次（效果值：700），任務中的累計承受傷害次數為20次以上時再加重傷害（效果值：1300）。HP在90％以下時提升給予敵方單體的傷害（效果值：700），70％以下時又再提升（效果值：1000）", "asDamage"],
  [parseSS, "無視技能反彈，消耗自身MAXHP的50%，給予敵方單體火屬性傷害（效果值：4000）", "selfDamagePct"],
  [parseSS, "賦予問題類型減輕25%傷害和技能充填加1的效果（效果在使用特殊技能前不會重複）", "panelSpecial"],
  [parseSS, "使用全體隊友MAXHP的50%，賦予連鎖數加3和問題類型技能充填加1的效果（效果在使用特殊技能前不會重複）", "panelSpecial"],
  [parseSS, "5回合以內，將所有問題類型化為火、水、雷屬性並賦予增加連鎖數的效果（效果值：5），20連鎖以上時再賦予提升攻擊力的效果（效果值：350）", "panelSpecial"],
  [parseSS, "無視技能反彈3回合後使敵方全體化為虛無（對部分敵方無效）", "timedKill"],
  [parseSS, "給予敵方全體雷屬性傷害（效果值：500），若平均回答時間越快則再給予水屬性敵方特效傷害（效果值：125）（上限值：500）", "damage"],
  [parseSS, "無視技能反彈給予敵方全體火、闇屬性傷害（效果值：120），若平均回答時間越快則再加重傷害（效果值：80）（上限：4階段）", "damage"],
  [parseSS, "每回合消耗隊友MAXHP的10%，提升隊友的攻擊力4回合（效果值：90），若平均回答時間越快則又再提升（效果值：40）（上限值：160），並有極低機率發動爆擊", "atkBuff"],
  // --- 大結晶 ---
  [parseBig, "賦予全體隊友「鐵壁‧極」的效果4回合（效果發動中無法行動）", "allyBlock"],
  [parseBig, "賦予隊伍裡兩側之精靈「鐵壁‧極」的效果3回合（效果發動中無法行動）", "selfSeal"],
  [parseBig, "10回合內隊友精靈受到毒傷害時，賦予其傷害量2倍的回復效果", "poisonHeal"],
  [parseBig, "賦予全體隊友消除技能充填失效的效果1回合", "dischargeGuard"],
  [parseBig, "賦予全體隊友〈阻隔傷害〉的效果1回合（效果值：3000）", "allyBlock"],
  [parseBig, "多段式物理反擊待機5回合，且僅在對『貫穿防禦攻擊』反擊時加重傷害（效果值：100）", "counter"],
  [parseBig, "全體隊友技能物理反擊待機5回合，且物理反擊時加重傷害（效果值：300）", "counter"],
  [parseBig, "全體多段式物理反擊待機5回合，且物理反擊時加重傷害（效果值：1000），而在對『貫穿防禦攻擊』進行物理反擊時加重傷害（效果值：1500）", "counter"],
  [parseBig, "逐漸回復全體隊友的HP2回合並減輕傷害，又再提升攻擊力（效果值：5、5、50）", "regen"],
  [parseBig, "給予敵方全體火屬性傷害（效果值：1000），每次發動效果值提升10倍（上限：3階段）", "bigDamage"],
  [parseBig, "給予敵方全體光屬性傷害（效果值：10000），依照大結晶問題類型出現為止的累積回復量再加重傷害（上限值：15萬回復700000）（大結晶問題類型出現時無法累計）", "bigDamage"],
  [parseBig, "2回合內對回答時間賦予特殊效果（4秒內減輕所受傷害「效果值：5」；3秒內強化傷害「效果值：50」；2秒內回復異常狀態；1秒內連鎖數增加「效果值：3」）", "timeBuff"],
];
test("第四批句型：原文解析為 full", () => {
  for (const [p, t, type] of CASES) { const r = p(t); assert.equal(r.status, "full", `${t} → ${r.rest}`); assert.ok(has(r, type), `${t} 缺 ${type}`); }
});

test("解析細節：條件、EX 數值、旗標、時間階段", () => {
  let r = parseAS("5連鎖且剩餘HP在90%以上時，可提升給予敵方的傷害（效果值：600）");
  assert.deepEqual(r.fx[0].cond, { chainAtLeast: 5, hpAbove: 90 });
  r = parseAS("給予種族為戰士以外的敵方單體特效傷害（效果值：700）");
  assert.deepEqual(r.fx[0].raceSpecial, { races: ["戰士"], eff: 700, except: true });
  r = parseAS("達成條件時，賦予全體隊友減輕全屬性傷害以及提升攻擊力的效果（效果值：2、10），若為EX-AS的精靈則賦予減輕全屬性傷害以及提升攻擊力的效果（效果值：15、300）");
  assert.deepEqual(r.fx.find((f) => f.type === "asTeamBuff"), { type: "asTeamBuff", value: 10, exBonus: 290 });
  assert.equal(r.fx.find((f) => f.type === "asPartyReduce").exValue, 15);
  r = parseAS("達成條件時，發動2次AS，並轉為全體化，並加重傷害（效果值：500）");
  assert.equal(r.fx.find((f) => f.type === "asRepeat").times, 2);
  assert.equal(r.fx.find((f) => f.type === "asDamage").target, "all");
  r = parseAS("消耗全體隊友MAXHP的5%，貫穿防禦、阻隔傷害1回合，並加重傷害（效果值：1500）");
  assert.ok(r.fx.find((f) => f.type === "asDamage").pierceIronwall && r.fx.find((f) => f.type === "asDamage").pierceBlock);
  r = parseSS("3回合之內依據回答時間賦予特殊效果（4秒內回復HP「效果值：5」；3秒內再減輕所受全屬性傷害「效果值：5」；2秒內再回復「效果值：10」；1秒內再回復異常狀態），非EXCELLENT回答時消耗隊友MAXHP的10%");
  assert.deepEqual(r.fx[0], { type: "timeBuff", turns: 3, cost: 10, tiers: [{ sec: 4, kind: "heal", value: 5 }, { sec: 3, kind: "reduce", value: 5 }, { sec: 2, kind: "heal", value: 10 }, { sec: 1, kind: "cure", value: 0 }] });
  r = parseSS("將所有問題類型化為火、水、雷屬性5回合，並賦予減輕全屬性傷害和技能充填的效果（效果值：25、3）");
  assert.deepEqual(r.fx.find((f) => f.type === "panelSpecial").c1, { reduce: 25, charge: 3 });
  r = parseSS("將問題類型化為雷屬性，並隨機賦予減輕傷害、技能充填、連鎖及提升攻擊力其中之一的效果（效果值：25、1、2、50）");
  assert.deepEqual(r.fx.find((f) => f.type === "panelSpecial").c1, { reduce: 6.25, charge: 0.25, chain: 0.5, atk: 12.5 });
  r = parseSS("使敵方單體的攻擊延遲2回合，剩餘HP在25%以下時又再延遲2回合");
  assert.deepEqual(r.fx[1], { type: "delay", turns: 2, cond: { hpBelow: 25 } });
});

test("潛能／結晶：上限值、精靈數、種族隊友、屬性數隊友、AS 全體攻擊", () => {
  const cases = [
    ["特殊技能「純屬性強化」的強化傷害上限值上升100點", "ssBoost"],
    ["特殊技能「災裂大魔術」的效果上限值上升3000點，裝備此結晶之精靈的主屬性若為火或闇屬性，則上限值提升6000點", "ssBoost"],
    ["特殊技能「犧牲魔術」的效果值上升精靈數x80點", "ssBoost"],
    ["特殊技能「犧牲魔術」的效果值上升精靈數x80點，自傷傷害值上升10%", "ssBoost"],
    ["特殊技能「比例削減」的效果值上升15", "ssBoost"],
    ["特殊技能「弱化大魔術」的弱化效果值上升10點", "ssBoost"],
    ["特殊技能「提昇」的傷害上升效果值上升50點", "ssBoost"],
    ["提升種族為神族的全體隊友攻擊力500點", "teamStat"],
    ["根據隊伍中包含的屬性數量，提升雷屬性全體隊友的攻擊力（1個以上：100，3個以上：250，5個：500）", "teamStat"],
    ["答題技能「全體攻擊」的效果值上升100點", "asBoost"],
    ["答題技能「問題類型顏色數攻擊」的效果值上升100點", "asBoost"],
  ];
  for (const [t, type] of cases) { const r = P("測試：" + t); assert.equal(r.applied, true, t + " → " + r.label); assert.ok(r.fx.some((f) => f.type === type), t); }
  assert.deepEqual(P("測試：特殊技能「災裂大魔術」的效果上限值上升3000點，裝備此結晶之精靈的主屬性若為火或闇屬性，則上限值提升6000點").fx, [{ type: "ssBoost", skills: ["災裂大魔術"], field: "cap", value: 3000, mainAttrs: ["火", "闇"], mainValue: 6000 }]);
});

// ---------- 引擎 ----------
const card = (o = {}) => ({ name: "x", short: "x", attr: ["火"], base: { hp: 100000, atk: 10000 }, potentials: [], lPotentials: [],
  as1: { fx: [{ type: "asDamage", target: "single", eff: 0 }] }, as2: { fx: [] }, ss1: { cd: 1, fx: [] }, ss2: { cd: 99, fx: [] }, ...o });
const mk = (cards, enemies = [{ pos: "左", hp: 1e12, attr: "火" }], rules = {}) => {
  const st = buildParty({ team: Object.keys(cards).map((c) => ({ card: c })) }, { cards, crystals: {} }, { normalAttackEff: 0, rand: 1, ...rules });
  startBattle(st, { enemies }, 1);
  return st;
};
const dealt = (st, f) => { const h = st.enemies[0].hp; f(); return h - st.enemies[0].hp; };
const asDmg = (fx, o = {}, cards = {}) => { const st = mk({ a: card({ as1: { fx } }), ...cards }); Object.assign(st.team, o); return dealt(st, () => runTurn(st, { answer: { color: "火" } })); };
const castSS = (st, fx, i = 0) => { st.party[i].card.ss1 = { cd: 1, fx }; st.party[i].charge = 1; runTurn(st, { ss: [{ pos: i + 1 }], answer: null }); };

test("引擎：asRepeat 乘進發動次數；asSelfCost 扣自己 floor(MAXHP×N%)", () => {
  const one = asDmg([{ type: "asDamage", target: "single", eff: 0 }]);
  const two = asDmg([{ type: "asDamage", target: "single", eff: 0 }, { type: "asRepeat", times: 2 }]);
  assert.ok(Math.abs(two / one - 2) < 1e-9);
  const st = mk({ a: card({ as1: { fx: [{ type: "asSelfCost", pct: 15 }, { type: "asDamage", target: "single", eff: 0 }] } }), b: card() });
  const hp0 = st.party[0].hp; runTurn(st, { answer: { color: "火" } });
  assert.equal(hp0 - st.party[0].hp, Math.floor(maxHp(st, st.party[0]) * 0.15)); assert.equal(st.party[1].hp, hp0);
});
test("引擎：raceSpecial except（種族以外的敵人才加成）", () => {
  const f = [{ type: "asDamage", target: "single", eff: 0, raceSpecial: { races: ["戰士"], eff: 700, except: true } }];
  const hit = (race) => { const st = mk({ a: card({ as1: { fx: f } }) }, [{ pos: "左", hp: 1e12, attr: "火", race }]); return dealt(st, () => runTurn(st, { answer: { color: "火" } })); };
  assert.ok(Math.abs(hit("龍族") / hit("戰士") - 8) < 1e-6);
});
test("引擎：大結晶傷害 staged（每次×10、3 階段）與 byHealed（累積回復量線性）", () => {
  const run = (f, pre = () => {}) => {
    const st = mk({ a: card() });
    st.big = { name: "測試", cond: { counter: "answers", n: 1 }, since: 0, fx: [{ type: "bigDamage", target: "all", attrs: ["光"], ...f }] }; pre(st);
    const out = []; for (let i = 0; i < 4; i++) out.push(dealt(st, () => runTurn(st, { answer: { color: "火" } }))); return { st, out };
  };
  const z = run({ value: 0 }).out, sub = (o) => o.map((x, i) => Math.round(x - z[i]));
  const base = sub(run({ value: 1000 }).out)[0];
  const out = sub(run({ value: 1000, staged: { mult: 10, stages: 3 } }).out);
  assert.equal(base, 1000); assert.deepEqual(out.slice(0, 4).map((x) => Math.round(x / 100)), [10, 100, 1000, 1000], `階段 ${out}`);
  const h = sub(run({ value: 1000, byHealed: { cap: 100, max: 900 } }, (st) => { st.counters = { healed: 50 }; }).out)[0];
  assert.equal(h, 1450, "累積回復 50/100 → +450");
});

test("解析細節（後段）：平均回答時間、虛無全體、固定值減傷、累計承受次數", () => {
  let r = parseSS("無視技能反彈給予敵方全體火、闇屬性傷害（效果值：120），若平均回答時間越快則再加重傷害（效果值：80）（上限：4階段）");
  assert.deepEqual(r.fx[0].extra, [{ cond: { fastAnswer: true }, value: 320 }]);
  r = parseSS("給予敵方全體雷屬性傷害（效果值：500），若平均回答時間越快則再給予水屬性敵方特效傷害（效果值：125）（上限值：500）");
  assert.deepEqual(r.fx[0].special, { attrs: ["水"], eff: 500, fast: true });
  assert.deepEqual(parseSS("無視技能反彈3回合後使敵方全體化為虛無（對部分敵方無效）").fx[0], { type: "timedKill", after: 3, all: true });
  r = parseAS("減輕全體隊友受到的全屬性傷害（效果值：2000）。回復全屬性隊友的HP（效果值：10）");
  assert.deepEqual(r.fx.find((f) => f.type === "asAllyBlock"), { type: "asAllyBlock", value: 2000, turns: 1 });
  r = parseAS("消耗全體隊友MAXHP的5%，連續攻擊敵方單體3次（效果值：700），任務中的累計承受傷害次數為20次以上時再加重傷害（效果值：1300）");
  assert.deepEqual(r.fx.find((f) => f.type === "asDamage").extra, [{ cond: { hitsTakenAtLeast: 20 }, eff: 1300 }]);
  r = parseAS("AS範圍轉為全體化2回合，剩餘HP在15%以下時加重傷害（效果值：2500）");
  assert.deepEqual(r.fx.find((f) => f.type === "asDamage").extra, [{ cond: { hpBelow: 15 }, eff: 2500 }]);
});
test("引擎：平均回答時間（assumeFastAnswer）、timedKill 全體、asAllyBlock 固定值", () => {
  const run = (rules) => { const st = mk({ a: card() }, [{ pos: "左", hp: 1e12, attr: "火", race: "龍族" }], rules); castSS(st, [{ type: "damage", target: "all", attrs: ["火"], pct: 100, extra: [{ cond: { fastAnswer: true }, value: 300 }], special: { attrs: ["火"], eff: 100, fast: true } }]); return 1e12 - st.enemies[0].hp; };
  const slow = run({ assumeFastAnswer: false }), fast = run({});
  assert.ok(fast / slow > 3.5, `${fast / slow}`); // (100+300+100)/100 vs 100/100，另含 AS 傷害故略低
  const st = mk({ a: card() }, [{ pos: "左", hp: 1e9, attr: "火" }, { pos: "右", hp: 1e9, attr: "火" }]);
  castSS(st, [{ type: "timedKill", after: 1, all: true }]);
  assert.ok(st.enemies.every((e) => e.dead), "兩隻都被虛無");
  const b = mk({ a: card({ as1: { fx: [{ type: "asAllyBlock", value: 2000, turns: 1 }] } }) }); runTurn(b, { answer: { color: "火" } });
  assert.equal(b.team.allyBlock, 2000);
});
