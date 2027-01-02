// ARES 困難 4-3（2027-01-01）：連鎖狂化、水隊突破極限、雙重施放第 2 發的倍率、死亡秒針
import test from "node:test";
import assert from "node:assert/strict";
import { simulate, questOf } from "../engine.js";
import { loadStage } from "../load-node.js";
import { parseSS } from "../skillfx.js";

const ss = (text, type, cd = 0) => ({ name: type, type, cd, text, ...parseSS(text, { type }) });
// 99800＋瑪那 200＝最大 HP 10 萬
const unit = (o) => ({ id: 1, name: "測試", race: "戰士", attr: ["水"], base: { hp: 99800, atk: 1000 }, potentials: [], lPotentials: [], as1: { fx: [] }, ...o });
const play = (cards, enemy, turns, quest = {}, rules = {}) => simulate({ team: cards.map((_, i) => ({ card: i, pots: 0, crystals: [] })) }, { cards: Object.fromEntries(cards.map((c, i) => [i, { ...c, id: i }])), crystals: {} },
  { battles: [{ enemies: [{ pos: "中", attr: "水", hp: 1e9, cycle: [[]], ...enemy }] }], ...quest }, [turns], { rules });
const A = { ss: [], answer: { color: "雷" } }; // 沒人打得到的顏色：只加連鎖
const hits = (r) => r.events.filter((e) => e.kind === "damage" && e.src?.side === "ally").map((e) => Math.round(e.amount));
const NUKE = ss("無視技能反彈給予敵方全體水屬性傷害，隊伍中精靈持有的屬性越多則再加重傷害（上限值：5屬性10000）", "融合大魔術(全體)");

test("融合突破極限：SS ×2 給技能寫的屬性（水），不是固定給雷", () => {
  const LB = ss("依照隊伍中持有的屬性數，提升水屬性全體隊友的能力數值上限值10回合（上限值：5屬性時2倍），攻擊力和HP能力數值達到20000以上時，賦予攻擊特殊技能倍率提升的效果（上限值：5種屬性時2倍），本技能發動時若未處於突破極限狀態，會再賦予自己技能充填的效果（效果值：8）", "融合突破極限");
  assert.equal(LB.fx[0].teamAttr, "水");
  const UP = { name: "強化", cd: 0, fx: [{ type: "statUp", value: 24000, cap: 24000 }] }, dmg = (lb) => hits(play([unit({ ss1: LB }), unit({ ss1: UP }), unit({ ss1: NUKE })], {}, [{ ss: [...(lb ? [{ pos: 1, which: 1 }] : []), { pos: 2, which: 1 }, { pos: 3, which: 1 }], answer: null }]))[0];
  assert.equal(dmg(true), dmg(false) * 2);
});

test("雙重施放：融合大魔術（依屬性數）的第 2 發是 0.5 倍", () => {
  const TW = { name: "雙重", cd: 0, fx: [{ type: "ssTwice", turns: 4, mult: 0.5, filter: { attrs: ["水"] } }] };
  const [a, b] = hits(play([unit({ ss1: TW }), unit({ ss1: NUKE })], {}, [{ ss: [{ pos: 1, which: 1 }, { pos: 2, which: 1 }], answer: null }]));
  assert.ok(a > 0); assert.equal(b, Math.round(a / 2));
});

test("連鎖狂化：給予傷害 +1%／連鎖；被打時另扣最大 HP 2%／連鎖（每一下或每回合一次）", () => {
  const q = { chainMad: { dealt: 1, taken: 2 } }, five = { cycle: [[{ type: "pierceAttack", dmg: 0, hits: 5, all: true }]] };
  const hp = (rules) => play([unit()], five, [A], q, rules).st.party[0].hp;
  assert.equal(hp({ chainMadPerHit: true }), 90000);  // 連鎖 1：2% × 5 下
  assert.equal(hp({ chainMadPerHit: false }), 98000);
  assert.equal(Math.round(play([unit()], { cycle: [[{ type: "ratioAttack", pct: 80 }]] }, [A], q).st.party[0].hp), 18000); // GameWith：比例 80% 之外再扣連鎖的份
  const shot = [A, { ss: [{ pos: 1, which: 1 }], answer: null }], [base] = hits(play([unit({ ss1: NUKE })], {}, shot)), [mad] = hits(play([unit({ ss1: NUKE })], {}, shot, q));
  assert.equal(mad, Math.round(base * 1.01));
});

test("死亡秒針不會順便變成回復反轉", () => {
  const r = play([unit()], { cycle: [[{ type: "deathClock", turns: 5 }], [], [], [], []] }, [A]);
  assert.equal(r.st.team.healRev, undefined); assert.equal(r.st.party[0].doom, 4);
});

test("4-3 關卡：三戰、帶連鎖狂化", () => {
  const q = questOf(loadStage("ares-blazing-hard-4-3"), "4-3");
  assert.equal(q.battles.length, 3); assert.deepEqual(q.chainMad, { dealt: 1, taken: 2 });
});

test("屬性結界：barrierNeedsAll＝五色全破才進本體；關掉＝自己那色破了就行", () => {
  const foe = { preemptive: [{ type: "barrier", mode: "amount", value: 1, attrs: ["水", "雷"] }] }, shot = { ss: [{ pos: 1, which: 1 }, { pos: 2, which: 1 }], answer: null };
  const second = (rules) => hits(play([unit({ ss1: NUKE }), unit({ ss1: NUKE })], foe, [shot], {}, rules))[1];
  assert.equal(second({ barrierNeedsAll: true }), 0); assert.ok(second({}) > 0);
});

test("波賽頓Ⅱ 融合多重魔術(全體)：持有的每種屬性各 2 下，2 下合計 300×屬性數", () => {
  const P = ss("無視技能反彈，依照隊伍中持有的屬性對敵方全體造成連續傷害（各屬性連擊數：2），再依照隊伍中持有的屬性數提升傷害（各屬性傷害：300×屬性數）", "融合多重魔術(全體)");
  assert.equal(P.parse?.status ?? P.status, "full");
  const r = play([unit({ attr: ["水", "光"], ss1: P })], { attr: "無" }, [{ ss: [{ pos: 1, which: 1 }], answer: null }]), h = r.events.filter((e) => e.kind === "damage" && e.src?.side === "ally");
  assert.deepEqual(h.map((e) => e.attr), ["水", "水", "光", "光"]); assert.equal(Math.round(h[0].amount), Math.round(h[0].mods.基礎攻擊 * 6 / 2));
});

test("技能充填不重複：吃過一次後只剩答題 +1，放 SS 後重新計（玩家實戰：4-3 畢雷斯）", () => {
  const G = { name: "充填", cd: 0, fx: [{ type: "chargeTeam", value: 2 }] }, X = { name: "大招", cd: 9, fx: [] }, two = { ss: [{ pos: 1, which: 1 }, { pos: 1, which: 1 }], answer: { color: "雷" } };
  const charge = (rules) => play([unit({ ss1: G }), unit({ ss1: X })], {}, [two], {}, rules).st.party[1].charge;
  assert.equal(charge({}), 3); assert.equal(charge({ chargeOnce: false }), 5);
});

test("流昂＆伊絲卡：非隊長才有充填 3、連鎖 −10；雛子 SS1：減傷 25、充填 3", () => {
  const Y = ss("若為隊長時賦予問題類型提升攻擊力和減少連鎖數的效果（效果值：1000、-5），若不為隊長時則賦予提升攻擊力、技能充填和減少連鎖數的效果（效果值：800、3、-10）", "特殊變換問題類型【強化傷害＆技能充填＆減少連鎖數】");
  const H = ss("將問題類型化為火、水、雷屬性，並賦予減輕傷害與技能充填的效果，隊伍中精靈持有的屬性越多效果值提升越多（上限值：25、3）（效果在使用特殊技能前不會重複）", "融合變換問題類型【減輕傷害＆技能充填】");
  assert.deepEqual(H.fx.find((f) => f.type === "panelSpecial").c3, { reduce: 25, charge: 3 });
  assert.deepEqual(Y.fx.map((f) => [f.cond.leader, f.c1.charge ?? 0, f.c1.chain]), [[true, 0, -5], [false, 3, -10]]);
});

test("SS 可用次數 +1 放的那次：充能不歸零，也不重新吃充能效果（4-3 實戰：波索雅王關 4／5）", () => {
  const R = { name: "多放一次", cd: 0, fx: [{ type: "ssReuse", uses: 1, turns: 5 }] }, G = { name: "充填", cd: 0, fx: [{ type: "chargeTeam", value: 2 }] }, X = { name: "大招", cd: 2, fx: [] };
  const r = play([unit({ ss1: R }), unit({ ss1: G }), unit({ ss1: X, ss2: { name: "大招2", cd: 9, fx: [] } })], {}, [{ ss: [{ pos: 2, which: 1 }, { pos: 1, which: 1 }, { pos: 3, which: 1 }, { pos: 2, which: 1 }], answer: null }]);
  assert.equal(r.st.party[2].charge, 2);
});
