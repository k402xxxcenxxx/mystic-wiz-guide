// 合併後的分工：main 的解析器優先；main 沒讀完整的才用補充解析器（skillfx-more／potfx-more），翻成 main 的 fx（fx-compat.js）
import test from "node:test";
import assert from "node:assert/strict";
import { parseSS, parseAS } from "../skillfx.js";
import { mergePot, mergeParse, bigFx } from "../fx-compat.js";
import { buildParty, startBattle, runTurn, DEFAULT_RULES } from "../engine.js";

const card = (o = {}) => ({ name: "a", short: "a", attr: ["火"], race: "神族", base: { hp: 9800, atk: 9800 }, potentials: [], lPotentials: [], ...o });
const battle = (cards, rules) => {
  const st = buildParty({ team: cards.map((_, i) => ({ card: String(i) })) }, { cards: Object.fromEntries(cards.map((c, i) => [i, c])), crystals: {} }, { ...DEFAULT_RULES, ...rules });
  startBattle(st, { enemies: [{ pos: "中", hp: 1e9, attr: "火" }] }, 1);
  return st;
};

test("main 已讀完整的句子不換掉；main 讀不完整的才補", () => {
  assert.equal(parseSS("無視技能反彈給予敵方全體火屬性傷害（效果值：1000）").supplement, undefined);
  const r = parseSS("提升全體隊友的攻擊力5回合（效果值：200），種族為龍族、妖精、鬥士時又再提升（效果值：350）");
  assert.equal(r.supplement, true); assert.equal(r.status, "full");
  assert.deepEqual(r.fx[0].raceBonus, { races: ["龍族", "妖精", "鬥士"], eff: 350 });
});

test("翻不過來的效果：退回 main 的部分結果，不留半套", () => {
  const main = { fx: [{ type: "note" }], status: "partial", rest: "x" };
  assert.equal(mergeParse("ss", "隨便", main, { status: "full", rest: "", fx: [{ type: "沒有這種效果" }] }), null);
  assert.equal(mergePot("隨便", { applied: "partial", fx: [{ type: "selfStat" }] }, { applied: true, fx: [] }), null, "不能蓋掉 main 讀到的潛能效果");
  assert.equal(mergePot("隨便", { applied: true, fx: [] }, { applied: true, fx: [{ type: "selfStat" }] }), null);
});

test("補充解析器會讀錯的句子不採用", () => {
  // 種族加成是攻擊力提升的，補充解析器卻掛到後一句的傷害上
  assert.notEqual(parseAS("提升火、水屬性全體隊友的攻擊力（效果值：80），種族為神族、戰士時又再提升（效果值：150）。15連鎖以上時連續攻擊敵方單體4次（效果值：1300）").supplement, true);
});

test("補充的攻擊力提升：種族加成實際打得到", () => {
  const ss = parseSS("提升全體隊友的攻擊力5回合（效果值：200），種族為龍族、妖精、鬥士時又再提升（效果值：350）");
  const dealt = (race) => {
    const st = battle([card({ race, as1: { fx: [{ type: "asDamage", target: "single", eff: 100 }] }, ss1: { name: "強化", type: "強化", cd: 1, fx: ss.fx, parse: ss } })]);
    st.party[0].charge = 1;
    runTurn(st, { ss: [{ pos: 1, which: 1 }], answer: { color: "火" } });
    return 1e9 - st.enemies[0].hp;
  };
  assert.ok(Math.abs(dealt("龍族") / dealt("神族") - 750 / 400) < 0.01);
});

test("同一個 SS 兩段都寫「消耗N連鎖」只扣一次", () => {
  const fx = [
    { type: "damage", target: "all", attrs: ["火"], pct: 100, cond: { consumeChain: 10 } },
    { type: "heal", pct: 10, cond: { consumeChain: 10 } },
  ];
  const st = battle([card({ ss1: { name: "x", type: "x", cd: 1, fx, parse: { status: "full", supplement: true } } })]);
  st.party[0].charge = 1; st.party[0].hp = 1; st.chain = 15;
  runTurn(st, { ss: [{ pos: 1, which: 1 }], answer: null });
  assert.equal(st.chain, 5);
  assert.ok(st.party[0].hp > 1, "第二段也要成立");
});

test("bigFx：翻得過來的放進 fx，翻不過來的寫在 rest", () => {
  assert.deepEqual(bigFx("減少敵方全體30%HP").rest, "");
  assert.equal(bigFx("給予敵方全體無屬性傷害（效果值：20000）").fx[0].type, "bigDamage");
});
