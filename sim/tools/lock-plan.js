#!/usr/bin/env node
// 開打前鎖定預測：手順在亂數 0.9 和 1 都要「通關、全員存活」才寫進預測檔；沒過就不寫，結束碼 2。
// 用法：node sim/tools/lock-plan.js [--check] <隊伍.json> <關卡id> <任務> <手順.txt> <預測檔>
//       --check：手順、隊伍、關卡、引擎都跟鎖定時一樣＝結束碼 0（改過任何一個就要重新鎖）
import fs from "node:fs";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { SIM_ROOT } from "../load-node.js";

const A = process.argv.slice(2), check = A[0] === "--check" && !!A.shift();
const [run, stage, quest, hands, out] = A;
if (!out) { console.error("用法見檔頭"); process.exit(1); }
const text = (f) => fs.readFileSync(f, "utf8").replace(/\r/g, "");
const inputs = [hands, run, path.join(SIM_ROOT, "data", "stages", `${stage}.json`), ...["engine.js", "skillfx.js"].map((f) => path.join(SIM_ROOT, f))];
const head = `## ${quest}　鎖定碼 ${crypto.createHash("sha256").update(inputs.map(text).join("\0")).digest("hex").slice(0, 12)}`;
if (check) {
  const ok = fs.existsSync(out) && text(out).includes(head);
  console.log(ok ? "已鎖定" : "沒鎖定（或鎖定後手順／隊伍／關卡／引擎改過）：先跑 lock-plan.js"); process.exit(ok ? 0 : 2);
}
const results = [];
for (const rand of ["0.9", "1"]) {
  const r = spawnSync(process.execPath, [path.join(SIM_ROOT, "cli.js"), run, stage, quest, hands, `--rand=${rand}`], { encoding: "utf8" });
  const body = r.stdout.slice(r.stdout.search(/^.*模擬(通關|沒過)/m)).replace(/\n{2,}/g, "\n").trim();
  if (r.status !== 0) { console.log(`亂數 ${rand} 沒過，不鎖定\n${body || r.stderr}`); process.exit(2); }
  results.push(`亂數 ${rand}\n${body}`);
}
const now = new Date(), t = new Date(now - now.getTimezoneOffset() * 6e4).toISOString().slice(0, 16).replace("T", " ");
fs.appendFileSync(out, `${head}\n鎖定時間 ${t}｜隊伍 ${path.basename(run)}\n${text(hands).trim()}\n\n${results.join("\n\n")}\n\n`);
console.log(`已鎖定 ${quest}\n${results[0]}`);
