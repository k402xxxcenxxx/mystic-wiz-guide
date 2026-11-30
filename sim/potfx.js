// 把維基的潛能／潛在結晶說明文字轉成模擬器的效果（fx）。
// 認不出來的就回傳 applied:false，畫面上顯示「只顯示、未套用」，不會悄悄略過。
// isL：傳奇型態頁的潛能（只在 L 中有效）→ 能力值改成 lSelfStat／lTeamStat。

const ATTRS = "火|水|雷|光|闇";
// 不影響戰鬥數字（只影響獎勵／COST／介面資訊）
const NOOP = [/問題類型屬性提昇/, /心眼/, /較容易出現/, /COST[-+]\d+/, /獲得(?:的)?(?:經驗值|金幣|契約經驗值)|經驗值及金幣|掉寶率|寶箱出現率/, /EXCELLENT/, /問[答題]難易度/, /得知|看穿|識破/];
const RACES = "神族|魔族|龍族|天使|妖精|物質|魔法生物|亞人|戰士|術士|鬥士";
const splitList = (t) => t.split(/[、‧・．與]/).filter(Boolean);
const NO_SS_BOOST = ["L次數大魔術", "防禦連鎖", "強化擊破"];
const IMMUNE = [
  [/消除技能充填/, "skillDischarge"], [/毒/, "poison"], [/屬性弱化/, "attrWeaken"],
  [/特殊技能封印/, "ssSeal"], [/答題技能封印/, "asSeal"], [/死亡秒針/, "deathTimer"],
];

export function parsePotential(raw, { isL = false } = {}) {
  const text = raw.replace(/\s+/g, "");
  // 冒號後面才是效果說明（前面是名稱）
  const desc = text.includes("：") ? text.slice(text.indexOf("：") + 1) : text;
  if (/^傳奇型態時/.test(desc)) isL = true; // 例：煌眼「傳奇型態時隊友的攻擊力上升100點」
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
  if ((m = desc.match(/^在?特殊技能((?:「[^」]+」[、]?)+)(?:不會因詛咒解除，|，)?(.*)$/)) && !/賦予雙重AS|詠唱大魔術/.test(m[1])) {
    const skills = [...m[1].matchAll(/「([^」]+)」/g)].map((x) => x[1]);
    let rest = m[2], bad = false;
    const cond = [];
    rest = rest.replace(/[，；。]?裝備此結晶之精靈的主屬性若為((?:[火水雷光闇][、‧・．]?)+)屬性，則(?:主屬性傷害)?(?:初期)?效果(上限)?值再?(?:上升|提升)(\d+)點(?:，上限值提升(\d+)點)?/, (_, as, cap, v, v2) => { cond.push({ mainAttr: [...as.matchAll(/[火水雷光闇]/g)].map((x) => x[0]), [cap ? "cap" : "value"]: Number(v), ...(v2 ? { cap: Number(v2) } : {}) }); return ""; });
    const g = { type: "ssBoost", skills }, lab = [];
    const t = (re, fn) => { rest = rest.replace(re, (...a) => { fn(a); return ""; }); };
    t(/(?:的)?效果值上升精靈數x(\d+)點/, (a) => { g.perAlive = Number(a[1]); lab.push(`精靈數×${a[1]}`); });
    t(/(?:的)?([^，；。「」]*?)效果值(?:上升|提升)(\d+)(?:點|[%％])/, (a) => { g.value = Number(a[2]); lab.push(`效果值 +${a[2]}`); if (/特效傷害/.test(a[1])) g.special = true; if (!/和/.test(a[1])) { if (/^初期/.test(a[1])) g.part = "init"; else if (/持續傷害/.test(a[1])) g.part = "dot"; } });
    t(/(?:的)?阻隔效果提升(\d+)/, (a) => { g.value = Number(a[1]); lab.push(`阻隔 +${a[1]}`); });
    t(/(?:的)?(?:強化)?傷害上升(\d+)點/, (a) => { g.value = (g.value || 0) + Number(a[1]); lab.push(`傷害 +${a[1]}`); });
    t(/(?:的)?(?:強化傷害|效果|加重傷害)?上限(?:效果)?值(?:上升|提升)(\d+)點?/, (a) => { g.cap = Number(a[1]); lab.push(`上限 +${a[1]}`); });
    t(/(?:，)?(?:的)?(?:強化傷害)?持續回合數增加(\d+)(?:回合)?/, (a) => { g.turns = Number(a[1]); lab.push(`持續 +${a[1]} 回合`); });
    t(/(?:的)?封印延長(\d+)回合/, (a) => { g.turns = (g.turns || 0) + Number(a[1]); lab.push(`封印 +${a[1]} 回合`); });
    t(/(?:，|的)?自傷傷害值(上升|下降)(\d+)%/, (a) => { g.selfDmg = (a[1] === "下降" ? -1 : 1) * Number(a[2]); lab.push(`自傷 ${g.selfDmg > 0 ? "+" : ""}${g.selfDmg}%`); });
    if (!lab.length && !cond.length) bad = true;
    if (!bad) {
      if (g.value || g.cap || g.turns || g.perAlive || g.selfDmg) fx.push(g);
      for (const c of cond) fx.push({ type: "ssBoost", skills, ...c });
      label.push(`SS「${skills.join("、")}」${lab.join("、")}${cond.map((c) => `（主屬性 ${c.mainAttr.join("")}：${c.value != null ? "效果值 +" + c.value : ""}${c.cap ? " 上限 +" + c.cap : ""}）`).join("")}`);
      if (rest.replace(/[，；。、的]/g, "") || skills.every((k) => NO_SS_BOOST.includes(k))) bad = true; // NO_SS_BOOST：SS 本身沒建模，加成沒地方套用
    }
    sbPartial = bad;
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
  const statRe = new RegExp(`(特殊技能型態的)?(?:(主屬性為|複屬性為)?(${ATTRS})屬性的?)?(全體)?(擁有複屬性之)?隊友的?(攻擊力和HP|攻擊力＆HP|攻擊力&HP|攻擊力|HP)上升(\\d+)點`, "g");
  let team = false;
  // 隊長加成：「若為隊長時又再提升N點」只有隊長；「若為隊長或援助者，則…上升N點」隊長或援助者（shortcut: 援助者以 slot<=0 判斷）
  const ldr = desc.match(/若為隊長時(?:又)?再(?:提升|上升)(\d+)點|裝備此結晶之精靈若為隊長或援助者，則(?:攻擊力|HP)上升(\d+)點/);
  const bonusLeader = ldr ? { bonusLeader: Number(ldr[1] || ldr[2]), ...(ldr[2] ? { bonusLeaderHelper: true } : {}) } : {};
  const raceStat = new RegExp(`種族為(?:(?:${RACES})[、與]?)+的全體隊友(攻擊力和HP|攻擊力|HP)上升`).test(desc); // 這句交給下面的種族規則，不能被當成全體隊友
  for (const s of raceStat ? [] : desc.matchAll(statRe)) {
    team = true;
    const [, ssForm, which, attr, , sub, stat, v] = s;
    const bonusSS = desc.match(/(?:若自己為|裝備此結晶之精靈若為)特殊技能型態(?:時|，)?又再上升(\d+)點/); // 特殊技能型態＝還沒進傳奇型態（!inL）
    const filter = sub ? { sub: true } : attr ? (which === "複屬性為" ? { subAttr: attr } : which === "主屬性為" ? { mainAttr: attr } : { attr }) : undefined;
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
    label.push(`${sub ? "複屬性" : attr ? (which || "") + attr + "屬" : "全體"}隊友 ${stat.replace("攻擊力", "攻擊")} +${v}${bonus ? `（5 屬性再 +${bonus[1]}）` : ""}${need5 ? "（5 屬性時）" : ""}${isL ? "（L 中）" : ""}`);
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
  const partial = sbPartial != null ? sbPartial : /答題技能「[^」]*」、「防禦」|種族|型態，|技能型態|機率|回合後|若裝備|裝備此結晶之精靈若|隊長|EX-AS型態/.test(desc.replace(/^(傳奇型態時(僅自己)?)?有\d+[%％]的機率發動爆擊/, "").replace(/(?:若自己為|裝備此結晶之精靈若為)特殊技能型態(?:時|，)?又再上升\d+點/, "").replace(/種族數攻擊/g, "").replace(/^特殊技能型態的/, "").replace(/，?若為隊長時(?:又)?再(?:提升|上升)\d+點|，裝備此結晶之精靈若為隊長或援助者，則(?:攻擊力|HP)上升\d+點/, "").replace(/種族(?=的全體隊友)/g, ""));
  if (!fx.length && /種族的全體隊友/.test(desc)) return { text: raw, fx: [], applied: false, label: "未套用（種族條件）" };
  if (fx.length) return { text: raw, fx, applied: partial ? "partial" : true, label: label.join("；") + (partial ? "（條件部分未模擬）" : "") };
  if (NOOP.some((re) => re.test(text))) return { text: raw, fx: [], applied: true, label: "不影響模擬" };
  return { text: raw, fx: [], applied: false, label: "未套用（只顯示）" };
}

// 維基「傳奇型態條件」文字 → lCondition
export function parseLCondition(text) {
  const conds = [];
  let m;
  if ((m = text.match(/正確答題(\d+)次/))) conds.push({ type: "answers", n: Number(m[1]) });
  if ((m = text.match(/連鎖數達(\d+)次以上/))) conds.push({ type: "chain", n: Number(m[1]) });
  if ((m = text.match(/正確回答(\d+)色以上/))) conds.push({ type: "colorsAnswered", n: Number(m[1]) });
  if (!conds.length) return null;
  return conds.length === 1 ? conds[0] : { any: conds };
}
