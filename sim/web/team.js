// 自組隊伍：像遊戲的隊伍編輯頁，五張卡＋幫手一排。
// 點卡圖 → 換卡／看技能；點潛能列 → 跳出潛能條目，點哪一條就開到哪一條；點結晶格 → 選結晶。彈窗左上角 ✕ 關閉。
import { buildParty, maxHp, atkOf } from "../engine.js";
import { searchCards, fetchCard, fetchCrystalCatalog } from "../wiki.js";
import { matchCrystal } from "../notation.js";

// 維基圖片：帶 Referer 會被換成防盜連圖，所以一律 no-referrer，並加參數避開瀏覽器裡已快取的那張
const im = (u) => (u ? u + (u.includes("?") ? "&" : "?") + "nr=1" : u);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const badge = (a) => a === true ? `<span class="b ok">套用</span>` : a === "partial" ? `<span class="b part">部分</span>` : `<span class="b no">未套用</span>`;
// 技能建模狀態：手建（已實測）／自動解析完整／部分（滑過去看沒算到的部分）／未建模
const modeled = (sk) => {
  if (!sk) return "";
  if (!sk.parse) return sk.fx && sk.fx.length ? `<span class="b ok">手建・已實測</span>` : `<span class="b no">未建模</span>`;
  const rest = sk.parse.rest ? ` title="沒算到：${esc(sk.parse.rest)}"` : "";
  return sk.parse.status === "full" ? `<span class="b ok">自動解析・完整</span>` : sk.parse.status === "partial" ? `<span class="b part"${rest}>自動解析・部分</span>` : `<span class="b no"${rest}>未建模</span>`;
};
const ATTR_COLOR = { 火: "#e5533d", 水: "#3d8fe5", 雷: "#e5b83d", 光: "#d8d2b0", 闇: "#9b5de5" };

// 手建卡片的潛能沒有 label，從效果組一個看得懂的說明
function fxLabel(f) {
  const who = f.filter?.sub ? "複屬性隊友" : f.filter?.attr ? `${f.filter.attr}屬隊友` : "全體隊友";
  const stat = f.stat === "atk" ? "攻擊" : "HP";
  switch (f.type) {
    case "teamStat": return `${who} ${stat} +${f.value}${f.bonusAt5 ? `（5 屬性再 +${f.bonusAt5}）` : ""}${f.needAttrs ? "（5 屬性時）" : ""}`;
    case "lTeamStat": return `L 中 ${who} ${stat} +${f.value}`;
    case "lSelfStat": return `L 中自己 ${stat} +${f.value}`;
    case "dmgMult": return `傷害×${f.value}${f.hp ? `、HP${f.hp}` : ""}`;
    case "quickSkill": return `首次 SS −${f.value}`;
    case "dmgTakenMult": return `受傷 −${Math.round((1 - f.value) * 100)}%`;
    case "chainStart": return `開場連鎖 +${f.value}`;
    case "immune": return `免疫 ${f.what.join("／")}`;
    case "selfStat": return `自己 ${f.hp ? `HP ${f.hp > 0 ? "+" : ""}${f.hp}` : ""}${f.atk ? `攻擊 ${f.atk > 0 ? "+" : ""}${f.atk}` : ""}`;
    case "onLEnter": return "進 L 時敵全體固定傷害（神雷）";
    case "swapHpAtk": return "HP／攻擊互換";
    case "swapToHelper": return "換上幫手";
    case "selfPoison": return `自己中毒 ${f.value}`;
    default: return f.type;
  }
}
const label = (p) => p.label || (p.fx?.length ? p.fx.map(fxLabel).join("、") : "不影響模擬");
const applied = (p) => p.applied ?? true;

export function createTeamBuilder({ db, root, statsRoot, statusEl, onChange }) {
  const slots = [];
  root.innerHTML = `<div class="tiles"></div>`;
  const tiles = root.querySelector(".tiles");
  const modal = document.createElement("div");
  modal.className = "modal hidden";
  document.body.append(modal);
  modal.onclick = (e) => { if (e.target === modal) close(); };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  const close = () => { modal.className = "modal hidden"; modal.innerHTML = ""; };
  const open = (title, body) => {
    modal.className = "modal";
    modal.innerHTML = `<div class="sheet"><button class="x" title="關閉">✕</button><h3>${title}</h3><div class="body">${body}</div></div>`;
    modal.querySelector(".x").onclick = close;
    return modal.querySelector(".body");
  };

  // 潛在結晶：維基清單＋本地手建（本地的效果已實測，名字對得上就用本地的）
  fetchCrystalCatalog().then((cat) => {
    // 本地結晶用 wikiName 對到維基名稱；對上的，維基名稱那筆也改用本地（已實測）的效果
    const aliasOf = Object.fromEntries(Object.entries(db.localCrystals).filter(([, v]) => v.wikiName).map(([k, v]) => [v.wikiName, k]));
    for (const [name, c] of Object.entries(cat)) {
      const local = aliasOf[name] || matchCrystal(name, db.localCrystals);
      const art = { icon: c.icon, wiki: c.wiki, text: c.text };
      db.crystals[name] = local ? { ...db.localCrystals[local], ...art, curated: true } : { ...c };
      if (local) db.crystals[local] = { ...db.localCrystals[local], ...art };
    }
    statusEl.textContent = `維基潛在結晶 ${Object.keys(cat).length} 個已載入`;
    render();
  }).catch((e) => { statusEl.textContent = "維基結晶清單讀不到：" + e.message; });

  async function ensureCard(id) {
    let c = db.cards[id];
    if (!c) { c = db.cards[id] = await fetchCard(id); return c; }
    if (!c.img && !c.imgTried) { // 手建卡片：向維基借卡圖和潛能圖示
      c.imgTried = true;
      fetchCard(id).then((w) => {
        c.img = w.img; c.imgL = w.imgL; c.wikiPots = w.potentials;
        c.potentials.forEach((p, i) => { p.icon = w.potentials[i]?.icon; if (!p.wikiText) p.wikiText = w.potentials[i]?.text; });
        (c.lPotentials || []).forEach((p, i) => { p.icon = w.lPotentials?.[i]?.icon; });
        c.lConditionText ||= w.lConditionText;
        ["as1", "as2", "ss1", "ss2"].forEach((k) => { if (c[k] && w[k]) c[k].wikiText = w[k].text; });
        render();
      }).catch(() => {});
    }
    return c;
  }

  const potCount = (s) => (s.spec.potsOn ? s.spec.potsOn.filter(Boolean).length : s.spec.pots ?? 10);

  function render() {
    const stats = computeStats();
    tiles.innerHTML = slots.map((s, si) => {
      const c = s.spec.card ? db.cards[s.spec.card] : null;
      const n = potCount(s);
      const st = stats?.[si];
      return `<div class="tile ${s.isHelper ? "helper" : ""}" data-s="${si}">
        <div class="slotname">${esc(s.label)}</div>
        <button class="pic" data-act="card" title="換卡／看技能">${c ? (c.img ? `<img referrerpolicy="no-referrer" src="${esc(im(c.img))}" alt="">` : `<span>${esc(c.short || c.name)}</span>`) : `<span class="muted">＋ 選卡</span>`}</button>
        ${c ? `<div class="cname" title="${esc(c.name)}">${(c.attr || []).map((a) => `<i style="background:${ATTR_COLOR[a] || "#888"}"></i>`).join("")}${esc(c.short || c.name)}</div>
        <div class="hpatk">${st ? `HP ${st.hp}<br>攻 ${st.atk}` : ""}</div>
        <button class="potrow" data-act="pots" title="潛能">${c.potentials.map((p, i) => p.icon ? `<img referrerpolicy="no-referrer" src="${esc(im(p.icon))}" class="${i < n ? "" : "off"}">` : `<b class="${i < n ? "" : "off"}">${i + 1}</b>`).join("")}<span>${n === 10 ? "滿潛" : n + "潛"}</span></button>
        <div class="crrow">${[0, 1, 2].map((i) => { const name = (s.spec.crystals || [])[i]; const cr = name && db.crystals[name]; return `<button data-act="crystal" data-i="${i}" title="${esc(name || "潛在結晶")}">${cr?.icon ? `<img referrerpolicy="no-referrer" src="${esc(im(cr.icon))}">` : name ? `<span>${esc(name.slice(0, 4))}</span>` : "＋"}</button>`; }).join("")}</div>` : ""}
      </div>`;
    }).join("");
    tiles.querySelectorAll("[data-act]").forEach((b) => {
      const s = slots[Number(b.closest(".tile").dataset.s)];
      b.onclick = () => ({ card: cardModal, pots: potModal, crystal: crystalModal })[b.dataset.act](s, Number(b.dataset.i));
    });
    renderStatsTable(stats);
  }

  // ---------- 彈窗：潛能（點哪一條＝開到那一條）----------
  function potModal(s) {
    const c = db.cards[s.spec.card];
    const n = potCount(s);
    const body = open(`${esc(c.name)} 潛在能力`, `
      ${c.potentials.map((p, i) => `<button class="potitem ${i < n ? "on" : ""}" data-n="${i + 1}">
        ${p.icon ? `<img referrerpolicy="no-referrer" src="${esc(im(p.icon))}">` : `<b>${i + 1}</b>`}
        <span class="ptxt">${esc(p.wikiText || p.text)}<br><small>${badge(applied(p))} ${esc(label(p))}</small></span></button>`).join("")}
      <div class="row"><button data-n="0" class="potitem small">全部不開</button><span class="muted">點一條＝開到那一條（第 ${n} 潛）</span></div>
      ${c.lPotentials ? `<h4>傳奇型態潛能（進 L 自動生效）</h4>${c.lPotentials.map((p) => `<div class="potitem on static">${p.icon ? `<img referrerpolicy="no-referrer" src="${esc(im(p.icon))}">` : ""}<span class="ptxt">${esc(p.text)}<br><small>${badge(applied(p))} ${esc(label(p))}</small></span></div>`).join("")}` : ""}`);
    body.querySelectorAll("button[data-n]").forEach((b) => {
      b.onclick = () => { const k = Number(b.dataset.n); s.spec.potsOn = c.potentials.map((_, i) => i < k); changed(); potModal(s); };
    });
  }

  // ---------- 彈窗：潛在結晶 ----------
  function crystalModal(s, slotIdx) {
    const cur = (s.spec.crystals || [])[slotIdx];
    const body = open(`潛在結晶 ${slotIdx + 1}`, `
      <input class="search" placeholder="搜尋結晶名稱或效果（例：亞德、HP上升、煌眼）" value="">
      ${cur ? `<div class="row"><b>目前：</b>${esc(cur)} <button class="rm">取下</button></div>` : ""}
      <div class="list"></div>`);
    const list = body.querySelector(".list"), q = body.querySelector(".search");
    const draw = () => {
      const t = q.value.trim();
      const names = Object.keys(db.crystals).filter((k) => !t || k.includes(t) || (db.crystals[k].text || "").includes(t));
      const sorted = names.sort((a, b) => (applied(db.crystals[b]) === true) - (applied(db.crystals[a]) === true)).slice(0, 60);
      list.innerHTML = sorted.map((k) => { const c = db.crystals[k]; return `<button class="potitem" data-k="${esc(k)}">${c.icon ? `<img referrerpolicy="no-referrer" src="${esc(im(c.icon))}">` : ""}<span class="ptxt"><b>${esc(k)}</b><br><small>${badge(applied(c))} ${esc(label(c))}</small></span></button>`; }).join("") +
        (names.length > 60 ? `<div class="muted">還有 ${names.length - 60} 個，請再縮小搜尋</div>` : "");
      list.querySelectorAll("button[data-k]").forEach((b) => { b.onclick = () => setCrystal(s, slotIdx, b.dataset.k); });
    };
    q.oninput = draw; draw(); q.focus();
    body.querySelector(".rm")?.addEventListener("click", () => setCrystal(s, slotIdx, null));
  }
  function setCrystal(s, i, name) {
    const arr = [...(s.spec.crystals || [])];
    arr[i] = name || undefined;
    s.spec.crystals = arr.filter(Boolean);
    close(); changed();
  }

  // ---------- 彈窗：換卡＋技能 ----------
  function cardModal(s) {
    const c = s.spec.card ? db.cards[s.spec.card] : null;
    const local = Object.values(db.cards).filter((x) => x.source !== "wiki");
    const body = open(c ? esc(c.name) : "選卡", `
      <input class="search" placeholder="搜尋維基：卡名或編號">
      <div class="list results"></div>
      <div class="muted">已建模（技能可以模擬）：${local.map((x) => `<button class="pick" data-id="${x.id}">${esc(x.short || x.name)}</button>`).join(" ")}</div>
      ${c ? `<hr><div class="cardline">${c.img ? `<img class="big" referrerpolicy="no-referrer" src="${esc(im(c.img))}">` : ""}<div>
        No.${c.id}・${esc((c.attr || []).join("/"))}・${esc(c.race || "")}・Cost ${c.cost ?? "?"}・基礎 HP ${c.base.hp}／攻 ${c.base.atk}<br>
        <a href="${esc(c.wiki)}" target="_blank">維基 ↗</a>${c.lPotentials ? ` <a href="${esc(c.wiki)}/L" target="_blank">傳奇型態 ↗</a>` : ""}
        ${c.source === "wiki" ? `<span class="b part">只有維基資料</span>` : `<span class="b ok">手建資料（已實測）</span>`}<br>
        傳奇型態條件：${esc(c.lConditionText || "—")}</div></div>
        ${["as1", "as2", "ss1", "ss2"].filter((k) => c[k]).map((k) => `<div class="skill"><b>${k.toUpperCase()}　${esc(c[k].name || "")}${c[k].cd ? `（CD ${c[k].cd}）` : ""}</b> ${c[k].type ? `<span class="muted">${esc(c[k].type)}</span> ` : ""}${modeled(c[k])}<div class="muted">${esc(c[k].wikiText || c[k].text || "")}</div>${c[k].parse?.rest ? `<div class="warn">沒算到：${esc(c[k].parse.rest)}</div>` : ""}${c[k].exText ? `<div class="muted">EX-AS：${esc(c[k].exText)}（未建模）</div>` : ""}</div>`).join("")}
        <div class="row"><button class="rm">移除這張卡</button></div>` : ""}`);
    const q = body.querySelector(".search"), res = body.querySelector(".results");
    let timer;
    q.oninput = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        res.innerHTML = `<span class="muted">搜尋中…</span>`;
        try {
          const list = await searchCards(q.value);
          res.innerHTML = list.slice(0, 15).map((r) => `<button class="pick" data-id="${r.id}">${r.id} ${esc(r.name)}</button>`).join("") || `<span class="muted">找不到</span>`;
          res.querySelectorAll(".pick").forEach(bindPick);
        } catch (e) { res.innerHTML = `<span class="warn">${esc(e.message)}</span>`; }
      }, 350);
    };
    const bindPick = (b) => { b.onclick = async () => {
      b.textContent = "讀取中…";
      try { await ensureCard(Number(b.dataset.id)); } catch (e) { statusEl.textContent = `卡片讀取失敗：${e.message}`; return; }
      s.spec = { card: Number(b.dataset.id), pots: 10, crystals: [], ...(s.isHelper ? { mana: 400 } : {}) };
      close(); changed();
    }; };
    body.querySelectorAll(".pick").forEach(bindPick);
    body.querySelector(".rm")?.addEventListener("click", () => { s.spec = {}; close(); changed(); });
    q.focus();
  }

  // ---------- 數值 ----------
  function read() {
    const toSpec = (s) => {
      if (!s || !s.spec.card) return null;
      return { card: s.spec.card, pots: potCount(s), ...(s.spec.potsOn ? { potsOn: s.spec.potsOn } : {}), crystals: (s.spec.crystals || []).filter((c) => db.crystals[c]), ...(s.spec.mana ? { mana: s.spec.mana } : {}) };
    };
    return { team: slots.filter((s) => !s.isHelper).map(toSpec).filter(Boolean), helper: toSpec(slots.find((s) => s.isHelper)) };
  }
  // 每格的戰鬥 HP／ATK（含隊伍潛能、結晶、融強；幫手會被蛋糕換上場）
  function computeStats() {
    const run = read();
    if (!run.team.length) return null;
    const statup = Number(document.getElementById("statup")?.value ?? 24000);
    try {
      const st = buildParty(run, db);
      st.party.forEach((u) => { u.statUp = { hp: statup, atk: statup }; });
      // party 照隊伍順序（幫手在候補，手順「NP換幫手」才上場）
      const bySlot = {};
      const teamSlots = slots.filter((s) => !s.isHelper && s.spec.card);
      st.party.forEach((u, i) => { bySlot[slots.indexOf(teamSlots[i])] = { hp: maxHp(st, u), atk: atkOf(st, u) }; });
      if (st.helper) { st.helper.statUp = { hp: statup, atk: statup }; bySlot[slots.findIndex((s) => s.isHelper)] = { hp: maxHp(st, st.helper), atk: atkOf(st, st.helper) }; }
      bySlot.st = st; bySlot.statup = statup;
      return bySlot;
    } catch (e) { return { error: e.message }; }
  }
  function renderStatsTable(stats) {
    if (!stats) { statsRoot.innerHTML = ""; return; }
    if (stats.error) { statsRoot.innerHTML = `<div class="warn">${esc(stats.error)}</div>`; return; }
    const st = stats.st;
    const ac = new Set(st.party.flatMap((u) => u.attrs)).size;
    // 「戰鬥」欄＝沒有人在傳奇型態；「傳奇型態中」欄＝全隊都進 L（L 潛能、隊友的 L 加成都算）
    st.party.forEach((u) => { u.inL = false; });
    const plain = st.party.map((u) => [maxHp(st, u), atkOf(st, u)]);
    st.party.forEach((u) => { u.inL = !!u.card.lPotentials; });
    statsRoot.innerHTML = `<table><tr><th>上場</th><th>卡面 HP／攻</th><th>戰鬥 HP／攻（能力提升 +${stats.statup}）</th><th>全隊傳奇型態中 攻</th><th>首次 SS 縮短</th></tr>` +
      st.party.map((u, i) => `<tr><td>${i + 1}. ${esc(u.name)}</td><td>${u.cardHp}／${u.cardAtk}</td><td>${plain[i][0]}／${plain[i][1]}</td><td>${atkOf(st, u)}</td><td>${u.quick}</td></tr>`).join("") +
      `</table><div class="muted">隊伍屬性數 ${ac}${st.party.filter((u) => st.helper && u.crystals.some((c) => c.fx.some((f) => f.type === "swapToHelper"))).map((u) => `；${st.party.indexOf(u) + 1}P ${esc(u.name)} 帶蛋糕，手順寫「${st.party.indexOf(u) + 1}P換人」就換上幫手（幫手也帶蛋糕的話可以再換回來；候補中不充能、不被打）`).join("")}</div>`;
  }
  function changed() { render(); onChange?.(); }

  return {
    async set(run) {
      slots.length = 0;
      const ids = [...(run.team || []), run.helper].filter(Boolean).map((t) => t.card);
      await Promise.all(ids.map((id) => ensureCard(id).catch(() => null)));
      for (let i = 0; i < 5; i++) slots.push({ label: String(i + 1), spec: { ...(run.team?.[i] || {}) } });
      slots.push({ label: "幫手", isHelper: true, spec: { ...(run.helper || {}) } });
      render();
    },
    read, renderStats: render, ensureCard,
  };
}
