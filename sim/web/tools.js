// 工具箱：卡片／結晶搜尋、題庫、傷害試算、關卡紀錄。資料都是這台電腦上的檔案（維基快照、題庫、stage.py 的紀錄），沒有就顯示怎麼產生。
import { matcher, parseTsv, damage, encodeTeam, plain } from "./tools-core.js";
import { fetchCrystalCatalog } from "../wiki.js";

const main = document.getElementById("main"), AP = "../../tools/autoplay/";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const got = {};
const text = (p) => (got[p] ||= fetch(p, { cache: "no-cache" }).then((r) => { if (!r.ok) { delete got[p]; throw new Error(p); } return r.text(); }));
const json = async (p) => JSON.parse(await text(p));
const lines = async (p) => (await text(p)).split("\n").filter(Boolean).map((l) => JSON.parse(l));
const opt = (L, any) => `<option value="">${any}</option>` + L.map((x) => `<option>${esc(x)}</option>`).join("");
const count = (L) => Object.entries(L.reduce((o, x) => (x && (o[x] = (o[x] || 0) + 1), o), {})).sort((a, b) => b[1] - a[1]).map(([k]) => k);
const LIMIT = 60;

// ---------- 卡片與結晶 ----------
let picked = [];
async function cards() {
  main.innerHTML = `<section><p class="muted">讀取卡片資料…</p></section>`;
  let all, sk;
  try {
    all = await json("../data/wiki/allcards.json");
    const [as, as2, ss, ss2, exas] = await Promise.all(["as", "as2", "ss", "ss2", "exas"].map((k) => json(`../data/wiki/${k}.json`)));
    sk = { as, as2, ss, ss2, exas };
  } catch { main.innerHTML = `<section><h2>還沒有卡片資料</h2><p>在專案資料夾執行一次（約 10 分鐘，資料來自中文維基）：</p><pre>node sim/tools/wiki-cards.js\nnode sim/tools/wiki-snapshot.js</pre></section>`; return; }
  const own = {};
  for (const acct of ["main", "test"]) for (const f of ["cards", "gifts"]) for (const r of await text(`../../box/${acct}/${f}.tsv`).then(parseTsv).catch(() => [])) ((own[acct] ||= {})[r.id] ||= {})[f] = Number(r.count) || 1;
  const K = [["as", "答題技能"], ["as2", "傳奇答題技能"], ["ss", "特殊技能"], ["ss2", "傳奇特殊技能"], ["exas", "EX-AS"]];
  const L = Object.entries(all).map(([id, c]) => {
    const s = { as: sk.as[c.as], as2: sk.as2[c.as2] || sk.as[c.as2], ss: sk.ss[c.ss], ss2: sk.ss2[c.ss2] || sk.ss[c.ss2], exas: sk.exas[id] };
    return { id, c, s, types: K.flatMap(([k]) => (s[k]?.type || "").split(/[・‧]/)).filter(Boolean), hay: plain([id, c.name, ...K.flatMap(([k]) => [s[k]?.type, s[k]?.info, s[k]?.condition])].join(" ")) };
  }).reverse();
  main.innerHTML = `<section><h2>卡片搜尋</h2>
    <div class="row"><label class="q">名稱、編號或技能內容（空白分開＝都要有）<input id="q" placeholder="例：領域 雷屬性"></label>
      <label>技能類型<input id="type" list="types" placeholder="例：融合大魔術"></label><datalist id="types">${count(L.flatMap((x) => x.types)).map((t) => `<option value="${esc(t)}">`).join("")}</datalist>
      <label>主屬性<select id="attr">${opt([..."火水雷光闇"], "全部")}</select></label><label>複屬性<select id="attr2">${opt([..."火水雷光闇"], "全部")}</select></label>
      <label>種族<select id="race">${opt(count(L.map((x) => x.c.race)), "全部")}</select></label><label>階級<select id="rank">${opt(count(L.map((x) => x.c.rank)), "全部")}</select></label>
      <label>範圍<select id="own"><option value="">全部卡片</option>${Object.keys(own).map((a) => `<option value="${a}">我有的（${a === "main" ? "主帳號" : "測試帳號"}）</option>`).join("")}</select></label></div>
    <div id="team"></div><p id="n" class="muted" aria-live="polite"></p><div id="list"></div></section>
    <section><h2>潛在結晶搜尋</h2><div class="row"><label class="q">名稱或效果<input id="cq" placeholder="例：水屬性 攻擊力"></label></div><p id="cn" class="muted" aria-live="polite">輸入後才會讀維基的結晶清單。</p><div id="clist"></div></section>`;
  const $ = (id) => document.getElementById(id);
  const drawTeam = () => {
    const run = { team: picked.slice(0, 5).map((id) => ({ card: Number(id) })), helper: picked[5] ? { card: Number(picked[5]) } : null };
    $("team").innerHTML = picked.length ? `<p>隊伍（第 6 張是幫手）：${picked.map((id, i) => `<button data-out="${i}" title="拿掉">${esc(all[id].name)} ✕</button>`).join(" ")}</p>
      <p><a href="./#${btoa(unescape(encodeURIComponent(JSON.stringify(run))))}">帶到戰鬥模擬器</a>　<a href="${encodeTeam(run)}" target="_blank" rel="noopener">在 cardFinder 打開</a></p>` : "";
  };
  const draw = () => {
    const m = matcher($("q").value), ty = plain($("type").value), a = $("own").value;
    const hit = L.filter((x) => (!$("attr").value || x.c.attr === $("attr").value) && (!$("attr2").value || x.c.attr2 === $("attr2").value) && (!$("race").value || x.c.race === $("race").value) && (!$("rank").value || x.c.rank === $("rank").value)
      && (!a || own[a][x.id]) && (!ty || x.types.some((t) => plain(t).includes(ty))) && m(x.hay));
    $("n").textContent = `${hit.length} 張${hit.length > LIMIT ? `，先列 ${LIMIT} 張，再加條件會更準` : ""}`;
    $("list").innerHTML = hit.slice(0, LIMIT).map(({ id, c, s }) => `<div class="item"><h3><a href="https://nekowiz.fandom.com/zh/wiki/${encodeURIComponent(`卡片資料/${id}-${c.name}`)}" target="_blank" rel="noopener">${esc(c.name)}</a></h3>
      <span class="muted">No.${id}　${esc([c.attr, c.attr2].filter(Boolean).join("/"))}　${esc(c.race)}　${esc(c.rank)}　HP ${c.hp}　攻 ${c.atk}　Cost ${c.cost}</span>
      ${Object.entries(own).filter(([, o]) => o[id]).map(([k, o]) => `<span class="tag">${k === "main" ? "主帳號" : "測試帳號"}：${[o[id].cards && `持有 ${o[id].cards}`, o[id].gifts && `禮物盒 ${o[id].gifts}`].filter(Boolean).join("、")}</span>`).join("")} <button data-in="${id}">加入隊伍</button>
      ${K.filter(([k]) => s[k]?.info).map(([k, n]) => `<p><b>${n}</b> <span class="tag">${esc(s[k].type)}</span>${esc(s[k].condition ? `〔${s[k].condition}〕` : "")}${esc(s[k].info)}${s[k].turn ? `<span class="muted">（答對 ${esc(s[k].turn)} 題）</span>` : ""}</p>`).join("")}</div>`).join("");
  };
  main.oninput = (e) => { if (e.target.id === "cq") crystals(); else draw(); };
  main.onclick = (e) => { const d = e.target.dataset; if (d.in && picked.length < 6) picked.push(d.in); else if (d.out) picked.splice(Number(d.out), 1); else return; drawTeam(); };
  async function crystals() {
    let cat; $("cn").textContent = "讀取維基結晶清單…";
    try { cat = await fetchCrystalCatalog(); } catch (e) { $("cn").textContent = "維基結晶清單讀不到：" + e.message; return; }
    const m = matcher($("cq").value), hit = Object.entries(cat).filter(([n, c]) => m(n + " " + c.text)); $("cn").textContent = `${hit.length} 個${hit.length > LIMIT ? `，先列 ${LIMIT} 個` : ""}`;
    $("clist").innerHTML = hit.slice(0, LIMIT).map(([n, c]) => `<div class="item"><h3><a href="${esc(c.wiki)}" target="_blank" rel="noopener">${esc(n)}</a></h3> <span class="muted">Cost ${esc(c.cost)}</span><p>${esc(c.text)}</p></div>`).join("");
  }
  drawTeam(); draw();
}

// ---------- 題庫 ----------
async function quiz() {
  const L = [], add = (src, q, a, note = "") => L.push({ src, q, a, note, hay: plain(q + " " + a) }), miss = [];
  const file = async (p, f) => { try { await f(p); } catch { miss.push(p); } };
  await file("quiz-learned.jsonl", async (p) => { for (const r of await lines(AP + p)) add("自己答過", r.q, [r.a].flat().map((a) => (/^img:/.test(a) ? "（答案是圖片，只給程式比對）" : a)).join("、")); });
  await file("quiz-四選一.json", async (p) => { for (const [, g, q, a, n] of await json(AP + "data/" + p)) add("四選一", q, a, [g, n].filter(Boolean).join("・")); });
  await file("quiz-每日.json", async (p) => { for (const [, q, a] of await json(AP + "data/" + p)) add("每日", q, a); });
  await file("quiz-排序.json", async (p) => { for (const [, q, ...a] of await json(AP + "data/" + p)) add("排序", q, a.filter(Boolean).join(" → ")); });
  main.innerHTML = `<section><h2>題庫</h2><div class="row"><label class="q">題目或答案（空白分開＝都要有）<input id="q" placeholder="例：葉問 拳法"></label><label>來源<select id="src">${opt(count(L.map((x) => x.src)), "全部")}</select></label></div>
    ${miss.length ? `<p class="warn">少了 ${esc(miss.join("、"))}。執行 <code>node tools/autoplay/fetch-quiz.mjs</code> 從維基下載。</p>` : ""}<p id="n" class="muted" aria-live="polite"></p><div class="scroll" id="list"></div></section>`;
  const $ = (id) => document.getElementById(id);
  const draw = () => {
    const m = matcher($("q").value), hit = L.filter((x) => (!$("src").value || x.src === $("src").value) && m(x.hay));
    $("n").textContent = `${hit.length.toLocaleString()} 題${hit.length > LIMIT ? `，先列 ${LIMIT} 題` : ""}`;
    $("list").innerHTML = hit.slice(0, LIMIT).map((x) => `<div class="item">${esc(x.q)}<p><b>${esc(x.a)}</b>　<span class="muted">${esc(x.src)}${x.note ? "・" + esc(x.note) : ""}</span></p></div>`).join("");
  };
  main.oninput = draw; main.onclick = null; draw();
}

// ---------- 傷害試算 ----------
function calc() {
  const num = (id, label, v, extra = "") => `<label>${label}<input type="number" id="${id}" value="${v}" ${extra}></label>`;
  const attr = (id, label) => `<label>${label}<select id="${id}">${[..."火水雷光闇無"].map((a) => `<option>${a}</option>`).join("")}</select></label>`;
  main.innerHTML = `<section><h2>傷害試算</h2>
    <div class="row"><label>技能<select id="kind"><option value="AS">答題攻擊（AS）</option><option value="SS">特殊技能（SS）</option></select></label>${num("atk", "攻擊力（戰鬥中）", 20000)}${num("eff", "效果值合計", 500)}${num("chain", "連鎖", 10)}${num("hits", "連擊下數", 1, 'min="1"')}</div>
    <div class="row">${attr("attr", "攻擊屬性")}${attr("foe", "敵人屬性")}${num("mult", "其他倍率（相乘）", 1, 'step="0.1"')}${num("weaken", "敵人弱化 %", 0)}${num("reduce", "敵人減輕 %", 0)}${num("hp", "敵人 HP（可空）", "")}</div>
    <div id="out" aria-live="polite"></div>
    <p class="muted">AS＝攻擊力 ×（100＋效果值）% ×（1＋連鎖/100）× 屬性；SS＝攻擊力 × 效果值% × 屬性。屬性有利 ×1.5、火水雷不利 ×0.5，亂數 0.95～1.08。連擊把總效果平分到每一下。這是本專案在台版量到的公式（tools/MECHANICS.md）；要連隊伍、狀態一起算請用戰鬥模擬器。特效、複屬性與條件加成請先自己加進效果值或倍率。</p></section>`;
  const $ = (id) => document.getElementById(id), n = (id) => Number($(id).value) || 0, f = (x) => x.toLocaleString();
  const draw = () => {
    const h = Math.max(1, Math.floor(n("hits"))), d = damage({ kind: $("kind").value, atk: n("atk"), eff: n("eff"), chain: n("chain"), hits: h, attr: $("attr").value, foe: $("foe").value, mult: n("mult"), weaken: n("weaken"), reduce: n("reduce"), hp: n("hp") });
    const row = (name, x) => `<tr><td>${name}</td><td>${f(x.min)}</td><td><b>${f(x.avg)}</b></td><td>${f(x.max)}</td></tr>`;
    $("out").innerHTML = `<table><tr><th></th><th>最低</th><th>平均</th><th>最高</th></tr>${h > 1 ? row("每一下", d.hit) : ""}${row("合計", d.total)}</table><p>屬性倍率 ×${d.aff}${d.kills ? `。對這個敵人：<b class="${d.kills === "一定打死" ? "ok" : "warn"}">${d.kills}</b>，要穩定打死需要效果值 ${f(d.need)}` : ""}</p>`;
  };
  main.oninput = draw; main.onclick = null; draw();
}

// ---------- 關卡紀錄（stage.py） ----------
async function stages() {
  let runs = [];
  try { runs = [...(await text(AP + "data/stages/")).matchAll(/href="([^"/]+)\/"/g)].map((m) => decodeURIComponent(m[1])); } catch { /* 還沒有紀錄，或伺服器不列目錄 */ }
  const want = decodeURIComponent(location.hash.split("/")[1] || "") || runs[0];
  if (!runs.length) { main.innerHTML = `<section><h2>還沒有關卡紀錄</h2><p>在戰鬥的選題畫面執行：</p><pre>python tools/wiz.py stage act 關卡名 answer 1</pre></section>`; return; }
  const dir = `${AP}data/stages/${encodeURIComponent(want)}/`, S = await lines(dir + "states.jsonl").catch(() => []), R = await lines(dir + "results.jsonl").catch(() => []);
  const st = (L) => (L || []).map((x) => `<span class="tag">${esc(x.name || "不明狀態")}${x.value ? ` ${esc(x.value)}` : ""}${x.turns != null ? `・${x.turns} 回合` : ""}</span>`).join("");
  const li = (L) => (L?.length ? `<ul>${L.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "");
  main.innerHTML = `<section><h2>關卡紀錄</h2><div class="row"><label>紀錄<select id="run">${runs.map((r) => `<option ${r === want ? "selected" : ""}>${esc(r)}</option>`).join("")}</select></label><span class="muted">${S.length} 個狀態</span></div>
    ${S.map((s) => `<div class="turn"><a href="${dir}${String(s.n).padStart(3, "0")}.png" target="_blank"><img loading="lazy" src="${dir}${String(s.n).padStart(3, "0")}.png" alt="第 ${s.n} 個狀態的畫面"></a><div>
      <b>${esc({ before: "操作前", after: "操作後" }[s.label] || "")}　${esc(s.note || "")}</b> <span class="muted">${esc(s.t)}</span>
      <p>戰鬥 ${esc(s.quest?.battle || "—")}　連鎖 ${s.chain}　模式 ${esc(s.modes.join("、") || "一般")}　領域 ${st(s.field) || "無"}</p>
      <p class="muted">題板：${s.buttons.map((b) => esc([b.attr, b.genre, ...(b.bonus || [])].filter(Boolean).join("・"))).join("｜")}</p>
      <div class="scroll"><table><tr><th>敵人</th><th>屬性</th><th>HP</th><th>攻擊回合</th><th>狀態</th></tr>${s.enemies.map((e) => `<tr><td>${e.pos}. ${esc(e.name || "?")}</td><td>${esc(e.attr)}</td><td>${(e.hpRatio * 100).toFixed(1)}%</td><td>${e.turns ?? "?"}</td><td>${st(e.states) || "—"}</td></tr>`).join("")}</table></div>
      ${s.allies ? `<div class="scroll"><table><tr><th>精靈</th><th>HP</th><th>攻擊</th><th>SS 充能</th><th>狀態</th></tr>${Object.entries(s.allies).map(([n, a]) => `<tr><td>${a.pos ?? ""}. ${esc(n)}</td><td>${a.hp}/${a.maxHp}</td><td>${a.atk}</td><td>${a.charge ?? "—"}</td><td>${st(a.states) || "—"}</td></tr>`).join("")}${(s.down || []).map((i) => `<tr><td>${i}. 倒下</td><td colspan="4"></td></tr>`).join("")}</table></div>` : ""}
      ${s.changes?.length ? `<p><b>變化</b></p>${li(s.changes)}` : ""}${s.hits?.length ? `<p><b>這回合的傷害</b></p>${li(s.hits)}` : ""}</div></div>`).join("")}
    ${R.slice(-1).map((r) => `<div class="item"><b>通關成績</b><p>${Object.entries(r.score || {}).map(([k, v]) => `${esc(k)} ${esc(v)}`).join("　")}</p>${r.hits?.length ? `<p><b>最後一回合的傷害</b></p>${li(r.hits)}` : ""}</div>`).join("")}</section>`;
  main.onclick = null; main.oninput = (e) => { if (e.target.id === "run") location.hash = `stages/${encodeURIComponent(e.target.value)}`; };
}

// ---------- 外部工具 ----------
function links() {
  const G = [["隊伍與卡片", [["cardFinder：卡片搜尋與隊伍生成器", "https://nekowiztw.github.io/cardFinder/#/team/", "台版資料。它的隊伍連結可以直接貼進模擬器的「匯入隊伍」，模擬器匯出時也會附上連結。"], ["隊伍生成器使用說明（巴哈，5 樓）", "https://forum.gamer.com.tw/C.php?bsn=25730&snA=15296&tnum=5", ""]]],
    ["計算", [["GameWith 傷害計算器（日文）", "https://gamewith.jp/kuronekowiz/article/show/17381", "該站不允許自動擷取資料，所以只放連結。本頁的「傷害試算」用本專案自己量到的公式。"]]],
    ["攻略", [["巴哈：零世界的主宰攻略（這個工具箱參考的文章）", "https://forum.gamer.com.tw/C.php?bsn=25730&snA=16934&tnum=17", ""], ["GameWith 零世界的主宰攻略頁（日文）", "https://gamewith.jp/kuronekowiz/article/show/537437", ""], ["日版幻鬥戰資訊集中帖（巴哈）", "https://forum.gamer.com.tw/C.php?bsn=25730&snA=15835", ""], ["幻鬥戰攻略集中帖（巴哈）", "https://forum.gamer.com.tw/C.php?bsn=25730&snA=16681", ""], ["ふて猫：幻鬥戰 30 印 4 回合（日文）", "https://futenekoblog.com/gentousen-mugen-no-sho/123/", ""]]],
    ["資料來源", [["中文維基", "https://nekowiz.fandom.com/zh/", "卡片、技能、題庫都來自這裡（CC BY-SA）。"]]]];
  main.innerHTML = G.map(([h, L]) => `<section><h2>${h}</h2>${L.map(([n, u, d]) => `<div class="item"><a href="${u}" target="_blank" rel="noopener">${n}</a>${d ? `<p class="muted">${d}</p>` : ""}</div>`).join("")}</section>`).join("");
  main.oninput = main.onclick = null;
}

const PAGES = { cards, quiz, calc, stages, links };
async function go() {
  const k = location.hash.slice(1).split("/")[0], page = PAGES[k] ? k : "cards";
  for (const a of document.querySelectorAll("nav a")) a.toggleAttribute("aria-current", a.getAttribute("href") === "#" + page);
  main.oninput = main.onclick = null; await PAGES[page]();
}
addEventListener("hashchange", go); go();
