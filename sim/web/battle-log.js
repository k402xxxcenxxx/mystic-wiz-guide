// 結構化戰鬥履歷（debug 用）：把引擎的 st.events 畫成巢狀 <details>
// 戰 → 回合 → 階段 → 施放（誰放了什麼）→ 每一筆（來源▶目標、屬性、數值、成因）→ 倍率拆解／被擋原因
// 每層 summary 都有合計；每回合另有「遊戲式合計」四分區（敵→我傷害、我→敵傷害、我→我回復、其他→我回復），方便對遊戲截圖
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const N = (n) => Math.round(n).toLocaleString("en-US");
const ICON = { 火: "🔥", 水: "💧", 雷: "⚡", 光: "☀", 闇: "🌑", 無: "◇" };
const KIND = { damage: "傷害", heal: "回復", cost: "消耗HP", chain: "連鎖", charge: "充能", death: "倒下", revive: "復活", block: "未發動／被擋", cast: "施放", buff: "強化", debuff: "弱化", expire: "狀態結束" };
const SIDE = { ally: "我", enemy: "敵", field: "場", other: "其他" };
const ref = (r) => (r ? (r.side === "ally" ? `${r.pos}P ${esc(r.name)}` : r.side === "enemy" ? `敵${esc(r.pos)}` : esc(r.name)) : "—");
const side = (r) => r?.side || "other";

// 一筆事件的合計貢獻：{ dmgOut：我→敵傷害, dmgIn：敵→我傷害, selfLoss：其他→我方損失, healSelf：我→我回復, healOther：其他→我回復 }
function tally(evs) {
  const t = { dmgOut: 0, dmgIn: 0, selfLoss: 0, healSelf: 0, healOther: 0 };
  for (const e of evs) {
    const a = e.amount || 0;
    if (e.kind === "damage") { if (side(e.tgt) === "enemy") t.dmgOut += a; else if (side(e.src) === "enemy") t.dmgIn += a; else t.selfLoss += a; }
    else if (e.kind === "cost") t.selfLoss += a;
    else if (e.kind === "heal" && side(e.tgt) === "ally") { if (side(e.src) === "ally") t.healSelf += a; else t.healOther += a; }
  }
  return t;
}
const chips = (evs) => {
  const t = tally(evs), o = [];
  if (t.dmgOut) o.push(`<b class="bo">我→敵 ${N(t.dmgOut)}</b>`);
  if (t.dmgIn) o.push(`<b class="bi">敵→我 ${N(t.dmgIn)}</b>`);
  if (t.selfLoss) o.push(`<b class="bi">損失 ${N(t.selfLoss)}</b>`);
  if (t.healSelf + t.healOther) o.push(`<b class="bh">回復 ${N(t.healSelf + t.healOther)}</b>`);
  return o.length ? `<span class="bt">${o.join(" ")}</span>` : "";
};

function row(e, kids) {
  const attr = e.attr ? `<span class="a${esc(e.attr)}">${ICON[e.attr] || esc(e.attr)}</span>` : "";
  const blocked = e.blocked?.length ? e.blocked.map((b) => `${esc(b.by)}${b.amount ? ` −${N(b.amount)}` : ""}${b.note ? `（${esc(b.note)}）` : ""}`) : [];
  const mods = e.mods ? Object.entries(e.mods).map(([k, v]) => `${esc(k)} ${Array.isArray(v) ? v.join("、") : typeof v === "number" ? (Number.isInteger(v) ? N(v) : +v.toFixed(4)) : esc(v)}`) : [];
  const num = e.kind === "damage" || e.kind === "heal" || e.kind === "cost" || e.kind === "chain" || e.kind === "charge" ? `${e.kind === "chain" || e.kind === "charge" ? (e.amount > 0 ? "+" : "") + N(e.amount) : N(e.amount)}` : "";
  const plain = ["buff", "debuff", "expire", "block"].includes(e.kind);
  const head = `<span class="bk">${KIND[e.kind] || e.kind}</span> ${e.src && e.kind !== "death" && !plain ? ref(e.src) + " ▶ " : ""}${e.tgt ? ref(e.tgt) : ""} ${plain ? esc(e.note || "") + (e.fx && e.fx.value != null ? ` ${esc(e.fx.value)}` : "") + (e.fx?.turns ? ` ${esc(e.fx.turns)}回合` : "") : ""} ${attr} <span class="bn ${e.kind}">${num}</span>${e.raw != null && Math.round(e.raw) !== Math.round(e.amount) ? ` <span class="muted">（減免前 ${N(e.raw)}）</span>` : ""}${blocked.length ? ` <span class="bb">⛨${blocked.length}</span>` : ""}`;
  const fx = e.fx && Object.keys(e.fx).length ? `<div class="muted">內容：${Object.entries(e.fx).map(([k, v]) => `${esc(k)} ${esc(v)}`).join("｜")}</div>` : "";
  const meta = `<div class="muted">成因：${esc(e.cause || "—")}${e.causeType ? `（${esc(e.causeType)}）` : ""}${e.note ? `｜${esc(e.note)}` : ""}</div>`;
  const body = `${meta}${fx}${mods.length ? `<div class="muted">倍率：${mods.join("｜")}</div>` : ""}${blocked.length ? `<div class="bb">被擋：${blocked.join("；")}</div>` : ""}${kids || ""}`;
  return `<details class="bl r"><summary>${head}</summary>${body}</details>`;
}

// 施放節點：底下掛它造成的所有事件
function castNode(c, kidsOf) {
  const all = []; const walk = (id) => { for (const k of kidsOf.get(id) || []) { all.push(k); walk(k.id); } }; walk(c.id);
  const kind = c.causeType ? `${esc(c.causeType)}` : "";
  const hits = all.filter((k) => k.kind === "damage" && side(k.tgt) === "enemy"), zero = hits.filter((k) => !k.amount).length;
  const hitTxt = hits.length ? `<span class="muted">${hits.length} 擊${zero ? `，${zero} 擊 0（${[...new Set(hits.filter((k) => !k.amount).flatMap((k) => (k.blocked || []).map((b) => b.by)))].join("、") || "無傷"}）` : ""}</span>` : "";
  const fxN = all.filter((k) => k.kind === "buff" || k.kind === "debuff").length, fxTxt = fxN ? `<span class="muted">${fxN} 項效果：${esc(all.filter((k) => k.kind === "buff" || k.kind === "debuff").map((k) => k.note).slice(0, 4).join("、"))}</span>` : "";
  const nothing = all.length === 0 ? `<span class="bb">沒有任何效果</span>` : "";
  const fx = c.fx?.length ? `<div class="muted">效果：${esc(c.fx.join("、"))}</div>` : "";
  const mods = c.mods ? `<div class="muted">${Object.entries(c.mods).map(([k, v]) => `${esc(k)} ${typeof v === "number" && !Number.isInteger(v) ? +v.toFixed(3) : esc(v)}`).join("｜")}</div>` : "";
  const kids = (kidsOf.get(c.id) || []).map((k) => (k.kind === "cast" ? castNode(k, kidsOf) : row(k))).join("") || `<div class="muted">（沒有數值事件）</div>`;
  return `<details class="bl c"><summary><span class="bk">${kind}</span> <b>${ref(c.src)}</b> ${esc(c.cause || "")} ${chips(all)} ${hitTxt}${fxTxt}${nothing}</summary>${c.note ? `<div class="muted">${esc(c.note)}</div>` : ""}${fx}${mods}${kids}</details>`;
}

// 遊戲同款四分區（再加「其他→我方 損失」）
function gameZones(evs) {
  const rows = evs.filter((e) => e.amount && ["damage", "heal", "cost"].includes(e.kind));
  const Z = [
    ["敵人 → 我方：合計傷害", (e) => e.kind === "damage" && side(e.tgt) === "ally" && side(e.src) === "enemy"],
    ["我方 → 敵人：合計傷害", (e) => e.kind === "damage" && side(e.tgt) === "enemy"],
    ["我方 → 我方：合計回復量", (e) => e.kind === "heal" && side(e.tgt) === "ally" && side(e.src) === "ally"],
    ["其他 → 我方：合計回復量", (e) => e.kind === "heal" && side(e.tgt) === "ally" && side(e.src) !== "ally"],
    ["其他 → 我方：損失（自傷、毒、消耗）", (e) => (e.kind === "cost" || (e.kind === "damage" && side(e.tgt) === "ally" && side(e.src) !== "enemy"))],
  ];
  return Z.map(([title, f]) => {
    const l = rows.filter(f), tot = l.reduce((a, e) => a + e.amount, 0);
    return `<details class="bl z"><summary>${title}：<b>${N(tot)}</b> <span class="muted">${l.length} 筆</span></summary>${l.map((e) => row(e)).join("") || `<div class="muted">（無）</div>`}</details>`;
  }).join("");
}

function turnNode(turn, evs, open) {
  const kidsOf = new Map(), top = [];
  const ids = new Set(evs.map((e) => e.id));
  for (const e of evs) { if (e.parent != null && ids.has(e.parent)) (kidsOf.get(e.parent) || kidsOf.set(e.parent, []).get(e.parent)).push(e); else top.push(e); }
  const phases = []; for (const e of top) { let p = phases.find((x) => x.name === e.phase); if (!p) phases.push((p = { name: e.phase, list: [] })); p.list.push(e); }
  const inPhase = (p) => evs.filter((e) => e.phase === p.name);
  const body = phases.map((p) => `<details class="bl p"><summary><b>${esc(p.name || "—")}</b> ${chips(inPhase(p))}</summary>${p.list.map((e) => (e.kind === "cast" ? castNode(e, kidsOf) : row(e))).join("")}</details>`).join("");
  return `<details class="bl t" ${open ? "open" : ""}><summary><b>${turn === 0 ? "先制（開場）" : `第 ${turn} 回合`}</b> ${chips(evs)}</summary>${body}<details class="bl g"><summary>遊戲式合計（四分區，對照遊戲截圖）</summary>${gameZones(evs)}</details></details>`;
}

// events：st.events；opts.battle／opts.turns：只看某一戰／某幾回合（turn 0＝先制）；opts.open：預設展開
export function battleLogHtml(events, opts = {}) {
  const list = (events || []).filter((e) => (opts.battle == null || e.battle === opts.battle) && (!opts.turns || opts.turns.includes(e.turn)));
  if (!list.length) return `<div class="muted">沒有事件。</div>`;
  const battles = [...new Set(list.map((e) => e.battle))];
  return BL_STYLE + battles.map((b) => {
    const be = list.filter((e) => e.battle === b), turns = [...new Set(be.map((e) => e.turn))].sort((x, y) => x - y);
    const inner = turns.map((t) => turnNode(t, be.filter((e) => e.turn === t), opts.open)).join("");
    return opts.battle != null ? inner : `<details class="bl b" open><summary><b>第 ${b} 戰</b> ${chips(be)}</summary>${inner}</details>`;
  }).join("");
}

const BL_STYLE = `<style>
.bl { margin:2px 0 2px 0; border-left:2px solid var(--line); padding-left:6px; font-size:12px; line-height:1.45; min-width:0; }
.bl > summary { cursor:pointer; overflow-wrap:anywhere; }
.bl.b, .bl.t { border-left-color:var(--accent); } .bl.p { border-left-color:var(--muted); } .bl.c { border-left-color:var(--ok); } .bl.z { border-left-color:var(--bad); }
.bl .muted { font-size:11px; overflow-wrap:anywhere; }
.bl .bk { display:inline-block; background:var(--bg); border:1px solid var(--line); border-radius:4px; padding:0 4px; font-size:11px; }
.bl .bt b { font-weight:600; margin-right:4px; } .bl .bo { color:var(--ok); } .bl .bi { color:var(--bad); } .bl .bh { color:var(--accent); }
.bl .bn { font-weight:700; } .bl .bn.damage { color:var(--bad); } .bl .bn.heal { color:var(--ok); }
.bl .bb { color:var(--bad); font-size:11px; overflow-wrap:anywhere; }
.bl.r { border-left-color:transparent; }
</style>`;
