#!/usr/bin/env node
// 潛能／潛在結晶解析覆蓋率：senzai.json 的每筆說明跑 parsePotential，統計 完整／部分／未套用，並列出最常見的沒套用句型（數字→N）。
// 用法：node sim/tools/pot-coverage.js [筆數=40] [--L]（--L 以傳奇型態潛能解析）[--crystal]（只看潛在結晶：名稱有「結晶」的）
import fs from "node:fs";
import path from "node:path";
import { SIM_ROOT } from "../load-node.js";
import { parsePotential } from "../potfx.js";
const top = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) || 40), isL = process.argv.includes("--L"), onlyCrystal = process.argv.includes("--crystal");
const data = JSON.parse(fs.readFileSync(path.join(SIM_ROOT, "data/wiki/senzai.json"), "utf8"));
const tot = { 完整: 0, 部分: 0, 未套用: 0 }, cnt = new Map(), ex = new Map();
for (const [name, v] of Object.entries(data)) {
  if (!v.info || v.type === "無" || (onlyCrystal && !/結晶/.test(name))) continue;
  const r = parsePotential(`${name}：${v.info}`, { isL });
  const k = r.applied === true ? "完整" : r.applied === "partial" ? "部分" : "未套用";
  tot[k]++;
  if (k === "完整") continue;
  const key = v.info.replace(/\d+(\.\d+)?/g, "N").slice(0, 70);
  cnt.set(key, (cnt.get(key) || 0) + 1);
  if (!ex.has(key)) ex.set(key, v.info.slice(0, 120));
}
const all = tot.完整 + tot.部分 + tot.未套用;
console.log(`=== ${onlyCrystal ? "潛在結晶" : "潛能"}：完整 ${tot.完整}（${(tot.完整 / all * 100).toFixed(1)}%）、部分 ${tot.部分}（${(tot.部分 / all * 100).toFixed(1)}%）、未套用 ${tot.未套用}（${(tot.未套用 / all * 100).toFixed(1)}%），共 ${all}`);
for (const [k, n] of [...cnt].sort((a, b) => b[1] - a[1]).slice(0, top)) console.log(String(n).padStart(5), " ", ex.get(k));
