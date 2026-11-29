// 網頁編輯器：資料用 fetch 讀，引擎與 node 版共用。
import { simulate, questOf, DEFAULT_RULES } from "../engine.js";
import { parseStrategy, selectSections, matchCard, matchCrystal, formatTurn } from "../notation.js";
import { summaryText, logText } from "../report.js";

const $ = (id) => document.getElementById(id);
const getJson = (p) => fetch(p).then((r) => { if (!r.ok) throw new Error(p + " " + r.status); return r.json(); });
const db = { cards: await getJson("../data/cards.json"), crystals: await getJson("../data/crystals.json") };
const stages = await getJson("../data/stages/index.json");
const stageCache = {};
const cardList = Object.values(db.cards).sort((a, b) => a.id - b.id);
const crystalNames = Object.keys(db.crystals);
const W = (n) => (n >= 1e4 ? (n / 1e4).toFixed(n >= 1e6 ? 0 : 1) + "萬" : String(Math.round(n)));

// ---------- 表單 ----------
function cardSelect(value) {
  const s = document.createElement("select");
  s.innerHTML = `<option value="">（選卡）</option>` + cardList.map((c) => `<option value="${c.id}">${c.id} ${c.name}</option>`).join("");
  s.value = value ?? "";
  return s;
}
function crystalSelect(value) {
  const s = document.createElement("select");
  s.innerHTML = `<option value="">（無）</option>` + crystalNames.map((n) => `<option>${n}</option>`).join("");
  s.value = value ?? "";
  return s;
}
function potSelect(value) {
  const s = document.createElement("select");
  s.innerHTML = Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}">${i + 1 === 10 ? "滿潛" : i + 1 + "潛"}</option>`).join("");
  s.value = value ?? 10;
  return s;
}
function slotRow(n, spec = {}) {
  const row = document.createElement("div");
  row.className = "slot";
  const cs = cardSelect(spec.card), ps = potSelect(spec.pots);
  const link = document.createElement("a");
  link.target = "_blank";
  const upd = () => { const c = db.cards[cs.value]; link.href = c?.wiki || "#"; link.textContent = c ? "維基 ↗" : ""; };
  cs.onchange = upd; upd();
  const cr = document.createElement("div"); cr.className = "cr";
  const c1 = crystalSelect(spec.crystals?.[0]), c2 = crystalSelect(spec.crystals?.[1]);
  cr.append(c1, c2, link);
  const label = document.createElement("span"); label.className = "n"; label.textContent = n;
  row.append(label, cs, ps, cr);
  row.read = () => cs.value ? { card: Number(cs.value), pots: Number(ps.value), crystals: [c1.value, c2.value].filter(Boolean), ...(n === "幫" ? { mana: 400 } : {}) } : null;
  return row;
}
let rows = [], helperRow;
function setTeam(run) {
  $("slots").innerHTML = ""; $("helper").innerHTML = "";
  rows = [1, 2, 3, 4, 5].map((i) => slotRow(i, run.team?.[i - 1]));
  rows.forEach((r) => $("slots").append(r));
  helperRow = slotRow("幫", run.helper);
  $("helper").append(helperRow);
}
function readRun() {
  const team = rows.map((r) => r.read()).filter(Boolean);
  return { team, helper: helperRow.read(), stage: $("stage").value, quest: $("quest").value, hands: $("hands").value, start: $("start").value || undefined, rules: readRules() };
}

// ---------- 關卡 ----------
$("stage").innerHTML = stages.map((s) => `<option value="${s.id}">${s.name}</option>`).join("");
async function loadStage(id) {
  stageCache[id] ||= await getJson(`../data/stages/${id}.json`);
  $("quest").innerHTML = Object.keys(stageCache[id].quests).map((q) => `<option>${q}</option>`).join("");
}
$("stage").onchange = () => loadStage($("stage").value);

// ---------- 規則開關 ----------
const RULE_TEXT = {
  lMode: null, baseChargeAt: null, crystalReleaseSlot: null,
  panelSpecialKeptByReserve: "純粹夢魔 SS2 的盤面效果在 SS1 保留期間延續",
  amountBarrierOverflow: "數值結界打穿後溢出傷害有效",
  fixedDmgHitsBarrier: "神雷會被結界吸收",
  selfDmgPanelBeforeAS: "自傷題在 AS 回血之前扣",
  asPartyReduce: "純粹夢魔 AS 減傷在敵方回合生效",
  centerFirst: "全體攻擊先結算中間",
};
function renderRules(r = {}) {
  const cur = { ...DEFAULT_RULES, ...r };
  $("rules").innerHTML = Object.entries(RULE_TEXT).filter(([, t]) => t).map(([k, t]) => `<label><input type="checkbox" data-k="${k}" ${cur[k] ? "checked" : ""}> ${t}</label>`).join("") +
    `<label>SS 亂數 <select id="rand"><option value="0.95">最差 0.95</option><option value="1">平均 1.0</option><option value="1.08">最好 1.08</option></select></label>`;
  $("rand").value = String(cur.rand);
}
function readRules() {
  const r = { rand: Number($("rand").value) };
  document.querySelectorAll("#rules input[data-k]").forEach((i) => { r[i.dataset.k] = i.checked; });
  return r;
}

// ---------- 匯入原文的隊伍 ----------
$("import").onclick = () => {
  const p = parseStrategy($("hands").value);
  if (!p.team.length) { $("importMsg").textContent = "原文裡沒有找到「隊伍組成」。"; return; }
  const missing = [];
  const team = p.team.map((m) => {
    const c = matchCard(m.text, db.cards);
    if (!c) { missing.push(`卡「${m.text}」（維基搜尋：https://nekowiz.fandom.com/zh/wiki/Special:Search?query=${encodeURIComponent(m.text)}）`); return {}; }
    const crystals = m.crystals.map((x) => { const k = matchCrystal(x, db.crystals); if (!k) missing.push(`結晶「${x}」`); return k; }).filter(Boolean);
    return { card: c.id, pots: m.pots, crystals };
  });
  setTeam({ team, helper: helperRow.read() });
  $("start").value = ""; // 中途狀態是舊隊伍的，換隊就清掉
  $("importMsg").textContent = missing.length ? "資料庫還沒有：" + missing.join("；") + "。請先建資料（sim/README.md）。" : "隊伍已匯入。";
};

// ---------- 模擬 ----------
$("run").onclick = async () => {
  const run = readRun();
  try {
    const stage = stageCache[run.stage] || (await loadStage(run.stage), stageCache[run.stage]);
    const quest = questOf(stage, run.quest);
    const parsed = parseStrategy(run.hands);
    const hands = selectSections(parsed.sections, run.quest, quest.battles.length).map((s) => (s ? s.turns : null));
    const start = run.start ? JSON.parse(run.start) : null;
    const res = simulate(run, db, quest, hands, { rules: run.rules, ...(start ? { onlyBattle: start.battle, start: { [start.battle]: start.state } } : {}) });
    render(res, run, quest, hands);
    location.hash = encodeRun(run);
  } catch (e) {
    $("out").innerHTML = `<div class="warn">${e.message}</div>`;
  }
};

function render(res, run, quest, hands) {
  const ok = res.battles.every((b) => b.cleared) && res.allAlive;
  let html = `<div class="verdict ${ok ? "ok" : "bad"}">${ok ? "✓ 模擬通關、全員存活" : "✗ 模擬沒過"}</div>`;
  for (const b of res.battles) {
    html += `<h2>${b.name}（${b.turns.length} 回合）</h2><table><tr><th>回合</th>`;
    const t0 = b.turns[0];
    html += t0.enemies.map((e) => `<th>${e.pos}${e.attr && e.attr !== "?" ? "·" + e.attr : ""}</th>`).join("") + t0.allies.map((a) => `<th>${a.name}</th>`).join("") + "</tr>";
    b.turns.forEach((s, j) => {
      const t = (hands[b.index - 1] || [])[j];
      html += `<tr><td title="${t ? formatTurn(t) : ""}">T${j + 1} ${t ? formatTurn(t) : ""}</td>`;
      html += s.enemies.map((e) => `<td class="${e.dead ? "dead" : ""}">${e.dead ? "✗" : W(e.hp)}${e.angry ? "怒" : ""}${e.ironwall ? "🛡" : ""}</td>`).join("");
      html += s.allies.map((a) => `<td class="${a.dead ? "dead" : a.inL ? "L" : ""}">${a.dead ? "倒" : W(a.hp)} <span class="muted">充${a.charge}</span></td>`).join("");
      html += "</tr>";
    });
    html += "</table>";
  }
  if (res.warnings.length) html += `<div class="warn">${res.warnings.map((w) => "・" + w).join("<br>")}</div>`;
  html += `<details open><summary>文字精簡版（可以直接貼回巴哈）</summary><pre>${esc(summaryText(res, run, db, quest.name, hands))}</pre></details>`;
  html += `<details><summary>逐步紀錄</summary><pre>${esc(logText(res))}</pre></details>`;
  $("out").innerHTML = html;
}
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

// ---------- 分享／存檔 ----------
const encodeRun = (run) => "#" + btoa(unescape(encodeURIComponent(JSON.stringify(run))));
const decodeRun = (h) => JSON.parse(decodeURIComponent(escape(atob(h.slice(1)))));
$("share").onclick = async () => { const url = location.href.split("#")[0] + encodeRun(readRun()); await navigator.clipboard.writeText(url); $("importMsg").textContent = "分享連結已複製。"; };
$("save").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(readRun(), null, 2)], { type: "application/json" }));
  a.download = "wiz-sim.json"; a.click();
};
$("load").onchange = async (e) => applyRun(JSON.parse(await e.target.files[0].text()));

async function applyRun(run) {
  setTeam(run);
  if (run.stage) { $("stage").value = run.stage; await loadStage(run.stage); }
  if (run.quest) $("quest").value = run.quest;
  $("hands").value = run.hands || "";
  $("start").value = run.start || "";
  renderRules(run.rules);
}

// ---------- 預設：k402x 的雷融合隊＋5-2 Boss 實戰 ----------
await loadStage(stages[0].id);
if (location.hash.length > 1) {
  try { await applyRun(decodeRun(location.hash)); } catch { location.hash = ""; }
}
if (!rows.length) {
  const [run, hands, start] = await Promise.all([getJson("../runs/k402x-thunder.json"), fetch("../runs/k402x-hard5-2-boss.txt").then((r) => r.text()), fetch("../runs/k402x-hard5-2-boss-start.json").then((r) => r.text())]);
  await applyRun({ ...run, stage: "rethread-hard5", quest: "HARD5-2", hands, start });
}
