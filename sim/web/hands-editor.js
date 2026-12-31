// 手順編輯器（沙盤推演）：選一戰、一回合，點我方放 SS、選答題、點敵人集火，每改一下就整場重跑，馬上看到結果。
// 手順文字仍是正本：每次改動都寫回文字框（replaceSectionTurns 只改那一段，隊伍組成與其他段落保留）。
import { simulate } from "../engine.js";
import { parseStrategy, selectSections, formatTurn, replaceSectionTurns, formatActual } from "../notation.js";
import { fmtTurn } from "../stagewiki.js";
import { battleLogHtml } from "./battle-log.js";

const W = (n) => (n >= 1e4 ? (n / 1e4).toLocaleString("zh-TW", { maximumFractionDigits: n >= 1e6 ? 0 : 1 }) + "萬" : String(Math.round(n)));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const ICON = { 火: "🔥", 水: "💧", 雷: "⚡", 光: "☀", 闇: "🌑", "?": "？" };
const ANSWERS = [["", "自動"], ["火", "火"], ["水", "水"], ["雷", "雷"], ["光", "光"], ["闇", "闇"], ["2色", "天然2色"], ["3色", "天然3色"], ["ALL", "ALL"], ["轉換", "轉換格"], ["錯", "答錯"]];
const CATS = [["", "類別?"], ["動", "動漫遊戲"], ["生", "生活常識"], ["文", "文科"], ["理", "理科"], ["算", "計算"], ["演", "演藝"], ["國", "國語"], ["運", "運動"], ["時", "時事"], ["英", "英語"], ["特", "特殊(活動)"]]; // 答題類別（選填；手順 (文)；沒標的題不算類別次數）
const TIMES = [[null, "<4秒"], [3, "3秒內"], [2, "2秒內"], [1, "1秒內"], [99, "慢答"]];
const isSS = (s) => !s.swap && !s.asset && !s.transform && !s.cleanse; // 放 SS 以外的動作：換人、資產魔法、變身、解除恐怖
const bar = (hp, max) => `<div class="bar"><i style="width:${max ? Math.max(0, Math.min(100, (hp / max) * 100)) : 0}%"></i></div>`;

// 一份手順文字跑整個任務（編輯器與方案比較共用）
export function simulateText(ctx, text) {
  const secs = selectSections(parseStrategy(text).sections, ctx.run.quest, ctx.quest.battles.length);
  const hands = secs.map((s) => (s ? s.turns : []));
  const s = ctx.start;
  return { secs, hands, res: simulate(ctx.run, ctx.db, ctx.quest, hands, { rules: ctx.run.rules, ...(s ? { onlyBattle: s.battle, start: { [s.battle]: s.state } } : {}) }) };
}

// getCtx() → { run, db, quest, start }；textarea：手順原文
export function createHandsEditor({ root, textarea, getCtx }) {
  let bi = 0, ti = 0, res = null, ctx = null;

  function load() {
    ctx = getCtx();
    if (!ctx) return null;
    const secs = selectSections(parseStrategy(textarea.value).sections, ctx.run.quest, ctx.quest.battles.length);
    return { secs, hands: secs.map((s) => (s ? s.turns : [])) };
  }
  function rerun() { res = simulateText(ctx, textarea.value).res; }
  // 改寫第 bi 戰的回合 → 文字框
  function writeTurns(h, turns) {
    const n = ctx.quest.battles.length, tag = (ctx.run.quest.match(/\d+-\d+/) || [""])[0];
    const title = bi === n - 1 ? (tag ? `${tag} Boss` : "Boss") : `R${bi + 1}`;
    textarea.value = replaceSectionTurns(textarea.value, h.secs[bi], turns, title);
    textarea.dispatchEvent(new Event("input"));
  }
  const turnsOf = (h) => h.hands[bi].map((t) => structuredClone(t));
  function edit(fn) {
    const h = load(); if (!h) return;
    const turns = turnsOf(h);
    while (turns.length <= ti) turns.push({ ss: [], answer: { implicit: true }, notes: [] });
    fn(turns[ti], turns);
    writeTurns(h, turns);
    render();
  }

  function render() {
    const h = load();
    if (!h) { root.innerHTML = `<div class="muted">先選關卡與任務。</div>`; return; }
    try { rerun(); } catch (e) { root.innerHTML = `<div class="warn">${esc(e.message)}</div>`; return; }
    const nB = ctx.quest.battles.length;
    bi = Math.min(bi, nB - 1);
    if (ctx.start && !res.battles.some((x) => x.index === bi + 1)) bi = ctx.start.battle - 1; // 從中途開始：直接跳到那一戰
    const b = res.battles.find((x) => x.index === bi + 1);
    const turns = h.hands[bi];
    ti = Math.min(ti, turns.length);
    let html = `<div class="chips">${ctx.quest.battles.map((x, i) => { const r = res.battles.find((y) => y.index === i + 1); return `<button data-b="${i}" class="${i === bi ? "on" : ""}">${i === nB - 1 ? "Boss" : "R" + (i + 1)}${r?.cleared ? " ✓" : ""}</button>`; }).join("")}</div>`;
    if (!b) { root.innerHTML = html + `<div class="muted">「從實戰中途開始」只模擬第 ${ctx.start?.battle} 戰。</div>`; return; }
    const warnT = (k) => res.warnings.filter((w) => w.startsWith(`第${bi + 1}戰 T${k} `) || w.startsWith(`第${bi + 1}戰 T${k}：`));
    html += `<div class="chips">${turns.map((t, k) => `<button data-t="${k}" class="${k === ti ? "on" : ""}${warnT(k + 1).length ? " w" : ""}${k >= b.turns.length ? " x" : ""}">T${k + 1}</button>`).join("")}<button data-t="${turns.length}" class="${ti === turns.length ? "on" : ""}">＋</button></div>`;
    const before = ti === 0 ? b.start : b.turns[ti - 1];
    if (!before) { root.innerHTML = html + `<div class="muted">前面的回合已經結束這一戰。</div>`; return; }
    const t = turns[ti] || { ss: [], answer: { implicit: true }, notes: [] };
    const a = t.answer || {};
    // 開場先制（第 1 回合前已經發生）
    if (ti === 0) { const pre = turnLog(bi + 1, 0).split("\n").filter((l) => l && !l.startsWith("==")); if (pre.length) html += `<div class="side">開場先制</div><div class="result pre">${pre.map((l) => esc(l.trim())).join("<br>")}</div>`; }
    // 敵人
    html += `<div class="side">敵人<span class="muted" title="點一下＝集火">（集火）</span></div><div class="cards foes">${before.enemies.map((e) => `<button class="card ${e.dead ? "dead" : ""} ${a.target === e.pos ? "on" : ""}" data-foe="${esc(e.pos)}" ${e.dead ? "disabled" : ""}>
      <div class="top"><span class="a${e.attr}">${ICON[e.attr] || ""}</span> ${esc(e.pos)}${e.angry ? ' <b class="anger">怒</b>' : ""}${e.ironwall ? " 🛡" : ""}${e.barrier ? " 🔰" : ""}</div>
      ${bar(e.hp, e.max)}<div class="num">${e.dead ? "✗" : W(e.hp)}</div>
      ${!e.dead && e.next?.length ? `<div class="next">下回合：${esc(fmtTurn(e.next))}</div>` : ""}</button>`).join("")}</div>`;
    // 我方
    html += `<div class="side">我方<span class="muted" title="點一下＝放 SS，再點換 SS2／取消">（放 SS）</span></div><div class="cards allies">${before.allies.map((u, k) => {
      const sss = t.ss.filter(isSS), ord = sss.findIndex((s) => s.pos === k + 1), s = sss[ord];
      const r1 = u.charge >= u.need1, r2 = u.need2 != null && u.charge >= u.need2;
      return `<button class="card ${u.dead ? "dead" : ""} ${ord >= 0 ? "on" : ""} ${r1 || r2 ? "ready" : ""}" data-ally="${k + 1}" ${u.dead ? "disabled" : ""}>
        ${ord >= 0 ? `<span class="ord">${"①②③④⑤"[ord]}${s.which === 2 ? "²" : ""}</span>` : ""}
        <div class="top">${u.attrs.map((x) => ICON[x]).join("")} ${esc(u.name)}</div>
        ${bar(u.hp, u.max)}<div class="num">${u.dead ? "倒" : W(u.hp)}</div>
        ${u.exas ? `<div class="muted"><b>EX-AS</b>${u.inL ? ` L${u.exLeft != null ? ` 剩 ${u.exLeft} 回合` : "（條件維持中）"}` : ""}</div><div class="muted" title="進 L 條件進度">${esc(u.exProg)}</div></button>`
        : `<div class="muted">充 ${u.charge}${u.inL ? " L" : ""}${u.sealed ? " 封" : ""}</div><div class="muted">SS ${u.need1}${u.need2 != null ? `/${u.need2}` : ""}</div></button>`}`;
    }).join("")}</div>`;
    // 單體隊友技能：選目標隊友（手順 1PSS→3；沒選＝符合條件中自己優先，否則最左）
    for (const s of t.ss.filter(isSS)) if (before.allies[s.pos - 1]?.pick?.[s.which === 2 ? 1 : 0]) html += `<div class="chips"><span class="muted">${s.pos}P SS 對象</span>${[0, ...before.allies.map((_, k) => k + 1)].map((k) => `<button data-to="${s.pos}:${k}" class="${(s.to || 0) === k ? "on" : ""}">${k ? k + "P" : "自動"}</button>`).join("")}</div>`;
    // 隨機效果的 SS：選抽到哪個（手順 1PSS(連鎖)；沒選＝第一個效果、範圍取下限並警告）；有中獎組的再多一顆「中獎」
    for (const s of t.ss.filter(isSS)) { const rd = before.allies[s.pos - 1]?.rand?.[s.which === 2 ? 1 : 0]; if (rd) html += `<div class="chips"><span class="muted">${s.pos}P SS 隨機效果</span><button data-rnd="${s.pos}:" class="${s.rnd ? "" : "on"}">未指定</button>${rd.names.map((nm) => `<button data-rnd="${s.pos}:${nm}:${rd.alt || ""}" class="${s.rnd?.name === nm ? "on" : ""}">${nm}</button>`).join("")}${rd.alt ? `<button data-rnd="${s.pos}:!:${rd.alt}" class="${s.rnd?.jack || s.rnd?.miss ? "on" : ""}">${rd.alt}</button>` : ""}${rd.big ? `<button data-rnd="${s.pos}:!:大中獎" class="${s.rnd?.big ? "on" : ""}">大中獎</button>` : ""}</div>`; }
    // 持續中的隨機效果（上回合以前施放的 N 回合效果）：每回合各抽一次，手順 抽(連鎖)；沒選＝第一個效果下限並警告
    if (before.rndNow) html += `<div class="chips"><span class="muted">本回合隨機效果</span><button data-trnd="" class="${t.rnd ? "" : "on"}">未指定</button>${before.rndNow.names.map((nm) => `<button data-trnd="${nm}" class="${t.rnd?.name === nm ? "on" : ""}">${nm}</button>`).join("")}${before.rndNow.alt ? `<button data-trnd="!:${before.rndNow.alt}" class="${t.rnd?.jack || t.rnd?.miss ? "on" : ""}">${before.rndNow.alt}</button>` : ""}${before.rndNow.big ? `<button data-trnd="!:大中獎" class="${t.rnd?.big ? "on" : ""}">大中獎</button>` : ""}</div>`;
    const swaps = before.allies.map((u, k) => (u.swapTo || t.ss.some((s) => s.swap && s.pos === k + 1) ? k + 1 : 0)).filter(Boolean);
    if (swaps.length) html += `<div class="chips">${swaps.map((k) => `<button data-swap="${k}" class="${t.ss.some((s) => s.swap && s.pos === k) ? "on" : ""}">${k}P 吃蛋糕 → ${esc(before.allies[k - 1].swapTo || "換人")}</button>`).join("")}</div>`;
    const acts = before.allies.flatMap((u, k) => {
      const pos = k + 1, out = [];
      if (u.asset) { const on = t.ss.some((s) => s.asset && s.pos === pos); out.push(u.asset.ready || on ? `<button data-asset="${pos}"${u.asset.name === "單挑" ? ' data-what="單挑"' : ""} class="${on ? "on" : ""}" title="${esc(u.asset.name)}">${pos}P ${u.asset.name === "單挑" ? "單挑" : "資產魔法"} 可用</button>` : `<span class="muted">${esc(u.name)} ${u.asset.name === "單挑" ? "單挑" : "資產魔法"} ${u.asset.progress}/${u.asset.need}</span>`); }
      if (u.manual) { const on = t.ss.some((s) => s.cleanse && s.pos === pos); out.push(u.manual.ready || on ? `<button data-cleanse="${pos}" class="${on ? "on" : ""}">${pos}P ${esc(u.manual.name)} 可用</button>` : `<span class="muted">${esc(u.name)} ${esc(u.manual.name)}${u.manual.used ? "（已用過）" : "（傳奇型態才亮）"}</span>`); }
      if (u.tf) { const on = t.ss.some((s) => s.transform && s.pos === pos); out.push(u.tf.can || on ? `<button data-tf="${pos}" class="${on ? "on" : ""}">${pos}P NP ${u.transformed ? "解除變身" : "變身"}</button>` : `<span class="muted" title="${esc(u.tf.reason)}">${esc(u.name)}${u.transformed ? "（變身中）" : ""} 不能${u.tf.undo ? "解除" : ""}變身：${esc(u.tf.reason)}</span>`); }
      return out;
    });
    if (acts.length) html += `<div class="chips">${acts.join("")}</div>`;
    html += `<div class="muted">連鎖 ${before.chain}${before.panel ? `｜盤面 ${before.panel.colors === "ALL" ? "ALL" : before.panel.colors.join("")}（保留 ${before.panel.turns}、剩 ${before.panel.cells} 格）` : ""}</div>`;
    // 答題
    const cur = a.wrong ? "錯" : a.converted ? "轉換" : a.color === "ALL" ? "ALL" : a.color || (a.colors > 1 ? a.colors + "色" : "");
    html += `<div class="side">答題</div><div class="chips">${ANSWERS.map(([k, l]) => `<button data-ans="${k}" class="${k === cur ? "on" : ""}">${l}</button>`).join("")}</div>`;
    html += `<div class="chips">${TIMES.map(([k, l]) => `<button data-time="${k}" class="${(a.time ?? null) === k ? "on" : ""}">${l}</button>`).join("")}<label class="muted">自傷 <input data-self type="number" min="0" max="99" value="${a.selfDmgPct || ""}" style="width:4em">%</label></div>`;
    html += `<details ${a.cat ? "open" : ""}><summary class="muted">題目類別${a.cat ? "（已選）" : ""}</summary><div class="chips">${CATS.map(([k, l]) => `<button data-cat="${k}" class="${(a.cat || "") === k ? "on" : ""}">${l}</button>`).join("")}</div></details>`;
    html += `<details><summary class="muted">手順文字</summary><div class="muted">${esc(formatTurn(t)) || "（照常答題）"}</div></details>`;
    // 結果
    const after = b.turns[ti];
    if (after) {
      const dE = after.enemies.map((e, k) => `${esc(e.pos)} ${e.dead ? "✗" : W(e.hp)}${before.enemies[k] && !before.enemies[k].dead && before.enemies[k].hp > e.hp ? `<span class="muted">（−${W(before.enemies[k].hp - e.hp)}）</span>` : ""}`).join("　");
      const low = after.allies.filter((u) => !u.dead).sort((x, y) => x.hp / x.max - y.hp / y.max)[0];
      const dead = after.allies.filter((u) => u.dead).map((u) => u.name);
      html += `<div class="side">這回合結果</div><div class="result">敵：${dE}<br>我方最低：${low ? `${esc(low.name)} ${W(low.hp)}/${W(low.max)}` : "—"}${dead.length ? `｜<span class="warn">倒下：${esc(dead.join("、"))}</span>` : ""}${after.enemies.every((e) => e.dead) ? '<br><b class="ok">這一戰結束 → 下一戰</b>' : ""}</div>`;
      const angry = turnLog(bi + 1, ti + 1).split("\n").filter((l) => /怒了|怒後先制/.test(l));
      if (angry.length) html += `<div class="result pre">${angry.map((l) => esc(l.trim())).join("<br>")}</div>`;
      const ws = warnT(ti + 1);
      if (ws.length) html += `<div class="warn">${ws.map((w) => "・" + esc(w.replace(/^第\d+戰 T\d+[：\s]*/, ""))).join("<br>")}</div>`;
      // 實戰紀錄
      const act = t.actual || {};
      const field = (k, sim) => { const v = act[k]; const d = v != null ? v - sim : null; return `<label>${esc(k)} <input data-act="${esc(k)}" inputmode="decimal" value="${v != null ? (v >= 1e4 ? v / 1e4 + "萬" : v) : ""}" placeholder="${W(sim)}">${d != null && Math.abs(d) > Math.max(1, sim * 0.01) ? `<span class="warn">差 ${d > 0 ? "+" : "−"}${W(Math.abs(d))}</span>` : d != null ? '<span class="ok">✓</span>' : ""}</label>`; };
      html += `<details class="actual" ${Object.keys(act).length ? "open" : ""}><summary class="muted">實戰紀錄（填這回合結束時看到的 HP，和模擬比較）</summary><div class="grid">${after.enemies.map((e) => field(e.pos, e.hp)).join("")}${after.allies.map((u) => field(u.name, u.hp)).join("")}</div></details>`;
      html += `<details><summary class="muted">這回合的逐步紀錄</summary><pre>${esc(turnLog(bi + 1, ti + 1))}</pre></details>`;
      html += `<details><summary class="muted">結構化履歷（誰對誰、成因、倍率、被擋）</summary>${battleLogHtml(res.events, { battle: bi + 1, turns: ti === 0 ? [0, 1] : [ti + 1], open: true })}</details>`;
    } else if (ti < turns.length) html += `<div class="muted">這回合沒有跑到（這一戰已經結束）。</div>`;
    html += `<div class="row">${ti < turns.length ? `<button data-op="ins">在前面插入一回合</button><button data-op="del">刪除這回合</button>` : `<span class="muted">點我方放 SS 或選答題，就會新增這一回合。</span>`}</div>`;
    root.innerHTML = html;
  }
  // 第 k 戰第 n 回合的逐步紀錄（引擎的紀錄每行都帶 battle／turn）
  const turnLog = (k, n) => res.log.filter((l) => l.battle === k && l.turn === n).map((l) => l.msg).join("\n");

  root.addEventListener("click", (ev) => {
    const x = ev.target.closest("button");
    if (!x) return;
    const d = x.dataset;
    if (d.b != null) { bi = Number(d.b); ti = 0; return render(); }
    if (d.t != null) { ti = Number(d.t); return render(); }
    if (d.foe != null) return edit((t) => { t.answer = { ...t.answer }; if (t.answer.target === d.foe) delete t.answer.target; else t.answer.target = d.foe; });
    if (d.to != null) return edit((t) => { const [p, k] = d.to.split(":").map(Number), s = t.ss.find((x) => x.pos === p && isSS(x)); if (s) { if (k) s.to = k; else delete s.to; } });
    if (d.rnd != null) return edit((t) => { const [p, nm, alt] = d.rnd.split(":"), s = t.ss.find((x) => x.pos === Number(p) && isSS(x)); if (!s) return; if (!nm) delete s.rnd; else if (nm === "!") { if (s.rnd) { const k = alt === "中獎" ? "jack" : alt === "大中獎" ? "big" : "miss", on = s.rnd[k]; delete s.rnd.jack; delete s.rnd.miss; delete s.rnd.big; if (!on) s.rnd[k] = true; } } else s.rnd = { name: nm, ...(s.rnd?.jack ? { jack: true } : {}), ...(s.rnd?.miss ? { miss: true } : {}), ...(s.rnd?.big ? { big: true } : {}) }; });
    if (d.trnd != null) return edit((t) => { if (!d.trnd) delete t.rnd; else if (d.trnd.startsWith("!:")) { if (t.rnd) { const a = d.trnd.slice(2), k = a === "中獎" ? "jack" : a === "大中獎" ? "big" : "miss", on = t.rnd[k]; delete t.rnd.jack; delete t.rnd.miss; delete t.rnd.big; if (!on) t.rnd[k] = true; } } else t.rnd = { name: d.trnd, ...(t.rnd?.jack ? { jack: true } : {}), ...(t.rnd?.miss ? { miss: true } : {}), ...(t.rnd?.big ? { big: true } : {}) }; });
    if (d.swap != null) return edit((t) => { const k = Number(d.swap), i = t.ss.findIndex((s) => s.swap && s.pos === k); if (i >= 0) t.ss.splice(i, 1); else t.ss.unshift({ pos: k, swap: true }); }); // 換人放在這回合最前面
    if (d.asset != null || d.tf != null || d.cleanse != null) return edit((t) => { const k = Number(d.asset ?? d.tf ?? d.cleanse), key = d.asset != null ? "asset" : d.cleanse != null ? "cleanse" : "transform", i = t.ss.findIndex((s) => s[key] && s.pos === k); if (i >= 0) t.ss.splice(i, 1); else t.ss.unshift({ pos: k, [key]: d.what || true }); });
    if (d.ally != null) {
      const cur = res.battles.find((y) => y.index === bi + 1), u0 = (ti === 0 ? cur.start : cur.turns[ti - 1])?.allies[Number(d.ally) - 1];
      if (u0?.exas) { const m = root.querySelector(".exnote") || root.insertAdjacentElement("afterbegin", Object.assign(document.createElement("div"), { className: "warn exnote" })); m.textContent = `${u0.name} 是 EX-AS 模式，不能放 SS（進 L 條件：${u0.exProg}）。要放 SS 請到隊伍編輯把它切回 SS。`; return; }
    }
    if (d.ally != null) return edit((t) => {
      const pos = Number(d.ally), i = t.ss.findIndex((s) => s.pos === pos && isSS(s));
      const u = (ti === 0 ? res.battles.find((y) => y.index === bi + 1).start : res.battles.find((y) => y.index === bi + 1).turns[ti - 1])?.allies[pos - 1];
      if (i < 0) t.ss.push({ pos });
      else if (!t.ss[i].which && u?.need2 != null) t.ss[i].which = 2; // 有 SS2：第二下改放 SS2
      else t.ss.splice(i, 1);
    });
    if (d.ans != null) return edit((t) => {
      const keep = { ...(t.answer?.target ? { target: t.answer.target } : {}), ...(t.answer?.time != null ? { time: t.answer.time } : {}), ...(t.answer?.selfDmgPct ? { selfDmgPct: t.answer.selfDmgPct } : {}) };
      const k = d.ans;
      t.answer = k === "" ? { implicit: !Object.keys(keep).length, ...keep } : k === "錯" ? { wrong: true, ...keep } : k === "轉換" ? { converted: true, ...keep } : k === "ALL" ? { color: "ALL", colors: 6, ...keep } : /色$/.test(k) ? { colors: Number(k[0]), ...keep } : { color: k, colors: 1, ...keep };
    });
    if (d.cat != null) return edit((t) => { t.answer = { ...t.answer }; if (d.cat) t.answer.cat = d.cat; else delete t.answer.cat; });
    if (d.time != null) return edit((t) => { t.answer = { ...t.answer }; delete t.answer.implicit; if (d.time === "null") delete t.answer.time; else t.answer.time = Number(d.time); });
    if (d.op === "del") return edit((t, turns) => { turns.splice(ti, 1); ti = Math.max(0, ti - 1); });
    if (d.op === "ins") return edit((t, turns) => { turns.splice(ti, 0, { ss: [], answer: { implicit: true }, notes: [] }); });
  });
  root.addEventListener("change", (ev) => {
    const el = ev.target;
    if (el.dataset.self != null) return edit((t) => { t.answer = { ...t.answer }; const v = Number(el.value); if (v > 0) t.answer.selfDmgPct = v; else delete t.answer.selfDmgPct; });
    if (el.dataset.act != null) return edit((t) => {
      const act = { ...(t.actual || {}) }, m = el.value.trim().match(/^(\d+(?:\.\d+)?)\s*(萬)?$/);
      if (m) act[el.dataset.act] = Math.round(Number(m[1]) * (m[2] ? 1e4 : 1)); else delete act[el.dataset.act];
      t.notes = (t.notes || []).filter((n) => !/^※實戰/.test(n));
      if (Object.keys(act).length) t.notes.push(formatActual(act));
      t.actual = act;
    });
  });
  return { render, select(b, t = 0) { bi = b; ti = t; render(); } };
}
