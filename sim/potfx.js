// 把維基的潛能／潛在結晶說明文字轉成模擬器的效果（fx）。
// 認不出來的就回傳 applied:false，畫面上顯示「只顯示、未套用」，不會悄悄略過。
// isL：傳奇型態頁的潛能（只在 L 中有效）→ 能力值改成 lSelfStat／lTeamStat。

import { parseSS, parseWho } from "./skillfx.js";
import { parsePotential as morePot } from "./potfx-more.js";
import { mergePot } from "./fx-compat.js";

const ATTRS = "火|水|雷|光|闇";
// 不影響戰鬥數字（只影響獎勵／COST／介面資訊）
const NOOP = [/問題類型屬性提昇/, /心眼/, /較容易出現/, /COST[-+]\d+/, /獲得(?:的)?(?:經驗值|金幣|契約經驗值)|經驗值及金幣|掉寶率|寶箱出現率/, /EXCELLENT/, /問[答題]難易度/, /得知|看穿|識破/];
const RACES = "神族|魔族|龍族|天使|妖精|物質|魔法生物|亞人|戰士|術士|鬥士";
const splitList = (t) => t.split(/[、‧・．與]/).filter(Boolean);
const NO_SS_BOOST = ["L次數大魔術", "防禦連鎖", "強化擊破"];
const IMMUNE = [
  [/消除技能充填/, "skillDischarge"], [/毒/, "poison"], [/屬性弱化/, "attrWeaken"],
  [/特殊技能(?:、答題技能)?封印/, "ssSeal"], [/答題技能封印/, "asSeal"], [/死亡秒針/, "deathTimer"], [/詛咒/, "curse"], [/恐怖/, "fear"],
];

export function parsePotential(raw, opts = {}) {
  const r = parsePotential0(raw, opts);
  return (r.applied !== true && mergePot(raw.replace(/\s+/g, ""), r, morePot(raw, opts))) || r;
}
function parsePotential0(raw, { isL = false, cardId } = {}) {
  const text = raw.replace(/\s+/g, "");
  // 冒號後面才是效果說明（前面是名稱）
  const nm = text.match(/^(?:[^：【]|【[^】]*】)*?：/), desc = nm ? text.slice(nm[0].length) : text; // 名稱裡的【…：…】（例「異寶結晶【減輕：火】」）不算冒號
  if (/^傳奇型態時/.test(desc)) isL = true; // 例：煌眼「傳奇型態時隊友的攻擊力上升100點」
  const tr = parseTrigger(desc) || parseAchieve(desc, cardId);
  if (tr) return { text: raw, ...tr };
  const fx = [];
  const label = [];
  let m, sbPartial = null; // sbPartial：ssBoost 句子自己判斷有沒有沒認得的子句

  if ((m = desc.match(/傷害變為([\d.]+)倍，並(減少|增加)(\d+)點HP/))) { const hp = (m[2] === "減少" ? -1 : 1) * Number(m[3]); fx.push({ type: "dmgMult", value: Number(m[1]), hp }); label.push(`傷害×${m[1]}、HP${hp < 0 ? "−" : "+"}${Math.abs(hp)}`); }
  if ((m = desc.match(/^答對(\d+)色問題類型時，將給予敵方的傷害變為([\d.]+)倍/))) { fx.push({ type: "colorDmgMult", n: Number(m[1]), value: Number(m[2]) }); label.push(`答對 ${m[1]} 色時傷害×${m[2]}`); }
  if ((m = desc.match(/縮短首次發動特殊技能回合數(\d+)回合/))) { fx.push({ type: "quickSkill", value: Number(m[1]) }); label.push(`首次 SS −${m[1]}`); }
  if ((m = desc.match(/減輕(\d+)%全屬性傷害/))) { fx.push({ type: "dmgTakenMult", value: 1 - Number(m[1]) / 100 }); label.push(`受傷 −${m[1]}%`); }
  // 減輕指定屬性／種族敵人的傷害（%）或固定值（點，扣在倍率之後）
  if ((m = desc.match(/減輕(\d+)[%％]((?:[火水雷光闇][、‧・．]?)+)屬性傷害/))) { fx.push({ type: "dmgTakenMult", value: 1 - Number(m[1]) / 100, attrs: [...m[2].matchAll(/[火水雷光闇]/g)].map((x) => x[0]) }); label.push(`${m[2]}屬傷害 −${m[1]}%`); }
  if ((m = desc.match(new RegExp(`減輕(\\d+)[%％]((?:(?:${RACES})[、‧・．與]?)+)敵人造成的(?:全屬性)?傷害`)))) { fx.push({ type: "dmgTakenMult", value: 1 - Number(m[1]) / 100, races: splitList(m[2]) }); label.push(`${m[2]}敵人傷害 −${m[1]}%`); }
  if ((m = desc.match(/減輕(\d+)點(全屬性|(?:[火水雷光闇][、‧・．]?)+屬性)傷害/))) { fx.push({ type: "dmgTakenFlat", value: Number(m[1]), ...(m[2] === "全屬性" ? {} : { attrs: [...m[2].matchAll(/[火水雷光闇]/g)].map((x) => x[0]) }) }); label.push(`${m[2]}傷害 −${m[1]} 點`); }
  // 答題技能「X」效果值上升／連擊數增加（「防禦」等沒模擬的不收）
  if ((m = desc.match(/^(?:答題技能|AS)((?:「[^」]+」[、]?)+)(?:之對於[^，。]*?)?的?效果值上升(\d+)點(?:，並增加(\d+)連擊數)?。?$/))) { fx.push({ type: "asBoost", skills: [...m[1].matchAll(/「([^」]+)」/g)].map((x) => x[1]), value: Number(m[2]), ...(m[3] ? { hits: Number(m[3]) } : {}) }); label.push(`AS${m[1]} 效果值 +${m[2]}${m[3] ? `、連擊 +${m[3]}` : ""}`); }
  // 領域「初始值增加 A，提升效果值上限增加 B」（主屬性若為 X 再增加 C／D）：領域的初始效果值與上限值（引擎 boostSS：上限＝總值，所以可疊的上限差額＝B−A）
  if ((m = desc.match(/^特殊技能「(AS強化領域|SS強化領域)」的初始值增加(\d+)，且提升效果值上限增加(\d+)。?(?:裝備此結晶之精靈的主屬性若為((?:[火水雷光闇][、‧・．]?)+)屬性，則初始值再增加(\d+)，且提升效果值上限再增加(\d+))?$/))) {
    fx.push({ type: "ssBoost", skills: [m[1]], init: Number(m[2]), capUp: Number(m[3]) });
    if (m[4]) fx.push({ type: "ssBoost", skills: [m[1]], init: Number(m[5]), capUp: Number(m[6]), mainAttr: attrsOf(m[4]) });
    label.push(`${m[1]} 初始值 +${m[2]}、上限 +${m[3]}${m[4] ? `（主屬性 ${m[4]}：再 +${m[5]}／+${m[6]}）` : ""}`); sbPartial = false;
  }
  // 答題技能「X」的效果值上升N點，裝備此結晶之精靈若為隊長或援助者／主屬性若為Y屬性，則效果值（再）上升M點：條件成立時總共加 M（沒寫「再」）或 N+M（寫「再」）。shortcut: 沒寫「再」當成取代（總值 M），推測
  if ((m = desc.match(/^答題技能((?:「[^」]+」[、]?)+)的效果值上升(\d+)點，裝備此結晶之精靈(?:的主屬性)?若為(隊長或援助者|(?:[火水雷光闇][、‧・．]?)+屬性)，則效果值(再)?上升(\d+)點$/))) {
    const skills = [...m[1].matchAll(/「([^」]+)」/g)].map((x) => x[1]), base = Number(m[2]), more = m[4] ? Number(m[5]) : Number(m[5]) - base, cnd = m[3] === "隊長或援助者" ? { leader: true } : { mainAttr: attrsOf(m[3]) };
    fx.push({ type: "asBoost", skills, value: base }, { type: "asBoost", skills, value: more, ...cnd });
    label.push(`AS${m[1]} 效果值 +${base}，${m[3]}時再 +${more}`); sbPartial = false;
  }
  if ((m = desc.match(/^答題技能「連擊」的連擊數增加(\d+)$/))) { fx.push({ type: "asBoost", skills: ["連擊"], value: 0, hits: Number(m[1]) }); label.push(`AS「連擊」連擊數 +${m[1]}`); }
  // 縮短 SS 發動回合數（指定類型，或「第二次之後」的任何 SS）
  if ((m = desc.match(/^縮短特殊技能((?:「[^」]+」[、]?)+)發動(?:所需的蓄力)?回合數(\d+)回合$/))) { fx.push({ type: "ssCdCut", skills: [...m[1].matchAll(/「([^」]+)」/g)].map((x) => x[1]), value: Number(m[2]) }); label.push(`SS${m[1]} 回合 −${m[2]}`); }
  if ((m = desc.match(/^縮短第二次之後發動特殊技能回合數(\d+)回合$/))) { fx.push({ type: "ssCdCut", skills: ["*"], afterFirst: true, value: Number(m[1]) }); label.push(`第 2 次起 SS 回合 −${m[1]}`); }
  if ((m = desc.match(/連鎖數加(\d+)/))) { fx.push({ type: "chainStart", value: Number(m[1]) }); label.push(`開場連鎖 +${m[1]}`); }
  if ((m = desc.match(/HP與攻擊力的值對調/))) { fx.push({ type: "swapHpAtk" }); label.push("HP／攻擊互換"); }
  if ((m = desc.match(/^減少(\d+)HP/))) { fx.push({ type: "selfStat", hp: -Number(m[1]) }); label.push(`自己 HP −${m[1]}`); }
  if ((m = desc.match(/賦予裝備的精靈中毒效果（效果值：(\d+)/))) { fx.push({ type: "selfPoison", value: Number(m[1]) }); label.push(`自己中毒 ${m[1]}／回合`); }
  // 特殊技能「X」的效果值／持續回合數／上限值…上升：拆子句累加成 ssBoost（引擎 useSS 依 fx 類型套用：value→傷害 pct／強化值，turns→持續回合，cap→上限，perAlive→精靈數×N，selfDmg→自傷%）
  // shortcut: 沒認得的子句（爆擊率、不會因詛咒解除、隊伍位置條件…）→ 整句 partial；詛咒機制未模擬
  if ((m = desc.match(/^在?特殊技能((?:「[^」]+」[、]?)+)(?:不會因詛咒解除，|，)?(.*)$/)) && !/賦予雙重AS|詠唱大魔術/.test(m[1]) && !/^特殊技能「(?:AS|SS)強化領域」的初始值增加/.test(desc)) {
    const skills = [...m[1].matchAll(/「([^」]+)」/g)].map((x) => x[1]);
    let rest = m[2], bad = false;
    const cond = [];
    rest = rest.replace(/[，；。]?裝備此結晶之精靈的主屬性若為((?:[火水雷光闇][、‧・．]?)+)屬性，則(?:主屬性傷害)?(?:初期)?效果(上限)?值再?(?:上升|提升)(\d+)點(?:，上限值提升(\d+)點)?/, (_, as, cap, v, v2) => { cond.push({ mainAttr: [...as.matchAll(/[火水雷光闇]/g)].map((x) => x[0]), [cap ? "cap" : "value"]: Number(v), ...(v2 ? { cap: Number(v2) } : {}) }); return ""; });
    rest = rest.replace(/[，；。]?裝備此結晶之精靈的主屬性若為((?:[火水雷光闇][、‧・．]?)+)屬性，則強化倍率(再)?增加([\d.]+)倍/, (_, as, again, v) => { cond.push({ mainAttr: [...as.matchAll(/[火水雷光闇]/g)].map((x) => x[0]), ...(again ? { mult: Number(v) } : { multTotal: Number(v) }) }); return ""; }); // 「再增加」＝再加上去；沒寫「再」＝該屬性時強化倍率總共增加這麼多（shortcut: 推測，下面換算成差額）
    const g = { type: "ssBoost", skills }, lab = [];
    const t = (re, fn) => { rest = rest.replace(re, (...a) => { fn(a); return ""; }); };
    t(/(?:的)?效果值上升精靈數x(\d+)點/, (a) => { g.perAlive = Number(a[1]); lab.push(`精靈數×${a[1]}`); });
    t(/(?:的)?([^，；。「」]*?)效果值(?:上升|提升)(\d+)(?:點|[%％])?/, (a) => { g.value = Number(a[2]); lab.push(`效果值 +${a[2]}`); if (/特效傷害/.test(a[1])) g.special = true; if (!/和/.test(a[1])) { if (/^初期/.test(a[1])) g.part = "init"; else if (/持續傷害/.test(a[1])) g.part = "dot"; } });
    t(/(?:的)?阻隔效果提升(\d+)/, (a) => { g.value = Number(a[1]); lab.push(`阻隔 +${a[1]}`); });
    t(/(?:的)?(?:強化)?傷害上升(\d+)點/, (a) => { g.value = (g.value || 0) + Number(a[1]); lab.push(`傷害 +${a[1]}`); });
    t(/(?:的)?(?:強化傷害|效果|加重傷害)?上限(?:效果)?值(?:上升|提升)(\d+)點?/, (a) => { g.cap = Number(a[1]); lab.push(`上限 +${a[1]}`); });
    t(/(?:的)?強化倍率增加([\d.]+)倍/, (a) => { g.mult = Number(a[1]); lab.push(`強化倍率 +${a[1]}`); });
    t(/(?:，)?(?:的)?(?:強化傷害)?持續回合數增加(\d+)(?:回合)?/, (a) => { g.turns = Number(a[1]); lab.push(`持續 +${a[1]} 回合`); });
    t(/(?:的)?封印延長(\d+)回合/, (a) => { g.turns = (g.turns || 0) + Number(a[1]); lab.push(`封印 +${a[1]} 回合`); });
    t(/(?:，)?並?使連擊數增加(\d+)/, (a) => { g.hits = Number(a[1]); lab.push(`連擊 +${a[1]}`); });
    t(/(?:，|的)?自傷傷害值(上升|下降)(\d+)%/, (a) => { g.selfDmg = (a[1] === "下降" ? -1 : 1) * Number(a[2]); lab.push(`自傷 ${g.selfDmg > 0 ? "+" : ""}${g.selfDmg}%`); });
    if (!lab.length && !cond.length) bad = true;
    if (!bad) {
      if (g.value || g.cap || g.turns || g.perAlive || g.selfDmg || g.hits || g.mult) fx.push(g);
      for (const c of cond) { const { multTotal, ...r } = c; fx.push({ type: "ssBoost", skills, ...r, ...(multTotal != null ? { mult: multTotal - (g.mult || 0) } : {}) }); }
      label.push(`SS「${skills.join("、")}」${lab.join("、")}${cond.map((c) => `（主屬性 ${c.mainAttr.join("")}：${c.value != null ? "效果值 +" + c.value : ""}${c.cap ? " 上限 +" + c.cap : ""}${c.mult != null || c.multTotal != null ? "強化倍率 +" + (c.mult ?? c.multTotal) : ""}）`).join("")}`);
      if (rest.replace(/[，；。、的]/g, "") || skills.every((k) => NO_SS_BOOST.includes(k))) bad = true; // NO_SS_BOOST：SS 本身沒建模，加成沒地方套用
    }
    sbPartial = bad;
  }
  // 「賦予特殊技能「強化精靈」的效果之外，再賦予全體隊友持續回復HP以及攻擊力提升的效果2回合（效果值：5、50）」→ 放那種 SS 時多加這些效果（持續回復與 SS 的合成一個）
  if ((m = text.match(/特殊技能[「<]([^」>]+)[」>]的效果之外，再賦予全體隊友((?:持續回復(?:HP)?|攻擊力提升|防禦減輕|減輕(?:全屬性)?傷害)(?:以及|和|、)?)+的效果(\d+)回合[（(]效果值：([\d、]+)[）)]/))) {
    const kinds = [...m[0].replace(/的效果\d+回合.*$/, "").matchAll(/持續回復|攻擊力提升|防禦減輕|減輕(?:全屬性)?傷害/g)].map((x) => x[0]), vals = m[4].split("、").map(Number), turns = Number(m[3]);
    const add = kinds.map((k, i) => (/持續回復/.test(k) ? { type: "regen", pct: vals[i], turns, add: true } : /攻擊力/.test(k) ? { type: "atkBuff", value: vals[i], turns } : { type: "teamReduce", value: vals[i], turns }));
    if (add.length === vals.length) { fx.push({ type: "ssAddFx", skills: [m[1]], fx: add }); label.push(`SS「${m[1]}」另加 ${kinds.join("、")} ${m[4]}（${turns} 回合）`); }
  }
  // 「賦予特殊技能「X」的效果，並逐漸回復全體隊友的HP／提升全體隊友的攻擊力N回合（效果值：V）」＝放 X 時多加這個效果（同 ssAddFx）
  if ((m = text.match(/賦予特殊技能「([^」]+)」的效果，並(逐漸回復全體隊友的HP|提升全體隊友的攻擊力)(\d+)回合[（(]效果值：(\d+)[）)]$/))) {
    fx.push({ type: "ssAddFx", skills: [m[1]], fx: [m[2].startsWith("逐漸") ? { type: "regen", pct: Number(m[4]), turns: Number(m[3]), add: true } : { type: "atkBuff", value: Number(m[4]), turns: Number(m[3]) }] });
    label.push(`SS「${m[1]}」另加${m[2]} ${m[4]}（${m[3]} 回合）`);
  }
  // 「賦予雙重AS」再賦予提升攻擊力的效果（效果值：N），可再加持續回合數、主屬性條件
  if ((m = text.match(/在特殊技能「賦予雙重AS」的效果中，再賦予提升攻擊力的效果（效果值：(\d+)）(?:，持續回合數增加(\d+)(?:回合)?)?(?:，裝備此結晶之精靈的主屬性若為((?:[火水雷光闇][、‧・．]?)+)屬性，再增加提升攻擊力的效果（效果值：(\d+)）)?$/))) {
    fx.push({ type: "ssBoost", skills: ["賦予雙重AS"], asAtk: Number(m[1]), ...(m[2] ? { turns: Number(m[2]) } : {}) });
    if (m[3]) fx.push({ type: "ssBoost", skills: ["賦予雙重AS"], asAtk: Number(m[4]), mainAttr: [...m[3].matchAll(/[火水雷光闇]/g)].map((x) => x[0]) });
    label.push(`SS「賦予雙重AS」另賦予攻擊力 +${m[1]}${m[2] ? `、持續 +${m[2]} 回合` : ""}${m[3] ? `（主屬性 ${m[3]} 再 +${m[4]}）` : ""}`);
  }
  if ((m = desc.match(/(火|水|雷|光|闇)屬性問題類型較容易出現(?:（效果值：([\d０-９]+)）)?/))) { const v = m[2] ? Number(m[2].replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248))) : 1; fx.push({ type: "panelBias", attr: m[1], value: v }); label.push(`${m[1]}屬性題較易出現（${v}）`); }
  // 爆擊：selfCrit＝自己答題攻擊的爆擊率（%，與盤面／強化相加）；lCrit＝進 L 時給自己 N 回合爆擊率。「極低機率」沒數字不套用
  if ((m = desc.match(/^有(\d+)[%％]的機率發動爆擊/))) { fx.push({ type: "selfCrit", value: Number(m[1]) }); label.push(`自己爆擊率 +${m[1]}%`); }
  if ((m = desc.match(/^傳奇型態時(?:僅自己)?(?:必定爆擊(\d+)回合|有(\d+)[%％]的機率發動爆擊(\d+)回合)/))) { const p = m[1] ? 100 : Number(m[2]), t = Number(m[1] || m[3]); fx.push({ type: "lCrit", p, turns: t }); label.push(`進 L 時爆擊率 ${p}%（${t} 回合）`); }
  if (/候補清單/.test(desc)) { fx.push({ type: "swapToHelper" }); label.push("換上幫手"); }
  if ((m = desc.match(/給予敵方全體(火|水|雷|光|闇)屬性固定傷害（效果值：(\d+)萬）/)) && /傳奇型態發動時/.test(desc)) {
    fx.push({ type: "onLEnter", fx: [{ type: "fixedDamage", value: Number(m[2]) * 1e4, attr: m[1], pierceIronwall: /貫穿鐵壁/.test(desc) }] });
    label.push(`進 L 時敵全體${m[1]}屬 ${m[2]}萬${/貫穿鐵壁/.test(desc) ? "（貫穿鐵壁）" : ""}`);
  }

  // 能力值：隊友（屬性／複屬性／全體）或自己
  const statRe = new RegExp(`(特殊技能型態的)?(?:純屬性「(${ATTRS})」的?|(主屬性為|複屬性為)?(${ATTRS})屬性的?)?(全體)?(擁有複屬性之)?(?:全體)?隊友的?(攻擊力和HP|攻擊力＆HP|攻擊力&HP|攻擊力|HP)上升(\\d+)點`, "g");
  let team = false;
  // 隊長加成：「若為隊長時又再提升N點」只有隊長；「若為隊長或援助者，則…上升N點」隊長或援助者（shortcut: 援助者以 slot<=0 判斷）
  const ldr = desc.match(/若為隊長時(?:又)?再(?:提升|上升)(\d+)點|裝備此結晶之精靈若為隊長或援助者，則(?:攻擊力|HP)上升(\d+)點/);
  const bonusLeader = ldr ? { bonusLeader: Number(ldr[1] || ldr[2]), ...(ldr[2] ? { bonusLeaderHelper: true } : {}) } : {};
  const raceStat = new RegExp(`種族為(?:(?:${RACES})[、與]?)+的全體隊友(攻擊力和HP|攻擊力|HP)上升`).test(desc); // 這句交給下面的種族規則，不能被當成全體隊友
  for (const s of raceStat ? [] : desc.matchAll(statRe)) {
    team = true;
    const [, ssForm, pure, which, attr, , sub, stat, v] = s; // 純屬性「水」＝只有水、沒有複屬性（面板實測 2026-12-25）
    const bonusSS = desc.match(/(?:若自己為|裝備此結晶之精靈若為)特殊技能型態(?:時|，)?又再上升(\d+)點/); // 特殊技能型態＝還沒進傳奇型態（!inL）
    const filter = pure ? { pure } : sub ? { sub: true } : attr ? (which === "複屬性為" ? { subAttr: attr } : which === "主屬性為" ? { mainAttr: attr } : { attr }) : undefined;
    const bonus = desc.match(/屬性數有?5個時又再上升(\d+)點/);
    const need5 = /屬性數(為|有)?5(個|種)時[^又]*上升/.test(desc) && !bonus;
    for (const st of /攻擊力/.test(stat) && /HP/.test(stat) ? ["atk", "hp"] : [/攻擊力/.test(stat) ? "atk" : "hp"]) {
      const f = { type: isL ? "lTeamStat" : "teamStat", stat: st, value: Number(v), ...(filter ? { filter } : {}) };
      if (bonus) f.bonusAt5 = Number(bonus[1]);
      if (need5) f.needAttrs = 5;
      Object.assign(f, bonusLeader);
      if (ssForm) f.formSS = true;
      if (bonusSS) f.bonusSS = Number(bonusSS[1]);
      fx.push(f);
    }
    label.push(`${pure ? "純" + pure + "屬" : sub ? "複屬性" : attr ? (which || "") + attr + "屬" : "全體"}隊友 ${stat.replace("攻擊力", "攻擊")} +${v}${bonus ? `（5 屬性再 +${bonus[1]}）` : ""}${need5 ? "（5 屬性時）" : ""}${isL ? "（L 中）" : ""}`);
  }
  // 提升（複屬性／主屬性為）X屬性的全體隊友 N 攻擊力／HP
  for (const s of desc.matchAll(/提升(複屬性為|主屬性為)?(火|水|雷|光|闇)屬性(?:的)?全體隊友(\d+)點?(攻擊力和HP|攻擊力|HP)/g)) {
    team = true;
    for (const st of s[4] === "攻擊力和HP" ? ["atk", "hp"] : [s[4] === "HP" ? "hp" : "atk"]) fx.push({ type: isL ? "lTeamStat" : "teamStat", stat: st, value: Number(s[3]), filter: s[1] === "複屬性為" ? { subAttr: s[2] } : s[1] ? { mainAttr: s[2] } : { attr: s[2] }, ...bonusLeader });
    label.push(`${s[1]}${s[2]}屬隊友 ${s[4].replace("攻擊力", "攻擊")} +${s[3]}`);
  }
  // 種族隊友（隊伍中該種族的全體隊友）
  const raceL = `((?:(?:${RACES})[、與]?)+)`;
  for (const [re, ri, si, vi] of [[new RegExp(`提升隊伍中${raceL}種族的全體隊友(\\d+)點(攻擊力和HP|攻擊力|HP)`, "g"), 1, 3, 2], [new RegExp(`提升種族為${raceL}全體隊友的(攻擊力和HP|攻擊力|HP)(\\d+)點`, "g"), 1, 2, 3], [new RegExp(`種族為${raceL}的全體隊友(攻擊力和HP|攻擊力|HP)上升(\\d+)點`, "g"), 1, 2, 3]]) {
    for (const s of /^若為隊長時/.test(desc) ? [] : desc.matchAll(re)) {
      team = true;
      for (const st of s[si] === "攻擊力和HP" ? ["atk", "hp"] : [s[si] === "HP" ? "hp" : "atk"]) fx.push({ type: isL ? "lTeamStat" : "teamStat", stat: st, value: Number(s[vi]), filter: { race: splitList(s[ri]) }, ...bonusLeader });
      label.push(`${s[ri]}種族隊友 ${s[si].replace("攻擊力", "攻擊")} +${s[vi]}`);
    }
  }
  if (!team && !fx.some((f) => f.type === "dmgMult")) {
    for (const s of desc.matchAll(/(攻擊力|HP)上升(\d+)點/g)) {
      fx.push({ type: isL ? "lSelfStat" : "selfStat", stat: s[1] === "HP" ? "hp" : "atk", value: Number(s[2]), ...(isL ? {} : s[1] === "HP" ? { hp: Number(s[2]) } : { atk: Number(s[2]) }) });
      label.push(`自己 ${s[1].replace("攻擊力", "攻擊")} +${s[2]}${isL ? "（L 中）" : ""}`);
    }
    for (const s of desc.matchAll(/(攻擊力|HP)(減少|下降)(\d+)點/g)) {
      fx.push({ type: "selfStat", ...(s[1] === "HP" ? { hp: -Number(s[3]) } : { atk: -Number(s[3]) }) });
      label.push(`自己 ${s[1].replace("攻擊力", "攻擊")} −${s[3]}`);
    }
  }
  if (/使敵方技能的.*失效/.test(desc)) {
    const what = IMMUNE.filter(([re]) => re.test(desc)).map(([, k]) => k);
    fx.push({ type: "immune", what: what.length ? what : ["other"] });
    label.push("免疫：" + desc.replace(/^.*使敵方技能的/, "").replace(/失效.*$/, ""));
  }
  // 有沒模擬的條件（種族、技能型態、機率、回合後…）→ 部分套用
  const partial = sbPartial != null ? sbPartial : /種族|型態，|技能型態|機率|回合後|若裝備|裝備此結晶之精靈若|隊長|EX-AS型態/.test(desc.replace(/^(傳奇型態時(僅自己)?)?有\d+[%％]的機率發動爆擊/, "").replace(/(?:若自己為|裝備此結晶之精靈若為)特殊技能型態(?:時|，)?又再上升\d+點/, "").replace(/種族數攻擊/g, "").replace(/^特殊技能型態的/, "").replace(/，?若為隊長時(?:又)?再(?:提升|上升)\d+點|，裝備此結晶之精靈若為隊長或援助者，則(?:攻擊力|HP)上升\d+點/, "").replace(/種族(?=的全體隊友)/g, ""));
  if (!fx.length && /種族的全體隊友/.test(desc)) return { text: raw, fx: [], applied: false, label: "未套用（種族條件）" };
  if (fx.length) return { text: raw, fx, applied: partial ? "partial" : true, label: label.join("；") + (partial ? "（條件部分未模擬）" : "") };
  if (NOOP.some((re) => re.test(text))) return { text: raw, fx: [], applied: true, label: "不影響模擬" };
  return { text: raw, fx: [], applied: false, label: "未套用（只顯示）" };
}


// ---------- 觸發型／狀態型潛能（打倒敵人、戰鬥結束、任務開始、傳奇型態發動、頭目戰、致命傷害、連鎖保護…） ----------
// 回傳 { fx, applied, label } 或 null（交給下面的一般規則）。機率類（有數字）記在 fx.p，由引擎依 rules.luckyProc 決定算不算；「極低機率」沒數字 → 不收。
const CN = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const pc = "[%％]";
const attrsOf = (t) => [...t.matchAll(/[火水雷光闇]/g)].map((x) => x[0]);
// 「B段位：5，A段位以上：7，S段位：10」→ {B,A,S}：「以上」＝該段位以上都算（有寫更高段位的就用更高段位那條），沒寫「以上」＝只有該段位
const adTiers = (str) => {
  const es = [...str.matchAll(/([BAS])段位(以上)?[：:](\d+)/g)].map((x) => ({ r: "BAS".indexOf(x[1]), up: !!x[2], v: Number(x[3]) }));
  return Object.fromEntries([...""+"BAS"].map((k, r) => [k, es.filter((e) => (e.up ? e.r <= r : e.r === r)).sort((a, b) => b.r - a.r)[0]?.v || 0]));
};
function parseTrigger(desc) {
  let m;
  const out = (fx, label, applied = true) => ({ fx, applied, label });
  // 「X族的攻擊力及HP上升，隊伍中X族精靈越多（少）又再上升（上限值：M）」：全隊 X 族的攻擊力與 HP 加 M×(隊伍中 X 族數)/5（越少＝M×(5−數)/5）。shortcut: 每隻 M/5 是推測（維基沒寫階段，5＝隊伍人數），要精準再校驗
  if ((m = desc.match(new RegExp(`^(?:提升)?((?:(?:${RACES})[、‧・．]?)+?)(?:種族)?的攻擊力(?:及|和)HP(?:上升)?，隊伍中((?:(?:${RACES})[、‧・．]?)+?)精靈越(多|少)又再上升（上限值：(\\d+)）$`)))) {
    const races = splitList(m[1]), byRaceCount = { races, cap: Number(m[4]), ...(m[3] === "少" ? { less: true } : {}) };
    return out(["atk", "hp"].map((stat) => ({ type: "teamStat", stat, value: 0, filter: { race: races }, byRaceCount })), `${races.join("、")} 攻擊力與 HP 隨隊伍中同族精靈${m[3]}而上升（每隻 ${Math.round(byRaceCount.cap / 5)}，上限 ${byRaceCount.cap}）`);
  }
  // 傳奇型態時自己 ATK 提升、受到的傷害增加（或 N 倍）、任何回復失效（結晶的 L 代價）
  if ((m = desc.match(/^傳奇型態時ATK提升(\d+)、受到的傷害(?:增加(\d+)[%％]|([\d.]+)倍)、任何回復失效$/))) {
    const v = m[2] ? 1 + Number(m[2]) / 100 : Number(m[3]);
    return out([{ type: "lSelfStat", stat: "atk", value: Number(m[1]) }, { type: "lTakenMult", value: v }, { type: "lNoHeal" }], `L：自己攻擊 +${m[1]}、受傷 ×${v}、任何回復失效`);
  }
  // AD 計量表（活動關才有）：依段位（B／A／S）給減傷或使敵方技能失效；關卡設了 adRank（B／A／S）才套用，沒設＝不套用（仍算已解析）
  if ((m = desc.match(/^依照AD計量表減輕(?:([火水雷光闇])屬性|(魔法生物|神族|魔族|龍族|天使|妖精|物質|亞人|戰士|術士|鬥士)敵人造成的)傷害（((?:[BAS]段位(?:以上)?[：:]\d+[，、]?)+)）$/))) {
    const ad = adTiers(m[3]);
    return out([{ type: "dmgTakenMult", value: 1, ad, ...(m[1] ? { attrs: [m[1]] } : { races: [m[2]] }) }], `AD 計量表減輕${m[1] ? m[1] + "屬性" : m[2] + "敵人"}傷害（B ${ad.B}%／A ${ad.A}%／S ${ad.S}%；關卡設 AD 段位才套用）`);
  }
  if ((m = desc.match(/^依照AD計量表有機率使敵方技能的(毒攻擊、屬性弱化|死亡秒針)失效（((?:[BAS]段位(?:以上)?[：:]\d+[，、]?)+)）$/))) {
    const ad = adTiers(m[2]), what = IMMUNE.filter(([re]) => re.test(m[1])).map(([, k]) => k);
    return out([{ type: "immune", what, ad }], `AD 計量表使敵方${m[1]}失效（B ${ad.B}%／A ${ad.A}%／S ${ad.S}%；關卡設 AD 段位才套用，機率依 luckyProc）`);
  }
  // 於一次任務中僅限一次：解除全體隊友的恐怖及回復反轉，並回復HP／賦予阻隔傷害。「可任意發動」是玩家手動時機（玩家確認）：比照資產魔法，傳奇型態時燈亮，手順「NP解除恐怖」才發動（引擎 castManual）
  if ((m = desc.match(/^於一次任務中，僅限一次解除全體隊友的恐怖及回復反轉(?:，(?:並|再)?回復(全部HP|HP（效果值：(\d+)）))?(?:，(?:再|並)賦予全體隊友阻隔傷害效果(\d+)回合(?:500以下傷害失效\d+回合)?（效果值：(\d+)）)?（處於傳奇模式狀態時可任意發動）$/))) {
    const g = [{ type: "cleanseFear" }];
    if (m[1]) g.push({ type: "heal", pct: m[2] ? Number(m[2]) : 100 });
    if (m[3]) g.push({ type: "allyBlock", value: Number(m[4]), turns: Number(m[3]), mode: "flat" });
    return out([{ type: "manualCast", name: "解除恐怖", fx: g }], "任務中一次：解除恐怖／回復反轉" + (m[1] ? "、回復" : "") + (m[3] ? `、阻隔傷害 ${m[4]}（${m[3]} 回合）` : "") + "（傳奇型態時燈亮，手順「NP解除恐怖」才發動）");
  }
  if (desc === "使強制前進失效") return out([{ type: "immune", what: ["forceAdvance"] }], "強制前進失效（我方任一人裝備即整隊免疫；shortcut: 強制前進是全隊效果，不分個人）");
  if (/^使在AD計量表B～S段位發動的AS攻擊倍率上升效果失效$/.test(desc)) return out([], "AD 計量表的 AS 倍率上升失效（模擬器沒有 AD 的 AS 倍率上升，無影響）"); // shortcut: 模擬器沒做 AD 計量表段位的 AS 倍率上升（adGauge 只記錄），要精準再做
  // 每當打倒 N 個敵人時 …
  if ((m = desc.match(/^每當打倒(\d+)個敵人時，?(.+?)(?:。使用EXAS時無效。?)?$/))) {
    const n = Number(m[1]), t = m[2];
    let g, w;
    if ((w = t.match(/^隊友的HP回復(\d+)[%％]$/))) g = { type: "heal", pct: Number(w[1]) };
    else if ((w = t.match(/^隊友的MAXHP消耗(\d+)[%％]$/))) g = { type: "teamHpCost", pct: Number(w[1]) };
    else if ((w = t.match(/^連鎖數(加|扣|減)(\d+)$/))) g = { type: "chainAdd", value: (w[1] === "加" ? 1 : -1) * Number(w[2]) };
    else if ((w = t.match(/^提升自己的攻擊力(\d+)回合（效果值：(\d+)）$/))) g = { type: "atkBuff", self: true, value: Number(w[2]), turns: Number(w[1]) };
    else if ((w = t.match(/^保護連鎖數(\d+)回合$/))) g = { type: "chainProtect", turns: Number(w[1]) };
    if (g) return out([{ type: "onKill", n, fx: [g] }], `每打倒 ${n} 隻：${t}${/EXAS/.test(desc) ? "（使用 EXAS 時無效：未模擬）" : ""}`, /EXAS/.test(desc) ? "partial" : true);
  }
  // 每當打倒敵人時，賦予自己（攻擊特殊技能傷害／答題攻擊傷害）提升（打倒 N 張卡片達上限值…），之後再賦予基礎能力數值
  if ((m = desc.match(/^每當打倒敵人時，賦予自己提升攻擊特殊技能傷害(及答題攻擊傷害)?的效果|^每當打倒敵人時，賦予自己答題攻擊傷害提升的效果/))) {
    const caps = (desc.match(/打倒(\d+)張卡片達上限值：([\d、]+)/) || []);
    const base = desc.match(/再賦予提升基礎能力數值的效果（攻擊力：(\d+)、HP：(\d+)、持續回合數：(\d+)）/);
    if (caps[1]) {
      const [a, b] = caps[2].split("、").map(Number), both = !!m[1], onlyAs = !/攻擊特殊技能傷害/.test(m[0]);
      return out([{ type: "killStack", cards: Number(caps[1]), ...(onlyAs ? { as: a } : { ss: a, ...(both ? { as: b } : {}) }), ...(base ? { base: { atk: Number(base[1]), hp: Number(base[2]), turns: Number(base[3]) } } : {}) }], `打倒敵人累積：${onlyAs ? `答題傷害 +${a}` : `攻擊 SS 傷害 +${a}${both ? `、答題傷害 +${b}` : ""}`}（${caps[1]} 隻達上限）${base ? `，之後 ATK／HP +${base[1]}（${base[3]} 回合）` : ""}`);
    }
  }
  if ((m = desc.match(/^任務開始時賦予增加連鎖數(\d+)的效果$/))) return out([{ type: "chainStart", value: Number(m[1]) }], `開場連鎖 +${m[1]}`);
  if ((m = desc.match(/^給予敵方最後一擊時，隊友的HP回復(\d+)[%％]$/))) return out([{ type: "lastHitHeal", pct: Number(m[1]) }], `最後一擊：隊友回復 ${m[1]}%`);
  // 戰鬥結束後回復（全體隊友／「系列名」精靈）
  if ((m = desc.match(/^(傳奇型態時，)?戰鬥結束後，?回復(?:全體隊友|「([^」]+)」精靈)(\d+)[%％]HP/))) return out([{ type: "endHeal", pct: Number(m[3]), ...(m[2] ? { series: m[2] } : {}), ...(m[1] ? { needL: true } : {}) }], `戰鬥結束後回復${m[2] ? `「${m[2]}」精靈` : "全體隊友"} ${m[3]}%${m[1] ? "（傳奇型態時）" : ""}`, m[2] ? "partial" : true); // series：卡片資料沒有系列欄位，引擎用卡名包含系列名判斷
  if ((m = desc.match(/^任務開始時，特殊技能「([^」]+)」以(?:蓄積|累積)(\d+)[%％]的狀態開始$/))) return out([{ type: "ssStartCharge", skills: [m[1]], pct: Number(m[2]) }], `任務開始 SS「${m[1]}」蓄積 ${m[2]}%`);
  if ((m = desc.match(/^剩餘HP在(\d+)[%％]以上時，即使遭受致命傷害，也有(\d+)[%％]的機率存活/))) return out([{ type: "survive", minPct: Number(m[1]), p: Number(m[2]) }], `HP≥${m[1]}% 致命傷害 ${m[2]}% 存活${m[2] === "100" ? "" : "（機率類：預設不算，rules.luckyProc 開啟時 ≥50% 視為必定）"}`, true); // 機率類：引擎依 rules.luckyProc 決定算不算（procOK），所以算已建模
  if ((m = desc.match(/^於一次任務中，僅限([一二三四五六七八九]|\d+)次保護連鎖數$/))) return out([{ type: "chainProtectTimes", n: CN[m[1]] || Number(m[1]) }], `答錯保留連鎖 ${CN[m[1]] || m[1]} 次`);
  if (/^1次任務中僅1次，可以在問答不正確時將解題狀態回復為選擇問題類型之前/.test(desc)) return out([{ type: "undoWrong" }], "答錯一次當作沒答錯（每任務 1 次）");
  if ((m = desc.match(/^裝備此結晶之(?:([火水雷光闇])屬性)?精靈的(攻擊力及HP|HP|攻擊力)提升能力數值效果不受詛咒影響/))) return out([{ type: "curseProof", stats: m[2] === "HP" ? ["hp"] : m[2] === "攻擊力" ? ["atk"] : ["atk", "hp"], ...(m[1] ? { attr: m[1] } : {}) }], `${m[1] || ""}屬精靈 ${m[2]} 提升不受詛咒`);
  if ((m = desc.match(/^種族為((?:(?:戰士|術士|神族|魔族|龍族|天使|妖精|物質|魔法生物|亞人|鬥士)[、與]?)+)者(HP|攻擊力)上升(\d+)點$/))) return out([{ type: "selfStat", race: splitList(m[1]), stat: m[2] === "HP" ? "hp" : "atk", value: Number(m[3]), [m[2] === "HP" ? "hp" : "atk"]: Number(m[3]) }], `種族為 ${m[1]} 的自己 ${m[2]} +${m[3]}`);
  if ((m = desc.match(/^僅於一般地區提升(\d+)點(攻擊力|HP)$/))) { const st = m[2] === "HP" ? "hp" : "atk"; return out([{ type: "selfStat", stat: st, value: Number(m[1]), [st]: Number(m[1]) }], `一般地區 ${m[2]} +${m[1]}（shortcut: 不分一般／活動地區，一律套用；活動關要自己關掉）`, "partial"); }
  if ((m = desc.match(/^(?:減輕(\d+)[%％]((?:(?:AbCd|魔族|神族|天使)[、與]?)+)敵人造成的傷害|減輕來自((?:(?:AbCd|魔族|神族|天使)[、與]?)+)敵人的全屬性傷害(\d+)[%％]|減輕(\d+)[%％]((?:(?:魔族|神族|天使|戰士|術士|龍族|妖精|物質|魔法生物|亞人)[、與]?)*AbCd(?:[、與]?(?:魔族|神族|天使|戰士|術士|龍族|妖精|物質|魔法生物|亞人))*)敵人造成的(?:全屬性)?傷害)$/))) {
    const pct = Number(m[1] || m[4] || m[5]), races = splitList(m[2] || m[3] || m[6]);
    return out([{ type: "dmgTakenMult", value: 1 - pct / 100, races }], `${races.join("、")}敵人傷害 −${pct}%`);
  }
  // 進入頭目戰時（有機率：數字記在 p；「極低機率」不收）
  if ((m = desc.match(/^進入頭目戰時，(?:有(\d+)[%％]機率)?(.+?)(?:（部分任務中無效；效果不會重複）)?$/)) && !/極|低機率/.test(desc)) {
    const p = m[1] ? Number(m[1]) : undefined, t = m[2];
    let g, w;
    if (/^使隊伍全體精靈的技能充填全滿$/.test(t)) g = [{ type: "chargeTeam", value: 999 }];
    else if ((w = t.match(/^賦予隊伍全體精靈特殊技能使用次數\+(\d+)的效果(\d+)回合$/))) g = [{ type: "ssReuse", uses: Number(w[1]), turns: Number(w[2]), to: "all" }];
    else if ((w = t.match(/^在(\d+)回合之內，將全體隊友AS攻擊次數提升為2次，再給予提升攻擊力的效果（效果值：(\d+)）$/))) g = [{ type: "asExtra", who: null, times: 1, turns: Number(w[1]) }, { type: "atkBuff", who: null, value: Number(w[2]), turns: Number(w[1]) }];
    if (g) return out([{ type: "onBossEnter", fx: g.map((x) => (p ? { ...x, p } : x)) }], `進頭目戰：${t}${p ? `（${p}%；機率類依 luckyProc）` : ""}`, true);
  }
  // 刻印：金剛／會心／反擊（自己，或「目標種族」的單一隊友）。條件「強敵出現」或「經過5回合」時可發動 → shortcut: 只在進頭目戰時發動（沒有「強敵」旗標），5 回合那條沒模擬
  if ((m = desc.match(/^(?:[^：【]+：)?(金剛|會心|反擊)：【效果】(賦予自己|對目標種族的單一隊友賦予)(.+?)的刻印(\d+)回合(?:\/【目標種族】([^/]+))?\/【條件】「強敵出現」或是「經過5回合」時可發動/))) {
    const eff = m[3].match(/反擊（效果值：(\d+)）/);
    const g = { type: "engrave", kind: m[1], turns: Number(m[4]), ...(eff ? { eff: Number(eff[1]) } : {}), ...(m[5] ? { races: splitList(m[5]) } : {}) };
    return out([{ type: "onBossEnter", fx: [g] }], `刻印「${m[1]}」${m[2] === "賦予自己" ? "自己" : "目標種族隊友"} ${m[4]} 回合（進頭目戰時）`, "partial");
  }
  // 佩刀結晶：自己全屬性弱化（受傷 +N%，永續）；這位的潛在結晶被無效／被拆時（玩家確認，不是免疫擋下技能）：敵方技能（強制奪取潛在結晶）→弱化發動的敵人，隊友技能（結晶彈、結晶解放強化）→弱化發動技能的那位隊友（引擎 swordTrigger）
  if ((m = desc.match(/^賦予裝備的精靈全屬性弱化效果（效果值：(\d+)，持續回合數：∞），因敵方技能或隊友技能而使技能效果失效時，賦予敵方單體全屬性弱化效果（效果值：(\d+)，持續回合數：∞）/))) return out([{ type: "dmgTakenMult", value: 1 + Number(m[1]) / 100 }, { type: "swordWeak", enemy: Number(m[2]) }], `自己受傷 +${m[1]}%；結晶被拆時弱化發動的敵人／隊友 ${m[2]}%（shortcut: 只接強制奪取潛在結晶、結晶彈、結晶解放強化）`, "partial");
  if (/^傳奇型態時可任意變身，並使能力變化/.test(desc)) return out([{ type: "transform" }], "傳奇型態時可變身（手順「NP變身」換成 form2）"); // 變身／化龍：換成維基「<id>-2」頁的卡片（card.form2）
  // 傳奇型態時（發動當下）：弱化／延遲／虛無／AS 次數／回復／減傷／連鎖／阻隔。每段都認得才收（否則交給舊規則）
  if ((m = desc.match(/^傳奇型態時[，、]?(.+?)。?$/))) {
    const fx = [], labels = [];
    const t = m[1];
    let w;
    if ((w = t.match(/^在(\d+)回合之內，?將自己的AS攻擊次數提升為(\d+)次(?:，並提升自己的攻擊力[（(]效果值：(\d+)[)）])?$/))) {
      fx.push({ type: "asExtra", self: true, times: Number(w[2]) - 1, turns: Number(w[1]) }); labels.push(`AS 次數 ×${w[2]}（${w[1]} 回合）`);
      if (w[3]) { fx.push({ type: "atkBuff", self: true, value: Number(w[3]), turns: Number(w[1]) }); labels.push(`自己攻擊 +${w[3]}`); }
    } else for (const c of t.split(/，並?|、|並/)) {
      if ((w = c.match(/^使敵方(單體|全體)對(全屬性|(?:[火水雷光闇][、‧・]?)+屬性)的防禦力弱化(\d+)回合（效果值：(\d+)[)）]$/))) {
        for (const a of w[2] === "全屬性" ? ["all"] : attrsOf(w[2])) fx.push({ type: "attrWeaken", attr: a, value: Number(w[4]), turns: Number(w[3]), ...(w[1] === "單體" ? { one: true } : {}) });
        labels.push(`敵${w[1]} ${w[2]}防禦弱化 ${w[4]}（${w[3]} 回合）`);
      } else if ((w = c.match(/^(?:有(\d+)[%％]機率)?使攻擊延遲(\d+)回合$/))) { fx.push({ type: "delay", turns: Number(w[2]), ...(w[1] ? { p: Number(w[1]) } : {}) }); labels.push(`${w[1] ? w[1] + "% " : ""}攻擊延遲 ${w[2]} 回合`); }
      else if ((w = c.match(/^(\d+)回合後使敵方(單體|全體)化為虛無（對部分敵方無效）$/))) { fx.push({ type: "timedKill", after: Number(w[1]), ...(w[2] === "全體" ? { all: true } : {}) }); labels.push(`${w[1]} 回合後敵${w[2]}虛無`); }
      else if ((w = c.match(/^回復(\d+)[%％]HP$/))) { fx.push({ type: "heal", self: true, pct: Number(w[1]) }); labels.push(`自己回復 ${w[1]}%`); } // shortcut: 「回復 N%HP」沒寫對象，當自己
      else if ((w = c.match(/^賦予隊友減輕傷害(\d+)[%％]效果(\d+)回合$/))) { fx.push({ type: "teamReduce", value: Number(w[1]), turns: Number(w[2]) }); labels.push(`隊友減傷 ${w[1]}%（${w[2]} 回合）`); }
      else if ((w = c.match(/^賦予連鎖數([加減+-])(\d+)的效果$/))) { fx.push({ type: "chainAdd", value: (/[加+]/.test(w[1]) ? 1 : -1) * Number(w[2]) }); labels.push(`連鎖 ${/[加+]/.test(w[1]) ? "+" : "−"}${w[2]}`); }
      else if ((w = c.match(/^(全隊|僅自己)(?:有(\d+)[%％]機率)?可?迴避敵人的攻擊(\d+)回合$/))) { fx.push({ type: "dodge", turns: Number(w[3]), ...(w[1] === "僅自己" ? { self: true } : {}), ...(w[2] ? { p: Number(w[2]) } : {}) }); labels.push(`${w[2] ? w[2] + "% " : ""}${w[1]}迴避攻擊 ${w[3]} 回合`); }
      else if ((w = c.match(/^(?:給予隊友|使)(\d+)以下的全屬性傷害失效(\d+)回合$/))) { fx.push({ type: "allyBlock", value: Number(w[1]), turns: Number(w[2]) }); labels.push(`${w[1]} 以下傷害失效 ${w[2]} 回合`); }
      else { fx.length = 0; break; }
    }
    if (fx.length) return out([{ type: "onLEnter", fx }], `進 L：${labels.join("、")}${fx.some((g) => g.p) ? "（機率類依 luckyProc）" : ""}`, true);
  }
  return null;
}

// ---------- 達成型：【條件】達成「…」／【效果】…、資產魔法（依卡片 id 查 data/asset-magic.json） ----------
// 條件計數到了就自動施放一次效果（SS 解析），之後從頭再數（shortcut: 維基沒寫是否每次任務限一次，當作可重複；要限次再加 once）。
// 計數：lCount 傳奇型態次數／answers 答對題數／ssTotal 發動 SS 總次數／ss: 指定 SS 名稱／asHits 解答傷害次數／asDmg 累積答題傷害／hpFull HP 回滿次數／fastN N 秒內答對
let ASSET = {};
export const setAssetMagic = (t) => { ASSET = t || {}; };
function achieveCond(text) {
  const t = text.replace(/[＜【]/g, "<").replace(/[＞】]/g, ">").replace(/％/g, "%");
  const inner = (t.match(/「(.+)」/) || [])[1] || "";
  const outerN = Number((t.replace(inner, "").match(/(\d+)次/) || [])[1]) || 1;
  let m;
  if ((m = inner.match(/^全體隊友發動(\d+)次傳奇型態$/))) return { key: "lCount", n: Number(m[1]) };
  if ((m = inner.match(/^正確答題(\d+)次$/))) return { key: "answers", n: Number(m[1]) };
  if ((m = inner.match(/^(\d+)秒以內正確答題(\d+)次$/))) return { key: "fast" + m[1], n: Number(m[2]) };
  if ((m = inner.match(/^在任務的解答中給予敵人傷害(\d+)次$/))) return { key: "asHits", n: Number(m[1]) };
  if ((m = inner.match(/^任務中的解答所給予的累積追加傷害達到(\d+)萬以上$/))) return { key: "asDmg", n: Number(m[1]) * 1e4 }; // shortcut: 追加傷害算成全隊答題攻擊累計傷害（同 parseLCondition）
  if (/^HP從未滿100%變為100%$/.test(inner)) return { key: "hpFull", n: outerN };
  if ((m = inner.match(/^(?:全體)?隊友發動(\d+)次特殊技能$|^發動特殊技能(\d+)次$/))) return { key: "ssTotal", n: Number(m[1] || m[2]) };
  if (/^(?:隊友|我方)發動特殊技能/.test(inner)) { const names = [...inner.matchAll(/<([^>]+)>/g)].map((x) => x[1]); if (names.length) return { key: "ss", names, n: outerN }; } // shortcut: 「隊友」連自己發動的也算
  return null;
}
function parseAchieve(desc, cardId) {
  let m, cond, eff, name = "", manual = false;
  if (/\[\[資產魔法\]\]/.test(desc)) {
    manual = true; // 資產魔法：達成後燈亮，由玩家在手順寫「NP資產魔法」才施放（玩家說明）
    const a = ASSET[cardId];
    if (!a) return { fx: [], applied: false, label: `未套用（資產魔法：資料表沒有卡片 ${cardId ?? "?"}）` };
    [cond, eff, name] = [a.cond, a.ss, a.name];
  } else if ((m = desc.match(/^(?:[^：【]+：)?【條件】(.+?)\/+【效果】(?:<([^>]+)>)?(.+)$/))) [cond, name, eff] = [m[1], m[2] || "", m[3]];
  else return null;
  const c = achieveCond(cond);
  if (!c) return { fx: [], applied: false, label: `未套用（達成條件沒模擬：${cond}）` };
  eff = eff.replace(/撃/g, "擊").replace(/値/g, "值").replace(/提昇/g, "提升");
  let fx, full, label, drop = false;
  eff = eff.replace(/，並在[一二三四五六七八九\d]+回合之間，給予我方全體特殊效果（回復：[\d.]+倍）/, () => ((drop = true), "")) // shortcut: 回復倍率效果沒模擬（先沒算），要精準再加回復倍率狀態
    .replace(/賦予我方全體提升能力數值效果（攻擊力＆HP：(\d+)、上限值：(\d+)）/, "賦予全體隊友提升能力數值的效果（攻擊力＆HP：$1，上限值：$2）");
  if ((m = eff.match(/與敵方單體進入決鬥狀態，並賦予自己減輕全屬性傷害與持續回復的效果（效果值：(\d+)、(\d+)）/))) { // 決鬥鎖定由引擎 duel 處理
    fx = [{ type: "duel", reduce: Number(m[1]), regen: Number(m[2]) }]; full = true; label = `決鬥：自己減傷 ${m[1]}%、回復 ${m[2]}%`;
    // 潛能「單挑」由玩家主動發動（玩家確認 2026-12-31）。這裡的 desc 已去掉名稱，用句型分：潛能「…」達成N次；結晶「寂寞糰子」達成「…」N次，還沒確認，照舊自動
    if (/」達成\d+次$/.test(cond)) { manual = true; name = "單挑"; label += "（燈亮後手順「NP單挑」才發動）"; }
  } else {
    const r = parseSS(eff, { type: name });
    fx = r.fx; full = r.status === "full" && !drop; label = `${name || "效果"}（${eff.slice(0, 40)}）`;
  }
  if (!fx.length) return { fx: [], applied: false, label: `未套用（達成型效果沒模擬：${eff.slice(0, 50)}）` };
  return { fx: [{ type: "onAchieve", cond: c, name, ...(manual && { manual: true }), fx }], applied: full ? true : "partial", label: `達成 ${cond.replace(/[「」]/g, "").replace(/^達成/, "").slice(0, 40)} 時：${label}` };
}

// 維基「傳奇型態條件」文字 → lCondition
// 次數型（answers／colorsAnswered／hpFull／hitsTaken／fast／asDmg）EX-AS 模式從上次離開 L 後重新計；狀態型（chain／leader）每次看當下
export function parseLCondition(text) {
  const conds = [];
  const re = /正確答題(\d+)次|「正確答題」(?:達成)?(\d+)次|連鎖數達(\d+)次?以上|正確回答(\d+)色(以上)?的?問題類型」?(?:達成)?(?:(\d+)次)?|隊友精靈的HP從未滿\d+[%％]變為\d+[%％]」?(?:達成)?(\d+)次|(設為隊長)|隊友精靈受到傷害合計(\d+)次|在(\d+)秒內正確答題(\d+)次|累積追加傷害量達(\d+)萬以上|消耗(\d+)連鎖/g;
  for (const m of text.matchAll(re)) {
    if (m[1] || m[2]) conds.push({ type: "answers", n: Number(m[1] || m[2]) });
    else if (m[3]) conds.push({ type: "chain", n: Number(m[3]) });
    else if (m[4]) conds.push({ type: "colorsAnswered", n: Number(m[4]), ...(m[5] ? {} : { exact: true }), ...(Number(m[6]) > 1 ? { times: Number(m[6]) } : {}) }); // 老寫法「N色以上」沒寫次數＝1 次；沒寫「以上」＝剛好 N 色
    else if (m[7]) conds.push({ type: "hpFull", n: Number(m[7]) });
    else if (m[8]) conds.push({ type: "leader" });
    else if (m[9]) conds.push({ type: "hitsTaken", n: Number(m[9]) });
    else if (m[10]) conds.push({ type: "fast", sec: Number(m[10]), n: Number(m[11]) });
    else if (m[12]) conds.push({ type: "asDmg", n: Number(m[12]) * 1e4 }); // shortcut: 「追加傷害」算成全隊答題攻擊的累計傷害，之後要精準再只算加重傷害那一段
    else if (m[13]) conds.push({ type: "chainSpend", n: Number(m[13]) }); // 沒建模：EX-AS 模式不會進 L 並警告
  }
  if (!conds.length) return null;
  if (conds.length === 1) return conds[0];
  return /或|任何/.test(text) ? { any: conds } : { all: conds }; // shortcut: 多個條件沒寫「或／任何一個」就當全部都要
}

// EX-AS 效果文字（as2.exText）→ { turns（null＝條件式，離開條件才收）, mods（答題時的修飾）, items（賦予全體隊友的回復／減傷／加攻，ex＝「若為EX-AS精靈」較大的數值）, fx（其他走 SS 解析）, rest }
const EXKIND = (s) => (/回復/.test(s) ? "regen" : /減輕/.test(s) ? "reduce" : /增加連鎖數/.test(s) ? "chain" : /攻擊力/.test(s) ? "atk" : null);
export function parseExEffect(text) {
  const out = { turns: null, mods: {}, items: [], exItems: [], fx: [], rest: [] };
  let t = String(text || "").replace(/\s+/g, "").replace(/％/g, "%").replace(/値/g, "值"), m; // 維基偶爾把「效果值」寫成「效果値」
  const orig = t;
  if ((m = t.match(/【持續回合數：(?:(\d+)回合|達成條件時)】/))) { if (m[1]) out.turns = Number(m[1]); else out.condMarker = true; t = t.replace(m[0], ""); }
  let [base, ...exs] = t.split(/，?若為EX-AS的?精靈則/);
  let exMain = exs.join("");
  if (exMain.includes("。")) { const i = exMain.indexOf("。"); base += exMain.slice(i); exMain = exMain.slice(0, i); } // 「若為…」只管到句號，後面的句子是大家共通的
  const turn = (v) => { if (v != null && out.turns == null) out.turns = Number(v); };
  const take = (re, fn) => { base = base.replace(re, (...a) => { fn(a); return "，"; }); };
  // 「賦予全體隊友 A、B 及 C 的效果［N回合］（效果值：a、b、c）」；EX-AS 那句常省略 A，效果值個數＝前面那句的個數時依前句順序對應
  const triple = (seg, items, order) => seg.replace(/賦予(?:(EX-AS)的)?(?:全體隊友)?(不為EX-AS的精靈時)?([^（，。]*?)的效果(?:(\d+)回合)?（效果值：([\d、]+)(?:[，、]持續回合數：(\d+))?）/g, (all, onlyEx, notEx, names, tn, vals, dur) => {
    const ns = names.split(/以及|[、及和]/).map(EXKIND), vs = vals.split("、").map(Number);
    if (order && vs.length === order.length) ns.splice(0, ns.length, ...order);
    if (ns.length !== vs.length || ns.some((k) => !k) || (items === out.exItems && ns.includes("chain"))) return all;
    turn(tn); turn(dur); // shortcut: 「持續回合數」＝EX-AS 持續回合（沒寫「N回合」時）；各效果各自的回合數不分開算
    ns.forEach((k, i) => { if (k === "chain") out.mods.chainTemp = vs[i]; else items.push({ k, v: vs[i], ...(onlyEx ? { only: "ex" } : notEx ? { only: "nonEx" } : {}) }); }); // only：「賦予EX-AS的全體隊友」＝只給 EX-AS 模式的隊友，「不為EX-AS的精靈時」＝只給非 EX-AS 的 // 增加連鎖數＝既有的 mods.chainTemp（L 期間每題加連鎖）
    return "";
  });
  take(/(?:在)?(\d+)回合內，?/, (a) => { turn(a[1]); });
  // 防禦連鎖（保護連鎖數）：敵方「連鎖數封印／連鎖數解除／減少連鎖」無效，並在擋下時增加連鎖數 N 次。要排在下面「增加連鎖數N次」前面，免得 N 被當成每題加的連鎖。shortcut: 「HP100%」看發動者自己的 HP；「賦予防禦連鎖並增加連鎖數…越多則增加越多」那種把兩句拆開寫的沒建模
  take(/(?:與|並|再)?賦予防禦連鎖(?:(\d+)回合)?，?(?:問題類型擁有(\d)種顏色且|(HP100%)且)?遭受敵方技能[「<]連鎖數封印[」>]、[「<]連鎖數解除[」>]、[「<]減少連鎖[」>]時，?(?:再?增加連鎖數(\d+)次|再賦予增加連鎖數的效果（效果值：(\d+)）)(?:，問題類型擁有(\d)種以上的顏色時則連鎖數反擊效果值由\d+提升為(\d+))?/, (a) => {
    turn(a[1]);
    out.fx.push({ type: "chainProtect", turns: 1, bonus: Number(a[4] || a[5]), ...(a[2] ? { colors: Number(a[2]) } : {}), ...(a[3] ? { hpFull: true } : {}), ...(a[6] ? { up: { colors: Number(a[6]), value: Number(a[7]) } } : {}) });
  });
  base = triple(base, out.items);
  if (exMain) { const left = triple(exMain.startsWith("賦予") ? exMain : "賦予" + exMain, out.exItems, out.items.map((x) => x.k)); if (left) out.rest.push(left); }
  // 條件式（mods.when）：達到門檻（累計承受傷害次數／任務累計顏色數）才「貫穿…／AS範圍轉為全體化／再加重傷害」，引擎 exWhen 每題判斷；分段傷害（上限值：N次M）＝線性累計（mods.effCounter，同 SS 的 byCounter）
  const PNAME = "防禦|阻隔傷害|屬性吸收|鐵壁防禦|多層防護|防護牆|屬性免疫";
  const pierceOf = (l) => ({ def: /(?<!鐵壁)防禦/.test(l), block: /阻隔/.test(l), absorb: /吸收/.test(l), ...(/鐵壁/.test(l) ? { iron: true } : {}), ...(/多層防護/.test(l) ? { barrier: true } : {}), ...(/防護牆/.test(l) ? { wall: true } : {}) });
  // 連續攻擊（芙洛琳）：每次 AS 拆成 N 下，效果值平分（實測：ARES 4-2 第 5 回合 3 次 AS × 5 下）
  take(/依照答題攻擊給予敵人傷害的次數連續攻擊敵方單體（效果值：(\d+)次、?(\d+)，(\d+)次以上：(\d+)次、?(\d+)，(\d+)次以上：(\d+)次、?(\d+)）/, (a) => { const n = a.map(Number); out.mods.combo = { byAsHits: [[0, { hits: n[1], eff: n[2] }], [n[3], { hits: n[4], eff: n[5] }], [n[6], { hits: n[7], eff: n[8] }]] }; });
  let crysEff = null;
  take(/依照裝備中的潛在結晶數發動多次AS，並加重傷害（0個：(\d+)、(\d+)次，1個：(\d+)、(\d+)次，2個以上：(\d+)、(\d+)次）/, (a) => { crysEff = [a[1], a[3], a[5]].map(Number); out.mods.timesV = { byCrystals: [a[2], a[4], a[6]].map(Number) }; });
  // 題目類別條件（孔秋）
  take(/，?如果答題類型是動漫和遊戲・生活常識，?則額外貫穿多層防護/, () => { (out.mods.when ||= []).push({ cond: { catIn: ["動", "生"] }, pierce: { barrier: true } }); });
  take(/，?如果答題類型是動漫和遊戲・生活常識，?則發動(\d+)次AS/, (a) => { (out.mods.when ||= []).push({ cond: { catIn: ["動", "生"] }, times: Number(a[1]) }); });
  // 青龍偃月刀：多屬性弱化、決鬥時較大、N 連鎖再貫穿＋加重
  take(/賦予敵方單體([火水雷光闇](?:[、・][火水雷光闇])+)屬性弱化(\d+)回合（效果值：(\d+)(?:，處於決鬥狀態時：(\d+))?）/, (a) => { for (const at of a[1].split(/[、・]/)) out.fx.push({ type: "attrWeaken", attr: at, value: Number(a[3]), turns: Number(a[2]), keepTurns: true, one: true, ...(a[4] ? { extra: [{ cond: { duel: true }, value: a[4] - a[3] }] } : {}) }); });
  take(/賦予增加連鎖數的效果（效果值：(\d+)，處於決鬥狀態時：(\d+)）/, (a) => { out.mods.chainTemp = Number(a[1]); (out.mods.when ||= []).push({ cond: { duel: true }, chain: a[2] - a[1] }); });
  take(new RegExp(`，?(\\d+)連鎖時再貫穿((?:${PNAME})(?:[、・及](?:${PNAME}))*)，加重傷害（效果值：(\\d+)）`), (a) => { (out.mods.when ||= []).push({ cond: { chainAtLeast: Number(a[1]) }, pierce: pierceOf(a[2]), eff: Number(a[3]) }); });
  const whenParse = (tail, unit) => {
    const r = [];
    for (const seg of tail.split("，").filter(Boolean)) {
      const w = seg.match(new RegExp(`^(?:任務中的)?(?:累計承受傷害次數為)?(\\d+)${unit}以上時(.+)$`)); if (!w) return null;
      const cond = unit === "次" ? { hitsTakenAtLeast: Number(w[1]) } : { colorsTotalAtLeast: Number(w[1]) }; let a;
      if ((a = w[2].match(new RegExp(`^再?貫穿((?:${PNAME})(?:[、・及](?:${PNAME}))*)$`)))) r.push({ cond, pierce: pierceOf(a[1]) });
      else if (w[2] === "AS範圍轉為全體化") r.push({ cond, all: true });
      else if ((a = w[2].match(/^再?(?:加重|提升)傷害（效果值：(\d+)）$/))) r.push({ cond, eff: Number(a[1]) });
      else return null;
    }
    return r;
  };
  for (const [re, unit, counter] of [[/依照(?:任務中的)?累計承受傷害次數(?:提升|加重)傷害（上限值：(\d+)次(\d+)）((?:，(?:任務中的)?(?:累計承受傷害次數為)?\d+次以上時[^，。]*)*)/, "次", "hitsTaken"], [/依照(?:任務中)?(?:回答的)?問題類型的?顏色(?:總)?數量加重傷害（上限值：(\d+)種顏色(\d+)）((?:，\d+種顏色以上時[^，。]*)*)/, "種顏色", "colorsTotal"]]) {
    base = base.replace(re, (all, cap, max, tail) => {
      const w = whenParse(tail, unit); if (!w) return all;
      (out.mods.effCounter ||= []).push({ counter, cap: Number(cap), max: Number(max) }); // shortcut: 線性（推測，同 SS 的 byCounter）
      if (w.length) (out.mods.when ||= []).push(...w);
      return "，";
    });
  }
  // 顏色數量分段「再加重傷害」＝增量（K10 玩家確認）：「…並加重傷害（效果值：500），任務中回答的問題類型的顏色數量為15種顏色以上時再貫穿防禦，加重傷害（效果值：1000），30種顏色以上時又再加重傷害（效果值：1500）」＝500／15 色 +1000／30 色再 +1500（共 3000）。mods.when 每段只放增量，引擎 exWhen 達標的段全部加總
  take(new RegExp(`，?(?:任務中)?回答的問題類型(?:的)?顏色(?:總)?數量為(\\d+)種顏色以上時，?(?:再?貫穿((?:${PNAME})(?:[、・及](?:${PNAME}))*)，)?(?:又)?再?加重傷害（效果值：(\\d+)）((?:，\\d+種顏色以上時(?:又)?再加重傷害（效果值：\\d+）)*)`), (a) => {
    const w = { cond: { colorsTotalAtLeast: Number(a[1]) }, eff: Number(a[3]) }; if (a[2]) w.pierce = pierceOf(a[2]); (out.mods.when ||= []).push(w);
    for (const t of a[4].matchAll(/(\d+)種顏色以上時(?:又)?再加重傷害（效果值：(\d+)）/g)) out.mods.when.push({ cond: { colorsTotalAtLeast: Number(t[1]) }, eff: Number(t[2]) });
  });
  // 「任務中回答的問題類型的顏色數量為15種顏色以上時再貫穿防禦・阻隔傷害」（只有貫穿；後面帶「加重傷害（效果值）」的總值／增量不明，留 rest）＝條件式貫穿（mods.when，同上 whenParse）；要比下面無條件的「貫穿X」先取走
  take(new RegExp(`，?(?:任務中)?回答的問題類型(?:的)?顏色(?:總)?數量為(\\d+)種顏色以上時再?貫穿((?:${PNAME})(?:[、・及](?:${PNAME}))*)(?![、・及，]*[防阻屬鐵多])(?!，加重傷害)`), (a) => { (out.mods.when ||= []).push({ cond: { colorsTotalAtLeast: Number(a[1]) }, pierce: pierceOf(a[2]) }); });
  take(/依照裝備中的潛在結晶數(?:提升|加重)傷害（0個：(\d+)[、，]1個(以上)?：(\d+)(?:[、，]2個(以上)?：(\d+))?）/, (a) => { out.mods.effV = { byCrystals: a[5] != null ? [Number(a[1]), Number(a[3]), Number(a[5])] : [Number(a[1]), Number(a[3])] }; });
  if (crysEff) { const v = out.mods.effV?.byCrystals || [0]; out.mods.effV = { byCrystals: crysEff.map((x, i) => x + v[Math.min(i, v.length - 1)]) }; }
  // 接在上面條件式貫穿後面的「，8種顏色以上時又再加重傷害（效果值：700）」＝增量；這題的顏色數「問題類型擁有N種顏色（以上）時（又）再加重傷害（效果值：X）」也是增量（引擎 condOK colorsAtLeast）
  take(/，?(?<!擁有)(\d+)種顏色以上時(?:又)?再加重傷害（效果值：(\d+)）/, (a) => { (out.mods.when ||= []).push({ cond: { colorsTotalAtLeast: Number(a[1]) }, eff: Number(a[2]) }); });
  take(/，?問題類型擁有(\d)種顏色(?:以上)?時(?:又)?再加重(?:傷害)?（效果值：(\d+)）/, (a) => { (out.mods.when ||= []).push({ cond: { colorsAtLeast: Number(a[1]) }, eff: Number(a[2]) }); });
  // 「加重傷害（效果值：A，條件時：B）」＝條件成立時總值 B（加成＝B−A）
  take(/(?:加重|提升)傷害（效果值：(\d+)[，、](處於提升基礎能力數值狀態時|陷入特殊技能封印狀態時|HP(\d+)%(以上|以下)時)：(\d+)）/, (a) => {
    out.mods.eff = Number(a[1]); const d = Number(a[5]) - Number(a[1]);
    if (a[3]) out.mods.effHp = { pct: Number(a[3]), eff: d, below: a[4] === "以下" };
    else (out.mods.when ||= []).push({ cond: /封印/.test(a[2]) ? { sealed: true } : { statBoosted: true }, eff: d });
  });
  take(/，?種族為([^，。]+?)的精靈越多，則又再提升（效果值：(\d+)）（上限：(\d+)階段）/, (a) => { if (out.mods.chainTemp) out.mods.chainPerCount = { races: a[1].split("、"), eff: Number(a[2]), max: Number(a[3]) }; else return; });
  // 「類型為演藝、動漫和遊戲、生活常識時，提升全體隊友的能力數值（攻擊力：A、HP：H）（上限值：C）」：L 期間答到那類題（手順標 (演)(動)(生)…）就加一次（引擎 catStat）
  take(/，?類型為((?:演藝|動漫和遊戲|生活常識|文科|理科|計算|國語|運動|時事|英語|特殊問題類型)(?:、(?:演藝|動漫和遊戲|生活常識|文科|理科|計算|國語|運動|時事|英語|特殊問題類型))*)時，提升全體隊友的能力數值（(?:攻擊力：(\d+)、HP：(\d+)|攻擊力＆HP：(\d+)、上限值：(\d+))）(?:（上限值：(\d+)）)?/, (a) => {
    const CATS = { 動漫和遊戲: "動", 生活常識: "生", 文科: "文", 理科: "理", 計算: "算", 演藝: "演", 國語: "國", 運動: "運", 時事: "時", 英語: "英", 特殊問題類型: "特", "特殊問題類型（活動）": "特", 活動: "特" };
    out.mods.catStat = { cats: a[1].split("、").map((x) => CATS[x]), atk: Number(a[2] ?? a[4]), hp: Number(a[3] ?? a[4]), cap: Number(a[6] ?? a[5]) };
  });
  take(/，?類型為[^，。]*?(?:演藝|動漫和遊戲|生活常識)[^，。]*?時，[^。]*/, () => { out.note = [...(out.note || []), "題目類型條件（演藝等）不成立"]; }); // shortcut: 模擬器沒有題目類型，「類型為演藝…時」的加成當成不成立（偏低），要精準再加題目類型
  // 剩餘HP在N%以下時再貫穿防護牆等（mods.when，cond hpBelow＝發動者 HP）
  take(new RegExp(`，?(?:剩餘)?HP在(\\d+)%以下時，?再?貫穿((?:${PNAME})(?:[、・及，](?:${PNAME}))*)`), (a) => { (out.mods.when ||= []).push({ cond: { hpBelow: Number(a[1]) }, pierce: pierceOf(a[2]) }); });
  // 依隊伍持有屬性數賦予全體特殊效果（1種：…、2種：…）：隊伍屬性數 ≥ N 種的每一段都生效（累加，玩家確認；mods.attrTier，引擎 exTiers 在進場時選段）。每段認得才收；shortcut: 段內「異常狀態物理反擊／傷害減免／貫穿…」沒建模的整句留 rest
  // 依隊伍中某主／複屬性（純屬性）精靈「名」數分段（1名：…、2名：…）同一套，mods.tierWho＝對象，引擎以符合的精靈數選段
  base = base.replace(/依(?:照)?隊伍(?:中)?(?:持有(?:的)?屬性(?:數)?|「([^」]+)」的精靈數)，?賦予全體(?:隊友)?(?:特殊)?效果(?:(\d+)回合)?（([^（）]+)）/, (all, who, tn, inner) => {
    const tiers = {};
    for (const cl of inner.split(/[、，](?=\d+[種名])/)) {
      const c = cl.match(/^(\d+)(?:種屬性|種|名)：(.+)$/), v = (re) => Number(c?.[2].match(re)?.[1]); if (!c) return all;
      const t = (tiers[c[1]] = { items: [], fx: [] }); let a;
      if (/^增加連鎖數「效果值：\d+」$/.test(c[2])) t.chain = v(/(\d+)/);
      else if (/^強化傷害「效果值：\d+」$/.test(c[2])) t.eff = v(/(\d+)/);
      else if (/^減輕全屬性傷害「效果值：\d+」$/.test(c[2])) t.items.push({ k: "reduce", v: v(/(\d+)/) });
      else if (/^(?:阻隔傷害|傷害減免)「效果值：\d+」$/.test(c[2])) t.items.push({ k: "block", v: v(/(\d+)/), mode: "flat" });
      else if (/^回復「效果值：\d+」$/.test(c[2])) t.items.push({ k: "regen", v: v(/(\d+)/) });
      else if (/^反擊「效果值：\d+」$/.test(c[2])) t.items.push({ k: "counter", eff: v(/(\d+)/) });
      else if (/^起死回生「效果值：\d+」$/.test(c[2])) t.items.push({ k: "guts", pct: v(/(\d+)/) });
      else if ((a = c[2].match(/^提升(\d+)攻擊力和HP(?:的能力數值)?「上限值：?(\d+)(?:、\d+)?」$/) || c[2].match(/^提升()能力數值「攻擊力＆HP：(\d+)[，、]上限值?：?(\d+)」$/))) t.fx.push({ type: "statUp", atk: Number(a[1] || a[2]), hp: Number(a[1] || a[2]), cap: Number(a[3] || a[2]) });
      else if ((a = c[2].match(/^提升能力數值「攻擊力：(\d+)、HP：(\d+)、上限：(\d+)」$/))) t.fx.push({ type: "statUp", atk: Number(a[1]), hp: Number(a[2]), cap: Number(a[3]) });
      else return all;
    }
    if (who) { const w = parseWho(`「${who}」`); if (!w) return all; out.mods.tierWho = w; }
    turn(tn); out.attrTier = tiers; return "，";
  });
  // 隊伍中純屬性的精靈越多：使全體隊友 N 以下的傷害失效／增加連鎖數 N 次（每隻，上限 5 階段）
  take(/(?:依照隊伍中純屬性的精靈數，)?使全體隊友的全屬性傷害失效（效果值：(\d+)）（上限：5階段）/, (a) => { out.items.push({ k: "block", v: Number(a[1]), perPure: true }); });
  take(/隊伍中純屬性的精靈越多增加連鎖數越多（效果值：(\d+)）（上限：5階段）/, (a) => { out.mods.chainPerPure = Number(a[1]); });
  // 連續攻擊敵方 N 次＝AS 發動 N 次（連續化）
  take(/，?連續攻擊敵方(?:單體)?(\d+)次/, (a) => { out.mods.times = Number(a[1]); });
  // 依隊伍屬性數／累計承受傷害次數分段增加連鎖數（引擎 mods.chainV，用 pick 的 byAttrs／byHitsTaken）
  take(/依照(隊伍中持有的屬性數|累計承受傷害次數)，?(?:賦予)?增加連鎖數(?:的效果)?（效果值：(\d+)((?:，\d+(?:種|次)以上：\d+|，\d+種：\d+)*)）/, (a) => {
    const tiers = [[0, Number(a[2])], ...[...a[3].matchAll(/，(\d+)(?:種|次)以上?：(\d+)|，(\d+)種：(\d+)/g)].map((x) => [Number(x[1] ?? x[3]), Number(x[2] ?? x[4])])];
    out.mods.chainV = a[1].startsWith("隊伍") ? { byAttrs: tiers } : { byHitsTaken: tiers };
  });
  take(/依照裝備中的潛在結晶數賦予增加連鎖數的效果（0個：(\d+)，1個：(\d+)，2個：(\d+)）/, (a) => { out.mods.chainV = { byCrystals: [Number(a[1]), Number(a[2]), Number(a[3])] }; });
  // 消耗自己左／右方精靈 MAXHP 的 N%，依消耗量再加重傷害（上限：消耗 X 時 Y），回合結束吸收消耗量的 Z%（shortcut: 吸收當下立刻結算）
  take(/消耗自己(左|右)方精靈MAXHP的(\d+)%(?:，提升傷害（效果值：(\d+)）)?[，並]*依照此技能效果消耗的HP量再加重傷害（上限值：消耗(\d+)萬時(\d+)），在回合結束後進一步吸收以此技能效果所消耗HP的(\d+)%/, (a) => { if (a[3]) out.mods.eff = Number(a[3]); out.mods.drain = { side: a[1], pct: Number(a[2]), capHp: Number(a[4]) * 1e4, capEff: Number(a[5]), absorb: Number(a[6]) }; });
  // 屬性特效：X＝隊伍擁有的屬性，X 數量越多再提升（每隻 per，上限 5 階段）
  take(/(?:貫穿防禦)?(?:提升|加重)給予X屬性(?:敵人|敵方)?的特效傷害(?:(\d+)回合)?（效果值：(\d+)）（X是隊伍(?:中|內)(?:持有|擁有)的屬性），X數量越多，則又再提升特效傷害（效果值：(\d+)）(?:（上限：\d+階段）)?/, (a) => { turn(a[1]); (out.mods.specials ||= []).push({ party: true, eff: Number(a[2]), per: Number(a[3]) }); });
  // 賦予全體隊友使指定敵方技能失效（失效時的能力值提升沒模擬）
  take(/賦予(?:全體隊友|全體)使指定敵方技能失效的效果，敵方技能失效時(?:則)?再(?:賦予)?提升基礎能力數值(?:的效果)?（攻擊力＆HP：\d+，持續(?:回合數：|)\d+(?:回合)?）\/\/【(?:指定的)?敵方技能】：([^。]+)/, (a) => {
    const M = { 毒: "poison", 屬性弱化: "attrWeaken", 特殊技能封印: "ssSeal", 答題技能封印: "asSeal", 死亡秒針: "deathTimer", 消除技能充填: "skillDischarge", 強制前進: "forceAdvance" };
    out.items.push({ k: "immune", what: a[1].split("、").map((n) => M[n]).filter(Boolean) }); // shortcut: 失效後的基礎能力提升沒做（要有「敵方技能被擋下」事件）；EX-AS 結束不收回免疫
  });
  take(/(?:連續)?(\d+)回合發動(\d+)次AS/, (a) => { turn(a[1]); out.mods.times = Number(a[2]); });
  take(/發動(\d+)次AS/, (a) => { out.mods.times = Number(a[1]); });
  take(/將?(?:AS)?(?:範圍)?轉為全體化(?:(\d+)回合)?/, (a) => { turn(a[1]); out.mods.all = true; });
  take(/貫穿((?:防禦|阻隔傷害|屬性吸收|鐵壁防禦|多層防護|防護牆|屬性免疫)(?:[、・及](?:防禦|阻隔傷害|屬性吸收|鐵壁防禦|多層防護|防護牆|屬性免疫))*)(?:(\d+)回合)?/, (a) => { turn(a[2]); out.mods.pierce = { def: /(?<!鐵壁)防禦/.test(a[1]), block: /阻隔/.test(a[1]), absorb: /吸收/.test(a[1]), ...(/鐵壁/.test(a[1]) ? { iron: true } : {}), ...(/多層防護/.test(a[1]) ? { barrier: true } : {}), ...(/防護牆/.test(a[1]) ? { wall: true } : {}) }; }); // 防護牆、屬性免疫模擬器沒有，貫穿它們＝沒有可算的效果 // 只無視寫到的那一類（玩家確認）：防禦＝敵方防禦（defs）、阻隔傷害＝阻隔（block）、屬性吸收＝目前沒模擬
  // 條件式加成要排在一般「加重傷害（效果值）」前面，免得被當成基礎值（「再」＝加在基礎值上）
  take(/，?(?<!消耗)(\d+)連鎖時再(?:加重|提升)傷害（效果值：(\d+)）/, (a) => { out.mods.effChainAt = { n: Number(a[1]), eff: Number(a[2]) }; });
  take(/，?剩餘HP在(\d+)%(以上|以下)時再?(?:加重|提升)傷害（效果值：(\d+)）/, (a) => { out.mods.effHp = { pct: Number(a[1]), eff: Number(a[3]), below: a[2] === "以下" }; });
  take(/，?若處於異常狀態，又再提升（效果值：(\d+)）/, (a) => { out.mods.effAbn = Number(a[1]); }); // 異常狀態＝詛咒／中毒／封印（同 condOK 的 abnormal）
  take(/加重傷害（效果值：(\d+)）/, (a) => { out.mods.eff = Number(a[1]); });
  // 賦予敵方中毒／弱化：「N回合（效果值：A，持續回合數：B）」N＝EX-AS 持續、B＝中毒／弱化的回合；沒有「持續回合數」時 N 就是中毒／弱化的回合（keepTurns：引擎不要把回合數蓋成 EX-AS 的）
  take(/賦予敵方(單體|全體)中毒效果(?:(\d+)回合)?（效果值：(\d+)，持續回合數：(\d+)）/, (a) => { turn(a[2]); out.fx.push({ type: "enemyPoison", target: a[1] === "全體" ? "all" : "single", value: Number(a[3]), turns: Number(a[4]), keepTurns: true }); });
  take(/(?:，?並)?賦予中毒效果（效果值：(\d+)，持續回合數：(\d+)）/, (a) => { out.fx.push({ type: "enemyPoison", target: "single", value: Number(a[1]), turns: Number(a[2]), keepTurns: true }); }); // shortcut: 接在「賦予敵方單體…弱化」後面，當成同一個單體
  take(/賦予敵方(單體|全體)(全|[火水雷光闇無])屬性弱化(?:(\d+)回合)?（效果值：(\d+)(?:，持續回合數：(\d+))?）/, (a) => { if (a[5]) turn(a[3]); out.fx.push({ type: "attrWeaken", attr: a[2] === "全" ? "all" : a[2], value: Number(a[4]), turns: Number(a[5] || a[3]), keepTurns: true, ...(a[1] === "單體" ? { one: true } : {}) }); });
  // 提升傷害（＝加重傷害）、N 連鎖時又再加重／提升：沿用既有 mods
  take(/(?:提升|加重)(?:給予敵方(?:單體)?的)?傷害(?:(\d+)回合)?（效果值：(\d+)）/, (a) => { turn(a[1]); out.mods.eff = Number(a[2]); });
  take(/(?<!消耗)(\d+)連鎖時(?:則)?又再(?:加重|提升)（效果值：(\d+)）/, (a) => { out.mods.effChainAt = { n: Number(a[1]), eff: Number(a[2]) }; });
  // 特效傷害：對屬性或「中毒／阻隔傷害／防禦／屬性弱化」狀態的敵人加成（盜取、挑釁、屬性免疫等沒建模的狀態不收，留在 rest）
  take(/(?:提升|加重)給予((?:[火水雷光闇無][、・]?)+屬性|(?:(?:中毒|阻隔傷害|防禦|屬性弱化|提升能力數值)[、・]?)+狀態)之?敵[人方]的特效傷害(?:(\d+)回合)?（效果值：(\d+)）/, (a) => { turn(a[2]); const at = a[1].endsWith("屬性"); out.mods.specials = [...(out.mods.specials || []), at ? { attrs: attrsOf(a[1]), eff: Number(a[3]) } : { states: a[1].replace(/狀態$/, "").split(/[、・]/), eff: Number(a[3]) }]; });
  take(/(?:，?並)?(?:敵方若為|若為)([火水雷光闇無、]+)屬性的?(?:敵方單體)?時再提升特效傷害（效果值：(\d+)）/, (a) => { (out.mods.specials ||= []).push({ attrs: attrsOf(a[1]), eff: Number(a[2]) }); });
  take(new RegExp(`(?:加重|提升)傷害（效果值：(\\d+)，(\\d+)ch以上：額外貫穿(${PNAME})，(\\d+)ch以上：效果值上升至(\\d+)）`), (a) => { out.mods.eff = Number(a[1]); (out.mods.when ||= []).push({ cond: { chainAtLeast: Number(a[2]) }, pierce: pierceOf(a[3]) }, { cond: { chainAtLeast: Number(a[4]) }, eff: Number(a[5]) - Number(a[1]) }); });
  take(/（持續回合數：(\d+)）/, (a) => { turn(a[1]); });
  take(/提升全體隊友的能力數值（攻擊力：(\d+)、HP：(\d+)）（上限值：(\d+)）/, (a) => { out.fx.push({ type: "statUp", atk: Number(a[1]), hp: Number(a[2]), cap: Number(a[3]) }); });
  take(/消耗(\d+)連鎖時則?又再加重（效果值：(\d+)）/, (a) => { out.mods.effChain = { n: Number(a[1]), eff: Number(a[2]) }; });
  take(/剩餘HP在(\d+)%(以上|以下)時則?又再加重（效果值：(\d+)）/, (a) => { out.mods.effHp = { pct: Number(a[1]), eff: Number(a[3]), below: a[2] === "以下" }; });
  take(/(\d+)連鎖時傷害又再提升（效果值：(\d+)）/, (a) => { out.mods.effChainAt = { n: Number(a[1]), eff: Number(a[2]) }; });
  take(/增加連鎖數(\d+)次(?:(\d+)回合)?/, (a) => { turn(a[2]); out.mods.chainTemp = Number(a[1]); }); // 欄位沿用舊名 chainTemp，但引擎是一般加連鎖數（st.chain += N，L 期間每題每位各加一次；玩家確認）
  take(/，?(\d+)連鎖時提升為(\d+)次/g, (a) => { if (!out.mods.chainTemp) return; (out.mods.chainTiers ||= []).push([Number(a[1]), Number(a[2])]); }); // 增加連鎖數 N 次，M 連鎖時提升為 K 次（引擎依當下連鎖取最高一段）
  take(/依照連鎖數加重傷害（效果值：(\d+)[，、](\d+)ch以上：(\d+)）/, (a) => { out.mods.eff = Number(a[1]); out.mods.effChainAt = { n: Number(a[2]), eff: Number(a[3]) - Number(a[1]) }; }); // 總值寫法：N ch 以上時總共 B，所以加成＝B−A
  take(/賦予增加連鎖數的效果（效果值：(\d+)）/, (a) => { out.mods.chainTemp = Number(a[1]); });
  take(/(僅自己|只有自己|全體隊友再?)對敵方的行動進行反擊(?:(\d+)回合)?（效果值：(\d+)）/, (a) => { turn(a[2]); out.items.push({ k: "counter", self: /自己/.test(a[1]), eff: Number(a[3]) }); });
  // 復活（起死回生）：對象＝隊友精靈／全體隊友（全隊）或自己（僅限自己）；HP＝「以N%HP狀態」或「（效果值：N）」。寫了「剩餘HP在…時」「HP100%時」前置條件的沒收（留 rest）
  take(/(?:，?並)?(僅)?(?:使|讓)遭受致命傷害的(隊友精靈|自己|全體隊友)(?:以(\d+)%HP狀態)?復活(?:一次)?(?:（僅限一次）)?(?:（效果值：(\d+)(?:[，、]HP20%以下時：(\d+))?）)?/, (a) => { out.items.push({ k: "guts", pct: Number(a[3] || a[4] || 100), ...(a[5] ? { low: Number(a[5]) } : {}), ...(a[2] === "自己" ? { self: true } : {}) }); }); // low＝被救的人受致命傷前 HP 在 20% 以下時改用的復活 HP（K14）
  take(/提升(?:([火水雷光闇])屬性)?全體隊友的攻擊力（效果值：(\d+)）(?:，(?:複屬性為([火水雷光闇])屬性時|(擁有複屬性的精靈))又再提升（效果值：(\d+)）)?/, (a) => { out.items.push({ k: "atk", v: Number(a[2]), ...(a[1] ? { attr: a[1] } : {}) }); if (a[5]) out.items.push({ k: "atk", v: Number(a[5]), ...(a[1] ? { attr: a[1] } : {}), ...(a[3] ? { sub: a[3] } : { hasSub: true }) }); });
  take(/，?(?:並且?)?從隊友(?:受到|承受)的傷害變化為固定(\d+)傷害(?:（低於\d+傷害時無變化）)?/, (a) => { out.items.push({ k: "cover", v: Number(a[1]) }); }); // 掩護（引擎 ownLoss）
  take(/使?(?:全體隊友)?(\d+)以下的全屬性傷害失效(?:(\d+)回合)?(?:，剩餘HP在(\d+)%以下時則使全體隊友(\d+)以下的全屬性傷害失效)?/, (a) => { turn(a[2]); out.items.push({ k: "block", v: Number(a[1]), ...(a[3] ? { low: { pct: Number(a[3]), v: Number(a[4]) } } : {}) }); });
  // 「獲得阻隔傷害的效果」「減輕受到的N點傷害」＝每一下固定扣 N（引擎 allyBlockMode flat，同純粹夢魔 L 實測）；跟「N以下失效」同值並存時固定扣較強，引擎只留 flat
  take(/(?:在(\d+)回合內)?(?:減輕全體隊友受到的(\d+)點全屬性傷害|全體隊友獲得阻隔傷害的效果（效果值：(\d+)）)/, (a) => { turn(a[1]); out.items.push({ k: "block", v: Number(a[2] || a[3]), mode: "flat" }); });
  take(/減輕(?:全體隊友的)?(?:全屬性)?傷害（效果值：(\d+)）/, (a) => { out.items.push({ k: "reduce", v: Number(a[1]) }); });
  take(/減輕(\d+)%全屬性傷害/, (a) => { out.items.push({ k: "reduce", v: Number(a[1]) }); });
  take(/達成條件時|(\d+)回合(?=，|。|$)/, (a) => { turn(a[1]); });
  for (const piece of base.split("。").map((p) => p.replace(/^[，並再且]+|[，並再且]+$/g, "").replace(/，[，並再且]*/g, "，")).filter(Boolean)) {
    const r = parseSS(piece);
    if (r.fx.length) out.fx.push(...r.fx);
    if (r.status !== "full") out.rest.push(r.rest || piece);
  }
  // 沒有明確標記時，持續回合＝效果文字裡第一個「N回合」（不算「…」引號內）；明確寫「達成條件時」的維持條件式
  if (/^達成條件時/.test(orig) && !/\d+回合/.test(orig)) out.turns = null; // 括號裡的「持續回合數：2」是附帶效果的，不是 L 的（天音：連鎖維持就一直是 L，玩家確認）
  if (out.turns == null && !out.condMarker && (m = orig.replace(/「[^」]*」/g, "").match(/(\d+)回合/))) out.turns = Number(m[1]);
  return out;
}
