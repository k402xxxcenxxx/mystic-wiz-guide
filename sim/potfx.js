// 把維基的潛能／潛在結晶說明文字轉成模擬器的效果（fx）。
// 認不出來的就回傳 applied:false，畫面上顯示「只顯示、未套用」，不會悄悄略過。
// isL：傳奇型態頁的潛能（只在 L 中有效）→ 能力值改成 lSelfStat／lTeamStat。

const ATTRS = "火|水|雷|光|闇";
const NOOP = [/問題類型屬性提昇/, /心眼/, /較容易出現/, /COST-\d+/, /經驗值/, /金幣/, /寶箱出現率/, /掉寶率/, /延長\d+秒EXCELLENT回答時間/];
// 第六批：明確的 NOOP（不影響戰鬥數值的模擬），附原因；applied:true 但 label 寫明「不建模」
export const NOOP_WHY = [
  [/^詳細敘述請見\W{0,4}資產魔法\W{0,4}頁面$/, "只是指向資產魔法頁面的連結，原文沒有效果可以建模（有【條件】的資產魔法另外算，還沒實作）"],
  [/容易出現/, "只改變題目類別的出現率"],
  [/難易度.{0,3}下降|得知問答的答題成績|得知敵方的HP|看穿敵方|識破敵人|強制前進失效|不會發動答對難題時的暴擊|將解題狀態回復為選擇問題類型/, "答題輔助／資訊顯示，不影響傷害與 HP"],
  [/保護連鎖數/, "保護連鎖數：敵方斷連鎖的行動未模擬（同 SS 的保護連鎖數）"],
  [/僅於一般地區/, "只在一般地區生效"],
  [/進入頭目戰時，有(?:極低|低|極高|\d+%)(?:機率)?/, "頭目戰開場抽選（機率事件）：不計入期望值"],
  [/若此結晶因敵方技能或隊友技能被無效化/, "結晶被無效化的情形（敵技「結晶無效化」）未模擬"],
];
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
  let m;

  if (!/答對\d色/.test(desc) && (m = desc.match(/傷害變為([\d.]+)倍，並(減少|增加)(\d+)點HP/))) { const sg = m[2] === "減少" ? -1 : 1; fx.push({ type: "dmgMult", value: Number(m[1]), hp: sg * Number(m[3]) }); label.push(`傷害×${m[1]}、HP${sg < 0 ? "−" : "+"}${m[3]}`); }
  if ((m = desc.match(/縮短首次發動特殊技能回合數(\d+)回合/))) { fx.push({ type: "quickSkill", value: Number(m[1]) }); label.push(`首次 SS −${m[1]}`); }
  if ((m = desc.match(/減輕(\d+)%全屬性傷害/))) { fx.push({ type: "dmgTakenMult", value: 1 - Number(m[1]) / 100 }); label.push(`受傷 −${m[1]}%`); }
  if (!/^每當打倒/.test(desc) && (m = desc.match(/連鎖數加(\d+)/))) { fx.push({ type: "chainStart", value: Number(m[1]) }); label.push(`開場連鎖 +${m[1]}`); }
  if ((m = desc.match(/HP與攻擊力的值對調/))) { fx.push({ type: "swapHpAtk" }); label.push("HP／攻擊互換"); }
  if ((m = desc.match(/^減少(\d+)HP/))) { fx.push({ type: "selfStat", hp: -Number(m[1]) }); label.push(`自己 HP −${m[1]}`); }
  if ((m = desc.match(/賦予裝備的精靈中毒效果（效果值：(\d+)/))) { fx.push({ type: "selfPoison", value: Number(m[1]) }); label.push(`自己中毒 ${m[1]}／回合`); }
  // 秘技結晶：特殊技能「大魔術」的效果值上升400點（依 SS 類型加成，可能有多個類型）
  const names = (s) => [...s.matchAll(/「([^」]+)」/g)].map((x) => x[1]);
  let strict = false; // 這一批新規則：句子裡還有沒吃掉的「上升／增加…」就只算部分
  let rest = desc;
  const eat = (re) => { rest = rest.replace(re, ""); };
  for (const s of desc.matchAll(/特殊技能((?:「[^」]+」、?)+)(?:的|之)(?:(特效)傷害|(持續傷害)|初期傷害|初期|傷害)?效果值(?:和持續傷害效果值)?上升(\d+)[點%％]/g)) {
    const skills = names(s[1]);
    // special：加在「特效傷害」的效果值（特效大魔術）；field "dot"：持續傷害（殘滅大魔術）
    fx.push({ type: "ssBoost", skills, value: Number(s[4]), ...(s[2] ? { special: true } : {}), ...(s[3] ? { field: "dot" } : {}) });
    label.push(`SS「${skills.join("、")}」${s[2] ? "特效" : s[3] ? "持續傷害" : ""}效果值 +${s[4]}`);
    eat(s[0]);
  }
  // 第七批：「裝備此結晶之精靈的隊伍顯示位置於任務開始時自左數來為第N位，則效果值上升M點」＝在第 N 位時改用 M（取代；推測，同主屬性的寫法）。原本被當成沒有這句而漏算。
  if ((m = desc.match(/，?裝備此結晶之精靈的隊伍顯示位置於任務開始時自左數來為第(\d)位，則效果值上升(\d+)點(?!，?連擊數)/))) {
    for (const f of fx) if (f.type === "ssBoost" && !f.field) Object.assign(f, { slotAt: Number(m[1]) - 1, slotValue: Number(m[2]) });
    eat(m[0]);
  }
  // 「裝備此結晶之精靈的主屬性若為水屬性，則效果值上升1200點」：主屬性符合就改用這個值（推測：取代、不是再加）
  if ((m = desc.match(/主屬性若為((?:[火水雷光闇][、，]?)+)屬性，則(?:初期|傷害|特效傷害)?效果值上升(\d+)點/))) {
    const attrs = [...m[1].matchAll(/[火水雷光闇]/g)].map((x) => x[0]);
    for (const f of fx) if (f.type === "ssBoost") { f.mainAttrs = attrs; f.mainValue = Number(m[2]); }
    eat(m[0]); eat(/，?裝備此結晶之精靈的?/);
  }
  // 特殊技能「毒」的傷害上升15000點（毒每回合傷害）
  for (const p of desc.matchAll(/特殊技能((?:「[^」]+」、?)+)的傷害上升(\d+)點/g)) { fx.push({ type: "ssBoost", skills: names(p[1]), value: Number(p[2]), field: "poison" }); label.push(`SS「${names(p[1]).join("、")}」傷害 +${p[2]}`); strict = true; eat(p[0]); }
  // 特殊技能「X」的持續回合數增加N（毒、阻隔傷害…）
  if ((m = desc.match(/特殊技能((?:「[^」]+」、?)+)[^，。]*?持續回合數(?:增加|提升)(\d+)/)) || (m = desc.match(/特殊技能((?:「[^」]+」、?)+)[^。]*?，持續回合數(?:增加|提升)(\d+)/))) {
    fx.push({ type: "ssTurns", skills: names(m[1]), value: Number(m[2]) }); label.push(`SS「${names(m[1]).join("、")}」持續 +${m[2]} 回合`); strict = true;
    eat(/持續回合數(?:增加|提升)\d+(?:回合)?/);
    // 「裝備此結晶之精靈的主屬性若為雷屬性，則持續回合數改為提升N」：主屬性符合就改用這個值（推測：取代）
    const tm = desc.match(/主屬性(?:若為|為)((?:[火水雷光闇][、，或]?)+)屬性，?則持續回合數(?:改為)?(?:增加|提升)(\d+)/) || desc.match(/若主屬性為((?:[火水雷光闇][、，或]?)+)屬性，?則持續回合數(?:改為)?(?:增加|提升)(\d+)/);
    if (tm) { Object.assign(fx[fx.length - 1], { mainAttrs: [...tm[1].matchAll(/[火水雷光闇]/g)].map((x) => x[0]), mainValue: Number(tm[2]) }); eat(tm[0]); eat(/，?裝備此結晶之精靈(?:的|若)?/); }
  }
  // 縮短特殊技能「比例削減」發動回合數1回合
  if ((m = desc.match(/縮短特殊技能((?:「[^」]+」、?)+)發動(?:所需的蓄力)?回合數(\d+)回合/))) {
    fx.push({ type: "ssCut", skills: names(m[1]), value: Number(m[2]) }); label.push(`SS「${names(m[1]).join("、")}」CD −${m[2]}`); strict = true; eat(m[0]);
  }
  // 縮短第二次之後發動特殊技能回合數N回合（首次的是 quickSkill）
  if ((m = desc.match(/縮短第二次之後發動特殊技能回合數(\d+)回合/))) { fx.push({ type: "quickSkill2", value: Number(m[1]) }); label.push(`第 2 次起 SS −${m[1]}`); strict = true; eat(m[0]); }
  // 答題技能「種族數攻擊」、「連擊」的效果值上升N點（並增加M連擊數）
  if ((m = desc.match(/答題技能((?:「[^」]+」、?)+)之?的?(?:對於複屬性)?(?:效果值|連擊數)(?:上升|增加)(\d+)點?(?:，並(?:使)?(?:連擊數)?增加(\d+)(?:連擊數)?)?/))) {
    const sk = names(m[1]);
    const hitsOnly = /連擊數(?:增加|上升)/.test(m[0]) && !/效果值/.test(m[0]);
    const kinds = [...new Set(sk.map((k) => (/種族數攻擊/.test(k) ? "perRace" : /屬性特效/.test(k) ? "onlyAttr" : /強化複屬性攻擊/.test(k) ? "subBonus" : k === "分散攻擊" ? "spread" : k === "回復" ? "heal" : k === "瀕死攻擊" ? "lowHp" : k === "精神抖擻攻擊" ? "highHp" : k === "連擊" ? "combo" : k === "全體攻擊" ? "all" : k === "問題類型顏色數攻擊" ? "colors" : k === "逆襲攻擊" ? "counterAtk" : "")).filter(Boolean))];
    if (kinds.length === sk.length || kinds.length) {
      fx.push({ type: "asBoost", kinds, value: hitsOnly ? 0 : Number(m[2]), ...(hitsOnly ? { hits: Number(m[2]) } : m[3] ? { hits: Number(m[3]) } : {}) });
      label.push(`AS「${sk.join("、")}」${hitsOnly ? `連擊數 +${m[2]}` : `效果值 +${m[2]}${m[3] ? `、連擊數 +${m[3]}` : ""}`}`); strict = true; eat(m[0]);
    }
  }
  // 第四批：SS 的「上限／精靈數／自傷／比例削減／弱化」欄位加成（field 見 engine.js useSS；主屬性符合時取代：推測）
  {
    const SK = "特殊技能「([^」]+)」";
    const addB = (skills, field, v, whole) => { fx.push({ type: "ssBoost", skills: skills.split(/[」「、]+/).filter(Boolean), field, value: Number(v) }); label.push(`SS「${skills}」${field} +${v}`); strict = true; eat(whole); };
    let b;
    if ((b = desc.match(new RegExp(SK + "(?:的)?(?:上限效果值|效果上限值|效果值上限值?|強化傷害上限值|加重傷害上限值|上限值)(?:上升|提升|增加)(\\d+)點?")))) {
      addB(b[1], "cap", b[2], b[0]);
      const am = desc.match(/主屬性若為((?:[火水雷光闇][、或，]?)+)屬性，則(?:主屬性)?(?:上限值改為|效果值上限值再|效果值|上限值)(?:再)?(?:提升|上升|增加)(\d+)點?/);
      if (am) { Object.assign(fx[fx.length - 1], { mainAttrs: [...am[1].matchAll(/[火水雷光闇]/g)].map((x) => x[0]), mainValue: Number(am[2]) }); eat(am[0]); eat(/，?裝備此結晶之精靈的?/); }
    }
    if ((b = desc.match(new RegExp(SK + "的效果值上升精靈數x(\\d+)點")))) addB(b[1], "perAlive", b[2], b[0]);
    if ((b = desc.match(/，?自傷傷害值上升(\d+)[%％]/))) { const k = fx.find((f) => f.type === "ssBoost"); if (k) { fx.push({ type: "ssBoost", skills: k.skills, field: "selfPct", value: Number(b[1]) }); eat(b[0]); } }
    if ((b = desc.match(new RegExp(SK + "的效果值上升(\\d+)$")))) addB(b[1], "ratio", b[2], b[0]);
    if ((b = desc.match(new RegExp(SK + "的弱化效果值上升(\\d+)點")))) addB(b[1], "weaken", b[2], b[0]);
    if ((b = desc.match(new RegExp(SK + "的傷害上升效果值上升(\\d+)點")))) { fx.push({ type: "ssBoost", skills: [b[1]], value: Number(b[2]) }); label.push(`SS「${b[1]}」傷害上升 +${b[2]}`); strict = true; eat(b[0]); }
  }
  // 第七批：特殊技能「X」的其他欄位。查表：說明用語 → ssBoost 的 field（val＝一般效果值：初期／初始／提升傷害／無屬性傷害…；mult＝AS 倍率強化的倍率；stat＝強化攻擊力與HP；hits＝連擊數；selfPct＝自傷 %）。
  // 引擎在 useSS 依 fx 類型套用（asMult.max／statUp／damage.hits…）。條件子句：「主屬性若為X，則…上升N」＝取代（推測），「再上升N」＝加在基礎值上。
  {
    const FIELDS = [
      ["stat", /強化(?:攻擊力與HP)?效果值(?:再)?(?:上升|提升)(\d+)點/],
      ["cap", /(?:上限(?:效果)?值|效果上限值|提升效果值上限|效果值上限)(?:再)?(?:上升|提升|增加)(\d+)點?/],
      ["val", /(?<![限弱強化]|持續傷害|特效傷害)(?:(?:初期|初始|傷害初始|基礎|提升傷害|提升攻擊力|無屬性傷害)(?:效果)?|效果)值(?:再)?(?:上升|提升|增加)(\d+)點?/],
      ["mult", /強化倍率(?:再)?增加([\d.]+)倍/],
      ["hits", /連擊數(?:再)?(?:增加|上升)(\d+)/],
      ["selfDown", /自傷傷害值下降(\d+)[%％]/],
      ["selfUp", /自傷傷害值(?:再)?上升(\d+)[%％]/],
    ];
    const sm = desc.match(/特殊技能((?:「[^」]+」、?)+)/); // 用 desc：前面的規則可能已經把「特殊技能「X」的…」吃掉
    if (sm && !/不會因詛咒解除|每1題回答正確|發動時，問答|任務開始時|貫穿防禦固定|封印延長|對鄰近敵人|主屬性效果值|複屬性效果值|強化HP效果值|強化攻擊力效果值/.test(rest)) {
      const cm = rest.match(/(?:，|；|。)?(?:裝備此結晶之精靈(?:的|若)?)(?:若)?主屬性(?:若為|為)((?:[火水雷光闇][、，或]?)+)屬性，?(?:則)?([^。]*)/);
      let baseTxt = cm ? rest.slice(0, cm.index) : rest, condTxt = cm ? cm[2] : "";
      const mattrs = cm ? [...cm[1].matchAll(/[火水雷光闇]/g)].map((x) => x[0]) : null;
      const added = [];
      for (const [field, re] of FIELDS) {
        const b = baseTxt.match(re); if (!b) continue;
        const c2 = condTxt.match(re), sg = field === "selfDown" ? -1 : 1, bv = Number(b[1]) * sg, fname = field === "selfDown" || field === "selfUp" ? "selfPct" : field;
        const f = { type: "ssBoost", skills: names(sm[1]), value: bv, ...(field === "val" ? {} : { field: fname }) };
        if (c2 && mattrs) Object.assign(f, { mainAttrs: mattrs, mainValue: /再/.test(c2[0]) ? bv + Number(c2[1]) * sg : Number(c2[1]) * sg });
        baseTxt = baseTxt.replace(re, ""); condTxt = condTxt.replace(re, ""); // 吃掉已認得的片段（後面的欄位規則才不會重複比對）
        added.push(f); label.push(`SS「${names(sm[1]).join("、")}」${fname} ${bv >= 0 ? "+" : ""}${bv}`);
      }
      // 基礎句的欄位前面的規則已經收走了（例：提昇的傷害上升效果值）：條件句裡的同欄位加到那一筆上
      if (mattrs) for (const [field, re] of FIELDS) {
        const c2 = condTxt.match(re); if (!c2) continue;
        const sg = field === "selfDown" ? -1 : 1, fname = field === "selfDown" || field === "selfUp" ? "selfPct" : field;
        const ex = fx.find((g) => g.type === "ssBoost" && !g.mainAttrs && g.skills.join() === names(sm[1]).join() && !g.special && (field === "val" ? !g.field : g.field === fname));
        if (!ex) continue;
        Object.assign(ex, { mainAttrs: mattrs, mainValue: /再/.test(c2[0]) ? ex.value + Number(c2[1]) * sg : Number(c2[1]) * sg });
        condTxt = condTxt.replace(re, "");
      }
      // 只有「全部」認得才收（半吃會讓畫面誤以為都算進去）：基礎句與條件句裡還剩沒認得的「上升／增加／下降」就整批放棄，維持只顯示
      const left = (baseTxt + condTxt).replace(/特殊技能(?:「[^」]+」、?)+(?:的|之)?/g, "").replace(/持續回合數(?:增加|提升)\d+(?:回合)?/g, "");
      if (added.length && !/(?:上升|增加|提升|下降|減少)/.test(left)) { fx.push(...added); strict = true; eat(rest.slice(0, cm ? cm.index + cm[0].length : rest.length)); }
      else label.length -= added.length;
    }
  }
  // 減輕10%火屬性傷害／減輕10%術士敵人造成的傷害／減輕500點全屬性傷害（推測：依「敵人的屬性／種族」判定，只算自己）
  const RACES = "龍族|神族|魔族|天使|妖精|亞人|物質|魔法生物|戰士|術士|鬥士|鬼族|機械|AbCd";
  if ((m = desc.match(new RegExp(`^減輕(\\d+)[%％]((?:${ATTRS})(?:[、‧．・](?:${ATTRS}))*)屬性傷害$`)))) {
    const attrs = [...m[2].matchAll(/[火水雷光闇]/g)].map((x) => x[0]);
    fx.push({ type: "dmgTakenMult", value: 1 - Number(m[1]) / 100, attrs }); label.push(`受${attrs.join("")}屬性傷害 −${m[1]}%`);
  } else if ((m = desc.match(new RegExp(`^減輕(\\d+)[%％]((?:(?:${RACES})[、‧．・與]?)+)敵人造成的(?:全屬性)?傷害$`)))) {
    const races = m[2].match(new RegExp(RACES, "g"));
    fx.push({ type: "dmgTakenMult", value: 1 - Number(m[1]) / 100, races }); label.push(`受${races.join("、")}敵人傷害 −${m[1]}%`);
  } else if ((m = desc.match(new RegExp(`^減輕(\\d+)點(全屬性|(?:${ATTRS})(?:[、‧．・](?:${ATTRS}))*屬性)傷害$`)))) {
    const attrs = m[2] === "全屬性" ? undefined : [...m[2].matchAll(/[火水雷光闇]/g)].map((x) => x[0]);
    fx.push({ type: "dmgTakenFlat", value: Number(m[1]), ...(attrs ? { attrs } : {}) }); label.push(`每下少受 ${m[1]} 點${attrs ? attrs.join("") + "屬性" : ""}`);
  }
  // 第六批：減輕來自 X 族敵人的全屬性傷害N%（同「減輕N%X族敵人造成的傷害」）；任務開始時增加連鎖數；降低對敵傷害（推測：自己的 dmgMult）
  if ((m = desc.match(new RegExp(`^減輕來自((?:(?:${RACES})[、‧．・與]?)+)敵人的全屬性傷害(\\d+)[%％]$`)))) {
    const races = m[1].match(new RegExp(RACES, "g"));
    fx.push({ type: "dmgTakenMult", value: 1 - Number(m[2]) / 100, races }); label.push(`受${races.join("、")}敵人傷害 −${m[2]}%`);
  }
  if ((m = desc.match(/^任務開始時賦予增加連鎖數(\d+)的效果$/))) { fx.push({ type: "chainStart", value: Number(m[1]) }); label.push(`開場連鎖 +${m[1]}`); }
  if ((m = desc.match(/^降低(\d+)[%％]對敵方的傷害/))) { fx.push({ type: "dmgMult", value: 1 - Number(m[1]) / 100 }); label.push(`對敵傷害 ×${1 - Number(m[1]) / 100}`); }
  // 第六批：進入傳奇型態時（onLEnter）的效果：回復自己、全隊減傷、傷害失效、攻擊延遲、全體防禦弱化（推測：進入 L 的當下發動一次；引擎沿用 SS 效果）
  if (/^傳奇型態時/.test(desc)) {
    const lf = [];
    if ((m = desc.match(/^傳奇型態時回復(\d+)[%％]HP$/))) { lf.push({ type: "heal", pct: Number(m[1]), self: true }); label.push(`進 L 回復 ${m[1]}%HP`); }
    if ((m = desc.match(/賦予隊友減輕傷害(\d+)[%％]效果(\d+)回合/))) { lf.push({ type: "teamReduce", value: Number(m[1]), turns: Number(m[2]) }); label.push(`進 L 全隊減傷 ${m[1]}%×${m[2]}`); }
    if ((m = desc.match(/(?:給予隊友|使)(\d+)以下的全屬性傷害失效(\d+)回合/))) { lf.push({ type: "allyBlock", value: Number(m[1]), turns: Number(m[2]) }); label.push(`進 L ${m[1]} 以下傷害失效×${m[2]}`); }
    if ((m = desc.match(/^傳奇型態時使攻擊延遲(\d+)回合$/))) { lf.push({ type: "delay", turns: Number(m[1]) }); label.push(`進 L 攻擊延遲 ${m[1]}`); }
    if ((m = desc.match(/使敵方全體對(全屬性|[火水雷光闇](?:、[火水雷光闇])*屬性)的防禦力弱化(\d+)回合（效果值：(\d+)\)?）?/))) for (const at of m[1] === "全屬性" ? ["all"] : [...m[1].matchAll(/[火水雷光闇]/g)].map((x) => x[0])) lf.push({ type: "attrWeaken", attr: at, value: Number(m[3]), turns: Number(m[2]) });
    if (lf.length) fx.push({ type: "onLEnter", fx: lf });
  }
  // 答對3色問題類型時，將給予敵方的傷害變為1.3倍（只算 AS 傷害：推測）
  if ((m = desc.match(/^答對(\d)色問題類型時，將給予敵方的傷害變為([\d.]+)倍/))) { fx.push({ type: "dmgMultColors", colors: Number(m[1]), value: Number(m[2]) }); label.push(`答對${m[1]}色時傷害×${m[2]}`); }
  // 每當打倒N個敵人時：連鎖數加減／隊友 HP 回復／MAXHP 消耗／自己攻擊力提升
  if ((m = desc.match(/^每當打倒(\d+)個敵人時[，,]?([^（]+?)。?$/))) {
    let g, k;
    const b = m[2];
    if ((k = b.match(/^連鎖數加(\d+)$/))) g = { type: "chainAdd", value: Number(k[1]) };
    else if ((k = b.match(/^連鎖數(?:減|扣)(\d+)$/))) g = { type: "chainAdd", value: -Number(k[1]) };
    else if ((k = b.match(/^隊友的HP回復(\d+)[%％]$/))) g = { type: "teamHealPct", pct: Number(k[1]) };
    else if ((k = b.match(/^隊友的MAXHP消耗(\d+)[%％]$/))) g = { type: "teamDamagePct", pct: Number(k[1]) };
    if (g) { fx.push({ type: "onKill", n: Number(m[1]), fx: [g] }); label.push(`每打倒 ${m[1]} 隻：${b}`); }
  }
  if ((m = desc.match(/^每當打倒(\d+)個敵人時[，,]?提升自己的攻擊力(\d+)回合（效果值：(\d+)）$/))) { fx.push({ type: "onKill", n: Number(m[1]), fx: [{ type: "atkBuff", self: true, turns: Number(m[2]), value: Number(m[3]) }] }); label.push(`每打倒 ${m[1]} 隻：自己攻擊 +${m[3]}（${m[2]} 回合）`); }
  // 戰鬥結束後回復全體隊友10%HP
  if ((m = desc.match(/^戰鬥結束後回復全體隊友(\d+)[%％]HP/))) { fx.push({ type: "endHeal", pct: Number(m[1]) }); label.push(`戰鬥結束回復 ${m[1]}%`); }
  // 種族限定的隊友能力值：提升隊伍中天使種族的全體隊友500點HP／種族為龍族、戰士的全體隊友攻擊力和HP上升500點
  let raceDone = false, selfRaces = false;
  const statsOf = (t) => (t === "攻擊力和HP" || t === "攻擊力及HP" ? ["atk", "hp"] : [t === "HP" ? "hp" : "atk"]);
  for (const s of [...desc.matchAll(new RegExp(`提升隊伍中((?:(?:${RACES})[、‧．・或與]?)+)種族的全體隊友(\\d+)點(攻擊力|HP)`, "g")).map((x) => [x[1], x[3], x[2], x[0]]),
    ...desc.matchAll(new RegExp(`種族為((?:(?:${RACES})[、‧．・或與]?)+)的全體隊友(攻擊力和HP|攻擊力|HP)上升(\\d+)點`, "g")).map((x) => [x[1], x[2], x[3], x[0]])]) {
    raceDone = true;
    const races = s[0].match(new RegExp(RACES, "g"));
    for (const st of statsOf(s[1])) fx.push({ type: isL ? "lTeamStat" : "teamStat", stat: st, value: Number(s[2]), filter: { races } });
    label.push(`${races.join("、")}隊友 ${s[1].replace("攻擊力", "攻擊")} +${s[2]}${isL ? "（L 中）" : ""}`); strict = true; eat(s[3]);
  }
  for (const s of desc.matchAll(new RegExp(`提升種族為((?:(?:${RACES})[、‧．・或與]?)+)(?:的)?全體隊友(?:的)?(攻擊力和HP|攻擊力|HP)(\\d+)點`, "g"))) {
    raceDone = true;
    const races = s[1].match(new RegExp(RACES, "g"));
    for (const st of statsOf(s[2])) fx.push({ type: isL ? "lTeamStat" : "teamStat", stat: st, value: Number(s[3]), filter: { races } });
    label.push(`${races.join("、")}隊友 ${s[2].replace("攻擊力", "攻擊")} +${s[3]}`); strict = true; eat(s[0]);
  }
  // 根據隊伍中包含的屬性數量，提升X屬性全體隊友的攻擊力／HP（1個以上：100，3個以上：250，5個：500）
  if ((m = desc.match(/^根據隊伍中包含的屬性數量，提升(火|水|雷|光|闇)屬性全體隊友的(攻擊力|HP)（1個以上：(\d+)，3個以上：(\d+)，5個：(\d+)）$/))) {
    fx.push({ type: "teamStat", stat: m[2] === "HP" ? "hp" : "atk", byAttrs: [[1, Number(m[3])], [3, Number(m[4])], [5, Number(m[5])]], filter: { attr: m[1] } });
    label.push(`${m[1]}屬隊友 ${m[2].replace("攻擊力", "攻擊")} 依屬性數 ${m[3]}／${m[4]}／${m[5]}`); raceDone = true;
  }
  if (/候補清單/.test(desc)) { fx.push({ type: "swapToHelper" }); label.push("換上幫手"); }
  if ((m = desc.match(/給予敵方全體(火|水|雷|光|闇)屬性固定傷害（效果值：(\d+)萬）/)) && /傳奇型態發動時/.test(desc)) {
    fx.push({ type: "onLEnter", fx: [{ type: "fixedDamage", value: Number(m[2]) * 1e4, attr: m[1], pierceIronwall: /貫穿鐵壁/.test(desc) }] });
    label.push(`進 L 時敵全體${m[1]}屬 ${m[2]}萬${/貫穿鐵壁/.test(desc) ? "（貫穿鐵壁）" : ""}`);
  }

  // 能力值：隊友（屬性／複屬性／全體）或自己
  const statRe = new RegExp(`(?:(主屬性為|複屬性為)?(${ATTRS})屬性的?)?(全體)?(擁有複屬性之)?隊友的?(攻擊力和HP|攻擊力＆HP|攻擊力&HP|攻擊力|HP)上升(\\d+)點`, "g");
  let team = false;
  for (const s of raceDone ? [] : desc.matchAll(statRe)) {
    team = true;
    const [, which, attr, , sub, stat, v] = s;
    const filter = sub ? { sub: true } : attr ? (which === "複屬性為" ? { subAttr: attr } : which === "主屬性為" ? { mainAttr: attr } : { attr }) : undefined;
    const bonus = desc.match(/屬性數有?5個時又再上升(\d+)點/);
    const need5 = /屬性數(為|有)?5(個|種)時[^又]*上升/.test(desc) && !bonus;
    for (const st of /攻擊力/.test(stat) && /HP/.test(stat) ? ["atk", "hp"] : [/攻擊力/.test(stat) ? "atk" : "hp"]) {
      const f = { type: isL ? "lTeamStat" : "teamStat", stat: st, value: Number(v), ...(filter ? { filter } : {}) };
      if (bonus) f.bonusAt5 = Number(bonus[1]);
      if (need5) f.needAttrs = 5;
      fx.push(f);
    }
    label.push(`${sub ? "複屬性" : attr ? (which || "") + attr + "屬" : "全體"}隊友 ${stat.replace("攻擊力", "攻擊")} +${v}${bonus ? `（5 屬性再 +${bonus[1]}）` : ""}${need5 ? "（5 屬性時）" : ""}${isL ? "（L 中）" : ""}`);
  }
  // 結晶：提升複屬性為闇屬性的全體隊友600攻擊力（和HP）
  for (const s of desc.matchAll(/提升複屬性為(.)屬性的全體隊友(\d+)(攻擊力和HP|攻擊力|HP)/g)) {
    team = true;
    for (const st of s[3] === "攻擊力和HP" ? ["atk", "hp"] : [s[3] === "HP" ? "hp" : "atk"]) fx.push({ type: isL ? "lTeamStat" : "teamStat", stat: st, value: Number(s[2]), filter: { subAttr: s[1] } });
    label.push("複屬性為" + s[1] + "屬隊友 " + s[3].replace("攻擊力", "攻擊") + " +" + s[2]);
  }
  if (!team && !raceDone && !fx.some((f) => f.type === "dmgMult")) {
    // 開頭是種族（神族的HP上升300點）→ 只有這個種族的精靈才有（races）
    const rm = desc.match(new RegExp(`^(?:種族為)?((?:(?:${RACES})[、‧．・與]?)+)(?:的|者)(?:攻擊力|HP)`));
    const races = rm ? rm[1].match(new RegExp(RACES, "g")) : null;
    selfRaces = !!races;
    for (const s of desc.matchAll(/(攻擊力和HP|攻擊力及HP|攻擊力|HP)上升(\d+)點/g)) {
      for (const st of statsOf(s[1])) fx.push({ type: isL ? "lSelfStat" : "selfStat", stat: st, value: Number(s[2]), ...(isL ? {} : st === "hp" ? { hp: Number(s[2]) } : { atk: Number(s[2]) }), ...(races ? { races } : {}) });
      label.push(`自己${races ? "（" + races.join("、") + "）" : ""} ${s[1].replace("攻擊力", "攻擊")} +${s[2]}${isL ? "（L 中）" : ""}`);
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
  const descP = desc.replace(/「[^」]*」/g, "").replace(raceDone || selfRaces ? /種族/g : /$^/, "");
  const partial = /種族|型態，|技能型態|機率|回合後|若裝備/.test(descP) || /裝備此結晶之精靈若/.test(rest) || (strict && /(上升|增加|提升|減少|縮短|下降)/.test(rest.replace(/^[^：]*：/, "")));
  if (/種族的全體隊友/.test(desc) && !raceDone) return { text: raw, fx: [], applied: false, label: "未套用（種族條件）" };
  if (fx.length) return { text: raw, fx, applied: partial ? "partial" : true, label: label.join("；") + (partial ? "（條件部分未模擬）" : "") };
  if (NOOP.some((re) => re.test(text))) return { text: raw, fx: [], applied: true, label: "不影響模擬" };
  const why = NOOP_WHY.find(([re]) => re.test(text));
  if (why) return { text: raw, fx: [], applied: true, label: "不影響模擬（不建模：" + why[1] + "）", noop: why[1] };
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
