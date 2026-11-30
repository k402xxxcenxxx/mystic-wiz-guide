// 手順記法 ⇄ 結構化手順。
// 支援：
//   巴哈式  「隊伍組成」「1.3PSS、4PSS→答SP+7題」「R1 3TSS」「5-1王關」「王2」
//   ふて猫式「1.①→②→解答」
// 一回合 = { ss: [{pos, which?}], answer: {color?, colors?, sp?, target?, selfDmgPct?, implicit?} | null, notes: [] }

const CIRCLED = "①②③④⑤⑥";
const POS = { 中央: "中", 中間: "中", 中: "中", 左上: "左上", 右上: "右上", 左下: "左下", 右下: "右下", 左: "左", 右: "右" };
const COLORS = ["雷", "火", "水", "光", "闇", "ALL"];

export function parseHands(text) { return parseStrategy(text).sections; }

// 整篇攻略：隊伍組成＋大結晶＋各戰手順
export function parseStrategy(text) {
  const team = [];
  let bigCrystal = null, inTeam = false;
  const rest = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^(隊伍(組成|編成)|デッキ|【精霊】)/.test(line)) { inTeam = true; continue; }
    if (/^大結晶/.test(line)) { bigCrystal = line.replace(/^大結晶[:：\s]*/, "") || null; inTeam = false; continue; }
    const m = inTeam ? line.match(/^(\d)\s*[.．、]\s*(.+)$/) : null;
    if (m) { team[Number(m[1]) - 1] = parseMember(m[2]); continue; }
    if (inTeam && line && !line.startsWith("※")) inTeam = false;
    if (inTeam) continue;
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
  const header = (title) => { cur = { title: title.trim(), turns: [], notes: [] }; sections.push(cur); };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const t = line.match(/^(\d+)\s*[.．、:：]\s*(.+)$/);
    if (!t && /^(道中|隊伍|大結晶)/.test(line)) continue;
    if (t && cur) { cur.turns[Number(t[1]) - 1] = parseTurn(t[2]); continue; }
    if (/^(R\d|[【\[]?\d戰|第.戰|王|.*王關|.*Boss|.*ボス|【)/i.test(line)) { header(line); continue; }
    if (t && !cur) { header("（未命名）"); cur.turns[Number(t[1]) - 1] = parseTurn(t[2]); continue; }
    if (cur) cur.notes.push(line);
  }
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
  for (const seg of segs) {
    let m;
    if ((m = seg.match(/^(\d)\s*P\s*SS\s*([12])?$/i))) { turn.ss.push({ pos: Number(m[1]), ...(m[2] ? { which: Number(m[2]) } : {}) }); continue; }
    if ([...seg].every((c) => CIRCLED.includes(c))) { for (const c of seg) turn.ss.push({ pos: CIRCLED.indexOf(c) + 1 }); continue; }
    let used = false;
    if ((m = seg.match(/SP\s*\+\s*(\d+)/i))) {
      answered = used = true; const n = Number(m[1]);
      Object.assign(turn.answer, { sp: n, ...(n >= 7 ? { color: "ALL", colors: 3 } : {}) });
    }
    if ((m = seg.match(/答\s*(雷|火|水|光|闇|ALL)/i))) {
      answered = used = true; const c = m[1].toUpperCase() === "ALL" ? "ALL" : m[1];
      Object.assign(turn.answer, { color: c, colors: c === "ALL" ? 6 : 1 });
    }
    if (/答\s*(轉換|變換)\s*題|答\s*SP\s*題/i.test(seg)) { answered = used = true; turn.answer.converted = true; } // 答轉換格（部分轉換盤面才有差）
    if ((m = seg.match(/自傷\s*(\d+)/))) { turn.answer.selfDmgPct = Number(m[1]); used = true; }
    if ((m = seg.match(/(集火|鎖定|對象|対象)\D*?(中央|中間|左上|右上|左下|右下|左|右|中)/))) { turn.answer.target = POS[m[2]]; used = true; }
    if (/答題|解答|^答$/.test(seg)) { answered = used = true; }
    if (!used) turn.notes.push(seg);
  }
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
  const ss = t.ss.map((s) => `${s.pos}PSS${s.which ? s.which : ""}`).join("、");
  const a = t.answer;
  let ans = "";
  if (a && !a.implicit) {
    ans = a.sp ? `答SP+${a.sp}題` : a.color ? `答${a.color}題` : a.converted ? "答轉換題" : "答題";
    if (a.selfDmgPct) ans += ` 自傷${a.selfDmgPct}`;
  }
  const tgt = a && a.target ? `集火${a.target}` : "";
  const notes = (t.notes || []).filter((n) => !n.startsWith("※")).join("、");
  const tail = (t.notes || []).filter((n) => n.startsWith("※")).join(" ");
  return [notes, tgt, ss, ans].filter(Boolean).join("→") + (tail ? " " + tail : "");
}
export { COLORS };
