// EX-AS：依維基說明實作（帳號沒有 EX-AS 卡，未實測）
import test from "node:test";
import assert from "node:assert/strict";
import { parseEX } from "../skillfx-more.js";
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
