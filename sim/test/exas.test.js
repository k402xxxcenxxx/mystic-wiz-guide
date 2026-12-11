// EX-AS：依維基說明實作（帳號沒有 EX-AS 卡，未實測）
import test from "node:test";
import assert from "node:assert/strict";
import { parseEX } from "../skillfx.js";
import { buildParty, startBattle, runTurn } from "../engine.js";

test("parseEX：達成條件時的全體化＋加重；持續回合；多發動；SS 句型效果標 exOnce", () => {
  const a = parseEX("達成條件時，AS範圍轉為全體化，並加重傷害（效果值：1000）");
  assert.equal(a.status, "full"); assert.equal(a.turns, "L");
  assert.deepEqual(a.fx, [{ type: "exAll" }, { type: "exEff", eff: 1000 }]);
  const b = parseEX("連續2回合發動3次AS，並加重傷害（效果值：100）");
  assert.equal(b.turns, 2); assert.deepEqual(b.fx, [{ type: "exMulti", times: 3 }, { type: "exEff", eff: 100 }]);
  const c = parseEX("貫穿防禦、阻隔傷害3回合，並加重傷害（效果值：400），再增加連鎖數3次");
  assert.equal(c.status, "full"); assert.equal(c.turns, 3);
  assert.deepEqual(c.fx.map((f) => f.type), ["exPierce", "exEff", "asChain"]);
  const d = parseEX("提升水屬性全體隊友的攻擊力4回合（效果值：200）");
  assert.equal(d.turns, 4); assert.equal(d.fx[0].type, "asTeamBuff");
});

test("引擎：進 L 後 EX 全體化＋加重，持續回合用完就停", () => {
  const card = (ex) => ({ name: "x", short: "x", attr: ["火"], base: { hp: 9800, atk: 9800 }, potentials: [], lPotentials: [],
    as1: { fx: [{ type: "asDamage", target: "single", eff: 0 }] }, as2: { fx: [{ type: "asDamage", target: "single", eff: 0 }] },
    ss1: { cd: 1, fx: [] }, ss2: { cd: 1, fx: [] }, ex: { ...parseEX(ex) } });
  const db = { cards: { a: card("AS範圍轉為全體化1回合，並加重傷害（效果值：100）") }, crystals: {} };
  const st = buildParty({ team: [{ card: "a" }] }, db, { normalAttackEff: 0 });
  startBattle(st, { enemies: [{ pos: "左", hp: 1e9, attr: "火" }, { pos: "右", hp: 1e9, attr: "火" }] }, 1);
  st.party[0].charge = 1;
  runTurn(st, { answer: { color: "火" } });
  const dmg = st.enemies.map((e) => 1e9 - e.hp);
  assert.ok(dmg[0] > 0 && dmg[1] > 0, "全體化：兩隻都被打");
  assert.ok(Math.abs(dmg[0] / (10000 * 2 * 1.01) - 1) < 0.01, `加重 100 → ×2（實際 ${dmg[0]}）`);
  const before = st.enemies.map((e) => e.hp);
  runTurn(st, { answer: { color: "火" } });
  assert.equal(before[1], st.enemies[1].hp, "1 回合後 EX 結束，只打單體");
});
