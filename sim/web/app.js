// 網頁編輯器：資料用 fetch 讀，引擎與 node 版共用。
import { simulate, questOf, DEFAULT_RULES, setAtkSsTypes } from "../engine.js";
import { parseStrategy, selectSections, matchCard, matchCrystal, formatTurn } from "../notation.js";
import { summaryText, logText, teamText } from "../report.js";
import { createTeamBuilder } from "./team.js";
import { searchCards, modelSkills } from "../wiki.js";
import { setAssetMagic } from "../potfx.js";
import { createStageEditor, customStages } from "./stage-editor.js";
import { createHandsEditor } from "./hands-editor.js";
import { createPlans } from "./plans.js";
import { decodeTeam, encodeTeam } from "./tools-core.js";

const $ = (id) => document.getElementById(id);
const getJson = (p) => fetch(p, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(p + " " + r.status); return r.json(); });
const db = { cards: await getJson("../data/cards.json"), crystals: await getJson("../data/crystals.json") };
setAssetMagic(await getJson("../data/asset-magic.json"));
setAtkSsTypes(await getJson("../data/atk-ss-types.json"));
const stages = await getJson("../data/stages/index.json");
const stageCache = {};
const W = (n) => (n >= 1e4 ? (n / 1e4).toFixed(n >= 1e6 ? 0 : 1) + "萬" : String(Math.round(n)));

// ---------- 隊伍（team.js）----------
db.localCrystals = { ...db.crystals };
const team = createTeamBuilder({ db, root: $("team"), statusEl: $("wikiStatus") });
const setTeam = (run) => team.set(run);
function readRun() {
  return { ...team.read(), stage: $("stage").value, quest: $("quest").value, hands: $("hands").value, start: $("start").value || undefined, rules: readRules() };
}

// ---------- 關卡（內建＋這台瀏覽器存的自訂關卡）----------
function fillStages(sel) {
  const mine = Object.values(customStages());
  $("stage").innerHTML = stages.map((s) => `<option value="${s.id}">${s.name}</option>`).join("") + mine.map((s) => `<option value="${s.id}">★ ${s.name}</option>`).join("");
  if (sel) $("stage").value = sel;
}
fillStages();
async function loadStage(id) {
  const mine = customStages()[id];
  if (mine) stageCache[id] = mine; else stageCache[id] ||= await getJson(`../data/stages/${id}.json`);
  $("quest").innerHTML = Object.keys(stageCache[id].quests).map((q) => `<option>${q}</option>`).join("");
  refreshHands();
}
$("stage").onchange = () => { $("start").value = ""; loadStage($("stage").value); }; // 中途狀態是別關的，換關就清掉

// ---------- 關卡編輯器 ----------
const editor = createStageEditor({ root: $("stageEditor"), onSaved: async (s) => { fillStages(s?.id); await loadStage($("stage").value); } });
$("seBlank").onclick = () => editor.blank();
$("seCopy").onclick = () => { const id = $("stage").value; editor.edit(stageCache[id], !customStages()[id]); };
$("seSave").onclick = () => editor.save();
$("seDelete").onclick = () => editor.remove();
$("seDownload").onclick = () => {
  const s = editor.current(); if (!s) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(s, null, 2)], { type: "application/json" }));
  a.download = (s.name || "stage") + ".json"; a.click();
};
$("seLoad").onchange = async (e) => { const s = JSON.parse(await e.target.files[0].text()); s.id ||= "custom:" + Date.now().toString(36); editor.load(s); };

// ---------- 手順編輯器（預設）／文字 ----------
const getCtx = () => {
  const run = readRun(), stage = stageCache[run.stage];
  if (!stage || !run.quest) return null;
  let start = null; try { start = run.start ? JSON.parse(run.start) : null; } catch { /* 中途狀態 JSON 壞了就當沒有 */ }
  return { run, db, quest: questOf(stage, run.quest), start };
};
const hands = createHandsEditor({ root: $("handsEditor"), textarea: $("hands"), getCtx });
const plans = createPlans({ root: $("plans"), textarea: $("hands"), getCtx, onLoad: () => refreshHands() });
const showTab = (ed) => { $("tabEditor").classList.toggle("on", ed); $("tabText").classList.toggle("on", !ed); $("handsEditor").hidden = !ed; $("hands").hidden = ed; if (ed) hands.render(); };
$("tabEditor").onclick = () => showTab(true);
$("tabText").onclick = () => showTab(false);
const refreshHands = () => { plans.render(); if (!$("handsEditor").hidden) hands.render(); };
$("quest").onchange = refreshHands;

// ---------- 規則開關 ----------
const RULE_TEXT = {
  lMode: null, baseChargeAt: null, crystalReleaseSlot: null,
  panelSpecialKeptByReserve: "純粹夢魔 SS2 的盤面效果在 SS1 保留期間延續",
  amountBarrierOverflow: "數值結界打穿後溢出傷害有效",
  fixedDmgHitsBarrier: "神雷會被結界吸收",
  selfDmgPanelBeforeAS: "自傷題在 AS 回血之前扣",
  asPartyReduce: "純粹夢魔 AS 減傷在敵方回合生效",
  luckyProc: "機率型潛能（九死一生、延遲、頭目戰…）機率 50% 以上視為必定發動",
};
function renderRules(r = {}) {
  const cur = { ...DEFAULT_RULES, ...r };
  $("rules").innerHTML = Object.entries(RULE_TEXT).filter(([, t]) => t).map(([k, t]) => `<label><input type="checkbox" data-k="${k}" ${cur[k] ? "checked" : ""}> ${t}</label>`).join("") +
    `<label>SS 亂數 <select id="rand"><option value="0.95">最差 0.95</option><option value="1">平均 1.0</option><option value="1.08">最好 1.08</option></select></label>`;
  $("rand").value = String(cur.rand);
}
function readRules() {
  if (!$("rand")) return {}; // 規則開關還沒畫出來（載入中）
  const r = { rand: Number($("rand").value) };
  document.querySelectorAll("#rules input[data-k]").forEach((i) => { r[i.dataset.k] = i.checked; });
  return r;
}

// ---------- 匯出／匯入隊伍：文字（給人看）＋ JSON（卡片與結晶資料一起附上，別人或模擬器 cli 不用再查維基）----------
// 維基連結「卡片資料/Ex<編號>」的編號就是 cardFinder 用的結晶編號
const crystalId = (name) => decodeURIComponent(db.crystals[name]?.wiki || "").match(/卡片資料\/Ex(\d+)/)?.[1];
const crystalName = (id) => Object.keys(db.crystals).find((k) => crystalId(k) === id);
$("teamExport").onclick = async () => {
  const t = team.read(), all = [...t.team, t.helper].filter(Boolean);
  const out = { ...t, cards: Object.fromEntries(all.map((x) => [x.card, db.cards[x.card]])), crystals: Object.fromEntries(all.flatMap((x) => x.crystals || []).map((k) => [k, db.crystals[k]])) };
  $("teamText").value = teamText(t, db) + "\n\ncardFinder：" + encodeTeam(t, crystalId) + "\n\n" + JSON.stringify(out);
  $("teamIO").open = true;
  const noId = all.flatMap((x) => x.crystals || []).filter((k) => !crystalId(k)), note = noId.length ? `cardFinder 連結不含 ${noId.join("、")}（查不到編號）。` : "";
  try { await navigator.clipboard.writeText($("teamText").value); $("teamMsg").textContent = "已複製到剪貼簿。" + note; } catch { $("teamMsg").textContent = "請手動複製下面的內容。" + note; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: "application/json" }));
  a.download = "wiz-team.json"; a.click();
};
$("teamImport").onclick = async () => {
  const s = $("teamText").value, i = s.indexOf("{"), j = s.lastIndexOf("}");
  const cf = i < 0 && decodeTeam(s, crystalName);
  if (cf) {
    $("teamMsg").textContent = "匯入 cardFinder 隊伍中（會查維基）…";
    await setTeam(cf); $("start").value = ""; refreshHands();
    const lost = [...cf.team, cf.helper].filter((x) => x && !db.cards[x.card]).map((x) => x.card);
    $("teamMsg").textContent = "隊伍已匯入。" + (lost.length ? `讀不到卡片 ${lost.join("、")}。` : "") + (cf.unknown.length ? `找不到結晶編號 ${cf.unknown.join("、")}（結晶清單還在讀的話，等一下再匯入一次）。` : "");
    return;
  }
  if (i < 0) { $("teamIO").open = true; $("teamMsg").textContent = "把匯出的內容貼進下面的框，再按一次「匯入隊伍」。"; return; }
  try {
    const t = JSON.parse(s.slice(i, j + 1));
    // 卡片先照常讀維基（拿最新資料）；讀不到才用匯出時附上的，並用現在的規則重新解析
    for (const [id, c] of Object.entries(t.cards || {})) if (c?.source === "game") db.cards[id] = modelSkills(c); /* 遊戲畫面讀的比維基新 */ else if (c && !db.cards[id]) await team.ensureCard(Number(id)).catch(() => { db.cards[id] = modelSkills(c); });
    for (const [k, c] of Object.entries(t.crystals || {})) if (c) db.crystals[k] ||= c;
    await setTeam({ team: t.team || [], helper: t.helper });
    $("start").value = "";
    refreshHands();
    $("teamMsg").textContent = "隊伍已匯入。";
  } catch (e) { $("teamMsg").textContent = "匯入失敗：" + e.message; }
};

// ---------- 匯入原文的隊伍（資料庫沒有的卡會去維基搜尋）----------
$("import").onclick = async () => {
  const p = parseStrategy($("hands").value);
  if (!p.team.length) { $("importMsg").textContent = "原文裡沒有找到「隊伍組成」。"; return; }
  $("importMsg").textContent = "匯入中（會查維基）…";
  const notes = [];
  const out = [];
  for (const m of p.team) {
    let c = matchCard(m.text, db.cards);
    if (!c) {
      const hits = await searchCards(m.text.replace(/[&＆]/g, " ")).catch(() => []);
      if (hits[0]) { c = await team.ensureCard(hits[0].id).catch(() => null); if (c) notes.push(`「${m.text}」→ 維基 ${hits[0].id} ${hits[0].name}（請確認版本）`); }
    }
    if (!c) { notes.push(`找不到卡「${m.text}」`); out.push({}); continue; }
    const crystals = m.crystals.map((x) => { const k = matchCrystal(x, db.crystals); if (!k) notes.push(`結晶「${x}」維基清單裡找不到`); return k; }).filter(Boolean);
    out.push({ card: c.id, pots: m.pots, crystals });
  }
  await setTeam({ team: out, helper: team.read().helper });
  $("start").value = ""; // 中途狀態是舊隊伍的，換隊就清掉
  $("importMsg").textContent = notes.length ? notes.join("；") : "隊伍已匯入。";
  refreshHands();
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
    if (!t0) { html += `</tr></table><div class="warn">這一戰沒有對到手順（手順要分段寫 R1／R2／Boss…）。</div>`; continue; }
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
  await setTeam(run);
  if (run.stage) { $("stage").value = run.stage; await loadStage(run.stage); }
  if (run.quest) $("quest").value = run.quest;
  $("hands").value = run.hands || "";
  $("start").value = run.start || "";
  renderRules(run.rules);
  refreshHands();
}

// ---------- 預設：k402x 的雷融合隊＋5-2 Boss 實戰 ----------
await loadStage(stages[0].id);
if (location.hash.length > 1) {
  try { await applyRun(decodeRun(location.hash)); } catch { location.hash = ""; }
}
if (!team.read().team.length) {
  const [run, hands, start] = await Promise.all([getJson("../runs/k402x-thunder.json"), fetch("../runs/k402x-hard5-2-boss.txt").then((r) => r.text()), fetch("../runs/k402x-hard5-2-boss-start.json").then((r) => r.text())]);
  await applyRun({ ...run, stage: "rethread-hard5", quest: "HARD5-2", hands, start });
}
