// 2026-12-11 第七批：答題技能（依各種次數分段、舊式方括號、消耗左／右方精靈、門檻切換全體化／貫穿、敵人狀態特效、隊伍屬性數越多…）＋潛能／結晶 ssBoost 的其他欄位。
// 規則用維基原文；引擎案例各一個。推測處在 skillfx.js／engine.js／potfx.js 的註解標了「推測」。
import test from "node:test";
import assert from "node:assert/strict";
import { parseAS } from "../skillfx.js";
import { buildParty, startBattle, runTurn, maxHp, condOK } from "../engine.js";
import { parsePotential as P } from "../potfx.js";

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
const one = (as, extra = {}, enemies) => mk({ a: card({ as1: { fx: as }, ...extra }) }, enemies);
const dmgOf = (as, pre = () => {}) => { const st = one(as); pre(st); ans(st); return lost(st); };

// ---------- 解析：原文 → fx ----------
const R7 = [
  // 依各種次數分段（借連鎖數規則 → byCtr）
  ["依照使用特殊技能的次數連續攻擊敵方單體5次（效果值：100，20次以上：1500，40次以上：3000）", "full", (r) => assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: { byCtr: { k: "ssUsed", table: [[0, 100], [20, 1500], [40, 3000]] } }, hits: 5 }])],
  ["依照反轉主、複屬性的次數提升全體隊友的攻擊力（效果值：50，30次以上：240，60次以上：440）", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { ctrAtLeast: { k: "revCount", n: 30 } }, eff: 190 }, { cond: { ctrAtLeast: { k: "revCount", n: 60 } }, eff: 200 }])],
  ["依照隊友獲得狀態圖示的次數回復全體隊友的HP（效果值：12，20次以上：21）", "full", (r) => assert.deepEqual(r.fx, [{ type: "asHeal", pct: { byCtr: { k: "statusIcons", table: [[0, 12], [20, 21]] } } }])],
  ["依照回答動漫和遊戲、生活常識類別的次數，賦予全體隊友阻隔傷害的效果（效果值：1000，5次以上：1500，10次以上：2000）", "full", (r) => assert.deepEqual(r.fx, [{ type: "asAllyBlock", value: { byCtr: { k: "cat:動漫和遊戲|生活常識", table: [[0, 1000], [5, 1500], [10, 2000]] } }, turns: 1 }])],
  ["依照累計承受傷害次數給予雷屬性以外的敵方單體特效3連擊（效果值：700，30次以上：1650，60次以上：3150）", "full", (r) => assert.deepEqual(r.fx[0].onlyAttr, { attrs: ["雷"], except: true })],
  ["依照答題攻擊給予敵人傷害的次數回復全屬性隊友的HP（效果值：15，20次以上：18，40次以上：25）", "full", (r) => assert.equal(r.fx[0].pct.byCtr.k, "asHits")],
  ["依照使用特殊技能的次數，減輕全屬性傷害（效果值：12%，5次以上：15%，20次以上：20%）", "full", (r) => assert.deepEqual(r.fx[0], { type: "asPartyReduce", value: { byCtr: { k: "ssUsed", table: [[0, 12], [5, 15], [20, 20]] } }, stages: 1, cap: 20 })],
  ["依照使用特殊技能的次數連續攻擊敵方（連擊數：3、傷害：700，15次以上：連擊數：4次、傷害：1500，30次以上：連擊數：5次、傷害：3000）", "full", (r) => assert.deepEqual(r.fx[0].hits.byCtr.table, [[0, 3], [15, 4], [30, 5]])],
  ["依照累計承受傷害次數賦予增加連鎖數的效果（效果值：5，40次以上：8，80次以上：12）", "full", (r) => assert.equal(r.fx[0].type, "asChain")],
  // 連鎖數分段的其他動詞
  ["依照連鎖數減輕全體隊友的全屬性傷害（效果值：10，10ch以上：15）", "full", (r) => assert.deepEqual(r.fx[0].value, { byChain: [[0, 10], [10, 15]] })],
  ["依照連鎖數對敵方全體發動分散攻擊（效果值：400，10ch以上：1000，20ch以上：1600）", "full", (r) => assert.equal(r.fx[0].target, "spread")],
  ["依照連鎖數對火、水、雷屬性敵方單體進行特效3連擊（效果值：800，10ch以上：1250）", "full", (r) => assert.deepEqual(r.fx[0].onlyAttr, { attrs: ["火", "水", "雷"], except: false })],
  ["依照連鎖數，回復水屬性全體隊友的HP（效果值：13，20ch以上：19，100ch以上：29）", "full", (r) => assert.deepEqual(r.fx[0].filter, { attrs: ["水"] })],
  ["依照連鎖數對敵方單體進行連續攻擊（連擊數：3、傷害：1000，15ch以上：連擊數：5、傷害：2500，30ch以上：連擊數：8、傷害：5000）", "full", (r) => assert.deepEqual(r.fx[0].hits, { byChain: [[0, 3], [15, 5], [30, 8]] })],
  // 舊式方括號（[A%, B%, C%]＝合計倍率）
  ["5連鎖時可提升給予敵方的傷害，10連鎖時再加重傷害 [300%, 500%]", "full", (r) => assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: 200, extra: [{ cond: { chainAtLeast: 10 }, eff: 200 }], cond: { chainAtLeast: 5 } }])],
  ["給予雷屬性敵方單體巨大傷害，問題類型的顏色增加時再加重傷害 [250%, 350%, 500%]", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { colorsAtLeast: 2 }, eff: 100 }, { cond: { colorsAtLeast: 3 }, eff: 150 }])],
  ["3連鎖時可提升給予敵方的傷害，並吸收敵人的HP，7連鎖時再加重傷害 [300%, 450%, 5%]", "full", (r) => assert.equal(r.fx[0].lifesteal, 5)],
  ["給予雷屬性敵方單體連續3次特效傷害，剩餘HP在80%以上時再加重傷害 [300%, 450%]", "full", (r) => assert.deepEqual([r.fx[0].hits, r.fx[0].extra], [3, [{ cond: { hpAbove: 80 }, eff: 150 }]])],
  ["給予雷屬性敵方單體巨大傷害、若為隊長時再加重傷害 [250%, 300%]", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { leader: true }, eff: 50 }])],
  ["4連鎖時可對敵方全體發動分散攻擊，10連鎖時再加重傷害 [400%, 600% 平均分散]", "full", (r) => assert.equal(r.fx[0].target, "spread")],
  ["連續答對3題且問題類型擁有2種顏色，可極大幅提升給予敵方的傷害；擁有3種顏色時又再提升 [100%, 400%, 550%]", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { chainAtLeast: 3, colorsAtLeast: 2 }, eff: 300 }, { cond: { chainAtLeast: 3, colorsAtLeast: 3 }, eff: 150 }])],
  ["3連鎖且問題類型擁有2種顏色，可提升給予敵方的傷害；擁有3種顏色時又再提升 [100%, 400%, 550%]", "full", (r) => assert.equal(r.fx[0].cond, undefined, "整句條件改掛在加成上，基礎 100% 不受條件限制")],
  ["問題類型擁有2種顏色可提升給予敵方的傷害，擁有3種顏色時又再提升 [100%, 150%, 210%]", "full", (r) => assert.deepEqual(r.fx[0].extra.map((x) => x.eff), [50, 60])],
  ["3連鎖時可對敵方全體發動分散攻擊 [300% 平均分散]", "full", (r) => assert.deepEqual(r.fx, [{ type: "asDamage", target: "spread", eff: 200, cond: { chainAtLeast: 3 } }])],
  ["發動分散攻擊以給予敵方全體大量傷害 [150% 平均分散]", "full", (r) => assert.equal(r.fx[0].eff, 50)],
  // 消耗左方精靈 MAXHP
  ["【持續回合數：3回合】消耗自己左方精靈MAXHP的10％，提升傷害（效果值：500），並依照此技能效果消耗的HP量再加重傷害（上限值：消耗5萬時2000），在回合結束後進一步吸收以此技能效果所消耗HP的70％", "full", (r) => assert.deepEqual(r.fx, [{ type: "asDamage", target: "single", eff: 0, drain: { side: "左", pct: 10, eff: 500, cap: 50000, max: 2000, absorb: 70 } }])],
  // 門檻切換
  ["【持續回合數：達成條件時】貫穿阻隔傷害，並依照累計承受傷害次數提升傷害（上限值：80次3000），40次以上時貫穿防禦，80次以上時AS範圍轉為全體化", "full", (r) => assert.deepEqual([r.fx[0].pierceBlock, r.fx[0].pierceIronwall, r.fx[0].condFlags], [true, undefined, [{ cond: { hitsTakenAtLeast: 40 }, set: { pierceIronwall: true } }, { cond: { hitsTakenAtLeast: 80 }, set: { target: "all" } }]])],
  ["消耗全體隊友MAXHP的5％，依照累計承受傷害次數提升給予敵方單體的傷害（上限值：40次1900），30次以上則對象變為敵方全體，60次以上則再賦予自己起死回生效果（效果值：50）", "full", (r) => assert.deepEqual(r.fx.find((f) => f.type === "asGuts"), { type: "asGuts", pct: 50, turns: 1, self: true, cond: { hitsTakenAtLeast: 60 } })],
  ["提升給予敵方全體的傷害（效果值：500），連鎖為20次以上時再加重傷害（效果值：700），40次以上時又再加重（效果值：700）", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { chainAtLeast: 20 }, eff: 700 }, { cond: { chainAtLeast: 40 }, eff: 700 }])],
  // 敵人狀態
  ["提升給予盜取、屬性免疫以及挑釁狀態敵人的特效傷害3回合（效果值：12000）", "full", (r) => assert.deepEqual(r.fx[0].stateSpecial, [{ states: ["盜取", "屬性免疫", "挑釁"], eff: 12000 }])],
  ["提升給予火屬性以外敵方的特效傷害（效果值：1000）。敵方處於中毒、屬性弱化、咒印狀態時則又再提升特效傷害（效果值：4000）", "full", (r) => assert.deepEqual(r.fx[0].stateSpecial, [{ states: ["中毒", "屬性弱化", "咒印"], eff: 4000 }])],
  // 隊伍中 X 越多
  ["減輕全屬性傷害（效果值：5），並回復全體隊友的HP（效果值：8），隊伍中單屬性的精靈越多則又再提升（效果值：1、1）（上限：5階段）", "full", (r) => assert.deepEqual(r.fx.map((f) => [f.type, f.perCount[0].eff]), [["asHeal", 1], ["asPartyReduce", 1]])],
  ["回復全體隊友的HP並提升攻擊力（效果值：5、80），隊伍中精靈持有的屬性越多，效果值提升越多（效果值：1、15）（上限：5階段）", "full", (r) => assert.deepEqual(r.fx.map((f) => [f.type, f.perCount[0].eff]), [["asHeal", 1], ["asTeamBuff", 15]])],
  ["連續攻擊敵方單體5次（效果值：100），隊伍中單屬性的精靈越多則再提升連擊數，加重連擊傷害（效果值：1、70）（上限：5階段）", "full", (r) => assert.deepEqual([r.fx[0].perCountHits[0].eff, r.fx[0].perCount[0].eff], [1, 70])],
  ["提升全體隊友的攻擊力（效果值：80），隊伍中種族數越多則又再提升（效果值：40）（上限：5階段）。減輕全體隊友的全屬性傷害，隊伍中種族數越多則減輕更多（效果值：4）（上限：5階段）", "full", (r) => assert.deepEqual(r.fx.map((f) => [f.type, f.perCount[0].eff]), [["asTeamBuff", 40], ["asPartyReduce", 4]])],
  // 顏色數／結晶數／敵人 HP／回答快／異常狀態／基礎能力數值提升
  ["問題類型擁有2種或3種顏色時，可回復水、雷屬性隊友的HP（效果值：30、34）", "full", (r) => assert.deepEqual(r.fx[0], { type: "asHeal", pct: { byColors: [[2, 30], [3, 34]] }, cond: { colorsAtLeast: 2 }, filter: { attrs: ["水", "雷"] } })],
  ["依照裝備中的潛在結晶數回復火屬性全體隊友的HP（0個：34，1個：22）", "full", (r) => assert.deepEqual(r.fx[0].pct, { byCrystals: [34, 22] })],
  ["依照敵人的合計HP賦予增加連鎖數的效果（未滿1000萬：2，1000萬以上：12）", "full", (r) => assert.deepEqual(r.fx, [{ type: "asChain", value: { byEnemyHp: [[0, 2], [1e7, 12]] } }])],
  ["提升全體隊友的攻擊力（效果值：100），回答越快越提升（效果值：60）（上限：4階段）。回復全屬性隊友的HP（效果值：12），若回答快則又再提升（效果值：2）（上限：4階段）", "full", (r) => assert.deepEqual(r.fx.map((f) => [f.type, f.extra.length]), [["asTeamBuff", 1], ["asHeal", 1]])],
  ["回復全體隊友的HP（效果值：10），回答時間越快則回復更多（效果值：1）（上限：4階段）。減輕全體隊友的全屬性傷害（效果值：5），回答時間越快又再減輕（效果值：2）（上限：4階段）", "full", (r) => assert.deepEqual(r.fx[1], { type: "asPartyReduce", value: 5, stages: 1, cap: 7, extra: [{ cond: { fastAnswer: true }, eff: 2 }] })],
  ["【持續回合數：4回合】發動2次AS，並加重傷害（效果值：1000），若處於異常狀態，又再提升（效果值：500）", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { abnormal: true }, eff: 500 }])],
  ["提升給予敵方單體的傷害（效果值：1500，處於提升基礎能力數值狀態時：2500）", "full", (r) => assert.deepEqual(r.fx[0].extra, [{ cond: { baseUp: true }, eff: 1000 }])],
  ["對敵方單體進行連續攻擊（連擊數：3、傷害：100）（基礎能力數值在提升狀態或強化反轉狀態時連擊數：5，傷害：1000）", "full", (r) => assert.deepEqual([r.fx[0].hits, r.fx[0].hitsAlt, r.fx[0].extra], [3, { cond: { baseUp: true }, hits: 5 }, [{ cond: { baseUp: true }, eff: 900 }]])],
  // 能力數值、賦予效果、隊友自傷上限
  ["提升全體隊友的能力數值（攻擊力：2000、HP：2000）（上限值：15000）", "full", (r) => assert.deepEqual(r.fx, [{ type: "asStatUp", atk: 2000, hp: 2000, cap: 15000 }])],
  ["若為隊長時，賦予全體隊友提升能力數值的效果（攻擊力＆HP：250，上限值：3000）", "full", (r) => assert.deepEqual(r.fx[0].cond, { leader: true })],
  ["【持續回合數：1回合】發動2次AS。將所有問題類型化為火、水、雷屬性，並賦予回復和減輕全屬性傷害的效果（效果值：20、15、持續回合數：3）", "full", (r) => assert.deepEqual(r.fx.slice(0, 2), [{ type: "asHeal", pct: 20 }, { type: "asPartyReduce", value: 15, stages: 1, cap: 15 }])],
  ["【持續回合數：5回合】賦予全體隊友減輕傷害、回復及提升攻擊力的效果（效果值：10、10、175），若為EX-AS精靈則賦予回復及提升攻擊力的效果（效果值：15、15、350）", "full", (r) => assert.deepEqual(r.fx.map((f) => [f.type, f.exBonus ?? f.exValue]), [["asPartyReduce", 15], ["asHeal", 5], ["asTeamBuff", 175]])],
  ["【持續回合數：7回合】減輕全體隊友的全屬性傷害（效果值：20），從隊友受到的傷害變化為固定100傷害（低於100傷害時無變化）", "full", (r) => assert.deepEqual(r.fx.at(-1), { type: "asAllyDmgCap", capFixed: 100 })],
];
test("答題技能：第七批規則（維基原文）", () => {
  for (const [t, status, check] of R7) {
    const r = parseAS(t);
    assert.equal(r.status, status, `${t} → ${r.status} 剩：${r.rest}`);
    check(r);
  }
});
test("答題技能：原本完整的句子不受計數換字影響（含依連鎖數、依累計承受傷害次數的既有規則）", () => {
  assert.deepEqual(parseAS("依照連鎖數連續攻擊敵方單體3次（效果值：100，40ch以上：3000，80ch以上：6000）").fx[0].eff, { byChain: [[0, 100], [40, 3000], [80, 6000]] });
  assert.deepEqual(parseAS("依照累計承受傷害次數提升給予敵方單體的傷害（效果值：100，20次以上：1500）").fx, [{ type: "asDamage", target: "single", eff: 100, extra: [{ cond: { hitsTakenAtLeast: 20 }, eff: 1400 }] }]);
});

// ---------- 引擎 ----------
test("引擎：byCtr 依累計次數分段（特殊技能使用次數、類別次數）", () => {
  const fx = (k) => [{ type: "asDamage", target: "single", eff: { byCtr: { k, table: [[0, 0], [2, 1000]] } } }];
  assert.ok(dmgOf(fx("ssUsed"), (st) => { st.ssUsedTotal = 2; }) > dmgOf(fx("ssUsed")) * 5, "SS 用過 2 次 → 效果值 1000");
  const st = one(fx("cat:文科|理科"));
  ans(st, { color: "火", cat: "文科" }); const first = lost(st);
  ans(st, { color: "火", cat: "理科" }); const second = lost(st) - first;
  ans(st, { color: "火", cat: "計算" }); const third = lost(st) - first - second;
  assert.ok(second > first * 5 && third > first * 5, "文科＋理科 累計 2 次後換成 1000；計算類別不算但已達標");
});
test("引擎：revCount（被反轉的精靈數）、statusIcons（限時強化 × 隊友數）累計", () => {
  const st = mk({ a: card({ attr: ["火", "水"] }), b: card({ attr: ["火", "水"] }), c: card() });
  castSS(st, [{ type: "reverseAttr", who: { main: "火", sub: "水" }, turns: 8, first: 2, times: 3, cap: 3 }]);
  assert.equal(st.counters.revCount, 2, "只有 2 隻符合 → 計 2");
  castSS(st, [{ type: "atkBuff", value: 100, turns: 3 }]);
  assert.equal(st.counters.statusIcons, 3, "3 位隊友各得一個狀態圖示");
});
test("引擎：ctrAtLeast 條件、abnormal、baseUp", () => {
  const st = one([]); const u = st.party[0];
  assert.equal(condOK(st, u, { ctrAtLeast: { k: "revCount", n: 3 } }), false); st.counters = { revCount: 3 };
  assert.equal(condOK(st, u, { ctrAtLeast: { k: "revCount", n: 3 } }), true);
  assert.equal(condOK(st, u, { abnormal: true }), false); u.poison = 100;
  assert.equal(condOK(st, u, { abnormal: true }), true);
  assert.equal(condOK(st, u, { baseUp: true }), false); u.baseMult = 2;
  assert.equal(condOK(st, u, { baseUp: true }), true);
});
test("引擎：drain 消耗左方精靈 MAXHP → 加傷（線性到上限）＋回合結束吸收給施放者；沒有左鄰居就不發動", () => {
  const drain = { side: "左", pct: 10, eff: 500, cap: 50000, max: 2000, absorb: 70 };
  const mk2 = () => mk({ a: card(), b: card({ as1: { fx: [{ type: "asDamage", target: "single", eff: 0, drain }] } }) });
  const st = mk2(), a = st.party[0], b = st.party[1];
  const amt = Math.floor(maxHp(st, a) * 0.1); b.hp = maxHp(st, b) - 50000; const hb = b.hp, ha = a.hp;
  ans(st);
  assert.equal(a.hp, ha - amt, "左邊的 a 被扣 10% MAXHP");
  assert.equal(b.hp, hb + Math.floor(amt * 0.7), "回合結束 b 吸收 70%");
  const solo = mk({ b: card({ as1: { fx: [{ type: "asDamage", target: "single", eff: 0, drain }] } }) }); ans(solo);
  assert.ok(lost(st) > lost(solo) * 5, "有鄰居：效果值 500＋消耗量加成；沒有鄰居：沒加成");
});
test("引擎：condFlags 累計承受傷害次數達標後全體化", () => {
  const as = [{ type: "asDamage", target: "single", eff: 0, condFlags: [{ cond: { hitsTakenAtLeast: 40 }, set: { target: "all" } }] }];
  const en = [{ pos: "左", hp: 1e12, attr: "火" }, { pos: "右", hp: 1e12, attr: "火" }];
  const a = one(as, {}, en); ans(a); assert.equal(lost(a, 1), 0, "未達 40 次：單體");
  const b = one(as, {}, en); b.hitsTaken = 40; ans(b); assert.ok(lost(b, 1) > 0, "達 40 次：全體");
});
test("引擎：asGuts self 只救施放者", () => {
  const st = mk({ a: card({ as1: { fx: [{ type: "asGuts", pct: 50, turns: 2, self: true }] } }), b: card() });
  ans(st); assert.equal(st.team.guts.only, st.party[0]);
});
test("引擎：stateSpecial 的 states（盜取等讀敵人設定 states，預設沒有；中毒讀引擎狀態）", () => {
  const as = [{ type: "asDamage", eff: 0, stateSpecial: [{ states: ["盜取", "中毒"], eff: 1000 }] }];
  const base = (en, pre = () => {}) => { const st = one(as, {}, [en]); pre(st); ans(st); return lost(st); };
  const e0 = { pos: "左", hp: 1e12, attr: "火" };
  const none = base(e0);
  assert.ok(base({ ...e0, states: ["盜取"] }) > none * 5, "敵人處於盜取狀態");
  assert.ok(base(e0, (st) => { st.enemies[0].poison = 5; }) > none * 5, "中毒中");
  assert.equal(base({ ...e0, states: ["挑釁"] }), none, "沒有列的狀態不算");
});
test("引擎：asStatUp 累加到上限；asPartyReduce 的 perCount／extra", () => {
  const st = one([{ type: "asStatUp", atk: 2000, hp: 2000, cap: 3000 }]);
  ans(st); assert.equal(st.party[0].statUp.atk, 2000); ans(st); assert.equal(st.party[0].statUp.atk, 3000, "夾上限");
  const five = mk(Object.fromEntries("abcde".split("").map((k) => [k, card({ as1: { fx: [{ type: "asPartyReduce", value: 5, stages: 1, cap: 10, perCount: [{ who: { anyPure: true }, eff: 1 }] }] } })])));
  ans(five); assert.equal(five.team.asReduce, 10, "5 隻純屬性：5＋min(5,5)");
  const q = one([{ type: "asPartyReduce", value: 5, stages: 1, cap: 7, extra: [{ cond: { fastAnswer: true }, eff: 2 }] }], {}, undefined);
  q.rules.assumeFastAnswer = true; ans(q); assert.equal(q.team.asReduce, 7);
});
test("引擎：asAllyDmgCap／capFixed 限制隊友自傷", () => {
  const st = one([{ type: "asTeamCost", pct: 10, capFixed: 100 }]); const hp = st.party[0].hp; ans(st);
  assert.equal(hp - st.party[0].hp, 100, "原本 10% MAXHP，上限 100");
  const r = one([{ type: "asTeamCost", pct: 10, capRatio: 7 }]); const h2 = r.party[0].hp; ans(r);
  assert.equal(h2 - r.party[0].hp, Math.floor(maxHp(r, r.party[0]) * 0.07), "比例傷害 7%");
  const s3 = one([{ type: "asAllyDmgCap", capFixed: 50 }, { type: "asSelfCost", pct: 10 }]); const h3 = s3.party[0].hp; ans(s3);
  assert.equal(h3 - s3.party[0].hp, 50, "狀態版：之後的自傷取上限");
});
test("引擎：baseUp 條件加成（反轉屬性的基礎能力倍率）", () => {
  const as = [{ type: "asDamage", target: "single", eff: 100, extra: [{ cond: { baseUp: true }, eff: 900 }] }];
  const st = one(as); ans(st); const normal = lost(st);
  const st2 = one(as); st2.party[0].baseMult = 1.0001; ans(st2);
  assert.ok(lost(st2) > normal * 5);
});

// ---------- 潛能／結晶：特殊技能的其他欄位 ----------
const SSB = [
  ["特殊技能「AS倍率強化」的強化倍率增加0.5倍，持續回合數增加2。裝備此結晶之精靈的主屬性若為光屬性，則強化倍率再增加0.25倍", true, (r) => assert.deepEqual(r.fx[1], { type: "ssBoost", skills: ["AS倍率強化"], value: 0.5, field: "mult", mainAttrs: ["光"], mainValue: 0.75 })],
  ["特殊技能「無屬性變化」的提升傷害效果值上升1200點", true, (r) => assert.deepEqual(r.fx, [{ type: "ssBoost", skills: ["無屬性變化"], value: 1200 }])],
  ["特殊技能「提昇」的傷害上升效果值上升10點，自傷傷害值上升10%", true, (r) => assert.deepEqual(r.fx.map((f) => [f.field, f.value]), [[undefined, 10], ["selfPct", 10]])],
  ["特殊技能「提昇」的傷害上升效果值上升50點，自傷傷害值上升5%，持續回合數增加1。裝備此結晶之精靈的主屬性若為水、雷、光屬性，則效果值再上升50點", true, (r) => assert.deepEqual(r.fx.find((f) => f.mainAttrs), { type: "ssBoost", skills: ["提昇"], value: 50, mainAttrs: ["水", "雷", "光"], mainValue: 100 })],
  ["特殊技能「犧牲魔術」的自傷傷害值下降5%", true, (r) => assert.deepEqual(r.fx, [{ type: "ssBoost", skills: ["犧牲魔術"], value: -5, field: "selfPct" }])],
  ["特殊技能「強化複屬性封印」的強化攻擊力與HP效果值上升1000點", true, (r) => assert.equal(r.fx[0].field, "stat")],
  ["特殊技能「多重魔術」的連擊數增加5", true, (r) => assert.deepEqual(r.fx, [{ type: "ssBoost", skills: ["多重魔術"], value: 5, field: "hits" }])],
  ["特殊技能「擊滅連彈」的傷害初始值上升100，上限值上升200；裝備此結晶之精靈的主屬性若為水、闇屬性，則傷害初始值上升200，上限值上升400", true, (r) => assert.deepEqual(r.fx.map((f) => [f.field, f.value, f.mainValue]), [["cap", 200, 400], [undefined, 100, 200]])],
  ["特殊技能「AS強化領域」的初始值增加450，且提升效果值上限增加700。裝備此結晶之精靈的主屬性若為雷屬性，則初始值再增加450，且提升效果值上限再增加300", true, (r) => assert.deepEqual(r.fx.map((f) => [f.field, f.value, f.mainValue]), [["cap", 700, 1000], [undefined, 450, 900]])],
  ["特殊技能「大魔術」的效果值上升200點，裝備此結晶之精靈的隊伍顯示位置於任務開始時自左數來為第3位，則效果值上升800點", true, (r) => assert.deepEqual(r.fx, [{ type: "ssBoost", skills: ["大魔術"], value: 200, slotAt: 2, slotValue: 800 }])],
  ["縮短特殊技能「賦予雙重技能」發動所需的蓄力回合數1回合", true, (r) => assert.deepEqual(r.fx, [{ type: "ssCut", skills: ["賦予雙重技能"], value: 1 }])],
  ["特殊技能「回答時間停止」的持續回合數增加1，裝備此結晶之精靈若主屬性為火屬性，則持續回合數增加2", true, (r) => assert.equal(r.fx[0].mainValue, 2)],
  // 沒全部認得的維持只顯示（不半吃）
  ["特殊技能「強化傷害・連」不會因詛咒解除，初期效果值上升280點，上限值提升600點", true, (r) => assert.equal(r.fx[0].type, "curseProof")], // 第十批：不會因詛咒解除已建模（round10）
  ["任務開始時，特殊技能「蓄積解放大魔術‧破」以累積100％的狀態開始", true, (r) => assert.equal(r.fx[0].type, "gaugeStart")], // 第十批：開場計量表已建模（round10）
];
test("潛能／結晶：特殊技能其他欄位（查表）", () => {
  for (const [t, applied, check] of SSB) { const r = P(t); assert.equal(r.applied, applied, `${t} → ${r.label}`); check(r); }
});
test("引擎：ssBoost mult／stat／slotAt 套到 SS（useSS）", () => {
  const crystal = (t) => [{ active: true, fx: P(t).fx }];
  // mult：AS 倍率強化 flat 1.5 倍 +0.5
  const st = mk({ a: card() }); st.party[0].crystals = crystal("特殊技能「AS倍率強化」的強化倍率增加0.5倍");
  st.party[0].card.ss1 = { cd: 1, type: "AS倍率強化", fx: [{ type: "asMult", who: null, max: 1.5, flat: true, turns: 3 }] }; st.party[0].charge = 1;
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.team.asMults[0].mult, 2);
  // stat：強化複屬性封印的強化攻擊力與HP效果值 +1000
  const s2 = mk({ a: card() }); s2.party[0].crystals = crystal("特殊技能「強化複屬性封印」的強化攻擊力與HP效果值上升1000點");
  s2.party[0].card.ss1 = { cd: 1, type: "強化複屬性封印", fx: [{ type: "statUp", value: 1000, cap: 9999 }] }; s2.party[0].charge = 1;
  runTurn(s2, { ss: [{ pos: 1 }], answer: null });
  assert.equal(s2.party[0].statUp.atk, 2000);
  // slotAt：第 3 位用 800、其他位置用 200
  const hit = (slot) => {
    const st3 = mk(Object.fromEntries("abcde".split("").map((k) => [k, card()])));
    st3.party[slot].crystals = [{ active: true, fx: P("特殊技能「大魔術」的效果值上升200點，裝備此結晶之精靈的隊伍顯示位置於任務開始時自左數來為第3位，則效果值上升800點").fx }];
    st3.party[slot].card.ss1 = { cd: 1, type: "大魔術", fx: [{ type: "damage", target: "single", attrs: ["火"], pct: 100 }] }; st3.party[slot].charge = 1;
    runTurn(st3, { ss: [{ pos: slot + 1 }], answer: null });
    return lost(st3);
  };
  assert.ok(Math.abs(hit(2) / hit(0) - 900 / 300) < 0.2, `第 3 位 pct 900 vs 其他 300：${hit(2) / hit(0)}`);
});
