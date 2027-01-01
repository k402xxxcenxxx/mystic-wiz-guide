// 維基技能說明（SS／AS 原文）→ 模擬器效果（fx）。
// 做法：一條條句型規則去比對原文，對到的片段從原文拿掉；最後剩下的文字就是「沒建模」的部分。
// 回傳 { fx, status: "full"|"partial"|"none", rest, note }，畫面與覆蓋率報告都用 status 與 rest。
// 條件（連鎖數、消耗連鎖、剩餘 HP、詛咒、隊長、題目顏色數）寫成 cond，由引擎在當下判斷。
// 注意：regex 一律寫在這個檔案裡，不要用 shell 指令改（反斜線會被吃掉）。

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
  // 第八批：主屬性可寫「不限」或多個（火・光・闇），複屬性可多個（水‧火）→ 展開成 or
  const combos = [...s.matchAll(/[＜「<]主屬性：([^、＞」>]+)、複屬性：([^＞」>]+)[＞」>]/g)].flatMap((m) => {
    const mains = m[1] === "不限" ? [undefined] : m[1].split(/[・‧]/), subs = m[2] === "不限" ? ["any"] : m[2].split(/[・‧]/);
    return mains.flatMap((a) => subs.map((b) => (a === undefined ? { sub: b } : { main: a, sub: b })));
  });
  if (combos.length) return combos.length === 1 ? combos[0] : { or: combos };
  let m;
  if ((m = s.match(/[「＜]純屬性：(.)[」＞]/)) || (m = s.match(/單(.)屬性/))) return { pure: m[1] };
  if ((m = s.match(/擁有複屬性的(.)屬性精靈/))) return { main: m[1], sub: "any" };
  return null;
}

// 條件片語（放在效果前面）
const COND = "(?:(\\d+)連鎖(?:以上)?時(?:可)?|消耗(\\d+)連鎖時|(?:剩餘)?HP(?:在)?(\\d+)%以下時|(?:剩餘)?HP(?:在)?(\\d+)%(?:以上)?時|(?:自身)?(?:處於)?詛咒(?:或異常)?狀態時|若為隊長時|問題類型擁有(\\d)種(?:顏色)?(?:以上(?:的顏色)?)?時|連續答對(\\d+)題可)";
function condOf(s) {
  let m;
  if ((m = s.match(/(\d+)連鎖(?:以上)?時/)) && !/消耗/.test(s)) return { chainAtLeast: n(m[1]) };
  if ((m = s.match(/消耗(\d+)連鎖時/))) return { consumeChain: n(m[1]) };
  if ((m = s.match(/(?:剩餘)?HP(?:在)?(\d+)%以下時/))) return { hpBelow: n(m[1]) };
  if ((m = s.match(/HP(?:在)?(\d+)%(?:以上)?時/))) return { hpAbove: n(m[1]) };
  if (/詛咒/.test(s)) return { cursed: true };
  if (/隊長/.test(s)) return { leader: true };
  if ((m = s.match(/問題類型擁有(\d)種(?:顏色)?(?:以上(?:的顏色)?)?時/))) return { colorsAtLeast: n(m[1]) };
  if ((m = s.match(/連續答對(\d+)題可/))) return { chainAtLeast: n(m[1]) }; // 近似：連續答對≈連鎖
  return null;
}

// 不影響數值的句子（只記錄）
const NOOP = [/（持續回合數：\d+）/g, /，?消耗\d+連鎖(?:時又再失效\d+回合|可找出答案)/g,
  /將(上面\d格|下面\d格|\d格|所有)?問題(?:類型)?(重新洗牌|化為[^，。；]*?屬性)(\d+回合)?/g, /找出答案/g, /刪除\d個答案選項/g,
  /使敵方集中攻擊自己\d+回合/g, /保護連鎖數\d+回合/g, /使敵方的異常狀態攻擊失效\d+回合/g, /並?回復(全體隊友的?)?異常狀態/g,
  /延長EXCELLENT回答時間[^，。；]*/g, /[^，。；]*回答時間[^，。；]*停止[^，。；]*/g, /(?:並|且)?有(?:極低|\d+%)機率發動爆擊/g,
  /（上限設置數：\d+）/g, /[，；。]?(?:同時|又再|並)使敵方的異常狀態攻擊失效/g, /賦予全體隊友使敵方的異常狀態攻擊失效的效果\d+回合/g, /[，；。]?賦予全體隊友異常狀態失效/g, /[，；。]?(?:並|且)?有(?:極低|低|中等|高)?(?:機率)?(?:\(\d+%\))?(?:\d+%的機率)?發動爆擊/g, /（[^）]*則不列為對象）/g, /[，。]?在特定關卡似乎有更好的效果/g, /[，。]?(?:並|再)?使(?:敵方單體|自己)的行動（部分除外）之對象集中於(?:自己|對方)(?:（持續至[^）]*為止）)?/g, /（每次任務只可使用一次）/g, /\/\/【連結類別】[^（）]*/g, /（對部分敵方無效）/g, /（※[^）]*）/g, /（遭到無效化的潛在結晶不視為裝備中）/g, /（部分潛在結晶無法解放）/g,
  /（技能充填效果可(?:以)?重複）/g, /，?（(?:技能充填(?:的)?)?效果(?:，)?在使用特殊技能前不會重複）/g, /\s*\[必為單色\]/g, /（上限：\d+階段）/g, /（(?:技能)?發動中無法行動）/g, /（沒有右方相鄰隊友時則無效）/g, /\[[^\]]*\?\]/g, /\[目前血量\]/g,
];
const FILLER = /^(?:[，、。；：\s,.並再且及又和與（）()「」【】/可時＆]|同時|進一步|超級)*$/;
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
      if (i <= 0 || !/[\s，、；再]/.test(ctx.rest[i - 1])) break;
      i--;
    }
    ctx.cur = found;
    const n0 = ctx.fx.length;
    const r = fn(m);
    if (found && AUTOCOND.has(found) && r !== false) for (let i = n0; i < ctx.fx.length; i++) if (!ctx.fx[i].cond) ctx.fx[i].cond = found;
    ctx.cur = null;
    return r === false ? m[0] : " ".repeat(m[0].length);
  });
}
// 句中的條件（「7連鎖時」「3連鎖時可」「剩餘HP在50%以上時」）先標出位置並從原文拿掉
function markConds(ctx) {
  // 第四批：累計承受傷害次數、連鎖為N次以上
  ctx.rest = ctx.rest.replace(new RegExp("(?:(?:任務中的)?累計承受傷害次數為(\\d+)次以上|連鎖為(\\d+)次以上)時，?" + "(?!則)(?![^（，。；]*?再(?:加重|提升)傷害（效果值：\\d+），\\d+次以上時又再加重)(?=[^（，。；]*?(?:提升|攻擊|回復|給予|發動|對敵|進行|減輕|連續|加重|再))", "g"), (...m) => {
    ctx.condEnd.set(m[m.length - 2] + m[0].length, m[1] ? { hitsTakenAtLeast: n(m[1]) } : { chainAtLeast: n(m[2]) });
    return " ".repeat(m[0].length);
  });
  // 第四批：複合條件（N連鎖且…）與題目顏色數；後面接效果時才抽走
  const AHEAD = "(?!則)(?=[^（，。；]*?(?:提升|攻擊|回復|給予|發動|對敵|進行|減輕|吸收|連續|消耗|加重|使用))";
  ctx.rest = ctx.rest.replace(new RegExp("(?:(\\d+)連鎖(?:時)?且)?(?:問題類型擁有(\\d)種(?:以上的?)?顏色(?:以上)?|剩餘HP在(\\d+)%以上)(?:時)?，?(?:可)?" + AHEAD, "g"), (...m) => {
    const off = m[m.length - 2], s = m[0];
    if (!/(?:顏色|%以上)(?:以上)?時|顏色以上/.test(s) && !/以上，|以上時/.test(s)) return s;
    const cd = {};
    if (m[1]) cd.chainAtLeast = n(m[1]);
    if (m[2]) cd.colorsAtLeast = n(m[2]);
    if (m[3]) cd.hpAbove = n(m[3]);
    ctx.condEnd.set(off + s.length, cd);
    return " ".repeat(s.length);
  });
  const re = /(?<!消耗\d*)(\d+)連鎖(?:以上)?時(?:又)?(?:可)?，?(?=[^（，。；]*?(?:提升|攻擊|回復|給予|發動|對敵|進行|減輕|吸收|連續|加重|貫穿|再))|(?:剩餘)?HP(?:在)?(\d+)[%％](以上|以下)時，?(?:則)?(?:可)?(?!(?<=以下時，?)(?:回復更多|又再))(?=[^（，。；]*?(?:提升|攻擊|回復|給予|發動|對敵|進行|連續|加重|貫穿|減輕|再))/g;
  ctx.rest = ctx.rest.replace(re, (...m) => {
    const off = m[m.length - 2], s = m[0];
    ctx.condEnd.set(off + s.length, m[1] ? { chainAtLeast: n(m[1]) } : m[3] === "以下" ? { hpBelow: n(m[2]) } : { hpAbove: n(m[2]) });
    return " ".repeat(s.length);
  });
  markConds11(ctx);
}
function markConds11(ctx) {
  // 第十一批：前面沒收走的「條件＋動作」（SS 的『HP25%以下時消耗…，再給予…』『消耗3連鎖時又再回復…』『自身處於中毒狀態時又再提升』）。
  // 條件物件記進 AUTOCOND：effect 規則沒自己帶 cond 時，take() 會幫新效果補上（SS 很多規則是直接 fx.push）。
  ctx.rest = ctx.rest.replace(/(?:(?:剩餘)?HP(?:在)?(\d+)%以(下|上)時|消耗(\d+)連鎖時|若為隊長時|自身處於中毒狀態時)，?(?!又再提升|再提升|又再加重|再加重|回復更多|提升更多)(?:則|又再|再|又)*(?:可)?(?=[^（，。；]*?(?:給予|賦予|回復|提升|消耗|減少|使用|縮短|延遲|蓄力|無視|使|對|發動|攻擊))/g, (...m) => {
    const off = m[m.length - 2], s0 = m[0];
    const cd = m[1] ? (m[2] === "下" ? { hpBelow: n(m[1]) } : { hpAbove: n(m[1]) }) : m[3] ? { consumeChain: n(m[3]) } : /隊長/.test(s0) ? { leader: true } : { poisoned: true };
    AUTOCOND.add(cd);
    ctx.condEnd.set(off + s0.length, cd);
    return " ".repeat(s0.length);
  });
}
const AUTOCOND = new WeakSet();
const last = (fx, type) => [...fx].reverse().find((f) => (Array.isArray(type) ? type.includes(f.type) : f.type === type));
const clean = (info) => (info || "").replace(/\s+/g, "").replace(/％/g, "%");

// ---------- SS ----------
export function parseSS(info, opts = {}) {
  let base = parseSS0(info, opts);
  const t0 = clean(info);
  if (base.status !== "full" && /(?:HP(?:在)?\d+%以[下上]時|消耗\d+連鎖時|若為隊長時|自身處於中毒狀態時)/.test(base.rest)) { const r = parseSS0(info, { ...opts, cond11: true }); if (r.status === "full" || r.rest.length < base.rest.length) base = r; }
  if (base.status === "full" || !/\]$/.test(t0)) return base;
  const bt = brk11(t0, true); // 第十一批：SS 舊式方括號（傷害／回復的值＝效果值本身，不減 100）
  if (bt !== t0) { const r = parseSS0(bt, opts); if (r.status === "full" || r.rest.length < base.rest.length) base = r; }
  return base;
}
function parseSS0(info, { type = "", cond11 = false } = {}) {
  const text = clean(info).replace(/^(.*?)（任務中只可使用(\d+)次）/, "於一次任務中，僅限$2次，$1") // 第十二批：（任務中只可使用N次）＝一次任務僅限 N 次（移到句首，讓後面的傷害句照常解析）；
    .replace(/（效果值：(\d+)）([^；]*?)[；，]若HP在(\d+)[%％]以下，則對敵方(?:全體|單體)造成[^（；]*?傷害（效果值：(\d+)）/, (s0, a, mid, hp, b) => n(b) > n(a) ? `（效果值：${a}）${mid}；剩餘HP在${hp}%以下時又再解除技能反彈，並加重傷害（效果值：${n(b) - n(a)}）` : s0); // 「若HP在N%以下，則改成傷害（效果值：B）」＝低 HP 時總傷害 B（alt）；
  // 第十二批：（任務中只可使用N次）＝一次任務僅限 N 次（移到句首，讓後面的傷害句照常解析）
  if (!text) return { fx: [], status: "none", rest: "" };
  const c = makeCtx(text);
  const fx = c.fx;
  const ignoreReflect = /無視技(?:能反彈|能反擊|能反射|反)/.test(text);
  c.rest = c.rest.replace(/無視技(?:能反彈|能反擊|能反射|反)/g, (m, off, str) => (/(?:全體|單體)$/.test(str.slice(0, off)) ? "" : " ")); // 第八批：夾在「全體」與屬性之間的（給予敵方全體無視技能反彈火屬性傷害）不留空白

  round9pre(c, fx);
  if (cond11) markConds11(c); // 第十一批：第一輪剩下孤立條件時的第二輪（只有結果更好才採用）
  // 盜取失效：回合結束消耗 MAXHP N%，一次性使敵方「盜取」失效（推測：下一次盜取全免）
  take(c, /賦予(?:隊伍中)?([^「，]*?(?:「[^」]+」)?的)?(全體隊友|自身)「回合結束時消耗MAXHP的(\d+)[%％]，一次性使敵方技能[「『]盜取[」』]失效的效果」（效果持續至敵方技能失效為止）/, (m) => { fx.push({ type: "stealGuard", pct: n(m[3]), who: m[1] ? parseWho(m[1]) : null, self: m[2] === "自身" }); });
  // 第六批（要先於一般的「使…復活」）：[回復%, 復活%]
  take(c, R("回復(?:(AT)屬性)?(?:全體)?隊友(?:少量|中量|大量)?的?HP，並使(AT)屬性隊友復活\\s*\\[(\\d+)%,\\s*(\\d+)%\\]"), (m) => { fx.push({ type: "heal", pct: n(m[3]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }, { type: "revive", pct: n(m[4]), filter: { attrs: attrList(m[2]) } }); });
  // 第四批：依據回答時間的特殊效果（各秒數累加；推測：「再」「又再」與沒寫的寫法都當累加）
  take(c, /(\d+)回合(?:之)?內，?(?:對|依據|依照)回答時間賦予特殊效果（((?:[^（）]|（[^（）]*）)*)）/, (m) => {
    const tiers = [];
    for (const seg of m[2].split(/[；，](?=\d秒)/)) {
      const g = seg.match(/^(\d)秒(?:內|未滿)：?(.*)$/);
      if (!g) continue;
      for (const part of g[2].split(/[、，](?!非EXCELLENT)(?:並)?(?=再?回復|再?減輕|再?強化|再?提升|再?增加|連鎖)/)) {
        const v = (part.match(/效果值：(\d+)/) || [])[1];
        const kind = /回復異常/.test(part) ? "cure" : /連鎖/.test(part) ? "chain" : /減輕|防禦/.test(part) ? "reduce" : /強化傷害|提升傷害/.test(part) ? "atk" : /回復/.test(part) ? "heal" : null;
        if (kind) tiers.push({ sec: n(g[1]), kind, value: v ? n(v) : 0 });
      }
    }
    const cost = m[2].match(/非EXCELLENT回答時消耗(?:全體)?隊友MAXHP的(\d+)%/);
    fx.push({ type: "timeBuff", turns: n(m[1]), tiers, ...(cost ? { cost: n(cost[1]) } : {}) });
  });
  take(c, /，?非EXCELLENT回答時消耗(?:全體)?隊友MAXHP的(\d+)%/, (m) => { const t = last(fx, "timeBuff"); if (!t) return false; t.cost = n(m[1]); });

  // --- 已實測的類型：輸出與 data/cards.json 手建一致 ---
  if (type === "天穹大魔術") take(c, /給予敵方全體([^（]+?)屬性傷害（各屬性效果值：所需答對數×(\d+)），使用此技能時，所需答對數增加1（所需答對數上限：(\d+)）/, (m) => { fx.push({ type: "multiAttrDamage", attrs: attrList(m[1]), pctPerK: n(m[2]) }); });
  if (type === "死中活擊斬") take(c, /給予敵方全體(.)屬性傷害（效果值：自己的MAXHP-自己的現在HP、下限值：1、上限值：(\d+)），敵人的合計HP未滿(\d+)萬時敵人HP必定剩1/, (m) => { fx.push({ type: "damage", attr: m[1], pct: { missingHp: n(m[2]) }, leaveOneUnder: n(m[3]) * 1e4 }); });
  if (type === "逆境強化") take(c, /^.*【1000萬以上】.*$/, () => { fx.push({ type: "adversity", turns: n((text.match(/(\d+)回合之內/) || [0, 20])[1]) }); });
  if (/融合突破極限/.test(type)) take(c, /^.*?提升(.)屬性全體隊友的能力數值上限值(\d+)回合.*技能充填的效果（效果值：(\d+)）$/, (m) => { fx.push({ type: "limitBreak", turns: n(m[2]), selfChargeIfNot: n(m[3]), ...(m[1] === "雷" ? {} : { teamAttr: m[1] }) }); });
  if (/融合強化/.test(type)) take(c, /^依照隊伍中持有的屬性數，提升(.)屬性全體隊友的能力數值（上限值：5屬性時(\d+)、\d+）(?:，若本技能發動時未處於突破極限狀態，會再賦予自己技能充填的效果（效果值：(\d+)）)?$/, (m) => { fx.push({ type: "statUp", value: n(m[2]), cap: n(m[2]), filter: { attr: m[1] }, ...(m[3] ? { selfChargeIfNotLB: n(m[3]) } : {}) }); });
  if (type === "結晶彈") take(c, /^.*給予敵方全體(.)屬性傷害（效果值：(\d+)，解放1個以上時：\d+），敵人的合計HP在(\d+)萬以上時.*解放1個以上時：(\d+)）.*$/, (m) => { fx.push({ type: "crystalBomb", attr: m[1], base: n(m[2]), teamThreshold: n(m[3]) * 1e4, teamPct: n(m[4]) }); });
  take(c, /將上面(\d)格問題類型化為全屬性(\d+)回合(?:，若隊伍中持有5種屬性，則又再賦予技能充填的效果（效果值：(\d+)）)?/, (m) => { fx.push({ type: "reservePanels", turns: n(m[2]), ...(m[3] ? { selfCharge: n(m[3]), needAttrs: 5 } : {}) }); });
  take(c, /^依照隊伍中持有的屬性數和問題類型的顏色數量，賦予問題類型特殊效果\/\/【屬性數5種】減輕全屬性傷害和技能充填（2色以下：(\d+)、(\d+)）（3色：(\d+)、(\d+)）.*$/, (m) => { fx.push({ type: "panelSpecial", c3: { reduce: n(m[3]), charge: n(m[4]) }, c2: { reduce: n(m[1]), charge: n(m[2]) } }); });
  take(c, /依照裝備中的潛在結晶數給予敵方全體(.)屬性傷害（0個：(\d+)，1個：(\d+)，2個：(\d+)），再賦予(.)屬性弱化的效果(\d+)回合（0個：(\d+)，1個：(\d+)，2個：(\d+)）/, (m) => {
    fx.push({ type: "damage", attr: m[1], pct: { byCrystals: [n(m[2]), n(m[3]), n(m[4])] } });
    fx.push({ type: "attrWeaken", attr: m[5], value: { byCrystals: [n(m[7]), n(m[8]), n(m[9])] }, turns: n(m[6]) });
  });

  // --- 盤面特殊效果（要比一般的「增加連鎖數」先比對）---
  take(c, /賦予問題類型減輕(\d+)%傷害和技能充填加(\d+)的效果/, (m) => { const t = { reduce: n(m[1]), charge: n(m[2]) }; fx.push({ type: "panelSpecial", c1: t, c2: t, c3: t }); });
  take(c, /賦予連鎖數加(\d+)和問題類型技能充填加(\d+)的效果/, (m) => { const t = { chain: n(m[1]), charge: n(m[2]) }; fx.push({ type: "panelSpecial", c1: t, c2: t, c3: t }); });
  take(c, /(?<!連鎖以上時再)賦予(?:問題類型)?(增加連鎖數|提升攻擊力|技能充填)的效果（效果值：(\d+)(?:，處於詛咒或異常狀態時：\d+)?）(?:，問題類型擁有2種顏色以上時又再提升（效果值：(\d+)）)?(?:，3種顏色以上時又再提升（效果值：(\d+)）)?(?!，問題類型擁有3種顏色以上時又再提升)/, (m) => {
    if (!/問題類型/.test(text)) return false;
    const key = { 增加連鎖數: "chain", 提升攻擊力: "atk", 技能充填: "charge" }[m[1]];
    const v1 = n(m[2]), v2 = m[3] ? v1 + n(m[3]) : v1, v3 = m[4] ? v2 + n(m[4]) : v2;
    fx.push({ type: "panelSpecial", c1: { [key]: v1 }, c2: { [key]: v2 }, c3: { [key]: v3 } });
  });
  take(c, /賦予問題類型(提升攻擊力|增加連鎖數|技能充填)的效果（效果值：(\d+)），問題類型擁有3種顏色以上時又再提升（效果值：(\d+)）/, (m) => {
    const key = { 增加連鎖數: "chain", 提升攻擊力: "atk", 技能充填: "charge" }[m[1]];
    fx.push({ type: "panelSpecial", c1: { [key]: n(m[2]) }, c2: { [key]: n(m[2]) }, c3: { [key]: n(m[2]) + n(m[3]) } });
  });
  take(c, /依照問題類型顏色數量賦予問題類型增加連鎖數及技能充填的效果（1種顏色效果值：(\d+)、(\d+)）（2種顏色效果值：(\d+)、(\d+)）（3種顏色效果值：(\d+)、(\d+)）/, (m) => {
    fx.push({ type: "panelSpecial", c1: { chain: n(m[1]), charge: n(m[2]) }, c2: { chain: n(m[3]), charge: n(m[4]) }, c3: { chain: n(m[5]), charge: n(m[6]) } });
  });
  take(c, /賦予問題類型(連鎖數|技能充填)加(\d+)的效果(?:（效果在使用特殊技能前不會重複）)?/, (m) => { const k = m[1] === "連鎖數" ? "chain" : "charge", v = { [k]: n(m[2]) }; fx.push({ type: "panelSpecial", c1: v, c2: v, c3: v }); });
  take(c, /，?(?:自身)?(?:陷入|處於)詛咒(?:狀態)?或異常狀態時又再提升（效果值：(\d+)）/, (m) => { const d = last(fx, ["panelSpecial", "damage", "atkBuff", "heal"]); if (d && d.type !== "panelSpecial") (d.extra ||= []).push({ cond: { cursed: true }, value: n(m[1]) }); else c.note.push("詛咒／異常時再提升（未模擬）"); });

  // --- 代價 ---
  take(c, /每回合消耗(?:自己的?)?MAXHP的(\d+)%/, (m) => { fx.push({ type: "hpDrain", pct: n(m[1]), self: true }); });
  take(c, /，提升攻擊力(\d+)回合（效果值：(\d+)）/, (m) => { if (!fx.some((f) => f.type === "hpDrain" && f.self)) return false; fx.push({ type: "atkBuff", self: true, value: n(m[2]), turns: n(m[1]) }); }); // 自己扣血換自己攻擊
  take(c, /使一位隊友縮短發動特殊技能回合數(\d+)回合/, (m) => { fx.push({ type: "chargeOne", value: n(m[1]) }); });
  take(c, /每回合消耗(\d+)連鎖/, (m) => { fx.push({ type: "chainDrain", value: n(m[1]) }); });
  take(c, /使攻擊或異常狀態攻擊等效果失效(\d+)回合/, (m) => { fx.push({ type: "allyBlock", value: 1e12, turns: n(m[1]) }); }); // 敵方攻擊全部無效
  take(c, R("在回合結束後給予敵方(全體|單體)(AT)屬性傷害（效果值：(\\d+)）"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: n(m[3]), ignoreReflect, atTurnEnd: true }); });
  take(c, /每回合消耗(?:全體)?隊友MAXHP的(\d+)%/, (m) => { fx.push({ type: "hpDrain", pct: n(m[1]) }); });
  take(c, /使用(?:全體)?隊友MAXHP的(\d+)%與每回合(\d+)%/, (m) => { fx.push({ type: "teamDamagePct", pct: n(m[1]) }, { type: "hpDrain", pct: n(m[2]) }); });
  take(c, /(?<!每回合)(?:HP100%時)?(?:使用|消耗)(?:自己|自身)?(?:的)?MAXHP的(\d+)%/, (m) => { fx.push({ type: "selfDamagePct", pct: n(m[1]) }); });
  take(c, /(HP100%時)?(?:使用|消耗)全體隊友MAXHP的(\d+)%(?!，再加重傷害)/, (m) => { fx.push({ type: "teamDamagePct", pct: n(m[2]), ...(m[1] ? { cond: { hpAbove: 100 } } : {}) }); });
  take(c, /使用(\d+)點HP/, (m) => { fx.push({ type: "selfDamageFlat", value: n(m[1]) }); });
  take(c, /(?:全體隊友)?蓄力(\d+)回合後?，?/, (m) => { fx.push({ type: "chargeUp", turns: n(m[1]) }); });

  // --- 傷害（時限要比一般大魔術先比對）---
  take(c, /(\d+)回合後給予敵方單體(.)屬性傷害（效果值：(\d+)）/, (m) => { fx.push({ type: "timedDamage", after: n(m[1]), attr: m[2], pct: n(m[3]) }); });
  take(c, /再給予(.)屬性傷害(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "dot", attr: m[1], pct: n(m[3]), turns: n(m[2]) }); });
  take(c, R("(?:給予|對)敵方(全體|單體)(?:造成)?(?:連續(\\d+)次)?(AT)?(?:屬性)?傷害（效果值：(\\d+)(?:，(詛咒狀態時|若為隊長時|處於詛咒或異常狀態時)：(\\d+))?）(?!，並依照累計承受傷害次數提升對)"), (m) => {
    const attrs = attrList(m[3]);
    const d = { type: "damage", target: T(m[1]), attrs: attrs.length ? attrs : ["self"], pct: n(m[4]), hits: m[2] ? n(m[2]) : 1, ignoreReflect };
    if (m[5]) d.alt = { cond: condOf(m[5]), pct: n(m[6]) };
    fx.push(d);
  });
  take(c, R("給予敵方(全體|單體)[^，。；\\[]*?(AT)屬性傷害\\s*\\[(?:各|分別共?)?(\\d+)%\\??\\]"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: n(m[3]), ignoreReflect }); });
  take(c, /給予敵方(全體|單體)[^，。；[]*?傷害\s*\[(\d+)%\??\]/, (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: ["self"], pct: n(m[2]), ignoreReflect }); });
  take(c, R("給予敵方(全體|單體)連續(\\d+)次(?:小量|中量|大量|特大量)?(AT)屬性傷害\\s*\\[共?(\\d+)%\\??\\]"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[3]), pct: n(m[4]), hits: n(m[2]), ignoreReflect }); });
  take(c, R("給予敵方(單體)(AT)屬性的(\\d+)連擊（效果值：(\\d+)）(，再依照連擊數增加連鎖數)?"), (m) => {
    fx.push({ type: "damage", target: "single", attrs: attrList(m[2]), pct: n(m[4]), hits: n(m[3]), ignoreReflect });
    if (m[5]) fx.push({ type: "chainAdd", value: n(m[3]) * attrList(m[2]).length });
  });
  take(c, R("發動(AT)屬性的(\\d+)連擊（效果值：(\\d+)）(，再依照連擊數增加連鎖數)?"), (m) => {
    fx.push({ type: "damage", target: "single", attrs: attrList(m[1]), pct: n(m[3]), hits: n(m[2]), ignoreReflect });
    if (m[4]) fx.push({ type: "chainAdd", value: n(m[2]) * attrList(m[1]).length });
  });
  take(c, R("(?<!越快則再)並?(?:提升)?給予(AT)屬性(以外)?敵方的?特效傷害（效果值：(\\d+)）"), (m) => {
    const d = last(fx, "damage");
    if (!d) return false;
    d.special = { attrs: attrList(m[1]), except: !!m[2], eff: n(m[3]) }; d.plus100 = true;
  });
  take(c, R("並給予鄰近敵人(AT)屬性傷害（效果值：(\\d+)）"), (m) => { fx.push({ type: "damage", target: "neighbors", attrs: attrList(m[1]), pct: n(m[2]), ignoreReflect }); });
  take(c, /，?隊伍中精靈持有的屬性越多則再加重傷害（上限值：5屬性(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.extraByAttrs = n(m[1]); d.pct ||= 500; }); // 實測：融合大魔術 5 屬性 ≈ ATK×4000%（塔 4／5／6 七發平均 39.4 倍），文字的上限 3500 外另有基本 500（推測）
  take(c, /，?單(.)屬性的精靈越多則再加重傷害（上限值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.extraByPure = { attr: m[1], max: n(m[2]) }; });
  take(c, /，?(\d+)連鎖時再追加(\d+)次傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; fx.push({ ...d, pct: n(m[3]), hits: n(m[2]), cond: { chainAtLeast: n(m[1]) }, extra: undefined }); });
  // 比例削減
  take(c, /減少敵方(單體|全體)的?HP（效果值：(\d+)(?:，(\d+)次以上：(\d+))?）/, (m) => { fx.push({ type: "ratioDamage", target: T(m[1]), pct: n(m[2]) }); });
  take(c, /減少敵方(單體|全體)(\d+)%的?HP/, (m) => { fx.push({ type: "ratioDamage", target: T(m[1]), pct: n(m[2]) }); });
  // 咒印：敵人攻擊力下降＋回合結束比例傷害（有下限）。shortcut: 分階段的只取第一段，之後要做階段時再改
  take(c, /咒印（攻擊力下降：(\d+)%、傷害：(\d+)%，下限值：HP(\d+)%，持續回合數：(\d+)）/, (m) => { fx.push({ type: "enemyCurse", atkDown: n(m[1]), pct: n(m[2]), floor: n(m[3]), turns: n(m[4]) }); });
  take(c, /敵方(?:全體)?攻擊力下降、回合結束後給予比例傷害（效果值：(\d+)%、(\d+)%，下限值：敵人HP(\d+)%，持續回合數：(\d+)）/, (m) => { fx.push({ type: "enemyCurse", atkDown: n(m[1]), pct: n(m[2]), floor: n(m[3]), turns: n(m[4]) }); });
  take(c, /並依照特殊技能的使用次數/, () => { c.note.push("依 SS 使用次數提升（取基本值）"); });
  // 毒
  take(c, /給予敵方(全體|單體)毒攻擊傷害(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "enemyPoison", target: T(m[1]), value: n(m[3]), turns: n(m[2]) }); });
  take(c, /給予敵方(全體|單體)毒攻擊傷害(\d+)回合\s*\[每回合\s*(\d+)\??\]/, (m) => { fx.push({ type: "enemyPoison", target: T(m[1]), value: n(m[3]), turns: n(m[2]) }); });
  // 弱化
  take(c, R("再?使敵方的?(?:對(全|AT)屬性的)?防禦力弱化(\\d+)回合（效果值：(\\d+)"), (m) => { for (const a of m[1] && m[1] !== "全" ? attrList(m[1]) : ["all"]) fx.push({ type: "attrWeaken", attr: a, value: n(m[3]), turns: n(m[2]) }); });
  take(c, /再?賦予(?:敵方)?(?:全體)?(.)屬性弱化的效果(\d+)回合（(?:效果值：)?(\d+)）/, (m) => { fx.push({ type: "attrWeaken", attr: m[1], value: n(m[3]), turns: n(m[2]) }); });
  take(c, /(?:賦予)?(?:增加連鎖數的效果（效果值：(\d+)）|連鎖數加(\d+)的效果)/, (m) => { fx.push({ type: "chainAdd", value: n(m[1] || m[2]) }); });
  take(c, /再?依照給予敵方(?:致命傷害|最後一擊)的次數(?:增加(\d+)?連鎖數(\d+)?(?:（效果值：(\d+)）(?:（上限：\d+階段）)?)?|連鎖數加(\d+))/, (m) => { fx.push({ type: "chainPerKill", value: n(m[1] || m[2] || m[3] || m[4] || 1) }); });
  // 逆襲大魔術：依擊殺數給全體隊友技能充填
  take(c, /，?再依照給予敵方致命傷害的次數賦予全體隊友(?:（包含自己）)?技能充填效果（效果值：(\d+)）(?:（上限：(\d+)階段）)?/, (m) => { fx.push({ type: "chargePerKill", value: n(m[1]), max: m[2] ? n(m[2]) : 99 }); });

  // --- 我方 ---
  // 逐漸回復＋減傷／強化（發動中無法行動）的各種寫法
  const NOACT = "[（(]發動中無法行動[）)]";
  take(c, new RegExp("逐漸回復全體隊友的HP(\\d+)回合，?並減輕傷害，又再提升攻擊力（效果值：(\\d+)、(\\d+)、(\\d+)）" + NOACT), (m) => { const t = n(m[1]); fx.push({ type: "regen", pct: n(m[2]), turns: t }, { type: "teamReduce", value: n(m[3]), turns: t }, { type: "atkBuff", value: n(m[4]), turns: t }, { type: "selfSeal", turns: t }); });
  take(c, new RegExp("逐漸回復全體隊友的HP(\\d+)回合並減輕傷害（效果值：(\\d+)、(\\d+)），又再提升(\\d+)攻擊力和HP（上限值：(\\d+)）" + NOACT), (m) => { const t = n(m[1]); fx.push({ type: "regen", pct: n(m[2]), turns: t }, { type: "teamReduce", value: n(m[3]), turns: t }, { type: "statUp", value: n(m[4]), cap: n(m[5]) }, { type: "selfSeal", turns: t }); });
  take(c, /逐漸回復全體隊友的HP(\d+)回合，?並減輕傷害，又再提升攻擊力（效果值：(\d+)、(\d+)、(\d+)）/, (m) => { const t = n(m[1]); fx.push({ type: "regen", pct: n(m[2]), turns: t }, { type: "teamReduce", value: n(m[3]), turns: t }, { type: "atkBuff", value: n(m[4]), turns: t }); });
  take(c, new RegExp("逐漸回復全體隊友的HP(\\d+)回合並減輕傷害（效果值：(\\d+)、(\\d+)）" + NOACT), (m) => { const t = n(m[1]); fx.push({ type: "regen", pct: n(m[2]), turns: t }, { type: "teamReduce", value: n(m[3]), turns: t }, { type: "selfSeal", turns: t }); });
  take(c, new RegExp("逐漸回復全體隊友的HP(\\d+)回合（效果值：(\\d+)），並提升(\\d+)攻擊力和HP（上限值：(\\d+)）" + NOACT), (m) => { fx.push({ type: "regen", pct: n(m[2]), turns: n(m[1]) }, { type: "statUp", value: n(m[3]), cap: n(m[4]) }, { type: "selfSeal", turns: n(m[1]) }); });
  take(c, new RegExp("提升隊友的攻擊力(\\d+)回合，並減輕傷害（效果值：(\\d+)、(\\d+)）" + NOACT), (m) => { fx.push({ type: "atkBuff", value: n(m[2]), turns: n(m[1]) }, { type: "teamReduce", value: n(m[3]), turns: n(m[1]) }, { type: "selfSeal", turns: n(m[1]) }); });
  // 賦予雙重 AS（<>、提升為2次）＋同屬性攻擊力
  take(c, /隊伍中((?:[＜「<][^＞」>]+[＞」>]))精靈的AS攻擊次數(?:\+1效果持續|提升為2次，持續)(\d+)回合(?:，並提升同屬性精靈的攻擊力（效果值：(\d+)）)?/, (m) => { fx.push({ type: "asExtra", who: parseWho(m[1]), times: 1, turns: n(m[2]), ...(m[3] ? { eff: n(m[3]) } : {}) }); });
  take(c, /回復全體隊友的?全部HP(?:（效果值：\d+）)?/, () => { fx.push({ type: "heal", pct: 100 }); });
  take(c, R("回復(?:(AT)屬性)?(?:全體)?隊友的?[^，。；（\\[]{0,4}HP（效果值：(\\d+)）"), (m) => { fx.push({ type: "heal", pct: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /並?回復HP（效果值：(\d+)）/, (m) => { fx.push({ type: "heal", pct: n(m[1]) }); });
  take(c, R("回復(?:(AT)屬性)?(?:全體)?隊友[^，。；\\[]{0,6}HP\\s*\\[(\\d+)%\\??\\]"), (m) => { fx.push({ type: "heal", pct: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /回復全體隊友(?:中量)?(?:的)?HP，並回復異常狀態\s*\[(\d+)%\??\]/, (m) => { fx.push({ type: "heal", pct: n(m[1]) }); });
  take(c, /，?(\d+)連鎖時又逐漸回復全體隊友的HP(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "regen", pct: n(m[3]), turns: n(m[2]), cond: { chainAtLeast: n(m[1]) } }); });
  // 第五批：逐漸回復＋提升攻擊力（效果值：回復%、攻擊力）；有「發動中無法行動」才加 selfSeal（塔3實測回復值）
  take(c, new RegExp("逐漸回復全體隊友的HP(\\d+)回合，?並賦予提升攻擊力的效果（效果值：(\\d+)、(\\d+)）(" + NOACT + ")?"), (m) => { const t = n(m[1]); fx.push({ type: "regen", pct: n(m[2]), turns: t }, { type: "atkBuff", value: n(m[3]), turns: t }); if (m[4]) fx.push({ type: "selfSeal", turns: t }); });
  take(c, /逐漸回復全體隊友的HP(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "regen", pct: n(m[2]), turns: n(m[1]) }); });
  take(c, /逐漸回復全體隊友的HP(\d+)回合\s*\[每回合\s*(\d+)%\??\]/, (m) => { fx.push({ type: "regen", pct: n(m[2]), turns: n(m[1]) }); });
  take(c, /使全體隊友縮短發動特殊技能回合數（效果值：(\d+)(?:，[^）]*)?）/, (m) => { fx.push({ type: "chargeTeam", value: n(m[1]) }); });
  take(c, /使全體隊友縮短發動特殊技能回合數(\d+)回合/, (m) => { fx.push({ type: "chargeTeam", value: n(m[1]) }); });
  take(c, /賦予(?:全體隊友)?(?:（包含自己）)?技能充填(?:的)?效果（效果值：(\d+)）/, (m) => { fx.push({ type: "chargeTeam", value: n(m[1]) }); });
  take(c, /僅?賦予自己技能充填的效果（效果值：(\d+)）(?!（上限：\d+階段）)/, (m) => { fx.push({ type: "chargeSelf", value: n(m[1]) }); });
  take(c, /賦予兩側隊友技能充填的效果（效果值：(\d+)）/, (m) => { fx.push({ type: "chargeNeighbors", value: n(m[1]) }); });
  take(c, R("提升(?:(AT)屬性)?(?:全體)?隊友的攻擊力(\\d+)回合（效果值：(\\d+)(?:，[^）]*)?）"), (m) => { fx.push({ type: "atkBuff", value: n(m[3]), turns: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /賦予全體隊友提升(?:攻擊力|傷害)的效果(\d+)回合（效果值：(\d+)(?:，[^）]*)?）/, (m) => { fx.push({ type: "atkBuff", value: n(m[2]), turns: n(m[1]) }); });
  take(c, R("(?:特大幅|大幅|中幅|小幅|巨幅|極大幅)?提升(?:(AT)屬性)?(?:全體)?隊友的攻擊力\\s*\\[\\+(\\d+)%\\??,持續(\\d+)回合\\??\\]"), (m) => { fx.push({ type: "atkBuff", value: n(m[2]), turns: n(m[3]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, R("(?:特大幅|大幅|中幅|小幅|巨幅|極大幅)?提升(?:(AT)屬性)?(?:全體)?隊友的攻擊力(\\d+)回合\\s*\\[\\+(\\d+)%\\??\\]"), (m) => { fx.push({ type: "atkBuff", value: n(m[3]), turns: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /(?:特大幅|大幅|中幅|小幅|巨幅|極大幅)?提升自己的攻擊力(\d+)回合\s*\[\+(\d+)%\??\]/, (m) => { fx.push({ type: "atkBuff", self: true, value: n(m[2]), turns: n(m[1]) }); });
  take(c, /(?<=每回合消耗MAXHP的\d+%，)提升攻擊力(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", self: true, value: n(m[2]), turns: n(m[1]) }); c.note.push("每回合消耗自己MAXHP（引擎只有全隊扣血，未模擬）"); }); // shortcut: 只取攻擊提升，自損留在 rest
  take(c, /提升隊友的攻擊力(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", value: n(m[2]), turns: n(m[1]) }); });
  take(c, /提升自己的攻擊力(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", self: true, value: n(m[2]), turns: n(m[1]) }); });
  take(c, /複屬性為(.)屬性(以外)?時又再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "atkBuff"); if (!b) return false; b.subBonus = { attr: m[1], except: !!m[2], value: n(m[3]) }; });
  take(c, /減少全體隊友(\d+)攻擊力，?(?:並)?提升(?:全體隊友)?(\d+)HP（上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", atk: -n(m[1]), hp: n(m[2]), cap: n(m[3]) }); });
  take(c, /提升全體隊友(\d+)(攻擊力和HP|HP|攻擊力)（上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", value: n(m[1]), cap: n(m[3]), only: m[2] === "HP" ? "hp" : m[2] === "攻擊力" ? "atk" : undefined }); });
  take(c, /(?:賦予全體隊友)?減輕全屬性傷害的效果(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "teamReduce", value: n(m[2]), turns: n(m[1]) }); });
  take(c, R("減輕(\\d+)%(全|AT)屬性傷害(?:(\\d+)回合|\\s*\\[持續(\\d+)回合\\])?"), (m) => { fx.push({ type: "teamReduce", value: n(m[1]), turns: n(m[3] || m[4] || 1), ...(m[2] !== "全" ? { attrs: attrList(m[2]) } : {}) }); });
  take(c, /使(\d+)以下的全屬性傷害失效(\d+)回合/, (m) => { fx.push({ type: "allyBlock", value: n(m[1]), turns: n(m[2]) }); });
  take(c, /賦予全體隊友全屬性傷害失效(\d+)回合（效果值：(\d+)(?:，[^）]*)?）/, (m) => { fx.push({ type: "allyBlock", value: n(m[2]), turns: n(m[1]) }); });
  take(c, /(\d+)回合內即使遭受致命傷害，也可以(\d+)%HP狀態復活(?:一位隊友)?（僅限一次(?:，可指定對象)?）/, (m) => { fx.push({ type: "guts", pct: n(m[2]), turns: n(m[1]) }); });
  take(c, /(\d+)回合內，使遭受致命傷害的隊友精靈以(\d+)%HP狀態復活（僅限一次）/, (m) => { fx.push({ type: "guts", pct: n(m[2]), turns: n(m[1]) }); });
  take(c, R("使(?:(AT)屬性)?(?:全體|其他)?隊友(?:以(\\d+)%HP狀態)?復活(?:（效果值：(\\d+)）|\\s*\\[(\\d+)%\\])?"), (m) => { fx.push({ type: "revive", pct: n(m[2] || m[3] || m[4] || 1), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /犧牲自己(?:來)?/, () => { fx.push({ type: "selfDamagePct", pct: 100 }); }); // 放在復活之後（復活只救其他倒下的人）；shortcut: 「回復其他隊友全部HP」變體沒處理對象，只取犧牲

  // --- 敵方狀態 ---
  take(c, /(?:使(?:敵方(?:全體|單體)的?)?)?攻擊延遲(\d+)回合/, (m) => { fx.push({ type: "delay", turns: n(m[1]) }); });
  take(c, R("並給予(AT)屬性傷害（效果值：(\\d+)）"), (m) => { if (!/攻擊延遲/.test(text)) return false; fx.push({ type: "damage", target: /敵方全體/.test(text) ? "all" : "single", attrs: attrList(m[1]), pct: n(m[2]), ignoreReflect }); });
  take(c, /延遲敵方(?:全體|單體)的攻擊回合（效果值：(\d+)）/, (m) => { fx.push({ type: "delay", turns: n(m[1]) }); });
  take(c, /解除敵方(全體|單體)的([^，。；]+?)(?=，|。|；|$)/, (m) => { fx.push({ type: "dispel", what: m[2], ...(m[1] === "單體" ? { single: true } : {}) }); });
  take(c, /使用技能後(全體隊友)?陷入封印狀態(\d+)回合/, (m) => { fx.push({ type: "selfSeal", turns: n(m[2]), team: !!m[1] }); });

  // --- 句型變體（2026-11-30 第二批）---
  // 犧牲魔術：效果值＝精靈數×N
  take(c, R("給予敵方(全體|單體)(AT)?(?:屬性)?傷害（效果值：精靈數×(\\d+)）"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]).length ? attrList(m[2]) : ["self"], pct: 0, perAlive: n(m[3]), ignoreReflect }); });
  // 純屬性／融合／統一大魔術：沒寫基本效果值，只寫加重上限
  take(c, R("給予敵方(全體|單體)(AT)屬性傷害(?=，(?:單.屬性的精靈越多|隊伍中精靈持有的屬性越多))"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: 0, ignoreReflect }); });
  take(c, /，?單(.)屬性的精靈越多則再加重傷害（上限值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.extraByPure = { attr: m[1], max: n(m[2]) }; });
  take(c, /，?隊伍中精靈持有的屬性越多則再加重傷害（上限值：5屬性(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.extraByAttrs = n(m[1]); d.pct ||= 500; }); // 實測：融合大魔術 5 屬性 ≈ ATK×4000%（塔 4／5／6 七發平均 39.4 倍），文字的上限 3500 外另有基本 500（推測）
  take(c, R("給予敵方全體(AT)屬性傷害，隊伍中精靈持有的(AT)屬性越多則再加重傷害（上限值：(\\d+)、(\\d+)）"), (m) => {
    fx.push({ type: "damage", target: "all", attrs: attrList(m[1]), pct: 0, extraByUnify: { caps: [n(m[3]), n(m[4])] }, ignoreReflect });
  });
  // 激化大魔術：每次發動效果值提升 N 倍（上限 K 階段）
  take(c, /，?每次發動效果值提升(\d+)倍（上限：(\d+)階段）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.escalate = { mult: n(m[1]), max: n(m[2]) }; });
  // 依任務中的累計數字加重（線性推到上限；推測）
  const COUNTERS = [
    [/依照任務中的累積承受傷害量再加重傷害（上限值：(\d+)萬傷害(\d+)）/, "damageTaken", 1e4],
    [/依照任務中的累積回復量再加重傷害（上限值：(\d+)萬回復(\d+)）/, "healed", 1e4],
    [/依照任務中的累計承受傷害次數再加重傷害（上限值：(\d+)次(\d+)）/, "hitsTaken", 1],
    [/依照任務中發動傳奇型態的次數再加重傷害（上限值：(\d+)次(\d+)）/, "lCount", 1],
    [/依照任務中回答的問題類型的顏色數量加重傷害（上限值：(\d+)種顏色(\d+)）/, "colorsTotal", 1],
    [/依照任務中的解答所給予的傷害次數再加重傷害（上限值：給予傷害(\d+)次(\d+)）/, "asHits", 1],
    [/依照任務中的獲得狀態圖示的次數再加重傷害（上限值：(\d+)次(\d+)）/, "statusIcons", 1],
    // 第十二批：沒寫「任務中的」的寫法；AS 發動數＝解答給予傷害的次數（推測）
    [/依照隊友獲得狀態圖示的次數再加重傷害（上限值：(\d+)次(\d+)）/, "statusIcons", 1],
    [/依照答題攻擊給予敵方的傷害次數再加重傷害（上限值：給予傷害(\d+)次(\d+)）/, "asHits", 1],
    [/依照傳奇型態發動次數，?傷害又再提升（上限值：(\d+)次(\d+)）/, "lCount", 1],
    [/發動的AS數量越多，?傷害又再提升（上限值：(\d+)個(\d+)）/, "asHits", 1],
  ];
  for (const [re, counter, unit] of COUNTERS) take(c, new RegExp("，?並?" + re.source), (m) => {
    const d = last(fx, ["damage", "multiAttrDamage"]); if (!d) return false;
    (d.byCounter ||= []).push({ counter, cap: n(m[1]) * unit, max: n(m[2]) });
  });
  take(c, /（並不會因使用特殊技能而重置次數）/, () => {});
  // 若平均回答時間越快則再追加1次傷害（上限：K階段）：預設答得快（assumeFastAnswer）＝多 K 擊（推測）
  take(c, /，?若平均回答時間越快則再追加(\d+)次傷害（上限：(\d+)階段）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.hitsFast = n(m[1]) * n(m[2]); });
  take(c, /，?消耗全部連鎖並依照消耗數再加重傷害（上限值：(\d+)連鎖(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.consumeAllChain = { cap: n(m[1]), max: n(m[2]) }; });
  // 一閃斬擊：攻擊的敵方數越多，連鎖數增加越多
  take(c, /，?(?:且)?攻擊的敵方數越多，連鎖數增加越多（每多1張卡片增加連鎖數：([\d、]+)）/, (m) => { fx.push({ type: "chainByTargets", list: m[1].split("、").map(n) }); });
  take(c, /，?再依照攻擊的敵方數增加或減少連鎖數（([^）]+)）/, (m) => { fx.push({ type: "chainByTargets", list: [...m[1].matchAll(/(\d+)張：(-?\d+)/g)].map((x) => n(x[2])) }); });
  // 盤面同時兩種效果：賦予問題類型增加連鎖數與技能充填的效果（效果值：1、1），問題類型的顏色增加時又再提升（上限值：3、2）
  take(c, /賦予問題類型(增加連鎖數|技能充填|提升攻擊力|減輕傷害)與(增加連鎖數|技能充填|提升攻擊力|減輕傷害)的效果（效果值：(\d+)、(\d+)）(?:，問題類型的顏色(?:增加時|越多時則)又再提升（上限值：(\d+)、(\d+)）)?/, (m) => {
    const key = { 增加連鎖數: "chain", 技能充填: "charge", 提升攻擊力: "atk", 減輕傷害: "reduce" };
    const k1 = key[m[1]], k2 = key[m[2]];
    const c1 = { [k1]: n(m[3]), [k2]: n(m[4]) }, c3 = m[5] ? { [k1]: n(m[5]), [k2]: n(m[6]) } : c1;
    fx.push({ type: "panelSpecial", c1, c2: { [k1]: Math.round((c1[k1] + c3[k1]) / 2), [k2]: Math.round((c1[k2] + c3[k2]) / 2) }, c3 });
  });
  take(c, /(?<!又再)賦予(?:問題類型)?減輕(\d+)%傷害的效果/, (m) => { fx.push({ type: "panelSpecial", c1: { reduce: n(m[1]) }, c2: { reduce: n(m[1]) }, c3: { reduce: n(m[1]) } }); });
  // 徐徐回復＋減傷＋攻擊（發動中無法行動）
  take(c, /逐漸回復全體隊友的HP(\d+)回合並減輕傷害，又再提升攻擊力（效果值：(\d+)、(\d+)、(\d+)）（發動中無法行動）/, (m) => {
    const t = n(m[1]);
    fx.push({ type: "regen", pct: n(m[2]), turns: t }, { type: "teamReduce", value: n(m[3]), turns: t }, { type: "atkBuff", value: n(m[4]), turns: t }, { type: "selfSeal", turns: t });
  });
  take(c, /使敵方集中攻擊自己，並減輕(\d+)%傷害(\d+)回合/, (m) => { fx.push({ type: "teamReduce", value: n(m[1]), turns: n(m[2]), selfOnly: true }); c.note.push("挑釁：敵人集中攻擊自己（未模擬）"); });
  take(c, /使用隊友MAXHP的(\d+)%/, (m) => { fx.push({ type: "teamDamagePct", pct: n(m[1]) }); });
  take(c, /使鄰近精靈縮短發動特殊技能回合數(\d+)回合/, (m) => { fx.push({ type: "chargeNeighbors", value: n(m[1]) }); });
  take(c, /縮短全體隊友發動特殊技能回合數(\d+)回合/, (m) => { fx.push({ type: "chargeTeam", value: n(m[1]) }); });
  take(c, R("(?:使(?:(AT)屬性)?(?:全體)?隊友)?縮短發動特殊技能回合數(\\d+)回合"), (m) => { fx.push({ type: "chargeTeam", value: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /延長\d+秒EXCELLENT回答時間\d+回合(?:（上限值：\d+秒）)?/, () => {});
  take(c, /，?於(?:1|一)次任務中，?僅限(\d+|[一二三四五])次/, (m) => { c.questMax = n(m[1]) || "一二三四五".indexOf(m[1]) + 1; }); // 第十二批：真的計次（掛在第一個 fx 的 questLimit，引擎 useSS 檢查）

  // --- 機制類（2026-11-30）---
  take(c, /發動隊友前一次發動的特殊技能/, () => { fx.push({ type: "copySkill" }); });
  // AS 倍率強化：依同屬性精靈數提升（上限 N 倍；詛咒等狀態時上限另計）
  take(c, /(?:隊伍中)?((?:[＜「][^＞」]+[＞」](?:或)?)+)(?:精靈越多，則賦予(?:[＜「][^＞」]+[＞」](?:或)?)+全體隊友提升AS攻擊倍率效果(\d+)回合|精靈的AS攻擊倍率提升(\d+)回合[^（]*?)（上限值：([\d.]+)倍(?:，(處於詛咒狀態時|[^：）]+時)：([\d.]+)倍)?）/, (m) => {
    fx.push({ type: "asMult", who: parseWho(m[1]), max: n(m[4]), turns: n(m[2] || m[3]), ...(m[5] && /詛咒/.test(m[5]) ? { alt: { cond: { cursed: true }, max: n(m[6]) } } : {}) });
  });
  take(c, /隊伍中擁有複屬性的精靈越多，提升全體隊友的AS攻擊倍率(\d+)回合（上限值：([\d.]+)倍）/, (m) => { fx.push({ type: "asMult", who: { hasSub: true }, max: n(m[2]), turns: n(m[1]) }); });
  // 賦予雙重 AS
  take(c, /(?:隊伍中)?((?:[＜「][^＞」]+[＞」])|擁有複屬性的.屬性精靈)(?:精靈)?的?AS攻擊次數\+1效果持續(\d+)回合/, (m) => { fx.push({ type: "asExtra", who: parseWho(m[1]), times: 1, turns: n(m[2]) }); });
  take(c, /賦予隊伍中((?:[＜「][^＞」]+[＞」]))全體隊友提升AS攻擊次數和傷害的效果(\d+)?回合?（攻擊次數：(\d+)[、，）]\s*(?:（?傷害：(\d+))?/, (m) => {
    const turns = n(m[2] || (text.match(/(\d+)回合內/) || [0, 3])[1]);
    fx.push({ type: "asExtra", who: parseWho(m[1]), times: n(m[3]) - 1, eff: m[4] ? n(m[4]) : 0, turns });
  });
  // 物理反擊（技能反擊待機）
  take(c, /(全體隊友|全體)?(多段式)?技能(?:物理)?反擊待機(\d+)回合(?:，且(?:物理)?反擊時加重傷害（效果值：(\d+)）|\s*\[(\d+)%\])?(?:，而在對『貫穿防禦攻擊』進行物理反擊時加重傷害（效果值：(\d+)）)?/, (m) => { fx.push({ type: "counter", turns: n(m[3]), eff: m[4] ? n(m[4]) : m[5] ? n(m[5]) - 100 : 0, ...(m[1] ? { team: true } : {}), ...(m[6] ? { pierceEff: n(m[6]) } : {}) }); });
  take(c, /(全體)?(多段式)?物理反擊待機(\d+)回合，且僅在對『貫穿防禦攻擊』反擊時加重傷害（效果值：(\d+)）/, (m) => { fx.push({ type: "counter", turns: n(m[3]), eff: n(m[4]), pierceOnly: true, ...(m[1] ? { team: true } : {}) }); });
  take(c, /(全體)多段式物理反擊待機(\d+)回合，且物理反擊時加重傷害（效果值：(\d+)），而在對『貫穿防禦攻擊』進行物理反擊時加重傷害（效果值：(\d+)）/, (m) => { fx.push({ type: "counter", turns: n(m[2]), eff: n(m[3]), pierceEff: n(m[4]), team: true }); });
  // 虛無之瞳：N 回合後秒殺（Boss 等部分敵人無效）
  take(c, /(?:蓄力\d+回合，再)?(\d+)回合?後使敵方單體化為虛無/, (m) => { fx.push({ type: "timedKill", after: n(m[1]) }); });
  take(c, /(?:蓄力\d+回合，再)?(\d+)回合?後使敵方全體化為虛無（對部分敵方無效）/, (m) => { fx.push({ type: "timedKill", after: n(m[1]), all: true }); });
  take(c, /賦予敵方單體(\d+)回後化為虛無的效果/, (m) => { fx.push({ type: "timedKill", after: n(m[1]) }); });
  take(c, /；?若給予敵方致命傷害則再增加(\d+)連鎖數/, (m) => { fx.push({ type: "chainPerKill", value: n(m[1]) }); });
  // 純屬性強化
  take(c, /單(.)屬性的精靈越多，單.屬性精靈造成的傷害強化越多(\d+)回合（上限值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", who: { pure: m[1] }, value: n(m[3]), scale: "pure", turns: n(m[2]) }); });
  take(c, /單(.)屬性的精靈越多，單(?:.)屬性精靈的(?:攻擊力和HP的能力數值|能力數值)就提升越多（上限值：(\d+)、(\d+)）/, (m) => { fx.push({ type: "statUp", who: { pure: m[1] }, atk: n(m[2]), hp: n(m[3]), scale: "pure" }); });
  take(c, /，?並?永續提升攻擊力和HP的能力數值（上限值：(\d+)、(\d+)）/, (m) => { const p = (last(fx, "atkBuff") || {}).who; fx.push({ type: "statUp", who: p || null, atk: n(m[1]), hp: n(m[2]), scale: "pure" }); });
  take(c, /隊伍中[「＜]純屬性：(.)[」＞](?:的)?精靈越多，賦予[「＜]純屬性：.[」＞](?:的)?全體隊友(?:提升傷害(?:的效果)?（上限值：(\d+)[；、]持續回合數：(\d+)）和)?提升能力數值的效果（(?:攻擊力：(\d+)、HP：(\d+)|攻擊力：(\d+)，HP：(\d+)|攻擊力＆HP：(\d+))）(?:（上限值：(\d+)）)?/, (m) => {
    if (m[2]) fx.push({ type: "atkBuff", who: { pure: m[1] }, value: n(m[2]), scale: "pure", turns: n(m[3]) });
    const atk = n(m[4] || m[6] || m[8]), hp = n(m[5] || m[7] || m[8]);
    fx.push({ type: "statUp", who: { pure: m[1] }, atk, hp, scale: "pure", ...(m[9] ? { cap: n(m[9]) } : {}) });
  });
  // 統一強化
  take(c, /隊伍中([「＜][^」＞]+[」＞])精靈越多，(?:提升|賦予)[「＜][^」＞]+[」＞]全體隊友提升能力數值的效果（(?:攻擊(?:力)?：(\d+)、HP：(\d+)|攻擊力＆HP：(\d+))[，）]?(?:（)?(?:上限值：(\d+))?）?/, (m) => {
    fx.push({ type: "statUp", who: parseWho(m[1]), atk: n(m[2] || m[4]), hp: n(m[3] || m[4]), scale: "unify", ...(m[5] ? { cap: n(m[5]) } : {}) });
  });
  take(c, /提升隊伍中([「＜][^」＞]+[」＞])全體隊友(\d+)攻擊和HP，同屬性的精靈越多，提升的數值越大（效果值：(\d+)）（上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", who: parseWho(m[1]), per: n(m[3]), cap: n(m[4]), scale: "perCount" }); });
  // 融合強化（指定屬性）：依屬性數
  take(c, /隊伍中精靈持有的屬性越多，提升(.)屬性(?:全體)?隊友越多(攻擊力和HP|HP|攻擊力)的能力數值（上限值：(\d+)(?:、(\d+))?）/, (m) => {
    const both = m[2] === "攻擊力和HP";
    fx.push({ type: "statUp", filter: { attr: m[1] }, atk: m[2] === "HP" ? 0 : n(m[3]), hp: m[2] === "攻擊力" ? 0 : both ? n(m[4] || m[3]) : n(m[3]), scale: "attrs" });
  });
  // 提升自己能力值
  take(c, /賦予自己攻擊力能力數值提升的效果（效果值：(\d+)，上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", self: true, atk: n(m[1]), hp: 0, cap: n(m[2]) }); });
  take(c, /提升(?:自己|自身)(\d+)攻擊力和HP（上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", self: true, atk: n(m[1]), hp: n(m[1]), cap: n(m[2]) }); });
  take(c, /減少(自己|全體隊友)(\d+)HP，並提升(\d+)攻擊力（上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", self: m[1] === "自己", atk: n(m[3]), hp: -n(m[2]), cap: n(m[4]) }); });
  take(c, /，?並回復全部HP/, () => { fx.push({ type: "heal", pct: 100, self: true }); });
  // 解除反轉大魔術：主、複屬性各打一次
  take(c, /給予敵方全體主、複屬性傷害（效果值：(\d+)(?:、詛咒狀態時：(\d+))?）/, (m) => { fx.push({ type: "damage", target: "all", attrs: ["self", "sub"], pct: n(m[1]), ignoreReflect, ...(m[2] ? { alt: { cond: { cursed: true }, pct: n(m[2]) } } : {}) }); });
  take(c, /，?反轉屬性精靈越多，則傷害又再提升（效果值：\d+）（上限：\d+階段）/, () => { c.note.push("依反轉屬性精靈數加重（我方沒有反轉狀態時為 0）"); });
  take(c, /，?並解除(?:全體隊友的)?反轉屬性(?:狀態)?/, () => {});

  take(c, /HP100%時消耗全體隊友MAXHP的(\d+)%，再加重傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; fx.push({ type: "teamDamagePct", pct: n(m[1]) }); (d.extra ||= []).push({ cond: { hpAbove: 100 }, value: n(m[2]) }); }); // shortcut: 扣血本身沒有 HP100% 條件（引擎 teamDamagePct 不看 cond）
  take(c, /；?若(\d+)題問答的回答時間越快則再加重傷害（效果值：(\d+)）（上限(?:值)?：(\d+)階段）/, (m) => { const d = last(fx, "damage"); if (!d) return false; (d.extra ||= []).push({ cond: { fastAnswer: true }, value: n(m[2]) * n(m[3]) }); c.note.push("回答時間越快：假設都答得快，取上限階段"); });
  // 第四批：平均回答時間越快（推測：assumeFastAnswer（預設開）時取上限，關掉就不加）。上限：N階段＝效果值×N；上限值：N＝合計 N
  take(c, /，?若平均回答時間越快(?:則)?(?:傷害又再提升|再加重傷害|又再提升|提升更多|回復更多|再加重)（效果值：(\d+)）(?:（上限(值)?：(\d+)(階段)?）)?/, (m) => {
    const d = last(fx, ["damage", "atkBuff", "heal"]); if (!d) return false;
    (d.extra ||= []).push({ cond: { fastAnswer: true }, value: !m[3] ? n(m[1]) : m[4] ? n(m[1]) * n(m[3]) : n(m[3]) });
  });
  take(c, R("，?若平均回答時間越快則再給予(AT)屬性敵方特效傷害（效果值：(\\d+)）(?:（上限值：(\\d+)）)?"), (m) => { const d = last(fx, "damage"); if (!d) return false; d.special = { attrs: attrList(m[1]), eff: m[3] ? n(m[3]) : n(m[2]), fast: true }; });
  // 有條件的加成（最後才比對，才接得到前面的傷害／強化／回復）
  take(c, R(COND + "[^（，。；]*?(?:再|又再)?(?:加重(?:傷害)?|提升(?:傷害)?|回復更多)（效果值：(\\d+)）"), (m) => {
    const d = /回復更多/.test(m[0]) ? last(fx, ["heal", "regen"]) : last(fx, ["damage", "multiAttrDamage", "atkBuff", "heal"]); // 第十二批：「回復更多」只掛在回復／逐漸回復上
    if (!d) return false;
    (d.extra ||= []).push({ cond: condOf(m[0]), value: n(m[m.length - 3]) });
  });
  // 第十二批：沒有「時」的「15連鎖再提升」「15連鎖以上又再提升」（markConds 沒收走）＝連鎖達標再加（各段累加）
  take(c, /，?(\d+)連鎖(?:以上)?(?:時)?(?:又)?再(?:提升|加重傷害)（效果值：(\d+)）/, (m) => {
    const d = last(fx, ["damage", "multiAttrDamage", "atkBuff"]);
    if (!d) return false;
    (d.extra ||= []).push({ cond: { chainAtLeast: n(m[1]) }, value: n(m[2]) });
  });

  // --- 2026-12-11 第三批：多段機制（簡單模型，見 engine.js 的 推測 註解）---
  take(c, /於(?:1|一)次任務中，?僅限(\d+|[一二三四五])次/, (m) => { c.questMax = n(m[1]) || "一二三四五".indexOf(m[1]) + 1; });
  // 消耗問題類型：傷害依「屬性種類數」放大
  take(c, R("消耗問題類型（部份特殊問題類型除外），依照消耗的問題類型屬性種類數給予敵方(全體|單體)(AT)?(?:屬性)?傷害（效果值：(\\d+)）"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]).length ? attrList(m[2]) : ["self"], pct: 0, perColor: n(m[3]), ignoreReflect }); });
  take(c, /[；，]?消耗隊伍中(?:全體)?隊友的全部回答正確數（可累積至特殊技能的所需答對數上限），並依照消耗數再加重傷害（上限值：(\d+)回答正確數(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.consumeAnswers = { cap: n(m[1]), max: n(m[2]) }; });
  take(c, /消耗問題類型（部份特殊問題類型除外），依照消耗的問題類型屬性種類數/, () => { const d = last(fx, "damage"); if (!d || d.perColor) return false; d.perColor = d.pct; d.pct = 0; }); // 一般傷害規則先吃掉「給予…傷害（效果值）」，這裡回頭把效果值改成每種屬性一份
  take(c, /，?依照消耗(\d+)連鎖的次數，再提升攻擊次數及效果值（上限次數：(\d+)次[、，]效果上限值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.chainScale = { unit: n(m[1]), n: n(m[2]), max: n(m[3]) }; });
  take(c, /^\d+回合以內，?/, () => {}); // 「2回合以內，將2格問題類型化為…」：只是盤面效果的時限說明
  take(c, /（使用技能後，僅自己陷入封印狀態(\d+)回合）/, (m) => { fx.push({ type: "selfSeal", turns: n(m[1]) }); });
  take(c, /，?消耗(\d+)連鎖時(?:無視技能反彈)?(?=\s*$|\s*，)/, (m) => { const d = last(fx, "damage"); if (!d || !new RegExp("消耗" + m[1] + "連鎖時無視技能反彈").test(text)) return false; d.ignoreReflect = false; d.reflectChain = n(m[1]); }); // 平時會被反彈；連鎖夠才消耗並無視
  take(c, /，?剩餘HP在(\d+)%以下時上限值提升至(\d+)/, (m) => { const d = last(fx, "damage"); if (!d?.extraByPure) return false; d.extraByPure.alt = { cond: { hpBelow: n(m[1]) }, max: n(m[2]) }; });
  // 逐漸回復的其他寫法（發動中無法行動）
  take(c, /持續回復全體隊友的HP(\d+)回合，並賦予減輕全屬性傷害以及提升傷害的效果（效果值：(\d+)、(\d+)、(\d+)）（發動中僅自己無法行動）/, (m) => { const t = n(m[1]); fx.push({ type: "regen", pct: n(m[2]), turns: t }, { type: "teamReduce", value: n(m[3]), turns: t }, { type: "atkBuff", value: n(m[4]), turns: t }, { type: "selfSeal", turns: t }); });
  take(c, /逐漸回復全體隊友的HP(\d+)回合並減輕傷害（效果值：(\d+)、(\d+)）；又再提升(\d+)攻擊力和HP（上限值：(\d+)）（發動中無法行動）/, (m) => { const t = n(m[1]); fx.push({ type: "regen", pct: n(m[2]), turns: t }, { type: "teamReduce", value: n(m[3]), turns: t }, { type: "statUp", value: n(m[4]), cap: n(m[5]) }, { type: "selfSeal", turns: t }); });
  take(c, /逐漸回復全體隊友的HP(\d+)回合，並賦予起死回生、強化傷害的效果（效果值：(\d+)、(\d+)、(\d+)）；又再提升(\d+)攻擊力和HP（上限值：(\d+)）；同時使敵方的異常狀態攻擊失效/, (m) => { const t = n(m[1]); fx.push({ type: "regen", pct: n(m[2]), turns: t }, { type: "guts", pct: n(m[3]), turns: t }, { type: "atkBuff", value: n(m[4]), turns: t }, { type: "statUp", value: n(m[5]), cap: n(m[6]) }); }); // 推測：三個效果值依序＝回復／起死回生／強化傷害
  // 盤面：回復（每答對一題全隊回復 N% MAXHP，推測）、剩餘 HP 低時改用更強的減傷
  take(c, /並?賦予(?:減輕(\d+)%傷害和)?回復(?:HP)?的效果（效果值：(\d+)）/, (m) => { if (!/問題類型/.test(text)) return false; const t = { heal: n(m[2]), ...(m[1] ? { reduce: n(m[1]) } : {}) }; fx.push({ type: "panelSpecial", c1: t, c2: t, c3: t }); });
  take(c, /；?剩餘HP在(\d+)%以下時又再賦予減輕(\d+)%傷害的效果/, (m) => { const p = last(fx, "panelSpecial"); const t = { reduce: n(m[2]), ...(p?.c1?.heal ? { heal: p.c1.heal } : {}) }; fx.push({ type: "panelSpecial", c1: t, c2: t, c3: t, cond: { hpBelow: n(m[1]) } }); });
  take(c, /賦予減輕全屬性傷害和回復的效果（效果值：(\d+)、(\d+)）/, (m) => { if (!/問題類型/.test(text)) return false; const t = { reduce: n(m[1]), heal: n(m[2]) }; fx.push({ type: "panelSpecial", c1: t, c2: t, c3: t }); });
  take(c, /賦予減輕全屬性傷害、技能充填及消耗HP的效果（效果值：(\d+)、(\d+)、(\d+)）/, (m) => { if (!/問題類型/.test(text)) return false; const t = { reduce: n(m[1]), charge: n(m[2]), drain: n(m[3]) }; fx.push({ type: "panelSpecial", c1: t, c2: t, c3: t }); });
  take(c, /回復隊友全部HP/, () => { fx.push({ type: "heal", pct: 100 }); }); // 推測：對象＝全體隊友
  take(c, /賦予(?:全體|一名)?隊友特殊技能使用次數\+1的效果(\d+)回合（特殊技能使用次數增加的效果不會重複）/, (m) => { fx.push({ type: "ssCountPlus", turns: n(m[1]) }); });
  take(c, /，?並?依照給予敵方致命傷害的次數賦予自己技能充填的效果（效果值：(\d+)）（上限：(\d+)階段）/, (m) => { fx.push({ type: "chargePerKill", value: n(m[1]), max: n(m[2]), selfOnly: true }); });
  // 任務累計數字（傷害）：追加傷害量／承受傷害量／回復量
  const CNT = { 追加傷害量: "extraDmg", 承受傷害量: "damageTaken", 回復量: "healed" };
  take(c, /，?並?(?:當回合數累積的技能為此時，)?依照(?:任務中的)?(?:解答所給予的)?累積(?:的)?(追加傷害量|承受傷害量|回復量)，?再加重傷害（上限值：(\d+)萬(?:追加傷害|傷害|回復)，?(?:即為)?(\d+)）/, (m) => {
    const d = last(fx, ["damage", "multiAttrDamage"]); if (!d) return false;
    (d.byCounter ||= []).push({ counter: CNT[m[1]], cap: n(m[2]) * 1e4, max: n(m[3]) });
  });
  // 任務累計數字（強化攻擊）：效果值隨累計數線性推到上限，使用時才算
  take(c, /，?(?:任務中的)?累積(承受傷害量|回復量)越多則又再提升(?:效果值)?（上限值：(\d+)萬(?:傷害|回復)(\d+)）/, (m) => { const b = last(fx, "atkBuff"); if (!b) return false; (b.byCounter ||= []).push({ counter: CNT[m[1]], cap: n(m[2]) * 1e4, max: n(m[3]) }); });
  take(c, /賦予提升全體隊友傷害的效果(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", value: n(m[2]), turns: n(m[1]) }); });
  take(c, /賦予自己提升傷害的效果(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", self: true, value: n(m[2]), turns: n(m[1]) }); });
  take(c, /，?隊友給予敵方最後一擊時又再提升(?:效果值)?（效果值：(\d+)[；、，]上限值：(\d+)）/, (m) => { const b = last(fx, "atkBuff"); if (!b) return false; (b.perEvent ||= []).push({ counter: "lastHits", per: n(m[1]), cap: n(m[2]) }); });
  take(c, /，?於任務中解答給予傷害時又再提升（效果值：(\d+)；上限值：(\d+)）/, (m) => { const b = last(fx, "atkBuff"); if (!b) return false; (b.perEvent ||= []).push({ counter: "asHits", per: n(m[1]), cap: n(m[2]) }); });
  // 爆擊
  // 「有極低機率發動爆擊」維持 NOOP（既有測試釘住 fx；引擎的 rules.critRate 只對 {type:"crit", always:false} 生效）
  take(c, /[，、]?(?:並)?(必定)發動爆擊/, (m) => { fx.push({ type: "crit", always: true, turns: n((text.match(/(\d+)回合/g) || ["1回合"]).pop().replace("回合", "")) }); });
  take(c, /，?攻擊方向毫無章法，但必定會發動爆擊(\d+)回合/, (m) => { fx.push({ type: "crit", always: true, turns: n(m[1]) }); });
  // 「N連鎖時又再…回合」：條件式追加（ssEffect 會依 f.cond 判斷；消耗連鎖者引擎會真的扣）
  const lastOf = (types) => last(fx, types);
  const condC = (a, b) => (a ? { chainAtLeast: n(a) } : { consumeChain: n(b) });
  take(c, /，?(?:(\d+)連鎖|消耗(\d+)連鎖|剩餘HP在(\d+)%以下)時又再延遲(\d+)回合/, (m) => { fx.push({ type: "delay", turns: n(m[4]), cond: m[3] ? { hpBelow: n(m[3]) } : condC(m[1], m[2]) }); });
  // 第四批（SS）
  take(c, /；?消耗(\d+)連鎖時又再延長(\d+)回合(?:，並以(\d+)%HP狀態復活)?/, (m) => { const g = last(fx, "guts"); if (!g) return false; fx.push({ type: "guts", pct: m[3] ? n(m[3]) : g.pct, turns: g.turns + n(m[2]), cond: { consumeChain: n(m[1]) } }); });
  take(c, /）?，?消耗(\d+)連鎖時又再弱化（效果值：(\d+)）/, (m) => { const ws = fx.filter((f) => f.type === "attrWeaken"); if (!ws.length) return false; for (const w of ws) fx.push({ ...w, value: w.value + n(m[2]), cond: { consumeChain: n(m[1]) } }); });
  take(c, /，?(?:消耗(\d+)連鎖|(\d+)連鎖|剩餘HP在(\d+)%以(下|上))時再減少(\d+)%HP\s*(?:\[目前血量\])?/, (m) => { const d = last(fx, "ratioDamage"); if (!d) return false; fx.push({ ...d, pct: n(m[5]), cond: m[1] ? { consumeChain: n(m[1]) } : m[2] ? { chainAtLeast: n(m[2]) } : m[4] === "下" ? { hpBelow: n(m[3]) } : { hpAbove: n(m[3]) } }); }); // 第十一批：「N連鎖時再減少」（不消耗連鎖）
  take(c, /賦予全體隊友持續回復的效果(\d+)回合（效果值：(\d+)）(（發動中僅自己無法行動）)?/, (m) => { fx.push({ type: "regen", pct: n(m[2]), turns: n(m[1]) }); if (m[3]) fx.push({ type: "selfSeal", turns: n(m[1]), self: true }); });
  take(c, /賦予全體隊友(減輕全屬性傷害|提升攻擊力)的效果(\d+)回合（效果值：(\d+)）（發動中僅自己無法行動）/, (m) => { fx.push(m[1] === "提升攻擊力" ? { type: "atkBuff", value: n(m[3]), turns: n(m[2]) } : { type: "teamReduce", value: n(m[3]), turns: n(m[2]) }, { type: "selfSeal", turns: n(m[2]) }); });
  take(c, /，?(?:再)?依照傳奇型態的精靈數提升(\d+)攻擊力和HP(?:（上限：(\d+)階段）)?/, (m) => { fx.push({ type: "statUp", per: n(m[1]), cap: n(m[1]) * n(m[2] || 5), scale: "perL" }); });
  // 隨機賦予盤面效果其中之一：取期望值（每種 1/N；推測）
  take(c, /(?:並)?隨機賦予(?:問題類型)?(減輕傷害、技能充填、連鎖及提升攻擊力|回復HP及連鎖提升)其中之一的效果（效果值：([\d、]+)）/, (m) => {
    const keys = m[1].startsWith("減輕") ? ["reduce", "charge", "chain", "atk"] : ["heal", "chain"], vs = m[2].split("、").map(n);
    const t = Object.fromEntries(keys.map((k, i) => [k, vs[i] / keys.length]));
    fx.push({ type: "panelSpecial", c1: t, c2: t, c3: t });
  });
  // 盤面：多個效果一起賦予（效果值依序）
  take(c, /(?<!連鎖以上時再)(?:並)?賦予(?:問題類型)?((?:增加連鎖數|提升攻擊力|技能充填|減輕全屬性傷害|回復HP)(?:(?:和|與|及|、)(?:增加連鎖數|提升攻擊力|技能充填|減輕全屬性傷害|回復HP))*)的效果(?:\d+回合)?，?（效果值：([\d、]+)）(?:；(\d+)連鎖以上時又再提升至（效果值：([\d、]+)）)?/, (m) => {
    if (!/問題類型/.test(text)) return false;
    const KEY = { 增加連鎖數: "chain", 提升攻擊力: "atk", 技能充填: "charge", 減輕全屬性傷害: "reduce", 回復HP: "heal" };
    const keys = m[1].split(/和|與|及|、/).map((x) => KEY[x]), mk = (vs) => Object.fromEntries(keys.map((k, i) => [k, n(vs.split("、")[i])]));
    const t = mk(m[2]);
    fx.push({ type: "panelSpecial", c1: t, c2: t, c3: t });
    if (m[3]) { const u2 = mk(m[4]); fx.push({ type: "panelSpecial", c1: u2, c2: u2, c3: u2, cond: { chainAtLeast: n(m[3]) } }); }
  });
  take(c, /，?(\d+)連鎖(?:以上)?時(?:將)?所有問題類型化為[^，]*?屬性，並賦予增加連鎖數和提升攻擊力的效果(?:\d+回合)?（效果值：(\d+)、(\d+)）/, (m) => { const t = { chain: n(m[2]), atk: n(m[3]) }; fx.push({ type: "panelSpecial", c1: t, c2: t, c3: t, cond: { chainAtLeast: n(m[1]) } }); });
  take(c, /，?(\d+)連鎖以上時再賦予提升攻擊力的效果（效果值：(\d+)）/, (m) => { const p = last(fx, "panelSpecial"); if (!p) return false; const g = (t) => ({ ...t, atk: n(m[2]) }); fx.push({ type: "panelSpecial", c1: g(p.c1), c2: g(p.c2), c3: g(p.c3), cond: { chainAtLeast: n(m[1]) } }); });
  take(c, /（發動中僅自己無法行動）/, () => { const t = [...fx].reverse().find((f) => f.turns); if (!t) return false; fx.push({ type: "selfSeal", turns: t.turns }); });
  take(c, /，?消耗(\d+)連鎖時又再減輕(\d+)回合/, (m) => { if (!lastOf("teamReduce")) return false; fx.push({ type: "teamReduce", extend: n(m[2]), cond: { consumeChain: n(m[1]) } }); });
  take(c, /，?(?:消耗(\d+)連鎖|剩餘HP在(\d+)%以下)時又再縮短(\d+)回合/, (m) => {
    const g = lastOf(["chargeTeam", "chargeSelf", "chargeNeighbors", "chargeOne"]); if (!g) return false;
    fx.push({ ...g, value: n(m[3]), cond: m[1] ? { consumeChain: n(m[1]) } : { hpBelow: n(m[2]) } });
  });
  take(c, /，?(?:(\d+)連鎖|消耗(\d+)連鎖)時又再提升(\d+)回合（效果值：(\d+)）/, (m) => { const b = lastOf("atkBuff"); if (!b) return false; fx.push({ ...b, extra: undefined, value: n(m[4]), turns: n(m[3]), cond: condC(m[1], m[2]) }); });
  take(c, /，?消耗(\d+)連鎖時再減少(\d+)%HP\s*(?:\[目前血量\])?/, (m) => { const d = last(fx, "ratioDamage"); if (!d) return false; fx.push({ ...d, pct: n(m[2]), cond: { consumeChain: n(m[1]) } }); });
  // 複屬性為 X 屬性時回復更多
  take(c, R("，?複屬性為(AT)屬性(以外)?時回復更多（效果值：(\\d+)）"), (m) => { const h = last(fx, "heal"); if (!h) return false; h.subBonus = { attrs: attrList(m[1]), except: !!m[2], value: n(m[3]) }; });
  // 物理反擊待機（自己）
  take(c, /自己行動物理反擊待機(\d+)回合，且物理反擊時加重傷害（效果值：(\d+)）(?:（發動中(?:僅自己)?無法行動）)?/, (m) => { fx.push({ type: "counter", turns: n(m[1]), eff: n(m[2]) }); if (/發動中(?:僅自己)?無法行動/.test(m[0])) fx.push({ type: "selfSeal", turns: n(m[1]) }); });

  // --- 2026-12-11 第五批 ---
  // 解除敵方（全體／單體）的X，並給予A屬性傷害：傷害對象同解除的對象
  take(c, R("並給予(AT)屬性傷害（效果值：(\\d+)）"), (m) => {
    const g = text.match(/解除敵方(全體|單體)的/); if (!g) return false;
    fx.push({ type: "damage", target: T(g[1]), attrs: attrList(m[1]), pct: n(m[2]), ignoreReflect });
  });
  // 剩餘HP在N%以下時又再解除技能反彈／反擊，並加重傷害（效果值：N）＝HP 低時總傷害＝基本＋加重（推測：加重是加算）
  take(c, /[；，]?剩餘HP在(\d+)%以下時又再解除技能(?:反彈|反擊)，?並加重傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.alt = { cond: { hpBelow: n(m[1]) }, pct: d.pct + n(m[2]) }; });
  // 種族為X時又再提升（效果值：N）：接在前一個提升攻擊力上，只加給該種族的隊友
  const RC5 = "(?:龍族|神族|魔族|天使|妖精|亞人|物質|魔法生物|戰士|術士|鬼族|機械|鬥士)";
  take(c, new RegExp(`[，；]?種族為(${RC5}(?:[、或與]${RC5})*)(以外)?時又再提升（效果值：(\\d+)）`), (m) => { const b = last(fx, "atkBuff"); if (!b) return false; b.raceBonus = { races: m[1].split(/[、或與]/), eff: n(m[3]), ...(m[2] ? { except: true } : {}) }; });
  // 依照回答的問題類型的顏色總數量（再）加重傷害（上限值：N種顏色／N色M）：線性累積到上限（推測；同 AS）
  take(c, /，?(?:並|再)?(?:依照回答的問題類型的顏色總數量)?(?:並|再)?加重傷害（上限值：(\d+)(?:種顏色|色)(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; (d.byCounter ||= []).push({ counter: "colorsTotal", cap: n(m[1]), max: n(m[2]) }); });
  // 逐漸回復分段：N連鎖時又逐漸回復全體隊友的HP（第二段；引擎的 regen 可同時有多個）
  // 舊式方括號：回復HP [N%]、並給予A屬性傷害 [N%]（延遲攻擊型）
  take(c, /，?並?回復HP\s*\[(\d+)%\??\]/, (m) => { fx.push({ type: "heal", pct: n(m[1]) }); });
  take(c, R("並給予(AT)屬性傷害\\s*\\[(\\d+)%\\??\\]"), (m) => { if (!/攻擊延遲/.test(text)) return false; fx.push({ type: "damage", target: /敵方全體/.test(text) ? "all" : "single", attrs: attrList(m[1]), pct: n(m[2]), ignoreReflect }); });
  // 隊伍中持有的屬性越多則又再提升（效果值：N）（上限值：5階段）＝每多一種屬性 +N（推測：同 AS 的 perCount attrs）
  take(c, /，?隊伍中(?:精靈)?持有的屬性越多(?:，則|則|，)?又再提升（效果值：(\d+)）(?:（上限值?：\d+階段）)?/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.perAttr = n(m[1]); });
  // 剩餘HP在N%以下時／自身處於中毒狀態時（又）再加重傷害（效果值：N）＝條件成立時總傷害＝基本＋加重（推測：加算）
  take(c, /[；，]?(?:剩餘HP在(\d+)%以下時|(自身處於中毒狀態時))(?:又)?再加重傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d || d.alt) return false; d.alt = { cond: m[2] ? { poisoned: true } : { hpBelow: n(m[1]) }, pct: d.pct + n(m[3]) }; });
  take(c, /[；，]?自身處於中毒狀態時又再解除技能(?:反彈|反擊)/, () => { c.note.push("中毒時追加解除技能反彈（未區分）"); });
  take(c, /，?賦予(?:提升)?AS倍率強化的效果（效果值：([\d.]+)倍(?:，持續回合數：(\d+))?）/, (m) => { fx.push({ type: "asMult", who: null, max: Number(m[1]), flat: true, turns: m[2] ? n(m[2]) : 1 }); }); // 推測：固定倍率、全隊、未寫回合數時 1 回合
  take(c, /(?:^|[，；])增加連鎖數(\d+)次/, (m) => { fx.push({ type: "chainAdd", value: n(m[1]) }); });

  // --- 2026-12-11 第六批：共用子句。模型假設一律標「推測」（沒有實測，只有維基原文） ---
  // 逐漸／持續回復＋同時賦予的減傷／攻擊／起死回生（效果值依序：回復、其餘依句中順序）
  take(c, /(?:逐漸|持續)回復全體隊友的HP(\d+)回合，?(?:並|再)?(?:賦予)?([^（，；]*?)(?:，同時([^（，；]*?))?(?:的效果)?（效果值：([\d、]+)）(（發動中僅自己無法行動）)?/, (m) => {
    const KEY = { 減輕全屬性傷害: "reduce", 減輕傷害: "reduce", 提升攻擊力: "atk", 提升隊友的攻擊力: "atk", 強化傷害: "atk", 提升傷害: "atk", 起死回生: "guts" };
    const keys = [...((m[2] || "") + "、" + (m[3] || "")).matchAll(/減輕全屬性傷害|減輕傷害|提升隊友的攻擊力|提升攻擊力|強化傷害|提升傷害|起死回生/g)].map((x) => KEY[x[0]]);
    const left = ((m[2] || "") + (m[3] || "")).replace(/減輕全屬性傷害|減輕傷害|提升隊友的攻擊力|提升攻擊力|強化傷害|提升傷害|起死回生|[、，及以並再又同時的效果]/g, "");
    const vs = m[4].split("、").map(n);
    if (left || !keys.length || vs.length !== keys.length + 1) return false;
    const t = n(m[1]);
    fx.push({ type: "regen", pct: vs[0], turns: t });
    if (m[5]) fx.push({ type: "selfSeal", turns: t });
    keys.forEach((k, i) => fx.push(k === "reduce" ? { type: "teamReduce", value: vs[i + 1], turns: t } : k === "atk" ? { type: "atkBuff", value: vs[i + 1], turns: t } : { type: "guts", pct: vs[i + 1], turns: t }));
  });
  take(c, /(?:逐漸|持續)回復全體隊友的HP(\d+)回合，並減輕傷害(?:（發動中無法行動）)?\s*\[(\d+)%,(\d+)%\]/, (m) => { fx.push({ type: "regen", pct: n(m[2]), turns: n(m[1]) }, { type: "teamReduce", value: n(m[3]), turns: n(m[1]) }); }); // 舊式方括號 [回復%, 減傷%]
  take(c, /\(發動中僅自己無法行動\)/, () => { const t = [...fx].reverse().find((f) => f.turns); if (!t) return false; fx.push({ type: "selfSeal", turns: t.turns }); });
  // 又再提升N攻擊力和HP（上限值：M）＝累加型能力提升（上限 M；推測：同「提升全體隊友N攻擊力和HP（上限值）」）
  take(c, /[，；]?(?:又再|再)提升(\d+)攻擊力(?:和|＆)(\d+)?HP（上限值：(\d+)）/, (m) => { fx.push(m[2] && m[2] !== m[1] ? { type: "statUp", atk: n(m[1]), hp: n(m[2]), cap: n(m[3]) } : { type: "statUp", value: n(m[1]), cap: n(m[3]) }); });
  // 賦予（X屬性）全體隊友提升能力數值的效果（攻擊力＆HP：N，上限值：M）＝累加型（上限 M）；推測：同 statUp value／cap
  take(c, R("賦予(?:(AT)屬性)?全體隊友提升能力數值的效果（攻擊力＆HP：(\\d+)(?:，|、)?(?:上限值：(\\d+))?）(?:（上限值：(\\d+)）)?"), (m) => { const cap = m[3] || m[4]; if (!cap) return false; fx.push({ type: "statUp", value: n(m[2]), cap: n(cap), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  // 隊伍中「X」／單屬性／持有的屬性 越多，則（又）再 加重傷害／提升／回復更多（效果值：N[、M]）＝每多一隻（種）+N，最多 5（推測：同 AS 的 perCount；多個傷害依序配值）
  take(c, /[，；]?(?:且|當)?隊伍中(?:的)?(單屬性|純屬性|(?:[＜「][^＞」]+[＞」][與或、]?)+|精靈持有的屬性|持有的屬性)(?:的)?(?:精靈)?(?:數)?越多(?:，則|則|，|時)?(?:再|又再|越)?(加重傷害|提升|回復更多|提升初期效果值|提升越多)（效果值：(?:精靈數×)?(\d+(?:、\d+)*)）(?:（上限：\d+階段）)?/, (m) => {
    const tgt = m[2] === "回復更多" ? fx.filter((f) => f.type === "heal") : fx.filter((f) => f.type === "damage" && !f.special);
    const tg = tgt.length ? tgt : [last(fx, ["atkBuff", "damage", "heal"])].filter(Boolean);
    if (!tg.length) return false;
    const who = /^(單屬性|純屬性)$/.test(m[1]) ? { who: { anyPure: true } } : /持有的屬性/.test(m[1]) ? { attrs: true } : { who: parseWho(m[1]) };
    if (who.who === null) return false;
    const vs = m[3].split("、").map(n);
    tg.forEach((d, i) => (d.perCount ||= []).push({ ...who, eff: vs[Math.min(i, vs.length - 1)] }));
  });
  // 與自己鄰近的同屬性隊友越多則再加重傷害（1名：A、2名：B）＝A、B 是總加成（推測：鄰近＝左右各一位、同屬性＝主屬性相同）
  take(c, /[，；]?(?:與)?自己鄰近的同屬性(?:隊友|精靈)越多(?:則|時)?(?:再|又再)?加重傷害（1名：(\d+)、2名：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.byNeighbor = [n(m[1]), n(m[2])]; });
  // 計量表（最後一擊）：每達一次 +A（或一次給予 X 萬以上傷害 +B：沒有逐下傷害紀錄，只算最後一擊；推測）；計量表 100 時加重 M
  take(c, /[，；]?並?依照(?:任務中的解答隊友|隊友在答題攻擊中)給予敵方最後一擊的次數（每達一次計量表：(\d+)）(?:，?(?:或|以及)一次給予(\d+)萬以上傷害的次數（每達一次計量表：(\d+)）)?，?再加重傷害（上限值：計量表(\d+)時(\d+)）/, (m) => {
    const d = last(fx, "damage"); if (!d) return false; (d.byCounter ||= []).push({ counter: "lastHits", cap: n(m[4]) / n(m[1]), max: n(m[5]) });
    if (m[2]) d.gaugeSum = { parts: [{ counter: "lastHits", per: n(m[1]) }, { counter: "big" + n(m[2]) * 10000, per: n(m[3]) }], cap: n(m[4]), max: n(m[5]) }; // 第九批：有「一次給予N萬以上傷害」時改用兩項加總的計量表（engine 以 gaugeSum 為準；byCounter 保留為舊相容）
  });
  take(c, /[，；]?(\d+)連鎖(?:以上|時)+傷害上限值提升至(\d+)/, (m) => { const dd = last(fx, "damage"), b = dd?.gaugeSum || dd?.byCounter?.at(-1); if (!b) return false; b.alt = { cond: { chainAtLeast: n(m[1]) }, max: n(m[2]) }; });
  // 計量表（屬性傷害次數）：本屬性 +A、其他屬性 −B（推測：以本場累計的命中次數估，不照時序夾 0）
  take(c, /[，；]?並?依照給予敵方的屬性傷害次數增減計量表（每(?:給予)?一次(.)屬性：(\d+)[、；，](?:.)屬性以外：-(\d+)(?:；若HP>\d+，.屬性以外傷害不再扣除計量表)?），再依照計量表的計數加重傷害（上限值：計量表(\d+)時(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.gauge = { attr: m[1], per: n(m[2]), other: n(m[3]), cap: n(m[4]), max: n(m[5]) }; });
  take(c, /[，；]?發動的AS數量越多，?(?:傷害)?(?:又再|再)(?:提升|加重傷害)（上限值：(\d+)個(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; (d.byCounter ||= []).push({ counter: "asHits", cap: n(m[1]), max: n(m[2]) }); }); // 推測：AS 發動數≈AS 命中數
  take(c, /[，；]?依照傳奇型態發動次數，傷害又再提升（上限值：(\d+)次(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; (d.byCounter ||= []).push({ counter: "lCount", cap: n(m[1]), max: n(m[2]) }); });
  // 領域＝限時全隊傷害提升（推測：只算進 AS 傷害；領域本身與「攻擊特殊技能」的限定不分）
  take(c, /賦予領域，?提升全體隊友(?:答題攻擊所給予的|使用攻擊特殊技能時給予的|以(?:任務中的解答|答題)攻擊時給予的)[^（，]*?屬性傷害(?:效果值)?的效果(\d+)回合（效果值：(\d+)）(?:，並依照(累計承受傷害次數|任務中的累[計積]承受傷害量|累積回復量|答題攻擊所給予的傷害次數|任務中的解答所給予的傷害次數|任務中的給予敵人傷害的次數)再提升效果值（上限值：(?:給予傷害)?(\d+)(萬|次)?(?:傷害|回復)?(\d+)）)?/, (m) => {
    const b = { type: "atkBuff", value: n(m[2]), turns: n(m[1]) };
    if (m[3]) { const ct = /承受傷害次數/.test(m[3]) ? "hitsTaken" : /承受傷害量/.test(m[3]) ? "damageTaken" : /回復量/.test(m[3]) ? "healed" : "asHits"; b.byCounter = [{ counter: ct, cap: n(m[4]) * (m[5] === "萬" ? 1e4 : 1), max: n(m[6]) }]; }
    fx.push(b);
  });
  // 減少所需答對數（SS 的發動回合數）：每 N 次事件 −V，最少 F。只有「承受傷害」與「答題攻擊給予傷害」有計數；狀態圖示／題目類別未模擬＝不減（推測）
  take(c, /[，；]?(?:(?:隊友承受傷害|於答題攻擊給予敵(?:人|方)傷害)(\d+)次|隊友每獲得狀態圖示(\d+)次|回答[^，]*?的問題)時，?減少所需答對數（減少值：(\d+)[，、]下限值：(\d+)）/, (m) => {
    const ev = /承受傷害/.test(m[0]) ? "hitsTaken" : /答題攻擊/.test(m[0]) ? "asHits" : /狀態圖示/.test(m[0]) ? "status" : "category";
    fx.push({ type: "cdReduce", event: ev, every: n(m[1] || m[2] || 1), value: n(m[3]), floor: n(m[4]) });
  });
  take(c, /（不會成為敵方技能「盜取」、特殊技能「技能複製」的對象）/, () => { c.note.push("不會被盜取／技能複製（模擬不含這兩種敵技）"); });
  // 消耗鄰近精靈／一名隊友 MAXHP 並提升其攻擊力（推測：一名隊友＝站在自己右邊（沒有則左邊）的隊友）
  take(c, /每回合消耗(鄰近精靈|一名隊友)MAXHP的(\d+)%，提升(?:鄰近精靈|一名隊友)的攻擊力(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "drainBuff", scope: m[1] === "鄰近精靈" ? "neighbors" : "one", pct: n(m[2]), value: n(m[4]), turns: n(m[3]) }); });
  // 轉為無屬性（攻擊與被打的屬性相剋都用無屬性）
  take(c, /將(全體|[火水雷光闇]屬性)隊友轉為無屬性(\d+)回合/, (m) => { fx.push({ type: "attrNone", turns: n(m[2]), ...(m[1] === "全體" ? {} : { filter: { attrs: [m[1][0]] } }) }); });
  take(c, /，?並減輕(\d+)%傷害/, (m) => { const a = last(fx, "attrNone"); if (!a) return false; fx.push({ type: "teamReduce", value: n(m[1]), turns: a.turns }); });
  take(c, /，?再(?:給予|賦予)提升攻擊力的效果（效果值：(\d+)）/, (m) => { const a = last(fx, ["attrNone", "reverseAttr"]); if (!a) return false; fx.push({ type: "atkBuff", value: n(m[1]), turns: a.turns }); });
  // 反轉主、複屬性N回合＋基礎能力數值（首次 F 倍、第 T 次起 C 倍；推測：中間線性）
  take(c, /反轉(?:隊伍中)?((?:[＜「][^＞」]+[＞」][與或]?)+)(?:的)?精靈的屬性(\d+)回合，並提升基礎能力數值（首次發動(\d+(?:\.\d+)?)倍，(\d+)次上限值(\d+(?:\.\d+)?)倍）(?:，再賦予持續回復的效果（效果值：(\d+)）)?/, (m) => {
    const who = parseWho(m[1]); if (!who) return false;
    fx.push({ type: "reverseAttr", who, turns: n(m[2]), first: Number(m[3]), times: n(m[4]), cap: Number(m[5]) });
    if (m[6]) fx.push({ type: "regen", pct: n(m[6]), turns: n(m[2]) });
  });
  take(c, /解除全體隊友的反轉屬性(?:，並依照解除反轉屬性的精靈數賦予全體隊友技能充填效果（(?:\d名以下)?效果值：(\d+)）（4名效果值：(\d+)）（5名效果值：(\d+)）)?/, (m) => { fx.push({ type: "unreverse", ...(m[1] ? { charge: [n(m[1]), n(m[2]), n(m[3])] } : {}) }); });
  take(c, /，?(?:並|再)?賦予減輕全屬性傷害(以及提[升昇]攻擊力)?的效果（效果值：(\d+)(?:、(\d+))?）/, (m) => { const a = last(fx, ["attrNone", "reverseAttr"]); if (!a || (m[1] ? !m[3] : m[3])) return false; fx.push({ type: "teamReduce", value: n(m[2]), turns: a.turns }); if (m[1]) fx.push({ type: "atkBuff", value: n(m[3]), turns: a.turns }); });
  // AS 效果值強化（限時）：連擊／回復／強化攻擊系
  take(c, /在(\d+)回合之內，提升([^，]*?)屬性全體隊友的AS((?:「[^」]+」[、]?)+)效果值（(?:連擊數：(\d+)、傷害：(\d+)|效果值：(\d+))）(?:，並提升AS「回復」效果值（效果值：(\d+)）)?/, (m) => {
    const names = [...m[3].matchAll(/「([^」]+)」/g)].map((x) => x[1]);
    fx.push({ type: "asBoostBuff", turns: n(m[1]), attrs: attrList(m[2]), names, hits: m[4] ? n(m[4]) : 0, value: n(m[5] || m[6]), ...(m[7] ? { heal: n(m[7]) } : {}) });
  });
  // 賦予「最後一擊 +a、一次給予 N 萬以上傷害 +b」增加連鎖數（限時；對象：自己／自己與鄰近／單一隊友／全體）。N 回合內達成 X 連鎖則延長回合（推測：整個效果期間累計）
  take(c, /在(\d+)回合之內，(?:僅)?賦予((?:[^「]|「[^」]*?屬性：[^」]*」)*?)(?:依照)?「(?:依照)?(?:在任務中解答|在答題攻擊|答題攻擊|解答)給予敵方最後一擊的次數（每達一次\+(\d+)），或一次給予(\d+)萬以上傷害的次數(?:（本技能發動時處於詛咒或異常狀態則為\d+萬以上傷害）)?（每達一次\+(\d+)）」?增加連鎖數」?的效果(?:，(?:此|本)技能效果在(\d+)回合內達成增加連鎖數(\d+)以上時，持續回合數增加(\d+))?/, (m) => {
    const w = m[2], nb = /鄰近|相鄰/.test(w);
    const scope = nb && /自己/.test(w) ? "selfNeighbors" : nb ? "neighbors" : /單一隊友/.test(w) ? "one" : w === "自己" ? "self" : "team";
    const who = /「/.test(w) ? parseWho(w) : /屬性全體隊友|擁有複屬性/.test(w) ? parseWho(w.replace(/^隊伍中/, "")) || { hasSub: true, ...(w.match(/([火水雷光闇])屬性/) ? { main: w.match(/([火水雷光闇])屬性/)[1], sub: "any" } : {}) } : null;
    if (/「/.test(w) && !who) return false;
    fx.push({ type: "chainOnHit", turns: n(m[1]), scope, who, perLast: n(m[3]), big: n(m[4]) * 1e4, perBig: n(m[5]), ...(m[6] ? { ext: { within: n(m[6]), chain: n(m[7]), turns: n(m[8]) } } : {}) });
  });
  // 「本技能發動時，（再）依照隊伍中 X 精靈數／若 HP… 會再提升增加連鎖數的數值（效果值：a、b）」＝加到最後一擊值 a、大傷害值 b（推測：施放當下判定、每隻 +a／+b 最多 5 隻）
  take(c, /[，；]?本技能發動時，(?:再)?(?:依照隊伍中(?:擁有複屬性的水屬性|傳奇型態的|「[^」]+」的)精靈數|(?:若)?(?:處於)?(HP50%以上|剩餘HP在(\d+)%以下|(\d+)連鎖以上)(?:，)?會?再)?提升增加連鎖數的數值（效果值：(\d+)、(\d+)）(?:（上限：\d+階段）)?/, (m) => {
    const g = last(fx, "chainOnHit"); if (!g) return false;
    const b = { a: n(m[4]), b: n(m[5]) };
    if (m[1]) b.cond = /^HP50/.test(m[1]) ? { hpAbove: 50 } : m[2] ? { hpBelow: n(m[2]) } : { chainAtLeast: n(m[3]) };
    else b.per = /傳奇型態/.test(m[0]) ? "L" : /擁有複屬性的水屬性/.test(m[0]) ? { main: "水", sub: "any", hasSub: true } : parseWho(m[0]);
    if (b.per === null) return false;
    (g.bonus ||= []).push(b);
  });
  // 條件成立時（剩餘HP／消耗連鎖）又再解除防禦類並加重傷害（效果值：N）＝基本傷害＋N（推測：加算；解除放在傷害之前）
  take(c, /[，；]?(?:(?:剩餘)?HP在(\d+)%以(下|上)|消耗(\d+)連鎖)時，?(?:則|又)?(?:再)?(?:解除(多層防護|防護牆|屬性免疫|阻隔傷害|鐵壁防禦|物理反擊)，?並?)?加重傷害（效果值：(\d+)）/, (m) => {
    const di = fx.findIndex((f) => f.type === "damage"); if (di < 0) return false;
    const cond = m[1] ? (m[2] === "下" ? { hpBelow: n(m[1]) } : { hpAbove: n(m[1]) }) : { consumeChain: n(m[3]) };
    if (m[4]) fx.splice(di, 0, { type: "dispel", what: m[4], cond: m[3] ? undefined : cond });
    (fx.find((f) => f.type === "damage").extra ||= []).push({ cond, value: n(m[5]) });
  });
  // 「A%HP，條件時則減少B%HP」＝比例削減改成總共 B%（推測：差額另外削）
  take(c, /[，；]?(?:(?:剩餘)?HP在(\d+)%以(下|上)|消耗(\d+)連鎖|(\d+)連鎖)時則減少(\d+)%HP\s*(?:\[目前血量\])?/, (m) => {
    const d = last(fx, "ratioDamage"); if (!d) return false;
    fx.push({ ...d, pct: Math.max(1, n(m[5]) - d.pct), cond: m[1] ? (m[2] === "下" ? { hpBelow: n(m[1]) } : { hpAbove: n(m[1]) }) : m[3] ? { consumeChain: n(m[3]) } : { chainAtLeast: n(m[4]) } });
  });
  // 條件成立時必定爆擊（推測：放在傷害之前、持續 1 回合）
  take(c, /[；，]?(?:(?:剩餘)?HP在(\d+)%以(下|上)|消耗(\d+)連鎖)時(?:發動則|，)?必定爆擊/, (m) => {
    const t = [...fx].reverse().find((f) => f.turns)?.turns ?? 1;
    fx.push({ type: "crit", always: true, turns: t, cond: m[1] ? (m[2] === "下" ? { hpBelow: n(m[1]) } : { hpAbove: n(m[1]) }) : { consumeChain: n(m[3]) } });
  });
  // 賦予（鄰近／左方相鄰／右方相鄰）隊友技能充填效果（效果值：N）
  take(c, /賦予(鄰近隊友|左方相鄰隊友|右方相鄰隊友)技能充填(?:的)?效果（效果值：(\d+)）/, (m) => { fx.push(m[1] === "鄰近隊友" ? { type: "chargeNeighbors", value: n(m[2]) } : { type: "chargeSide", side: m[1][0] === "左" ? -1 : 1, value: n(m[2]) }); });
  // 舊式方括號 [N%]（維基早期寫法）：[傷害%]、[傷害%, 回復%]、[基本%, 特效總%]（推測：特效括號值是總倍率，特效加成＝總−基本）、[回復%, 復活%]
  take(c, R("給予敵方(全體|單體)(AT)屬性傷害，並給予(AT)屬性敵方特效傷害\\s*\\[(\\d+)%,\\s*(\\d+)%\\]"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: n(m[4]), special: { attrs: attrList(m[3]), eff: n(m[5]) - n(m[4]) }, ignoreReflect }); });
  take(c, R("給予敵方(全體|單體)(AT)屬性傷害，並回復全體隊友的HP\\s*\\[(\\d+)%,\\s*(\\d+)%\\]"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: n(m[3]), ignoreReflect }, { type: "heal", pct: n(m[4]) }); });
  take(c, R("給予敵方(全體|單體)(AT)屬性傷害[，\\s]*\\[(\\d+)%\\??\\]"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: n(m[3]), ignoreReflect }); });
  take(c, /回復全體隊友(?:少量|中量|大量)?(?:的)?HP(?:，並|、)回復異常狀態\s*\[(\d+)%\??\]/, (m) => { fx.push({ type: "heal", pct: n(m[1]) }); });
  take(c, R("並給予(AT)屬性傷害\\s*\\[(\\d+)%\\??\\](?:，剩餘HP在(\\d+)%以下時又再加重傷害\\s*\\[(\\d+)%,\\s*(\\d+)%\\])?"), (m) => { const g = text.match(/解除敵方(全體|單體)的/); if (!g) return false; fx.push({ type: "damage", target: T(g[1]), attrs: attrList(m[1]), pct: n(m[2]), ignoreReflect }); });
  take(c, /僅自己(?:多段式)?物理反擊待機(\d+)回合\s*\[(\d+)%\]/, (m) => { fx.push({ type: "counter", turns: n(m[1]), eff: n(m[2]) }); });
  // 依照特殊技能的使用次數給予傷害（效果值：A，N次以上：B，M次以上：C）＝各檔的差額累加（推測：使用次數含這一次）
  take(c, R("依照特殊技能的使用次數給予敵方(全體|單體)(AT)屬性傷害（效果值：(\\d+)((?:，\\d+次以上：\\d+)+)）"), (m) => {
    const tiers = [...m[4].matchAll(/，(\d+)次以上：(\d+)/g)]; let prev = n(m[3]);
    fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: n(m[3]), ignoreReflect, extra: tiers.map((t) => { const e = { cond: { ssUsedAtLeast: n(t[1]) }, value: n(t[2]) - prev }; prev = n(t[2]); return e; }) });
  });
  // 連鎖數條件下的盤面變化：盤面沒有模擬，只記錄（純顏色變化，不影響傷害／HP 計算）
  c.rest = c.rest.replace(/[，；]?\d+連鎖(?:以上)?時(?:再)?(?:將)?所有問題類型化為[^，。；]*?屬性/g, " ");
  c.rest = c.rest.replace(/\/\/【(?:生效)?對象】[^/]*|（並不會因使用特殊技能而重置次數）|，?（?攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象(?:，「比例削減」、「虛無之瞳」則不列為對象)?）?|\(發動中無法行動\)/g, " ");
  round8(c, fx, text, ignoreReflect);
  round9(c, fx, text, ignoreReflect);
  ssRound11(c, fx, text);
  ssRound12(c, fx, text);
  for (const re of NOOP) c.rest = c.rest.replace(re, " ");
  return finish(c);
}

// ---------- AS ----------
function parseAS0(info) {
  const text = stagePre(r11pre(clean(info)));
  if (!text) return { fx: [], status: "none", rest: "" };
  const c = makeCtx(text);
  const fx = c.fx;
  // 開頭的條件：N連鎖可／連續答對N題可／剩餘HP在X%以上時，可
  let lead = null;
  take(c, /^(?:(\d+)連鎖時?可|連續答對(\d+)題可|剩餘HP在(\d+)%以上時，?可|剩餘HP在(\d+)%以下時，?可|(\d+)連鎖且問題類型擁有(\d)種顏色，?可|問題類型擁有(\d)種顏色以上時，(?=回復))/, (m) => {
    if (m[7]) { lead = { colorsAtLeast: n(m[7]) }; return; }
    if (m[5]) { lead = { chainAtLeast: n(m[5]), colorsAtLeast: n(m[6]) }; return; }
    lead = m[1] || m[2] ? { chainAtLeast: n(m[1] || m[2]) } : m[3] ? { hpAbove: n(m[3]) } : { hpBelow: n(m[4]) };
  });
  // 效果前面緊接的條件優先，其次是句首條件
  const push = (f) => { if (!f.cond && (c.cur || lead)) f.cond = c.cur || lead; fx.push(f); };
  asRound9(c, push, text);
  asRound11(c, push, text);
  // 句子本身就含「N連鎖時」的分段寫法，要在 markConds 抽走條件之前比對
  take(c, /(?:(\d+)連鎖時可?)?提升給予敵方(單體|全體)的傷害（效果值：(\d+)）((?:，\d+連鎖時(?:傷害)?(?:又)?再?(?:進一步)?提升（效果值：\d+）)+)/, (m) => {
    let acc = n(m[3]); const tiers = [[m[1] ? n(m[1]) : 0, acc]];
    for (const x of m[4].matchAll(/(\d+)連鎖時[^（]*（效果值：(\d+)）/g)) { acc += n(x[2]); tiers.push([n(x[1]), acc]); }
    push({ type: "asDamage", target: T(m[2]), eff: { byChain: tiers } });
  });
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
  take(c, R("回復(AT)屬性隊友的HP，(\\d+)連鎖時回復更多\\s*\\[(\\d+)%,\\s*(\\d+)%\\]"), (m) => { push({ type: "asHeal", pct: n(m[3]), filter: { attrs: attrList(m[1]) }, extra: [{ cond: { chainAtLeast: n(m[2]) }, eff: n(m[4]) - n(m[3]) }] }); });
  take(c, /^發動左方相鄰精靈的答題技能$/, () => { push({ type: "asCopyLeft" }); });
  // --- 第七批：舊式方括號分段。[A%, B%(, C%)]＝合計倍率：基礎 eff＝A-100，條件成立再加（B-A）、（C-B）（同既有 [N%]＝eff N-100 的慣例；推測）---
  const CT7 = "(?:連續答對(\\d+)題且|(\\d+)連鎖且)?問題類型擁有2種顏色，?可(?:極大幅|特大幅|大幅|中幅|小幅)?";
  take(c, new RegExp("(?:" + CT7 + ")?提升給予敵方的傷害[；，]擁有3種顏色時(?:又再|再)(?:極大幅|特大幅|大幅|中幅|小幅)?提升\\s*\\[(\\d+)%,\\s*(\\d+)%,\\s*(\\d+)%\\]"), (m) => {
    let ch = m[1] || m[2] ? { chainAtLeast: n(m[1] || m[2]) } : {};
    if (!m[1] && !m[2] && lead?.colorsAtLeast === 2) { ch = { chainAtLeast: lead.chainAtLeast }; lead = null; } // 開頭的「N連鎖且2種顏色可」已被當成整句條件：改成只掛在加成上
    const [a, b, c3] = [n(m[3]), n(m[4]), n(m[5])];
    push({ type: "asDamage", target: "single", eff: a - 100, extra: [{ cond: { ...ch, colorsAtLeast: 2 }, eff: b - a }, { cond: { ...ch, colorsAtLeast: 3 }, eff: c3 - b }] });
  });
  take(c, /(?:(\d+)連鎖時可)?(?:對敵方全體)?發動分散攻擊(?:以給予敵方全體(?:特大量|大量|中量|小量)?傷害)?\s*\[(\d+)%\s*平均分散\]/, (m) => { push({ type: "asDamage", target: "spread", eff: n(m[2]) - 100, ...(m[1] ? { cond: { chainAtLeast: n(m[1]) } } : {}) }); });
  // 攻擊力提升＋「回答越快越提升」：要在回復等規則前先配對，不然會掛到後面的回復上（沿用「若回答快則又再提升」：條件 fastAnswer、效果值照寫）
  take(c, R("提升(?:(AT)屬性|全體|全屬性)隊友的攻擊力（效果值：(\\d+)），回答越快越提升（效果值：(\\d+)）(?:（上限：\\d+階段）)?"), (m) => { push({ type: "asTeamBuff", value: n(m[2]), extra: [{ cond: { fastAnswer: true }, eff: n(m[3]) }], ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  // 消耗自己左／右方精靈 MAXHP N%，提升傷害＋依消耗量再加重傷害，回合結束吸收（引擎 asDamage.drain；吸收對象＝施放者：推測）
  take(c, /消耗自己(左|右)方精靈MAXHP的(\d+)%，提升傷害（效果值：(\d+)），並?依照此技能效果消耗的HP量再加重傷害（上限值：消耗(\d+)萬時(\d+)），在回合結束後進一步吸收以此技能效果所消耗HP的(\d+)%/, (m) => {
    push({ type: "asDamage", target: "single", eff: 0, drain: { side: m[1], pct: n(m[2]), eff: n(m[3]), cap: n(m[4]) * 1e4, max: n(m[5]), absorb: n(m[6]) } });
  });
  // 基礎句＋「條件再加重傷害 [A%, B%(, C%)]」：條件＝N連鎖時／剩餘HP在N%以上時／問題類型的顏色增加時（2、3 色各加一段）／若為隊長時；第三個值若是「吸收敵人的HP」＝吸收 C%
  take(c, R("(?:(\\d+)連鎖時可)?(提升給予敵方(單體|全體)?的傷害|連續攻擊敵方(單體|全體)(\\d+)次|對敵方全體發動分散攻擊|給予(AT)屬性敵方(單體|全體)(?:連續(\\d+)次)?(?:巨大|特效)傷害)(，並吸收敵人的HP)?[，、](?:(\\d+)連鎖時|剩餘HP在(\\d+)%以上時|(問題類型的顏色增加時)|(若為隊長時))再加重傷害\\s*\\[(\\d+)%,\\s*(\\d+)%(?:,\\s*(\\d+)%)?(?:\\s*平均分散)?\\]"), (m) => {
    const [a, b, c3] = [n(m[14]), n(m[15]), m[16] ? n(m[16]) : null];
    const cond2 = m[10] ? [{ chainAtLeast: n(m[10]) }] : m[11] ? [{ hpAbove: n(m[11]) }] : m[12] ? [{ colorsAtLeast: 2 }, { colorsAtLeast: 3 }] : [{ leader: true }];
    const extra = cond2.length === 2 && c3 != null && !m[9] ? [{ cond: cond2[0], eff: b - a }, { cond: cond2[1], eff: c3 - b }] : [{ cond: cond2[0], eff: b - a }];
    const sp = /分散/.test(m[2]), g = m[2].match(/連續攻擊敵方(?:單體|全體)(\d+)次/);
    const d = { type: "asDamage", target: sp ? "spread" : T(m[3] || m[4] || m[7] || "單體"), eff: a - 100, extra, ...(g ? { hits: n(g[1]) } : {}), ...(m[8] ? { hits: n(m[8]) } : {}), ...(m[6] ? { onlyAttr: { attrs: attrList(m[6]), except: false } } : {}) };
    if (m[9] && c3 != null) d.lifesteal = c3; // 第三個值＝吸收 %（只有一個條件時）
    if (m[1]) d.cond = { chainAtLeast: n(m[1]) };
    push(d);
  });
  markConds(c);
  // --- 2026-12-11 第五批（早）：種族精靈數「越多」要比一般的「提升給予敵方的傷害」「提升…攻擊力」先比對 ---
  const RC = "(?:龍族|神族|魔族|天使|妖精|亞人|物質|魔法生物|戰士|術士|鬼族|機械|鬥士)", RL = `(${RC}(?:[、或與]${RC})*)`; // 推測：維基的「鬥士」＝戰士，原樣當作種族名比對
  const raceList = (s) => s.split(/[、或與]/);
  const lastP = () => last(fx, ["asDamage", "asHeal", "asTeamBuff", "asChain"]);
  // 「種族為X（以外）的精靈越多（則）（又再）提升…（效果值：N）（上限：5階段）」：每隻符合的精靈加一次，最多 5 隻
  const RACE_MORE = new RegExp(`[，；]?種族為${RL}(以外)?的精靈越多(?:，則|則|，)?(再進一步|又再|再|更加|額外)?(?:效果值又再提升|(?:提升|加重|增加|減輕)(?:更多)?(?:傷害)?|回復更多)?(給予敵方(單體|全體)?的傷害|(AT)?屬性?全體隊友的攻擊力|連續攻擊敵方(單體|全體)(\\d+)次)?（效果值：(\\d+)）(?:（上限：\\d+階段）)?`.replace(/AT/g, AT));
  const raceDefer = []; // 先抽走文字（不然會被一般的「提升給予敵方的傷害」吃掉），到最後才接到效果上
  take(c, RACE_MORE, (m) => { raceDefer.push(m); });
  // 第十二批：「依（照）X夥伴數（又再）提升／加重（自身）傷害（效果值：N）」＝X 種族的精靈每多一隻 +N（最多 5；推測，同「種族…越多」）
  const partnerDefer = [];
  take(c, new RegExp(`[，；]?(?:並)?(?:再)?依(?:照)?${RL}夥伴數(?:又再|再)?(?:提升|加重)(自身傷害|自己給予敵方的傷害|傷害)?\\s*（效果[值値]：(\\d+)）`), (m) => { partnerDefer.push({ m, cond: c.cur }); });
  // --- 2026-12-11 第五批：括號內分段（效果值：A，條件：B，…）。B 是合計值 → 用「加成＝與前一段的差」接成 extra ---
  const KEY = "(?:\\d+ch以上(?:效果值)?|\\d+次以上|HP\\d+%(?:以上|以下)?時|處於[^：，、（）]{2,20}時|基礎能力數值在提升狀態(?:或強化反轉狀態)?時|若為隊長時|\\d+(?:種顏色|色|種)(?:以上)?)";
  const tierCond = (k, pre) => {
    let g;
    if ((g = k.match(/^(\d+)ch以上/))) return { chainAtLeast: n(g[1]) };
    if ((g = k.match(/^HP(\d+)%以下時$/))) return { hpBelow: n(g[1]) };
    if ((g = k.match(/^HP(\d+)%(?:以上)?時$/))) return { hpAbove: n(g[1]) };
    if ((g = k.match(/^(\d+)(?:種顏色|色|種)(?:以上)?$/))) return /顏色總數量/.test(pre || "") ? { counterAtLeast: { colorsTotal: n(g[1]) } } : { colorsAtLeast: n(g[1]) };
    if (/^若為隊長時$/.test(k)) return { leader: true };
    if (/^(?:處於提升基礎能力數值|基礎能力數值在提升狀態)/.test(k)) return { baseUp: true }; // 第七批：基礎能力數值提升中（反轉屬性的 baseMult>1）
    if (/^處於詛咒/.test(k)) return { cursed: true }; // 推測：「詛咒或異常／複屬性封印狀態」近似為詛咒
    if ((g = k.match(/^(\d+)次以上$/)) && /累計承受傷害次數/.test(pre || "")) return { hitsTakenAtLeast: n(g[1]) };
    return null;
  };
  // 回傳 { base, extra } 或 null（有認不得的條件就整句不處理）
  const tierParse = (a, rest0, pre) => {
    const rest = rest0.replace(/^(?=[^，、])/, "，");
    const extra = []; let prev = a ? n(a) : 0;
    for (const x of rest.matchAll(new RegExp("[，、](" + KEY + ")：(\\d+)", "g"))) {
      const cond = tierCond(x[1], pre); if (!cond) return null;
      const v = n(x[2]); extra.push({ cond, eff: v - prev }); prev = v;
    }
    return { base: a ? n(a) : 0, extra };
  };
  const TL = "（(?:效果值：)?(\\d+)?((?:[，、]?" + KEY + "：\\d+)+)）";
  // 提升給予X屬性敵方的特效傷害（X是隊伍內持有的屬性），X數量越多則又再提升特效傷害
  take(c, /(依照連鎖數)?提升[給對]予?X屬性敵方(?:單體|全體)?的特效傷害（效果值：(\d+)((?:[，、]\d+ch以上：\d+)*)）\s*（X(?:是|為)隊伍(?:內|中)(?:擁有|持有)的屬性）[，。；]?X(?:的)?數量越多[，]?則?(?:又再|再)?(?:提升|加重)特效傷害（效果值：(\d+)）(?:（上限：5階段）)?/, (m) => {
    const tiers = [[0, n(m[2])], ...[...m[3].matchAll(/(\d+)ch以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    const sp = { eff: tiers.length > 1 ? { byChain: tiers } : n(m[2]), per: n(m[4]) };
    const d = last(fx, "asDamage"); if (d && !d.teamSpecial) d.teamSpecial = sp; else push({ type: "asDamage", target: "single", eff: 0, teamSpecial: sp });
  });
  take(c, R("給予(AT)屬性敵方(單體|全體)傷害（效果值：(\\d+)）"), (m) => { push({ type: "asDamage", target: T(m[2]), eff: n(m[3]), onlyAttr: { attrs: attrList(m[1]), except: false } }); });
  const lateFx = []; // 要排在其他效果後面的（引擎的 asAllyBlock 是後蓋前）
  take(c, /[，；]?若為隊長時使全體隊友(\d+)以下的全屬性傷害失效/, (m) => { lateFx.push({ type: "asAllyBlock", value: n(m[1]), turns: 1, cond: { leader: true } }); });
  take(c, /若(?=處於詛咒(?:或異常)?狀態時)/, () => {});
  const tierTakes = (late) => {
  take(c, new RegExp("(依照(?:連鎖數|累計承受傷害次數|回答的問題類型的顏色總數量|問題類型的顏色數量?)，?)?(?:提升給予(敵方(?:單體|全體)?)的傷害|加重傷害|連續攻擊敵方(單體|全體)(\\d+)次|給予敵方(單體|全體)(\\d+)次連續攻擊)" + TL), (m) => {
    if (!late && /連鎖數|問題類型的顏色數量/.test(m[1] || "")) return false;
    const t = tierParse(m[7], m[8], m[1]); if (!t) return false;
    const tg = m[2] ? T(/全體/.test(m[2]) ? "全體" : "單體") : T(m[3] || m[5] || "單體");
    const hits = m[4] || m[6];
    push({ type: "asDamage", target: tg, eff: t.base, ...(hits ? { hits: n(hits) } : {}), ...(t.extra.length ? { extra: t.extra } : {}) });
  });
  take(c, R("(?<!顏色數量，?)(?<!屬性數，?)(依照連鎖數|依照回答的問題類型的顏色總數量)?回復(?:(AT)屬性)?全體隊友的HP" + TL.replace("(效果值：)?", "(效果值：)")), (m) => {
    if (!late && /連鎖數/.test(m[1] || "")) return false;
    const t = tierParse(m[3], m[4], m[1]); if (!t) return false;
    push({ type: "asHeal", pct: t.base, ...(m[2] ? { filter: { attrs: attrList(m[2]) } } : {}), ...(t.extra.length ? { extra: t.extra } : {}) });
  });
  take(c, R("(?<!顏色數量，?)(?<!屬性數，?)(依照連鎖數|依照回答的問題類型的顏色總數量)?提升(?:(AT)屬性)?全體隊友的攻擊力" + TL), (m) => {
    if (!late && /連鎖數/.test(m[1] || "")) return false;
    const t = tierParse(m[3], m[4], m[1]); if (!t) return false;
    push({ type: "asTeamBuff", value: t.base, ...(m[2] ? { filter: { attrs: attrList(m[2]) } } : {}), ...(t.extra.length ? { extra: t.extra } : {}) });
  });
  };
  tierTakes(false); // 早：已有專用規則的（依連鎖數／顏色數）先不搶，由後面第二輪補
  take(c, R("(?:依照連鎖數)?(?:對|給予)(AT)屬性(以外)?的?敵方(單體|全體)發動特[攻效](\\d+)連擊" + TL), (m) => { // 屬性限定連擊＋分段
    const t = tierParse(m[5], m[6], null); if (!t) return false;
    push({ type: "asDamage", target: T(m[3]), eff: t.base, hits: n(m[4]), onlyAttr: { attrs: attrList(m[1]), except: !!m[2] }, ...(t.extra.length ? { extra: t.extra } : {}) });
  });
  take(c, R("依照連鎖數提升給予(AT)屬性(以外)?敵[人方](單體|全體)?的特效傷害" + TL), (m) => {
    const t = tierParse(m[4], m[5], null); if (!t) return false;
    push({ type: "asDamage", target: T(m[3] || "單體"), eff: t.base, onlyAttr: { attrs: attrList(m[1]), except: !!m[2] }, ...(t.extra.length ? { extra: t.extra } : {}) });
  });
  // 依照累計承受傷害次數／回答的問題類型的顏色總數量提升傷害（上限值：N次M）：線性累積到上限（推測：同 SS 的 byCounter 線性）
  take(c, /(?:依照(累計承受傷害次數|任務中的累計承受傷害次數|回答的問題類型的顏色總數量))(?:提升給予敵方(單體|全體)的傷害|提升傷害|加重傷害)（上限值：(\d+)(?:次|種顏色)(\d+)）/, (m) => {
    push({ type: "asDamage", target: T(m[2] || "單體"), eff: 0, byCounter: { counter: /顏色/.test(m[1]) ? "colorsTotal" : "hitsTaken", cap: n(m[3]), max: n(m[4]) } });
  });
  const raceResolve = () => {
    fx.push(...lateFx);
    for (const { m, cond } of partnerDefer) {
      const pc = { races: raceList(m[1]), eff: n(m[3]) }, d = /自身|自己/.test(m[2] || "") ? last(fx, "asDamage") : lastP();
      if (d && d.type === "asDamage" && !d.perRace) d.perRace = pc; // 沿用既有的 perRace（asDamage 專用）；其他效果用 perCount
      else if (d) (d.perCount ||= []).push(pc);
      else push({ type: "asDamage", target: "single", eff: 0, perRace: pc, ...(cond && !c.cur ? { cond } : {}) });
    }
    for (const m of raceDefer) {
      const pc = { races: raceList(m[1]), eff: n(m[9]), ...(m[2] ? { except: true } : {}) }, tail = m[4];
      if (tail && /隊友的攻擊力$/.test(tail)) push({ type: "asTeamBuff", value: 0, perCount: [pc], ...(m[6] ? { filter: { attrs: attrList(m[6]) } } : {}) });
      else if (tail && /^連續/.test(tail)) push({ type: "asDamage", target: T(m[7]), eff: 0, hits: n(m[8]), perCount: [pc] });
      else if (tail) { const d = last(fx, "asDamage"); if (d) (d.perCount ||= []).push(pc); else push({ type: "asDamage", target: T(m[5] || "單體"), eff: 0, perCount: [pc] }); }
      else { const d = lastP(); if (d) (d.perCount ||= []).push(pc); else push({ type: "asDamage", target: "single", eff: 0, perCount: [pc] }); }
    }
  };

  // --- 句型變體（2026-11-30 第二批）---
  take(c, /，?(?:使用|消耗)(?:全體)?隊友(?:的)?MAXHP的(\d+)%，?/, (m) => { push({ type: "asTeamCost", pct: n(m[1]) }); });
  take(c, /依照連鎖數連續攻擊敵方(單體|全體)(\d+)次（效果值：(\d+)((?:[，、]\d+ch以上：\d+)*)）/, (m) => {
    const tiers = [[0, n(m[3])], ...[...m[4].matchAll(/(\d+)ch以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    push({ type: "asDamage", target: T(m[1]), eff: { byChain: tiers }, hits: n(m[2]) });
  });
  take(c, /對敵方(單體|全體)進行(\d+)次連續攻擊（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[3]), hits: n(m[2]) }); });
  take(c, R("(?<!隊伍中(?:單屬性|純屬性)的精靈越多，)提升(?:全屬性|(AT)屬性)?(?:全體)?隊友的攻擊力（效果值：(\\d+)）"), (m) => { push({ type: "asTeamBuff", value: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, R("回復(?:全屬性|(AT)屬性)?(?:全體)?隊友的HP（效果值：(\\d+)）"), (m) => { push({ type: "asHeal", pct: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  // 種族數攻擊要比一般的「提升給予敵方的傷害」先比對
  take(c, R("對(AT)屬性敵方(單體|全體)發動特效(\\d+)連擊\\s*\\[共?(\\d+)%\\??\\]"), (m) => { push({ type: "asDamage", target: T(m[2]), eff: n(m[4]) - 100, hits: n(m[3]), onlyAttr: { attrs: attrList(m[1]), except: false } }); });
  // 「提升X屬性隊友的攻擊力，若為隊長／戰士時又再提升 [+30%, +40%]」
  take(c, R("(?:特大幅|大幅|中幅|小幅|巨幅|極大幅)?提升(AT)屬性隊友的攻擊力，若為(隊長|[^，。；時]{1,6})時又再提升\\s*\\[\\+(\\d+)%\\??,\\s*\\+(\\d+)%\\??\\]"), (m) => {
    const b = { type: "asTeamBuff", value: n(m[3]), filter: { attrs: attrList(m[1]) } }, d = n(m[4]) - n(m[3]);
    if (m[2] === "隊長") b.extra = [{ cond: { leader: true }, eff: d }]; else b.raceBonus = { races: m[2].split(/[或、]/), eff: d };
    push(b);
  });
  take(c, /依照(.+?)夥伴數(?:特大幅|大幅|中幅|小幅|極大幅|巨幅)?提升給予敵方的傷害\s*\[x(\d+)%\??\]/, (m) => { push({ type: "asDamage", eff: 0, perRace: { races: m[1].split(/[與、和]/), eff: n(m[2]) } }); });
  take(c, /依照(.+?)夥伴數[^（\[]*?提升給予敵方的傷害（效果[值値]：(\d+)）(?:，若為隊長時提升更多（效果值：(\d+)）)?/, (m) => {
    push({ type: "asDamage", eff: 0, perRace: { races: m[1].split(/[與、和]/), eff: n(m[2]), ...(m[3] ? { leaderEff: n(m[3]) } : {}) } });
  });

  take(c, /依照連鎖數提升給予(?:(.)屬性(以外)?)?敵方(單體|全體)的(?:特效)?傷害（效果值：(\d+)((?:，\d+ch以上：\d+)*)[)）]/, (m) => {
    const tiers = [[0, n(m[4])], ...[...m[5].matchAll(/(\d+)ch以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    push({ type: "asDamage", target: T(m[3]), eff: { byChain: tiers }, ...(m[1] ? { onlyAttr: { attrs: [m[1]], except: !!m[2] } } : {}) });
  });
  take(c, /依照問題類型的顏色數量，?提升給予敵方(單體|全體)的傷害（效果值：(\d+)，2色：(\d+)，3色：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: { byColors: [[1, n(m[2])], [2, n(m[3])], [3, n(m[4])]] } }); });
  take(c, /(?:(\d+)連鎖時可?)?提升給予敵方(單體|全體)的傷害（效果值：(\d+)）((?:，\d+連鎖時(?:傷害)?(?:又)?再?(?:進一步)?提升（效果值：\d+）)+)/, (m) => {
    let acc = n(m[3]); const tiers = [[m[1] ? n(m[1]) : 0, acc]];
    for (const x of m[4].matchAll(/(\d+)連鎖時[^（]*（效果值：(\d+)）/g)) { acc += n(x[2]); tiers.push([n(x[1]), acc]); }
    push({ type: "asDamage", target: T(m[2]), eff: { byChain: tiers } });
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
  take(c, /連續攻擊敵方(單體|全體)(\d+)次\s*\[共?(\d+)~(\d+)%\??\]/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[4]) - 100, hits: n(m[2]) }); c.note.push("效果值為範圍，取上限"); }); // shortcut: 範圍 120~150% 取上限，不知道是技能等級還是隨機
  take(c, /連續攻擊敵方(單體|全體)(\d+)次\s*\[共?(\d+)%\??\]/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[3]) - 100, hits: n(m[2]) }); });
  take(c, /給予敵方(單體|全體)(?:屬性)?傷害（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[2]) }); });
  take(c, R("(?:對|給予)(AT)屬性(以外)?的?敵方(單體|全體)(?:發動)?特(?:攻|效)(\\d+)連擊（效果值：(\\d+)）"), (m) => { push({ type: "asDamage", target: T(m[3]), eff: n(m[5]), hits: n(m[4]), onlyAttr: { attrs: attrList(m[1]), except: !!m[2] } }); });
  take(c, /對敵方全體發動分散攻擊（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: "spread", eff: n(m[1]) }); });
  take(c, R("(?:提升)?給予(AT)屬性(以外)?的?敵方(單體|全體)的?特效傷害（效果值：(\\d+)）"), (m) => { push({ type: "asDamage", target: T(m[3]), eff: n(m[4]), onlyAttr: { attrs: attrList(m[1]), except: !!m[2] } }); });
  take(c, R("給予(AT)屬性敵方(單體|全體)[^，。；\\[]*?\\[(\\d+)%\\??\\]"), (m) => { push({ type: "asDamage", target: T(m[2]), eff: n(m[3]) - 100, onlyAttr: { attrs: attrList(m[1]) } }); });
  take(c, R("(?:並)?(?:提升)?給予(AT)屬性(以外)?敵[人方]?的?特效傷害（效果值：(\\d+)）"), (m) => {
    const d = last(fx, "asDamage"), sp = { attrs: attrList(m[1]), eff: n(m[3]), ...(m[2] ? { except: true } : {}) };
    if (d) d.special = sp; else push({ type: "asDamage", eff: 0, special: sp });
  });
  take(c, /(?:並)?(?:提升)?(?:給予)?種族為([^的，。；之]+?)[的之](?:敵人|敵方單體|敵方)的?(?:特效)?傷害（效果值：(\d+)）/, (m) => {
    const d = last(fx, "asDamage"); const ex = /以外$/.test(m[1]); const sp = { races: m[1].replace(/以外$/, "").split(/[、，]/), eff: n(m[2]), ...(ex ? { except: true } : {}) };
    if (d) d.raceSpecial = sp; else push({ type: "asDamage", eff: 0, raceSpecial: sp });
  });
  take(c, /敵方若為([^種，。；]+?)種族時進一步提升特效傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.raceSpecial = { races: [m[1]], eff: n(m[2]) }; });
  take(c, /憑運氣提升給予敵方的傷害（效果值：(-?\d+)[~～](\d+)）/, (m) => { push({ type: "asDamage", target: "single", eff: Math.round((n(m[1]) + n(m[2])) / 2) }); c.note.push("憑運氣：取中間值"); });
  // 維基只寫總倍率的舊寫法：[100~250%] ＝ 效果值 0～150 → 取中間值（總倍率 −100）
  take(c, /憑運氣提升給予敵方的傷害\[(\d+)[~～](\d+)%\]/, (m) => { push({ type: "asDamage", target: "single", eff: Math.round((n(m[1]) + n(m[2])) / 2) - 100 }); c.note.push("憑運氣：取中間值"); });
  take(c, /^回復自己(\d+)點HP$/, (m) => { push({ type: "asHealFlat", value: n(m[1]) }); }); // 固定值回復自己
  take(c, /(?:可)?(?:特大幅|大幅|中幅|小幅|極大幅|巨幅)?提升給予敵方(單體|全體)?的傷害（效果值：(\d+)）/, (m) => { const d0 = last(fx, "asDamage"); if (c.cur && d0 && !d0.cond) { (d0.extra ||= []).push({ cond: c.cur, eff: n(m[2]) }); return; } push({ type: "asDamage", target: T(m[1] || "單體"), eff: n(m[2]) }); });
  take(c, /(?<!提升)(?:可)?給予敵方(單體|全體)[^，。；[]*?\[(\d+)%\??\]/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[2]) - 100 }); });
  take(c, /(?:可)?[^，。；[]{0,4}提升給予敵方(單體|全體)?的傷害\s*\[(\d+)%\??\]/, (m) => { push({ type: "asDamage", target: T(m[1] || "單體"), eff: n(m[2]) - 100 }); });
  take(c, /剩餘HP在(\d+)%以下時提升給予敵方的傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; (d.extra ||= []).push({ cond: { hpBelow: n(m[1]) }, eff: n(m[2]) }); });
  take(c, /問題類型擁有2種顏色，?則?再提升(?:特效)?傷害（效果值：(\d+)）[，；]?擁有3種顏色時又再提升（效果值：(\d+)）/, (m) => {
    const d = last(fx, "asDamage"); if (!d) return false;
    (d.extra ||= []).push({ cond: { colorsAtLeast: 2 }, eff: n(m[1]) }, { cond: { colorsAtLeast: 3 }, eff: n(m[2]) });
  });
  take(c, /，?並?依照(.+?)夥伴數又再提升（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.perRace = { races: m[1].split(/[與、和]/), eff: n(m[2]) }; });
  // 回復
  take(c, /依照隊伍中持有的屬性數，回復(.)屬性全體隊友的HP（效果值：(\d+)，3種以上：(\d+)，5種：(\d+)）/, (m) => { push({ type: "asHeal", pct: { byAttrs: [[1, n(m[2])], [3, n(m[3])], [5, n(m[4])]] }, filter: { attr: m[1] } }); });
  take(c, R("依照問題類型的顏色數量回復(?:(AT)屬性)?全體隊友的HP（效果值：(\\d+)[，、]2種顏色以上：(\\d+)）"), (m) => { push({ type: "asHeal", pct: { byColors: [[1, n(m[2])], [2, n(m[3])]] }, ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, R("問題類型擁有2種或3種顏色時，可回復(AT)屬性全體隊友的HP（效果值：(\\d+)、(\\d+)）"), (m) => { push({ type: "asHeal", pct: { byColors: [[1, 0], [2, n(m[2])], [3, n(m[3])]] }, filter: { attrs: attrList(m[1]) } }); });
  take(c, R("回復(AT)屬性隊友的HP，剩餘HP在(\\d+)%以下時回復更多\\s*\\[(\\d+)%,\\s*(\\d+)%\\]"), (m) => { push({ type: "asHeal", pct: n(m[3]), filter: { attrs: attrList(m[1]) }, extra: [{ cond: { hpBelow: n(m[2]) }, eff: n(m[4]) - n(m[3]) }] }); });
  take(c, /依照問題類型的顏色數量回復全體隊友的HP（效果值：(\d+)，2種顏色：(\d+)，3種顏色：(\d+)）/, (m) => { push({ type: "asHeal", pct: { byColors: [[1, n(m[1])], [2, n(m[2])], [3, n(m[3])]] } }); });
  take(c, R("依照連鎖數回復(?:(AT)屬性)?全體隊友的HP（效果值：(\\d+)((?:[，、]\\d+ch以上：\\d+)*)）"), (m) => {
    const tiers = [[0, n(m[2])], ...[...m[3].matchAll(/(\d+)ch以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    push({ type: "asHeal", pct: { byChain: tiers }, ...(m[1] ? { filter: attrList(m[1]).length === 1 ? { attr: attrList(m[1])[0] } : { attrs: attrList(m[1]) } } : {}) });
  });
  take(c, R("回復(?:(AT)屬性)?(?:全體)?(?:隊友|自己)的?[^，。；（\\[]{0,4}HP（效果值：(\\d+)）"), (m) => { push({ type: "asHeal", pct: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, R("回復(?:(AT)屬性)?(?:全體)?隊友[^，。；\\[]{0,6}HP\\s*\\[(\\d+)%\\??\\]"), (m) => { push({ type: "asHeal", pct: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  // 「回復X隊友的HP（…），並提升攻擊力（效果值：30）」：對象同前面的回復
  take(c, /(?:^|，|。|；)\s*(?:並)?提升攻擊力（效果值：(\d+)）/, (m) => { const h = last(fx, "asHeal"); push({ type: "asTeamBuff", value: n(m[1]), ...(h?.filter?.attrs ? { filter: h.filter } : {}) }); });
  // 強化攻擊（含隊友）、防禦
  take(c, R("(?<!隊伍中(?:單屬性|純屬性)的精靈越多，)提升(?:(AT)屬性)?(?:全體)?隊友的攻擊力（效果值：(\\d+)）"), (m) => { push({ type: "asTeamBuff", value: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, R("(?:特大幅|大幅|中幅|小幅|巨幅|極大幅)?提升(?:(AT|全)屬性)?隊友的攻擊力\\s*\\[\\+(\\d+)%\\??\\]"), (m) => { push({ type: "asTeamBuff", value: n(m[2]), ...(m[1] && m[1] !== "全" ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /複屬性為(.)屬性(以外)?時又再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; b.subBonus = { attr: m[1], except: !!m[2], value: n(m[3]) }; });
  take(c, /依照隊伍中持有的屬性數，減輕全體隊友的全屬性傷害（效果值：(\d+)）（上限：(\d+)階段）/, (m) => { push({ type: "asPartyReduce", value: n(m[1]), stages: n(m[2]), cap: n(m[1]) * n(m[2]) }); });
  take(c, /減輕全體隊友的?全屬性傷害（效果值：(\d+)(?:，處於詛咒或異常狀態時：(\d+))?）/, (m) => { push({ type: "asPartyReduce", value: n(m[1]), stages: 1, cap: n(m[1]) }); if (m[2]) fx.push({ type: "asPartyReduce", value: n(m[2]), stages: 1, cap: n(m[2]), cond: { cursed: true } }); });
  take(c, /(?:(\d+)連鎖時)?(?<!若為隊長時再)減輕(?:全體隊友)?(\d+)%全屬性傷害/, (m) => { push({ type: "asPartyReduce", value: n(m[2]), stages: 1, cap: n(m[2]), ...(m[1] ? { cond: { chainAtLeast: n(m[1]) } } : {}) }); });
  take(c, /，?若為隊長(?:時)?再減輕(\d+)%(?:全屬性傷害)?/, (m) => { const r = last(fx, "asPartyReduce"); if (!r) return false; push({ type: "asPartyReduce", value: r.value + n(m[1]), stages: 1, cap: r.cap + n(m[1]), cond: { leader: true } }); });
  take(c, /賦予自身技能充填的效果（效果值：(\d+)）/, (m) => { push({ type: "asSelfCharge", value: n(m[1]) }); });

  // --- 機制類（2026-11-30）---
  // 吸收：照常攻擊，並依造成的傷害回復自己
  take(c, /吸收敵人[^，。；\[（]*HP\s*(?:\[(\d+)%\??\]|（效果值：(\d+)）)/, (m) => {
    const d = last(fx, "asDamage");
    if (d) d.lifesteal = n(m[1] || m[2]); else push({ type: "asDamage", eff: 0, lifesteal: n(m[1] || m[2]) });
  });
  take(c, /，?並依照給予敵方的傷害進行回復（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.lifesteal = n(m[1]); });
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
  take(c, /依照累計承受傷害次數提升給予敵方(單體|全體)的傷害（效果值：(\d+)((?:[、，]\d+次以上：\d+)*)）/, (m) => {
    const tiers = [[0, n(m[2])], ...[...m[3].matchAll(/(\d+)次以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    push({ type: "asDamage", target: T(m[1]), eff: { byHitsTaken: tiers } });
  });
  take(c, /，?任務中的累計承受傷害次數為(\d+)次以上時再(?:加重|提升)傷害（效果值：(\d+)）(?:，(\d+)次以上時又再加重（效果值：(\d+)）)?/, (m) => {
    const d = last(fx, "asDamage"); if (!d) return false;
    (d.extra ||= []).push({ cond: { hitsTakenAtLeast: n(m[1]) }, eff: n(m[2]) });
    if (m[3]) d.extra.push({ cond: { hitsTakenAtLeast: n(m[3]) }, eff: n(m[4]) });
  });
  take(c, /，?連鎖為(\d+)次以上時再(?:加重|提升)傷害（效果值：(\d+)）(?:，(\d+)次以上時又再加重（效果值：(\d+)）)?/, (m) => {
    const d = last(fx, "asDamage"); if (!d) return false;
    (d.extra ||= []).push({ cond: { chainAtLeast: n(m[1]) }, eff: n(m[2]) });
    if (m[3]) d.extra.push({ cond: { chainAtLeast: n(m[3]) }, eff: n(m[4]) });
  });
  take(c, /，?(\d+)次以上時HP消耗量降為(\d+)%/, (m) => { const k = last(fx, "asTeamCost"); if (!k) return false; k.reduced = { hitsTakenAtLeast: n(m[1]), pct: n(m[2]) }; });

  tierTakes(true); // 第二輪（放在「加成的變體」前面：後面的「又再提升」才接得到）
  // --- 加成的變體（接在前一個 AS 效果後面）---
  take(c, /，?(?:問題類型擁有(\d)種以上的顏色時|剩餘HP在(\d+)%以下時)則連續攻擊(\d+)次，並提升連擊傷害（效果值：(\d+)）/, (m) => {
    const d = last(fx, "asDamage"); if (!d) return false;
    const cond = m[1] ? { colorsAtLeast: n(m[1]) } : { hpBelow: n(m[2]) };
    d.hitsAlt = { cond, hits: n(m[3]) }; (d.extra ||= []).push({ cond, eff: n(m[4]) });
  });
  const lastAS = () => last(fx, ["asDamage", "asHeal", "asTeamBuff"]);
  const addExtra = (cond, eff, types = ["asDamage", "asHeal", "asTeamBuff"]) => { const d = last(fx, types); if (!d) return false; (d.extra ||= []).push({ cond, eff }); };
  take(c, /，?擁有複屬性的精靈又再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; b.subBonus = { any: true, value: n(m[1]) }; });
  take(c, R("[；，]?(?:擁有)?複屬性(?:為(AT)屬性(以外)?時|的精靈)(?:則)?(?:又再)?回復更多（效果值：(\\d+)）"), (m) => { const h = last(fx, "asHeal"); if (!h) return false; h.subBonus = m[1] ? { attrs: attrList(m[1]), except: !!m[2], value: n(m[3]) } : { any: true, value: n(m[3]) }; });
  take(c, R("[；，]?複屬性為(AT)屬性(以外)?時又再提升（效果值：(\\d+)）"), (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; b.subBonus = { attrs: attrList(m[1]), except: !!m[2], value: n(m[3]) }; });
  take(c, R("[；，]?隊伍中(?:單屬性|純屬性)的精靈越多，(?:提升越多|(AT)屬性隊友提升越多|提升(AT)屬性隊友的)攻擊力（效果值：(\\d+)）"), (m) => {
    const b = last(fx, "asTeamBuff"), pc = { who: { anyPure: true }, eff: n(m[3]) }, at = m[1] || m[2];
    if (b && !at && lastAS() === b) (b.perCount ||= []).push(pc); else push({ type: "asTeamBuff", value: 0, perCount: [pc], ...(at ? { filter: { attrs: attrList(at) } } : {}) });
  });
  take(c, /，?隊伍中(單屬性|純屬性)的精靈越多(?:，則|則|，|時)?(?:再加重(?:特效|連擊)?傷害|再提升(?:連擊)?傷害|又再提升|提升越多攻擊力|額外提升越多攻擊力|回復更多|再提升攻擊力)（效果值：(\d+)）/, (m) => { const d = lastAS(); if (!d) return false; (d.perCount ||= []).push({ who: { anyPure: true }, eff: n(m[2]) }); });
  take(c, /，?隊伍中(?:精靈)?持有的屬性越多(?:時|，)?則?(?:再加重傷害|又再提升|回復更多|加重傷害|再提升)（效果值：(\d+)）(?:（上限：\d+階段）)?/, (m) => { const d = lastAS(); if (!d) return false; (d.perCount ||= []).push({ attrs: true, eff: n(m[1]) }); });
  take(c, /，?隊伍中的?([「＜][^」＞]+[」＞])的?精靈(?:越多|愈多)，?則?(?:又再|再)?(?:加重(?:特效|連擊)?傷害|提升|回復更多)（效果值：(\d+)）(?:（上限：\d+階段）)?/, (m) => { const d = lastAS(); if (!d) return false; (d.perCount ||= []).push({ who: parseWho(m[1]), eff: n(m[2]) }); });
  take(c, /，?(?:問題類型的顏色增加時|依照問題類型的顏色數量)(?:再|又再)?(?:加重傷害|提升(?:給予敵方的傷害|連擊傷害)?|回復更多)（效果值：(\d+)、(\d+)）/, (m) => { const d = lastAS(); if (!d) return false; (d.extra ||= []).push({ cond: { colorsAtLeast: 2 }, eff: n(m[1]) }, { cond: { colorsAtLeast: 3 }, eff: n(m[2]) - n(m[1]) }); });
  take(c, /[，；]?(?:問題類型)?擁有(\d)種顏色時又再提升（效果值：(\d+)）/, (m) => addExtra({ colorsAtLeast: n(m[1]) }, n(m[2])));
  take(c, /，?若(?:回答快|於\d+秒之內回答)則(?:又)?再(?:加重傷害|提升傷害|提升)（效果值：(\d+)）(?:（上限值：(\d+)）)?/, (m) => addExtra({ fastAnswer: true }, n(m[2] || m[1]))); // 上限值＝最快時的合計；假設都答得快
  take(c, /，?(?<!敵方)(?:種族)?若為([^，。；（]{1,8}?)時(?:又再提升|回復更多)（效果值：(\d+)）/, (m) => { const d = lastAS(); if (!d) return false; d.raceBonus = { races: m[1].split(/[或、]/), eff: n(m[2]) }; });
  take(c, /，?敵方若為(.)屬性時又再提升（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.special = { attrs: [m[1]], eff: n(m[2]) }; });
  take(c, /，?敵方若為([^屬，。；]{1,8})時(?:又再提升|再加重傷害)（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.raceSpecial = { races: m[1].split(/[或、]/), eff: n(m[2]) }; });
  take(c, /，?不論敵方人數多寡/, () => {});
  // 條件已被 markConds 抽走時剩下的「提升連擊傷害（效果值）」「又再提升（效果值）」→ 接到前一個 AS 效果
  take(c, /(?:提升連擊傷害|(?:又再|再)?(?:提升|加重)(?:連擊)?(?:傷害)?|回復更多)（效果值：(\d+)）/, (m) => { if (!c.cur) return false; return addExtra(c.cur, n(m[1])); });

  // 第四批：前面沒有傷害時，第一句「加重傷害（效果值：N）」就是 AS 傷害本身（後面的條件加成才接得上）
  take(c, /[，並]*加重傷害（效果值：(\d+)）/, (m) => { if (last(fx, "asDamage")) return false; fx.push(c.cur ? { type: "asDamage", target: "single", eff: 0, extra: [{ cond: c.cur, eff: n(m[1]) }] } : { type: "asDamage", target: "single", eff: n(m[1]), ...(lead ? { cond: lead } : {}) }); });
  // 第四批：固定值減傷（效果值>100 視為點數，同 asAllyBlock）、「N%以下時又再提升」的連續門檻
  take(c, /減輕全體隊友受到的全屬性傷害（效果值：(\d+)）/, (m) => { push(n(m[1]) > 100 ? { type: "asAllyBlock", value: n(m[1]), turns: 1 } : { type: "asPartyReduce", value: n(m[1]), stages: 1, cap: n(m[1]) }); });
  take(c, /，?(?:剩餘)?(?:HP在)?(\d+)[%％]以下時(?:又)?再?(?:更進一步|進一步|更加)?(?:提升|加重)(?:傷害)?（效果值：(\d+)）/, (m) => addExtra({ hpBelow: n(m[1]) }, n(m[2])));
  // 第四批：條件已被抽走（c.cur）的各種「加重／提升」寫法 → 接到前一個 AS 效果
  take(c, /(?:連擊|特效)?傷害(?:又再|再)?(?:進一步|更加)?(?:提升|加重)（效果值：(\d+)）|(?:又再|再|更)?(?:更加|進一步|更進一步)?(?:提升|加重)(?:給予敵人的)?(?:特效|連擊)?傷害（效果值：(\d+)）|(?:又再|再)?(?:更加|進一步|更進一步)提升(?:更多)?（效果值：(\d+)）|提升更多（效果值：(\d+)）|(?:又再|再)加重（效果值：(\d+)）/, (m) => { if (!c.cur) return false; return addExtra(c.cur, n(m[1] || m[2] || m[3] || m[4] || m[5])); });
  take(c, /(?:又再)?連續攻擊(\d+)次(?:，|並|且|再)*(?:加重|提升)(?:給予敵方的|連擊)?傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d || !c.cur) return false; d.hitsAlt = { cond: c.cur, hits: n(m[1]) }; (d.extra ||= []).push({ cond: c.cur, eff: n(m[2]) }); });
  take(c, /(?:又再)?連續攻擊(\d+)次(?:，且)?(?=\s|$)/, (m) => { const d = last(fx, "asDamage"); if (!d || !c.cur) return false; d.hitsAlt = { cond: c.cur, hits: n(m[1]) }; });
  take(c, /若處於複屬性封印・詛咒狀態則再加重連擊傷害（效果值：(\d+)）/, (m) => addExtra({ cursed: true }, n(m[1])));
  take(c, /(?:全體隊友獲得|賦予全體隊友)〈?阻隔傷害〉?的效果（效果值：(\d+)）/, (m) => { push({ type: "asAllyBlock", value: n(m[1]), turns: 1 }); });
  take(c, /(?:提升為|連續攻擊)(\d+)次(?:，|並|且|再)*加重(?:連擊)?傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d || !c.cur) return false; d.hitsAlt = { cond: c.cur, hits: n(m[1]) }; (d.extra ||= []).push({ cond: c.cur, eff: n(m[2]) }); });
  // 第四批：EX-AS 版的「賦予全體隊友回復、減輕全屬性傷害以及提升攻擊力」（EX-AS 的精靈用另一組數值；推測：只在隊伍有 EX 卡時才套用 EX 值）
  const VERBS = "((?:回復|減輕(?:全屬性)?傷害|提升攻擊力)(?:(?:[、，]|以及|及|和)(?:回復|減輕(?:全屬性)?傷害|提升攻擊力))*)";
  const VK = (s) => (s.match(/回復|減輕(?:全屬性)?傷害|提升攻擊力/g) || []).map((x) => x.replace("全屬性", "")); // 「減輕傷害」＝「減輕全屬性傷害」
  take(c, new RegExp("(?:賦予(?:全體隊友)?" + VERBS + "的效果(?:\\d+回合)?（效果值：([\\d、]+)(?:[，、]持續回合數：\\d+)?）(?:（持續回合數：\\d+）)?，?)?(?:若為EX-AS的?精靈則賦予|賦予EX-AS的全體隊友)" + VERBS + "的效果（效果值：([\\d、]+)）"), (m) => {
    const baseV = m[1] ? VK(m[1]) : [], bv = m[1] ? m[2].split("、").map(n) : [];
    const exK = VK(m[3]), ev = m[4].split("、").map(n);
    if (ev.length !== exK.length && !(baseV.length && ev.length === baseV.length)) return false; // 維基的 EX 數值個數對不上動詞數時不猜
    const exOf = (k) => (ev.length === exK.length ? ev[exK.indexOf(k)] : ev[baseV.indexOf(k)]);
    for (const k of [...new Set([...baseV, ...exK])]) { // 基礎有、EX 沒寫的動詞照基礎值（exBonus 0）
      const b0 = baseV.includes(k) ? bv[baseV.indexOf(k)] : 0, e0 = exOf(k) ?? b0;
      if (k === "回復") push({ type: "asHeal", pct: b0, exBonus: e0 - b0 });
      else if (k === "提升攻擊力") push({ type: "asTeamBuff", value: b0, exBonus: e0 - b0 });
      else push({ type: "asPartyReduce", value: b0, stages: 1, cap: Math.max(b0, e0), exValue: e0 });
    }
  });
  // 第七批：單獨的「賦予回復和減輕全屬性傷害的效果（效果值：a、b[、c][，持續回合數：t]）」＝依序的效果值；持續回合數當作每次 AS 都重新賦予（推測）
  take(c, new RegExp("賦予(?:全體隊友)?" + VERBS + "的效果(?:\\d+回合)?（效果值：([\\d、]+)(?:[，、]持續回合數：\\d+)?）(?:（持續回合數：\\d+）)?"), (m) => {
    const ks = VK(m[1]), vs = m[2].split("、").map(n);
    if (ks.length !== vs.length) return false;
    ks.forEach((k, i) => { if (k === "回復") push({ type: "asHeal", pct: vs[i] }); else if (k === "提升攻擊力") push({ type: "asTeamBuff", value: vs[i] }); else push({ type: "asPartyReduce", value: vs[i], stages: 1, cap: vs[i] }); });
  });
  take(c, /^(?:【持續回合數：[^】]*】|達成條件時，?)/, () => {});
  take(c, /，?(?:並)?使全體隊友(\d+)以下的全屬性傷害失效(?:\d+回合)?/, (m) => { push({ type: "asAllyBlock", value: n(m[1]), turns: 1 }); });
  // 自己的 HP 代價（推測：同 asTeamCost，只扣自己）
  take(c, /(?:使用|消耗)(?:自己的?)?MAXHP的(\d+)%，?/, (m) => { push({ type: "asSelfCost", pct: n(m[1]) }); });
  // 多次發動／全體化／貫穿：旗標，最後套到所有 asDamage
  // 第七批：累計承受傷害次數達 N 次時 → 貫穿防禦／阻隔傷害、AS 範圍轉為全體化（asDamage.condFlags，最後掛到傷害上）、賦予自己起死回生（asGuts self）。要在無條件的貫穿規則之前先抽走
  const condFl = [];
  take(c, /[，；]?(\d+)次以上[時則]，?(?:再)?(貫穿(?:防禦|阻隔傷害)(?:[、及]?(?:防禦|阻隔傷害))*|AS範圍轉為全體化|對象變為敵方全體|賦予自己起死回生效果（效果值：(\d+)）)/, (m) => {
    if (!/累計承受傷害次數/.test(text)) return false;
    const cond = { hitsTakenAtLeast: n(m[1]) };
    if (m[3]) { push({ type: "asGuts", pct: n(m[3]), turns: 1, self: true, cond }); return; }
    condFl.push({ cond, set: /全體/.test(m[2]) ? { target: "all" } : { ...(/防禦/.test(m[2]) ? { pierceIronwall: true } : {}), ...(/阻隔/.test(m[2]) ? { pierceBlock: true } : {}) } });
  });
  const flags = { all: false, times: 1, pierce: [] };
  take(c, /，?(?:並)?(?:連續\d+回合|\d+回合)?發動(\d+)次AS(?:\d+回合)?，?/, (m) => { flags.times *= n(m[1]); });
  take(c, /，?(?:並)?(?:將)?(?:AS範圍)?轉為全體化(?:\d+回合)?，?/, () => { flags.all = true; });
  take(c, /，?(?:並|且|再)?貫穿((?:鐵壁防禦|防禦|阻隔傷害|防護牆|多層防護|屬性免疫|屬性吸收)(?:[、及和與]?(?:鐵壁防禦|防禦|阻隔傷害|防護牆|多層防護|屬性免疫|屬性吸收))*)(?:\d+回合)?/, (m) => { flags.pierce.push(...m[1].split(/[、及和與]/).map((x) => (x === "鐵壁防禦" ? "防禦" : x))); }); // 第十二批：鐵壁防禦＝防禦（ironwall）
  // 有條件的加成（最後）
  take(c, R(COND + "[^（，。；]*?(?:再|又再)?(?:加重傷害|提升(?:連擊)?傷害|提升|回復更多)（效果值：(\\d+)）"), (m) => {
    const d = last(fx, ["asDamage", "asHeal", "asTeamBuff"]); if (!d) return false;
    (d.extra ||= []).push({ cond: condOf(m[0]), eff: n(m[m.length - 3]) });
  });
  // --- 2026-12-11 第三批：多段機制（簡單模型，見 engine.js 的 推測 註解）---
  take(c, /，?(\d+)連鎖時可連續攻擊(\d+)次且再加重傷害（效果值：(\d+)）|連續攻擊(\d+)次且再加重傷害（效果值：(\d+)）/, (m) => {
    const d = last(fx, "asDamage"); if (!d) return false;
    const cond = m[1] ? { chainAtLeast: n(m[1]) } : c.cur; if (!cond) return false;
    d.hitsAlt = { cond, hits: n(m[2] || m[4]) }; (d.extra ||= []).push({ cond, eff: n(m[3] || m[5]) });
  });
  // 第七批：敵方處於 X、Y 狀態時（任一成立）又再提升特效傷害；提升給予 盜取、屬性免疫以及挑釁 狀態敵人的特效傷害
  take(c, /[，且]*敵方處於([^，。；（）]+?)狀態時則?(?:又再|再)提升特效傷害（效果值：(\d+)）|提升給予([^，。；（）]+?)狀態敵人的特效傷害(?:\d+回合)?（效果值：(\d+)）/, (m) => {
    const sp = { states: (m[1] || m[3]).split(/[、以及]+/).filter(Boolean), eff: n(m[2] || m[4]) }, d = last(fx, "asDamage");
    if (d) (d.stateSpecial ||= []).push(sp); else push({ type: "asDamage", eff: 0, stateSpecial: [sp] });
  });
  take(c, /(?:提升|加重)給予(中毒|阻隔傷害)狀態(?:之)?敵人的特效傷害（效果值：(\d+)）/, (m) => {
    const sp = { state: m[1] === "中毒" ? "poison" : "block", eff: n(m[2]) }, d = last(fx, "asDamage");
    if (d) (d.stateSpecial ||= []).push(sp); else push({ type: "asDamage", eff: 0, stateSpecial: [sp] });
  });
  const tiersOf = (s) => [...s.matchAll(/(\d+)次以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])]);
  take(c, /依照累計承受傷害次數賦予增加連鎖數的效果（效果值：(\d+)((?:，\d+次以上：\d+)*)）/, (m) => { push({ type: "asChain", value: { byHitsTaken: [[0, n(m[1])], ...tiersOf(m[2])] } }); });
  take(c, /依照敵人的合計HP賦予增加連鎖數的效果（未滿(\d+)萬：(\d+)、\1萬以上：(\d+)）/, (m) => { push({ type: "asChain", value: { byEnemyHp: [[0, n(m[2])], [n(m[1]) * 1e4, n(m[3])]] } }); });
  take(c, /(?:使)?(?:全體隊友再?|僅自己|只有自己)對敵方的行動進行反擊(?:(\d+)回合)?（效果[值値]：(\d+)）/, (m) => { push({ type: "asCounter", who: /全體/.test(m[0]) ? "team" : "self", turns: m[1] ? n(m[1]) : 1, eff: n(m[2]) }); });
  take(c, /(?:(\d+)回合內，)?，?並?使遭受致命傷害的隊友精靈以(\d+)%HP狀態復活（僅限一次）/, (m) => { const k = last(fx, "asCounter"); push({ type: "asGuts", pct: n(m[2]), turns: m[1] ? n(m[1]) : k ? k.turns : 1 }); });
  // 防禦連鎖：只在遭到敵方連鎖封印／解除／減少時才有效果；引擎沒有這類敵方行動，不會觸發 → 只記錄
  take(c, /，?遭受敵方技能「連鎖數封印」、「連鎖數解除」、「減少連鎖」時(?:，?再)?(?:賦予增加連鎖數的效果（效果值：\d+）|增加連鎖數\d+次)?/, () => { c.note.push("防禦連鎖：遭到連鎖封印時才增加連鎖（引擎沒有這類敵方行動，不觸發）"); });
  take(c, /[，、]?(?:與)?賦予防禦連鎖(?:\d+回合)?/, () => {});
  take(c, /減輕全體隊友受到的(\d+)點全屬性傷害/, (m) => { push({ type: "asAllyBlock", value: n(m[1]), turns: 1 }); }); // 固定值減傷＝引擎的 subtract 模式（當回合）
  take(c, /，?隊伍中單屬性的精靈越多則再增加連擊數（效果值：(\d+)）（上限：5階段）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; (d.perCountHits ||= []).push({ who: { anyPure: true }, eff: n(m[1]) }); });
  take(c, /，?([^，。；（]{1,6}?)種族的精靈越多則又再提升（效果值：(\d+)）（上限：5階段）/, (m) => { const d = lastAS(); if (!d) return false; (d.perCount ||= []).push({ races: [m[1]], eff: n(m[2]) }); });
  take(c, /，?隊伍中種族數越多則又再提升（效果值：(\d+)）（上限：5階段）/, (m) => { const d = lastAS(); if (!d) return false; (d.perCount ||= []).push({ raceKinds: true, eff: n(m[1]) }); });
  take(c, /，?[「＜]純屬性：(.)[」＞]時又再提升（效果值：(\d+)）/, (m) => { const b = last(fx, "asTeamBuff"); if (!b) return false; b.whoBonus = { who: { pure: m[1] }, value: n(m[2]) }; });
  take(c, /任務中回答的問題類型的顏色數量為(\d+)種顏色以上時提升連擊傷害（效果值：(\d+)），(\d+)種顏色以上時又再提升（效果值：(\d+)）/, (m) => { addExtra({ counterAtLeast: { colorsTotal: n(m[1]) } }, n(m[2])); addExtra({ counterAtLeast: { colorsTotal: n(m[3]) } }, n(m[4])); });
  take(c, /，?答題攻擊所給予的累積追加傷害量達(\d+)萬以上時又再提升（效果值：(\d+)）/, (m) => addExtra({ counterAtLeast: { extraDmg: n(m[1]) * 1e4 } }, n(m[2])));
  take(c, R("給予(AT)屬性敵方(單體|全體)大量傷害（效果值：(\\d+)）"), (m) => { push({ type: "asDamage", target: T(m[2]), eff: n(m[3]), onlyAttr: { attrs: attrList(m[1]), except: false } }); });
  take(c, /(?:並)?賦予(?:敵方單體)?中毒效果(?:\d+回合)?（效果值：(\d+)，持續回合數：(\d+)）/, (m) => { push({ type: "asPoison", value: n(m[1]), turns: n(m[2]) }); });
  take(c, /賦予敵方單體全屬性弱化(?:\d+回合)?（效果值：(\d+)，持續回合數：(\d+)）/, (m) => { push({ type: "asWeaken", value: n(m[1]), turns: n(m[2]) }); });
  // 第十二批：指定屬性的弱化（雷、水屬性弱化／水光闇屬性弱化）；沒寫回合數時推測＝3（同旁邊的中毒回合）
  take(c, R("賦予敵方單體(AT)屬性弱化(?:效果)?（效果值：(\\d+)(?:，持續回合數：(\\d+))?）"), (m) => { push({ type: "asWeaken", value: n(m[2]), turns: m[3] ? n(m[3]) : 3, attrs: [...m[1].replace(/[、‧]/g, "")] }); });
  take(c, /依照裝備中的潛在結晶數回復全體隊友的HP（0個：(\d+)，1個：(\d+)，2個：(\d+)）/, (m) => { push({ type: "asHeal", pct: byC(m[1], m[2], m[3]) }); });
  take(c, /依照裝備中的潛在結晶減輕全體隊友的全屬性傷害（0個：(\d+)，1個以上：(\d+)）/, (m) => { push({ type: "asPartyReduce", value: byC(m[1], m[2], m[2]), stages: 1, cap: Math.max(n(m[1]), n(m[2])) }); });
  take(c, /依照連鎖數對敵方(單體|全體)進行連續攻擊（連擊數：(\d+)、傷害：(\d+)((?:、\d+ch以上：連擊數：\d+、傷害：\d+)*)）/, (m) => {
    const ts = [...m[4].matchAll(/(\d+)ch以上：連擊數：(\d+)、傷害：(\d+)/g)];
    push({ type: "asDamage", target: T(m[1]), eff: { byChain: [[0, n(m[3])], ...ts.map((x) => [n(x[1]), n(x[3])])] }, hits: { byChain: [[0, n(m[2])], ...ts.map((x) => [n(x[1]), n(x[2])])] } });
  });

  // --- 2026-12-11 第五批：種族隊友／種族精靈數（定義在 markConds 後面，這裡是前面沒接上時的第二輪）---
  // 「種族為X（以外）時／的精靈又再提升（效果值：N）」＝自己種族符合才加（對 asTeamBuff 是每位隊友各自的種族）
  take(c, new RegExp(`[，；]?(?:若)?種族為${RL}(以外)?(?:時|的精靈)?(?:又再提升|回復更多)（效果值：(\\d+)）`), (m) => { const d = lastAS(); if (!d) return false; d.raceBonus = { races: raceList(m[1]), eff: n(m[3]), ...(m[2] ? { except: true } : {}) }; });
  // 提升某種族的隊友攻擊力：who＝{ races }
  take(c, new RegExp(`提升(?:種族為)?${RL}(?:的全體隊友|隊友)(?:的)?攻擊力（效果值：(\\d+)）`), (m) => { push({ type: "asTeamBuff", value: n(m[2]), who: { races: raceList(m[1]) } }); });
  // 單獨一句「加重傷害（效果值：N）」（多半跟在轉全體化／貫穿後面）：沒有傷害就當作 AS 傷害
  take(c, /[，並]*加重傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (d && typeof d.eff === "number") { if (c.cur) (d.extra ||= []).push({ cond: c.cur, eff: n(m[1]) }); else d.eff += n(m[1]); } else fx.push(c.cur ? { type: "asDamage", target: "single", eff: 0, extra: [{ cond: c.cur, eff: n(m[1]) }] } : { type: "asDamage", target: "single", eff: n(m[1]) }); });
  // --- 第五批（續）---
  take(c, /[，並]*並?(?:依照給予敵方的傷害(?:回復HP|進行回復)|吸取敵人的HP)（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d) return false; d.lifesteal = n(m[1]); });
  take(c, /[，並]*並?減輕全屬性傷害(\d+)%/, (m) => { push({ type: "asPartyReduce", value: n(m[1]), stages: 1, cap: n(m[1]) }); });
  take(c, /給予敵方(單體|全體)(\d+)次連續攻擊（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[3]), hits: n(m[2]) }); });
  take(c, /對敵方(單體|全體)造成傷害（效果值：(\d+)）/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: n(m[2]) }); });
  take(c, /則?連續攻擊(\d+)次(?:，|並|且|再)*(?:加重|提升)(?:給予敵方的|連擊)?傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (!d || !c.cur) return false; d.hitsAlt = [].concat(d.hitsAlt || [], { cond: c.cur, hits: n(m[1]) }); (d.extra ||= []).push({ cond: c.cur, eff: n(m[2]) }); });
  take(c, R("提升(?:(AT)屬性)?(?:全體)?隊友攻擊力（效果值：(\\d+)）"), (m) => { push({ type: "asTeamBuff", value: n(m[2]), ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, /[，；]?自身處於詛咒(?:或|、)異常狀態時(?:又)?再?(?:提升|加重)(?:傷害)?（效果值：(\d+)）/, (m) => addExtra({ cursed: true }, n(m[1])));
  take(c, /[，；]?(?:問題類型)?擁有(\d)種顏色時追加回復（效果值：(\d+)）/, (m) => addExtra({ colorsAtLeast: n(m[1]) }, n(m[2]), ["asHeal"]));
  // --- 第五批（續二）---
  take(c, /[，；]?發動的AS數量為(\d+)個以上時(?:再|又再)?(?:提升|加重)(?:連擊|特效)?傷害（效果值：(\d+)）(?:，(\d+)個以上時(?:又)?再提升（效果值：(\d+)）)?/, (m) => { // 推測：「發動的AS數量」＝任務中答題攻擊發動次數（counters.asHits）
    if (addExtra({ counterAtLeast: { asHits: n(m[1]) } }, n(m[2])) === false) { push({ type: "asDamage", target: "single", eff: 0, extra: [{ cond: { counterAtLeast: { asHits: n(m[1]) } }, eff: n(m[2]) }] }); }
    if (m[3]) addExtra({ counterAtLeast: { asHits: n(m[3]) } }, n(m[4]));
  });
  take(c, /[，；]?發動的AS數量為(\d+)個以上時(?:再|又再)?提升（效果值：(\d+)），(\d+)個以上時(?:又)?再提升（效果值：(\d+)）/, (m) => { addExtra({ counterAtLeast: { asHits: n(m[1]) } }, n(m[2])); addExtra({ counterAtLeast: { asHits: n(m[3]) } }, n(m[4])); });
  take(c, /[，；]?回答時間越快(?:效果值)?又再提升（效果值：(\d+)）（上限：(\d+)階段）/, (m) => addExtra({ fastAnswer: true }, n(m[1]) * n(m[2]))); // 推測：同「若回答快」＝預設都答得快，取最大階段（效果值×階段數）
  take(c, /[，；]?若處於詛咒(?:或異常)?狀態時(?:又)?再(?:加重|提升)(?:傷害)?（效果值：(\d+)）/, (m) => addExtra({ cursed: true }, n(m[1])));
  take(c, /[，。；]?減輕(\d+)點全屬性傷害/, (m) => { push({ type: "asAllyBlock", value: n(m[1]), turns: 1 }); }); // 固定值減傷：同「減輕全體隊友受到的N點全屬性傷害」
  take(c, /隊伍中(?:單屬性|純屬性)(?:的)?精靈(?:數)?越多(?:，則|則|，|時)?(?:效果值)?(?:更加|又再|再)?(?:提升|加重|增加)?(?:越多|更多)?(?:特效|連擊)?(?:傷害)?(?:回復更多)?（效果值：(\d+)）(?:（上限：\d+階段）)?/, (m) => { const d = fx[fx.length - 1]; if (!d || !["asDamage", "asHeal", "asTeamBuff", "asChain"].includes(d.type)) return false; (d.perCount ||= []).push({ who: { anyPure: true }, eff: n(m[1]) }); });
  // 單獨一句「提升傷害（效果值：N）」：前面有條件（N連鎖時…）就是條件加成，否則當作 AS 傷害本身
  take(c, /(?:又再|再)?提升傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "asDamage"); if (d && c.cur && !d.cond) { (d.extra ||= []).push({ cond: c.cur, eff: n(m[1]) }); return; } if (d && !c.cur) return false; push({ type: "asDamage", target: "single", eff: n(m[1]) }); });
  // --- 第五批（續三）---
  take(c, /任務中回答的問題類型的顏色數量為(\d+)種顏色以上時(?:再|又再)?提升(?:連擊)?傷害（效果值：(\d+)），(\d+)種顏色以上時又再提升（效果值：(\d+)）/, (m) => {
    const ex = [{ cond: { counterAtLeast: { colorsTotal: n(m[1]) } }, eff: n(m[2]) }, { cond: { counterAtLeast: { colorsTotal: n(m[3]) } }, eff: n(m[4]) }];
    const d = last(fx, "asDamage"); if (d) (d.extra ||= []).push(...ex); else push({ type: "asDamage", target: "single", eff: 0, extra: ex });
  });
  take(c, /任務中回答的問題類型的顏色數量為(\d+)種顏色以上時(?:又再|再)提升(?:連擊)?傷害（效果值：(\d+)）/, (m) => addExtra({ counterAtLeast: { colorsTotal: n(m[1]) } }, n(m[2])));
  take(c, /[，；](\d+)次以上時又再加重（效果值：(\d+)）/, (m) => { if (!/累計承受傷害次數/.test(text)) return false; return addExtra({ hitsTakenAtLeast: n(m[1]) }, n(m[2])); });
  take(c, /[，。]?(?:並)?再?增加連鎖數(\d+)次/, (m) => { push({ type: "asChain", value: n(m[1]) }); });
  take(c, /減輕全體隊友的全屬性傷害（效果值：(\d+)，若為隊長時：(\d+)）/, (m) => { push({ type: "asPartyReduce", value: n(m[1]), stages: 1, cap: Math.max(n(m[1]), n(m[2])), leaderValue: n(m[2]) }); });
  // --- 第七批：依照連鎖數的分段，其他動詞（減傷／連鎖／阻隔／分散／特效／回復／攻擊力／連擊數＆傷害）---
  // 分段值是各檔的合計值（同既有的 byChain）；依其他計數的版本由 parseAS 外層換字後借用（byCtr）
  const chTiers = (a, rest) => [[0, n(a)], ...[...(rest || "").matchAll(/(\d+)ch以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
  take(c, /依照連鎖(?:數|時)，?([^（。；，]*?)（(?:效果值：)?(\d+)((?:[，、]\d+ch以上：\d+)*)）/, (m) => {
    const v = m[1], tiers = chTiers(m[2], m[3]); let g;
    if (/^(?:賦予)?減輕(?:全體隊友的?)?全屬性傷害(?:的效果)?$/.test(v)) push({ type: "asPartyReduce", value: { byChain: tiers }, stages: 1, cap: Math.max(...tiers.map((t) => t[1])) });
    else if (v === "賦予增加連鎖數的效果") push({ type: "asChain", value: { byChain: tiers } });
    else if (v === "賦予全體隊友阻隔傷害的效果") push({ type: "asAllyBlock", value: { byChain: tiers }, turns: 1 });
    else if (v === "對敵方全體發動分散攻擊") push({ type: "asDamage", target: "spread", eff: { byChain: tiers } });
    else if ((g = v.match(R("^(?:對|給予|提升給予|提升對)(?:(AT)屬性(以外)?的?)?敵方(單體|全體)(?:的)?(?:發動|進行)?特效(?:(\\d+)連擊|傷害)?$")))) push({ type: "asDamage", target: T(g[3]), eff: { byChain: tiers }, ...(g[1] ? { onlyAttr: { attrs: attrList(g[1]), except: !!g[2] } } : {}), ...(g[4] ? { hits: n(g[4]) } : {}) });
    else if ((g = v.match(/^(?:提升給予敵方(單體|全體)的傷害|連續攻擊敵方(單體|全體)(\d+)次|對敵方(單體|全體)發動(\d+)次連續攻擊)$/))) push({ type: "asDamage", target: T(g[1] || g[2] || g[4]), eff: { byChain: tiers }, ...(g[3] || g[5] ? { hits: n(g[3] || g[5]) } : {}) });
    else if ((g = v.match(R("^回復(?:(AT)屬性|全屬性)?(?:全體)?隊友(?:的HP)?$")))) push({ type: "asHeal", pct: { byChain: tiers }, ...(g[1] ? { filter: { attrs: attrList(g[1]) } } : {}) });
    else if ((g = v.match(R("^提升?(?:(AT)屬性|全屬性)?(?:全體)?隊友的攻擊力$")))) push({ type: "asTeamBuff", value: { byChain: tiers }, ...(g[1] ? { filter: { attrs: attrList(g[1]) } } : {}) });
    else return false;
  });
  take(c, /依照連鎖數，?(?:(?:對|給予)?敵方(單體|全體)(?:進行|發動)?連續攻擊|連續攻擊敵方(單體|全體)?)（連擊數：(\d+)次?、傷害：(\d+)((?:[，、]\d+ch以上：連擊數：\d+次?、傷害：\d+)*)）/, (m) => {
    const ts = [...m[5].matchAll(/(\d+)ch以上：連擊數：(\d+)次?、傷害：(\d+)/g)];
    push({ type: "asDamage", target: T(m[1] || m[2] || "單體"), eff: { byChain: [[0, n(m[4])], ...ts.map((x) => [n(x[1]), n(x[3])])] }, hits: { byChain: [[0, n(m[3])], ...ts.map((x) => [n(x[1]), n(x[2])])] } });
  });
  take(c, /回復全體隊友的HP並提升攻擊力（效果值：(\d+)、(\d+)）/, (m) => { push({ type: "asHeal", pct: n(m[1]) }); push({ type: "asTeamBuff", value: n(m[2]) }); });
  take(c, /，?(?:並)?減輕(?:全體隊友(?:受到)?的)?全屬性傷害（效果值：(\d+)）/, (m) => { push({ type: "asPartyReduce", value: n(m[1]), stages: 1, cap: n(m[1]) }); });
  take(c, /減輕全體隊友的全屬性傷害(?=，隊伍中)/, () => { push({ type: "asPartyReduce", value: 0, stages: 1, cap: 0 }); }); // 數值全由「越多則減輕更多」的 perCount 提供
  // 基礎能力數值提升狀態（反轉屬性的倍率>1）時：連擊數＆傷害變化、對象轉為全體
  take(c, /對敵方(單體|全體)進行連續攻擊（連擊數：(\d+)[、，]傷害：(\d+)）（基礎能力數值在提升(?:狀態或強化反轉)?狀態時連擊數：(\d+)[，、]傷害：(\d+)）/, (m) => {
    const cond = { baseUp: true };
    push({ type: "asDamage", target: T(m[1]), eff: n(m[3]), hits: n(m[2]), hitsAlt: { cond, hits: n(m[4]) }, extra: [{ cond, eff: n(m[5]) - n(m[3]) }] });
  });
  take(c, /[。，]?處於提升基礎能力數值或強化反轉狀態時對象轉為敵方全體/, () => { condFl.push({ cond: { baseUp: true }, set: { target: "all" } }); });
  // AS 的能力數值提升（累加到上限；引擎沿用 SS 的 statUp）
  take(c, /(?:(若為隊長時)，)?(?:賦予|提升)全體隊友(?:的能力數值（攻擊力：(\d+)、HP：(\d+)）（上限值：(\d+)）|提升能力數值的效果（攻擊力＆HP：(\d+)，上限值：(\d+)）|(\d+)攻擊力和HP（上限值：(\d+)）|提昇HP能力數值的效果（效果值：(\d+)）（上限值：(\d+)）)/, (m) => {
    const [atk, hp, cap] = m[2] ? [n(m[2]), n(m[3]), n(m[4])] : m[5] ? [n(m[5]), n(m[5]), n(m[6])] : m[7] ? [n(m[7]), n(m[7]), n(m[8])] : [0, n(m[9]), n(m[10])];
    push({ type: "asStatUp", atk, hp, cap, ...(m[1] ? { cond: { leader: true } } : {}) });
  });
  // 問題類型的顏色數／潛在結晶數 → 數值分段
  take(c, R("問題類型擁有2種(?:或|、)3種顏色時，?可?(?:回復(?:(AT)屬性|全體)隊友(?:的HP)?|給予(AT)屬性敵方(單體|全體)特效傷害)（效果值：(\\d+)、(\\d+)）"), (m) => {
    const v = { byColors: [[2, n(m[4])], [3, n(m[5])]] }, cond = { colorsAtLeast: 2 };
    if (m[3]) push({ type: "asDamage", target: T(m[3]), eff: v, cond, onlyAttr: { attrs: attrList(m[2]), except: false } });
    else push({ type: "asHeal", pct: v, cond, ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) });
  });
  take(c, R("依照問題類型的顏色數回復(?:(AT)屬性)?(?:全體)?隊友的HP（1種顏色效果值：(\\d+)）（2種顏色以上效果值：(\\d+)）"), (m) => { push({ type: "asHeal", pct: { byColors: [[1, n(m[2])], [2, n(m[3])]] }, ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  take(c, R("依照裝備中的潛在結晶數回復(?:(AT)屬性)?(?:全體)?隊友的HP（0個：(\\d+)，1個：(\\d+)）"), (m) => { push({ type: "asHeal", pct: { byCrystals: [n(m[2]), n(m[3])] }, ...(m[1] ? { filter: { attrs: attrList(m[1]) } } : {}) }); });
  // 回答越快（沿用既有「若回答快則又再提升」的寫法：條件 fastAnswer、效果值照寫；引擎預設假設答得快）
  take(c, /，?回答越快越提升（效果值：(\d+)）/, (m) => addExtra({ fastAnswer: true }, n(m[1])));
  take(c, /，?回答時間越快則回復更多（效果值：(\d+)）/, (m) => addExtra({ fastAnswer: true }, n(m[1]), ["asHeal"]));
  take(c, /，?回答時間越快又再(?:減輕|提升)（效果值：(\d+)）/, (m) => { const d = last(fx, "asPartyReduce"); if (!d) return false; (d.extra ||= []).push({ cond: { fastAnswer: true }, eff: n(m[1]) }); d.cap += n(m[1]); });
  take(c, /，?若處於異常狀態，?又再提升（效果值：(\d+)）/, (m) => addExtra({ abnormal: true }, n(m[1]), ["asDamage"]));
  // 隊友造成的自傷（消耗 MAXHP）上限
  take(c, /[，、]?(?:並且?|且)?(?:從隊友受到|將來自隊友)的傷害變化為(?:固定(\d+)傷害|(\d+)%的比例傷害)（低於\d+%?傷害時無變化）/, (m) => {
    const cap = m[1] ? { capFixed: n(m[1]) } : { capRatio: n(m[2]) };
    for (const f of fx) if (f.type === "asTeamCost" || f.type === "asSelfCost" || (f.type === "asDamage" && f.drain)) Object.assign(f, cap);
    push({ type: "asAllyDmgCap", ...cap });
  });
  // 依照敵人的合計 HP 賦予增加連鎖數
  take(c, /依照敵人的合計HP賦予增加連鎖數的效果（未滿(\d+)萬：(\d+)，\d+萬以上：(\d+)）/, (m) => { push({ type: "asChain", value: { byEnemyHp: [[0, n(m[2])], [n(m[1]) * 1e4, n(m[3])]] } }); });
  // --- 第七批：「隊伍中 X 越多 …（效果值：A[、B]）」的其他寫法（含減輕、兩個效果值）→ perCount（每多一隻／一種＋N，最多 5；推測）---
  // 兩個值：連擊數＋連擊傷害（…再提升連擊數，加重連擊傷害）→ perCountHits／perCount；其餘兩個值＝最後兩個效果依序（回復＋攻擊力、減輕＋回復…）
  take(c, /，?(?:再)?(?:依照)?(?<!擁有複屬性的精靈又再(?:依照)?)隊伍中(?:的)?(單屬性|純屬性|精靈持有的屬性|持有的屬性|包含的屬性|種族數|[「＜][^」＞]+[」＞](?:與[「＜][^」＞]+[」＞])?)(?:的?精靈)?(?:數)?(?:越多|愈多)([^（。；]*?)（效果值：(\d+)(?:、(\d+))?）(?:（上限：\d+階段）)?/, (m) => {
    const who = /屬性$/.test(m[1]) ? (/單|純/.test(m[1]) ? { who: { anyPure: true } } : { attrs: true }) : m[1] === "種族數" ? { raceKinds: true } : { who: parseWho(m[1].split("與")[0]) };
    const pool = fx.filter((f) => ["asDamage", "asHeal", "asTeamBuff", "asPartyReduce"].includes(f.type));
    if (!pool.length || (who.who === null)) return false;
    const add = (f, eff) => { (f.perCount ||= []).push({ ...who, eff }); if (f.type === "asPartyReduce") f.cap += 5 * eff; };
    if (m[4] != null && /連擊數/.test(m[2])) { const d = last(fx, "asDamage"); if (!d) return false; (d.perCountHits ||= []).push({ ...who, eff: n(m[3]) }); add(d, n(m[4])); }
    else if (m[4] != null) { if (pool.length < 2) return false; add(pool.at(-2), n(m[3])); add(pool.at(-1), n(m[4])); }
    else add(/減輕/.test(m[2] + m[0]) ? last(fx, "asPartyReduce") || pool.at(-1) : pool.at(-1), n(m[3]));
  });
  if (condFl.length) { let ds = fx.filter((f) => f.type === "asDamage"); if (!ds.length) { ds = [{ type: "asDamage", target: "single", eff: 0 }]; fx.push(ds[0]); } ds.forEach((d) => { d.condFlags = condFl; }); }
  raceResolve();
  if (flags.all || flags.pierce.length || flags.times > 1) {
    let ds = fx.filter((f) => f.type === "asDamage");
    if (!ds.length) { ds = [{ type: "asDamage", target: "single", eff: 0 }]; fx.push(ds[0]); }
    for (const d of ds) {
      if (flags.all) d.target = "all";
      if (flags.pierce.includes("防禦")) d.pierceIronwall = true;
      if (flags.pierce.includes("阻隔傷害")) d.pierceBlock = true;
      if (flags.pierce.some((w) => /防護牆|多層防護/.test(w))) d.pierceBarrier = true;
    }
    if (flags.times > 1) fx.push({ type: "asRepeat", times: flags.times });
  }
  // 第七批：分段規則（tierParse）已經把「（效果值：A，Nch以上：B）」收成 extra，剩下孤立的「依照連鎖數／根據連鎖數」前導字只是引子
  if (fx.some((f) => (f.extra || []).some((x) => x.cond?.chainAtLeast != null))) c.rest = c.rest.replace(/(?<=\s|^)(?:依照|根據)連鎖數，?(?=\s|$)/g, " ");
  asRound9post(c, text);
  asRound11post(c, text);
  panelTurns(c);
  asChainStages(c);
  asRound12post(c);
  // 並提升傷害N回合（效果值：V）：推測＝這次 AS 的效果值 +V（持續回合不另外模擬）
  take(c, /並提升傷害(\d+)回合（效果值：(\d+)）/, (m) => { const d = last(c.fx, "asDamage"); if (!d) return false; d.eff = (d.eff || 0) + n(m[2]); });
  for (const re of NOOP) c.rest = c.rest.replace(re, " ");
  return finish(c);
}

// ---------- 第七批：依照「次數／數量」分段（效果值：A，T次以上：B…）----------
// 做法：整句把計數詞換成「連鎖數」、「N次以上」換成「Nch以上」，借用既有的連鎖分段規則解析，再把 byChain 改成 byCtr（引擎用 ctx.ctr 取計數）。
// 只在原句解析不完整、而且換字後剩下的未解析比較少時才採用，所以原本完整的句子不受影響。
const CTR7 = [
  [/依照(?:使用特殊技能的次數|特殊技能的使用次數)/, () => "ssUsed"],
  [/依照隊友獲得狀態圖示的次數/, () => "statusIcons"],
  [/依照(?:反轉主[、‧，]複屬性的次數|主、複屬性反轉的次數)/, () => "revCount"],
  [/依照累計承受傷害次數/, () => "hitsTaken"],
  [/依照答題攻擊給予敵(?:人|方)傷害的次數/, () => "asHits"],
  [/依照回答([^，。（]+?)(?:類別|類型)的次數/, (m) => "cat:" + m[1].split(/[、，‧]/).join("|")],
];
const mapCtr = (v, k) => (Array.isArray(v) ? v.map((x) => mapCtr(x, k)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([a, b]) => (a === "byChain" ? ["byCtr", { k, table: b }] : a === "chainAtLeast" ? ["ctrAtLeast", { k, n: b }] : [a, mapCtr(b, k)]))) : v);
export function parseAS(info) {
  const text = clean(info);
  let base = parseAS0(info);
  if (!text || base.status === "full") return base;
  const bt = /\]$/.test(text) ? brk11(text) : text; // 第十一批：舊式方括號多值（沒更好就維持原解析）
  if (bt !== text) { const r = parseAS0(bt); if (r.status === "full" || r.rest.length < base.rest.length) base = r; if (base.status === "full") return base; }
  const keep = [], segFx = [], segRest = [];
  for (const s of text.split(/(?<=。)/)) {
    const hits = CTR7.map(([re, key]) => { const m = s.match(re); return m && { re, k: key(m) }; }).filter(Boolean);
    if (hits.length !== 1 || /連鎖數|\dch以上|連鎖時/.test(s) || !/\d+次以上：/.test(s)) { keep.push(s); continue; }
    const sub = s.replace(hits[0].re, "依照連鎖數").replace(/(\d+)次以上：/g, "$1ch以上：").replace(/(\d+)次以上(?=\d)/g, "$1ch以上：").replace(/(\d)%(?=[，、）])/g, "$1").replace(/[，、](?=\d+ch以上)/g, "，");
    const r0 = parseAS0(s), r1 = parseAS0(sub);
    if (r0.status !== "full" && r1.rest.length < r0.rest.length && r1.fx.length) { segFx.push(...mapCtr(r1.fx, hits[0].k)); if (r1.rest) segRest.push(r1.rest); } else keep.push(s);
  }
  if (!segFx.length) return base;
  const r = parseAS0(keep.join(""));
  const fx = [...segFx, ...r.fx], rest = [...segRest, r.rest].filter(Boolean).join(" ｜ ");
  return { fx, status: rest ? "partial" : "full", rest, note: r.note };
}

// ---------- EX-AS ----------
// L（EX 條件達成）時對 AS2 的追加效果。回傳 { fx, turns, status, rest }：
//   turns＝數字（進 L 後幾回合）或 "L"（達成條件時＝L 中一直有效）。
//   修飾 AS 的：exAll（全體化）、exEff（加重傷害，可帶 extra 條件）、exPierce（貫穿）、exMulti（發動 N 次）；
//   其他（連鎖、減傷、阻隔、強化攻擊…）沿用 AS 的效果型別，引擎在 EX 有效時一起套用。
// shortcut: 依說明實作，沒有實測（帳號沒有 EX-AS 卡）；有實戰資料再校正。
export function parseEX(info) {
  let text = clean(info);
  if (!text) return { fx: [], status: "none", rest: "", turns: 1 };
  let turns = null, m;
  if ((m = text.match(/^【持續回合數：(?:(\d+)回合|(達成條件時))】/))) { turns = m[1] ? n(m[1]) : "L"; text = text.slice(m[0].length); }
  if (/^達成條件時，?/.test(text)) { turns ??= "L"; text = text.replace(/^達成條件時，?/, ""); }
  if (turns == null && (m = text.match(/連續(\d+)回合|(\d+)回合/))) turns = n(m[1] || m[2]);
  text = text.replace(/(\d+)回合（(效果值|上限值)/g, "（$2"); // 「攻擊力4回合（效果值」：回合數就是 EX 的持續回合
  text = stagePre(text);
  const c = makeCtx(text);
  const fx = c.fx;
  const eff = () => last(fx, "exEff") || (fx.push({ type: "exEff", eff: 0 }), fx[fx.length - 1]);
  // 第十一批：累計承受傷害次數／顏色總數達標後才貫穿、全體化（cond 掛在 exAll／exPierce，引擎 asOf 依條件過濾；原本被當成無條件）
  take(c, /[，；。]?(\d+)(次|種顏色)以上[時則]{1,2}，?(?:再|又再)?(?:賦予)?((?:貫穿(?:防禦|阻隔傷害|屬性吸收|屬性免疫|防護牆|多層防[護禦])(?:[、・‧及和與]?(?:防禦|阻隔傷害|屬性吸收|屬性免疫|防護牆|多層防[護禦]))*)|(?:AS範圍轉為)?全體化)(?:的效果)?/, (x) => {
    const cond = x[2] === "次" ? (/累計承受傷害次數/.test(text) ? { hitsTakenAtLeast: n(x[1]) } : null) : { counterAtLeast: { colorsTotal: n(x[1]) } };
    if (!cond) return false;
    if (/全體化$/.test(x[3])) fx.push({ type: "exAll", cond });
    else fx.push({ type: "exPierce", what: x[3].replace(/^貫穿/, "").split(/[、・‧及和與]/).filter(Boolean).map((w) => w.replace("多層防禦", "多層防護")), cond });
  });
  take(c, /，?(?:將)?AS範圍轉為全體化(?:\d+回合)?/, () => { fx.push({ type: "exAll" }); });
  take(c, /[，。]?(?:且|並)?貫穿((?:鐵壁防禦|防禦|阻隔傷害|屬性吸收|屬性免疫|防護牆|多層防護)(?:[、及和與]?(?:鐵壁防禦|防禦|阻隔傷害|屬性吸收|屬性免疫|防護牆|多層防護))*)(?:\d+回合)?/, (x) => { fx.push({ type: "exPierce", what: x[1].split(/[、及和與]/).filter(Boolean).map((w) => (w === "鐵壁防禦" ? "防禦" : w)) }); });
  take(c, /[，。]?(?:連續\d+回合|\d+回合)?發動(\d+)次AS/, (x) => { fx.push({ type: "exMulti", times: n(x[1]) }); });
  take(c, /，?消耗(\d+)連鎖時(?:則)?又?再加重(?:傷害)?（效果值：(\d+)）/, (x) => { (eff().extra ||= []).push({ cond: { consumeChain: n(x[1]) }, eff: n(x[2]) }); });
  take(c, /[，；]?(?<!消耗)(\d+)連鎖(?:以上)?時(?:則)?又?再?加重(?:傷害)?（效果值：(\d+)）/, (x) => { (eff().extra ||= []).push({ cond: { chainAtLeast: n(x[1]) }, eff: n(x[2]) }); });
  take(c, /，?(?:剩餘)?HP(?:在)?(\d+)%以(上|下)時(?:則)?又?再?加重(?:傷害)?（效果值：(\d+)）/, (x) => { (eff().extra ||= []).push({ cond: x[2] === "上" ? { hpAbove: n(x[1]) } : { hpBelow: n(x[1]) }, eff: n(x[3]) }); });
  take(c, /[，。]?並?加重傷害（效果值：(\d+)）/, (x) => { eff().eff += n(x[1]); });
  take(c, /[，。]?(?:再|並)?(?:增加連鎖數(\d+)次|賦予連鎖數加(\d+)的效果|賦予增加連鎖數的效果（效果值：(\d+)）)(?:\d+回合)?/, (x) => { fx.push({ type: "asChain", value: n(x[1] || x[2] || x[3]) }); });
  take(c, /[，。]?(?:並)?減輕(\d+)%全屬性傷害(?:\d+回合)?/, (x) => { fx.push({ type: "asPartyReduce", value: n(x[1]), stages: 1, cap: n(x[1]) }); });
  take(c, /[，。]?(?:並)?減輕全體隊友的全屬性傷害（效果值：(\d+)）/, (x) => { fx.push({ type: "asPartyReduce", value: n(x[1]), stages: 1, cap: n(x[1]) }); });
  take(c, /[，。]?(?:並)?使全體隊友(\d+)以下的全屬性傷害失效(?:\d+回合)?/, (x) => { fx.push({ type: "asAllyBlock", value: n(x[1]), turns: 1 }); });
  take(c, /[，。]?(?:並)?賦予(?:全體隊友)?〈?阻隔傷害〉?的效果（效果值：(\d+)）(?:\d+回合)?/, (x) => { fx.push({ type: "asAllyBlock", value: n(x[1]), turns: 1 }); });
  // 防禦連鎖：連鎖不會被敵方技能清除（引擎沒有連鎖封印，只記錄）
  take(c, /[，。]?(?:與)?賦予防禦連鎖(?:\d+回合)?(?:，遭受敵方技能[^。]*?時(?:可以)?(?:防禦|使其無效)(?:\d+次)?)?/, () => { c.note.push("防禦連鎖（未模擬敵方連鎖封印）"); });
  take(c, /(?<=^|[，。\s])(?:連續)?\d+回合(?=$|[，。\s])/, () => {});
  // 其餘先照 AS 句型、再照 SS 句型解析；SS 句型的效果在 EX 發動時套用一次（exOnce）
  const join = (t) => t.replace(/\s*[｜]\s*/g, "，").replace(/\s+/g, "，").replace(/[，。]+/g, "，").replace(/^，|，$/g, "");
  const restText = join(c.rest);
  c.rest = "";
  if (restText && !FILLER.test(restText)) {
    const r = parseAS(restText);
    fx.push(...r.fx);
    c.note.push(...(r.note || []));
    if (r.rest) {
      const s = parseSS(join(r.rest));
      fx.push(...s.fx.map((f) => ({ ...f, exOnce: true })));
      c.note.push(...(s.note || []));
      c.rest = s.rest;
    }
  }
  asChainStages(c);
  const out = finish(c);
  return { ...out, turns: turns ?? 1 };
}

// ---------- 精靈大結晶 ----------
// 技能：沒有施放精靈，效果值當成「傷害量」（非 ATK%）；固定傷害不吃屬性倍率以外的加成並貫穿。
// shortcut: 依說明實作（推測，QUESTIONS Q8），沒有實測；其餘句型交給 parseSS。
export function parseBig(info) {
  const text = clean(info);
  if (!text) return { fx: [], status: "none", rest: "" };
  const c = makeCtx(text);
  const fx = c.fx;
  const PIERCE = /，?並且貫穿((?:防禦|阻隔傷害|防護牆|多層防護|屬性免疫|屬性吸收)[、]?)+/;
  take(c, R("給予(敵我雙方|鄰近於隨機敵方單體的敵人|敵方)(全體|單體)?(AT)屬性(固定)?傷害（效果值：(\\d+)）"), (m) => {
    fx.push({ type: "bigDamage", target: m[1] === "敵方" ? T(m[2]) : m[1] === "敵我雙方" ? "both" : "neighbors", attrs: attrList(m[3]), value: n(m[5]), fixed: !!m[4] });
  });
  take(c, PIERCE, () => { const d = last(fx, "bigDamage"); if (!d) return false; d.pierce = true; });
  take(c, R("，?並給予使用鐵壁的(.)屬性敵人固定傷害（效果值：(\\d+)）"), (m) => { fx.push({ type: "bigDamage", target: "ironwall", attrs: [m[1]], value: n(m[2]), fixed: true, pierce: true }); });
  take(c, R("對敵方全體發動(AT)屬性的(\\d+)連擊（效果值：(\\d+)）"), (m) => { fx.push({ type: "bigDamage", target: "all", attrs: attrList(m[1]), value: n(m[3]), hits: n(m[2]) }); });
  take(c, /，?再增加連鎖數(\d+)次/, (m) => { fx.push({ type: "chainAdd", value: n(m[1]) }); });
  // 第四批：我方狀態類（推測：鐵壁‧極＝受到的攻擊全部無效；兩側之精靈＝隊伍最左與最右）
  take(c, /賦予(全體隊友|隊伍裡兩側之精靈)「鐵壁‧極」的效果(\d+)回合（效果發動中無法行動）/, (m) => { fx.push({ type: "allyBlock", value: 1e12, turns: n(m[2]) }, { type: "selfSeal", turns: n(m[2]), ...(m[1] === "全體隊友" ? { team: true } : { ends: true }) }); });
  take(c, /賦予全體隊友〈阻隔傷害〉的效果(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "allyBlock", value: n(m[2]), turns: n(m[1]), mode: "subtract" }); });
  take(c, /(\d+)回合內隊友精靈受到毒傷害時，賦予其傷害量(\d+)倍的回復效果/, (m) => { fx.push({ type: "poisonHeal", turns: n(m[1]), mult: n(m[2]) }); });
  take(c, /賦予全體隊友消除技能充填失效的效果(\d+)回合/, (m) => { fx.push({ type: "dischargeGuard", turns: n(m[1]) }); });
  // 第十批：「強制前進」＝隊伍自動前進／跳關，維基沒有任何傷害、HP、充填數值；NOOP（不建模：推測只是跳過一波，不改變我方傷害／HP／充填）。note 留下原因
  take(c, /使全體隊友「強制前進」(\d+)回合/, (m) => { fx.push({ type: "note", noop: true, why: `強制前進 ${m[1]} 回合：只讓隊伍前進（跳過一波；推測），沒有傷害／HP／充填數值，不建模` }); });
  take(c, /，?每次發動效果值提升(\d+)倍（上限：(\d+)階段）/, (m) => { const d = last(fx, "bigDamage"); if (!d) return false; d.staged = { mult: n(m[1]), stages: n(m[2]) }; });
  take(c, /，?依照大結晶問題類型出現為止的累積回復量再加重傷害（上限值：(\d+)萬回復(\d+)）（大結晶問題類型出現時無法累計）/, (m) => { const d = last(fx, "bigDamage"); if (!d) return false; d.byHealed = { cap: n(m[1]) * 1e4, max: n(m[2]) }; });
  take(c, /，?再依照連擊數增加連鎖數/, () => { const d = last(fx, "bigDamage"); if (!d) return false; fx.push({ type: "chainAdd", value: d.hits || 1 }); });
  const restText = c.rest.replace(/\s+/g, "，").replace(/，+/g, "，").replace(/^，|，$/g, "");
  c.rest = "";
  if (restText && !FILLER.test(restText)) { const s = parseSS(restText); fx.push(...s.fx); c.rest = s.rest; c.note.push(...(s.note || [])); }
  return finish(c);
}
// 大結晶出現條件 → { counter, n, colors? }；認不出來回傳 null（不會發動）
export function parseBigCond(text) {
  const t = clean(text);
  let m;
  if ((m = t.match(/(?:【問答正確】|「?在\d+秒內正確答題」?)達成(\d+)次|達成「正確答題(\d+)次」/))) return { counter: "answers", n: n(m[1] || m[2]) };
  if ((m = t.match(/正確回答(\d)色以上的問題類型[】」]達成(\d+)次/))) return { counter: "ansColors" + m[1], n: n(m[2]) };
  if ((m = t.match(/受到[^」】]*傷害[」】]達成(\d+)次|隊友精靈受到傷害合計(\d+)次|隊友精靈受到敵方攻擊傷害」達成(\d+)次/))) return { counter: "hitsTaken", n: n(m[1] || m[2] || m[3]) };
  if ((m = t.match(/發動[^達]*?[』〉」]其中一項」達成(\d+)次|達成發動技能「[^」]+」(?:與「[^」]+」合計)?(\d+)次|達成(\d+)次「隊友發動特殊技能/))) return { counter: "ssUsed", n: n(m[1] || m[2] || m[3]) };
  return null;
}

function finish(c) {
  const rest = c.rest.split(/\s+/).map((s) => s.replace(TRIM, "")).filter((s) => s && !FILLER.test(s));
  const status = !c.fx.length && rest.length ? "none" : rest.length ? "partial" : "full";
  return { fx: c.fx, status, rest: rest.join(" ｜ "), note: c.note };
}

// ---------- 第八批：特殊技能剩餘片語（維基原文；推測處標「推測」）----------
// 在 parseSS 最後（NOOP 之前）呼叫：只處理前面規則沒吃掉的片段，所以原本完整的句子不受影響。
function round8(c, fx, text, ignoreReflect) {
  const turnsOf = () => [...fx].reverse().find((f) => f.turns)?.turns ?? 1;
  // 在 N 回合之內，提升（自己／某屬性全體隊友）的 AS「連擊」「回復」「強化…攻擊」「屬性特效…」「防禦」效果值（可多段）
  take(c, /在(\d+)回合之內，提升(自己|全體隊友|[^，「]*?屬性全體隊友)的((?:(?:並)?(?:提升)?(?:AS)?(?:「[^」]+」[、・]?)+(?:效果值)?（[^（）]*）[，]?)+)/, (m) => {
    const attrs = attrList(m[2].replace(/屬性|全體隊友|自己/g, "").replace(/・/g, "、"));
    for (const p of m[3].matchAll(/((?:「[^」]+」[、・]?)+)(?:效果值)?（([^（）]*)）/g)) {
      const names = [...p[1].matchAll(/「([^」]+)」/g)].map((x) => x[1]);
      const val = (re) => { const g = p[2].match(re); return g ? n(g[1]) : 0; };
      const b = { type: "asBoostBuff", turns: n(m[1]), attrs, names, hits: val(/連擊數：(\d+)/), value: val(/(?:傷害|效果值)：(\d+)/) };
      if (m[2] === "自己") b.self = true;
      if (names.includes("回復")) { b.heal = b.value; b.value = 0; }
      if (names.includes("防禦")) { b.reduce = b.value; b.value = 0; }
      fx.push(b);
    }
  });
  // 前面的規則吃掉了第一段，剩下「並提升 AS「防禦」效果值」：沿用上一個 asBoostBuff 的回合與對象
  take(c, /[，、]?(?:並)?提升AS「(防禦|回復)」效果值（效果值：(\d+)）/, (m) => {
    const g = last(fx, "asBoostBuff"); if (!g) return false;
    const { heal: _h, reduce: _r, ...b } = g; fx.push({ ...b, names: [m[1]], hits: 0, value: 0, ...(m[1] === "防禦" ? { reduce: n(m[2]) } : { heal: n(m[2]) }) });
  });
  // 賦予（全體／單一隊友／某屬性）於任務中解答給予傷害時增加連鎖數的效果 N 回合（效果值：V），此技能效果在 N 回合內達成增加連鎖數 X 以上時，持續回合數增加 T
  take(c, /(全體隊友|單一隊友)中((?:「[^」]+」|單.屬性))的精靈於任務中解答給予傷害時，賦予增加連鎖數的效果(\d+)回合（效果值：(\d+)），此技能效果在(\d+)回合內達成增加連鎖數(\d+)以上時，持續回合數增加(\d+)/, (m) => {
    const who = parseWho(m[2]); if (!who) return false;
    fx.push({ type: "chainOnHit", turns: n(m[3]), scope: m[1] === "單一隊友" ? "one" : "team", who, perLast: 0, big: 1e18, perBig: 0, perHit: n(m[4]), ext: { within: n(m[5]), chain: n(m[6]), turns: n(m[7]) } });
  });
  // 回復（對象）全部HP／N點HP／NHP（固定值；推測：其他隊友＝不含自己）
  take(c, R("回復(AT屬性隊友|全體隊友|自己|其他隊友)(?:全部HP|(\\d+)點?HP)"), (m) => {
    const w = m[1], h = { type: "heal", pct: m[2] ? 0 : 100 };
    if (m[2]) h.flat = n(m[2]);
    if (w === "自己") h.self = true; else if (w === "其他隊友") h.others = true; else if (/屬性/.test(w)) h.filter = { attrs: attrList(w.replace("屬性隊友", "")) };
    fx.push(h);
  });
  take(c, /[，；]?(?:並)?(?:追加連鎖數(\d+)|賦予增加連鎖數(\d+)次的效果)/, (m) => { fx.push({ type: "chainAdd", value: n(m[1] || m[2]) }); });
  // 傳奇型態的精靈數越多再提升（攻擊力和HP／只攻擊力／效果值）：每隻 +N，最多 5（上限：5階段）；cap 沿用前一個 statUp（推測）
  take(c, /[，；]?(?:再)?(?:依照)?傳奇型態的精靈數(?:越多則?)?(?:又再|再)?提升(?:(\d+)攻擊力和HP|(\d+)攻擊力|(?:能力)?數值(?:的效果)?（攻擊力(?:＆HP)?：(\d+)(?:，HP：\d+)?）|（效果值：(\d+)）)(?:（上限：\d+階段）)?/, (m) => {
    if (m[4]) { const b = last(fx, "atkBuff"); if (!b) return false; (b.perCount ||= []).push({ legend: true, eff: n(m[4]) }); return; }
    const s0 = last(fx, "statUp");
    fx.push({ type: "statUp", per: n(m[1] || m[2] || m[3]), scale: "perL", ...(m[2] ? { atkOnly: true } : {}), ...(s0?.cap != null ? { cap: s0.cap } : {}), ...(s0?.filter ? { filter: s0.filter } : {}), ...(s0?.who ? { who: s0.who } : {}) });
  });
  // 自身處於詛咒狀態時再提升 N（上限值：M）＝詛咒時加成並以 M 為上限；
  take(c, /提升全體隊友(\d+)攻擊力和HP(?=，自身處於詛咒狀態時再提升)/, (m) => { fx.push({ type: "statUp", value: n(m[1]) }); });
  take(c, /，?自身處於詛咒狀態時(?:，攻擊力和HP)?再提升(\d+)（上限值：(\d+)）/, (m) => { const s0 = last(fx, "statUp"); if (!s0 || s0.value == null) return false; (s0.extra ||= []).push({ cond: { cursed: true }, value: n(m[1]) }); s0.cap = n(m[2]); });

  // ---- 條件片語（又再…）----
  const cnd = (w) => (/消耗(\d+)連鎖/.test(w) ? { consumeChain: n(w.match(/消耗(\d+)連鎖/)[1]) } : /(\d+)連鎖/.test(w) ? { chainAtLeast: n(w.match(/(\d+)連鎖/)[1]) } : /HP在(\d+)%以下/.test(w) ? { hpBelow: n(w.match(/HP在(\d+)%以下/)[1]) } : /詛咒或異常|異常/.test(w) ? { abnormal: true } : /詛咒/.test(w) ? { cursed: true } : null);
  const CW = "(消耗\\d+連鎖時|\\d+連鎖時|(?:剩餘)?HP在\\d+%以下時|若處於詛咒狀態時|自身處於詛咒或異常狀態時)";
  // 使（全體隊友）N 以下的全屬性傷害失效 M 回合：基本句＋條件再使 X 以下失效（取代；推測）／又再失效 M 回合（延長：回合相加；推測）
  take(c, /(?<![再則])使全體隊友(\d+)以下的全屬性傷害失效(\d+)回合/, (m) => { fx.push({ type: "allyBlock", value: n(m[1]), turns: n(m[2]) }); });
  take(c, new RegExp("，?" + CW + "(?:則|又再)?使(?:全體隊友)?(\\d+)以下的全屬性傷害失效(?:(\\d+)回合)?"), (m) => { const b = last(fx, "allyBlock"); if (!b) return false; fx.push({ type: "allyBlock", value: n(m[2]), turns: m[3] ? n(m[3]) : b.turns, cond: cnd(m[1]) }); });
  take(c, new RegExp("，?" + CW + "又再失效(\\d+)回合"), (m) => { const b = last(fx, "allyBlock"); if (!b) return false; fx.push({ type: "allyBlock", value: b.value, turns: b.turns + n(m[2]), cond: cnd(m[1]) }); });
  take(c, /依照連鎖消耗數，?賦予全體隊友全屬性傷害失效(\d+)回合（效果值：(\d+)、消耗(\d+)ch時：(\d+)）/, (m) => { fx.push({ type: "allyBlock", value: n(m[2]), turns: n(m[1]) }, { type: "allyBlock", value: n(m[4]), turns: n(m[1]), cond: { consumeChain: n(m[3]) } }); });
  take(c, new RegExp("，?" + CW + "又再減輕(\\d+)回合"), (m) => { if (!last(fx, "teamReduce")) return false; fx.push({ type: "teamReduce", extend: n(m[2]), cond: cnd(m[1]) }); });
  take(c, new RegExp("，?" + CW + "又再延遲(\\d+)回合"), (m) => { if (!last(fx, "delay")) return false; fx.push({ type: "delay", turns: n(m[2]), cond: cnd(m[1]) }); });
  // 攻擊力提升：全屬性隊友、條件再提升
  take(c, /提升全屬性隊友的攻擊力(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", value: n(m[2]), turns: n(m[1]) }); });
  take(c, new RegExp("，?" + CW + "又再提升（效果值：(\\d+)）"), (m) => { const b = last(fx, "atkBuff"); if (!b || b.cond) return false; (b.extra ||= []).push({ cond: cnd(m[1]), value: n(m[2]) }); });
  // 舊式方括號 [+A%, +B%]：基本 A、條件成立時總共 B（差額加成；推測）
  take(c, R("提升(AT)屬性隊友的攻擊力(\\d+)回合，(消耗\\d+連鎖|\\d+連鎖)時又再提升(?:\\d+回合)?\\s*\\[\\+(\\d+)%,\\s*\\+(\\d+)%\\]"), (m) => { const a = n(m[4]), b = n(m[5]); fx.push({ type: "atkBuff", value: a, turns: n(m[2]), filter: { attrs: attrList(m[1]) }, extra: [{ cond: cnd(m[3] + "時"), value: b - a }] }); });
  take(c, /賦予提升攻擊力的效果\s*\[\+(\d+)%\]/, (m) => { if (!/問題類型/.test(text)) return false; const t = { atk: n(m[1]) }; fx.push({ type: "panelSpecial", c1: t, c2: t, c3: t }); });
  // 物理反擊的其他寫法：[N%]＝總倍率；低 HP 時改成另一個加成
  take(c, /，?且(?:物理)?反擊時加重傷害\s*\[(\d+)%\]/, (m) => { const b = last(fx, "counter"); if (!b) return false; b.eff = n(m[1]) - 100; });
  take(c, /，?剩餘HP在(\d+)%以下並反擊時又再加重傷害（效果值：(\d+)）/, (m) => { const b = last(fx, "counter"); if (!b) return false; b.lowHp = { hpBelow: n(m[1]), eff: n(m[2]) }; });
  take(c, /，?剩餘HP在(\d+)%以下時又再(?:多段式)?物理反擊待機(?:，且物理反擊時加重傷害（效果值：(\d+)）|\s*\[(\d+)%\])/, (m) => { const b = last(fx, "counter"); if (!b) return false; fx.push({ type: "counter", turns: b.turns, eff: m[2] ? n(m[2]) : n(m[3]) - 100, cond: { hpBelow: n(m[1]) } }); });

  // ---- 依累計數字分段：（效果值：A，N次以上：B、…）----
  // 計數詞（text 內第一個出現的）決定「N次以上」讀哪個累計；「Nch以上」＝連鎖數、「N種顏色以上」＝回答的顏色總數量、「N個以上」＝AS 發動個數、「消耗Nch時」＝消耗連鎖
  const CTRW = [[/特殊技能的?使用次數|施放SS的次數/, "ssUsed"], [/答題攻擊給予敵人傷害的次數/, "asHits"], [/反轉主[、‧]複屬性的次數/, "revCount"], [/隊友獲得狀態圖示的次數/, "statusIcons"], [/累計承受傷害次數/, "hitsTaken"]];
  const TAIL = "((?:[，、](?:\\d+(?:ch|次|個|種顏色色?|色)以上|消耗\\d+ch時)：\\d+)+)";
  const tiers = (a, tail) => {
    const rows = [...tail.matchAll(/(消耗)?(\d+)(ch|次|個|種顏色色?|色)?(?:以上|時)：(\d+)/g)];
    const kind = rows[0][1] ? "consume" : rows[0][3] === "ch" ? "chain" : /種顏色|色/.test(rows[0][3]) ? "colorsTotal" : rows[0][3] === "個" ? "asFired" : (CTRW.find(([re]) => re.test(text)) || [0, null])[1];
    if (!kind) return null;
    const table = [[0, n(a)], ...rows.map((r) => [n(r[2]), n(r[4])])];
    return kind === "chain" ? { byChain: table } : kind === "consume" ? { byConsume: table } : { byCtr: { k: kind, table } };
  };
  const PRE = "(?:[，並再]*依照(?:連鎖數|連鎖消耗數|消耗的連鎖數|特殊技能的?使用次數|施放SS的次數|答題攻擊給予敵人傷害的次數|累計承受傷害次數|回答的問題類型(?:的)?顏色(?:總)?數量|反轉主[、‧]複屬性的次數|隊友獲得狀態圖示的次數|AS的發動個數)[，]?)?";
  take(c, R(PRE + "並?給予敵方(全體|單體)(AT)屬性(?:的)?傷害（效果值：(\\d+)" + TAIL + "）"), (m) => { const v = tiers(m[3], m[4]); if (!v) return false; fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: v, ignoreReflect }); });
  take(c, new RegExp(PRE + "並?給予敵方全體主、複屬性傷害（效果值：(\\d+)" + TAIL + "）"), (m) => { const v = tiers(m[1], m[2]); if (!v) return false; fx.push({ type: "damage", target: "all", attrs: ["self", "sub"], pct: v, ignoreReflect }); });
  take(c, R(PRE + "對敵方單體造成(AT)屬性傷害（效果值：(\\d+)），並依照累計承受傷害次數提升對(AT)屬性敵方的特效傷害（效果值：(\\d+)" + TAIL + "）"), (m) => { const v = tiers(m[4], m[5]); if (!v) return false; fx.push({ type: "damage", target: "single", attrs: attrList(m[1]), pct: n(m[2]), ignoreReflect, special: { attrs: attrList(m[3]), except: false, eff: v }, plus100: true }); });
  take(c, new RegExp(PRE + "賦予(.)屬性弱化的效果(\\d+)回合（效果值：(\\d+)" + TAIL + "）"), (m) => { const v = tiers(m[3], m[4]); if (!v) return false; fx.push({ type: "attrWeaken", attr: m[1], value: v, turns: n(m[2]) }); });
  take(c, new RegExp(PRE + "賦予全體隊友（包含自己）技能充填效果（效果值：(\\d+)" + TAIL + "）"), (m) => { const v = tiers(m[1], m[2]); if (!v) return false; fx.push({ type: "chargeTeam", value: v }); });
  take(c, R(PRE + "並?(?:依照[^，（]*?)?提升給予(AT)屬性(以外)?敵(?:方|人)(?:的)?特效傷害（效果值：(\\d+)" + TAIL + "）"), (m) => { const d = last(fx, "damage"); const v = tiers(m[3], m[4]); if (!d || !v) return false; d.special = { attrs: attrList(m[1]), except: !!m[2], eff: v }; d.plus100 = true; });
  take(c, new RegExp(PRE + "賦予敵方(全體|單體)中毒效果(?:(\\d+)回合)?（效果值：(\\d+)" + TAIL + "）(?:（持續回合數：(\\d+)）)?"), (m) => { const v = tiers(m[3], m[4]), t = m[2] || m[5]; if (!v || !t) return false; fx.push({ type: "enemyPoison", target: T(m[1]), value: v, turns: n(t) }); });
  take(c, new RegExp(PRE + "賦予敵方全體全屬性弱化的效果（效果值：(\\d+)" + TAIL + "）（持續回合數：(\\d+)）"), (m) => { const v = tiers(m[1], m[2]); if (!v) return false; fx.push({ type: "attrWeaken", attr: "all", value: v, turns: n(m[3]) }); });
  take(c, new RegExp(PRE + "回復全體隊友的HP（效果值：(\\d+)" + TAIL + "）"), (m) => { const v = tiers(m[1], m[2]); if (!v) return false; fx.push({ type: "heal", pct: v }); });
  take(c, new RegExp("，?並?賦予全體隊友阻隔傷害的效果（效果值：(\\d+)" + TAIL + "）（持續回合數：(\\d+)）"), (m) => { const v = tiers(m[1], m[2]); if (!v) return false; fx.push({ type: "allyBlock", value: v, turns: n(m[3]), mode: "subtract" }); });
  take(c, new RegExp("，?並?賦予全體隊友減輕全屬性傷害的效果（效果值：(\\d+)" + TAIL + "）（持續回合數：(\\d+)）"), (m) => { const v = tiers(m[1], m[2]); if (!v) return false; fx.push({ type: "teamReduce", value: v, turns: n(m[3]) }); });
  take(c, new RegExp("依照連鎖數延遲敵方(全體|單體)的攻擊回合（效果值：(\\d+)" + TAIL + "）"), (m) => { const v = tiers(m[2], m[3]); if (!v) return false; fx.push({ type: "delay", turns: { byChain: v.byChain }, ...(m[1] === "單體" ? { single: true } : {}) }); });

  take(c, new RegExp("賦予對敵方單體「(\\d+)回合後依照特殊技能的使用次數給予(.)屬性傷害（效果值：(\\d+)" + TAIL + "）」的效果"), (m) => { const v = tiers(m[3], m[4]); if (!v) return false; fx.push({ type: "timedDamage", after: n(m[1]), attr: m[2], pct: v }); }); // 推測：效果值在施放當下依使用次數決定

  // ---- 第八批（二）----
  take(c, R("賦予對敵方單體「(\\d+)回合後給予(AT)屬性傷害（效果值：(\\d+)）」的效果"), (m) => { fx.push({ type: "timedDamage", after: n(m[1]), attr: attrList(m[2])[0], pct: n(m[3]) }); });
  // 舊式 [+N%?,持續?回合]：回合數維基沒寫（推測：1 回合，guess 標記）
  take(c, R("(?:特大幅|大幅|中幅|小幅|巨幅|極大幅)?提升(AT)屬性隊友的攻擊力\\s*\\[\\+(\\d+)%\\?,持續\\?回合\\]"), (m) => { fx.push({ type: "atkBuff", value: n(m[2]), turns: 1, guess: true, filter: { attrs: attrList(m[1]) } }); });
  // 詛咒時的條件加成／替代（沒寫「時」的寫法）
  take(c, /，?若處於詛咒狀態再加重傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; (d.extra ||= []).push({ cond: { cursed: true }, value: n(m[1]) }); });
  take(c, /，?若處於詛咒狀態則減少(\d+)%HP\s*(?:\[目前血量\])?/, (m) => { const d = last(fx, "ratioDamage"); if (!d) return false; fx.push({ ...d, pct: Math.max(1, n(m[1]) - d.pct), cond: { cursed: true } }); });
  take(c, /，?若處於詛咒狀態則提升為(\d+)倍/, (m) => { const a = last(fx, "asMult"); if (!a) return false; a.alt = { cond: { cursed: true }, max: n(m[1]) }; });
  // 若為隊長時又再提升（效果值：A、H）＝施放者是隊長時永續提升再加（推測：不隨屬性數縮放）
  take(c, /，?若為隊長時又再提升(?:能力數值)?（效果值：(\d+)、(\d+)）/, (m) => { const t = last(fx, "statUp"); if (!t) return false; t.leaderPlus = { atk: n(m[1]), hp: n(m[2]) }; });
  // 將自己的 AS 攻擊次數提升為 2 次（＝多發動 1 次）並提升攻擊力
  take(c, /(?:在(\d+)回合之內，)?將自己的AS攻擊次數提升為2次，並提升攻擊力(?:(\d+)回合)?（效果值：(\d+)）(?:，(\d+)連鎖以上時又再提升（效果值：(\d+)）)?/, (m) => {
    const t = n(m[1] || m[2]); if (!t) return false;
    fx.push({ type: "asExtra", who: null, owner: true, times: 1, turns: t }, { type: "atkBuff", self: true, value: n(m[3]), turns: t, ...(m[4] ? { extra: [{ cond: { chainAtLeast: n(m[4]) }, value: n(m[5]) }] } : {}) });
  });
  take(c, /給予敵方全體毒攻擊固定(\d+)傷害(\d+)回合/, (m) => { fx.push({ type: "enemyPoison", target: "all", value: n(m[1]), turns: n(m[2]) }); });
  take(c, /減輕敵方給予全體隊友的傷害(\d+)回合（效果值：(\d+)）(（發動中無法行動）)?/, (m) => { fx.push({ type: "teamReduce", value: n(m[2]), turns: n(m[1]) }); if (m[3]) fx.push({ type: "selfSeal", turns: n(m[1]) }); });
  take(c, /賦予全體隊友異常狀態(?:攻擊)?失效和持續回復的效果(\d+)回合（效果值：(\d+)）(（發動中僅自己無法行動）)?/, (m) => { fx.push({ type: "ailmentGuard", turns: n(m[1]) }, { type: "regen", pct: n(m[2]), turns: n(m[1]) }); if (m[3]) fx.push({ type: "selfSeal", turns: n(m[1]), self: true }); });
  // 依照隊伍中「X」的精靈數提升初期效果值（效果值：N）（上限：5階段）＝每隻 +N（推測：同 perCount）
  take(c, /，?再?依照隊伍中((?:[＜「][^＞」]+[＞」]))的精靈數提升初期效果值（效果值：(\d+)）(?:（上限：\d+階段）)?/, (m) => { const d = last(fx, "damage"); const w = parseWho(m[1]); if (!d || !w) return false; (d.perCount ||= []).push({ who: w, eff: n(m[2]) }); });
  // 給予自己以外的「X」全體隊友貫穿防禦固定傷害（傷害值：N）；「X」以外的全體隊友（推測：固定值直接扣 HP）
  take(c, R("，?(?:並|再)?給予(自己以外的)?(「[^」]+」(?:以外)?)的全體隊友(AT)屬性貫穿防禦固定(?:大量|少量|中量)?傷害（傷害值：(\\d+)）"), (m) => { const mm = m[2].match(/「主屬性：([^」、]+)」/), w = parseWho(m[2]) || (mm && { main: mm[1] }); if (!w) return false; fx.push({ type: "allyFixedDamage", value: n(m[4]), who: /以外/.test(m[2]) ? { not: w } : w, ...(m[1] ? { excludeSelf: true } : {}) }); });
  // 每遭到敵人的技能攻擊便讓技能充填 +a，遭到詛咒時則再 +b（N 回合以內；推測：每次被打到的精靈各自充填，詛咒中才有 b）
  take(c, /每遭到敵人的技能攻擊便讓技能充填\+(\d+)，遭到詛咒時則再(?:\+|加)(\d+)/, (m) => { const t = text.match(/(\d+)回合以內，每遭到敵人的技能攻擊/); if (!t) return false; fx.push({ type: "hitCharge", turns: n(t[1]), per: n(m[1]), cursed: n(m[2]) }); });
  // 賦予（某屬性）全體隊友「於答題攻擊給予敵方傷害N次時，技能充填（效果值：V）」的效果 T 回合：累計命中每 N 次充填一次
  take(c, R("賦予(AT)屬性全體隊友「於答題攻擊給予敵方傷害(\\d+)次時，技能充填（效果值：(\\d+)）（技能充填可重複）」的效果(\\d+)回合"), (m) => { fx.push({ type: "asHitCharge", every: n(m[2]), value: n(m[3]), turns: n(m[4]), filter: { attrs: attrList(m[1]) } }); });

  // 自己以外的隊友精靈每次發動攻擊特殊技能時效果值下降（推測：下降次數＝其他隊友自己上次施放以來發動的攻擊 SS 次數；施放後歸零）
  take(c, /，?自己以外的隊友精靈每次發動攻擊特殊技能時，效果值(?:減少至1\/(\d+)（下限值：(\d+)次\d+）|依照減少值下降（減少值：現在效果值的1\/(\d+)[、，]減少次數：(\d+)次為止）)(?:(?:，|（)?攻擊特殊技能以(?:技能名單裡|技能列表)的攻擊（單體）(?:、|與)攻擊（全體）為對象(?:，「比例削減」、「虛無之瞳」則不列為對象)?）?)?/, (m) => {
    const d = last(fx, "damage"); if (!d) return false;
    d.decay = m[1] ? { factor: 1 / n(m[1]), max: n(m[2]) } : { factor: 1 - 1 / n(m[3]), max: n(m[4]) };
  });
  // ---- 第八批（三）：「X 越多」類 ----
  take(c, /單(.)屬性精靈越多，攻擊力(?:就)?提升越多，持續(\d+)回合（上限值：(\d+)）/, (m) => { fx.push({ type: "atkBuff", who: { pure: m[1] }, value: n(m[3]), scale: "pure", turns: n(m[2]) }); });
  // 隊伍中精靈持有的屬性越多，X 屬性隊友造成的傷害強化越多（依屬性數取上限的比例）；前面規則吃掉的「永續提升…」是同一個屬性數比例
  take(c, /隊伍中精靈持有的屬性越多，(.)屬性隊友造成的傷害強化越多(\d+)回合（(?:效果值|上限值)：(\d+)）/, (m) => {
    fx.push({ type: "atkBuff", filter: { attrs: [m[1]] }, value: n(m[3]), scale: "attrs", turns: n(m[2]) });
    const t = fx.find((f) => f.type === "statUp" && f.scale === "pure" && !f.who); if (t) { t.scale = "attrs"; t.filter = { attrs: [m[1]] }; }
  });
  // 提升（隊伍中「X」／X 屬性／全體）隊友 N 攻擊力和HP（或只 HP），同屬性／EX-AS 的精靈越多，提升的數值越大（效果值：P）（上限值：M）＝基本 N ＋每隻 P（最多 5 隻），共用上限 M（推測）
  take(c, /提升(?:隊伍中(「[^」]+」)|(.)屬性|)全體隊友(\d+)(攻擊力和HP|HP)，(同屬性|EX-AS)的精靈越多，提升的數值越大（效果值：(\d+)）（上限值：(\d+)）/, (m) => {
    const who = m[1] ? parseWho(m[1]) : null; if (m[1] && !who) return false;
    const base = { ...(who ? { who } : {}), ...(m[2] ? { filter: { attrs: [m[2]] } } : {}), ...(m[4] === "HP" ? { only: "hp" } : {}) };
    fx.push({ type: "statUp", value: n(m[3]), cap: n(m[7]), ...base }, { type: "statUp", per: n(m[6]), scale: m[5] === "EX-AS" ? "perEX" : "perCount", cap: n(m[7]), ...base, ...(m[5] === "同屬性" && who ? { who } : {}) });
  });
  take(c, /，?EX-AS的精靈越多，?又再提升(?:能力數值)?（(?:攻擊力＆HP：|效果值：)(\d+)）(?:（上限：\d+階段）)?/, (m) => {
    const t = last(fx, "statUp"), b = last(fx, "atkBuff"); if (!t && !b) return false;
    if (t && (!b || fx.indexOf(t) > fx.indexOf(b))) { const { type, value, ...rest } = t; fx.push({ type: "statUp", per: n(m[1]), scale: "perEX", cap: t.cap, ...(t.who ? { who: t.who } : {}), ...(t.filter ? { filter: t.filter } : {}) }); } else (b.perCount ||= []).push({ ex: true, eff: n(m[1]) });
  });
  // 提升鄰近隊友的攻擊特殊技能效果值 N 回合（效果值：V），鄰近同屬性隊友 1 名／2 名時總共 A／B（推測：取代基本值）
  take(c, /提升鄰近隊友的攻擊特殊技能效果值(\d+)回合（效果值：(\d+)）(?:，與自己鄰近的同屬性隊友越多效果值提升越多（1名：(\d+)、2名：(\d+)）|，(\d+)連鎖以上時發動則再提升（效果值：(\d+)），(\d+)連鎖以上時發動則又再提升（效果值：(\d+)）)(?:，攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，「比例削減」、「虛無之瞳」則不列為對象)?/, (m) => {
    fx.push({ type: "ssBuffNeighbors", value: n(m[2]), turns: n(m[1]), ...(m[3] ? { byNeighbor: [n(m[3]), n(m[4])] } : { extra: [{ cond: { chainAtLeast: n(m[5]) }, value: n(m[6]) }, { cond: { chainAtLeast: n(m[7]) }, value: n(m[8]) }] }) });
  });

  // ---- 第八批（四）----
  take(c, R("給予敵方(全體|單體)(AT)屬性傷害，隊伍中「純屬性：(.)」的精靈越多，?則再加重傷害（上限值：(\\d+)）"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: 0, extraByPure: { attr: m[3], max: n(m[4]) }, ignoreReflect }); });
  // 消耗／N 連鎖時再加重傷害（效果值：精靈數×N）；詛咒或封印複屬性時的替代值
  take(c, /，?(?:消耗(\d+)連鎖|(\d+)連鎖)時再加重傷害（效果值：精靈數×(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; (d.extra ||= []).push({ cond: m[1] ? { consumeChain: n(m[1]) } : { chainAtLeast: n(m[2]) }, perAlive: n(m[3]) }); });
  take(c, /若給予敵方致命傷害則連鎖數再增加(\d+)/, (m) => { fx.push({ type: "chainPerKill", value: n(m[1]) }); });
  take(c, /，?(\d+)連鎖時又再追加(\d+)次傷害（效果值：(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; fx.push({ ...d, extra: undefined, pct: n(m[3]), hits: n(m[2]), cond: { chainAtLeast: n(m[1]) } }); });
  // N 連鎖（消耗 N 連鎖）時又再提升（效果值：V）：限時傷害、盤面效果也適用
  take(c, /，?(消耗)?(\d+)連鎖(?:時)?(?:又)?再提升（效果值：(\d+)）/, (m) => {
    const t = last(fx, ["timedDamage", "panelSpecial"]); if (!t) return false;
    const cond = m[1] ? { consumeChain: n(m[2]) } : { chainAtLeast: n(m[2]) };
    if (t.type === "timedDamage") (t.extra ||= []).push({ cond, value: n(m[3]) });
    else { const key = Object.keys(t.c1 || {})[0]; if (!key) return false; (t.extra ||= []).push({ cond, add: { [key]: n(m[3]) } }); }
  });
  // 反轉屬性／轉為無屬性之後再賦予（攻擊力上升／全屬性減輕傷害／持續回復和提升傷害／強化傷害）：回合數同反轉
  take(c, /再賦予(攻擊力上升|全屬性減輕傷害|持續回復和提升傷害|強化傷害)的效果（效果值：(\d+)(?:、(\d+))?）/, (m) => {
    const a = last(fx, ["attrNone", "reverseAttr"]); if (!a) return false; const t = a.turns;
    if (m[1] === "全屬性減輕傷害") fx.push({ type: "teamReduce", value: n(m[2]), turns: t });
    else if (m[1] === "持續回復和提升傷害") { if (!m[3]) return false; fx.push({ type: "regen", pct: n(m[2]), turns: t }, { type: "atkBuff", value: n(m[3]), turns: t }); }
    else fx.push({ type: "atkBuff", value: n(m[2]), turns: t });
  });

  // ---- 基礎能力數值（限時）＋封印答題複屬性攻擊（代價：N 回合內答題攻擊不打複屬性那一半；推測）----
  take(c, /提升全體隊友攻擊力(與HP)?的基礎能力數值(\d+)回合（效果值：(\d+)(?:、(\d+))?）/, (m) => { fx.push({ type: "baseStatUp", atk: n(m[3]), hp: m[1] ? n(m[4]) : 0, turns: n(m[2]) }); });
  const bt = () => last(fx, "baseStatUp")?.turns;
  take(c, /，?(?:並|再)?提升攻擊特殊技能(?:傷害)?(與以任務中的解答攻擊時給予的傷害|與答題攻擊傷害)?(?:的)?效果值?（效果值：(\d+)(?:、(\d+))?）/, (m) => { const t = bt(); if (!t || (m[1] && !m[3])) return false; fx.push({ type: "ssBuffAll", value: n(m[2]), turns: t }); if (m[1]) fx.push({ type: "atkBuff", value: n(m[3]), turns: t }); });
  take(c, /，?(?:並|再)?(?:提升以任務中的解答攻擊時給予的傷害效果值|賦予提升答題攻擊傷害的效果)（效果值：(\d+)）/, (m) => { const t = bt(); if (!t) return false; fx.push({ type: "atkBuff", value: n(m[1]), turns: t }); });
  take(c, /，?隊伍中精靈持有的屬性越多又再提升以任務中的解答攻擊時給予的傷害效果值（效果值：(\d+)）（上限：\d+階段）/, (m) => { const t = bt(); if (!t) return false; fx.push({ type: "atkBuff", value: 0, turns: t, perCount: [{ attrs: true, eff: n(m[1]) }] }); });
  take(c, /，?隊伍中精靈持有的屬性越多(?:又再?)?(?=[\s，]|$)/, () => { const b = last(fx, "atkBuff"); if (!b || b.perCount || !/隊伍中精靈持有的屬性越多又再提升以任務中的解答攻擊時給予的傷害效果值/.test(text)) return false; b.perCount = [{ attrs: true, eff: b.value }]; b.value = 0; }); // 前面的規則把「又再提升…（效果值：300）」收成一般 atkBuff：改成每種屬性 +300（推測）
  take(c, /，?(?:並|再)?封印任務中的答題複屬性攻擊（提升基礎能力數值的效果不受(?:敵方技能「)?詛咒(?:」)?影響，亦不重複）/, () => { const t = bt(); if (!t) return false; fx.push({ type: "subSeal", turns: t }); });

}

// ---------- 第九批：上限值提升條件、計量表、累計傷害等（維基原文；推測處標「推測」）----------
// 條件片語 → cond（供 capRaise 等使用）
function condText(s) {
  let m;
  if ((m = s.match(/消耗(\d+)連鎖時/))) return { consumeChain: n(m[1]) };
  if ((m = s.match(/(\d+)連鎖(?:以上)?時?/))) return { chainAtLeast: n(m[1]) };
  if ((m = s.match(/HP(?:在)?(\d+)%以下時/))) return { hpBelow: n(m[1]) };
  if ((m = s.match(/HP(?:在)?(\d+)%時/))) return m[1] === "100" ? { hpAbove: 100 } : { hpAbove: n(m[1]) };
  if (/隊長/.test(s)) return { leader: true };
  if (/突破極限/.test(s)) return { limitBreak: true };
  if ((m = s.match(/持有(\d+)名以上的EX-AS精靈/))) return { exAs: n(m[1]) };
  if ((m = s.match(/能力數值達到(\d+)以上/))) return { statAtLeast: n(m[1]) };
  if (/詛咒狀態或異常狀態|詛咒或異常/.test(s)) return { abnormal: true };
  if ((m = s.match(/(\d+)種顏色以上/))) return { counterAtLeast: { colorsTotal: n(m[1]) } };
  return null;
}
const CAPPED = (f) => f.gaugeSum || f.perWho || f.extraByUnify || f.extraByPure || f.extraByAttrs != null || f.type === "asMult" || (f.type === "statUp" && f.cap != null) || f.consumeAnswers || f.consumeAllChain || f.byCounter || f.perCap != null || f.capRaise;
// 要搶在一般規則（賦予增加連鎖數…）之前的句型
function round9pre(c, fx) {
  // 領域：隊友每次造成一定以上的累計屬性傷害 → 增加連鎖數（每回合有上限；答題攻擊與攻擊特殊技能各自累計與上限）
  take(c, /(\d+)回合之內，領域內「『(主屬性：[^』]*|純屬性：.)』的隊友每次造成一定以上的累計屬性傷害時，賦予增加連鎖數的效果（效果值：(\d+)）」\/\/【答題攻擊】((?:.屬性傷害：\d+萬、)+)1回合內的(?:增加)?連鎖數增加上限：(\d+)\/\/【攻擊特殊技能】((?:.屬性傷害：\d+萬、)+)1回合內的(?:增加)?連鎖數增加上限：(\d+)/, (m) => {
    let who;
    if (m[2].startsWith("純屬性")) who = { pure: m[2].slice(-1) };
    else { const g = m[2].match(/^主屬性：([^；]+)(?:；複屬性：(.+))?$/); const mains = g[1].split("、"), subs = g[2] ? g[2].split("、") : null; who = subs ? { or: mains.map((a, i) => ({ main: a, sub: subs[i] ?? subs[0] })) } : { or: mains.map((a) => ({ main: a })) }; }
    const thr = (s) => Object.fromEntries([...s.matchAll(/(.)屬性傷害：(\d+)萬/g)].map((x) => [x[1], n(x[2]) * 10000]));
    fx.push({ type: "dmgField", turns: n(m[1]), who, value: n(m[3]), thr: { as: thr(m[4]), ss: thr(m[6]) }, cap: { as: n(m[5]), ss: n(m[7]) } });
  });
}
function round9(c, fx, text, ignoreReflect) {
  // 統一大魔術的其他寫法：隊伍中／內（精靈持有的）火、水屬性（的精靈）越多則再加重傷害（上限值：a、b）
  take(c, R("給予敵方(全體|單體)(AT)屬性傷害，隊伍(?:中|內)(?:精靈)?(?:持有的)?(AT)屬性(?:的精靈)?越多則再加重傷害（上限值：(\\d+)、(\\d+)）"), (m) => {
    fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: 0, extraByUnify: { caps: [n(m[4]), n(m[5])] }, ignoreReflect });
  });
  // 純屬性提升能力數值（攻擊力＆HP：X、上限值：X）：上限寫在括號裡的寫法
  take(c, /隊伍中[「＜]純屬性：(.)[」＞](?:的)?精靈越多，賦予[「＜]純屬性：.[」＞](?:的)?全體隊友提升能力數值的效果（攻擊力＆HP：(\d+)、上限值：(\d+)）/, (m) => { fx.push({ type: "statUp", who: { pure: m[1] }, atk: n(m[2]), hp: n(m[2]), scale: "pure", cap: n(m[3]) }); });
  // 水屬性隊友／全體隊友每回合HP減少500，隊伍中（水屬性）精靈越多，賦予提升AS攻擊倍率的效果N回合（上限值：X倍）→ 固定 HP 消耗＋AS 倍率（依對象數的比例）
  take(c, R("(全體隊友|(AT)屬性隊友)每回合HP減少(\\d+)，隊伍中(?:(AT)屬性)?精靈越多，賦予提升AS攻擊倍率的效果(\\d+)回合（上限值：([\\d.]+)倍）"), (m) => {
    const at = attrList(m[2] || ""), cnt = attrList(m[4] || "");
    fx.push({ type: "drainFlat", value: n(m[3]), turns: n(m[5]), ...(at.length ? { filter: { attrs: at } } : {}) });
    fx.push({ type: "asMult", who: cnt.length ? { hasAttr: cnt[0] } : null, max: Number(m[6]), turns: n(m[5]) });
  });
  // 問題類型效果依「某類精靈數」越多再提升（上限值：a、b）：每種 cap × 比例（純屬性／屬性數用 ATTR_SCALE，其餘 UNIFY_SCALE；推測）
  take(c, /[，；]?(?:並)?(?:賦予(?:問題類型)?((?:(?:增加連鎖數|提升攻擊力|技能充填|減輕全屬性傷害)[及和、]?)+)的效果，?)?(隊伍中精靈持有的屬性|(?:隊伍中)?(?:[「＜][^」＞]+[」＞](?:與[「＜][^」＞]+[」＞])?|單.屬性|單.性)的精靈)(?:越多|愈多|提升越多)?，?(?:則)?(?:效果值)?(?:又再|再)?(?:提升越多|提升)?（上限值：([\d、]+)）/, (m) => {
    const keyOf = { 增加連鎖數: "chain", 提升攻擊力: "atk", 技能充填: "charge", 減輕全屬性傷害: "reduce" };
    const p = last(fx, "panelSpecial");
    const keys = m[1] ? [...m[1].matchAll(/增加連鎖數|提升攻擊力|技能充填|減輕全屬性傷害/g)].map((x) => keyOf[x[0]]) : p ? Object.keys(p.c1 || p.c3 || {}) : [];
    const caps = m[3].split("、").map(n);
    if (!keys.length || keys.length !== caps.length || !(m[1] ? /將問題類型|問題類型/.test(text) : p)) return false;
    const attrsScale = m[2].startsWith("隊伍中精靈持有"), who = attrsScale ? null : parseWho(m[2].replace(/單(.)性/, "單$1屬性"));
    if (!attrsScale && !who) return false;
    const pw = { ...(attrsScale ? { attrs: true } : { who }), keys, caps, scale: who?.pure ? "attr" : "unify" };
    if (p && !m[1]) p.perWho = pw; else fx.push({ type: "panelSpecial", c1: {}, c2: {}, c3: {}, perWho: pw });
  });
  // 純屬性加重（沒有「隊伍中」的寫法）
  take(c, R("給予敵方(全體|單體)(AT)屬性傷害，「純屬性：(.)」的精靈越多則再加重傷害（上限值：(\\d+)）"), (m) => { fx.push({ type: "damage", target: T(m[1]), attrs: attrList(m[2]), pct: 0, extraByPure: { attr: m[3], max: n(m[4]) }, ignoreReflect }); });
  // 隊伍中擁有複屬性的精靈越多，提升自己的AS攻擊倍率N回合（上限值：X倍）
  take(c, /隊伍中擁有複屬性的精靈越多，提升自己的AS攻擊倍率(\d+)回合（上限值：([\d.]+)倍）/, (m) => { fx.push({ type: "asMult", who: { hasSub: true }, max: Number(m[2]), turns: n(m[1]), self: true }); });
  // 「剩餘HP在N%以下時」落在「再回復全體隊友全部HP」前面（前一個規則吃掉了回復，條件被留下）→ 補回復的條件
  take(c, /[，；]?(?:剩餘)?HP在(\d+)%以下時(?=\s*$)/, (m) => { const h = last(fx, "heal"); if (!h || h.cond || !/以下時再回復全體隊友全部HP/.test(text)) return false; h.cond = { hpBelow: n(m[1]) }; });
  // 計量表（第九批）：若處於複屬性封印／詛咒狀態則無視技能反彈（平時會被反彈）
  take(c, /[，；]?若處於(複屬性封印|詛咒)狀態則(?=\s*$)/, (m) => { const d = last(fx, "damage"); if (!d || !/則無視技能反彈/.test(text)) return false; d.ignoreReflect = false; d.reflectIf = m[1] === "詛咒" ? { cursed: true } : { subSealed: true }; });
  // 每一次光屬性：7、光屬性以外：-10；若處於詛咒、複屬性封印狀態，每給予一次光屬性：7、光屬性以外：-0（詛咒或封印時不扣）
  take(c, /[，；]?並?依照給予敵方的屬性傷害次數增減計量表（每給予一次(.)屬性：(\d+)、.屬性以外：-(\d+)；若處於詛咒、複屬性封印狀態，每給予一次.屬性：\d+、.屬性以外：-(\d+)），再依照計量表的計數加重傷害（上限值：計量表(\d+)時(\d+)）/, (m) => { const d = last(fx, "damage"); if (!d) return false; d.gauge = { attr: m[1], per: n(m[2]), other: n(m[3]), cap: n(m[5]), max: n(m[6]), otherAlt: { cond: { sealedOrCursed: true }, other: n(m[4]) } }; });
  // 計量表達上限：再貫穿（鐵壁防禦／防禦＝ironwall、阻隔傷害＝block、屬性吸收／免疫／多層防護／防護牆＝barrier）
  const KIND = (s) => [...new Set([...s.matchAll(/鐵壁防禦|防禦|阻隔傷害|屬性吸收|屬性免疫|多層防護|防護牆/g)].map((x) => (/防禦/.test(x[0]) ? "ironwall" : x[0] === "阻隔傷害" ? "block" : "barrier")))];
  take(c, /[，。；]?計量表(?:若)?達上限(?:時)?則?，?(?:若處於(詛咒或複屬性封印|複屬性封印)狀態則)?再貫穿([^，。；/]+?)(?=[，。；/]|$)(?:\/\/【貫穿對象】[^/，。；]*)?/, (m) => {
    const d = last(fx, "damage"); if (!d?.gauge) return false;
    const kinds = KIND(/(?:對象|特定)狀態/.test(m[2]) ? (text.match(/【貫穿對象】([^/]*)/) || [, ""])[1] : m[2]);
    if (!kinds.length) return false;
    d.gauge.pierce = { kinds, ...(m[1] ? { cond: m[1] === "複屬性封印" ? { subSealed: true } : { sealedOrCursed: true } } : {}) };
  });
  take(c, /，?若(?:HP>(\d+)|累積回復量達(\d+)萬(?:(\d+)千)?以上時?)，?則額外貫穿鐵壁防禦。?(?:【貫穿對象】[^/，。；]*)?/, (m) => {
    const g = last(fx, "damage")?.gauge; if (!g) return false;
    g.pierce ||= { kinds: [] }; const cond = m[1] ? { hpAtLeast: n(m[1]) } : { counterAtLeast: { healed: n(m[2]) * 10000 + n(m[3] || 0) * 1000 } };
    (g.pierce.extraIronwall ||= []).push(cond);
  });
  // 計量表由「最後一擊次數」與「一次給予N萬以上傷害的次數」組成
  take(c, /，?並?依照(?:隊友在答題攻擊中給予敵方最後一擊的次數|任務中的解答隊友給予敵方最後一擊的次數)（每達一次計量表：(\d+)），(?:以及|或)一次給予(\d+)萬以上傷害的次數（每達一次計量表：(\d+)），再加重傷害（上限值：計量表(\d+)時(\d+)(?:，(\d+)ch以上：(\d+))?）/, (m) => {
    const d = last(fx, "damage"); if (!d) return false;
    d.gaugeSum = { parts: [{ counter: "lastHits", per: n(m[1]) }, { counter: "big" + n(m[2]) * 10000, per: n(m[3]) }], cap: n(m[4]), max: n(m[5]), ...(m[6] ? { alt: { cond: { chainAtLeast: n(m[6]) }, max: n(m[7]) } } : {}) };
  });
  take(c, /，?隊伍中(「主屬性[^」]*」|單屬性)的?精靈越多，?則再提升傷害上限值（效果值：(\d+)）/, (m) => {
    const d = last(fx, "damage"); if (!d?.gaugeSum) return false;
    const who = m[1] === "單屬性" ? { single: true } : parseWho(m[1]); if (!who) return false; d.gaugeSum.maxPer = { who, per: n(m[2]) };
  });
  // 累計傷害 → 技能充填（全隊累計 AS 傷害；推測：「累計追加傷害」不追蹤，只看累計傷害；僅限次數不建模）
  take(c, R("(?:於一次任務中僅限[三\\d]次，)?(?:在)?(\\d+)回合(?:之)?內，?賦予(AT)屬性全體隊友「於答題攻擊給予敵人一定累計傷害，或累計追加傷害（累計傷害：(\\d+)萬、累計追加傷害：(\\d+)萬）時，技能充填（效果值：(\\d+)）（技能充填可重複）」的效果"), (m) => {
    fx.push({ type: "dmgCharge", turns: n(m[1]), total: n(m[3]) * 10000, value: n(m[5]), filter: { attrs: attrList(m[2]) } }); c.note.push("累計追加傷害與一次任務僅限次數未建模（推測）");
  });
  // 提升（對象）的傷害和爆擊率，並於回合結束後消耗MAXHP（效果值：傷害、爆擊率%、消耗%），可依累計承受傷害次數／連鎖數／複屬性封印分段（推測：分段取最後一個成立的；「單一隊友」＝施放者；爆擊率以期望值計入全隊）
  take(c, R("(?:依照(累計承受傷害次數|連鎖數|連鎖消耗數))?(?:賦予)?提升(全體隊友|(AT)屬性全體隊友|單一隊友|自己)的傷害和爆擊率，並(?:於|賦予)回合結束後消耗MAXHP的效果(\\d+)回?合?（效果值：(\\d+)、(\\d+)%、(\\d+)%）((?:（[^（）]*[：:]\\d+、\\d+%、\\d+%）)*)"), (m) => {
    const tiers = [{ atk: n(m[5]), crit: n(m[6]), cost: n(m[7]) }];
    for (const g of m[8].matchAll(/（([^（）]*?)[：:](\d+)、(\d+)%、(\d+)%）/g)) {
      const k = g[1], cond = /消耗\d+ch/.test(k) ? { consumeChain: n(k.match(/\d+/)[0]) } : /詛咒/.test(k) ? { cursed: true } : /複屬性封印/.test(k) ? { subSealed: true } : /ch以上|連鎖/.test(k) ? { chainAtLeast: n(k.match(/\d+/)[0]) } : /次以上/.test(k) ? { hitsTakenAtLeast: n(k.match(/\d+/)[0]) } : null;
      if (!cond) return false; tiers.push({ cond, atk: n(g[2]), crit: n(g[3]), cost: n(g[4]) });
    }
    fx.push({ type: "dmgCritCost", turns: n(m[4]), ...(m[3] ? { filter: { attrs: attrList(m[3]) } } : {}), ...(m[2] === "單一隊友" || m[2] === "自己" ? { self: true } : {}), tiers });
  });
  // 不用蓄力即可發動：模擬器本來就把蓄力當立刻發動（chargeUp 只警告），這裡記下條件，條件成立時連警告都不出
  take(c, /[，；]?(?:若)?(?:處於(複屬性封印|突破極限|複屬性轉換)狀態|裝備中的潛在結晶為(0)個|自身處於(詛咒或異常)狀態)(?:時|，)?則?(?:全體隊友)?不用蓄力即可發動(?:（部[份分]特殊問題類型除外）)?/, (m) => {
    const cu = last(fx, "chargeUp"); if (!cu) return false;
    cu.skipIf = m[3] ? { abnormal: true } : m[1] === "複屬性封印" ? { subSealed: true } : m[1] === "突破極限" ? { limitBreak: true } : m[1] === "複屬性轉換" ? { attrChanged: true } : { crystalsAtMost: 0 };
  });
  // 隨機賦予（其中之一）：每種 1/N 取期望值；稀有機率「中獎」＝以 p 的機率改用中獎值（極低機率：rules.rareRate，預設 0.02；推測），「沒中獎」＝以 p 的機率改用較低的值
  take(c, /[，；]?(?:同時|並)?隨機賦予(?:問題類型)?((?:(?:回復HP|回復|減輕(?:全屬性)?傷害|技能充填|增加連鎖數?|連鎖|提升攻擊力?)[、及]?)+)(?:其中之一)?的效果(?:\d+回合)?（效果值：([\d、]+)）/, (m) => {
    const KEY = { 回復HP: "heal", 回復: "heal", 增加連鎖: "chain", 減輕傷害: "reduce", 減輕全屬性傷害: "reduce", 技能充填: "charge", 連鎖: "chain", 增加連鎖數: "chain", 提升攻擊力: "atk", 提升攻擊: "atk" };
    const keys = [...m[1].matchAll(/回復HP|回復|減輕全屬性傷害|減輕傷害|技能充填|增加連鎖數|增加連鎖|連鎖|提升攻擊力?/g)].map((x) => KEY[x[0]]), vs = m[2].split("、").map(n);
    if (!keys.length || keys.length !== vs.length) return false;
    const t = Object.fromEntries(keys.map((k, i) => [k, vs[i] / keys.length]));
    fx.push({ type: "panelSpecial", c1: t, c2: t, c3: t });
  });
  take(c, /[，；]?並有(極低機率|\d+%機率)(中獎|沒中獎)（效果值：([\d、]+)）/, (m) => {
    const p = last(fx, "panelSpecial"); if (!p) return false;
    const keys = Object.keys(p.c1), vs = m[3].split("、").map(n); if (keys.length !== vs.length) return false;
    p.jackpot = { t: Object.fromEntries(keys.map((k, i) => [k, vs[i] / keys.length])), ...(m[1] === "極低機率" ? {} : { p: parseInt(m[1], 10) / 100 }), ...(m[2] === "中獎" ? {} : { lose: true }) };
  });
  take(c, /[，；]?無屬性變化狀態時中獎機率提升(\d+)%/, (m) => { const j = last(fx, "panelSpecial")?.jackpot; if (!j) return false; j.pBoost = { cond: { attrChanged: true }, add: n(m[1]) / 100 }; }); // 推測：屬性變化中＝無屬性變化狀態
  c.rest = c.rest.replace(/(?<![將，])(?:^|(?<=，))問題類型化為[^，。；]*?屬性(?=，|$)/, " "); // 「問題類型化為雷屬性」：盤面顏色，不影響數值
  // 「（條件）（屬性屬性傷害）上限值提升為／至 V（、W）」→ 上一個有上限的效果掛 capRaise（依序評估，後面成立的覆蓋；推測：條件成立才取代上限）
  const condRe = "(?:消耗\\d+連鎖時|\\d+連鎖(?:以上)?時?|(?:剩餘)?HP(?:在)?\\d+%(?:以下)?時|若為隊長時|處於突破極限狀態時|隊伍中持有\\d+名以上的EX-AS精靈時|攻擊力和HP的能力數值達到\\d+以上時|陷入詛咒狀態或異常狀態時|(?:任務中回答的問題類型顏色數量為)?\\d+種顏色以上時)";
  take(c, new RegExp("[，；。]?(?:HP100%時消耗全體隊友MAXHP的50%，)?(" + condRe + ")?，?(?:將)?(?:(AT)屬性(?:傷害)?|傷害)?上限值(?:又再)?提升[為至]([\\d.]+)(?:倍)?(?:、([\\d.]+))?".replace(/AT/g, AT)), (m) => {
    const t = [...fx].reverse().find(CAPPED); if (!t) return false;
    const cond = m[1] ? condText(m[1]) : m[2] && t.capRaise?.length ? t.capRaise.at(-1).cond ?? null : (last(fx, "teamDamagePct")?.cond ?? null); // 第二個屬性沿用上一段條件（「火屬性上限值提升至4000，闇屬性上限值提升至2750」）
    (t.capRaise ||= []).push({ ...(cond ? { cond } : {}), vals: [Number(m[3]), ...(m[4] ? [Number(m[4])] : [])], ...(m[2] ? { attr: m[2].replace(/、/g, "") } : {}) });
  });
  take(c, new RegExp("[，；。]?(" + condRe + ")又再提升至([\\d.]+)倍"), (m) => {
    const t = [...fx].reverse().find((f) => f.capRaise); if (!t) return false;
    t.capRaise.push({ cond: condText(m[1]), vals: [Number(m[2])] });
  });
}

// ---------- 第九批：答題技能（AS）----------
// 要在其他規則之前跑：精靈數／屬性種類數特殊效果清單、累積回復量分段、技能效果縮短、左方相鄰充填、集中、回答時間分段、「X與Y」計數
function asRound9(c, push, text) {
  take(c, /^\d+回合以內，?(?=將)/, () => {}); // 「1回合以內，將2格問題類型化為…」：盤面效果的時限說明
  const turnsPre = (() => { const t = text.match(/^【持續回合數：(\d+)回合】/); return t ? n(t[1]) : 1; })(); // 「達成條件時」＝1（推測）
  // 依照隊伍中「X」的精靈數／持有的屬性（1名：減輕全屬性傷害「效果值：5」、2名：回復「效果值：10」…5名：…）賦予全體隊友特殊效果
  const tierFx = (kind, body) => {
    const v = (body.match(/(?:效果值|傷害)：(\d+)/) || [])[1];
    if (/^減輕全屬性傷害$/.test(kind)) return { type: "asPartyReduce", value: n(v), stages: 1, cap: n(v) };
    if (kind === "回復") return { type: "asHeal", pct: n(v) };
    if (kind === "阻隔傷害") return { type: "asAllyBlock", value: n(v), turns: turnsPre };
    if (kind === "增加連鎖數") return { type: "asChain", value: n(v) };
    if (kind === "反擊") return { type: "asCounter", who: "team", turns: turnsPre, eff: n(v) };
    if (kind === "強化傷害") return { type: "asTeamBuff", value: n(v) };
    if (kind === "起死回生") return { type: "asGuts", pct: n(v), turns: turnsPre };
    if (/提升.*能力數值/.test(kind)) {
      const cap = (body.match(/上限(?:值)?：(\d+)/) || [])[1], a = body.match(/攻擊力＆HP：(\d+)/), b = body.match(/攻擊力：(\d+)、HP：(\d+)/), g = kind.match(/提升(\d+)攻擊力和HP/);
      const atk = a ? n(a[1]) : b ? n(b[1]) : g ? n(g[1]) : 0, hp = a ? n(a[1]) : b ? n(b[2]) : g ? n(g[1]) : 0;
      return cap ? { type: "asStatUp", atk, hp, cap: n(cap) } : null;
    }
    return null;
  };
  take(c, /問題類型是(\d)色時，發動(\d+)次AS。?/, (m) => { push({ type: "asRepeat", times: n(m[2]), cond: { colorsExactly: n(m[1]) } }); });
  take(c, /依照隊伍中(「[^」]+」的精靈數|持有的屬性)賦予全體隊友特殊效果(?:\d+回合)?（((?:[^（）]|（[^（）]*）|）、(?=\d名：))*)）/, (m) => {
    const isAttrs = m[1] === "持有的屬性", who = isAttrs ? null : parseWho(m[1]);
    if (!isAttrs && !who) return false;
    const tiers = [[], [], [], [], []];
    const items = [...m[2].matchAll(/(\d)(?:名|種屬性)：(?:\d名：)?([^「」]*?)「([^」]*)」/g)];
    for (const it of items) { const f = tierFx(it[2].replace(/^提升能力數值$/, "提升能力數值"), it[3] + (/提升\d+攻擊力和HP/.test(it[2]) ? "" : "")); const g = f || tierFx(it[2] + it[3], it[3]); if (!g) return false; tiers[n(it[1]) - 1].push(g); }
    if (items.length < 3) return false;
    push({ type: "asTier", ...(isAttrs ? { attrs: true } : { who }), tiers });
  });
  // 累積回復量分段：提升單體傷害／回復HP／增加連鎖數（效果值：A、N萬以上：B…）（上限累積回復量：M萬）。引擎的 counters.healed＝任務累計回復量
  const wan = (s) => n(s.replace("萬", "")) * 10000;
  const healedTable = (a, rest) => [[0, n(a)], ...[...rest.matchAll(/[，、](\d+萬)以上：(\d+)/g)].map((x) => [wan(x[1]), n(x[2])])];
  take(c, /(?:依照|按照)累積回復量提升給予敵方(單體|全體)的傷害（效果值：(\d+)((?:[，、]\d+萬以上：\d+)*)）(?:（(?:上限累積回復量|累積回復量上限)：\d+萬）)?/, (m) => { push({ type: "asDamage", target: T(m[1]), eff: { byCtr: { k: "healed", table: healedTable(m[2], m[3]) } } }); });
  take(c, R("(?:依照|按照)累積回復量回復((?:AT屬性)?全體隊友|AT屬性全體隊友)的HP（效果值：(\\d+)((?:[，、]\\d+萬以上：\\d+)*)）(?:（(?:上限累積回復量|累積回復量上限)：\\d+萬）)?"), (m) => { const at = attrList(m[1].replace(/(?:屬性)?全體隊友/, "")); push({ type: "asHeal", pct: { byCtr: { k: "healed", table: healedTable(m[2], m[3]) } }, ...(at.length ? { filter: { attrs: at } } : {}) }); });
  take(c, /(?:依照|按照)累積回復量增加連鎖數（效果值：(\d+)((?:[，、]\d+萬以上：\d+)*)）(?:（(?:上限累積回復量|累積回復量上限)：\d+萬）)?/, (m) => { push({ type: "asChain", value: { byCtr: { k: "healed", table: healedTable(m[1], m[2]) } } }); });
  // 技能效果縮短：使全體隊友（以及對領域、連鎖造成）的技能效果縮短 N 回合（推測：把隊伍身上限時效果的剩餘回合減 N；死亡秒針狀態不建模＝視為沒有）
  take(c, /[，；。]?(?:若未處於死亡秒針狀態則)?(?:再)?使全體隊友(?:以及對領域、連鎖造成)?的技能效果縮短(\d+)回合/, (m) => { push({ type: "asShorten", turns: n(m[1]), ...(/若未處於死亡秒針狀態則/.test(text) ? { cond: { noDeathClock: true } } : {}) }); });
  // 顏色數量N以下時賦予左方相鄰隊友技能充填的效果
  take(c, /[，；]?顏色數量(\d+)以下時賦予左方相鄰隊友技能充填的效果（效果值：(\d+)）(?:（技能充填效果可重複）)?/, (m) => { push({ type: "asChargeSide", side: -1, value: n(m[2]), cond: { colorsAtMost: n(m[1]) } }); });
  // 集中（嘲諷）：敵方全體行動集中於自己；依承受敵方行動的次數提升攻擊力／HP 能力數值（每次 +V、上限）；減輕全屬性傷害
  take(c, /使敵方全體的行動（部[份分]除外）集中於自己(?:，減輕(\d+)[%％]全屬性傷害)?(?:，減輕全屬性傷害（效果值：(\d+)）)?(?:[，並]*)依照承受敵方行動的次數提升(攻擊力|HP)能力數值(?:(\d+)回合)?（效果值：(\d+)(?:）（上限值：|、上限值：)(\d+)）/, (m) => {
    const t = m[4] ? n(m[4]) : turnsPre, red = m[1] || m[2];
    push({ type: "asTaunt", turns: t, stat: m[3] === "HP" ? "hp" : "atk", per: n(m[5]), cap: n(m[6]) });
    if (red) push({ type: "asPartyReduce", value: n(red), stages: 1, cap: n(red) });
  });
  take(c, /[，。；]?(?:並)?僅使遭受致命傷害的自己(?:以(\d+)%HP狀態復活（僅限一次）|復活一次（效果值：(\d+)）)/, (m) => { push({ type: "asGuts", pct: n(m[1] || m[2]), turns: turnsPre, self: true }); });
  take(c, /依照回答時間對敵方單體發動連續攻擊(\d+)次（效果值：(\d+)，((?:\d秒內：\d+次、\d+[；，]?)+)）/, (m) => {
    push({ type: "asDamage", target: "single", eff: n(m[2]), hits: n(m[1]), secTiers: [...m[3].matchAll(/(\d)秒內：(\d+)次、(\d+)/g)].map((x) => ({ sec: n(x[1]), hits: n(x[2]), eff: n(x[3]) })) });
  });
  take(c, /依照回答時間進行提升給予敵方(全體|單體)的傷害（3秒以上：(\d+)，((?:\d秒內：\d+[，]?)+)）/, (m) => {
    push({ type: "asDamage", target: T(m[1]), eff: 0, secTiers: [{ sec: Infinity, eff: n(m[2]) }, ...[...m[3].matchAll(/(\d)秒內：(\d+)/g)].map((x) => ({ sec: n(x[1]), eff: n(x[2]) }))] });
  });
  take(c, /回答時間在2秒內時，連續發動AS（2秒內：(\d+)次、1秒內：(\d+)次）/, (m) => { push({ type: "asRepeat", times: 1, bySecs: [{ sec: 2, times: n(m[1]) }, { sec: 1, times: n(m[2]) }] }); });
}
const last0 = (fx, type) => [...fx].reverse().find((f) => f.type === type);
// 要等主要的 asDamage 已經建好才掛上去的規則（在 parseAS0 結尾、NOOP 之前呼叫）
function asRound9post(c, text) {
  // 依照回答時間進行連續攻擊／提升傷害（引擎：rules.answerSecs，沒給時假設快＝1 秒、否則 4 秒）
  const secs = (s) => [...s.matchAll(/(\d)秒內：(\d+)次/g)].map((x) => ({ sec: n(x[1]), hits: n(x[2]) }));
  take(c, /依照回答時間進行連續攻擊（((?:\d秒內：\d+次[、，]?)+)）/, (m) => { const f = last0(c.fx, "asDamage"); if (!f) return false; f.secTiers = secs(m[1]); });
  // 「X」與「Y」的精靈越多則再加重傷害（效果值：連擊數+、傷害+）：兩個值＝每隻 +連擊數、+效果值（推測）
  take(c, /，?((?:[「＜][^」＞]+[」＞][與或、]?)+)的?精靈越多，?則?(?:又再|再)?加重傷害（效果值：(\d+)、(\d+)）(?:（上限：\d+階段）)?/, (m) => {
    const who = parseWho(m[1]); const d = last0(c.fx, "asDamage"); if (!who || !d) return false;
    (d.perCountHits ||= []).push({ who, eff: n(m[2]) }); (d.perCount ||= []).push({ who, eff: n(m[3]) });
  });
}

// ---------- 第十一批（2026-12-12）：答題技能的條件分段、複屬性加成、EX 達標旗標 ----------
// 條件片語（不含「時」）→ cond。沒對上回傳 null（規則就不動）。
const CATS11 = "(?:動漫和遊戲|生活常識|文科|理科|體育|演藝|國語|計算)(?:、(?:動漫和遊戲|生活常識|文科|理科|體育|演藝|國語|計算))*";
const CP11 = [
  [/^(?:若)?處於複屬性封印狀態$/, () => ({ subSealed: true })],
  [/^處於詛咒(?:狀態)?(?:或|、)(?:複屬性封印)狀態$/, () => ({ sealedOrCursed: true })],
  [/^處於詛咒狀態(?:或|、)(?:異常)狀態$|^處於詛咒或異常狀態$/, () => ({ abnormal: true })],
  [/^提升基礎能力數值或強化反轉狀態$/, () => ({ baseUp: true })],
  [/^HP(\d+)以上$/, (m) => ({ hpStatAtLeast: n(m[1]) })],
  [new RegExp("^" + CATS11 + "$"), (m) => ({ catIn: m[0].split("、") })],
  [/^攻擊力(\d+)以上$/, (m) => ({ atkAtLeast: n(m[1]) })],
  [/^處於異常狀態$/, () => ({ abnormal: true })],
  [/^處於詛咒狀態$/, () => ({ cursed: true })],
  [/^攻擊力(\d+)或HP(\d+)以上$/, (m) => ({ any: [{ atkAtLeast: n(m[1]) }, { hpStatAtLeast: n(m[2]) }] })], // 推測：兩個條件任一成立
  [/^(任務中回答的問題類型(?:的)?顏色(?:總)?數量為)?(\d+)(?:種顏色|色)以上$/, (m, tot) => (m[1] || tot ? { counterAtLeast: { colorsTotal: n(m[2]) } } : { colorsAtLeast: n(m[2]) })], // 「任務中回答的…顏色數量」＝整場累計的顏色總數（counters.colorsTotal）
  [/^若為隊長$/, () => ({ leader: true })],
  [/^(?:若)?(?:處於)?決鬥(?:狀態|型態)$/, () => ({ duel: true })], // 第十二批：決鬥狀態（引擎 condOK：u.duel 或規則 assumeDuel）
  [/^(\d+)連鎖(?:以上)?$/, (m) => ({ chainAtLeast: n(m[1]) })],
];
const condPhrase = (s, text = "") => { for (const [re, f] of CP11) { const m = s.match(re); if (m) return f(m, /任務中回答的問題類型/.test(text)); } return null; };
const CPSRC = `(?:若)?處於(?:詛咒(?:狀態)?(?:或|、)(?:異常|複屬性封印)狀態|複屬性封印狀態|異常狀態|詛咒狀態)|提升基礎能力數值或強化反轉狀態|攻擊力\\d+或HP\\d+以上|HP\\d+以上|攻擊力\\d+以上|(?:任務中回答的問題類型(?:的)?顏色(?:總)?數量為)?\\d+(?:種顏色|色)以上|若為隊長|\\d+連鎖(?:以上)?|(?:若)?(?:處於)?決鬥(?:狀態|型態)|${CATS11}`;
// 「（效果值：A，條件：B）」→「（效果值：A），條件時又再提升（效果值：B-A）」（B＝條件成立時的總值；推測：加成＝差值，同 [A%,B%] 的慣例）。B<A 不動。
export function r11pre(text) {
  // 第十二批：憑運氣的範圍（效果值：A～B[、C～D]）＝取中間值（推測：期望值）；「憑運氣」三個字拿掉，後面照一般的「提升給予敵方的傷害」處理
  if (/憑運氣/.test(text) && /（效果值：-?\d+[~～]\d+/.test(text)) text = text.replace(/憑運氣/g, "").replace(/（效果值：(-?\d+)[~～](\d+)(?:、(-?\d+)[~～](\d+))?）/g, (s, a, b, c2, d) => `（效果值：${Math.round((n(a) + n(b)) / 2)}${c2 != null ? "、" + Math.round((n(c2) + n(d)) / 2) : ""}）`);
  text = text.replace(/依照(?:HP|攻擊力)(?:能力)?數值(?=(?:提升|連續攻擊|對|給予)[^（]*（效果值：\d+[，、](?:HP|攻擊力)\d+以上)/g, ""); // 「依照HP能力數值…（效果值：A，HP N以上時：B）」：前導字拿掉，數值分段交給下面
  text = text.replace(new RegExp(`依照(?:回答)?問(?:題|答)類型(?=[^（，。；]*（效果值：\\d+[，、]${CATS11}：)`, "g"), ""); // 類別分段：這題的類別（ans.cat）在清單裡就用後面的值
  return text.replace(new RegExp(`（效果值：(\\d+)[，、](${CPSRC.replace("|(?:任務中回答的問題類型(?:的)?顏色(?:總)?數量為)?\\d+(?:種顏色|色)以上", "")
    .replace("|若為隊長", "").replace("|\\d+連鎖(?:以上)?", "")})(?:時)?：(\\d+)）`, "g"), (s, a, cp, b) => (n(b) >= n(a) && cp !== "處於詛咒或異常狀態" && !(/決鬥/.test(cp) && /弱化|中毒/.test(text)) && condPhrase(cp) ? `（效果值：${a}），${cp}時又再提升（效果值：${n(b) - n(a)}）` : s));
}
function asRound11post(c, text) {
  const lastTB = () => [...c.fx].reverse().find((f) => f.type === "asTeamBuff");
  // 擁有複屬性的精靈又再依照隊伍中的「X」與「Y」的精靈愈多提升愈多（效果值：N）（上限：5階段）：只加在有複屬性的隊友身上，每多一隻 +N
  take(c, /[，；。]?擁有複屬性的精靈(?:時)?又再依照隊伍中的((?:[＜「][^＞」]+[＞」][與或、]?)+)的精靈愈多提升愈多（效果值：(\d+)）(?:（上限：\d+階段）)?/, (m) => { const b = lastTB(), who = parseWho(m[1]); if (!b || !who) return false; b.subPerCount = { who, eff: n(m[2]) }; });
  take(c, /[，；]?擁有複屬性的精靈(?:時)?(?:又再|再)提升(?:攻擊力)?（效果值：(\d+)）/, (m) => { const b = lastTB(); if (!b || b.subBonus) return false; b.subBonus = { any: true, value: n(m[1]) }; });
  take(c, /[，；]?擁有複屬性的精靈提升更多（效果值：(\d+)）/, (m) => { const h = [...c.fx].reverse().find((f) => f.type === "asHeal"); if (!h || h.subBonus) return false; h.subBonus = { any: true, value: n(m[1]) }; });
  // 回答時間越快又再提升（效果值：a、b）（上限：K階段）：a、b 依序對應前面句子裡提到的兩種效果（回復／攻擊力／減輕／傷害），每個加 值×K（同「若回答快則」：預設答得快；推測）
  take(c, /[，；]?回答時間越快又再提升（效果值：(\d+)、(\d+)）（上限：(\d+)階段）/, (m) => {
    const off = m[m.length - 2], pre = text.slice(0, off).split(/[。；]/).pop(), order = [];
    for (const x of pre.matchAll(/回復|攻擊力|減輕|連續攻擊|傷害/g)) { const t = { 回復: "asHeal", 攻擊力: "asTeamBuff", 減輕: "asPartyReduce", 連續攻擊: "asDamage", 傷害: "asDamage" }[x[0]]; if (!order.includes(t)) order.push(t); }
    if (order.length < 2) return false;
    const tg = order.slice(0, 2).map((t) => [...c.fx].reverse().find((f) => f.type === t));
    if (tg.some((f) => !f)) return false;
    tg.forEach((f, i) => (f.extra ||= []).push({ cond: { fastAnswer: true }, eff: n(m[1 + i]) * n(m[3]) }));
  });
  // 「X 越多，越使全體隊友的全屬性傷害失效（效果值：N）」：每多一隻（種）+N，最多 5 階段；只有 perCount 的失效值（value 0）一律加在已有的失效值上（推測）
  take(c, /[，；。]?隊伍中(?:的)?((?:[＜「][^＞」]+[＞」][與或、]?)+|單屬性|純屬性|包含的屬性|持有的屬性)(?:的)?(?:精靈)?(?:數)?越多，?越使全體隊友的全屬性傷害失效（效果值：(\d+)）(?:（上限：\d+階段）)?/, (m) => {
    const who = /^(?:單屬性|純屬性)$/.test(m[1]) ? { who: { anyPure: true } } : /屬性$/.test(m[1]) && !/[＜「]/.test(m[1]) ? { attrs: true } : { who: parseWho(m[1]) };
    if (who.who === null) return false;
    const turns = (text.match(/^【持續回合數：(\d+)回合】/) || [])[1];
    c.fx.push({ type: "asAllyBlock", value: 0, turns: turns ? n(turns) : 1, perCount: [{ ...who, eff: n(m[2]) }] });
  });
  take(c, /[，；]?問題類型擁有2種顏色時則可(\d+)連擊，3種顏色時則可(\d+)連擊/, (m) => { const d = [...c.fx].reverse().find((f) => f.type === "asDamage"); if (!d) return false; d.hitsAlt = [].concat(d.hitsAlt || [], { cond: { colorsAtLeast: 2 }, hits: n(m[1]) }, { cond: { colorsAtLeast: 3 }, hits: n(m[2]) }); });
  // 「N連鎖時／問題類型擁有N種(以上的)顏色時，可M連擊（或連續攻擊M次），並提升／加重（連擊／特效）傷害（效果值：X）」：條件成立時連擊數改為 M，效果值再加 X
  take(c, /[，；]?(?:(\d+)連鎖時|問題類型擁有(\d)種(?:以上的)?顏色時)(?:則)?(?:可(\d+)連擊|連續攻擊(\d+)次)，?(?:並|再|又再)*(?:提升|加重)(?:連擊|特效)?傷害（效果值：(\d+)）/, (m) => {
    const d = [...c.fx].reverse().find((f) => f.type === "asDamage"); if (!d) return false;
    const cond = m[1] ? { chainAtLeast: n(m[1]) } : { colorsAtLeast: n(m[2]) };
    d.hitsAlt = [].concat(d.hitsAlt || [], { cond, hits: n(m[3] || m[4]) }); (d.extra ||= []).push({ cond, eff: n(m[5]) });
  });
  const X = ["asDamage", "asHeal", "asTeamBuff", "asPartyReduce", "asChain"];
  // 「條件時又再提升／加重傷害（效果值：N）」＝掛在前一個效果的 extra（引擎各型別各自把 extra 加進效果值）
  take(c, new RegExp(`[，；]?(${CPSRC})時(?:則)?(?:又)?(?:再(?:提升|加重)(?:攻擊力|特效傷害|傷害)?|(?:回復|恢復)更多)（效果值：(\\d+)）`), (m) => {
    const cond = condPhrase(m[1], text), d = [...c.fx].reverse().find((f) => X.includes(f.type));
    if (!cond || !d) return false;
    (d.extra ||= []).push({ cond, eff: n(m[2]) });
  });
}
function asRound11(c, push, text) {
  // 句首條件（和 markConds 一樣：把條件換成空白、記下結束位置，接著的效果就掛上 c.cur）
  const condPre = (re, fn) => { c.rest = c.rest.replace(new RegExp(re.source, "g"), (...m) => { const off = m[m.length - 2], s0 = m[0]; c.condEnd.set(off + s0.length, fn(m)); return " ".repeat(s0.length); }); };
  condPre(/隊伍中只有自己是([火水雷光闇無])屬性時，?(?:可)?/, (m) => ({ onlySelfAttr: m[1] })); // 隊伍裡（含倒下的）只有自己帶這個屬性
  condPre(/若為隊長時，(?:連續答對(\d+)題可)?/, (m) => (m[1] ? { leader: true, chainAtLeast: n(m[1]) } : { leader: true }));
  // EX-AS 的精靈越多，會使全體隊友對敵方的行動進行反擊（效果值：N）：每隻 EX-AS 精靈 +N（上限 5 階段）
  take(c, /EX-AS的精靈越多，?會使全體隊友對敵方的行動進行反擊（效果值：(\d+)）(?:（上限：\d+階段）)?/, (m) => { push({ type: "asCounter", who: "team", turns: 1, eff: 0, perCount: [{ ex: true, eff: n(m[1]) }] }); });
  take(c, /發動特攻攻擊以/, () => {}); // 「特攻」＝只打該屬性的敵人：後面的 onlyAttr 已經表示
  take(c, R("(?<!提升)給予(AT)屬性敵方(單體|全體)巨大傷害（效果值：(\\d+)）"), (m) => { push({ type: "asDamage", target: T(m[2]), eff: n(m[3]), onlyAttr: { attrs: attrList(m[1]), except: false } }); });
  take(c, R("[，；]?提升對(AT)屬性敵方的傷害（效果值：(\\d+)）"), (m) => { push({ type: "asDamage", target: "single", eff: n(m[2]), onlyAttr: { attrs: attrList(m[1]), except: false } }); });
  // AS 的「賦予增加連鎖數的效果（效果值：N）」＝asChain（只加在當回合的 AS 傷害，同 EX-AS）
  take(c, /[，；。]?(?:並)?賦予增加連鎖數的效果（效果值：(\d+)）/, (m) => { push({ type: "asChain", value: n(m[1]) }); });
}
// 舊式方括號 [A%, B%, …]：第一個值＝基礎效果，之後每個值＝一個「條件再提升／回復更多」子句的合計值（推測：同 [A%,B%] 的慣例，加成＝與前一個值的差）。
// 傷害類寫總倍率（200%→效果值 100），攻擊力／回復／吸收寫效果值本身（+30%→30）。這裡把它改寫成既有規則認得的「（效果值：N）」寫法。
const DMGW = /傷害|連續攻擊|連擊|特效|分散/;
export function brk11(text, ss = false) {
  if (ss) text = text.replace(/\s*\[(?:目前血量|持續\d+回合)\]/g, "").replace(/(再減少\d+%)(?!HP)/g, "$1HP"); // SS：只是註記的方括號
  const m = text.match(/^([^[\]]*?)\s*\[([^\]?~～]*)\]$/);
  if (!m) return ss ? text : text;
  if (/夥伴數|憑運氣|孤注|連續\d+次攻擊|可連續攻擊\d+次且|抽籤|隨機/.test(text)) return text;
  const spread = /平均分散\]$/.test(text); // 分散攻擊：[A%, B%平均分散]
  const vals = m[2].replace(/平均分散$/, "").split(/[,/]/).map((v) => v.trim().match(/^(?:各|分別共|每回合)?(\+|共|x)?\s*(\d+)\s*%$/));
  if (!vals.length || vals.some((v) => !v)) return text;
  const nums = vals.map((v) => ({ plus: v[1] === "+" || v[1] === "x", v: n(v[2]) }));
  const pieces = (spread ? m[1].replace(/^((?:\d+連鎖時?可?)?)(?:給予敵方全體|對敵方全體|以聖劍消滅敵方全體)[^，；]*?(?=，|；|$)/, "$1對敵方全體發動分散攻擊") : m[1]).replace(/^不論敵方人數多寡，/, "").replace(/。$/, "").replace(/可以連續/g, "可連續").replace(/連續答對(\d+)題(?=且|時)/g, "$1連鎖").replace(/給予([^，；]*?屬性敵方(?:單體|全體))(?:極大|超級大|特大|大)傷害/g, "給予$1巨大傷害").replace(/可給予(?:超級)?毀滅性傷害/g, "可提升給予敵方的傷害").replace(/HP全滿時/g, "剩餘HP在100%以上時").replace(/再給予特效傷害/g, "再加重傷害").replace(/發動特攻攻擊以/g, "").replace(/^少許回復/, "回復").replace(/回復(全體隊友|我方全體)[^，；（]*?HP(?:喵)?/g, "回復$1的HP").replace(/(?:巨幅|超絕)(?=提升)/g, "").replace(/＆/g, "，並").replace(/(?:極大|特大|超大|大|中|少)量HP/g, "的HP").replace(/(?:極大幅|特大幅|大幅|中幅|小幅)/g, "").replace(/[，；](?=並)/g, "，").split(/[，；]/).map((p) => p.replace(/^[並且又]/, "").replace(/^(?:又)可/, "可"));
  let i = 0, prev = null, ok = true;
  const out = pieces.map((p) => {
    const extra = /(?:又再|再|更多)/.test(p) && /時/.test(p);
    if (extra && /連續攻擊\d+次/.test(p)) ok = false;
    if (extra) {
      if (/顏色增加時/.test(p)) { const r = nums.slice(i); i = nums.length; if (prev == null || r.length !== 2) { ok = false; return p; } return p + `（效果值：${r[0].v - prev}、${r[1].v - prev}）`; }
      const cur = nums[i++]; if (!cur || prev == null) { ok = false; return p; }
      const d = cur.v - prev; prev = cur.v;
      return d >= 0 ? p.replace(/^若為?([^，]*?)時/, (s, r) => (/連鎖|HP|顏色/.test(r) || r === "隊長" ? s : `種族為${r.replace(/或/g, "、")}時`)).replace(/^若種族為([^，]*?)(?:時|可)/, "種族為$1時").replace(/^敵方若為/, "敵方若為") + `（效果值：${d}）` : (ok = false, p);
    }
    if (!/提升|回復|給予|連續攻擊|發動|對|吸收|加重|分散/.test(p) || /異常狀態|加\d+的效果/.test(p)) return p;
    const cur = nums[i++]; if (!cur) { ok = false; return p; }
    prev = cur.v;
    const isDmg = DMGW.test(p) && !/攻擊力|回復|吸收/.test(p);
    if (isDmg && cur.plus) { ok = false; return p; }
    return p + `（效果值：${isDmg && !ss ? cur.v - 100 : cur.v}）`;
  });
  if (!ok || i !== nums.length) return text;
  return out.join("，");
}

// ---------- 第十一批：SS（盤面多效果、中毒再提升）----------
const PK11 = "提升攻擊力|特殊技能充填|技能充填|增加連鎖數|減少連鎖數|連鎖數加\\d+|減輕\\d+%傷害|減輕(?:全屬性)?傷害|回復HP|回復";
// 盤面效果的片語 → 欄位（engine panelSpecial：atk／charge／chain／reduce／heal）；回傳 [欄位, 內建數值|null]（null＝吃一個「效果值」）
function panelKeys(list) {
  const segs = list.split(/、|和|及|與/).filter(Boolean), out = [];
  for (const g of segs) {
    let m;
    if (g === "提升攻擊力") out.push(["atk", null]);
    else if (/技能充填$/.test(g)) out.push(["charge", null]);
    else if (g === "增加連鎖數") out.push(["chain", null]);
    else if (g === "減少連鎖數") out.push(["chain", "neg"]); // 效果值寫 -10 就是 -10（寫正數也當減少）
    else if ((m = g.match(/^連鎖數加(\d+)$/))) out.push(["chain", n(m[1])]);
    else if ((m = g.match(/^減輕(\d+)%傷害$/))) out.push(["reduce", n(m[1])]);
    else if (/^減輕(?:全屬性)?傷害$/.test(g)) out.push(["reduce", null]);
    else if (/^回復(?:HP)?$/.test(g)) out.push(["heal", null]);
    else return null;
  }
  return out;
}
function ssRound11(c, fx, text) {
  const PANEL = /將(?:所有)?問題類型化為|賦予問題類型|問題類型(?:增加|提升|技能)/.test(text);
  // 賦予問題類型 提升攻擊力、技能充填和減少連鎖數 的效果（效果值：800、3、-10）：盤面效果各欄位（每種顏色數相同）
  take(c, new RegExp("(?<!又再)賦予(?:問題類型)?((?:" + PK11 + ")(?:(?:、|和|及|與)(?:" + PK11 + "))*)的效果（效果值：(-?\\d+(?:、-?\\d+)*)）"), (m) => {
    if (!PANEL) return false;
    const ks = panelKeys(m[1]); if (!ks) return false;
    const vs = m[2].split("、").map(Number), t = {}; let i = 0;
    for (const [k, v] of ks) { const x = v === null ? vs[i++] : v === "neg" ? -Math.abs(vs[i++]) : v; if (x === undefined) return false; t[k] = x; }
    if (i !== vs.length) return false;
    fx.push({ type: "panelSpecial", c1: t, c2: { ...t }, c3: { ...t } });
  });
  // 依照問題類型顏色數賦予…（1種顏色效果值：a、b）（2種顏色效果值：…）（3種顏色效果值：…）
  take(c, new RegExp("依照問題類型(?:的)?顏色(?:數量)?賦予問題類型((?:" + PK11 + ")(?:(?:、|和|及|與)(?:" + PK11 + "))*)的效果（1種顏色效果值：(-?\\d+(?:、-?\\d+)*)）（2種顏色效果值：(-?\\d+(?:、-?\\d+)*)）（3種顏色效果值：(-?\\d+(?:、-?\\d+)*)）"), (m) => {
    const ks = panelKeys(m[1]); if (!ks) return false;
    const mk = (s) => { const vs = s.split("、").map(Number), t = {}; let i = 0; for (const [k, v] of ks) t[k] = v === null ? vs[i++] : v === "neg" ? -Math.abs(vs[i++]) : v; return t; };
    fx.push({ type: "panelSpecial", c1: mk(m[2]), c2: mk(m[3]), c3: mk(m[4]) });
  });
  // 盤面效果：陷入詛咒／異常狀態時又再提升（效果值：a、b）＝同欄位再加（引擎 panelSpecial.extra 在 cond 成立時加上）
  take(c, /[；，]?(?:陷入|處於)詛咒狀態或異常狀態時又再提升（效果值：(-?\d+(?:、-?\d+)*)）/, (m) => {
    const p = last(fx, "panelSpecial"); if (!p) return false;
    const keys = Object.keys(p.c1), vs = m[1].split("、").map(Number); if (keys.length !== vs.length) return false;
    (p.extra ||= []).push({ cond: { abnormal: true }, add: Object.fromEntries(keys.map((k, i) => [k, vs[i]])) });
  });
  // 自身處於中毒狀態時又再提升（效果值：N）：加在前一個攻擊提升／傷害／回復（extra＋cond poisoned）
  take(c, /[，；]?自身處於中毒狀態時又再提升（效果值：(\d+)）/, (m) => {
    const d = last(fx, ["atkBuff", "damage", "heal"]); if (!d) return false;
    (d.extra ||= []).push({ cond: { poisoned: true }, value: n(m[1]) });
  });
}

// ---------- 第十二批（SS）----------
const LINKN = { 兩: 2, 三: 3, 四: 4 };
function ssRound12(c, fx, text) {
  if (c.questMax && fx.length) fx[0].questLimit = c.questMax;
  // 再依照以此技能給予敵方最後一擊的次數增加技能可使用的次數（每1名1次，保留次數上限：K次）：擊倒一隻＝可用次數 +1（保留上限 K；推測：每次施放後結算）
  take(c, /，?再依照以此技能給予敵方最後一擊的次數增加技能可使用的次數（每1名1次，保留次數上限：(\d+)次）/, (m) => { if (!fx.length) return false; fx[0].lastHitReserve = n(m[1]); });
  // 依照回答正確的回答數輪流給予敵方單體連續的X、Y屬性傷害（效果值：N）（上限：K階段）：每答對一題多一擊（最多 K），屬性輪流；每擊 N%（推測：效果值是每擊的）
  take(c, R("依照回答正確的回答數輪流給予敵方單體連續的(AT)屬性傷害（效果值：(\\d+)）(?:（上限：(\\d+)階段）)?"), (m) => { fx.push({ type: "rotateDamage", attrs: attrList(m[1]), pct: n(m[2]), max: n(m[3] || 99), ignoreReflect: /無視技能反彈/.test(text) }); });
  // 領域：答對問答時增加「特殊技能所需答對數」累積次數（取代技能充填）。推測：全答對；答對 +right（指定類別 +cat），技能充填與消除技能充填對象失效（只剩這個累積）
  take(c, /賦予領域內?「((?:[『「＜][^』」＞]+[』」＞])+)(?:的)?全體隊友答對問答時增加特殊技能所需答對數累積次數[，、]答錯問答時減少累積次數的效果（答對時：\+(\d+)(?:，((?:動漫和遊戲|生活常識|文科|理科|體育|演藝|國語|計算)(?:、(?:動漫和遊戲|生活常識|文科|理科|體育|演藝|國語|計算))*)：\+(\d+))?，答錯時：-(\d+)）」(\d+)回合(?:（使對象精靈的技能充填及消除技能充填的效果失效）)?/, (m) => {
    const who = parseWho(m[1].replace(/[『』]/g, (x) => (x === "『" ? "「" : "」"))); if (!who) return false;
    fx.push({ type: "accumField", who, turns: n(m[6]), right: n(m[2]), ...(m[3] ? { cats: m[3].split("、"), catRight: n(m[4]) } : {}), wrong: n(m[5]) });
  });
  // 生成題型連結／生成問題屬性連結：盤面效果，連結 N 個問題 T 回合。推測：連結的問題視為答對，每題回答正確時的傷害提升＝AS 傷害加上效果值（每回合一次）；「減少」＝敵方傷害減輕。
  // 沒有任何效果值的連結：推測＝每個多連結的問題多算一次答對（連鎖 +N−1）。
  take(c, /(?:使用|消耗)全體隊友MAXHP的(\d+)%，?(?=連結)/, (m) => { fx.push({ type: "teamDamagePct", pct: n(m[1]) }); });
  take(c, /連結(?:指定的)?(\d+|[兩三四])個同(?:屬性|類型)問題(\d+)回合/, (m) => { fx.push({ type: "panelLink", count: LINKN[m[1]] || n(m[1]), turns: n(m[2]) }); });
  take(c, /依照(?:HP|攻擊力)能力數值連結指定的同類型問題(\d+)回合，（連結數：(\d+)個，(?:HP|攻擊力)\d+以上時：(\d+)個）/, (m) => { fx.push({ type: "panelLink", count: n(m[2]), turns: n(m[1]), countAlt: n(m[3]) }); });
  const lk = () => last(fx, "panelLink");
  take(c, /[；，（]?每1題回答正確時，?造成的傷害會(減少|提升)(?:（效果值：(\d+)）|「效果值：(\d+)」）)/, (m) => { const l = lk(); if (!l) return false; l[m[1] === "減少" ? "reduce" : "atk"] = n(m[2] || m[3]); });
  take(c, /[，；]?(?:且|並且)?提升每題回答正確時造成的傷害（效果值：(\d+)）/, (m) => { const l = lk(); if (!l) return false; l.atk = n(m[1]); });
  take(c, /[；，]?每1題回答正確時，提升造成的傷害（效果值：(\d+)）(?:若處於詛咒或異常狀態，可造成的傷害更高（效果值：(\d+)）)?/, (m) => { const l = lk(); if (!l) return false; l.atk = n(m[1]); if (m[2]) l.extra = [{ cond: { abnormal: true }, value: n(m[2]) - n(m[1]) }]; });
  take(c, /[；，]?每1題回答正確時，依照隊伍中((?:[「＜][^」＞]+[」＞])+)的精靈越多提升造成的傷害（效果值：(\d+)）（上限：\d+階段）/, (m) => { const l = lk(), who = parseWho(m[1]); if (!l || !who) return false; l.atk = 0; l.perCount = [{ who, eff: n(m[2]) }]; });
  // 逐漸回復的其他寫法（自己／沒寫對象／附帶提升攻擊力）
  const seal = /發動中無法行動/.test(text);
  take(c, /逐漸回復全體隊友的HP，並?提升攻擊力(\d+)回合（效果值：(\d+)、(\d+)）/, (m) => { const t = n(m[1]); fx.push({ type: "regen", pct: n(m[2]), turns: t }, { type: "atkBuff", value: n(m[3]), turns: t }); if (seal) fx.push({ type: "selfSeal", turns: t }); });
  take(c, /逐漸回復自己的HP(\d+)回合(?:（效果值：(\d+)）|\[每回合(\d+)%\])/, (m) => { fx.push({ type: "regen", pct: n(m[2] || m[3]), turns: n(m[1]), selfOnly: true }); });
  take(c, /，?(?:並)?逐漸回復HP(\d+)回合（效果值：(\d+)）/, (m) => { fx.push({ type: "regen", pct: n(m[2]), turns: n(m[1]) }); });
  take(c, /，?並?消耗(\d+)連鎖(?=\s*$|\s*無視技能反彈)/, (m) => { const d = last(fx, "ratioDamage"); if (!d) return false; d.reflectChain = n(m[1]); });
  take(c, /，?剩餘HP在(\d+)%以下時回復更多（效果值：(\d+)）/, (m) => { const d = last(fx, ["regen", "heal"]); if (!d) return false; (d.extra ||= []).push({ cond: { hpBelow: n(m[1]) }, value: n(m[2]) }); }); // 逐漸回復在最前面時，前面的通用規則還沒有 regen 可掛
  panelTurns(c);
}
// 「賦予減輕全屬性傷害及技能充填的效果（效果值：15、2，持續回合數：3）」（SS／AS 共用）：盤面效果 T 回合
function panelTurns(c) {
  take(c, new RegExp("賦予((?:" + PK11 + ")(?:(?:、|和|及|與)(?:" + PK11 + "))*)的效果（效果值：(-?\\d+(?:、-?\\d+)*)，持續回合數：(\\d+)）"), (m) => {
    const ks = panelKeys(m[1]); if (!ks) return false;
    const vs = m[2].split("、").map(Number), f = { type: "panelLink", turns: n(m[3]) }; let i = 0;
    for (const [k, v] of ks) { const x = v === null ? vs[i++] : v === "neg" ? -Math.abs(vs[i++]) : v; if (x === undefined || !["atk", "charge", "chain", "reduce"].includes(k)) return false; f[k] = x; }
    if (i !== vs.length) return false;
    c.fx.push(f);
  });
}

function asRound12post(c) {
  const fx = c.fx;
  // 依照隊伍中屬性種類數提升攻擊力（效果值：N）＝每多一種屬性 +N（最多 5；推測，同 perCount attrs）
  take(c, /依照隊伍中屬性種類數提升攻擊力（效果值：(\d+)）/, (m) => { fx.push({ type: "asTeamBuff", value: 0, perCount: [{ attrs: true, eff: n(m[1]) }] }); });
  // 問題類型的顏色增加時又再提升（效果值：A、B）[，回復量也提升（效果值：A、B）]：2 色再加 A、3 色總共再加 B（推測：同 [100%,150%,210%] 的總倍率寫法）；括號沒收尾的原文也收
  const colorsExtra = (d, a, b) => { (d.extra ||= []).push({ cond: { colorsAtLeast: 2 }, eff: a }, { cond: { colorsAtLeast: 3 }, eff: Math.max(0, b - a) }); };
  take(c, /[，；]?問題類型的顏色增加時(?:又再|再)?提升(?:給予敵方的傷害)?（效果值：(\d+)、(\d+)）?/, (m) => { const d = last(fx, ["asDamage", "asTeamBuff", "asHeal"]); if (!d) return false; colorsExtra(d, n(m[1]), n(m[2])); });
  take(c, /，?回復量也提升（效果值：(\d+)、(\d+)）/, (m) => { const d = last(fx, "asHeal"); if (!d) return false; colorsExtra(d, n(m[1]), n(m[2])); });
  // 賦予X屬性弱化效果（效果值：A，持續回合數：T、20ch以上：B、100ch以上：C）：連鎖分段（取達標的最後一段；推測同 byChain）
  take(c, R("賦予(AT)屬性弱化效果（效果值：(\\d+)，持續回合數：(\\d+)((?:、\\d+ch以上：\\d+)*)）"), (m) => {
    const tiers = [[0, n(m[2])], ...[...m[4].matchAll(/(\d+)ch以上：(\d+)/g)].map((x) => [n(x[1]), n(x[2])])];
    fx.push({ type: "asWeaken", value: tiers.length > 1 ? { byChain: tiers } : n(m[2]), turns: n(m[3]), attrs: [...m[1].replace(/[、‧]/g, "")] });
  });
  // 不為EX-AS的精靈時減輕全屬性傷害（效果值：N）：施放者不是 EX-AS 精靈才有（推測：以施放者判斷）
  take(c, /賦予全體隊友不為EX-AS的精靈時減輕全屬性傷害的效果（效果值：(\d+)）/, (m) => { fx.push({ type: "asPartyReduce", value: n(m[1]), stages: 1, cap: n(m[1]), cond: { notEx: true } }); });
  // 如果回答的問題類型的顏色總數量達到N色以上，則，賦予…（持續回合數）：盤面效果的條件
  c.rest = c.rest.replace(/如果回答的問題類型的顏色總數量達到(\d+)色以上，則，?/g, (...m) => { c.condEnd.set(m[m.length - 2] + m[0].length, { counterAtLeast: { colorsTotal: n(m[1]) } }); return " ".repeat(m[0].length); });
  take(c, /賦予(增加連鎖數|技能充填)的效果（效果值：(\d+)、持續回合數：(\d+)）/, (m) => { const f = { type: "panelLink", turns: n(m[3]), [m[1] === "技能充填" ? "charge" : "chain"]: n(m[2]) }; if (c.cur) f.cond = c.cur; fx.push(f); });
}
// 增加連鎖數N次，M連鎖時提升為K次，…（EX-AS 常見）：先改寫成一個不會被其他規則吃掉的片語，再由 asChainStages 收成 byChain（取達標的最後一段；推測）
export function stagePre(text) {
  return text.replace(/增加連鎖數(\d+)次((?:[，、]\d+連鎖時提升為\d+次)+)/g, (s0, a, rest) => `連鎖階段增加連鎖數[${a}${[...rest.matchAll(/(\d+)連鎖時提升為(\d+)次/g)].map((x) => "," + x[1] + ":" + x[2]).join("")}]`);
}
function asChainStages(c) {
  take(c, /[，。]?連鎖階段增加連鎖數\[(\d+)((?:,\d+:\d+)+)\]/, (m) => { c.fx.push({ type: "asChain", value: { byChain: [[0, n(m[1])], ...[...m[2].matchAll(/,(\d+):(\d+)/g)].map((x) => [n(x[1]), n(x[2])])] } }); });
}
