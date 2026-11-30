// 關卡編輯器：從維基匯入初稿、在表單裡改敵人與行動、存在這台瀏覽器（localStorage）或下載 JSON。
import { fmtTurn, parseTurn, ACTION_HELP } from "../stagewiki.js";
import { fetchStage } from "../wiki.js";

const KEY = "wiz-custom-stages";
export function customStages() { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; } }
function saveCustom(all) { localStorage.setItem(KEY, JSON.stringify(all)); }

const POS = ["左", "中", "右", "左上", "右上", "左下", "右下"];
const ATTR = ["?", "火", "水", "雷", "光", "闇"];
const COND = { "": "不會怒", hpBelowPct: "HP 低於 N%", oneDied: "有同伴倒下", deadCount: "倒下 N 隻", chainAtLeast: "連鎖 ≥ N", ssUsed: "本戰放 SS N 次" };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const lines = (turns) => (turns || []).map(fmtTurn).join("\n");
const one = (acts) => (acts || []).length ? fmtTurn(acts) : "";

// root：放編輯器的元素；onSaved(stage)：存檔後通知 app 更新選單並選這關
export function createStageEditor({ root, onSaved }) {
  let cur = null;

  function enemyHtml(bid, e, i) {
    const c = e.anger?.cond || {};
    return `<div class="enemy" data-b="${bid}" data-i="${i}">
      <div class="row">
        <select data-f="pos">${POS.map((p) => `<option ${p === e.pos ? "selected" : ""}>${p}</option>`).join("")}</select>
        <input data-f="name" value="${esc(e.name)}" placeholder="名稱" style="width:9em">
        <select data-f="attr">${ATTR.map((a) => `<option ${a === e.attr ? "selected" : ""}>${a}</option>`).join("")}</select>
        HP <input data-f="hp" type="number" value="${e.hp}" style="width:8em">
        <input data-f="race" value="${esc(e.race)}" placeholder="種族" style="width:4em">
        <label><input data-f="boss" type="checkbox" ${e.boss ? "checked" : ""}> Boss</label>
        <button data-act="delEnemy">刪除</button>
      </div>
      ${e.wiki ? `<div class="muted">維基：${esc(e.wiki)}</div>` : ""}
      <label class="fl">先制 <input data-f="preemptive" value="${esc(one(e.preemptive))}"></label>
      <label class="fl">行動循環（一行一回合）<textarea data-f="cycle" rows="${Math.max(2, (e.cycle || []).length)}">${esc(lines(e.cycle))}</textarea></label>
      <label class="fl">從第 <input data-f="repeatFrom" type="number" min="1" value="${(e.repeatFrom ?? 0) + 1}" style="width:4em"> 行開始重複</label>
      <label class="fl">怒的條件 <select data-f="angerType">${Object.entries(COND).map(([k, t]) => `<option value="${k}" ${k === (c.type || "") ? "selected" : ""}>${t}</option>`).join("")}</select>
        N <input data-f="angerValue" type="number" value="${c.value ?? ""}" style="width:5em"></label>
      ${e.anger ? `<label class="fl">怒後先制 <input data-f="angerPre" value="${esc(one(e.anger.preemptive))}"></label>
      <label class="fl">怒後循環 <textarea data-f="angerCycle" rows="${Math.max(2, (e.anger.cycle || []).length)}">${esc(lines(e.anger.cycle))}</textarea></label>` : ""}
      <label class="fl">死亡時 <input data-f="onDeath" value="${esc(one(e.onDeath))}"></label>
      <div class="warn" data-err></div>
    </div>`;
  }
  function render() {
    if (!cur) { root.querySelector("#seBody").innerHTML = `<div class="muted">從維基匯入，或按「新增空白關卡」「複製目前關卡」開始。</div>`; return; }
    let html = `<div class="row">關卡名稱 <input data-f="stageName" value="${esc(cur.name)}" style="flex:1"></div>`;
    for (const [q, bids] of Object.entries(cur.quests)) {
      html += `<div class="quest"><div class="row"><b>任務</b><input data-q="${esc(q)}" data-f="questName" value="${esc(q)}" style="flex:1"><button data-act="addBattle" data-q="${esc(q)}">＋戰鬥</button><button data-act="delQuest" data-q="${esc(q)}">刪除任務</button></div>`;
      for (const bid of bids) {
        const b = cur.battles[bid];
        html += `<details class="battle" open><summary><input data-b="${bid}" data-f="battleName" value="${esc(b.name)}"> <span class="muted">${b.enemies.length} 隻</span></summary>
          ${b.enemies.map((e, i) => enemyHtml(bid, e, i)).join("")}
          <div class="row"><button data-act="addEnemy" data-b="${bid}">＋敵人</button><button data-act="delBattle" data-b="${bid}" data-q="${esc(q)}">刪除這一戰</button></div></details>`;
      }
      html += `</div>`;
    }
    html += `<div class="row"><button data-act="addQuest">＋任務</button></div>`;
    root.querySelector("#seBody").innerHTML = html;
  }

  // 欄位 → cur（行動文字解析失敗就把錯誤顯示在那隻敵人下面）
  function onField(el) {
    const f = el.dataset.f;
    if (f === "stageName") { cur.name = el.value; return; }
    if (f === "battleName") { cur.battles[el.dataset.b].name = el.value; return; }
    if (f === "questName") { const old = el.dataset.q, v = el.value.trim(); if (v && v !== old && !cur.quests[v]) { cur.quests = Object.fromEntries(Object.entries(cur.quests).map(([k, x]) => [k === old ? v : k, x])); el.dataset.q = v; root.querySelectorAll(`[data-q="${CSS.escape(old)}"]`).forEach((x) => { x.dataset.q = v; }); } return; }
    const box = el.closest(".enemy"), e = cur.battles[box.dataset.b].enemies[box.dataset.i], err = box.querySelector("[data-err]");
    try {
      const v = el.value;
      switch (f) {
        case "pos": case "name": case "race": e[f] = v; break;
        case "attr": e.attr = v; delete e.attrGuess; break;
        case "hp": e.hp = Number(v) || 0; break;
        case "boss": if (el.checked) e.boss = true; else delete e.boss; break;
        case "preemptive": e.preemptive = v.trim() ? parseTurn(v) : undefined; break;
        case "onDeath": e.onDeath = v.trim() ? parseTurn(v) : undefined; break;
        case "cycle": e.cycle = v.split("\n").map(parseTurn); break;
        case "repeatFrom": { const n = Number(v) - 1; if (n > 0) e.repeatFrom = n; else delete e.repeatFrom; break; }
        case "angerType": case "angerValue": {
          const t = box.querySelector('[data-f="angerType"]').value, n = Number(box.querySelector('[data-f="angerValue"]').value);
          if (!t) { delete e.anger; render(); break; }
          const had = !!e.anger;
          e.anger = { ...(e.anger || { cycle: e.cycle }), cond: t === "oneDied" ? { type: t } : { type: t, value: n || 0 } };
          if (!had) render();
          break;
        }
        case "angerPre": e.anger.preemptive = v.trim() ? parseTurn(v) : undefined; break;
        case "angerCycle": e.anger.cycle = v.split("\n").map(parseTurn); break;
      }
      err.textContent = "";
    } catch (x) { err.textContent = x.message; }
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
      case "delEnemy": { const box = b.closest(".enemy"); cur.battles[box.dataset.b].enemies.splice(box.dataset.i, 1); break; }
      case "addBattle": { const id = newId(); cur.battles[id] = { name: `第 ${cur.quests[d.q].length + 1} 戰`, enemies: [blankEnemy()] }; cur.quests[d.q].push(id); break; }
      case "delBattle": cur.quests[d.q] = cur.quests[d.q].filter((x) => x !== d.b); if (!Object.values(cur.quests).some((x) => x.includes(d.b))) delete cur.battles[d.b]; break;
      case "addQuest": { const id = newId(); cur.battles[id] = { name: "第 1 戰", enemies: [blankEnemy()] }; cur.quests[`任務${Object.keys(cur.quests).length + 1}`] = [id]; break; }
      case "delQuest": delete cur.quests[d.q]; break;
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
  root.querySelector("#seHelp").textContent = "行動寫法（一回合多個行動用「＋」串，沒有行動寫「（待機）」）：" + ACTION_HELP;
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
