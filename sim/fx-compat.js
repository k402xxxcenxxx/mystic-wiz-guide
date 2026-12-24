// 補充解析器（skillfx-more.js／potfx-more.js）的效果 → 主引擎（engine.js）認得的效果。
// 規則以主解析器為準：只有主解析器讀不完整的原文才會走到這裡；任何一個效果或欄位翻不過來就整句放棄（回傳 null），維持主解析器的「部分建模」。
import { parseBig, parseAS as moreAS } from "./skillfx-more.js";

class No extends Error {}
const no = (why) => { throw new No(why); };
const RACES = ["神族", "魔族", "龍族", "天使", "妖精", "物質", "魔法生物", "亞人", "戰士", "術士", "鬥士", "AbCd"];
const others = (races) => RACES.filter((r) => !races.includes(r));
const raceList = (b) => (b.except ? others(b.races) : b.races);
const CAT = { 動漫和遊戲: "動", 生活常識: "生", 文科: "文", 理科: "理", 運動: "運", 演藝: "演" };
const cats = (l) => l.map((c) => CAT[c] || no("類別 " + c));
const COUNTER = { revCount: "swaps", asFired: "asCount" };
let asN = false; // 這句寫的是「發動的AS數量」：補充解析器記成 asHits，主引擎是 asCount
const ctr = (k) => COUNTER[k] || (k === "asHits" && asN ? "asCount" : k);
const BY = { ssUsed: "bySsUsed", colorsTotal: "byColorsTotal", hitsTaken: "byHitsTaken", revCount: "bySwaps", asHits: "byAsHits", healed: "byHealed", statusIcons: "byIcons", damageTaken: "byDmgTaken" };
const val = (v) => (v?.byCtr ? { [BY[v.byCtr.k] || no("分段 " + v.byCtr.k)]: v.byCtr.table } : v);

function keep(o, keys, what) { for (const k in o) if (o[k] !== undefined && !keys.includes(k)) no(`${what}.${k}`); return o; }

const CONDS = ["chainAtLeast", "consumeChain", "hpBelow", "hpAbove", "cursed", "poisoned", "leader", "colorsAtLeast", "ssUsedAtLeast", "hitsTakenAtLeast", "abnormal", "onlySelfAttr", "atkAtLeast", "crystalsAtMost", "fastAnswer", "limitBreak"];
function cond(c) {
  if (!c) return c;
  const o = {};
  for (const k in c) {
    const v = c[k];
    if (CONDS.includes(k)) o[k] = v;
    else if (k === "ctrAtLeast" || k === "counterAtLeast") {
      const [key, n, ...more] = k === "ctrAtLeast" ? [v.k, v.n] : Object.entries(v).flat();
      if (more.length || o.counterAtLeast) no("多個累計條件");
      if (key === "ssUsed") o.ssUsedAtLeast = n; else if (key === "hitsTaken") o.hitsTakenAtLeast = n; else if (key === "colorsTotal") o.colorsTotalAtLeast = n;
      else o.counterAtLeast = { k: ctr(key), n };
    } else if (k === "any") o.or = v.map(cond);
    else if (k === "baseUp") o.statBoosted = v;
    else if (k === "hpStatAtLeast") o.maxHpAtLeast = v;
    else if (k === "subSealed") o.subSeal = v;
    else if (k === "sealedOrCursed") o.cursedOrSealed = v;
    else if (k === "catIn") o.catIn = cats(v);
    else no("條件 " + k);
  }
  return o;
}
function who(w) {
  if (!w) return w;
  if (w.or) return { or: w.or.map(who) };
  if (w.single) return { anyPure: true };
  if (w.races) return { races: raceList(w) };
  if (w.sub && w.sub !== "any" && w.sub.length > 1) return { or: [...w.sub.matchAll(/[火水雷光闇]/g)].map((m) => ({ ...w, sub: m[0] })) };
  return keep(w, ["main", "sub", "pure", "anyPure", "hasSub", "hasAttr", "legend"], "who");
}
const extra = (l) => l.map((x) => ({ ...x, ...(x.cond ? { cond: cond(x.cond) } : {}) }));
function perCount(l) {
  return l.map((p) => {
    keep(p, ["eff", "races", "except", "raceKinds", "attrs", "who", "legend", "ex", "max"], "perCount");
    const { except, legend, ex, ...q } = p;
    return { ...q, ...(p.races ? { races: raceList(p) } : {}), ...(p.who ? { who: who(p.who) } : legend || ex ? { who: { legend: true } } : {}) };
  });
}
// 共用欄位；回傳新物件
function common(f) {
  const g = { ...f };
  if (g.cond) g.cond = cond(g.cond);
  if (g.who) g.who = who(g.who);
  if (g.extra) g.extra = extra(g.extra);
  if (g.perCount) g.perCount = perCount(g.perCount);
  if (g.alt) g.alt = { ...g.alt, cond: cond(g.alt.cond) };
  for (const k of ["pct", "eff", "value", "turns", "hits"]) if (g[k]?.byCtr) g[k] = val(g[k]);
  if (g.byCounter) g.byCounter = [].concat(g.byCounter).map((b) => ({ ...keep(b, ["counter", "cap", "max", "alt"], "byCounter"), counter: ctr(b.counter), ...(b.alt ? { alt: { ...b.alt, cond: cond(b.alt.cond) } } : {}) }));
  if (g.capRaise) g.capRaise = g.capRaise.map((r) => ({ ...r, ...(r.cond ? { cond: cond(r.cond) } : {}) }));
  // 「若為隊長時」被當成種族「隊長」
  if (g.raceBonus?.races.includes("隊長")) { g.extra = [...(g.extra || []), { cond: { leader: true }, [/^as/.test(g.type) ? "eff" : "value"]: g.raceBonus.eff }]; delete g.raceBonus; }
  if (g.raceBonus) g.raceBonus = { races: raceList(g.raceBonus), eff: g.raceBonus.eff };
  return g;
}

const FIELDS = { // 主引擎認得的欄位；多出來的一律放棄
  asDamage: ["target", "eff", "cond", "extra", "onlyAttr", "special", "raceSpecial", "stateSpecial", "perCount", "perRace", "perDead", "raceBonus", "hits", "hitsIf", "hitsSplit", "lifesteal", "lowHpBonus", "lowHpAt", "selfMult", "byCounter", "pierceBarrier", "perPartyAttr"],
  asHeal: ["pct", "flat", "cond", "extra", "filter", "perCount", "subBonus", "raceBonus"],
  asTeamBuff: ["value", "cond", "extra", "filter", "who", "perCount", "subBonus", "raceBonus", "byCounter"],
  asPartyReduce: ["value", "stages", "cap", "cond", "extra", "perCount"],
  asTeamCost: ["pct", "cond"], asSelfCost: ["pct", "cond"], asChainAdd: ["value", "cond"], asSelfCharge: ["value", "cond"], asAllyBlock: ["value", "turns", "cond", "perCount"], asWeaken: ["value", "turns", "attrs", "cond"],
  damage: ["target", "attrs", "pct", "hits", "ignoreReflect", "ignoreReflectAt", "alt", "extra", "cond", "perCount", "byNeighbor", "extraByAttrs", "extraByPure", "extraByUnify", "perAlive", "byCounter", "consumeAllChain", "consumeEach", "drainCharge", "escalate", "allyDecay", "special", "plus100", "atTurnEnd", "chainPerHit", "chainPerKill", "extraByAttrsAlt", "leaveOneUnder"],
  ratioDamage: ["target", "pct", "extra", "cond"], enemyPoison: ["target", "value", "turns", "extra", "cond"], dot: ["attr", "pct", "turns"], timedDamage: ["attr", "pct", "after", "target", "extra", "cond"], timedKill: ["after", "all", "cond"],
  attrWeaken: ["attr", "value", "turns", "extra", "one", "cond"], delay: ["turns", "one", "extra", "cond"], dispel: ["what", "cond", "extra"],
  statUp: ["atk", "hp", "value", "cap", "per", "base", "scale", "who", "perWho", "filter", "extra", "only", "stages", "self", "cond"],
  atkBuff: ["value", "turns", "filter", "who", "self", "extra", "perCount", "subBonus", "raceBonus", "byCounter", "perKill", "perHit", "scale", "drain", "cond", "crit", "critExtra"],
  heal: ["pct", "flat", "self", "filter", "extra", "subBonus", "perCount", "cond"], regen: ["pct", "turns", "extra", "cond", "stack", "selfOnly"], teamReduce: ["value", "turns", "attrs", "extra", "selfOnly", "cond"], allyBlock: ["value", "turns", "mode", "cond", "extra"],
  panelSpecial: ["c1", "c2", "c3", "turns", "extra", "unify"], panelSet: ["colors", "turns", "partial"], asMult: ["who", "max", "turns", "alt"], asExtra: ["who", "times", "eff", "turns", "self"], asBoostTeam: ["attrs", "turns", "boosts", "self"],
  chainAdd: ["value", "cond"], chargeTeam: ["value", "filter", "extra", "cond"], chargeSelf: ["value", "cond"], chargeNeighbors: ["value", "cond"], chargeSide: ["dir", "count", "value", "cond"], chargePerKill: ["value", "max", "self"], chargeUp: ["turns", "cond"],
  teamDamagePct: ["pct", "cond"], selfDamagePct: ["pct", "cond"], hpDrain: ["pct", "flat", "self", "filter", "turns", "cond"], selfSeal: ["turns", "team"], revive: ["pct", "cond"], counter: ["turns", "eff", "extra", "cond", "lowHp"], guts: ["pct", "turns", "cond"], cleanseAilment: [],
  allyFixedDmg: ["value", "who", "attr", "exceptSelf", "not", "cond"], attrSwap: ["who", "turns", "first", "cap", "capAt"], cdReduce: ["per", "by", "min", "counters"], ssReuse: ["to", "uses", "turns"], ssLimit: ["max"], ssAmp: ["value", "turns", "extra"], ssAmpAll: ["value", "turns"],
  hitCharge: ["counter", "every", "value", "turns", "filter"], stealGuard: ["pct", "who", "self"], accumField: ["who", "turns", "right", "wrong", "cats", "catRight"], limitBreak: ["turns", "attr", "mult", "selfChargeIfNot"], adversity: ["turns"], copySkill: [], chainProtect: ["turns"],
};
const known = (f) => keep(f, ["type", ...(FIELDS[f.type] || no("效果 " + f.type))], f.type);

function asOne(f0, text) {
  if (["asTier", "asCounter", "asGuts", "asPoison", "asStatUp"].includes(f0.type)) no(f0.type);
  const f = common(f0);
  if (f.type === "asChain") f.type = "asChainAdd";
  if (f.type === "asHealFlat") { f.type = "asHeal"; f.flat = f.value; delete f.value; }
  if (f.type === "asTeamBuff" && !/隊友/.test(text)) { // 沒寫「隊友」的「提升攻擊力」＝自己的傷害（主規則）
    if (!/效果值/.test(text) || f.subBonus || f.filter) no("提升攻擊力對象");
    f.type = "asDamage"; f.eff = f.value; delete f.value;
  }
  if (f.type === "asTeamBuff") {
    if (f.whoBonus) { const w = f.whoBonus.who; if (f.subBonus || !w.pure) no("whoBonus"); f.subBonus = { pure: w.pure, value: f.whoBonus.value }; delete f.whoBonus; }
    if (f.subPerCount) { f.perCount = [...(f.perCount || []), { who: who(f.subPerCount.who), eff: f.subPerCount.eff, forSub: true }]; delete f.subPerCount; }
  }
  if (f.type === "asDamage") {
    f.target ||= "single";
    if (f.perCountHits) {
      for (const h of perCount(f.perCountHits)) { const key = JSON.stringify({ ...h, eff: 0 }), p = (f.perCount ||= []).find((x) => JSON.stringify({ ...x, eff: 0 }) === key); if (p) p.hits = h.eff; else f.perCount.push({ ...h, eff: 0, hits: h.eff }); }
      delete f.perCountHits;
    }
    if (f.hitsAlt) {
      const l = [].concat(f.hitsAlt).map((a) => ({ hits: a.hits, cond: cond(a.cond) })), only = (k) => l.every((a) => Object.keys(a.cond).join() === k);
      if (typeof f.hits !== "number") f.hits = f.hits ?? 1;
      if (only("chainAtLeast")) f.hits = { byChain: [[0, f.hits], ...l.map((a) => [a.cond.chainAtLeast, a.hits])] };
      else if (only("colorsAtLeast")) f.hits = { byColors: [[1, f.hits], ...l.map((a) => [a.cond.colorsAtLeast, a.hits])] };
      else if (l.length === 1) f.hitsIf = l[0]; else no("hitsAlt");
      delete f.hitsAlt;
    }
    if (f.teamSpecial) { f.eff = val(f.teamSpecial.eff); f.onlyAttr = { party: true }; if (f.teamSpecial.per) f.perPartyAttr = f.teamSpecial.per; delete f.teamSpecial; }
    if (f.stateSpecial) f.stateSpecial = f.stateSpecial.map((s) => ({ states: s.states || [s.state === "poison" ? "中毒" : "阻隔傷害"], eff: s.eff }));
    if (f.special?.except) { f.special = { attrs: ["火", "水", "雷", "光", "闇"].filter((a) => !f.special.attrs.includes(a)), eff: f.special.eff }; }
    if (/連擊數：\d+[、，]傷害：/.test(text) && f.hits) f.hitsSplit = true;
  }
  return known(f);
}

const PKEY = { drain: "hpCost" };
const pvals = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [PKEY[k] || k, v]));
function ssOne(f0, text) {
  const f = common(f0);
  delete f.questLimit;
  switch (f.type) {
    case "damage":
      if (f.perColor || f.gauge || f.gaugeSum || f.guess || f.hitsFast || f.lastHitReserve) no("damage 特殊欄位");
      if (f.decay) { f.allyDecay = { factor: f.decay.factor, times: f.decay.max }; delete f.decay; }
      if (f.chainScale) { f.consumeEach = { maxHits: f.chainScale.n, max: f.chainScale.max, ...(f.chainScale.unit !== 1 ? { per: f.chainScale.unit } : {}) }; delete f.chainScale; }
      if (f.consumeAnswers) { f.drainCharge = f.consumeAnswers; delete f.consumeAnswers; }
      if (f.reflectChain) { f.ignoreReflectAt = f.reflectChain; delete f.reflectChain; }
      if (f.extra?.some((x) => x.perAlive)) no("extra.perAlive");
      if (f.special) f.special = { ...f.special, eff: val(f.special.eff) };
      if (f.capRaise) {
        if (f.capRaise.some((r) => !r.cond)) no("上限值沒有條件");
        const R = f.capRaise, alt = (k) => R.map((r) => ({ cond: r.cond, [k]: r.vals.length === 1 && !r.attr ? r.vals[0] : no("多個上限") }));
        if (f.extraByUnify) { let caps = f.extraByUnify.caps; f.extraByUnify = { ...f.extraByUnify, alt: R.map((r) => ({ cond: r.cond, caps: (caps = caps.map((c, i) => (r.attr ? ([].concat(r.attr).join("").includes(f.attrs[i]) ? r.vals[0] : c) : r.vals[i] ?? r.vals[0]))) })) }; }
        else if (f.extraByPure) f.extraByPure = { ...f.extraByPure, alt: alt("max") };
        else if (f.extraByAttrs) f.extraByAttrsAlt = alt("max");
        else if (f.byCounter?.length === 1) f.byCounter = [{ ...f.byCounter[0], alt: alt("max") }];
        else no("damage.capRaise");
        delete f.capRaise;
      }
      if (f.byCounter && /並不會因使用特殊技能而重置次數/.test(text)) f.byCounter = f.byCounter.map((b) => ({ ...b, noReset: true })); // 主規則：累計從上次放這個 SS 後重算，除非原文寫不重置
      break;
    case "allyFixedDamage": { f.type = "allyFixedDmg"; if (f.excludeSelf) f.exceptSelf = true; delete f.excludeSelf; if (f0.who?.not) { f.who = who(f0.who.not); f.not = true; } break; }
    case "reverseAttr": f.type = "attrSwap"; f.capAt = f.times; delete f.times; break;
    case "ssCountPlus": f.type = "ssReuse"; f.to = "all"; f.uses = f.by || 1; delete f.by; break;
    case "ssBuffAll": f.type = "ssAmpAll"; break;
    case "ssBuffNeighbors": f.type = "ssAmp"; f.byNeighbor ? no("ssAmp.byNeighbor") : 0; break;
    case "cdReduce": {
      const c = f.event === "category" ? null : f.event === "asHits" ? ["asHits"] : f.event === "hitsTaken" ? [] : no("cdReduce " + f.event);
      const m = !c && text.match(/回答([^，。（）]+?)的問題/); if (!c && !m) no("cdReduce 類別");
      return known({ type: "cdReduce", per: f.every, by: f.value, min: f.floor, ...(c?.length === 0 ? {} : { counters: c || cats(m[1].replace(/類型|類別/g, "").split(/[、和]|以及/).join("、").replace("動漫、遊戲", "動漫和遊戲").split("、")).map((k) => "cat:" + k) }) });
    }
    case "dmgCharge": return known({ type: "hitCharge", counter: "asDmg", every: f.total, value: f.value, turns: f.turns, filter: f.filter });
    case "asHitCharge": return known({ type: "hitCharge", counter: "asHits", every: f.every, value: f.value, turns: f.turns, filter: f.filter });
    case "accumField": if (f.cats) f.cats = cats(f.cats); break;
    case "drainFlat": return known({ type: "hpDrain", flat: f.value, turns: f.turns, filter: f.filter });
    case "chargeSide": if (f.side) { f.dir = f.side; f.count = 1; delete f.side; } break;
    case "chargePerKill": if (f.selfOnly) f.self = true; delete f.selfOnly; break;
    case "asBoostBuff": {
      const boosts = f.names.filter((k) => k !== "防禦" && k !== "回復").map((skill) => ({ skill, value: f.value, ...(f.hits ? { hits: f.hits } : {}) }));
      if (f.heal) boosts.push({ skill: "回復", value: f.heal }); if (f.reduce) boosts.push({ skill: "防禦", value: f.reduce });
      if (!boosts.length || boosts.some((b) => !b.value && !b.hits)) no("asBoostBuff 空的");
      return known({ type: "asBoostTeam", turns: f.turns, boosts, ...(f.attrs?.length ? { attrs: f.attrs } : {}), ...(f.self ? { self: true } : {}) });
    }
    case "attrWeaken": case "delay": if (f.single) f.one = true; delete f.single; break;
    case "dispel": delete f.single; f.what = String(f.what || "").replace(/[＆和&]/g, "、"); break;
    case "atkBuff":
      if (f.guess) no("猜的數值");
      if (f.perEvent) { const [p, ...m] = f.perEvent; if (m.length || p.counter !== "lastHits") no("perEvent"); f.perKill = { value: p.per, cap: p.cap }; delete f.perEvent; }
      break;
    case "statUp":
      if (f.leaderPlus || f.fewNeighbors) no("statUp 特殊欄位");
      if (f.atkOnly) f.only = "atk"; delete f.atkOnly;
      if (f.scale === "perL" || f.scale === "perEX") { f.scale = "perCount"; f.perWho = { legend: true }; f.stages = Number(text.match(/上限：(\d+)階段/)?.[1] || 5); }
      if (f.per != null && f.value != null) no("statUp per+value");
      if (f.capRaise) { f.extra = [...(f.extra || []), ...f.capRaise.map((r, i) => ({ cond: r.cond, value: 0, capAdd: r.vals[0] - (i ? f.capRaise[i - 1].vals[0] : f.cap) }))]; delete f.capRaise; }
      break;
    case "heal": if (f.others) no("heal.others"); if (f.flat && f.pct) no("heal pct+flat"); if (!f.flat) delete f.flat; break;
    case "asMult": if (f.flat || f.self) no("asMult 固定倍率／僅自己"); if (f.capRaise) { if (f.capRaise.length > 1) no("asMult 多段上限"); f.alt = { cond: f.capRaise[0].cond, max: f.capRaise[0].vals[0] }; delete f.capRaise; } break;
    case "teamReduce": if (f.extend) no("teamReduce.extend"); break;
    case "allyBlock": f.mode ||= "threshold"; break;
    case "asExtra": if (f.owner) f.self = true; delete f.owner; break;
    case "hpDrain": case "counter": if (f.team || f.pierceEff || f.pierceOnly) no("counter 特殊欄位"); break;
    case "panelSpecial": {
      if (f.jackpot || /隨機/.test(text)) no("隨機盤面"); // 主規則：每回合抽一次（手順指定），不用期望值
      for (const k of ["c1", "c2", "c3"]) f[k] = pvals(f[k]);
      if (f.perWho) {
        const p = f.perWho, raise = (f.capRaise || []).map((r) => ({ cond: r.cond, vals: r.vals }));
        f.unify = p.keys.map((k, i) => ({ key: PKEY[k] || k, cap: p.caps[i], who: p.attrs ? null : who(p.who), ...(p.attrs ? { attrs: true } : {}), ...(p.scale === "attr" ? { scale: "attr" } : {}), ...(raise.length ? { alt: raise.map((r) => ({ cond: r.cond, cap: r.vals[i] ?? r.vals[0] })) } : {}) }));
        delete f.perWho; delete f.capRaise;
      }
      if (f.extra) f.extra = f.extra.map((x) => ({ cond: x.cond, add: pvals(x.add) }));
      break;
    }
  }
  return known2(f);
}
const known2 = (f) => (f.type === "panelSpecial" ? keep(f, ["type", ...FIELDS.panelSpecial, "cond"], f.type) : known(f));

// ---- 補充解析器已知會讀錯的寫法：驗得出來就放棄 ----
// 原文「效果值：…」的每個數字都要在結果裡找得到（本身、−100，或兩個數字的和／差）
function checkNumbers(text, fx) {
  const S = new Set([0, 100]);
  const walk = (x) => { if (typeof x === "number") S.add(Math.abs(x)); else if (x && typeof x === "object") Object.values(x).forEach(walk); };
  walk(fx); const l = [...S];
  for (const m of text.matchAll(/效果值：([^（）]*)/g)) for (const g of m[1].matchAll(/(?<![\d.])(\d+(?:\.\d+)?)(?![\d.]|ch|次|種|個|隻|回|連鎖|屬性|萬|階段|\/|～)/g)) {
    const v = Number(g[1]); if (v >= 10 && !/憑運氣/.test(text) && !S.has(v) && !l.some((a) => S.has(Math.abs(v - a)) || S.has(v + a))) no("數值沒讀到");
  }
}
const bonusCount = (fx, type) => fx.filter((f) => f.type === type).reduce((a, f) => a + ["extra", "perCount", "raceBonus", "subBonus", "whoBonus", "subPerCount", "perRace"].reduce((b, k) => b + (f[k] ? [].concat(f[k]).length : 0), 0), 0);
function checkAS(text, fx) {
  if (/（\d+ch以上/.test(text)) no("ch 分段沒有起始值");
  if (/再連續攻擊\d+次|提升為\d+次.*提升為\d+次/.test(text)) no("連擊數分段");
  if (/敵方全體/.test(text) && !fx.some((f) => f.type === "asDamage" && f.target !== "single")) no("全體攻擊讀成單體");
  const parts = text.split("。").filter(Boolean).map((t) => ({ t, fx: moreAS(t).fx }));
  // 加成掛在哪個效果上：整段解析要跟逐句解析一致（跨句掛錯對象）
  if (parts.length > 1) { const whole = moreAS(text).fx; for (const k of ["asTeamBuff", "asHeal", "asPartyReduce"]) if (bonusCount(whole, k) !== parts.reduce((a, p) => a + bonusCount(p.fx, k), 0)) no("加成跨句掛錯"); }
  const dmg = (l) => l.filter((f) => f.type === "asDamage").map((f) => JSON.stringify(f)).sort().join();
  if (moreAS(text).fx.filter((f) => f.type === "asDamage").length > 1 && dmg(moreAS(text).fx) !== dmg(parts.flatMap((p) => p.fx))) no("多段傷害的加成掛錯");
  for (const p of parts) if (p.fx.some((f) => f.raceBonus && f.type === "asDamage") && p.fx.some((f) => f.type === "asTeamBuff")) no("種族加成掛錯");
}

/** SS／AS：main＝主解析器結果，more＝補充解析器結果。成功回傳補完的結果，翻不過來回傳 null */
export function mergeParse(kind, text, main, more, why) {
  if (main.status === "full" || more.status !== "full") return null;
  asN = /發動的AS(?:數量|個數)/.test(text);
  try {
    checkNumbers(text, more.fx);
    if (kind === "as") {
      const out = [];
      for (const f of more.fx.filter((g) => g.type !== "note").map((g) => asOne(g, text))) {
        const p = f.type === "asPartyReduce" && out.find((g) => g.type === f.type);
        if (p) (p.extra ||= []).push({ cond: f.cond, eff: /則減輕/.test(text) ? f.value - p.value : f.value }, ...(f.extra || [])); // 引擎只留最後一個減傷：後面的併成條件加成
        else out.push(f);
      }
      // 補充解析器偶爾把「加重傷害」的數字算到回復上：回復加成的段數要跟原文「回復更多」的次數一樣
      checkAS(text, out);
      const heals = out.filter((f) => f.type === "asHeal").reduce((a, f) => a + (f.extra?.length || 0) + (f.perCount?.length || 0) + (f.subBonus ? 1 : 0) + (f.raceBonus ? 1 : 0), 0);
      if (heals !== (text.match(/回復更多|精靈提升更多|回復[^。（]*（效果值：\d+[、，]\d+ch以上/g) || []).length) no("回復加成段數對不上");
      return { ...main, fx: out, status: "full", rest: "", supplement: true };
    }
    const out = [];
    for (const f0 of more.fx) {
      if (f0.type === "note") continue;
      if (f0.type === "selfSeal" && /發動中無法行動/.test(text) && !f0.team) continue; // 主規則：「發動中無法行動」不算封印
      if (f0.type === "chainAdd" && /依照連擊數增加連鎖數/.test(text) && out.at(-1)?.type === "damage") { out.at(-1).chainPerHit = true; continue; }
      if (f0.type === "chainDrain") { out.drain = (out.drain || 0) + (f0.cond ? no("chainDrain 條件") : f0.value); continue; }
      const f = ssOne(f0, text), first = f.type === "panelSpecial" && out.find((g) => g.type === "panelSpecial");
      if (f.type === "panelSpecial" && f.cond) { // 「條件成立時又再賦予…」：同一欄位換成較大的，沒有的欄位加上去（主規則 alt）
        if (first) { (first.extra ||= []).push({ cond: f.cond, set: f.c1 }); continue; }
        no("只有條件的盤面");
      }
      if (first) no("多個盤面");
      out.push(f);
    }
    if (out.drain) { const b = out.find((f) => f.type === "atkBuff") || no("chainDrain"); b.drain = out.drain; }
    const cnt = (t) => out.filter((f) => f.type === t);
    if ((text.match(/再解除/g) || []).length !== cnt("dispel").filter((f) => f.cond).length) no("有條件的解除沒讀到");
    if (cnt("allyBlock").length > 1) no("多個阻隔");
    if (cnt("heal").length > 1 && cnt("heal").filter((f) => !f.cond).length > 1) no("有條件的回復沒讀到");
    if (/時[^。；]*並回復全體隊友/.test(text) && cnt("heal").some((f) => !f.cond)) no("回復可能只在條件成立時才有");
    const has = (t) => out.some((f) => f.type === t);
    // 主解析器已經認得、補充解析器沒有這個概念的：盤面轉換、保護連鎖、任務次數限制
    for (const f of main.fx) if (["panelSet", "chainProtect", "ssLimit"].includes(f.type) && !has(f.type)) out.unshift(f);
    const lim = more.fx.find((f) => f.questLimit); if (lim && !has("ssLimit")) out.unshift({ type: "ssLimit", max: lim.questLimit });
    if (/將.*問題.*(?:類型|屬性)?化為|轉換為|改變問題/.test(text) && !has("panelSet")) no("沒讀到盤面轉換");
    if (/任務(?:中)?(?:，)?(?:只可使用|僅限|只能使用)/.test(text) && !out.some((f) => f.type === "ssLimit")) no("沒讀到次數限制");
    const order = (f) => (["teamDamagePct", "selfDamagePct"].includes(f.type) ? 0 : f.type === "heal" ? 2 : 1); // 先付 HP 代價、最後才回復（補充解析器的順序是規則順序，不是原文順序）
    out.sort((a, b) => order(a) - order(b));
    if (out.some((f) => f.type === "atkBuff" && f.value === 0 && !f.crit)) no("沒有數值");
    return { ...main, fx: [...out], status: "full", rest: "", supplement: true };
  } catch (e) { if (e instanceof No) { why?.(e.message); return null; } throw e; }
}

const KIND = { combo: ["連擊"], heal: ["回復"], highHp: ["精神抖擻攻擊"], lowHp: ["瀕死攻擊"], onlyAttr: ["屬性特效", "屬性特效連擊"], perRace: ["強化種族攻擊"], subBonus: ["強化複屬性攻擊"] };
const LEADER = /隊長|援助者/;
function potOne(f, text) {
  const nf = (o) => keep(o || {}, ["attr", "mainAttr", "subAttr", "sub", "races", "form"], "filter");
  switch (f.type) {
    case "teamStat": case "lTeamStat": {
      keep(f, ["type", "stat", "value", "filter", "byAttrs", "ownerForm", "bonusSS", "bonusAt5", "needAttrs"], f.type);
      if (LEADER.test(text) || /以下時|以上時/.test(text)) no("隊長／人數條件");
      const { races, ...rest } = nf(f.filter), g = { ...f, filter: { ...rest, ...(races ? { race: races } : {}) } };
      if (g.ownerForm) { if (g.ownerForm.form !== "ss") no("EX-AS 型態"); g.bonusSS = g.ownerForm.add; delete g.ownerForm; }
      if (g.filter.form) { if (g.filter.form !== "ss") no("EX-AS 型態"); g.formSS = true; delete g.filter.form; }
      return g;
    }
    case "selfStat": { const { races, ...g } = keep(f, ["type", "stat", "value", "atk", "hp", "races"], f.type); return { ...g, ...(races ? { race: races } : {}) }; }
    case "asBoost": keep(f, ["type", "kinds", "value", "hits"], f.type); return { type: "asBoost", skills: /「/.test(text) ? [...text.matchAll(/「([^」]+)」/g)].map((m) => m[1]) : f.kinds.flatMap((k) => KIND[k] || no("asBoost " + k)), value: f.value, ...(f.hits ? { hits: f.hits } : {}) };
    case "passiveCrit": return { type: "selfCrit", value: f.rate * 100 };
    case "ssBoost": {
      keep(f, ["type", "skills", "value", "field", "mainAttrs", "mainValue"], f.type);
      if (LEADER.test(text) || /顯示位置|每多1|鄰近敵人/.test(text) || (/主屬性/.test(text) && !f.mainAttrs)) no("ssBoost 條件");
      const key = { undefined: "value", cap: "cap", hits: "hits", perAlive: "perAlive", selfPct: "selfDmg", mult: "mult" }[f.field] || no("ssBoost." + f.field);
      if (key === "cap") no("上限值（主引擎只對能力提升／消耗連鎖有效）");
      if (/上限|固定大量|攻擊次數/.test(text)) no("ssBoost 其他欄位");
      return [{ type: "ssBoost", skills: f.skills, [key]: f.value }, ...(f.mainAttrs ? [{ type: "ssBoost", skills: f.skills, [key]: f.mainValue - f.value, mainAttr: f.mainAttrs }] : [])];
    }
    case "onLEnter": return { type: "onLEnter", fx: f.fx.map((g) => { if (g.type === "attrWeaken") return { ...g, ...(g.single ? { one: true, single: undefined } : {}) }; no("onLEnter " + g.type); }) };
  }
  no("潛能 " + f.type);
}
/** 潛能／結晶一句。成功回傳補完的結果，翻不過來回傳 null */
export function mergePot(text, main, more, why) {
  if (main.applied === true || more.applied !== true) return null;
  if (/機率/.test(text) && !more.fx.some((f) => f.type === "passiveCrit")) return null; // 「極低機率」沒有數字：主規則是不套用
  try {
    if (!more.fx.length) return main.fx?.length ? null : more; // 說明不影響模擬（附原因）
    return { ...more, fx: more.fx.flatMap((f) => potOne(f, text)), supplement: true };
  } catch (e) { if (e instanceof No) { why?.(e.message); return null; } throw e; }
}

/** 大結晶技能 → { fx, rest }；bigDamage 由引擎的 bigCheck 結算，其餘翻成 SS 效果，翻不過來的放進 rest（引擎會警告） */
export function bigFx(skill) {
  const r = parseBig(skill), fx = [], rest = r.rest ? [r.rest] : [];
  for (const f of r.fx) {
    if (f.type === "note") continue;
    if (f.type === "bigDamage" && f.target !== "neighbors") { fx.push(f); continue; }
    try { fx.push(ssOne(f, skill)); } catch (e) { if (!(e instanceof No)) throw e; rest.push(e.message); }
  }
  return { fx, rest: rest.join("、") };
}
