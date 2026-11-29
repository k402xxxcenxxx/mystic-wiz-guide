// 維基技能說明（SS／AS 原文）→ 模擬器效果（fx）。
// 做法：一條條句型規則去比對原文，對到的片段從原文拿掉；最後剩下的文字就是「沒建模」的部分。
// 回傳 { fx, status: "full"|"partial"|"none", rest, note }，畫面與覆蓋率報告都用 status 與 rest。
// 條件（連鎖數、消耗連鎖、剩餘 HP、詛咒、隊長、題目顏色數）寫成 cond，由引擎在當下判斷。
// 注意：regex 一律寫在這個檔案裡，不要用 shell 指令改（反斜線會被吃掉）。

const A = "火水雷光闇無";
const AT = "(?:[火水雷光闇無]、?)+";
const attrList = (s) => (s || "").split(/[、，,]/).map((x) => x.trim()).filter((x) => x && A.includes(x));
const n = (x) => Number(String(x).replace(/[,，]/g, ""));
const T = (x) => (x === "全體" ? "all" : "single");
const R = (src) => new RegExp(src.replace(/AT/g, AT));
// 純屬性／融合系列：依屬性（精靈）數取上限值的比例 1:10% 2:15% 3:25% 4:35% 5:100%（維基「特殊技能」頁）
export const ATTR_SCALE = [[1, 0.1], [2, 0.15], [3, 0.25], [4, 0.35], [5, 1]];

// 條件片語（放在效果前面）
const COND = "(?:(\\d+)連鎖(?:以上)?時(?:可)?|消耗(\\d+)連鎖時|剩餘HP在(\\d+)%以下時|(?:剩餘)?HP(?:在)?(\\d+)%(?:以上)?時|(?:處於)?詛咒(?:或異常)?狀態時|若為隊長時|問題類型擁有(\\d)種顏色以上時|連續答對(\\d+)題可)";
function condOf(s) {
  let m;
  if ((m = s.match(/(\d+)連鎖(?:以上)?時/)) && !/消耗/.test(s)) return { chainAtLeast: n(m[1]) };
  if ((m = s.match(/消耗(\d+)連鎖時/))) return { consumeChain: n(m[1]) };
  if ((m = s.match(/剩餘HP在(\d+)%以下時/))) return { hpBelow: n(m[1]) };
  if ((m = s.match(/HP(?:在)?(\d+)%(?:以上)?時/))) return { hpAbove: n(m[1]) };
  if (/詛咒/.test(s)) return { cursed: true };
  if (/隊長/.test(s)) return { leader: true };
  if ((m = s.match(/問題類型擁有(\d)種顏色以上時/))) return { colorsAtLeast: n(m[1]) };
  if ((m = s.match(/連續答對(\d+)題可/))) return { chainAtLeast: n(m[1]) }; // 近似：連續答對≈連鎖
  return null;
}

// 不影響數值的句子（只記錄）
const NOOP = [
  /將(上面\d格|下面\d格|\d格|所有)?問題類型(重新洗牌|化為[^，。；]*?屬性)(\d+回合)?/g, /找出答案/g, /刪除\d個答案選項/g,
  /使敵方集中攻擊自己\d+回合/g, /保護連鎖數\d+回合/g, /使敵方的異常狀態攻擊失效\d+回合/g, /並?回復(全體隊友的?)?異常狀態/g,
  /延長EXCELLENT回答時間[^，。；]*/g, /[^，。；]*回答時間[^，。；]*停止[^，。；]*/g, /(?:並|且)?有(?:極低|\d+%)機率發動爆擊/g,
  /（上限設置數：\d+）/g, /（對部分敵方無效）/g, /（遭到無效化的潛在結晶不視為裝備中）/g, /（部分潛在結晶無法解放）/g,
  /（技能充填效果可(?:以)?重複）/g, /（沒有右方相鄰隊友時則無效）/g, /\[[^\]]*\?\]/g, /\[目前血量\]/g,
];
const FILLER = /^[，、。；：\s,.並再且及又和與（）()「」【】/可時]*$/;
const TRIM = /^[，、。；：,.並再且及又和與可]+|[，、。；：,.並再且及又和與]+$/g;

function makeCtx(text) { return { rest: text, fx: [], note: [] }; }
function take(ctx, re, fn) {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  ctx.rest = ctx.rest.replace(g, (...m) => { const r = fn(m); return r === false ? m[0] : " "; });
}
const last = (fx, type) => [...fx].reverse().find((f) => (Array.isArray(type) ? type.includes(f.type) : f.type === type));
const clean = (info) => (info || "").replace(/\s+/g, "").replace(/％/g, "%");

// ---------- SS ----------
export function parseSS(info, { type = "" } = {}) {
  const text = clean(info);
  if (!text) return { fx: [], status: "none", rest: "" };
  const c = makeCtx(text);
  const fx = c.fx;
  const ignoreReflect = /無視技(?:能反彈|反)/.test(text);
  c.rest = c.rest.replace(/無視技(?:能反彈|反)/g, " ");

  // --- 已實測的類型：輸出與 data/cards.json 手建一致 ---
  if (type === "天穹大魔術") take(c, /給予敵方全體([^（]+?)屬性傷害（各屬性效果值：所需答對數×(\d+)），使用此技能時，所需答對數增加1（所需答對數上限：(\d+)）/, (m) => { fx.push({ type: "multiAttrDamage", attrs: attrList(m[1]), pctPerK: n(m[2]) }); });
  if (type === "死中活擊斬") take(c, /給予敵方全體(.)屬性傷害（效果值：自己的MAXHP-自己的現在HP、下限值：1、上限值：(\d+)），敵人的合計HP未滿(\d+)萬時敵人HP必定剩1/, (m) => { fx.push({ type: "damage", attr: m[1], pct: { missingHp: n(m[2]) }, leaveOneUnder: n(m[3]) * 1e4 }); });
  if (type === "逆境強化") take(c, /^.*【1000萬以上】.*$/, () => { fx.push({ type: "adversity", turns: n((text.match(/(\d+)回合之內/) || [0, 20])[1]) }); });
  if (/融合突破極限/.test(type)) take(c, /^.*能力數值上限值(\d+)回合.*技能充填的效果（效果值：(\d+)）$/, (m) => { fx.push({ type: "limitBreak", turns: n(m[1]), selfChargeIfNot: n(m[2]) }); });
  if (/融合強化/.test(type)) take(c, /^依照隊伍中持有的屬性數，提升(.)屬性全體隊友的能力數值（上限值：5屬性時(\d+)、\d+）(?:，若本技能發動時未處於突破極限狀態，會再賦予自己技能充填的效果（效果值：(\d+)）)?$/, (m) => { fx.push({ type: "statUp", value: n(m[2]), cap: n(m[2]), filter: { attr: m[1] }, ...(m[3] ? { selfChargeIfNotLB: n(m[3]) } : {}) }); });
  if (type === "結晶彈") take(c, /^.*給予敵方全體(.)屬性傷害（效果值：(\d+)，解放1個以上時：\d+），敵人的合計HP在(\d+)萬以上時.*解放1個以上時：(\d+)）.*$/, (m) => { fx.push({ type: "crystalBomb", attr: m[1], base: n(m[2]), teamThreshold: n(m[3]) * 1e4, teamPct: n(m[4]) }); });
  take(c, /將上面(\d)格問題類型化為全屬性(\d+)回合(?:，若隊伍中持有5種屬性，則又再賦予技能充填的效果（效果值：(\d+)）)?/, (m) => { fx.push({ type: "reservePanels", turns: n(m[2]), ...(m[3] ? { selfCharge: n(m[3]), needAttrs: 5 } : {}) }); });
  take(c, /^依照隊伍中持有的屬性數和問題類型的顏色數量，賦予問題類型特殊效果\/\/【屬性數5種】減輕全屬性傷害和技能充填（2色以下：(\d+)、(\d+)）（3色：(\d+)、(\d+)）.*$/, (m) => { fx.push({ type: "panelSpecial", c3: { reduce: n(m[3]), charge: n(m[4]) }, c2: { reduce: n(m[1]), charge: n(m[2]) } }); });
  take(c, /依照裝備中的潛在結晶數給予敵方全體(.)屬性傷害（0個：(\d+)，1個：(\d+)，2個：(\d+)），再賦予(.)屬性弱化的效果(\d+)回合（0個：(\d+)，1個：(\d+)，2個：(\d+)）/, (m) => {
    fx.push({ type: "damage", attr: m[1], pct: { byCrystals: [n(m[2]), n(m[3]), n(m[4])] } });
    fx.push({ type: "attrWeaken", attr: m[5], value: { byCrystals: [n(m[7]), n(m[8]), n(m[9])] }, turns: n(m[6]) });
  });

  // --- 盤面特殊效果（要比一般的「增加連鎖數」先比對）---
  take(c, /賦予(?:問題類型)?(增加連鎖數|提升攻擊力|技能充填)的效果（效果值：(\d+)(?:，處於詛咒或異常狀態時：\d+)?）(?:，問題類型擁有2種顏色以上時又再提升（效果值：(\d+)）)?(?:，3種顏色以上時又再提升（效果值：(\d+)）)?/, (m) => {
    if (!/問題類型/.test(text)) return false;
    const key = { 增加連鎖數: "chain", 提升攻擊力: "atk", 技能充填: "charge" }[m[1]];
    const v1 = n(m[2]), v2 = m[3] ? v1 + n(m[3]) : v1, v3 = m[4] ? v2 + n(m[4]) : v2;
    fx.push({ type: "panelSpecial", c1: { [key]: v1 }, c2: { [key]: v2 }, c3: { [key]: v3 } });
  });
  take(c, /，?(?:陷入|處於)詛咒(?:狀態)?或異常狀態時又再提升（效果值：\d+）/, () => { c.note.push("詛咒／異常時再提升（未模擬）"); });

  // --- 代價 ---
  take(c, /每回合消耗(?:全體)?隊友MAXHP的(\d+)%/, (m) => { fx.push({ type: "hpDrain", pct: n(m[1]) }); });
  take(c, /使用(?:全體)?隊友MAXHP的(\d+)%與每回合(\d+)%/, (m) => { fx.push({ type: "teamDamagePct", pct: n(m[1]) }, { type: "hpDrain", pct: n(m[2]) }); });
  take(c, /(?:HP100%時)?(?:使用|消耗)(?:自己)?(?:的)?MAXHP的(\d+)%/, (m) => { fx.push({ type: "selfDamagePct", pct: n(m[1]) }); });
  take(c, /(?:HP100%時)?(?:使用|消耗)全體隊友MAXHP的(\d+)%/, (m) => { fx.push({ type: "teamDamagePct", pct: n(m[1]) }); });
  take(c, /使用(\d+)點HP/, (m) => { fx.push({ type: "selfDamageFlat", value: n(m[1]) }); });
  take(c, /蓄力(\d+)回合後/, (m) => { fx.push({ type: "chargeUp", turns: n(m[1]) }); });

  // --- 傷害（時限要比一般大魔術先比對）---
  take(c, /(\d+)回合後給予敵方單體(.)屬性傷害（效果值：(\d+)）/, (m) => { fx.push({ type: "timedDamage", after: n(m[1]), attr: m[2], pct: n(m[3]) }); });
  take(c, /再給予(.)屬性傷害(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "dot", attr: m[1], pct: n(m[3]), turns: n(m[2]) }); });
  take(c, R("給予敵方(全體|單體)(?:連續(\\d+)次)?(AT)?(?:屬性)?傷害（效果值：(\\d+)(?:，(詛咒狀態時|若為隊長時|處於詛咒或異常狀態時)：(\\d+))?）"), (m) => {
    const attrs = attrList(m[3]);
    const d = { type: "damage", target: T(m[1]), attrs: attrs.length ? attrs : ["self"], pct: n(m[4]), hits: m[2] ? n(m[2]) : 1, ignoreReflect };
    if (m[5]) d.alt = { cond: condOf(m[5]), pct: n(m[6]) };
    fx.push(d);
  });
  take(c, R("給予敵方(全體|單體)[^，。；\\[]*?(AT)屬性傷害\\s*\\[各?(\\d+)%\\??\\]"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: n(m[3]), ignoreReflect }); });
  take(c, /給予敵方(全體|單體)[^，。；[]*?傷害\s*\[(\d+)%\??\]/, (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: ["self"], pct: n(m[2]), ignoreReflect }); });
  take(c, R("發動(AT)屬性的(\\d+)連擊（效果值：(\\d+)）(，再依照連擊數增加連鎖數)?"), (m) => {
    fx.push({ type: "damage", target: "single", attrs: attrList(m[1]), pct: n(m[3]), hits: n(m[2]), ignoreReflect });
    if (m[4]) fx.push({ type: "chainAdd", value: n(m[2]) * attrList(m[1]).length });
  });
  take(c, R("並?(?:提升)?給予(AT)屬性(以外)?敵方的?特效傷害（效果值：(\\d+)）"), (m) => {
    const d = last(fx, "damage");
    if (!d) return false;
    d.special = { attrs: attrList(m[1]), except: !!m[2], eff: n(m[3]) }; d.plus100 = true;
  });
  take(c, R("並給予鄰近敵人(AT)屬性傷害（效果值：(\\d+)）"), (m) => { fx.push({ type: "damage", target: "neighbors", attrs: attrList(m[1]), pct: n(m[2]), ignoreReflect }); });
  take(c, /，?隊伍中精靈持有的屬性越多則再加重傷害（上限值：5屬性(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.extraByAttrs = n(m[1]); });
  take(c, /，?單(.)屬性的精靈越多則再加重傷害（上限值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.extraByPure = { attr: m[1], max: n(m[2]) }; });
  // 比例削減
  take(c, /減少敵方(單體|全體)的?HP（效果值：(\d+)(?:，(\d+)次以上：(\d+))?）/, (m) => { fx.push({ type: "ratioDamage", target: T(m[1]), pct: n(m[2]) }); });
  take(c, /減少敵方(單體|全體)(\d+)%的?HP/, (m) => { fx.push({ type: "ratioDamage", target: T(m[1]), pct: n(m[2]) }); });
  take(c, /並依照特殊技能的使用次數/, () => { c.note.push("依 SS 使用次數提升（取基本值）"); });
  // 毒
  take(c, /給予敵方(全體|單體)毒攻擊傷害(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "enemyPoison", target: T(m[1]), value: n(m[3]), turns: n(m[2]) }); });
  take(c, /給予敵方(全體|單體)毒攻擊傷害(\d+)回合\s*\[每回合\s*(\d+)\]/, (m) => { fx.push({ type: "enemyPoison", target: T(m[1]), value: n(m[3]), turns: n(m[2]) }); });
  // 弱化
  take(c, /再?使敵方(?:對(.)屬性的)?防禦力弱化(\d+)回合（效果值：(\d+)/, (m) => { fx.push({ type: "attrWeaken", attr: m[1] || "all", value: n(m[3]), turns: n(m[2]) }); });
  take(c, /再?賦予(?:敵方)?(?:全體)?(.)屬性弱化的效果(\d+)回合（(?:效果值：)?(\d+)）/, (m) => { fx.push({ type: "attrWeaken", attr: m[1], value: n(m[3]), turns: n(m[2]) }); });
  take(c, /(?:賦予)?(?:增加連鎖數的效果（效果值：(\d+)）|連鎖數加(\d+)的效果)/, (m) => { fx.push({ type: "chainAdd", value: n(m[1] || m[2]) }); });
  take(c, /再依照給予敵方(?:致命傷害|最後一擊)的次數增加(\d+)?連鎖數(\d+)?/, (m) => { fx.push({ type: "chainPerKill", value: n(m[1] || m[2] || 1) }); });

  // --- 我方 ---
  take(c, /回復全體隊友全部HP/, () => { fx.push({ type: "heal", pct: 100 }); });
  take(c, R("回復(?:(AT)屬性)?(?:全體)?隊友的?[^，。；（\\[]{0,4}HP（效果值：(\\d+)）"), (m) => { fx.push({ type: "heal", pct: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /並?回復HP（效果值：(\d+)）/, (m) => { fx.push({ type: "heal", pct: n(m[1]) }); });
  take(c, R("回復(?:(AT)屬性)?(?:全體)?隊友[^，。；\\[]{0,6}HP\\s*\\[(\\d+)%\\]"), (m) => { fx.push({ type: "heal", pct: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /逐漸回復全體隊友的HP(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "regen", pct: n(m[2]), turns: n(m[1]) }); });
  take(c, /逐漸回復全體隊友的HP(\d+)回合\s*\[每回合\s*(\d+)%\]/, (m) => { fx.push({ type: "regen", pct: n(m[2]), turns: n(m[1]) }); });
  take(c, /使全體隊友縮短發動特殊技能回合數（效果值：(\d+)(?:，[^）]*)?）/, (m) => { fx.push({ type: "chargeTeam", value: n(m[1]) }); });
  take(c, /使全體隊友縮短發動特殊技能回合數(\d+)回合/, (m) => { fx.push({ type: "chargeTeam", value: n(m[1]) }); });
  take(c, /賦予(?:全體隊友)?(?:（包含自己）)?技能充填(?:的)?效果（效果值：(\d+)）/, (m) => { fx.push({ type: "chargeTeam", value: n(m[1]) }); });
  take(c, /賦予自己技能充填的效果（效果值：(\d+)）/, (m) => { fx.push({ type: "chargeSelf", value: n(m[1]) }); });
  take(c, /賦予兩側隊友技能充填的效果（效果值：(\d+)）/, (m) => { fx.push({ type: "chargeNeighbors", value: n(m[1]) }); });
  take(c, R("提升(?:(AT)屬性)?(?:全體)?隊友的攻擊力(\\d+)回合（效果值：(\\d+)(?:，[^）]*)?）"), (m) => { fx.push({ type: "atkBuff", value: n(m[3]), turns: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /賦予全體隊友提升(?:攻擊力|傷害)的效果(\d+)回合（效果值：(\d+)(?:，[^）]*)?）/, (m) => { fx.push({ type: "atkBuff", value: n(m[2]), turns: n(m[1]) }); });
  take(c, /提升隊友的攻擊力(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", value: n(m[2]), turns: n(m[1]) }); });
  take(c, /提升自己的攻擊力(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", self: true, value: n(m[2]), turns: n(m[1]) }); });
  take(c, /複屬性為(.)屬性(以外)?時又再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "atkBuff"); if (!b) return false; b.subBonus = { attr: m[1], except: !!m[2], value: n(m[3]) }; });
  take(c, /提升全體隊友(\d+)(攻擊力和HP|HP|攻擊力)（上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", value: n(m[1]), cap: n(m[3]), only: m[2] === "HP" ? "hp" : m[2] === "攻擊力" ? "atk" : undefined }); });
  take(c, /(?:賦予全體隊友)?減輕全屬性傷害的效果(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "teamReduce", value: n(m[2]), turns: n(m[1]) }); });
  take(c, R("減輕(\\d+)%(全|AT)屬性傷害(?:(\\d+)回合|\\s*\\[持續(\\d+)回合\\])?"), (m) => { fx.push({ type: "teamReduce", value: n(m[1]), turns: n(m[3] || m[4] || 1), ...(m[2] !== "全" ? { attrs: attrList(m[2]) } : {}) }); });
  take(c, /使(\d+)以下的全屬性傷害失效(\d+)回合/, (m) => { fx.push({ type: "allyBlock", value: n(m[1]), turns: n(m[2]) }); });
  take(c, /賦予全體隊友全屬性傷害失效(\d+)回合（效果值：(\d+)(?:，[^）]*)?）/, (m) => { fx.push({ type: "allyBlock", value: n(m[2]), turns: n(m[1]) }); });
  take(c, /(\d+)回合內即使遭受致命傷害，也可以(\d+)%HP狀態復活(?:一位隊友)?（僅限一次(?:，可指定對象)?）/, (m) => { fx.push({ type: "guts", pct: n(m[2]), turns: n(m[1]) }); });
  take(c, R("使(?:(AT)屬性)?(?:全體)?隊友(?:以(\\d+)%HP狀態)?復活(?:（效果值：(\\d+)）|\\s*\\[(\\d+)%\\])?"), (m) => { fx.push({ type: "revive", pct: n(m[2] || m[3] || m[4] || 1), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });

  // --- 敵方狀態 ---
  take(c, /(?:使(?:敵方(?:全體|單體)的)?)?攻擊延遲(\d+)回合/, (m) => { fx.push({ type: "delay", turns: n(m[1]) }); });
  take(c, /延遲敵方(?:全體|單體)的攻擊回合（效果值：(\d+)）/, (m) => { fx.push({ type: "delay", turns: n(m[1]) }); });
  take(c, /解除敵方全體的([^，。；]+?)(?=，|。|；|$)/, (m) => { fx.push({ type: "dispel", what: m[1] }); });
  take(c, /使用技能後(全體隊友)?陷入封印狀態(\d+)回合/, (m) => { fx.push({ type: "selfSeal", turns: n(m[2]), team: !!m[1] }); });

  // 有條件的加成（最後才比對，才接得到前面的傷害／強化／回復）
  take(c, R(COND + "[^（，。；]*?(?:再|又再)?(?:加重(?:傷害)?|提升(?:傷害)?|回復更多)（效果值：(\\d+)）"), (m) => {
    const d = last(fx, ["damage", "multiAttrDamage", "atkBuff", "heal"]);
    if (!d) return false;
    (d.extra ||= []).push({ cond: condOf(m[0]), value: n(m[m.length - 3]) });
  });

  for (const re of NOOP) c.rest = c.rest.replace(re, " ");
  return finish(c);
}

// ---------- AS ----------
export function parseAS(info) {
  const text = clean(info);
  if (!text) return { fx: [], status: "none", rest: "" };
  const c = makeCtx(text);
  const fx = c.fx;
  // 開頭的條件：N連鎖可／連續答對N題可／剩餘HP在X%以上時，可
  let lead = null;
  take(c, /^(?:(\d+)連鎖時?可|連續答對(\d+)題可|剩餘HP在(\d+)%以上時，?可|剩餘HP在(\d+)%以下時，?可)/, (m) => {
    lead = m[1] || m[2] ? { chainAtLeast: n(m[1] || m[2]) } : m[3] ? { hpAbove: n(m[3]) } : { hpBelow: n(m[4]) };
  });
  const push = (f) => { if (lead && !f.cond) f.cond = lead; fx.push(f); };

  take(c, /依照連鎖數提升給予(?:(.)屬性(以外)?)?敵方(單體|全體)的(?:特效)?傷害（效果值：(\d+)((?:，\d+ch以上：\d+)*)[)）]/, (m) => {
    const tiers = [[0, n(m[4])], ...[...m[5].matchAll(/(\d+)ch以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    push({ type: "asDamage", target: T(m[3]), eff: { byChain: tiers }, ...(m[1] ? { onlyAttr: { attrs: [m[1]], except: !!m[2] } } : {}) });
  });
  take(c, /依照問題類型的顏色數量提升給予敵方(單體|全體)的傷害（效果值：(\d+)，2色：(\d+)，3色：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: { byColors: [[1, n(m[2])], [2, n(m[3])], [3, n(m[4])]] } }); });
  take(c, /提升給予敵方(單體|全體)的傷害（效果值：(\d+)）((?:，\d+連鎖時(?:傷害提升|再提升|又再提升)（效果值：\d+）)+)/, (m) => {
    let acc = n(m[2]); const tiers = [[0, acc]];
    for (const x of m[3].matchAll(/(\d+)連鎖時[^（]*（效果值：(\d+)）/g)) { acc += n(x[2]); tiers.push([n(x[1]), acc]); }
    push({ type: "asDamage", target: T(m[1]), eff: { byChain: tiers } });
  });
  take(c, /依照隊伍中持有的屬性數，對敵方單體進行連續攻擊（連擊數：(\d+)，傷害：(\d+)）（3種以上連擊數：(\d+)，傷害：(\d+)）（5種時連擊數：(\d+)，傷害：(\d+)）/, (m) => {
    push({ type: "asDamage", eff: { byAttrs: [[1, n(m[2])], [3, n(m[4])], [5, n(m[6])]] }, hits: { byAttrs: [[1, n(m[1])], [3, n(m[3])], [5, n(m[5])]] } });
  });
  take(c, /對敵方(單體|全體)進行連續攻擊（連擊數：(\d+)，傷害：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[3]), hits: n(m[2]) }); });
  // 依 SS 使用次數分段：依照特殊技能的使用次數連續攻擊敵方單體5次（效果值：100，10次以上：800，20次以上：1500）
  take(c, /依照特殊技能的使用次數連續攻擊敵方(單體|全體)(\d+)次（效果值：(\d+)((?:，\d+次以上：\d+)*)）/, (m) => {
    const tiers = [[0, n(m[3])], ...[...m[4].matchAll(/(\d+)次以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    push({ type: "asDamage", target: T(m[1]), eff: { bySsUsed: tiers }, hits: n(m[2]) });
  });
  take(c, /，?特殊技能使用(\d+)次以上時/, (m) => { lead = lead || null; c.note.push(`SS 使用 ${m[1]} 次以上的追加效果（條件未模擬）`); return false; });
  take(c, /連續攻擊敵方(單體|全體)(\d+)次（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[3]), hits: n(m[2]) }); });
  take(c, /連續攻擊敵方(單體|全體)(\d+)次\s*\[共?(\d+)%\??\]/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[3]) - 100, hits: n(m[2]) }); });
  take(c, /給予敵方(單體|全體)(?:屬性)?傷害（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[2]) }); });
  take(c, R("(?:對|給予)(AT)屬性(以外)?敵方(單體|全體)(?:發動)?特(?:攻|效)(\\d+)連擊（效果值：(\\d+)）"), (m) => { push({ type: "asDamage", target: T(m[3]), eff: n(m[5]), hits: n(m[4]), onlyAttr: { attrs: attrList(m[1]), except: !!m[2] } }); });
  take(c, /對敵方全體發動分散攻擊（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: "spread", eff: n(m[1]) }); });
  take(c, R("給予(AT)屬性(以外)?敵方(單體|全體)的?特效傷害（效果值：(\\d+)）"), (m) => { push({ type: "asDamage", target: T(m[3]), eff: n(m[4]), onlyAttr: { attrs: attrList(m[1]), except: !!m[2] } }); });
  take(c, R("給予(AT)屬性敵方(單體|全體)[^，。；\\[]*?\\[(\\d+)%\\??\\]"), (m) => { push({ type: "asDamage", target: T(m[2]), eff: n(m[3]) - 100, onlyAttr: { attrs: attrList(m[1]) } }); });
  take(c, R("(?:並)?(?:提升)?給予(AT)屬性敵人?的?特效傷害（效果值：(\\d+)）"), (m) => {
    const d = last(fx, "asDamage");
    if (d) d.special = { attrs: attrList(m[1]), eff: n(m[2]) }; else push({ type: "asDamage", eff: 0, special: { attrs: attrList(m[1]), eff: n(m[2]) } });
  });
  take(c, /(?:提升給予)?種族為([^的，。；]+?)的(?:敵人|敵方單體)(?:特效)?傷害（效果值：(\d+)）/, (m) => {
    const d = last(fx, "asDamage"); const sp = { races: m[1].split(/[、，]/), eff: n(m[2]) };
    if (d) d.raceSpecial = sp; else push({ type: "asDamage", eff: 0, raceSpecial: sp });
  });
  take(c, /敵方若為([^種，。；]+?)種族時進一步提升特效傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.raceSpecial = { races: [m[1]], eff: n(m[2]) }; });
  take(c, /(?:可)?(?:大幅|中幅|小幅|極大幅|巨幅)?提升給予敵方(單體|全體)?的傷害（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1] || "單體"), eff: n(m[2]) }); });
  take(c, /(?:可)?給予敵方(單體|全體)[^，。；[]*?\[(\d+)%\??\]/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[2]) - 100 }); });
  take(c, /(?:可)?[^，。；[]{0,4}提升給予敵方(單體|全體)?的傷害\s*\[(\d+)%\??\]/, (m) => { push({ type: "asDamage", target: T(m[1] || "單體"), eff: n(m[2]) - 100 }); });
  take(c, /剩餘HP在(\d+)%以下時提升給予敵方的傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; (d.extra ||= []).push({ cond: { hpBelow: n(m[1]) }, eff: n(m[2]) }); });
  take(c, /問題類型擁有2種顏色，?則?再提升傷害（效果值：(\d+)）[，；]?擁有3種顏色時又再提升（效果值：(\d+)）/, (m) => {
    const d = last(fx, "asDamage"); if (!d) return false;
    (d.extra ||= []).push({ cond: { colorsAtLeast: 2 }, eff: n(m[1]) }, { cond: { colorsAtLeast: 3 }, eff: n(m[2]) });
  });
  // 回復
  take(c, /依照隊伍中持有的屬性數，回復(.)屬性全體隊友的HP（效果值：(\d+)，3種以上：(\d+)，5種：(\d+)）/, (m) => { push({ type: "asHeal", pct: { byAttrs: [[1, n(m[2])], [3, n(m[3])], [5, n(m[4])]] }, filter: { attr: m[1] } }); });
  take(c, /依照問題類型的顏色數量回復全體隊友的HP（效果值：(\d+)，2種顏色：(\d+)，3種顏色：(\d+)）/, (m) => { push({ type: "asHeal", pct: { byColors: [[1, n(m[1])], [2, n(m[2])], [3, n(m[3])]] } }); });
  take(c, /依照連鎖數回復(?:(.)屬性)?全體隊友的HP（效果值：(\d+)((?:，\d+ch以上：\d+)*)）/, (m) => {
    const tiers = [[0, n(m[2])], ...[...m[3].matchAll(/(\d+)ch以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    push({ type: "asHeal", pct: { byChain: tiers }, ...(m[1] ? { filter: { attr: m[1] } } : {}) });
  });
  take(c, R("回復(?:(AT)屬性)?(?:全體)?(?:隊友|自己)的?[^，。；（\\[]{0,4}HP（效果值：(\\d+)）"), (m) => { push({ type: "asHeal", pct: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, R("回復(?:(AT)屬性)?(?:全體)?隊友[^，。；\\[]{0,6}HP\\s*\\[(\\d+)%\\??\\]"), (m) => { push({ type: "asHeal", pct: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  // 強化攻擊（含隊友）、防禦
  take(c, R("提升(?:(AT)屬性)?(?:全體)?隊友的攻擊力（效果值：(\\d+)）"), (m) => { push({ type: "asTeamBuff", value: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, R("(?:大幅|中幅|小幅|巨幅|極大幅)?提升(?:(AT|全)屬性)?隊友的攻擊力\\s*\\[\\+(\\d+)%\\]"), (m) => { push({ type: "asTeamBuff", value: n(m[2]), ...(m[1] && m[1] !== "全" ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /複屬性為(.)屬性(以外)?時又再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; b.subBonus = { attr: m[1], except: !!m[2], value: n(m[3]) }; });
  take(c, /依照隊伍中持有的屬性數，減輕全體隊友的全屬性傷害（效果值：(\d+)）（上限：(\d+)階段）/, (m) => { push({ type: "asPartyReduce", value: n(m[1]), stages: n(m[2]), cap: n(m[1]) * n(m[2]) }); });
  take(c, /減輕全體隊友的?全屬性傷害（效果值：(\d+)）/, (m) => { push({ type: "asPartyReduce", value: n(m[1]), stages: 1, cap: n(m[1]) }); });
  take(c, /(?:(\d+)連鎖時)?減輕(?:全體隊友)?(\d+)%全屬性傷害/, (m) => { push({ type: "asPartyReduce", value: n(m[2]), stages: 1, cap: n(m[2]), ...(m[1] ? { cond: { chainAtLeast: n(m[1]) } } : {}) }); });
  take(c, /賦予自身技能充填的效果（效果值：(\d+)）/, (m) => { push({ type: "asSelfCharge", value: n(m[1]) }); });
  // 有條件的加成（最後）
  take(c, R(COND + "[^（，。；]*?(?:再|又再)?(?:加重傷害|提升傷害|提升|回復更多)（效果值：(\\d+)）"), (m) => {
    const d = last(fx, ["asDamage", "asHeal", "asTeamBuff"]); if (!d) return false;
    (d.extra ||= []).push({ cond: condOf(m[0]), eff: n(m[m.length - 3]) });
  });
  for (const re of NOOP) c.rest = c.rest.replace(re, " ");
  return finish(c);
}

function finish(c) {
  const rest = c.rest.split(/\s+/).map((s) => s.replace(TRIM, "")).filter((s) => s && !FILLER.test(s));
  const status = !c.fx.length && rest.length ? "none" : rest.length ? "partial" : "full";
  return { fx: c.fx, status, rest: rest.join(" ｜ "), note: c.note };
}
