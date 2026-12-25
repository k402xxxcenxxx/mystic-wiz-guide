#!/usr/bin/env node
// 下載中文維基全部卡片的基本資料（模板:Card/Data/<編號>）→ sim/data/wiki/allcards.json，給 tools/autoplay/box.py 比對頭像、查卡用。
// 用法：node sim/tools/wiki-cards.js      一次 50 張、請求間隔 1 秒；User-Agent 照實寫。
import fs from "node:fs";
import path from "node:path";
import { SIM_ROOT } from "../load-node.js";

const API = "https://nekowiz.fandom.com/zh/api.php";
const UA = "mystic-wiz-guide/0.1 (personal strategy notes; https://nekowiz.fandom.com/zh)";
const OUT = path.join(SIM_ROOT, "data", "wiki", "allcards.json");
const KEYS = { name: "name", prop: "attr", prop2: "attr2", breed: "race", rank: "rank", cost: "cost", max_hp: "hp", max_atk: "atk", small_filename: "icon", as: "as", as2: "as2", ss: "ss", ss2: "ss2", get_source: "from" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const out = {};
let cont = {};
do {
  const u = `${API}?${new URLSearchParams({ action: "query", generator: "allpages", gapnamespace: "10", gapprefix: "Card/Data/", gaplimit: "50", prop: "revisions", rvprop: "content", rvslots: "main", format: "json", ...cont })}`;
  let j;
  for (let k = 0; !j; k++) {
    try { const r = await fetch(u, { headers: { "User-Agent": UA } }); if (!r.ok) throw new Error("HTTP " + r.status); j = await r.json(); }
    catch (e) { if (k >= 4) throw e; await sleep(3000 * (k + 1)); }
  }
  for (const p of Object.values(j.query?.pages || {})) {
    const id = p.title.match(/^模板:Card\/Data\/(\d+)$/)?.[1], src = p.revisions?.[0]?.slots?.main?.["*"];
    if (!id || !src) continue; // 負數編號是維基的範本／素材
    const c = {};
    for (const [k, v] of Object.entries(KEYS)) { const m = src.match(new RegExp(`^\\|${k}=[ \\t]*(.*)$`, "m"))?.[1].trim(); if (m) c[v] = /^(cost|hp|atk)$/.test(v) ? Number(m) || 0 : m; }
    if (c.name) out[id] = c;
  }
  cont = j.continue || null;
  process.stderr.write(`\r${Object.keys(out).length} 張`);
  await sleep(1000);
} while (cont);
fs.writeFileSync(OUT, "{\n" + Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(",\n") + "\n}\n");
console.log(`\n${Object.keys(out).length} 張 → ${OUT}`);
