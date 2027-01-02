// 維基技能說明（SS／AS 原文）→ 模擬器效果（fx）。
// 做法：一條條句型規則去比對原文，對到的片段從原文拿掉；最後剩下的文字就是「沒建模」的部分。
// 回傳 { fx, status: "full"|"partial"|"none", rest, note }，畫面與覆蓋率報告都用 status 與 rest。
// 條件（連鎖數、消耗連鎖、剩餘 HP、詛咒、隊長、題目顏色數）寫成 cond，由引擎在當下判斷。
// 注意：regex 一律寫在這個檔案裡，不要用 shell 指令改（反斜線會被吃掉）。

import { parseSS as moreSS, parseAS as moreAS } from "./skillfx-more.js";
import { mergeParse } from "./fx-compat.js";
const A = "火水雷光闇無";
const AT = "(?:[火水雷光闇無][、‧・]?)+";
const attrList = (s) => (s || "").split(/[、，,‧・]/).map((x) => x.trim()).filter((x) => x && A.includes(x));
const n = (x) => Number(String(x).replace(/[,，]/g, ""));
const T = (x) => (x === "全體" ? "all" : "single");
const R = (src) => new RegExp(src.replace(/AT/g, AT));
// 純屬性／融合系列：依屬性（精靈）數取上限值的比例 1:10% 2:15% 3:25% 4:35% 5:100%（維基「特殊技能」頁）
export const ATTR_SCALE = [[1, 0.1], [2, 0.15], [3, 0.25], [4, 0.35], [5, 1]];

// 統一系列與 AS 倍率強化：依同屬性精靈數取上限的比例 1:10% 2:15% 3:20% 4:25% 5:100%（維基「特殊技能」頁）
export const UNIFY_SCALE = [[1, 0.1], [2, 0.15], [3, 0.2], [4, 0.25], [5, 1]];

// 「對象」：＜主屬性：水、複屬性：闇＞／「主屬性：火、複屬性：雷」或「主屬性：雷、複屬性：火」／「純屬性：光」／單水屬性
export function parseWho(s) {
  // 「・」＝或：主屬性：光・闇／複屬性：光・闇 展開成多組
  const combos = [...s.matchAll(/[＜「<]主屬性：([^、＞」>]+)、複屬性：([^＞」>]+)[＞」>]/g)].flatMap((m) => m[1].split(/[・‧]/).flatMap((a) => m[2].split(/[・‧]/).map((b) => ({ main: a, sub: b === "不限" ? "any" : b }))));
  if (combos.length) return combos.length === 1 ? combos[0] : { or: combos };
  let m;
  if ((m = s.match(/[「＜]純屬性：(.)[」＞]/)) || (m = s.match(/單(.)屬性/))) return { pure: m[1] };
  if ((m = s.match(/擁有複屬性的(.)屬性精靈/))) return { main: m[1], sub: "any" };
  return null;
}

// 條件片語（放在效果前面）
const COND = "(?:(\\d+)連鎖(?:以上)?(?:時(?:可)?|可)|消耗(\\d+)連鎖時|(?:剩餘)?HP(?:在)?(\\d+)%以下時|(?:剩餘)?HP(?:在)?(\\d+)%(?:以上)?時|(?:自身)?處於(?:中毒|屬性弱化)狀態時|(?:自身)?(?:處於)?詛咒(?:[或、]異常)?狀態時|若為隊長時|問題類型擁有(\\d)種顏色以上時|連續答對(\\d+)題可)";
function condOf(s) {
  let m;
  if ((m = s.match(/(\d+)連鎖(?:以上)?[時可]/)) && !/消耗/.test(s)) return { chainAtLeast: n(m[1]) };
  if ((m = s.match(/消耗(\d+)連鎖時/))) return { consumeChain: n(m[1]) };
  if ((m = s.match(/(?:剩餘)?HP(?:在)?(\d+)%以下時/))) return { hpBelow: n(m[1]) };
  if ((m = s.match(/HP(?:在)?(\d+)%(?:以上)?時/))) return { hpAbove: n(m[1]) };
  if (/中毒/.test(s)) return { poisoned: true };
  if (/屬性弱化/.test(s)) return { weakened: true };
  if (/詛咒/.test(s)) return { cursed: true };
  if (/異常狀態/.test(s)) return { abnormal: true };
  if (/隊長/.test(s)) return { leader: true };
  if ((m = s.match(/問題類型擁有(\d)種顏色以上時/))) return { colorsAtLeast: n(m[1]) };
  if ((m = s.match(/連續答對(\d+)題可/))) return { chainAtLeast: n(m[1]) }; // 近似：連續答對≈連鎖
  return null;
}

// 不影響數值的句子（只記錄）
const NOOP = [
  /依照(?:消耗的)?連鎖消耗?數刪除答案選項（選項數量：\d+個，消耗\d+ch時：可找出答案）/g, /，?消耗\d+連鎖可再刪除\d+個/g, /，?(?:剩餘)?HP(?:在\d+%以[下上]|\d+%以上|全滿時)可(?=找出答案)/g, // 刪去回答：不模擬答案選項
  /消耗\d+連鎖可(?=找出答案)/g, // shortcut: 找出答案本身不模擬，所以也不扣連鎖；要模擬再改
  /將(上面\d格|下面\d格|\d格|所有)?問題類型重新洗牌(\d+回合)?/g, /找出答案/g, /刪除\d個答案選項/g,
  /使敵方集中攻擊自己\d+回合/g, /（※(?:不適用依隊友技能發動的連鎖效果|隊友技能造成的連鎖效果則不列為對象)）/g, /使敵方的異常狀態攻擊失效\d+回合/g, /並?回復(全體隊友的?)?異常狀態/g,
  /延長EXCELLENT回答時間[^，。；]*/g, /[^，。；]*回答時間[^，。；]*停止[^，。；]*/g, /(?:並|且)?有(?:極低|低|中等|高|\d+%)機率發動爆擊/g, /（效果在使用特殊技能前不會重複）/g, /（提升基礎能力數值的效果不受(?:敵方技能)?「?詛咒」?影響，亦不重複）/g, // 不重複＝同一技能再發動才重新計（引擎每次發動本來就覆蓋）；基礎能力值不受詛咒影響＝引擎 statUp 本來就不被詛咒扣
  /（上限設置數：\d+）/g, /（對部分敵方無效）/g, /（遭到無效化的潛在結晶不視為裝備中）/g, /（部分潛在結晶無法解放）/g,
  /（技能充填效果可(?:以)?重複）/g, /\s*\[必為單色\]/g, /（上限：\d+階段）/g, /（(?:技能)?發動中無法行動）/g, /（沒有右方相鄰隊友時則無效）/g, /\[[^\]]*\?\]/g, /\[目前血量\]/g,
];
const FILLER = /^[，、。；：\s,.並再且及又和與（）()「」【】/可時同]*$/;
const TRIM = /^[，、。；：,.並再且及又和與可]+|[，、。；：,.並再且及又和與]+$/g;

function makeCtx(text) { return { rest: text, fx: [], note: [], condEnd: new Map(), cur: null }; }
// 對到的片段換成「等長」空白，原文位置不變 → 可以查出效果前面緊接的條件（ctx.condEnd：條件結束位置 → cond）
function take(ctx, re, fn) {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  ctx.rest = ctx.rest.replace(g, (...m) => {
    const off = m[m.length - 2];
    // 從效果開頭往回走（只跨過空白與逗號），途中遇到條件的結束位置就用那個條件
    let i = off, found = null;
    for (;;) {
      if (ctx.condEnd.has(i)) { found = ctx.condEnd.get(i); break; }
      if (i <= 0 || !/[\s，、；]/.test(ctx.rest[i - 1])) break;
      i--;
    }
    ctx.cur = found;
    const r = fn(m);
    ctx.cur = null;
    return r === false ? m[0] : " ".repeat(m[0].length);
  });
}
// 句中的條件（「7連鎖時」「3連鎖時可」「剩餘HP在50%以上時」）先標出位置並從原文拿掉
function markConds(ctx, asVerbs = false) {
  let re = /(\d+)連鎖時(?:又)?(?:可)?，?(?=[^（。；]*?(?:提升|攻擊|回復|給予|發動|對敵|進行|減輕|吸收|連續))|若?剩餘HP在(\d+)%以上時，?(?:可)?(?=[^（，。；]*?(?:提升|攻擊|回復|給予|發動|對敵|進行))|問題類型擁有(\d)種(?:以上的)?顏色(?:以上)?時(?!則連續)，?(?:可)?(?=[^（，。；]*?(?:提升|回復|給予|加重))/g;
  // AS 的分段句另有「再加重連擊傷害」「恢復更多」「又再進一步」
  if (asVerbs) re = new RegExp(re.source.replace("(?:提升|攻擊|", "(?:提升|恢復|加重(?:連擊|特效)|進一步|攻擊|").replace("(\\d+)連鎖時", "(?<!消耗)(\\d+)連鎖時"), "g");
  ctx.rest = ctx.rest.replace(re, (...m) => {
    const off = m[m.length - 2], s = m[0];
    ctx.condEnd.set(off + s.length, m[1] ? { chainAtLeast: n(m[1]) } : m[2] ? { hpAbove: n(m[2]) } : { colorsAtLeast: n(m[3]) });
    return " ".repeat(s.length);
  });
  // AS 才有：「剩餘HP在50%以下時（則）提升／又再加重…」（SS 的 以下 句型另有專用規則，不動）
  // 「，50%以下時又再提升」（接在前一個 HP 分段後面、省略「剩餘HP在」）與「HP在75%以下時提升…」也算
  if (asVerbs) ctx.rest = ctx.rest.replace(/(?:若?(?:剩餘)?HP在?|(?<=，))(\d+)%以下(?:時|(?=又再))(?:則)?，?(?:可)?(?![又再可]*連續)(?=[^（，。；]*?(?:提升|回復|給予|加重|恢復))/g, (...m) => {
    ctx.condEnd.set(m[m.length - 2] + m[0].length, { hpBelow: n(m[1]) });
    return " ".repeat(m[0].length);
  });
  // 「連續答對5題且剩餘HP在90%以上時，可…」（連續答對≈連鎖，同 condOf）、「10連鎖以上時，提升…」
  if (asVerbs) {
    ctx.rest = ctx.rest.replace(/連續答對(\d+)題且(?:剩餘)?HP在?(\d+)%以上時，?(?:可)?(?=[^（，。；]*?(?:提升|回復|給予|加重|恢復))/g, (...m) => {
      ctx.condEnd.set(m[m.length - 2] + m[0].length, { chainAtLeast: n(m[1]), hpAbove: n(m[2]) });
      return " ".repeat(m[0].length);
    });
    ctx.rest = ctx.rest.replace(/(?<!消耗)(\d+)連鎖以上時，?(?:可)?(?=[^（，。；]*?(?:提升|回復|給予|加重|恢復))/g, (...m) => {
      ctx.condEnd.set(m[m.length - 2] + m[0].length, { chainAtLeast: n(m[1]) });
      return " ".repeat(m[0].length);
    });
  }
  // 「隊伍中只有自己是火屬性時，（可）提升／回復…」
  if (asVerbs) ctx.rest = ctx.rest.replace(/隊伍中只有自己是([火水雷光闇])屬性時，?(?:可)?(?=[^（，。；]*?(?:提升|回復|給予|加重|恢復))/g, (...m) => {
    ctx.condEnd.set(m[m.length - 2] + m[0].length, { onlySelfAttr: m[1] });
    return " ".repeat(m[0].length);
  });
  // 「HP80%以上時可提升傷害」「剩餘HP在75%上時」（維基少了「剩餘」「以」）
  if (asVerbs) ctx.rest = ctx.rest.replace(/若?(?:剩餘)?HP在?(\d+)%以?上時，?(?:可)?(?=[^（，。；]*?(?:提升|回復|給予|加重|恢復))/g, (...m) => {
    ctx.condEnd.set(m[m.length - 2] + m[0].length, { hpAbove: n(m[1]) });
    return " ".repeat(m[0].length);
  });
}
const last = (fx, type) => [...fx].reverse().find((f) => (Array.isArray(type) ? type.includes(f.type) : f.type === type));
const clean = (info) => (info || "").replace(/\s+/g, "").replace(/％/g, "%").replace(/提昇/g, "提升");

// ---------- SS ----------
// 這裡讀不完整的句子才交給補充解析器（skillfx-more.js），結果翻成本檔的效果（fx-compat.js）；翻不過來就維持部分建模
export function parseSS(info, opts = {}) {
  const r = parseSS0(info, opts);
  return (r.status !== "full" && mergeParse("ss", clean(info), r, moreSS(info, opts))) || r;
}
function parseSS0(info, { type = "" } = {}) {
  const text = clean(info);
  if (!text) return { fx: [], status: "none", rest: "" };
  const c = makeCtx(text);
  const fx = c.fx;
  const ignoreReflect = /(?<!消耗\d+連鎖時?)無視技(?:能反[彈擊射]|反)/.test(text); // 「消耗N連鎖時無視技能反彈」是有條件的，另由 ignoreReflectAt 處理（「技能反擊」是維基的筆誤）
  c.rest = c.rest.replace(/(?<=給予敵方[全單]體)無視技(?:能反[彈擊射]|反)/g, ""); // 「給予敵方全體無視技能反彈火屬性傷害」：直接拿掉才不會在中間留空白
  c.rest = c.rest.replace(/(?<!消耗\d+連鎖時?)無視技(?:能反[彈擊射]|反)/g, " ");
  // 梅納德 SS2：大魔術＋防禦弱化，敵方合計 HP 達標換成較強的數值（shortcut: 原文「再提升」當成換成後面的數值，不是相加；相加要實測）
  take(c, /給予敵方全體(.)屬性傷害（效果值：(\d+)），再使敵方的防禦力弱化(\d+)回合（效果值：(\d+)），敵人的合計HP為(\d+)萬以上時再提升傷害和弱化效果值（效果值：(\d+)、(\d+)）/, (m) => {
    const at = (lo, hi) => ({ byEnemyHp: [[0, n(lo)], [n(m[5]) * 1e4, n(hi)]] });
    fx.push({ type: "damage", target: "all", attrs: [m[1]], pct: at(m[2], m[6]), hits: 1, ignoreReflect }, { type: "attrWeaken", attr: "all", value: at(m[4], m[7]), turns: n(m[3]) });
  });
  // 財神 SS2：答題攻擊次數達標再多解除幾項、傷害相加
  take(c, /解除敵方全體的([^，。]+?)，並給予(.)屬性傷害（效果值：(\d+)），賦予自己技能充填效果（效果值：(\d+)）；答題攻擊給予敵人傷害的次數達到(\d+)次時，又再解除多重反擊、鐵壁防禦，並加重傷害（效果值：(\d+)），答題攻擊給予敵人傷害的次數達到(\d+)次以上時，再額外解除SS抗性\/AS弱化並再加重傷害（效果值：(\d+)）/, (m) => {
    const at = (x) => ({ counterAtLeast: { k: "asHits", n: n(x) } });
    fx.push({ type: "dispel", what: m[1], extra: [{ cond: at(m[5]), what: "物理反擊、鐵壁" }, { cond: at(m[7]), what: "SS抗性/AS弱化" }] },
      { type: "damage", target: "all", attrs: [m[2]], pct: { byAsHits: [[0, n(m[3])], [n(m[5]), n(m[3]) + n(m[6])], [n(m[7]), n(m[3]) + n(m[6]) + n(m[8])]] }, hits: 1, ignoreReflect });
    c.note.push(`自己技能充填 +${m[4]}（未模擬）`);
  });

  // 發動的AS數量（個）／傳奇型態發動次數（次）的分段追加效果：N 以上再賦予…；高一階時換成更強的（cond counterAtLeast／counterBelow，不重置的累計）
  const TK = (u) => (u === "個" ? "asCount" : "lCount"), tierCond = (u, lo, hi) => ({ counterAtLeast: { k: TK(u), n: n(lo) }, ...(hi ? { counterBelow: { k: TK(u), n: n(hi) } } : {}) });
  take(c, /[，、]?(\d+)([個次])以上再賦予全體隊友提升能力數值的效果（攻擊力(?:＆HP)?：(\d+)[、，](?:HP：(\d+)[、，])?上限值：(\d+)）(?:，(\d+)[個次]以上再提升效果值（攻擊力：(\d+)、HP：(\d+)、上限值：(\d+)）)?/, (m) => {
    fx.push({ type: "statUp", atk: n(m[3]), hp: n(m[4] ?? m[3]), cap: n(m[5]), cond: tierCond(m[2], m[1], m[6]) });
    if (m[6]) fx.push({ type: "statUp", atk: n(m[7]), hp: n(m[8]), cap: n(m[9]), cond: tierCond(m[2], m[6]) });
  });
  take(c, /[，、]?並?賦予(全屬性|.(?:・.)*屬性)弱化的效果（效果值：(\d+)[、，]持續回合數：(\d+)）(?:，(\d+)[個次]以上(?:弱化)?效果再提升（效果值：(\d+)[、，]持續回合數：(\d+)）)?/, (m) => {
    const u = /個以上/.test(m[0]) ? "個" : "次", at = m[1] === "全屬性" ? ["all"] : m[1].replace("屬性", "").split("・");
    for (const a of at) { fx.push({ type: "attrWeaken", attr: a, value: n(m[2]), turns: n(m[3]), ...(m[4] ? { cond: { counterBelow: { k: TK(u), n: n(m[4]) } } } : {}) }); if (m[4]) fx.push({ type: "attrWeaken", attr: a, value: n(m[5]), turns: n(m[6]), cond: tierCond(u, m[4]) }); }
  });
  take(c, /[，、]?並?賦予敵方全體中毒的效果（效果值：(\d+)[、，]持續回合數：(\d+)）(?:，(\d+)[個次]以上效果再提升（效果值：(\d+)[、，]持續回合數：(\d+)）)?/, (m) => {
    const u = /個以上/.test(m[0]) ? "個" : "次";
    fx.push({ type: "enemyPoison", target: "all", value: n(m[1]), turns: n(m[2]), ...(m[3] ? { cond: { counterBelow: { k: TK(u), n: n(m[3]) } } } : {}) });
    if (m[3]) fx.push({ type: "enemyPoison", target: "all", value: n(m[4]), turns: n(m[5]), cond: tierCond(u, m[3]) });
  });
  take(c, /[，、]?(\d+)([個次])以上再賦予敵方全體中毒的效果（效果值：(\d+)[、，]持續回合數：(\d+)）/, (m) => { fx.push({ type: "enemyPoison", target: "all", value: n(m[3]), turns: n(m[4]), cond: tierCond(m[2], m[1]) }); });
  // 異常狀態失效（全體隊友 N 回合不吃詛咒／中毒／封印／恐怖／放電／死亡秒針；引擎 team.abnImmune）：N 個以上、高一階（M 個以上）時回合數另計
  take(c, /[，、]?(\d+)([個次])以上再賦予(?:異常狀態失效|狀態異常無效)的效果（持續回合數：(\d+)(?:、(\d+)[個次]以上：(\d+))?）/, (m) => {
    fx.push({ type: "abnImmune", turns: n(m[3]), cond: tierCond(m[2], m[1], m[4]) });
    if (m[4]) fx.push({ type: "abnImmune", turns: n(m[5]), cond: tierCond(m[2], m[4]) });
  });
  take(c, /[，、]?(\d+)([個次])以上再賦予虛無之瞳的效果（回合數：(\d+)）/, (m) => { fx.push({ type: "timedKill", after: n(m[3]), all: true, cond: tierCond(m[2], m[1]) }); }); // 敵方全體（Boss 無效，引擎 timedKill）
  // 「一定次數以上再賦予「純屬性：光」隊友AS倍率強化（…精靈越多則提升上限）…//【0次以上】AS倍率強化效果（上限值：A倍，持續回合數：T），再賦予相鄰隊友技能充填的效果（效果值：V），若HP>H，增強AS倍率強化效果（上限值：A2倍，持續回合數：T2）//【30次以上】…」
  // 「若HP>N」＝施放者的 HP 上限（玩家確認，cond maxHpOver）；相鄰＝左右各 1 名；【60次以上】的無防禦／提昇效果沒建模（留 rest，partial）
  const TIER_AM = "AS倍率強化效果（上限值：([\\d.]+)倍，持續回合數：(\\d+)）(?:，再賦予相鄰隊友技能充填的效果（效果值：(\\d+)）)?(?:，若HP>(\\d+)，增強AS倍率強化效果（上限值：([\\d.]+)倍，持續回合數：(\\d+)）)?";
  let amWho = null; // 前半句留下「（並不會因使用特殊技能而重置次數）」給下面的 noReset 規則
  take(c, /一定次數以上再賦予(「[^」]+」)隊友AS倍率強化（「[^」]+」的精靈越多則提升上限）以及(?:無防禦|提昇)效果。(?=（並不會因使用特殊技能而重置次數）\/\/【\d+次以上】AS倍率強化效果)/, (m) => { amWho = parseWho(m[1]); if (!amWho) return false; });
  take(c, new RegExp("//【(\\d+)次以上】" + TIER_AM + "//【(\\d+)次以上】" + TIER_AM), (m) => {
    const who = amWho; if (!who) return false;
    const tiers = [{ lo: n(m[1]), a: m.slice(2, 8) }, { lo: n(m[8]), a: m.slice(9, 15) }];
    tiers.forEach((t, i) => {
      const cond = tierCond("個", t.lo, tiers[i + 1]?.lo);
      fx.push({ type: "asMult", who, max: Number(t.a[0]), turns: n(t.a[1]), ...(t.a[3] ? { alt: { cond: { maxHpOver: n(t.a[3]) }, max: Number(t.a[4]), turns: n(t.a[5]) } } : {}), cond });
      if (t.a[2]) for (const dir of [-1, 1]) fx.push({ type: "chargeSide", dir, count: 1, value: n(t.a[2]), cond });
    });
  });
  // 智慧的引導（K8-11，玩家確認）：領域 N 回合內，標了指定類別（手順 (文)(理)…）且答對的題，答題攻擊額外加連鎖 N（任意類別＝每題都加；引擎 chainHits.cats）；四選一變二選一不影響模擬；
  // 施放時 HP 在 N% 以下再賦予全體起死回生（guts）／答題攻擊貫穿阻隔傷害，且連鎖 30ch 以上額外貫穿多層防禦（asPierce）；「連鎖數反擊（效果值：10）」＝chainCounter
  take(c, /賦予領域內「四選一問答選項變成二選一，若在(.+?)(?:類別)?中回答正確，則賦予(?:我方全體)?答題攻擊增加連鎖數的效果（效果值：(\d+)），此技能發動時，若HP在(\d+)%以下，再賦予(?:(?:全體起死回生的效果（效果值：(\d+)）|【?(?:我方全體)?答題攻擊貫穿阻隔傷害，(?:當|且)連鎖(\d+)ch以上時額外貫穿多層防[禦護]】?(?:的效果)?)」的效果(\d+)回合|連鎖數反擊的效果（效果值：(\d+)）」的效果(\d+)回合)/, (m) => {
    const cats = m[1] === "任意" ? "any" : catList(m[1]); if (!cats) return false;
    const turns = n(m[6] || m[8]);
    if (m[7]) { fx.push({ type: "catChain", cats, value: n(m[2]), turns }, { type: "chainCounter", eff: n(m[7]), turns, cond: { hpBelow: n(m[3]) } }); return; } // 連鎖數反擊（玩家確認）：期間敵方減少／封印連鎖的敵技無效，並讓隊友得到反擊（效果值）；引擎 chainCounter
    fx.push({ type: "catChain", cats, value: n(m[2]), turns });
    if (m[4]) fx.push({ type: "guts", pct: n(m[4]), turns, cond: { hpBelow: n(m[3]) } });
    else if (m[5]) fx.push({ type: "asPierce", what: ["阻隔傷害"], chainWhat: { n: n(m[5]), what: ["多層防護"] }, turns, cond: { hpBelow: n(m[3]) } });
  });
  // 無防禦（K8-4，玩家確認：全做）：期間內指定隊友（純屬性X／主屬性X複屬性Y／自身）發動 AS 時貫穿敵方防禦、屬性吸收、屬性免疫、多層防護、防護牆（物理反擊類也算防禦；敵方屬性免疫／防護牆沒建模＝沒東西可貫穿），
  // 「若貫穿後又再提升傷害（效果值：N）」＝敵人身上真的有被貫穿的東西時 AS 效果值 +N；「在無防禦期間承受傷害會貫穿防禦（我方減傷／阻隔無效），不會發動爆擊」＝引擎 hurtAlly 貫穿（敵方爆擊沒建模）
  const NODEF_W = "(?:發動AS時|AS發動時)貫穿敵(?:方|人的)?防禦((?:[、，][^，、」（]+?)*?)(?:，若貫穿後又再提升傷害（效果值：(\\d+)）)?";
  const NODEF_CORE = "在無防禦期間承受傷害會貫穿防禦，不會發動爆擊（僅會心的刻印有效）", NODEF_END = "，" + NODEF_CORE;
  const noDefWho = (a) => { // 「主屬性：火、光、闇、複屬性：光、闇、火」（多個主屬性／複屬性）也行
    let m = a.match(/主屬性：(.+)、複屬性：(.+?)[」＞]/); if (m) { const o = m[1].split("、").flatMap((x) => m[2].split("、").map((y) => ({ main: x, sub: y }))); return o.length === 1 ? o[0] : { or: o }; }
    return parseWho(a);
  };
  const noDefWhat = (head, tail) => ["防禦", ...String(tail || "").split(/[、，]/).filter(Boolean)].map((x) => x.replace(/^貫穿/, ""));
  take(c, new RegExp("^賦予(?:隊伍中(「[^」]+」)的全體隊友|(「[^」]+」)的自身)「" + NODEF_W + "」的效果(\\d+)回合(?:" + NODEF_END + "(?:；剩餘HP在(\\d+)[%％]以上時，會額外消耗(\\d+)%全體HP，額外貫穿物理反擊，且貫穿後提升傷害值為（效果值：(\\d+)）；剩餘HP在\\d+[%％]以下時，會額外恢復(\\d+)%HP)?|(?=，並賦予自身技能充填的效果（效果值：\\d+）[，\\s]*" + NODEF_CORE + "))"), (m) => {
    const who = noDefWho(m[1] || m[2]); if (!who) return false;
    fx.push({ type: "noDef", ...(m[2] ? { self: true } : {}), who, turns: n(m[5]), what: noDefWhat(0, m[3]), ...(m[4] ? { plus: n(m[4]) } : {}), ...(m[6] ? { hpSplit: { at: n(m[6]), cost: n(m[7]), plus: n(m[8]), heal: n(m[9]) } } : {}) });
  });
  take(c, new RegExp("[，\\s並]*" + NODEF_CORE), () => { if (!fx.some((f) => f.type === "noDef")) return false; }); // 充填那段被別的規則吃掉後留下的尾句
  // 這裡可以下水喔～【60次以上】：額外賦予「純屬性：光」隊友無防禦（沿用前面「一定次數以上再賦予…以及無防禦效果」的對象）
  take(c, new RegExp("//【(\\d+)次以上】額外賦予無防禦「" + NODEF_W + "」的效果(\\d+)回合" + NODEF_END), (m) => {
    if (!amWho) return false;
    fx.push({ type: "noDef", who: amWho, turns: n(m[4]), what: noDefWhat(0, m[2]), ...(m[3] ? { plus: n(m[3]) } : {}), cond: tierCond("個", m[1]) });
  });
  // 複屬性轉換類：「賦予全體隊友無防禦（持續回合數：N）和反轉屬性無效（…）的效果…//【貫穿對象】防禦、阻隔傷害」（反轉屬性無效沒建模，留 rest）
  take(c, /賦予全體隊友無防禦（持續回合數：(\d+)）(?=和反轉屬性無效（持續回合數：\d+）的效果.*\/\/【貫穿對象】([^/]+)$)/, (m) => {
    const what = c.rest.match(/\/\/【貫穿對象】([^/]+)$/)?.[1].split("、"); if (!what) return false;
    fx.push({ type: "noDef", turns: n(m[1]), what });
  });
  take(c, /\/\/【貫穿對象】[^/]+$/, () => { if (!fx.some((f) => f.type === "noDef")) return false; });
  // 複屬性轉換（K11）：「N回合之內，賦予自己以及「主屬性：火、複屬性：水」相鄰隊友將複屬性轉換為雷屬性的效果，並賦予全體隊友提升能力數值（攻擊力＆HP：4500，上限值：4500）與反轉屬性無效（持續回合數：20）的效果」→ subConv（自己＋符合的左右鄰）＋statUp（value/cap）＋swapImmune（敵方反轉屬性整個擋下）
  take(c, /(\d+)回合之內，賦予自己(?:以及|及)(「[^」]+」)的?(?:相鄰|鄰近)隊友將複屬性轉換為(.)屬性的效果/, (m) => { const who = parseWho(m[2]); if (!who) return false; fx.push({ type: "subConv", who, to: m[3], turns: n(m[1]) }); });
  take(c, /[，並和]*(?:賦予全體隊友)?(?:提升能力數值（攻擊力＆HP：(\d+)，上限值：(\d+)）與)?反轉屬性無效（持續回合數：(\d+)）的效果/, (m) => { if (m[1]) fx.push({ type: "statUp", value: n(m[1]), cap: n(m[2]) }); fx.push({ type: "swapImmune", turns: n(m[3]) }); });
  // 「60個以上弱化效果值提升為75，持續回合數提升為5」：前面那個全屬性弱化改成「未滿 N 個」，另加高一階的
  take(c, /[，、]?(\d+)([個次])以上弱化效果值提升為(\d+)，持續回合數提升為(\d+)/, (m) => {
    const w = last(fx, "attrWeaken"); if (!w || w.cond) return false;
    w.cond = { counterBelow: { k: TK(m[2]), n: n(m[1]) } }; fx.push({ ...w, value: n(m[3]), turns: n(m[4]), cond: tierCond(m[2], m[1]) });
  });
  // 發動的AS數量越多，回復全體隊友的HP又再提升（效果值：A、N個以上：B）；後面的「並加重傷害（上限值：M個X）」由 COUNTERS 收
  take(c, /發動的AS數量越多，回復全體隊友的HP又再提升（效果值：(\d+)、(\d+)個以上：(\d+)）/, (m) => {
    fx.push({ type: "heal", pct: n(m[1]), cond: { counterBelow: { k: "asCount", n: n(m[2]) } } }, { type: "heal", pct: n(m[3]), cond: tierCond("個", m[2]) });
  });
  take(c, /[，、]?(\d+)([個次])以上再賦予起死回生的效果（效果值：(\d+)[、，]持續回合數：(\d+)）/,(m) => { fx.push({ type: "guts", pct: n(m[3]), turns: n(m[4]), cond: tierCond(m[2], m[1]) }); });
  take(c, /[，、]?(\d+)([個次])以上再依照敵人的合計HP賦予敵方全體全屬性弱化的效果（效果值：(\d+)，HP(\d+)萬以上：(\d+)）（持續回合數：(\d+)）/, (m) => {
    fx.push({ type: "attrWeaken", attr: "all", value: n(m[3]), turns: n(m[6]), cond: { ...tierCond(m[2], m[1]), enemyTotalBelow: n(m[4]) * 1e4 } }, { type: "attrWeaken", attr: "all", value: n(m[5]), turns: n(m[6]), cond: { ...tierCond(m[2], m[1]), enemyTotalAtLeast: n(m[4]) * 1e4 } });
  });
  // 「一定次數以上再賦予全體隊友…的效果（並不會因使用特殊技能而重置次數）//【0次以上】…//【10次以上】…//【20次以上】…」：一階一段、高一階換成更強的（tierCond）
  // 每一階的內容是下面這幾種元素的組合（認不得的元素＝整段不收，留在 rest）；單位：發動的AS數量→個，否則傳奇型態發動次數→次
  const TIER_ATOMS = [
    [/起死回生（效果值：(\d+)，持續回合數：(\d+)）/g, (a, cond) => ({ type: "guts", pct: n(a[1]), turns: n(a[2]), cond })],
    [/持續回復（效果值：(\d+)，持續回合數：(\d+)）/g, (a, cond) => ({ type: "regen", pct: n(a[1]), turns: n(a[2]), cond })],
    [/傷害提升（效果值：(\d+)，持續回合數：(\d+)）/g, (a, cond) => ({ type: "atkBuff", value: n(a[1]), turns: n(a[2]), cond })],
    [/(?<![火水雷光闇])毒（效果值：(\d+)，持續回合數：(\d+)）/g, (a, cond) => ({ type: "enemyPoison", target: "all", value: n(a[1]), turns: n(a[2]), cond })],
    [/(.)屬性弱化（效果值：(\d+)，持續回合數：(\d+)）/g, (a, cond) => ({ type: "attrWeaken", attr: a[1], value: n(a[2]), turns: n(a[3]), cond })],
    [/(?:提升能力數值（攻擊力＆HP：|能力數值提[昇升]（效果值：)(\d+)[，、]上限值：(\d+)）/g, (a, cond) => ({ type: "statUp", value: n(a[1]), cap: n(a[2]), cond })],
    [/(?:咒印（攻擊力下降：|敵方全體攻擊力下降、回合結束後給予比例傷害（效果值：)(\d+)%、(?:傷害：)?(\d+)%，下限值：(?:HP|敵人HP)(\d+)%，持續回合數：(\d+)）/g, (a, cond) => ({ type: "enemyCurse", atkDown: n(a[1]), pct: n(a[2]), floor: n(a[3]), turns: n(a[4]), cond })],
    [/減輕全屬性傷害（效果值：(\d+)，持續回合數：(\d+)）/g, (a, cond) => ({ type: "teamReduce", value: n(a[1]), turns: n(a[2]), cond })],
    [/阻隔傷害（效果值：(\d+)，持續回合數：(\d+)）/g, (a, cond) => ({ type: "allyBlock", value: n(a[1]), turns: n(a[2]), mode: "threshold", cond })],
    [/答題技能封印失效，特殊技能封印失效（持續回合數：(\d+)）/g, (a, cond) => ({ type: "sealImmune", what: ["as", "ss"], turns: n(a[1]), cond })],
    [/答題技能封印失效（持續回合數：(\d+)）/g, (a, cond) => ({ type: "sealImmune", what: ["as"], turns: n(a[1]), cond })],
    [/異常狀態失效（持續回合數：(\d+)）/g, (a, cond) => ({ type: "abnImmune", turns: n(a[1]), cond })],
    [/提[昇升]（傷害：(\d+)，會心：(\d+)%，自傷：(\d+)%，持續回合數：(\d+)）/g, (a, cond) => [{ type: "hpDrain", pct: n(a[3]), cond }, { type: "atkBuff", value: n(a[1]), crit: n(a[2]), turns: n(a[4]), cond }]], // 自傷＝回合結束消耗 MAXHP（同「提升傷害和爆擊率並消耗 MAXHP」）
  ];
  // 依回答類別次數分段的「AS倍率強化＋提升AS攻擊次數和傷害」（不亦說乎等）：每階 asMult（ATK 大於 N 時換成更高上限／回合）＋asExtra（全體隊友）。shortcut: 「ATK大於N」看施放者的最終攻擊力（asMult alt 只評估施放者），要逐隊員再改
  take(c, /，?一定次數以上再賦予(「[^」]+」)的全體隊友AS倍率強化（「[^」]+」的精靈越多則提升上限[)）]，以及全體隊友提升AS攻擊次數和傷害的效果((?:\/\/【\d+次以上】[^【]*)+)$/, (m) => {
    const cm = text.match(/依照回答([^，。（）]+?)類別的次數，再加重傷害/), cats = cm && catList(cm[1]), who = parseWho(m[1]); if (!cats || !who) return false;
    const ts = [...m[2].matchAll(/【(\d+)次以上】AS倍率強化（「?(?:提升)?上限：([\d.]+)倍，持續回合數：(\d+)；ATK大於(\d+)時，提升上限：([\d.]+)倍，持續回合數：(\d+)）。提升AS攻擊次數和傷害（攻擊次數：(\d+)、傷害：(\d+)、持續回合數：(\d+)）/g)], out = [];
    if (!ts.length || ts.length !== (m[2].match(/【\d+次以上】/g) || []).length) return false;
    ts.forEach((t, i) => {
      const cond = { catsAtLeast: { cats, n: n(t[1]) }, ...(ts[i + 1] ? { catsBelow: { cats, n: n(ts[i + 1][1]) } } : {}) };
      out.push({ type: "asMult", who, max: Number(t[2]), turns: n(t[3]), alt: { cond: { statUpAtLeast: { atk: n(t[4]) + 1 } }, max: Number(t[5]), turns: n(t[6]) }, cond }, { type: "asExtra", who: null, times: n(t[7]) - 1, eff: n(t[8]), turns: n(t[9]), cond });
    });
    fx.push(...out);
  });
  // 依照回答X類別的次數分段：「依照回答文科、理科類別的次數，再加重傷害（…），一定次數以上再賦予（全體隊友／敵方全體／兩者）特殊效果//【N次以上】…」；次數是任務累計（catsAtLeast／catsBelow），每一階的內容同上面的 TIER_ATOMS
  take(c, /，?一定次數以上再賦予(?:全體隊友和敵方全體|全體隊友|敵方全體)特殊效果(?:（並不會因使用特殊技能而重置次數）)?((?:[/。]*【\d+次以上】[^【]*)+)$/, (m) => {
    const cm = text.match(/依照回答([^，。（）]+?)類別的次數，再加重傷害/), cats = cm && catList(cm[1]); if (!cats) return false;
    const ts = [...m[1].matchAll(/【(\d+)次以上】([^【]*)/g)].map((x) => [n(x[1]), x[2]]), out = [];
    for (const [i, [lo, t]] of ts.entries()) {
      let rest = t; const cond = { catsAtLeast: { cats, n: lo }, ...(ts[i + 1] ? { catsBelow: { cats, n: ts[i + 1][0] } } : {}) };
      for (const [re, mk] of TIER_ATOMS) rest = rest.replace(re, (...a) => { out.push(...[].concat(mk(a, cond))); return ""; });
      if (rest.replace(/[。、；/，]/g, "")) return false;
    }
    fx.push(...out);
  });
  take(c, /，?(?:若達到|超過)?一定次數(?:以上|時)?時?再賦予[^（]*?（並不會因使用特殊技能而重置次數）((?:[/。]*【\d+次以上】[^【]*)+)$/, (m) => {
    const ts = [...m[1].matchAll(/【(\d+)次以上】([^【]*)/g)].map((x) => [n(x[1]), x[2]]), unit = /AS數量/.test(text) ? "個" : "次", out = [];
    for (const [i, [lo, t]] of ts.entries()) {
      let rest = t; const cond = tierCond(unit, lo, ts[i + 1]?.[0]);
      for (const [re, mk] of TIER_ATOMS) rest = rest.replace(re, (...a) => { out.push(...[].concat(mk(a, cond))); return ""; });
      if (rest.replace(/[。、；/，]/g, "")) return false; // 有認不得的元素：整段不收
    }
    fx.push(...out);
  });
  // 分三階的阻隔傷害／減傷：「效果值：A，45個以上：B、90個以上：C）（持續回合數：T）」
  take(c, /[，、]?並?賦予全體隊友(阻隔傷害|減輕全屬性傷害)的效果（效果值：(\d+)[，、](\d+)([個次])以上：(\d+)、(\d+)[個次]以上：(\d+)）（持續回合數：(\d+)）/, (m) => {
    const type = m[1] === "阻隔傷害" ? "allyBlock" : "teamReduce", mk = (v, cond) => ({ type, value: n(v), turns: n(m[8]), ...(type === "allyBlock" ? { mode: "threshold" } : {}), cond });
    fx.push(mk(m[2], { counterBelow: { k: TK(m[4]), n: n(m[3]) } }), mk(m[5], tierCond(m[4], m[3], m[6])), mk(m[7], tierCond(m[4], m[6])));
  });
  // --- 已實測的類型：輸出與 data/cards.json 手建一致 ---
  if (type === "天穹大魔術") take(c, /給予敵方全體([^（]+?)屬性傷害（各屬性效果值：所需答對數×(\d+)），使用此技能時，所需答對數增加1（所需答對數上限：(\d+)）/, (m) => { fx.push({ type: "multiAttrDamage", attrs: attrList(m[1]), pctPerK: n(m[2]) }); });
  if (type === "死中活擊斬") take(c, /給予敵方全體(.)屬性傷害（效果值：自己的MAXHP-自己的現在HP、下限值：1、上限值：(\d+)），敵人的合計HP未滿(\d+)萬時敵人HP必定剩1/, (m) => { fx.push({ type: "damage", attr: m[1], pct: { missingHp: n(m[2]) }, leaveOneUnder: n(m[3]) * 1e4 }); });
  // 答題攻擊累積追加傷害量未滿 N 萬時敵人 HP 必定剩 1（任務累計：「並不會因使用特殊技能而重置累積值」；引擎 leaveOneExtra）
  if (type === "死中活擊斬") take(c, /給予敵方全體(.)屬性傷害（效果值：自己的MAXHP-自己的現在HP、下限值：1、上限值：(\d+)），答題攻擊所給予的累積追加傷害量未滿(\d+)萬時敵人HP必定剩1（並不會因(?:為)?使用特殊技能而重置累積值）/, (m) => { fx.push({ type: "damage", attr: m[1], pct: { missingHp: n(m[2]) }, leaveOneExtra: n(m[3]) * 1e4, ignoreReflect }); });
  if (type === "逆境強化") take(c, /^.*【1000萬以上】.*$/, () => { fx.push({ type: "adversity", turns: n((text.match(/(\d+)回合之內/) || [0, 20])[1]) }); });
  // 流昂＆伊絲卡：隊長與非隊長是兩組盤面效果
  take(c, /若為隊長時賦予問題類型提升攻擊力和減少連鎖數的效果（效果值：(\d+)、-(\d+)），若不為隊長時則賦予提升攻擊力、技能充填和減少連鎖數的效果（效果值：(\d+)、(\d+)、-(\d+)）/, (m) => {
    const L = { atk: n(m[1]), chain: -n(m[2]) }, O = { atk: n(m[3]), charge: n(m[4]), chain: -n(m[5]) };
    fx.push({ type: "panelSpecial", c1: L, c2: L, c3: L, cond: { leader: true } }, { type: "panelSpecial", c1: O, c2: O, c3: O, cond: { leader: false } });
  });
  // 雛子：減傷與充填依屬性數（上限值＝5 屬性）
  if (type === "融合變換問題類型【減輕傷害＆技能充填】") take(c, /，?並?賦予減輕傷害與技能充填的效果，隊伍中精靈持有的屬性越多效果值提升越多（上限值：(\d+)、(\d+)）(?:（效果在使用特殊技能前不會重複）)?/, (m) => { const t = { reduce: n(m[1]), charge: n(m[2]) }; fx.push({ type: "panelSpecial", c1: t, c2: t, c3: t }); }); // shortcut: 當成 5 屬性的上限值，屬性不足時會高估
  // 波賽頓Ⅱ：隊伍持有的每種屬性各打 2 下；「各屬性傷害」當成 2 下合計（推測，保守）
  if (type === "融合多重魔術(全體)") take(c, /依照隊伍中持有的屬性對敵方全體造成連續傷害（各屬性連擊數：(\d+)），再依照隊伍中持有的屬性數提升傷害（各屬性傷害：(\d+)×屬性數）/, (m) => { fx.push({ type: "damage", target: "all", attrs: "party", hits: n(m[1]), pct: 0, perAttr: n(m[2]), ignoreReflect }); });
  if (/融合突破極限/.test(type)) take(c, /^.*?提升(.)屬性全體隊友的能力數值上限值(\d+)回合.*技能充填的效果（效果值：(\d+)）$/, (m) => { fx.push({ type: "limitBreak", turns: n(m[2]), selfChargeIfNot: n(m[3]), ...(m[1] === "雷" ? {} : { teamAttr: m[1] }) }); });
  if (/融合強化/.test(type)) take(c, /^依照隊伍中持有的屬性數，提升(.)屬性全體隊友的能力數值（上限值：5屬性時(\d+)、\d+）(?:，若本技能發動時未處於突破極限狀態，會再賦予自己技能充填的效果（效果值：(\d+)）)?$/, (m) => { fx.push({ type: "statUp", value: n(m[2]), cap: n(m[2]), filter: { attr: m[1] }, ...(m[3] ? { selfChargeIfNotLB: n(m[3]) } : {}) }); });
  if (type === "結晶彈") take(c, /^.*給予敵方全體(.)屬性傷害（效果值：(\d+)，解放1個以上時：\d+），敵人的合計HP在(\d+)萬以上時.*解放1個以上時：(\d+)）.*$/, (m) => { fx.push({ type: "crystalBomb", attr: m[1], base: n(m[2]), teamThreshold: n(m[3]) * 1e4, teamPct: n(m[4]) }); });
  take(c, /將上面(\d)格問題類型化為全屬性(\d+)回合(?:，若隊伍中持有5種屬性，則又再賦予技能充填的效果（效果值：(\d+)）)?/, (m) => { fx.push({ type: "reservePanels", turns: n(m[2]), partial: n(m[1]), ...(m[3] ? { selfCharge: n(m[3]), needAttrs: 5 } : {}) }); });
  take(c, /^依照隊伍中持有的屬性數和問題類型的顏色數量，賦予問題類型特殊效果\/\/【屬性數5種】減輕全屬性傷害和技能充填（2色以下：(\d+)、(\d+)）（3色：(\d+)、(\d+)）.*$/, (m) => { fx.push({ type: "panelSpecial", c3: { reduce: n(m[3]), charge: n(m[4]) }, c2: { reduce: n(m[1]), charge: n(m[2]) } }); });
  take(c, /依照裝備中的潛在結晶數給予敵方全體(.)屬性傷害（0個：(\d+)，1個：(\d+)，2個：(\d+)），再賦予(.)屬性弱化的效果(\d+)回合（0個：(\d+)，1個：(\d+)，2個：(\d+)）/, (m) => {
    fx.push({ type: "damage", attr: m[1], pct: { byCrystals: [n(m[2]), n(m[3]), n(m[4])] } });
    fx.push({ type: "attrWeaken", attr: m[5], value: { byCrystals: [n(m[7]), n(m[8]), n(m[9])] }, turns: n(m[6]) });
  });

  // 隨機效果用的小工具（下面「隨機賦予…其中之一」那條規則也用）
  const ROPT = "(?:減輕(?:全屬性)?傷害|(?:特殊)?技能充填|增加連鎖數?|連鎖(?:提升)?|提升攻擊力?|回復(?:HP)?)", RVS = "[\\d.]+(?:[～~][\\d.]+)?(?:、[\\d.]+(?:[～~][\\d.]+)?)*";
  const RNAME = (t) => (/減輕/.test(t) ? ["減傷", "reduce"] : /充填/.test(t) ? ["充填", "charge"] : /連鎖/.test(t) ? ["連鎖", "chain"] : /攻擊/.test(t) ? ["攻擊", "atk"] : ["回復", "heal"]);
  const rvals = (t) => t.split("、").map((x) => { const p = x.split(/[～~]/).map(Number); return p.length > 1 ? p : p[0]; });
  // 固定效果＋隨機效果、並有狀態時改成另一組（殺心狂亂：複屬性封印；做為船長的資質：我方施加的能力數值提升狀態）。固定效果 fixed 與抽到的效果合併（panelSpecial.base）
  // 「我方施加的提升、降低能力數值或是基礎能力數值提升狀態」：提升或下降都算（statChanged）；複屬性封印＝u.subSeal
  const FNAME = (t) => ({ 增加連鎖數: "chain", 技能充填: "charge", 提升攻擊力: "atk", 提升答題攻擊倍率: "asMult", 答題攻擊倍率: "asMult" })[t];
  const FSET = (t, v) => { const ks = t.split(/[、]/).map(FNAME), vs = v.split("、").map(Number); return ks.length === vs.length && ks.every(Boolean) ? Object.fromEntries(ks.map((k, i) => [k, vs[i]])) : null; };
  const RANDSET = (t, v) => { const nm = t.split(/[、及]+/).map(RNAME), vs = v.split("、").map(Number); return nm.length === vs.length ? nm.map((x, i) => ({ name: x[0], key: x[1], v: vs[i] })) : null; };
  take(c, R("(\\d+)回合以內，將所有問題類型化為(全|AT)屬性，並賦予([^，（]+)的效果（效果值：([\\d.、]+)），同時隨機賦予(" + ROPT + "(?:[、及]+" + ROPT + ")*)其中之一的效果（效果值：([\\d.、]+)）；(處於複屬性封印狀態時|若處於我方施加的提升、降低能力數值或是基礎能力數值提升狀態時)，則改為賦予(?:更高的)?([^，（]+?)(?:的效果)?（效果值：([\\d.、]+)），同時隨機賦予(" + ROPT + "(?:[、及]+" + ROPT + ")*)其中之一的效果（效果值：([\\d.、]+)）"), (m) => {
    const b1 = FSET(m[3], m[4]), r1 = RANDSET(m[5], m[6]), b2 = FSET(m[8], m[9]), r2 = RANDSET(m[10], m[11]); if (!b1 || !r1 || !b2 || !r2) return false;
    const seal = /複屬性封印/.test(m[7]), turns = n(m[1]);
    fx.push({ type: "panelSpecial", base: b1, rand: r1, turns, cond: seal ? { noSubSeal: true } : { statChanged: false } }, { type: "panelSpecial", base: b2, rand: r2, turns, cond: seal ? { subSeal: true } : { statChanged: true } }, { type: "panelSet", colors: m[2] === "全" ? "ALL" : attrList(m[2]), turns });
  });
  // 結晶解放強化：隊友的潛在結晶全部（或每位最多兩個）無效化，依無效化數量給符合的隊友基礎能力數值提升（引擎 crystalNullify）
  take(c, /使全體隊友裝備中的潛在結晶在該場戰鬥中(全部)?無效化(?:（單一精靈單次最多無效化(兩|\d)個）)?，潛在結晶無效化期間，依照(?:本次)?無效化的數量賦予隊伍中((?:「[^」]+」(?:或是?)?)+)全體隊友基礎能力數值提升的效果（攻擊力＆HP：(\d+)×無效化數量）/, (m) => {
    const who = parseWho(m[3]); if (!who) return false;
    fx.push({ type: "crystalNullify", max: m[1] ? 99 : m[2] === "兩" ? 2 : n(m[2] || 99), who, per: n(m[4]) });
  });
  // 「將2格問題類型化為X屬性，並賦予A和B的效果N回合（效果值：a、b），40連鎖以上時／回答的問題類型顏色總數量為15種顏色以上時，所有問題類型化為X屬性，並賦予…的效果M回合（效果值：…）」：
  // 兩段各一組 panelSet＋panelSpecial（盤面效果結算同一般變換問題類型），低一階用 cond.not（高一階條件的否定）；N／M 回合＝保留回合（同「化為X屬性N回合」）。
  // shortcut: 「N回合」當成盤面保留回合；自己處於雙重AS／中毒／AS倍率強化等條件的同類句、「累計承受傷害次數」那句順序不同的留 rest
  const PK = { 增加連鎖數: "chain", 提升攻擊力: "atk", 攻擊力提升: "atk", 技能充填: "charge", 回復: "heal", 減輕全屬性傷害: "reduce", 消耗HP: "hpCost" };
  const panelO = (names, vals) => { const ks = names.split(/和|、/).map((x) => PK[x]), vs = vals.split("、").map(Number); return ks.every(Boolean) && ks.length === vs.length ? Object.fromEntries(ks.map((k, i) => [k, vs[i]])) : null; };
  take(c, /將([23])格問題類型化為([火水雷光闇、]+)屬性，(?:並)?賦予(.+?)的效果(\d+)回合（效果值：([\d、]+)），(40連鎖(?:以上)?時|(?:任務中)?回答的問題類型(?:的)?顏色(?:總)?數量為15種顏色以上時)，?(?:將)?所有問題(?:類型)?(?:化為|轉化為)\2屬性，(?:並)?賦予(.+?)的效果(\d+)回合（效果值：([\d、]+)）/, (m0) => {
    const m = [m0[0], ...m0.slice(2)], cells = n(m0[1]);
    const o1 = panelO(m[2], m[4]), o2 = panelO(m[6], m[8]); if (!o1 || !o2) return false;
    const hi = m[5].startsWith("40") ? { chainAtLeast: 40 } : { colorsTotalAtLeast: 15 }, lo = { not: hi }, colors = m[1].split("、");
    fx.push({ type: "panelSet", colors, partial: cells, turns: n(m[3]), cond: lo }, { type: "panelSpecial", c1: o1, c2: o1, c3: o1, cond: lo },
      { type: "panelSet", colors, turns: n(m[7]), cond: hi },{ type: "panelSpecial", c1: o2, c2: o2, c3: o2, cond: hi });
  });
  // 「賦予問題類型提升攻擊力的效果（效果值：A），問題類型擁有2種顏色時又再提升（效果值：B），問題類型擁有3種顏色時又再提升（效果值：C）」：「又再提升」是增量（K10 玩家確認同 EX-AS 加重傷害）：1 色 A、2 色 A+B、3 色 A+B+C；兩個欄位（連鎖數及攻擊力）各自累加
  take(c, /賦予問題類型(提升攻擊力|增加連鎖數及提升攻擊力)的效果（效果值：(\d+)(?:、(\d+))?），問題類型擁有2種顏色時又再提升（效果值：(\d+)(?:、(\d+))?），問題類型擁有3種顏色時又再提升（效果值：(\d+)(?:、(\d+))?）/, (m) => {
    const two = m[1] !== "提升攻擊力", mk = (a, b) => (two ? { chain: a, atk: b } : { atk: a });
    const v = [[n(m[2]), n(m[3])], [n(m[4]), n(m[5])], [n(m[6]), n(m[7])]], acc = [v[0], [v[0][0] + v[1][0], v[0][1] + v[1][1]], [v[0][0] + v[1][0] + v[2][0], v[0][1] + v[1][1] + v[2][1]]];
    fx.push({ type: "panelSpecial", c1: mk(...acc[0]), c2: mk(...acc[1]), c3: mk(...acc[2]) });
  });
  // --- 盤面特殊效果（要比一般的「增加連鎖數」先比對）---
  take(c, /賦予(?:問題類型)?(增加連鎖數|提升攻擊力|技能充填)的效果（效果值：(\d+)(?:，處於詛咒或異常狀態時：\d+)?）(?:，問題類型擁有2種顏色以上時又再提升（效果值：(\d+)）)?(?:，(?:問題類型擁有)?3種顏色以上時又再提升（效果值：(\d+)）)?/, (m) => {
    if (!/問題類型/.test(text)) return false;
    const key = { 增加連鎖數: "chain", 提升攻擊力: "atk", 技能充填: "charge" }[m[1]];
    const v1 = n(m[2]), v2 = m[3] ? v1 + n(m[3]) : v1, v3 = m[4] ? v2 + n(m[4]) : v2;
    fx.push({ type: "panelSpecial", c1: { [key]: v1 }, c2: { [key]: v2 }, c3: { [key]: v3 } });
  });
  // 「賦予問題類型連鎖數加2的效果」「賦予問題類型技能充填加1的效果（…不會重複）」：每題固定加成，與顏色數無關
  take(c, /賦予問題類型(連鎖數|技能充填)加(\d+)的效果(?:（[^）]*(?:不會重複|不疊加)）)?/, (m) => {
    const v = { [m[1] === "連鎖數" ? "chain" : "charge"]: n(m[2]) };
    fx.push({ type: "panelSpecial", c1: v, c2: v, c3: v });
  });
  take(c, /，?(?<!自身)(?:陷入|處於)詛咒(?:狀態)?或異常狀態時又再提升（效果值：\d+）/, () => { c.note.push("詛咒／異常時再提升（未模擬）"); });
  // 盤面特殊效果（變換問題類型）：每次答題在盤面上結算 heal／reduce／atk／chain／charge／hpCost（%MAXHP，推測）；無分色的寫法 c1=c2=c3
  const panel = (o) => { if (!/問題類型/.test(text)) return false; fx.push({ type: "panelSpecial", c1: o, c2: o, c3: o }); };
  take(c, /依照問題類型顏色(?:數量)?賦予(?:問題類型)?增加連鎖數及技能充填的效果（1種顏色效果值：(\d+)、(\d+)）（2種顏色效果值：(\d+)、(\d+)）（3種顏色效果值：(\d+)、(\d+)）/, (m) => {
    fx.push({ type: "panelSpecial", c1: { chain: n(m[1]), charge: n(m[2]) }, c2: { chain: n(m[3]), charge: n(m[4]) }, c3: { chain: n(m[5]), charge: n(m[6]) } });
  });
  take(c, /賦予(?:問題類型)?回復(?:HP)?的效果（效果值：(\d+)）/, (m) => panel({ heal: n(m[1]) }));
  take(c, /賦予(?:問題類型)?減輕(?:(\d+)%|全屬性)傷害和回復(?:HP)?的效果（效果值：(\d+)(?:、(\d+))?）/, (m) => panel({ reduce: n(m[1] || m[2]), heal: n(m[1] ? m[2] : m[3]) }));
  take(c, /賦予(?:問題類型)?連鎖數加(\d+)和提升攻擊力的效果（效果值：(\d+)）/, (m) => panel({ chain: n(m[1]), atk: n(m[2]) }));
  take(c, /賦予(?:問題類型)?減輕全屬性傷害、技能充填及消耗HP的效果（效果值：(\d+)、(\d+)、(\d+)）/, (m) => panel({ reduce: n(m[1]), charge: n(m[2]), hpCost: n(m[3]) }));
  take(c, /賦予問題類型提升攻擊力、技能充填和減少連鎖數的效果（效果值：(\d+)、(\d+)、-(\d+)）/, (m) => panel({ atk: n(m[1]), charge: n(m[2]), chain: -n(m[3]) }));
  take(c, /賦予問題類型減輕(\d+)%傷害和技能充填加(\d+)的效果（效果在使用特殊技能前不會重複）/, (m) => panel({ reduce: n(m[1]), charge: n(m[2]) }));
  take(c, /賦予問題類型技能充填加(\d+)的效果（(?:技能充填的)?效果，?在使用特殊技能前不會重複）/, (m) => panel({ charge: n(m[1]) }));
  take(c, /賦予問題類型增加連鎖數及技能充填，並消耗HP的效果（效果值：(\d+)、(\d+)、(\d+)）/, (m) => panel({ chain: n(m[1]), charge: n(m[2]), hpCost: n(m[3]) }));
  take(c, /賦予(?:問題類型)?減輕全屬性傷害和技能充填的效果，?（效果值：(\d+)、(\d+)）(?:（效果在使用特殊技能前不會重複）)?/, (m) => panel({ reduce: n(m[1]), charge: n(m[2]) }));
  take(c, /賦予連鎖數加(\d+)和問題類型技能充填加(\d+)的效果（效果在使用特殊技能前不會重複）/, (m) => panel({ chain: n(m[1]), charge: n(m[2]) }));
  take(c, /賦予問題類型連鎖數加(\d+)的效果/, (m) => panel({ chain: n(m[1]) }));
  // 隨機賦予「減輕傷害／技能充填／連鎖／提升攻擊力／回復」其中之一（效果值各自一個，可寫成 25～35 區間；「中獎／沒中獎／命中」另有一組效果值）。
  // 抽到哪個由手順指定（1PSS(連鎖)、1PSS(中獎連鎖)、1PSS(連鎖5)；引擎 randPick）；沒指定＝第一個效果、範圍取下限並警告（玩家確認）。fx.rand＝[{name,key,v,jack?,miss?}]
  // shortcut: 「N回合」的保留問題類型也只抽一次、整段期間套同一個效果；「無屬性變化狀態時中獎機率提升」是機率，沒有數值，只記備註
  take(c, new RegExp("(?:發送糖果（|抽籤（)?(?<!同時)隨機賦予(?:問題類型)?(" + ROPT + "(?:[、及]+" + ROPT + ")*)(?:其中之一)?的?效果(?:(\\d+)回合)?(?:（效果值：(" + RVS + ")）|）?\\[([+\\d.%,/]+)\\])(?:，?並?有(極低|\\d+%)?機率(中獎|沒中獎|命中)（效果值：(" + RVS + ")）)?(?:，無屬性變化狀態時中獎機率提升\\d+[%％])?"), (m) => {
    // 方括號寫法 [a/b/c, d, …]：每個效果一組，3 個值＝一般／中獎／大中獎（K8-12，玩家確認），2 個＝一般／中獎，1 個＝固定
    const br = m[4] && m[4].split(",").map((x) => x.split("/").map((y) => Number(y.replace(/[+%]/g, "")))), names = m[1].split(/[、及]+/).map(RNAME), vs = br ? br.map((x) => x[0]) : rvals(m[3]), js = m[7] ? rvals(m[7]) : null;
    if (new Set(names.map((x) => x[0])).size !== names.length || vs.length !== names.length || (js && js.length !== names.length)) return false;
    const miss = m[6] === "沒中獎"; // 「沒中獎」：第一組是平常的效果值，第二組是沒中獎時的
    const mk = (nm, i) => ({ name: nm[0], key: nm[1], v: vs[i], ...(js ? { [miss ? "miss" : "jack"]: js[i] } : {}), ...(br?.[i].length > 1 ? { jack: br[i][1], ...(br[i][2] != null ? { big: br[i][2] } : {}) } : {}) });
    const o = { type: "panelSpecial", rand: names.map(mk) }; if (m[2]) o.turns = n(m[2]);
    if (/問題類型/.test(text)) fx.push(o); else return false;
    if (m[2]) { const ps = last(fx, "panelSet"); if (ps && ps.turns == null) ps.turns = n(m[2]); }
    if (/中獎機率提升/.test(m[0])) c.note.push("無屬性變化狀態時中獎機率提升（機率，未模擬）");
  });
  take(c, /隨機賦予問題類型技能充填加(\d+)、回復HP的效果（效果值：(\d+)）（技能充填的效果不會重複）/, (m) => { if (!/問題類型/.test(text)) return false; fx.push({ type: "panelSpecial", rand: [{ name: "充填", key: "charge", v: n(m[1]) }, { name: "回復", key: "heal", v: n(m[2]) }] }); });
  take(c, /，?並?隨機賦予一種效果/, () => { c.note.push("隨機賦予一種效果（原文沒寫效果值，未模擬）"); });
  // 賦予 AS 倍率強化：該題的 AS 倍率與其他來源「相加再減 1」（引擎 panelAsMult）
  take(c, /賦予(?:問題類型)?AS倍率強化的效果（效果值：([\d.]+)倍?）/, (m) => panel({ asMult: Number(m[1]) }));
  take(c, /賦予提升攻擊力和AS倍率強化的效果（效果值：(\d+)、([\d.]+)倍?）/, (m) => panel({ atk: n(m[1]), asMult: Number(m[2]) }));
  // 連結同屬性問題 N 回合，每題答對傷害減少／提升：當成每題答題效果（panelSpecial）
  // 連結題數＝panelLink（引擎：連結期間答對一題＝連續答對 N 題，K10 玩家確認）；shortcut: 「同屬性」不檢查，每題答對都算連到；「造成的傷害會減少」是猜成「我方受到的傷害減少」（因為是增益技），有實戰資料再改
  take(c, /連結(\d+)個同屬性問題(\d+)回合[；，（]每(\d+)題回答正確時造成的傷害會(減少|提升)(?:（效果值：(\d+)）|「效果值：(\d+)」）)(?:（※[^）]*無效）)?/, (m) => {
    const o = { [m[4] === "減少" ? "reduce" : "atk"]: n(m[5] || m[6]) };
    fx.push({ type: "panelSpecial", c1: o, c2: o, c3: o, turns: n(m[2]) }, { type: "panelLink", count: n(m[1]), turns: n(m[2]) });
  });
  // 每題答對的加傷依答題攻擊累積追加傷害量分段（效果值：A、N萬以上：B、M萬以上：C；高一階換成更大的，任務累計；引擎 panelSpecial.atkTiers）
  take(c, /連結(\d+)個同屬性問題(\d+)回合，每(\d+)題回答正確時，依照答題攻擊所給予的累積追加傷害量使提升的傷害更高（效果值：(\d+)((?:[、，]\d+萬以上：\d+)+)）/, (m) => {
    const o = { atk: n(m[4]) };
    fx.push({ type: "panelSpecial", c1: o, c2: o, c3: o, turns: n(m[2]), atkTiers: [...m[5].matchAll(/(\d+)萬以上：(\d+)/g)].map((x) => ({ cond: { counterAtLeast: { k: "extraDmg", n: n(x[1]) * 1e4 } }, atk: n(x[2]) })) }, { type: "panelLink", count: n(m[1]), turns: n(m[2]) });
  });
  // 連結 N 個同屬性問題 M 回合，每題答對提升傷害（效果值：A）、處於詛咒或異常狀態時更高（效果值：B）：同上當成每題答題效果，alt＝異常狀態時改用較大值
  take(c, /連結(\d+)個同屬性問題(\d+)回合，每(\d+)題回答正確時，提升造成的傷害（效果值：(\d+)）(?:若處於詛咒或異常狀態，可造成的傷害更高（效果值：(\d+)）)?(?:（※[^）]*無效）)?/, (m) => {
    const o = { atk: n(m[4]) };
    fx.push({ type: "panelSpecial", c1: o, c2: o, c3: o, turns: n(m[2]), ...(m[5] ? { alt: { cond: { abnormal: true }, atk: n(m[5]) } } : {}) }, { type: "panelLink", count: n(m[1]), turns: n(m[2]) });
  });
  // 生成題型連結：「連結指定的三個同類型問題3回合，並且提升每題回答正確時造成的傷害（效果值：50）[，若處於我方施加的提升、降低能力數值狀態，則賦予相鄰隊友技能充填（效果值：2）]//【連結類別】動漫和遊戲、生活常識」
  // 連結數＝兩／三個，或「依照HP／攻擊力能力數值…（連結數：2個，HP20000以上時：3個）」；只有標了連結類別的題才連到（cats），傷害提升也只吃連到的題。shortcut: 相鄰隊友充填當成發動時給一次（不分題數），有實戰資料再改
  take(c, R("^(?:依照(HP|攻擊力)能力數值)?連結指定的(?:(.)個)?同類型問題(\\d+)回合，?(?:（連結數：(\\d)個，(?:HP|攻擊力)(\\d+)以上時：(\\d)個）|[並]?且?提升每題回答正確時造成的傷害（效果值：(\\d+)）(?:，若處於我方施加的提升、降低能力數值狀態，則賦予相鄰隊友技能充填（效果值：(\\d+)）)?)(?:（※[^）]*無效）)?//【連結類別】([^/]+)$"), (m) => {
    const cats = m[9].split("、").map((x) => CAT[x]); if (cats.some((x) => !x)) return false;
    const o = m[7] && { atk: n(m[7]) };
    fx.push({ type: "panelLink", count: m[4] ? n(m[4]) : "兩三四五".indexOf(m[2]) + 2, turns: n(m[3]), cats, ...(m[1] ? { countIf: { cond: m[1] === "HP" ? { maxHpAtLeast: n(m[5]) } : { atkAtLeast: n(m[5]) }, count: n(m[6]) } } : {}) });
    if (o) fx.push({ type: "panelSpecial", c1: o, c2: o, c3: o, cats, turns: n(m[3]) }); // cats＝只有連到的（標了連結類別的）題吃這個效果
    if (m[8]) fx.push({ type: "chargeNeighbors", value: n(m[8]), cond: { statChanged: true } });
  });
  // 生成問題屬性連結（沒有數值效果）：只有 panelLink（連結數、回合數）
  take(c, /連結(\d+)個同屬性問題(\d+)回合(?:（※[^）]*無效）)?/, (m) => { fx.push({ type: "panelLink", count: n(m[1]), turns: n(m[2]) }); });
  // 依據回答時間賦予特殊效果：假設都答最快（rules.assumeFastAnswer，取最高階段）；「又再」＝與前一階段同類累加，同類無「再」＝取較大
  // 非EXCELLENT 才付 HP 代價 → 都答最快時不付；assumeFastAnswer 關掉時（engine）只付代價、沒有效果
  take(c, /(?:(\d+)回合之內，?)?依據回答時間賦予特殊效果（((?:[^（）]|（[^（）]*）)*)）(?:，?非EXCELLENT回答時消耗(?:全體)?隊友MAXHP的(\d+)%)?/, (m) => {
    const o = {}, byTime = [], KEY = (s) => (/連鎖/.test(s) ? "chain" : /異常/.test(s) ? null : /回復/.test(s) ? "heal" : /減輕|減傷/.test(s) ? "reduce" : /強化|提升/.test(s) ? "atk" : undefined);
    for (const x of m[2].matchAll(/(\d)秒(?:內|未滿)：?(又再|再)?([^；，「（]*?)(?:[「（]效果值：(\d+)[」）])?(?=[；，）]|$)/g)) {
      const k = KEY(x[3]);
      if (k === null && x[4] == null) continue; // 回復異常狀態：沒有數值
      if (!k || x[4] == null) return false;
      o[k] = x[2] && o[k] != null ? o[k] + n(x[4]) : Math.max(o[k] ?? 0, n(x[4]));
      byTime.push([n(x[1]), { ...o }]); // 每一段的累計效果：回答秒數 ≤ N 就拿到這段
    }
    const cost = m[3] || (m[2].match(/非EXCELLENT回答時消耗(?:全體)?隊友MAXHP的(\d+)%/) || [])[1];
    fx.push({ type: "panelSpecial", c1: o, c2: o, c3: o, fast: true, byTime, ...(cost ? { slowHpCost: n(cost) } : {}), ...(m[1] ? { turns: n(m[1]) } : {}) });
  });

  // 依隊伍屬性數分段的解除效果（希蘿）：//【屬性數N種】再額外解除…（並給予X屬性傷害（效果值：總值））／無須消耗全體隊友MAXHP；各段是累加（傷害取與前一段的差額）
  take(c, R(String.raw`(?:使用全體隊友MAXHP的(\d+)%，\s*)?\s*解除敵方全體的([^，。；（]+?)(?:，並給予(AT)屬性傷害（效果值：(\d+)）)?，並依照隊伍中持有的屬性額外解除效果(?:並加重傷害)?。((?://【屬性數\d種】(?:(?!//).)*)+)$`), (m) => {
    const tiers = [...m[5].matchAll(/【屬性數(\d)種】((?:(?!\/\/).)*)/g)].map((x) => ({ k: n(x[1]), t: x[2] }));
    const free = tiers.find((x) => /無須消耗全體隊友MAXHP/.test(x.t));
    if (m[1]) fx.push({ type: "teamDamagePct", pct: n(m[1]), ...(free ? { cond: { attrsAtMost: free.k - 1 } } : {}) });
    const dispel = { type: "dispel", what: m[2], extra: [] }, dmg = m[4] ? { type: "damage", target: "all", attrs: attrList(m[3]), pct: n(m[4]), hits: 1, ignoreReflect, extra: [] } : null;
    let prev = dmg ? dmg.pct : 0;
    for (const x of tiers) {
      const d = x.t.match(/再額外解除([^，並]+?)(?:[，並]+給予.屬性傷害（效果值：(\d+)）)?$/);
      if (!d) continue;
      dispel.extra.push({ cond: { attrsAtLeast: x.k }, what: d[1] });
      if (dmg && d[2]) { dmg.extra.push({ cond: { attrsAtLeast: x.k }, value: n(d[2]) - prev }); prev = n(d[2]); }
    }
    fx.push(dispel); if (dmg) fx.push(dmg);
  });
  // 夢境解除的魔法（依回答類別次數分段，次數＝任務累計）：SS1「消耗全體隊友最大HP10%…解除…//【4次以上】額外解除技能反彈//【8次以上】改為消耗…5%，並再額外解除屬性結界」；SS2「…解除…並給予X屬性傷害（效果值：1500），…//【4次以上】再解除…，並加重傷害（效果值：700）//【8次以上】再額外解除…並再加重傷害（效果值：700）」（加重傷害逐階累加）
  take(c, R(String.raw`消耗全體隊友最大HP(\d+)%，\s*解除敵方全體的([^，。；（]+?)，並依照回答([^，。（）]+?)類別的次數，有不同的效果。//【(\d+)次以上】額外解除([^/]+?)//【(\d+)次以上】改為消耗全體隊友最大HP(\d+)%，並再額外解除([^/]+)$`), (m) => {
    const cats = catList(m[3]); if (!cats) return false;
    const at = (lo, hi) => ({ catsAtLeast: { cats, n: n(lo) }, ...(hi ? { catsBelow: { cats, n: n(hi) } } : {}) });
    fx.push({ type: "teamDamagePct", pct: n(m[1]), cond: { catsBelow: { cats, n: n(m[6]) } } }, { type: "teamDamagePct", pct: n(m[7]), cond: at(m[6]) },
      { type: "dispel", what: m[2], extra: [{ cond: at(m[4]), what: m[5] }, { cond: at(m[6]), what: m[8] }] });
  });
  take(c, R(String.raw`\s*解除敵方全體的([^，。；（]+?)，並給予(AT)屬性傷害（效果值：(\d+)），並依照回答([^，。（）]+?)類別的次數，有不同的效果。//【(\d+)次以上】再解除([^，/]+?)，並加重傷害（效果值：(\d+)）//【(\d+)次以上】再額外解除(.+?)並再加重傷害（效果值：(\d+)）$`), (m) => {
    const cats = catList(m[4]); if (!cats) return false;
    const at = (lo) => ({ catsAtLeast: { cats, n: n(lo) } });
    fx.push({ type: "dispel", what: m[1], extra: [{ cond: at(m[5]), what: m[6] }, { cond: at(m[8]), what: m[9] }] },
      { type: "damage", target: "all", attrs: attrList(m[2]), pct: n(m[3]), hits: 1, ignoreReflect, extra: [{ cond: at(m[5]), value: n(m[7]) }, { cond: at(m[8]), value: n(m[10]) }] });
  });
  // 守護之幕：隊友身上的「回合結束時消耗MAXHP的N%，一次性使敵方技能「詛咒」失效」，擋掉一次詛咒後效果結束；N連鎖以上時改成另一個消耗%
  take(c, /賦予隊伍中「([^」]+)」的全體隊友「回合結束時消耗MAXHP的(\d+)%，一次性使敵方技能「詛咒」失效的效果」（效果持續至敵方技能失效為止）(?:；(\d+)ch以上時，則賦予「回合結束時消耗MAXHP的(\d+)%，一次性使敵方技能「詛咒」失效的效果」（效果持續至敵方技能失效為止）)?/, (m) => {
    const who = parseWho("「" + m[1] + "」"); if (!who) return false;
    fx.push({ type: "curseGuard", who, pct: n(m[2]), ...(m[3] ? { alt: { cond: { chainAtLeast: n(m[3]) }, pct: n(m[4]) } } : {}) });
  });
  // 重擊連鎖領域：N 回合內，指定隊友累計造成屬性傷害每滿門檻就加連鎖（答題攻擊／攻擊 SS 各有每回合上限）。shortcut: 每個屬性各自累計，門檻取原文各屬性的值
  take(c, /(\d+)回合之內，領域內「『([^』]+)』的隊友每次造成一定以上的累計屬性傷害時，賦予增加連鎖數的效果（效果值：(\d+)）」\/\/【答題攻擊】([^/]*?)、1回合內的(?:連鎖數增加|增加連鎖數)上限：(\d+)\/\/【攻擊特殊技能】([^/]*?)、1回合內的(?:連鎖數增加|增加連鎖數)上限：(\d+)/, (m) => {
    const [a, b] = m[2].split(/[；，、]複屬性：/), pure = a.match(/^純屬性：(.)$/);
    const mains = attrList(a.replace(/^主屬性：/, "")), subs = b == null || b === "不限" ? ["any"] : attrList(b);
    const combos = pure ? [{ pure: pure[1] }] : mains.flatMap((x) => subs.map((y) => ({ main: x, sub: y })));
    const thr = (s) => Object.fromEntries([...s.matchAll(/([火水雷光闇、]+)屬性傷害：(\d+)萬/g)].flatMap((x) => attrList(x[1]).map((at) => [at, n(x[2]) * 1e4])));
    fx.push({ type: "fieldChain", who: combos.length === 1 ? combos[0] : { or: combos }, turns: n(m[1]), value: n(m[3]), thr: { as: thr(m[4]), ss: thr(m[6]) }, cap: { as: n(m[5]), ss: n(m[7]) } });
  });

  // --- 代價 ---
  // 扣別人血換攻擊：to = 受影響者（neighbors 鄰近、one 一名/單一＝右鄰否則左鄰、selfNeighbors 自己與鄰近）
  const DRAIN_TO = { "鄰近精靈": "neighbors", "鄰近隊友": "neighbors", "一名隊友": "one", "單一隊友": "one", "自己與鄰近隊友": "selfNeighbors" };
  take(c, /(?:在(\d+)回合之內，)?每回合消耗(自己與鄰近隊友|鄰近精靈|鄰近隊友|一名隊友|單一隊友)MAXHP的(\d+)%，(?:賦予自己與鄰近隊友提升傷害的效果（效果值：(\d+)）|提升(?:鄰近精靈|鄰近隊友|一名隊友|單一隊友)的攻擊力(\d+)回合（效果值：(\d+)）)/, (m) => {
    const to = DRAIN_TO[m[2]];
    fx.push({ type: "hpDrain", who: to, pct: n(m[3]) }, { type: "atkBuff", to, value: n(m[4] || m[6]), turns: n(m[1] || m[5]) });
  });
  // 全體隊友每回合固定扣 HP，換 AS 倍率（隊伍精靈越多越高；HP 低時上限再提升）
  take(c, /全體隊友每回合HP減少(\d+)，隊伍中精靈越多，賦予提升AS攻擊倍率的效果(\d+)回合（上限值：([\d.]+)倍）(?:，剩餘HP在(\d+)%以下時上限值提升至([\d.]+)倍)?/, (m) => {
    fx.push({ type: "hpDrain", flat: n(m[1]) }, { type: "asMult", who: null, max: n(m[3]), turns: n(m[2]), ...(m[4] ? { alt: { cond: { hpBelow: n(m[4]) }, max: n(m[5]) } } : {}) });
  });
  // 能力數值犧牲大魔術（依本技能發動時的 HP 比例分三段，K10 玩家確認；段內效果的 HP 條件看「發動前」的 HP，cond.atCast）：
  // 「並按照本技能發動時HP比例，賦予全體隊友能力數值下降的效果。//【HP超過80%】則消耗全體隊友MAXHP的80%，ATK：-500、HP：-2500//【HP80%以下，超過30%】恢復全體隊友MAXHP70%，ATK：-900、HP：-1500//【HP30%以下】改為賦予自身技能充填的效果（效果值：3），ATK：-1300」
  // 能力數值下降＝全體隊友 statUp 負值；shortcut: HP 比例看施放者自己（不是全隊平均），有實戰資料再改
  take(c, /，?並按照本技能發動時HP比例，賦予全體隊友能力數值下降的效果。\/\/【HP超過(\d+)%】則(?:消耗|使用)全體隊友MAXHP的(\d+)%，ATK：(-\d+)(?:、HP：(-\d+))?\/\/【HP\d+%以下，超過(\d+)%】恢復全體隊友MAXHP(\d+)%，ATK：(-\d+)、HP：(-\d+)\/\/【HP\d+%以下】改為賦予自身技能充填的效果（效果值：(\d+)），ATK：(-\d+)(?:、HP：(-\d+))?/, (m) => {
    const hi = { not: { hpBelow: n(m[1]), atCast: true } }, mid = { hpBelow: n(m[1]), atCast: true, not: { hpBelow: n(m[5]), atCast: true } }, lo = { hpBelow: n(m[5]), atCast: true };
    fx.push({ type: "teamDamagePct", pct: n(m[2]), cond: hi }, { type: "statUp", atk: n(m[3]), hp: n(m[4] || 0), cond: hi },
      { type: "heal", pct: n(m[6]), cond: mid }, { type: "statUp", atk: n(m[7]), hp: n(m[8]), cond: mid },
      { type: "chargeSelf", value: n(m[9]), cond: lo }, { type: "statUp", atk: n(m[10]), hp: n(m[11] || 0), cond: lo });
  });
  // 「賦予全體隊友能力數值下降的效果（攻擊力＆HP：5000），本技能發動時，若自己未處於隊友施加的提升、降低能力數值的狀態，再賦予左方相鄰的精靈技能充填的效果（效果值：3）」
  take(c, /，?並賦予全體隊友能力數值下降的效果（攻擊力＆HP：(\d+)），本技能發動時，若自己未處於隊友施加的提升、降低能力數值的狀態，再賦予左方相鄰的精靈技能充填的效果（效果值：(\d+)）/, (m) => {
    fx.push({ type: "chargeSide", dir: -1, count: 1, value: n(m[2]), cond: { statChanged: false } }, { type: "statUp", atk: -n(m[1]), hp: -n(m[1]) });
  });
  take(c, /每回合再?消耗(?:全體)?隊友MAXHP的?(\d+)%/, (m) => { fx.push({ type: "hpDrain", pct: n(m[1]) }); });
  take(c, /每回合消耗(?:自己|自身)?MAXHP的(\d+)%/, (m) => { fx.push({ type: "hpDrain", self: true, pct: n(m[1]) }); }); // 自己每回合扣血（持續回合取本技能的效果回合）
  take(c, /使用(?:全體)?隊友MAXHP的(\d+)%與每回合(\d+)%/, (m) => { fx.push({ type: "teamDamagePct", pct: n(m[1]) }, { type: "hpDrain", pct: n(m[2]) }); });
  take(c, /(?:HP100%時)?(?:使用|消耗)(?:自己|自身)?(?:的)?MAXHP的(\d+)%/, (m) => { fx.push({ type: "selfDamagePct", pct: n(m[1]) }); });
  take(c, /(HP100%時)?(?:使用|消耗)全體隊友MAXHP的(\d+)%/, (m) => { fx.push({ type: "teamDamagePct", pct: n(m[2]), ...(m[1] ? { cond: { hpAbove: 100 } } : {}) }); });  take(c, /使用(\d+)點HP/, (m) => { fx.push({ type: "selfDamageFlat", value: n(m[1]) }); });
  take(c, /(?:全體隊友|全體|在)?蓄力(\d+)回合後?，?/, (m) => { fx.push({ type: "chargeUp", turns: n(m[1]) }); });

  // --- 傷害（時限要比一般大魔術先比對）---
  // 消耗問題類型：傷害依消耗的屬性種類數放大（「×消耗數」寫或不寫皆同）
  take(c, /消耗問題類型（部份特殊問題類型除外），依照消耗的問題類型屬性種類數給予敵方(全體|單體)傷害（效果值：(\d+)(?:×消耗數)?）/, (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: ["self"], pct: n(m[2]), perConsume: true, ignoreReflect }); });
  // --- s5：時限／反動／特效括號／多重・斬擊括號／大魔術分段 ---
  // 時限大魔術：賦予對敵方單體／全體「N回合後（依照特殊技能的使用次數）給予X屬性傷害（效果值：A，N次以上：B）」的效果。shortcut: 使用次數在放技能當下決定，爆發時不重算
  take(c, R("賦予對敵方(單體|全體)「(\\d+)回合後(依照特殊技能的使用次數)?給予(AT)屬性傷害（效果值：(\\d+)((?:[，、]\\d+次以上：\\d+)*)）」的效果"), (m) => {
    const at = attrList(m[4]); if (at.length !== 1) return false;
    const tiers = [[0, n(m[5])], ...[...m[6].matchAll(/(\d+)次以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    fx.push({ type: "timedDamage", target: T(m[1]), after: n(m[2]), attr: at[0], pct: m[3] ? { bySsUsed: tiers } : n(m[5]) });
  });
  // 反動大魔術：傷害後自己封印 N 回合，效果值寫成 [N%] 或（效果值：N）
  take(c, R("給予敵方(全體|單體)(AT)屬性傷害，使用技能後(?:，?僅自己)?陷入封印狀態(\\d+)回合(?:\\[(\\d+)%\\]|（效果值：(\\d+)）)"), (m) => {
    fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: n(m[4] || m[5]), hits: 1, ignoreReflect }, { type: "selfSeal", turns: n(m[3]), team: false });
  });
  // 「（效果值：A，HP50%以下時：B）」＝剩餘 HP 低於門檻時效果值改成 B（總值，同詛咒時的寫法）；「HP100%時」＝HP 滿時
  take(c, R("給予敵方(全體|單體)(?:連續(\\d+)次)?(AT)屬性傷害（效果值：(\\d+)[，、]HP(\\d+)%(以上|以下)?時：(\\d+)）"), (m) => {
    fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[3]), pct: n(m[4]), hits: m[2] ? n(m[2]) : 1, ignoreReflect, alt: { cond: m[6] === "以下" ? { hpBelow: n(m[5]) } : { hpAbove: n(m[5]) }, pct: n(m[7]) } });
  });
  take(c, /[；，]?剩餘HP在(\d+)%以下時回復全體隊友的HP（效果值：(\d+)）/, (m) => { fx.push({ type: "heal", pct: n(m[2]), cond: { hpBelow: n(m[1]) } }); });
  // 多重魔術 [共N%]／[分別共N%]：N% 是每個屬性的總倍率（中量／大量等字眼只是描述，數字以括號為準）；[?%] 沒數字的不處理
  take(c, R("給予敵方單體連續(\\d+)次(?:中量|大量|少量)?(AT)屬性(?:中量|大量|少量)?傷害\\[(?:分別)?共(\\d+)%\\??\\]"), (m) => { fx.push({ type: "damage", target: "single", attrs: attrList(m[2]), pct: n(m[3]), hits: n(m[1]), ignoreReflect }); });
  take(c, R("給予敵方單體連續(\\d+)次(AT)屬性傷害，消耗(\\d+)連鎖時再加重傷害\\[(?:分別)?共(\\d+)%,(\\d+)%\\]"), (m) => { fx.push({ type: "damage", target: "single", attrs: attrList(m[2]), pct: n(m[4]), hits: n(m[1]), ignoreReflect, extra: [{ cond: { consumeChain: n(m[3]) }, value: n(m[5]) - n(m[4]) }] }); });
  // 傷害＋回復合寫：[A%,B%]＝傷害 A%、回復 B%
  take(c, R("給予敵方(全體|單體)(?:連續(\\d+)次)?(AT)屬性傷害，並回復全體隊友的HP\\[(?:各|分別共|共)?(\\d+)%,(\\d+)%\\]"), (m) => {
    fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[3]), pct: n(m[4]), hits: m[2] ? n(m[2]) : 1, ignoreReflect }, { type: "heal", pct: n(m[5]) });
  });
  // 特效大魔術 [A%,B%]：A＝一般敵人的總倍率、B＝符合屬性敵人的總倍率；實際倍率＝100%＋效果值（＋特效值），所以效果值＝A−100、特效值＝B−A
  take(c, R("給予敵方(全體|單體)(AT)屬性傷害，並給予(AT)屬性敵方特效傷害\\[(\\d+)%,(\\d+)%\\]"), (m) => {
    fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: n(m[4]) - 100, hits: 1, ignoreReflect, special: { attrs: attrList(m[3]), except: false, eff: n(m[5]) - n(m[4]) }, plus100: true });
  });
  // 斬擊大魔術：N 連擊（效果值或 [共N%]），再依照連擊數增加連鎖數（連擊數 × 屬性數，引擎在 chainPerHit 依實際連擊數加）
  take(c, R("(?:給予敵方(單體|全體)|對敵方(單體|全體)進行|對敵方(單體|全體)發動|發動)(AT)屬性的(\\d+)連擊(?:（效果值：(\\d+)）)?(?:，與自己鄰近的同屬性精靈越多時再提升連擊數（1名：(\\d+)、2名：(\\d+)）)?，再依照連擊數增加連鎖數(?:（效果值：(\\d+)）|\\[(?:分別)?共(\\d+)%\\])?"), (m) => {
    const pct = m[6] || m[9] || m[10]; if (!pct) return false;
    fx.push({ type: "damage", target: T(m[1] || m[2] || m[3] || "單體"), attrs: attrList(m[4]), pct: n(pct), hits: n(m[5]), ignoreReflect, chainPerHit: true, ...(m[7] ? { hitsByNeighbor: [n(m[7]), n(m[8])] } : {}) }); // shortcut: 鄰近同屬性增加的連擊數不改總倍率（效果值當總值平分）
  });
  // 大魔術(全體)／反動：依特殊技能使用次數、連鎖數、消耗連鎖數、任務中回答的顏色總數分段（括號內是各段的總效果值）
  take(c, R("依照(特殊技能(?:的)?使用次數|連鎖消耗數|連鎖數|回答的問題類型顏色總數量)給予敵方(全體|單體)(AT)屬性的?傷害（效果值：(\\d+)((?:[，、](?:消耗)?\\d+[^\\d：]*：\\d+)*)）"), (m) => {
    const tiers = [[0, n(m[4])], ...[...m[5].matchAll(/(\d+)[^\d：]*：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    const key = /使用次數/.test(m[1]) ? "bySsUsed" : /顏色/.test(m[1]) ? "byColorsTotal" : "byChain";
    fx.push({ type: "damage", target: T(m[2]), attrs: attrList(m[3]), pct: { [key]: tiers }, hits: 1, ignoreReflect, ...(/消耗/.test(m[1]) ? { consumeTiers: true } : {}) });
  });
  take(c, /，?任務中回答的問題類型的顏色數量為(\d+)種顏色以上時再加重傷害（效果值：(\d+)），(\d+)種顏色以上時又再加重（效果值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; (d.extra ||= []).push({ cond: { colorsTotalAtLeast: n(m[1]) }, value: n(m[2]) }, { cond: { colorsTotalAtLeast: n(m[3]) }, value: n(m[4]) }); });
  take(c, /(\d+)回合後給予敵方單體(.)屬性傷害（效果值：(\d+)）/, (m) => { fx.push({ type: "timedDamage", after: n(m[1]), attr: m[2], pct: n(m[3]) }); });
  take(c, /(?:並?在回合結束後)?再給予(.)屬性傷害(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "dot", attr: m[1], pct: n(m[3]), turns: n(m[2]) }); });
  take(c, R("(在回合結束後)?給予敵方(全體|單體)(?:連續(\\d+)次)?(AT)?(?:屬性)?傷害（效果值：(\\d+)(?:，(詛咒狀態時|若為隊長時|處於詛咒或異常狀態時)：(\\d+))?）"), (m0) => { const m = [m0[0], ...m0.slice(2)];
    const attrs = attrList(m[3]);
    const d = { type: "damage", target: T(m[1]), attrs: attrs.length ? attrs : ["self"], pct: n(m[4]), hits: m[2] ? n(m[2]) : 1, ignoreReflect };
    if (m[5]) d.alt = { cond: condOf(m[5]), pct: n(m[6]) };
    if (m0[1]) { d.atTurnEnd = true; c.note.push("回合結束後傷害（近似為當下結算）"); }
    fx.push(d);
  });
  take(c, R("給予敵方全體(AT)屬性傷害（效果值：(\\d+)，(?=並依照回答[^，]+類別的次數，再加重傷害)"), (m) => { fx.push({ type: "damage", target: "all", attrs: attrList(m[1]), pct: n(m[2]), hits: 1, ignoreReflect }); }); // 維基筆誤：停滯時光‧光輝「（效果值：100，並依照…」少了右括號
  take(c, R("給予敵方(全體|單體)[^，。；\\[]*?(AT)屬性傷害\\s*\\[各?(\\d+)%\\??\\]"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: n(m[3]), ignoreReflect }); });
  take(c, /給予敵方(全體|單體)[^，。；[]*?傷害\s*\[(\d+)%\??\]/, (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: ["self"], pct: n(m[2]), ignoreReflect }); });
  // 依照回答X類別的次數，再加重傷害（上限值：N次為M）：類別次數是任務累計，不因 SS 重置（玩家確認）；「一定次數以上再賦予…」那段另有規則
  take(c, /，?並?依照回答([^，（）]+?)類別的次數，再加重傷害（上限值：(\d+)次為?(\d+)）/, (m) => {
    const d = last(fx, "damage"), cats = catList(m[1]); if (!d || !cats) return false;
    (d.byCounter ||= []).push({ parts: cats.map((k) => ({ counter: "cat:" + k, per: 1 })), cap: n(m[2]), max: n(m[3]), noReset: true });
  });
  take(c, R("發動(AT)屬性的(\\d+)連擊（效果值：(\\d+)）(，再依照連擊數增加連鎖數)?"), (m) => {
    fx.push({ type: "damage", target: "single", attrs: attrList(m[1]), pct: n(m[3]), hits: n(m[2]), ignoreReflect });
    if (m[4]) fx.push({ type: "chainAdd", value: n(m[2]) * attrList(m[1]).length });
  });
  // 回答快才有的特效傷害（要在一般特效規則之前取走）：假設答最快，取滿階段（效果值×階段，或直接取上限值）；引擎看 assumeFastAnswer
  take(c, /[；，]?若平均回答時間越快則再給予(.)屬性敵方特效傷害（效果值：(\d+)）[（(]上限(值)?：(\d+)(階段)?[）)]/, (m) => {
    const d = last(fx, "damage"); if (!d || d.special) return false;
    d.special = { attrs: [m[1]], except: false, eff: m[5] ? n(m[2]) * n(m[4]) : n(m[4]), fast: true }; d.plus100 = true;
  });
  // s5：依連鎖數／使用次數／承受次數／AS 傷害次數分段的特效值；HP／隊長條件分段
  take(c, R("(?:並)?依照(連鎖數|特殊技能的使用次數|累計承受傷害次數|答題攻擊給予敵人傷害的次數)，?提升(?:給予|對)(AT)屬性(以外)?敵[方人]的特效傷害（效果值：(\\d+)((?:[，、]\\d+(?:ch|次)以上：\\d+)*)）"), (m) => {
    const d = last(fx, "damage"); if (!d || d.special) return false;
    const tiers = [[0, n(m[4])], ...[...m[5].matchAll(/(\d+)(?:ch|次)以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    d.special = { attrs: attrList(m[2]), except: !!m[3], eff: { [{ 連鎖數: "byChain", 特殊技能的使用次數: "bySsUsed", 累計承受傷害次數: "byHitsTaken", 答題攻擊給予敵人傷害的次數: "byAsHits" }[m[1]]]: tiers } }; d.plus100 = true;
  });
  take(c, R("並?提升給予(AT)屬性敵方的特效傷害（效果值：(\\d+)，(?:HP(\\d+)%以上時|若為隊長時)：(\\d+)）"), (m) => {
    const d = last(fx, "damage"); if (!d || d.special) return false;
    d.special = { attrs: attrList(m[1]), except: false, eff: n(m[2]), alt: { cond: m[3] ? { hpAbove: n(m[3]) } : { leader: true }, eff: n(m[4]) } }; d.plus100 = true;
  });
  // 「X屬性以外敵方特效的傷害」「敵方特效傷害」兩種筆誤寫法
  take(c, R("並?給予(AT)屬性以外的?敵方特效的?傷害（效果值：(\\d+)）"), (m) => { const d = last(fx, "damage"); if (!d) return false; d.special = { attrs: attrList(m[1]), except: true, eff: n(m[2]) }; d.plus100 = true; });
  take(c, R("並?(?:提升)?給予(AT)屬性(以外)?敵方的?特效傷害（效果值：(\\d+)）"), (m) => {
    const d = last(fx, "damage");
    if (!d) return false;
    d.special = { attrs: attrList(m[1]), except: !!m[2], eff: n(m[3]) }; d.plus100 = true;
  });
  take(c, R("並給予鄰近敵人(AT)屬性傷害（效果值：(\\d+)）"), (m) => { fx.push({ type: "damage", target: "neighbors", attrs: attrList(m[1]), pct: n(m[2]), ignoreReflect }); });
  // 詠唱多重大魔術：連擊數＝回答正確數（＝所需答對數，上限 N 階段），屬性輪流（雷、光、雷、光…），效果值是每一擊
  // shortcut: 「回答正確的回答數」用 SS 現在的所需答對數代替（放技能時剛好湊滿），之後可改成放技能前的實際充能
  take(c, R("依照回答正確的回答數輪流給予敵方(全體|單體)連續的(AT)屬性傷害（效果值：(\\d+)）(?:（上限：(\\d+)階段）)?"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: n(m[3]), hitsByK: m[4] ? n(m[4]) : 15, alternate: true, ignoreReflect }); });
  // 隊友被打 N 次，所需答對數 −M（下限 L）；引擎在 ssCd 依累計承受傷害次數換算
  take(c, /，?隊友每獲得狀態圖示(\d+)次時，減少所需答對數（減少值：(\d+)[，、]下限值：(\d+)）(?:（不會成為敵方技能「盜取」、特殊技能「技能複製」的對象）)?/, (m) => { fx.push({ type: "cdReduce", per: n(m[1]), by: n(m[2]), min: n(m[3]), counter: "icons" }); });
  take(c, /，?隊友承受傷害(\d+)次時，減少所需答對數（減少值：(\d+)，下限值：(\d+)）(?:（不會成為敵方技能「盜取」、特殊技能「技能複製」的對象）)?/, (m) => { fx.push({ type: "cdReduce", per: n(m[1]), by: n(m[2]), min: n(m[3]) }); });
  // 雙滅大魔術：自己以外的某主屬性隊友（以及「以外」的隊友）吃貫穿防禦的固定傷害（無視減傷，直接扣 HP）
  take(c, /，?並?給予自己以外的「主屬性：(.)」的全體隊友(.)屬性貫穿防禦固定(?:大量)?傷害（傷害值：(\d+)）/, (m) => { fx.push({ type: "allyFixedDmg", who: { main: m[1] }, exceptSelf: true, attr: m[2], value: n(m[3]) }); });
  take(c, /，?再給予「主屬性：(.)」以外的全體隊友(.)屬性貫穿防禦固定少量傷害（傷害值：(\d+)）/, (m) => { fx.push({ type: "allyFixedDmg", who: { main: m[1] }, not: true, attr: m[2], value: n(m[3]) }); });
  // 強化反轉（持續回合隨隊伍精靈數增加）：再賦予持續回復／減輕傷害／起死回生（效果值依序）；回合數＝基本回合＋效果值×符合的隊友數（上限 N 階段），回復等效果同一回合數
  take(c, /反轉隊伍中([＜「]主屬性：[^＞」]+[＞」])的?精靈的?屬性(\d+)回合，並提升基礎能力數值（首次發動([\d.]+)倍，(\d+)次上限值([\d.]+)倍）(?:，再賦予([^（]+?)的效果（效果值：([\d、]+)）)?，隊伍中([＜「]主屬性：[^＞」]+[＞」])的精靈越多，越提升持續回合（效果值：(\d+)）（上限：(\d+)階段）/, (m) => {
    const who = parseWho(m[1]), per = parseWho(m[8]); if (!who || !per) return false;
    const names = m[6] ? m[6].split(/[、和以及]+/) : [], vals = m[7] ? m[7].split("、").map(n) : [];
    const KIND = { 持續回復: (v, t) => ({ type: "regen", pct: v, turns: t }), 減輕傷害: (v, t) => ({ type: "teamReduce", value: v, turns: t }), 減輕全屬性傷害: (v, t) => ({ type: "teamReduce", value: v, turns: t }), 起死回生: (v, t) => ({ type: "guts", pct: v, turns: t }) };
    if (names.length !== vals.length || names.some((x) => !KIND[x])) return false;
    const t = n(m[2]), turnsPer = { who: per, value: n(m[9]), stages: n(m[10]) };
    fx.push({ type: "attrSwap", who, turns: t, first: Number(m[3]), capAt: n(m[4]), cap: Number(m[5]), turnsPer }, ...names.map((x, i) => ({ ...KIND[x](vals[i], t), turnsPer })));
  });
  // 強化反轉：指定主／複屬性的我方精靈屬性對調 N 回合，並依發動次數提升基礎能力數值（首次 A 倍，第 K 次起上限 B 倍，線性）
  take(c, /反轉隊伍中([＜「]主屬性：[^＞」]+[＞」])精靈的屬性(\d+)回合，並提升基礎能力數值（首次發動([\d.]+)倍，(\d+)次上限值([\d.]+)倍）(?:，再賦予持續回復的效果（效果值：(\d+)）|，再賦予攻擊力上升的效果（效果值：(\d+)）)?/, (m) => {
    fx.push({ type: "attrSwap", who: parseWho(m[1]), turns: n(m[2]), first: Number(m[3]), capAt: n(m[4]), cap: Number(m[5]) });
    if (m[6]) fx.push({ type: "regen", pct: n(m[6]), turns: n(m[2]) }); // shortcut: 持續回復的回合數寫成與反轉相同（原文沒寫）
    if (m[7]) fx.push({ type: "atkBuff", who: parseWho(m[1]), value: n(m[7]), turns: n(m[2]) }); // shortcut: 對象＝被反轉的精靈、回合數同反轉（原文沒寫），要精準等實戰資料
  });
  take(c, /，?隊伍中(?:精靈)?持有的屬性越多則再加重傷害（上限值：5屬性(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.extraByAttrs = n(m[1]); });
  take(c, /，?(?:單|隊伍中「純屬性：)(.)(?:屬性|」)的精靈越多則再加重傷害（上限值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.extraByPure = { attr: m[1], max: n(m[2]) }; });
  // s5：每多一隻（種）加一次效果值，上限 5 階段（引擎 perCountSum）
  take(c, /，?隊伍中持有的屬性越多，則又再提升（效果值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; (d.perCount ||= []).push({ attrs: true, eff: n(m[1]) }); });
  take(c, /，?(?:隊伍中)?(?:單屬性|純屬性)的?精靈(?:數)?越多(?:，則|，|則)?(?:又再提升|越提升)(?:特效)?(?:傷害)?（效果值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; (d.perCount ||= []).push({ who: { anyPure: true }, eff: n(m[1]) }); });
  take(c, /，?隊伍中純屬性的精靈越多則再加重傷害（效果值：(\d+)、(\d+)）(?:（上限：\d+階段）)?/, (m) => { const ds = fx.filter((f) => f.type === "damage"); if (ds.length !== 2) return false; ds.forEach((d, i) => (d.perCount ||= []).push({ who: { anyPure: true }, eff: n(m[1 + i]) })); }); // 炸裂大魔術：主目標、鄰近敵人各自加（每隻純屬性精靈一次，上限 5）
  take(c, /，?隊伍中擁有複屬性的精靈越多，越提升傷害（效果值：(\d+)）(?:（上限：\d+階段）)?(?:，亦)?/, (m) => { const d = last(fx, "damage"); if (!d) return false; (d.perCount ||= []).push({ who: { hasSub: true }, eff: n(m[1]) }); });
  // 比例削減
  take(c, /(?:依照特殊技能的使用次數)?減少敵方(單體|全體)的?HP（效果值：(\d+)(?:，(\d+)次以上：(\d+))?）/, (m) => { fx.push({ type: "ratioDamage", target: T(m[1]), pct: m[3] ? { bySsUsed: [[0, n(m[2])], [n(m[3]), n(m[4])]] } : n(m[2]) }); }); // 「依照特殊技能的使用次數…（15次以上：20）」是依 SS 使用次數分段
  take(c, /減少敵方(單體|全體)(\d+)%的?HP/, (m) => { fx.push({ type: "ratioDamage", target: T(m[1]), pct: n(m[2]) }); });
  // 「消耗N連鎖時再減少M%HP [目前血量]」：第一刀之後，對剩下的目前血量再砍一刀
  take(c, /，?消耗(\d+)連鎖時再減少(\d+)%(?:HP)?/, (m) => { const r = last(fx, "ratioDamage"); if (!r) return false; (r.extra ||= []).push({ cond: { consumeChain: n(m[1]) }, pct: n(m[2]) }); });
  // 「消耗N連鎖時無視技能反彈」：連鎖夠才無視反彈（並消耗）
  take(c, /，?並?消耗(\d+)連鎖時?無視技(?:能反彈|能反射|反)(?!再)/, (m) => { let ok = fx.some((d) => d.type === "ratioDamage"); for (const d of fx) if (d.type === "damage" && d.ignoreReflect === false) { d.ignoreReflectAt = n(m[1]); ok = true; } return ok; }); // 比例削減本來就不被反彈，所以只吃字不加欄位
  // 「消耗N連鎖時無視技能反彈再加重傷害」：反彈部分同上，後半的加重由下面的條件加成規則接
  // shortcut: 無視反彈和加重各自扣一次連鎖（原文是同一次消耗），反彈只在敵人有反彈時才扣；要精準再合併
  take(c, /，?消耗(\d+)連鎖時無視技(?:能反彈|能反射|反)再加重傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d || d.ignoreReflect !== false) return false; d.ignoreReflectAt = n(m[1]); (d.extra ||= []).push({ cond: { consumeChain: n(m[1]) }, value: n(m[2]) }); });
  // 比例削減的條件段：「再減少」＝多砍一刀（extra）；「則減少」＝換成較大的比例（alt）
  take(c, /，?(?:若)?(?:剩餘HP在(\d+)%(以下|以上)時|處於詛咒狀態時?|(\d+)連鎖時|消耗(\d+)連鎖時)(再|則)減少(\d+)%(?:HP)?/, (m) => {
    const r = last(fx, "ratioDamage"); if (!r) return false;
    const cond = m[1] ? (m[2] === "以下" ? { hpBelow: n(m[1]) } : { hpAbove: n(m[1]) }) : m[3] ? { chainAtLeast: n(m[3]) } : m[4] ? { consumeChain: n(m[4]) } : { cursed: true };
    if (m[5] === "再") (r.extra ||= []).push({ cond, pct: n(m[6]) }); else r.alt = { cond, pct: n(m[6]) };
  });
  // 咒印：敵人攻擊力下降＋回合結束比例傷害（有下限）。shortcut: 分階段的只取第一段，之後要做階段時再改
  take(c, /咒印（攻擊力下降：(\d+)%、傷害：(\d+)%，下限值：HP(\d+)%，持續回合數：(\d+)）/, (m) => { fx.push({ type: "enemyCurse", atkDown: n(m[1]), pct: n(m[2]), floor: n(m[3]), turns: n(m[4]) }); });
  take(c, /敵方(?:全體)?攻擊力下降、回合結束後給予比例傷害（效果值：(\d+)%、(\d+)%，下限值：敵人HP(\d+)%，持續回合數：(\d+)）/, (m) => { fx.push({ type: "enemyCurse", atkDown: n(m[1]), pct: n(m[2]), floor: n(m[3]), turns: n(m[4]) }); });
  take(c, /並依照特殊技能的使用次數/, () => { c.note.push("依 SS 使用次數提升（取基本值）"); });
  // 毒
  take(c, /給予敵方(全體|單體)毒攻擊傷害(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "enemyPoison", target: T(m[1]), value: n(m[3]), turns: n(m[2]) }); });
  take(c, /給予敵方(全體|單體)(?:少量|中量|大量)?毒攻擊傷害(\d+)回合\s*\[每回合\s*(\d+)\s*\??\]/, (m) => { fx.push({ type: "enemyPoison", target: T(m[1]), value: n(m[3]), turns: n(m[2]) }); });
  // 弱化
  take(c, /再?使敵方(?:對(.)屬性的)?防禦力弱化(\d+)回合（效果值：(\d+)/, (m) => { fx.push({ type: "attrWeaken", attr: m[1] || "all", value: n(m[3]), turns: n(m[2]) }); });
  take(c, /再?賦予(?:敵方)?(?:全體)?(.)屬性弱化的效果(\d+)回合（(?:效果值：)?(\d+)）/, (m) => { fx.push({ type: "attrWeaken", attr: m[1], value: n(m[3]), turns: n(m[2]) }); });
  // s5：「若給予最後一擊／致命傷害，則連鎖數再增加N」「再賦予增加連鎖數的效果（效果值：N）」＝擊殺才加（要比無條件的增加連鎖數先比對）
  take(c, /[；，]?若(?:此傷害成功擊倒敵人|給予敵方(?:致命傷害|最後一擊))(?:則|，)?(?:再賦予增加連鎖數的效果（效果值：(\d+)）|連鎖數再?增加(\d+)|連鎖數加(\d+))/, (m) => { fx.push({ type: "chainPerKill", value: n(m[1] || m[2] || m[3]) }); });
  take(c, /，?再依照給予敵方致命傷害的次數賦予增加連鎖數的效果（效果值：(\d+)）/, (m) => { fx.push({ type: "chainPerKill", value: n(m[1]) }); });
  take(c, /，?再依照給予敵方致命傷害的次數回復全體隊友的HP（效果值：(\d+)）（上限：(\d+)階段）(?:（並不會因使用特殊技能而重置次數）)?/, (m) => { fx.push({ type: "healPerKill", pct: n(m[1]), max: n(m[2]) }); }); // shortcut: 次數只算這一次發動的擊殺（「不會因使用特殊技能重置」的累計次數未模擬），要累計時再改
  take(c, /再?依照給[予於]敵方(?:致命傷害|最後一擊)的次數增加?(\d+)?連鎖數(?:加)?(\d+)?(?:（效果值：(\d+)）(?:（上限：(\d+)階段）)?)?/, (m) => { fx.push({ type: "chainPerKill", value: n(m[3] || m[1] || m[2] || 1), ...(m[4] ? { max: n(m[4]) } : {}) }); });
  take(c, /(?:賦予)?(?:(?:增加|提升)連鎖數的效果（效果值：(\d+)）|(?:增加)?連鎖數(?:加)?(\d+)(?:次)?的效果)|追加連鎖數(\d+)/, (m) => { fx.push({ type: "chainAdd", value: n(m[1] || m[2] || m[3]) }); });
  take(c, /賦予連鎖數減(\d+)的效果/, (m) => { fx.push({ type: "chainAdd", value: -n(m[1]) }); });
  // 防禦連鎖（SS 類型）：保護連鎖數 N 回合＝敵方連鎖解除／減少連鎖／連鎖數封印無效，答錯連鎖也不減半；「消耗 K 連鎖時又再保護／追加 M 回合」＝多 M 回合。shortcut: 「不適用隊友技能發動的連鎖效果」沒分來源；「HP 在 20% 以下時改保護 M 回合」（毛絨絨）、「複屬性封印／轉換狀態」沒建模，留在 rest
  take(c, /保護連鎖數(\d+)回合，剩餘HP在(\d+)%以下時不會消耗HP，保護連鎖數(\d+)回合/, (m) => { const d = last(fx, "teamDamagePct"); if (!d) return false; d.cond = { hpAbove: n(m[2]) }; fx.unshift({ type: "chainProtect", turns: n(m[1]), cond: { hpAbove: n(m[2]) } }, { type: "chainProtect", turns: n(m[3]), cond: { hpBelow: n(m[2]) } }); }); // 毛絨絨：HP 在 N% 以下不消耗 HP、改保護 M 回合。保護放在扣血前面（用扣血前的 HP 判斷）；shortcut: 剛好 N% 時兩邊都算
  take(c, /保護連鎖數(\d+)回合[，、]?消耗(\d+)連鎖時又再(?:保護|追加)(\d+)回合/, (m) => { fx.push({ type: "chainProtect", turns: n(m[1]), extra: [{ cond: { consumeChain: n(m[2]) }, turns: n(m[3]) }] }); });
  take(c, /保護連鎖數(\d+)回合/, (m) => { fx.push({ type: "chainProtect", turns: n(m[1]) }); });
  // 逆襲大魔術：依擊殺數給全體隊友技能充填
  take(c, /，?再?依照給予敵[方人](?:致命傷害|最後一擊)的次數賦予(全體隊友|自己)(?:（包含自己）)?技能充填的?效果（效果值：(\d+)）(?:（上限：(\d+)階段）)?(?:（技能充填的效果，在使用特殊技能前不會重複）)?/, (m) => { fx.push({ type: "chargePerKill", value: n(m[2]), max: m[3] ? n(m[3]) : 99, ...(m[1] === "自己" ? { self: true } : {}) }); });

  // --- 我方 ---
  // 強化傷害（舊版 [+X%] 寫法、幅度詞）：X 後的 ? 只是維基不確定；[+?%]（沒數字）與「持續?回合」不吃
  // shortcut: 「N連鎖時又再提升M回合」當成加成（效果值累加），回合比原本長就延長到 M（也可能是獨立一層），要查實測再改
  const AMT = "(?:特大幅|超絕大幅|極大幅|巨幅|大幅|中幅|小幅)?";
  const chainUp = (b, cond, turns) => { if (turns > b.turns) b.upgrade = { cond, addTurns: turns - b.turns }; };
  take(c, R(AMT + "提升(?:(AT)屬性)?(?:全體)?隊友的攻擊力(\\d+)回合，(\\d+)連鎖時又再提升(\\d+)回合\\s*\\[\\+(\\d+)%\\??,\\s*\\+(\\d+)%\\??\\]"), (m) => {
    const cond = { chainAtLeast: n(m[3]) }, b = { type: "atkBuff", value: n(m[5]), turns: n(m[2]), extra: [{ cond, value: n(m[6]) - n(m[5]) }], ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) };
    chainUp(b, cond, n(m[4])); fx.push(b);
  });
  take(c, R(AMT + "提升(?:(AT)屬性)?(?:全體)?隊友的攻擊力(\\d+)回合\\s*\\[\\+(\\d+)%\\s*\\??\\]"), (m) => { fx.push({ type: "atkBuff", value: n(m[3]), turns: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, R(AMT + "提升(?:(AT)屬性)?(?:全體)?隊友的攻擊力\\s*\\[\\+(\\d+)%\\s*\\??,\\s*持續(\\d+)回合\\??\\]"), (m) => { fx.push({ type: "atkBuff", value: n(m[2]), turns: n(m[3]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, R("提升(\\d+)回合(AT)屬性隊友的攻擊力（效果值：(\\d+)）"), (m) => { fx.push({ type: "atkBuff", value: n(m[3]), turns: n(m[1]), filter: { attrs: attrList(m[2]) } }); });
  const SELF = "(?:以宛如戰神之式)?(?:提升自己的攻擊力|提高自身力量|使自己擁有開拓命運的力量)";
  take(c, new RegExp(AMT + SELF + "(\\d+)回合，自身處於(中毒|屬性弱化|詛咒或異常|詛咒)狀態時又再提升\\s*\\[\\+(\\d+)%\\??,\\s*\\+(\\d+)%\\??\\]"), (m) => {
    fx.push({ type: "atkBuff", self: true, value: n(m[3]), turns: n(m[1]), extra: [{ cond: condOf(m[2]), value: n(m[4]) - n(m[3]) }] });
  });
  take(c, new RegExp(AMT + SELF + "(\\d+)回合\\s*\\[\\+(\\d+)%\\s*\\??\\]"), (m) => { fx.push({ type: "atkBuff", self: true, value: n(m[2]), turns: n(m[1]) }); });
  take(c, new RegExp(AMT + SELF + "(\\d+)回合（效果值：(\\d+)）"), (m) => { fx.push({ type: "atkBuff", self: true, value: n(m[2]), turns: n(m[1]) }); });
  take(c, /賦予(\d+)回合內提升自身傷害的效果（效果值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", self: true, value: n(m[2]), turns: n(m[1]) }); });
  // AS 強化領域：N 回合內全體隊友答題攻擊（指定屬性）的效果值 +V，並依任務累計數字再提升到上限值
  // shortcut: 「X屬性傷害」當成屬性為 X 的隊友的答題攻擊（引擎 filter.attrs）；上限值當成「效果值＋累計加成」的總上限（加成＝上限值−效果值，線性）；「發動技能時再依回答類別次數提升上限」不模擬
  take(c, R("，?(?:消耗(全體)?隊友MAXHP的(\\d+)%，)?(?:減少(\\d+)連鎖，)?賦予領域，?提升全體隊友(?:以(?:任務中的解答)?答題攻擊時|以任務中的解答攻擊時|答題攻擊所)給予的(AT)屬性傷害(?:效果值)?的效果(\\d+)回合（效果值：(\\d+)）"), (m) => {
    if (m[2]) fx.push({ type: "teamDamagePct", pct: n(m[2]) });
    if (m[3]) fx.push({ type: "chainAdd", value: -n(m[3]) });
    fx.push({ type: "atkBuff", value: n(m[6]), turns: n(m[5]), filter: { attrs: attrList(m[4]) }, field: true });
  });
  const ASC = { 累計承受傷害次數: "hitsTaken", 累積承受傷害次數: "hitsTaken", 累積承受傷害量: "damageTaken", 累積承受傷害值: "damageTaken", 累積回復量: "healed", 答題攻擊所給予的傷害次數: "asHits", 解答所給予的傷害次數: "asHits", 給予敵人傷害的次數: "asHits", 隊友獲得狀態圖示的次數: "statusIcons" };
  take(c, /，?[並且]依照(?:任務中的)?(累計承受傷害次數|累積承受傷害次數|累積承受傷害[量值]|累積回復量|答題攻擊所給予的傷害次數|解答所給予的傷害次數|給予敵人傷害的次數|隊友獲得狀態圖示的次數)再提升效果值（上限值：(?:給予傷害)?(\d+)(次|萬傷害|萬回復)(\d+)）/, (m) => {
    const b = last(fx, "atkBuff"); if (!b || !b.filter) return false;
    (b.byCounter ||= []).push({ counter: ASC[m[1].replace(/[值量]$/, (x) => (m[1].includes("傷害") ? "量" : x))] || ASC[m[1]], cap: n(m[2]) * (m[3] === "次" ? 1 : 1e4), max: n(m[4]) - b.value });
  });
  // 連鎖強擊：指定的隊友答題攻擊給予傷害時，賦予增加連鎖數 N 回合；1 回合內累計增加 K 以上則持續回合 +1
  // 「單一隊友」（one:true）：施放時選一位符合的隊友（手順 1PSS→3 指定；沒指定＝自己優先，否則最左，玩家確認；引擎 pickOne）。「全體隊友中」＝符合的都吃
  take(c, R("(全體隊友中|單一隊友中|單一隊友)?(?:(單.屬性|(?:AT)屬性|[「＜][^」＞]+[」＞]|擁有複屬性)的(?:精靈|隊友))?於「?任務中解答給予傷害時，賦予增加連鎖數的效果」?(\\d+)回合（效果值：(\\d+)）(?:，此技能效果在1回合內達成增加連鎖數(\\d+)以上時，持續回合數增加(\\d+))?"), (m) => {
    const w = m[2], a = w && attrList(w.replace(/^單/, "").replace(/屬性$/, ""));
    const who = !w ? undefined : /^單/.test(w) ? { pure: w[1] } : /^擁有複屬性/.test(w) ? { hasSub: true } : /^[「＜]/.test(w) ? parseWho(w) : a.length === 1 ? { main: a[0], sub: "any" } : { or: a.map((x) => ({ main: x, sub: "any" })) };
    if (w && !who) return false;
    fx.push({ type: "chainOnHit", ...(who ? { who } : {}), turns: n(m[3]), value: n(m[4]), ...(m[5] ? { extendAt: n(m[5]), extendBy: n(m[6]) } : {}), ...(/^單一/.test(m[1] || "") ? { one: true } : {}) });
  });
  // 爆裂連鎖：答題攻擊給予敵方最後一擊（每次 +K）、一次給予 X 萬以上傷害（每次 +M）→ 增加連鎖數。沿用 chainOnHit（value 0），引擎看 asKills／big 計數的差；X 只有 10／15／20／25 萬有計數
  // shortcut: 「處於詛咒或異常狀態則為 Y 萬以上」用 bigAbn；「本技能發動時…會再提升增加連鎖數的數值」等附加段沒做（留 rest，partial）；每題算一次增量，不看是哪一擊
  take(c, R("在(\\d+)回合之內，(?:僅)?賦予(?:隊伍中(「[^」]+」)的(全體|單一)隊友|隊伍中的(單一)隊友|自己與鄰近(「[^」]+」)?隊友|(自己)|(「[^」]+」)的左方相鄰隊友)(?:依照)?「?(?:依照)?(?:在)?(?:任務中)?(?:解答|答題攻擊)?給予敵方最後一擊的次數（每達一次\\+(\\d+)），(?:或|以及)一次給予(\\d+)萬以上傷害的次數(?:（本技能發動時處於詛咒或異常狀態則為(\\d+)萬以上傷害）)?（每達一次\\+(\\d+)）」?增加連鎖數」?(?:的)?效果(?:，此技能效果在1回合內達成增加連鎖數(\\d+)以上時，持續回合數增加(\\d+))?(?:，本技能發動時，(?:處於HP(\\d+)%以上會再|再依照(?:隊伍中)?(傳奇型態|「[^」]+」)的精靈數)提升增加連鎖數的數值（效果值：(\\d+)、(\\d+)）(?:（上限：(\\d+)階段）)?)?(?:，本技能發動時，(\\d+)連鎖以上再提升增加連鎖數的數值（效果值：(\\d+)、(\\d+)），(\\d+)連鎖時又再提升增加連鎖數的數值（效果值：(\\d+)、(\\d+)）)?"), (m) => {
    const wr = m[2] || m[5] || m[7], who = wr ? parseWho(wr) : undefined, ok = (x) => [10, 13, 15, 20, 25].includes(n(x));
    const per = m[15] && (m[15] === "傳奇型態" ? { legend: true } : parseWho(m[15]));
    if ((wr && !who) || !ok(m[9]) || (m[10] && !ok(m[10])) || (m[15] && (!per || /‧/.test(m[15])))) return false;
    fx.push({ type: "chainOnHit", ...(who ? { who } : {}), turns: n(m[1]), kill: n(m[8]), big: { min: n(m[9]) * 1e4, v: n(m[11]) }, ...(m[10] ? { bigAbn: n(m[10]) * 1e4 } : {}), ...(m[12] ? { extendAt: n(m[12]), extendBy: n(m[13]) } : {}), ...(m[14] ? { riderHp: { pct: n(m[14]), kill: n(m[16]), big: n(m[17]) } } : per ? { riderPer: { who: per, kill: n(m[16]), big: n(m[17]), max: n(m[18] || 5) } } : {}), ...(m[19] ? { riders: [{ cond: { chainAtLeast: n(m[19]) }, kill: n(m[20]), big: n(m[21]) }, { cond: { chainAtLeast: n(m[22]) }, kill: n(m[23]), big: n(m[24]) }] } : {}), scope: m[3] === "全體" ? "team" : m[3] || m[4] ? "one" : m[6] ? "self" : m[7] ? "left" : "selfNeighbors" });
  });
  take(c, /，?本技能發動時，若攻擊力能力數值在(\d+)以上，會再提升增加連鎖數的數值（效果值：(\d+)、(\d+)）/, (m) => { const b = last(fx, "chainOnHit"); if (!b) return false; (b.riders ||= []).push({ cond: { atkAtLeast: n(m[1]) }, kill: n(m[2]), big: n(m[3]) }); });
  // 提升能力數值（全體）：減少某項、提升另一項（上限值）；基本值之後才出現的條件加成（詛咒、HP 低）要先看到句尾的上限值
  take(c, /減少全體隊友(\d+)(HP|攻擊力)，並?提升(?:全體隊友)?(\d+)(HP|攻擊力)（上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", atk: m[2] === "攻擊力" ? -n(m[1]) : n(m[3]), hp: m[2] === "HP" ? -n(m[1]) : n(m[3]), cap: n(m[5]) }); });
  take(c, R("(?:賦予|給予)(?:(AT)屬性)?全體隊友攻擊力(?:能力數值)?(?:提升|下降)(?:與|和)?HP(?:能力數值)?(?:提升|下降)的效果（攻擊力：(-?\\d+)，HP：(-?\\d+)，上限值：(\\d+)）(?:（詛咒狀態時：(-?\\d+)，(-?\\d+)，(\\d+)）)?"), (m) => {
    fx.push({ type: "statUp", atk: n(m[2]), hp: n(m[3]), cap: n(m[4]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}), ...(m[5] ? { extra: [{ cond: { cursed: true }, atk: n(m[5]) - n(m[2]), hp: n(m[6]) - n(m[3]), capAdd: n(m[7]) - n(m[4]) }] } : {}) });
  });
  take(c, /賦予全體隊友提升能力數值的效果（攻擊力：(\d+)，HP：(\d+)）（上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", atk: n(m[1]), hp: n(m[2]), cap: n(m[3]) }); });
  take(c, /提升全體隊友(\d+)(攻擊力和HP|HP|攻擊力)(?=(?:[^（；。]|（效果值：\d+）)*?(?:詛咒狀態時|剩餘HP在\d+%以下時)[^（；。]*（上限值：(\d+)）)/, (m) => {
    // 先看句尾的上限值，所以這裡抓不到：cap 由下面的條件段補
    fx.push({ type: "statUp", value: n(m[1]), ...(m[2] === "HP" ? { only: "hp" } : m[2] === "攻擊力" ? { only: "atk" } : {}), pendingCap: true });
  });
  // 融合強化：依隊伍屬性數放大（ATTR_SCALE），EX-AS（傳奇型態）精靈數另算
  const FPRE = "(?:且)?(?:當)?隊伍中(?:精靈)?持有的屬性越多(?:或EX-AS的精靈越多)?，(?:提升全體隊友越多攻擊力和HP的能力數值|賦予全體隊友提升能力數值的效果|全體隊友的能力數值就提升越多)";
  take(c, new RegExp(FPRE + "（上限值：(?:5屬性時?)?(\\d+)、(\\d+)）(?:，EX-AS的精靈越多又再提升（效果值：(\\d+)）（上限：(\\d+)[階段]+）)?"), (m) => {
    fx.push({ type: "statUp", atk: n(m[1]), hp: n(m[2]), scale: "attrs" });
    if (m[3]) fx.push({ type: "statUp", per: n(m[3]), scale: "perCount", perWho: { legend: true }, stages: n(m[4]) });
  });
  take(c, new RegExp(FPRE + "((?:（EX-AS為\\d隻(?:以上)?的上限值：5屬性\\d+、\\d+）)+)"), (m) => { fx.push({ type: "statUp", byLegend: [...m[1].matchAll(/上限值：5屬性(\d+)、/g)].map((x) => n(x[1])), scale: "attrs" }); });
  take(c, new RegExp(FPRE + "（5屬性時攻擊力：(\\d+)[，、]HP：(\\d+)(?:，上限值：\\d+)?）(?:（5屬性時上限值：\\d+）)?"), (m) => { fx.push({ type: "statUp", atk: n(m[1]), hp: n(m[2]), scale: "attrs" }); });
  take(c, /隊伍中精靈持有的屬性越多，(?:提升)?全體隊友(?:造成的)?傷害強化越多(\d+)回合（上限值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", value: n(m[2]), scale: "attrs", turns: n(m[1]) }); });
  take(c, /當隊伍中持有的屬性越多，賦予全體隊友提升傷害的效果（上限值：(\d+)[，、]持續回合數：(\d+)），?並?提升能力數值的效果（(?:上限值：5屬性(\d+)、(\d+)|5屬性時攻擊力：(\d+)，HP：(\d+)，上限值：\d+)）/, (m) => {
    fx.push({ type: "atkBuff", value: n(m[1]), scale: "attrs", turns: n(m[2]) }, { type: "statUp", atk: n(m[3] || m[5]), hp: n(m[4] || m[6]), scale: "attrs" });
  });
  take(c, /，?並?永續提升攻擊力(和HP)?的能力數值（上限值：(?:5屬性)?(\d+)(?:、(\d+))?）/, (m) => { if (last(fx, "atkBuff")?.scale !== "attrs") return false; fx.push({ type: "statUp", atk: n(m[2]), hp: m[1] ? n(m[3] || m[2]) : 0, scale: "attrs" }); });
  take(c, /，?(?:傳奇型態|EX-AS)的精靈越多又再提升（效果值：(\d+)）（上限：(\d+)[階段]+）/, (m) => { const b = last(fx, "statUp"); if (!b) return false; fx.push({ type: "statUp", per: n(m[1]), scale: "perCount", perWho: { legend: true }, stages: n(m[2]), ...(b.hp === 0 ? { only: "atk" } : {}) }); });
  take(c, /(?:(?<!並)完全回復(?:其他)?(?:全體)?隊友的?HP|回復(?:其他)?(?:全體)?隊友(?:的)?全部HP)/, () => { fx.push({ type: "heal", pct: 100 }); });
  take(c, /[，；]?消耗(\d+)連鎖時又再回復全體隊友的HP（效果值：(\d+)）/, (m) => { fx.push({ type: "heal", pct: 0, extra: [{ cond: { consumeChain: n(m[1]) }, value: n(m[2]) }] }); }); // 平時只回復異常，消耗連鎖才回血
  take(c, R("回復(?:(AT)屬性)?(?:全體)?隊友的?[^，。；（\\[]{0,4}HP（效果值：(\\d+)）"), (m) => { fx.push({ type: "heal", pct: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /並?回復(?:全體)?隊友(\d+)%HP/, (m) => { fx.push({ type: "heal", pct: n(m[1]) }); });
  take(c, /並?回復HP（效果值：(\d+)）/, (m) => { fx.push({ type: "heal", pct: n(m[1]) }); });
  take(c, R("回復(?:(AT)屬性)?(?:全體)?隊友[^，。；\\[]{0,6}HP\\s*\\[(\\d+)%\\s*\\??\\]"), (m) => { fx.push({ type: "heal", pct: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  // 強化精靈（持續回復系）：「逐漸／持續回復全體隊友的HPN回合，並賦予起死回生、強化傷害的效果（效果值：20、20、350）」＝第一個效果值是每回合回復%，其後依序對應名稱；括號只有一個數字＝只有回復
  // 強化傷害／提升傷害 ＝ 攻擊力提升（atkBuff，同「賦予…提升傷害的效果」）。shortcut: 回合數取回復那句的 N 回合，各效果不分開算
  const SPK = { 起死回生: "guts", 強化傷害: "atk", 提升傷害: "atk", 提升攻擊力: "atk", 減輕傷害: "reduce", 減輕全屬性傷害: "reduce" };
  const spFx = (k, v, t) => (k === "guts" ? { type: "guts", pct: v, turns: t } : k === "atk" ? { type: "atkBuff", value: v, turns: t } : { type: "teamReduce", value: v, turns: t });
  take(c, /(?<!賦予|又)(?:逐漸回復|持續回復)全體隊友的HP(?:(\d+)回合)?([^（；。]*?)(?:的效果)?（效果值：([\d、]+)）(?!，?\s*(?:\d+連鎖時又)?逐漸回復)/, (m) => {
    const names = [...m[2].matchAll(/起死回生|強化傷害|提升傷害|提升(?:隊友的)?攻擊力|減輕(?:全屬性)?傷害/g)].map((x) => x[0].replace("隊友的", ""));
    const left = m[2].replace(/起死回生|強化傷害|提升傷害|提升(?:隊友的)?攻擊力|減輕(?:全屬性)?傷害|\d+回合|[並賦予，、以及和又再的效果]/g, "");
    const t = m[1] ? n(m[1]) : (m[2].match(/(\d+)回合/) || [])[1], v = m[3].split("、").map(n);
    if (left || !t || v.length !== names.length + 1) return false;
    fx.push({ type: "regen", pct: v[0], turns: n(t) }, ...names.map((k, i) => spFx(SPK[k], v[i + 1], n(t))));
  });
  take(c, /賦予自己提升傷害的效果(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", value: n(m[2]), turns: n(m[1]), self: true }); });
  take(c, /賦予全體隊友的?((?:(?:持續回復|減輕全屬性傷害|起死回生|異常狀態(?:攻擊)?失效|提升傷害|強化傷害|提升攻擊力)[、和及]?)+)的效果(\d+)回合（效果值：([\d、]+)）/, (m) => {
    const names = m[1].split(/[、和及]/).filter(Boolean), v = m[3].split("、").map(n), t = n(m[2]), valued = names.filter((k) => !/失效/.test(k));
    if (valued.length !== v.length) return false;
    valued.forEach((k, i) => fx.push(k === "持續回復" ? { type: "regen", pct: v[i], turns: t } : spFx(SPK[k], v[i], t)));
    if (names.length > valued.length) c.note.push("異常狀態攻擊失效（未模擬）");
  });
  take(c, /逐漸回復全體隊友的HP(\d+)回合，並減輕傷害(?:（發動中無法行動）)?\s*\[(\d+)%,\s*(\d+)%\]/, (m) => { fx.push({ type: "regen", pct: n(m[2]), turns: n(m[1]) }, { type: "teamReduce", value: n(m[3]), turns: n(m[1]) }); });
  take(c, /提升隊友的攻擊力(\d+)回合，並減輕傷害（效果值：(\d+)、(\d+)）/, (m) => { fx.push({ type: "atkBuff", value: n(m[2]), turns: n(m[1]) }, { type: "teamReduce", value: n(m[3]), turns: n(m[1]) }); });
  take(c, /減輕敵方給予全體隊友的傷害(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "teamReduce", value: n(m[2]), turns: n(m[1]) }); });
  take(c, /提升隊友的攻擊力(\d+)回合，並減輕傷害(?:（發動中無法行動）)?\s*\[\+(\d+)%,\s*(\d+)%\]/, (m) => { fx.push({ type: "atkBuff", value: n(m[2]), turns: n(m[1]) }, { type: "teamReduce", value: n(m[3]), turns: n(m[1]) }); });
  take(c, /逐漸回復全體隊友的HP(\d+)回合，並減輕傷害，(?:同時|又再)提升攻擊力（效果值：(\d+)、(\d+)、(\d+)）(?=[(（]發動中無法行動[)）])/, (m) => { fx.push({ type: "regen", pct: n(m[2]), turns: n(m[1]) }, { type: "teamReduce", value: n(m[3]), turns: n(m[1]) }, { type: "atkBuff", value: n(m[4]), turns: n(m[1]) }); });
  take(c, /[，；]?(?:並|又再|再|在)(?:賦予)?提升(\d+)攻擊力和(\d+)?HP(?:的效果)?（上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", atk: n(m[1]), hp: n(m[2] || m[1]), cap: n(m[3]) }); });
  take(c, /[，；]?[再在]賦予提升(?:能力數值的效果（攻擊力＆HP：(\d+)，上限值：(\d+)）|攻擊力能力數值提升的效果（效果值：(\d+)、上限：(\d+)）)/, (m) => { fx.push({ type: "statUp", atk: n(m[1] || m[3]), hp: m[1] ? n(m[1]) : 0, cap: n(m[2] || m[4]) }); });
  take(c, /[，；]?(?:同時|又再|並)使敵方的異常狀態攻擊失效/, () => { c.note.push("異常狀態攻擊失效（未模擬）"); }); // shortcut: 敵方的異常狀態攻擊不模擬阻擋，要精準再加「我方異常免疫」旗標
  // 「（效果值：15），20連鎖時又逐漸回復…5回合（效果值：10）」＝另一層持續回復（疊加，stack）；括號寫法 [每回合15%,25%] 25＝兩層相加（要在一般持續回復之前，免得被當成覆蓋）
  take(c, /，?(?:(\d+)連鎖時|剩餘HP在(\d+)%以下時)又逐漸回復(?:全體隊友的)?HP(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "regen", pct: n(m[4]), turns: n(m[3]), stack: true, cond: m[1] ? { chainAtLeast: n(m[1]) } : { hpBelow: n(m[2]) } }); });
  take(c, /逐漸回復全體隊友的HP(\d+)回合，(?:消耗(\d+)連鎖|剩餘HP在(\d+)%以下)時回復更多\s*\[每回合\s*(\d+)%\s*,\s*(\d+)%\s*\??\]/, (m) => { fx.push({ type: "regen", pct: n(m[4]), turns: n(m[1]), extra: [{ cond: m[2] ? { consumeChain: n(m[2]) } : { hpBelow: n(m[3]) }, value: n(m[5]) - n(m[4]) }] }); });
  take(c, /逐漸回復全體隊友的HP(\d+)回合並提升攻擊力（效果值：(\d+)、(\d+)）/, (m) => { fx.push({ type: "regen", pct: n(m[2]), turns: n(m[1]) }, { type: "atkBuff", value: n(m[3]), turns: n(m[1]) }); });
  take(c, /逐漸回復全體隊友的HP(\d+)回合，(\d+)連鎖時又逐漸回復全體隊友的HP(\d+)回合\s*\[每回合\s*(\d+)%\s*,\s*(\d+)%\s*\??\]/, (m) => { fx.push({ type: "regen", pct: n(m[4]), turns: n(m[1]) }, { type: "regen", pct: n(m[5]) - n(m[4]), turns: n(m[3]), stack: true, cond: { chainAtLeast: n(m[2]) } }); });
  take(c, /賦予全體隊友持續回復和減輕全屬性傷害的效果(\d+)回合（效果值：(\d+)、(\d+)）/, (m) => { fx.push({ type: "regen", pct: n(m[2]), turns: n(m[1]) }, { type: "teamReduce", value: n(m[3]), turns: n(m[1]) }); });
  take(c, /，?並?賦予提升攻擊力和HP各(\d+)的效果（上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", value: n(m[1]), cap: n(m[2]) }); });
  take(c, /逐漸回復全體隊友的HP(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "regen", pct: n(m[2]), turns: n(m[1]) }); });
  take(c, /逐漸回復全體隊友的HP(\d+)回合\s*\[每回合\s*(\d+)%\s*\??\]/, (m) => { fx.push({ type: "regen", pct: n(m[2]), turns: n(m[1]) }); });
  take(c, /使全體隊友縮短發動特殊技能回合數（效果值：(\d+)(?:，[^）]*)?）/, (m) => { fx.push({ type: "chargeTeam", value: n(m[1]) }); });
  take(c, /使全體隊友縮短發動特殊技能回合數(\d+)回合/, (m) => { fx.push({ type: "chargeTeam", value: n(m[1]) }); });
  take(c, /賦予(?:全體隊友)?(?:（包含自己）)?技能充填(?:的)?效果（效果值：(\d+)）/, (m) => { fx.push({ type: "chargeTeam", value: n(m[1]) }); });
  take(c, /[賦給]予(?:自己|自身)技能充填的效果（效果值：(\d+)）/, (m) => { fx.push({ type: "chargeSelf", value: n(m[1]) }); });
  take(c, /，?並?賦予鄰近隊友技能充填效果（效果值：(\d+)）/, (m) => { fx.push({ type: "chargeNeighbors", value: n(m[1]) }); });
  take(c, /賦予兩側隊友技能充填的效果（效果值：(\d+)）/,(m) => { fx.push({ type: "chargeNeighbors", value: n(m[1]) }); });
  take(c, R("提升(AT)屬性單一隊友的攻擊力(\\d+)回合（效果值：(\\d+)）"), (m) => { fx.push({ type: "atkBuff", value: n(m[3]), turns: n(m[2]), filter: { attrs: attrList(m[1]) }, to: "one" }); }); // 單一隊友：選一位符合屬性的（pickOne）
  take(c, R("提升(?:(AT)屬性)?(?:全體)?隊友的攻擊力(\\d+)回合（效果值：(\\d+)(?:，[^）]*)?）"),(m) => { fx.push({ type: "atkBuff", value: n(m[3]), turns: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /賦予(?:全體隊友提升|提升全體隊友)(?:攻擊力|傷害)的效果(\d+)回合（效果值：(\d+)(?:，[^）]*)?）/, (m) => { fx.push({ type: "atkBuff", value: n(m[2]), turns: n(m[1]) }); });
  take(c, /提升隊友的攻擊力(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", value: n(m[2]), turns: n(m[1]) }); });
  take(c, /提升(?:自己的)?攻擊力(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", self: true, value: n(m[2]), turns: n(m[1]) }); });
  take(c, /，?(?<!消耗)(\d+)連鎖(?:以上)?時又再提升(並將效果延長)?(\d+)回合（效果值：(\d+)）/, (m) => {
    const b = last(fx, "atkBuff"); if (!b) return false;
    const cond = { chainAtLeast: n(m[1]) };
    (b.extra ||= []).push({ cond, value: n(m[4]) }); chainUp(b, cond, m[2] ? b.turns + n(m[3]) : n(m[3]));
  });
  take(c, /，?並再額外延長效果時間(\d+)回合/, (m) => { const b = last(fx, "atkBuff"); const x = b?.extra?.at(-1); if (!x) return false; b.upgrade = { cond: x.cond, addTurns: n(m[1]) }; });
  // 隊伍中單屬性／持有的屬性／某組合／傳奇型態的精靈越多又再提升（每隻一次，上限 5；同 AS 的 perCount）
  const PC = (who, eff) => { const b = last(fx, "atkBuff"); if (!b) return false; (b.perCount ||= []).push({ ...who, eff: n(eff) }); };
  take(c, /，?隊伍中(?:單屬性|純屬性)的精靈(?:數)?越多(?:，則|則)?又再提升（效果值：(\d+)）(?:（上限[：值]*\d+階段）)?/, (m) => PC({ who: { anyPure: true } }, m[1]));
  take(c, /，?隊伍中持有的屬性越多，?則?又再提升（效果值：(\d+)）(?:（上限[：值]*\d+階段）)?/, (m) => PC({ attrs: true }, m[1]));
  take(c, /[；，]?依照傳奇型態的精靈數又再提升（效果值：(\d+)）/, (m) => PC({ who: { legend: true } }, m[1]));
  // 犧牲連鎖強化：每回合消耗 N 連鎖，強化持續到回合數結束（只接句首；「N連鎖以上時每回合消耗…」的升級段未處理）
  take(c, /^每回合消耗(\d+)連鎖，?/, (m) => { const b = last(fx, "atkBuff"); if (!b) return false; b.drain = n(m[1]); });
  take(c, R("複屬性為(AT)屬性(以外)?時(?:又再|更加|則再進一步)提升(?:效果值)?（效果值：(\\d+)）"), (m) => { const b = last(fx, "atkBuff"); if (!b || b.subBonus) return false; const a = attrList(m[1]); b.subBonus = { ...(a.length === 1 ? { attr: a[0] } : { attrs: a }), except: !!m[2], value: n(m[3]) }; });
  take(c, /[，；]?擁有複屬性的精靈又再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "atkBuff"); if (!b || b.subBonus) return false; b.subBonus = { any: true, value: n(m[1]) }; });
  take(c, /，?複屬性為(.)屬性(以外)?時回復更多（效果值：(\d+)）/, (m) => { const h = last(fx, "heal"); if (!h) return false; h.subBonus = { attr: m[1], except: !!m[2], value: n(m[3]) }; });
  take(c, /，?隊友給予敵方最後一擊時又再提升(?:效果值)?（效果值：(\d+)[；，、]上限值：(\d+)）/, (m) => { const b = last(fx, "atkBuff"); if (!b) return false; b.perKill = { value: n(m[1]), cap: n(m[2]) }; });
  // 任務累積回復量（不重置）→ 強化攻擊線性再提升；解答給予傷害（每題 +N，上限＝總值上限）
  take(c, /，?任務中的累積回復量越多則又再提升（上限值：(\d+)萬回復(\d+)）/, (m) => { const b = last(fx, "atkBuff"); if (!b) return false; (b.byCounter ||= []).push({ counter: "healed", cap: n(m[1]) * 1e4, max: n(m[2]) }); });
  // 「（效果值：350），累積承受傷害量／累積回復量越多則又再提升效果值（上限值：12萬傷害1650）」：上限值是提升後的總值（同 ASC 那條「再提升效果值」），所以加成＝上限值−原效果值
  take(c, /，?(?:任務中的)?(累積回復量|累積承受傷害量)越多則又再提升效果值（上限值：(\d+)萬(?:回復|傷害)(\d+)）/, (m) => { const b = last(fx, "atkBuff"); if (!b || typeof b.value !== "number") return false; (b.byCounter ||= []).push({ counter: m[1] === "累積回復量" ? "healed" : "damageTaken", cap: n(m[2]) * 1e4, max: n(m[3]) - b.value }); });
  take(c, /，?於任務中解答給予傷害時又再提升（效果值：(\d+)；上限值：(\d+)）/, (m) => { const b = last(fx, "atkBuff"); if (!b) return false; b.perHit = { value: n(m[1]), cap: n(m[2]) }; });
  // 爆擊：掛在前面的強化上（crit＝爆擊機率 %，引擎答題攻擊吃期望值）。「極低／高機率」沒有數字，仍由 NOOP 吃掉；「N連鎖時爆擊率提升」等升級段留在 rest
  take(c, /，?(?:並|且)?有(?:(\d+)[%％]的?機率|中等機率\((\d+)%\))發動爆擊/, (m) => { const b = last(fx, "atkBuff"); if (!b || b.crit != null) return false; b.crit = n(m[1] || m[2]); });
  take(c, /，?(?:並|且)?必定發動爆擊/, () => { const b = last(fx, "atkBuff"); if (!b || b.crit != null) return false; b.crit = 100; });
  // 純屬性強化（提昇）：沒說對象的「攻擊力就提升越多」shortcut 當成只吃單該屬性的精靈
  take(c, /單(.)屬性精靈越多，(?:單.屬性精靈的)?攻擊力(?:就)?提升越多，持續(\d+)回合（上限值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", who: { pure: m[1] }, value: n(m[3]), scale: "pure", turns: n(m[2]) }); });
  // 爆擊率的升級段（條件加成；engine critOf 的 critExtra／critPerCount）。「必定爆擊」＝+100（上限 100）
  const CX = (cond, v) => { const b = last(fx, "atkBuff"); if (!b) return false; (b.critExtra ||= []).push({ cond, value: v }); };
  take(c, /[，；]?(?:若|當)?(剩餘HP在\d+%以[上下])時(?:發動)?則?(?:提高發動爆擊機率(\d+)%|必定爆擊)/, (m) => CX(condOf(m[1] + "時"), m[2] ? n(m[2]) : 100));
  take(c, /，?(\d+)連鎖以上爆擊率提升（效果值：(\d+)），(\d+)連鎖以上又再提升（效果值：(\d+)）/, (m) => CX({ chainAtLeast: n(m[1]) }, n(m[2])) !== false && CX({ chainAtLeast: n(m[3]) }, n(m[4])));
  take(c, /，?(\d+)連鎖以上時?提升攻擊力（效果值：(\d+)），(\d+)連鎖以上又再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "atkBuff"); if (!b) return false; (b.extra ||= []).push({ cond: { chainAtLeast: n(m[1]) }, value: n(m[2]) }, { cond: { chainAtLeast: n(m[3]) }, value: n(m[4]) }); });
  take(c, /，?若處於詛咒狀態則再提升攻擊力和發動爆擊機率（效果值：(\d+)、(\d+)）/, (m) => { const b = last(fx, "atkBuff"); if (!b) return false; (b.extra ||= []).push({ cond: { cursed: true }, value: n(m[1]) }); CX({ cursed: true }, n(m[2])); });
  take(c, /（處於詛咒狀態時：(\d+)、(\d+)%、(\d+)%）/, (m) => { const b = last(fx, "atkBuff"), h = last(fx, "hpDrain"); if (!b || b.crit == null || (h && h.pct !== n(m[3]))) return false; (b.extra ||= []).push({ cond: { cursed: true }, value: n(m[1]) - b.value }); CX({ cursed: true }, n(m[2]) - b.crit); });
  // 爆擊率依答題攻擊累積追加傷害量分段（效果值：A，N萬以上：B、M萬以上：C；高一階換成更高，任務累計）：基礎 A，之後各段補差
  take(c, /，?(?:且|並)?依照答題攻擊所給予的累積追加傷害量使爆擊的機率產生變動（效果值：(\d+)，(\d+)萬以上：(\d+)、(\d+)萬以上：(\d+)）/, (m) => {
    const b = last(fx, "atkBuff"); if (!b || b.crit != null) return false;
    b.crit = n(m[1]); CX({ counterAtLeast: { k: "extraDmg", n: n(m[2]) * 1e4 } }, n(m[3]) - n(m[1])); CX({ counterAtLeast: { k: "extraDmg", n: n(m[4]) * 1e4 } }, n(m[5]) - n(m[3]));
  });
  take(c, /（處於複屬性封印狀態時：[^）]*）/, () => { c.note.push("複屬性封印時另計（模擬器沒有複屬性封印）"); });
  take(c, /並?提高發動爆擊機率(\d+)%/, (m) => { const b = last(fx, "atkBuff"); if (!b || b.crit != null) return false; b.crit = n(m[1]); });
  // 依隊伍中某類精靈數再提升攻擊力（與爆擊率）；單屬性＝純屬性（沒有複屬性）
  const WHO = (s) => (/^[單純]屬性$/.test(s) ? { anyPure: true } : parseWho(s));
  take(c, /，?隊伍中的?(單屬性|純屬性|(?:[「＜][^」＞]+[」＞]與?)+)的?精靈越多，?則?(?:又再|再|效果值更加)提升(?:攻擊力[與及][爆暴]擊[率機率]+)?（(?:傷害：|效果值：)(\d+)、(?:爆擊率：)?(\d+)%?）(?:（上限[：值]*\d+[階段]+）)?/, (m) => {
    const b = last(fx, "atkBuff"), who = WHO(m[1]); if (!b || !who) return false;
    (b.perCount ||= []).push({ who, eff: n(m[2]) }); (b.critPerCount ||= []).push({ who, eff: n(m[3]) });
  });
  take(c, /，?隊伍中的?((?:[「＜][^」＞]+[」＞]與?)+)的?精靈越多，?則?(?:又再|效果值更加)提升（效果值：(\d+)）(?:（上限[：值]*\d+[階段]+）)?/, (m) => { const b = last(fx, "atkBuff"); if (!b) return false; (b.perCount ||= []).push({ who: parseWho(m[1]), eff: n(m[2]) }); });
  // 累計承受傷害次數分段的「提升傷害和爆擊率並消耗 MAXHP」：每段是絕對值（效果值、爆擊率%、消耗%）
  take(c, /依照累計承受傷害次數(?:賦予)?提升(?:(.)屬性)?全體隊友的傷害和爆擊率，並(?:於回合結束後|賦予回合結束後)消耗MAXHP的效果(\d+)回合（效果值：(\d+)、(\d+)%、(\d+)%）((?:（\d+次以上：\d+、\d+%、\d+%）)*)/, (m) => {
    const t = [[0, n(m[3]), n(m[4]), n(m[5])], ...[...m[6].matchAll(/（(\d+)次以上：(\d+)、(\d+)%、(\d+)%）/g)].map((x) => [n(x[1]), n(x[2]), n(x[3]), n(x[4])])];
    const col = (i) => ({ byHitsTaken: t.map((x) => [x[0], x[i]]) });
    fx.push({ type: "hpDrain", pct: col(3) }, { type: "atkBuff", value: col(1), crit: col(2), turns: n(m[2]), ...(m[1] ? { filter: { attrs: [m[1]] } } : {}) });
  });
  // 「提升傷害和爆擊率，並於回合結束後消耗MAXHP」（效果值：傷害、爆擊率%、消耗%）；括號內的條件升級段留在 rest
  take(c, /賦予提升(全體隊友|單一隊友|自己)的傷害和爆擊率，並(?:於回合結束後|賦予回合結束後)消耗MAXHP的效果(\d+)回合?（效果值：(\d+)、(\d+)%、(\d+)%）/, (m) => {
    const who = { 全體隊友: undefined, 單一隊友: "one", 自己: "self" }[m[1]];
    fx.push({ type: "hpDrain", pct: n(m[5]), ...(who === "self" ? { self: true } : who ? { who } : {}) }, { type: "atkBuff", value: n(m[3]), crit: n(m[4]), turns: n(m[2]), ...(who === "self" ? { self: true } : who ? { to: who } : {}) });
  });
  take(c, /提升全體隊友(\d+)(攻擊力和HP|HP|攻擊力)（上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", value: n(m[1]), cap: n(m[3]), only: m[2] === "HP" ? "hp" : m[2] === "攻擊力" ? "atk" : undefined }); });
  take(c, /(?:賦予全體隊友|賦予)?減輕全屬性傷害的效果(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "teamReduce", value: n(m[2]), turns: n(m[1]) }); });
  // 無屬性變化：模擬器沒有屬性相剋（我方受傷、答題都不看屬性克制），轉無屬性本身無數值影響，只套用附帶的減傷／攻擊強化
  let neu = 0, neuF = null;
  take(c, /將(?:全體|全屬性|([火水雷光闇])屬性(?:全體)?)隊友轉為無屬性(\d+)回合/, (m) => { neu = n(m[2]); if (m[1]) neuF = { attr: m[1] }; c.note.push("轉為無屬性（模擬器沒有屬性相剋，無數值影響）"); });
  const neu0 = fx.length;
  if (neu) {
    take(c, R("，?並賦予減輕(\\d+)%(AT)屬性傷害以及提升攻擊力的效果（效果值：(\\d+)）"), (m) => { fx.push({ type: "teamReduce", value: n(m[1]), turns: neu, attrs: attrList(m[2]) }, { type: "atkBuff", value: n(m[3]), turns: neu }); });
    take(c, /，?並賦予減輕全屬性傷害以及(?:提升攻擊力|提升傷害|傷害提升)的效果（效果值：(\d+)、(\d+)）/, (m) => { fx.push({ type: "teamReduce", value: n(m[1]), turns: neu }, { type: "atkBuff", value: n(m[2]), turns: neu }); });
    take(c, /，?並賦予減輕全屬性傷害的效果（效果值：(\d+)）/, (m) => { fx.push({ type: "teamReduce", value: n(m[1]), turns: neu }); });
    take(c, R("，?並減輕(\\d+)%(?:(AT)屬性)?傷害"), (m) => { fx.push({ type: "teamReduce", value: n(m[1]), turns: neu, ...(m[2] ? { attrs: attrList(m[2]) } : {}) }); });
    take(c, /，?[並再]給予提升攻擊力的效果（效果值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", value: n(m[1]), turns: neu }); });
    // 隊伍中 X 的精靈越多再提升攻擊力（和持續回合數）：攻擊力走 perCount，回合數走 turnsPer（同強化反轉；上限 N 階段）
    take(c, /，?隊伍中(單屬性|[「＜][^」＞]+[」＞])的精靈越多再(?:賦予)?提升攻擊力(和持續回合數)?(?:的效果)?（效果值：(\d+)(?:、(\d+))?）（上限：(\d+)階段）/, (m) => {
      let b = last(fx, "atkBuff"); const who = m[1] === "單屬性" ? { anyPure: true } : parseWho(m[1]); if (!who) return false;
      if (!b) fx.push((b = { type: "atkBuff", value: 0, turns: neu })); // 只有「越多再提升攻擊力」沒有基本值
      (b.perCount ||= []).push({ who, eff: n(m[3]), max: n(m[5]) });
      if (m[2]) fx.slice(neu0).forEach((f) => { f.turnsPer = { who, value: n(m[4]), stages: n(m[5]) }; });
    });
    take(c, /，?隊伍中精靈持有的屬性越多再提升攻擊力（效果值：(\d+)）（上限：(\d+)階段）/, (m) => { const b = last(fx, "atkBuff"); if (!b) return false; (b.perCount ||= []).push({ attrs: true, eff: n(m[1]), max: n(m[2]) }); });
    take(c, /，?(\d+)連鎖(?:時)?(?:又)?再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "atkBuff"); if (!b) return false; (b.extra ||= []).push({ cond: { chainAtLeast: n(m[1]) }, value: n(m[2]) }); });
    if (neuF) fx.slice(neu0).forEach((f) => { if (f.type === "atkBuff" || f.type === "teamReduce") f.filter = neuF; }); // 「將X屬性隊友轉為無屬性」：減傷／強化只給被轉的隊友
  }

  // 解除反轉特殊效果：解除全體隊友的反轉屬性，再依「解除的精靈數」（3名以下／4名／5名）給不同強度的效果（engine unswap：還原屬性、數出反轉的人數、跑對應段的 fx）
  const UNSW = /解除全體隊友的反轉屬性，並依照解除反轉屬性的精靈數賦予全體隊友/;
  const unsw = (m, mk) => { fx.push({ type: "unswap", tiers: [[0, 1], [4, 2], [5, 3]].map(([min, i]) => ({ min, fx: mk(m, i) })) }); };
  take(c, new RegExp(UNSW.source + "技能充填效果（3名以下效果值：(\\d+)）（4名效果值：(\\d+)）（5名效果值：(\\d+)）"), (m) => unsw(m, (x, i) => [{ type: "chargeTeam", value: n(x[i]) }]));
  take(c, new RegExp(UNSW.source + "阻隔傷害的效果（3名以下賦予阻隔傷害效果：(\\d+)，持續回合數：(\\d+)）（4名賦予阻隔傷害效果：(\\d+)，持續回合數：(\\d+)）（5名賦予阻隔傷害效果：(\\d+)，持續回合數：(\\d+)）"), (m) => unsw(m, (x, i) => [{ type: "allyBlock", value: n(x[i * 2 - 1]), turns: n(x[i * 2]) }]));
  take(c, new RegExp(UNSW.source + "無屬性變化的效果（3名以下減輕全屬性傷害：(\\d+)，加重傷害：(\\d+)，持續回合數：(\\d+)）（4名減輕全屬性傷害：(\\d+)，加重傷害：(\\d+)，持續回合數：(\\d+)）（5名減輕全屬性傷害：(\\d+)，加重傷害：(\\d+)，持續回合數：(\\d+)）"), (m) => unsw(m, (x, i) => [{ type: "teamReduce", value: n(x[i * 3 - 2]), turns: n(x[i * 3]) }, { type: "atkBuff", value: n(x[i * 3 - 1]), turns: n(x[i * 3]) }]));
  // 低 HP 時換成更強的減傷（要在一般減傷之前，免得「則再減輕45%」被當成另一層）
  take(c, /減輕(?:全體隊友)?(\d+)%全屬性傷害(\d+)回合[；，]剩餘HP在(\d+)%以下時則(再)?減輕(\d+)%(?:全屬性傷害)?(?:，並延長(\d+)回合)?/, (m) => { fx.push({ type: "teamReduce", value: n(m[1]), turns: n(m[2]), upgrade: { cond: { hpBelow: n(m[3]) }, value: m[4] ? n(m[1]) + n(m[5]) : n(m[5]), ...(m[6] ? { addTurns: n(m[6]) } : {}) } }); });
  take(c, /，?並?賦予全體隊友阻隔傷害的效果（效果值：(\d+)，(\d+)種顏色以上：(\d+)）（持續回合數：(\d+)）/, (m) => { fx.push({ type: "allyBlock", value: n(m[1]), turns: n(m[4]), mode: "threshold" }, { type: "allyBlock", value: n(m[3]), turns: n(m[4]), mode: "threshold", cond: { colorsTotalAtLeast: n(m[2]) } }); }); // 後一個條件成立時蓋過前一個（同類取大）
  take(c, /減輕(\d+)點全屬性傷害(\d+)回合/,(m) => { fx.push({ type: "allyBlock", mode: "subtract", value: n(m[1]), turns: n(m[2]) }); });
  take(c, /，?剩餘HP在(\d+)%以下時，縮短發動所需的?蓄力時間(\d+)回合，並完全回復全體隊友的HP/, (m) => { fx.push({ type: "heal", pct: 0, extra: [{ cond: { hpBelow: n(m[1]) }, value: 100 }] }); c.note.push("低 HP 縮短蓄力（蓄力本身未模擬）"); });
  take(c, /，?若剩餘HP在(\d+)%以下，縮短發動所需蓄力時間(\d+)回合，並完全回復全體隊友的HP/, (m) => { fx.push({ type: "heal", pct: 0, extra: [{ cond: { hpBelow: n(m[1]) }, value: 100 }] }); c.note.push("低 HP 縮短蓄力（蓄力本身未模擬）"); });
  take(c, R("減輕(?:全體隊友)?(\\d+)%(全|AT)屬性傷害(?:(\\d+)回合|\\s*\\[持續(\\d+)回合\\]|\\s*\\[持續\\?回合\\])?"), (m) => { if (/持續\?回合/.test(m[0])) c.note.push("持續回合數維基未知（取 1 回合）"); fx.push({ type: "teamReduce", value: n(m[1]), turns: n(m[3] || m[4] || 1), ...(m[2] !== "全" ? { attrs: attrList(m[2]) } : {}) }); });
  take(c, /(?<!又再|，則)使(?:全體隊友)?(\d+)以下的全屬性傷害失效(\d+)回合/, (m) => { fx.push({ type: "allyBlock", value: n(m[1]), turns: n(m[2]) }); });
  // 鐵壁‧極：敵方攻擊（含異常狀態攻擊）全部失效＝門檻無限大的阻隔傷害（異常狀態本身目前沒建模）
  take(c, /使攻擊或異常狀態攻擊等效果失效(\d+)回合/, (m) => { fx.push({ type: "allyBlock", value: 1e12, turns: n(m[1]) }); });
  take(c, /賦予全體隊友全屬性傷害失效(\d+)回合（效果值：(\d+)(?:，[^）]*)?）/,(m) => { fx.push({ type: "allyBlock", value: n(m[2]), turns: n(m[1]) }); });
  take(c, /(\d+)回合內即使遭受致命傷害，也可以(\d+)%HP狀態復活(一位隊友)?（僅限一次(?:，可指定對象)?）/, (m) => { fx.push({ type: "guts", pct: n(m[2]), turns: n(m[1]), ...(m[3] ? { one: true } : {}) }); }); // 一位隊友＝單體：手順指定對象，只有那位有、觸發一次就沒（玩家確認）
  take(c, /(\d+)回合內，使遭受致命傷害的隊友精靈以(\d+)%HP狀態復活（僅限一次）/, (m) => { fx.push({ type: "guts", pct: n(m[2]), turns: n(m[1]) }); });
  // 「回復全體隊友的HP，並使火、雷屬性隊友復活[25%,10%]」：[回復量,復活HP%]（同新寫法「回復（效果值：25），並使…復活（效果值：10）」）
  take(c, R("回復(?:(AT)屬性)?(?:全體)?隊友(?:的|少量|中量)?HP，並使(AT)屬性(?:全體)?隊友復活\\[(\\d+)%,\\s*(\\d+)%\\]"), (m) => { fx.push({ type: "heal", pct: n(m[3]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }, { type: "revive", pct: n(m[4]), filter: { attrs: attrList(m[2]) } }); });
  // 「回復全體隊友的HP，並回復異常狀態，消耗3連鎖時回復更多[25%,50%]」：[平時,消耗連鎖後的總值]
  take(c, /回復全體隊友的HP，並回復異常狀態，消耗(\d+)連鎖時回復更多\s*\[(\d+)%,\s*(\d+)%\]/, (m) => { fx.push({ type: "heal", pct: n(m[2]), extra: [{ cond: { consumeChain: n(m[1]) }, value: n(m[3]) - n(m[2]) }] }); });
  // 「回復全體隊友的HP、回復異常狀態 [50%]」：句尾的 [N%] 是 HP 回復量（效果值寫在最後面），要在復活之前取走
  let healBracket = false;
  take(c, R("回復(?:(AT)屬性)?全體隊友(?:的|中量)?HP(?=[^\\[（]*\\[(\\d+)%\\])"), (m) => { healBracket = true; fx.push({ type: "heal", pct: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /並?回復HP\s*\[(\d+)%\]/, (m) => { fx.push({ type: "heal", pct: n(m[1]) }); });
  take(c, /\s*\[\d+%\]/, () => healBracket);
  take(c, R("使(?:(AT)屬性)?(?:全體)?隊友(?:以(\\d+)%HP(?:狀態)?)?復活(?:（效果值：(\\d+)）|\\s*\\[(\\d+)%\\])?"), (m) => { fx.push({ type: "revive", pct: n(m[2] || m[3] || m[4] || 1), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /，?(\d+)連鎖時則以(\d+)%HP狀態復活/, (m) => { const r = last(fx, "revive"); if (!r) return false; r.pct = { byChain: [[0, r.pct], [n(m[1]), n(m[2])]] }; });

  // --- 敵方狀態 ---
  take(c, /(?:使(?:敵方(?:全體|單體)的?)?)?攻擊延遲(\d+)回合/, (m) => { fx.push({ type: "delay", turns: n(m[1]) }); });
  take(c, /延遲敵方(?:全體|單體)的攻擊回合（效果值：(\d+)）/, (m) => { fx.push({ type: "delay", turns: n(m[1]) }); });
  take(c, /解除敵方(?:全體|單體)的([^，。；]+?)(?=，|。|；|$)/, (m) => { fx.push({ type: "dispel", what: m[1] }); });
  take(c, /使用技能後，?(全體隊友|僅自己)?陷入封印狀態(\d+)回合/, (m) => { fx.push({ type: "selfSeal", turns: n(m[2]), team: m[1] === "全體隊友" }); });
  // 施放者代價／限制：犧牲自己（fx 最後才讓自己倒下，復活才不會把自己救回來）、發動中僅自己無法行動、任務中限用 N 次
  let sacrifice = false;
  take(c, /犧牲自己來?/, () => { sacrifice = true; });
  take(c, /使其他(?:全體)?隊友(?:以(\d+)%HP狀態|完全)復活/, (m) => { fx.push({ type: "revive", pct: m[1] ? n(m[1]) : 100 }); });
  if (sacrifice) fx.push({ type: "selfSacrifice" });
  // shortcut: 無法行動的回合數取原文第一個「N回合」，多段不同回合的技能要精準時再改
  take(c, /（發動中僅自己無法行動）/, () => { const t = text.match(/(?<!蓄力)(\d+)回合/); if (!t) return false; fx.push({ type: "selfSeal", turns: n(t[1]) }); });
  take(c, /，?於[一1]次任務中，?僅限(\d+)次/, (m) => { fx.push({ type: "ssLimit", max: n(m[1]) }); });
  // 刃滅大魔術：任務中只可用 N 次，用這招打死的敵人每隻讓可用次數 +1（剩餘可用次數最多留 cap；引擎 ssLimit.refund）；HP 在 N% 以下改用另一個效果值
  take(c, R("對敵方(全體|單體)造成(AT)屬性傷害（任務中只可使用(\\d+)次）（效果值：(\\d+)），再依照以此技能給予敵方最後一擊的次數增加技能可使用的次數（每1名1次，保留次數上限：(\\d+)次）(?:；若HP在(\\d+)%以下，則對敵方(?:全體|單體)造成AT屬性傷害（效果值：(\\d+)）)?"), (m) => {
    fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: n(m[4]), hits: 1, ignoreReflect, ...(m[6] ? { alt: { cond: { hpBelow: n(m[6]) }, pct: n(m[7]) } } : {}) }, { type: "ssLimit", max: n(m[3]), refund: { per: 1, cap: n(m[5]) } });
  });
  take(c, /（※在?協力戰鬥及部[分份]任務(?:中)?無效）/, () => { c.note.push("協力戰鬥及部分任務無效（單人模擬不受影響）"); });

  // --- 句型變體（2026-11-30 第二批）---
  // 犧牲魔術：效果值＝精靈數×N
  take(c, R("給予敵方(全體|單體)(AT)?(?:屬性)?傷害（效果值：精靈數×(\\d+)）"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]).length ? attrList(m[2]) : ["self"], pct: 0, perAlive: n(m[3]), ignoreReflect }); });
  // 能力數值犧牲大魔術：「（效果值：2500×精靈數）」＝精靈數×2500，同上（shortcut: 精靈數＝隊伍存活的精靈數，維基沒寫是否含倒下的，要再確認時改）
  take(c, R("給予敵方(全體|單體)(AT)?(?:屬性)?傷害（效果值：(\\d+)×精靈數）"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]).length ? attrList(m[2]) : ["self"], pct: 0, perAlive: n(m[3]), ignoreReflect }); });
  // 純屬性／融合／統一大魔術：沒寫基本效果值，只寫加重上限
  take(c, R("給予敵方(全體|單體)(AT)屬性傷害(?=，(?:單.屬性的精靈越多|隊伍中(?:精靈)?持有的|隊伍中「純屬性：.」的精靈越多))"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: 0, ignoreReflect }); });
  take(c, /，?(?:單|隊伍中「純屬性：)(.)(?:屬性|」)的精靈越多則再加重傷害（上限值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.extraByPure = { attr: m[1], max: n(m[2]) }; });
  take(c, /，?隊伍中(?:精靈)?持有的屬性越多則再加重傷害（上限值：5屬性(\d+)）/,(m) => { const d = last(fx, "damage"); if (!d) return false; d.extraByAttrs = n(m[1]); });
  // 上面的純傷害規則先吃掉「給予…傷害」，所以兩個上限值的加重句要單獨接在後面
  take(c, R("，?隊伍中(?:精靈)?持有的(AT)屬性越多則再加重傷害（上限值：(\\d+)、(\\d+)）"), (m) => { const d = last(fx, "damage"); if (!d) return false; d.extraByUnify = { caps: [n(m[2]), n(m[3])] }; });
  take(c, R("給予敵方全體(AT)屬性傷害，隊伍中(?:精靈)?持有的(AT)屬性越多則再加重傷害（上限值：(\\d+)、(\\d+)）"), (m) => {
    fx.push({ type: "damage", target: "all", attrs: attrList(m[1]), pct: 0, extraByUnify: { caps: [n(m[3]), n(m[4])] }, ignoreReflect });
  });
  // 接在延遲／解除效果之後的傷害：「使…攻擊延遲1回合，並給予雷屬性傷害（效果值：800）」
  take(c, R("，?並?給予(AT)屬性傷害（效果值：(\\d+)）"), (m) => { fx.push({ type: "damage", target: /全體/.test(type) ? "all" : "single", attrs: attrList(m[1]), pct: n(m[2]), hits: 1, ignoreReflect }); });
  take(c, R("，?並?給予(AT)屬性傷害\\s*\\[(\\d+)%\\]"), (m) => { fx.push({ type: "damage", target: /全體/.test(type) ? "all" : "single", attrs: attrList(m[1]), pct: n(m[2]), hits: 1, ignoreReflect }); });
  // 依消耗的連鎖數（每 1 連鎖＝1 次攻擊）提升攻擊次數與效果值，兩者都線性推到上限
  take(c, /，?依照消耗(\d+)連鎖的次數，再提升攻擊次數及效果值（上限次數：(\d+)次、效果上限值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.consumeEach = { per: n(m[1]), maxHits: n(m[2]), max: n(m[3]) }; }); // 每消耗 N 連鎖＝多 1 次攻擊
  // 連鎖達標時追加連擊並加重（連擊數分段＋效果值加成，同 AS 的 hitsTier）
  take(c, /，?(\d+)連鎖時(?:又)?再追加(\d+)次傷害（效果值：(\d+)）/, (m) => {
    const d = last(fx, "damage"); if (!d) return false;
    d.hits = { byChain: [[0, d.hits || 1], [n(m[1]), (d.hits || 1) + n(m[2])]] };
    (d.extra ||= []).push({ cond: { chainAtLeast: n(m[1]) }, value: n(m[3]) });
  });
  // 「HP100%時消耗全體隊友MAXHP的50%，再加重傷害（效果值：1500）」：付出代價（HP 滿時）才加重
  // 「剩餘HP在40%以下時又再解除技能反擊（＝反彈），並加重傷害」：該條件成立時也無視技能反彈（引擎 ignoreReflectIf）
  take(c, /[；，]?剩餘HP在(\d+)%以下時又再解除技能反[彈擊]，並加重傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d || d.ignoreReflect !== false) return false; d.ignoreReflectIf = { hpBelow: n(m[1]) }; (d.extra ||= []).push({ cond: { hpBelow: n(m[1]) }, value: n(m[2]) }); });
  take(c, /，再加重傷害（效果值：(\d+)）/, (m) => { const t = last(fx, "teamDamagePct"), d = last(fx, "damage"); if (!t?.cond || !d) return false; (d.extra ||= []).push({ cond: t.cond, value: n(m[1]) }); });
  // 回答時間越快加重：假設都答得快（rules.assumeFastAnswer），取滿階段
  take(c, /[；，]?若\d+題問答的回答時間越快則再加重傷害（效果值：(\d+)）（上限(?:值)?：(\d+)階段）/, (m) => { const d = last(fx, "damage"); if (!d) return false; (d.extra ||= []).push({ cond: { fastAnswer: true }, value: n(m[1]) * n(m[2]) }); });
  // 「若平均回答時間越快則…（上限：N階段／上限值：M）」：假設答得最快，取滿階段（＝效果值×階段，或直接取上限值）
  // 加重傷害／又再提升（傷害或攻擊強化）→ extra；再給予X屬性敵方特效傷害 → special（引擎看 assumeFastAnswer）；再追加N次傷害 → fastHits
  take(c, /[；，]?若平均回答時間越快(?:則)?(?:(再加重傷害|傷害又再提升|又再提升|提升更多)|再追加(\d+)次傷害)(?:（效果值：(\d+)）)?[（(]上限(值)?：(\d+)(階段)?[）)]/, (m) => {
    const d = last(fx, m[1] ? ["damage", "atkBuff"] : "damage"); if (!d) return false;
    if (m[1]) (d.extra ||= []).push({ cond: { fastAnswer: true }, value: m[3] && m[6] ? n(m[3]) * n(m[5]) : n(m[5]) });
    else d.fastHits = n(m[2]) * (m[6] ? n(m[5]) : 1);
  });
  // 奇襲大魔術：隊友（非自己）每放一次攻擊 SS，本技能效果值 ×factor，最多 times 次（下限值＝效果值×factor^times）
  take(c, /，?自己以外的隊友精靈每次發動攻擊特殊技能時，效果值減少至1\/(\d+)（下限值：(\d+)次\d+），攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.allyDecay = { factor: 1 / n(m[1]), times: n(m[2]) }; });
  // K15-17：每次減少「現在效果值的 1/N」＝每次 ×(N-1)/N，最多減少 K 次（引擎 allyDecay，計數＝自己以外的隊友發動攻擊 SS 的次數，連續發動第 2 次也算）
  take(c, /，?自己以外的隊友精靈每次發動攻擊特殊技能時，效果值依照減少值下降（減少值：現在效果值的1\/(\d+)[，、]減少次數：(\d+)次為止）(?:，攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象|（攻擊特殊技能以技能列表的攻擊（單體）與攻擊（全體）為對象）)/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.allyDecay = { factor: 1 - 1 / n(m[1]), times: n(m[2]) }; });
  // 提昇(自身)：沒寫對象的「提升攻擊力N回合」就是自己
  take(c, /提升攻擊力(\d+)回合（效果值：(\d+)）/, (m) => { if (!/\(自身\)/.test(type)) return false; fx.push({ type: "atkBuff", self: true, value: n(m[2]), turns: n(m[1]) }); });
  // 激化大魔術：每次發動效果值提升 N 倍（上限 K 階段）
  take(c, /，?每次發動效果值提升(\d+)倍（上限：(\d+)階段）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.escalate = { mult: n(m[1]), max: n(m[2]) }; });
  // 依回答的問題類型顏色（總）數量（任務累計，引擎 colorsTotal）分段的中毒／全屬性弱化／回復：「（效果值：V，N種顏色以上：V2[，M種顏色以上：V3]）」，後面的「再加重傷害（上限值：30色6000）」由 COUNTERS 收
  // shortcut: 「顏色數量」（沒寫「總」）當成同一個任務累計
  const CTX = "，?(?:並)?依照回答的問題類型的顏色(?:總)?數量";
  const colorEx = (v, tiers) => tiers.map(([lo, x], i) => ({ cond: { colorsTotalAtLeast: lo }, value: x - (i ? tiers[i - 1][1] : v) }));
  take(c, new RegExp(CTX + "賦予敵方全體中毒效果（效果值：(\\d+)，(\\d+)種顏色以上：(\\d+)）（持續回合數：(\\d+)）"), (m) => { fx.push({ type: "enemyPoison", target: "all", value: n(m[1]), turns: n(m[4]), extra: colorEx(n(m[1]), [[n(m[2]), n(m[3])]]) }); });
  take(c, new RegExp(CTX + "賦予敵方全體全屬性弱化的效果（效果值：(\\d+)，(\\d+)種顏色以上：(\\d+)，(\\d+)種顏色以上：(\\d+)）（持續回合數：(\\d+)）"), (m) => { fx.push({ type: "attrWeaken", attr: "all", value: n(m[1]), turns: n(m[6]), extra: colorEx(n(m[1]), [[n(m[2]), n(m[3])], [n(m[4]), n(m[5])]]) }); });
  take(c, new RegExp(CTX + "回復全體隊友的HP（效果值：(\\d+)，(\\d+)(?:種顏色|色)以上：(\\d+)）"), (m) => { fx.push({ type: "heal", pct: n(m[1]), extra: colorEx(n(m[1]), [[n(m[2]), n(m[3])]]) }); });
  // 依任務中的累計數字加重（線性推到上限；推測）
  const COUNTERS = [
    [/(?:再加重傷害|提升傷害)（上限值：(\d+)(?:種顏色|色)(?:時)?(\d+)）/, "colorsTotal", 1], // 「依照回答的問題類型的顏色（總）數量…，再加重傷害（上限值：30色6000）」
    [/依照(?:任務中的)?累積承受傷害量再加重傷害（上限值：(\d+)萬傷害(\d+)）/, "damageTaken", 1e4],
    // 蓄積解放大魔術：「當回合數累積的技能為此時」依累積的承受傷害量／回復量加重。shortcut: 累積量取任務累計（不是「蓄積期間」才算），要精確再讓蓄積開始時歸零
    [/當回合數累積的技能為此時，依照累積的承受傷害量再加重傷害（上限值：(\d+)萬傷害(\d+)）/, "damageTaken", 1e4],
    [/當回合數累積的技能為此時，依照累積的回復量再加重傷害（上限值：(\d+)萬回復(\d+)）/, "healed", 1e4],
    [/依照(?:任務中的)?累積回復量再加重傷害（上限值：(\d+)萬回復(\d+)）/, "healed", 1e4],
    [/依照(?:任務中的)?累計承受傷害次數(?:再|)(?:加重|提升)(?:對敵人的)?傷害（上限值：(\d+)次(?:為)?(\d+)）/, "hitsTaken", 1],
    [/依(?:照)?(?:任務中)?(?:發動)?傳奇型態(?:的)?(?:發動)?次數，?(?:再加重傷害|傷害又再提升)（上限值：(\d+)次(\d+)）/, "lCount", 1],
    [/發動的AS數量越多，?(?:又再加重傷害|傷害又再提升|傷害再提升)（上限值：(\d+)個(\d+)）/, "asCount", 1], // 發動 AS 的累計次數（引擎 asCount）
    [/依照任務中回答的問題類型的顏色數量加重傷害（上限值：(\d+)種顏色(\d+)）/, "colorsTotal", 1],
    [/依照回答的問題類型的顏色總數量加重傷害（上限值：(\d+)種顏色(\d+)）/, "colorsTotal", 1],
    [/加重傷害（上限值：(\d+)個(\d+)）/, "asCount", 1], // 接在「發動的AS數量越多，回復…又再提升」後面
    [/依照任務中的解答所給予的傷害次數再加重傷害（上限值：給予傷害(\d+)次(\d+)）/, "asHits", 1],
    [/依照(?:任務中的|隊友)獲得狀態圖示的次數再加重傷害（上限值：(\d+)次(\d+)）/, "statusIcons", 1],
    // 追加傷害量＝答題攻擊（asDamage）裡效果值（加重）那一段的實際傷害，引擎每次命中累計 count(st,"extraDmg")（任務累計，玩家確認）；SS 的 byCounter 從上次放這個 SS 後重算，除非原文寫「並不會因使用特殊技能而重置」
    [/依照(?:任務中的解答|答題攻擊)所給予的累積追加傷害量，?再加重傷害（上限值：(\d+)萬追加傷害，?(?:即為)?(\d+)）/, "extraDmg", 1e4],
  ];
  for (const [re, counter, unit] of COUNTERS) take(c, new RegExp("，?並?" + re.source), (m) => {
    const d = last(fx, ["damage", "multiAttrDamage"]); if (!d) return false;
    (d.byCounter ||= []).push({ counter, cap: n(m[1]) * unit, max: n(m[2]) });
  });
  take(c, /（並不會因使用特殊技能而重置次數）/, () => { const b = last(fx, ["damage", "multiAttrDamage"])?.byCounter?.at(-1); if (b) b.noReset = true; }); // 累計數字改成任務累計（不是從上次放這個 SS 後重算）
  // 計量表：最後一擊 +A、單發 ≥X 萬傷害 +B，計量表滿 100 加重 max（線性；推測，「或」當作兩者相加）。含「40ch以上」另一組上限的不吃
  take(c, /，?依照(?:任務中的解答)?隊友(?:在答題攻擊中)?給予敵方最後一擊的次數（每達一次計量表：(\d+)），(?:或|以及)一次給予(\d+)萬以上傷害的次數（每達一次計量表：(\d+)），再加重傷害（上限值：計量表100時(\d+)(?:，(\d+)ch以上：(\d+))?）/, (m) => {
    const d = last(fx, ["damage", "multiAttrDamage"]); if (!d) return false;
    (d.byCounter ||= []).push({ counter: "meter", cap: 100, max: n(m[4]), parts: [{ counter: "asKills", per: n(m[1]) }, { counter: "big" + n(m[2]) * 1e4, per: n(m[3]) }], ...(m[5] ? { alt: [{ cond: { chainAtLeast: n(m[5]) }, max: n(m[6]) }] } : {}) });
  });
  // 「40連鎖（以上）時傷害上限值提升至N」（可有兩段 40／60）：附在前面那個計量表／累計加成上，連鎖數達標時上限改成 N（取最後一個成立的）。連鎖時的條件可能已被 markConds 先標成 c.cur
  take(c, /[，。]?(?:(\d+)連鎖(?:以上|時))?傷害上限值提升至(\d+)/, (m) => {
    const b = last(fx, ["damage", "multiAttrDamage"])?.byCounter?.at(-1), cond = m[1] ? { chainAtLeast: n(m[1]) } : c.cur;
    if (!b || !cond) return false;
    b.alt = [].concat(b.alt || [], { cond, max: n(m[2]) });
  });
  // 「隊伍中<某類>精靈越多，則再提升傷害上限值（效果值：200）（上限：5階段）」：計量表／累計加成的上限值每多一隻 +200（最多 5 隻；推測）
  take(c, /，?隊伍中(「[^」]+」|單屬性)的?精靈越多，?則再提升傷害上限值（效果值：(\d+)）（上限：(\d+)階段）/, (m) => {
    const b = last(fx, ["damage", "multiAttrDamage"])?.byCounter?.at(-1);
    if (!b) return false;
    b.capPer = { who: m[1] === "單屬性" ? { anyPure: true } : parseWho(m[1]), per: n(m[2]), max: n(m[3]) };
  });
  // 增減計量表（每位精靈每個 SS 一條）：隊伍每打敵人一下，該屬性 +up、其他屬性 +down（可為負；條件成立時 down 改 downAlt），夾在 0～cap；加重傷害＝上限值 × 計量表／cap（線性；推測）。「X屬性以外」的 X 才是準的（維基有 火：1、水以外：-10 的筆誤）
  take(c, /，?並?依照給予敵方的屬性傷害次數增減計量表（每(?:給予)?一次(.)屬性：(\d+)[；、，](.)屬性以外：(-?\d+)(?:；(?:若處於詛咒、複屬性封印狀態，每給予一次.屬性：\d+、.屬性以外：(-?\d+)|若HP>(\d+)，.屬性以外傷害不再扣除計量表))?），再依照計量表的計數加重傷害（上限值：計量表(\d+)時(\d+)）/, (m) => {
    const d = last(fx, "damage"); if (!d) return false;
    d.gauge = { attr: m[3], up: n(m[2]), down: n(m[4]), cap: n(m[7]), max: n(m[8]), ...(m[5] != null ? { downAlt: { cond: { cursed: true }, down: n(m[5]) || 0 } } : m[6] ? { downAlt: { cond: { hpOver: n(m[6]) }, down: 0 } } : {}) }; // shortcut: 「複屬性封印」沒建模，下降改 0 的條件只看詛咒
  });
  // 計量表滿時貫穿：「若處於詛咒（或複屬性封印）狀態」才貫穿的只認詛咒；只有複屬性封印的不貫穿（沒建模）。「特定狀態／對象狀態」的清單在句尾【貫穿對象】。額外貫穿鐵壁防禦：累積回復量達 7 萬 2 千（counter healed）、HP>N、敵方異常狀態圖示 N 個以上（引擎 enemyIcons）
  take(c, /[，。]?計量表(?:若)?達上限(?:時，若處於(詛咒或)?複屬性封印狀態則|時則|則)再貫穿(特定狀態|對象狀態|[^，。/；]+)(?:，若(累積回復量達7萬2千以上|HP>(\d+)|賦予敵方異常狀態圖示達到(\d+)個以上)時?，則額外貫穿鐵壁防禦)?/, (m) => {
    const d = last(fx, "damage"); if (!d?.gauge) return false;
    const sealOnly = /複屬性封印/.test(m[0]) && !m[1], cond = /複屬性封印/.test(m[0]) ? { cursed: true } : undefined;
    const names = (/狀態$/.test(m[2]) ? (text.match(/【貫穿對象】([^。]+)/)?.[1] || "") : m[2]).split(/[、・]/).map((s) => s.replace("多層防禦", "多層防護"));
    const what = names.filter((s) => ["防禦", "阻隔傷害", "屬性吸收", "鐵壁防禦", "多層防護"].includes(s));
    if (names.some((s) => ["屬性免疫", "防護牆"].includes(s))) c.note.push("貫穿屬性免疫／防護牆（模擬器沒有）");
    if (sealOnly) c.note.push("計量表滿且複屬性封印時才貫穿（模擬器沒有複屬性封印）");
    else (d.gauge.pierce ||= []).push({ what, ...(cond ? { cond } : {}) });
    if (m[3]) (d.gauge.pierce ||= []).push({ what: ["鐵壁防禦"], cond: m[5] ? { enemyIconsAtLeast: n(m[5]) } : m[3].startsWith("HP") ? { hpOver: n(m[4]) } : { counterAtLeast: { k: "healed", n: 72000 } } });
  });
  take(c, /。?(?:\/\/)?【貫穿對象】[^。]*。?/, () => { if (!last(fx, "damage")?.gauge) return false; }); // 清單已在上面讀過
  take(c, /，?若賦予敵方異常狀態圖示達到\d+個以上時，則不用蓄力即可發動/, () => { if (!last(fx, "damage")?.gauge) return false; c.note.push("異常狀態圖示夠多時免蓄力（蓄力未模擬）"); });
  // 「若處於詛咒／複屬性封印狀態則無視技能反彈」（句尾，「無視技能反彈」四字已被前面的全句掃描拿掉）：無條件的 ignoreReflect 要改回 false
  take(c, /[，。]?若處於(詛咒|複屬性封印)狀態則(?=\s*$)/, (m) => {
    const ds = fx.filter((f) => f.type === "damage" && f.gauge); if (!ds.length || !ignoreReflect) return false;
    for (const d of ds) { d.ignoreReflect = false; if (m[1] === "詛咒") d.ignoreReflectIf = { cursed: true }; }
    if (m[1] !== "詛咒") c.note.push("複屬性封印時無視技能反彈（模擬器沒有複屬性封印）");
  });
  take(c, /，?消耗全部連鎖並依照消耗數再加重傷害（上限值：(\d+)連鎖(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.consumeAllChain = { cap: n(m[1]), max: n(m[2]) }; });
  // 捕食大魔術：吃掉隊友全部充能，依吃掉的量線性加重（吃到 cap 點 → +max）；自己的充能發動時已歸零，所以「隊中隊友」與「全體隊友」結果相同
  take(c, /[，；]?消耗隊伍中(?:全體)?隊友的全部回答正確數（可累積至特殊技能的所需答對數上限），並依照消耗數再加重傷害（上限值：(\d+)回答正確數(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.drainCharge = { cap: n(m[1]), max: n(m[2]) }; });
  // 「剩餘HP在N%以下時上限值提升至X」：前面那個「越多越加重」加成的上限改成 X（附在該加成上；engine 的 damage 判斷）
  take(c, /[，；]?剩餘HP在(\d+)%以下時上限值提升至(\d+)/, (m) => {
    const d = last(fx, "damage"); if (!d) return false;
    const alt = { cond: { hpBelow: n(m[1]) }, max: n(m[2]) };
    const o = d.drainCharge || d.byCounter?.at(-1) || d.extraByPure; // 這三個都是 {max}；extraByAttrs 是純數字，另存 extraByAttrsAlt
    if (o) o.alt = alt; else if (d.extraByAttrs) d.extraByAttrsAlt = alt; else return false;
  });
  // 「HP100%時消耗全體隊友MAXHP的N%，將上限值提升至M」：條件跟代價同一個（HP 滿），代價要在傷害之後付（引擎依序執行，先付會讓條件不成立）
  take(c, /[，；]?將上限值提升至(\d+)/, (m) => {
    const d = last(fx, "damage"), i = fx.findIndex((f) => f.type === "teamDamagePct" && f.cond?.hpAbove === 100); if (!d || i < 0) return false;
    const o = d.extraByPure || d.byCounter?.at(-1) || d.drainCharge; if (!o) return false;
    o.alt = { cond: { hpAbove: 100 }, max: n(m[1]) }; fx.push(...fx.splice(i, 1)); // shortcut: 條件只看施放者自己 HP 滿
  });
  // 一閃斬擊：攻擊的敵方數越多，連鎖數增加越多
  take(c, /，?(?:且)?攻擊的敵方數越多，連鎖數增加越多（每多[1一]張卡片增加連鎖數：([\d、-]+)）/, (m) => { fx.push({ type: "chainByTargets", list: m[1].split("、").map(n) }); });
  take(c, /，?再依照攻擊的敵方數增加或減少連鎖數（([^）]+)）/, (m) => { fx.push({ type: "chainByTargets", list: [...m[1].matchAll(/(\d+)張：(-?\d+)/g)].map((x) => n(x[2])) }); });
  // 盤面同時兩種效果：賦予問題類型增加連鎖數與技能充填的效果（效果值：1、1），問題類型的顏色增加時又再提升（上限值：3、2）
  // 化為X屬性：整盤（無格數）才決定答題顏色；N 格只記錄（玩家偏好自然單色題）
  // 前面多了「在N回合內，」：m 重排成舊的順序 1 上下面 2 格數 3 屬性 4 回合
  take(c, /(?:在(\d+)回合內，)?將?(?:(上面|下面)?(\d)格|所有)?問題類型化為([^，。；（]*?)屬性(?:(\d+)回合)?/, (m) => { m = [m[0], m[2], m[3], m[4], m[5] ?? m[1]]; { const pr = last(fx, "panelSpecial"); if (m[4] && pr?.rand && pr.turns == null) pr.turns = n(m[4]); } fx.push({ type: "panelSet", colors: m[3] === "全" ? "ALL" : m[3].split(/[、‧]/), ...(m[4] ? { turns: n(m[4]) } : {}), ...(m[2] ? { partial: n(m[2]) } : {}) }); });
  take(c, /賦予問題類型(增加連鎖數|技能充填|提升攻擊力|減輕傷害)[與及](增加連鎖數|技能充填|提升攻擊力|減輕傷害)的效果（效果值：(\d+)、(\d+)）(?:，問題類型的顏色(?:增加時|越多時則?)又再提升（上限值：(\d+)、(\d+)）)?/, (m) => {
    const key = { 增加連鎖數: "chain", 技能充填: "charge", 提升攻擊力: "atk", 減輕傷害: "reduce" };
    const k1 = key[m[1]], k2 = key[m[2]];
    const c1 = { [k1]: n(m[3]), [k2]: n(m[4]) }, c3 = m[5] ? { [k1]: n(m[5]), [k2]: n(m[6]) } : c1;
    fx.push({ type: "panelSpecial", c1, c2: { [k1]: Math.round((c1[k1] + c3[k1]) / 2), [k2]: Math.round((c1[k2] + c3[k2]) / 2) }, c3 });
  });
  // 「…賦予減輕25%傷害的效果；剩餘HP在20%以下時又再賦予減輕35%傷害的效果」：低 HP 時盤面減傷改成 35%（取代，不相加；推測）。放在一般減傷規則前，接到前面的 panelSpecial
  take(c, /[；，]?剩餘HP在(\d+)%以下時又再賦予(?:問題類型)?減輕(\d+)%傷害的效果/, (m) => { const p = last(fx, "panelSpecial"); if (!p) return false; p.alt = { cond: { hpBelow: n(m[1]) }, reduce: n(m[2]) }; });
  take(c, /賦予(?:問題類型)?減輕(\d+)%傷害的效果(?:[；，]剩餘HP在(\d+)%以下時又再賦予(?:問題類型)?減輕(\d+)%傷害的效果)?/, (m) => { fx.push({ type: "panelSpecial", c1: { reduce: n(m[1]) }, c2: { reduce: n(m[1]) }, c3: { reduce: n(m[1]) }, ...(m[2] ? { alt: { cond: { hpBelow: n(m[2]) }, reduce: n(m[3]) } } : {}) }); });
  take(c, /(\d+)回合以內，/, (m) => { const p = [last(fx, "panelSpecial"), last(fx, "panelSet")].filter(Boolean); if (!p.length) return false; p.forEach((x) => { x.turns = n(m[1]); }); });
  // 徐徐回復＋減傷＋攻擊（發動中無法行動）
  take(c, /逐漸回復全體隊友的HP(\d+)回合並減輕傷害，又再提升攻擊力（效果值：(\d+)、(\d+)、(\d+)）（發動中無法行動）/, (m) => {
    const t = n(m[1]);
    fx.push({ type: "regen", pct: n(m[2]), turns: t }, { type: "teamReduce", value: n(m[3]), turns: t }, { type: "atkBuff", value: n(m[4]), turns: t }, { type: "selfSeal", turns: t });
  });
  // 決鬥：敵方單體與自己互相鎖定到一方倒下為止；減傷只算自己（selfOnly），回合數以 99 代表「直到決鬥結束」
  // 引擎 duelLock：鎖定單體 SS 預設目標；「無視技能反射」「回復自身全部HP」等由其他規則處理
  take(c, /使敵方單體的行動（部分除外）之對象集中於自己(?:，?[再並]減輕(?:全屬性)?傷害(\d+)%)?[。，]?並使自己的行動（部分除外）之對象集中於對方（持續至自己或對方其中一方被打倒為止[）)]?/, (m) => { if (m[1]) fx.push({ type: "teamReduce", value: n(m[1]), turns: 99, selfOnly: true }); fx.push({ type: "duelLock" }); });
  take(c, /使敵方集中攻擊自己，並減輕(\d+)%傷害(\d+)回合/, (m) => { fx.push({ type: "teamReduce", value: n(m[1]), turns: n(m[2]), selfOnly: true }); c.note.push("挑釁：敵人集中攻擊自己（未模擬）"); });
  take(c, /(?:使用|消耗)隊友MAXHP的(\d+)%，?/, (m) => { fx.push({ type: "teamDamagePct", pct: n(m[1]) }); });
  take(c, /使鄰近精靈縮短發動特殊技能回合數(\d+)回合/, (m) => { fx.push({ type: "chargeNeighbors", value: n(m[1]) }); }); // 先於一般縮短規則，免得被當全隊
  take(c, /縮短全體隊友發動特殊技能回合數(\d+)回合/, (m) => { fx.push({ type: "chargeTeam", value: n(m[1]) }); });
  take(c, R("(?:使(?:(AT)屬性)?(?:全體|(一位))?隊友)?縮短發動特殊技能回合數(\\d+)回合"), (m) => { fx.push({ type: "chargeTeam", value: n(m[3]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}), ...(m[2] ? { one: true } : {}) }); });
  // 特殊技能使用次數+N：approx 成「下次放 SS 不扣充能」（見引擎 ssReuse）
  take(c, /賦予(全體隊友|隊友|一名隊友|鄰近隊友|自己)特殊技能使用次數\+(\d+)的效果(\d+)回合（特殊技能使用次數增加的效果不會重複）/, (m) => { fx.push({ type: "ssReuse", uses: n(m[2]), turns: n(m[3]), to: { 一名隊友: "one", 鄰近隊友: "neighbors", 自己: "self" }[m[1]] || "all" }); });
  // 只有自己（實測 2026-12-26：偶像ω喵 神曲級，隊友身上沒有會心）。shortcut: 攻擊方向隨機不模擬，要模擬再改
  take(c, /攻擊方向毫無章法，但必定會發動爆擊(\d+)回合/, (m) => { fx.push({ type: "atkBuff", self: true, value: 0, crit: 100, turns: n(m[1]) }); c.note.push("攻擊方向隨機（未模擬）"); });
  take(c, /延長\d+秒EXCELLENT回答時間\d+回合(?:（上限值：\d+秒）)?/, () => {});
  take(c, /，?於一次任務中，僅限一次/, () => { c.note.push("一次任務限一次"); });

  // --- 機制類（2026-11-30）---
  take(c, /發動隊友前一次發動的特殊技能/, () => { fx.push({ type: "copySkill" }); });
  // 雙重施放：期間符合的隊友放攻擊 SS 時自動再發動一次（第 2 次效果值×mult，重新選目標、附帶效果全部再觸發；玩家確認）。條件：隊伍 5 屬性／法則反轉【能力數值】
  // 「反轉領域【能力數值】」＝我方主動施放的法則反轉【能力數值】，視為同一狀態（lawStat；玩家確認 K8-5）
  take(c, /(?:(若隊伍中持有5種屬性)|在反轉領域【能力數值】或法則反轉【能力數值】下)，賦予(?:(.)屬性)?全體隊友攻擊特殊技能連續發動2次的效果(\d+)回合（※第2次的效果值為原本的技能效果值([\d.]+)倍(?:，本技能發動時，剩餘HP在(\d+)%以下時([\d.]+)倍)?）/, (m) => {
    fx.push({ type: "ssTwice", turns: n(m[3]), mult: Number(m[4]), ...(m[2] ? { filter: { attrs: [m[2]] } } : {}), ...(m[5] ? { alt: { cond: { hpBelow: n(m[5]) }, mult: Number(m[6]) } } : {}), cond: m[1] ? { attrsAtLeast: 5 } : { lawStat: true } });
  });
  // AS 倍率強化：依同屬性精靈數提升（上限 N 倍；詛咒等狀態時上限另計）
  take(c, /(?:隊伍中)?((?:[＜「][^＞」]+[＞」](?:或)?)+)(?:精靈越多，則賦予(?:[＜「][^＞」]+[＞」](?:或)?)+全體隊友提升AS攻擊倍率效果(\d+)回合|精靈的AS攻擊倍率提升(\d+)回合[^（]*?)（上限值：([\d.]+)倍(?:，(處於詛咒狀態時|[^：）]+時)：([\d.]+)倍)?）/, (m) => {
    fx.push({ type: "asMult", who: parseWho(m[1]), max: n(m[4]), turns: n(m[2] || m[3]), ...(m[5] && /詛咒/.test(m[5]) ? { alt: { cond: { cursed: true }, max: n(m[6]) } } : {}) });
  });
  take(c, /，?若處於詛咒狀態則提升為(\d+)倍/, (m) => { const a = last(fx, "asMult"); if (!a) return false; a.alt = { cond: { cursed: true }, max: n(m[1]) }; });
  // 變換問題類型後「賦予提升答題攻擊倍率的效果（效果值：N倍）」：固定倍率，只套用在「轉換出來的那一題」的答題攻擊（玩家確認）：once＝用掉一次就沒（引擎答題後移除），turns:1＝沒答題則本回合結束失效
  take(c, /，?並?賦予提升答題攻擊倍率的效果（效果值：([\d.]+)倍）/, (m) => { fx.push({ type: "asMult", who: null, max: Number(m[1]), fixed: true, once: true, turns: 1 }); });
  take(c, /隊伍中擁有複屬性的精靈越多，提升全體隊友的AS攻擊倍率(\d+)回合（上限值：([\d.]+)倍）/,(m) => { fx.push({ type: "asMult", who: { hasSub: true }, max: n(m[2]), turns: n(m[1]) }); });
  // 賦予雙重 AS
  take(c, /(?:隊伍中)?((?:[＜「<][^＞」>]+[＞」>])|擁有複屬性的.屬性精靈)(?:精靈)?的?AS攻擊次數\+1效果持續(\d+)回合/, (m) => { fx.push({ type: "asExtra", who: parseWho(m[1]), times: 1, turns: n(m[2]) }); });
  take(c, /(?:隊伍中)?([＜「<][^＞」>]+[＞」>])精靈的AS攻擊次數提升為(\d+)次，持續(\d+)回合/, (m) => { fx.push({ type: "asExtra", who: parseWho(m[1]), times: n(m[2]) - 1, turns: n(m[3]) }); });
  // 「並提升同屬性精靈的攻擊力」：同一批對象（asExtra 的 who）吃攻擊強化，回合數同 AS 多發動；N 連鎖再提升＝cond 加成；鄰近同屬性隊友 1／2 名再加（byNeighbor，加在效果值上）
  take(c, /，?並提升同屬性精靈的攻擊力（效果值：(\d+)）/, (m) => { const a = last(fx, "asExtra"); if (!a) return false; fx.push({ type: "atkBuff", who: a.who, value: n(m[1]), turns: a.turns }); });
  take(c, /，?(\d+)連鎖(?:時)?(?:又)?再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "atkBuff"); if (!b || !fx.some((f) => f.type === "asExtra")) return false; (b.extra ||= []).push({ cond: { chainAtLeast: n(m[1]) }, value: n(m[2]) }); });
  take(c, /，?與自己鄰近的相同主、複屬性隊友愈多效果值提升愈多（1名：(\d+)、2名：(\d+)）/, (m) => { const b = last(fx, "atkBuff"); if (!b) return false; b.byNeighbor = [n(m[1]), n(m[2])]; });
  // 自己的 AS 攻擊次數提升為 N 次並提升攻擊力；「M 連鎖以上時又再提升（效果值：V2）」＝atkBuff 的 extra；再帶「持續回合數增加 K」時拆成未達／達成兩組（回合數也同步加到 AS 次數）
  take(c, /(?:並?在(\d+)回合之內，)?將自己的AS攻擊次數提升為(\d+)次，[且並]*提升攻擊力(?:(\d+)回合)?（效果值：(\d+)）(?:，(\d+)連鎖以上時又再提升（效果值：(\d+)）(?:，持續回合數增加(\d+))?)?/, (m) => {
    const t = n(m[1] || m[3]), times = n(m[2]) - 1, v = n(m[4]);
    if (!m[5]) { fx.push({ type: "asExtra", self: true, times, turns: t }, { type: "atkBuff", value: v, turns: t, self: true }); return; }
    const hi = { chainAtLeast: n(m[5]) };
    if (!m[7]) { fx.push({ type: "asExtra", self: true, times, turns: t }, { type: "atkBuff", value: v, turns: t, self: true, extra: [{ cond: hi, value: n(m[6]) }] }); return; }
    for (const [cond, tt, vv] of [[{ not: hi }, t, v], [hi, t + n(m[7]), v + n(m[6])]]) fx.push({ type: "asExtra", self: true, times, turns: tt, cond }, { type: "atkBuff", value: vv, turns: tt, self: true, cond });
  });
  take(c, /將自己的AS攻擊次數提升為(\d+)次/, (m) => { const b = last(fx, "atkBuff"); if (!b || !b.turns) return false; fx.push({ type: "asExtra", self: true, times: n(m[1]) - 1, turns: b.turns }); }); // 前面的提升攻擊力規則先吃掉後半句時，回合數沿用那個 atkBuff
  take(c, /(?:在(\d+)回合之內，)?將全體隊友的AS攻擊次數提升為(\d+)次，並提升攻擊力（效果值：(\d+)）/, (m) => { fx.push({ type: "asExtra", who: null, times: n(m[2]) - 1, turns: n(m[1]) }, { type: "atkBuff", value: n(m[3]), turns: n(m[1]) }); });
  take(c, /(?:在(\d+)回合之內，)?賦予全體隊友提升AS攻擊次數和傷害的效果[(（]攻擊次數：(\d+)、傷害[：:](\d+)[)）]/, (m) => { fx.push({ type: "asExtra", who: null, times: n(m[2]) - 1, eff: n(m[3]), turns: n(m[1]) }); });
  // 依回答類別次數升階（任務累計）：突破極限倍率「依照回答X類別的次數，提升隊伍中「純屬性：Y」全體隊友提升能力數值上限值的效果N回合（效果值：2倍，5次以上：2.5倍，10次以上：3倍）」＝每階一個 limitBreak（cond catsAtLeast／catsBelow，只會有一個生效）；
  // 能力數值上限「並依照回答X類別的次數提升上限值（上限值：A，7次以上：B，15次以上：C）」＝statUp 的 cap＋逐階 capAdd
  take(c, /依照回答([^，。（）]+?)類別的次數，提升隊伍中「純屬性：(.)」全體隊友提升能力數值上限值的效果(\d+)回合（效果值：([\d.]+)倍，(\d+)次以上：([\d.]+)倍，(\d+)次以上：([\d.]+)倍）/, (m) => {
    const cats = catList(m[1]); if (!cats) return false;
    const ts = [[0, m[4]], [m[5], m[6]], [m[7], m[8]]];
    ts.forEach(([lo, v], i) => fx.push({ type: "limitBreak", turns: n(m[3]), mult: Number(v), attr: m[2], cond: { catsAtLeast: { cats, n: n(lo) }, ...(ts[i + 1] ? { catsBelow: { cats, n: n(ts[i + 1][0]) } } : {}) } }));
  });
  // 突破極限‧光：N 回合能力數值上限 ×M（引擎 limitBreak.mult，只對「純屬性：X」的卡生效）；掩護＝掛在該純屬性隊員身上，我方來源的 HP 損失每次最多扣固定值（引擎 ownLoss），條件是各隊員自己提升的能力數值
  take(c, /(?:賦予)?提升隊伍中「純屬性：(.)」全體隊友提升能力數值上限值的效果(\d+)回合（效果值：([\d.]+)倍）/, (m) => { fx.push({ type: "limitBreak", turns: n(m[2]), mult: Number(m[3]), attr: m[1] }); });
  // 突破極限（自己／自己加相鄰的純屬性隊友）：「在N回合之內，自己提升能力數值上限值的效果提升（效果值：2倍）」「提升自身以及隊伍中「純屬性：光」的相鄰隊友提升能力數值上限值的效果5回合（效果值：2倍）」；引擎 lbUnits
  take(c, /(?:在(\d+)回合之內，)?(?:提升)?(自己|自身以及隊伍中「純屬性：(.)」的相鄰隊友)提升能力數值上限值的效果(?:提升)?(?:(\d+)回合)?（效果值：([\d.]+)倍）/, (m) => { fx.push({ type: "limitBreak", turns: n(m[1] || m[4]), mult: Number(m[5]), ...(m[3] ? { adj: true, attr: m[3] } : { self: true }) }); });
  // 賦予 AS 範圍轉為全體化（N 回合，同突破極限；對象＝該純屬性的單屬性隊友；條件同掩護）
  take(c, /[，；和]?(?:攻擊力能力數值在(\d+)(?:以上)?(?:且HP能力數值在(\d+)以上)?|HP能力數值在(\d+)以上|攻擊力＆HP能力數值在(\d+)以上)時，?賦予AS範圍轉為全體化(?:的效果)?/, (m) => {
    const lb = last(fx, "limitBreak"); if (!lb) return false;
    fx.push({ type: "asAll", turns: lb.turns, attr: lb.attr, ...(lb.self ? { self: true } : lb.adj ? { adj: true } : {}), cond: { statUpAtLeast: { ...(m[1] || m[4] ? { atk: n(m[1] || m[4]) } : {}), hp: n(m[2] || m[3] || m[4] || 0) } } });
  });
  take(c, /[，；]?剩餘HP在(\d+)%以上時賦予提升傷害的效果（效果值：(\d+)）/, (m) => { const lb = last(fx, "limitBreak"); if (!lb) return false; fx.push({ type: "atkBuff", value: n(m[2]), turns: lb.turns, cond: { hpAbove: n(m[1]) } }); });
  take(c, /[，和]?(?:攻擊力能力數值在(\d+)以上(?:且HP能力數值在(\d+)以上)?|HP能力數值在(\d+)以上)時賦予掩護的?效果（效果值：(\d+)，對象：(答題攻擊發動中|特殊技能發動中)?從隊友(?:受到|承受)的傷害）（低於\d+傷害時無變化）/, (m) => {
    const lb = last(fx, "limitBreak"); if (!lb) return false;
    fx.push({ type: "cover", value: n(m[4]), turns: lb.turns, attr: lb.attr, ...(m[5] ? { mode: m[5][0] === "答" ? "as" : "ss" } : {}), cond: { statUpAtLeast: { ...(m[1] ? { atk: n(m[1]) } : {}), hp: n(m[2] || m[3] || 0) } } });
  });
  // 賦予 AS 狀態特效（對象：敵人處於這些狀態）：突破極限同一批對象、條件是各隊員提升的能力數值；引擎 asStateSp。shortcut: 「在敵方行動後造成的傷害則不列為對象」沒區分；只有 AS（「AS與攻擊特殊技能」那種 SS 側沒做，留 rest）
  take(c, /[，；和]?(?:(?:若)?攻擊力能力數值(?:在(\d+)以上|達到(\d+)以上)(?:且HP能力數值在(\d+)以上)?時?|(?:若)?HP能力數值(?:在(\d+)以上|超過(\d+))時?，?則?)賦予AS(?:與攻擊特殊技能)?狀態特效(?:的效果)?（效果值：(\d+)[，、]對象：([^）]+)）(?:（在敵方行動後造成的傷害則不列為對象）|（攻擊特殊技能為技能列表的攻擊「單體」、攻擊「全體」，比例傷害、在敵方行動後造成的傷害則不列為對象）)?/, (m) => {
    const lb = last(fx, "limitBreak"); if (!lb) return false;
    fx.push({ type: "asStateSp", value: n(m[6]), states: m[7].split("、"), ...(/與攻擊特殊技能/.test(m[0]) ? { ss: true } : {}), turns: lb.turns, attr: lb.attr, ...(lb.self ? { self: true } : lb.adj ? { adj: true } : {}), cond: { statUpAtLeast: { ...(m[1] || m[2] ? { atk: n(m[1] || m[2]) } : {}), hp: n(m[3] || m[4] || m[5] || 0) } } });
  });
  take(c, /（攻擊特殊技能為技能列表的攻擊「單體」、攻擊「全體」，比例傷害、在敵方行動後造成的傷害則不列為對象）/, () => { if (!fx.some((f) => f.type === "asStateSp" && f.ss)) return false; }); // 攻擊 SS＝類型表（引擎 isAtkSS）
  take(c, /（在敵方行動後造成的傷害則不列為對象）/, () => { if (!fx.some((f) => f.type === "asStateSp")) return false; }); // shortcut: AS 狀態特效不區分是不是敵方行動後造成的傷害
  take(c, /[，和]?(?:賦予)?提升(?:傷害|攻擊力)的效果（效果值：(\d+)）(?:，剩餘HP在(\d+)%以上時又再提升（效果值：(\d+)）)?/, (m) => { const lb = last(fx, "limitBreak"); if (!lb) return false; fx.push({ type: "atkBuff", value: n(m[1]), turns: lb.turns, ...(m[2] ? { extra: [{ cond: { hpAbove: n(m[2]) }, value: n(m[3]) }] } : {}) }); });
  take(c, /，?(?:並)?(?:給予|對)(左|右)方相鄰的?(?:單一|(\d+)名)?隊友(?:賦予|給予)?技能充填(?:的)?效果（效果值：(\d+)）/, (m) => { fx.push({ type: "chargeSide", dir: m[1] === "左" ? -1 : 1, count: m[2] ? n(m[2]) : 1, value: n(m[3]) }); });
  // 強化複屬性封印（類型）：N 回合的基礎能力數值提升（到期扣回，引擎 statExp；「不受詛咒影響」沒做＝shortcut: 詛咒照扣）＋同回合數的答題攻擊傷害／攻擊 SS 效果值提升（沿用同回合數，推測）＋封印答題複屬性攻擊（任務中，引擎 subSeal：AS 只認主屬性顏色）
  take(c, /提升(全體隊友|自身)(攻擊力與HP|攻擊力)?的?基礎能力數值(\d+)回合（(?:效果值|攻擊力＆HP)：(\d+)(?:、(\d+))?）/, (m) => { fx.push({ type: "statUp", atk: n(m[4]), hp: m[2] === "攻擊力" ? 0 : n(m[5] ?? m[4]), timed: n(m[3]), ...(m[1] === "自身" ? { self: true } : {}) }); });
  take(c, /（提升基礎能力數值的效果不受(?:敵方技能)?「?詛咒」?影響，亦不重複）/, () => {});
  // 「隊伍中「主屬性：水、複屬性：雷」的精靈越多，越提升水屬性全體隊友基礎能力數值N回合（攻擊力＆HP：X）（上限：5階段），並賦予提升答題攻擊傷害的效果（效果值：Y）（上限：5階段）」
  take(c, /隊伍中([「＜][^」＞]+[」＞])的精靈越多，越提升(.)屬性全體隊友基礎能力數值(\d+)回合（攻擊力＆HP：(\d+)）(?:（上限：(\d+)階段）)?/, (m) => { fx.push({ type: "statUp", per: n(m[4]), scale: "perCount", perWho: parseWho(m[1]), stages: m[5] ? n(m[5]) : 5, filter: { attr: m[2] }, timed: n(m[3]) }); });
  take(c, /[，、]?[並再]?賦予提升答題攻擊傷害的效果（效果值：(\d+)）(?:（上限：\d+階段）)?/, (m) => { const t = fx.find((f) => f.type === "statUp" && f.timed && f.perWho); if (!t) return false; fx.push({ type: "atkBuff", value: 0, turns: t.timed, perCount: [{ who: t.perWho, eff: n(m[1]) }] }); });
  take(c, /，?剩餘HP在(\d+)%以下時提高提升基礎能力數值的效果（攻擊力＆HP：(\d+)）/, (m) => { const t = fx.find((f) => f.type === "statUp" && f.timed && f.atk != null); if (!t) return false; (t.extra ||= []).push({ cond: { hpBelow: n(m[1]) }, atk: n(m[2]) - t.atk, hp: n(m[2]) - t.hp }); });
  take(c, /，?隊伍中(?:精靈)?持有的屬性越多，?(?:又再|越)?提升(?:以任務中的)?(?:解答攻擊時給予的傷害效果值|答題攻擊傷害)(?:的效果)?（效果值：(\d+)）(?:（上限：\d+階段）)?/, (m) => {
    const t = fx.find((f) => f.type === "statUp" && f.timed); if (!t) return false;
    const b = last(fx, "atkBuff") || (fx.push({ type: "atkBuff", value: 0, turns: t.timed, ...(t.self ? { self: true } : {}) }), last(fx, "atkBuff")); (b.perCount ||= []).push({ attrs: true, eff: n(m[1]) });
  });
  take(c, /[，、]?[並再]?(?:賦予)?提升(攻擊特殊技能(?:傷害|效果值)?)?(與)?((?:以任務中的)?(?:解答攻擊時給予的傷害效果值|答題攻擊傷害)(?:的效果)?)?(?:的?效果)?（效果值：(\d+)(?:、(\d+))?）/, (m) => {
    const t = fx.find((f) => f.type === "statUp" && f.timed); if (!t || (!m[1] && !m[3])) return false;
    const ss = m[1] ? n(m[4]) : null, as = m[3] ? n(m[1] ? m[5] : m[4]) : null, w = t.self ? { self: true } : {};
    if (as != null) fx.push({ type: "atkBuff", value: as, turns: t.timed, ...w });
    if (ss != null) fx.push({ type: "ssAmpAll", value: ss, turns: t.timed, ...w });
  });
  take(c, /[，。]?[並再]?封印(?:任務中的)?答題複屬性攻擊/, () => { const t = fx.find((f) => f.type === "statUp" && f.timed); fx.push({ type: "subSeal", ...(t?.self ? { self: true } : {}) }); });
  take(c, /，?若處於複屬性封印狀態則全體隊友不用蓄力即可發動/, () => { c.note.push("複屬性封印時免蓄力（蓄力未模擬）"); });
  take(c, /，?若處於複屬性轉換狀態則全體隊友不用蓄力即可發動/, () => { c.note.push("複屬性轉換時免蓄力（蓄力未模擬）"); });
  // 其他條件的免蓄力（詛咒或異常、突破極限、潛在結晶 0 個、強化特定 AS）；句尾可帶「（部份特殊問題類型除外）」。蓄力本身沒模擬（chargeUp 只警告），所以免蓄力條件沒有數值可算
  take(c, /[，。]?(?:若(?:自身)?處於(?:詛咒或異常|突破極限)狀態，?則?|若裝備中的潛在結晶為0個，則|處於強化特定AS狀態時)(?:全體隊友)?不用蓄力即可發動(?:（部[份分]特殊問題類型除外）)?/, () => { c.note.push("特定狀態免蓄力（蓄力未模擬）"); });
  take(c, /，?若處於複屬性封印狀態則持續回合數提升為(\d+)/, (m) => { c.note.push(`複屬性封印時保護連鎖數 ${m[1]} 回合（模擬器沒有複屬性封印）`); });
  take(c, /(?:[在於]\d+回合內，依照(?:答題攻擊給予敵方傷害的次數|AS的發動個數))?(?:賦予)?隊伍中((?:[＜「][^＞」]+[＞」](?:或)?)+)全體隊友提升AS攻擊次數和傷害的效果(?:(\d+)回合)?（攻擊次數：(\d+)[、，）]\s*(?:（?傷害：(\d+))?[）)]?/, (m) => {
    const turns = n(m[2] || (text.match(/(\d+)回合內/) || [0, 3])[1]);
    fx.push({ type: "asExtra", who: parseWho(m[1]), times: n(m[3]) - 1, eff: m[4] ? n(m[4]) : 0, turns });
  });
  // 物理反擊（技能反擊待機）
  take(c, /(?:全體隊友)?(?:技能、多段式|多段式|技能|自己行動)(?:物理)?反擊待機(\d+)回合(?:，且(?:物理)?反擊時加重傷害（效果值：(\d+)）|\s*\[(\d+)%\])?/, (m) => { fx.push({ type: "counter", turns: n(m[1]), eff: m[2] ? n(m[2]) : m[3] ? n(m[3]) - 100 : 0 }); });
  // 物理反擊（充填）：待機 N 回合，每被敵人技能攻擊一次自己技能充填 +A，詛咒中再 +B（不反擊；引擎 counter.charge）
  take(c, /(\d+)回合以內，每遭到敵人的技能攻擊便讓技能充填\+(\d+)，遭到詛咒時則再(?:加|\+)(\d+)/, (m) => { fx.push({ type: "counter", turns: n(m[1]), eff: 0, charge: n(m[2]), chargeCursed: n(m[3]) }); });
  // 強化特定AS：N 回合內提升（X屬性／全屬性）全體隊友的 AS「名稱」效果值（連擊數：H、傷害：E／效果值：V），AS 類型沒有那個名稱就沒效果（引擎 asBoostOf 比對類型名）
  take(c, R("(?:在(\\d+)回合之內，)?提升(全屬性|(?:AT)屬性)全體隊友的AS((?:(?!（※不具備指定的AS時，沒有效果）).)+?)（※不具備指定的AS時，沒有效果）"), (m) => {
    const boosts = [];
    for (const seg of m[3].split(/，(?:並|又再|再)(?:提升)?AS/)) {
      const names = [...seg.matchAll(/「([^」]+)」/g)].map((x) => x[1]), hit = seg.match(/連擊數：(\d+)[、，]傷害：(\d+)/), vals = ((seg.match(/（(?:效果值|傷害)：([\d、]+)）/) || [])[1] || "").split("、").filter(Boolean).map(n);
      if (!names.length || !(hit || vals.length)) return false;
      names.forEach((k, i) => boosts.push(hit ? { skill: k, value: n(hit[2]), hits: n(hit[1]) } : { skill: k, value: vals.length === names.length ? vals[i] : vals[0] }));
    }
    fx.push({ type: "asBoostTeam", attrs: m[2] === "全屬性" ? null : attrList(m[2].replace(/屬性$/, "")), turns: n(m[1] || 1), boosts });
  });
  // 多段式反擊：shortcut: 段數維基沒寫，當成一般反擊（單段）；要精確等有實測段數再加 hits
  take(c, /[；，]?(?:剩餘HP在\d+%以下時|處於詛咒或異常狀態時|自身處於[^，；]*?狀態時|中毒狀態時|回復反轉狀態時)(?:又再|再度)多段式(?:物理)?反擊待機(?:\s*\[(\d+)%\])?/, (m) => { const k = last(fx, "counter"); if (!k) return false; if (m[1] && !k.eff) k.eff = n(m[1]) - 100; c.note.push("低 HP／異常時多段式反擊（段數不明，未模擬）"); });
  take(c, /，?且陷入敵方技能造成的反轉屬性狀態時，於物理反擊時加重傷害（效果值：\d+[）)]/, () => { if (!last(fx, "counter")) return false; c.note.push("反轉屬性狀態時反擊加重（未模擬）"); });
  take(c, /，?(?:且(?:剩餘HP在(\d+)%以下時，於?)?)?(?:物理)?反擊時加重傷害（效果值：(\d+)(?:，HP低於(\d+)%以下時：(\d+))?[）)]/, (m) => { const k = last(fx, "counter"); if (!k) return false; if (m[1]) (k.extra ||= []).push({ cond: { hpBelow: n(m[1]) }, eff: n(m[2]) }); else { k.eff += n(m[2]); if (m[3]) (k.extra ||= []).push({ cond: { hpBelow: n(m[3]) }, eff: n(m[4]) - n(m[2]) }); } });
  take(c, /[；，](?:剩餘HP在(\d+)%以下時|(處於詛咒或異常狀態時))又再加重傷害（效果值：(\d+)[）)]/, (m) => { const k = last(fx, "counter"); if (!k) return false; (k.extra ||= []).push({ cond: m[1] ? { hpBelow: n(m[1]) } : { cursed: true }, eff: n(m[3]) }); });
  // 虛無之瞳：N 回合後秒殺（Boss 等部分敵人無效）
  take(c, /(?:蓄力\d+回合，再)?(\d+)回合?後使敵方單體化為虛無/, (m) => { fx.push({ type: "timedKill", after: n(m[1]) }); });
  take(c, /賦予敵方單體(\d+)回後化為虛無的效果/, (m) => { fx.push({ type: "timedKill", after: n(m[1]) }); });
  take(c, /；?若給予敵方致命傷害則再增加(\d+)連鎖數/, (m) => { fx.push({ type: "chainPerKill", value: n(m[1]) }); });
  // 純屬性強化
  take(c, /單(.)屬性的精靈越多，單.屬性精靈造成的傷害強化越多(\d+)回合（上限值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", who: { pure: m[1] }, value: n(m[3]), scale: "pure", turns: n(m[2]) }); });
  take(c, /單(.)屬性的精靈越多，單(?:.)屬性精靈的(?:攻擊力和HP的能力數值|能力數值)就提升越多（上限值：(\d+)、(\d+)）/, (m) => { fx.push({ type: "statUp", who: { pure: m[1] }, atk: n(m[2]), hp: n(m[3]), scale: "pure" }); });
  // 融合強化（指定屬性）：屬性數越多，該屬性隊友的傷害強化越多（上限 5 屬性），可附帶永續提升（依屬性數縮放）；要排在下面的純屬性「永續提升」前面
  take(c, /隊伍中精靈持有的屬性越多，([火水雷光闇])屬性隊友造成的傷害強化越多(\d+)回合（(?:效果值|上限值)：(\d+)）(?:，?並永續提升攻擊力(和HP)?的能力數值（上限值：(\d+)(?:、(\d+))?）)?/, (m) => {
    fx.push({ type: "atkBuff", value: n(m[3]), scale: "attrs", turns: n(m[2]), filter: { attr: m[1] } });
    if (m[5]) fx.push({ type: "statUp", filter: { attr: m[1] }, atk: n(m[5]), hp: m[4] ? n(m[6] || m[5]) : 0, scale: "attrs" });
  });
  take(c, /，?並?永續提升攻擊力和HP的能力數值（上限值：(\d+)、(\d+)）/, (m) => { const p = (last(fx, "atkBuff") || {}).who; fx.push({ type: "statUp", who: p || null, atk: n(m[1]), hp: n(m[2]), scale: "pure" }); });
  take(c, /隊伍中[「＜]純屬性：(.)[」＞](?:的)?精靈?越多，賦予[「＜]純屬性：.[」＞](?:的)?全體隊友(?:提升傷害(?:的效果)?（上限值：(\d+)；持續回合數：(\d+)）和)?提升能力數值的效果（(?:攻擊力：(\d+)[、；]HP：(\d+)|攻擊力：(\d+)，HP：(\d+)|攻擊力＆HP：(\d+))）(?:（上限值：(\d+)）)?/, (m) => {
    if (m[2]) fx.push({ type: "atkBuff", who: { pure: m[1] }, value: n(m[2]), scale: "pure", turns: n(m[3]) });
    const atk = n(m[4] || m[6] || m[8]), hp = n(m[5] || m[7] || m[8]);
    fx.push({ type: "statUp", who: { pure: m[1] }, atk, hp, scale: "pure", ...(m[9] ? { cap: n(m[9]) } : {}) });
  });
  // 純屬性強化的加成：隊長時再提升（絕對值加在後面）、剩餘HP低時再提高到新的總值（＝加上與基本值的差；shortcut: 不依純屬性人數縮放，人數少時略多）
  take(c, /，?若為隊長時又再提升(?:能力數值)?（效果值：(\d+)、(\d+)）/, (m) => { const b = last(fx, "statUp"); if (!b || b.scale !== "pure") return false; (b.extra ||= []).push({ cond: { leader: true }, atk: n(m[1]), hp: n(m[2]) }); });
  take(c, /，?剩餘HP在(\d+)%以下時再提高提升能力數值的效果（攻擊力：(\d+)[、；]HP：(\d+)）/, (m) => { const b = last(fx, "statUp"); if (!b || b.scale !== "pure") return false; (b.extra ||= []).push({ cond: { hpBelow: n(m[1]) }, atk: n(m[2]) - b.atk, hp: n(m[3]) - b.hp }); });
  // 統一強化
  take(c, /隊伍中([「＜][^」＞]+[」＞])的?精靈越多，(?:提升|賦予)[「＜][^」＞]+[」＞]的?全體隊友提升能力數值的效果（(?:攻擊(?:力)?：(\d+)、HP：(\d+)|攻擊力＆HP：(\d+))[，、）]?(?:（)?(?:上限值：(\d+))?）?/, (m) => {
    fx.push({ type: "statUp", who: parseWho(m[1]), atk: n(m[2] || m[4]), hp: n(m[3] || m[4]), scale: "unify", ...(m[5] ? { cap: n(m[5]) } : {}) });
  });
  // 能力數值上限依回答類別次數升階（任務累計）：「依照回答X類別的次數提升上限值（上限值：A，N次以上：B，M次以上：C）」＝cap A＋逐階 capAdd（引擎 statUp extra）
  take(c, /，?並?依照回答([^，。（）]+?)類別的次數提升上限值（上限值：(\d+)，(\d+)次以上：(\d+)，(\d+)次以上：(\d+)）/, (m) => {
    const s = last(fx, "statUp"), cats = catList(m[1]); if (!s || !cats || s.cap != null) return false;
    s.cap = n(m[2]); s.extra = [...(s.extra || []), { cond: { catsAtLeast: { cats, n: n(m[3]) } }, capAdd: n(m[4]) - n(m[2]) }, { cond: { catsAtLeast: { cats, n: n(m[5]) } }, capAdd: n(m[6]) - n(m[4]) }];
  });
  take(c, /提升隊伍中([「＜][^」＞]+[」＞])全體隊友(\d+)(攻擊力?和HP|HP|攻擊力?)，同屬性的精靈越多，提升的數值越大（效果值：(\d+)）（上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", who: parseWho(m[1]), per: n(m[4]), cap: n(m[5]), scale: "perCount", ...(m[3] === "HP" ? { only: "hp" } : /^攻擊/.test(m[3]) && !/HP/.test(m[3]) ? { only: "atk" } : {}) }); });
  // EX-AS（傳奇型態）的精靈數：每多一隻加一次效果值。EX-AS 數越多越大＝基礎值＋效果值×精靈數（上限值為總量；1000×4＋500＝4500，符合）
  take(c, /提升(?:(.)屬性)?全體隊友(\d+)攻擊力和HP，EX-AS的精靈越多，提升的數值越大（效果值：(\d+)）（上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", ...(m[1] ? { filter: { attr: m[1] } } : {}), base: n(m[2]), per: n(m[3]), cap: n(m[4]), scale: "perCount", perWho: { legend: true } }); });
  take(c, /賦予全體隊友提升能力數值的效果（攻擊力＆HP：(\d+)(?:，|）（)上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", value: n(m[1]), cap: n(m[2]) }); });
  // 基本值之後的條件加成：自身（施放者）詛咒或 HP 低時再提升（附帶上限值）。「若處於詛咒狀態時再提高提升能力數值的效果（攻擊力＆HP：V）」V＝詛咒時的總值
  take(c, /[，。；]?(?:自身處於詛咒(?:、複屬性封印)?狀態時|剩餘HP在(\d+)%以下時)，?(?:攻擊力和HP)?(?:又|則)?再提升(\d+)(?:攻擊力和HP)?(?:（上限值：(\d+)）)?/, (m) => {
    const b = last(fx, "statUp"); if (!b) return false;
    if (b.pendingCap) { if (!m[3]) return false; b.cap = n(m[3]); delete b.pendingCap; }
    (b.extra ||= []).push({ cond: m[1] ? { hpBelow: n(m[1]) } : /複屬性封印/.test(m[0]) ? { cursedOrSealed: true } : { cursed: true }, value: n(m[2]) });
  });
  take(c, /，?若處於詛咒狀態時再提高提升能力數值的效果（攻擊力＆HP：(\d+)）/, (m) => { const b = last(fx, "statUp"); if (!b || b.value == null) return false; (b.extra ||= []).push({ cond: { cursed: true }, value: n(m[1]) - b.value }); });
  take(c, /[，。；]?(?:剩餘HP在(\d+)%以下時則|若處於詛咒狀態則)又再提升(\d+)攻擊力和上限值/, (m) => { const b = last(fx, "statUp"); if (!b) return false; (b.extra ||= []).push({ cond: m[1] ? { hpBelow: n(m[1]) } : { cursed: true }, atk: n(m[2]), hp: 0, capAdd: n(m[2]) }); });
  take(c, /[，。；]?(?:剩餘HP在(\d+)%以下時則|若處於詛咒狀態則)攻擊力和上限值又再提升(\d+)/, (m) => { const b = last(fx, "statUp"); if (!b) return false; (b.extra ||= []).push({ cond: m[1] ? { hpBelow: n(m[1]) } : { cursed: true }, atk: n(m[2]), hp: 0, capAdd: n(m[2]) }); });
  take(c, /，?(?:與)?自己鄰近的同屬性隊友越少，?再提升(\d+)攻擊力和HP(?:（上限：(\d+)階段）)?/, (m) => { const b = last(fx, "statUp"); if (!b) return false; b.fewNeighbors = { per: n(m[1]), stages: m[2] ? n(m[2]) : 2 }; });
  // 鄰近隊友越少再加攻擊／加重傷害：每少 1 名 +效果值（階段上限預設 2）；「主、複屬性完全相同」＝exact。鄰近＝同排左右（引擎 drainUnits neighbors）。沒有前面的 atkBuff 時（無屬性變化）就補一個 value 0 的、回合數沿用減傷
  take(c, /，?(?:與)?自己(鄰近的同屬性|的主、複屬性完全相同的鄰近)隊友越少，?則?再(?:賦予)?(提升攻擊力|加重傷害)(?:的效果)?（效果值：(\d+)）(?:（上限：(\d+)階段）)?/, (m) => {
    const few = { per: n(m[3]), stages: m[4] ? n(m[4]) : 2, ...(m[1][0] === "的" ? { exact: true } : {}) };
    let b = m[2] === "加重傷害" ? last(fx, "damage") || last(fx, "atkBuff") : last(fx, "atkBuff"); // 無屬性變化的「加重傷害」＝攻擊提升
    if (!b && m[2] === "提升攻擊力") { const r = last(fx, "teamReduce"); if (!r) return false; fx.push((b = { type: "atkBuff", value: 0, turns: r.turns })); }
    if (!b) return false; b.fewNeighbors = few;
  });
  // 「（再）依照傳奇型態的精靈數提升N攻擊力和HP」：接在前一個能力提升後面，沿用它的上限值（500＋700×5＝4000 這類剛好等於上限）
  take(c, /(?:再?依照)?傳奇型態的精靈數(?:越多則又再)?提升(?:(\d+)攻擊力和HP|(?:能力)?數值(?:的效果)?（攻擊力(?:＆HP)?：(\d+)(?:，HP：\d+)?）)/, (m) => { const b = last(fx, "statUp"); fx.push({ type: "statUp", per: n(m[1] || m[2]), ...(b?.cap ? { cap: b.cap } : {}), scale: "perCount", perWho: { legend: true } }); });
  // SS 傷害：依隊伍中某型態精靈數提升初期效果值（每隻一次，上限 5 階段）
  take(c, /，?再依照隊伍中([「＜][^」＞]+[」＞])的精靈數提升初期效果值（效果值：(\d+)）(?:（上限：\d+階段）)?/, (m) => { const d = last(fx, "damage"); if (!d) return false; (d.perCount ||= []).push({ who: parseWho(m[1]), eff: n(m[2]) }); });
  // 盤面特效（賦予提升攻擊力／減輕傷害／增加連鎖數的效果）依某型態精靈數放大，上限值＝5 隻時的量；shortcut: 比例沿用統一系列，維基沒寫階段
  take(c, /賦予(提升攻擊力|減輕傷害|增加連鎖數)的效果，([＜「][^」＞]+[」＞])的精靈越多又再提升（上限值：(\d+)）/, (m) => { fx.push({ type: "panelSpecial", unify: { key: { 提升攻擊力: "atk", 減輕傷害: "reduce", 增加連鎖數: "chain" }[m[1]], who: parseWho(m[2]), cap: n(m[3]) } }); });
  // 與自己鄰近的同屬性隊友（左右各一）：傷害加重／提升鄰近隊友的攻擊 SS 效果值，1 名、2 名各一個值
  take(c, /，?(?:與)?自己鄰近的同屬性隊友越多則再加重傷害（1名：(\d+)、2名：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.byNeighbor = [n(m[1]), n(m[2])]; });
  take(c, /提升鄰近隊友的攻擊特殊技能效果值(\d+)回合（效果值：(\d+)），與自己鄰近的同屬性隊友越多效果值提升越多（1名：(\d+)、2名：(\d+)），攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，「比例削減」、「虛無之瞳」則不列為對象/, (m) => { fx.push({ type: "ssAmp", turns: n(m[1]), value: n(m[2]), byNeighbor: [n(m[3]), n(m[4])] }); });
  // SS 強化領域：全體隊友的攻擊 SS（攻擊（單體）／（全體））給予指定屬性的傷害效果值 +V，可依累積回復量／承受傷害量線性再提升到上限；領域效果（不是隊員狀態）。計數從上次放這個 SS 後算
  take(c, R("，?賦予領域，?提升全體隊友使用攻擊特殊技能時給予的(AT)屬性傷害效果值的效果(\\d+)回合（效果值：(\\d+)）(?:，並依照(?:任務中的)?(累積回復量|累計承受傷害量|累積承受傷害量)再提升效果值（上限值：(\\d+)萬(?:回復|傷害)?(\\d+)）)?（攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，「比例削減」、「虛無之瞳」則不列為對象）(?:，並再賦予左方相鄰隊友技能充填的效果（效果值：(\\d+)）)?(?:；若處於AS倍率強化狀態時，延長回合數到(\\d+)回合)?"), (m) => {
    // shortcut: 上限值當作「總效果值」（max＝上限−基礎），領域值在施放當下定值；要精準再改成持續累積
    fx.push({ type: "ssField", attrs: attrList(m[1]), turns: n(m[2]), value: n(m[3]), ...(m[4] ? { byCounter: [{ counter: m[4] === "累積回復量" ? "healed" : "damageTaken", cap: n(m[5]) * 1e4, max: n(m[6]) - n(m[3]) }] } : {}), ...(m[8] ? { turnsIfAsMult: n(m[8]) } : {}) });
    if (m[7]) fx.push({ type: "chargeLeft", value: n(m[7]) });
  });
  // 融合強化（指定屬性）：依屬性數
  take(c, /隊伍中精靈持有的屬性越多，提升(.)屬性(?:全體)?隊友越多(攻擊力和HP|HP|攻擊力)的能力數值（上限值：(\d+)(?:、(\d+))?）/, (m) => {
    const both = m[2] === "攻擊力和HP";
    fx.push({ type: "statUp", filter: { attr: m[1] }, atk: m[2] === "HP" ? 0 : n(m[3]), hp: m[2] === "攻擊力" ? 0 : both ? n(m[4] || m[3]) : n(m[3]), scale: "attrs" });
  });
  // 接在上面（指定屬性）後的「EX-AS的精靈越多又再提升」：與前面通用規則相同，但那條排在這個 statUp 之前，所以這裡再比一次
  take(c, /，?EX-AS的精靈越多又再提升（效果值：(\d+)）（上限：(\d+)階段）/, (m) => { const b = last(fx, "statUp"); if (!b?.filter) return false; fx.push({ type: "statUp", filter: b.filter, per: n(m[1]), scale: "perCount", perWho: { legend: true }, stages: n(m[2]), ...(b.hp === 0 ? { only: "atk" } : {}) }); });
  // 提升自己能力值
  take(c, /賦予自己攻擊力能力數值提升的效果（效果值：(\d+)，上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", self: true, atk: n(m[1]), hp: 0, cap: n(m[2]) }); });
  take(c, /提升(?:自己|自身)(\d+)攻擊力和HP(，並回復全部HP)?（上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", self: true, atk: n(m[1]), hp: n(m[1]), cap: n(m[3]) }); if (m[2]) fx.push({ type: "heal", pct: 100, self: true }); });
  take(c, /賦予全體隊友使敵方的異常狀態攻擊失效的效果\d+回合/, () => { c.note.push("異常狀態攻擊失效（未模擬）"); });
  take(c, /減少(自己|全體隊友)(\d+)HP，並?提升(?:全體隊友)?(\d+)攻擊力（上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", self: m[1] === "自己", atk: n(m[3]), hp: -n(m[2]), cap: n(m[4]) }); });
  take(c, /，?並回復全部HP/, () => { fx.push({ type: "heal", pct: 100, self: true }); });
  // 解除反轉大魔術：主、複屬性各打一次
  take(c, /給予敵方全體主、複屬性傷害（效果值：(\d+)(?:、詛咒狀態時：(\d+))?）/, (m) => { fx.push({ type: "damage", target: "all", attrs: ["self", "sub"], pct: n(m[1]), ignoreReflect, ...(m[2] ? { alt: { cond: { cursed: true }, pct: n(m[2]) } } : {}) }); });
  take(c, /，?反轉屬性精靈越多，則傷害又再提升（效果值：\d+）（上限：\d+階段）/, () => { c.note.push("依反轉屬性精靈數加重（我方沒有反轉狀態時為 0）"); });
  take(c, /，?並解除(?:全體隊友的)?反轉屬性(?:狀態)?/, () => {});
  take(c, /，?若處於詛咒狀態再加重傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; (d.extra ||= []).push({ cond: { cursed: true }, value: n(m[1]) }); });

  // 「（消耗）N連鎖時又再失效／減輕／延遲／縮短M回合」：前一個效果的回合數（縮短＝充填值）加成，引擎統一在 ssEffect 開頭加總
  // 剩餘HP在N%以下時又再延遲／縮短M回合：同樣接到前一個效果（condOf 讀得懂 hpBelow）
  take(c, /，?((?:消耗)?\d+連鎖(?:以上)?|剩餘HP在\d+%以下|自身處於(?:詛咒或異常|異常|中毒)狀態|若為隊長)時又再(失效|減輕|延遲|縮短)(\d+)回合/, (m) => {
    const d = last(fx, { 失效: "allyBlock", 減輕: "teamReduce", 延遲: "delay", 縮短: "chargeTeam" }[m[2]]);
    if (!d) { if (m[2] === "失效") { c.note.push("異常狀態攻擊失效的連鎖加成（未模擬）"); return; } return false; }
    (d.extra ||= []).push({ cond: condOf(m[1] + "時"), [m[2] === "縮短" ? "value" : "turns"]: n(m[3]) });
  });
  // 「消耗N連鎖時又再…」換成更強的版本（upgrade：換效果值／血量、延長回合）；引擎在 ssEffect 開頭套用
  take(c, /[，；]?消耗(\d+)連鎖時又再延長(\d+)回合(?:，並以(\d+)%HP狀態復活)?/, (m) => {
    const d = last(fx, "guts") || last(fx, "allyBlock"); if (!d) return false;
    d.upgrade = { cond: { consumeChain: n(m[1]) }, addTurns: n(m[2]), ...(m[3] ? { pct: n(m[3]) } : {}) };
  });
  // shortcut: 新門檻低於原本的（如 400→200 撐 25 回合）不模擬，留在 rest；要做再加雙層失效
  take(c, /[，；]?消耗(\d+)連鎖時(?:又再|，則)使(?:全體隊友)?(\d+)以下的全屬性傷害失效(?:(\d+)回合)?/, (m) => {
    const d = last(fx, "allyBlock"); if (!d || n(m[2]) <= d.value) return false;
    d.upgrade = { cond: { consumeChain: n(m[1]) }, value: n(m[2]), ...(m[3] ? { turnsTo: n(m[3]) } : {}) };
  });
  // shortcut: 「又再提升N回合（效果值：V）」當成自己 buff 換成 V 並多撐 N 回合（也可能是另疊一層），要查實測再改
  take(c, /[，；]?消耗(\d+)連鎖時又再提升(\d+)回合（效果值：(\d+)）/, (m) => {
    const b = last(fx, "atkBuff"); if (!b) return false;
    b.upgrade = { cond: { consumeChain: n(m[1]) }, addTurns: n(m[2]), value: n(m[3]) };
  });
  take(c, /）?[，；]?消耗(\d+)連鎖時又再弱化（效果值：(\d+)）/, (m) => { const w = last(fx, "attrWeaken"); if (!w) return false; (w.extra ||= []).push({ cond: { consumeChain: n(m[1]) }, value: n(m[2]) }); });
  take(c, /，?消耗(\d+)連鎖時再加重傷害（效果值：精靈數×(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d?.perAlive) return false; (d.extraPerAlive ||= []).push({ cond: { consumeChain: n(m[1]) }, value: n(m[2]) }); });
  // 括號寫法 [各A%,B%]／[+A%,+B%]：A 是平時、B 是消耗連鎖後（總值，所以加成＝B−A）
  take(c, R("給予敵方(全體|單體)(AT)屬性傷害，消耗(\\d+)連鎖時再加重傷害\\s*\\[各\\s*(\\d+)%\\s*[,/]\\s*(\\d+)%\\]"), (m) => {
    fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: n(m[4]), hits: 1, ignoreReflect, extra: [{ cond: { consumeChain: n(m[3]) }, value: n(m[5]) - n(m[4]) }] });
  });
  take(c, R("提升(?:(AT)屬性)?隊友的攻擊力(\\d+)回合，消耗(\\d+)連鎖時又再提升\\s*\\[\\+(\\d+)%,\\s*\\+(\\d+)%\\]"), (m) => {
    fx.push({ type: "atkBuff", value: n(m[4]), turns: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}), extra: [{ cond: { consumeChain: n(m[3]) }, value: n(m[5]) - n(m[4]) }] });
  });
  // --- s7：毒／持續回復／回復／延遲／阻隔 ---
  take(c, /給予敵方(全體|單體)毒攻擊固定(\d+)傷害(\d+)回合/, (m) => { fx.push({ type: "enemyPoison", target: T(m[1]), value: n(m[2]), turns: n(m[3]) }); });
  take(c, /(?:賦予|給予)敵方(全體|單體)中毒效果(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "enemyPoison", target: T(m[1]), value: n(m[3]), turns: n(m[2]) }); });
  take(c, /依照連鎖數賦予敵方(全體|單體)中毒效果(\d+)回合（效果值：(\d+)，(\d+)ch以上：(\d+)）/, (m) => { fx.push({ type: "enemyPoison", target: T(m[1]), value: { byChain: [[0, n(m[3])], [n(m[4]), n(m[5])]] }, turns: n(m[2]) }); });
  // 任務中回答過的顏色累計達 10／20 種：效果值逐級相加，20 種時再多撐 N 回合（「效果值：55000，10種顏色以上：110000，20種顏色以上：220000」是總值，所以加成＝差額）
  take(c, /依照回答的問題類型的顏色總數量賦予敵方(全體|單體)中毒效果(\d+)回合（效果值：(\d+)，(\d+)種顏色以上：(\d+)，(\d+)種顏色以上：(\d+)），\d+種顏色以上時持續回合數增加(\d+)/, (m) => {
    fx.push({ type: "enemyPoison", target: T(m[1]), value: n(m[3]), turns: n(m[2]), extra: [{ cond: { colorsTotalAtLeast: n(m[4]) }, value: n(m[5]) - n(m[3]) }, { cond: { colorsTotalAtLeast: n(m[6]) }, value: n(m[7]) - n(m[5]) }], extraTurns: [{ cond: { colorsTotalAtLeast: n(m[6]) }, turns: n(m[8]) }] });
  });
  take(c, /任務中回答的問題類型顏色數量為(\d+)種顏色以上時提升效果值（效果值：(\d+)），(\d+)種顏色以上時持續回合數增加(\d+)，再提升效果值（效果值：(\d+)）/, (m) => {
    const p = last(fx, "enemyPoison"); if (!p) return false;
    p.extra = [{ cond: { colorsTotalAtLeast: n(m[1]) }, value: n(m[2]) }, { cond: { colorsTotalAtLeast: n(m[3]) }, value: n(m[5]) }]; p.extraTurns = [{ cond: { colorsTotalAtLeast: n(m[3]) }, turns: n(m[4]) }];
  });
  take(c, /，?自身處於中毒狀態時(?=\s|$)/, () => { if (!fx.some((f) => f.type === "enemyPoison")) return false; c.note.push("自身中毒時才無視技能反彈（毒不會被反彈，不影響）"); });
  take(c, /(?:賦予(?:全體隊友)?持續回復的效果(\d+)回合|賦予持續回復全體隊友的HP(\d+)回合的效果|逐漸回復HP(\d+)回合)（效果值：(\d+)）/, (m) => { fx.push({ type: "regen", pct: n(m[4]), turns: n(m[1] || m[2] || m[3]) }); });
  take(c, /(?:為全體隊友賦予持續回復的效果(\d+)回合|賦予全體隊友持續回復(\d+)回合的效果)（效果值：(\d+)）/, (m) => { fx.push({ type: "regen", pct: n(m[3]), turns: n(m[1] || m[2]) }); });
  take(c, /回復(?:全體)?隊友(\d+)(?:點)?HP/, (m) => { fx.push({ type: "heal", pct: 0, flat: n(m[1]) }); });
  take(c, /回復一位隊友全部HP/, () => { fx.push({ type: "heal", pct: 100, one: true }); });
  take(c, R("回復(AT)屬性隊友全部HP"), (m) => { fx.push({ type: "heal", pct: 100, filter: { attrs: attrList(m[1]) } }); });
  take(c, /，?隊伍中單屬性的精靈數越多則回復更多（效果值：(\d+)）/, (m) => { const h = last(fx, "heal"); if (!h) return false; (h.perCount ||= []).push({ who: { anyPure: true }, eff: n(m[1]) }); });
  take(c, /，?隊伍中單屬性的精靈數越多則又再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "allyBlock"); if (!b) return false; (b.perCount ||= []).push({ who: { anyPure: true }, eff: n(m[1]) }); });
  take(c, /依照連鎖數延遲敵方全體的攻擊回合（效果值：(\d+)，(\d+)ch以上：(\d+)）/, (m) => { fx.push({ type: "delay", turns: { byChain: [[0, n(m[1])], [n(m[2]), n(m[3])]] } }); });
  take(c, /延遲敵方全體的攻擊回合（效果值：(\d+)，HP(\d+)%以下時：(\d+)）/, (m) => { fx.push({ type: "delay", turns: n(m[1]), extra: [{ cond: { hpBelow: n(m[2]) }, turns: n(m[3]) - n(m[1]) }] }); });
  // 阻隔傷害：依連鎖消耗數／詛咒／低 HP 換成更高的門檻（upgrade，同「消耗N連鎖時又再使…失效」）
  take(c, /依照連鎖消耗數，賦予全體隊友全屬性傷害失效(\d+)回合（效果值：(\d+)、消耗(\d+)ch時：(\d+)）/, (m) => { fx.push({ type: "allyBlock", value: n(m[2]), turns: n(m[1]), upgrade: { cond: { consumeChain: n(m[3]) }, value: n(m[4]) } }); });
  take(c, /使全體隊友的全屬性傷害失效(\d+)回合（效果值：(\d+)，詛咒狀態時：(\d+)）/, (m) => { fx.push({ type: "allyBlock", value: n(m[2]), turns: n(m[1]), upgrade: { cond: { cursed: true }, value: n(m[3]) } }); });
  take(c, /[，；]?(?:若)?(?:(?:剩餘)?HP在(\d+)%以下時|處於詛咒狀態時?)則使(?:全體隊友)?(\d+)以下的全屬性傷害失效/, (m) => {
    const d = last(fx, "allyBlock"); if (!d || n(m[2]) <= d.value) return false;
    d.upgrade = { cond: m[1] ? { hpBelow: n(m[1]) } : { cursed: true }, value: n(m[2]) };
  });

  // 有條件的加成（最後才比對，才接得到前面的傷害／強化／回復）
  take(c, R(COND + "[^（，。；]*?(?:再|又再)?(?:加重(?:傷害)?|提升(?:傷害)?|回復更多)（效果值：(\\d+)）"), (m) => {
    const d = last(fx, ["damage", "multiAttrDamage", "atkBuff", "heal", "timedDamage", "enemyPoison", "regen"]);
    if (!d) return false;
    (d.extra ||= []).push({ cond: condOf(m[0]), value: n(m[m.length - 3]) });
  });

  // 句中的連接詞殘留：「並僅賦予自己技能充填」（僅＝只有自己，fx 已是 chargeSelf）、「蓄力N回合之後」（chargeUp 已吃掉「蓄力N回合」）
  if (/自我犧牲/.test(type)) take(c, /僅(?=[\s，並]*(?:，|$))/, () => {});
  if (/蓄力\d+回合之後/.test(text)) take(c, /之後(?=[\s，]*$)/, () => {});
  take(c, /，?並完全回復全體隊友的HP/, () => { fx.push({ type: "heal", pct: 100 }); }); // 其他規則先吃掉各自的「並完全回復…」，剩下的才是單純的全回復（放最後）
  // 同理：句首的「增加連鎖數N次」與「回復自己（全部）HP」（決鬥、AS倍率強化變換問題類型…）放最後，免得搶走前面較長的規則
  take(c, /增加連鎖數(\d+)次/, (m) => { fx.push({ type: "chainAdd", value: n(m[1]) }); });
  take(c, /回復自[身己]全部HP/, () => { fx.push({ type: "heal", pct: 100, self: true }); });
  take(c, /回復自己的HP（效果值：(\d+)）/, (m) => { fx.push({ type: "heal", pct: n(m[1]), self: true }); });
  for (const f of fx) if (f.pendingCap) { delete f.pendingCap; c.rest += " 能力提升的上限值"; } // 沒接到句尾上限值的 statUp：留在 rest
  for (const re of NOOP) c.rest = c.rest.replace(re, " ");
  return finish(c);
}

// ---------- AS ----------
// 回答類別（動漫和遊戲／生活常識／文科／理科／計算／演藝／國語／運動／時事／英語／特殊問題類型（活動））→ 手順 (動／生／文／理／算／演／國／運／時／英／特)；引擎 st.counters["cat:文"] 任務累計，不因 SS 重置（玩家確認）
const CAT = { 動漫和遊戲: "動", 生活常識: "生", 文科: "文", 理科: "理", 計算: "算", 演藝: "演", 國語: "國", 運動: "運", 時事: "時", 英語: "英", 特殊問題類型: "特", "特殊問題類型（活動）": "特", 活動: "特" };
const catList = (s) => { const l = s.split(/[、，,・‧]/).map((x) => CAT[x.trim()]); return l.length && l.every(Boolean) ? l : null; };
const catConv = (x, cats) => (Array.isArray(x) ? x.map((y) => catConv(y, cats)) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => (k === "byChain" ? ["byCats", { cats, tiers: v }] : k === "chainAtLeast" ? ["catsAtLeast", { cats, n: v }] : [k, catConv(v, cats)]))) : x);
// AS 的「依照回答X、Y類別的次數…（效果值：A，N次以上：B…）」句：改寫成「依照連鎖數…（Nch以上）」交給原本的連鎖分段規則解析，再把連鎖分段換成類別次數（byCats／catsAtLeast）。
// 句子認不得（改寫後沒全部解析）就整句留在 rest；含「賦予額外效果」「答題類型」的句子不碰
const parseASWhole = (info) => { const r = parseAS1(info); return (r.status !== "full" && mergeParse("as", clean(info), r, moreAS(info))) || r; };
export function parseAS(info) {
  const r = parseASWhole(info), parts = clean(info).split("。").filter(Boolean);
  if (r.status === "full" || parts.length < 2) return r;
  // 整段看不完整時一句一句看：句子之間大多互相獨立（例：露庫莉雅「回復…更多。連續攻擊…」）；看懂得比較多才採用
  const ps = parts.map((t) => { const x = parseASWhole(t); return { ...x, rest: x.rest || (x.status === "none" ? t : "") }; }), rest = ps.map((x) => x.rest).filter(Boolean).join(" ｜ ");
  return rest.length < (r.rest || "").length ? { fx: ps.flatMap((x) => x.fx), status: rest ? "partial" : "full", rest, note: ps.flatMap((x) => x.note || []) } : r;
}
function parseAS1(info) {
  const items = [], rest = clean(info).split("。").filter((s) => {
    const m = s.match(/依照回答([^，。（）]+?)類別的次數/), cats = m && catList(m[1]);
    if (!cats || /賦予額外效果|答題類型|答題題型/.test(s)) return true;
    items.push({ cats, orig: s, body: s.replace(m[0], "依照連鎖數").replace(/(\d+)[次回題]以上/g, "$1ch以上") });
    return false;
  }).join("。");
  if (!items.length) return parseAS0(info);
  const base = parseAS0(rest), parts = items.map((it) => { const r = parseAS0(it.body); return r.status === "full" ? { ...r, fx: r.fx.map((f) => catConv(f, it.cats)) } : { fx: [], rest: it.orig, note: [] }; });
  const fx = [...base.fx, ...parts.flatMap((p) => p.fx)], rs = [base.rest, ...parts.map((p) => p.rest)].filter(Boolean).join(" ｜ ");
  return { fx, status: rs ? (fx.length ? "partial" : "none") : "full", rest: rs, note: [...(base.note || []), ...parts.flatMap((p) => p.note || [])] };
}
function parseAS0(info) {
  const text = clean(info);
  if (!text) return { fx: [], status: "none", rest: "" };
  const c = makeCtx(text);
  const fx = c.fx;
  // 開頭的條件：N連鎖可／連續答對N題可／剩餘HP在X%以上時，可
  let lead = null;
  take(c, /^(?:(\d+)連鎖時?可|連續答對(\d+)題可|剩餘HP在(\d+)%以上時，?可|剩餘HP在(\d+)%以下時，?可|(HP全滿)時，?可)/, (m) => {
    lead = m[1] || m[2] ? { chainAtLeast: n(m[1] || m[2]) } : m[3] ? { hpAbove: n(m[3]) } : m[5] ? { hpAbove: 100 } : { hpBelow: n(m[4]) };
  });
  // 效果前面緊接的條件優先，其次是句首條件
  const push = (f) => { if (!f.cond && (c.cur || lead)) f.cond = c.cur || lead; fx.push(f); };
  // 減傷的兩種條件寫法（要在一般的「減輕全體隊友的全屬性傷害」之前）：依潛在結晶數（0 個／1 個以上）、反轉主複屬性的次數達標
  take(c, /依照裝備中的潛在結晶減輕全體隊友的全屬性傷害（0個：(\d+)，1個以上：(\d+)）/, (m) => { push({ type: "asPartyReduce", value: { byCrystals: [n(m[1]), n(m[2])] }, stages: 1, cap: Math.max(n(m[1]), n(m[2])) }); });
  take(c, /反轉主、複屬性的次數為(\d+)次以上時減輕全體隊友的全屬性傷害（效果值：(\d+)）/, (m) => { push({ type: "asPartyReduce", value: n(m[2]), stages: 1, cap: n(m[2]), cond: { counterAtLeast: { k: "swaps", n: n(m[1]) } } }); });
  // 「（效果值：A，處於提升基礎能力數值狀態時：B）」B 是總值（同 statBoosted 的連擊寫法：加成＝B−A）
  take(c, /提升給予敵方單體的傷害（效果值：(\d+)，(?:處於提升基礎能力數值|基礎能力數值在提升)狀態時：(\d+)）/, (m) => { push({ type: "asDamage", target: "single", eff: n(m[1]), extra: [{ cond: { statBoosted: true }, eff: n(m[2]) - n(m[1]) }] }); });
  // 鄰近同屬性（K15-16，玩家確認）：左右兩位相鄰隊友都在且主複屬性與自己完全相同時（cond neighborsSame），當題：自己 AS 的複屬性強化攻擊 ×N（asTeamBuffMult）、右方相鄰隊友的 AS 傷害 ×0.1（asRightNeighborMult）、左方相鄰隊友充填 +N（asChargeLeft，可重複）；或 AS 發動 N 次（asRepeat）
  const NB = { neighborsSame: true };
  take(c, /鄰近的2名隊友的主、複屬性與自己完全相同時，提升自己的複屬性強化攻擊倍率（效果值：(\d+)倍），降低右方相鄰隊友的答題攻擊倍率（效果值：([\d.]+)倍），再賦予左方相鄰隊友技能充填的效果（效果值：(\d+)）/, (m) => {
    fx.push({ type: "asTeamBuffMult", k: n(m[1]), cond: NB }, { type: "asRightNeighborMult", value: Number(m[2]), cond: NB }, { type: "asChargeLeft", value: n(m[3]), cond: NB });
  });
  // 掩護：「（將）（X屬性全體隊友）來自隊友的傷害變化為N%的比例傷害（低於N%傷害時無變化）」＝隊友技能造成的扣血每次最多扣 MAXHP 的 N%，當題有效（引擎 asCover → covers.pct）
  take(c, R("[，、]?(?:並|且)?(?:將)?(?:(AT)屬性全體隊友)?來自隊友的傷害變化為(\\d+)%的比例傷害（低於\\2%傷害時無變化）"), (m) => { push({ type: "asCover", pct: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  // 依答題攻擊累積追加傷害量（任務累計，引擎 count extraDmg）分段加傷：「（效果值：A、N萬以上：B[、M萬以上：C]）」＝高一階換成更大的（extra 補差）；「…達N萬以上時又再提升（效果值：V）」＝另加 V
  const XT = (k, v) => ({ cond: { counterAtLeast: { k: "extraDmg", n: n(k) * 1e4 } }, eff: n(v) });
  take(c, R("依照答題攻擊所給予的累積追加傷害量提升給予(?:(AT)屬性)?敵方(單體|全體)的?(?:特效)?傷害（效果值：(\\d+)((?:[、，]\\d+萬以上：\\d+)+)）"), (m) => {
    const t = [...m[4].matchAll(/(\d+)萬以上：(\d+)/g)], lo = n(m[3]);
    push({ type: "asDamage", target: T(m[2]), eff: lo, ...(m[1] ? { onlyAttr: { attrs: attrList(m[1]) } } : {}), extra: t.map((x, i) => XT(x[1], n(x[2]) - (i ? n(t[i - 1][2]) : lo))) });
  });
  take(c, R("(?:消耗全體隊友MAXHP的(\\d+)%，)?提升給予(?:(AT)屬性(以外)?)?敵方(單體|全體)的?(?:特效)?傷害（效果值：(\\d+)），答題攻擊所給予的累積追加傷害量達(\\d+)萬以上時?又再提升（效果值：(\\d+)）"), (m0) => {
    if (m0[1]) push({ type: "asTeamCost", pct: n(m0[1]) });
    const m = [m0[0], ...m0.slice(2)];
    push({ type: "asDamage", target: T(m[3]), eff: n(m[4]), ...(m[1] ? { onlyAttr: { attrs: attrList(m[1]), except: !!m[2] } } : {}), extra: [XT(m[5], m[6])] });
  });
  take(c, /如果問題類型顏色數量為(\d)色以上則提升對敵方的傷害（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: "single", eff: n(m[2]), cond: { colorsAtLeast: n(m[1]) } }); }); // shortcut: 沒寫對象，當單體
  take(c, /，?自身處於詛咒、異常狀態時又再提升（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; (d.extra ||= []).push({ cond: { cursed: true }, eff: n(m[1]) }); }); // shortcut: 異常狀態沒建模，只看詛咒
  // 句子本身就含「N連鎖時」的分段寫法，要在 markConds 抽走條件之前比對
  take(c, /(?:(\d+)連鎖時(?:可)?(?:消耗全體隊友MAXHP的(\d+)%)?)?(?:提升給予|對)敵方(單體|全體)(?:的傷害|造成傷害)（效果值：(\d+)）((?:，\d+連鎖時(?:傷害提升|再提升|又再提升|又再進一步提升|更加提升)（效果值：\d+）)+)/, (m) => {
    let acc = n(m[4]); const tiers = m[1] ? [[0, 0], [n(m[1]), acc]] : [[0, acc]];
    for (const x of m[5].matchAll(/(\d+)連鎖時[^（]*（效果值：(\d+)）/g)) { acc += n(x[2]); tiers.push([n(x[1]), acc]); }
    if (m[2]) push({ type: "asTeamCost", pct: n(m[2]), ...(m[1] ? { cond: { chainAtLeast: n(m[1]) } } : {}) });
    push({ type: "asDamage", target: T(m[3]), eff: { byChain: tiers } });
  });
  // 「連續攻擊3次，4連鎖時再加重傷害 [共 200%, 300%]」
  take(c, /連續攻擊敵方(單體|全體)(\d+)次，(\d+)連鎖時再加重傷害\s*\[共?(\d+)%,(\d+)%\]/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: { byChain: [[0, n(m[4]) - 100], [n(m[3]), n(m[5]) - 100]] }, hits: n(m[2]) }); });
  // 依結晶數（拉吉特、凱涅斯）：傷害／連擊、自己的答題倍率、右邊隊友的答題倍率、自己的技能充填
  const byC = (a, b, c2) => ({ byCrystals: [Number(a), Number(b), Number(c2)] });
  take(c, /依照裝備中的潛在結晶數量?(?:提升給予敵方單體的傷害|連續攻擊敵方單體(\d+)次)（0個：(\d+)，1個：(\d+)，2個：(\d+)）/, (m) => { push({ type: "asDamage", eff: byC(m[2], m[3], m[4]), ...(m[1] ? { hits: n(m[1]) } : {}) }); });
  take(c, /，?依照裝備中的潛在結晶數量?提升自己的答題攻擊倍率（0個：([\d.]+)倍，1個：([\d.]+)倍，2個：([\d.]+)倍）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.selfMult = byC(m[1], m[2], m[3]); });
  take(c, /，?並?降低右方相鄰隊友的答題攻擊倍率（0個：([\d.]+)倍，1個：([\d.]+)倍，2個：([\d.]+)倍）/, (m) => { push({ type: "asRightNeighborMult", value: byC(m[1], m[2], m[3]) }); });
  take(c, /，?且再?賦予自身技能充填的效果（0個：(\d+)，1個：(\d+)，2個：(\d+)）/, (m) => { push({ type: "asSelfCharge", value: byC(m[1], m[2], m[3]) }); });
  // 依 AS 給予傷害的次數分段（拉修莉）
  take(c, /依照答題攻擊給予敵人傷害的次數連續攻擊敵方(單體|全體)(\d+)次（效果值：(\d+)((?:[、，]\d+次以上：\d+)*)）/, (m) => {
    const tiers = [[0, n(m[3])], ...[...m[4].matchAll(/(\d+)次以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    push({ type: "asDamage", target: T(m[1]), eff: { byAsHits: tiers }, hits: n(m[2]) });
  });
  // 連鎖＋顏色數兩個條件同時要成立（cond 同時放兩個 key，condOK 逐項檢查）
  take(c, /(\d+)連鎖且問題類型擁有(\d)種顏色，可提升給予敵方的傷害（效果值：(\d+)）；擁有3種顏色時又再提升\s*（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: "single", eff: n(m[3]), cond: { chainAtLeast: n(m[1]), colorsAtLeast: n(m[2]) }, extra: [{ cond: { colorsAtLeast: 3 }, eff: n(m[4]) }] }); });
  // 「5連鎖且剩餘HP在90%以上時，可提升給予敵方的傷害（效果值：600）」：兩個條件同時成立
  take(c, /(\d+)連鎖且剩餘HP在(\d+)%以上時，?可?提升給予敵方(單體|全體)?的傷害（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[3] || "單體"), eff: n(m[4]), cond: { chainAtLeast: n(m[1]), hpAbove: n(m[2]) } }); });
  // --- s4：舊式括號寫法 [A%,B%…]（A＝含基本 100% 的總倍率，其後是條件成立時的總值 → 加成＝差額）---
  take(c, /提升給予敵方的傷害，剩餘HP在(\d+)%(以上|以下)時(?:又)?再(?:加重傷害|提升)\[(\d+)%\??,(\d+)%\??\]/, (m) => { push({ type: "asDamage", target: "single", eff: n(m[3]) - 100, extra: [{ cond: m[2] === "以上" ? { hpAbove: n(m[1]) } : { hpBelow: n(m[1]) }, eff: n(m[4]) - n(m[3]) }] }); });
  take(c, /連續攻擊敵方單體(\d+)次，剩餘HP在(\d+)%以下時可連續攻擊(\d+)次且再加重傷害\[共(\d+)%,(\d+)%\]/, (m) => { const cond = { hpBelow: n(m[2]) }; push({ type: "asDamage", target: "single", eff: n(m[4]) - 100, hits: n(m[1]), hitsIf: { cond, hits: n(m[3]) }, extra: [{ cond, eff: n(m[5]) - n(m[4]) }] }); });
  take(c, /(連續攻擊敵方單體(\d+)次|提升給予敵方的傷害)，問題類型的顏色增加時(?:又)?再(?:加重傷害|提升)\[共?(\d+)%\??,(\d+)%\??,(\d+)%\??\]/, (m) => { push({ type: "asDamage", target: "single", eff: n(m[3]) - 100, ...(m[2] ? { hits: n(m[2]) } : {}), extra: [{ cond: { colorsAtLeast: 2 }, eff: n(m[4]) - n(m[3]) }, { cond: { colorsAtLeast: 3 }, eff: n(m[5]) - n(m[4]) }] }); });
  take(c, /提升給予敵方的傷害，(\d+)連鎖時又再提升\[(\d+)%\??,(\d+)%\??\]/, (m) => { if (!lead?.chainAtLeast) return false; push({ type: "asDamage", target: "single", eff: { byChain: [[0, 0], [lead.chainAtLeast, n(m[2]) - 100], [n(m[1]), n(m[3]) - 100]] } }); });
  take(c, /提升給予敵方的傷害，並吸收敵人的HP\[(\d+)%\??,(\d+)%\??\]/, (m) => { push({ type: "asDamage", target: "single", eff: n(m[1]) - 100, lifesteal: n(m[2]) }); });
  take(c, /提升給予敵方的傷害，並吸收敵人的HP，(\d+)連鎖時再加重傷害\[(\d+)%\??,(\d+)%\??,(\d+)%\??\]/, (m) => { push({ type: "asDamage", target: "single", eff: n(m[2]) - 100, lifesteal: n(m[4]), extra: [{ cond: { chainAtLeast: n(m[1]) }, eff: n(m[3]) - n(m[2]) }] }); });
  // 分散攻擊：[N%平均分散]＝含基本 100% 的總倍率
  take(c, /(?:發動)?分散攻擊以給予敵方全體(?:大量|巨大|特大|超大|極大)?傷害\[(\d+)%\??平均分散\]/, (m) => { push({ type: "asDamage", target: "spread", eff: n(m[1]) - 100 }); });
  take(c, /依照連鎖數對敵方全體發動分散攻擊（效果值：(\d+)((?:[，、]\d+ch以上：\d+)*)）/, (m) => {
    push({ type: "asDamage", target: "spread", eff: { byChain: [[0, n(m[1])], ...[...m[2].matchAll(/(\d+)ch以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])] } });
  });
  take(c, /(?:(\d+)連鎖時)?給予敵方全體分散攻擊（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: "spread", eff: n(m[2]), ...(m[1] ? { cond: { chainAtLeast: n(m[1]) } } : {}) }); });
  // 「連續答對N題」或「N連鎖」且問題類型 2 種顏色：[1色,2色,3色]；有「大幅」等形容詞也可
  take(c, /(?:(?:連續答對(\d+)題|(\d+)連鎖)且)?問題類型擁有2種顏色，?可(?:(?:超絕|超級特|超級|特|極)?[大中小]幅)?提升給予敵方的傷害[；，、]擁有3種顏色時又再(?:(?:超絕|超級特|超級|特|極)?[大中小]幅)?提升\[(\d+)%\??,(\d+)%\??,(\d+)%\??\]/, (m) => {
    push({ type: "asDamage", target: "single", eff: { byColors: [[1, n(m[3]) - 100], [2, n(m[4]) - 100], [3, n(m[5]) - 100]] }, ...(m[1] || m[2] ? { cond: { chainAtLeast: n(m[1] || m[2]) } } : {}) }); // 連續答對≈連鎖（同 condOf）
  });
  // --- s3：強化攻擊系（隊友增益）舊式 [+N%] 與句中含兩個條件的寫法（要在 markConds 之前）---
  const BUFS = "(?:超級)?(?:特大幅|極大幅|大幅|中幅|小幅|巨幅|進一步)?提[升昇]?(?:(AT)屬性)?(?:全屬性)?(?:全體)?隊友的?攻擊力";
  const BR = "\\[\\+(\\d+)%\\s*\\??,\\+(\\d+)%\\s*\\??\\]"; // [+30%,+40%]：基本、條件成立時的總量
  const fAt = (a) => (a ? { filter: { attrs: attrList(a) } } : {});
  const chainC = (x) => (x ? { cond: { chainAtLeast: n(x) } } : {});
  take(c, R("(?:(\\d+)連鎖時可?)?" + BUFS + "，(\\d+)連鎖時又再提升" + BR), (m) => { push({ type: "asTeamBuff", value: n(m[4]), ...fAt(m[2]), ...chainC(m[1]), extra: [{ cond: { chainAtLeast: n(m[3]) }, eff: n(m[5]) - n(m[4]) }] }); });
  take(c, R(BUFS + "，若為隊長時又再提升" + BR), (m) => { push({ type: "asTeamBuff", value: n(m[2]), ...fAt(m[1]), extra: [{ cond: { leader: true }, eff: n(m[3]) - n(m[2]) }] }); });
  take(c, R(BUFS + "，剩餘HP在(\\d+)%(以上|以下)時又再提升" + BR), (m) => { push({ type: "asTeamBuff", value: n(m[4]), ...fAt(m[1]), extra: [{ cond: m[3] === "以上" ? { hpAbove: n(m[2]) } : { hpBelow: n(m[2]) }, eff: n(m[5]) - n(m[4]) }] }); });
  take(c, R("(?:(\\d+)連鎖時可?)?" + BUFS + "，問題類型擁有(\\d)種顏色(?:以上)?時又再提升" + BR), (m) => { push({ type: "asTeamBuff", value: n(m[4]), ...fAt(m[2]), ...chainC(m[1]), extra: [{ cond: { colorsAtLeast: n(m[3]) }, eff: n(m[5]) - n(m[4]) }] }); });
  take(c, R("回復(AT)屬性隊友的HP，剩餘HP在(\\d+)%以下時回復更多；並" + BUFS + "，複屬性為(.)屬性時又再提升\\[(\\d+)%/(\\d+)%,\\+(\\d+)%/\\+(\\d+)%\\]"), (m) => { push({ type: "asHeal", pct: n(m[5]), ...fAt(m[1]), extra: [{ cond: { hpBelow: n(m[2]) }, eff: n(m[6]) - n(m[5]) }] }); push({ type: "asTeamBuff", value: n(m[7]), ...fAt(m[3]), subBonus: { attr: m[4], except: false, value: n(m[8]) - n(m[7]) } }); });
  // 「問題類型的顏色增加時又再提升[+20%,+40%,+70%]」＝1／2／3 色的總量（同回復的 [1色,2色,3色]）
  take(c, R(BUFS + "，問題類型的顏色增加時又再提升\\[\\+(\\d+)%\\s*\\??,\\+(\\d+)%\\s*\\??,\\+(\\d+)%\\s*\\??\\]"), (m) => { const v = [m[2], m[3], m[4]].map(n); push({ type: "asTeamBuff", value: v[0], ...fAt(m[1]), extra: [{ cond: { colorsAtLeast: 2 }, eff: v[1] - v[0] }, { cond: { colorsAtLeast: 3 }, eff: v[2] - v[1] }] }); });
  take(c, R("(?:(\\d+)連鎖時可?)?" + BUFS + "，並減輕(\\d+)%全屬性傷害\\[\\+(\\d+)%\\s*\\??\\]"), (m) => { push({ type: "asTeamBuff", value: n(m[4]), ...fAt(m[2]), ...chainC(m[1]) }); push({ type: "asPartyReduce", value: n(m[3]), stages: 1, cap: n(m[3]), ...chainC(m[1]) }); });
  take(c, R("若為隊長時，連續答對(\\d+)題可" + BUFS + "\\s*\\[\\+(\\d+)%\\s*\\??\\]"), (m) => { push({ type: "asTeamBuff", value: n(m[3]), ...fAt(m[2]), cond: { leader: true, chainAtLeast: n(m[1]) } }); }); // 近似：連續答對≈連鎖
  // 回復與攻擊併在一個括號：[回復量, +攻擊提升]
  take(c, R("回復(?:(AT)屬性)?(?:全體)?隊友的HP，並?" + BUFS.replace("隊友的?攻擊力", "(?:隊友的?)?攻擊力") + "\\[(\\d+)%\\s*\\??,\\+(\\d+)%\\s*\\??\\]"), (m) => { push({ type: "asHeal", pct: n(m[3]), ...fAt(m[1]) }); push({ type: "asTeamBuff", value: n(m[4]), ...fAt(m[2] || m[1]) }); });
  take(c, R(BUFS + "，並回復(?:(AT)屬性)?(?:全體)?隊友的HP，剩餘HP在(\\d+)%以下時回復更多\\[\\+(\\d+)%\\s*\\??,(\\d+)%/(\\d+)%\\]"), (m) => { push({ type: "asTeamBuff", value: n(m[4]), ...fAt(m[1]) }); push({ type: "asHeal", pct: n(m[5]), ...fAt(m[2]), extra: [{ cond: { hpBelow: n(m[3]) }, eff: n(m[6]) - n(m[5]) }] }); });
  take(c, /隊伍中沒有與自己相同主屬性的精靈時，提升全體隊友的攻擊力（效果值：(\d+)），並減輕(\d+)%全屬性傷害/, (m) => { const cond = { noSameMain: true }; push({ type: "asTeamBuff", value: n(m[1]), cond }); push({ type: "asPartyReduce", value: n(m[2]), stages: 1, cap: n(m[2]), cond }); });
  // 依隊友獲得狀態圖示的次數（引擎 counters.statusIcons）：對 X 屬性以外敵方單體發動特效（分段）；賦予減輕全屬性傷害（分段），N 次以上時再賦予右方相鄰隊友技能充填
  const ICT = "((?:[，、]\\d+次以上：\\d+)*)", icTiers = (a, s) => [[0, n(a)], ...[...s.matchAll(/(\d+)次以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
  take(c, R("依照隊友獲得狀態圖示的次數，對(AT)屬性(以外)?敵方(單體|全體)發動特效（效果值：(\\d+)" + ICT + "）"), (m) => { push({ type: "asDamage", target: T(m[3]), eff: { byIcons: icTiers(m[4], m[5]) }, onlyAttr: { attrs: attrList(m[1]), except: !!m[2] } }); });
  take(c, new RegExp("依照隊友獲得狀態圖示的次數，賦予減輕全屬性傷害的效果（效果值：(\\d+)" + ICT + "），(\\d+)次以上時再賦予右方相鄰隊友技能充填的效果（效果值：(\\d+)）"), (m) => {
    const t = icTiers(m[1], m[2]);
    push({ type: "asPartyReduce", value: { byIcons: t }, stages: 1, cap: Math.max(...t.map((x) => x[1])) }); // shortcut: 效果值隨次數遞減照原文照抄（17→15→10），若是「受到傷害％」要反過來時再改
    push({ type: "asChargeRight", value: n(m[4]), cond: { iconsAtLeast: n(m[3]) } });
  });
  // 依敵人合計 HP：增加連鎖數（未滿 X 萬：A、X 萬以上：B）；提升給予 X 屬性以外敵方單體的特效傷害（效果值：A，Y 萬以上：B）
  take(c, /依照敵人的合計HP賦予增加連鎖數的效果（未滿(\d+)萬：(\d+)[，、](\d+)萬以上：(\d+)）/, (m) => { push({ type: "asChainAdd", value: { byEnemyHp: [[0, n(m[2])], [n(m[3]) * 1e4, n(m[4])]] } }); });
  take(c, R("依照敵人的合計HP提升給予(AT)屬性以外敵方單體特效傷害（效果值：(\\d+)[，、](\\d+)萬以上：(\\d+)）"), (m) => { push({ type: "asDamage", target: "single", eff: { byEnemyHp: [[0, n(m[2])], [n(m[3]) * 1e4, n(m[4])]] }, onlyAttr: { attrs: attrList(m[1]), except: true } }); });
  // 依連鎖數提升給予敵方單體的傷害（10ch以上效果值：A，20ch以上：B，…，額外賦予自身技能充填１）：充填在最高一段才有（推測）
  take(c, /依照連鎖數提升給予敵方單體的傷害（(\d+)ch以上效果值：(\d+)((?:，\d+ch以上：\d+)*)，額外賦予自身技能充填[１1]）/, (m) => {
    const t = [[n(m[1]), n(m[2])], ...[...m[3].matchAll(/(\d+)ch以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    push({ type: "asDamage", target: "single", eff: { byChain: t } });
    push({ type: "asSelfCharge", value: 1, cond: { chainAtLeast: t.at(-1)[0] } });
  });
  // 依連鎖數提升某屬性全體隊友的攻擊力，擁有複屬性的精靈又再提升（效果值：A、B，20ch以上：A2、B2…）→ 全體 A 系列＋複屬性 B 系列兩個強化
  take(c, R("依照連鎖數，提升(AT)屬性全體隊友的攻擊力，擁有複屬性的精靈又再提升（效果值：(\\d+)、(\\d+)((?:[，、]\\d+ch以上：\\d+、\\d+)*)）"), (m) => {
    const ts = [...m[4].matchAll(/(\d+)ch以上：(\d+)、(\d+)/g)].map((x) => [n(x[1]), n(x[2]), n(x[3])]);
    for (const [i, who] of [[2, undefined], [3, { hasSub: true }]]) {
      let prev = n(m[i]); const extra = [];
      for (const t of ts) { extra.push({ cond: { chainAtLeast: t[0] }, eff: t[i - 1] - prev }); prev = t[i - 1]; }
      push({ type: "asTeamBuff", value: n(m[i]), filter: { attrs: attrList(m[1]) }, ...(who ? { who } : {}), extra });
    }
  });
  // 減輕全屬性傷害＋回復，隊伍中單屬性（純屬性）精靈越多再提升（效果值：減傷、回復各加 N，上限 5 階段）；要排在一般回復／減傷規則前面
  take(c, /減輕全屬性傷害（效果值：(\d+)），並回復全體隊友的HP（效果值：(\d+)），隊伍中單屬性的精靈越多則又再提升（效果值：(\d+)、(\d+)）（上限：(\d+)階段）/, (m) => {
    push({ type: "asPartyReduce", value: n(m[1]), stages: 1, cap: n(m[1]), perCount: [{ who: { anyPure: true }, eff: n(m[3]), max: n(m[5]) }] });
    push({ type: "asHeal", pct: n(m[2]), perCount: [{ who: { anyPure: true }, eff: n(m[4]), max: n(m[5]) }] });
  });
  markConds(c, true);

  // --- s3：句首／句中的條件片語（同 markConds：換成等長空白，條件記在結束位置）---
  const markC = (re, f) => { c.rest = c.rest.replace(re, (...m) => { c.condEnd.set(m[m.length - 2] + m[0].length, f(m)); return " ".repeat(m[0].length); }); };
  markC(/(?<![剩餘])HP(\d+)%以下時(?!：)，?可?(?=[^（，。；]*?(?:提升|回復|恢復))/g, (m) => ({ hpBelow: n(m[1]) }));
  markC(/(?<![剩餘])HP(\d+)%以上時(?!：)，?可?(?=[^（，。；]*?(?:提升|回復|恢復))/g, (m) => ({ hpAbove: n(m[1]) }));
  markC(/裝備中的潛在結晶為(\d+)個以下時，?可?/g, (m) => ({ crystalsAtMost: n(m[1]) }));
  markC(/隊伍中(.)屬性卡片在(\d+)張以下時，?可?/g, (m) => ({ partyAttrAtMost: { attr: m[1], n: n(m[2]) } }));

  // --- s3：強化攻擊系（隊友增益）---
  // 依「連鎖數／顏色數／SS 使用次數／發動的 AS 數／反轉次數」分段：基本值＋各段差額（extra）；第一段門檻 >1 時整個效果要達門檻才有
  const dimKey = (s) => (/連鎖數/.test(s) ? "chain" : /回答的問題類型的顏色總數量/.test(s) ? "colorsTotal" : /問題類型(?:的)?顏色數/.test(s) ? "colors" : /特殊技能的使用次數/.test(s) ? "ss" : /AS數量/.test(s) ? "asN" : /反轉/.test(s) && /次數/.test(s) ? "swap" : /隊友獲得狀態圖示的次數/.test(s) ? "icons" : null);
  const dimCond = (k, t) => ({ chain: { chainAtLeast: t }, colors: { colorsAtLeast: t }, colorsTotal: { colorsTotalAtLeast: t }, ss: { ssUsedAtLeast: t }, asN: { counterAtLeast: { k: "asCount", n: t } }, swap: { counterAtLeast: { k: "swaps", n: t } }, icons: { iconsAtLeast: t } })[k];
  const tiersOf = (s, k) => [...s.matchAll(/(?:(\d+)(?:ch|次|個|色|種顏色)(?:以上)?(?:效果值)?|效果值)：(\d+)/g)].map((x) => [x[1] ? n(x[1]) : k === "colors" ? 1 : 0, n(x[2])]);
  const dimFx = (k, body) => {
    const t = tiersOf(body, k); if (!k || /連擊數|傷害：/.test(body) || !(t.length >= 2 || (t.length && t[0][0] > 1))) return null;
    return { value: t[0][1], extra: t.slice(1).map((x, i) => ({ cond: dimCond(k, x[0]), eff: x[1] - t[i][1] })), ...(t[0][0] > 1 ? { cond: dimCond(k, t[0][0]) } : {}) };
  };
  const DH = "依[照據]([^，。；（）]{2,16}?)", DB = "((?:（[^（）]*）)+)", lastM = (m) => m[m.length - 3];
  take(c, R(DH + "回復(?:(AT)屬性)?(?:全體)?隊友的HP" + DB), (m) => { const d = dimFx(dimKey(m[1]), lastM(m)); if (!d) return false; const k = dimKey(m[1]), key = { chain: "byChain", colors: "byColors", ss: "bySsUsed", swap: "bySwaps" }[k]; // 同既有規則：能用 pick 分段的放 pct 表
    push({ type: "asHeal", ...(key && !d.cond ? { pct: { [key]: tiersOf(lastM(m), k) } } : { pct: d.value, extra: d.extra }), ...fAt(m[2]), ...(d.cond ? { cond: d.cond } : {}) }); });
  take(c, R(DH + BUFS + DB), (m) => { const d = dimFx(dimKey(m[1]), lastM(m)); if (!d) return false; push({ type: "asTeamBuff", value: d.value, ...fAt(m[2]), extra: d.extra, ...(d.cond ? { cond: d.cond } : {}) }); });
  take(c, R(DH + "減輕全體隊友的?全屬性傷害" + DB), (m) => { const d = dimFx(dimKey(m[1]), lastM(m)); if (!d) return false; push({ type: "asPartyReduce", value: d.value, stages: 1, cap: d.value, extra: d.extra, ...(d.cond ? { cond: d.cond } : {}) }); });
  take(c, R(DH + "連續攻擊敵方(單體|全體)(\\d+)次" + DB), (m) => { const k = dimKey(m[1]), d = dimFx(k, lastM(m)); if (!d) return false;
    const key = { chain: "byChain", colors: "byColors", ss: "bySsUsed", swap: "bySwaps" }[k]; // 同既有規則：能用 pick 分段的就放 eff 表
    push({ type: "asDamage", target: T(m[2]), hits: n(m[3]), ...(key ? { eff: { [key]: tiersOf(lastM(m), k) }, ...(d.cond ? { cond: dimCond(k, tiersOf(lastM(m), k)[0][0]) } : {}) } : { eff: d.value, extra: d.extra, ...(d.cond ? { cond: d.cond } : {}) }) }); });
  // 依顏色數：連擊數與傷害都分段（1種顏色的連擊數：3、傷害：400）
  take(c, /依照問題類型的顏色數量，對敵方(單體|全體)進行連續攻擊((?:（\d種顏色的連擊數：\d+[、，]傷害：\d+）)+)/, (m) => {
    const t = [...m[2].matchAll(/（(\d)種顏色的連擊數：(\d+)[、，]傷害：(\d+)）/g)].map((x) => [n(x[1]), n(x[2]), n(x[3])]);
    push({ type: "asDamage", target: T(m[1]), eff: { byColors: t.map((x) => [x[0], x[2]]) }, hits: { byColors: t.map((x) => [x[0], x[1]]) } });
  });
  // 依顏色數：提升攻擊力並減輕傷害（兩個效果值並排）
  take(c, R("依照問題類型的顏色數量提升(?:(AT)屬性)?全體隊友的攻擊力，並減輕全屬性傷害((?:（\\d種顏色效果值：\\d+、\\d+）)+)"), (m) => {
    const t = [...m[2].matchAll(/（(\d)種顏色效果值：(\d+)、(\d+)）/g)].map((x) => [n(x[1]), n(x[2]), n(x[3])]);
    push({ type: "asTeamBuff", value: t[0][1], ...fAt(m[1]), extra: t.slice(1).map((x, i) => ({ cond: { colorsAtLeast: x[0] }, eff: x[1] - t[i][1] })) });
    push({ type: "asPartyReduce", value: t[0][2], stages: 1, cap: t[0][2], extra: t.slice(1).map((x, i) => ({ cond: { colorsAtLeast: x[0] }, eff: x[2] - t[i][2] })) });
  });
  // 括號裡的條件值：（效果值：13，處於詛咒或異常狀態時：21）（效果值：9，HP50%以上時：16）（效果值：80，若為隊長時：200）
  // shortcut: 「異常狀態」「複屬性封印」模擬器沒有，只看詛咒；有再補
  const parenCond = (s) => { let m; return /^(?:處於|陷入)?詛咒或(?:異常|複屬性封印)狀態時$/.test(s) ? (/封印/.test(s) ? { cursedOrSealed: true } : { cursed: true }) : (m = s.match(/^HP(\d+)%以下時$/)) ? { hpBelow: n(m[1]) } : (m = s.match(/^HP(\d+)%以上時$/)) ? { hpAbove: n(m[1]) } : (m = s.match(/^HP(\d{4,})以上時$/)) ? { maxHpAtLeast: n(m[1]) } : /^處於提升基礎能力數值或強化反轉狀態時$/.test(s) ? { statBoosted: true } : /^若為隊長時$/.test(s) ? { leader: true } : null; };
  take(c, R("(?:依照HP能力數值)?回復(?:(AT)屬性)?(?:全體)?隊友的HP（效果值：(\\d+)[，、]([^：（）]+)：(\\d+)）"), (m) => { const cd = parenCond(m[3]); if (!cd) return false; push({ type: "asHeal", pct: n(m[2]), ...fAt(m[1]), extra: [{ cond: cd, eff: n(m[4]) - n(m[2]) }] }); });
  take(c, R("(?:依照HP能力數值)?" + BUFS + "（效果值：(\\d+)[，、]([^：（）]+)：(\\d+)）"), (m) => { const cd = parenCond(m[3]); if (!cd) return false; push({ type: "asTeamBuff", value: n(m[2]), ...fAt(m[1]), extra: [{ cond: cd, eff: n(m[4]) - n(m[2]) }] }); });
  // 回復＋攻擊併寫：回復全體隊友的HP並提升攻擊力（效果值：5、80）
  take(c, R("回復(?:(AT)屬性)?(?:全體)?隊友的HP並提升攻擊力（效果值：(\\d+)、(\\d+)）"), (m) => { push({ type: "asHeal", pct: n(m[2]), ...fAt(m[1]) }); push({ type: "asTeamBuff", value: n(m[3]), ...fAt(m[1]) }); });
  take(c, /減輕全體隊友的(\d+)%全屬性傷害並提升攻擊力（效果值：(\d+)）/, (m) => { push({ type: "asPartyReduce", value: n(m[1]), stages: 1, cap: n(m[1]) }); push({ type: "asTeamBuff", value: n(m[2]) }); });
  // 加了形容詞（大幅／巨幅…）、「提昇」、「提水屬性」、「進一步提升」、少了「的」的單純強化：一般規則吃不到
  take(c, R("(?=(?:超級)?(?:特大幅|極大幅|大幅|中幅|小幅|巨幅)|進一步|提昇|提[火水雷光闇無]|提升?[^，。；（）]*?隊友攻擊力)" + BUFS + "（效果值：(\\d+)）"), (m) => { push({ type: "asTeamBuff", value: n(m[2]), ...fAt(m[1]) }); });
  // 隊伍中單屬性／純屬性／持有的屬性越多，提升（指定屬性）隊友的攻擊力（效果值）：本身就是 perCount 的主體
  const PCW = (m1) => (m1 === "精靈持有的屬性" ? { attrs: true } : { who: { anyPure: true } }), PCM = (m) => (m && n(m) !== 5 ? { max: n(m) } : {});
  take(c, R("隊伍中(單屬性|純屬性|精靈持有的屬性)(?:的精靈)?(?:越多|愈多)(?:，則|，|則)(?:又再)?提升(?:越多)?(?:(AT)屬性)?(?:全體)?隊友的?攻擊力（效果值：(\\d+)）(?:（上限：(\\d+)階段）)?"), (m) => { push({ type: "asTeamBuff", value: 0, ...fAt(m[2]), perCount: [{ ...PCW(m[1]), eff: n(m[3]), ...PCM(m[4]) }] }); });
  // 減輕傷害本身隨隊伍組成增加（沒有基本值）：隊伍中EX-AS的精靈越多，更加減輕全體隊友的全屬性傷害（效果值：5）
  take(c, /隊伍中(?:的)?(單屬性的精靈|純屬性的精靈|EX-AS的精靈)(?:越多|愈多)，(?:更加|越)減輕全體隊友的?全屬性傷害（效果值：(\d+)）(?:（上限：(\d+)階段）)?/, (m) => { push({ type: "asPartyReduce", value: 0, stages: 1, cap: 0, perCount: [{ who: m[1] === "EX-AS的精靈" ? { legend: true } : { anyPure: true }, eff: n(m[2]), ...PCM(m[3]) }] }); });
  take(c, /減輕全體隊友的全屬性傷害，(?=隊伍中種族數越多)/, () => { push({ type: "asPartyReduce", value: 0, stages: 1, cap: 0 }); });
  take(c, /[；，]?再?提升(?:全屬性)?複屬性隊友的攻擊力（效果值：(\d+)）/, (m) => { push({ type: "asTeamBuff", value: n(m[1]), who: { hasSub: true } }); });
  take(c, R("問題類型擁有2種或3種顏色時，?可?" + BUFS + "（效果值：(\\d+)、(\\d+)）"), (m) => { push({ type: "asTeamBuff", value: n(m[2]), ...fAt(m[1]), cond: { colorsAtLeast: 2 }, extra: [{ cond: { colorsAtLeast: 3 }, eff: n(m[3]) - n(m[2]) }] }); });
  // 種族／連擊類（獨立成一段攻擊，不依賴前面的效果）
  take(c, /，?消耗全體隊友的MAXHP(\d+)%，?/, (m) => { push({ type: "asTeamCost", pct: n(m[1]) }); });
  take(c, /種族為([^，。；（）的]+?)的精靈越多，連續攻擊敵方(單體|全體)(\d+)次（效果值：(\d+)）(?:（上限：\d+階段）)?/, (m) => { push({ type: "asDamage", target: T(m[2]), eff: 0, hits: n(m[3]), perRace: { races: m[1].split("、"), eff: n(m[4]) } }); });
  take(c, /問題類型擁有(\d)種顏色時，連續攻擊敵方(單體|全體)(\d+)次（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[2]), eff: n(m[4]), hits: n(m[3]), cond: { colorsAtLeast: n(m[1]) } }); });
  take(c, /連續攻擊敵方(\d+)次（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: "single", eff: n(m[2]), hits: n(m[1]) }); });
  // 基礎能力數值在提升／強化反轉狀態時連擊數與傷害改變
  take(c, /對敵方(單體|全體)進行連續攻擊（連擊數：(\d+)[，、]傷害：(\d+)）（基礎能力數值在(?:提升狀態或強化反轉狀態|提升狀態)時連擊數：(\d+)[，、]傷害：(\d+)）/, (m) => { const cond = { statBoosted: true }; push({ type: "asDamage", target: T(m[1]), eff: n(m[3]), hits: n(m[2]), hitsIf: { cond, hits: n(m[4]) }, extra: [{ cond, eff: n(m[5]) - n(m[3]) }] }); });
  // 以下是「接到前面已解析出的回復／攻擊提升」的規則：要等一般規則解析完才能跑（s3Late，在最後的加成之前呼叫）
  const s3Late = () => {
    const lastBuff = () => last(fx, "asTeamBuff") || last(fx, "asDamage"), lastHeal = () => last(fx, "asHeal");
    const xtra = (kind, cond, eff) => { const d = /回復|恢復/.test(kind) ? lastHeal() : lastBuff(); if (!d || !cond) return false; (d.extra ||= []).push({ cond, eff }); };
    take(c, /不但(回復|恢復)更多（效果值：(\d+)），又可/, (m) => xtra(m[1], c.cur, n(m[2])));
    take(c, /若為隊長時?則?(回復|恢復|提升)更多（效果值：(\d+)）/, (m) => xtra(m[1], { leader: true }, n(m[2])));
    take(c, /，?若(?:回答快|於(\d+)秒之內回答)則?(回復更多|又再提升|再提升|提升更多)（效果值：(\d+)）/, (m) => xtra(m[2], { fastAnswer: true, ...(m[1] ? { within: n(m[1]) } : {}) }, n(m[3]))); // shortcut: 「上限N階段」的逐階段加成只算一次，要精確再依回答時間分段
    take(c, /(回復|恢復|提升)更多（效果值：(\d+)）/, (m) => (c.cur ? xtra(m[1], c.cur, n(m[2])) : false));
    take(c, /，?(?:問題類型的顏色增加時)(回復|提升)更多（效果值：(\d+)、(\d+)）/, (m) => { const d = m[1] === "回復" ? lastHeal() : lastBuff(); if (!d) return false; (d.extra ||= []).push({ cond: { colorsAtLeast: 2 }, eff: n(m[2]) }, { cond: { colorsAtLeast: 3 }, eff: n(m[3]) - n(m[2]) }); });
    take(c, /，?(?:若處於)?(?:陷入)?詛咒狀態或異常狀態時又再提升（效果值：(\d+)、(\d+)）/, (m) => { const a = lastHeal() || last(fx, "asPartyReduce"), b = last(fx, "asTeamBuff"); if (!a || !b) return false; (a.extra ||= []).push({ cond: { cursed: true }, eff: n(m[1]) }); (b.extra ||= []).push({ cond: { cursed: true }, eff: n(m[2]) }); });
    // 「條件時（又再進一步）提升（效果值：回復/減傷, 攻擊）」兩個值：前者給回復（或減傷）、後者給攻擊
    take(c, /(?:又?再)?(?:進一步)?(?:提升效果值|效果值提升|提升)（效果值：(\d+)、(\d+)）/, (m) => { const a = lastHeal() || last(fx, "asPartyReduce"), b = last(fx, "asTeamBuff"); if (!c.cur || !a || !b) return false; (a.extra ||= []).push({ cond: c.cur, eff: n(m[1]) }); (b.extra ||= []).push({ cond: c.cur, eff: n(m[2]) }); });
    take(c, /，?問題類型在(\d)種顏色以上時又再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; (b.extra ||= []).push({ cond: { colorsAtLeast: n(m[1]) }, eff: n(m[2]) }); });
    take(c, /，?發動的AS數量為(\d+)個以上時再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; (b.extra ||= []).push({ cond: { counterAtLeast: { k: "asCount", n: n(m[1]) } }, eff: n(m[2]) }); });
    take(c, /，?任務中回答的問題類型的顏色為(\d+)種顏色以上時回復更多（效果值：(\d+)）/, (m) => { const h = lastHeal(); if (!h) return false; (h.extra ||= []).push({ cond: { colorsTotalAtLeast: n(m[1]) }, eff: n(m[2]) }); });
    take(c, /，?特殊技能處於封印狀態時，攻擊力再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; (b.extra ||= []).push({ cond: { sealed: true }, eff: n(m[1]) }); }); // shortcut: 引擎讓封印中的精靈不發動 AS，所以這段實際上不會生效
    take(c, /，?HP(\d+)%以下則再回復（效果值：(\d+)）/, (m) => { const h = lastHeal(); if (!h) return false; (h.extra ||= []).push({ cond: { hpBelow: n(m[1]) }, eff: n(m[2]) }); });
    take(c, /[；，]?擁有複屬性的精靈(?:時又再|再)提升（效果值：(\d+)）/, (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; b.subBonus = { any: true, value: n(m[1]) }; });
    // 「再提升攻擊力（效果值）」前面沒有攻擊提升時就是獨立的條件攻擊提升
    take(c, /(?:又)?再提升攻擊力（效果值：(\d+)）/, (m) => { const b = last(fx, "asTeamBuff"), h = lastHeal(); if (b && c.cur) (b.extra ||= []).push({ cond: c.cur, eff: n(m[1]) }); else if (!b && c.cur) push({ type: "asTeamBuff", value: n(m[1]), ...(h?.filter ? { filter: h.filter } : {}) }); else return false; });
    take(c, /(?:若為|種族為)([^，。；（）的]+?)時回復更多（效果值：(\d+)）/, (m) => { const h = lastHeal(); if (!h) return false; h.raceBonus = { races: m[1].split(/[、或]/), eff: n(m[2]) }; });
    take(c, /((?:[「＜][^」＞]+[」＞][與及]?)+)的?精靈越多則回復更多（效果值：(\d+)）(?:（上限：\d+階段）)?/, (m) => { const h = lastHeal(), who = parseWho(m[1]); if (!h || !who) return false; (h.perCount ||= []).push({ who, eff: n(m[2]) }); });
    take(c, /擁有複屬性的精靈越多又再提升越多（效果值：(\d+)）/, (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; (b.perCount ||= []).push({ who: { hasSub: true }, eff: n(m[1]) }); });
    take(c, /種族為([^，。；（）的]+?)的精靈越多則回復更多（效果值：(\d+)）(?:（上限：(\d+)階段）)?/, (m) => { const h = lastHeal(); if (!h) return false; (h.perCount ||= []).push({ races: m[1].split("、"), eff: n(m[2]), ...(m[3] && n(m[3]) !== 5 ? { max: n(m[3]) } : {}) }); });
    // 兩個效果值的 perCount：回復＋攻擊／攻擊＋減傷
    take(c, /，?(?:當)?隊伍中(單屬性的精靈|純屬性的精靈|精靈持有的屬性|擁有複屬性的精靈)(?:越多|愈多)(?:則|，)?(?:則)?(?:又再提升|效果值提升越多|越提升效果值)（效果值：(\d+)、(\d+)）(?:（上限：(\d+)階段）)?/, (m) => {
      const h = lastHeal(), b = last(fx, "asTeamBuff"), r = last(fx, "asPartyReduce"), [x, y] = h ? [h, b] : [b, r];
      if (!x || !y) return false;
      const pc = (e) => ({ ...(m[1] === "精靈持有的屬性" ? { attrs: true } : m[1] === "擁有複屬性的精靈" ? { who: { hasSub: true } } : { who: { anyPure: true } }), eff: e, ...(m[4] && n(m[4]) !== 5 ? { max: n(m[4]) } : {}) });
      (x.perCount ||= []).push(pc(n(m[2]))); (y.perCount ||= []).push(pc(n(m[3])));
    });
    take(c, /，?回答時間越快又再提升（效果值：(\d+)、(\d+)）(?:（上限：(\d+)階段）)?/, (m) => { const h = lastHeal(), b = last(fx, "asTeamBuff"); if (!h || !b) return false; const k = n(m[3] || 1); (h.extra ||= []).push({ cond: { fastAnswer: true }, eff: n(m[1]) * k }); (b.extra ||= []).push({ cond: { fastAnswer: true }, eff: n(m[2]) * k }); }); // shortcut: 假設都答最快（取滿階段）
    take(c, /，?隊伍中持有的屬性越多(?:時則|則|時)?再提升連擊數，加重連擊傷害（效果值：(\d+)、(\d+)）(?:（上限：\d+階段）)?/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; (d.perCount ||= []).push({ attrs: true, hits: n(m[1]), eff: n(m[2]) }); });
    take(c, /純屬性的精靈越多，越減輕全體隊友的全屬性傷害（效果值：(\d+)）(?:（上限：\d+階段）)?/, (m) => { const r = last(fx, "asPartyReduce"); if (!r) return false; (r.perCount ||= []).push({ who: { anyPure: true }, eff: n(m[1]) }); });
    // 單值 perCount：接到最近的減傷／回復／攻擊提升（找不到攻擊提升就自己開一個 0 基礎的）
    take(c, /[，；]?(?:當)?隊伍中(單屬性的精靈|純屬性的精靈|精靈持有的屬性|擁有複屬性的精靈|種族數|EX-AS的精靈)(?:越多|愈多)(?:時則|時|則|，則|，)*([^（）。；]*?)（效果值：(\d+)）(?:（上限：(\d+)階段）)?/, (m) => {
      const s = m[2], a = (s.match(/([火水雷光闇無、]+)屬性/) || [])[1];
      const p = { ...(m[1] === "精靈持有的屬性" ? { attrs: true } : m[1] === "擁有複屬性的精靈" ? { who: { hasSub: true } } : m[1] === "種族數" ? { raceKinds: true } : m[1] === "EX-AS的精靈" ? { who: { legend: true } } : { who: { anyPure: true } }), eff: n(m[3]), ...(m[4] && n(m[4]) !== 5 ? { max: n(m[4]) } : {}) };
      const d = /減輕/.test(s) ? last(fx, "asPartyReduce") : /回復|恢復/.test(s) ? lastHeal() : last(fx, "asTeamBuff");
      if (d) (d.perCount ||= []).push(p);
      else if (/減輕|回復|恢復/.test(s)) return false;
      else push({ type: "asTeamBuff", value: 0, ...fAt(a), perCount: [p] });
    });
  };

  // --- 句型變體（2026-11-30 第二批）---
  take(c, /，?(?:使用|消耗)(?:全體)?隊友(?:的)?MAXHP的(\d+)%，?/, (m) => { push({ type: "asTeamCost", pct: n(m[1]) }); });
  take(c, /依照連鎖數連續攻擊敵方(單體|全體)(\d+)次（效果值：(\d+)((?:[，、]\d+ch以上：\d+)*)）/, (m) => {
    const tiers = [[0, n(m[3])], ...[...m[4].matchAll(/(\d+)ch以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    push({ type: "asDamage", target: T(m[1]), eff: { byChain: tiers }, hits: n(m[2]) });
  });
  take(c, /發動左方相鄰精靈的答題技能/, () => { push({ type: "asCopyLeft" }); });
  // 連擊數與傷害都隨連鎖分段：（連擊數：3、傷害：300、10ch以上：連擊數：4、傷害：1500）或分成多個括號
  take(c, /依照連鎖數對敵方(單體|全體)進行連續攻擊（連擊數：(\d+)[、，]傷害：(\d+)((?:[、，）（]*\d+ch以上(?:的連擊數)?：(?:連擊數：)?\d+[、，]傷害：\d+)*)）/, (m) => {
    const t = [[0, n(m[2]), n(m[3])], ...[...m[4].matchAll(/(\d+)ch以上(?:的連擊數)?：(?:連擊數：)?(\d+)[、，]傷害：(\d+)/g)].map((x) => [n(x[1]), n(x[2]), n(x[3])])];
    push({ type: "asDamage", target: T(m[1]), eff: { byChain: t.map((x) => [x[0], x[2]]) }, hits: { byChain: t.map((x) => [x[0], x[1]]) } });
  });
  take(c, /對敵方(單體|全體)進行(\d+)次連續攻擊（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[3]), hits: n(m[2]) }); });
  take(c, R("提升(?:全屬性|(AT)屬性)?(?:全體)?隊友的攻擊力（效果值：(\\d+)）"), (m) => { push({ type: "asTeamBuff", value: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  // 「提升戰士隊友的攻擊力（效果值：60）」：種族（職業）限定的隊友強化；引擎 asBuffFor 以 filter.race 比對 card.race
  take(c, /提升(戰士|術士|神族|妖精|天使|龍族|魔族|亞人|物質|魔物|獸族)隊友的攻擊力（效果值：(\d+)）/, (m) => { push({ type: "asTeamBuff", value: n(m[2]), filter: { race: m[1] } }); });
  take(c, /(?:^|，|。|；)\s*並?提升攻擊力（效果值：(\d+)）/, (m) => { push({ type: "asTeamBuff", value: n(m[1]) }); });
  take(c, R("回復(?:全屬性|(AT)屬性)?(?:全體)?隊友的HP（效果值：(\\d+)）"), (m) => { push({ type: "asHeal", pct: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  // 種族數攻擊要比一般的「提升給予敵方的傷害」先比對
  take(c, /依照(.+?)夥伴數[^（\[]*?提升(?:自己)?給予敵方的傷害（效果[值値]：(\d+)）(?:，若為隊長時提升更多（效果值：(\d+)）)?/, (m) => {
    push({ type: "asDamage", eff: 0, perRace: { races: m[1].split(/[與、和]/), eff: n(m[2]), ...(m[3] ? { leaderEff: n(m[3]) } : {}) } });
  });
  // 「依照戰士夥伴數大幅提升給予敵方的傷害[x40%]」：每位該種族隊友加 40（與（效果值）寫法同義；沒寫數字的不處理）
  take(c, /依照([^，。；（\[]+?)夥伴數(?:特大幅|極大幅|大幅|中幅|小幅|巨幅)?提升給予敵方的傷害\[x(\d+)%\??\]/, (m) => {
    push({ type: "asDamage", eff: 0, perRace: { races: m[1].split(/[與、和]/), eff: n(m[2]) } });
  });
  // 「提升給予敵方單體的傷害（效果值：100），並依照天使與妖精夥伴數又再提升（效果值：100）」：接在前一個攻擊上

  // --- 屬性特效／種族特效變體（s1）---
  const RACE_ = "(?:戰士|術士|神族|妖精|天使|龍族|魔族|亞人|物質|魔法生物|魔物|獸族)", RL = RACE_ + "(?:[、或及與]" + RACE_ + ")*", racesOf = (s) => s.split(/[、或及與]/);
  const addRS = (d, sp) => { d.raceSpecial = d.raceSpecial ? [].concat(d.raceSpecial, sp) : sp; }; // 多段種族加成（含「以外」）疊加
  // 舊式寫法：「對雷屬性敵方單體發動特效5連擊[共400%]」「給予水屬性敵方單體巨大傷害的3連續攻擊[共250%]」（shortcut: [共N%] 照既有規則當每擊 N-100，維基沒寫是每擊還是合計）
  take(c, R("(?:對|給予)(AT)屬性敵方(單體|全體)([^，。；\\[（]*?)\\[共(\\d+)%\\??\\]"), (m) => {
    const h = m[3].match(/\d+/); if (!h) return false;
    push({ type: "asDamage", target: T(m[2]), eff: n(m[4]) - 100, hits: n(h[0]), onlyAttr: { attrs: attrList(m[1]) } });
  });
  // 「…連續3次攻擊，剩餘HP在80%以上時（問題類型的顏色增加時）再加重傷害[300%,450%]」：[基本, 條件成立時的總倍率（顏色：2色, 3色）]
  // 也接種族（「給予種族為物質的敵方單體大量傷害，…」）；條件被 markConds 先抽走時用 c.cur
  take(c, R("(?:對|給予)(?:(AT)屬性|種族為(" + RL + ")的)敵方(單體|全體)([^，。；\\[（]*?)，\\s*(?:剩餘HP在(\\d+)%以(上|下)時|(問題類型的顏色增加時))?再加重傷害\\s*\\[(?:共)?(\\d+)%\\??(?:,(?:共)?(\\d+)%\\??)?(?:,(?:共)?(\\d+)%\\??)?\\]"), (m) => {
    const h = m[4].match(/\d+/), v = [m[8], m[9], m[10]].filter(Boolean).map(n);
    if (v.length < 2) return false;
    const off = m[m.length - 2], inner = [...c.condEnd].find(([k]) => k > off && k <= off + m[0].length); // 條件已被 markConds 抽走時，取落在這一段裡的
    const cond = m[5] ? { [m[6] === "上" ? "hpAbove" : "hpBelow"]: n(m[5]) } : inner ? inner[1] : c.cur;
    if (!m[7] && !cond) return false;
    push({ type: "asDamage", target: T(m[3]), eff: v[0] - 100, ...(h ? { hits: n(h[0]) } : {}), ...(m[1] ? { onlyAttr: { attrs: attrList(m[1]) } } : { onlyRace: racesOf(m[2]) }), extra: m[7] ? v.slice(1).map((x, i) => ({ cond: { colorsAtLeast: i + 2 }, eff: x - v[i] })) : [{ cond, eff: v[1] - v[0] }] });
  });
  // 效果值後面帶分段：依連鎖／答對次數／被打次數／SS 次數／顏色數的絕對值，或 HP／詛咒條件的絕對值（→ 基本值＋差額）。mid 裡的數字＝連擊數
  // shortcut: 同一個條件的多段（HP50%、25%）當成累加的差額；「攻擊力N以上」等沒建模的條件整句不處理
  take(c, R("(?:依照(連鎖數|答題攻擊給予敵人傷害的次數|累計承受傷害次數|特殊技能的使用次數|問題類型的顏色數量|回答的問題類型的顏色總數量|攻擊力能力數值)，?)?(?:提升)?(?:對|給予)(?:(AT)屬性(以外)?|非(.)屬性)?的?敵方(單體|全體)([^，。；（\\[]*?)（效果值：(\\d+)((?:[，、][^，、）：（]+：\\d+)*)）"), (m) => {
    const mid = m[6], dig = mid.match(/\d+/), hits = dig ? n(dig[0]) : 1, A = n(m[7]);
    if (!m[2] && !m[4] && (!m[8] && !m[1] || /連續攻擊|進行/.test(mid))) return false; // 不分屬性的連續攻擊交給既有規則（fx 順序不變）
    if (hits === 1 && !m[8] && !m[1]) return false; // 單擊、無分段：交給既有規則
    const key = { 連鎖數: "byChain", 答題攻擊給予敵人傷害的次數: "byAsHits", 累計承受傷害次數: "byHitsTaken", 特殊技能的使用次數: "bySsUsed", 問題類型的顏色數量: "byColors" }[m[1]];
    const tiers = [[key === "byColors" ? 1 : 0, A]], ex = { hpBelow: [], hpAbove: [], cursed: [], colorsTotalAtLeast: [] };
    for (const x of m[8].matchAll(/[，、]([^，、）：（]+)：(\d+)/g)) {
      const b = n(x[2]); let k;
      if (key === "byChain" && (k = x[1].match(/^(\d+)ch以上$/))) tiers.push([n(k[1]), b]);
      else if ((key === "byAsHits" || key === "byHitsTaken" || key === "bySsUsed") && (k = x[1].match(/^(\d+)次以上$/))) tiers.push([n(k[1]), b]);
      else if (key === "byColors" && (k = x[1].match(/^(\d)(?:色|種顏色)(?:以上)?$/))) tiers.push([n(k[1]), b]);
      else if (m[1] === "回答的問題類型的顏色總數量" && (k = x[1].match(/^(\d+)種顏色以上$/))) ex.colorsTotalAtLeast.push([n(k[1]), b]);
      else if ((k = x[1].match(/^HP(\d+)%以下時$/))) ex.hpBelow.push([n(k[1]), b]);
      else if ((k = x[1].match(/^HP(\d+)%(?:以上)?時$/))) ex.hpAbove.push([n(k[1]), b]);
      else if (/^(?:處於)?詛咒(?:狀態)?或異常狀態時$|^詛咒狀態時$/.test(x[1])) ex.cursed.push([1, b]);
      else return false;
    }
    if (m[1] === "回答的問題類型的顏色總數量" && !ex.colorsTotalAtLeast.length) return false;
    const extra = [];
    for (const [ck, list] of Object.entries(ex)) { // 越嚴格的條件越後面：HP 以下由大到小，其餘由小到大；每段只加與前一段的差額
      list.sort((p, q) => (ck === "hpBelow" ? q[0] - p[0] : p[0] - q[0]));
      let prev = A;
      for (const [th, abs] of list) { extra.push({ cond: ck === "cursed" ? { cursed: true } : { [ck]: th }, eff: abs - prev }); prev = abs; }
    }
    const d = { type: "asDamage", target: T(m[5]), eff: key && tiers.length > 1 ? { [key]: tiers } : A, hits };
    if (m[2]) d.onlyAttr = { attrs: attrList(m[2]), except: !!m[3] };
    if (m[4]) d.onlyAttr = { attrs: [m[4]], except: true };
    if (extra.length) d.extra = extra;
    push(d);
  });
  // 「（1種顏色效果值：1950）（2種顏色以上效果值：500）」
  take(c, R("依照問題類型的?顏色數量，?提升給予(?:(AT)屬性(以外)?)?敵方(單體|全體)的?(?:特效)?傷害（1種顏色效果值：(\\d+)）（2種顏色以上效果值：(\\d+)）"), (m) => {
    push({ type: "asDamage", target: T(m[3]), eff: { byColors: [[1, n(m[4])], [2, n(m[5])]] }, ...(m[1] ? { onlyAttr: { attrs: attrList(m[1]), except: !!m[2] } } : {}) });
  });
  // 種族：「敵方若為X、Y時（進一步／再／又再）提升（加重）特效傷害（效果值：N）」；沒有「給予敵方（單體／全體）傷害」基本攻擊時補一個 100% 的
  take(c, /給予敵方(單體|全體)傷害(?=，敵方若為[^，。；\[]*（)/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: 0 }); });
  take(c, R("給予敵方(單體|全體)傷害，敵方若為(" + RL + ")時再加重傷害\\[(\\d+)%,(\\d+)%\\]"), (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[3]) - 100, raceSpecial: { races: racesOf(m[2]), eff: n(m[4]) - n(m[3]) } }); });
  // 舊式：「給予種族為物質的敵方單體特大傷害[350%?]」只打該種族（同屬性特效的 onlyAttr）
  take(c, R("給予種族為(" + RL + ")的敵方(單體|全體)[^，。；\\[（]*?\\[(\\d+)%\\??\\]"), (m) => { push({ type: "asDamage", target: T(m[2]), eff: n(m[3]) - 100, onlyRace: racesOf(m[1]) }); });
  // 強化種族攻擊：對象是隊友的種族。「提升術士、戰士隊友的攻擊力（效果值：90）」「，若為神族、術士時（種族若為…）又再提升（效果值：50）」
  take(c, R("提升(" + RL + ")隊友的攻擊力（效果值：(\\d+)）"), (m) => { const rs = racesOf(m[1]); push({ type: "asTeamBuff", value: n(m[2]), filter: rs.length > 1 ? { races: rs } : { race: rs[0] } }); });
  take(c, R("(?:特大幅|極大幅|大幅|中幅|小幅|巨幅)?提升(?:(AT)屬性)?隊友的攻擊力，若為(" + RL + ")時又再(?:特大幅|極大幅|大幅|中幅|小幅|巨幅)?提升\\[\\+(\\d+)%\\s*\\??,\\s*\\+(\\d+)%\\s*\\??\\]"), (m) => {
    push({ type: "asTeamBuff", value: n(m[3]), raceBonus: { races: racesOf(m[2]), eff: n(m[4]) - n(m[3]) }, ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) });
  });

  // 「給予 X 屬性敵方特效傷害（X 是隊伍擁有的屬性），X 數量越多又再提升」：打隊伍擁有屬性的敵人；每多一隻持有該屬性的隊友加一次（上限 5）。shortcut: X 數量＝持有該屬性（主或複）的隊友數，維基沒細寫
  take(c, /依照連鎖數(?:提升)?(?:給予|對)X屬性敵方(單體|全體)?的?特效傷害（效果值：(\d+)((?:[，、]\d+ch以上：\d+)*)）（X(?:是|為)隊伍(?:內|中)(?:擁有|持有)的屬性），X的?數量越多，?則?(?:又)?再(?:加重|提升)特效傷害（效果值：(\d+)）/, (m) => {
    const tiers = [[0, n(m[2])], ...[...m[3].matchAll(/(\d+)ch以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    push({ type: "asDamage", target: T(m[1] || "單體"), eff: { byChain: tiers }, onlyAttr: { party: true }, perPartyAttr: n(m[4]) });
  });
  take(c, /依照連鎖數提升給予(?:(.)屬性(以外)?)?敵方(單體|全體)的(?:特效)?傷害（效果值：(\d+)((?:，\d+ch以上：\d+)*)[)）]/, (m) => {
    const tiers = [[0, n(m[4])], ...[...m[5].matchAll(/(\d+)ch以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    push({ type: "asDamage", target: T(m[3]), eff: { byChain: tiers }, ...(m[1] ? { onlyAttr: { attrs: [m[1]], except: !!m[2] } } : {}) });
  });
  // s4：隊長／詛咒時的另一個效果值（絕對值 → 加成＝差額）；其後接的「依照連鎖數提升…（Nch以上：A、Nch以上：B）」是累加的追加段（A、B 為累計總值 → 逐段差額）
  // shortcut: 「追加段是在基本值之上累加」是依文意推的（單看數字，B 之後的段落比前段的總值小），有實戰資料再校
  take(c, /提升給予敵方單體的傷害（效果值：(\d+)，(若為隊長時|處於詛咒或異常狀態時)：(\d+)）/, (m) => { push({ type: "asDamage", target: "single", eff: n(m[1]), extra: [{ cond: m[2] === "若為隊長時" ? { leader: true } : { cursed: true }, eff: n(m[3]) - n(m[1]) }] }); });
  take(c, /[。，；]?(?:依照|根據)連鎖數提升給予敵方的傷害（((?:\d+ch以上：\d+[、，]?)+)）/, (m) => {
    let d = last(fx, "asDamage"); if (!d) { push({ type: "asDamage", target: "single", eff: 0 }); d = last(fx, "asDamage"); }
    let prev = 0; for (const x of m[1].matchAll(/(\d+)ch以上：(\d+)/g)) { (d.extra ||= []).push({ cond: { chainAtLeast: n(x[1]) }, eff: n(x[2]) - prev }); prev = n(x[2]); }
  });
  take(c, /[。，；]?(\d+)連鎖以上時，?提升給予敵方的傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; (d.extra ||= []).push({ cond: { chainAtLeast: n(m[1]) }, eff: n(m[2]) }); });
  take(c, /依照問題類型的顏色數量，?(?:提升給予敵方(單體|全體)的傷害|連續攻擊敵方(單體|全體)(\d+)次)（效果值：(\d+)[，、]2色：(\d+)[，、]3色：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1] || m[2]), eff: { byColors: [[1, n(m[4])], [2, n(m[5])], [3, n(m[6])]] }, ...(m[3] ? { hits: n(m[3]) } : {}) }); });
  take(c, /依照問題類型的顏色數量(?:提升給予敵方(單體|全體)的傷害|連續攻擊敵方(單體|全體)(\d+)次)（效果值：(\d+)，2種顏色以上：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1] || m[2]), eff: { byColors: [[1, n(m[4])], [2, n(m[5])]] }, ...(m[3] ? { hits: n(m[3]) } : {}) }); });
  take(c, R("依照問題類型的顏色數量回復(?:全體|(AT)屬性全體)隊友的HP（效果值：(\\d+)，2種顏色以上：(\\d+)）"), (m) => { push({ type: "asHeal", pct: { byColors: [[1, n(m[2])], [2, n(m[3])]] }, ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /問題類型擁有2種、3種顏色時回復全體隊友的HP（效果值：(\d+)、(\d+)）/, (m) => { push({ type: "asHeal", pct: { byColors: [[2, n(m[1])], [3, n(m[2])]] } }); });
  take(c, /提升給予敵方(單體|全體)的傷害（效果值：(\d+)）((?:，\d+連鎖時(?:傷害提升|再提升|又再提升|又再進一步提升)（效果值：\d+）)+)/, (m) => {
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
  // 「（效果值：100，HP75%以上時：1150）」：HP 在門檻以上時效果值改成 1150（絕對值）→ 基本值＋條件加成（差額）
  take(c, /連續攻擊敵方(單體|全體)(\d+)次（效果值：(\d+)，HP(\d+)%以上時：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[3]), hits: n(m[2]), extra: [{ cond: { hpAbove: n(m[4]) }, eff: n(m[5]) - n(m[3]) }] }); });
  take(c, /連續攻擊敵方(單體|全體)(\d+)次（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[3]), hits: n(m[2]) }); });
  take(c, /連續攻擊敵方(\d+)次（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: "single", eff: n(m[2]), hits: n(m[1]) }); }); // s4：沒寫單體／全體＝單體
  // s4：孤注一擲（賭博）[A~B%]＝含基本 100% 的總倍率，取期望值
  take(c, /(?:給予敵方單體孤注一擲的攻擊傷害（大幅提升傷害）|孤注一擲的奮力一擊)\[(\d+)[~～](\d+)%\??\]/, (m) => { push({ type: "asDamage", target: "single", eff: (n(m[1]) + n(m[2])) / 2 - 100 }); });
  take(c, /提升傷害\[(\d+)%\??\]/, (m) => { push({ type: "asDamage", target: "single", eff: n(m[1]) - 100 }); });
  take(c, /依照問題類型的顏色數量，?提升給予敵方(單體|全體)的傷害((?:（\d種顏色效果值：\d+）)+)/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: { byColors: [[1, 0], ...[...m[2].matchAll(/（(\d)種顏色效果值：(\d+)）/g)].map((x) => [n(x[1]), n(x[2])])] } }); });
  take(c, /以?連續攻擊敵方(單體|全體)(\d+)次\s*\[共?(\d+)%\??\]/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[3]) - 100, hits: n(m[2]) }); });
  take(c, /給予敵方(單體|全體)(?:屬性)?傷害（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[2]) }); });
  // 賭博攻擊：憑運氣提升傷害（效果值：A～B）→ 期望值（A、B 之間均勻 → 取平均）；有 N 連鎖條件的「又再提升」接到前面的 asDamage
  // shortcut: 用平均值取代亂數，要精確再用 st.rules.rand 抽
  const mid = (a, b) => (n(a) + n(b)) / 2;
  take(c, /(?:可)?憑運氣提升給予敵方(單體|全體)?的傷害（效果值：(-?\d+)[～~](-?\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1] || "單體"), eff: mid(m[2], m[3]) }); });
  take(c, /(\d+)連鎖且問題類型擁有2種顏色或3種顏色時，可憑運氣提升給予敵方的傷害（效果值：(-?\d+)[～~](-?\d+)、(-?\d+)[～~](-?\d+)）/, (m) => { push({ type: "asDamage", target: "single", eff: { byColors: [[2, mid(m[2], m[3])], [3, mid(m[4], m[5])]] }, cond: { chainAtLeast: n(m[1]), colorsAtLeast: 2 } }); });
  // 舊寫法 [A~B%]（含基本 100%）：期望值 (A+B)/2 − 100
  take(c, /(?:可)?憑運氣提升給予敵方(單體|全體)?的傷害\[(\d+)[～~](\d+)%\??\]/, (m) => { push({ type: "asDamage", target: T(m[1] || "單體"), eff: mid(m[2], m[3]) - 100 }); });
  take(c, /(?:又)?再?提升（效果值：(-?\d+)[～~](-?\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!c.cur || !d) return false; (d.extra ||= []).push({ cond: c.cur, eff: mid(m[1], m[2]) }); });
  take(c, R("(?:對|給予)(AT)屬性(以外)?敵方(單體|全體)(?:發動)?特(?:攻|效)(\\d+)連擊（效果值：(\\d+)）"), (m) => { push({ type: "asDamage", target: T(m[3]), eff: n(m[5]), hits: n(m[4]), onlyAttr: { attrs: attrList(m[1]), except: !!m[2] } }); });
  take(c, /對敵方全體發動分散攻擊（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: "spread", eff: n(m[1]) }); });
  take(c, /對敵方全體發動分散攻擊\[(\d+)%平均分散\]/, (m) => { push({ type: "asDamage", target: "spread", eff: n(m[1]) - 100 }); });
  // 連擊數與傷害隨條件升級：「15連鎖時可連續攻擊10次且再加重傷害」「15連鎖時則連續攻擊10次，並提升連擊傷害」「10連鎖時又再連續攻擊3次，且提升給予敵方的傷害」「HP20%以下時可連續攻擊10次且再加重傷害」
  const hitsAt = (cond, hits, eff) => {
    const d = last(fx, "asDamage"); if (!d || !cond?.chainAtLeast) return false;
    const t = d.hits?.byChain || [[0, d.hits ?? 1]]; t.push([cond.chainAtLeast, hits]); d.hits = { byChain: t };
    (d.extra ||= []).push({ cond, eff });
  };
  take(c, /連續攻擊(\d+)次且再加重傷害（效果值：(\d+)）/, (m) => (c.cur ? hitsAt(c.cur, n(m[1]), n(m[2])) : false));
  take(c, /則連續攻擊(\d+)次，(?:並|再)提升連擊傷害（效果值：(\d+)）/, (m) => (c.cur ? hitsAt(c.cur, n(m[1]), n(m[2])) : false));
  take(c, /再連續攻擊(\d+)次，且提升給予敵方的傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); return c.cur && d ? hitsAt(c.cur, (d.hits?.byChain?.at(-1)[1] ?? d.hits ?? 1) + n(m[1]), n(m[2])) : false; });
  take(c, /(?:剩餘)?HP(\d+)%以下時可連續攻擊(\d+)次且再加重傷害（效果值：(\d+)）/, (m) => {
    const d = last(fx, "asDamage"); if (!d) return false;
    const cond = { hpBelow: n(m[1]) }; d.hitsIf = { cond, hits: n(m[2]) }; (d.extra ||= []).push({ cond, eff: n(m[3]) });
  });
  // 「以外」＝其餘所有屬性；「給予雷屬性以外的敵方單體」「提升給予光屬性以外敵方的特效傷害」（沒寫單體／全體＝單體）
  take(c, R("依照特殊技能的使用次數提升給予(AT)屬性(以外)?的?敵方(單體|全體)?的?特效傷害（效果值：(\\d+)((?:[，、]\\d+(?:次|ch)以上：\\d+)*)）"), (m) => { // 「20ch以上」是維基寫錯的次數（同一組卡其他寫 10次以上）
    const tiers = [[0, n(m[4])], ...[...m[5].matchAll(/(\d+)(?:次|ch)以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    push({ type: "asDamage", target: T(m[3]), eff: { bySsUsed: tiers }, onlyAttr: { attrs: attrList(m[1]), except: !!m[2] } });
  });
  take(c, R("(?:提升)?給予(AT)屬性(?:(以外)的?敵方(單體|全體)?|敵方(單體|全體))的?特效傷害（效果值：(\\d+)）"), (m) => { push({ type: "asDamage", target: T(m[3] || m[4]), eff: n(m[5]), onlyAttr: { attrs: attrList(m[1]), except: !!m[2] } }); }); // 沒寫單體／全體又沒「以外」的「X屬性敵方的特效傷害」是加在攻擊上的 special（下一條）
  // 「5連鎖時可給予雷屬性敵方單體大量傷害（效果值：700）」＝同上的屬性特效（只打該屬性）
  take(c, R("給予(AT)屬性敵方(單體|全體)(?:特?大量|超大量)?傷害（效果值：(\\d+)）"), (m) => { push({ type: "asDamage", target: T(m[2]), eff: n(m[3]), onlyAttr: { attrs: attrList(m[1]) } }); });
  take(c, R("給予(AT)屬性敵方(單體|全體)[^，。；\\[]*?\\[(\\d+)%\\??\\]"), (m) => { push({ type: "asDamage", target: T(m[2]), eff: n(m[3]) - 100, onlyAttr: { attrs: attrList(m[1]) } }); });
  take(c, R("(?:並)?(?:提升)?給予(AT)屬性敵[人方]?的?特效傷害（效果值：(\\d+)）"), (m) => {
    const d = last(fx, "asDamage");
    if (d) d.special = { attrs: attrList(m[1]), eff: n(m[2]), ...(c.cur ? { cond: c.cur } : {}) }; else push({ type: "asDamage", eff: 0, special: { attrs: attrList(m[1]), eff: n(m[2]) } });
  });
  // 「剩餘HP在50%以上時提升給予敵人的傷害（效果值：720）」：敵「人」＝加在前一個攻擊上的加成（不是另一次攻擊）
  take(c, /(?:又再)?提升給予敵人的傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; (d.extra ||= []).push({ ...(c.cur ? { cond: c.cur } : {}), eff: n(m[1]) }); });
  take(c, /(?:(?:提升)?給予)?種族為([^的，。；]+?)的(?:敵人|敵方單體|敵方)(?:特效)?傷害（效果值：(\d+)）/, (m) => {
    const d = last(fx, "asDamage"); const sp = { races: m[1].split(/[、，]/), eff: n(m[2]) };
    if (d) d.raceSpecial = sp; else push({ type: "asDamage", eff: 0, raceSpecial: sp });
  });
  take(c, /敵方若為([^種，。；]+?)種族時進一步提升特效傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.raceSpecial = { races: [m[1]], eff: n(m[2]) }; });
  take(c, /(?:可)?(?:大幅|中幅|小幅|極大幅|巨幅)?(?:提升|加重)給予敵方(單體|全體)?的(?:特效)?傷害（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1] || "單體"), eff: n(m[2]) }); });
  take(c, /(?:可)?(?:(?:超絕|超級特|超級|特|極)?[大中小]幅|巨幅)?(?:提升)?給予敵方(單體|全體)[^，。；[]*?\[(\d+)%\??\]/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[2]) - 100 }); });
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
  // 「[+20% ?]」的 ? 只是維基不確定；「[+?%]」完全沒數字的是舊版卡（2015 頁或卡號 ≤10780），不支援，留在 rest
  take(c, R("(?:超級)?(?:特大幅|極大幅|大幅|中幅|小幅|巨幅)?提升(?:(AT|全)屬性)?隊友的攻擊力\\s*\\[\\+(\\d+)%\\s*\\??\\]"), (m) => {
    push({ type: "asTeamBuff", value: n(m[2]), ...(m[1] && m[1] !== "全" ? { filter: { attrs: attrList(m[1]) } } : {}) });
  });
  take(c, /複屬性為(.)屬性(以外)?時又再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; b.subBonus = { attr: m[1], except: !!m[2], value: n(m[3]) }; });
  // 回復的範圍寫法「回復雷屬性隊友的HP，剩餘HP在20%以下時回復更多[11%,36%]」：[基本, 條件成立時的總回復量]；顏色寫法 [1色,2色,3色]；增量＝總量差
  take(c, R("(?:少許)?回復(?:(AT)屬性)?(?:全體)?隊友[^，。；\\[（]{0,6}HP(?=，\\s*[^，。；\\[（]*?回復更多\\[(\\d+)%\\??,)"), (m) => { push({ type: "asHeal", pct: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, R("問題類型擁有2種或3種顏色時，?可回復(AT)屬性全體隊友的HP（效果值：(\\d+)、(\\d+)）"), (m) => { push({ type: "asHeal", pct: { byColors: [[1, 0], [2, n(m[2])], [3, n(m[3])]] }, ...fAt(m[1]) }); }); // 1 色不回復
  take(c, /，?隊伍中持有的屬性數越多，則回復更多（效果值：(\d+)）（上限：(\d+)階段）/, (m) => { const h = last(fx, "asHeal"); if (!h) return false; (h.perCount ||= []).push({ attrs: true, eff: n(m[1]), max: n(m[2]) }); });
  take(c, /，?若處於詛咒狀態再減輕全屬性傷害(\d+)%/, (m) => { push({ type: "asPartyReduce", value: n(m[1]), stages: 1, cap: n(m[1]), cond: { cursed: true } }); }); // 與前面回復同句的額外減傷（詛咒時）
  take(c, /回復全體隊友的HP，若為(妖精|[^，。；\[（]{1,6}?)時回復更多，並減輕(\d+)%全屬性傷害\s*\[(\d+)%,\s*(\d+)%\]/, (m) => { push({ type: "asHeal", pct: n(m[3]), raceBonus: { races: m[1].split(/或|、/), eff: n(m[4]) - n(m[3]) } }); push({ type: "asPartyReduce", value: n(m[2]), stages: 1, cap: n(m[2]) }); });
  take(c, /(?:(問題類型的顏色增加時)|(若為隊長時)|若為([^，。；\[（]+?)時)?回復更多\[(\d+)%\??(?:,(\d+)%\??)?(?:,(\d+)%\??)?\]/, (m) => {
    const h = last(fx, "asHeal"); if (!h || typeof h.pct !== "number") return false;
    const v = [m[4], m[5], m[6]].filter(Boolean).map(n), ex = [];
    const done = () => { if (ex.length) (h.extra ||= []).push(...ex); };
    if (m[1]) v.forEach((x, i) => { if (i) ex.push({ cond: { colorsAtLeast: i + 1 }, eff: x - v[i - 1] }); });
    else if (v.length !== 2) return false;
    else if (m[2]) ex.push({ cond: { leader: true }, eff: v[1] - v[0] });
    else if (m[3]) h.raceBonus = { races: m[3].split(/或|、/), eff: v[1] - v[0] }; // 對象是被回復的隊友（引擎 asHeal 逐人比對）
    else if (c.cur) ex.push({ cond: c.cur, eff: v[1] - v[0] });
    else return false;
    done();
  });
  take(c, /依照隊伍中持有的屬性數，減輕全體隊友的全屬性傷害（效果值：(\d+)）（上限：(\d+)階段）/, (m) => { push({ type: "asPartyReduce", value: n(m[1]), stages: n(m[2]), cap: n(m[1]) * n(m[2]) }); });
  // 固定值減傷（每一下扣 N，只在這回合敵方攻擊生效；引擎沿用 asAllyBlock 的 subtract 模式）
  take(c, /減輕全體隊友受到的(\d+)點全屬性傷害，剩餘HP在(\d+)%以下時則減輕全體隊友受到的(\d+)點全屬性傷害/, (m) => { push({ type: "asAllyBlock", value: n(m[1]), turns: 1, upgrade: { cond: { hpBelow: n(m[2]) }, value: n(m[3]) } }); }); // 低 HP 時改成更高的點數（取代，不相加）
  // 「減輕全屬性傷害並提升攻擊力（效果值：A、B），X 精靈越多則效果值提升越多（效果值：a、b）（上限：5階段）；N連鎖時再減輕全體隊友受到的K點全屬性傷害」：%減傷＋攻擊提升各自隨 X 精靈數增加；點數減傷在 N 連鎖
  take(c, /減輕全屬性傷害並提升攻擊力（效果值：(\d+)、(\d+)），(隊伍中單屬性的精靈|隊伍中的[「＜][^」＞]+[」＞]精靈)越多則效果值提升越多（效果值：(\d+)、(\d+)）（上限：\d+階段）/, (m) => {
    const who = /單屬性/.test(m[3]) ? { anyPure: true } : parseWho(m[3].replace(/^隊伍中的?/, "").replace(/精靈$/, ""));
    push({ type: "asPartyReduce", value: n(m[1]), stages: 1, cap: n(m[1]), perCount: [{ who, eff: n(m[4]) }] }); push({ type: "asTeamBuff", value: n(m[2]), perCount: [{ who, eff: n(m[5]) }] });
  });
  take(c, /(?:再)?減輕全體隊友受到的(\d+)點全屬性傷害/, (m) => { push({ type: "asAllyBlock", value: n(m[1]), turns: 1 }); }); // 前面的「再」要吃掉，cond（N連鎖時）才找得到
  take(c, /(?<!精靈)減輕全體隊友受到的全屬性傷害（效果值：(\d+)）/, (m) => { push({ type: "asAllyBlock", value: n(m[1]), turns: 1 }); });
  // 只減輕自己受到的點數（self：只扣自己）；「N連鎖時傷害減免效果對象轉為全體隊友」＝teamAt；「X 精靈越多則減輕越多」＝perCount；「剩餘HP未滿N%時回復自己的HP M點，並減輕K點」＝同條件
  take(c, /剩餘HP未滿(\d+)%時回復自己的HP(\d+)點，並減輕(\d+)點全屬性傷害/, (m) => { const cond = { hpBelow: n(m[1]) }; fx.push({ type: "asHeal", pct: 0, flat: n(m[2]), cond }, { type: "asAllyBlock", value: n(m[3]), turns: 1, self: true, cond }); }); // shortcut: 「未滿」當「以下」
  take(c, /(?<!全體隊友)減輕(?:自己)?(?:受到的)?(\d+)點全屬性傷害/, (m) => { push({ type: "asAllyBlock", value: n(m[1]), turns: 1, self: true }); });
  take(c, /[。，]?(?:(\d+)連鎖時)?傷害減免效果對象轉為全體隊友/, (m) => { const b = last(fx, "asAllyBlock"); const cond = m[1] ? { chainAtLeast: n(m[1]) } : c.cur; if (!b || !cond) return false; b.teamAt = cond; }); // markConds 可能已把「N連鎖時」搬進 c.cur
  take(c, /，?隊伍中的?((?:[「＜][^」＞]+[」＞]與?)+)的?精靈越多則減輕越多（效果值：(\d+)）(?:（上限：\d+階段）)?/, (m) => { const b = last(fx, "asAllyBlock"); if (!b) return false; (b.perCount ||= []).push({ who: parseWho(m[1]), eff: n(m[2]) }); });
  take(c, /減輕全體隊友的?全屬性傷害（效果值：(\d+)）/,(m) => { push({ type: "asPartyReduce", value: n(m[1]), stages: 1, cap: n(m[1]) }); });
  take(c, /(?:(\d+)連鎖時)?(?<!隊長時?再)減輕(?:全體隊友)?(\d+)%全屬(?:性)?傷害/, (m) => { push({ type: "asPartyReduce", value: n(m[2]), stages: 1, cap: n(m[2]), ...(m[1] ? { cond: { chainAtLeast: n(m[1]) } } : {}) }); });
  take(c, /，?剩餘HP在(\d+)%以下時再減輕(\d+)%/, (m) => { const d = last(fx, "asPartyReduce"); if (!d) return false; (d.extra ||= []).push({ cond: { hpBelow: n(m[1]) }, eff: n(m[2]) }); });
  take(c, /，?若為隊長時?再減輕(\d+)%(?:全屬(?:性)?傷害)?/, (m) => { const d = last(fx, "asPartyReduce") || (push({ type: "asPartyReduce", value: 0, stages: 1, cap: 0 }), fx.at(-1)); (d.extra ||= []).push({ cond: { leader: true }, eff: n(m[1]) }); }); // 前面沒有減傷（只有「若為隊長再減輕」）→ 基本值 0
  take(c, /賦予自身技能充填的效果（效果值：(\d+)）/, (m) => { push({ type: "asSelfCharge", value: n(m[1]) }); });

  // --- 分段值（回復／回復・防禦／連擊・回復／回復・連擊／攻擊・回復）---
  // 括號內「效果值：10，HP50%以下時：26，若為隊長時：22」「效果值：7，10次以上：16」「0個：31，1個：19，2個：14」：
  // 數量型（連鎖／顏色數／次數／累積量）→ pick 的分段表（絕對值）；狀態型（HP、隊長、詛咒、顏色總數）→ 基本值＋條件加成（與前一段的差額）。看不懂回 null
  const NK = { chain: "byChain", colors: "byColors", ss: "bySsUsed", taken: "byHitsTaken", swap: "bySwaps", asHit: "byAsHits", icons: "byIcons", healed: "byHealed", dmg: "byDmgTaken" };
  const amtOf = (s) => { const m = s.match(/^(?:(\d+)萬)?(\d+)?以上$/); return m && (m[1] || m[2]) ? n(m[1] || 0) * 1e4 + n(m[2] || 0) : null; };
  const labelOf = (s, pk) => {
    let m;
    if ((m = s.match(/^(\d+)ch以上$/))) return pk === "chain" ? { num: n(m[1]) } : null;
    if ((m = s.match(/^(\d+)(?:種顏色|色)(?:以上)?$/))) return pk === "colors" ? { num: n(m[1]) } : pk === "total" ? { cond: { colorsTotalAtLeast: n(m[1]) }, key: "tot" } : null;
    if ((m = s.match(/^(\d+)次以上$/))) return ["ss", "taken", "swap", "asHit", "icons"].includes(pk) ? { num: n(m[1]) } : null;
    if (amtOf(s) != null) return ["healed", "dmg"].includes(pk) ? { num: amtOf(s) } : null;
    if ((m = s.match(/^(?:剩餘)?(?:HP(?:在)?)?(\d+)%以下時$/))) return { cond: { hpBelow: n(m[1]) }, key: "hpB" };
    if ((m = s.match(/^(?:剩餘)?HP(?:在)?(\d+)%(?:以上)?時$/))) return { cond: { hpAbove: n(m[1]) }, key: "hpA" };
    if (/^若為隊長時$/.test(s)) return { cond: { leader: true }, key: "ld" };
    if (/^處於詛咒(?:狀態)?(?:或|或者)?(?:異常)?(?:狀態)?時$/.test(s)) return { cond: { cursed: true }, key: "cu" }; // shortcut: 異常狀態沒建模，只看詛咒
    return null;
  };
  const tierBody = (body, pk) => {
    let base = null; const nums = [], ex = [], lastV = {};
    for (const it of body.replace(/）（(?:上限)?累[積計](?:回復|承受傷害)量(?:上限)?：[^（）]*/g, "").replace(/）（/g, "，").split(/[，、]/)) {
      const [lab0, v] = it.split("："), lab = (lab0 || "").replace(/效果值$/, "");
      if (v == null || !/^\d+$/.test(v)) return null;
      if (!lab) { base = n(v); continue; }
      const l = labelOf(lab, pk); if (!l) return null;
      if (l.num != null) nums.push([l.num, n(v)]); else ex.push([l, n(v)]);
    }
    if (nums.length && ex.length) return null;
    if (nums.length) return { v: { [NK[pk]]: [...(base != null ? [[pk === "colors" ? 1 : 0, base]] : []), ...nums] }, extra: [] };
    if (base == null) return null;
    const extra = ex.map(([l, v]) => { const e = { cond: l.cond, eff: v - (lastV[l.key] ?? base) }; lastV[l.key] = v; return e; });
    return { v: base, extra };
  };
  const PK = [[/連鎖[數樹]/, "chain"], [/顏色總數量/, "total"], [/顏色數/, "colors"], [/使用特殊技能的次數|特殊技能的使用次數/, "ss"], [/累計承受傷害次數/, "taken"], [/反轉主[、‧・]複屬性的次數|主、複屬性反轉的次數/, "swap"], [/答題攻擊給予敵[方人]傷害的次數/, "asHit"], [/隊友獲得狀態圖示的次數/, "icons"], [/累積回復量/, "healed"], [/累[計積]承受傷害量/, "dmg"]];
  const pkOf = (s) => (PK.find(([re]) => re.test(s || "")) || [])[1];
  const PBODY = "（([^（）]*(?:）（[^（）]*)*)）", PCAP = "(?:（(?:上限)?累[積計](?:回復|承受傷害)量(?:上限)?：[^）]*）)?";
  const PRE = "(?:依照((?:回答的)?(?:問題類型的)?(?:連鎖[數樹]|顏色數量?|顏色總數量|使用特殊技能的次數|特殊技能的使用次數|累計承受傷害次數|反轉主[、‧・]複屬性的次數|累積回復量|累[計積]承受傷害量|答題攻擊給予敵[方人]傷害的次數|隊友獲得狀態圖示的次數))，?)?";
  // 回復（含各種分段）。shortcut: 「若為特殊問題類型」「複屬性封印」「弱化回復」等沒建模的條件不在 tierBody 的標籤裡，整句會留在 rest
  take(c, R(PRE + "回復(?:全體屬性|全屬性|(AT)屬性?)?(?:全體)?隊友(?:的HP)?" + PBODY + PCAP), (m) => {
    const t = tierBody(m[3], pkOf(m[1])); if (!t) return false;
    push({ type: "asHeal", pct: t.v, ...(t.extra.length ? { extra: t.extra } : {}), ...(m[2] ? { filter: { attrs: attrList(m[2]) } } : {}) });
  });
  // 依潛在結晶數回復
  take(c, R("依照裝備中的潛在結晶數量?回復(?:(AT)屬性)?(?:全體)?隊友的HP（0個：(\\d+)，1個：(\\d+)(?:，2個：(\\d+))?）"), (m) => { push({ type: "asHeal", pct: byC(m[2], m[3], m[4] ?? m[3]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  // 減輕全屬性傷害（分段）
  take(c, new RegExp(PRE + "減輕全體隊友的?全屬性傷害" + PBODY), (m) => {
    const t = tierBody(m[2], pkOf(m[1])); if (!t) return false;
    const v = typeof t.v === "number" ? t.v : Math.max(...Object.values(t.v)[0].map((x) => x[1]));
    push({ type: "asPartyReduce", value: t.v, stages: 1, cap: v, ...(t.extra.length ? { extra: t.extra } : {}) });
  });
  // 連擊／提升傷害（分段）
  take(c, new RegExp(PRE + "(?:給予敵方(單體|全體)(\\d+)次連續攻擊|連續攻擊敵方(單體|全體)(\\d+)次|提升給予敵方(單體|全體)的傷害)" + PBODY + PCAP), (m) => {
    const t = tierBody(m[7], pkOf(m[1])); if (!t) return false;
    push({ type: "asDamage", target: T(m[2] || m[4] || m[6]), eff: t.v, ...(m[3] || m[5] ? { hits: n(m[3] || m[5]) } : {}), ...(t.extra.length ? { extra: t.extra } : {}) });
  });
  // 種族加成（被回復的隊友是該種族才吃）
  const RACE = "(?:戰士|術士|鬥士|神族|妖精|天使|龍族|魔族|亞人|物質|魔法生物|魔物|獸族)";
  take(c, new RegExp("，?(?:若(?:種族)?為|種族為)(" + RACE + "(?:[或、]" + RACE + ")*)時?，?可?回復更多（效果值：(\\d+)）"), (m) => { const h = last(fx, "asHeal"); if (!h) return false; h.raceBonus = { races: m[1].split(/[或、]/), eff: n(m[2]) }; });
  take(c, new RegExp("再?回復(" + RACE + ")的HP（效果值：(\\d+)）"), (m) => { push({ type: "asHeal", pct: n(m[2]), filter: { race: m[1] } }); });
  // 依傳奇型態（EX-AS）的精靈數
  take(c, /，?(?:再?依照傳奇型態的精靈數|EX-AS的精靈越多則)回復更多（效果值：(\d+)）/, (m) => { const h = last(fx, "asHeal"); if (!h) return false; (h.perCount ||= []).push({ who: { legend: true }, eff: n(m[1]) }); });
  // 「純屬性的精靈越多，闇屬性全體隊友的HP回復越多」
  take(c, /，?隊伍中(?:單屬性|純屬性)的精靈越多，(?:.屬性全體隊友的)?HP回復越多（效果值：(\d+)）/, (m) => { const h = last(fx, "asHeal"); if (!h) return false; (h.perCount ||= []).push({ who: { anyPure: true }, eff: n(m[1]) }); });
  // 自身中毒時回復更多
  take(c, /，?自身處於中毒狀態時時?回復更多（效果值：(\d+)）/, (m) => { const h = last(fx, "asHeal"); if (!h) return false; (h.extra ||= []).push({ cond: { poisoned: true }, eff: n(m[1]) }); });
  // 回答越快（假設答最快，取滿階段＝效果值×階段，同 SS）：一個值＝接在前一個效果；兩個值＝回復、減輕（或連擊傷害）
  take(c, /，?(?:若於\d+秒之內回答則回復更多|回答時間越快(?:則回復更多|又再(?:提升|減輕)))（效果值：(\d+)(?:、(\d+))?）（上限：(\d+)階段）/, (m) => {
    const st = n(m[3]), a = last(fx, "asHeal"), b = m[2] ? last(fx, ["asPartyReduce", "asDamage"]) : null, one = m[2] ? null : /回復更多/.test(m[0]) ? a : fx.at(-1);
    const tgt = m[2] ? [[a, n(m[1])], [b, n(m[2])]] : [[one, n(m[1])]];
    if (tgt.some(([d]) => !d || !["asHeal", "asPartyReduce", "asDamage"].includes(d.type))) return false;
    for (const [d, v] of tgt) (d.extra ||= []).push({ cond: { fastAnswer: true }, eff: v * st });
  });
  // 隊伍中某型態越多，「效果值又再提升（效果值：A、B）」：A 給回復、B 給減輕（或連擊傷害）
  take(c, new RegExp("，?隊伍中(?:的)?(單屬性|純屬性|持有的屬性|[「＜][^」＞]+[」＞])(?:的?精靈)?越多，?(?:則再提升回復效果值和連擊傷害|效果值又再提升)（效果值：(\\d+)、(\\d+)）"), (m) => {
    const who = /持有的屬性/.test(m[1]) ? { attrs: true } : /^[單純]屬性$/.test(m[1]) ? { who: { anyPure: true } } : { who: parseWho(m[1]) };
    if (who.who === null) return false;
    const a = last(fx, "asHeal"), b = last(fx, ["asPartyReduce", "asDamage"]); if (!a || !b) return false;
    (a.perCount ||= []).push({ ...who, eff: n(m[2]) }); (b.perCount ||= []).push({ ...who, eff: n(m[3]) });
  });
  // 「HP50%以下時再提升效果值（效果值：回復、減輕）」（條件已被 markConds 抽走）
  take(c, /再提升效果值（效果值：(\d+)、(\d+)）/, (m) => {
    const a = last(fx, "asHeal"), b = last(fx, "asPartyReduce"); if (!c.cur || !a || !b) return false;
    (a.extra ||= []).push({ cond: c.cur, eff: n(m[1]) }); (b.extra ||= []).push({ cond: c.cur, eff: n(m[2]) });
  });
  // 「剩餘HP在10%以下時回復全部HP」：對象沿用前一個回復
  take(c, /回復全部HP/, () => { const h = last(fx, "asHeal"); if (!c.cur || !h) return false; push({ type: "asHeal", pct: 100, ...(h.filter ? { filter: h.filter } : {}) }); });
  take(c, /，?若處於詛咒狀態再減輕全屬性傷害(\d+)%/, (m) => { const d = last(fx, "asPartyReduce"); if (!d) return false; (d.extra ||= []).push({ cond: { cursed: true }, eff: n(m[1]) }); });

  // --- 機制類（2026-11-30）---
  // 吸收：照常攻擊，並依造成的傷害回復自己
  // 「＆」是把兩個效果併成一句：提升傷害＆吸收 [傷害總倍率, 吸收%]、提升傷害（效果值）＆吸收（效果值）
  take(c, /(?:特大幅|極大幅|大幅|中幅|小幅|巨幅)?提升給予敵方的傷害＆吸收敵人的?HP\s*\[(\d+)%\s*\??,\s*(\d+)%\s*\??\]/, (m) => { push({ type: "asDamage", target: "single", eff: n(m[1]) - 100, lifesteal: n(m[2]) }); });
  take(c, /[＆&](?=吸收敵人[^，。；\[（]*HP\s*(?:（效果值：\d+）|\[))/, () => {});
  take(c, /吸[收取]敵人[^，。；\[（]*HP\s*(?:\[(\d+)%\??\]|（效果值：(\d+)）)/, (m) => {
    const d = last(fx, "asDamage");
    if (d) d.lifesteal = n(m[1] || m[2]); else push({ type: "asDamage", eff: 0, lifesteal: n(m[1] || m[2]) });
  });
  take(c, /，?並?依照給予敵[方人]的傷害(?:進行)?回復(?:HP)?（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.lifesteal = n(m[1]); });
  take(c, /，?並吸收給予敵方傷害的(\d+)%/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.lifesteal = n(m[1]); });
  // 屬性的庇佑：依隊伍屬性種類數 [230%, 360%, 490%]
  take(c, /依照隊伍中屬性種類數[^\[]*?\[([^\]]+)\]/, (m) => {
    const vals = m[1].split(/[,，]/).map((x) => n(x.replace(/[^\d]/g, ""))).filter((x) => x);
    if (vals.length > 3) c.note.push("屬性的庇佑：題目顏色的加成未模擬（取各屬性數的第一個值）");
    const step = vals.length > 3 ? Math.round(vals.length / 3) : 1;
    push({ type: "asDamage", eff: { byAttrTypes: [0, 1, 2].map((i) => [i + 1, (vals[i * step] ?? vals[vals.length - 1]) - 100]) } });
  });
  // 悲嘆的憤怒：依倒下的隊友數
  take(c, /依照無法戰鬥的夥伴數[^\[（＆]*?提升攻擊力(?:（效果值：(\d+)）|\s*\[x(\d+)%\??\])/, (m) => { push({ type: "asDamage", eff: 0, perDead: m[1] ? n(m[1]) : n(m[2]) - 100 }); });
  take(c, /＆吸收敵人的HP\s*\[(?:x\d+%,\s*)?(\d+)%\]/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.lifesteal = n(m[1]); });
  // 種族數攻擊：依指定種族的隊友數；隊長時另一個值
  take(c, /依照(.+?)夥伴數[^（\[]*?提升給予敵方的傷害（效果[值値]：(\d+)）(?:，若為隊長時提升更多（效果值：(\d+)）)?/, (m) => {
    push({ type: "asDamage", eff: 0, perRace: { races: m[1].split(/[與、和]/), eff: n(m[2]), ...(m[3] ? { leaderEff: n(m[3]) } : {}) } });
  });
  // 累計承受傷害次數
  take(c, /，?消耗全體隊友MAXHP的(\d+)%，?/, (m) => { push({ type: "asTeamCost", pct: n(m[1]) }); });
  take(c, /使用(?:自己)?MAXHP的(\d+)%/, (m) => { push({ type: "asSelfCost", pct: n(m[1]) }); });
  take(c, /依照累計承受傷害次數提升給予敵方(單體|全體)的傷害（效果值：(\d+)((?:[、，]\d+次以上：\d+)*)）/, (m) => {
    const tiers = [[0, n(m[2])], ...[...m[3].matchAll(/(\d+)次以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    push({ type: "asDamage", target: T(m[1]), eff: { byHitsTaken: tiers } });
  });
  // 依連鎖數分段加重：連鎖為20次以上時再加重傷害（效果值：700），40次以上時又再加重（效果值：700）（又再＝累加，同上）
  take(c, /，?連鎖為(\d+)次以上時再加重傷害（效果值：(\d+)），(\d+)次以上時又再加重（效果值：(\d+)）/, (m) => {
    const d = last(fx, "asDamage"); if (!d) return false;
    (d.extra ||= []).push({ cond: { chainAtLeast: n(m[1]) }, eff: n(m[2]) }, { cond: { chainAtLeast: n(m[3]) }, eff: n(m[4]) });
  });
  // 依累計承受傷害次數線性提升（上限值：40次1700；shortcut: 線性是推測，有實測再改）；N次以上對象變全體
  take(c, /依照累計承受傷害次數提升給予敵方單體的傷害（上限值：(\d+)次(?:為)?(\d+)）(?:，(?:(\d+)次以上則(?:對象變為|目標變化為)|(處於提升基礎能力數值或強化反轉狀態時)對象轉為)敵方全體)?/, (m) => {
    push({ type: "asDamage", target: "single", eff: 0, byCounter: [{ counter: "hitsTaken", cap: n(m[1]), max: n(m[2]) }], ...(m[3] ? { allAt: { hitsTakenAtLeast: n(m[3]) } } : m[4] ? { allAt: { statBoosted: true } } : {}) });
  });
  // 依累計承受傷害次數賦予增加連鎖數的效果（效果值：2，40次以上：6，80次以上：12）
  take(c, /依照累計承受傷害次數賦予增加連鎖數的效果（效果值：(\d+)((?:，\d+次以上：\d+)*)）/, (m) => {
    push({ type: "asChainAdd", value: { byHitsTaken: [[0, n(m[1])], ...[...m[2].matchAll(/(\d+)次以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])] } });
  });
  take(c, /，?(?:任務中的)?累計承受傷害次數為(\d+)次以上時再?(?:加重|提升)傷害（效果值：(\d+)）(?:，(\d+)次以上時又再加重（效果值：(\d+)）)?/, (m) => {
    const d = last(fx, "asDamage"); if (!d) return false;
    (d.extra ||= []).push({ cond: { hitsTakenAtLeast: n(m[1]) }, eff: n(m[2]) });
    if (m[3]) d.extra.push({ cond: { hitsTakenAtLeast: n(m[3]) }, eff: n(m[4]) });
  });
  take(c, /，?(\d+)次以上時HP消耗量降為(\d+)%/, (m) => { const k = last(fx, "asTeamCost"); if (!k) return false; k.reduced = { hitsTakenAtLeast: n(m[1]), pct: n(m[2]) }; });
  take(c, /，?(\d+)連鎖時HP消耗量降為(\d+)%/, (m) => { const k = last(fx, "asTeamCost"); if (!k) return false; k.reduced = { chainAtLeast: n(m[1]), pct: n(m[2]) }; });

  // --- 加成的變體（接在前一個 AS 效果後面）---
  const lastAS = () => last(fx, ["asDamage", "asHeal", "asTeamBuff"]);
  const addExtra = (cond, eff, types = ["asDamage", "asHeal", "asTeamBuff"]) => { const d = last(fx, types); if (!d) return false; (d.extra ||= []).push({ cond, eff }); };
  take(c, /[；，]?擁有複屬性的精靈又再提升(?:攻擊力)?（效果值：(\d+)）/, (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; b.subBonus = { any: true, value: n(m[1]) }; });
  take(c, R("[；，]?若?複屬性為(AT)屬性(以外)?[時則](?:又)?再提升(?:攻擊力)?（效果值：(\\d+)）"), (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; b.subBonus = { attrs: attrList(m[1]), except: !!m[2], value: n(m[3]) }; });
  // 舊式 [+A%, +B%]：基本 A、複屬性為 Y 時總共 B（可帶「N連鎖時可」）
  take(c, R("(?:(\\d+)連鎖時可?)?提升(AT)屬性隊友的攻擊力，複屬性為(AT)屬性時又再提升\\s*\\[\\+(\\d+)%\\s*,\\s*\\+(\\d+)%\\]"), (m) => { push({ type: "asTeamBuff", value: n(m[4]), ...fAt(m[2]), ...chainC(m[1]), subBonus: { attrs: attrList(m[3]), value: n(m[5]) - n(m[4]) } }); });
  // 依隊伍持有的屬性數分段（3 種以上、5 種為總值）
  take(c, R("依照隊伍中持有的屬性數，提升(AT)屬性全體隊友的攻擊力（效果值：(\\d+)，3種以上：(\\d+)，5種：(\\d+)）"), (m) => { push({ type: "asTeamBuff", value: n(m[2]), ...fAt(m[1]), extra: [{ cond: { attrsAtLeast: 3 }, eff: n(m[3]) - n(m[2]) }, { cond: { attrsAtLeast: 5 }, eff: n(m[4]) - n(m[3]) }] }); });
  take(c, R("[；，]?複屬性為(AT)屬性(以外)?時回復更多（效果值：(\\d+)）"), (m) => { const h = last(fx, "asHeal"); if (!h) return false; h.subBonus = { attrs: attrList(m[1]), except: !!m[2], value: n(m[3]) }; });
  // 「單屬性越多，（雷屬性隊友）提升越多攻擊力」＝攻擊力加成：接到前面的傷害／攻擊提升；前面沒有就自成一個 0 基礎的攻擊提升（對象：指定屬性，否則沿用前面回復的對象）
  take(c, R("，?隊伍中(單屬性|純屬性)的精靈越多，(?:(AT)屬性隊友)?提升越多攻擊力（效果值：(\\d+)）"), (m) => {
    const pc = { who: { anyPure: true }, eff: n(m[3]) }, d = last(fx, ["asDamage", "asTeamBuff"]);
    if (d) (d.perCount ||= []).push(pc);
    else { const h = last(fx, "asHeal"), pv = fx.at(-1); push({ type: "asTeamBuff", value: 0, ...(!c.cur && pv?.cond ? { cond: pv.cond } : {}), ...(m[2] ? { filter: { attrs: attrList(m[2]) } } : h?.filter ? { filter: h.filter } : {}), perCount: [pc] }); }
  });
  take(c, /，?隊伍中(單屬性|純屬性)的精靈越多(?:，則|則|，|時)?(?:再加重傷害|又再提升|再提升攻擊力|回復更多)（效果值：(\d+)）/, (m) => { const d = lastAS(); if (!d) return false; (d.perCount ||= []).push({ who: { anyPure: true }, eff: n(m[2]) }); });
  take(c, /減輕全體隊友的全屬性傷害，隊伍中純屬性的精靈越多，則又再提升（效果值：(\d+)）/, (m) => { push({ type: "asPartyReduce", value: 0, stages: 1, cap: 0, perCount: [{ who: { anyPure: true }, eff: n(m[1]) }] }); });
  // 隊伍中單屬性／純屬性（只有一個屬性，attrs.length===1；MECHANICS 與既有 perCount 同）或某組合的精靈越多：各種說法統一在這裡。
  // 一個值＝傷害／攻擊力／回復／減輕／連擊數（句子裡有「連擊數」）；兩個值只收「連擊數、傷害」。每隻加一次，上限 5
  take(c, /[，；]?(?:且)?(?<!依照)隊伍中(?:的)?(單屬性|純屬性|(?:[「＜][^」＞]+[」＞]與?)+)(?:的)?精靈(?:越多|愈多)(?:，則|，|則|時則|時)?([^（，。；]*(?:，加重[^（，。；]*)?)（(?:效果值：|連擊數：)(\d+)(?:、(?:傷害：)?(\d+))?）/, (m) => {
    const who = /^[單純]屬性$/.test(m[1]) ? { anyPure: true } : parseWho(m[1]), hasHits = /連擊數/.test(m[0]);
    if (!who || (m[4] != null && !hasHits) || /連續攻擊/.test(m[2])) return false; // 「越多，對敵方單體發動連續攻擊（連擊數、傷害）」是獨立的一段攻擊，不是加成
    const p = hasHits ? { who, hits: n(m[3]), ...(m[4] != null ? { eff: n(m[4]) } : {}) } : { who, eff: n(m[3]) };
    const d = hasHits || /傷害|特效/.test(m[2]) ? last(fx, "asDamage") : /回復/.test(m[2]) ? last(fx, "asHeal") : /減輕/.test(m[2]) ? last(fx, "asPartyReduce") : /攻擊力/.test(m[2]) ? last(fx, "asTeamBuff") : lastAS();
    if (!d) return false;
    (d.perCount ||= []).push(p);
  });
  take(c, /減輕全體隊友的全屬性傷害，隊伍中包含的屬性越多則減輕更多（效果值：(\d+)）/, (m) => { push({ type: "asPartyReduce", value: 0, stages: 1, cap: 0, perCount: [{ attrs: true, eff: n(m[1]) }] }); });
  take(c, /，?隊伍中包含的屬性越多則減輕更多（效果值：(\d+)）/, (m) => { const d = last(fx, "asPartyReduce"); if (!d) return false; (d.perCount ||= []).push({ attrs: true, eff: n(m[1]) }); });
  // 「提升全體隊友的攻擊力（效果值：300），再依照隊伍中持有的屬性數提升（效果值：60）。回復…（效果值：15），再依照隊伍中持有的屬性數提升（效果值：1）」：前文最近是「回復」就接回復，否則接強化攻擊
  take(c, /，?再?依照隊伍中持有的屬性數提升（效果值：(\d+)）/, (m) => {
    const pre = text.slice(0, m[m.length - 2]), d = pre.lastIndexOf("回復") > pre.lastIndexOf("提升全體隊友的攻擊力") ? last(fx, "asHeal") : last(fx, "asTeamBuff"); if (!d) return false;
    (d.perCount ||= []).push({ attrs: true, eff: n(m[1]) });
  });
  take(c, /，?隊伍中包含的屬性越多則再提升（效果值：(\d+)）/, (m) => { const d = lastAS(); if (!d) return false; (d.perCount ||= []).push({ attrs: true, eff: n(m[1]) }); });  // 任務中累計回答的顏色數（counters.colorsTotal，每題最多算 5）達標時再提升
  take(c, /，?任務中回答的問題類型的顏色數量為(\d+)種顏色以上時(?:又)?(?:再)?(?:提升|加重)[^（，。；]*（效果值：(\d+)）(?:，(\d+)種顏色以上時(?:又)?再提升[^（，。；]*（效果值：(\d+)）)?/, (m) => {
    const d = /傷害/.test(m[0]) ? last(fx, "asDamage") : last(fx, ["asDamage", "asHeal"]);
    if (!d) return false;
    (d.extra ||= []).push({ cond: { colorsTotalAtLeast: n(m[1]) }, eff: n(m[2]) }, ...(m[3] ? [{ cond: { colorsTotalAtLeast: n(m[3]) }, eff: n(m[4]) }] : []));
  });
  take(c, /，?(?:當)?隊伍中(?:精靈)?持有的屬性越多則(?:再加重傷害|又再提升|回復更多)（效果值：(\d+)）/, (m) => { const d = lastAS(); if (!d) return false; (d.perCount ||= []).push({ attrs: true, eff: n(m[1]) }); });
  take(c, /，?隊伍中的?((?:[「＜][^」＞]+[」＞]與?)+)的?精靈越多則(?:再加重傷害|又再提升)（效果值：(\d+)）/, (m) => { const d = lastAS(); if (!d) return false; (d.perCount ||= []).push({ who: parseWho(m[1]), eff: n(m[2]) }); });
  // 擁有複屬性的精靈（才吃）：依照隊伍中「A」與「B」的精靈愈多提升愈多
  take(c, /[；，]?擁有複屬性的精靈又再依照隊伍中的((?:[「＜][^」＞]+[」＞]與?)+)的?精靈[愈越]多提升[愈越]多（效果值：(\d+)）/, (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; (b.perCount ||= []).push({ who: parseWho(m[1]), eff: n(m[2]), forSub: true }); });
  take(c, /，?「純屬性：(.)」時又再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; b.subBonus = { pure: m[1], value: n(m[2]) }; });
  take(c, /，?(?:問題類型的顏色(?:數)?增加時|依照問題類型的顏色數量)(?:再|又再|又)?(?:加重傷害|提升|回復更多)（效果值：(\d+)、(\d+)）/, (m) => { const d = lastAS(); if (!d) return false; (d.extra ||= []).push({ cond: { colorsAtLeast: 2 }, eff: n(m[1]) }, { cond: { colorsAtLeast: 3 }, eff: n(m[2]) - n(m[1]) }); });
  take(c, /，?擁有(\d)種顏色時(?:又再提升|追加回復)（效果值：(\d+)）/, (m) => addExtra({ colorsAtLeast: n(m[1]) }, n(m[2])));
  // 依答題的題目類別（手順標 (文)(理) 等；cond.catIn）：「依照問答類型賦予增加連鎖數的效果（效果值：2，文科、理科：7）」＝該類別時改成 7（總值）
  take(c, /依照問答類型賦予增加連鎖數的效果（效果值：(\d+)，([^：）]+)：(\d+)）/, (m) => { const cats = catList(m[2]); if (!cats) return false; fx.push({ type: "asChainAdd", value: n(m[1]), cond: { not: { catIn: cats } } }, { type: "asChainAdd", value: n(m[3]), cond: { catIn: cats } }); });
  // 「連續攻擊敵方單體3次（效果值：100，提升基礎能力數值或強化反轉狀態時：800）」：statBoosted 含強化反轉；800 是總值（加成＝800−100，同上面提升給予敵方單體的傷害那條）
  take(c, /連續攻擊敵方單體(\d+)次（效果值：(\d+)，(?:提升基礎能力數值或強化反轉|基礎能力數值提升或強化反轉)狀態時：(\d+)）/, (m) => { push({ type: "asDamage", target: "single", eff: n(m[2]), hits: n(m[1]), extra: [{ cond: { statBoosted: true }, eff: n(m[3]) - n(m[2]) }] }); });
  take(c, /提升給予敵方(?:單體)?的傷害（HP50%以上時：(\d+)，HP75%以上時：(\d+)(?:，HP100%時：(\d+))?）/, (m) => { push({ type: "asDamage", target: "single", eff: 0, extra: [{ cond: { hpAbove: 50 }, eff: n(m[1]) }, { cond: { hpAbove: 75 }, eff: n(m[2]) - n(m[1]) }, ...(m[3] ? [{ cond: { hpAbove: 100 }, eff: n(m[3]) - n(m[2]) }] : [])] }); }); // 階梯：HP 未滿 50% 沒加成
  // s4：其他條件的加成
  take(c, /[。；，]?(?:剩餘)?HP(\d+)%以下則提升對敵方的傷害（效果值：(\d+)）/, (m) => addExtra({ hpBelow: n(m[1]) }, n(m[2]), "asDamage"));
  take(c, /[，；]?自身處於中毒狀態時再加重傷害（效果值：(\d+)）/, (m) => addExtra({ poisoned: true }, n(m[1]), "asDamage"));
  take(c, /[，；]?(?:剩餘)?HP(\d+)%以下時再加重傷害（效果值：(\d+)）/, (m) => addExtra({ hpBelow: n(m[1]) }, n(m[2]), "asDamage"));
  take(c, /[，；]?連續答對(\d+)題時(?:又)?再(?:加重傷害|提升)（效果值：(\d+)）/, (m) => addExtra({ chainAtLeast: n(m[1]) }, n(m[2]), "asDamage")); // 連續答對≈連鎖（同 condOf）
  // 「剩餘HP在80%以上時，可連續攻擊敵方單體4次」：只改連擊數
  take(c, /回復自己(\d+)點HP/, (m) => { push({ type: "asHeal", pct: 0, flat: n(m[1]) }); }); // 固定值回復自己（引擎 asHeal flat）
  // 「N連鎖時又再連續攻擊6次並加重傷害（效果值：1000）」「；剩餘HP在80%以上時，可連續攻擊敵方單體4次」：條件已被 markConds 取走（c.cur），連擊數分段
  take(c, /連續攻擊(?:敵方單體)?(\d+)次(?:並加重傷害（效果值：(\d+)）)?(?!（)/, (m) => { const d = last(fx, "asDamage"); if (!c.cur || !d || !d.hits) return false; d.hitsIf = { cond: c.cur, hits: n(m[1]) }; if (m[2]) (d.extra ||= []).push({ cond: c.cur, eff: n(m[2]) }); });
  take(c, /[；，]剩餘HP在(\d+)%以上時，?可連續攻擊敵方單體(\d+)次/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.hitsIf = { cond: { hpAbove: n(m[1]) }, hits: n(m[2]) }; });
  take(c, /，?若處於複屬性封印狀態則提升為(\d+)次並加重連擊傷害（效果值：(\d+)）/, (m) => { // shortcut: 沒有複屬性封印狀態，沿用詛咒（同下一條）
    const d = fx.find((f) => f.type === "asDamage" && f.hits); if (!d) return false;
    const cond = { cursed: true }; d.hitsIf = { cond, hits: n(m[1]) }; (d.extra ||= []).push({ cond, eff: n(m[2]) });
  });
  take(c, /減輕全體隊友的全屬性傷害（效果值：(\d+)、處於詛咒或複屬性封印狀態時：(\d+)）/, (m) => { push({ type: "asPartyReduce", value: n(m[1]), stages: 1, cap: n(m[1]), extra: [{ cond: { cursedOrSealed: true }, eff: n(m[2]) - n(m[1]) }] }); });
  // 依回答的顏色總數量（任務累計；引擎 colorsTotal 每題最多算 5）分段：效果值＝基本，N種顏色以上＝累計總值
  take(c, /依照回答的問題類型的顏色總數量連續攻擊敵方單體(\d+)次（效果值：(\d+)((?:，\d+種顏色以上：\d+)*)）/, (m) => {
    let prev = n(m[2]); const extra = [...m[3].matchAll(/(\d+)種顏色以上：(\d+)/g)].map((x) => { const e = { cond: { colorsTotalAtLeast: n(x[1]) }, eff: n(x[2]) - prev }; prev = n(x[2]); return e; });
    push({ type: "asDamage", target: "single", eff: n(m[2]), hits: n(m[1]), extra });
  });
  take(c, /，?若為特殊問題類型時再減輕全屬性傷害(\d+)%/, (m) => { push({ type: "asPartyReduce", value: n(m[1]), stages: 1, cap: n(m[1]), cond: { specialQuestion: true } }); });
  // 「若為特殊問題類型時減輕全體隊友的全屬性傷害（效果值：N）」：減傷句先被一般規則吃掉，只剩前綴，回頭把條件掛上去
  take(c, /若為特殊問題類型時(?=\s*$)/, () => { const r = last(fx, "asPartyReduce"); if (!r || r.cond) return false; r.cond = { specialQuestion: true }; });
  // 「若為演藝、特殊問題類型時再加重傷害（效果值：N）」：只做特殊問題類型那半（盤面有特殊效果＝cond.specialQuestion）；演藝是題目類型，模擬器沒有題目類型
  take(c, /，?若為演藝、特殊問題類型時再加重傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; (d.extra ||= []).push({ cond: { or: [{ catIn: ["演"] }, { specialQuestion: true }] }, eff: n(m[1]) }); }); // 演藝＝手順答題標 (演)；特殊問題類型＝盤面有特殊效果
  // 回答時間分段（引擎 pick 的 byTime：回答秒數 ≤ N 取該段；tiers 由小到大，都不符合取 base＝「N秒以上」）
  const TT = (s, re) => [...s.matchAll(re)].map((x) => [n(x[1]), n(x[2])]).sort((a, b) => a[0] - b[0]);
  take(c, /依照回答時間對敵方單體發動連續攻擊(\d+)次（效果值：(\d+)，((?:\d+秒內：\d+次、\d+[；，]?)+)）/, (m) => {
    const t = [...m[3].matchAll(/(\d+)秒內：(\d+)次、(\d+)/g)].sort((a, b) => a[1] - b[1]);
    push({ type: "asDamage", target: "single", eff: { byTime: { base: n(m[2]), tiers: t.map((x) => [n(x[1]), n(x[3])]) } }, hits: { byTime: { base: n(m[1]), tiers: t.map((x) => [n(x[1]), n(x[2])]) } } });
  });
  take(c, /依照回答時間連續攻擊敵方單體(\d+)次（(\d+)秒以上：(\d+)、((?:\d+秒內：\d+[、]?)+)）/, (m) => { push({ type: "asDamage", target: "single", eff: { byTime: { base: n(m[3]), tiers: TT(m[4], /(\d+)秒內：(\d+)/g) } }, hits: n(m[1]) }); });
  take(c, /依照回答時間進行提升給予敵方全體的傷害（(\d+)秒以上：(\d+)，((?:\d+秒內：\d+[，]?)+)）/, (m) => { push({ type: "asDamage", target: "all", eff: { byTime: { base: n(m[2]), tiers: TT(m[3], /(\d+)秒內：(\d+)/g) } } }); });
  take(c, /依照回答時間進行連續攻擊（((?:\d+秒內：\d+次[、，]?)+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.hits = { byTime: { base: d.hits ?? 1, tiers: TT(m[1], /(\d+)秒內：(\d+)次/g) } }; }); // 沒回答到任何一段＝原連擊數
  take(c, /對敵方(全體|單體)(?:造成|加重)傷害（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[2]) }); });
  take(c, R("依照連鎖數提升給予(AT)屬性以外敵方單體的特效傷害（效果值：(\\d+)((?:、\\d+連鎖以上：\\d+)+)）"), (m) => { push({ type: "asDamage", target: "single", eff: { byChain: [[0, n(m[2])], ...[...m[3].matchAll(/(\d+)連鎖以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])] }, onlyAttr: { attrs: attrList(m[1]), except: true } }); });
  take(c, /回答時間在(\d+)秒內則再增加連擊數並加重連擊傷害（效果值：1、(\d+)）(?:（上限：\d+階段）)?/, (m) => { const d = last(fx, "asDamage"); if (!d || typeof d.hits !== "number") return false; const cond = { fastAnswer: true, within: n(m[1]) }; d.hitsIf = { cond, hits: d.hits + 1 }; (d.extra ||= []).push({ cond, eff: n(m[2]) }); });
  take(c, /，?(?:若(?:平均)?)?回答(?:時間)?越快(?:則)?(?:又)?再?提升(?:連續傷害)?（效果值：(\d+)）（上限：(\d+)階段）/, (m) => addExtra({ fastAnswer: true }, n(m[1]) * n(m[2]), ["asDamage"])); // 假設都答最快＝滿階段
  take(c, /，?回答越快越提升（效果值：(\d+)）（上限：(\d+)階段）/, (m) => addExtra({ fastAnswer: true }, n(m[1]) * n(m[2]), ["asTeamBuff"]));
  take(c, /，?若於(\d+)秒之內回答減輕更多（效果值：(\d+)）/, (m) => addExtra({ fastAnswer: true, within: n(m[1]) }, n(m[2]), ["asPartyReduce"]));
  // 依回答時間：假設都答最快（rules.assumeFastAnswer）→ 取最高階段；「（上限值：200）」「（上限：4階段）」＝最高階段時的累計加成
  take(c, /，?若回答快則(?:又)?再提升(?:連擊)?(?:傷害)?（效果值：(\d+)）（上限(?:值：(\d+)|：(\d+)階段)）/, (m) => addExtra({ fastAnswer: true }, m[2] ? n(m[2]) : n(m[1]) * n(m[3])));
  // 複屬性封印・詛咒：shortcut: 模擬器沒有複屬性封印，只看詛咒，加入封印時再補
  take(c, /，?發動的AS數量為(\d+)個以上時再提升連擊傷害（效果值：(\d+)）/, (m) => { const d = fx.find((f) => f.type === "asDamage" && f.hits); if (!d) return false; (d.extra ||= []).push({ cond: { counterAtLeast: { k: "asCount", n: n(m[1]) } }, eff: n(m[2]) }); });
  // 「敵方處於中毒、屬性弱化狀態時則又再提升特效傷害」：對有該狀態的敵人加成（引擎 enemyHas；咒印等沒建模的狀態不收）
  take(c, /，?敵方處於((?:(?:中毒|阻隔傷害|防禦|屬性弱化|咒印|延遲|提升能力數值)[、・]?)+)狀態時則又再提升特效傷害（效果值：(\d+)）/, (m) => { const d = lastAS(); if (!d || d.type !== "asDamage") return false; (d.stateSpecial ||= []).push({ states: m[1].split(/[、・]/).filter(Boolean), eff: n(m[2]) }); });
  take(c, /，?若處於(?:複屬性封印・)?詛咒狀態則再加重連擊傷害（效果值：(\d+)）/, (m) => { const d = fx.find((f) => f.type === "asDamage" && f.hits); if (!d) return false; (d.extra ||= []).push({ cond: { cursed: true }, eff: n(m[1]) }); });
  take(c, /，?問題類型擁有(\d)種顏色，則再提升特效傷害（效果值：(\d+)）/, (m) => addExtra({ colorsAtLeast: n(m[1]) }, n(m[2]), "asDamage"));
  // 顏色數決定連擊數：連續攻擊3次（效果值：100），問題類型擁有2種以上的顏色時則連續攻擊5次，並提升連擊傷害（效果值：1500）
  take(c, /，?問題類型擁有(\d)種以上的顏色時則連續攻擊(\d+)次，並提升(?:連擊|特效)傷害（效果值：(\d+)）/, (m) => {
    const d = last(fx, "asDamage"); if (!d) return false;
    d.hits = { byColors: [[1, d.hits ?? 1], [n(m[1]), n(m[2])]] };
    (d.extra ||= []).push({ cond: { colorsAtLeast: n(m[1]) }, eff: n(m[3]) });
  });
  // 2色、3色各一個效果值：問題類型擁有2種或3種顏色時，可回復水、雷屬性隊友的HP（效果值：30、34）
  take(c, R("問題類型擁有2種或3種顏色時，?可?回復(AT)屬性隊友的HP（效果值：(\\d+)、(\\d+)）"), (m) => { push({ type: "asHeal", pct: { byColors: [[2, n(m[2])], [3, n(m[3])]] }, filter: { attrs: attrList(m[1]) } }); });
  take(c, R("問題類型擁有2種或3種顏色時，?可?給予(AT)屬性敵方單體特效傷害（效果值：(\\d+)、(\\d+)）"), (m) => { push({ type: "asDamage", target: "single", eff: { byColors: [[2, n(m[2])], [3, n(m[3])]] }, onlyAttr: { attrs: attrList(m[1]) } }); });
  // 連鎖與顏色數的分段（括號內是含基本 100% 的總倍率）
  take(c, /(\d+)連鎖且問題類型擁有2種顏色，可提升給予敵方的傷害；擁有3種顏色時又再提升\[(\d+)%,(\d+)%,(\d+)%\]/, (m) => { push({ type: "asDamage", target: "single", eff: { byColors: [[1, n(m[2]) - 100], [2, n(m[3]) - 100], [3, n(m[4]) - 100]] }, cond: { chainAtLeast: n(m[1]) } }); });
  take(c, /提升給予敵方的傷害，(\d+)連鎖時(?:又)?再(?:加重傷害|提升)\[(\d+)%,(\d+)%\]/, (m) => { const L = c.cur || lead; if (!L?.chainAtLeast) return false; push({ type: "asDamage", target: "single", eff: { byChain: [[0, 0], [L.chainAtLeast, n(m[2]) - 100], [n(m[1]), n(m[3]) - 100]] } }); });
  take(c, /，?若回答快則(?:又)?再(?:加重傷害|提升傷害|提升)（效果值：(\d+)）(?:（上限值：(\d+)階段）|（上限值：(\d+)）)/, (m) => { const d = last(fx, ["asDamage", "asHeal", "asTeamBuff"]); if (!d) return false; (d.extra ||= []).push({ cond: { fastAnswer: true }, eff: m[3] ? n(m[3]) : n(m[1]) * n(m[2]) }); });
  take(c, /，?若(?:回答快|於(\d+)秒之內回答)則(?:又)?再(?:加重傷害|加重|提升傷害|提升)（效果值：(\d+)）/, (m) => addExtra({ fastAnswer: true, ...(m[1] ? { within: n(m[1]) } : {}) }, n(m[2])));
  take(c, /，?問題類型擁有2種顏色時則可(\d+)連擊，3種顏色時則可(\d+)連擊/, (m) => { const d = last(fx, "asDamage"); if (!d || typeof d.hits !== "number") return false; d.hits = { byColors: [[1, d.hits], [2, n(m[1])], [3, n(m[2])]] }; });
  // shortcut: 「並改為10連擊」沒寫條件，猜成 3 種顏色時；有實測再改
  take(c, /，?並改為(\d+)連擊/, (m) => { const d = last(fx, "asDamage"); if (!d || typeof d.hits !== "number") return false; d.hits = { byColors: [[1, d.hits], [3, n(m[1])]] }; });
  // 「問題類型擁有2種顏色以上時再加重傷害（效果值：150、300）」：2色加 150、3色累計 300
  take(c, /(?:再)?加重傷害（效果值：(\d+)、(\d+)）/, (m) => { const d = last(fx, ["asDamage", "asHeal", "asTeamBuff"]); if (!d || c.cur?.colorsAtLeast !== 2) return false; (d.extra ||= []).push({ cond: { colorsAtLeast: 2 }, eff: n(m[1]) }, { cond: { colorsAtLeast: 3 }, eff: n(m[2]) - n(m[1]) }); });
  take(c, /發動特攻攻擊以/, () => {}); // 「發動特攻攻擊以給予雷屬性敵方單體傷害[250%?]」：特攻攻擊只是這招的名稱
  // 回答快的加成（上限值：N階段＝每階段 N，取滿；上限值：N＝直接取上限）。假設答最快（assumeFastAnswer）
  take(c, R("，?敵方(?:種族若為|若為|種族為)(" + RL + ")(?:種族)?時(?:進一步|再|又再)(?:加)?(?:提升|加重)(?:特效)?(?:傷害)?（效果值：(\\d+)）"), (m) => { const d = last(fx, "asDamage"); if (!d) return false; addRS(d, { races: racesOf(m[1]), eff: n(m[2]) }); });
  // 「（並）提升給予種族為X之敵人／X以外的敵方的特效傷害」「給予魔族、天使、神族的敵人特效傷害」
  take(c, R("(?:並)?(?:提升)?給予(?:種族為)?(" + RL + ")(以外)?(?:的|之)(?:敵人|敵方單體|敵方)(?:的)?(?:特效)?傷害（效果值：(\\d+)）"), (m) => {
    const sp = { races: racesOf(m[1]), eff: n(m[3]), ...(m[2] ? { except: true } : {}) }, d = last(fx, "asDamage");
    if (d) addRS(d, sp); else push({ type: "asDamage", eff: 0, raceSpecial: sp });
  });
  take(c, R("，?(?<!敵方)(?:種族)?(?:若)?為(" + RL + ")時又再提升（效果值：(\\d+)）"), (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; b.raceBonus = { races: racesOf(m[1]), eff: n(m[2]) }; });
  take(c, /，?若為隊長時(?:則)?又再(?:加重|提升)(?:特效)?(?:傷害)?（效果值：(\d+)）/, (m) => { const d = last(fx, ["asDamage", "asHeal", "asTeamBuff"]); if (!d) return false; (d.extra ||= []).push({ cond: { leader: true }, eff: n(m[1]) }); });
  take(c, /，?問題類型的顏色有兩種以上時再加重傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; (d.extra ||= []).push({ cond: { colorsAtLeast: 2 }, eff: n(m[1]) }); });
  take(c, /，?並?依照([^，。；（\[]+?)夥伴數又再提升（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d || d.perRace) return false; d.perRace = { races: m[1].split(/[與、和]/), eff: n(m[2]) }; });
  take(c, /，?(?<!敵方)若為(.{1,4}?)時(?:又再提升|回復更多)（效果值：(\d+)）/, (m) => { const d = lastAS(); if (!d) return false; d.raceBonus = { races: [m[1]], eff: n(m[2]) }; });
  take(c, /，?敵方若為(.)屬性時又再提升（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.special = { attrs: [m[1]], eff: n(m[2]) }; });
  take(c, /，?敵方若為([^屬，。；]{1,9})時又再提升（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.raceSpecial = { races: m[1].split("或"), eff: n(m[2]) }; });
  take(c, /，?不論敵方人數多寡/, () => {});
  // 連擊數隨連鎖提升（條件已被 markConds 抽走）：「20連鎖時可4連擊，並加重特效傷害」「10連鎖時提升為5次並加重傷害」「6連鎖時恢復更多」
  const hitsTier = (m, hits) => {
    const d = last(fx, "asDamage"); if (!d || !c.cur?.chainAtLeast) return false;
    const t = d.hits?.byChain || [[0, d.hits ?? 1]]; t.push([c.cur.chainAtLeast, hits]); d.hits = { byChain: t };
    (d.extra ||= []).push({ cond: c.cur, eff: n(m[2]) });
  };
  take(c, /(?:變成)?(\d+)連擊，(?:並|再|又再)?(?:加重|提升)(?:特效|連擊)?傷害（效果值：(\d+)）/, (m) => hitsTier([0, 0, m[2]], n(m[1])));
  take(c, /提升為(\d+)次(?:並|再)加重傷害（效果值：(\d+)）/, (m) => hitsTier([0, 0, m[2]], n(m[1])));
  take(c, /提升為(\d+)次(?:並|再)加重傷害（效果值：(\d+)）/, (m) => hitsTier([0, 0, m[2]], n(m[1])));
  take(c, /再?加重傷害並改為連續攻擊(\d+)次（效果值：(\d+)）/, (m) => hitsTier([0, 0, m[2]], n(m[1])));
  take(c, /恢復更多（效果值：(\d+)）/, (m) => { if (!c.cur) return false; return addExtra(c.cur, n(m[1]), ["asHeal"]); });
  // 條件已被 markConds 抽走時剩下的「提升連擊傷害（效果值）」「又再提升（效果值）」→ 接到前一個 AS 效果
  take(c, /(?:提升連擊傷害|連擊傷害提升|(?:則)?再?給予特效傷害|(?:傷害)?(?:又再|再|更加)?(?:更?進一步)?(?:提升|加重)(?:連擊|特效)?(?:傷害)?|再?更?進一步|回復更多)（效果值：(\d+)）/, (m) => {
    if (!c.cur) return false;
    const mh = fx.find((f) => f.type === "asDamage" && f.hits && !f.onlyAttr); // 連擊段與特效段並存時，連鎖分段接在連擊段
    if (mh && lastAS()?.onlyAttr) (mh.extra ||= []).push({ cond: c.cur, eff: n(m[1]) }); else return addExtra(c.cur, n(m[1]));
  });

  s3Late();
  // 依任務中回答過的顏色總數量加重傷害（上限值：N 種顏色時 M；線性，引擎 byCounter／colorsTotal），可接「顏色數量 A 以上時賦予全體隊友減傷、B 以上時額外賦予自身全體化」
  take(c, /依照回答的問題類型的顏色總數量提升給予敵方(?:單體)?的傷害（上限值：(\d+)種顏色(\d+)）(?:，顏色數量(\d+)以上時，?賦予全體隊友減輕全屬性傷害的效果（效果值：(\d+)），顏色數量(\d+)以上時，?額外賦予自身全體化)?/, (m) => {
    push({ type: "asDamage", target: "single", eff: 0, byCounter: [{ counter: "colorsTotal", cap: n(m[1]), max: n(m[2]) }], ...(m[5] ? { allAt: { colorsTotalAtLeast: n(m[5]) } } : {}) });
    if (m[3]) push({ type: "asPartyReduce", value: n(m[4]), stages: 1, cap: n(m[4]), cond: { colorsTotalAtLeast: n(m[3]) } });
  });
  // 鄰近 2 名隊友主複屬性與自己完全相同時 AS 發動 N 次（asRepeat，當題）；後面的「對敵方進行連續攻擊（效果值：3次，處於複屬性封印狀態時：6次）」＝前面那個傷害的連擊數（複屬性封印時改 6）
  take(c, /，?鄰近的2名隊友的主、複屬性與自己完全相同時發動(\d+)次AS。?對敵方進行連續攻擊（效果值：(\d+)次，處於複屬性封印狀態時：(\d+)次）/, (m) => {
    const d = last(fx, "asDamage"); if (!d) return false;
    fx.push({ type: "asRepeat", times: n(m[1]), cond: { neighborsSame: true } }); d.hits = n(m[2]); d.hitsIf = { cond: { subSeal: true }, hits: n(m[3]) };
  });
  // 「X的精靈越多，則又再提升／加重（效果值：N）（上限：5階段）」接在前一個攻擊後：種族（可再加連擊數）、EX-AS、主屬性種類數
  take(c, new RegExp("，?(?:種族為)?((?:" + RACE + ")(?:[、或與](?:" + RACE + "))*)(?:種族)?的精靈越多，?則?(?:又)?再(?:加重|提升)(?:連擊)?(?:傷害)?（效果值：(\\d+)）(?:（上限：(\\d+)階段）)?"), (m) => {
    const d = last(fx, "asDamage"); if (!d) return false;
    (d.perCount ||= []).push({ races: m[1].split(/[、或與]/), eff: n(m[2]), ...(m[3] && n(m[3]) !== 5 ? { max: n(m[3]) } : {}) });
  });
  take(c, new RegExp("，?種族為((?:" + RACE + ")(?:[、或與](?:" + RACE + "))*)的精靈越多，效果值又再提升（效果值：(\\d+)、(\\d+)）(?:（上限：(\\d+)階段）)?"), (m) => { // 連擊數＋傷害各加一次
    const d = last(fx, "asDamage"); if (!d?.hits) return false;
    (d.perCount ||= []).push({ races: m[1].split(/[、或與]/), hits: n(m[2]), eff: n(m[3]), ...(m[4] && n(m[4]) !== 5 ? { max: n(m[4]) } : {}) });
  });
  take(c, /，?EX-AS的精靈越多又再加重（效果值：(\d+)）（上限：(\d+)階段）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; (d.perCount ||= []).push({ who: { legend: true }, eff: n(m[1]), ...(n(m[2]) !== 5 ? { max: n(m[2]) } : {}) }); });
  take(c, /，?隊伍中主屬性數量越多則又再提升傷害（效果值：(\d+)）（上限：(\d+)階段）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; (d.perCount ||= []).push({ mainKinds: true, eff: n(m[1]), ...(n(m[2]) !== 5 ? { max: n(m[2]) } : {}) }); });
  take(c, /，?純屬性的精靈又再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "asTeamBuff"); if (!b || b.subBonus) return false; b.subBonus = { noSub: true, value: n(m[1]) }; });
  // shortcut: 「若為隊長時再加重傷害並改為連續攻擊N次」前面已把「連續攻擊N次（效果值）」當成另一段攻擊，這裡只補隊長條件（基本那段沒被取代，略多算）
  take(c, /，?若為隊長時再加重傷害並改為(?=[\s，；]*$)/, () => { const d = last(fx, "asDamage"); if (!d || d.cond || !d.hits) return false; d.cond = { leader: true }; });
  // 累計承受傷害次數門檻：減傷加上條件；N 次以上賦予「自己」起死回生（引擎 asGuts：用掉就沒了）
  take(c, /，?累計承受傷害次數為(\d+)次以上時(?=減輕|[\s，]*$)/, (m) => { const r = last(fx, "asPartyReduce"); if (!r || r.cond) return false; r.cond = { hitsTakenAtLeast: n(m[1]) }; });
  take(c, /[，。]?(\d+)次以上則(?:再|進一步)?(?:賦予|僅)?自己起死回生(?:的)?(?:效果)?（效果值：(\d+)）/, (m) => { push({ type: "asGuts", pct: n(m[2]), cond: { hitsTakenAtLeast: n(m[1]) } }); });
  // shortcut: 模擬器沒有複屬性封印狀態（同前面各處），封印時改成特效 N 連擊不模擬
  take(c, /[，。]?若處於複屬性封印狀態則轉為特效(\d+)連擊/, (m) => { c.note.push(`複屬性封印時轉為特效 ${m[1]} 連擊（模擬器沒有複屬性封印）`); });
  // 有條件的加成（最後）
  take(c, R("若?" + COND + "[^（，。；]*?(?:再|又再)?(?:加重傷害|提升(?:連擊)?傷害|提升|回復更多)（效果值：(\\d+)）"), (m) => {
    const d = last(fx, ["asDamage", "asHeal", "asTeamBuff"]); if (!d) return false;
    (d.extra ||= []).push({ cond: condOf(m[0]), eff: n(m[m.length - 3]) });
  });
  for (const re of NOOP) c.rest = c.rest.replace(re, " ");
  // 「連續答對N題且剩餘HP在X%以上時，可…」：前面的規則只吃了「且HP…」，剩下句首的「連續答對N題」補到最後一個攻擊上（連續答對≈連鎖，同 condOf）
  take(c, /連續答對(\d+)題且?(?=[\s，]*$)/, (m) => { const d = last(fx, "asDamage"), h = text.match(/連續答對\d+題且(?:剩餘)?HP在?(\d+)%以上/); if (!d || !h || d.cond?.chainAtLeast != null) return false; d.cond = { ...d.cond, chainAtLeast: n(m[1]), hpAbove: n(h[1]) }; });
  // 句首的「剩餘HP在N%以上時」「HP100%時」被前面的規則留在 rest（攻擊本體已解析、沒帶條件）：補到最後一個攻擊上
  take(c, /(?:剩餘)?HP(?:在)?(\d+)%(?:以上)?時(?=[\s，；]*$)/, (m) => { const d = last(fx, "asDamage"); if (!d || d.cond || !new RegExp("HP(?:在)?" + m[1] + "%(?:以上)?時，?(?:可)?提升給予敵方").test(text)) return false; d.cond = { hpAbove: n(m[1]) }; });
  // 「30連鎖且問題類型擁有3種顏色時傷害又再提升」：前面只吃了「且…顏色時」→ 補上連鎖條件到那一段 extra
  take(c, /(?<![消耗])(\d+)連鎖且?(?=[\s，；並再且]*$)/, (m) => { const d = last(fx, "asDamage"), x = d?.extra?.find((e) => e.cond?.colorsAtLeast != null && e.cond.chainAtLeast == null); if (!x || !new RegExp(m[1] + "連鎖且問題類型擁有").test(text)) return false; x.cond = { ...x.cond, chainAtLeast: n(m[1]) }; });
  { const i = fx.findIndex((f) => f.type === "asChainAdd" && f.value?.byEnemyHp); if (i >= 0) fx.push(...fx.splice(i, 1)); } // 依敵方合計 HP 的增加連鎖數寫在攻擊之後：攻擊先吃現在的連鎖
  return finish(c);
}

function finish(c) {
  const rest = c.rest.split(/\s+/).map((s) => s.replace(TRIM, "")).filter((s) => s && !FILLER.test(s));
  const status = !c.fx.length && rest.length ? "none" : rest.length ? "partial" : "full";
  return { fx: c.fx, status, rest: rest.join(" ｜ "), note: c.note };
}
