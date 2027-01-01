// 維基「活動任務/…/關卡資訊」的原始碼（wikitext）→ 模擬器的關卡 JSON 初稿；以及關卡編輯器用的行動文字格式。
// 純字串處理，node 與瀏覽器共用。維基寫法：{{關卡數據/卡片|round=1|id=…|hp=…|attack=…|attack_target=all|cd=1{{初始CD|1}}|note={{Monster/Skill|…}}行動順序文字}}

// ---------- 模板解析 ----------
// 從 i（指向 "{{"）讀一個模板，回傳 { name, pos:[], named:{}, end }
function readTemplate(s, i) {
  let depth = 0, j = i, parts = [], cur = "", link = 0;
  for (; j < s.length; j++) {
    if (s.startsWith("{{", j)) { depth++; if (depth > 1) cur += "{{"; j++; continue; }
    if (s.startsWith("}}", j)) { depth--; if (depth === 0) break; cur += "}}"; j++; continue; }
    if (s.startsWith("[[", j)) { link++; cur += "[["; j++; continue; }
    if (s.startsWith("]]", j)) { link--; cur += "]]"; j++; continue; }
    if (s[j] === "|" && depth === 1 && !link) { parts.push(cur); cur = ""; continue; }
    cur += s[j];
  }
  parts.push(cur);
  const [name, ...args] = parts;
  const pos = [], named = {};
  for (const a of args) { const m = a.match(/^\s*([\w一-鿿]+)\s*=([\s\S]*)$/); if (m && !a.trimStart().startsWith("{{")) named[m[1]] = m[2].trim(); else pos.push(a.trim()); }
  return { name: name.trim(), pos, named, end: j + 2 };
}
// 頂層模板與模板之間的文字
export function templates(s) {
  const out = []; let text = "";
  for (let i = 0; i < s.length;) {
    if (s.startsWith("{{", i)) { const t = readTemplate(s, i); out.push(t); i = t.end; } else { text += s[i++]; }
  }
  return { list: out, text: text.replace(/<br\s*\/?>/g, "").trim() };
}

// ---------- 招式 → 引擎行動 ----------
const num = (x) => { const m = String(x ?? "").replace(/,/g, "").match(/-?\d+(\.\d+)?/); return m ? Number(m[0]) : null; };
const ATTRS = ["火", "水", "雷", "光", "闇"];
export const NOTURN = 99; // 敵技沒寫回合數：預設 99 回合（玩家確認）
const targetsOf = (t) => (num(t) >= 5 || t === "all" ? null : num(t) || 1); // null＝全體
// 維基招式（Monster/Skill）→ 引擎行動；沒對應的寫成 note，模擬時會列「未模擬」
// 維基 aim：maxhp／minhp，或單一屬性字（shortcut: 維基 aim 的屬性寫法沒範例，當主屬性；複屬性用 "sub光"）
const AIMED = new Set(["attack", "pierceAttack", "seal", "ssSteal", "crystalSteal"]);
export function skillToAction(t, ctx = {}) {
  const a = skillToAction0(t, ctx), m = String(t.named.aim ?? "").trim(), sub = m.match(/^sub[:=]?(.)$/i);
  const aim = /^(max|min)hp$/i.test(m) ? m.toLowerCase() : sub ? { sub: sub[1] } : ATTRS.includes(m) ? { attr: m } : null;
  return aim && AIMED.has(a.type) ? { ...a, aim } : a;
}
function skillToAction0(t, ctx = {}) {
  const [a1, a2] = t.pos, n = t.named, name = t.pos.length ? a1 : "";
  const turns = num(n.buff_round);
  const note = (text) => ({ type: "note", text: text || wikiSkillText(t) });
  const all5 = n.target !== undefined && targetsOf(n.target) === null, atk0 = (x) => (ATTRS.includes(x) ? [x] : [...String(x ?? "")].filter((c) => ATTRS.includes(c) || c === "無"));
  const res = name.match(/^(AS|SS)(?:耐性|抗性)＆(AS|SS)弱(?:體)?化$/); // shortcut: 位置參數順序（輕減率、弱體化率）是猜的，沒對過維基原文
  if (res) return { type: res[1] === "SS" ? "ssResist" : "asResist", rate: num(a2) ?? 0, weak: num(t.pos[2]) ?? 0, ...(turns ? { turns } : {}), ...(all5 ? { all: true } : {}) };
  const sh = name.match(/^(單體)?(破)?(三屬|全屬|[火水雷光闇]+)盾$/); // X盾：敵方減輕該屬性傷害（單體＝自身、否則敵全體）；破X盾：我方受到該屬性傷害提升（Template:Monster/SkillData）。值寫「25%」，「?%」＝不明→備註
  if (sh) {
    const rate = num(a2), attrs = sh[3] === "全屬" ? null : sh[3] === "三屬" ? ["火", "水", "雷"] : [...sh[3]];
    if (rate == null) return note();
    return sh[2] ? { type: "allyWeaken", rate, ...(attrs ? { attrs } : {}), ...(turns ? { turns } : {}) } : { type: "defense", rate, ...(attrs ? { attrs } : {}), ...(turns ? { turns } : {}), ...(sh[1] ? {} : { all: true }) };
  }
  switch (name) {
    case "AS弱化領域": case "SS弱化領域": return { type: name[0] === "A" ? "asDomain" : "ssDomain", attr: ATTRS.includes(a2) ? a2 : "all", value: Math.abs(num(t.pos[2]) ?? 0), ...(turns ? { turns } : {}), ...(all5 ? { all: true } : {}) }; // shortcut: 位置參數（屬性、效果值）是猜的
    case "能力數值重置": return { type: "statReset", ...(all5 ? { all: true } : {}) };
    case "復甦": return { type: "resurrect", pct: num(a2) ?? 100, ...(num(t.pos[2]) ? { max: num(t.pos[2]) } : {}) }; // shortcut: 位置參數（回復%、每回合次數）是猜的
    case "防禦": case "單體防禦": case "反擊防禦": { const at = atk0(a2), rate = num(at.length ? t.pos[2] : a2) ?? 0; return { type: "defense", rate, ...(name === "反擊防禦" ? { phys: true } : at.length ? { attrs: at } : {}), ...(turns ? { turns } : {}), ...(name === "防禦" && all5 ? { all: true } : {}) }; } // shortcut: 位置參數猜的；「防禦」只有 target=5 才當全體
    case "屬性結界": case "屬性多重結界": return { type: "barrier", mode: name === "屬性結界" ? "amount" : "layers", value: num(t.pos[2]) ?? 1, ...(atk0(a2).length ? { attrs: atk0(a2) } : {}), ...(all5 || n.target === undefined ? {} : { target: "self" }) };
    case "物理反擊": case "反擊": return { type: "asCounter", dmg: num(n.attack) ?? ctx.attack ?? 0, ...(turns ? { turns } : {}) };
    case "多重式物理反擊": case "多重反擊": return { type: "asCounterMulti", dmg: num(n.attack) ?? ctx.attack ?? 0, ...(turns ? { turns } : {}) };
    case "連擊": return { type: "attack", dmg: num(n.attack) ?? ctx.attack ?? 0, hits: num(n.atks) || 1, ...(targetsOf(n.target) ? { targets: targetsOf(n.target) } : { all: true }) };
    case "全體中毒": case "中毒": return { type: "allyPoison", value: num(a2) ?? 0, ...(turns ? { turns } : {}) };
    case "鐵壁防禦": return { type: "ironwall" };
    case "黃金鐵壁": return { type: "ironwall", gold: true };
    case "全體鐵壁防禦": return { type: "ironwall", all: true };
    case "比例攻擊": return { type: "ratioAttack", pct: num(a2) ?? 0 };
    case "技能釋放": return { type: "skillDischarge", ...(num(a2) ? { value: num(a2) } : {}) };
    case "技能封印": case "特殊技能封印": case "封印": case "答題技能封印": return { type: "seal", ...(name === "封印" ? {} : { what: name === "答題技能封印" ? "as" : "ss" }), turns: turns || NOTURN, ...(targetsOf(n.target) ? { targets: targetsOf(n.target) } : {}) };
    case "強制進行": case "強制前進": return { type: "forceAdvance", turns: num(a2) ?? turns ?? 1 };
    case "死亡秒針": return { type: "deathClock", turns: turns ?? num(a2) ?? NOTURN, ...(targetsOf(n.target) ? { targets: targetsOf(n.target) } : {}) };
    case "時間跳躍": return { type: "timeJump", turns: num(a2) ?? turns ?? 1 }; // shortcut: 不知道維基怎麼寫要推進哪幾種，一律全部 5 種
    case "回復翻轉": case "回復反轉": return { type: "healReverse" };
    case "恐怖": { // shortcut: 欄位猜的（屬性寫在位置參數、答題／特殊、hp 門檻），維基有實例再對
      const at = t.pos.slice(1).filter((x) => ATTRS.includes(x)), as = t.pos.some((x) => /答題|AS/i.test(x)), ss = t.pos.some((x) => /特殊|SS/i.test(x));
      return as || ss ? { type: "fear", seal: as ? "as" : "ss", ...(at.length ? { attrs: at } : {}), ...(num(n.hp) != null ? { hpBelow: num(n.hp) } : {}) } : note();
    }
    case "詛咒": case "詛咒【能力數值】": case "詛咒【解除效果】": return { type: "curse", ...(name === "詛咒" ? {} : { mode: name.includes("能力") ? "stat" : "dispel" }), ...(name.includes("解除") ? {} : { statDown: num(a2) ?? num(n.hp) ?? num(n.atk) ?? 0 }) };
    case "反轉屬性": return { type: "swapAttr", ...(turns ? { turns } : {}) };
    case "重新開始": return { type: "restart" };
    case "恐慌吶喊": return { type: "panicShout", ...(turns ? { turns } : {}) };
    case "反轉法則【數值】": case "法則反轉【能力數值】": case "法則反轉【數值】": return { type: "lawReverse", what: "stat", ...(turns ? { turns } : {}) };
    case "法則反轉【連鎖】": case "法則反轉連鎖": return { type: "lawReverse", what: "chain", ...(turns ? { turns } : {}) };
    case "技能反擊": { const back = templates(a2 || "").list[0]; return { type: "reflect", ...(back ? { action: skillToAction(back, ctx) } : {}) }; }
    case "蘇生": return { type: "reviveAll", pct: num(a2) ?? 100 };
    case "全體防護牆": case "防護牆": return { type: "barrier", mode: "amount", value: num(a2) ?? 0, attrs: ["任"], ...(name === "防護牆" ? { target: "self" } : {}) };
    case "全體多層防護": case "多層防護": return { type: "barrier", mode: "layers", value: num(a2) ?? 1, ...(name === "多層防護" ? { target: "self" } : {}) };
    case "阻隔": case "全體阻隔": return { type: "damageBlock", value: num(n.const ?? a2) ?? 0, ...(name === "全體阻隔" ? { all: true } : {}), ...(turns ? { turns } : {}) };
    case "屬性特效": return { type: "attackAll", dmg: num(t.pos[2]) ?? 0, note: `${a2}屬性特效` }; // shortcut: 當成全體攻擊（對該屬性的加倍沒算），要精準再加屬性判斷
    case "變換問題類型": { const at = [a2, t.pos[2], t.pos[3]].filter((x) => ATTRS.includes(x)), self = String(t.pos.slice(1).join(" ")).match(/自傷\D*(\d+)/); return at.length || /^(ALL|全)/i.test(a2 || "") ? { type: "panelChange", colors: at.length ? at : "ALL", ...(turns ? { turns } : {}), ...(self ? { selfDmgPct: Number(self[1]) } : {}) } : note(); } // shortcut: 「全屬性＋自傷 N」的維基寫法沒實例，猜 a2＝ALL／全、自傷 N 寫在位置參數；對不上用編輯器改
    // --- e3 批：分裂／蓄力／亡者的怨念／盜取／貫穿防禦攻擊／奪取結晶／AS 特殊變化／類型變化／反轉力場／暴亂／AD。參數名多半是猜的（維基沒範例），對不上就用編輯器改
    case "分裂": return { type: "split", ...(num(n.hp) ? { hp: num(n.hp) } : {}) };
    case "蓄力": return { type: "charge", mult: num(a2) ?? 200 };
    case "亡者的怨念": return { type: "attackAll", dmg: num(n.attack) ?? ctx.attack ?? 0, ...(num(n.dead_up ?? a2) ? { perDead: num(n.dead_up ?? a2) } : {}) }; // shortcut: 每倒一隻 +N 的參數位置是猜的；單體版沒有
    case "逃走": return { type: "escape", ...(num(n.hp) != null ? { hpBelow: num(n.hp) } : {}) }; // shortcut: 「HP 低於 N% 逃走」的維基寫法沒實例，猜 hp=N%
    case "殘滅大魔術": return num(n.attack) ? { type: "allyDot", dmg: num(n.attack), ...(num(n.atk2) && num(n.atk2) !== num(n.attack) ? { dot: num(n.atk2) } : {}), ...(ATTRS.includes(a2) ? { attr: a2 } : {}), ...(turns ? { turns } : {}) } : note(); // 屬性＝位置參數（沒寫＝施放者主屬性）；attack＝首次與持續傷害，atk2＝持續傷害（有寫才不同）
    case "挑釁": return { type: "taunt", ...(turns ? { turns } : {}) };
    case "連鎖解除": return { type: "chainReset" };
    case "減少連鎖": return num(a2) ? { type: "chainDown", value: num(a2) } : note(); // 「減少連鎖|?」＝不明→備註
    case "連鎖數封印": return { type: "chainLock", ...(turns ? { turns } : {}) };
    case "屬性吸收": case "全體屬性吸收": { const pct = num(t.pos[2]); return pct == null ? note() : { type: "absorb", pct, ...(ATTRS.includes(a2) ? { attrs: [a2] } : {}), ...(turns ? { turns } : {}), ...(name === "全體屬性吸收" ? { all: true } : {}) }; } // 「全」＝全屬性
    case "屬性弱化": return num(t.pos[2]) == null ? note() : { type: "allyWeaken", rate: num(t.pos[2]), ...(ATTRS.includes(a2) ? { attrs: [a2] } : {}), ...(turns ? { turns } : {}) };
    case "準備逃走": return { type: "escape", turns: turns ?? num(a2) ?? 1 };
    case "盜取": return { type: "ssSteal", dmg: num(n.attack) ?? ctx.attack ?? 0, ...tgtOf(n) };
    case "貫穿防禦攻擊": return targetsOf(n.target) || !n.target ? { type: "pierceAttack", dmg: num(n.attack) ?? ctx.attack ?? 0, ...(num(n.atks) > 1 ? { hits: num(n.atks) } : {}), ...(targetsOf(n.target) > 1 ? { targets: targetsOf(n.target) } : {}) } : { type: "pierceAttackAll", dmg: num(n.attack) ?? ctx.attack ?? 0 };
    case "強制奪取潛在結晶": return { type: "crystalSteal", dmg: num(n.attack) ?? ctx.attack ?? 0, count: num(a2) || 1, ...tgtOf(n) };
    case "AS特殊變化": { // 位置參數每項像「3秒以上：傷害降低（效果值：500）」；shortcut: 維基實際寫法沒實例，對不上的項目略過，要在編輯器補「4秒:傷害-100」
      const TIER = [[/傷害降低/, "effDown"], [/複屬性封印/, "subSeal"], [/減少連鎖/, "chainDown"], [/消耗HP/, "hpPct"]];
      const tiers = t.pos.slice(1).map((x) => { const m = String(x).match(/(\d+)\s*秒以上\s*[：:]?\s*([^（(]*)(?:[（(]效果值[：:]?\s*(\d+))?/), k = m && TIER.find(([re]) => re.test(m[2])); return k ? { sec: Number(m[1]), [k[1]]: k[1] === "subSeal" ? true : Number(m[3] ?? 0) } : null; }).filter(Boolean);
      return { type: "asSpecial", turns: turns || NOTURN, tiers };
    }
    case "類型變化": return { type: "typeChange", ...(turns ? { turns } : {}), ...(a2 ? { text: a2 } : {}) };
    case "反轉力場": return { type: "reverseField", attrs: t.pos.slice(1).filter((x) => ATTRS.includes(x)), right: 1, wrong: 2, turns: turns || NOTURN };
    case "暴亂": return { type: "riot", enemyDmg: num(n.attack) ?? 0, allyDmg: num(n.attack) ?? 0, ...(num(a2) ? { atkUp: num(a2) } : {}), ...(turns ? { turns } : {}) };
    case "AD計量表上升": case "AD計量表下降": return { type: "adGauge", value: (name.endsWith("下降") ? -1 : 1) * Math.abs(num(n.value ?? a2) ?? 0) };
    case "AD上升率提升": case "AD上升率下降": return { type: "adRate", pct: (name.endsWith("下降") ? -1 : 1) * Math.abs(num(n.value ?? a2) ?? 0), ...(turns ? { turns } : {}) };
    default: return note();
  }
}
const tgtOf = (n) => (targetsOf(n.target) ? { targets: targetsOf(n.target) } : { all: true });
export function wikiSkillText(t) {
  const n = t.named;
  const extra = [...t.pos.slice(1).filter((x) => x && !x.startsWith("{{")), n.attack && `傷害 ${n.attack}`, n.atks && `${n.atks} 次`, n.target && `對 ${n.target} 張`, n.buff_round && `${n.buff_round} 回合`, n.hp && `HP 低於 ${n.hp}`, n.down && `${n.down} 名被擊倒`].filter(Boolean);
  return [t.pos[0], ...extra].join(" ").replace(/<br\s*\/?>/g, " ");
}

// ---------- 一隻敵人 ----------
const SPECIAL = new Set(["先制", "憤怒", "死亡時行動"]);
const ALIAS = { 技反: "技能反擊", 毒: "中毒", AS封印: "答題技能封印", 封印: "封印", 鐵壁: "鐵壁防禦", 殘滅: "殘滅大魔術" };
// 「先制技反→毒→全體攻擊↺」→ 每回合一組行動；token 依序對到 note 裡的招式，「全體攻擊／攻擊」是普通攻擊
// 開頭的「先制X」：note 裡有先制模板就已處理；沒有（例如「憤怒後，先制殘滅大魔術→…」）就把 X 當先制行動
function arrowCycle(text, skills, basic) {
  text = text.replace(/[，,。\s]+$/, "");
  if (!text.includes("→") && !/↺/.test(text)) return null;
  const used = new Set(), out = [], pre = [];
  const find = (key) => { const i = skills.findIndex((s, k) => !used.has(k) && (s.pos[0].includes(key) || key.includes(s.pos[0]))); return i >= 0 ? i : skills.findIndex((s) => s.pos[0].includes(key) || key.includes(s.pos[0])); };
  const toks = text.replace(/[()（）↺]/g, "").split("→");
  if (/^\s*先制/.test(toks[0])) { const key = toks.shift().trim().replace(/^先制/, ""), j = find(ALIAS[key] || key); if (j >= 0) { used.add(j); pre.push(skills[j].action); } }
  for (const raw of toks) {
    const m = raw.trim().match(/^(.*?)\s*(?:\*|×)\s*(\d+)$/);
    const tok = (m ? m[1] : raw).trim().replace(/[，,。]+$/, ""), times = m ? Number(m[2]) : 1;
    if (!tok) continue;
    let act;
    if (/^(全體)?攻擊$/.test(tok)) act = basic();
    else {
      const j = find(ALIAS[tok] || tok);
      if (j < 0) act = { type: "note", text: tok };
      else { used.add(j); act = skills[j].action; }
    }
    for (let k = 0; k < times; k++) out.push([act]);
  }
  return out.length ? { pre, cycle: out } : null;
}
function angerCond(t) {
  const n = t.named, main = (t.pos[1] || "").match(/主屬性為([火水雷光闇])的卡片[≦≤](\d+)/);
  if (main) return { type: "mainAttrAtMost", attr: main[1], value: num(main[2]) };
  if (n.hp) return { type: "hpBelowPct", value: num(n.hp) };
  if (n.down) return num(n.down) <= 1 ? { type: "oneDied" } : { type: "deadCount", value: num(n.down) };
  if (n.chain) return { type: "chainAtLeast", value: num(n.chain) };
  if (n.turn) return { type: "turnEnd", value: num(n.turn) }; // 第 N 回合結束時
  if (n.turn2) return { type: "turnAtLeast", value: num(n.turn2) }; // 本次戰鬥總回合數 N 以上時
  return null;
}
// 普通攻擊的週期：cd＝每幾回合行動一次，初始CD＝第一次在第幾回合
function withCd(cycle, period, initial) {
  const pad = (turn) => [turn, ...Array(Math.max(0, period - 1)).fill([])];
  const body = cycle.flatMap(pad);
  const lead = Array(Math.max(0, initial - 1)).fill([]);
  return { cycle: [...lead, ...body], ...(lead.length ? { repeatFrom: lead.length } : {}) };
}

export function enemyFromCard(t, info = {}) {
  const n = t.named;
  const cdRaw = n.cd || "";
  const initM = cdRaw.match(/初始CD\|(\d+)/), lead = num(cdRaw.replace(/\{\{[^}]*\}\}/g, ""));
  const period = lead || (initM ? Number(initM[1]) : 1), initial = initM ? Number(initM[1]) : period;
  const atk = num(n.attack);
  const all = /^(all|全體)$/.test(n.attack_target || "");
  const basic = () => (atk == null ? { type: "note", text: "普通攻擊（維基沒寫傷害，請補）" } : all ? { type: "attackAll", dmg: atk } : { type: "attack", dmg: atk });
  const { list, text } = templates(n.note || "");
  const e = { attr: info.attr || "?", ...(info.attr ? {} : { attrGuess: true }), hp: num(n.hp) ?? 0, name: info.name || n.id, ...(info.race ? { race: info.race } : {}), wiki: n.note ? templates(n.note).text || list.map(wikiSkillText).join("、") : "" };
  // 依「憤怒」把招式分成怒前、怒後
  const ai = list.findIndex((x) => x.pos[0] === "憤怒");
  const before = ai < 0 ? list : list.slice(0, ai), after = ai < 0 ? [] : list.slice(ai + 1);
  const pre = (xs) => xs.filter((x) => x.pos[0] === "先制").flatMap((x) => {
    const inner = templates(x.pos.slice(1).join("|")).list;
    if (inner.length) return inner.map((y) => skillToAction(y, { attack: atk }));
    const t = targetsOf(x.named.target); // 「{{Monster/Skill|先制|attack=400|target=5}}」＝先制普通攻擊
    return x.named.attack ? [t ? { type: "attack", dmg: num(x.named.attack) ?? 0, ...(t > 1 ? { targets: t } : {}) } : { type: "attackAll", dmg: num(x.named.attack) ?? 0 }] : [];
  });
  const normal = (xs) => xs.filter((x) => !SPECIAL.has(x.pos[0])).map((x) => ({ ...x, action: skillToAction(x, { attack: atk }) }));
  const [txtBefore, txtAfter] = text.split(/憤怒後[，,]?/);
  const cyc = (skills, txt) => arrowCycle(txt || "", skills, basic) || { pre: [], cycle: skills.length ? skills.map((s) => [s.action]) : [[basic()]] };
  const c0 = cyc(normal(before), txtBefore), p = [...pre(before), ...c0.pre];
  if (p.length) e.preemptive = p;
  Object.assign(e, withCd(c0.cycle, period, initial));
  const death = list.filter((x) => x.pos[0] === "死亡時行動").flatMap((x) => templates(x.pos.slice(1).join("|")).list.map((y) => skillToAction(y)));
  if (death.length) e.onDeath = death;
  if (ai >= 0) {
    const at = list[ai], c = angerCond(at);
    const changed = templates(at.pos.slice(1).join("|")).list.map((y) => ({ ...y, action: skillToAction(y, { attack: atk }) }));
    const afterNormal = [...changed, ...normal(after)];
    const c1 = cyc(afterNormal, txtAfter), ap = [...pre(after), ...c1.pre];
    e.anger = { cond: c || { type: "note", text: wikiSkillText(at) }, ...(ap.length ? { preemptive: ap } : {}), cycle: c1.cycle };
  }
  return e;
}

// 敵人站位：維基照畫面由左到右寫。shortcut: 5 隻的順序照 GameWith 慣例（左上 右上 左下 中 右下）猜，實際打到時再改
const POS = { 1: ["中"], 2: ["左", "右"], 3: ["左", "中", "右"], 4: ["左上", "右上", "左下", "右下"], 5: ["左上", "右上", "左下", "中", "右下"] };

// 整頁 → { name, quests, battles }；cards：id → { name, attr, race }
// 頁面結構：「== 章 ==」底下可能有「=== 共通小怪 ===」（只有 round 1/2/3）＋「=== 2-1 … ===」「=== 2-2 … ===」（只有 boss）
// → 每個只有 boss 的小段自動接上同章的共通小怪，組成一個任務；有小怪也有 boss 的段落自己就是一個任務
export function parseStagePage(wikitext, title, cards = {}) {
  const stage = { id: "wiki:" + title, name: title.replace(/^活動任務\//, "").replace(/\/關卡資訊/, " ").trim(), sources: ["https://nekowiz.fandom.com/zh/wiki/" + encodeURIComponent(title)], notes: "由維基關卡資訊自動轉出的初稿：敵人屬性、站位、行動順序請對照實戰確認。", quests: {}, battles: {} };
  const parts = wikitext.split(/^(={2,3})\s*(.+?)\s*\1\s*$/m); // [前言, 等號, 標題, 內文, 等號, 標題, 內文…]
  let chapter = "", shared = [], n = 0;
  const battle = (g, label) => {
    const id = `B${++n}`, pos = POS[g.cards.length] || g.cards.map((_, j) => `#${j + 1}`);
    stage.battles[id] = { name: `${label} ${g.r === "boss" ? "Boss" : "R" + g.r}`, enemies: g.cards.map((c, j) => ({ pos: pos[j], ...enemyFromCard(c, cards[c.named.id] || {}), ...(g.r === "boss" && j === Math.floor(g.cards.length / 2) ? { boss: true } : {}) })) };
    return id;
  };
  for (let k = 1; k < parts.length; k += 3) {
    const level = parts[k].length, head = parts[k + 1].replace(/\s+/g, " ").trim(), body = parts[k + 2];
    if (level === 2) { chapter = head; shared = []; }
    const cardsT = templates(body).list.filter((t) => t.name === "關卡數據/卡片");
    if (!cardsT.length) continue;
    const rounds = [];
    for (const t of cardsT) { const r = t.named.round || "?"; let g = rounds.find((x) => x.r === r); if (!g) rounds.push((g = { r, cards: [] })); g.cards.push(t); }
    const mobs = rounds.filter((g) => g.r !== "boss"), bosses = rounds.filter((g) => g.r === "boss");
    const label = level === 3 && /共通|小怪|道中/.test(head) ? chapter : head;
    const mobIds = mobs.map((g) => battle(g, label));
    if (!bosses.length) { shared = mobIds; continue; } // 共通小怪：等後面的 boss 小段來接
    const name = level === 3 && chapter && !head.includes(chapter) ? `${chapter}／${head}` : head;
    stage.quests[name] = [...(mobIds.length ? mobIds : shared), ...bosses.map((g) => battle(g, head))];
  }
  return stage;
}
// 頁面裡所有敵人 id（拿去查 Card/Data/<id> 的屬性）
export const enemyIds = (wikitext) => [...new Set(templates(wikitext.replace(/^==.*==$/gm, "")).list.filter((t) => t.name === "關卡數據/卡片").map((t) => t.named.id).filter(Boolean))];
// Template:Card/Data/<id> 的原始碼 → { name, attr, race }
export function cardDataInfo(src) {
  const g = (k) => (src.match(new RegExp(`\\|${k}=([^\\n|]*)`)) || [])[1]?.trim();
  return { name: g("name"), attr: ATTRS.includes(g("prop")) ? g("prop") : undefined, race: g("breed") || undefined };
}

// ---------- 編輯器用的行動文字格式 ----------
// 一行＝一組行動，用「＋」串；例：「全體攻擊 1500＋中毒 1000」「攻擊 2000 連擊3 對象2」「（待機）」
const LABEL = { attackAll: "全體攻擊", pierceAttackAll: "貫穿全體攻擊", attack: "攻擊", allyPoison: "中毒", ironwall: "鐵壁", ratioAttack: "比例攻擊", skillDischarge: "技能釋放", seal: "封印", reflect: "技能反擊", reviveAll: "全體復活", healAll: "全體回復", healSelf: "自身回復", barrier: "結界", damageBlock: "阻隔", panelChange: "變換盤面", curse: "詛咒", forceAdvance: "強制前進", deathClock: "死亡秒針", timeJump: "時間跳躍", healReverse: "回復反轉", fear: "恐怖", swapAttr: "反轉屬性", restart: "重新開始", panicShout: "恐慌吶喊", lawReverse: "法則反轉", steal: "偷取", hpUp: "HP提升", chargeAllies: "我方充能", pierceAttack: "貫穿攻擊", split: "分裂", charge: "蓄力", ssSteal: "盜取", crystalSteal: "奪取結晶", adGauge: "AD計量表", adRate: "AD上升率", asSpecial: "AS特殊變化", typeChange: "類型變化", reverseField: "反轉力場", riot: "暴亂", asCounter: "物理反擊", asCounterMulti: "多重式物理反擊", statReset: "能力重置", ssResist: "SS耐性", asResist: "AS耐性", asDomain: "AS弱化領域", ssDomain: "SS弱化領域", defense: "防禦", resurrect: "復甦", escape: "逃走", allyDot: "殘滅", taunt: "挑釁", chainReset: "連鎖解除", chainDown: "減少連鎖", chainLock: "連鎖數封印", absorb: "屬性吸收", allyWeaken: "屬性弱化", note: "備註" };
const TYPE = { ...Object.fromEntries(Object.entries(LABEL).map(([k, v]) => [v, k])), 特殊技能封印: "seal", 答題技能封印: "seal", 準備逃走: "escape" };
export const ACTION_HELP = "全體攻擊 N｜貫穿全體攻擊 N｜攻擊 N 連擊K 對象K｜中毒 N｜鐵壁（黃金／全體）｜比例攻擊 N%｜技能釋放 [N]｜封印 回合N [對象K]｜技能反擊｜全體復活 N%｜全體回復 N%｜自身回復 N%｜結界 數值N／層數N [屬性火雷] [自身]｜阻隔 N [全體] [回合N]｜物理反擊 N [回合N]｜多重式物理反擊 N [回合N]｜技能反擊 [反彈:行動]｜能力重置 [全體]｜SS耐性／AS耐性 輕減N% 弱體N% [回合N] [全體]｜AS弱化領域／SS弱化領域 火 N [回合N] [全體]｜防禦 [火水…] 減輕N% [物理] [回合N] [全體]｜復甦 N% [每回合K次] [等待K]｜變換盤面 火水｜ALL [回合N] [自傷N]｜特殊技能封印／答題技能封印 回合N [對象K]｜強制前進 N｜死亡秒針 回合N [對象K]｜時間跳躍 N [敵人 隊友 EX-AS 領域 解答時間]｜回復反轉｜恐怖 火水 答題／特殊 [HP以下N／HP以上N]｜反轉屬性 [回合N]｜重新開始｜恐慌吶喊 [回合N]｜法則反轉 能力數值／連鎖 [回合N]｜詛咒 N｜偷取 N｜HP提升 N｜我方充能 N｜備註 文字｜貫穿攻擊 N 連擊K 對象K｜AS特殊變化 回合K 4秒:傷害-100,連鎖-2,HP-10%,複封｜反轉力場 火水 回合K 答對-1 答錯-2｜AD上升率 N%（負數＝下降） 回合K｜奪取結晶 N 數量K [對象K]｜蓄力 200%｜類型變化 [回合K] [說明]｜AD計量表 N（負數＝下降）｜暴亂 敵N 我N [攻擊上升K%] [回合K]｜逃走｜準備逃走 回合N｜單體類行動（攻擊／封印／盜取／奪取結晶）可加「針對複屬性光｜針對屬性光｜針對HP最多｜針對HP最少」｜盜取 N [對象K|全體]｜分裂 [HP]｜殘滅 [屬性] N [持續K] [回合N]（對我方全體打一次，之後每回合結束再打）｜挑釁 [回合N]｜連鎖解除｜減少連鎖 N｜連鎖數封印 [回合N]｜屬性吸收 [屬性|全] N% [回合N] [全體]｜屬性弱化 [屬性] N% [回合N]（我方受到該屬性傷害提升）｜逃走 [HP以下N%]｜敵方「X盾」＝防禦（減輕N%）、「破X盾」＝屬性弱化";

const JUMP_KEY = { enemy: "敵人", ally: "隊友", exas: "EX-AS", field: "領域", answer: "解答時間" };
const fmtAim = (m) => (!m ? "" : m === "maxhp" ? " 針對HP最多" : m === "minhp" ? " 針對HP最少" : m.sub ? ` 針對複屬性${m.sub}` : ` 針對屬性${m.attr}`);
export function fmtAction(a) {
  return fmtAction0(a) + (a.aim ? fmtAim(a.aim) : "");
}
function fmtAction0(a) {
  const L = LABEL[a.type] || a.type;
  switch (a.type) {
    case "attackAll": case "pierceAttackAll": return `${L} ${a.dmg}${a.perDead ? ` 每倒一隻加${a.perDead}` : ""}`;
    case "attack": case "pierceAttack": return `${L} ${a.dmg}${a.hits > 1 ? ` 連擊${a.hits}` : ""}${a.all ? " 全體" : a.targets > 1 ? ` 對象${a.targets}` : ""}`;
    case "hpUp": case "chargeAllies": return `${L} ${a.value}`;
    case "allyPoison": return `${L} ${a.value}${a.turns ? ` 回合${a.turns}` : ""}`;
    case "damageBlock": return `${L} ${a.value}${a.all ? " 全體" : ""}${a.turns ? ` 回合${a.turns}` : ""}`;
    case "asCounter": case "asCounterMulti": return `${L} ${a.dmg}${a.turns ? ` 回合${a.turns}` : ""}`;
    case "reflect": return L + (a.action ? ` 反彈:${fmtAction(a.action)}` : "");
    case "statReset": return L + (a.all ? " 全體" : "");
    case "ssResist": case "asResist": return `${L} 輕減${a.rate}% 弱體${a.weak}%${a.turns ? ` 回合${a.turns}` : ""}${a.all ? " 全體" : ""}`;
    case "asDomain": case "ssDomain": return `${L} ${a.attr} ${a.value}${a.turns ? ` 回合${a.turns}` : ""}${a.all ? " 全體" : ""}`;
    case "defense": return `${L} ${(a.attrs || []).join("")} 減輕${a.rate}%${a.phys ? " 物理" : ""}${a.turns ? ` 回合${a.turns}` : ""}${a.all ? " 全體" : ""}`.replace("  ", " ");
    case "resurrect": return `${L} ${a.pct}%${a.max > 1 ? ` 每回合${a.max}次` : ""}${a.wait ? ` 等待${a.wait}` : ""}`;
    case "ironwall": return L + (a.gold ? " 黃金" : "") + (a.all ? " 全體" : "");
    case "ratioAttack": case "reviveAll": case "healAll": case "healSelf": return `${L} ${a.pct}%`;
    case "skillDischarge": return L + (a.value ? ` ${a.value}` : "");
    case "seal": return `${{ ss: "特殊技能封印", as: "答題技能封印" }[a.what] || L} 回合${a.turns}${a.targets ? ` 對象${a.targets}` : ""}`;
    case "forceAdvance": return `${L} ${a.turns}`;
    case "deathClock": return `${L} 回合${a.turns}${a.targets ? ` 對象${a.targets}` : ""}`;
    case "timeJump": return `${L} ${a.turns}${a.targets ? " " + a.targets.map((k) => JUMP_KEY[k]).join(" ") : ""}`;
    case "fear": return `${L} ${(a.attrs || []).join("")} ${a.seal === "ss" ? "特殊" : "答題"}${a.hpBelow != null ? ` HP以下${a.hpBelow}` : ""}${a.hpAbove != null ? ` HP以上${a.hpAbove}` : ""}`.replace("  ", " ");
    case "swapAttr": case "panicShout": return L + (a.turns ? ` 回合${a.turns}` : "");
    case "lawReverse": return `${L} ${a.what === "chain" ? "連鎖" : "能力數值"}${a.turns ? ` 回合${a.turns}` : ""}`;
    case "barrier": return `${L} ${a.mode === "layers" ? "層數" : "數值"}${a.value}${a.attrs ? ` 屬性${a.attrs.join("")}` : ""}${a.target === "self" ? " 自身" : ""}`;

    case "panelChange": return `${L} ${[].concat(a.colors || a.attr).join("")}${a.turns ? ` 回合${a.turns}` : ""}${a.selfDmgPct ? ` 自傷${a.selfDmgPct}` : ""}`;
    case "curse": return a.mode === "dispel" ? `${L} 解除效果` : `${L} ${a.mode === "stat" ? "能力數值 " : ""}${a.statDown}`;
    case "steal": return `${L} ${a.dmg}`;
    case "split": return L + (a.hp ? ` ${a.hp}` : "");
    case "charge": return `${L} ${a.mult ?? 200}%`;
    case "ssSteal": case "crystalSteal": return `${L} ${a.dmg ?? 0}${a.count > 1 ? ` 數量${a.count}` : ""}${a.all ? " 全體" : a.targets > 1 ? ` 對象${a.targets}` : ""}`;
    case "adGauge": return `${L} ${a.value}`;
    case "adRate": return `${L} ${a.pct}%${a.turns ? ` 回合${a.turns}` : ""}`;
    case "asSpecial": return `${L} 回合${a.turns}${(a.tiers || []).map((t) => ` ${t.sec}秒:${[t.effDown && `傷害-${t.effDown}`, t.subSeal && "複封", t.chainDown && `連鎖-${t.chainDown}`, t.hpPct && `HP-${t.hpPct}%`].filter(Boolean).join(",")}`).join("")}`;
    case "typeChange": return L + (a.turns ? ` 回合${a.turns}` : "") + (a.text ? ` ${a.text}` : "");
    case "reverseField": return `${L} ${(a.attrs || []).join("")} 回合${a.turns} 答對-${a.right ?? 1} 答錯-${a.wrong ?? 2}`;
    case "riot": return `${L} 敵${a.enemyDmg ?? 0} 我${a.allyDmg ?? 0}${a.atkUp ? ` 攻擊上升${a.atkUp}%` : ""}${a.turns ? ` 回合${a.turns}` : ""}`;
    case "escape": return a.turns ? `準備逃走 回合${a.turns}` : a.hpBelow != null ? `${L} HP以下${a.hpBelow}%` : L;
    case "allyDot": return `${L}${a.attr ? " " + a.attr : ""} ${a.dmg}${a.dot != null ? ` 持續${a.dot}` : ""}${a.turns ? ` 回合${a.turns}` : ""}`;
    case "taunt": case "chainLock": return L + (a.turns ? ` 回合${a.turns}` : "");
    case "chainDown": return `${L} ${a.value}`;
    case "absorb": case "allyWeaken": return `${L} ${(a.attrs || ["全"]).join("")} ${a.pct ?? a.rate}%${a.turns ? ` 回合${a.turns}` : ""}${a.all ? " 全體" : ""}`;
    case "note": return `${L} ${a.text}`;
    default: return Object.keys(a).length === 1 ? L : `${L} ${JSON.stringify(a)}`;
  }
}
export function parseAction(s) {
  const m = s.match(/\s針對(HP最多|HP最少|複屬性[火水雷光闇無]|屬性[火水雷光闇無])\s*$/);
  if (!m || /^技能反擊/.test(s.trim())) return parseAction0(s); // 技能反擊 反彈:… 的 aim 屬於內層行動
  const g = m[1], aim = g === "HP最多" ? "maxhp" : g === "HP最少" ? "minhp" : g[0] === "複" ? { sub: g[3] } : { attr: g[2] };
  return { ...parseAction0(s.slice(0, m.index)), aim };
}
function parseAction0(s) {
  s = s.trim();
  const [head, ...rest] = s.split(/\s+/), arg = rest.join(" "), type = TYPE[head];
  const N = num(arg), kv = (k) => num((arg.match(new RegExp(k + "\\s*(\\d+)")) || [])[1]);
  switch (type) {
    case undefined: if (rest.length === 0 && head.startsWith("{")) return JSON.parse(head); throw new Error(`看不懂的行動「${s}」（可用：${ACTION_HELP}）`);
    case "attackAll": case "pierceAttackAll": return { type, dmg: N ?? 0, ...(kv("每倒一隻[加+]") ? { perDead: kv("每倒一隻[加+]") } : {}) };
    case "attack": case "pierceAttack": return { type, dmg: N ?? 0, ...(kv("連擊") > 1 ? { hits: kv("連擊") } : {}), ...(/全體/.test(arg) ? { all: true } : kv("對象") ? { targets: kv("對象") } : {}) };
    case "hpUp": case "chargeAllies": return { type, value: N ?? 0 };
    case "allyPoison": return { type, value: N ?? 0, ...(kv("回合") ? { turns: kv("回合") } : {}) };
    case "damageBlock": return { type, value: N ?? 0, ...(/全體/.test(arg) ? { all: true } : {}), ...(kv("回合") ? { turns: kv("回合") } : {}) };
    case "asCounter": case "asCounterMulti": return { type, dmg: N ?? 0, ...(kv("回合") ? { turns: kv("回合") } : {}) };
    case "reflect": return { type, ...(arg.startsWith("反彈:") ? { action: parseAction(arg.slice(3)) } : {}) };
    case "statReset": return { type, ...(/全體/.test(arg) ? { all: true } : {}) };
    case "ssResist": case "asResist": return { type, rate: kv("輕減") ?? 0, weak: kv("弱體") ?? 0, ...(kv("回合") ? { turns: kv("回合") } : {}), ...(/全體/.test(arg) ? { all: true } : {}) };
    case "asDomain": case "ssDomain": return { type, attr: ATTRS.includes(arg[0]) ? arg[0] : "all", value: N ?? 0, ...(kv("回合") ? { turns: kv("回合") } : {}), ...(/全體/.test(arg) ? { all: true } : {}) };
    case "defense": { const at = [...arg.split(/減輕/)[0]].filter((c) => ATTRS.includes(c) || c === "無"); return { type, rate: kv("減輕") ?? 0, ...(at.length ? { attrs: at } : {}), ...(/物理/.test(arg) ? { phys: true } : {}), ...(kv("回合") ? { turns: kv("回合") } : {}), ...(/全體/.test(arg) ? { all: true } : {}) }; }
    case "resurrect": return { type, pct: N ?? 100, ...(kv("每回合") > 1 ? { max: kv("每回合") } : {}), ...(kv("等待") ? { wait: kv("等待") } : {}) };
    case "ironwall": return { type, ...(/黃金/.test(arg) ? { gold: true } : {}), ...(/全體/.test(arg) ? { all: true } : {}) };
    case "ratioAttack": case "reviveAll": case "healAll": case "healSelf": return { type, pct: N ?? 0 };
    case "skillDischarge": return { type, ...(N ? { value: N } : {}) };
    case "seal": return { type, ...({ 特殊技能封印: { what: "ss" }, 答題技能封印: { what: "as" } }[head] || {}), turns: kv("回合") || NOTURN, ...(kv("對象") ? { targets: kv("對象") } : {}) };
    case "forceAdvance": return { type, turns: N ?? 1 };
    case "deathClock": return { type, turns: kv("回合") || NOTURN, ...(kv("對象") ? { targets: kv("對象") } : {}) };
    case "timeJump": { const ks = Object.keys(JUMP_KEY).filter((k) => arg.includes(JUMP_KEY[k])); return { type, turns: N ?? 1, ...(ks.length ? { targets: ks } : {}) }; }
    case "fear": return { type, seal: /特殊|SS/i.test(arg) ? "ss" : "as", ...(arg.split(/\s/)[0] && [...arg.split(/\s/)[0]].some((c) => ATTRS.includes(c)) ? { attrs: [...arg.split(/\s/)[0]].filter((c) => ATTRS.includes(c)) } : {}), ...(kv("HP以下") != null ? { hpBelow: kv("HP以下") } : {}), ...(kv("HP以上") != null ? { hpAbove: kv("HP以上") } : {}) };
    case "swapAttr": case "panicShout": return { type, ...(kv("回合") ? { turns: kv("回合") } : {}) };
    case "lawReverse": return { type, what: /連鎖/.test(arg) ? "chain" : "stat", ...(kv("回合") ? { turns: kv("回合") } : {}) };
    case "barrier": return { type, mode: /層/.test(arg) ? "layers" : "amount", value: N ?? 1, ...(/屬性[火水雷光闇無任]/.test(arg) ? { attrs: [...arg.match(/屬性([火水雷光闇無任]+)/)[1]] } : {}), ...(/自身/.test(arg) ? { target: "self" } : {}) };

    case "panelChange": return { type, colors: /^ALL/i.test(arg) ? "ALL" : [...arg.split(/\s/)[0]].filter((c) => ATTRS.includes(c)), ...(kv("回合") ? { turns: kv("回合") } : {}), ...(kv("自傷") ? { selfDmgPct: kv("自傷") } : {}) };
    case "curse": return /解除/.test(arg) ? { type, mode: "dispel" } : { type, ...(/能力/.test(arg) ? { mode: "stat" } : {}), statDown: N ?? 0 };
    case "steal": return { type, dmg: N ?? 0 };
    case "split": return { type, ...(N ? { hp: N } : {}) };
    case "charge": return { type, mult: N ?? 200 };
    case "ssSteal": case "crystalSteal": return { type, dmg: N ?? 0, ...(kv("數量") > 1 ? { count: kv("數量") } : {}), ...(/全體/.test(arg) ? { all: true } : kv("對象") > 1 ? { targets: kv("對象") } : {}) };
    case "adGauge": return { type, value: N ?? 0 };
    case "adRate": return { type, pct: N ?? 0, ...(kv("回合") ? { turns: kv("回合") } : {}) };
    case "asSpecial": return { type, turns: kv("回合") || NOTURN, tiers: arg.split(/\s+/).filter((x) => /^\d+秒:/.test(x)).map((x) => { const [sec, rest] = x.split("秒:"), g = (re) => num((rest.match(re) || [])[1]); return { sec: Number(sec), ...(/複封/.test(rest) ? { subSeal: true } : {}), ...(g(/傷害-(\d+)/) ? { effDown: g(/傷害-(\d+)/) } : {}), ...(g(/連鎖-(\d+)/) ? { chainDown: g(/連鎖-(\d+)/) } : {}), ...(g(/HP-(\d+)/) ? { hpPct: g(/HP-(\d+)/) } : {}) }; }) };
    case "typeChange": { const text = arg.replace(/回合\s*\d+\s*/, "").trim(); return { type, ...(kv("回合") ? { turns: kv("回合") } : {}), ...(text ? { text } : {}) }; }
    case "reverseField": return { type, attrs: [...arg.split(/\s/)[0]].filter((c) => ATTRS.includes(c)), right: kv("答對-") ?? 1, wrong: kv("答錯-") ?? 2, turns: kv("回合") || NOTURN };
    case "riot": return { type, enemyDmg: kv("敵") ?? 0, allyDmg: kv("我") ?? 0, ...(kv("攻擊上升") ? { atkUp: kv("攻擊上升") } : {}), ...(kv("回合") ? { turns: kv("回合") } : {}) };
    case "escape": return { type, ...(kv("回合") ? { turns: kv("回合") } : {}), ...(kv("HP以下") != null ? { hpBelow: kv("HP以下") } : {}) };
    case "allyDot": return { type, dmg: N ?? 0, ...(ATTRS.includes(arg[0]) ? { attr: arg[0] } : {}), ...(kv("持續") != null ? { dot: kv("持續") } : {}), ...(kv("回合") ? { turns: kv("回合") } : {}) };
    case "taunt": case "chainLock": return { type, ...(kv("回合") ? { turns: kv("回合") } : {}) };
    case "chainReset": return { type };
    case "chainDown": return { type, value: N ?? 0 };
    case "absorb": case "allyWeaken": { const at = [...arg.split(/\s/)[0]].filter((c) => ATTRS.includes(c)), v = N ?? 0; return { type, ...(type === "absorb" ? { pct: v } : { rate: v }), ...(at.length ? { attrs: at } : {}), ...(kv("回合") ? { turns: kv("回合") } : {}), ...(type === "absorb" && /全體/.test(arg) ? { all: true } : {}) }; }
    case "note": return { type, text: arg };
    default: return { type };
  }
}
export const fmtTurn = (acts) => (acts.length ? acts.map(fmtAction).join("＋") : "（待機）");
export const parseTurn = (line) => (/^\s*(（待機）|待機|-)?\s*$/.test(line) ? [] : line.split(/[＋+](?![^{]*})/).map(parseAction));
