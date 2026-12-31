// 手順記法 ⇄ 結構化手順。
// 支援：
//   巴哈式  「隊伍組成」「1.3PSS、4PSS→答SP+7題」「R1 3TSS」「5-1王關」「王2」
//   ふて猫式「1.①→②→解答」
// 一回合 = { ss: [{pos, which?}], answer: {color?, colors?, sp?, target?, selfDmgPct?, implicit?} | null, notes: [] }

const CIRCLED = "①②③④⑤⑥";
const POS = { 中央: "中", 中間: "中", 中: "中", 左上: "左上", 右上: "右上", 左下: "左下", 右下: "右下", 左: "左", 右: "右" };
const COLORS = ["雷", "火", "水", "光", "闇", "ALL"];
// 回答類別（手順答題後面加 (文)，選填；沒標的題不算）：11 種——動＝動漫和遊戲、生＝生活常識、文＝文科、理＝理科、算＝計算、演＝演藝、國＝國語、運＝運動、時＝時事、英＝英語、特＝特殊問題類型（活動）
export const CATS = { 動漫和遊戲: "動", 生活常識: "生", 文科: "文", 理科: "理", 計算: "算", 演藝: "演", 國語: "國", 運動: "運", 時事: "時", 英語: "英", 特殊問題類型: "特", "特殊問題類型（活動）": "特", 活動: "特" };
const CAT_RE = /[（(]\s*(動漫和遊戲|生活常識|文科|理科|計算|演藝|國語|運動|時事|英語|特殊問題類型（活動）|特殊問題類型|活動|動|生|文|理|算|演|國|運|時|英|特)\s*[)）]/;

export function parseHands(text) { return parseStrategy(text).sections; }

// 整篇攻略：隊伍組成＋大結晶＋各戰手順
export function parseStrategy(text) {
  const team = [];
  let bigCrystal = null, inTeam = false;
  const rest = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^(隊伍(組成|編成)|デッキ|【精霊】)/.test(line)) { inTeam = true; rest.push(""); continue; }
    if (/^大結晶/.test(line)) { bigCrystal = line.replace(/^大結晶[:：\s]*/, "") || null; inTeam = false; rest.push(""); continue; }
    const m = inTeam ? line.match(/^(\d)\s*[.．、]\s*(.+)$/) : null;
    if (m) { team[Number(m[1]) - 1] = parseMember(m[2]); rest.push(""); continue; }
    if (inTeam && line && !line.startsWith("※")) inTeam = false;
    if (inTeam) { rest.push(""); continue; }
    rest.push(raw);
  }
  return { team, bigCrystal, sections: parseSections(rest.join("\n")) };
}

// 「地下番長 伊萊恩 九潛 (亞德維利塔斯, 增傷箭桶)」→ { text, pots, crystals, notes }
export function parseMember(s) {
  const notes = [];
  const body = s.replace(/※.*/, (x) => { notes.push(x); return ""; });
  const cr = body.match(/[（(]([^)）]*)[)）]/);
  const crystals = cr ? cr[1].split(/[,，、]/).map((x) => x.trim()).filter(Boolean) : [];
  const potMap = { 滿: 10, 十: 10, 九: 9, 八: 8, 七: 7, 六: 6, 五: 5 };
  const pm = body.match(/(滿|十|九|八|七|六|五|\d+)\s*(潛|覚)/);
  const pots = pm ? potMap[pm[1]] ?? Number(pm[1]) : 10;
  const text = body.replace(/[（(][^)）]*[)）]/, "").replace(/(滿|十|九|八|七|六|五|\d+)\s*(潛|覚)/, "").trim();
  return { text, pots, crystals, notes };
}

// 用名字對資料庫找卡：全名相同／互相包含／每個詞都出現在全名裡
const norm = (x) => x.replace(/[\s‧・·.＆&【】\[\]]/g, "");
export function matchCard(text, cards) {
  const t = norm(text);
  const list = Object.values(cards);
  return list.find((c) => norm(c.name) === t) ||
    list.find((c) => norm(c.name).includes(t) || t.includes(norm(c.name))) ||
    list.find((c) => {
      const parts = text.split(/\s+/).map(norm).filter((p) => p.length >= 2);
      return parts.length > 0 && parts.every((p) => norm(c.name).includes(p));
    }) || null;
}
export function matchCrystal(name, crystals) {
  const n = name.replace(/[【】\s]/g, "");
  return Object.keys(crystals).find((k) => k === n || k.includes(n) || n.includes(k)) || null;
}

function parseSections(text) {
  const sections = [];
  let cur = null;
  // line／first／last：段落標題與第一、最後一個回合在原文的行號（手順編輯器改寫時用）
  const header = (title, i) => { cur = { title: title.trim(), turns: [], notes: [], line: i }; sections.push(cur); };
  const turnAt = (n, body, i) => { cur.turns[n - 1] = parseTurn(body); cur.first ??= i; cur.last = i; };
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const t = line.match(/^(\d+)\s*[.．、:：]\s*(.+)$/);
    if (!t && /^(道中|隊伍|大結晶)/.test(line)) return;
    if (t && cur) return turnAt(Number(t[1]), t[2], i);
    if (/^(R\d|[【\[]?\d戰|第.戰|王|.*王關|.*Boss|.*ボス|【)/i.test(line)) return header(line, i);
    if (t && !cur) { header("（未命名）", null); return turnAt(Number(t[1]), t[2], i); }
    if (cur) cur.notes.push(line);
  });
  for (const s of sections) {
    // ふて猫式的回合數是整場接續編號（第 2 戰從「2.」開始）→ 去掉開頭的空位
    const first = s.turns.findIndex(Boolean);
    if (first > 0) { s.turns = s.turns.slice(first); s.renumbered = first; }
    s.turns = Array.from(s.turns, (x) => x || { ss: [], answer: { implicit: true }, notes: ["（缺這一回合）"] });
  }
  return sections.filter((s) => s.turns.length);
}

export function parseTurn(body) {
  const turn = { ss: [], answer: {}, notes: [] };
  body = body.replace(/※.*/, (x) => { turn.notes.push(x); return ""; });
  let answered = false;
  const segs = body.split(/→|->|⇒/).flatMap((s) => s.split(/[、,，]/)).map((s) => s.trim()).filter(Boolean);
  let ssSeg = -9; // 最近一個放 SS 的片段；緊接著的單獨數字「1PSS→3」＝那個 SS 指定的隊友位置（單體隊友 buff）
  for (const [si, seg] of segs.entries()) {
    let m;
    if (/^[1-6]$/.test(seg) && ssSeg === si - 1 && turn.ss.length) { turn.ss.at(-1).to = Number(seg); continue; }
    if ((m = seg.match(/^(\d)\s*P\s*(換幫手|吃蛋糕|換人|換回)$/i))) { turn.ss.push({ pos: Number(m[1]), swap: true }); continue; } // 蛋糕結晶：和候補互換（換上幫手／換回原本那位）
    if ((m = seg.match(/^(\d)\s*P\s*(?:資產魔法|資產)$/i))) { turn.ss.push({ pos: Number(m[1]), asset: true }); continue; } // 資產魔法：燈亮後由玩家選時機施放
    if ((m = seg.match(/^(\d)\s*P\s*單挑$/))) { turn.ss.push({ pos: Number(m[1]), asset: "單挑" }); continue; } // 潛能「單挑」：燈亮後由玩家選時機；指定對象用「集火X」
    if ((m = seg.match(/^(\d)\s*P\s*解除恐怖$/i))) { turn.ss.push({ pos: Number(m[1]), cleanse: true }); continue; } // 結晶「解除恐怖」：傳奇型態燈亮後由玩家選時機發動
    if ((m = seg.match(/^(\d)\s*P\s*(?:解除變身|變身|化龍)$/i))) { turn.ss.push({ pos: Number(m[1]), transform: true }); continue; } // 變身（已變身時＝解除）
    // 隨機效果的 SS：1PSS(連鎖)、1PSS2(中獎連鎖)、1PSS(連鎖5)；括號內＝[中獎|沒中獎]效果簡稱[數值]（減傷／充填／連鎖／攻擊／回復）
    if ((m = seg.match(/^(\d)\s*P\s*SS\s*([12])?\s*(?:[（(]\s*(大中獎|中獎|沒中獎)?\s*([^\d)）\s]+)\s*(\d+(?:\.\d+)?)?\s*[)）])?$/i))) { turn.ss.push({ pos: Number(m[1]), ...(m[2] ? { which: Number(m[2]) } : {}), ...(m[4] ? { rnd: { name: m[4], ...(m[3] === "中獎" ? { jack: true } : m[3] === "大中獎" ? { big: true } : m[3] ? { miss: true } : {}), ...(m[5] ? { value: Number(m[5]) } : {}) } } : {}) }); ssSeg = si; continue; }
    // 持續型隨機效果每回合的抽籤：抽(連鎖)、抽(中獎連鎖)、抽(連鎖5)（K8-7）
    if ((m = seg.match(/^抽\s*[（(]\s*(大中獎|中獎|沒中獎)?\s*([^\d)）\s]+)\s*(\d+(?:\.\d+)?)?\s*[)）]$/))) { turn.rnd = { name: m[2], ...(m[1] === "中獎" ? { jack: true } : m[1] === "大中獎" ? { big: true } : m[1] ? { miss: true } : {}), ...(m[3] ? { value: Number(m[3]) } : {}) }; continue; }
    if ([...seg].every((c) => CIRCLED.includes(c))) { for (const c of seg) turn.ss.push({ pos: CIRCLED.indexOf(c) + 1 }); ssSeg = si; continue; }
    let used = false;
    if ((m = seg.match(/SP\s*\+\s*(\d+)/i))) {
      answered = used = true; const n = Number(m[1]);
      Object.assign(turn.answer, { sp: n, ...(n >= 7 ? { color: "ALL", colors: 3 } : {}) });
    }
    if ((m = seg.match(/答\s*(雷|火|水|光|闇|ALL)/i))) {
      answered = used = true; const c = m[1].toUpperCase() === "ALL" ? "ALL" : m[1];
      Object.assign(turn.answer, { color: c, colors: c === "ALL" ? 6 : 1 });
    }
    if ((m = seg.match(/答\s*([2-5])\s*色/))) { answered = used = true; turn.answer.colors = Number(m[1]); } // 天然複色題（附帶爆擊）
    if (/答錯/.test(seg)) { answered = used = true; turn.answer.wrong = true; }
    if ((m = seg.match(CAT_RE))) { turn.answer.cat = CATS[m[1]] || m[1]; used = true; } // 答題類別：1P(文)、答水題(文)、答(理)
    if ((m = seg.match(/(\d+(?:\.\d+)?)\s*秒內/))) { turn.answer.time = Number(m[1]); used = true; }
    if ((m = seg.match(/AS\s*倍率\s*(\d+(?:\.\d+)?)/i))) { turn.answer.asMult = Number(m[1]); used = true; } // 知識驅動量表低：AS 倍率 0.75
    if (/慢答/.test(seg)) { turn.answer.time = 99; used = true; }
    if (/答\s*(轉換|變換)\s*題|答\s*SP\s*題/i.test(seg)) { answered = used = true; turn.answer.converted = true; } // 答轉換格（部分轉換盤面才有差）
    if ((m = seg.match(/自傷\s*(\d+)/))) { turn.answer.selfDmgPct = Number(m[1]); used = true; }
    if ((m = seg.match(/(集火|鎖定|對象|対象)\D*?(中央|中間|左上|右上|左下|右下|左|右|中)/))) { turn.answer.target = POS[m[2]]; used = true; }
    if (/答題|解答|^答$/.test(seg)) { answered = used = true; }
    if (!used) turn.notes.push(seg);
  }
  const act = turn.notes.find((n) => /^※實戰/.test(n));
  if (act) turn.actual = parseActual(act);
  if (!answered) turn.answer = { ...turn.answer, implicit: true }; // 沒寫答題：敵人還活著就照常答（顏色由盤面決定）
  return turn;
}

// 依任務挑段落：固定長度 nBattles，道中依序放前面，與任務名相符的王關放最後；缺的留 null
export function selectSections(sections, questKey, nBattles) {
  const tag = (questKey.match(/\d+-\d+/) || [""])[0];
  const isBoss = (s) => /王|Boss|ボス/i.test(s.title);
  const road = sections.filter((s) => !isBoss(s));
  const bosses = sections.filter(isBoss);
  const boss = bosses.find((s) => tag && s.title.includes(tag)) || (bosses.length === 1 ? bosses[0] : null);
  const out = Array.from({ length: nBattles }, (_, i) => road[i] || null);
  if (boss) out[nBattles - 1] = boss;
  else if (road.length >= nBattles) out[nBattles - 1] = road[nBattles - 1];
  return out;
}

export function formatTurn(t) {
  const ss = t.ss.map((s) => (s.swap ? `${s.pos}P換人` : s.asset ? `${s.pos}P${s.asset === true ? "資產魔法" : s.asset}` : s.cleanse ? `${s.pos}P解除恐怖` :s.transform ? `${s.pos}P變身` : `${s.pos}PSS${s.which ? s.which : ""}${s.rnd ? `(${s.rnd.big ? "大中獎" : s.rnd.jack ? "中獎" : s.rnd.miss ? "沒中獎" : ""}${s.rnd.name}${s.rnd.value ?? ""})` : ""}${s.to ? "→" + s.to : ""}`)).join("、");
  const a = t.answer;
  let ans = "";
  if (a && !a.implicit) {
    ans = a.wrong ? "答錯" : a.sp ? `答SP+${a.sp}題` : a.color ? `答${a.color}題` : a.colors > 1 ? `答${a.colors}色題` : a.converted ? "答轉換題" : "答題";
    if (a.selfDmgPct) ans += ` 自傷${a.selfDmgPct}`;
  }
  if (a?.cat) ans = (ans || "答題") + `(${a.cat})`;
  if (a?.asMult) ans = (ans || "答題") + ` AS倍率${a.asMult}`;
  if (a?.time != null) ans = [ans, a.time >= 99 ? "慢答" : `${a.time}秒內`].filter(Boolean).join(" ");
  const tgt = a && a.target ? `集火${a.target}` : "";
  const draw = t.rnd ? `抽(${t.rnd.big ? "大中獎" : t.rnd.jack ? "中獎" : t.rnd.miss ? "沒中獎" : ""}${t.rnd.name}${t.rnd.value ?? ""})` : "";
  const notes = (t.notes || []).filter((n) => !n.startsWith("※")).join("、");
  const tail = (t.notes || []).filter((n) => n.startsWith("※")).join(" ");
  return [notes, draw, tgt, ss, ans].filter(Boolean).join("→") + (tail ? " " + tail : "");
}
export { COLORS };

// 實戰紀錄：「※實戰 中=2200萬 左=0 純粹夢魔=755」→ { 中: 22000000, 左: 0, 純粹夢魔: 755 }（敵人用位置、我方用名字）
export function parseActual(seg) {
  const out = {};
  for (const m of seg.matchAll(/([^\s=＝]+)\s*[=＝]\s*(\d+(?:\.\d+)?)(萬)?/g)) out[m[1]] = Math.round(Number(m[2]) * (m[3] ? 1e4 : 1));
  return out;
}
export const formatActual = (o) => "※實戰 " + Object.entries(o).map(([k, v]) => `${k}=${v >= 1e4 ? +(v / 1e4).toFixed(1) + "萬" : v}`).join(" ");

// 把某一段的回合換成新的（保留標題、隊伍組成與其他段落）；sec＝parseStrategy 的段落，沒有就在最後加一段 title
export function replaceSectionTurns(text, sec, turns, title) {
  const lines = text.split(/\r?\n/);
  const body = turns.map((t, i) => `${i + 1}.${formatTurn(t) || "答題"}`); // 空回合寫「答題」，不然讀回來會變成缺回合
  if (sec && sec.first != null) { lines.splice(sec.first, sec.last - sec.first + 1, ...body); return lines.join("\n"); }
  if (sec && sec.line != null) { lines.splice(sec.line + 1, 0, ...body); return lines.join("\n"); }
  return [...lines, ...(lines.at(-1)?.trim() ? [""] : []), title, ...body].join("\n");
}
