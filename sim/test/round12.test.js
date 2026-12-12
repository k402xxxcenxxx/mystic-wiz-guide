// 2026-12-12 第十二批：round 11 沒生效的三條規則、特殊技能的引擎模型（盤面連結、決鬥、複製、一次任務僅限…）、答題技能剩餘句型。推測處在 skillfx.js／engine.js 註解標了「推測」。
import test from "node:test";
import assert from "node:assert/strict";
import { parseSS, parseAS, parseEX } from "../skillfx.js";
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

test("修正：複屬性精靈又再依照「X」與「Y」愈多（subPerCount）、N連鎖又再提升、回復更多掛在回復上", () => {
  A("提升全屬性隊友的攻擊力（效果值：100），擁有複屬性的精靈又再依照隊伍中的「主屬性：雷、複屬性：光」與「主屬性：光、複屬性：雷」的精靈愈多提升愈多（效果值：10）（上限：5階段）", "full",
    (r) => assert.deepEqual(r.fx, [{ type: "asTeamBuff", value: 100, subPerCount: { who: { or: [{ main: "雷", sub: "光" }, { main: "光", sub: "雷" }] }, eff: 10 } }]));
  // 引擎：只有複屬性隊友吃到加成，每多一隻 +10
  const bonus = (attr, per) => { const cs = { a: card({ attr, as1: { fx: [{ type: "asTeamBuff", value: 0, ...(per ? { subPerCount: { who: { main: "雷", sub: "光" }, eff: 1000 } } : {}) }, { type: "asDamage", target: "single", eff: 0 }] } }), c: card({ attr: ["雷", "光"] }) };
    const st = mk(cs, undefined, { teamAtkBuffToAS: true }); ans(st, { color: "雷" }); return lost(st); };
  assert.ok(bonus(["雷", "光"], true) > bonus(["雷", "光"], false), "複屬性：吃到每隻 +1000");
  S("無視技能反彈，消耗自身MAXHP的30%給予敵方全體水屬性傷害（效果值：1500），15連鎖以上又再提升（效果值：2000）", "full", (r) => assert.deepEqual(r.fx[1].extra, [{ cond: { chainAtLeast: 15 }, value: 2000 }]));
  S("提升全體隊友的攻擊力3回合（效果值：400），15連鎖再提升（效果值：300），30連鎖時又再提升（效果值：300）", "full", (r) => assert.deepEqual(r.fx[0].extra.map((x) => x.cond.chainAtLeast), [30, 15]));
  S("回復全體隊友的HP（效果值：20），並給予敵方單體火屬性傷害（效果值：500），6連鎖時回復更多（效果值：10）", "full", (r) => assert.equal(r.fx.find((f) => f.type === "heal").extra[0].value, 10));
  S("逐漸回復全體隊友的HP5回合（效果值：20），消耗3連鎖時回復更多（效果值：10）", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { consumeChain: 3 }, value: 10 }]));
  // 引擎：逐漸回復「回復更多」＝連鎖夠時每回合 +10%
  const rg = (ch) => { const st = mk({ a: card() }); st.chain = ch; st.party[0].hp = 1000; castSS(st, [{ type: "regen", pct: 20, turns: 5, extra: [{ cond: { consumeChain: 3 }, value: 10 }] }]); return st.team.regens[0].pct; };
  assert.deepEqual([rg(0), rg(5)], [20, 30]);
});

test("SS：隊友攻擊 SS 讓效果值減少至 1/10（兩位數除數）", () => {
  S("無視技能反彈給予敵方全體火屬性傷害（效果值：5000），自己以外的隊友精靈每次發動攻擊特殊技能時，效果值減少至1/10（下限值：2次50）（攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象）", "full",
    (r) => assert.deepEqual(r.fx[0].decay, { factor: 0.1, max: 2 }));
  const dmg = (k) => { const st = mk({ a: card(), b: card() }); st.party[0].otherAtkSS = k; castSS(st, [{ type: "damage", target: "single", attrs: ["火"], pct: 5000, decay: { factor: 0.1, max: 2 } }]); return lost(st); };
  assert.ok(Math.abs(dmg(0) / dmg(1) - 10) < 0.01 && Math.abs(dmg(1) / dmg(5) - 10) < 0.01, "每次 ×0.1，最多 2 次");
});

test("SS：生成題型／問題屬性連結＝盤面連結（攻擊提升／減傷／連鎖），持續 N 回合（推測）", () => {
  S("連結2個同屬性問題3回合；每1題回答正確時造成的傷害會減少（效果值：40）（※在協力戰鬥及部分任務中無效）", "full", (r) => assert.deepEqual(r.fx, [{ type: "panelLink", count: 2, turns: 3, reduce: 40 }]));
  S("連結2個同屬性問題3回合（每1題回答正確時造成的傷害會減少「效果值：20」）（※在部分任務中無效）", "full", (r) => assert.equal(r.fx[0].reduce, 20));
  S("連結指定的兩個同類型問題3回合，且提升每題回答正確時造成的傷害（效果值：50）（※部分任務無效）//【連結類別】動漫和遊戲、生活常識", "full", (r) => assert.equal(r.fx[0].atk, 50));
  S("連結4個同屬性問題5回合（※部分任務中無效）", "full", (r) => assert.equal(r.fx[0].count, 4));
  S("使用全體隊友MAXHP的60%，連結4個同屬性問題5回合，每1題回答正確時，提升造成的傷害（效果值：9）若處於詛咒或異常狀態，可造成的傷害更高（效果值：19）", "full", (r) => assert.deepEqual([r.fx[0].type, r.fx[1].atk, r.fx[1].extra[0].value], ["teamDamagePct", 9, 10]));
  S("連結4個同屬性問題2回合；每1題回答正確時，依照隊伍中「主屬性：火、複屬性：雷」的精靈越多提升造成的傷害（效果值：4）（上限：5階段）", "full", (r) => assert.equal(r.fx[0].perCount[0].eff, 4));
  S("依照HP能力數值連結指定的同類型問題3回合，（連結數：2個，HP20000以上時：3個）（※部分任務無效）//【連結類別】文科、理科", "full");
  // SS 與答題同一回合；out[i]＝[這回合傷害, 這回合連鎖增加, 剩幾個連結]
  const run = (fx, turns = 2) => { const st = mk({ a: card() }); st.party[0].card.ss1 = { cd: 1, fx }; st.party[0].charge = 1; const out = [];
    for (let i = 0; i < turns; i++) { const b = st.chain, h = st.enemies[0].hp; runTurn(st, { ss: i ? [] : [{ pos: 1 }], answer: { color: "火" } }); out.push([h - st.enemies[0].hp, st.chain - b, st.team.links?.length || 0]); } return { st, out }; };
  const base = run([]).out[0][0], boosted = run([{ type: "panelLink", count: 2, turns: 1, atk: 500 }]);
  assert.ok(boosted.out[0][0] > base, "攻擊提升");
  assert.equal(boosted.out[1][2], 0, "1 回合後連結結束");
  assert.ok(boosted.out[1][0] <= base * 1.01, "結束後不再加成");
  assert.equal(run([{ type: "panelLink", count: 3, turns: 2 }]).out[0][1], 3, "無效果值：連鎖 +2 再答對 +1");
  const red = (fx) => { const st = mk({ a: card() }, [{ pos: "左", hp: 1e12, attr: "無", cycle: [[{ type: "attackAll", dmg: 1000 }]] }]); st.party[0].card.ss1 = { cd: 1, fx }; st.party[0].charge = 1; const h = st.party[0].hp; runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } }); return h - st.party[0].hp; };
  const d0 = red([]), d40 = red([{ type: "panelLink", count: 2, turns: 3, reduce: 40 }]);
  assert.ok(d0 > 0 && Math.abs(d40 / d0 - 0.6) < 0.01, "每題回答正確的傷害減少 40%（敵方攻擊減傷）");
});


test("SS：逐漸回復的變體（自己／附攻擊力／接在回復後／回復更多）、消耗N連鎖無視反彈的比例削減、一次任務僅限 N 次", () => {
  S("逐漸回復全體隊友的HP，提升攻擊力4回合（效果值：20、150）；又再使敵方的異常狀態攻擊失效（發動中無法行動）", "full", (r) => assert.deepEqual(r.fx.map((f) => f.type), ["regen", "atkBuff", "selfSeal"]));
  S("逐漸回復自己的HP5回合（效果值：70）", "full", (r) => assert.deepEqual(r.fx, [{ type: "regen", pct: 70, turns: 5, selfOnly: true }]));
  S("逐漸回復自己的HP3回合 [每回合 15%]", "full", (r) => assert.equal(r.fx[0].pct, 15));
  S("回復全體隊友的HP（效果值：35），並逐漸回復HP5回合（效果值：15）", "full", (r) => assert.deepEqual(r.fx.map((f) => f.type), ["heal", "regen"]));
  S("逐漸回復HP5回合（效果值：20），剩餘HP在20%以下時回復更多（效果值：20）", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { hpBelow: 20 }, value: 20 }]));
  S("減少敵方全體25%HP，並消耗10連鎖無視技能反彈 [目前血量]", "full", (r) => assert.equal(r.fx[0].reflectChain, 10));
  S("於一次任務中，僅限一次回復全體隊友全部HP並復活（效果值：100）", "partial", (r) => assert.equal(r.fx[0].questLimit, 1));
  // 引擎：selfOnly 的逐漸回復只回自己
  const two = () => mk({ a: card(), b: card() });
  const st = two(); st.party.forEach((u) => { u.hp = 1000; }); castSS(st, [{ type: "regen", pct: 10, turns: 2, selfOnly: true }]);
  assert.ok(st.party[0].hp > 1000 && st.party[1].hp === 1000, "只有施放者被回復");
  // 引擎：比例削減遇到有反彈的敵人，連鎖夠才扣 10 並打到
  const ratio = (chain) => { const s2 = mk({ a: card() }, [{ pos: "左", hp: 1e12, attr: "火" }]); s2.enemies[0].reflect = true; s2.chain = chain; castSS(s2, [{ type: "ratioDamage", target: "all", pct: 25, reflectChain: 10 }]); return [lost(s2), s2.chain]; };
  assert.equal(ratio(3)[0], 0, "連鎖不夠：被反彈");
  assert.deepEqual(ratio(12), [2.5e11, 2], "連鎖夠：扣 10 連鎖並削減 25%");
  // 引擎：僅限 N 次
  const lim = mk({ a: card() }); let used = 0;
  lim.party[0].card.ss1 = { cd: 1, fx: [{ type: "damage", target: "single", attrs: ["火"], pct: 100, questLimit: 2 }] };
  for (let i = 0; i < 4; i++) { const h = lim.enemies[0].hp; lim.party[0].charge = 1; runTurn(lim, { ss: [{ pos: 1 }], answer: null }); if (lim.enemies[0].hp < h) used++; }
  assert.equal(used, 2, "一次任務僅限 2 次");
});

test("AS：盤面效果（持續回合數）、貫穿鐵壁防禦、憑運氣範圍取中間值、依X夥伴數", () => {
  A("將AS範圍轉為全體化並提升傷害2回合（效果值：500），將問題類型化為火、水、雷屬性，並賦予減輕全屬性傷害及技能充填的效果（效果值：15、2，持續回合數：3）", "full",
    (r) => assert.deepEqual(r.fx, [{ type: "asDamage", target: "all", eff: 500 }, { type: "panelLink", turns: 3, reduce: 15, charge: 2 }]));
  A("將問題類型化為火、水、雷屬性，並賦予技能充填及增加連鎖數的效果（效果值：2、5，持續回合數：3）", "full", (r) => assert.deepEqual(r.fx, [{ type: "panelLink", turns: 3, charge: 2, chain: 5 }]));
  S("將所有問題類型化為火、水、雷屬性，並賦予減輕全屬性傷害和技能充填的效果（效果值：15、2，持續回合數：3）", "full", (r) => assert.equal(r.fx.at(-1).type, "panelLink"));
  // 引擎（AS）：答題後連鎖多 5、全員充能 2，盤面持續 3 回合
  const st = mk({ a: card({ as1: { fx: [{ type: "asDamage", target: "single", eff: 0 }, { type: "panelLink", turns: 3, charge: 2, chain: 5 }] } }) });
  st.party[0].charge = 0; ans(st); assert.equal(st.chain, 1, "盤面在這題 AS 之後才生效");
  ans(st); assert.equal(st.chain, 7, "下一題起：連鎖 +5（再 +1 答對）"); assert.ok(st.party[0].charge >= 2, "充能 +2");
  A("貫穿防禦、防護牆、阻隔傷害、鐵壁防禦、屬性吸收，並加重傷害（效果值：1500）", "full", (r) => assert.deepEqual([r.fx[0].pierceIronwall, r.fx[0].pierceBlock, r.fx[0].pierceBarrier], [true, true, true]));
  A("發動2次AS，貫穿鐵壁防禦，並加重傷害（效果值：1000）", "full", (r) => assert.equal(r.fx[0].pierceIronwall, true));
  E("【持續回合數：達成條件時】發動2次AS。AS範圍轉為全體化。貫穿防禦、防護牆、阻隔傷害、鐵壁防禦、屬性吸收，並加重傷害（效果值：1500）", "full", (r) => assert.deepEqual(r.fx.find((f) => f.type === "exPierce").what, ["防禦", "防護牆", "阻隔傷害", "防禦", "屬性吸收"]));
  A("10連鎖且問題類型擁有2種顏色，可憑運氣提升給予敵方的傷害（效果值：50～450）；擁有3種顏色時又再提升（效果值：150～600）", "full",
    (r) => assert.deepEqual([r.fx[0].eff, r.fx[0].extra[0].eff, r.fx[0].cond], [250, 375, { chainAtLeast: 10, colorsAtLeast: 2 }]));
  A("4連鎖時可憑運氣提升給予敵方的傷害（效果值：-100～700）；10連鎖時又再提升（效果值：0～400）", "full", (r) => assert.deepEqual([r.fx[0].eff, r.fx[0].extra[0].eff], [300, 200]));
  A("4連鎖時可提升給予敵方的傷害（效果值：250），並依戰士夥伴數又再提升（效果值：50）", "full", (r) => assert.deepEqual(r.fx[0].perRace, { races: ["戰士"], eff: 50 }));
  A("7連鎖時可給予水屬性敵方單體特效傷害（效果值：475），依照龍族夥伴數再加重傷害（效果值：30）", "full", (r) => assert.deepEqual([r.fx[0].eff, r.fx[0].perRace.eff], [475, 30]));
  A("提升術士、戰士隊友的攻擊力（效果值：90），3連鎖時再依照術士、戰士夥伴數提升自己給予敵方的傷害 （效果値：150）", "full", (r) => assert.deepEqual([r.fx[1].perRace.races, r.fx[1].cond], [["術士", "戰士"], { chainAtLeast: 3 }]));
  // 引擎：夥伴數 ×30（龍族 3 隻）
  const dr = (n龍) => { const cs = { a: card({ attr: ["火"], race: "龍族", as1: { fx: [{ type: "asDamage", target: "single", eff: 0, perRace: { races: ["龍族"], eff: 30 } }] } }) }; for (let i = 1; i < n龍; i++) cs["b" + i] = card({ race: "龍族", as1: { fx: [] } }); const s2 = mk(cs); ans(s2); return lost(s2); };
  assert.ok(dr(3) > dr(1) * 1.2, "龍族越多越痛");
});

test("AS：決鬥狀態條件、指定屬性弱化＋中毒、連鎖分段弱化、不為EX-AS時減傷、顏色總數達標的盤面效果", () => {
  A("回復全體隊友的HP（效果值：20，處於決鬥型態時：30）", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { duel: true }, eff: 10 }]));
  const heal = (rules, duel) => { const st = mk({ a: card({ as1: { fx: [{ type: "asHeal", pct: 20, extra: [{ cond: { duel: true }, eff: 10 }] }] } }) }, undefined, rules); st.party[0].hp = 1000; if (duel) st.party[0].duel = true; ans(st); return st.party[0].hp; };
  assert.ok(heal({ assumeDuel: true }) > heal({}) && heal({}, true) === heal({ assumeDuel: true }), "決鬥狀態：回復 30% 而非 20%（u.duel 或 assumeDuel）");
  A("賦予敵方單體雷、水屬性弱化（效果值：450），並賦予中毒效果（效果值：50000，持續回合數：3）", "full", (r) => assert.deepEqual(r.fx.map((f) => f.type), ["asPoison", "asWeaken"]));
  A("賦予敵方單體水光闇屬性弱化（效果值：500，持續回合數：4），並賦予中毒效果（效果值：50000，持續回合數：3），全體隊友對敵方的行動進行反擊（效果值：1500、16ch以上：2000）", "partial", (r) => assert.deepEqual(r.fx[1].attrs, ["水", "光", "闇"]));
  const wk = (fx, chain = 0) => { const st = mk({ a: card({ as1: { fx } }) }); st.chain = chain; ans(st); return st.enemies[0].weaken; };
  assert.deepEqual(wk([{ type: "asWeaken", value: 450, turns: 3, attrs: ["雷", "水"] }]), { 雷: 450, 水: 450 }, "只弱化指定的屬性");
  A("賦予雷屬性弱化效果（效果值：150，持續回合數：2、20ch以上：200、100ch以上：300）", "full", (r) => assert.deepEqual(r.fx[0].value.byChain, [[0, 150], [20, 200], [100, 300]]));
  assert.deepEqual([wk([{ type: "asWeaken", value: { byChain: [[0, 150], [20, 200]] }, turns: 2, attrs: ["雷"] }], 0).雷, wk([{ type: "asWeaken", value: { byChain: [[0, 150], [20, 200]] }, turns: 2, attrs: ["雷"] }], 30).雷], [150, 200]);
  A("賦予全體隊友不為EX-AS的精靈時減輕全屬性傷害的效果（效果值：20）", "full", (r) => assert.deepEqual(r.fx[0].cond, { notEx: true }));
  const ex = mk({ a: card({ ex: { fx: [] } }) }), nx = mk({ a: card() });
  assert.deepEqual([condOK(ex, ex.party[0], { notEx: true }), condOK(nx, nx.party[0], { notEx: true })], [false, true]);
  A("如果回答的問題類型的顏色總數量達到20色以上，則，賦予增加連鎖數的效果（效果值：3、持續回合數：2）", "full", (r) => assert.deepEqual(r.fx[0].cond, { counterAtLeast: { colorsTotal: 20 } }));
  A("賦予增加連鎖數的效果（效果值：4，持續回合數：3）", "full", (r) => assert.deepEqual(r.fx, [{ type: "panelLink", turns: 3, chain: 4 }]));
});

test("SS：領域「答對問答時增加特殊技能所需答對數累積次數」＝期間只吃答對累積（指定類別 +2），其他技能充填失效（推測：全答對）", () => {
  S("賦予領域「『純屬性：闇』的全體隊友答對問答時增加特殊技能所需答對數累積次數、答錯問答時減少累積次數的效果（答對時：+1，答錯時：-2）」3回合（使對象精靈的技能充填及消除技能充填的效果失效）", "full", (r) => assert.deepEqual(r.fx[0], { type: "accumField", who: { pure: "闇" }, turns: 3, right: 1, wrong: 2 }));
  S("全體隊友蓄力1回合後，賦予領域內「『純屬性：水』全體隊友答對問答時增加特殊技能所需答對數累積次數，答錯問答時減少累積次數的效果（答對時：+1，動漫和遊戲、生活常識：+2，答錯時：-1）」5回合（使對象精靈的技能充填及消除技能充填的效果失效）", "full", (r) => assert.deepEqual(r.fx[1].cats, ["動漫和遊戲", "生活常識"]));
  const run = (cat, extraCharge) => { const st = mk({ a: card({ attr: ["闇"], ss2: { cd: 99, fx: [] } }) }); const u = st.party[0]; u.card.ss1 = { cd: 5, fx: [{ type: "accumField", who: { pure: "闇" }, turns: 3, right: 1, cats: ["動漫和遊戲"], catRight: 2, wrong: 1 }, ...(extraCharge ? [{ type: "chargeSelf", value: 3 }] : [])] };
    u.charge = 5; runTurn(st, { ss: [{ pos: 1 }], answer: { color: "闇", cat: cat } }); const c0 = u.charge; runTurn(st, { answer: { color: "闇", cat } }); return [c0, u.charge]; };
  const [c0, c1] = run("文科", false), [d0, d1] = run("動漫和遊戲", false);
  assert.equal(c1 - c0, 1, "一般類別 +1");
  assert.equal(d1 - d0, 2, "指定類別 +2");
  assert.equal(run("文科", true)[0], c0, "領域期間：其他技能充填（+3）失效");
});

test("EX-AS：增加連鎖數 N 次，M連鎖時提升為 K 次（連鎖階段，取達標的最後一段）", () => {
  E("【持續回合數：5回合】增加連鎖數3次，5連鎖時提升為4次，10連鎖時提升為5次。", "full", (r) => assert.deepEqual(r.fx[0].value.byChain, [[0, 3], [5, 4], [10, 5]]));
  E("【持續回合數：7回合】賦予全體隊友回復及提昇的效果（回復：20，會心：20％，自傷：5％），若為EX-AS精靈則額外賦予異常狀態無效化。增加連鎖數6次，6連鎖時提升為7次，10連鎖時提升為10次。AS範圍轉為全體化，並加重傷害（效果值：1000）", "partial");
  // AS 的連鎖加成只在當回合算進傷害：比較固定 3 與階段值的傷害
  const dmg = (v, ch) => { const st = mk({ a: card({ as1: { fx: [{ type: "asChain", value: v }, { type: "asDamage", target: "single", eff: 100 }] } }) }); st.chain = ch; ans(st); return lost(st); };
  const stg = { byChain: [[0, 3], [5, 4], [10, 5]] };
  assert.equal(dmg(stg, 0), dmg(3, 0), "連鎖 0：3 次");
  assert.ok(dmg(stg, 12) > dmg(3, 12), "連鎖 12：提升為 5 次，傷害較高");
});

test("SS：輪流屬性連擊（依答對數）、依X精靈數的盤面攻擊、追加傷害次數（越快）、狀態圖示／AS 數量／傳奇次數加重、對…造成、・分隔屬性", () => {
  S("無視技能反彈，依照回答正確的回答數輪流給予敵方單體連續的雷、光屬性傷害（效果值：180）（上限：15階段）", "full", (r) => assert.deepEqual(r.fx, [{ type: "rotateDamage", attrs: ["雷", "光"], pct: 180, max: 15, ignoreReflect: true }]));
  const rot = (answers, max = 15) => { const st = mk({ a: card() }); st.answers = answers; castSS(st, [{ type: "rotateDamage", attrs: ["雷", "光"], pct: 100, max, ignoreReflect: true }]); return lost(st); };
  assert.equal(rot(0), 0, "還沒答對：0 擊");
  assert.ok(Math.abs(rot(4) / rot(2) - 2) < 0.01, "每多答對一題多一擊");
  assert.equal(rot(40), rot(15), "上限 15 階段");
  S("將問題類型化為水、闇屬性，並賦予提升攻擊力的效果，＜主屬性：水、複屬性：闇＞的精靈越多又再提升（上限值：400）", "full", (r) => assert.deepEqual(r.fx[0].perWho, { who: { main: "水", sub: "闇" }, keys: ["atk"], caps: [400], scale: "unify" }));
  S("無視技能反彈給予敵方單體連續2次火、闇屬性傷害（效果值：250），若平均回答時間越快則再追加1次傷害（上限：4階段）", "full", (r) => assert.equal(r.fx[0].hitsFast, 4));
  const fast = (rules) => { const st = mk({ a: card() }, undefined, rules); castSS(st, [{ type: "damage", target: "single", attrs: ["火"], pct: 100, hits: 2, hitsFast: 4 }]); return lost(st); };
  assert.ok(Math.abs(fast({ assumeFastAnswer: true }) / fast({ assumeFastAnswer: false }) - 3) < 0.01, "2 擊 → 6 擊，總傷害 ×3");
  S("無視技能反彈給予敵方全體水屬性傷害（效果值：100），並依照隊友獲得狀態圖示的次數再加重傷害（上限值：45次9000）", "full", (r) => assert.deepEqual(r.fx[0].byCounter, [{ counter: "statusIcons", cap: 45, max: 9000 }]));
  S("對敵方全體造成光屬性傷害（效果值：100），並依照答題攻擊給予敵方的傷害次數再加重傷害（上限值：給予傷害75次13500）", "full", (r) => assert.equal(r.fx[0].byCounter[0].counter, "asHits"));
  S("無視技能反彈給予敵方全體火、光屬性傷害（效果值：100），依照傳奇型態發動次數，傷害又再提升（上限值：30次6000）", "full", (r) => assert.equal(r.fx[0].byCounter[0].counter, "lCount"));
  S("給予敵方全體火・雷屬性傷害（效果值：100），發動的AS數量越多，傷害又再提升（上限值：120個6000）", "full", (r) => assert.deepEqual(r.fx[0].attrs, ["火", "雷"]));
  const withCtr = (n) => { const st = mk({ a: card() }); st.counters = { asHits: n }; castSS(st, [{ type: "damage", target: "single", attrs: ["火"], pct: 100, byCounter: [{ counter: "asHits", cap: 100, max: 5000 }] }]); return lost(st); };
  assert.ok(withCtr(100) > 20 * withCtr(0), "AS 數量到上限：+5000%");
  S("賦予全體隊友異常狀態失效和減輕全屬性傷害的效果4回合（效果值：10）（發動中僅自己無法行動）", "full", (r) => assert.equal(r.fx[0].type, "teamReduce"));
});

test("AS：單屬性越多的提升攻擊力（不被一般提升吃掉）、屬性種類數、問題類型顏色增加再提升（含缺右括號的原文）", () => {
  A("回復火屬性隊友的HP（效果值：13）；隊伍中單屬性的精靈越多，提升火屬性隊友的攻擊力（效果值：15）（上限：5階段）", "full", (r) => assert.deepEqual(r.fx[1], { type: "asTeamBuff", value: 0, perCount: [{ who: { anyPure: true }, eff: 15 }], filter: { attrs: ["火"] } }));
  A("依照隊伍中屬性種類數提升攻擊力（效果值：150），問題類型的顏色增加時又再提升（效果值：150、250）", "full", (r) => assert.deepEqual(r.fx[0].extra.map((x) => x.eff), [150, 100]));
  A("剩餘HP在80%以上時，可提升給予敵方的傷害（效果值：200）；問題類型的顏色增加時又再提升（效果值：100、250", "full", (r) => assert.deepEqual([r.fx[0].extra[0].cond, r.fx[0].extra[1].eff], [{ colorsAtLeast: 2 }, 150]));
  A("回復全屬性隊友的HP（效果值：12），連續攻擊敵方單體4次（效果值：300）。問題類型的顏色增加時又再提升給予敵方的傷害（效果值：300、500），回復量也提升（效果值：12、18）", "full", (r) => assert.deepEqual([r.fx[0].type, r.fx[0].extra.length], ["asHeal", 2]));
  const dmg = (colors) => { const st = mk({ a: card({ as1: { fx: [{ type: "asDamage", target: "single", eff: 100, extra: [{ cond: { colorsAtLeast: 2 }, eff: 100 }, { cond: { colorsAtLeast: 3 }, eff: 150 }] }] } }) }); ans(st, { color: "火", colors }); return lost(st); };
  assert.ok(dmg(2) > dmg(1) && dmg(3) > dmg(2), "顏色越多越痛");
  const pa = (k) => { const cs = { a: card({ attr: ["火"], as1: { fx: [{ type: "asTeamBuff", value: 0, perCount: [{ attrs: true, eff: 150 }] }, { type: "asDamage", target: "single", eff: 0 }] } }) }; const att = ["水", "雷", "光", "闇"]; for (let i = 0; i < k - 1; i++) cs["b" + i] = card({ attr: [att[i]], as1: { fx: [] } }); const st = mk(cs, undefined, { teamAtkBuffToAS: true }); ans(st); return lost(st); };
  assert.ok(pa(3) > pa(1), "屬性種類越多越痛");
});

test("SS：（任務中只可使用N次）＋擊倒敵人增加可使用次數、若HP在N%以下則改成更高傷害", () => {
  S("對敵方全體造成雷屬性傷害（任務中只可使用2次）（效果值：30000），再依照以此技能給予敵方最後一擊的次數增加技能可使用的次數（每1名1次，保留次數上限：5次）", "full", (r) => assert.deepEqual([r.fx[0].pct, r.fx[0].questLimit, r.fx[0].lastHitReserve], [30000, 2, 5]));
  S("對敵方全體造成雷屬性傷害（任務中只可使用2次）（效果值：37500），再依照以此技能給予敵方最後一擊的次數增加技能可使用的次數（每1名1次，保留次數上限：5次）；若HP在30％以下，則對敵方全體造成雷屬性傷害（效果值：40000）", "full", (r) => assert.deepEqual(r.fx[0].alt, { cond: { hpBelow: 30 }, pct: 40000 }));
  const st = mk({ a: card() }, [{ pos: "左", hp: 1, attr: "火" }, { pos: "右", hp: 1e12, attr: "火" }]);
  st.party[0].card.ss1 = { cd: 1, fx: [{ type: "damage", target: "single", attrs: ["火"], pct: 100, questLimit: 1, lastHitReserve: 5 }] };
  for (let i = 0; i < 4; i++) { st.party[0].charge = 1; runTurn(st, { ss: [{ pos: 1 }], answer: null }); }
  assert.equal(st.enemies[0].dead, true);
  assert.equal(st.party[0].questUses.get(st.party[0].card.ss1), 1, "擊倒 1 隻：次數還回 1，之後又用 1 次");
});
