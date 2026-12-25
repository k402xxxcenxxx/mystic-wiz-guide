#!/usr/bin/env node
// 把 tools/autoplay/stage.py 錄到的回合丟進模擬器重算，跟遊戲「傷害履歷」對照每位精靈 AS 每一下的平均傷害。
// 用法：node sim/tools/stage-check.js <RUN>        （tools/autoplay/data/stages/<RUN>）
// 卡片依名字從維基快照找（sim/data/wiki/，先跑 wiki-cards.js 與 wiki-snapshot.js）；敵人 HP 設很大、實戰打死會換目標，所以只比每一下。
// 已知差異：模擬器照 main 的規則「AS 連擊每一下都是完整效果值」，實測是平分到每一下（tools/MECHANICS.md）。
// shortcut: 每回合獨立重算，前幾回合留下的強化只看得到畫面上的 HP／連鎖；要驗證整串手順時改用 cli.js --start。
import fs from "node:fs";
import path from "node:path";
import { SIM_ROOT } from "../load-node.js";
import { buildParty, startBattle, runTurn, applyStart } from "../engine.js";
import { parseAS, parseSS } from "../skillfx.js";

const DIR = path.join(SIM_ROOT, "data", "wiki");
const load = (k) => JSON.parse(fs.readFileSync(path.join(DIR, k + ".json"), "utf8"));
const bare = (s) => s.normalize("NFKC").replace(/[^\p{L}\p{N}]/gu, "");
export function distance(a, b) {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) { const p = row; row = [i]; for (let j = 1; j <= b.length; j++) row[j] = Math.min(p[j] + 1, row[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); }
  return row[b.length];
}
// 名字最像的卡；同名的不同版本取基本 HP／攻擊力不超過畫面數字、又最接近的
export function findCard(name, a, all) {
  const n = bare(name), L = [];
  for (const [id, c] of Object.entries(all)) { const m = bare(c.name); if (Math.abs(m.length - n.length) <= 2) { const d = distance(n, m); if (d <= Math.max(1, Math.floor(n.length / 5))) L.push({ id, c, d }); } }
  const gap = ({ c }) => { const h = a.maxHp - c.hp, k = a.atk - c.atk; return h < 0 || k < 0 ? 1e6 - h - k : h + k; };
  return L.sort((x, y) => x.d - y.d || gap(x) - gap(y))[0] || null;
}
const POS = { 1: ["中"], 2: ["左", "右"], 3: ["左", "中", "右"] };

// 一回合：before＝答題前的狀態，n＝按第幾個題板，took＝答題秒數 → { hits: [{ by, attr, amount }], notes }
export function predict(before, n, took, db) {
  const cards = {}, team = [], notes = [];
  Object.entries(before.allies).forEach(([name, a]) => {
    const f = findCard(name, a, db.all), c = f?.c || { attr: "無" };
    if (!f) notes.push(`維基找不到「${name}」`);
    if (f && c.as && !/^(無|\[無\])$/.test(c.as) && !db.as[c.as]) notes.push(`技能快照沒有「${c.as}」（${name}）：跑 node sim/tools/wiki-snapshot.js 更新；還是沒有就是維基尚未收錄`);
    const inL = !!c.as2 && (a.skills || []).length > 1 && /^說明/.test(a.skills[0].text) && !/^說明/.test(a.skills[1].text); // 面板攤開的是第二個 SS＝傳奇型態
    const as = db.as[c.as]?.info, as2 = db.as2[c.as2]?.info || db.as[c.as2]?.info, k = {};
    if (as && c.as !== "無") k.as1 = { name: c.as, text: as, fx: parseAS(as).fx, parse: parseAS(as) };
    if (as2) k.as2 = { name: c.as2, text: as2, fx: parseAS(as2).fx, parse: parseAS(as2) };
    const ss = db.ss[c.ss]; if (ss) { const p = parseSS(ss.info, { type: ss.type }); k.ss1 = { name: c.ss, cd: Number(ss.turn) || 1, text: ss.info, fx: p.fx, parse: p }; }
    for (const x of Object.values(k)) if (x.parse.status !== "full") notes.push(`${name} ${x.name} 解析${x.parse.status}：${x.parse.rest}`);
    cards[name] = { name, short: name, race: c.race, attr: [c.attr, c.attr2].filter(Boolean), base: { hp: a.maxHp - 200, atk: a.atk - 200 }, potentials: [], lPotentials: [], ...k };
    team.push({ card: name, inL });
  });
  const st = buildParty({ team }, { cards, crystals: {} }, { assumeFastAnswer: took <= 3 });
  const pos = POS[before.enemies.length] || before.enemies.map((_, i) => "E" + (i + 1));
  startBattle(st, { enemies: before.enemies.map((e, i) => { const [x, y] = (e.attr || "火").split("/"); return { pos: pos[i], hp: 1e9, attr: x, ...(y ? { attr2: y } : {}) }; }) }, 1);
  applyStart(st, { chain: before.chain || 0, allies: Object.fromEntries(Object.entries(before.allies).map(([k, a], i) => [k, { hp: a.hp, charge: a.charge || 0, inL: team[i].inL }])) });
  st.events = [];
  const color = (before.buttons[n - 1].attr || "火").split("/");
  runTurn(st, { ss: [], answer: { color: color[0], colors: color.length, panel: color.join("/") } });
  return { hits: st.events.filter((e) => e.kind === "damage" && e.src?.side === "ally" && e.tgt?.side === "enemy").map((e) => ({ by: e.src.pos, attr: e.attr, amount: e.raw ?? e.amount })), notes };
}
// 每位精靈、每個屬性：下數與每一下平均
export function perHit(hits) {
  const g = {};
  for (const h of hits) { const k = `精靈${h.by} ${h.attr || ""}`; (g[k] ||= []).push(h.amount); }
  return Object.fromEntries(Object.entries(g).map(([k, v]) => [k, { n: v.length, avg: v.reduce((x, y) => x + y, 0) / v.length }]));
}

if (process.argv[1]?.endsWith("stage-check.js")) {
  const d = path.join(SIM_ROOT, "..", "tools", "autoplay", "data", "stages", process.argv[2] || ""), read = (f) => (fs.existsSync(path.join(d, f)) ? fs.readFileSync(path.join(d, f), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  const S = read("states.jsonl"), A = read("actions.jsonl"), R = read("results.jsonl"); let compared = 0;
  if (!process.argv[2] || !S.length) { console.error("用法：node sim/tools/stage-check.js <RUN>"); process.exit(1); }
  const db = { all: load("allcards"), as: load("as"), as2: load("as2"), ss: load("ss") }, told = new Set();
  for (const a of A) {
    const before = S[a.after - 1], D = S[a.after]?.damage || (a === A.at(-1) ? R.at(-1)?.damage : null), n = Number(a.action.match(/^answer (\d)/)?.[1]);
    if (!n || !a.answer?.correct || !before?.allies || !D) continue;
    compared++; const p = predict(before, n, a.answer.took, db), sim = perHit(p.hits);
    const real = perHit(D.hits.filter((h) => h.group?.startsWith("我→敵") && h.type.startsWith("AS") && h.value).map((h) => ({ by: h.by, attr: h.attr, amount: h.value })));
    for (const x of p.notes) if (!told.has(x)) { told.add(x); console.log("!", x); }
    console.log(`[${before.n}] ${a.action}（${before.buttons[n - 1].attr}、連鎖 ${before.chain}、${a.answer.took} 秒）每一下平均`);
    const say = (x) => (x ? `${Math.round(x.avg).toLocaleString()}（${x.n} 下）` : "—");
    for (const k of [...new Set([...Object.keys(real), ...Object.keys(sim)])].sort()) console.log(`  ${k}  實際 ${say(real[k])}  模擬 ${say(sim[k])}${real[k] && sim[k] ? `  ×${(real[k].avg / sim[k].avg).toFixed(2)}` : ""}`);
  }
  if (!compared) console.log("沒有可對照的回合：要用 stage act <RUN> answer N 記錄（不加 --quick，auto 也不行），而且要答對。");
}
