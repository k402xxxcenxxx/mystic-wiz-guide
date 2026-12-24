// 手順方案：同一關卡＋任務可以存好幾份手順（存在這台瀏覽器），切換、並排比較結果。
import { simulateText } from "./hands-editor.js";

const KEY = "wiz-plans";
const all = () => { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; } };
const put = (x) => localStorage.setItem(KEY, JSON.stringify(x));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const W = (n) => (n >= 1e4 ? (n / 1e4).toLocaleString("zh-TW", { maximumFractionDigits: 1 }) + "萬" : String(Math.round(n)));

// 一份方案的摘要：每戰幾回合、有沒有打完；整場最低 HP、倒下的人
export function planSummary(res) {
  const lows = res.battles.flatMap((b) => b.turns.flatMap((t) => t.allies.filter((u) => !u.dead).map((u) => ({ name: u.name, hp: u.hp, max: u.max }))));
  const low = lows.sort((a, b) => a.hp / a.max - b.hp / b.max)[0];
  const dead = [...new Set(res.battles.flatMap((b) => b.dead))];
  return { battles: res.battles.map((b) => ({ index: b.index, turns: b.turns.length, cleared: b.cleared })), total: res.battles.reduce((a, b) => a + b.turns.length, 0), ok: res.battles.every((b) => b.cleared) && !dead.length, low, dead };
}

// root：方案列；textarea：手順原文；getCtx：同手順編輯器；onLoad：換了方案後要重畫
export function createPlans({ root, textarea, getCtx, onLoad }) {
  const key = () => { const c = getCtx(); return c ? `${c.run.stage}|${c.run.quest}` : null; };
  const mine = () => all()[key()] || {};
  function render(msg = "") {
    const k = key(); if (!k) { root.innerHTML = ""; return; }
    const names = Object.keys(mine());
    root.innerHTML = `<div class="row"><b style="font-size:13px">方案</b>
      <select data-p="pick" style="flex:1;min-width:0"><option value="">（目前的手順）</option>${names.map((n) => `<option>${esc(n)}</option>`).join("")}</select>
      <button data-p="save">另存</button><button data-p="del" ${names.length ? "" : "disabled"}>刪除</button><button data-p="cmp" ${names.length ? "" : "disabled"}>比較</button></div>
      <div class="muted">${esc(msg)}</div><div data-p="table"></div>`;
  }
  function compare() {
    const ctx = getCtx(), rows = [["（目前的手順）", textarea.value], ...Object.entries(mine())];
    const sums = rows.map(([n, t]) => { try { return [n, planSummary(simulateText(ctx, t).res)]; } catch (e) { return [n, { err: e.message }]; } });
    const nB = ctx.quest.battles.length, lab = (i) => (i === nB - 1 ? "Boss" : "R" + (i + 1));
    const best = Math.min(...sums.filter(([, s]) => s.ok).map(([, s]) => s.total));
    root.querySelector('[data-p="table"]').innerHTML = `<div class="tablewrap"><table class="plans"><tr><th>方案</th>${ctx.quest.battles.map((_, i) => `<th>${lab(i)}</th>`).join("")}<th>合計</th><th>最低 HP</th><th>結果</th></tr>
      ${sums.map(([n, s]) => s.err ? `<tr><td>${esc(n)}</td><td colspan="${nB + 3}" class="warn">${esc(s.err)}</td></tr>` : `<tr><td>${esc(n)}</td>${ctx.quest.battles.map((_, i) => { const b = s.battles.find((x) => x.index === i + 1); return `<td class="${b && !b.cleared ? "warn" : ""}">${b ? b.turns + (b.cleared ? "" : "✗") : "—"}</td>`; }).join("")}
        <td class="${s.ok && s.total === best ? "ok" : ""}"><b>${s.total}</b></td><td>${s.low ? `${esc(s.low.name)} ${W(s.low.hp)}` : "—"}</td><td class="${s.ok ? "ok" : "warn"}">${s.ok ? "✓" : s.dead.length ? "倒：" + esc(s.dead.join("、")) : "沒打完"}</td></tr>`).join("")}</table></div>`;
  }
  root.addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-p]"); if (!b) return;
    const x = all(), k = key(), sel = root.querySelector('[data-p="pick"]').value;
    if (b.dataset.p === "save") {
      const n = prompt("方案名稱", sel || `方案${Object.keys(mine()).length + 1}`); if (!n) return;
      x[k] = { ...(x[k] || {}), [n]: textarea.value }; put(x); render(`已存成「${n}」。`); root.querySelector('[data-p="pick"]').value = n;
    } else if (b.dataset.p === "del") {
      if (!sel || !confirm(`刪除方案「${sel}」？`)) return;
      delete x[k][sel]; put(x); render(`已刪除「${sel}」。`);
    } else if (b.dataset.p === "cmp") compare();
  });
  root.addEventListener("change", (ev) => {
    if (ev.target.dataset.p !== "pick" || !ev.target.value) return;
    textarea.value = mine()[ev.target.value]; onLoad?.(); render(`已載入「${ev.target.value}」：之後的修改要再按「另存」才會存回方案。`);
  });
  return { render };
}
