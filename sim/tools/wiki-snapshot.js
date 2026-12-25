#!/usr/bin/env node
// 下載中文維基的技能／潛能總表（#switch 模板）並轉成 JSON，存到 sim/data/wiki/。
// 用法：node sim/tools/wiki-snapshot.js
// 一頁一個請求、間隔 1 秒；User-Agent 照實寫，不偽裝瀏覽器。
import fs from "node:fs";
import path from "node:path";
import { SIM_ROOT } from "../load-node.js";

const API = "https://nekowiz.fandom.com/zh/api.php";
const UA = "mystic-wiz-guide/0.1 (personal strategy notes; https://nekowiz.fandom.com/zh)";
const OUT = path.join(SIM_ROOT, "data", "wiki");
const SETS = {
  ss: ["Skill/Special/Data", "Skill/Special/Data/2015", "Skill/Special/Data/2018"],
  ss2: ["Skill/Special2/Data", "Skill/Special2/Data/2015", "Skill/Special2/Data/2018"],
  as: ["Skill/Answer/Data", "Skill/Answer/Data/2015", "Skill/Answer/Data/2018"],
  as2: ["Skill/Answer2/Data", "Skill/Answer2/Data/2015", "Skill/Answer2/Data/2018"],
  exas: ["Skill/EXAS/Data"],
  senzai: ["Senzai/Data"],
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function source(title) {
  const u = `${API}?${new URLSearchParams({ action: "query", titles: "模板:" + title, prop: "revisions", rvprop: "content", rvslots: "main", format: "json" })}`;
  const r = await fetch(u, { headers: { "User-Agent": UA } });
  if (!r.ok) throw new Error(`${title}: HTTP ${r.status}`);
  const p = Object.values((await r.json()).query.pages)[0];
  return p.revisions?.[0]?.slots?.main?.["*"] || "";
}

// |名稱={{ #switch: {{{data}}}  …  |欄位=值 …  }}；連續的「|名稱」沒有 = 的是 fall-through（同一筆資料多個名字）
export function parseSwitch(src) {
  const out = {};
  const body = src.replace(/<noinclude>[\s\S]*?<\/noinclude>/g, "").replace(/<!--[\s\S]*?-->/g, "");
  let pending = [], cur = null;
  for (const line of body.split("\n")) {
    const head = line.match(/^\|([^=|{}]+?)\s*=\s*\{\{\s*#switch:\s*\{\{\{data\}\}\}/);
    if (head) { cur = {}; for (const n of [...pending, head[1].trim()]) out[n] = cur; pending = []; continue; }
    const fall = line.match(/^\|([^=|{}]+?)\s*$/);
    if (fall && !cur) { pending.push(fall[1].trim()); continue; }
    if (cur) {
      const f = line.match(/^\s*\|(\w+)\s*=(.*)$/);
      if (f) { cur[f[1]] = f[2].trim(); continue; }
      if (/^\s*\}\}\s*$/.test(line)) { cur = null; continue; }
    }
  }
  return out;
}

// 模板:精靈大結晶：series → rank → {condition, skill}；註解掉的範本（<!-- -->）先去掉
export function parseBigCrystal(src) {
  const out = {};
  let series = null, rank = null;
  for (const line of src.replace(/<!--[\s\S]*?-->/g, "").split("\n")) {
    let m;
    if ((m = line.match(/^\t\|([^=]+)=\{\{ ?#switch: ?\{\{\{rank/))) { series = m[1].trim(); continue; }
    if ((m = line.match(/^\t\t\|([^=]+)=\{\{ ?#switch: ?\{\{\{data/))) { rank = m[1].trim(); continue; }
    if ((m = line.match(/^\t\t\t\|(condition|skill)=(.*)$/)) && series && rank && m[2].trim()) ((out[`${series}/${rank}`] ||= {})[m[1]] = m[2].trim());
  }
  return out;
}

if (process.argv[1] && process.argv[1].endsWith("wiki-snapshot.js")) {
  fs.mkdirSync(OUT, { recursive: true });
  const only = process.argv.slice(2); // 例：node wiki-snapshot.js bigcrystal（只抓指定的集合）
  if (!only.length || only.includes("bigcrystal")) {
    const bc = parseBigCrystal(await source("精靈大結晶"));
    fs.writeFileSync(path.join(OUT, "bigcrystal.json"), JSON.stringify(bc));
    console.log(`→ bigcrystal.json：${Object.keys(bc).length} 筆`);
  }
  for (const [key, titles] of Object.entries(SETS)) {
    if (only.length && !only.includes(key)) continue;
    const merged = {};
    for (const t of titles) {
      const src = await source(t);
      const n0 = Object.keys(merged).length;
      Object.assign(merged, parseSwitch(src));
      console.log(`${t}: ${src.length} 字 → +${Object.keys(merged).length - n0} 筆`);
      await sleep(1000);
    }
    // 只留模擬需要的欄位
    const slim = Object.fromEntries(Object.entries(merged).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).filter(([f]) => ["info", "type", "turn", "condition", "const", "filename"].includes(f)))]));
    fs.writeFileSync(path.join(OUT, `${key}.json`), JSON.stringify(slim));
    console.log(`→ ${key}.json：${Object.keys(slim).length} 筆`);
  }
  if (!only.length) fs.writeFileSync(path.join(OUT, "SOURCE.md"), `資料來源：中文維基 https://nekowiz.fandom.com/zh （CC-BY-SA）\n快照時間：${new Date().toISOString()}\n重新產生：node sim/tools/wiki-snapshot.js\n`);
}
