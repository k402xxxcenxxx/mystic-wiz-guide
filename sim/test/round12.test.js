// 2026-12-12 第十二批：round 11 沒生效的三條規則、特殊技能的引擎模型（盤面連結、決鬥、複製、一次任務僅限…）、答題技能剩餘句型。推測處在 skillfx.js／engine.js 註解標了「推測」。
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
