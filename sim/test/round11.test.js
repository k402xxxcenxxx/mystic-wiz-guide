// 2026-12-12 第十一批：答題技能／特殊技能的剩餘句型（維基原文）＋引擎案例。推測處在 skillfx.js／engine.js 註解標了「推測」。
import test from "node:test";
import assert from "node:assert/strict";
import { parseSS, parseAS, parseEX } from "../skillfx-more.js";
import { buildParty, startBattle, runTurn, condOK, maxHp, atkOf } from "../engine.js";

const card = (o = {}) => ({ name: "x", short: "x", attr: ["火"], base: { hp: 100000, atk: 10000 }, potentials: [], lPotentials: [],
  as1: { fx: [{ type: "asDamage", target: "single", eff: 0 }] }, as2: { fx: [{ type: "asDamage", target: "single", eff: 0 }] }, ss1: { cd: 1, fx: [] }, ss2: { cd: 99, fx: [] }, ...o });
const mk = (cards, enemies = [{ pos: "左", hp: 1e12, attr: "火" }, { pos: "右", hp: 1e12, attr: "火" }], rules = {}) => {
  const st = buildParty({ team: Object.keys(cards).map((c) => ({ card: c })) }, { cards, crystals: {} }, { normalAttackEff: 0, rand: 1, ...rules });
  startBattle(st, { enemies }, 1);
  return st;
};
const lost = (st, e = 0) => 1e12 - st.enemies[e].hp;
const ans = (st, a = { color: "火" }) => runTurn(st, { answer: a });
const castSS = (st, fx, i = 0) => { st.party[i].card.ss1 = { cd: 1, fx }; st.party[i].charge = 1; runTurn(st, { ss: [{ pos: i + 1 }], answer: null }); };
const A = (t, status = "full", check) => { const r = parseAS(t); assert.equal(r.status, status, `${t} → ${r.status} 剩：${r.rest}`); check?.(r); return r; };
const S = (t, status = "full", check) => { const r = parseSS(t); assert.equal(r.status, status, `${t} → ${r.status} 剩：${r.rest}`); check?.(r); return r; };
const E = (t, status = "full", check) => { const r = parseEX(t); assert.equal(r.status, status, `${t} → ${r.status} 剩：${r.rest}`); check?.(r); return r; };

test("AS：「累計承受傷害次數為N次以上時」「HP50%以下時」條件（沒有『任務中的』『在』也認得）", () => {
  A("依照累計承受傷害次數提升給予敵方單體的傷害（上限值：40次1200），累計承受傷害次數為40次以上時減輕全體隊友的全屬性傷害（效果值：10）", "full",
    (r) => assert.deepEqual(r.fx.find((f) => f.type === "asPartyReduce").cond, { hitsTakenAtLeast: 40 }));
  A("提升給予雷屬性以外敵方單體的特效傷害（效果值：550），種族為戰士的精靈越多則又再提升（效果值：70）（上限：5階段）。HP50％以下時提升給予敵方的傷害（效果值：1200）", "full",
    (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { hpBelow: 50 }, eff: 1200 }]));
});

test("AS：舊式方括號多值 [A, B, C]（第一個值＝基礎，之後每個值＝條件子句的合計值；加成＝與前一值的差；推測）", () => {
  A("提升雷屬性隊友的攻擊力，複屬性為火屬性時又再提升 [+30%, +80%]", "full", (r) => assert.deepEqual([r.fx[0].value, r.fx[0].subBonus.value], [30, 50]));
  A("回復水、火屬性隊友的HP，若為神族時回復更多 [8%, 13%]", "full", (r) => assert.deepEqual([r.fx[0].pct, r.fx[0].raceBonus.eff], [8, 5]));
  A("連續攻擊敵方單體3次，4連鎖時再加重傷害 [共 200%, 300%]", "full", (r) => assert.deepEqual([r.fx[0].eff, r.fx[0].extra], [100, [{ cond: { chainAtLeast: 4 }, eff: 100 }]]));
  A("回復火屬性隊友特大量HP，問題類型的顏色增加時回復更多 [10%, 13%, 15%]", "full", (r) => assert.deepEqual(r.fx[0].extra.map((x) => x.eff), [3, 2])); // 既有慣例：2 色 +3，3 色再 +2（b−a）
  A("回復雷屬性隊友的HP，並提升雷屬性隊友的攻擊力 [11%, +20%]", "full", (r) => assert.deepEqual(r.fx.map((f) => f.type + (f.value ?? f.pct)), ["asTeamBuff20", "asHeal11"]));
  A("回復水屬性隊友的HP，剩餘HP在50%以下時回復更多；並提升水屬性隊友的攻擊力，複屬性為闇屬性時又再提升 [11%/20%, +20%/+60%]", "full", (r) => assert.equal(r.fx.find((f) => f.type === "asHeal").extra[0].eff, 9));
  A("4連鎖時可對敵方全體發動分散攻擊，7連鎖時再加重傷害 [450%/700% 平均分散]", "full", (r) => assert.deepEqual([r.fx[0].target, r.fx[0].eff, r.fx[0].extra[0].eff], ["spread", 350, 250]));
  A("給予敵方全體恐怖的一擊 [120% 平均分散]", "full", (r) => assert.equal(r.fx[0].target, "spread"));
  A("3連鎖時可給予雷屬性敵方單體特效傷害，10連鎖時再給予特效傷害 [400%, 800%]", "full", (r) => assert.equal(r.fx[0].extra[0].eff, 400));
  A("連續答對5題且剩餘HP在90%以上時，可極大幅提升給予敵方的傷害 [300%]", "full");
  A("剩餘HP在90%以上時，可提升給予敵方的傷害＆吸收敵人的HP [360%, 12%]", "full", (r) => assert.equal(r.fx[0].lifesteal, 12));
  A("HP全滿時，可提升給予敵方的傷害 [300%]", "full", (r) => assert.deepEqual(r.fx[0].cond, { hpAbove: 100 }));
  A("少許回復全體隊友的HP，若為妖精或天使時回復更多 [11%, 16%]", "full", (r) => assert.deepEqual(r.fx[0].raceBonus.races, ["妖精", "天使"]));
  A("使用隊友MAXHP的15%，提升對火屬性敵方的傷害 [400%]", "full", (r) => assert.deepEqual(r.fx[0].onlyAttr, { attrs: ["火"], except: false }));
  A("發動特攻攻擊以給予火屬性敵方單體巨大傷害 [250%]", "full", (r) => assert.equal(r.fx[0].eff, 150));
  // 「隊伍中只有自己是X屬性時」「若為隊長時，連續答對N題可」
  A("隊伍中只有自己是火屬性時，回復全體隊友的HP，若為妖精時回復更多，並減輕5%全屬性傷害 [10%, 25%]", "full", (r) => assert.deepEqual(r.fx[0].cond, { onlySelfAttr: "火" }));
  A("若為隊長時，連續答對3題可提升雷屬性隊友的攻擊力 [+20%]", "full", (r) => assert.deepEqual(r.fx[0].cond, { leader: true, chainAtLeast: 3 }));
  const st = mk({ a: card(), b: card({ attr: ["水"] }) }), c0 = { onlySelfAttr: "火" };
  assert.equal(condOK(st, st.party[0], c0), true, "火只有自己");
  const st2 = mk({ a: card(), b: card() });
  assert.equal(condOK(st2, st2.party[0], c0), false, "另一隻也是火");
  const st3 = mk({ a: card({ attr: ["火", "水"] }), b: card({ attr: ["水"] }) });
  assert.equal(condOK(st3, st3.party[0], c0), true, "別人沒有火（水不算）");
  const lead = (ch, slot) => { const s4 = mk({ a: card(), b: card() }); s4.chain = ch; return condOK(s4, s4.party[slot], { leader: true, chainAtLeast: 3 }); };
  assert.deepEqual([lead(3, 0), lead(2, 0), lead(3, 1)], [true, false, false]);
});

// ---------- SS ----------
test("SS：舊式方括號（傷害／回復的值＝效果值本身；[目前血量]／[持續N回合] 只是註記）", () => {
  S("無視技能反彈給予敵方全體火、水屬性傷害，並回復全體隊友的HP [各 200%, 50%]", "full", (r) => assert.deepEqual([r.fx[0].pct, r.fx[1].pct], [200, 50]));
  S("無視技能反彈給予敵方全體雷、光屬性傷害，消耗5連鎖時再加重傷害 [各 150%/300%]", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { consumeChain: 5 }, value: 150 }]));
  S("發動雷屬性的3連擊，再依照連擊數增加連鎖數 [共 180%]", "full", (r) => assert.deepEqual([r.fx[0].hits, r.fx[0].pct], [3, 180]));
  S("回復全體隊友的HP，並回復異常狀態，消耗3連鎖時回復更多 [15%, 30%]", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { consumeChain: 3 }, value: 15 }]));
  S("減少敵方全體20%HP，15連鎖時再減少10%HP [目前血量]", "full", (r) => assert.deepEqual(r.fx[1], { type: "ratioDamage", target: "all", pct: 10, cond: { chainAtLeast: 15 } }));
  S("給予敵方單體連續5次水屬性傷害，消耗10連鎖時再加重傷害 [共 380%, 760%]", "full", (r) => assert.equal(r.fx[0].extra[0].value, 380));
  S("使用全體隊友MAXHP的80%給予敵方單體雷屬性傷害 [精靈數 × 80%]", "partial"); // 精靈數×N 的方括號沒改寫（舊寫法下仍是未解析）
});

test("SS：孤立條件（HP／消耗連鎖／隊長／中毒）＋動作 → 動作掛上條件（第二輪解析；條件成立才發動）", () => {
  S("將問題類型化為水屬性，並賦予提升攻擊力的效果（效果值：50）；剩餘HP在80%以上時，又再賦予提升攻擊力的效果（效果值：75）", "full", (r) => assert.deepEqual(r.fx[1].cond, { hpAbove: 80 }));
  S("回復全體隊友的異常狀態，消耗3連鎖時又再回復全體隊友的HP（效果值：50）", "full", (r) => assert.deepEqual(r.fx[0].cond, { consumeChain: 3 }));
  S("保護連鎖數3回合，剩餘HP在50%以下時回復全體隊友的HP（效果值：25）", "full", (r) => assert.deepEqual(r.fx[0].cond, { hpBelow: 50 }));
  S("使400以下的全屬性傷害失效5回合，消耗10連鎖時又再使200以下的全屬性傷害失效25回合", "full", (r) => assert.deepEqual(r.fx[1].cond, { consumeChain: 10 }));
  S("消耗全體隊友MAXHP的50%，無視技能反彈給予敵方全體火屬性傷害（效果值：精靈數×640），HP25%以下時消耗全體隊友MAXHP的5%，再給予敵方全體火屬性傷害（效果值：精靈數×940），並回復全體隊友全部HP", "full",
    (r) => assert.deepEqual(r.fx.filter((f) => f.cond).map((f) => [f.type, f.cond.hpBelow]), [["teamDamagePct", 25], ["damage", 25]]));
  S("提升自己的攻擊力4回合（效果值：200），自身處於中毒狀態時又再提升（效果值：1000）", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { poisoned: true }, value: 1000 }]));
  // 引擎：條件掛在效果上，不成立就不發動；中毒才加成
  const st = mk({ a: card() }, [{ pos: "左", hp: 1e12, attr: "火" }]);
  st.party[0].hp = 99999; // 99.999% → 沒到 HP 25% 以下
  castSS(st, [{ type: "damage", target: "single", attrs: ["火"], pct: 100, cond: { hpBelow: 25 } }]);
  assert.equal(lost(st), 0, "HP 沒低於 25%：不發動");
  st.party[0].hp = 1000; st.party[0].charge = 1; st.party[0].card.ss1 = { cd: 1, fx: [{ type: "damage", target: "single", attrs: ["火"], pct: 100, cond: { hpBelow: 25 } }] }; runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.ok(lost(st) > 0, "HP 低於 25%：發動");
  const buffed = (poison) => { const s2 = mk({ a: card() }); if (poison) s2.party[0].poison = 5; castSS(s2, [{ type: "atkBuff", self: true, value: 100, turns: 3, extra: [{ cond: { poisoned: true }, value: 900 }] }]); ans(s2); return lost(s2); };
  assert.ok(Math.abs(buffed(true) / buffed(false) - (100 + 100 + 900) / (100 + 100)) < 0.2, "中毒：+900");
});

test("SS：盤面多效果（提升攻擊力、技能充填、減少連鎖數…）與詛咒／異常再提升；每種顏色數的表", () => {
  S("賦予問題類型提升攻擊力、技能充填和減少連鎖數的效果（效果值：800、3、-10）", "full", (r) => assert.deepEqual(r.fx[0].c1, { atk: 800, charge: 3, chain: -10 }));
  S("將問題類型化為火、闇屬性，並賦予連鎖數加2和提升攻擊力的效果（效果值：80）", "full", (r) => assert.deepEqual(r.fx[0].c2, { chain: 2, atk: 80 }));
  S("將所有問題化為水、光屬性2回合，並賦予問題類型增加連鎖數及技能充填的效果（效果值：4、1）；陷入詛咒狀態或異常狀態時又再提升（效果值：8、3）", "full",
    (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { abnormal: true }, add: { chain: 8, charge: 3 } }])); // 推測：又再提升＝再加上這個值
  S("依照問題類型顏色賦予問題類型增加連鎖數及技能充填的效果（1種顏色效果值：1、1）（2種顏色效果值：2、1）（3種顏色效果值：3、2）", "full", (r) => assert.deepEqual(r.fx[0].c3, { chain: 3, charge: 2 }));
  S("賦予問題類型減輕15%傷害和回復HP的效果（效果值：10）", "full", (r) => assert.deepEqual(r.fx[0].c1, { reduce: 15, heal: 10 }));
  // 引擎：減少連鎖數不會變負；充填、攻擊（SS 與答題同一回合，盤面效果才會用在這題）
  const cast = (fx, pre) => { const s2 = mk({ a: card() }); pre?.(s2); s2.party[0].card.ss1 = { cd: 1, fx }; s2.party[0].charge = 1; runTurn(s2, { ss: [{ pos: 1 }], answer: { color: "火" } }); return s2; };
  const st = cast([{ type: "panelSpecial", c1: { atk: 800, charge: 3, chain: -10 }, c2: {}, c3: {} }], (s2) => { s2.chain = 4; });
  assert.equal(st.chain, 1, "4 − 10 → 0（不會變負），再答對 +1");
  assert.ok(st.team.panelAtk === 800 && st.party[0].charge >= 3, "攻擊 +800、技能充填 +3");
  const ex = [{ type: "panelSpecial", c1: { chain: 2 }, c2: {}, c3: {}, extra: [{ cond: { abnormal: true }, add: { chain: 8 } }] }];
  assert.equal(cast(ex, (s2) => { s2.party[0].poison = 3; }).chain, 11, "異常狀態：連鎖 +2+8，再 +1");
  assert.equal(cast(ex).chain, 3, "沒異常：+2，再 +1");
});
