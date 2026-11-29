#!/usr/bin/env node
// 技能解析覆蓋率：用維基快照跑 skillfx，統計每個技能類型有多少比例能完整／部分轉成效果。
// 用法：node sim/tools/coverage.js [--type=大魔術(全體)] [--show=10]
import fs from "node:fs";
import path from "node:path";
import { SIM_ROOT } from "../load-node.js";
import { parseSS, parseAS } from "../skillfx.js";

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));
const L = (f) => JSON.parse(fs.readFileSync(path.join(SIM_ROOT, "data/wiki", f + ".json"), "utf8"));
for (const [label, files, parse] of [["SS", ["ss", "ss2"], parseSS], ["AS", ["as", "as2"], parseAS]]) {
  const by = {};
  let tot = { full: 0, partial: 0, none: 0 };
  for (const f of files) for (const v of Object.values(L(f))) {
    if (!v.info || v.type === "無") continue;
    const r = parse(v.info, { type: v.type });
    const b = (by[v.type] ||= { full: 0, partial: 0, none: 0, n: 0, miss: [] });
    b[r.status]++; b.n++; tot[r.status]++;
    if (r.status !== "full" && b.miss.length < Number(args.show || 3)) b.miss.push(r.rest || v.info);
  }
  const all = tot.full + tot.partial + tot.none;
  console.log(`\n=== ${label}：完整 ${tot.full}（${(tot.full / all * 100).toFixed(1)}%）、部分 ${tot.partial}（${(tot.partial / all * 100).toFixed(1)}%）、未建模 ${tot.none}（${(tot.none / all * 100).toFixed(1)}%），共 ${all}`);
  const rows = Object.entries(by).filter(([t]) => !args.type || t === args.type).sort((a, b) => b[1].n - a[1].n).slice(0, Number(args.top || 30));
  for (const [t, b] of rows) {
    console.log(`${t}（${b.n}）完整 ${b.full}／部分 ${b.partial}／未 ${b.none}`);
    if (args.type || args.miss) for (const m of b.miss) console.log("   ‧ " + m.slice(0, 160));
  }
}
