// 記法解析：用巴哈玩家分享的原文（sim/runs/sample-bahamut.txt）
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseStrategy, selectSections, formatTurn, matchCard, matchCrystal, parseTurn } from "../notation.js";
import { loadDb, SIM_ROOT } from "../load-node.js";

const text = fs.readFileSync(path.join(SIM_ROOT, "runs/sample-bahamut.txt"), "utf8");
const db = loadDb();

test("隊伍組成：潛能數、結晶、卡名對應資料庫", () => {
  const r = parseStrategy(text);
  assert.equal(r.team.length, 5);
  assert.equal(r.team[1].pots, 9);
  assert.deepEqual(r.team[1].crystals, ["亞德維利塔斯", "增傷箭桶"]);
  assert.equal(matchCard(r.team[0].text, db.cards)?.id, 15359);
  assert.equal(matchCard(r.team[1].text, db.cards)?.id, 14208);
  assert.equal(matchCard(r.team[3].text, db.cards)?.id, 15375);
  assert.equal(matchCard(r.team[2].text, db.cards), null, "梨莎&琉迪 還沒建資料");
  assert.equal(matchCrystal("亞德維利塔斯", db.crystals), "亞德維利塔斯");
  assert.equal(r.bigCrystal, "不需要");
});

test("各戰手順與任務對應", () => {
  const { sections } = parseStrategy(text);
  assert.deepEqual(sections.map((s) => s.title), ["R1 3TSS", "R2 2TSS", "R3 2TSS", "5-1王關 3TSS", "5-2王關 4TSS"]);
  const sel = selectSections(sections, "HARD5-2", 4);
  assert.deepEqual(sel.map((s) => s.title), ["R1 3TSS", "R2 2TSS", "R3 2TSS", "5-2王關 4TSS"]);
  const t = sel[3].turns[0];
  assert.deepEqual(t.ss, [{ pos: 3 }, { pos: 4 }]);
  assert.equal(t.answer.sp, 7);
  assert.equal(t.answer.target, "中");
  assert.equal(formatTurn(sections[0].turns[0]), "4P和1P要AS無效化→5PSS、4PSS、2PSS、1PSS→答題");
});

test("ふて猫記法與明確指定 SS1／SS2", () => {
  assert.deepEqual(parseTurn("①→①→③→④→⑤→①→③").ss.map((s) => s.pos), [1, 1, 3, 4, 5, 1, 3]);
  assert.deepEqual(parseTurn("1PSS2、2PSS1→答ALL題 自傷50").ss, [{ pos: 1, which: 2 }, { pos: 2, which: 1 }]);
  assert.equal(parseTurn("1PSS2→答ALL題 自傷50").answer.selfDmgPct, 50);
});
