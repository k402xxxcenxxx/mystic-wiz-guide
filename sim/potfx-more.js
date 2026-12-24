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
  // 名稱裡有全形冒號的（異寶碎片【減輕：火】）：冒號在【】裡面就跳過，找【】後面的那個
  let ci = text.indexOf("：");
  if (ci >= 0 && text.slice(0, ci).includes("【") && !text.slice(0, ci).includes("】")) ci = text.indexOf("：", text.indexOf("】"));
  const desc = (ci >= 0 ? text.slice(ci + 1) : text).replace(/^[^：【「]{1,12}：(?=【(?:效果|條件)】)/, ""); // 刻印：「金剛：【效果】…」說明自己帶了小標題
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
  const skipP = []; // 第十批：已經建模的片段，不再讓「型態／機率」觸發 partial
  // 第十批：N% 機率存活（剩餘 HP 夠高時，致命傷害改成剩 1 HP；機率用 rules.surviveRoll（預設 0＝一定成功；推測：roll < p 就存活））
  if ((m = desc.match(/^剩餘HP在(\d+)[%％]以上時，即使遭受致命傷害，也有(\d+)[%％]的機率存活(?:（對已具有九死一生潛在能力的精靈無效）)?$/))) {
    fx.push({ type: "surviveRoll", hpPct: Number(m[1]), p: Number(m[2]) / 100 }); label.push(`HP≥${m[1]}% 時致命傷害 ${m[2]}% 存活（推測：rules.surviveRoll）`); skipP.push(/機率/);
  }
  // 第十批：不受詛咒影響（詛咒會清掉 statUp；這些欄位保留。推測：提升能力數值＝statUp）
  if ((m = desc.match(/^裝備此結晶之(?:([火水雷光闇])屬性)?精靈的(攻擊力及HP|攻擊力|HP)提升能力數值效果不受詛咒影響$/))) {
    fx.push({ type: "curseKeep", stats: m[2] === "HP" ? ["hp"] : m[2] === "攻擊力" ? ["atk"] : ["atk", "hp"], ...(m[1] ? { attr: m[1] } : {}) }); label.push(`${m[1] ? m[1] + "屬性精靈" : ""}${m[2]}提升效果不受詛咒影響`);
  }
  // 第十批：SS 的其他欄位。蓄積解放起始計量表（任務開始時把該 SS 的累計計量表預設到 N%：buildParty 預設 counters）；統一大魔術的主／複屬性效果值（caps[0]／caps[1]：推測 主＝第一個屬性）；炸裂大魔術（本體／鄰近分開）；封印延長（反動大魔術的自我封印回合）
  {
    let b;
    if ((b = desc.match(/^任務開始時，特殊技能「([^」]+)」以(?:累積|蓄積)(\d+)[%％]的狀態開始$/))) { fx.push({ type: "gaugeStart", skills: [b[1]], pct: Number(b[2]) }); label.push(`SS「${b[1]}」開場計量表 ${b[2]}%`); eat(b[0]); strict = true; }
    if ((b = desc.match(/^特殊技能「([^」]+)」的(?:主屬性效果值上升(\d+)點)?，?(?:複屬性效果值上升(\d+)點)?$/)) && (b[2] || b[3])) {
      if (b[2]) { fx.push({ type: "ssBoost", skills: [b[1]], field: "unifyMain", value: Number(b[2]) }); label.push(`SS「${b[1]}」主屬性效果值 +${b[2]}`); }
      if (b[3]) { fx.push({ type: "ssBoost", skills: [b[1]], field: "unifySub", value: Number(b[3]) }); label.push(`SS「${b[1]}」複屬性效果值 +${b[3]}`); }
      eat(b[0]); strict = true;
    }
    if ((b = desc.match(/^特殊技能「([^」]+)」的效果值下降(\d+)點，對鄰近敵人的效果值上升(\d+)點$/))) { fx.push({ type: "ssBoost", skills: [b[1]], field: "mainOnly", value: -Number(b[2]) }, { type: "ssBoost", skills: [b[1]], field: "nbr", value: Number(b[3]) }); label.push(`SS「${b[1]}」本體 −${b[2]}、鄰近 +${b[3]}`); eat(b[0]); strict = true; }
    if ((b = desc.match(/^特殊技能「([^」]+)」的封印延長(\d+)回合，效果值上升(\d+)點$/))) { fx.push({ type: "ssBoost", skills: [b[1]], field: "seal", value: Number(b[2]) }, { type: "ssBoost", skills: [b[1]], value: Number(b[3]) }); label.push(`SS「${b[1]}」封印延長 ${b[2]} 回合、效果值 +${b[3]}`); eat(b[0]); strict = true; }
    if ((b = desc.match(/^特殊技能「([^」]+)」的封印延長(\d+)回合，效果值上升精靈數x(\d+)點$/))) { fx.push({ type: "ssBoost", skills: [b[1]], field: "seal", value: Number(b[2]) }, { type: "ssBoost", skills: [b[1]], field: "perAlive", value: Number(b[3]) }); label.push(`SS「${b[1]}」封印延長 ${b[2]} 回合、每隻 +${b[3]}`); eat(b[0]); strict = true; }
  }
  // 特殊技能「X」不會因詛咒解除：引擎的詛咒只清 statUp（強化傷害類 buff 本來就不會被清），所以 statUp 類的 SS 施放後保留（推測：整個 statUp 一起保留）
  if ((m = desc.match(/特殊技能((?:「[^」]+」、?)+)不會因詛咒解除/))) { fx.push({ type: "curseProof", skills: names(m[1]) }); label.push(`SS「${names(m[1]).join("、")}」不會因詛咒解除`); eat(/不會因詛咒解除，?/); }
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
  if (fx.some((f) => f.type === "ssBoost") && (m = desc.match(/主屬性若為((?:[火水雷光闇][、，]?)+)屬性，則(?:初期|傷害|特效傷害)?效果值上升(\d+)點/))) {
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
    const kinds = [...new Set(sk.map((k) => (/種族數攻擊/.test(k) ? "perRace" : /屬性特效/.test(k) ? "onlyAttr" : /強化複屬性攻擊/.test(k) ? "subBonus" : k === "分散攻擊" ? "spread" : k === "回復" ? "heal" : k === "瀕死攻擊" ? "lowHp" : k === "精神抖擻攻擊" ? "highHp" : k === "連擊" ? "combo" : k === "全體攻擊" ? "all" : k === "問題類型顏色數攻擊" ? "colors" : k === "逆襲攻擊" ? "counterAtk" : k === "強化攻擊" ? "atk" : "")).filter(Boolean))];
    if (kinds.length === sk.length || kinds.length) {
      fx.push({ type: "asBoost", kinds, value: hitsOnly ? 0 : Number(m[2]), ...(hitsOnly ? { hits: Number(m[2]) } : m[3] ? { hits: Number(m[3]) } : {}) });
      label.push(`AS「${sk.join("、")}」${hitsOnly ? `連擊數 +${m[2]}` : `效果值 +${m[2]}${m[3] ? `、連擊數 +${m[3]}` : ""}`}`); strict = true; eat(m[0]);
      // 第十批：條件句。主屬性符合時改用這個值（取代：推測）；裝備者是隊長／援助者時改用這個值（取代：推測）
      const k = fx[fx.length - 1];
      let c2;
      if ((c2 = desc.match(/，?裝備此結晶之精靈的主屬性若為((?:[火水雷光闇][、，]?)+)屬性，則效果值上升(\d+)點/))) { Object.assign(k, { mainAttrs: [...c2[1].matchAll(/[火水雷光闇]/g)].map((x) => x[0]), mainValue: Number(c2[2]) }); label.push(`（主屬性${c2[1]}時改為 +${c2[2]}）`); eat(c2[0]); }
      if ((c2 = desc.match(/，?裝備此結晶之精靈若為隊長或援助者，則效果值上升(\d+)點/))) { k.leaderValue = Number(c2[1]); label.push(`（隊長／援助者時改為 +${c2[1]}）`); eat(c2[0]); }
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
    if ((b = desc.match(new RegExp("(隊友的)?" + SK + "的弱化效果值上升(\\d+)點(?:，裝備此結晶之精靈的主屬性若為((?:[火水雷光闇][、，]?)+)屬性，再上升(\\d+)點)?")))) {
      addB(b[2], "weaken", b[3], b[0]); const k = fx[fx.length - 1];
      if (b[4]) Object.assign(k, { mainAttrs: [...b[4].matchAll(/[火水雷光闇]/g)].map((x) => x[0]), mainValue: Number(b[3]) + Number(b[5]) });
      if (b[1]) k.team = true; // 隊友施放時也加成（引擎：其他隊員的 team 欄位；主屬性條件看裝備者）
    }
    if ((b = desc.match(new RegExp(SK + "的傷害上升效果值上升(\\d+)點")))) {
      fx.push({ type: "ssBoost", skills: [b[1]], value: Number(b[2]) }); label.push(`SS「${b[1]}」傷害上升 +${b[2]}`); strict = true; eat(b[0]);
      const am = desc.match(/，?裝備此結晶之精靈的主屬性若為((?:[火水雷光闇][、，]?)+)屬性，則效果值再上升(\d+)點$/); // 再上升＝加在基本值上（沒有爆擊率的才收；爆擊率沒有建模）
      if (am) { Object.assign(fx[fx.length - 1], { mainAttrs: [...am[1].matchAll(/[火水雷光闇]/g)].map((x) => x[0]), mainValue: Number(b[2]) + Number(am[2]) }); eat(am[0]); }
    }
  }
  // 第七批：特殊技能「X」的其他欄位。查表：說明用語 → ssBoost 的 field（val＝一般效果值：初期／初始／提升傷害／無屬性傷害…；mult＝AS 倍率強化的倍率；stat＝強化攻擊力與HP；hits＝連擊數；selfPct＝自傷 %）。
  // 引擎在 useSS 依 fx 類型套用（asMult.max／statUp／damage.hits…）。條件子句：「主屬性若為X，則…上升N」＝取代（推測），「再上升N」＝加在基礎值上。
  {
    const FIELDS = [
      ["stat", /強化(?:攻擊力與HP)?效果值(?:再)?(?:上升|提升)(\d+)點/],
      ["cap", /(?:上限(?:效果)?值|效果上限值|提升效果值上限|效果值上限)(?:再)?(?:上升|提升|增加)(\d+)點?/],
      ["val", /(?<![限弱強化]|持續傷害|特效傷害)(?:(?:初期|初始|傷害初始|基礎|提升傷害|提升攻擊力|無屬性傷害)(?:的?效果)?|效果)值(?:再)?(?:上升|提升|增加)(\d+)點?/],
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
  // 第十批：AD計量表（段位 rules.adRank：0 無／1 B／2 A／3 S，預設 0＝不算；推測）。「B段位以上」「A段位以上」＝門檻；沒寫以上的也用門檻（數值遞增，結果相同）
  {
    const TIERS = (t) => [...t.matchAll(/([BAS])段位(?:以上)?：(\d+)/g)].map((x) => [{ B: 1, A: 2, S: 3 }[x[1]], Number(x[2])]);
    let a;
    if ((a = desc.match(new RegExp(`^依照AD計量表減輕((?:${ATTRS})(?:[、‧．・](?:${ATTRS}))*)屬性傷害（([^）]+)）$`)))) {
      const attrs = [...a[1].matchAll(/[火水雷光闇]/g)].map((x) => x[0]);
      fx.push({ type: "dmgTakenMult", attrs, byAd: TIERS(a[2]) }); label.push(`受${attrs.join("")}屬性傷害 依 AD 段位 −${TIERS(a[2]).map((x) => x[1]).join("／")}%`);
    } else if ((a = desc.match(new RegExp(`^依照AD計量表減輕((?:(?:${RACES})[、‧．・與]?)+)敵人造成的傷害（([^）]+)）$`)))) {
      const races = a[1].match(new RegExp(RACES, "g"));
      fx.push({ type: "dmgTakenMult", races, byAd: TIERS(a[2]) }); label.push(`受${races.join("、")}敵人傷害 依 AD 段位 −${TIERS(a[2]).map((x) => x[1]).join("／")}%`);
    } else if ((a = desc.match(/^依照AD計量表有機率使敵方技能的(.+?)失效（([^）]+)）$/))) {
      const what = IMMUNE.filter(([re]) => re.test(a[1])).map(([, k]) => k);
      if (what.length) { fx.push({ type: "immune", what, byAd: TIERS(a[2]) }); label.push(`依 AD 段位 ${TIERS(a[2]).map((x) => x[1]).join("／")}% 使敵方${a[1]}失效（機率用 rules.immuneRoll，預設 0）`); skipP.push(/機率/); }
    }
  }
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
    // 第十批：傳奇型態時的限時效果（自己爆擊／迴避／延遲／單體弱化／化為虛無／AS 2 次）。機率：N% 的 crit／dodge 用期望值（極低機率＝rules.critRate，預設 0）；延遲這種二選一的事件用 rules.procRoll（預設 0＝一定發動；極低＝5%：推測）
    const noEx = /。使用EXAS時無效。?$/.test(desc), dd = desc.replace(/。使用EXAS時無效。?$/, "");
    const pr = (t) => (/極低/.test(t) ? "low" : Number(t.match(/(\d+)/)[1]) / 100);
    if ((m = dd.match(/^傳奇型態時(?:僅自己)?必定爆擊(\d+)回合(?:（僅自己）)?$/))) { lf.push({ type: "selfCrit", turns: Number(m[1]), rate: 1, ...(noEx ? { noEx } : {}) }); label.push(`進 L 自己必定爆擊 ${m[1]} 回合${noEx ? "（EX-AS 時無效）" : ""}`); skipP.push(/使用EXAS時無效/); }
    if ((m = dd.match(/^傳奇型態時僅自己有(極低機率|\d+[%％]的機率)發動爆擊(\d+)回合$/))) { lf.push({ type: "selfCrit", turns: Number(m[2]), rate: pr(m[1]) }); label.push(`進 L 自己 ${m[1]} 爆擊 ${m[2]} 回合（期望值）`); skipP.push(/機率/); }
    if ((m = dd.match(/^傳奇型態時僅自己可迴避敵人的攻擊(\d+)回合$/))) { lf.push({ type: "dodge", turns: Number(m[1]), rate: 1, self: true }); label.push(`進 L 自己迴避攻擊 ${m[1]} 回合`); }
    if ((m = dd.match(/^傳奇型態時，全隊有(\d+)[%％]機率迴避敵人的攻擊(\d+)回合。?$/))) { lf.push({ type: "dodge", turns: Number(m[2]), rate: Number(m[1]) / 100 }); label.push(`進 L 全隊 ${m[1]}% 迴避 ${m[2]} 回合（期望值）`); skipP.push(/機率/); }
    if ((m = dd.match(/^傳奇型態時有(極低機率|\d+[%％]機率)使攻擊延遲(\d+)回合$/))) { lf.push({ type: "delay", turns: Number(m[2]), p: /極低/.test(m[1]) ? 0.05 : Number(m[1].match(/\d+/)[0]) / 100 }); label.push(`進 L ${m[1]}使攻擊延遲 ${m[2]}（rules.procRoll）`); skipP.push(/機率/); }
    if ((m = dd.match(/使敵方單體對全屬性的防禦力弱化(\d+)回合（效果值：(\d+)）$/))) { lf.push({ type: "attrWeaken", attr: "all", value: Number(m[2]), turns: Number(m[1]), single: true }); label.push(`進 L 敵單體全屬性弱化 ${m[2]}×${m[1]}`); }
    if ((m = dd.match(/^傳奇型態時[，、]?(\d+)回合後使敵方(單體|全體)化為虛無（對部分敵方無效）$/))) { lf.push({ type: "timedKill", after: Number(m[1]), ...(m[2] === "全體" ? { all: true } : {}) }); label.push(`進 L ${m[1]} 回合後敵${m[2]}化為虛無（Boss 無效）`); skipP.push(/回合後/); }
    if ((m = dd.match(/^傳奇型態時，在(\d+)回合之內，?將自己的AS攻擊次數提升為2次(?:，並提升自己的攻擊力[（(]效果值：(\d+)[）)])?$/))) { lf.push({ type: "asExtra", who: null, owner: true, times: 1, turns: Number(m[1]) }); if (m[2]) lf.push({ type: "atkBuff", self: true, value: Number(m[2]), turns: Number(m[1]) }); label.push(`進 L ${m[1]} 回合 AS 2 次${m[2] ? `、攻擊 +${m[2]}` : ""}`); }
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
  if ((m = desc.match(/^每當打倒(\d+)個敵人時[，,]?提升自己的攻擊力(\d+)回合（效果值：(\d+)）(。使用EXAS時無效。?)?$/))) { fx.push({ type: "onKill", n: Number(m[1]), ...(m[4] ? { noEx: true } : {}), fx: [{ type: "atkBuff", self: true, turns: Number(m[2]), value: Number(m[3]) }] }); label.push(`每打倒 ${m[1]} 隻：自己攻擊 +${m[3]}（${m[2]} 回合）`); }
  // 第十批：紋章系（每當打倒敵人時）：打倒 N 張卡片時答題攻擊／攻擊特殊技能的傷害提升達上限（推測：依打倒張數線性累積到 N），達 N 張後再賦予自己限時基礎能力值（不重複）
  if ((m = desc.match(/^每當打倒敵人時，賦予自己(提升攻擊特殊技能傷害及答題攻擊傷害|提升攻擊特殊技能傷害|答題攻擊傷害提升)的效果（打倒(\d+)張卡片達上限值：(\d+)(?:、(\d+))?，持續回合數：永續）(?:（攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，「比例削減」、「虛無之瞳」則不列為對象）)?，打倒\d+張卡片後再賦予提升基礎能力數值的效果（攻擊力：?(\d+)、HP：(\d+)、持續回合數：(\d+)）(?:（提升基礎能力數值的效果不受敵方技能「詛咒」影響，亦不重複）)?$/))) {
    const both = m[1].includes("及"), onlySS = m[1] === "提升攻擊特殊技能傷害";
    fx.push({ type: "killScale", n: Number(m[2]), ss: onlySS || both ? Number(m[3]) : 0, as: both ? Number(m[4]) : onlySS ? 0 : Number(m[3]), base: { atk: Number(m[5]), hp: Number(m[6]), turns: Number(m[7]) } });
    label.push(`打倒 ${m[2]} 張卡片：${onlySS ? "" : "答題攻擊 +" + (both ? m[4] : m[3])}${both ? "、" : ""}${onlySS || both ? "SS 傷害 +" + m[3] : ""}（線性累積，推測）；之後基礎能力 +${m[5]}/${m[6]}×${m[7]}回合`);
  }
  // 第十批：刻印（金剛＝傷害與技能失效、會心＝答題攻擊必定爆擊、反擊＝對敵方行動反擊）。條件「強敵出現」或「經過5回合」：推測＝開場有 boss／strong 的敵人時（第 1 回合）、每場戰鬥的第 5 回合開始時，各發動一次；對象種族＝第一位符合的活著的隊友
  if ((m = desc.match(/^【效果】(賦予自己|對目標種族的單一隊友賦予)(傷害和技能的效果（部份技能效果除外）失效|答題攻擊必定爆擊|對敵方的行動進行反擊（效果值：(\d+)）)的刻印(\d+)回合(?:\/【目標種族】([^/]+))?\/【條件】「強敵出現」或是「經過5回合」時可發動（於復活、分裂、增援下出現的強敵則非條件對象）$/))) {
    const kind = /^傷害/.test(m[2]) ? "金剛" : /^答題/.test(m[2]) ? "會心" : "反擊";
    const races = m[5] ? m[5].split("、") : null;
    fx.push({ type: "inscription", kind, turns: Number(m[4]), ...(kind === "反擊" ? { eff: Number(m[3]) } : {}), ...(races ? { races } : {}) });
    label.push(`刻印「${kind}」${m[4]} 回合（${races ? "對 " + races.join("、") + " 的第一位隊友" : "自己"}；開場有強敵或第 5 回合發動：推測）`); skipP.push(/種族/g);
  }
  // 第十批：傳奇型態時 ATK 提升、受到的傷害增加、任何回復失效（L 中；推測：回復失效只擋 healUnit 系的回復）；傳奇型態時戰鬥結束後回復
  if ((m = desc.match(/^傳奇型態時ATK提升(\d+)、受到的傷害(?:增加(\d+)[%％]|([\d.]+)倍)、任何回復失效$/))) {
    fx.push({ type: "lSelfStat", stat: "atk", value: Number(m[1]) }, { type: "lTaken", value: m[2] ? 1 + Number(m[2]) / 100 : Number(m[3]) }, { type: "lNoHeal" });
    label.push(`L 中 自己攻擊 +${m[1]}、受傷 ×${m[2] ? 1 + Number(m[2]) / 100 : m[3]}、無法回復`);
  }
  if ((m = desc.match(/^傳奇型態時，戰鬥結束後回復全體隊友(\d+)[％%]HP$/))) { fx.push({ type: "endHeal", pct: Number(m[1]), onlyL: true }); label.push(`戰鬥結束時處於 L：回復 ${m[1]}%`); }
  // 第十批：AS 的短寫法（沒有「答題技能「」」的前綴，名稱在句首）。屬性特效／連擊／精神抖擻／回復／強化複屬性攻擊的對於複屬性／強化種族攻擊的對於種族
  if ((m = desc.match(/^(屬性特效傷害|連擊傷害|精神抖擻攻擊|回復|強化複屬性攻擊之對於複屬性|強化種族攻擊之對於種族)的?效果值(?:上升|提升)(\d+)點$/))) {
    const kind = { 屬性特效傷害: "onlyAttr", 連擊傷害: "combo", 精神抖擻攻擊: "highHp", 回復: "heal", 強化複屬性攻擊之對於複屬性: "subBonus", 強化種族攻擊之對於種族: "perRace" }[m[1]];
    fx.push({ type: "asBoost", kinds: [kind], value: Number(m[2]) }); label.push(`AS「${m[1]}」效果值 +${m[2]}`); if (kind === "perRace") skipP.push(/種族/g);
  }
  if ((m = desc.match(/^連擊數增加(\d+)$/))) { fx.push({ type: "asBoost", kinds: ["combo"], value: 0, hits: Number(m[1]) }); label.push(`AS「連擊」連擊數 +${m[1]}`); }
  // 第十批：被動爆擊率（自己；多個疊加：「提升爆擊機率的效果可重複」；期望值）
  if ((m = desc.match(/^有(\d+)[%％]的機率發動爆擊（提升爆擊機率的效果可重複）$/))) { fx.push({ type: "passiveCrit", rate: Number(m[1]) / 100 }); label.push(`自己 ${m[1]}% 爆擊（期望值）`); skipP.push(/機率/g); }
  // 第十批：戰鬥結束後回復某系列精靈 N%HP（「X」精靈＝卡名含 X）
  if ((m = desc.match(/^戰鬥結束後，回復「([^」]+)」精靈(\d+)[%％]HP$/))) { fx.push({ type: "endHeal", pct: Number(m[2]), names: [m[1]] }); label.push(`戰鬥結束：「${m[1]}」精靈回復 ${m[2]}%`); }
  // 第十批：進入頭目戰時（開場有 boss 的戰鬥；onBossEnter：引擎在 startBattle 發動）。「部分任務中無效；效果不會重複」＝不模擬任務限制，不重複
  if ((m = desc.match(/^進入頭目戰時，賦予隊伍全體精靈特殊技能使用次數\+(\d+)的效果(\d+)回合(?:（部分任務中無效；效果不會重複）)?$/))) { fx.push({ type: "onBossEnter", fx: [{ type: "ssCountPlus", turns: Number(m[2]), by: Number(m[1]) }] }); label.push(`頭目戰開場：SS 使用次數 +${m[1]}×${m[2]} 回合`); }
  if ((m = desc.match(/^進入頭目戰時，使隊伍全體精靈的技能充填全滿$/))) { fx.push({ type: "onBossEnter", fx: [{ type: "chargeTeam", value: 999 }] }); label.push("頭目戰開場：全員充填全滿"); }
  if ((m = desc.match(/^進入頭目戰時，在(\d+)回合之內，將全體隊友AS攻擊次數提升為2次，再給予提升攻擊力的效果（效果值：(\d+)）(?:（部分任務中無效；效果不會重複）)?$/))) { fx.push({ type: "onBossEnter", fx: [{ type: "asExtra", who: null, times: 1, turns: Number(m[1]) }, { type: "atkBuff", value: Number(m[2]), turns: Number(m[1]) }] }); label.push(`頭目戰開場：${m[1]} 回合全隊 AS 2 次、攻擊 +${m[2]}`); }
  if ((m = desc.match(/^進入頭目戰時，在(\d+)回合之內，提升全體隊友攻擊力與HP的基礎能力數值（效果值：(\d+)、(\d+)）（提升基礎能力數值的效果不受詛咒影響，亦不重複）$/))) { fx.push({ type: "onBossEnter", fx: [{ type: "baseStatUp", atk: Number(m[2]), hp: Number(m[3]), turns: Number(m[1]) }] }); label.push(`頭目戰開場：${m[1]} 回合基礎能力 +${m[2]}／${m[3]}`); }
  // 第十批：賦予特殊技能「X」的效果，再賦予…（SS 追加效果：ssExtra，施放該 SS 時一起發動）
  if ((m = desc.match(/^賦予特殊技能「([^」]+)」的效果(?:之外，再|，並)(?:賦予全體隊友(攻擊力提升|防禦減輕)的效果(\d+)回合[(（]效果值：(\d+)[)）]|(逐漸回復全體隊友的HP|提升全體隊友的攻擊力)(\d+)回合[(（]效果值：(\d+)[)）]|賦予全體隊友持續回復HP以及攻擊力提升的效果(\d+)回合[(（]效果值：(\d+)、(\d+)[)）])$/))) {
    const ex = m[2] ? [m[2] === "攻擊力提升" ? { type: "atkBuff", value: Number(m[4]), turns: Number(m[3]) } : { type: "teamReduce", value: Number(m[4]), turns: Number(m[3]) }]
      : m[5] ? [m[5].startsWith("逐漸") ? { type: "regen", pct: Number(m[7]), turns: Number(m[6]) } : { type: "atkBuff", value: Number(m[7]), turns: Number(m[6]) }]
        : [{ type: "regen", pct: Number(m[10]), turns: Number(m[8]) }, { type: "atkBuff", value: Number(m[10] ? m[10] : 0), turns: Number(m[8]) }];
    if (m[8]) ex[0].pct = Number(m[9]), ex[1].value = Number(m[10]);
    fx.push({ type: "ssExtra", skills: [m[1]], fx: ex }); label.push(`SS「${m[1]}」追加：${ex.map((g) => g.type + (g.pct ?? g.value) + "×" + g.turns).join("、")}`);
  }
  // 第十批：賦予雙重AS 的追加效果（asExtra.eff＝多發動的 AS 的效果值：推測，「提升攻擊力的效果（效果值：N）」＝AS 效果值 +N）；主屬性符合時再增加（加成）
  if ((m = desc.match(/^在特殊技能「([^」]+)」的效果中，再賦予提升攻擊力的效果（效果值：(\d+)）(?:，持續回合數增加(\d+))?(?:，裝備此結晶之精靈的主屬性若為((?:[火水雷光闇][、，]?)+)屬性，再增加提升攻擊力的效果（效果值：(\d+)）)?$/))) {
    const f = { type: "ssBoost", skills: [m[1]], field: "asEff", value: Number(m[2]) };
    if (m[4]) { f.mainAttrs = [...m[4].matchAll(/[火水雷光闇]/g)].map((x) => x[0]); f.mainValue = Number(m[2]) + Number(m[5]); }
    fx.push(f); label.push(`SS「${m[1]}」追加 AS 效果值 +${m[2]}${m[4] ? `（主屬性${m[4]}：+${Number(m[2]) + Number(m[5])}）` : ""}`);
    if (m[3] && !fx.some((g) => g.type === "ssTurns")) { fx.push({ type: "ssTurns", skills: [m[1]], value: Number(m[3]) }); label.push(`持續 +${m[3]} 回合`); }
    eat(/再賦予提升攻擊力的效果（效果值：\d+）/); eat(/，?裝備此結晶之精靈的主屬性若為[^，]*屬性，再增加提升攻擊力的效果（效果值：\d+）/); strict = true;
  }
  // 第十批：阻隔傷害的阻隔效果（allyBlock 的值）提升、持續回合數增加
  if ((m = desc.match(/^特殊技能「([^」]+)」的阻隔效果提升(\d+)，持續回合數增加(\d+)$/))) { fx.push({ type: "ssBoost", skills: [m[1]], field: "block", value: Number(m[2]) }); if (!fx.some((g) => g.type === "ssTurns")) fx.push({ type: "ssTurns", skills: [m[1]], value: Number(m[3]) }); label.push(`SS「${m[1]}」阻隔 +${m[2]}`); eat(/的阻隔效果提升\d+/); strict = true; }
  // 第十批：協力戰鬥（rules.coop，預設 false＝單人任務不計）：遭受致命傷害時隊友以 N%HP 復活（僅限一次）；戰鬥開始時提升隊友 N HP 和攻擊力
  if ((m = desc.match(/^協力戰鬥中即使遭受致命傷害，也可使隊友以(\d+)%HP狀態回復＆復活（僅限一次），並在戰鬥開始時提升隊友(\d+)HP和攻擊力$/))) { fx.push({ type: "coop", pct: Number(m[1]), stat: Number(m[2]) }); label.push(`協力戰鬥：致命傷害 ${m[1]}%HP 復活一次、開場隊友 HP／攻擊 +${m[2]}（rules.coop）`); }
  // 第十批：特殊技能「X」的持續回合數(最多)減少N（強化反轉類：縮短持續；至少 1 回合）
  if ((m = desc.match(/^特殊技能((?:「[^」]+」、?)+)的持續回合數(?:最多)?減少(\d+)$/))) { fx.push({ type: "ssTurns", skills: names(m[1]), value: -Number(m[2]) }); label.push(`SS「${names(m[1]).join("、")}」持續 −${m[2]} 回合`); }
  // 第十批：給予敵方最後一擊時（自己的答題攻擊打倒敵人），隊友 HP 回復 N%
  if ((m = desc.match(/^給予敵方最後一擊時，隊友的HP回復(\d+)[%％]$/))) { fx.push({ type: "lastHitHeal", pct: Number(m[1]) }); label.push(`自己打倒敵人時全隊回復 ${m[1]}%`); }
  // 戰鬥結束後回復全體隊友10%HP
  if ((m = desc.match(/^戰鬥結束後回復全體隊友(\d+)[%％]HP/))) { fx.push({ type: "endHeal", pct: Number(m[1]) }); label.push(`戰鬥結束回復 ${m[1]}%`); }
  // 種族限定的隊友能力值：提升隊伍中天使種族的全體隊友500點HP／種族為龍族、戰士的全體隊友攻擊力和HP上升500點
  let raceDone = false, selfRaces = false;
  const statsOf = (t) => (t === "攻擊力和HP" || t === "攻擊力及HP" ? ["atk", "hp"] : [t === "HP" ? "hp" : "atk"]);
  for (const s of [...desc.matchAll(new RegExp(`提升隊伍中((?:(?:${RACES})[、‧．・或與]?)+)種族的(全體隊友|隊長或援助者)(\\d+)點(攻擊力|HP)`, "g")).map((x) => [x[1], x[4], x[3], x[0], x[2]]),
    ...desc.matchAll(new RegExp(`種族為((?:(?:${RACES})[、‧．・或與]?)+)的全體隊友(攻擊力和HP|攻擊力|HP)上升(\\d+)點`, "g")).map((x) => [x[1], x[2], x[3], x[0]])]) {
    raceDone = true;
    const races = s[0].match(new RegExp(RACES, "g"));
    for (const st of statsOf(s[1])) fx.push({ type: isL ? "lTeamStat" : "teamStat", stat: st, value: Number(s[2]), filter: { races, ...(s[4] === "隊長或援助者" ? { leaderish: true } : {}) } });
    label.push(`${races.join("、")}隊友 ${s[1].replace("攻擊力", "攻擊")} +${s[2]}${isL ? "（L 中）" : ""}`); strict = true; eat(s[3]);
  }
  for (const s of desc.matchAll(new RegExp(`提升種族為((?:(?:${RACES})[、‧．・或與]?)+)(?:的)?全體隊友(?:的)?(攻擊力和HP|攻擊力|HP)(\\d+)點`, "g"))) {
    raceDone = true;
    const races = s[1].match(new RegExp(RACES, "g"));
    for (const st of statsOf(s[2])) fx.push({ type: isL ? "lTeamStat" : "teamStat", stat: st, value: Number(s[3]), filter: { races } });
    label.push(`${races.join("、")}隊友 ${s[2].replace("攻擊力", "攻擊")} +${s[3]}`); strict = true; eat(s[0]);
  }
  // 根據隊伍中包含的屬性數量，提升X屬性全體隊友的攻擊力／HP（1個以上：100，3個以上：250，5個：500）
  if ((m = desc.match(/^根據(?:隊伍|牌組)中包含的屬性數量，提升(火|水|雷|光|闇)屬性全體隊友的(攻擊力|HP)（1個以上：(\d+)，3個以上：(\d+)，5個：(\d+)）$/))) {
    fx.push({ type: "teamStat", stat: m[2] === "HP" ? "hp" : "atk", byAttrs: [[1, Number(m[3])], [3, Number(m[4])], [5, Number(m[5])]], filter: { attr: m[1] } });
    label.push(`${m[1]}屬隊友 ${m[2].replace("攻擊力", "攻擊")} 依屬性數 ${m[3]}／${m[4]}／${m[5]}`); raceDone = true;
  }
  if (/候補清單/.test(desc)) { fx.push({ type: "swapToHelper" }); label.push("換上幫手"); }
  if ((m = desc.match(/給予敵方全體(火|水|雷|光|闇)屬性固定傷害（效果值：(\d+)萬）/)) && /傳奇型態發動時/.test(desc)) {
    fx.push({ type: "onLEnter", fx: [{ type: "fixedDamage", value: Number(m[2]) * 1e4, attr: m[1], pierceIronwall: /貫穿鐵壁/.test(desc) }] });
    label.push(`進 L 時敵全體${m[1]}屬 ${m[2]}萬${/貫穿鐵壁/.test(desc) ? "（貫穿鐵壁）" : ""}`);
  }

  // 能力值：隊友（屬性／複屬性／全體）或自己
  const statRe = new RegExp(`(?:(?:「主屬性：(${ATTRS})、複屬性：(${ATTRS})」的)|(?:(主屬性為|複屬性為)?(${ATTRS})屬性的?))?(全體)?(擁有複屬性之)?隊友的?(攻擊力和HP|攻擊力＆HP|攻擊力&HP|攻擊力|HP)上升(\\d+)點(?:、(攻擊力和HP|攻擊力|HP)上升(\\d+)點)?`, "g");
  let team = false;
  const stOf = (stat) => (/攻擊力/.test(stat) && /HP/.test(stat) ? ["atk", "hp"] : [/攻擊力/.test(stat) ? "atk" : "hp"]);
  for (const s of raceDone ? [] : desc.matchAll(statRe)) {
    team = true;
    const [, mA, mS, which, attr, , sub, stat, v, stat2, v2] = s;
    const filter = mA ? { mainAttr: mA, subAttr: mS } : sub ? { sub: true } : attr ? (which === "複屬性為" ? { subAttr: attr } : which === "主屬性為" ? { mainAttr: attr } : { attr }) : undefined;
    const bonus = desc.match(/屬性數有?5個時又再上升(\d+)點/);
    const need5 = /屬性數(為|有)?5(個|種)時[^又]*上升/.test(desc) && !bonus;
    for (const [stx, vx] of [[stat, v], ...(stat2 ? [[stat2, v2]] : [])]) {
      for (const st of stOf(stx)) {
        const f = { type: isL ? "lTeamStat" : "teamStat", stat: st, value: Number(vx), ...(filter ? { filter } : {}) };
        if (bonus) f.bonusAt5 = Number(bonus[1]);
        if (need5) f.needAttrs = 5;
        fx.push(f);
      }
      label.push(`${mA ? `主${mA}複${mS}` : sub ? "複屬性" : attr ? (which || "") + attr + "屬" : "全體"}隊友 ${stx.replace("攻擊力", "攻擊")} +${vx}${bonus ? `（5 屬性再 +${bonus[1]}）` : ""}${need5 ? "（5 屬性時）" : ""}${isL ? "（L 中）" : ""}`);
    }
  }
  // 第十批：「提升水屬性全體隊友150點攻擊力」（數字在前面的寫法）
  for (const s of raceDone || team ? [] : desc.matchAll(new RegExp(`提升(?:(${ATTRS})屬性)?全體隊友(\\d+)點(攻擊力|HP)`, "g"))) {
    team = true;
    for (const st of stOf(s[3])) fx.push({ type: isL ? "lTeamStat" : "teamStat", stat: st, value: Number(s[2]), ...(s[1] ? { filter: { attr: s[1] } } : {}) });
    label.push(`${s[1] ? s[1] + "屬" : "全體"}隊友 ${s[3].replace("攻擊力", "攻擊")} +${s[2]}`);
  }
  // 第十批：型態／隊長條件（推測：「特殊技能型態」＝SS1 已充滿的精靈；「EX-AS型態」＝EX-AS 生效中；「隊長或援助者」＝slot 0 或幫手）
  {
    const FORM = { 特殊技能: "ss", "EX-AS": "ex" };
    const tf = fx.filter((f) => f.type === "teamStat" && !f.byAttrs);
    let c;
    if (tf.length && (c = desc.match(/^(特殊技能|EX-AS)型態的/))) { for (const f of tf) f.filter = { ...f.filter, form: FORM[c[1]] }; label.push(`（對象為${c[1]}型態的隊友）`); skipP.push(/(?:特殊技能|EX-AS)型態的/); }
    if (tf.length && (c = desc.match(/，?(?:若自己為|裝備此結晶(?:之|的)精靈若為)(特殊技能|EX-AS)型態(?:時)?，?(?:又)?再(?:上升|提升)(\d+)點/))) { for (const f of tf) f.ownerForm = { form: FORM[c[1]], add: Number(c[2]) }; label.push(`（自己為${c[1]}型態時再 +${c[2]}）`); eat(c[0]); skipP.push(/若自己為(?:特殊技能|EX-AS)型態|精靈若為(?:特殊技能|EX-AS)型態/); }
    if (tf.length && (c = desc.match(/，?裝備此結晶之精靈若為隊長或援助者，則(攻擊力|HP)上升(\d+)點/))) { for (const f of tf.filter((g) => g.stat === (c[1] === "HP" ? "hp" : "atk"))) f.leaderValue = Number(c[2]); label.push(`（自己為隊長／援助者時改為 +${c[2]}）`); eat(c[0]); }
    if (tf.length && (c = desc.match(/，?裝備此結晶之精靈若不為隊長或援助者，則(攻擊力|HP)下降(\d+)點/))) { for (const f of tf.filter((g) => g.stat === (c[1] === "HP" ? "hp" : "atk"))) f.ownerNotLeader = -Number(c[2]); label.push(`（自己不是隊長／援助者時 −${c[2]}）`); eat(c[0]); }
  }
  // 結晶：提升複屬性為闇屬性的全體隊友600攻擊力（和HP）
  for (const s of desc.matchAll(/提升複屬性為(.)屬性的全體隊友(\d+)(攻擊力和HP|攻擊力|HP)/g)) {
    team = true;
    for (const st of s[3] === "攻擊力和HP" ? ["atk", "hp"] : [s[3] === "HP" ? "hp" : "atk"]) fx.push({ type: isL ? "lTeamStat" : "teamStat", stat: st, value: Number(s[2]), filter: { subAttr: s[1] } });
    label.push("複屬性為" + s[1] + "屬隊友 " + s[3].replace("攻擊力", "攻擊") + " +" + s[2]);
  }
  if (!team && !raceDone && !fx.some((f) => f.type === "dmgMult")) {
    // 開頭是種族（神族的HP上升300點）→ 只有這個種族的精靈才有（races）
    const rm = desc.match(new RegExp(`^(?:種族為)?((?:(?:${RACES})[、‧．・與]?)+)(?:種族)?(?:的|者)(?:攻擊力|HP)`));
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
  if (/使敵方技能的.*失效/.test(desc) && !fx.some((f) => f.type === "immune")) {
    const what = IMMUNE.filter(([re]) => re.test(desc)).map(([, k]) => k);
    fx.push({ type: "immune", what: what.length ? what : ["other"] });
    label.push("免疫：" + desc.replace(/^.*使敵方技能的/, "").replace(/失效.*$/, ""));
  }
  // 有沒模擬的條件（種族、技能型態、機率、回合後…）→ 部分套用
  const descP = skipP.reduce((t, re) => t.replace(re, ""), desc).replace(/「[^」]*」/g, "").replace(raceDone || selfRaces ? /種族/g : /$^/, "");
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
