// 精靈大結晶：依維基說明實作（效果值當傷害量，推測；QUESTIONS Q8）
import test from "node:test";
import assert from "node:assert/strict";
import { parseBig, parseBigCond } from "../skillfx-more.js";
import { buildParty, startBattle, runTurn } from "../engine.js";

test("parseBig／parseBigCond：傷害、固定傷害貫穿、條件計數", () => {
  assert.deepEqual(parseBig("給予敵方全體無屬性傷害（效果值：20000）").fx, [{ type: "bigDamage", target: "all", attrs: ["無"], value: 20000, fixed: false }]);
  const f = parseBig("給予敵方單體光屬性固定傷害（效果值：300000），並且貫穿防禦、阻隔傷害、防護牆、多層防護、屬性免疫、屬性吸收");
  assert.equal(f.status, "full"); assert.equal(f.fx[0].pierce, true); assert.equal(f.fx[0].fixed, true);
  assert.equal(parseBig("減少敵方全體30%HP").status, "full");
  assert.deepEqual(parseBigCond("【問答正確】達成10次"), { counter: "answers", n: 10 });
  assert.deepEqual(parseBigCond("【正確回答2色以上的問題類型】達成8次"), { counter: "ansColors2", n: 8 });
});

test("引擎：答對 N 題後大結晶發動一次，計數重算", () => {
  const card = { name: "a", short: "a", attr: ["水"], base: { hp: 1000, atk: 1 }, potentials: [], lPotentials: [] };
  const db = { cards: { a: card }, crystals: {}, bigCrystals: { "庫西/A2": { condition: "【問答正確】達成2次", skill: "給予敵方全體無屬性傷害（效果值：20000）" } } };
  const st = buildParty({ team: [{ card: "a" }], bigCrystal: "庫西/A2" }, db);
  startBattle(st, { enemies: [{ pos: "中", hp: 1e6, attr: "火" }] }, 1);
  const hp = () => st.enemies[0].hp;
  runTurn(st, { answer: { color: "火" } });
  assert.equal(hp(), 1e6);
  runTurn(st, { answer: { color: "火" } });
  assert.equal(hp(), 1e6 - 20000);
  runTurn(st, { answer: { color: "火" } });
  assert.equal(hp(), 1e6 - 20000);
});
