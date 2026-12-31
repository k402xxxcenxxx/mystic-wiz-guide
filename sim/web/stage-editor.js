// 關卡編輯器：從維基匯入初稿、在表單裡改敵人與行動、存在這台瀏覽器（localStorage）或下載 JSON。
import { fmtTurn, parseTurn, ACTION_HELP } from "../stagewiki.js";
import { fetchStage } from "../wiki.js";

const KEY = "wiz-custom-stages";
export function customStages() { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; } }
function saveCustom(all) { localStorage.setItem(KEY, JSON.stringify(all)); }

const CAT11 = [["動", "動漫和遊戲"], ["生", "生活常識"], ["文", "文科"], ["理", "理科"], ["算", "計算"], ["演", "演藝"], ["國", "國語"], ["運", "運動"], ["時", "時事"], ["英", "英語"], ["特", "特殊問題類型（活動）"]];
const POS = ["左", "中", "右", "左上", "右上", "左下", "右下"];
const ATTR = ["?", "火", "水", "雷", "光", "闇"];
const COND = { "": "不會怒", hpBelowPct: "HP 低於 N%", oneDied: "有同伴倒下", deadCount: "倒下 N 隻", chainAtLeast: "連鎖 ≥ N", turnEnd: "第 N 回合結束", turnAtLeast: "回合數 ≥ N", ssUsed: "本戰放 SS N 次", mainAttrAtMost: "主屬性精靈 ≤ N 名（預設火）" };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const lines = (turns) => (turns || []).map(fmtTurn).join("\n");
const one = (acts) => (acts || []).length ? fmtTurn(acts) : "";
const W = (n) => (n >= 1e4 ? (n / 1e4).toLocaleString("zh-TW", { maximumFractionDigits: 1 }) + "萬" : String(n));

// root：放編輯器的元素；onSaved(stage)：存檔後通知 app 更新選單並選這關
export function createStageEditor({ root, onSaved }) {
  let cur = null;

  let qsel = null; // 目前在改的任務
  const ATTR_ICON = { 火: "🔥", 水: "💧", 雷: "⚡", 光: "☀", 闇: "🌑", "?": "？" };
  // 一戰＝一張表：欄是敵人，列是 屬性／HP／先制／憤怒／行動／死亡行動（同維基與攻略的寫法）
  function battleHtml(bid) {
    const b = cur.battles[bid], es = b.enemies;
    const shared = Object.entries(cur.quests).filter(([q, ids]) => q !== qsel && ids.includes(bid)).map(([q]) => q);
    const td = (i, html) => `<td data-b="${bid}" data-i="${i}">${html}</td>`;
    const row = (label, f, cls = "") => `<tr class="${cls}"><th>${label}</th>${es.map((e, i) => td(i, f(e, i))).join("")}</tr>`;
    const ta = (f, v, n) => `<textarea data-f="${f}" rows="${Math.max(1, n)}">${esc(v)}</textarea>`;
    return `<div class="battle"><div class="row"><input data-b="${bid}" data-f="battleName" value="${esc(b.name)}" style="flex:1">
        <button data-act="addEnemy" data-b="${bid}">＋敵人</button><button data-act="delBattle" data-b="${bid}">刪除這一戰</button></div>
      ${shared.length ? `<div class="muted">這一戰與「${esc(shared.join("」「"))}」共用，改了會一起變。</div>` : ""}
      <div class="tablewrap"><table class="stagetable">
      ${row("敵方屬性", (e) => `<select data-f="attr" class="attr a${e.attr}">${ATTR.map((a) => `<option value="${a}" ${a === e.attr ? "selected" : ""}>${ATTR_ICON[a]} ${a}</option>`).join("")}</select>
        <select data-f="pos">${POS.map((p) => `<option ${p === e.pos ? "selected" : ""}>${p}</option>`).join("")}</select>
        <input data-f="name" value="${esc(e.name)}" placeholder="名稱"><input data-f="race" value="${esc(e.race)}" placeholder="種族" style="width:4.5em">
        <label class="muted"><input data-f="boss" type="checkbox" ${e.boss ? "checked" : ""}>強敵</label>`)}
      ${row("HP", (e) => `<input data-f="hp" type="number" value="${e.hp}" class="hp"><div class="muted">${W(e.hp)}</div>`)}
      ${row("先制行動", (e) => ta("preemptive", one(e.preemptive), 1))}
      ${row('<span class="anger">憤怒</span>', (e) => {
        const c = e.anger?.cond || {};
        return `<select data-f="angerType">${Object.entries(COND).map(([k, t]) => `<option value="${k}" ${k === (c.type || "") ? "selected" : ""}>${t}</option>`).join("")}</select>${COND[c.type]?.includes("N") ? ` <input data-f="angerValue" type="number" value="${c.value ?? ""}" style="width:5em">` : ""}
          ${e.anger ? `<div class="sub">先制</div>${ta("angerPre", one(e.anger.preemptive), 1)}<div class="sub">之後循環</div>${ta("angerCycle", lines(e.anger.cycle), (e.anger.cycle || []).length)}` : ""}`;
      })}
      ${row("行動<br><span class=\"muted\">一行一回合</span>", (e) => `${ta("cycle", lines(e.cycle), (e.cycle || []).length)}<div class="muted">從第 <input data-f="repeatFrom" type="number" min="1" value="${(e.repeatFrom ?? 0) + 1}" style="width:3.5em"> 行開始重複</div>`)}
      ${row("死亡行動", (e) => ta("onDeath", one(e.onDeath), 1))}
      ${es.some((e) => e.wiki) ? row("維基原文", (e) => `<div class="muted">${esc(e.wiki || "")}</div>`) : ""}
      ${row("", () => `<button data-act="delEnemy">刪除</button><div class="warn" data-err></div>`)}
      </table></div></div>`;
  }
  function render() {
    const body = root.querySelector("#seBody");
    if (!cur) { body.innerHTML = `<div class="muted">從維基匯入，或按「新增空白關卡」「複製目前關卡」開始。</div>`; return; }
    const qs = Object.keys(cur.quests);
    if (!qs.includes(qsel)) qsel = qs[0] ?? null;
    let html = `<div class="row">關卡名稱 <input data-f="stageName" value="${esc(cur.name)}" style="flex:1">
        <label class="muted" title="答錯時 AS 照常發動、連鎖數不變，只是 SS 不充能；一般關卡答錯連鎖減半、AS 不發動"><input data-f="knowledgeDrive" type="checkbox" ${cur.knowledgeDrive ? "checked" : ""}>知識驅動關卡</label>
        <label class="muted" title="活動關的 AD 計量表段位；「依照AD計量表減輕…」類潛能／結晶依此套用，不選＝不套用"><select data-f="adRank"><option value="">AD 段位：無</option>${["B", "A", "S"].map((r) => `<option ${cur.adRank === r ? "selected" : ""}>${r}</option>`).join("")}</select></label></div>
      <div class="row"><span class="muted" title="進關卡前自選最多 6 種題目類別；不勾＝不限制。手順標了不在選項內的類別會警告">題目類別（最多 6）</span>${CAT11.map(([k, l]) => `<label class="muted"><input data-f="cat" data-k="${k}" type="checkbox" ${cur.cats?.includes(k) ? "checked" : ""} ${!cur.cats?.includes(k) && (cur.cats?.length || 0) >= 6 ? "disabled" : ""}>${l}</label>`).join(" ")}</div>
      <div class="row">任務 <select id="seQuest" style="flex:1;min-width:0">${qs.map((q) => `<option ${q === qsel ? "selected" : ""}>${esc(q)}</option>`).join("")}</select><button data-act="addQuest">＋任務</button></div>`;
    if (qsel != null) {
      html += `<div class="row">任務名稱 <input data-f="questName" value="${esc(qsel)}" style="flex:1"><button data-act="addBattle">＋戰鬥</button><button data-act="delQuest">刪除任務</button></div>`;
      html += cur.quests[qsel].map(battleHtml).join("");
    }
    body.innerHTML = html;
  }
  root.addEventListener("change", (ev) => { if (ev.target.id === "seQuest") { qsel = ev.target.value; render(); } });

  // 欄位 → cur（行動文字解析失敗就把錯誤顯示在那隻敵人下面）
  function onField(el) {
    const f = el.dataset.f;
    if (f === "stageName") { cur.name = el.value; return; }
    if (f === "adRank") { if (el.value) cur.adRank = el.value; else delete cur.adRank; return; }
    if (f === "cat") { const k = el.dataset.k, l = (cur.cats || []).filter((x) => x !== k); if (el.checked) l.push(k); if (l.length) cur.cats = l; else delete cur.cats; render(); return; }
    if (f === "knowledgeDrive") { if (el.checked) cur.knowledgeDrive = true; else delete cur.knowledgeDrive; return; }
    if (f === "battleName") { cur.battles[el.dataset.b].name = el.value; return; }
    if (f === "questName") { const v = el.value.trim(); if (v && v !== qsel && !cur.quests[v]) { cur.quests = Object.fromEntries(Object.entries(cur.quests).map(([k, x]) => [k === qsel ? v : k, x])); qsel = v; render(); } return; }
    const cell = el.closest("td"), e = cur.battles[cell.dataset.b].enemies[cell.dataset.i];
    const err = root.querySelector(`td[data-b="${cell.dataset.b}"][data-i="${cell.dataset.i}"] [data-err]`);
    const box = root.querySelectorAll(`td[data-b="${cell.dataset.b}"][data-i="${cell.dataset.i}"]`);
    const q = (sel) => [...box].map((x) => x.querySelector(sel)).find(Boolean);
    try {
      const v = el.value;
      switch (f) {
        case "pos": case "name": case "race": e[f] = v; break;
        case "attr": e.attr = v; delete e.attrGuess; el.className = `attr a${v}`; break;
        case "hp": e.hp = Number(v) || 0; cell.querySelector(".muted").textContent = W(e.hp); break;
        case "boss": if (el.checked) e.boss = true; else delete e.boss; break;
        case "preemptive": e.preemptive = v.trim() ? parseTurn(v) : undefined; break;
        case "onDeath": e.onDeath = v.trim() ? parseTurn(v) : undefined; break;
        case "cycle": e.cycle = v.split("\n").map(parseTurn); break;
        case "repeatFrom": { const n = Number(v) - 1; if (n > 0) e.repeatFrom = n; else delete e.repeatFrom; break; }
        case "angerType": case "angerValue": {
          const t = q('[data-f="angerType"]').value, n = Number(q('[data-f="angerValue"]')?.value);
          if (!t) { delete e.anger; render(); break; }
          const was = e.anger?.cond?.type;
          e.anger = { ...(e.anger || { cycle: e.cycle }), cond: t === "oneDied" ? { type: t } : { type: t, value: n || 0, ...(t === "mainAttrAtMost" ? { attr: e.anger?.cond?.attr || "火" } : {}) } }; // shortcut: 換屬性要改 JSON
          if (was !== t) render();
          break;
        }
        case "angerPre": e.anger.preemptive = v.trim() ? parseTurn(v) : undefined; break;
        case "angerCycle": e.anger.cycle = v.split("\n").map(parseTurn); break;
      }
      if (err) err.textContent = "";
    } catch (x) { if (err) err.textContent = x.message; }
  }
  root.addEventListener("change", (ev) => { if (ev.target.dataset.f) onField(ev.target); });

  let seq = 0;
  const newId = () => `e${Date.now().toString(36)}${seq++}`;
  const blankEnemy = (pos = "中") => ({ pos, attr: "?", hp: 100000, cycle: [[{ type: "attackAll", dmg: 1000 }]] });
  root.addEventListener("click", async (ev) => {
    const b = ev.target.closest("button[data-act]");
    if (!b) return;
    const d = b.dataset;
    switch (d.act) {
      case "addEnemy": cur.battles[d.b].enemies.push(blankEnemy()); break;
      case "delEnemy": { const td = b.closest("td"); cur.battles[td.dataset.b].enemies.splice(td.dataset.i, 1); break; }
      case "addBattle": { const id = newId(); cur.battles[id] = { name: `R${cur.quests[qsel].length + 1}`, enemies: [blankEnemy()] }; cur.quests[qsel].push(id); break; }
      case "delBattle": cur.quests[qsel] = cur.quests[qsel].filter((x) => x !== d.b); if (!Object.values(cur.quests).some((x) => x.includes(d.b))) delete cur.battles[d.b]; break;
      case "addQuest": { const id = newId(); cur.battles[id] = { name: "R1", enemies: [blankEnemy()] }; qsel = `任務${Object.keys(cur.quests).length + 1}`; cur.quests[qsel] = [id]; break; }
      case "delQuest": delete cur.quests[qsel]; qsel = null; break;
      default: return;
    }
    render();
  });

  const msg = (t) => { root.querySelector("#seMsg").textContent = t; };
  root.querySelector("#seImport").onclick = async () => {
    const q = root.querySelector("#seWiki").value.trim();
    if (!q) return msg("請貼上維基關卡資訊頁的網址或標題。");
    msg("讀取維基中…");
    try { cur = await fetchStage(q); render(); msg(`已匯入 ${Object.keys(cur.quests).length} 個任務。這是初稿：灰字是維基原文，請對照修正行動、站位、沒寫傷害的普通攻擊，再按「儲存」。`); } catch (e) { msg("匯入失敗：" + e.message); }
  };
  root.querySelector("#seHelp").textContent = "一回合多個行動用「＋」串，沒有行動寫「（待機）」。" + ACTION_HELP;
  return {
    edit(stage, asNew) { cur = structuredClone(stage); if (asNew) { cur.id = "custom:" + Date.now().toString(36); cur.name += "（複製）"; } render(); },
    blank() { const id = newId(); cur = { id: "custom:" + Date.now().toString(36), name: "新關卡", quests: { 任務1: [id] }, battles: { [id]: { name: "第 1 戰", enemies: [blankEnemy()] } } }; render(); },
    current: () => cur,
    save() {
      if (!cur) return null;
      if (root.querySelector("[data-err]:not(:empty)")) { msg("還有看不懂的行動，請先修正紅字。"); return null; }
      const all = customStages(); all[cur.id] = cur; saveCustom(all); msg("已儲存在這台瀏覽器。"); onSaved?.(cur); return cur;
    },
    remove() { if (!cur) return; const all = customStages(); delete all[cur.id]; saveCustom(all); msg("已刪除。"); cur = null; render(); onSaved?.(null); },
    load(stage) { cur = stage; render(); },
  };
}
