// 結構化戰鬥事件 st.events：欄位、巢狀（parent）、5-2 Boss 先制／第 1 回合
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { simulate, questOf } from "../engine.js";
import { parseHands, selectSections } from "../notation.js";
import { loadDb, loadStage, loadJson, SIM_ROOT } from "../load-node.js";
import { battleLogHtml } from "../web/battle-log.js";

const run = path.join(SIM_ROOT, "runs/k402x-thunder.json");
const ok = fs.existsSync(run) && fs.existsSync(path.join(SIM_ROOT, "data/wiki/ss.json"));
test("5-2 Boss：events 欄位與巢狀、先制／敵人→我方每筆有來源目標數值成因", { skip: !ok && "沒有隊伍或維基快照" }, () => {
  const db = loadDb(), team = loadJson(run), quest = questOf(loadStage("rethread-hard5"), "HARD5-2");
  const secs = selectSections(parseHands(fs.readFileSync(path.join(SIM_ROOT, "runs/k402x-hard5-2-boss.txt"), "utf8")), "HARD5-2", quest.battles.length);
  const start = loadJson(path.join(SIM_ROOT, "runs/k402x-hard5-2-boss-start.json"));
  const res = simulate(team, db, quest, secs.map((s) => (s ? s.turns : null)), { onlyBattle: start.battle, start: { [start.battle]: start.state } });
  const ev = res.events;
  assert.ok(ev.length > 100 && ev === res.st.events);
  const ids = new Set(ev.map((e) => e.id));
  assert.equal(ids.size, ev.length, "id 不重複");
  for (const e of ev) { assert.ok(e.kind && e.phase && e.battle === 4, JSON.stringify(e)); if (e.parent != null) assert.ok(ids.has(e.parent) && e.parent < e.id); }
  assert.ok(ev.some((e) => e.phase === "先制" && e.kind === "cast" && e.src.side === "enemy" && e.cause), "先制有敵技施放");
  const hits = ev.filter((e) => e.kind === "damage" && e.src?.side === "enemy" && e.tgt?.side === "ally");
  assert.ok(hits.length > 0);
  for (const e of hits) { assert.ok(e.src.name && e.tgt.name && e.tgt.pos >= 1 && e.cause && typeof e.amount === "number" && typeof e.raw === "number", JSON.stringify(e)); assert.ok(e.amount <= e.raw + 1e-6); }
  assert.ok(hits.some((e) => e.blocked?.length), "有被減傷／阻隔的紀錄");
  const dmg = ev.filter((e) => e.kind === "damage" && e.tgt?.side === "enemy" && e.src?.side === "ally");
  assert.ok(dmg.length > 0 && dmg.every((e) => e.cause && e.mods?.屬性相剋 != null));
  assert.ok(ev.some((e) => e.kind === "damage" && e.blocked?.some((b) => b.by === "鐵壁")), "鐵壁擋掉的有記");
  assert.ok(ev.filter((e) => e.kind === "heal").every((e) => e.tgt && typeof e.amount === "number"));
  // 第 2 輪：每個效果都有事件、沒出手的 AS 說明原因、神雷寫明由誰觸發
  assert.ok(ev.some((e) => e.kind === "buff" && e.note === "limitBreak" && e.fx.turns === 10), "SS 的強化效果有列出（值、回合數）");
  assert.ok(ev.some((e) => e.kind === "buff" && e.phase === "先制" && e.note === "ironwall"), "敵方自我強化有列出");
  assert.ok(ev.some((e) => e.kind === "cast" && /進入傳奇型態的效果.*由/.test(e.cause)), "神雷的施放事件寫明觸發來源");
  const html0 = battleLogHtml(ev, { battle: 4, turns: [0, 1] });
  assert.match(html0, /狀態結束|強化/);
  const html = battleLogHtml(ev, { battle: 4, turns: [0, 1] });
  assert.match(html, /先制/); assert.match(html, /敵人 → 我方：合計傷害/); assert.match(html, /<details/);
});

test("5-1：回合結束的狀態到期有 expire 事件", { skip: !ok && "沒有隊伍或維基快照" }, () => {
  const db = loadDb(), team = loadJson(run), quest = questOf(loadStage("rethread-hard5"), "HARD5-1");
  const secs = selectSections(parseHands(fs.readFileSync(path.join(SIM_ROOT, "runs/k402x-hard5-1.txt"), "utf8")), "HARD5-1", quest.battles.length);
  const res = simulate(team, db, quest, secs.map((s) => (s ? s.turns : null)), { rules: { chargeOnce: false } });
  assert.ok(res.events.some((e) => e.kind === "expire" && /結束/.test(e.note)));
});
