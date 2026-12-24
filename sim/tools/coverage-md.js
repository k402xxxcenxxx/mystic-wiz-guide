#!/usr/bin/env node
// 產生 sim/runs/validate/COVERAGE.md（摘要＋可實測＋缺口）與 COVERAGE.tsv（每個句型一列）。不要手改這兩個檔。
// 來源：維基快照（node sim/tools/wiki-snapshot.js）的技能／潛能／結晶／大結晶原文，依「句型」去重。
// 手填的只有輸入：validate/testable.json（塔裡或帳號看得到的原文）、validate/verify.json（驗證結果、實作卡住原因）。
// 用法：node sim/tools/coverage-md.js
import fs from "node:fs";
import path from "node:path";
import { SIM_ROOT } from "../load-node.js";
import * as skillfx from "../skillfx.js";
import { parsePotential, parseExEffect } from "../potfx.js";
import { bigFx } from "../fx-compat.js";

const VAL = path.join(SIM_ROOT, "runs", "validate");
const W = (f) => JSON.parse(fs.readFileSync(path.join(SIM_ROOT, "data/wiki", f + ".json"), "utf8"));
const J = (f, d) => (fs.existsSync(path.join(VAL, f)) ? JSON.parse(fs.readFileSync(path.join(VAL, f), "utf8")) : d);

const RACE = "龍族|神族|魔族|天使|妖精|亞人|物質|魔法生物|戰士|術士|AbCd|鬼族|機械";
// 句型：數字→N、屬性→A、種族→R、「名稱」→「X」，再去掉標點（OCR 的半形／全形、逗號差異才對得上）
export function patternKey(t) {
  return t.normalize("NFKC").replace(/\[[^\]]*\]/g, "").replace(/\s+/g, "").replace(/間題/g, "問題").replace(/上跟/g, "上限")
    .replace(/[\d.]+萬?/g, "N").replace(new RegExp(RACE, "g"), "R").replace(/[火水雷光闇]/g, "A")
    .replace(/A([、,]A)+/g, "A").replace(/「[^」]*」/g, "「X」").replace(/(「X」[、,]?)+/g, "X")
    .replace(/[\p{P}\p{S}]/gu, "");
}

const potStatus = (name, info) => {
  const r = parsePotential(`${name}：${info}`);
  return { fx: r.fx, status: r.applied === true ? "full" : r.applied === "partial" ? "partial" : "none", rest: r.applied === true ? "" : r.label };
};
// 引擎認得的 fx 型別（engine.js 的 case "x"／type === "x"）：解析出來但引擎不處理的不算「完整」
const ENGINE = new Set([...fs.readFileSync(path.join(SIM_ROOT, "engine.js"), "utf8").matchAll(/(?:case |type [!=]==? )"(\w+)"/g)].map((m) => m[1]));
const types = (fx) => (fx || []).flatMap((f) => [f.type, ...types(f.fx)]);
export function engineCheck(r) {
  const miss = [...new Set(types(r.fx).filter((t) => !ENGINE.has(t)))];
  if (!miss.length || r.status === "none") return r;
  return { ...r, status: "partial", rest: [r.rest, "引擎未實作：" + miss.join("、")].filter(Boolean).join(" ｜ ") };
}
const exStatus = (text) => {
  const r = parseExEffect(text), got = Object.keys(r.mods).length + r.items.length + r.exItems.length + r.fx.length;
  return { fx: r.fx, status: !got ? "none" : r.rest.length ? "partial" : "full", rest: r.rest.join(" ｜ ") };
};
const bigStatus = (skill) => { const r = bigFx(skill); return { ...r, status: !r.rest ? "full" : r.fx.length ? "partial" : "none" }; };
const CATS = [
  ["答題技能", () => [
    ...["as", "as2"].flatMap((f) => Object.values(W(f)).filter((v) => v.info && v.type !== "無").map((v) => ({ sub: f.toUpperCase(), text: v.info, type: v.type, parse: () => skillfx.parseAS(v.info) }))),
    ...Object.values(W("exas")).filter((v) => v.info).map((v) => ({ sub: "EX-AS", text: v.info, type: v.type, parse: () => exStatus(v.info) })),
  ]],
  ["特殊技能", () => ["ss", "ss2"].flatMap((f) => Object.values(W(f)).filter((v) => v.info && v.type !== "無").map((v) => ({ sub: f.toUpperCase(), text: v.info, type: v.type, parse: () => skillfx.parseSS(v.info, { type: v.type }) })))],
  ["潛在能力", () => Object.entries(W("senzai")).filter(([k, v]) => v.info && !/結晶/.test(k)).map(([k, v]) => ({ sub: "潛能", text: v.info, type: v.type, parse: () => potStatus(k, v.info) }))],
  ["結晶效果", () => Object.entries(W("senzai")).filter(([k, v]) => v.info && /結晶/.test(k)).map(([k, v]) => ({ sub: "結晶", text: v.info, type: v.type, parse: () => potStatus(k, v.info) }))],
  ["大結晶效果", () => Object.values(W("bigcrystal")).filter((v) => v.skill).map((v) => ({ sub: "大結晶", text: v.skill, type: "", parse: () => bigStatus(v.skill) }))],
];
const RANK = { none: 0, partial: 1, full: 2 };
const ZH = { full: "完整", partial: "部分", none: "不支援" };

export function build() {
  const testable = J("testable.json", []), verify = J("verify.json", []);
  const out = [];
  for (const [cat, load] of CATS) {
    const pats = new Map();
    for (const e of load()) {
      const k = patternKey(e.text);
      const p = pats.get(k) || { cat, key: k, sample: e.text, type: e.type, sub: new Set(), n: 0, status: "full", rest: "" };
      const r = engineCheck(e.parse());
      p.n++; p.sub.add(e.sub);
      // 維基沒寫數值（[?%]、[共 ?%]）的那幾筆是資料缺口：句型的解析狀態看有數值的那幾筆
      if (/\[[^\]\d]*\?[^\]\d]*\]/.test(e.text)) { p.noNum = (p.noNum || 0) + 1; pats.set(k, p); continue; }
      p.withNum = (p.withNum || 0) + 1;
      if (RANK[r.status] < RANK[p.status]) Object.assign(p, { status: r.status, rest: r.rest || "", sample: e.text });
      pats.set(k, p);
    }
    for (const p of pats.values()) if (!p.withNum) Object.assign(p, { status: "none", rest: "維基沒寫數值", implStuck: "維基原文只有「小幅／大量」等字、數值是 ?，無從實作" });
    for (const t of testable.filter((t) => t.cat === cat)) {
      const p = pats.get(patternKey(t.text));
      if (p) (p.testable ||= []).push(t.src); else out.push({ cat, orphan: true, sample: t.text, src: t.src });
    }
    for (const v of verify.filter((v) => v.cat === cat)) {
      const p = pats.get(patternKey(v.text));
      if (!p) { out.push({ cat, orphan: true, sample: v.text, src: "verify.json" }); continue; }
      if (v.status) Object.assign(p, { verify: v.status, evidence: v.evidence || "", note: v.note || "" });
      if (v.implStuck && p.status !== "full") p.implStuck = v.implStuck;
    }
    // 還沒完整、也沒有手寫原因的：用剩下的原文當原因（缺什麼一目了然）
    for (const p of pats.values()) if (p.status !== "full" && !p.implStuck) p.implStuck = /引擎未實作/.test(p.rest) && !p.rest.replace(/引擎未實作：[^｜]*/, "").replace(/[ ｜]/g, "") ? "解析了但引擎沒有這種效果" : "原文還有沒解析的部分（見「未解析部分」），機制要另外建模";
    out.push(...pats.values());
  }
  return out;
}

function verifyLabel(p) {
  if (p.verify) return p.verify;
  return p.testable ? "未驗證" : "依說明";
}

if (process.argv[1] && process.argv[1].endsWith("coverage-md.js")) {
  const rows = build();
  const pats = rows.filter((r) => !r.orphan), orphans = rows.filter((r) => r.orphan);
  const pct = (a, b) => (b ? (a / b * 100).toFixed(1) + "%" : "—");
  const sum = CATS.map(([cat]) => {
    const ps = pats.filter((p) => p.cat === cat);
    const full = ps.filter((p) => p.status === "full"), inst = (xs) => xs.reduce((s, p) => s + p.n, 0);
    const tst = ps.filter((p) => p.testable || p.verify), ok = tst.filter((p) => ["對上", "已修正"].includes(p.verify));
    return { cat, n: ps.length, full: full.length, partial: ps.filter((p) => p.status === "partial").length, none: ps.filter((p) => p.status === "none").length,
      stuck: ps.filter((p) => p.implStuck).length, impl: pct(full.length, ps.length), implInst: pct(inst(full), inst(ps)), tst: tst.length, ok: ok.length, ver: pct(ok.length, tst.length) };
  });
  const esc = (s) => String(s).replace(/\|/g, "／").replace(/\n/g, " ");
  const line = (p) => `| ${p.cat} | ${[...p.sub].join("／")} | ${esc(p.sample.slice(0, 90))} | ${p.n} | ${ZH[p.status]}${p.rest ? "：" + esc(p.rest.slice(0, 60)) : ""} | ${verifyLabel(p)} | ${esc([p.testable?.join("、"), p.evidence, p.note, p.implStuck && "實作卡住：" + p.implStuck].filter(Boolean).join("；"))} |`;
  const head = "| 類別 | 來源 | 原文範例 | 次數 | 解析 | 驗證 | 證據／備註 |\n|---|---|---|---|---|---|---|";
  const md = [
    "# 模擬器覆蓋率（腳本產生：`node sim/tools/coverage-md.js`，不要手改）",
    "",
    `維基快照：${fs.readFileSync(path.join(SIM_ROOT, "data/wiki/SOURCE.md"), "utf8").match(/快照時間：(.*)/)?.[1] || "?"}（大結晶另抓）。每個句型一列的完整表在 \`COVERAGE.tsv\`。`,
    "",
    "- 實作率＝解析完整的句型 ÷ 全部句型（括號內是依出現次數加權）。",
    "- 驗證率＝對上或已修正 ÷ 可實測（初心者之塔或帳號裡出現過的句型）。其餘標「依說明」，不算分母。",
    "",
    "| 類別 | 句型 | 完整 | 部分 | 不支援 | 實作卡住 | 實作率 | 可實測 | 對上／已修正 | 驗證率 |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...sum.map((s) => `| ${s.cat} | ${s.n} | ${s.full} | ${s.partial} | ${s.none} | ${s.stuck} | ${s.impl}（${s.implInst}） | ${s.tst} | ${s.ok} | ${s.ver} |`),
    "",
    "## 可實測的句型",
    head,
    ...pats.filter((p) => p.testable || p.verify).sort((a, b) => a.cat.localeCompare(b.cat) || b.n - a.n).map(line),
    ...(orphans.length ? ["", "## 對不到維基句型的輸入（testable.json／verify.json 的原文要改）", ...orphans.map((o) => `- ${o.cat}：${esc(o.sample)}（${o.src}）`)] : []),
    "",
    "## 缺口：解析不完整、出現最多的 30 個（各類）",
    ...CATS.flatMap(([cat]) => ["", `### ${cat}`, head, ...pats.filter((p) => p.cat === cat && p.status !== "full").sort((a, b) => b.n - a.n).slice(0, 30).map(line)]),
    "",
  ].join("\n");
  fs.writeFileSync(path.join(VAL, "COVERAGE.md"), md);
  const tsv = ["類別\t來源\t次數\t解析\t驗證\t原文範例\t未解析部分\t證據", ...pats.sort((a, b) => a.cat.localeCompare(b.cat) || b.n - a.n).map((p) =>
    [p.cat, [...p.sub].join("／"), p.n, ZH[p.status] + (p.implStuck ? "（卡住：" + p.implStuck + "）" : ""), verifyLabel(p), p.sample, p.rest, [p.testable?.join("、"), p.evidence].filter(Boolean).join("；")].map((x) => String(x).replace(/[\t\n]/g, " ")).join("\t"))].join("\n");
  fs.writeFileSync(path.join(VAL, "COVERAGE.tsv"), tsv + "\n");
  // REPORT.md 頂端「目前完成度」的表也由這裡填
  const rp = path.join(VAL, "REPORT.md"), rep = fs.readFileSync(rp, "utf8");
  const table = ["| 類別 | 句型 | 實作率（加權） | 驗證率 |", "|---|---|---|---|", ...sum.map((s) => `| ${s.cat} | ${s.n} | ${s.impl}（${s.implInst}） | ${s.ver}（${s.ok}/${s.tst}） |`)].join("\n");
  fs.writeFileSync(rp, rep.replace(/<!-- 完成度表:start -->[\s\S]*?<!-- 完成度表:end -->/, `<!-- 完成度表:start -->\n${table}\n<!-- 完成度表:end -->`));
  for (const s of sum) console.log(`${s.cat}：句型 ${s.n}，實作率 ${s.impl}（加權 ${s.implInst}），驗證率 ${s.ver}（${s.ok}/${s.tst}）`);
  if (orphans.length) console.log(`對不到句型的輸入 ${orphans.length} 筆，見 COVERAGE.md`);
}
