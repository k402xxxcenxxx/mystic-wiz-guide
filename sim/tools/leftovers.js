#!/usr/bin/env node
// 統計解析後「沒算到」的片段（數字換成 N），找出最值得補的句型。用法：node sim/tools/leftovers.js [SS|AS] [筆數]
import fs from "node:fs";
import path from "node:path";
import { SIM_ROOT } from "../load-node.js";
import { parseSS, parseAS } from "../skillfx.js";
const [kind = "SS", top = 40] = process.argv.slice(2);
const files = kind === "SS" ? ["ss", "ss2"] : ["as", "as2"];
const parse = kind === "SS" ? parseSS : parseAS;
const cnt = new Map(), ex = new Map();
for (const f of files) for (const v of Object.values(JSON.parse(fs.readFileSync(path.join(SIM_ROOT, "data/wiki", f + ".json"), "utf8")))) {
  if (!v.info || v.type === "無") continue;
  const r = parse(v.info, { type: v.type });
  for (const frag of (r.rest || "").split(" ｜ ").filter(Boolean)) {
    const k = frag.replace(/\d+(\.\d+)?/g, "N").replace(/[火水雷光闇無]/g, "X").slice(0, 70);
    cnt.set(k, (cnt.get(k) || 0) + 1);
    if (!ex.has(k)) ex.set(k, frag.slice(0, 120));
  }
}
for (const [k, n] of [...cnt].sort((a, b) => b[1] - a[1]).slice(0, Number(top))) console.log(String(n).padStart(5), " ", ex.get(k));
