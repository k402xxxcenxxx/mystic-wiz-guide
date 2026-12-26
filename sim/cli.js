#!/usr/bin/env node
// 用法：node sim/cli.js <隊伍.json> <關卡id> <任務> <手順.txt> [--log] [--rand=0.95]
// 例：  node sim/cli.js sim/runs/k402x-thunder.json rethread-hard5 HARD5-1 sim/runs/k402x-hard5-1.txt --log
import fs from "node:fs";
import { simulate, questOf } from "./engine.js";
import { parseHands, selectSections } from "./notation.js";
import { summaryText, logText } from "./report.js";
import { loadDb, loadStage, loadJson } from "./load-node.js";
import { modelSkills } from "./wiki.js";

const [runPath, stageId, questKey, handsPath, ...flags] = process.argv.slice(2);
if (!handsPath) { console.error("用法：node sim/cli.js <隊伍.json> <關卡id> <任務> <手順.txt> [--log] [--rand=0.95]"); process.exit(1); }
const db = loadDb();
const run = loadJson(runPath);
// 網頁「匯出隊伍」的 JSON 會附上卡片與結晶資料：本地資料庫沒有的就用附上的
for (const [id, c] of Object.entries(run.cards || {})) if (c) db.cards[id] = c.source === "game" ? modelSkills(c) : db.cards[id] || modelSkills(c); // 用現在的規則重新解析技能與潛能。game＝從遊戲畫面讀的，比維基新，優先用
for (const [k, c] of Object.entries(run.crystals || {})) if (c) db.crystals[k] ||= c;
const quest = questOf(loadStage(stageId), questKey);
const sections = selectSections(parseHands(fs.readFileSync(handsPath, "utf8")), questKey, quest.battles.length);
const hands = sections.map((s) => (s ? s.turns : null));
const flag = (k) => flags.find((f) => f.startsWith(`--${k}=`))?.split("=")[1];
// --start=狀態.json：{ "battle": 4, "state": { allies, team, enemies, chain, answers } }，從實戰中途開始模擬
const start = flag("start") ? loadJson(flag("start")) : null;
const res = simulate(run, db, quest, hands, {
  rules: flag("rand") ? { rand: Number(flag("rand")) } : {},
  ...(start ? { onlyBattle: start.battle, start: { [start.battle]: start.state } } : {}),
});
console.log(summaryText(res, run, db, quest.name, hands));
if (flags.includes("--log")) console.log("\n---- 詳細紀錄 ----\n" + logText(res));
if (flags.includes("--events")) console.log("\n---- 結構化事件 JSON ----\n" + JSON.stringify(res.events));
process.exit(res.battles.every((b) => b.cleared) && res.allAlive ? 0 : 2);
