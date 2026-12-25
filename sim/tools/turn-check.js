#!/usr/bin/env node
// 用 battle_state.py 讀到的狀態（--as）模擬「同一回合」，印出每一下的預測，跟傷害LOG 的 TSV 逐筆比。
// 用法：node sim/tools/turn-check.js <state.json> --attrs=水/火,水/火,火,雷,雷 --color=水 [--colors=2] [--chain=3]
//        [--ss=1:2,3:1]（第幾位:SS幾）[--inL=1,1,0,0,0] [--slow]（不算「若回答快」）[--enemies=火/光,火,雷]
// 技能文字直接拿畫面 OCR 的原文跑 skillfx（OCR 的半形標點先轉回全形）；敵人 HP 設很大，只看每一下的數字。
import fs from "node:fs";
import { buildParty, startBattle, runTurn, applyStart } from "../engine.js";
import { parseAS, parseSS } from "../skillfx.js";

const [file, ...rest] = process.argv.slice(2);
const opt = Object.fromEntries(rest.map((a) => a.replace(/^--/, "").split("=")));
const list = (s) => (s ? s.split(",") : []);

// OCR 原文 → 維基寫法（全形標點、常見錯字）
export function fromOcr(t) {
  return t.normalize("NFKC").replace(/\s+/g, "").replace(/間題/g, "問題").replace(/上跟/g, "上限")
    .replace(/\(/g, "（").replace(/\)/g, "）").replace(/:/g, "：").replace(/,/g, "，").replace(/;/g, "；").replace(/</g, "＜").replace(/>/g, "＞")
    .replace(/(還需要答對\d+題才能發動|可以發動|在傳奇化狀態下可以發動|發動技能|（所需答對數\d+題）?).*$/, "").replace(/^說明$/, "");
}
// AS 面板兩段（AS1／AS2）：取不是「說明」的那段；顯示的是第二段 → 在 L 中
export function asText(lines) {
  const blocks = lines.join("").normalize("NFKC").split(/<[^>]*>/).slice(1).map(fromOcr);
  return { text: blocks.find(Boolean) || "", inL: !blocks[0] && !!blocks[1] };
}

export function stateToRun(s, attrs) {
  const cards = {}, team = [];
  Object.entries(s.allies).forEach(([name, a], i) => {
    const { text: asT } = asText(a.as || []);
    const ss = (a.skills || []).map((k) => ({ name: k.name, text: fromOcr(k.text), cd: k.cd, remaining: k.remaining }));
    ss.forEach((k) => { if (!k.text) k.text = ss.find((x) => x.text && x.name === k.name)?.text || ""; }); // SS1 只顯示「說明」時：同名 SS2 的文字
    const card = {
      name, short: name, attr: (attrs[i] || "火").split("/"), base: { hp: a.maxHp - 200, atk: a.atk - 200 }, potentials: [], lPotentials: [],
      ...(asT ? { as1: { name: "AS", text: asT, fx: parseAS(asT).fx, parse: parseAS(asT) } } : {}),
    };
    ss.filter((k) => k.text).forEach((k, j) => { card["ss" + (j + 1)] = { name: k.name, cd: k.cd, text: k.text, fx: parseSS(k.text, { type: k.name }).fx, parse: parseSS(k.text, { type: k.name }) }; });
    cards[name] = card;
    team.push({ card: name });
  });
  return { run: { team }, db: { cards, crystals: {} } };
}

if (process.argv[1] && process.argv[1].endsWith("turn-check.js")) {
  const s = JSON.parse(fs.readFileSync(file, "utf8")).state;
  const { run, db } = stateToRun(s, list(opt.attrs));
  const st = buildParty(run, db, { ...(opt.slow ? {} : { assumeFastAnswer: true }) });
  const POS = { 1: ["中"], 2: ["左", "右"], 3: ["左", "中", "右"] };
  const eAttrs = opt.enemies ? list(opt.enemies) : (s.enemies || []).map((e) => e.attr || "火");
  const pos = POS[eAttrs.length] || eAttrs.map((_, i) => "E" + (i + 1));
  startBattle(st, { enemies: eAttrs.map((a, i) => ({ pos: pos[i], hp: 1e9, attr: a.split("/")[0], ...(a.includes("/") ? { attr2: a.split("/")[1] } : {}) })) }, 1);
  const inL = list(opt.inL);
  const charge = (a) => Math.max(0, ...(a.skills || []).map((k) => (k.cd || 0) - (k.remaining || 0)));
  applyStart(st, { allies: Object.fromEntries(Object.entries(s.allies).map(([n, a], i) => [n, { hp: a.hp, inL: inL.length ? inL[i] === "1" : asText(a.as || []).inL, charge: charge(a) }])), chain: Number(opt.chain || 0) });
  for (const u of st.party) {
    const p = [u.card.as1, u.card.ss1, u.card.ss2].filter(Boolean).filter((k) => k.parse.status !== "full");
    for (const k of p) console.log(`! ${u.name} ${k.name} 解析${k.parse.status}：${k.parse.rest}`);
  }
  const ss = list(opt.ss).map((x) => { const [p, w] = x.split(":"); return { pos: Number(p), which: Number(w || 1) }; });
  st.log.length = 0;
  runTurn(st, { ss, answer: { color: opt.color || "火", colors: Number(opt.colors || 1) } });
  console.log(st.log.map((l) => l.msg).join("\n"));
}
