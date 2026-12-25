// 直接從中文維基（MediaWiki API，origin=* 匿名跨網域讀取）抓卡片與潛在結晶。只在瀏覽器用（需要 DOMParser）。
// 一次只讀使用者選的那張卡；結果存在 localStorage，7 天內不重抓。
import { parsePotential, parseLCondition } from "./potfx.js";
import { parseSS, parseAS } from "./skillfx.js";
import { parseStagePage, enemyIds, cardDataInfo } from "./stagewiki.js";

const API = "https://nekowiz.fandom.com/zh/api.php";
export const WIKI = "https://nekowiz.fandom.com/zh/wiki/";
const TTL = 7 * 24 * 3600 * 1000;
const ATTRS = ["火", "水", "雷", "光", "闇"];

async function api(params) {
  const r = await fetch(API + "?" + new URLSearchParams({ ...params, format: "json", origin: "*" }));
  if (!r.ok) throw new Error(`維基回應 ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(`維基：${j.error.info}`);
  return j;
}
function cached(key, fn) {
  try {
    const hit = JSON.parse(localStorage.getItem(key) || "null");
    if (hit && Date.now() - hit.t < TTL) return Promise.resolve(hit.v);
  } catch { /* 快取壞了就重抓 */ }
  return fn().then((v) => { try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), v })); } catch { /* 滿了就算了 */ } return v; });
}
async function parsePage(page) {
  const j = await api({ action: "parse", page, prop: "text|categories", redirects: 1 });
  const doc = new DOMParser().parseFromString(j.parse.text["*"], "text/html");
  return { title: j.parse.title, doc, cats: j.parse.categories.map((c) => c["*"]) };
}
// 維基把完整說明放在 .hidden 裡重複一次，讀之前先拿掉
const txt = (el) => {
  if (!el) return "";
  const c = el.cloneNode(true);
  c.querySelectorAll(".hidden").forEach((h) => h.remove());
  return c.textContent.replace(/\s+/g, " ").trim();
};
const first = (doc, sel) => doc.querySelector(sel);
const imgSrc = (el) => (el ? el.getAttribute("data-src") || el.getAttribute("src") : null);
// 潛能條目＋圖示
const potList = (doc, opts) => [...doc.querySelectorAll(".cardBoxSenzaiDetailFrame")].map((fr) => ({
  ...parsePotential(fr.querySelector(".cardBoxSenzaiDetailFrameDescription")?.textContent.trim() || "", opts),
  icon: imgSrc(fr.querySelector(".cardBoxSenzaiDetailFrameIcon img")),
}));

// 卡名／編號搜尋 → [{ id, name, title }]
export async function searchCards(q) {
  q = q.trim();
  if (!q) return [];
  if (/^\d+$/.test(q)) return [{ id: Number(q), name: `No.${q}`, title: `卡片資料/${q}` }];
  const j = await api({ action: "query", list: "search", srsearch: q, srlimit: 30 });
  return j.query.search
    .map((x) => x.title.match(/^卡片資料\/(\d+)-(.+)$/))
    .filter(Boolean)
    .map((m) => ({ id: Number(m[1]), name: m[2], title: m[0] }));
}

function skillBlock(doc, ...classes) {
  const box = classes.map((c) => first(doc, c)).find(Boolean);
  if (!box) return null;
  const name = txt(box.querySelector(".cardBoxSName"));
  const desc = txt(box.querySelector(".cardBoxSDescription"));
  const cd = name.match(/CD:\s*(\d+)/);
  return { name: name.replace(/\s*\(CD:\s*\d+\)/, ""), cd: cd ? Number(cd[1]) : undefined, text: desc || txt(box) };
}

// 一張卡：一般頁＋傳奇型態頁 → 跟 cards.json 同格式（技能只有文字，fx 留空，由模擬器標成「未建模」）
export function fetchCard(id) {
  return cached(`wiki:card:v4:${id}`, async () => {
    const p = await parsePage(`卡片資料/${id}`);
    const d = p.doc;
    const attr = [];
    for (const c of p.cats) {
      const main = c.match(/^(火|水|雷|光|闇)屬性$/);
      if (main && !attr.length) attr.push(main[1]);
      const sub = c.match(/^(火|水|雷|光|闇)屬性\/複屬性【(.)】$/);
      if (sub) { if (!attr.length) attr.push(sub[1]); attr[1] = sub[2]; }
    }
    const num = (sel) => Number((txt(first(d, sel)).match(/\d+/) || [0])[0]);
    const as1 = skillBlock(d, ".cardBoxAS"), ss1 = skillBlock(d, ".cardBoxSS"), ex = skillBlock(d, ".cardBoxEXAS");
    const exText = ex ? ex.name + " " + ex.text : "";
    const card = {
      id, source: "wiki", wiki: WIKI + encodeURI(p.title),
      name: txt(first(d, ".cardBoxName")), attr: attr.filter((a) => ATTRS.includes(a)),
      race: txt(first(d, ".cardBoxBreed")).replace(/^種族:\s*/, ""), cost: num(".cardBoxCost"),
      base: { hp: num(".cardBoxDetail .hp"), atk: num(".cardBoxDetail .atk") },
      lCondition: exText ? parseLCondition(exText) : null,
      lConditionText: exText.replace(/【傳奇型態條件】/, "").trim() || "（維基沒寫，視為只看 SS2 充能）",
      as1: as1 && { name: as1.name, text: as1.text, fx: [] },
      ss1: ss1 && { name: ss1.name, cd: ss1.cd, text: ss1.text, fx: [] },
      img: imgSrc(first(d, ".cardBoxPic img")),
      potentials: potList(d),
      skillCats: p.cats.filter((c) => /^(答題技能|特殊技能)\//.test(c)),
    };
    card.short = card.name.split(/\s+/).pop();
    if (p.cats.includes("L") || p.cats.includes("LtoL")) { // LtoL 卡（例：普莉菲卡）分類是「LtoL」，一樣有傳奇型態頁
      try {
        const L = await parsePage(`卡片資料/${id}/L`);
        const as2 = skillBlock(L.doc, ".cardBoxAS2", ".cardBoxAS"), ss2 = skillBlock(L.doc, ".cardBoxSS2", ".cardBoxSS"), exL = skillBlock(L.doc, ".cardBoxEXAS2", ".cardBoxEXAS");
        card.as2 = as2 && { name: as2.name, text: as2.text, exText: exL ? exL.text : "", fx: [] };
        card.ss2 = ss2 && { name: ss2.name, cd: ss2.cd, text: ss2.text, fx: [] };
        card.lPotentials = potList(L.doc, { isL: true });
        card.imgL = imgSrc(first(L.doc, ".cardBoxPic img"));
        card.skillCats.push(...L.cats.filter((c) => /^(答題技能2|特殊技能2)\//.test(c)));
      } catch (e) { card.warn = "傳奇型態頁讀不到：" + e.message; }
    }
    // 變身／化龍：變身後的卡是另一頁「卡片資料/<id>-2」（含 /L），存成 card.form2（引擎 NP變身換成它）
    if (!/-2$/.test(String(id)) && (card.lPotentials || []).some((p) => p.fx?.some((f) => f.type === "transform"))) {
      try { card.form2 = await fetchCard(`${id}-2`); } catch (e) { card.warn = [card.warn, "變身後的卡片頁讀不到：" + e.message].filter(Boolean).join("；"); }
    }
    return card;
  }).then(modelSkills);
}

// 技能原文 → 效果（每次讀都重新解析，快取裡的舊卡也吃得到新規則）。類型取自維基分類「特殊技能/…」「特殊技能2/…」
export function modelSkills(card) {
  const catOf = (prefix) => (card.skillCats || []).find((c) => c.startsWith(prefix + "/"))?.slice(prefix.length + 1) || "";
  for (const [k, prefix, parse] of [["ss1", "特殊技能", parseSS], ["ss2", "特殊技能2", parseSS], ["as1", "答題技能", parseAS], ["as2", "答題技能2", parseAS]]) {
    const sk = card[k];
    if (!sk || !sk.text) continue;
    sk.type = catOf(prefix) || sk.type || ""; // wiki-card.js 建的卡沒有 skillCats，類型寫在技能上
    if (sk.type === "無" || /^(答題技能|特殊技能)：無$/.test(sk.text)) { delete card[k]; continue; } // 這張卡沒有這個技能
    const r = parse(sk.text, { type: sk.type });
    sk.fx = r.fx; sk.parse = { status: r.status, rest: r.rest, note: r.note, ...(r.supplement && { supplement: true }) };
  }
  if (card.form2) modelSkills(card.form2);
  // 維基卡的潛能也每次重新解析（快取或匯出的舊卡吃得到新規則）；手建卡的潛能是人工寫的 fx，不動
  if (card.source === "wiki" && card.lConditionText) card.lCondition = parseLCondition(card.lConditionText); // 條件文字也每次重新解析（快取的舊卡吃得到新寫法）
  if (card.source === "wiki") for (const [k, isL] of [["potentials", false], ["lPotentials", true]]) if (card[k]) card[k] = card[k].map((p) => (p.text ? { ...parsePotential(p.text, { isL, cardId: card.id }), icon: p.icon } : p));
  return card;
}

// 潛在結晶清單（維基「潛在結晶/…」各頁的表格）→ { 名稱: { text, cost, fx, applied, label, wiki } }
const CRYSTAL_PAGES = ["一般", "任務", "任務2", "任務3", "任務4", "任務5", "任務6", "任務7", "儲值", "儲值2", "儲值3", "儲值4"];
export function fetchCrystalCatalog() {
  return cached("wiki:crystals:v2", async () => {
    const out = {};
    for (const pg of CRYSTAL_PAGES) {
      let p;
      try { p = await parsePage(`潛在結晶/${pg}`); } catch { continue; }
      for (const tr of p.doc.querySelectorAll("table tr")) {
        const td = [...tr.querySelectorAll("td")];
        const link = tr.querySelector("a[title^='卡片資料/']");
        if (!link) continue;
        const name = txt(link);
        const text = td.map(txt).filter((t) => t.includes("：")).sort((a, b) => b.length - a.length)[0];
        if (!name || !text) continue;
        const costCell = td.map(txt).find((t) => /^[+-]?\d+$/.test(t));
        out[name] = { ...parsePotential(text), cost: costCell || "", icon: imgSrc(tr.querySelector("img")), wiki: link ? WIKI + encodeURI(link.getAttribute("title")) : WIKI + "潛在結晶/" + pg, page: pg };
      }
    }
    return out;
  });
}

// 關卡資訊頁（標題或網址）→ 關卡 JSON 初稿；敵人屬性／種族從 Template:Card/Data/<id> 查
export async function fetchStage(input) {
  const title = decodeURIComponent((input.match(/\/wiki\/([^?#]+)/) || [, input])[1]).replace(/_/g, " ").trim();
  const j = await api({ action: "parse", page: title, prop: "wikitext", redirects: 1, formatversion: 2 });
  const text = j.parse.wikitext, cards = {};
  const ids = enemyIds(text);
  for (let i = 0; i < ids.length; i += 50) {
    const q = await api({ action: "query", prop: "revisions", rvprop: "content", rvslots: "main", formatversion: 2, titles: ids.slice(i, i + 50).map((id) => "Template:Card/Data/" + id).join("|") });
    for (const pg of q.query.pages) if (pg.revisions) cards[pg.title.replace(/^[^:]+:Card\/Data\//, "")] = cardDataInfo(pg.revisions[0].slots.main.content);
  }
  return parseStagePage(text, j.parse.title, cards);
}
