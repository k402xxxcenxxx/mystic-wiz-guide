#!/usr/bin/env node
// node 版維基讀卡：模板:Card/Data/<編號>（屬性、HP／攻、技能名、潛能名）＋本地技能快照（sim/data/wiki/）→ 跟 cards.json 同格式的卡片。
// 用法：node sim/tools/wiki-card.js <編號>...         （存到 sim/data/wiki/cards/<編號>.json，並印出建模摘要）
//       node sim/tools/wiki-card.js --search=死中活擊斬  （維基全文搜尋，列出卡片編號）
// 需要先跑 node sim/tools/wiki-snapshot.js。User-Agent 照實寫，請求間隔 1 秒。
import fs from "node:fs";
import path from "node:path";
import { SIM_ROOT } from "../load-node.js";
import { parseSS, parseAS } from "../skillfx.js";
import { parsePotential, parseLCondition, setAssetMagic } from "../potfx.js";

const API = "https://nekowiz.fandom.com/zh/api.php";
const UA = "mystic-wiz-guide/0.1 (personal strategy notes; https://nekowiz.fandom.com/zh)";
const DIR = path.join(SIM_ROOT, "data", "wiki");
const CARD_DIR = path.join(DIR, "cards");
setAssetMagic(JSON.parse(fs.readFileSync(path.join(SIM_ROOT, "data", "asset-magic.json"), "utf8"))); // 資產魔法：依卡片 id 查表
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let snap;
const S = () => (snap ||= Object.fromEntries(["ss", "ss2", "as", "as2", "exas", "senzai"].map((k) => [k, JSON.parse(fs.readFileSync(path.join(DIR, k + ".json"), "utf8"))])));

async function api(params) {
  const r = await fetch(`${API}?${new URLSearchParams({ ...params, format: "json" })}`, { headers: { "User-Agent": UA } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
async function templateSource(titles) {
  const j = await api({ action: "query", titles: titles.join("|"), prop: "revisions", rvprop: "content", rvslots: "main" });
  const out = {};
  for (const p of Object.values(j.query.pages)) out[p.title] = p.revisions?.[0]?.slots?.main?.["*"] || "";
  return out;
}
const field = (src, k) => (src.match(new RegExp(`^\\|${k}=(.*)$`, "m")) || [])[1]?.trim() || "";

// Card/Data 的原始欄位 → 卡片（技能自動建模）
export function cardFromData(id, src) {
  const s = S();
  const pot = (name, isL) => {
    if (!name) return null;
    const d = s.senzai[name];
    return { ...parsePotential(d?.info ? `${name}：${d.info}` : name, { isL, cardId: id }), name };
  };
  const skill = (table, name, kind) => {
    const d = table[name];
    if (!name || !d || d.type === "無") return null;
    const r = (kind === "ss" ? parseSS : parseAS)(d.info, { type: d.type });
    return { name, type: d.type, text: d.info, ...(d.turn ? { cd: Number(d.turn) } : {}), fx: r.fx, parse: { status: r.status, rest: r.rest, note: r.note, ...(r.supplement && { supplement: true }) } };
  };
  const ex = s.exas[String(id)];
  const card = {
    id: /^\d+$/.test(id) ? Number(id) : id, source: "wiki", name: field(src, "name"), race: field(src, "breed"),
    attr: [field(src, "prop"), field(src, "prop2")].filter(Boolean), cost: Number(field(src, "cost")) || 0,
    base: { hp: Number(field(src, "max_hp")), atk: Number(field(src, "max_atk")) },
    wiki: "https://nekowiz.fandom.com/zh/wiki/卡片資料/" + id,
    as1: skill(s.as, field(src, "as"), "as"), ss1: skill(s.ss, field(src, "ss"), "ss"),
    potentials: Array.from({ length: 10 }, (_, i) => pot(field(src, `senzai_${i + 1}`), false)).filter(Boolean),
  };
  card.short = card.name.split(/\s+/).pop();
  const rank = field(src, "rank");
  if (/^L/.test(rank)) {
    card.as2 = skill(s.as2, field(src, "as2"), "as");
    card.ss2 = skill(s.ss2, field(src, "ss2"), "ss");
    card.lPotentials = Array.from({ length: 4 }, (_, i) => pot(field(src, `senzaiL_${i + 1}`), true)).filter(Boolean);
    card.lCondition = ex?.condition ? parseLCondition(ex.condition) : null;
    card.lConditionText = ex?.condition || "";
    if (ex?.info) card.as2 && (card.as2.exText = ex.info);
  }
  // 天穹這類「每用一次所需答對數 +1」
  for (const k of ["ss1", "ss2"]) if (card[k] && /所需答對數增加1/.test(card[k].text)) Object.assign(card[k], { cdGrows: true, cdMax: Number((card[k].text.match(/所需答對數上限：(\d+)/) || [0, 5])[1]) });
  for (const k of ["as1", "as2", "ss1", "ss2"]) if (!card[k]) delete card[k];
  return card;
}

export async function fetchCards(ids, { refresh = false } = {}) {
  fs.mkdirSync(CARD_DIR, { recursive: true });
  const out = {};
  const need = ids.filter((id) => refresh || !fs.existsSync(path.join(CARD_DIR, `${id}.json`)));
  for (let i = 0; i < need.length; i += 40) {
    const batch = need.slice(i, i + 40);
    const src = await templateSource(batch.map((id) => `模板:Card/Data/${id}`));
    for (const id of batch) {
      const s = src[`模板:Card/Data/${id}`];
      if (!s) { console.error(`維基沒有 Card/Data/${id}`); continue; }
      const card = cardFromData(id, s);
      if (card.lPotentials?.some((p) => p.fx?.some((f) => f.type === "transform"))) { // 變身／化龍：變身後的卡是 Card/Data/<id>-2
        const f2 = (await templateSource([`模板:Card/Data/${id}-2`]))[`模板:Card/Data/${id}-2`];
        if (f2) card.form2 = cardFromData(`${id}-2`, f2); else console.error(`維基沒有 Card/Data/${id}-2（變身後的卡）`);
      }
      fs.writeFileSync(path.join(CARD_DIR, `${id}.json`), JSON.stringify(card, null, 1));
    }
    await sleep(1000);
  }
  for (const id of ids) {
    const f = path.join(CARD_DIR, `${id}.json`);
    if (fs.existsSync(f)) out[id] = JSON.parse(fs.readFileSync(f, "utf8"));
  }
  return out;
}

export async function searchCards(q) {
  const j = await api({ action: "query", list: "search", srsearch: q, srlimit: 30 });
  return j.query.search.map((x) => x.title.match(/^卡片資料\/(\d+)-(.+)$/)).filter(Boolean).map((m) => ({ id: Number(m[1]), name: m[2] }));
}

if (process.argv[1]?.endsWith("wiki-card.js")) {
  const args = process.argv.slice(2);
  const q = args.find((a) => a.startsWith("--search="));
  if (q) for (const r of await searchCards(q.split("=")[1])) console.log(r.id, r.name);
  const ids = args.filter((a) => /^\d+$/.test(a));
  const cards = await fetchCards(ids, { refresh: args.includes("--refresh") });
  for (const c of Object.values(cards)) {
    console.log(`\n${c.id} ${c.name}（${c.attr.join("/")}・${c.race}）HP ${c.base.hp} 攻 ${c.base.atk}　L條件：${c.lConditionText || "—"}`);
    for (const k of ["as1", "as2", "ss1", "ss2"]) if (c[k]) console.log(`  ${k} ${c[k].name}［${c[k].type}${c[k].cd ? " CD" + c[k].cd : ""}］${c[k].parse.status}${c[k].parse.rest ? "｜沒算到：" + c[k].parse.rest.slice(0, 80) : ""}`);
    console.log(`  潛能：${c.potentials.map((p) => (p.applied === true ? "" : "△") + p.label).join("；")}`);
    if (c.lPotentials) console.log(`  L潛能：${c.lPotentials.map((p) => p.label).join("；")}`);
  }
}
