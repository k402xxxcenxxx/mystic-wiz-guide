// 黑貓維茲 戰鬥模擬器核心。規則來源與證據等級見 tools/MECHANICS.md。
// 純 ES module，node 與瀏覽器共用；資料（卡片／結晶／關卡）由呼叫端載入後傳入。

// 還沒完全驗證的機制都做成開關，預設值是目前最符合實戰的版本。
export const DEFAULT_RULES = {
  lMode: "ss2",                 // SS 模式的 L＝SS2 充滿就進（玩家確認，不看 EX-AS 條件）；"ss2AndEx"＝舊版（另要 EX-AS 條件達成）
  baseChargeAt: "turnEnd",      // 答對的 +1 充能在敵方行動後才加（幫手神雷晚一回合）
  amountBarrierOverflow: false, // 打破數值型結界的那一擊，溢出的傷害不進本體（實測 1 次：ReReChord3 5-1 王，破結界那擊顯示 0）
  fixedDmgHitsBarrier: true,    // 神雷等固定傷害會被結界吸收（5-2 Boss 實測）
  selfDmgPanelBeforeAS: false,  // 自傷題的扣血在 AS 回血之後
  asPartyReduce: true,          // 純粹夢魔 AS 的全屬性減傷在敵方回合生效
  rand: 1.0,                    // SS 亂數：0.95 最差／1.0 平均／1.08 最好
  crystalReleaseSlot: "first",  // 結晶彈解放每人第 1 個可解放的結晶
  assumeFastAnswer: true,       // 關掉＝每題都答得慢（所有「回答快」效果都沒有）
  answerTime: 4,                // 手順沒寫秒數時的回答時間：<4 秒（玩家說明）；「N秒內」效果要 N ≥ 回答秒數，手順可寫「2秒內」刻意答快
  asSlots: null,                // 這題能發動 AS 的卡＝由左數 N 張（答題計時條的「N張」，越慢越少；EXCELLENT＝全部；使用者 2026-12-12）；null＝全部
  basicAttack: true,            // 沒有攻擊類 AS（或條件沒成立）的精靈答對時也打一下，效果值 0（實測：塔 1～3、7，庫耶斯 2-1）；false 只給單元測試隔離單一技能用
  enemyAffinity: true,          // 敵人打我方也算屬性相剋 ×1.5／×0.5（實測：偶像ω喵 封魔級 20 筆，雷打水 ×1.5、火打水 ×0.5）
  critMult: 3,                  // 爆擊傷害 3 倍；爆擊無視鐵壁，黃金鐵壁不行（玩家提供）
  critPanel2: 20, critPanel3: 40, // 天然 2 色題 20%、天然 3 色以上（含 ALL）40% 爆擊；轉換出來的題目不附帶（玩家實測，部分關卡如此）
  chargeOnce: true,             // 技能充填：吃過一次後，到自己放 SS 之前，其他充填效果都無效，只剩答題基本 +1（玩家實戰確認 2027-01-01）。寫「可重複」的和敵人給的除外
  barrierNeedsAll: false,       // 屬性結界：true＝所有顏色都破了才打得進本體（ReReChord3 5-1 王看起來是這樣）；false＝自己那色破了就行（5-2 王）。還沒確認，排手順兩種都要過
  chainMadPerHit: true,         // 關卡效果「連鎖狂化」的所受傷害：true＝敵人每打一下都加（保守）；false＝每位隊友每回合只加一次。沒查到是哪一種
  luckyProc: false,             // 機率類潛能（九死一生 N%、延遲 N%、頭目戰 N% 發動）：false＝只算 100%（保守）；true＝機率 ≥50% 視為必定發動
  subAttrMult: 0.5,             // 複屬性 AS 副屬性那一輪的傷害倍率（5-2 T3：伊萊恩闇／雷 ≈0.53、幫手光 ≈0.56、拉吉特 ≈0.47；推定 0.5）
  lCheckInSS: true,             // SS 階段充滿 SS2 就立刻進 L、打神雷（5-2 T2 實測：幫手 SS1 自充 8 後，神雷在天穹之前；推翻 5-1 以血量推的結論）
  lAfterAS: true,               // 答題時「進 L」在 AS 之前（5-2：純粹夢魔這題就用 AS2 的阻隔），但神雷在 AS 之後才打（5-1：中間 222 萬時神雷先打會在回血前殺掉，實戰全員存活）            // SS 階段充滿 SS2 時不會立刻進 L（5-1 實戰中間的血量推得）；要到答題／回合開始才判定       // 「若回答快／2 秒內回答則加重」：假設每題都答得快
};

import { ATTR_SCALE, UNIFY_SCALE } from "./skillfx.js";
import { fmtTurn, NOTURN } from "./stagewiki.js";
import { parseExEffect } from "./potfx.js";
import { parseBigCond } from "./skillfx-more.js";
import { bigFx } from "./fx-compat.js";

const STRONG = new Set(["火>雷", "雷>水", "水>火", "光>闇", "闇>光"]);
const TRI = ["火", "水", "雷"];
export function aff(a, d) {
  if (STRONG.has(`${a}>${d}`)) return 1.5;
  if (STRONG.has(`${d}>${a}`) && TRI.includes(a) && TRI.includes(d)) return 0.5;
  return 1;
}

// ---------- 小工具 ----------
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const fmt = (n) => Math.round(n).toLocaleString("en-US");
const pick = (v, ctx) => {
  // 數值可以是常數，或依屬性數／結晶數／連鎖數分段
  if (typeof v === "number") return v;
  if (v == null) return 0;
  if (v.byAttrs) return tier(v.byAttrs, ctx.attrCount);
  if (v.byCrystals) return v.byCrystals[Math.min(ctx.crystals, v.byCrystals.length - 1)];
  if (v.byChain) return tier(v.byChain, Math.max(0, ctx.chain)); // 負連鎖（法則反轉）算最低段;
  if (v.byColors) return tier(v.byColors, ctx.colors ?? 1);
  if (v.byTime) return (v.byTime.tiers.find(([s]) => ctx.sec <= s) ?? [0, v.byTime.base])[1]; // 依回答秒數：tiers 由小到大列「N秒內」，都不符合＝N秒以上（base）；tiers 要照秒數遞增排
  if (v.bySsUsed) return tier(v.bySsUsed, ctx.ssUsed ?? 0);
  if (v.byAttrTypes) return tier(v.byAttrTypes, ctx.attrCount);
  if (v.byHitsTaken) return tier(v.byHitsTaken, ctx.hitsTaken ?? 0);
  if (v.byAsHits) return tier(v.byAsHits, ctx.asHits ?? 0);
  if (v.bySwaps) return tier(v.bySwaps, ctx.swaps ?? 0);
  if (v.byHealed) return tier(v.byHealed, ctx.healed ?? 0);
  if (v.byDmgTaken) return tier(v.byDmgTaken, ctx.dmgTaken ?? 0);
  if (v.byColorsTotal) return tier(v.byColorsTotal, ctx.colorsTotal ?? 0);
  if (v.byIcons) return tier(v.byIcons, ctx.icons ?? 0);
  if (v.byCats) return tier(v.byCats.tiers, v.byCats.cats.reduce((a, k) => a + (ctx.counters?.["cat:" + k] || 0), 0)); // 回答類別次數（任務累計）
  if (v.byEnemyHp) return tier(v.byEnemyHp, ctx.enemyHp ?? 0); // 敵方合計 HP（未滿門檻＝前一段）
  throw new Error("看不懂的數值 " + JSON.stringify(v));
};
function tier(table, x) { // table: [[門檻, 值], ...] 由小到大
  let out = 0;
  for (const [th, val] of table) if (x >= th) out = val;
  return out;
}

// ---------- 建立隊伍 ----------
// 開了哪些潛能：spec.potsOn（10 個 true/false，可以個別開關）優先，否則開前 spec.pots 個
export function openPots(card, spec = {}) {
  const on = spec.potsOn;
  return card.potentials.filter((_, i) => (on ? !!on[i] : i < (spec.pots ?? 10)));
}
function makeUnit(card, spec, db, slot) {
  if (!card) throw new Error(`資料庫沒有這張卡：${spec.card}（請先依 sim/README 建卡片資料）`);
  const pots = spec.pots ?? 10;
  const crystals = (spec.crystals || []).map((n) => {
    const c = db.crystals[n];
    if (!c) throw new Error(`資料庫沒有這個結晶：${n}`);
    return { name: n, fx: c.fx, releasable: c.releasable !== false, active: true };
  });
  const mana = spec.mana ?? 200;
  let hp = card.base.hp + mana, atk = card.base.atk + mana;
  const u = {
    name: spec.label || card.short || card.name, card, slot, pots, crystals, spec,
    attrs: card.attr, dmgMult: 1, takenMult: 1, takenBy: [], takenFlat: [], quick: 0, chainStart: 0, immune: new Set(),
    statUp: { hp: 0, atk: 0 }, charge: 0, inL: false, dead: false, asMult: 1, curse: 0,
  };
  u.exas = !!(spec.exas && (card.lCondition || card.as2?.exText)); // EX-AS 模式：不放 SS，L 由 EX-AS 條件進出（隊伍編輯選的）
  u.prevFull = true; // 開場 HP 全滿
  u.ex = { base: {}, left: null, mods: null, in: false }; // base＝上次離開 L 時的計數（次數型條件從這裡重新計）；left＝持續回合（null＝條件式）；mods＝L 期間答題的修飾
  applyCardStats(u, card, spec, crystals, hp, atk);
  return u;
}
// 卡片自身的能力值與潛能效果（makeUnit、變身都用）；first＝建立時才有開場類（加速、連鎖、中毒）
function applyCardStats(u, card, spec, crystals, hp, atk) {
  const first = u.cardHp == null;
  u.card = card; u.dmgMult = 1; u.takenMult = 1; u.takenBy = []; u.takenFlat = []; u.immune = new Set(); u.colorMult = undefined;
  u.achieve = [...openPots(card, spec), ...crystals].some((x) => x.fx.some((f) => f.type === "onAchieve")); // 有「達成…」型潛能／結晶：要計 HP 回滿、秒數等計數
  if (crystals.some((c) => c.fx.some((f) => f.type === "swapHpAtk"))) [hp, atk] = [atk, hp];
  const self = (f) => {
    switch (f.type) {
      case "selfStat": if (f.race && !f.race.includes(card.race)) break; hp += f.hp || 0; atk += f.atk || 0; break; // 只認 hp／atk 欄位；race＝「種族為 X 者」才有
      case "dmgMult": u.dmgMult *= f.value; hp += f.hp || 0; break;
      case "dmgTakenMult": if (f.attrs || f.races) u.takenBy.push(f); else u.takenMult *= f.value; break; // 指定屬性／種族敵人：依來襲敵人屬性、種族算（takenMult）
      case "dmgTakenFlat": u.takenFlat.push(f); break;
      case "colorDmgMult": u.colorMult = f; break;
      case "quickSkill": if (first) u.quick += f.value; break;
      case "chainStart": if (first) u.chainStart += f.value; break;
      case "immune": if (!f.ad) f.what.forEach((w) => u.immune.add(w)); break; // f.ad＝AD 段位機率型，simulate 依 adRank 另外加
      case "selfPoison": if (first) u.poison = f.value; break;
    }
  };
  openPots(card, spec).forEach((p) => p.fx.forEach(self));
  crystals.forEach((c) => c.fx.forEach(self));
  u.cardHp = hp; u.cardAtk = atk;
}

// 佩刀結晶「塗滿弱化的刀」（玩家確認）：只有佩刀結晶自己被無效／被拆才觸發（不是免疫擋下技能，也不是同一位其他結晶被拆）。fxs＝被拆的那幾顆結晶的 fx
// 拆結晶的順序是後裝的先拆（裝 1→2 就拆 2→1，三顆 3→2→1；brokenCrystals），佩刀是否被拆依它在第幾格、這次拆幾顆。
// 敵方技能（強制奪取潛在結晶）→ 弱化發動的那隻敵人；隊友技能（結晶彈、結晶解放強化）→ 弱化發動技能的那位隊友（照原文「賦予目標對象」）。
// shortcut: 弱化數值取 swordWeak.enemy％（持續回合 ∞）：敵人是全屬性弱化，隊友是受傷 ×(1+N%)（takenMult）
const brokenCrystals = (u, n) => u.crystals.filter((c) => c.active).slice(-n).reverse(); // 後裝的先拆
function swordTrigger(st, holder, fxs, src) {
  for (const f of fxs) if (f.type === "swordWeak") {
    if (src.enemy) { for (const a of ["火", "水", "雷", "光", "闇"]) src.enemy.weaken[a] = Math.max(src.enemy.weaken[a] || 0, f.enemy); log(st, `　　${holder.name} 的佩刀：${src.enemy.pos} 全屬性弱化 ${f.enemy}%`); }
    else if (src.ally) { src.ally.takenMult *= 1 + f.enemy / 100; log(st, `　　${holder.name} 的佩刀：${src.ally.name} 全屬性弱化 ${f.enemy}%（受傷 ×${1 + f.enemy / 100}）`); }
  }
}
const unitFx = (u) => [...openPots(u.card, u.spec), ...u.crystals.filter((c) => c.active)].flatMap((x) => x.fx); // 潛能＋結晶的所有 fx
const META0 = (st) => ({ wasLB: false, totalBefore: enemyTotal(st), ss: { fx: [] } }); // 潛能觸發效果走 ssEffect 時用的空 meta
const procOK = (st, f) => f.p == null || f.p >= 100 || (st.rules.luckyProc && f.p >= 50); // 機率類效果算不算發動
export function buildParty(run, db, rules = DEFAULT_RULES) {
  const roster = run.team.map((t, i) => makeUnit(db.cards[t.card], t, db, i));
  const helper = run.helper ? makeUnit(db.cards[run.helper.card], run.helper, db, -1) : null;
  const party = [...roster];
  const benched = [];
  // 幫手在候補：帶蛋糕結晶的精靈在手順裡「NP換幫手」才換上場（swapToHelper）
  const st = {
    rules: { ...DEFAULT_RULES, ...rules, ...(run.rules || {}) },
    party, benched, all: [...party], helper,
    enemies: [], battle: 0, turn: 0, chain: 0, answers: 0, log: [], events: [], cur: null, evPhase: "先制",
    panel: null, team: { limitBreak: 0, adversity: 0, panelSpecial: null, panelReduce: 0, asReduce: 0, allyBlock: 0, allyBlockTurns: 0 },
    warnings: [], unsupported: new Set(),
  };
  st.chain = sum(st.all.map((u) => u.chainStart));
  st.chainProtectTimes = sum(st.all.flatMap(unitFx).filter((f) => f.type === "chainProtectTimes").map((f) => f.n)); // 答錯保留連鎖的剩餘次數
  st.undoWrong = st.all.some((u) => unitFx(u).some((f) => f.type === "undoWrong")) ? 1 : 0; // 答錯重選：效果不重複，每任務 1 次
  st.kills = 0;
  const bc = typeof run.bigCrystal === "string" ? db.bigCrystals?.[run.bigCrystal] : run.bigCrystal; // 精靈大結晶：名稱（維基「系列/等級」，例 庫西/A1）或 { condition, skill }
  if (bc?.skill) {
    st.big = { name: typeof run.bigCrystal === "string" ? run.bigCrystal : "大結晶", cond: parseBigCond(bc.condition || ""), ...bigFx(bc.skill), since: 0 };
    if (!st.big.cond) st.warnings.push(`未模擬：大結晶條件「${bc.condition}」（不會發動）`);
    if (st.big.rest) st.warnings.push(`大結晶「${st.big.name}」只有部分建模（沒算到：${st.big.rest}）`);
  } else if (run.bigCrystal && run.bigCrystal !== "不需要") st.warnings.push(`資料庫沒有大結晶「${run.bigCrystal}」`);
  for (const u of party) {
    u.charge = Math.min(u.quick, maxCd(u));
    for (const f of unitFx(u)) if (f.type === "ssStartCharge") for (const ss of [u.card.ss1, u.card.ss2]) if (ss && f.skills.some((k) => k === ss.type || k === ss.name)) u.charge = Math.max(u.charge, Math.min(maxCd(u), Math.round(ssCd(u, ss) * f.pct / 100))); // 任務開始 SS 以 N% 蓄積開始
    u.hp = maxHp(st, u);
    u.charge0 = u.charge; u.poison0 = u.poison; // 「重新開始」回到的任務開始狀態
  }
  return st;
}

// 蛋糕結晶「換成候補清單中的精靈」：場上第 pos 位（要帶蛋糕）和候補互換——還沒換過＝換上幫手；幫手也帶蛋糕＝可以換回原本那位
// 候補中的精靈不吃答題充能、不會被打、不受敵人效果影響（不在 party 裡就自然如此），HP 與充能保留到再上場；換下場的潛能仍有效
const hasCake = (u) => u.crystals.some((c) => c.fx.some((f) => f.type === "swapToHelper"));
export function swapPartner(st, pos) {
  const u = st.party[pos - 1];
  if (!u || u.dead || !hasCake(u)) return null;
  return st.benched.find((b) => b.slot === pos - 1) || (st.helper && !st.party.includes(st.helper) && !st.benched.includes(st.helper) ? st.helper : null);
}
export function swapToHelper(st, pos) {
  const u = st.party[pos - 1], v = swapPartner(st, pos);
  if (!v) { st.warnings.push(`第${st.battle}戰 T${st.turn}：不能換人（${!u ? `沒有第 ${pos} 位` : u.dead ? `${u.name} 已倒下` : !hasCake(u) ? `${u.name} 沒帶換人的結晶（蛋糕）` : "沒有可以換上場的精靈（沒設定幫手，或幫手已用過）"}）`); return; }
  if (v === st.helper && !v.joined) { v.joined = true; v.hp = maxHp(st, v); v.charge = Math.min(v.quick, maxCd(v)); } // shortcut: 幫手第一次上場滿血、充能＝開場值（含加速潛能），有實測再改
  st.benched = st.benched.filter((b) => b !== v); u.slot = pos - 1; st.benched.push(u);
  v.slot = pos - 1; st.party[pos - 1] = v; st.all = [...st.party, ...st.benched];
  log(st, `　${u.name} 吃蛋糕，換上 ${v.name}`);
}

// 變身（潛能「變身」「化龍」）：手順「NP變身」。條件：L 狀態、有變身潛能、有 form2、沒冷卻；變身中再下一次＝解除（要變身後解答過 1 題）
// 變身＝u.card 換成 form2（HP／攻擊重算，HP 依比例換算）；解除後至少過 1 回合（u.tfCd）、且在 L 狀態才可再變身
// shortcut: 離開 L 時不會自動解除變身（玩家沒確認），有實測再改；充能保留不換算
const canTransform = (u) => (u.card0 || u.card).lPotentials?.some((p) => p.fx.some((f) => f.type === "transform")) && !!(u.card0 || u.card).form2;
export function transformState(st, u) { // 給手順編輯器：{ can, reason }
  if (!canTransform(u)) return { can: false, reason: "沒有變身潛能或沒有變身後的卡片資料（form2）" };
  if (u.dead) return { can: false, reason: "已倒下" };
  if (u.transformed) return st.answers - u.tfAnswers >= 1 ? { can: true, undo: true } : { can: false, undo: true, reason: "變身後要先解答 1 題才能解除" };
  if (!u.inL) return { can: false, reason: "要在傳奇型態才能變身" };
  if (u.tfCd > 0) return { can: false, reason: "解除變身後要過 1 回合才能再變身" };
  return { can: true };
}
export function toggleTransform(st, pos) {
  const u = st.party[pos - 1], s = u && transformState(st, u);
  if (!s?.can) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u ? u.name : "第 " + pos + " 位"} 不能${s?.undo ? "解除" : ""}變身（${s?.reason || "沒有這位"}）`); return; }
  const base = u.card0 || u.card, to = u.transformed ? base : base.form2, oldMax = maxHp(st, u);
  u.card0 = base;
  const mana = u.spec.mana ?? 200;
  applyCardStats(u, to, u.spec, u.crystals, to.base.hp + mana, to.base.atk + mana);
  if (!u.swap) { u.attrs = to.attr; u.subConv = null; } // shortcut: 變身時複屬性轉換直接作廢，不保留到變身後
  u.hp = Math.min(maxHp(st, u), u.hp / oldMax * maxHp(st, u));
  u.charge = Math.min(u.charge, maxCd(u));
  if (u.transformed) { u.transformed = false; u.tfCd = 1; } else { u.transformed = true; u.tfAnswers = st.answers; }
  log(st, `　${u.name} ${u.transformed ? "變身" : "解除變身"}：${to.name}`);
}

// ---------- 數值 ----------
export function attrCount(st) { return new Set(st.party.flatMap((u) => u.attrs)).size; }
function matches(st, filter, u) {
  if (!filter) return true;
  if (filter.attr && !u.attrs.includes(filter.attr)) return false;
  if (filter.pure && !pureOf(u, filter.pure)) return false;
  if (filter.sub && u.attrs.length < 2) return false;
  if (filter.subAttr && u.attrs[1] !== filter.subAttr) return false;
  if (filter.mainAttr && u.attrs[0] !== filter.mainAttr) return false;
  if (filter.race && ![].concat(filter.race).includes(u.card.race)) return false;
  return true;
}
const raceN = (st, races) => st.party.filter((x) => !x.dead && races.includes(x.card.race)).length; // 隊伍中指定種族的精靈數
function teamStat(st, u, stat) {
  let v = 0;
  const ac = attrCount(st);
  const add = (f, owner) => {
    if (f.type !== "teamStat" || f.stat !== stat) return;
    if (f.needAttrs && ac < f.needAttrs) return;
    if (f.formSS && u.inL) return; // 特殊技能型態的隊友＝還沒進傳奇型態
    if (matches(st, f.filter, u)) v += (f.byAttrs ? tier(f.byAttrs, ac) : f.value) + (f.byRaceCount ? f.byRaceCount.cap / 5 * Math.min(5, Math.max(0, f.byRaceCount.less ? 5 - raceN(st, f.byRaceCount.races) : raceN(st, f.byRaceCount.races))) : 0) + (f.bonusAt5 && ac >= 5 ? f.bonusAt5 : 0) + (f.bonusSS && !owner.inL ? f.bonusSS : 0) + (f.bonusLeader && (f.bonusLeaderHelper ? owner.slot <= 0 : owner.slot === 0) ? f.bonusLeader : 0);
  };
  for (const o of st.helper && !st.all.includes(st.helper) ? [...st.all, st.helper] : st.all) { // 幫手在候補時潛能也有效（實測 5-2 開場全隊 +1800）
    openPots(o.card, o.spec).forEach((p) => p.fx.forEach((f) => add(f, o)));
    o.crystals.filter((c) => c.active).forEach((c) => c.fx.forEach((f) => add(f, o)));
  }
  // 傳奇型態中才有的加成（L 潛能、煌眼）
  for (const o of st.party) {
    if (!o.inL || o.dead) continue;
    for (const p of o.card.lPotentials || []) for (const f of p.fx) {
      if (f.type === "lSelfStat" && f.stat === stat && o === u) v += f.value;
      if (f.type === "lTeamStat" && f.stat === stat && matches(st, f.filter, u)) v += f.value;
    }
    for (const c of o.crystals) if (c.active) for (const f of c.fx)
      if ((f.type === "lTeamStat" && matches(st, f.filter, u) || f.type === "lSelfStat" && o === u) && f.stat === stat) v += f.value;
  }
  return v;
}
export function maxHp(st, u) { return u.cardHp * (u.swap?.mult ?? 1) + teamStat(st, u, "hp") + u.statUp.hp - u.curse; } // swap＝強化反轉：基礎能力數值倍率
// 「攻擊特殊技能」＝維基「分類:特殊技能/攻擊型」的技能類型（data/atk-ss-types.json，玩家確認）；沒載入表或手建卡沒有 type 時退回「有傷害 fx」
let ATK_SS = null;
export const setAtkSsTypes = (l) => { ATK_SS = l?.length ? new Set(l) : null; };
export const isAtkSS = (ss) => ATK_SS && ss?.type ? ATK_SS.has(ss.type) : !!ss?.fx?.some((g) => (g.type === "damage" && !g.atTurnEnd) || g.type === "multiAttrDamage"); // shortcut: 沒有 type 的卡（手建）只能看有沒有傷害 fx，要精準就補 type
export function atkOf(st, u) { return Math.max(1, u.cardAtk * (u.swap?.mult ?? 1) + teamStat(st, u, "atk") + u.statUp.atk - (u.curseHpOnly ? 0 : u.curse ? u.curseAtk ?? u.curse : 0)); }
function maxCd(u) { return Math.max(ssCd(u, u.card.ss1), ssCd(u, u.card.ss2)); }
function ssCd(u, ss) {
  if (!ss) return 0;
  const baseName = (t) => (t || "").replace(/\((全體|單體|自身|指定屬性)\)/g, "");
  const cut = [...openPots(u.card, u.spec), ...u.crystals.filter((c) => c.active)].flatMap((x) => x.fx).filter((g) => g.type === "ssCdCut" && (g.afterFirst ? (u.ssCount || 0) >= 1 : g.skills.some((k) => baseName(k) === baseName(ss.type)))).reduce((a, g) => a + g.value, 0); // 潛能／結晶縮短 SS 回合數（至少 1）
  const base0 = ss.cdGrows ? (u.k ?? ss.cd) : ss.cd, base = cut ? Math.max(1, base0 - cut) : base0;
  const r = ss.fx?.find((g) => g.type === "cdReduce"); // 隊友每承受 N 次傷害，所需答對數 −M（下限 L；累計次數由 hurtAlly 記在 u.cdHits）
  return r ? Math.max(Math.min(r.min, base), base - r.by * Math.floor((r.counters ? sum(r.counters.map((k) => u.cnt?.[k] || 0)) : r.counter === "icons" ? u.cdIcons || 0 : u.cdHits || 0) / r.per)) : base; // counter: icons＝隊友獲得狀態圖示的次數
}
function enemyTotal(st) { return sum(st.enemies.filter((e) => !e.dead).map((e) => e.hp)); }
function adversityTier(st) {
  const t = enemyTotal(st);
  if (t >= 1e7) return { taken: 0.75, dealt: 1.2, heal: 1.6 };
  if (t >= 1e6) return { taken: 0.8, dealt: 1.1, heal: 1.4 };
  return { taken: 0.9, dealt: 1, heal: 1.2 };
}
function advFor(st, u) {
  if (!st.team.adversity || !(u.attrs.includes("雷") || u.attrs.includes("闇"))) return { taken: 1, dealt: 1, heal: 1 };
  return adversityTier(st);
}
function ssMult(st, u) {
  const lb = st.team.limitBreak > 0 && u.statUp.atk >= 20000 && maxHp(st, u) >= 20000 && u.attrs.includes(st.team.lbFor || "雷");
  return (lb ? 2 : 1) * advFor(st, u).dealt * u.dmgMult;
}

// ---------- 紀錄 ----------
function log(st, msg) { st.log.push({ battle: st.battle, turn: st.turn, msg }); }
// ---------- 結構化事件 st.events（debug 用，不影響數值） ----------
// 每筆：{ id, parent（所屬施放事件）, battle, turn, phase, kind, src, tgt, attr, amount（實際）, raw（減免前）, cause, causeType, mods, blocked, note }
// kind：cast／damage／heal／cost／chain／charge／block／death／revive；src／tgt＝{ side:ally|enemy|field, pos, name }
const uRef = (st, u) => (u ? { side: "ally", pos: (st.party.indexOf(u) + 1) || u.slot + 1, name: u.name } : null);
const eRef = (e) => (e ? { side: "enemy", pos: e.pos, name: e.name || e.pos } : null);
function ev(st, kind, f = {}) {
  const c = st.cur, e = { id: (st.events ||= []).length + 1, parent: c?.id ?? null, battle: st.battle, turn: st.turn, phase: st.evPhase || "", kind, src: c?.src ?? null, cause: c?.cause ?? null, causeType: c?.causeType ?? null };
  for (const k in f) if (f[k] !== undefined) e[k] = f[k];
  st.events.push(e); return e;
}
// 效果摘要（事件用）：只留數字／字串／短陣列／短物件欄位
const fxSum = (f, ctx) => { const o = {}; for (const k in f) { const v = f[k]; if (k === "type" || k === "exOwner" || k === "units" || v == null) continue; if (typeof v !== "object") o[k] = v; else if (ctx && !Array.isArray(v)) { try { o[k] = pick(v, ctx); (o.原始 ||= {})[k] = JSON.stringify(v); } catch { if (JSON.stringify(v).length < 90) o[k] = JSON.stringify(v); } } else if (Array.isArray(v) ? v.length <= 6 && v.every((x) => typeof x !== "object") : JSON.stringify(v).length < 90) o[k] = Array.isArray(v) ? v.join("、") : JSON.stringify(v); } return o; };
const EXP = { buffs: "強化攻擊", reduces: "減傷", asMults: "AS 倍率強化", asExtras: "雙重 AS", chainHits: "連鎖強擊", fieldChains: "重擊連鎖領域", asBoosts: "AS 強化", covers: "掩護", asStateSp: "AS 狀態特效", ssTwices: "雙重施放", noDefs: "無防禦", hitCharges: "答題攻擊充能" };
const DEBUFF = /weaken|poison|curse|delay|seal|steal|down|reverse|kill|taunt|fear|doom/i;
// 一個效果（fx）跑完：沒有產生傷害／回復／充能等數值事件的，補一筆「強化／弱化」事件寫出效果內容（n0＝跑之前的事件數）
// 效果的對象：跟各 handler 用同一組欄位（self／to／who／filter）推出來；沒寫對象的當全隊。敵方行動：打我方的類型＝我方，其餘＝敵人自己／全體
const FX_FIELD = /^(panel|reserve|field|ssField|domain|asDomain|ssDomain|asSpecial|reverseField|typeChange)/, FX_ENEMY = /^(enemy|attrWeaken|delay$|timedKill|timedDamage|crystalBomb|dot$|ratioDamage)/;
const FX_ALLY_ACT = /seal|fear|advance|deathClock|healReverse|swapAttr|restart|panic|lawReverse|curse|allyPoison|Steal|allyWeaken|skillDischarge|chargeAllies|timeJump/i;
function fxTgts(st, u, f, enemyAct) {
  const alive = st.party.filter((x) => !x.dead);
  if (enemyAct) {
    if (FX_FIELD.test(f.type)) return [{ side: "field", pos: 0, name: "盤面／領域" }];
    if (FX_ALLY_ACT.test(f.type)) return alive.filter((x) => !f.attrs?.length || x.attrs.some((a) => f.attrs.includes(a))).map((x) => uRef(st, x));
    return (f.all ? st.enemies.filter((o) => !o.dead) : Array.isArray(f.targets) ? st.enemies.filter((o) => f.targets.includes(o.pos)) : [enemyAct]).map(eRef);
  }
  if (FX_FIELD.test(f.type)) return [{ side: "field", pos: 0, name: "盤面／領域" }];
  if (FX_ENEMY.test(f.type)) return (f.target === "single" ? [first1(st, targetsOf(st), u)].filter(Boolean) : targetsOf(st)).map(eRef);
  let l;
  if (f.self) l = [u];
  else if (f.adj) l = lbUnits(st, u, f);
  else if (f.to) l = f.to === "all" ? alive : f.to === "self" ? [u] : drainUnits(st, u, f.to);
  else if (typeof f.who === "string") l = f.who === "self" ? [u] : drainUnits(st, u, f.who);
  else if (f.who || f.filter) l = alive.filter((x) => whoMatch(x, f.who) && matches(st, f.filter, x) && attrMatch(f.filter, x));
  else l = alive;
  return (l || alive).map((x) => uRef(st, x));
}
function evEffect(st, f, n0, o = {}) {
  const NUM = new Set(["damage", "heal", "cost", "charge", "chain"]);
  for (let i = n0; i < st.events.length; i++) if (NUM.has(st.events[i].kind)) return;
  const u = o.u ?? st.party.find((x) => uRef(st, x) && st.cur?.src?.pos === uRef(st, x).pos && st.cur?.src?.side === "ally");
  let tgts; try { tgts = fxTgts(st, u, f, o.enemy); } catch { tgts = undefined; }
  ev(st, DEBUFF.test(f.type) ? "debuff" : "buff", { note: f.type, fx: fxSum(f, o.ctx), tgts });
}
// 施放：開一個 cast 事件，fn 裡面產生的事件都掛在它底下
function evCast(st, f, fn) { const e = ev(st, "cast", { parent: st.cur?.id ?? null, ...f, src: f.src ?? null, cause: f.cause ?? null }), p = st.cur; st.cur = e; try { return fn(); } finally { st.cur = p; } }
function unsupported(st, what) {
  if (!st.unsupported.has(what)) { st.unsupported.add(what); st.warnings.push(`未模擬：${what}`); }
}

// ---------- 對敵傷害 ----------
// kind: "ss" | "as" | "fixed"
function hitEnemy(st, e, raw, attr, kind, opts = {}) {
  if (e.dead) return 0;
  let d = raw;
  const mods = { ...opts.mods, 屬性相剋: aff(attr, e.attr) }, blk = [], src = opts.by ? uRef(st, opts.by) : undefined; // 事件用：倍率拆解、被擋原因
  const out = (amount, extra = {}) => ev(st, "damage", { src, tgt: eRef(e), attr, amount, raw, mods, blocked: blk.length ? blk : undefined, dmgKind: kind, ...extra });
  if (kind !== "fixed") d *= aff(attr, e.attr);
  else d *= aff(attr, e.attr); // 神雷打水 150 萬（實測）
  if (e.weaken[attr]) mods.屬性弱化 = 1 + e.weaken[attr] / 100;
  d *= 1 + (e.weaken[attr] || 0) / 100;
  if (kind === "ss" && e.ssTaken !== 1) mods.SS耐性 = e.ssTaken;
  if (kind === "as" && e.asTaken !== 1) mods.AS耐性 = e.asTaken;
  if (kind === "ss") d *= e.ssTaken;
  if (kind === "as") d *= e.asTaken;
  if (st.chainMad && kind !== "fixed" && st.chain > 0) { mods.連鎖狂化 = 1 + st.chain * st.chainMad.dealt / 100; d *= mods.連鎖狂化; }
  if (!opts.pierce?.def && !opts.ignoreDef) for (const f of e.defs || []) if (opts.phys ? f.phys : f.attrs ? f.attrs.includes(attr) : !f.phys) { d *= 1 - f.rate / 100; (mods.防禦 ||= []).push(f.rate); } // 防禦：屬性別／物理（反擊類）減輕；shortcut: 毒與比例攻擊對無屬性的減輕沒算
  const ab = !opts.pierce?.absorb && (e.absorbs || []).find((f) => !f.attrs || f.attrs.includes(attr)); // 屬性吸收：該屬性傷害無效，改成回復敵人 N% 的傷害量（貫穿屬性吸收無視）
  if (ab) { const h = Math.min(e.maxHp - e.hp, d * ab.pct / 100); e.hp += h; log(st, `　　${e.pos} 吸收${attr}屬性傷害，回復 ${fmt(h)}`); blk.push({ by: "屬性吸收", amount: d, note: `改成回復敵人 ${fmt(h)}` }); out(0); return 0; }
  if (kind !== "fixed") gaugeHit(st, attr); // 計量表的「擊中」：被屬性吸收的那擊不算；鐵壁壓成 1、阻隔／結界擋下的都照算（玩家確認）
  if (e.ironwall && !opts.pierceIronwall && !opts.ignoreDef) { if (d > 1) blk.push({ by: "鐵壁", amount: d - 1, note: "降為 1" }); d = Math.min(d, 1); } // 鐵壁：每次傷害降為 1（不是 0）
  const b = e.barrier[attr] || e.barrier["任"]; // 任＝多層防護（關卡資料寫 attrs:["任"]）：不分屬性，每一下扣 1 層（實測：塔 9、10）
  const isWall = e.barrier["任"]?.mode === "amount"; // 防護牆：不分屬性的數值型。AS 要寫明「貫穿防護牆」才打得進去，只貫穿多層防護的不行（實測：ARES 4-2 青龍偃月刀 0）
  const bypass = opts.ignoreDef || (isWall && opts.pierceWall !== undefined ? opts.pierceWall : opts.pierceBarrier) || (kind === "fixed" && !st.rules.fixedDmgHitsBarrier);
  // 屬性多重結界：還剩任一屬性的層數就擋下所有傷害；打到的屬性消掉自己那層，全部消完才破（實測 5-2 第 1 戰，玩家說明）
  if (!bypass && Object.values(e.barrier).some((x) => x.mode === "layers" && x.value > 0)) {
    if (b?.mode === "layers" && b.value > 0) b.value -= 1;
    for (const [k, x] of Object.entries(e.barrier)) if (x.mode === "layers" && x.value <= 0) delete e.barrier[k];
    const left = Object.entries(e.barrier).filter(([, x]) => x.mode === "layers").map(([k, x]) => `${k}${x.value}`).join("");
    blk.push({ by: "屬性多重結界", amount: d, note: left ? `剩 ${left}` : "已打破" }); out(0); return 0;
  }
  // 屬性結界（數值型）：打到的屬性扣自己那份。沒有對應結界的屬性，在結界全破之前傷害都是 0（實測：ReReChord3 5-1 王，火＋光結界擋下闇，光也打破後闇才進本體）；
  // 自己那份已經打破的屬性照舊打得進去（實測：5-2 王，雷結界破了、別的還在，神雷扣到血）。兩筆是否同一條規則還沒確認，見 QUESTIONS
  if (!bypass && (b?.value > 0 || (st.rules.barrierNeedsAll || !e.barrierBroken?.[attr]) && Object.values(e.barrier).some((x) => x.value > 0))) {
    const own = b?.value > 0, absorbed = own ? Math.min(b.value, d) : d;
    if (own) { b.value -= absorbed; if (b.value <= 0) { delete e.barrier[attr]; (e.barrierBroken ||= {})[attr] = true; } }
    blk.push({ by: "結界", amount: absorbed, note: own ? `剩 ${fmt(Math.max(0, b.value))}` : "別的屬性還沒打破" });
    d = st.rules.amountBarrierOverflow ? d - absorbed : 0;
    if (d <= 0) { out(0); return 0; }
  }
  if (e.block && d <= e.block && !opts.ignoreDef && !opts.pierce?.block) { blk.push({ by: `阻隔 ${fmt(e.block)} 以下`, amount: d }); out(0); return 0; } // 阻隔：N 以下的傷害失效
  let hp = e.hp - d;
  if (opts.leaveOne && hp < 1) hp = 1;
  const dealt = e.hp - Math.max(hp, 0);
  e.hp = Math.max(hp, 0);
  if (opts.leaveOne && d > dealt) blk.push({ by: "留 1 滴血", amount: d - dealt });
  const dev = out(dealt, { overkill: hp < 0 ? -hp : undefined });
  if (opts.by && dealt > 0 && (kind === "as" || kind === "ss")) fieldChainHit(st, opts.by, attr, dealt, kind);
  // 死亡時行動在這一下打完就觸發，逆境的減傷用「當下」的敵方總 HP
  // （實測：結晶彈同時打死 5 隻時偷竊 ×0.75：左下先死、中第二，當下剩餘敵方 HP 合計 1500 萬 ≥1000 萬＝同一檔，順序改成左→右、前→後後數字不變）
  if (e.hp <= 0 && !e.dead && !tryRez(st, e)) {
    e.dead = true;
    log(st, `　${e.pos} 被打倒`);
    ev(st, "death", { tgt: eRef(e), parent: dev.id });
    if (kind === "as" && opts.phase === "answer") count(st, "asKills", 1);
    if (kind === "as" && opts.phase === "answer") for (const b of st.team.buffs || []) if (b.perKill) b.value = Math.min(b.perKill.cap, b.value + b.perKill.value); // 答題攻擊最後一擊 → 強化再提升
    for (const a of e.onDeath || []) enemyAction(st, e, a, opts.phase || "ss");
  }
  return dealt;
}
// 計量表（SS 的 damage.gauge）：每位精靈每個 SS 一條，隊伍每打敵人一下（AS／SS，不含固定傷害）：同屬性 +up，其他屬性 +down（可為負，條件成立時改 downAlt），夾在 0～cap；放完該 SS 歸零
// shortcut: 一個敵人一下算一次（全體攻擊算每隻）、被吸收不算、其他擋掉照算；放完歸零是比照「最後一擊」計量表的推測，不確定遊戲是否保留
function gaugeHit(st, attr) {
  for (const u of st.party) {
    if (u.dead) continue;
    for (const ss of [u.card.ss1, u.card.ss2]) {
      const g = ss?.fx?.find((f) => f.gauge)?.gauge;
      if (!g) continue;
      const dn = g.downAlt && condOK(st, u, g.downAlt.cond) ? g.downAlt.down : g.down, t = (u.gauges ||= {});
      t[ss.name] = Math.max(0, Math.min(g.cap, (t[ss.name] || 0) + (attr === g.attr ? g.up : dn)));
    }
  }
}
// 重擊連鎖領域：指定隊友累計造成的屬性傷害每滿門檻 +value 連鎖（答題攻擊／攻擊 SS 各自每回合上限）
function fieldChainHit(st, u, attr, dealt, kind) {
  for (const b of st.team.fieldChains || []) {
    const t = b.thr[kind]?.[attr]; if (!t || !whoMatch(u, b.who)) continue;
    if (b.turn !== st.turn) { b.turn = st.turn; b.got = { as: 0, ss: 0 }; }
    b.acc[attr] = (b.acc[attr] || 0) + dealt;
    const k = Math.floor(b.acc[attr] / t); if (!k) continue;
    b.acc[attr] -= k * t;
    const add = Math.min(k * b.value, b.cap[kind] - b.got[kind]);
    if (add > 0) { b.got[kind] += add; addChain(st, add); }
  }
}
// 全體攻擊的結算順序：由左至右、由前至後（玩家確認）。3 隻＝左中右；5 隻＝前排左下、中、右下，後排左上、右上；4 隻＝左下、右下、左上、右上；其他位置名維持原順序排在最後
// shortcut: 5 隻的前後排是推測（玩家只說由前至後），有實測再改
const SWEEP = { 左: 0, 左下: 0, 中: 1, 右: 2, 右下: 2, 左上: 3, 右上: 4 };
// EX-AS 模式的精靈在 L 時上不了隊友給的狀態；一般模式進 L 照吃（實測：偶像ω喵 絕級 塔妲，加攻與持續回復都在）
const lLock = (u) => u.inL && u.exas;
function targetsOf(st) {
  return st.enemies.filter((e) => !e.dead).map((e, i) => [SWEEP[e.pos] ?? 9, i, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}

function afterDamage(st, phase) {
  // 死亡與怒的判定
  for (const e of st.enemies) {
    if (!e.dead && e.hp <= 0 && !tryRez(st, e)) {
      e.dead = true;
      log(st, `　${e.pos} 被打倒`); ev(st, "death", { tgt: eRef(e) });
      for (const a of e.onDeath || []) enemyAction(st, e, a, phase);
    }
  }
  for (const u of st.party) for (const c of u.crystals) if (c.stolenBy?.dead && !c.stolenBy.escaped) { c.active = true; c.stolenBy = null; } // 強制奪取潛在結晶：打倒奪取者就還
  for (const e of st.enemies) checkAnger(st, e);
  for (const e of st.enemies) if (!e.dead && e.escapeHp != null && e.hp < e.maxHp * e.escapeHp / 100) escapeOut(st, e); // 逃走（HP 低於 N% 時）
  for (const e of st.enemies) if (e.dead && !e.killCounted) { e.killCounted = true; onKill(st); } // 打倒敵人潛能：這個動作結束後才結算（shortcut: 不是當下）
  exTrack(st);
  achieveCheck(st);
}
// 「達成N次…」型潛能／結晶／資產魔法（onAchieve）：計數夠了自動施放一次，之後從頭再數（shortcut: 可重複發動，維基沒寫限次）
// 資產魔法（manual）：計數夠了只「燈亮」（u.assetReady），玩家在手順寫「NP資產魔法」才施放（castAsset），施放後從頭再數
const achVal = (st, c) => (c.key === "answers" ? st.answers || 0 : c.key === "ssTotal" ? st.ssUsedTotal || 0 : c.key === "ss" ? c.names.reduce((a, k) => a + (st.counters?.["ss:" + k] || 0), 0) : st.counters?.[c.key] || 0);
// 潛能「單挑」也走這條（手順「NP單挑」，對象＝集火的敵人）
const manualName = (f) => (f?.name === "單挑" ? "單挑" : "資產魔法");
// 手順「NP資產魔法」：燈亮才能放；放完條件從頭再數
export function castAsset(st, pos, what = "資產魔法") {
  const u = st.party[pos - 1], f = u?.assetReady && manualName(u.assetReady) === what ? u.assetReady : null;
  if (!f || u.dead) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u ? u.name : "第 " + pos + " 位"} ${what}還沒達成條件（不能施放）`); return; }
  u.assetReady = null; u.achBase.set(f, achVal(st, f.cond));
  log(st, `　${u.name} 施放${what === "單挑" ? what : `資產魔法：${f.name || "效果"}`}`);
  st.inAchieve = true;
  try { for (const g of f.fx) ssEffect(st, u, g, ctxOf(st, u), META0(st)); afterDamage(st, "ss"); } finally { st.inAchieve = false; }
}
// 手動技能（結晶「解除恐怖」：僅限一次、傳奇模式時可任意發動）：條件達成（L 狀態）燈亮，手順寫「NP解除恐怖」才放
const manualOf = (u) => unitFx(u).find((g) => g.type === "manualCast");
const manualReady = (u) => !!manualOf(u) && !u.manualUsed && !u.dead && u.inL;
export function castManual(st, pos) {
  const u = st.party[pos - 1];
  if (!u || !manualReady(u)) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u ? u.name : "第 " + pos + " 位"} 不能發動解除恐怖（沒有該結晶、已用過、或不在傳奇型態）`); return; }
  u.manualUsed = true; log(st, `　${u.name} 發動${manualOf(u).name}`);
  for (const g of manualOf(u).fx) ssEffect(st, u, g, ctxOf(st, u), META0(st));
}
// 給快照：資產魔法 { name, ready, progress, need }（沒有資產魔法＝undefined）
function assetInfo(st, u) {
  const f = unitFx(u).find((g) => g.type === "onAchieve" && g.manual);
  return f && { name: f.name || "", ready: !!u.assetReady, progress: Math.min(f.cond.n, achVal(st, f.cond) - (u.achBase?.get(f) ?? 0)), need: f.cond.n };
}
function achieveCheck(st) {
  if (st.inAchieve) return;
  const val = (c) => achVal(st, c);
  st.inAchieve = true;
  try {
    let fired = false;
    for (const u of st.party) if (u.achieve && !u.dead) for (const f of unitFx(u)) if (f.type === "onAchieve") {
      const b = ((u.achBase ||= new Map()).get(f) ?? 0), v = val(f.cond);
      if (v - b < f.cond.n) continue;
      if (f.manual) { if (!u.assetReady) { u.assetReady = f; log(st, `　${u.name} ${manualName(f)}燈亮（${f.name || "效果"}）`); } continue; }
      u.achBase.set(f, v); fired = true;
      log(st, `　${u.name} 達成條件 → ${f.name || "效果"}`);
      for (const g of f.fx) ssEffect(st, u, g, ctxOf(st, u), META0(st));
    }
    if (fired) afterDamage(st, "ss");
  } finally { st.inAchieve = false; }
}
// 每當打倒 N 個敵人／打倒敵人累積（任務累計；每位精靈各自的潛能）
function onKill(st) {
  const k = ++st.kills;
  for (const u of st.party) if (!u.dead) for (const f of unitFx(u)) {
    if (f.type === "onKill" && k % f.n === 0) for (const g of f.fx) ssEffect(st, u, g, ctxOf(st, u), META0(st));
    if (f.type !== "killStack") continue;
    const ks = (u.killStack ||= new Map()), n = (ks.get(f) || 0) + 1;
    ks.set(f, n);
    const r = Math.min(n, f.cards) / f.cards;
    if (f.as) { const b = (u.ksAs ||= new Map()).get(f) || (st.team.buffs ||= []).push({ owner: u, value: 0, turns: 1e9 }) && st.team.buffs.at(-1); u.ksAs.set(f, b); b.value = f.as * r; }
    if (f.ss) { const b = (u.ksSs ||= new Map()).get(f) || (st.team.ssAmp ||= []).push({ unit: u, value: 0, left: 1e9 }) && st.team.ssAmp.at(-1); u.ksSs.set(f, b); b.value = f.ss * r; }
    if (f.base && n === f.cards) { u.statUp.atk += f.base.atk; u.statUp.hp += f.base.hp; (st.team.statExp ||= []).push({ u, ...f.base, left: f.base.turns }); log(st, `　　${u.name} 打倒 ${f.cards} 隻：ATK／HP +${f.base.atk}／${f.base.hp}（${f.base.turns} 回合）`); } // shortcut: 「不受詛咒影響」沒做，詛咒會把它清掉
  }
}

function checkAnger(st, e) {
  if (e.dead || e.angry || !e.anger) return;
  const c = e.anger.cond;
  const others = st.enemies.filter((o) => o !== e);
  const ok =
    (c.type === "hpBelowPct" && e.hp < e.maxHp * c.value / 100) ||
    (c.type === "deadCount" && others.filter((o) => o.dead && !o.escaped).length >= c.value) ||
    (c.type === "oneDied" && others.some((o) => o.dead && !o.escaped)) ||
    (c.type === "ssUsed" && st.ssUsedInBattle >= c.value) ||
    (c.type === "chainAtLeast" && st.chain >= c.value) ||
    (c.type === "chainAtMost" && st.turn > 0 && st.chain <= c.value) ||
    (c.type === "mainAttrAtMost" && st.party.filter((x) => !x.dead && x.attrs[0] === c.attr).length <= c.value) || // 主屬性 X 的精靈 ≤N（反轉、倒下都算）
    (c.type === "catsAtLeast" && c.cats.reduce((n, k) => n + (st.counters?.["cat:" + k] || 0), 0) >= c.value) || // 某幾類題目的總答題數（任務累計）
    (c.type === "turnEnd" && st.turnEnding && st.turn >= c.value) || // shortcut: 回合結束檢查點只在 turnEnd 階段，錯過就等下一個回合結束
    (c.type === "turnAtLeast" && st.turn >= c.value);
  if (!ok) return;
  e.angry = true; e.actIdx = 0;
  log(st, `　${e.pos} 怒了（${describeCond(c)}）`);
  for (const k of e.anger.clear || []) {
    if (k === "ironwall") e.ironwall = false;
    if (k === "hpUp") { e.maxHp = e.baseHp; e.hp = Math.min(e.hp, e.maxHp); }
    if (k === "barrier") e.barrier = {};
  }
  if (e.anger.preemptive?.length) log(st, `　${e.pos} 怒後先制：${fmtTurn(e.anger.preemptive)}`);
  for (const a of e.anger.preemptive || []) enemyAction(st, e, a, "anger");
}
function describeCond(c) {
  return { mainAttrAtMost: `主屬性${c.attr} ≤${c.value} 名`, hpBelowPct: `HP 低於 ${c.value}%`, deadCount: `${c.value} 隻倒下`, oneDied: "有同伴倒下", ssUsed: `本戰第 ${c.value} 次 SS`, chainAtLeast: `連鎖 ≥${c.value}`, chainAtMost: `連鎖 ≤${c.value}`, catsAtLeast: `${c.cats?.join("、")}類答題 ≥${c.value}`, turnEnd: `第 ${c.value} 回合結束`, turnAtLeast: `回合數 ≥${c.value}` }[c.type] || c.type;
}

// ---------- 條件（技能說明裡的「N連鎖以上時」「剩餘HP…」等）----------
// 敵人身上有（其中之一）狀態：特效傷害（EX-AS／AS）的條件。沒建模的狀態（盜取、挑釁、咒印…）不收，由解析端留在 rest
const enemyHas = (e, states) => states.some((k) => k === "提升能力數值" ? e.maxHp > e.baseHp : (k === "異常狀態" || k === "狀態異常" ? e.poison > 0 || e.curse?.turns > 0 || e.delay > 0 || Object.values(e.weaken || {}).some((v) => v > 0) : k === "中毒" ? e.poison > 0 : k === "阻隔傷害" ? e.block > 0 : k === "防禦" ? (e.defs || []).length > 0 : k === "咒印" ? e.curse?.turns > 0 : k === "延遲" ? e.delay > 0 : k === "提升能力數值" ? e.riotAtk > 0 : Object.values(e.weaken || {}).some((v) => v > 0))); // 咒印＝我方 SS 的 enemyCurse（e.curse）；提升能力數值＝敵方暴亂的攻擊上升
export function condOK(st, u, cond, colors = 1) {
  if (!cond) return true;
  const hpPct = (cond.atCast || st.chainPaid) && u.hpAtCast != null ? u.hpAtCast : (u.hp / maxHp(st, u)) * 100; // atCast＝「本技能發動時HP比例」：用 SS 開始前的 HP（useSS 記下），效果執行中 HP 變了也不影響分段
  if (cond.chainAtLeast != null && st.chain < cond.chainAtLeast) return false;
  if (cond.consumeChain != null && st.chain < cond.consumeChain && !st.chainPaid?.has(cond.consumeChain)) return false;
  if (cond.duel && !duelOf(u)) return false; // 決鬥狀態
  if (cond.limitBreak && !(st.team.limitBreak > 0)) return false; // 突破極限狀態
  if (cond.hpBelow != null && hpPct > cond.hpBelow) return false;
  if (cond.hpAbove != null && hpPct < cond.hpAbove) return false;
  if (cond.hpOver != null && u.hp <= cond.hpOver) return false; // 「HP>40000」＝現在 HP 的絕對值
  if (cond.cursed && !(u.curse > 0)) return false;
  if (cond.catsAtLeast && cond.catsAtLeast.cats.reduce((a, k) => a + (st.counters?.["cat:" + k] || 0), 0) < cond.catsAtLeast.n) return false; // 回答類別次數（手順 (文) 標記的答題，任務累計）
  if (cond.catsBelow && cond.catsBelow.cats.reduce((a, k) => a + (st.counters?.["cat:" + k] || 0), 0) >= cond.catsBelow.n) return false; // 類別次數分段的上界（高一階時換成更強的）
  if (cond.catIn &&!(cond.catIn.includes(st.curCat) || (cond.catIn.includes("特") && st.team.panelSpecial))) return false; // 這一題的類別（特＝特殊問題類型：手順標 (特) 或盤面有特殊效果）
  if (cond.not && condOK(st, u, cond.not, colors)) return false; // 「未達」：分段效果的低一階（高一階條件的否定）
  if (cond.or && !cond.or.some((x) => condOK(st, u, x, colors))) return false;
  if (cond.neighborsSame) { const i = st.party.indexOf(u), l = st.party[i - 1], r = st.party[i + 1]; if (![l, r].every((x) => x && !x.dead && x.attrs.join() === u.attrs.join())) return false; } // 左右兩位相鄰隊友都在且主複屬性與自己完全相同
  if (cond.subSeal && !u.subSeal) return false; if (cond.noSubSeal && u.subSeal) return false; // 複屬性封印中（施放者）
  if (cond.statChanged !== undefined && cond.statChanged !== !!((u.swap && !u.swap.enemy) || u.statUp.atk || u.statUp.hp)) return false; // 「提升、降低能力數值狀態」：提升或下降都算有狀態（玩家確認）
  if (cond.noStatBoosted && ((u.swap && !u.swap.enemy) || u.statUp.atk > 0 || u.statUp.hp > 0)) return false;
  if (cond.lawStat && !(st.team.lawRev?.stat > 0)) return false; // 法則反轉【能力數值】中
  if (cond.maxHpOver != null && maxHp(st, u) <= cond.maxHpOver) return false; // 「若HP>N」＝施放者的 HP 上限（玩家確認）
  if (cond.atkAtLeast != null && atkOf(st, u) < cond.atkAtLeast) return false; // 最終攻擊力（卡面＋潛能＋結晶＋瑪娜＋技能基礎提升）
  if (cond.statUpAtLeast && !(atkOf(st, u) >= (cond.statUpAtLeast.atk || 0) && maxHp(st, u) >= (cond.statUpAtLeast.hp || 0))) return false; // 攻擊力＝最終攻擊力（atkOf，K8 玩家確認）；HP＝最終 HP 上限（maxHp，K9 玩家確認）
  if (cond.cursedOrSealed && !(u.curse > 0 || u.subSeal)) return false; // 複屬性封印＝SS 的 subSeal（封印答題複屬性攻擊）
  if (cond.poisoned && !(u.poison > 0)) return false;
  if (cond.weakened && !u.weakened) return false; // shortcut: 我方沒有屬性弱化狀態（敵方技能沒建模），恆為否；有再補
  if (cond.leader && u.slot !== 0) return false;
  if (cond.leader === false && u.slot === 0) return false; // 「若不為隊長」
  if (cond.poisoned && !(u.poison > 0)) return false; // 「自身處於中毒狀態時」
  if (cond.abnormal && !(u.curse > 0 || u.poison || u.sealed > 0 || u.sealSS > 0 || u.sealAS > 0)) return false; // 異常狀態：詛咒／中毒／封印
  if (cond.colorsAtLeast != null && colors < cond.colorsAtLeast) return false;
  if (cond.colorsTotalAtLeast != null && (st.counters?.colorsTotal || 0) < cond.colorsTotalAtLeast) return false; // 任務中回答過的顏色累計（每題最多算 5）
  if (cond.hitsTakenAtLeast != null && (st.hitsTaken || 0) < cond.hitsTakenAtLeast) return false;
  if (cond.specialQuestion && !st.team.panelSpecial && st.curCat !== "特") return false; // 「若為特殊問題類型時」：盤面有特殊效果（shortcut: 不分這題是不是轉換格）
  if (cond.fastAnswer && (st.ansWrong || !fastOK(st, cond.within))) return false; // 答錯沒有快答加成（實測：庫耶斯 2-1 知識驅動，三回合每人都少 40） // 「若回答快則…」：預設假設都答得快
  if (cond.ssUsedAtLeast != null && (st.ssUsedTotal || 0) < cond.ssUsedAtLeast) return false;
  if (cond.counterAtLeast && (st.counters?.[cond.counterAtLeast.k] || 0) < cond.counterAtLeast.n) return false; // asCount＝已發動 AS 次數；swaps＝主複屬性反轉次數
  if (cond.counterBelow && (st.counters?.[cond.counterBelow.k] || 0) >= cond.counterBelow.n) return false; // 分段追加效果的上限（高一階時換成更強的）
  if (cond.enemyTotalAtLeast != null && enemyTotal(st) < cond.enemyTotalAtLeast) return false; // 敵方合計 HP（「依照敵人的合計HP」分段）
  if (cond.enemyTotalBelow != null && enemyTotal(st) >= cond.enemyTotalBelow) return false;
  if (cond.statBoosted && !((u.swap && !u.swap.enemy) || u.statUp.atk > 0 || u.statUp.hp > 0)) return false; // 基礎能力數值提升／強化反轉狀態
  if (cond.maxHpAtLeast != null && maxHp(st, u) < cond.maxHpAtLeast) return false;
  if (cond.crystalsAtMost != null && u.crystals.filter((c) => c.active).length > cond.crystalsAtMost) return false;
  if (cond.noSameMain && st.party.some((x) => x !== u && x.attrs[0] === u.attrs[0])) return false;
  if (cond.onlySelfAttr && (u.attrs[0] !== cond.onlySelfAttr || st.party.some((x) => x !== u && x.attrs[0] === cond.onlySelfAttr))) return false; // 「隊伍中只有自己是X屬性時」（shortcut: X屬性＝主屬性）
  if (cond.partyAttrAtMost && st.party.filter((x) => x.attrs[0] === cond.partyAttrAtMost.attr).length > cond.partyAttrAtMost.n) return false; // shortcut: 「X屬性卡片」＝主屬性為 X，倒下的也算
  if (cond.sealed && !ssSealed(u)) return false; // 特殊技能封印中
  if (cond.attrsAtLeast != null && attrCount(st) < cond.attrsAtLeast) return false; // 隊伍持有的屬性數
  if (cond.attrsAtMost != null && attrCount(st) > cond.attrsAtMost) return false;
  if (cond.enemyIconsAtLeast != null && enemyIcons(st) < cond.enemyIconsAtLeast) return false; // 敵方身上的異常狀態圖示數
  if (cond.iconsAtLeast != null && (st.counters?.statusIcons || 0) < cond.iconsAtLeast) return false; // 隊友獲得狀態圖示的累計次數
  return true;
}
// 「消耗 N 連鎖時」扣連鎖。st.chainPaid（補充解析的 SS 才有）：同一次 SS 裡多段效果共用同一個「消耗 N 連鎖」，只扣一次
function payChain(st, cond) { const n = cond?.consumeChain; if (!n || st.chainPaid?.has(n)) return; st.chain -= n; st.chainPaid?.add(n); }
// 符合條件的加成加總；consumeChain 的會真的扣連鎖
function extraSum(st, u, list, key, colors) {
  let v = 0;
  for (const x of list || []) if (condOK(st, u, x.cond, colors)) { v += x[key] ?? x.value ?? 0; payChain(st, x.cond); }
  return v;
}
// 任務中的累計數字（依任務累計加重的技能用）
function count(st, k, v) { if (!st.counters) st.counters = {}; for (const x of st.party) x.cnt = st.counters; /* cdReduce 的累計次數（ssCd 拿不到 st） */ st.counters[k] = (st.counters[k] || 0) + v; }
// 隊友獲得狀態圖示：每位隊友每獲得一個圖示算 1 次（n＝獲得的隊友數）。shortcut: 哪些效果算「圖示」是推測（強化／減傷／回復持續／能力提升／起死回生／反轉屬性／防護；敵方的封印、詛咒、中毒、死亡秒針、屬性反轉…），要精準再逐項對照遊戲
// 狀態圖示（玩家說明）：隊員身上的每一條 buff／debuff 各算一個圖示（領域上的不算）；同一條覆蓋不算，消失後再補上才算
// → 每位隊員記下目前有哪些圖示，同步時「新出現的」才計數。shortcut: 同類型的不同來源（兩個不同 SS 的加攻）合成一個圖示，要精準再依來源分開
function iconKeys(st, u) {
  if (u.inL) return iconKeysRaw(st, u).filter((k) => k === "statUp" || k[0] === "-" || k === "asReduce");
  return iconKeysRaw(st, u);
}
function iconKeysRaw(st, u) {
  const t = st.team, on = (b) => (!b.owner || b.owner === u) && (!b.units || b.units.includes(u)) && attrMatch(b.filter, u) && whoMatch(u, b.who);
  const k = [];
  if ((t.buffs || []).some(on)) k.push("atkBuff");
  if ((t.reduces || []).some(on)) k.push("teamReduce");
  if (t.regen?.turns > 0 || (t.regenPlus || []).some((r) => r.turns > 0)) k.push("regen");
  if (u.statUp && (u.statUp.atk > 0 || u.statUp.hp > 0)) k.push("statUp");
  if (t.guts?.turns > 0) k.push("guts");
  if (t.allyBlockTurns > 0) k.push("allyBlock");
  if (u.counter) k.push("counter");
  if ((t.asMults || []).some((m) => whoMatch(u, m.who))) k.push("asMult");
  if ((t.asExtras || []).some((x) => whoMatch(u, x.who))) k.push("asExtra");
  if (u.swap && !u.swap.enemy) k.push("attrSwap");
  if (u.guard) k.push("curseGuard");
  if (t.asReduce > 0) k.push("asReduce");
  // 負面狀態
  if (u.poison > 0) k.push("-poison");
  if (u.sealed > 0) k.push("-seal");
  if (u.sealSS > 0) k.push("-sealSS");
  if (u.sealAS > 0) k.push("-sealAS");
  if (u.curse > 0) k.push("-curse");
  if (u.doom > 0) k.push("-doom");
  if (u.swap?.enemy) k.push("-swap");
  if (u.fearSS || u.fearAS) k.push("-fear");
  if (t.panic > 0) k.push("-panic");
  if (t.lawRev?.stat > 0 || t.lawRev?.chain > 0) k.push("-lawRev");
  return k;
}
function syncIcons(st) {
  for (const u of st.party) {
    if (u.dead) { u.icons = new Set(); continue; }
    const now = new Set(iconKeys(st, u)), had = u.icons || new Set();
    let n = 0; for (const k of now) if (!had.has(k)) n++;
    u.icons = now;
    if (n) count(st, "statusIcons", n);
  }
  st.party.forEach((x) => { x.cdIcons = st.counters?.statusIcons || 0; });
}
// 敵方異常狀態圖示數（同我方規則：每條 debuff 一個，同一條覆蓋不重算；這裡數「現在身上有幾條」）：中毒、各屬性弱化、延遲、咒印，全體存活敵人加總。shortcut: 只數有建模的 debuff；總數是否跨敵人加總為推測
const enemyIcons = (st) => st.enemies.filter((e) => !e.dead).reduce((a, e) => a + (e.poison > 0 ? 1 : 0) + Object.values(e.weaken || {}).filter((v) => v > 0).length + (e.delay > 0 ? 1 : 0) + (e.curse?.turns > 0 ? 1 : 0), 0);
// byCounter 的目前計數（計量表型：各來源 × 每次點數相加）
// base：SS 的計數基準（這位精靈上次放這個 SS 當下的 st.counters 快照；放完歸零重算，玩家確認）。AS 的累積型不給 base＝任務累計
const counterVal = (st, b, base) => { const c = (k) => (st.counters?.[k] || 0) - (b.noReset ? 0 : base?.[k] || 0); /* noReset＝「並不會因使用特殊技能而重置次數」＝任務累計 */ return b.parts ? b.parts.reduce((a, p) => a + p.per * c(p.counter), 0) : c(b.counter); };
const ssBaseOf = (u, meta) => u.ssBase?.[meta?.ss?.name];
// SS 強化領域（全體隊友攻擊 SS 的屬性傷害效果值提升）：同屬性的領域取大，不疊加
const ssFieldOf = (st, at) => Math.max(0, ...(st.team.ssField || []).filter((d) => d.attrs.includes(at)).map((d) => d.value));
// 回復反轉（敵方技能）：回復變成傷害，直到發動的敵人倒下或我方有人倒下；複屬性為光／闇的精靈不受影響
function healRevOn(st, x) {
  const h = st.team.healRev;
  if (!h) return false;
  if (h.hold) return !x.attrs.slice(1).some((a) => a === "光" || a === "闇"); // 同一題的「回復」全部結算完才會結束（實測：後篇困難正夢，前兩人倒下後另外兩人還是繼續被扣）
  if (h.src.dead || st.party.filter((u) => u.dead).length > h.dead0) { st.team.healRev = null; return false; } // shortcut: 倒下後又被復活不會被察覺，要精準再在每個死亡處清除
  return !x.attrs.slice(1).some((a) => a === "光" || a === "闇");
}
function hurtHeal(st, x, amt) { x.hp = Math.max(0, x.hp - amt); if (x.hp <= 0 && !x.dead) { x.dead = true; x.inL = false; log(st, `　★ ${x.name} 回復反轉倒下`); } }
const lCrystalFx = (x, type) => (x.inL ? x.crystals.filter((c) => c.active).flatMap((c) => c.fx).filter((f) => f.type === type) : []); // 傳奇型態中才有的結晶效果（lTakenMult／lNoHeal）
function healUnit(st, x, amt) {
  amt = Math.floor(amt + 1e-9); // 回復量捨去小數（實測：AS／SS／潛在 21 個值）
  if (lCrystalFx(x, "lNoHeal").length) { ev(st, "heal", { tgt: uRef(st, x), amount: 0, raw: amt, blocked: [{ by: "傳奇型態：無法回復（結晶）", amount: amt }] }); return; }
  if (healRevOn(st, x)) { ev(st, "damage", { tgt: uRef(st, x), amount: amt, raw: amt, blocked: [{ by: "回復反轉", amount: 0, note: "回復變成傷害" }] }); return hurtHeal(st, x, amt); }
  const before = x.hp; x.hp = Math.min(maxHp(st, x), x.hp + amt); count(st, "healed", x.hp - before);
  ev(st, "heal", { tgt: uRef(st, x), amount: x.hp - before, raw: amt, blocked: x.hp - before < amt - 0.5 ? [{ by: "HP 已滿（溢出）", amount: amt - (x.hp - before) }] : undefined });
}
const pureOf = (x, attr) => x.attrs.length === 1 && x.attrs[0] === attr; // 「純屬性：X」＝只有該屬性、沒有複屬性
// 突破極限的對象：自己（self）／自己加相鄰的「純屬性：X」隊友（adj）／null＝該純屬性全體
const lbUnits = (st, u, f) => (f.self ? [u] : f.adj ? [u, ...drainUnits(st, u, "neighbors").filter((x) => pureOf(x, f.attr))] : null);
const attrMatch = (filter, u) => !filter?.attrs || u.attrs.some((a) => filter.attrs.includes(a));
// 「對象」比對：{main, sub("any")}、{pure}、{hasSub}、{or:[...]}
export function whoMatch(u, who) {
  if (!who) return true;
  if (who.unit) return who.unit === u; // 只有這一位（潛能「僅自己」）
  if (who.or) return who.or.some((w) => whoMatch(u, w));
  if (who.legend) return !!(u.card.ss2 || u.card.lCondition); // shortcut: 「EX-AS／傳奇型態的精靈」＝有傳奇型態頁（SS2）或維基有寫 EX-AS 條件的卡，要更準再看 EX-AS 文字
  if (who.anyPure) return u.attrs.length === 1; // 單屬性（不限哪一屬性）
  if (who.pure) return u.attrs.length === 1 && u.attrs[0] === who.pure;
  if (who.anyPure) return u.attrs.length === 1; // 任一純（單）屬性
  if (who.hasSub) return u.attrs.length > 1;
  if (who.races) return who.races.includes(u.card.race);
  if (who.hasAttr) return u.attrs.includes(who.hasAttr); // 主或複屬性
  if (who.main && u.attrs[0] !== who.main) return false;
  if (who.sub === "any") return true; // 複屬性：不限
  if (who.sub && u.attrs[1] !== who.sub) return false;
  return true;
}
// 「單一隊友」的目標（玩家確認）：手順指定（1PSS→3，st.ssTo＝隊伍位置）且符合條件就用；沒指定＝符合條件中自己優先，否則位置最左的。沒有符合的回 null
// shortcut: 指定的隊友不符合條件時不報錯，退回預設；要提醒時改成 warnings
const pickOne = (st, u, ok = () => true) => { const c = st.party.filter((x) => !x.dead && ok(x)), t = st.ssTo && st.party[st.ssTo - 1]; return (t && c.includes(t) ? t : null) || (c.includes(u) ? u : c[0]) || null; };
const randOf = (ss) => { const r = ss?.fx?.find((f) => f.rand)?.rand; return r ? { names: r.map((o) => o.name), alt: r.some((o) => o.jack != null) ? "中獎" : r.some((o) => o.miss != null) ? "沒中獎" : null, big: r.some((o) => o.big != null) } : null; }; // 這個 SS 有隨機效果要選（手順編輯器出現選擇）
const needsPick = (ss) => !!ss?.fx?.some((f) => (f.one && ["chainOnHit", "chargeTeam", "heal", "guts"].includes(f.type)) || f.to === "one" || f.who === "one"); // 這個 SS 要選一位隊友（手順編輯器出現選擇）
// 扣血／吃強化的對象：neighbors＝左右鄰；one＝單一隊友（pickOne）；selfNeighbors＝自己加左右鄰
const drainUnits = (st, u, w) => { const nb = [st.party[u.slot - 1], st.party[u.slot + 1]].filter((x) => x && !x.dead); return w === "one" ? [pickOne(st, u)].filter(Boolean) : w === "selfNeighbors" ? [u, ...nb] : nb; };
// 複屬性轉換：u.subConv＝{to, prev, turns}；反轉屬性中（u.swap）時真正的屬性在 swap.orig，改它再重算反轉後的 attrs
const subOf = (u) => (u.swap ? u.swap.orig : u.attrs)[1];
function setSub(u, sub) { const o = (u.swap ? u.swap.orig : u.attrs).slice(); o[1] = sub; const a = sub == null ? [o[0]] : o; if (u.swap) { u.swap.orig = a; u.attrs = a.length > 1 ? [a[1], a[0], ...a.slice(2)] : a; } else u.attrs = a; }
function subConvEnd(u) { if (u.subConv) { setSub(u, u.subConv.prev); u.subConv = null; } }
// 無防禦（K8-4）：st.team.noDefs ＝ [{units, turns, pierce:{def,absorb,block,barrier}, plus}]；防禦類（含物理反擊）／屬性吸收／阻隔傷害／多層防護各對應 hitEnemy 的 pierce 旗標，屬性免疫／防護牆敵方沒建模
const NODEF_KEY = { 防禦: "def", 物理反擊: "def", 多重式物理反擊: "def", 多重物理反擊: "def", 屬性吸收: "absorb", 阻隔傷害: "block", 多層防護: "barrier" };
// asOnly＝只管答題攻擊（智慧的引導「答題攻擊貫穿阻隔傷害」，不含承受傷害）；chainPierce＝連鎖達 n 時額外貫穿
const noDefOf = (st, u, forAs = false) => { const l = (st.team.noDefs || []).filter((b) => b.units.includes(u) && (forAs || !b.asOnly)); return l.length ? { pierce: Object.assign({}, ...l.flatMap((b) => [b.pierce, b.chainPierce && st.chain >= b.chainPierce.n ? b.chainPierce.pierce : {}])), plus: Math.max(...l.map((b) => b.plus || 0)) } : null; };
const pierceable = (e, attr, p) => (p.def && ((e.defs || []).length > 0)) || (p.absorb && (e.absorbs || []).some((f) => !f.attrs || f.attrs.includes(attr))) || (p.barrier && e.barrier[attr]?.value > 0) || (p.block && e.block > 0); // 「貫穿後」：敵人身上真有被貫穿的東西
const countWho = (st, who) => st.party.filter((x) => !x.dead && whoMatch(x, who)).length;
// 自己左右鄰近的「同屬性（主屬性相同）」隊友數
const sameNeighbors = (st, u, exact) => drainUnits(st, u, "neighbors").filter((x) => (exact ? x.attrs.join() === u.attrs.join() : x.attrs[0] === u.attrs[0])).length; // exact：主、複屬性完全相同
const fewN = (st, u, f) => (f.fewNeighbors ? f.fewNeighbors.per * Math.max(0, f.fewNeighbors.stages - sameNeighbors(st, u, f.fewNeighbors.exact)) : 0); // 鄰近同屬性隊友越少越多：每少 1 名 +per（至多 stages 階段）
// 依精靈數／屬性數取比例：pure、attrs 用 10/15/25/35/100%；unify 用 10/15/20/25/100%
function scaleOf(st, f) {
  if (f.scale === "attrs") return tier(ATTR_SCALE, attrCount(st));
  if (f.scale === "pure") return tier(ATTR_SCALE, countWho(st, f.who));
  if (f.scale === "unify") return tier(UNIFY_SCALE, countWho(st, f.who));
  return 1;
}

// ---------- 我方受到傷害 ----------
function takenMult(st, u, phase, attr, race) {
  if (u.invul > 0) return 0; // 金剛刻印／迴避：這幾回合傷害失效
  let m = u.takenMult * advFor(st, u).taken;
  for (const f of lCrystalFx(u, "lTakenMult")) m *= f.value; // 結晶：傳奇型態時受到的傷害增加
  for (const t of u.takenBy) if ((t.attrs ? attr && t.attrs.includes(attr) : race && t.races.includes(race))) m *= t.ad ? 1 - (t.ad[st.adRank] || 0) / 100 : t.value; // t.ad：AD 計量表段位別減傷（st.adRank 沒設＝不減）
  for (const w of st.team.allyWeak || []) if (!w.attrs || (attr && w.attrs.includes(attr))) m *= 1 + w.rate / 100; // 破X盾／屬性弱化（敵方技能）：我方受到該屬性傷害提升
  if (st.team.panelReduce && phase !== "ss") m *= 1 - st.team.panelReduce / 100;
  if (st.rules.asPartyReduce && st.team.asReduce && phase === "enemy") m *= 1 - st.team.asReduce / 100;
  let top = 0; // 同類減傷取大（玩家確認），不相乘
  for (const r of (st.team.reduces || []).filter((x) => !lLock(u) || x.exas)) if ((!r.owner || r.owner === u) && (!r.units || r.units.includes(u)) && (!r.attrs || !attr || r.attrs.includes(attr))) top = Math.max(top, r.value); // exas＝EX-AS 自己給的，L 狀態也吃得到
  return m * (1 - top / 100);
}
// 掩護（玩家確認）：掛在隊員身上，該隊員「我方來源」的 HP 損失（隊友 SS／AS 的 HP 代價、自己技能的 HP 消耗、我方狀態每回合扣血、消耗左右方 HP）每次最多扣 value；敵方造成的傷害不受影響。kind：ss／as（掩護對象「特殊技能發動中」「答題攻擊發動中」；沒寫＝都算；回合結束的扣血沒有 kind，任何掩護都算）
const ownLoss = (st, x, d, kind) => Math.min(d, ...(st.team.covers || []).filter((c) => c.turns > 0 && c.unit === x && (!c.mode || !kind || c.mode === kind)).map((c) => (c.pct != null ? maxHp(st, x) * c.pct / 100 : c.value))); // pct＝AS「來自隊友的傷害變化為 N% 的比例傷害」：每次最多扣 MAXHP 的 N%
// 隊友技能的 HP 代價（消耗全體隊友 MAXHP 的 N%）。floor＝扣到最低留 1（AS／盤面）或 0（SS，致死）
function allyCost(st, pct, kind, floor, keep) { // keep＝發動者自己不會死（最低留 1；漩渦穴位破，玩家確認），其他隊友照 floor
  for (const x of st.party.filter((y) => !y.dead)) {
    const t = x, raw = Math.floor(maxHp(st, x) * pct / 100 + 1e-9), d = ownLoss(st, x, raw, kind), h0 = t.hp;
    t.hp = Math.max(x === keep ? 1 : floor, t.hp - d); if (t.hp <= 0) t.dead = true;
    ev(st, "cost", { tgt: uRef(st, x), amount: h0 - t.hp, raw, blocked: d < raw ? [{ by: "掩護", amount: raw - d }] : undefined, note: `消耗 MAXHP ${pct}%` });
  }
}
// 屬性弱化（我方受傷 +N%）連貫穿也加倍；同名不疊，取最大（實測 2026-12-30 1-1 王開場：鐵鞭剩 10%、免疫弱化的幽幽剩 48%）
const weakOf = (st, u, at) => (u.immune.has("attrWeaken") ? 1 : 1 + Math.max(0, ...(st.team.allyWeak || []).filter((w) => !w.attrs || w.attrs.includes(at)).map((w) => w.rate)) / 100);
// 關卡效果「連鎖狂化」：被敵人打到時另外扣最大 HP 的 連鎖×N%（不吃減傷；推測）
function chainMadOf(st, u) {
  const t = `${st.battle}-${st.turn}`;
  if (!st.chainMad || !(st.chain > 0) || (!st.rules.chainMadPerHit && u.madTurn === t)) return 0;
  u.madTurn = t;
  return maxHp(st, u) * st.chain * st.chainMad.taken / 100;
}
function hurtAlly(st, u, raw, phase, why, src, pierce) {
  if (u.dead) return;
  if (st.rules.enemyAffinity && src?.attr && /攻擊|反擊|盜取|奪取/.test(why || "")) raw *= aff(src.attr, u.attrs[0]); // 敵人的攻擊也吃相剋（看我方主屬性）
  const blk = [], mods = {}, hp00 = u.hp, srcRef = src?.pos ? eRef(src) : undefined, endEv = (amount) => ev(st, "damage", { src: srcRef, tgt: uRef(st, u), attr: src?.attr, amount, raw, mods, blocked: blk.length ? blk : undefined, cause: st.cur?.cause ?? why }); // 事件用
  if (!pierce && noDefOf(st, u)) pierce = true; // 無防禦期間承受傷害會貫穿防禦（我方減傷／阻隔無效）；不會發動爆擊＝敵方爆擊沒建模
  let d = pierce ? raw * weakOf(st, u, src?.attr) : raw * takenMult(st, u, phase, src?.attr, src?.race); if (pierce) mods.貫穿防禦 = true; else if (raw && d !== raw) { mods.受傷倍率 = d / raw; blk.push({ by: u.invul > 0 ? "迴避／金剛刻印" : "減傷", amount: raw - d, note: `×${(d / raw).toFixed(3)}` }); } // pierce：貫穿防禦攻擊，無視我方減傷、固定減傷、阻隔 // shortcut: 來襲攻擊的屬性＝敵人本身屬性，要精準再讀敵方技能的屬性
  for (const t of pierce ? [] : u.takenFlat) if (!t.attrs || (src?.attr && t.attrs.includes(src.attr))) { blk.push({ by: "固定減傷", amount: Math.min(d, t.value) }); d = Math.max(0, d - t.value); }
  if (phase === "enemy" && u.counter?.charge && u.counter.turns > 0) addCharge(st, u, u.counter.charge + (u.curse > 0 ? u.counter.chargeCursed : 0)); // 「每遭到敵人的技能攻擊便讓技能充填+N，遭到詛咒時再加M」（每一下攻擊算一次）
  if (phase === "enemy" || phase === "pre" || phase === "anger") { st.hitsTaken = (st.hitsTaken || 0) + 1; count(st, "hitsTaken", 1); count(st, "damageTaken", d); st.party.forEach((x) => { x.cdHits = st.hitsTaken; }); } // 累計承受傷害（每位隊友被打一下算一次；推測）；cdHits 給 cdReduce 用（shortcut: 累計不歸零，放過 SS 也不重算）
  // 阻隔傷害兩種：EX-AS（純粹夢魔 L）每一下扣固定值（5-2 實戰 HP 對得上）；SS「使 N 以下的傷害失效」是門檻
  if (!pierce && st.team.allyBlockTurns > 0 && phase === "enemy" && !(u.inL && st.team.allyBlockSS) && (!st.team.allyBlockOnly || st.team.allyBlockOnly === u)) { const lo = st.team.allyBlockLow, bv = lo && u.hp <= maxHp(st, u) * lo.pct / 100 ? Math.max(st.team.allyBlock, lo.v) : st.team.allyBlock; const d0 = d; d = st.team.allyBlockMode === "threshold" ? (d <= bv ? 0 : d) : Math.max(0, d - bv); if (d0 > d) blk.push({ by: `阻隔 ${fmt(bv)}${st.team.allyBlockMode === "threshold" ? " 以下失效" : "（每下扣）"}`, amount: d0 - d }); } // allyBlockLow：剩餘 HP 低於 pct% 的隊友改用較大的阻隔值（EX-AS「剩餘HP在N%以下時則使…以下的傷害失效」，以受擊者自己的 HP 判斷）
  if (phase === "enemy") d += chainMadOf(st, u);
  const hp0 = u.hp;
  u.hp -= d;
  if (u.hp <= 0 && st.team.guts && st.team.guts.turns > 0 && !u.gutsUsed && (!lLock(u) || st.team.guts.exas) && (!st.team.guts.self || st.team.guts.exOwner === u) && (!st.team.guts.unit || st.team.guts.unit === u)) {
    const gp = st.team.guts.low != null && hp0 <= maxHp(st, u) * 0.2 ? st.team.guts.low : st.team.guts.pct; // EX-AS「HP20%以下時：M」：shortcut: 以受致命傷那一擊之前的 HP 判斷（K14）
    u.gutsUsed = true; u.hp = maxHp(st, u) * gp / 100;
    log(st, `　${u.name} 起死回生（${gp}%）`); blk.push({ by: "起死回生", amount: d, note: `回到 ${gp}%` });
    if (st.team.guts.unit) st.team.guts = null; // 起死回生（單體）：只有指定的那位有，觸發一次就沒
  }
  if (u.hp <= 0 && u.asGuts && !lLock(u) && u.asGutsTurn !== st.turn) { u.hp = maxHp(st, u) * u.asGuts / 100; u.asGutsTurn = st.turn; log(st, `　${u.name} 起死回生（AS 賦予自己 ${u.asGuts}%）`); blk.push({ by: "起死回生（AS）", amount: d, note: `回到 ${u.asGuts}%` }); } // AS「賦予自己起死回生」（玩家確認）：一回合最多觸發一次、效果一直留著；隊伍只有一個（asGuts 施放時清掉別人的）
  if (u.hp <= 0 && unitFx(u).some((f) => f.type === "survive" && hp0 >= maxHp(st, u) * f.minPct / 100 && procOK(st, f))) { u.hp = 1; log(st, `　${u.name} 九死一生，以 1 HP 存活`); blk.push({ by: "九死一生", amount: d, note: "以 1 HP 存活" }); }
  const dmgEv = endEv(d);
  if (u.hp <= 0) { u.hp = 0; u.dead = true; u.inL = false; u.fearSS = u.fearAS = null; log(st, `　★ ${u.name} 倒下（${why} ${fmt(d)}）`); ev(st, "death", { tgt: uRef(st, u), parent: dmgEv.id }); }
  return d;
}

// ---------- 敵方行動 ----------
const curseMult = (e) => (e.curse?.turns > 0 ? 1 - e.curse.atkDown / 100 : 1) * (1 + (e.riotAtk || 0) / 100);
function chargeMult(e) { const m = e.charged || 1; e.charged = 0; return m; } // 蓄力：下一次攻擊吃一次倍率
// 敵方效果的回合數：先制（答題前）N 回合＝N；回合中行動（答題後）要 +1，因為回合結束會先扣一次
const lt = (a, phase) => (a.turns ? a.turns + (phase === "pre" ? 0 : 1) : null);
const selfOrAll = (st, e, a) => (a.all ? st.enemies.filter((o) => !o.dead) : [e]);
// 領域：同一時間只有一個領域效果，後放的蓋掉先前的（不分敵我；玩家確認）
const fieldReplace = (st) => { const t = st.team; t.domains = []; t.ssField = []; t.fieldChains = []; t.buffs = (t.buffs || []).filter((b) => !b.field); };
const domainSum = (st, kind, at) => (st.team.domains || []).filter((d) => d.kind === kind && (d.attr === at || d.attr === "all")).reduce((x, d) => x + d.value, 0);
// 復甦：被擊倒時回復 HP，1 回合最多 max 次。「增加行動待機回合數」＝e.delay（之後的敵方回合不行動）；「效果被繼承」＝敵人身上的防禦／結界／鐵壁等狀態原封不動留著（這裡只改 hp，不清任何狀態）
function tryRez(st, e) {
  const r = e.rez;
  if (!r || r.used >= r.max) return false;
  r.used++; e.hp = e.maxHp * r.pct / 100; e.delay = (e.delay || 0) + (r.wait || 0);
  log(st, `　${e.pos} 復甦（HP ${r.pct}%）`); ev(st, "revive", { tgt: eRef(e), amount: e.hp, note: `復甦 HP ${r.pct}%` });
  return true;
}
// 物理反擊：被答題攻擊（AS）打到就打回出手的精靈；多重式＝次數隨「被答題攻擊的回合數」增加（shortcut: 次數＝回合數，遊戲未寫上限）
function counterBack(st, e, u) {
  const c = e.asCounter;
  if (!c || e.dead || u.dead) return;
  if (e.asRoundTurn !== st.turn) { e.asRoundTurn = st.turn; e.asRounds = (e.asRounds || 0) + 1; }
  const n = c.multi ? e.asRounds : 1;
  for (let k = 0; k < n && !u.dead; k++) hurtAlly(st, u, c.dmg * curseMult(e), "enemy", `${e.pos}物理反擊`, e);
  log(st, `　　${e.pos} 物理反擊 ${u.name} ${fmt(c.dmg)}${n > 1 ? `×${n}` : ""}`);
}
// 挑釁中的敵人：我方單體攻擊（答題攻擊、單體 SS）只能打它；first1＝單體預設目標
const tauntOf = (st) => st.enemies.find((o) => !o.dead && o.taunt > 0);
// 預設目標（玩家說明）：挑釁 > 手順「集火X」 > 被施放者主屬性剋制的敵人中 HP 最少 > HP 最少；同 HP 照結算順序。shortcut: HP 看目前值
// 決鬥（玩家確認）：u 與敵人 e 互相鎖定到一方倒下。敵人的單體攻擊打 u、打我方全體的攻擊集中成 u 一人吃 5 倍單人份；u 的 AS／單體 SS 只打 e（見 enemyAction／asEffect／first1）
const duelOf = (u) => (u?.duelE && !u.duelE.dead && !u.dead ? u.duelE : null);
const duelFoe = (st, e) => st.party.find((u) => u.duelE === e && !u.dead);
const first1 = (st, alive, u) => {
  const d = duelOf(u); if (d) return d;
  const t =tauntOf(st) || (st.ssTarget && !st.ssTarget.dead ? st.ssTarget : null);
  if (t || !u) return t || alive[0];
  const strong = alive.filter((e) => aff(u.attrs[0], e.attr) > 1), pool = strong.length ? strong : alive;
  return pool.reduce((m, e) => (e.hp < m.hp ? e : m), pool[0]);
};
function tickEnemy(e) {
  if (e.resTurns != null && --e.resTurns <= 0) { e.ssTaken = e.asTaken = 1; e.resTurns = null; }
  if (e.blockTurns != null && --e.blockTurns <= 0) { e.block = 0; e.blockTurns = null; }
  if (e.defs) e.defs = e.defs.filter((f) => f.left == null || --f.left > 0);
  if (e.absorbs) e.absorbs = e.absorbs.filter((f) => f.left == null || --f.left > 0);
  if (e.taunt != null && --e.taunt <= 0) e.taunt = null;
  if (e.asCounter?.left != null && --e.asCounter.left <= 0) e.asCounter = null;
  if (e.hpUpTurns != null && --e.hpUpTurns <= 0) { e.maxHp = e.baseHp; e.hp = Math.min(e.hp, e.maxHp); e.hpUpTurns = null; }
  if (e.ironTurns != null && --e.ironTurns <= 0) { e.ironwall = false; e.ironTurns = null; }
  if (e.rez) e.rez.used = 0;
}
// 敵方單體類行動的目標：預設從前排往後（遊戲裡隨機）；有 aim 就照條件優先：{sub:"光"}＝複屬性、{attr:"光"}＝主屬性、"maxhp"／"minhp"＝目前 HP 最多／最少
function aimPick(alive, a, n) {
  const m = a.aim;
  if (!m) return alive.slice(0, n);
  if (m === "maxhp" || m === "minhp") return [...alive].sort((x, y) => (m === "maxhp" ? y.hp - x.hp : x.hp - y.hp)).slice(0, n); // shortcut: 同值取前排；HP 看目前值（維基沒說最大 HP 還是目前 HP）
  const ok = (u) => (m.sub ? u.attrs[1] === m.sub : u.attrs[0] === m.attr);
  return [...alive.filter(ok), ...alive.filter((u) => !ok(u))].slice(0, n); // 符合的先，不夠再從前排補
}
// 逃走：離開戰場（算「已不在」所以戰鬥可結束），但不是被打倒：不觸發死亡行動、不算擊殺。被它盜取的 SS／奪取的結晶，整個任務都拿不回來（ssLock／stolenBy 在逃走後不解除）
function escapeOut(st, e) {
  e.dead = true; e.escaped = true; e.killCounted = true; e.escapeIn = null;
  log(st, `　${e.pos}：逃走了`);
}
const ABN = new Set(["allyWeaken", "seal", "curse", "allyPoison", "fear", "skillDischarge", "deathClock"]); // 「異常狀態失效」擋的敵方技能
function enemyAction(st, e, a, phase) {
  const prev = st.cur;
  st.cur = ev(st, "cast", { src: eRef(e), cause: fmtTurn([a]), causeType: "敵技", fx: [a.type] });
  try { const n0 = st.events.length; const r = enemyAction0(st, e, a, phase); if (a.type === "note") ev(st, "unsim", { note: a.text || "備註", fx: { 備註: a.text || "" } }); else if (!/attack|steal|riot|allyDot/i.test(a.type)) evEffect(st, a, n0, { enemy: e }); return r; } finally { st.cur = prev; }
}
function enemyAction0(st, e, a, phase) {
  const alive = st.party.filter((u) => !u.dead);
  if (st.team.abnImmune > 0 && ABN.has(a.type)) { log(st, `　${e.pos}：${a.type} 被異常狀態失效擋下`); ev(st, "block", { blocked: [{ by: "異常狀態失效", amount: 0 }], note: `${a.type} 被擋下` }); return; }
  switch (a.type) {
    case "attackAll": case "pierceAttackAll": {
      const extra = a.perDead ? a.perDead * st.enemies.filter((o) => o.dead && !o.escaped).length : 0;
      const raw = (a.dmg + extra) * curseMult(e) * chargeMult(e);
      const du = duelFoe(st, e); // 決鬥中：全體攻擊集中成決鬥者一人吃 5 倍單人份
      const tg = a.attrs ? alive.filter((u) => a.attrs.includes(u.attrs[0])) : alive; // attrs＝屬性特效攻擊：看主屬性，再照相剋（實測 2026-12-30 1-1 第 2 戰：25000 打雷隊每人一萬多，全倒）
      const ds = (du ? [du] : tg).map((u) => hurtAlly(st, u, du ? raw * 5 : raw, "enemy", `${e.pos}攻擊`, e, a.type === "pierceAttackAll"));
      log(st, `　${e.pos}：全體 ${fmt(raw)} → 每人約 ${fmt(Math.max(...ds, 0))}`);
      // 物理反擊：待機中的隊友被打到就反擊攻擊者（倍率 100%＋效果值；推測）
      for (const u of alive) if (!u.dead && u.counter?.turns > 0 && !u.counter.charge && !e.dead) { // charge＝只充填不反擊的「物理反擊（充填）」
        const d = hitEnemy(st, e, atkOf(st, u) * (100 + u.counter.eff + (u.counter.lowHp && condOK(st, u, { hpBelow: u.counter.lowHp.hpBelow }) ? u.counter.lowHp.eff : 0)) / 100 * advFor(st, u).dealt * u.dmgMult, u.attrs[0], "as", { phase: "enemy", phys: true });
        log(st, `　　${u.name} 反擊 ${e.pos} ${fmt(d)}`);
      }
      break;
    }
    case "attack": case "pierceAttack": { // 單體／多目標攻擊（連擊＝同一目標打 hits 下）。shortcut: 目標由前排往後取（遊戲裡是隨機），要精準再加目標規則
      const du = duelFoe(st, e), tg = du ? [du] : a.all ? alive : aimPick(alive, a, a.targets || 1);
      const raw = a.dmg * curseMult(e) * chargeMult(e) * (du && a.all ? 5 : 1);
      for (const u of tg) for (let k = 0; k < (a.hits || 1) && !u.dead; k++) hurtAlly(st, u, raw, "enemy", `${e.pos}攻擊`, e, a.type === "pierceAttack");
      log(st, `　${e.pos}：攻擊 ${fmt(raw)}${a.hits > 1 ? `×${a.hits}` : ""} → ${tg.map((u) => u.name).join("、")}`);
      break;
    }
    case "seal": { // what：all＝封印（SS／AS／EX-AS 全停）、ss＝特殊技能封印、as＝答題技能封印
      const k = a.what === "ss" ? "sealSS" : a.what === "as" ? "sealAS" : "sealed";
      const imm = { ss: ["ssSeal"], as: ["asSeal"] }[a.what] || ["ssSeal", "asSeal"]; // EX-AS「指定敵方技能失效」：特殊技能封印／答題技能封印（封印＝兩者都要免疫）
      (a.targets ? aimPick(alive, a, a.targets) : alive).forEach((u) => { if (!imm.every((w) => u.immune.has(w) || st.team.sealImm?.[w[0] === "s" ? "ss" : "as"] > 0)) u[k] = Math.max(u[k] || 0, a.turns + 1); }); // +1：回合結束會先扣一次
      log(st, `　${e.pos}：${{ ss: "特殊技能封印", as: "答題技能封印" }[a.what] || "封印"} ${a.turns} 回合`); break;
    }
    case "fear": { // 恐怖：依對象屬性、HP 條件封答題技能（as）或特殊技能（ss），直到發動的敵人或該隊友倒下
      const k = a.seal === "ss" ? "fearSS" : "fearAS";
      const hit = alive.filter((u) => (!a.attrs?.length || u.attrs.some((x) => a.attrs.includes(x))) && (a.hpBelow == null || u.hp < a.hpBelow) && (a.hpAbove == null || u.hp >= a.hpAbove)); // shortcut: 「對象屬性」＝主或複屬性有即算、HP 條件用絕對值，維基欄位未知，有實例再改
      if (a.hpPct) { alive.filter((u) => !u.immune.has("fear") && !a.notMain?.includes(u.attrs[0])).forEach((u) => { u.fearSS = u.fearAS = e; u.fearPct = a.hpPct; u.fearMax = () => maxHp(st, u); }); log(st, `　${e.pos}：恐怖（HP 低於 ${a.hpPct}% 時封 SS、AS）`); break; } // notMain：主屬性是這些的不受影響
      hit.forEach((u) => { u[k] = e; });
      log(st, `　${e.pos}：恐怖 → ${hit.map((u) => u.name).join("、") || "無對象"} 的${a.seal === "ss" ? "特殊技能" : "答題技能"}被封`); break;
    }
    case "forceAdvance": { // 「使強制前進失效」結晶：只有帶結晶的那一位不受影響（K14）；全隊領域效果（advanceTeam）照前進，shortcut: 領域效果沒有個人歸屬，只要有人沒免疫就前進
      const imm = alive.filter((u) => u.immune.has("forceAdvance"));
      if (imm.length) log(st, `　${e.pos}：強制前進，被結晶「使強制前進失效」擋下（${imm.map((u) => u.name).join("、")}）`);
      if (imm.length === alive.length) break;
      advanceUnits(st, a.turns || 1, imm); advanceTeam(st, a.turns || 1); alive.filter((u) => !imm.includes(u)).forEach((u) => addCharge(st, u, a.turns || 1, true)); log(st, `　${e.pos}：強制前進 ${a.turns || 1} 回合（我方效果前進、SS 充能 +${a.turns || 1}）`); break;
    }
    case "timeJump": { // 推進最多 5 種回合效果：敵人・隊友・EX-AS・領域・解答時間
      const n = a.turns || 1, ks = a.targets || ["enemy", "ally", "exas", "field", "answer"];
      if (ks.includes("enemy")) advanceEnemies(st, n);
      if (ks.includes("ally")) advanceUnits(st, n);
      if (ks.includes("field")) advanceTeam(st, n);
      if (ks.includes("answer")) { if (st.panel) st.panel.turns = Math.max(0, st.panel.turns - n); else if (st.team.panelSpecial) st.team.panelSpecial.left = (st.team.panelSpecial.left ?? st.team.panelSpecial.turns ?? 1) - n; } // shortcut: 「解答時間」效果＝盤面變換／特殊盤面的剩餘回合；EX-AS 效果沒有獨立狀態，不處理
      log(st, `　${e.pos}：時間跳躍 ${n}（${ks.join("、")}）`); break;
    }
    case "deathClock": (a.targets ? alive.slice(0, a.targets) : alive).forEach((u) => { if (!u.immune.has("deathTimer")) u.doom = a.turns; }); log(st, `　${e.pos}：死亡秒針 ${a.turns} 回合`); break; // 免疫：潛能、EX-AS「指定敵方技能失效：死亡秒針」。shortcut: 設定當回合算第 1 回合，第 N 個回合結束倒下，實際時機要實測
    case "healReverse": st.team.healRev = { src: e, dead0: st.party.filter((u) => u.dead).length }; log(st, `　${e.pos}：回復反轉`); break;
    case "swapAttr": if (st.team.swapImm > 0) { log(st, `　${e.pos}：反轉屬性被「反轉屬性無效」擋下`); break; } alive.filter((x) => x.attrs.length > 1 && !x.swap).forEach((x) => { x.swap = { enemy: true, turns: (a.turns || NOTURN) + 1, mult: 1, orig: x.attrs }; x.attrs = [x.attrs[1], x.attrs[0], ...x.attrs.slice(2)]; }); log(st, `　${e.pos}：反轉屬性（單色不受影響）`); break; // 維基沒寫回合數時預設 99（玩家確認）
    case "restart": restartAllies(st); log(st, `　${e.pos}：重新開始（我方回到任務開始的狀態）`); break;
    case "panicShout": st.team.panic = a.turns || NOTURN; /* 放的那回合也算 1 回合（實測：3 回合＝之後 2 回合不能放 SS） */ log(st, `　${e.pos}：恐慌吶喊 ${a.turns || NOTURN} 回合（不能放 SS，答題攻擊目標隨機）`); break;
    case "lawReverse": (st.team.lawRev ||= { stat: 0, chain: 0 })[a.what === "chain" ? "chain" : "stat"] = (a.turns || NOTURN) + 1; log(st, `　${e.pos}：法則反轉【${a.what === "chain" ? "連鎖" : "能力數值"}】`); break;
    case "steal": {
      // 咒印的攻擊力下降也算進偷竊（推測：ふて猫 5-1 用咒印扛偷竊）
      const ds = alive.map((u) => hurtAlly(st, u, a.dmg * curseMult(e), phase, `${e.pos}偷竊`));
      log(st, `　${e.pos} 死亡時偷竊 ${fmt(a.dmg * curseMult(e))} → 最多 ${fmt(Math.max(...ds, 0))}`);
      break;
    }
    case "ratioAttack": alive.forEach((u) => { u.hp = Math.max(1, u.hp * (1 - a.pct / 100)); if (st.chainMad) hurtAlly(st, u, 0, "enemy", `${e.pos}比例攻擊（連鎖狂化）`, e, true); }); log(st, `　${e.pos}：割合 ${a.pct}%`); break;
    case "healAll": st.enemies.filter((o) => !o.dead).forEach((o) => { o.hp = Math.min(o.maxHp, o.hp + o.maxHp * a.pct / 100); }); log(st, `　${e.pos}：敵全體回復 ${a.pct}%`); break;
    case "healSelf": e.hp = Math.min(e.maxHp, e.hp + e.maxHp * a.pct / 100); break;
    case "reviveAll": st.enemies.filter((o) => o.dead && !o.escaped).forEach((o) => { o.dead = false; o.hp = o.maxHp * a.pct / 100; o.revived = true; o.angry = false; o.actIdx = 0; initEnemyBuffs(o); }); log(st, `　${e.pos}：全體復活`); break;
    case "barrier": {
      const targets = a.target === "self" ? [e] : st.enemies.filter((o) => !o.dead && (!a.targets || a.targets.includes(o.pos)));
      // shared：全體共用一個屬性多重結界，打破了對任一敵人都能造成傷害（實測：5-1 第 2 戰，玩家說明）
      const one = Object.fromEntries((a.attrs || ["火", "水", "雷", "光", "闇", "無"]).map((at) => [at, { mode: a.mode, value: a.value }]));
      for (const o of targets) o.barrierBroken = null;
      for (const o of targets) for (const at of Object.keys(one)) o.barrier[at] = a.shared ? one[at] : { ...one[at] };
      break;
    }
    case "panelChange": st.team.panelSpecial = null; setPanel(st, a.colors || (a.attr === "ALL" ? "ALL" : [a.attr]), a.turns ? a.turns + 1 : 0, `${e.pos}行動`, a.partial); if (a.selfDmgPct) st.panel.selfDmg = { pct: a.selfDmgPct, e, label: `敵${e.pos} 盤面 ${st.panel.colors === "ALL" ? "ALL" : st.panel.colors.join("")} 屬性化` }; break; // 敵人行動在答題之後：回合數 +1 讓它蓋到「下一題」；蓋掉我方盤面與其特殊效果
    case "ironwall": (a.all ? st.enemies.filter((o) => !o.dead) : a.targets ? st.enemies.filter((o) => a.targets.includes(o.pos)) : [e]).forEach((o) => { o.ironwall = a.gold ? "gold" : true; o.ironTurns = lt(a, phase); }); break; // gold：黃金鐵壁（爆擊也打不進）
    case "damageBlock": for (const o of selfOrAll(st, e, a)) { o.block = a.value; o.blockTurns = lt(a, phase); } break; // +1：敵方行動在回合結束的扣減之前
    case "reflect": e.reflect = true; e.reflectAct = a.action || null; break; // action：被反彈時執行的行動（沒寫＝只擋下）
    case "asCounter": case "asCounterMulti": e.asCounter = { dmg: a.dmg, multi: a.type === "asCounterMulti", left: lt(a, phase) }; e.asRounds = 0; break;
    case "statReset": for (const o of selfOrAll(st, e, a)) { o.curse = null; o.weaken = {}; o.weakenTurns = {}; o.poison = 0; o.poisonTurns = null; o.delay = 0; } log(st, `　${e.pos}：能力數值重置（身上效果全解除）`); break;
    case "ssResist": case "asResist": for (const o of selfOrAll(st, e, a)) { const r = 1 - a.rate / 100, w = 1 + a.weak / 100; [o.ssTaken, o.asTaken] = a.type === "ssResist" ? [r, w] : [w, r]; o.resTurns = lt(a, phase); } break;
    case "asDomain": case "ssDomain": // 領域：我方該屬性攻擊的效果值 −value；發動者／敵方全體同時被賦予虛無之瞳（shortcut: 只扣 SS 單體／全體攻擊，multiAttrDamage 等沒扣）
      fieldReplace(st);
      (st.team.domains ||= []).push({ kind: a.type === "asDomain" ? "as" : "ss", attr: a.attr, value: a.value, left: (a.turns || NOTURN) + (phase === "pre" ? 0 : 1) });
      for (const o of selfOrAll(st, e, a)) (st.team.timed ||= []).push({ e: o, kill: true, after: (a.turns || NOTURN) + (phase === "pre" ? 0 : 1) });
      log(st, `　${e.pos}：${a.type === "asDomain" ? "AS" : "SS"} 弱化領域 ${a.attr} −${a.value}，${a.all ? "敵全體" : e.pos} 虛無之瞳`); break;
    case "defense": for (const o of selfOrAll(st, e, a)) (o.defs ||= []).push({ attrs: a.attrs, phys: a.phys, rate: a.rate, left: lt(a, phase) }); break;
    case "resurrect": e.rez = { pct: a.pct ?? 100, max: a.max ?? 1, wait: a.wait || 0, used: 0 }; break;
    case "hpUp": for (const o of selfOrAll(st, e, a)) { o.baseHp = o.maxHp; o.maxHp += a.value; o.hp += a.value; if (a.turns) o.hpUpTurns = lt(a, phase); } break; // turns：到期（或被時間跳躍推完）HP 回到原本上限
    case "ssTaken": st.enemies.forEach((o) => { o.ssTaken = a.mult; o.asTaken = a.asMult ?? o.asTaken; }); break;
    case "chargeAllies": alive.filter((u) => !a.attrs || u.attrs.some((x) => a.attrs.includes(x))).forEach((u) => addCharge(st, u, a.value, true)); log(st, `　${e.pos}：給我方加速 +${a.value}`); break;
    case "skillDischarge": alive.forEach((u) => { if (!u.immune.has("skillDischarge") && !inField(st, u)) { u.charge = a.value ? Math.max(0, u.charge - a.value) : 0; u.inL = false; } }); log(st, `　${e.pos}：技能放電（有免疫潛能的不受影響）`); break; // value：技能釋放 N（扣 N）；沒寫＝全部放電
      log(st, `　★ ${e.pos}：詛咒！我方全效果解除、攻擊／HP −${fmt(a.statDown)}`); break;
    case "curse": { // only:"hp"＝只降 HP（實測：偶像ω喵 普通正夢級，面板寫 HP:-2000、攻擊不變）。mode：stat＝詛咒【能力數值】只降能力值、dispel＝詛咒【解除效果】只解除效果、沒寫＝兩者都有
      const dispel = a.mode !== "stat", down = a.mode !== "dispel" ? a.statDown || 0 : 0;
      // 詛咒解除隊員身上的輔助效果（玩家說明：強化精靈的會在回合結束補回）；領域上的（盤面特殊效果以外）不受影響
      if (dispel) { const t = st.team; t.limitBreak = 0; t.adversity = 0; t.panelSpecial = null; t.panelLink = null; t.buffs = []; t.reduces = []; t.regen = null; t.regenPlus = []; t.guts = null; t.allyBlockTurns = 0; t.asMults = []; t.asExtras = []; t.swapImm = 0; alive.forEach((u) => { if (!u.guard) { u.counter = null; subConvEnd(u); } }); } // 複屬性轉換／反轉屬性無效照一般 buff 被詛咒解除（玩家指示）
      alive.filter((u) => { if (!u.guard) return true; u.guard = null; return false; }).forEach((u) => { const keep = (k) => unitFx(u).some((f) => f.type === "curseProof" && f.stats.includes(k) && (!f.attr || u.attrs.includes(f.attr))); if (dispel) u.statUp = { hp: keep("hp") ? u.statUp.hp : 0, atk: keep("atk") ? u.statUp.atk : 0 }; if (a.mode !== "dispel" && !u.immune.has("curse")) { u.curse = down; u.curseHpOnly = a.only === "hp"; u.curseAtk = a.atkDown; u.curseTurns = a.turns ? lt(a, phase) : null; } u.hp = Math.min(u.hp, maxHp(st, u)); });
      log(st, `　★ ${e.pos}：詛咒！${dispel ? "我方全效果解除" : ""}${dispel && down ? "、" : ""}${down ? `${a.only === "hp" ? "" : "攻擊／"}HP −${fmt(down)}` : ""}`); break;
    }
    case "allyPoison": alive.forEach((u) => { if (!u.immune.has("poison")) { u.poison = a.value; u.poisonTurns = a.turns ?? null; } }); break;
    case "split": { // 分裂：在沒用過的位置（原位置＋「分」）生出同行動循環的第 2 隻，HP＝分裂源目前 HP（或 a.hp）。shortcut: 每隻只分裂一次、分裂體不再分裂；分裂體當回合不行動；位置名不是真的空位
      if (e.isSplit || st.enemies.some((o) => o.splitOf === e.pos)) break;
      const hp = a.hp ?? e.hp;
      st.enemies.push({ ...e, pos: e.pos + "分", hp, maxHp: hp, baseHp: hp, dead: false, angry: false, boss: false, isSplit: true, splitOf: e.pos, revived: true, barrier: {}, ironwall: false, block: 0, weaken: {}, weakenTurns: {}, curse: null, poison: 0, delay: 0, charged: 0, riot: null, riotAtk: 0, reflect: false });
      log(st, `　${e.pos}：分裂！${e.pos}分（HP ${fmt(hp)}）`); break;
    }
    case "charge": e.charged = (a.mult ?? 200) / 100; log(st, `　${e.pos}：蓄力（下次攻擊 ×${e.charged}）`); break;
    case "ssSteal": case "crystalSteal": { // 盜取／強制奪取潛在結晶：先打傷害，再封 SS（打倒該敵人才解）／奪結晶（打倒才還）。shortcut: 敵人逃走時的「整關失效」沒做；結晶不分種類，前面的先奪
      const tg = a.all ? alive : aimPick(alive, a, a.targets || 1);
      for (const u of tg) {
        if (a.dmg) hurtAlly(st, u, a.dmg * curseMult(e) * chargeMult(e), "enemy", `${e.pos}${a.type === "ssSteal" ? "盜取" : "奪取結晶"}`, e);
        if (u.dead) continue;
        if (a.type === "ssSteal") { if (u.stealGuard) { u.stealGuard = 0; log(st, `　　${u.name} 的盜取失效擋下一次`); } else u.ssLock = e; }
        else { const got = brokenCrystals(u, a.count || 1); for (const c of got) { c.active = false; c.stolenBy = e; u.hp = Math.min(u.hp, maxHp(st, u)); } if (got.length) swordTrigger(st, u, got.flatMap((c) => c.fx), { enemy: e }); }
      }
      log(st, `　${e.pos}：${a.type === "ssSteal" ? "盜取 SS" : "奪取結晶"} → ${tg.map((u) => u.name).join("、")}`); break;
    }
    case "adGauge": st.ad ||= { pt: 0, rate: 0, turns: 0 }; st.ad.pt = Math.max(0, st.ad.pt + a.value); log(st, `　${e.pos}：AD 計量表 ${a.value > 0 ? "+" : ""}${a.value}（累計 ${st.ad.pt}；僅記錄）`); break; // shortcut: 只記錄 Pt，不影響戰鬥；有 AD 活動規則再接
    case "adRate": st.ad ||= { pt: 0, rate: 0, turns: 0 }; st.ad.rate = a.pct; st.ad.turns = (a.turns || NOTURN) + 1; log(st, `　${e.pos}：AD 上升率 ${a.pct > 0 ? "+" : ""}${a.pct}%（${a.turns || 1} 回合；僅記錄）`); break;
    case "asSpecial": st.team.asSpecial = { max: a.turns || NOTURN, turns: (a.turns || NOTURN) + (phase === "pre" ? 0 : 1), tiers: a.tiers || [] }; log(st, `　${e.pos}：AS 特殊變化 ${a.turns || NOTURN} 回合`); break; // +1：敵人行動在答題之後，從下一題起算；先制（pre）不 +1
    case "typeChange": log(st, `　${e.pos}：類型變化${a.turns ? ` ${a.turns} 回合` : ""}${a.text ? "（" + a.text + "）" : ""}（模擬器沒有題目類型，僅記錄）`); break;
    case "reverseField": st.team.field = { attrs: a.attrs || [], right: a.right ?? 1, wrong: a.wrong ?? 2, max: a.turns || NOTURN, turns: (a.turns || NOTURN) + (phase === "pre" ? 0 : 1) }; log(st, `　${e.pos}：反轉力場 ${(a.attrs || []).join("")} ${a.turns || NOTURN} 回合`); break; // shortcut: 題目類型（雜學不退之類）不分，一律依答對／答錯扣
    case "riot": { // 暴亂：打其他敵人＋我方全體，無視防禦；之後回合結束攻擊力上升（維基「有時」→ 一律上升）
      const dE = a.enemyDmg ?? a.dmg ?? 0, dA = a.allyDmg ?? a.dmg ?? 0;
      for (const o of st.enemies.filter((o) => !o.dead && o !== e)) hitEnemy(st, o, dE, "無", "fixed", { ignoreDef: true, phase });
      for (const u of alive) hurtAlly(st, u, dA, "enemy", `${e.pos}暴亂`, e, true);
      e.riot = { turns: a.turns || NOTURN, atkUp: a.atkUp || 0 };
      log(st, `　${e.pos}：暴亂！其他敵人 ${fmt(dE)}、我方 ${fmt(dA)}（無視防禦）`); break;
    }
    case "allyDot": { // 殘滅大魔術：先對我方全體打一次，之後每個敵方回合結束再打 a.dot（沒寫＝同 dmg），共 a.turns 回合。shortcut: 持續回合從施放當回合結束算起（維基「持續 N 回合」的起算點沒實測）
      const at = a.attr || e.attr, src = { attr: at, race: e.race };
      alive.forEach((u) => hurtAlly(st, u, a.dmg * curseMult(e) * chargeMult(e), "enemy", `${e.pos}殘滅`, src));
      (st.team.allyDots ||= []).push({ dmg: a.dot ?? a.dmg, left: a.turns || NOTURN, src, pos: e.pos });
      log(st, `　${e.pos}：殘滅大魔術 ${at} ${fmt(a.dmg)}，之後每回合 ${fmt(a.dot ?? a.dmg)}（${a.turns || NOTURN} 回合）`); break;
    }
    case "allyWeaken": (st.team.allyWeak ||= []).push({ attrs: a.attrs, rate: a.rate, turns: (a.turns || NOTURN) + (phase === "pre" ? 0 : 1) }); log(st, `　${e.pos}：我方受到${a.attrs ? a.attrs.join("") : "全"}屬性傷害 +${a.rate}%`); break;
    case "taunt": e.taunt = (a.turns || NOTURN) + (phase === "pre" ? 0 : 1); log(st, `　${e.pos}：挑釁（我方單體攻擊集中它）`); break;
    case "absorb": for (const o of selfOrAll(st, e, a)) (o.absorbs ||= []).push({ attrs: a.attrs, pct: a.pct, left: lt(a, phase) }); log(st, `　${e.pos}：${a.attrs ? a.attrs.join("") : "全"}屬性吸收 ${a.pct}%`); break;
    case "chainReset": case "chainDown": case "chainLock": chainSkill(st, e, a, phase); break;
    case "escape": if (a.hpBelow != null) { e.escapeHp = a.hpBelow; log(st, `　${e.pos}：HP 低於 ${a.hpBelow}% 時逃走`); } else if (a.turns > 0) { e.escapeIn = a.turns; log(st, `　${e.pos}：準備逃走（${a.turns} 回合後）`); } else escapeOut(st, e); break; // turns：準備逃走
    case "note": break;
    default: unsupported(st, `敵方行動 ${a.type}${a.text ? "（" + a.text + "）" : ""}`);
  }
}
// ---------- 回合效果前進（強制前進／時間跳躍）、重新開始 ----------
const fearOn = (u, e) => e && !e.dead && (!u.fearPct || u.hp < u.fearMax() * u.fearPct / 100); // fearPct：HP 低於 N% 時才封，回血就解
const ssSealed = (u) => u.sealed > 0 || u.sealSS > 0 || fearOn(u, u.fearSS);
const asSealed = (u) => u.sealed > 0 || u.sealAS > 0 || fearOn(u, u.fearAS);
const lawOn = (st, k) => st.team.lawRev?.[k] > 0;
// 敵方連鎖技能（連鎖解除／減少連鎖／連鎖數封印）：防禦連鎖（保護連鎖數）期間無效；EX-AS 的防禦連鎖擋下時再加連鎖。法則反轉【連鎖】時防禦連鎖失效（維基）
function chainSkill(st, e, a, phase) {
  const why = { chainReset: "連鎖解除", chainDown: `減少連鎖 ${a.value}`, chainLock: "連鎖數封印" }[a.type];
  if (st.team.chainCounterTurns > 0) { // 連鎖數反擊（玩家確認）：該敵技無效，並讓隊友得到反擊（效果值）。反擊的持續回合＝該技能剩下的持續回合（K14 玩家確認；敵方行動中給的多算 1，撐到下一回合結束）
    for (const x of st.party.filter((y) => !y.dead)) x.counter = { turns: st.team.chainCounterTurns + (phase === "pre" ? 0 : 1), eff: st.team.chainCounterEff };
    log(st, `　${e.pos}：${why}，被連鎖數反擊無效，隊友得到反擊（${st.team.chainCounterEff}）`); return;
  }
  if (st.team.chainProtTurns > 0 && !lawOn(st, "chain")) {
    const g =st.team.chainGuard, o = g?.owner, up = g?.up && (st.colorsNow || 0) >= g.up.colors;
    const bonus = g && !(o.dead) && (!g.colors || (st.colorsNow || 0) >= g.colors) && (!g.hpFull || o.hp >= maxHp(st, o) - 1e-6) ? (up ? g.up.value : g.bonus) : 0;
    if (bonus) addChain(st, bonus);
    log(st, `　${e.pos}：${why}，被防禦連鎖擋下${bonus ? `，連鎖 +${bonus}` : ""}`); return;
  }
  if (a.type === "chainReset") { log(st, `　${e.pos}：連鎖解除（${st.chain} → 0）`); st.chain = 0; }
  else if (a.type === "chainDown") { const c0 = st.chain; addChain(st, -a.value); log(st, `　${e.pos}：減少連鎖 ${a.value}（${c0} → ${st.chain}）`); }
  else { st.team.chainLock = (a.turns || NOTURN) + (phase === "pre" ? 0 : 1); log(st, `　${e.pos}：連鎖數封印 ${a.turns || NOTURN} 回合`); }
}
const addChain = (st, n) => { if (n > 0 && st.team.chainLock > 0 && !lawOn(st, "chain")) { ev(st, "chain", { amount: 0, raw: n, blocked: [{ by: "連鎖數封印", amount: n }] }); return; } const c0 = st.chain; st.chain = lawOn(st, "chain") ? Math.min(10, Math.max(-1, st.chain - n)) : Math.max(0, st.chain + n); if (st.chain !== c0) ev(st, "chain", { amount: st.chain - c0, raw: n, note: `連鎖 ${c0} → ${st.chain}` }); }; // 連鎖數封印：連鎖不增加（法則反轉【連鎖】時失效） // 法則反轉【連鎖】：增減逆轉（答對 −1、減少連鎖變增加），夾在 −1～10（遊戲說明）；連鎖對傷害照樣 +1%／連鎖（玩家確認；5-2 T2 答錯 7 秒以上 0→10、T3 答對 10→9 實測）
function doomKill(st, u) { u.hp = 0; u.dead = true; u.inL = false; u.doom = null; log(st, `　★ ${u.name} 死亡秒針，無法戰鬥`); }
function advanceUnits(st, n, skip = []) { // 隊友身上的效果：異常狀態、毒、死亡秒針、反轉屬性、物理反擊、SS 追加；skip＝不受影響的隊友
  for (const u of st.party) {
    if (skip.includes(u)) continue;
    for (const k of ["sealed", "sealSS", "sealAS"]) if (u[k] > 0) u[k] = Math.max(0, u[k] - n);
    if (u.poisonTurns != null && u.poison && (u.poisonTurns -= n) <= 0) { u.poison = 0; u.poisonTurns = null; }
    if (u.doom != null && !u.dead && (u.doom -= n) <= 0) doomKill(st, u);
    if (u.swap && (u.swap.turns -= n) <= 0) { u.attrs = u.swap.orig; u.swap = null; u.hp = Math.min(u.hp, maxHp(st, u)); }
    if (u.subConv && (u.subConv.turns -= n) <= 0) subConvEnd(u);
    if (u.counter && (u.counter.turns -= n) <= 0) u.counter = null;
    if (u.ssReuse && (u.ssReuse.turns -= n) <= 0) u.ssReuse = null;
  }
}
function advanceTeam(st, n) { // 領域（全隊）效果
  const t = st.team;
  for (const k of ["limitBreak", "adversity", "allyBlockTurns", "chainProtTurns", "chainCounterTurns", "panic", "chainLock", "swapImm"]) if (t[k] > 0) t[k] = Math.max(0, t[k] - n);
  if (t.allyWeak) t.allyWeak = t.allyWeak.filter((b) => (b.turns -= n) > 0);
  if (t.allyDots) t.allyDots = t.allyDots.filter((b) => (b.left -= n) > 0);
  for (const k of ["stat", "chain"]) if (t.lawRev?.[k] > 0) t.lawRev[k] = Math.max(0, t.lawRev[k] - n);
  for (const k of ["buffs", "reduces", "asMults", "asExtras", "chainHits", "fieldChains", "asBoosts", "covers", "asStateSp", "ssTwices", "noDefs", "hitCharges"]) t[k] = (t[k] || []).filter((b) => (b.turns -= n) > 0);
  for (const r of [t.regen, ...(t.regenPlus || [])]) if (r?.turns > 0) r.turns = Math.max(0, r.turns - n);
  if (t.drain?.turns > 0) t.drain.turns = Math.max(0, t.drain.turns - n);
  if (t.guts && (t.guts.turns -= n) <= 0) t.guts = null;
  if (t.ssAmp) t.ssAmp = t.ssAmp.filter((a) => (a.left -= n) > 0);
  if (t.ssField) t.ssField = t.ssField.filter((a) => (a.left -= n) > 0);
  for (const b of t.statExp || []) if ((b.left -= n) <= 0) { b.u.statUp.atk = Math.max(0, b.u.statUp.atk - b.atk); b.u.statUp.hp = Math.max(0, b.u.statUp.hp - b.hp); b.u.hp = Math.min(b.u.hp, maxHp(st, b.u)); }
  if (t.statExp) t.statExp = t.statExp.filter((b) => b.left > 0);
}
function advanceEnemies(st, n) { // 敵人身上的毒、屬性弱化、咒印、等待（延遲）回合
  for (const e of st.enemies) {
    if (e.poisonTurns != null && e.poison && (e.poisonTurns -= n) <= 0) { e.poison = 0; e.poisonTurns = null; }
    for (const at of Object.keys(e.weakenTurns)) if ((e.weakenTurns[at] -= n) <= 0) { delete e.weaken[at]; delete e.weakenTurns[at]; }
    if (e.curse?.turns > 0 && (e.curse.turns -= n) <= 0) e.curse = null;
    if (e.delay > 0) e.delay = Math.max(0, e.delay - n);
    for (let k = 0; k < n; k++) tickEnemy(e); // 防禦、吸收、阻隔、耐性、HP 提升、鐵壁也一起推進（敵技寫「敵方狀態的有效時間」）
  }
}
// 重新開始：隊友回到任務開始時的狀態（消除個別效果、復活、HP 全滿、充能回到開場值；援助者換人也退回）。領域效果與連鎖數不動。shortcut: 「一次任務限 N 次」的 SS 使用次數不重置
function restartAllies(st) {
  for (const b of st.benched) st.party[b.slot] = b;
  if (st.benched.length && st.helper) { st.helper.joined = false; st.helper.slot = -1; }
  st.benched = []; st.all = [...st.party]; st.team.statExp = [];
  for (const u of st.helper ? [...st.party, st.helper] : st.party) {
    subConvEnd(u); // 先還原複屬性，再還原反轉
    if (u.swap) { u.attrs = u.swap.orig; u.swap = null; }
    if (u.exas && u.ex.in) exLeave(st, u, "重新開始");
    Object.assign(u, { statUp: { hp: 0, atk: 0 }, curse: 0, poison: u.poison0 ?? 0, poisonTurns: null, asGuts: 0, asGutsTurn: null, duelE: null, subSeal: false, asAll: 0, sealed: 0, sealSS: 0, sealAS: 0, fearSS: null, fearAS: null, doom: null, counter: null, ssReuse: null, inL: false, dead: false, charge: u.charge0 ?? 0, assetReady: null });
    u.hp = maxHp(st, u);
  }
}
function initEnemyBuffs(e) { e.defs = []; e.absorbs = []; e.taunt = null; e.asCounter = null; e.resTurns = null; e.blockTurns = null; e.curse = null; e.barrier = {}; e.ironwall = false; e.block = 0; e.weaken = {}; }

export function startBattle(st, battleDef, idx) {
  st.evPhase = "先制"; st.cur = null;
  st.battle = idx; st.turn = 0; st.ssUsedInBattle = 0; st.team.domains = []; st.team.allyDots = []; st.team.allyWeak = []; st.team.chainLock = 0; st.team.asSpecial = null; if (st.panel?.selfDmg) { st.panel = null; st.team.panelSpecial = null; } // 敵方給我方的持續效果不帶到下一戰（K14：AS 特殊變化、帶自傷的敵方盤面）
  st.enemies = battleDef.enemies.map((d) => ({
    ...d, maxHp: d.hp, baseHp: d.hp, hp: d.hp, dead: false, angry: false, actIdx: 0,
    barrier: {}, ironwall: false, block: 0, weaken: {}, weakenTurns: {}, ssTaken: 1, asTaken: 1, reflect: false,
  }));
  for (const u of st.party) for (const c of u.crystals) if (c.releasedThisBattle) { c.active = true; c.releasedThisBattle = false; }
  log(st, `== 第 ${idx} 戰：${battleDef.name || ""} ==`);
  if (st.enemies.some((e) => e.boss)) for (const u of st.party) for (const f of unitFx(u)) if (f.type === "onBossEnter") for (const g of f.fx) if (procOK(st, g)) ssEffect(st, u, g, ctxOf(st, u), META0(st)); // 進入頭目戰時的潛能
  for (const e of st.enemies) if (e.preemptive?.length) { log(st, `　${e.pos} 先制：${fmtTurn(e.preemptive)}`); for (const a of e.preemptive) enemyAction(st, e, a, "pre"); }
}

function enemyTurn(st) {
  for (const e of st.enemies) {
    if (e.dead) continue;
    if (e.escapeIn != null && --e.escapeIn <= 0) { escapeOut(st, e); continue; } // 準備逃走：N 回合後（下一個敵方回合起算）在行動前離場
    if (e.revived) { e.revived = false; continue; } // 被復活的當回合不行動（實測）
    if (e.delay > 0) { e.delay--; if (e.angry && e.anger.firstNormal && e.actIdx === 0) e.actIdx = 1; log(st, `　${e.pos} 延遲中，不行動`); continue; } // firstNormal：怒的當回合照原本的行動打；那回合被延遲跳過，醒來直接用怒後的行動（實測：後篇困難Smile）
    const cyc = e.angry ? e.anger.cycle : e.cycle;
    if (!cyc || !cyc.length) continue;
    const from = (e.angry ? e.anger.repeatFrom : e.repeatFrom) ?? 0;
    const i = e.actIdx < cyc.length ? e.actIdx : from + ((e.actIdx - from) % (cyc.length - from));
    for (const a of cyc[i]) { enemyAction(st, e, a, "enemy"); syncIcons(st); }
    e.actIdx++;
    afterDamage(st, "enemy");
  }
  for (const u of st.party) if (!u.dead && u.guard) u.hp = Math.max(1, u.hp - ownLoss(st, u, maxHp(st, u) * u.guard.pct / 100)); // 守護之幕：回合結束消耗 MAXHP（至少剩 1）
  for (const u of st.party) if (!u.dead && u.poison) {
    const h0 = u.hp; u.hp -= u.poison; ev(st, "damage", { src: { side: "other", pos: 0, name: "狀態" }, tgt: uRef(st, u), amount: Math.min(h0, u.poison), raw: u.poison, cause: "毒", causeType: "狀態" }); if (u.hp <= 0) { u.hp = 0; u.dead = true; log(st, `　★ ${u.name} 毒死`); ev(st, "death", { tgt: uRef(st, u), cause: "毒" }); }
    if (u.poisonTurns != null && --u.poisonTurns <= 0) { u.poison = 0; u.poisonTurns = null; } // 毒有回合數：每回合結束扣一次
  }
  for (const d of st.team.allyDots || []) { st.cur = { id: null, src: { side: "enemy", pos: d.pos, name: d.pos }, cause: `${d.pos}殘滅持續傷害`, causeType: "敵技" }; st.party.filter((u) => !u.dead).forEach((u) => hurtAlly(st, u, d.dmg, "enemy", `${d.pos}殘滅持續傷害`, d.src)); d.left--; st.cur = null; } // 殘滅大魔術的持續傷害：每個敵方回合結束
  st.team.allyDots = (st.team.allyDots || []).filter((d) => d.left > 0);
}

// ---------- 充能與傳奇型態 ----------
function exMet(st, u) {
  const c = u.card.lCondition;
  if (!c) { if (!u.exas) return true; unsupported(st, `EX-AS 條件（${u.name}：${u.card.lConditionText || "沒寫"}）解析不了，不會進 L`); return false; } // 維基沒寫條件：SS 模式只看 SS2 充能
  // 次數型從上次離開 L（u.ex.base）後重新計；狀態型（連鎖、隊長）看當下。SS 模式 base 是空的＝從任務開始累計（跟以前一樣）
  const g = exGlobal(st), got = (k) => (g[k] || 0) - (u.ex.base[k] || 0);
  const one = (x) => {
    switch (x.type) {
      case "answers": return got("answers") >= x.n;
      case "chain": return st.chain >= x.n;
      case "colorsAnswered": return u.exas ? got((x.exact ? "colEQ" : "colGE") + x.n) >= (x.times || 1) : (st.maxColors || 0) >= x.n; // SS 模式維持舊算法（曾經答過 N 色以上）
      case "hpFull": return got("hpFull") >= x.n;
      case "leader": return st.party[0] === u;
      case "hitsTaken": return got("hitsTaken") >= x.n;
      case "fast": return got("fast" + x.sec) >= x.n;
      case "asDmg": return got("asDmg") >= x.n;
    }
    return false; // chainSpend 等沒建模的條件：達不成
  };
  return c.any ? c.any.some(one) : c.all ? c.all.every(one) : one(c);
}
const exGlobal = (st) => ({ ...st.counters, answers: st.answers || 0, hitsTaken: st.hitsTaken || 0 });
// ---- EX-AS 模式 ----
// 每題答對後的計數（顏色數、秒數）；HP 回滿／離開 L 判斷在 afterDamage 之後的 exTrack
function exCount(st, colors) {
  if (!st.party.some((u) => u.exas || u.achieve)) return;
  for (let k = 1; k <= 6; k++) { if (colors >= k) count(st, "colGE" + k, 1); if (colors === k) count(st, "colEQ" + k, 1); }
  for (let s = 1; s <= 5; s++) if (fastOK(st, s)) count(st, "fast" + s, 1);
}
// 每次傷害／回復結算後：隊友 HP 從未滿變滿＝計一次；條件式的 EX-AS 條件不成立（或已不在 L）就離開
function exTrack(st) {
  if (!st.party.some((u) => u.exas || u.achieve)) return;
  for (const u of st.party) if (!u.dead) { const full = u.hp >= maxHp(st, u) - 1e-6; if (u.prevFull === false && full) count(st, "hpFull", 1); u.prevFull = full; }
  exLeaveCheck(st);
}
function exLeaveCheck(st, stateToo = false) { // stateToo：回合開始和答題前。連鎖等狀態型條件：答題前（例：SS 消耗連鎖）不成立，這題就不是 L；答題後才不成立，下一回合開始才離開（玩家確認）
  for (const u of st.party) if (u.exas && u.ex.in) {
    if (!u.inL || u.dead) exLeave(st, u, "不在 L"); // 倒下、被放電等
    else if (stateToo && u.ex.left == null && !exMet(st, u)) { u.inL = false; exLeave(st, u, "條件不成立"); }
  }
}
function exLeave(st, u, why) {
  u.ex.in = false; u.ex.left = null; u.ex.mods = null;
  u.ex.base = exGlobal(st); // 次數型計數歸零（shortcut: 假設離開 L 就重新計，玩家說明；沒有持續回合又離開的條件式也是）
  for (const k of ["buffs", "reduces", "asMults", "asExtras", "regenPlus", "covers"]) if (st.team[k]) st.team[k] = st.team[k].filter((b) => b.exOwner !== u);
  if (st.team.regen?.exOwner === u) st.team.regen = null;
  if (st.team.guts?.exOwner === u) st.team.guts = null;
  if (st.team.chainGuard?.owner === u) { st.team.chainGuard = null; st.team.chainProtTurns = 0; }
  if (st.team.allyBlockOwner === u) { st.team.allyBlockTurns = 0; st.team.allyBlockOwner = null; }
  for (const x of st.party) if (x.counter?.exOwner === u) x.counter = null;
  log(st, `　${u.name} 離開 EX-AS 的 L（${why}）`);
}
const EXC = new Map();
// 條件進度文字（手順編輯器顯示）：次數型「答題 3/5」、狀態型「連鎖 7/10」；任一／全部用「或／且」連起來
function exProg(st, u) {
  const c = u.card.lCondition;
  if (!c) return "條件未建模";
  const g = exGlobal(st), got = (k) => (g[k] || 0) - (u.ex.base[k] || 0), W = (n) => (n >= 1e4 ? n / 1e4 + "萬" : n);
  const one = (x) => {
    const pr = (label, v, n) => `${label} ${Math.min(v, n)}/${n}`;
    switch (x.type) {
      case "answers": return pr("答題", got("answers"), x.n);
      case "chain": return pr("連鎖", st.chain, x.n);
      case "colorsAnswered": return pr(`${x.n}色${x.exact ? "" : "以上"}`, got((x.exact ? "colEQ" : "colGE") + x.n), x.times || 1);
      case "hpFull": return pr("HP 回滿", got("hpFull"), x.n);
      case "leader": return st.party[0] === u ? "隊長 ✓" : "隊長 ✗";
      case "hitsTaken": return pr("受傷", got("hitsTaken"), x.n);
      case "fast": return pr(`${x.sec}秒內答題`, got("fast" + x.sec), x.n);
      case "asDmg": return pr("追加傷害", got("asDmg"), x.n).replace(/\d{5,}/g, (v) => W(Number(v)));
    }
    return "未建模";
  };
  return (c.any || c.all || [c]).map(one).join(c.any ? " 或 " : " 且 ");
}
const exTiers = (st, p) => { const n = p.mods?.tierWho ? countWho(st, p.mods.tierWho) : attrCount(st); return Object.entries(p.attrTier || {}).filter(([k]) => Number(k) <= n).map(([, v]) => v); }; // 隊伍屬性數／精靈名數 ≥ N 的每一段都有效（累加，玩家確認；同類效果取大）
const pureN = (st) => Math.min(5, st.party.filter((x) => !x.dead && x.attrs.length === 1).length); // 純屬性（沒有複屬性）的精靈數
const exParsed =(u) => { const t = u.card.as2.exText || ""; if (!EXC.has(t)) EXC.set(t, parseExEffect(t)); return EXC.get(t); };
function exEnter(st, u) {
  const p = u.card.as2?.exText ? exParsed(u) : null;
  const c = u.card.lCondition, atoms = c ? c.any || c.all || [c] : [], stateOnly = atoms.every((x) => x.type === "chain" || x.type === "leader");
  // shortcut: 次數型條件又沒寫持續回合（只有條件式標記）→ 當成只持續 1 回合（維基只有 1 筆這種寫法）；狀態型條件（連鎖、隊長）才是成立期間一直 L
  u.ex.in = true; u.ex.left = p?.turns ?? (stateOnly ? null : 1); u.ex.mods = p ? { ...p.mods } : {};
  const trs = p ? exTiers(st, p) : [], mx = (k) => Math.max(0, ...trs.map((t) => t[k] || 0)); // 依隊伍屬性數的各段（取大）
  if (mx("chain")) u.ex.mods.chainTemp = Math.max(u.ex.mods.chainTemp || 0, mx("chain")); if (mx("eff")) u.ex.mods.eff = (u.ex.mods.eff || 0) + mx("eff");
  if (p?.rest.length) st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的 EX-AS 只有部分建模（沒算到：${p.rest.join("｜")}）`);
  if (!u.card.as2) st.warnings.push(`${u.name} 沒有 AS2，EX-AS 模式的 L 期間用 AS1`);
}
// 進 L 時施放 EX-AS 的一次性效果（跟 SS 一樣走 ssEffect，打上 exas／exOwner：L 狀態也吃得到，離開 L 時收掉）
function exCast(st, u) {
  const p = u.card.as2?.exText ? exParsed(u) : null;
  if (!p) return;
  const T = p.turns ?? 99; // 條件式：留到離開 L（exLeave 收）
  const mark = (fn) => { const keys = ["buffs", "reduces", "regenPlus", "asMults", "asExtras"], n0 = keys.map((k) => (st.team[k] || []).length), r0 = st.team.regen; fn(); keys.forEach((k, i) => (st.team[k] || []).slice(n0[i]).forEach((b) => { b.exas = true; b.exOwner = u; })); if (st.team.regen && st.team.regen !== r0) { st.team.regen.exas = true; st.team.regen.exOwner = u; } };
  const alive = st.party.filter((x) => !x.dead), others = alive.filter((x) => x !== u);
  const exOf = (k) => p.exItems.find((x) => x.k === k);
  const selfReduce = /集中於自己，減輕/.test(u.card.as2.exText); // 獅子奮迅的減傷只給自己（實測：1-1 第 2 戰全隊照吃）
  const put = (k, v, units) => {
    if (k === "regen") (st.team.regenPlus ||= []).push({ pct: v, turns: T, units, exas: true, exOwner: u });
    else if (k === "reduce") (st.team.reduces ||= []).push({ value: v, turns: T, units, exas: true, exOwner: u });
    else (st.team.buffs ||= []).push({ value: v, turns: T, units, exas: true, exOwner: u });
    log(st, `　　EX-AS ${{ regen: "持續回復", reduce: "減傷", atk: "攻擊提升" }[k]} ${v}（${units ? units.map((x) => x.name).join("、") : "全體"}，${p.turns ?? "到離開 L"}${p.turns ? " 回合" : ""}）`);
  };
  const tiers = exTiers(st, p);
  for (let it of [...p.items, ...tiers.flatMap((t) => t.items || [])]) {
    if (it.k === "atk" && (it.attr || it.sub || it.hasSub)) { put("atk", it.v, alive.filter((x) => (!it.attr || x.attrs[0] === it.attr) && (!it.sub || x.attrs[1] === it.sub) && (!it.hasSub || x.attrs[1]))); continue; } // 「提升X屬性全體隊友的攻擊力」（複屬性為Y／擁有複屬性時另加）
    if (["regen", "reduce", "atk"].includes(it.k)) {
      if (it.k === "reduce" && selfReduce) { put("reduce", it.v, [u]); continue; }
      const ex = exOf(it.k); // 「若為EX-AS精靈則…」：自己拿較大的數值，其他隊友用前面的數值
      if (ex) { put(it.k, it.v, others); put(it.k, ex.v, [u]); } else put(it.k, it.v, it.only ? alive.filter((x) => (it.only === "ex") === !!x.exas) : null);
    } else if (it.k === "counter") { for (const x of it.self ? [u] : alive) x.counter = { turns: T, eff: it.eff, exOwner: u }; log(st, `　　EX-AS 反擊（${it.eff}）${it.self ? "僅自己" : "全體"}`); }
    else if (it.k === "cover") { for (const x of st.party) (st.team.covers ||= []).push({ unit: x, value: it.v, turns: T, exOwner: u }); log(st, `　　EX-AS 全體隊友掩護（我方來源的扣血最多 ${it.v}）`); } // 原文沒寫對象＝全體隊友（玩家確認）
    else if (it.k === "immune") { alive.forEach((x) => it.what.forEach((w) => x.immune.add(w))); log(st, `　　EX-AS 使敵方技能失效：${it.what.join("、")}`); }
    else if (it.k === "guts") { st.team.guts = { pct: it.pct, ...(it.low != null ? { low: it.low } : {}), turns: T, exas: true, exOwner: u, ...(it.self ? { self: true } : {}) }; st.party.forEach((x) => { x.gutsUsed = false; }); log(st, `　　EX-AS 起死回生 ${it.pct}%`); }
    else if (it.k === "block") { if (it.perPure) it = { ...it, v: it.v * pureN(st) }; if (!it.v) continue; if (it.mode !== "flat" && p.items.some((x) => x.k === "block" && x.mode === "flat" && x.v >= it.v)) continue; st.team.allyBlock = it.v; st.team.allyBlockTurns = T; st.team.allyBlockMode = it.mode || "threshold"; st.team.allyBlockSS = false; st.team.allyBlockOnly = null; st.team.allyBlockOwner = u; st.team.allyBlockLow = it.low || null; log(st, `　　EX-AS 阻隔 ${it.v} 以下`); }
  }
  u.ex.chase = [];
  for (const f0 of [...p.fx, ...tiers.flatMap((t) => t.fx || [])]) {
    const f = f0.turns != null && !f0.keepTurns ? { ...f0, turns: T } : f0;
    if (["attrWeaken", "enemyPoison"].includes(f.type)) u.ex.chase.push(f); else mark(() => ssEffect(st, u, f, ctxOf(st, u), META0(st)));
  }
}
// 追擊（EX-AS 給敵人的弱化、中毒）：L 中每次出手，全隊打完後（重新）附加；毒當回合結束就扣（玩家確認＋ARES 困難 4-2 實測）
function exChase(st, units) {
  for (const u of units) if (!u.dead && u.inL && u.ex.chase?.length) for (const f of u.ex.chase) ssEffect(st, u, f, ctxOf(st, u), META0(st));
}
const inField = (st, u) => st.team.field?.attrs.includes(u.attrs[0]) || st.team.accum?.units.includes(u); // 反轉力場的對象：不受技能充填／放電影響
function addCharge(st, u, n, repeat) { if (st.rules.chargeOnce && !st.baseCharge && !repeat && n > 0 && !u.dead) { if (u.chargedOnce) return; u.chargedOnce = true; }
  if (!u.dead && !(st.team.accum?.units.includes(u) && !st.baseCharge)) { const c0 = u.charge; u.charge = Math.min(maxCd(u), u.charge + n); if (u.charge !== c0) ev(st, "charge", { tgt: uRef(st, u), amount: u.charge - c0, raw: n }); } }
// EX-AS 的答題數類、連鎖數條件：答題前就達成才進 L，這一題的 +1 要到下一回合才算（玩家確認＋ARES 困難 4-2 實測，MECHANICS 2g）。受傷、HP 回滿等條件沒確認，照舊當題判定
const exBeforeAnswer = (u) => { const c = u.card.lCondition; return !!c && (c.any || c.all || [c]).some((x) => ["answers", "fast", "colorsAnswered", "chain"].includes(x.type)); };
// defer：只切換成 L（這一題就用 AS2），進 L 時的效果（神雷）先排隊，AS 結算完再 flushL
function checkL(st, when, defer = false) {
  exLeaveCheck(st, /開始|開場|答題前/.test(when));
  for (const u of st.party) {
    if (u.dead || u.inL || (!u.exas && (!u.card.ss2 || !u.card.lPotentials))) continue;
    if (when === "答題前" ? !u.exas : u.exas && exBeforeAnswer(u) && !/開始|開場/.test(when)) continue;
    if (u.exas ? exMet(st, u) : u.charge >= ssCd(u, u.card.ss2) && (st.rules.lMode !== "ss2AndEx" || exMet(st, u))) { // EX-AS 模式：不看 SS2 充能，只看 EX-AS 條件
      u.inL = true;
      if (u.exas) exEnter(st, u);
      if (u.exas && u.swap && !u.swap.enemy) { u.attrs = u.swap.orig; u.swap = null; u.hp = Math.min(u.hp, maxHp(st, u)); } // 進 EX-AS 的 L：隊友放的強化反轉也被消除（玩家說明；1-1 王開場截圖吻合）
      u.counter = null; u.guard = null; // 進 L：自己身上隊友給的狀態全部消失（基礎能力數值提升除外），L 期間也上不去（玩家說明）。shortcut: 潛能「刻印」可以在 L 狀態施加，刻印還沒建模
      count(st, "lCount", 1);
      log(st, `　${u.name} 進入傳奇型態（${when}）`);
      if (defer) { (st.pendingL ||= []).push(u); continue; }
      onLEnter(st, u, when);
    }
  }
  if (!defer) achieveCheck(st); // 進 L 次數也是達成型的計數
}
// 同一題一起進 L 的神雷全部打完才判定怒（5-1 第 2 戰實測：兩發神雷收掉上二，右上的詛咒沒發動）
function flushL(st, when) { const q = st.pendingL || []; st.pendingL = []; for (const u of q) if (!u.dead) onLEnter(st, u, when, true); if (q.length) afterDamage(st, when); }
function onLEnter(st, u, when, batch = false) {
  const prev = st.cur; st.cur = ev(st, "cast", { src: uRef(st, u), cause: `進入傳奇型態的效果（神雷等；由 ${u.exas ? "EX-AS 條件" : u.card.ss2?.name || "SS2"} 觸發）`, causeType: "潛能", note: when });
  try { onLEnter0(st, u, when, batch); } finally { st.cur = prev; }
}
function onLEnter0(st, u, when, batch = false) {
  for (const f of unitFx(u)) if (f.type === "lHeal") { // 煌眼：進傳奇型態時回復全體（履歷「潛在回復」，在 AS 回復之後；5-2 T1 回合結束全隊回滿）
    const pct = Math.floor(f.pct * advFor(st, u).heal + 1e-9);
    st.party.filter((x) => !x.dead).forEach((x) => healUnit(st, x, Math.floor(maxHp(st, x) * pct / 100)));
    log(st, `　　${u.name} 潛在回復 ${pct}%`);
  }
  for (const c of u.crystals.filter((x) => x.active)) for (const f of c.fx) if (f.type === "lCrit") { (st.team.buffs ||= []).push({ value: 0, crit: f.p, turns: f.turns, owner: u }); log(st, `　　${u.name} 進 L：爆擊率 ${f.p}%（${f.turns} 回合）`); }
  {
    {
      if (u.exas) exCast(st, u);
      for (const f of [...(u.card.lPotentials || []).flatMap((p) => p.fx), ...unitFx(u)]) if (f.type === "onLEnter") {
        for (const g of f.fx) {
          if (g.type !== "fixedDamage") { if (procOK(st, g)) { ssEffect(st, u, g, ctxOf(st, u), META0(st)); if (g.type === "timedKill") afterDamage(st, when); } continue; } // 弱化／延遲／虛無／AS 次數…直接走 SS 效果
          if (g.type === "fixedDamage") {
            const parts = targetsOf(st).map((e) => `${e.pos}${fmt(hitEnemy(st, e, g.value, g.attr, "fixed", { pierceIronwall: g.pierceIronwall, phase: when.includes("開始") ? "turnStart" : "answer" }))}`);
            log(st, `　　神雷：${parts.join("、")}`);
            if (!batch) afterDamage(st, when);
          }
        }
      }
    }
  }
}

// ---------- SS ----------
function ctxOf(st, u) { return { sec: st.rules.assumeFastAnswer === false ? 99 : (st.answerTime ?? st.rules.answerTime), attrCount: attrCount(st), crystals: u.crystals.filter((c) => c.active).length, chain: st.chain, ssUsed: st.ssUsedTotal || 0, hitsTaken: st.hitsTaken || 0, asHits: st.counters?.asHits || 0, swaps: st.counters?.swaps || 0, healed: st.counters?.healed || 0, dmgTaken: st.counters?.damageTaken || 0, colorsTotal: st.counters?.colorsTotal || 0, icons: st.counters?.statusIcons || 0, enemyHp: enemyTotal(st), counters: st.counters }; }

function useSS(st, u, want) {
  const ready = (ss) => ss && u.charge >= ssCd(u, ss);
  if (want === 1 && u.card.ss2 && ready(u.card.ss2)) { // SS2 充滿後面板只剩 SS2（實測：6 種卡，SS1、SS2 都同種類）。推測：種類不同的還能選 SS1（實戰：5-2 王，莉菲爾、純粹夢魔）
    const kind = (ss) => (ss?.type || "").replace(/[【(].*$/, ""), same = kind(u.card.ss1) && kind(u.card.ss1) === kind(u.card.ss2);
    if (same) want = 2;
    st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的 SS2 已充滿，${same ? "只能放 SS2，照 SS2 算" : "可能只能放 SS2（未驗證）"}（手順寫 SS1）`);
  }
  let ss = want === 1 ? u.card.ss1 : want === 2 ? u.card.ss2 : ready(u.card.ss2) ? u.card.ss2 : u.card.ss1;
  if (u.exas) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 是 EX-AS 模式，不能放 SS`); log(st, `　✗ ${u.name} 是 EX-AS 模式，不能放 SS`); return; }
  if (ssSealed(u)) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 封印中，不能放 SS`); return; }
  if (st.team.panic > 0) { st.warnings.push(`第${st.battle}戰 T${st.turn}：恐慌吶喊中，${u.name} 不能放 SS`); return; }
  if (u.ssLock && (!u.ssLock.dead || u.ssLock.escaped)) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 被 ${u.ssLock.pos} 盜取，打倒它之前不能放 SS`); return; }
  const lim = ss?.fx?.find((g) => g.type === "ssLimit"); // 「於一次任務中，僅限N次」：每位精靈各自計次
  if (lim && ready(ss)) { u.ssUses ||= {}; if ((u.ssUses[ss.name] || 0) >= lim.max + (u.ssBonus?.[ss.name] || 0)) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的 ${ss.name} 本任務已用滿 ${lim.max} 次`); log(st, `　✗ ${u.name} SS 次數用完`); return; } u.ssUses[ss.name] = (u.ssUses[ss.name] || 0) + 1; }
  if (!ready(ss)) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的 ${ss?.name || "SS"} 還沒好（充能 ${u.charge}/${ssCd(u, ss)}）`); log(st, `　✗ ${u.name} SS 還沒好`); return; }
  if (ss.parse && ss.parse.status !== "full") st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的 ${ss.name} 只有部分建模${ss.parse.rest ? "（沒算到：" + ss.parse.rest + "）" : ""}`);
  const wasLB = st.team.limitBreak > 0;
  const totalBefore = enemyTotal(st);
  if (u.ssReuse?.uses > 0 && u.ssReuse.turns > 0) { u.ssReuse.uses--; log(st, `　　${u.name} 使用次數 +1 生效：充能不歸零`); } else { u.charge = 0; u.leaveL = u.inL; u.chargedOnce = false; } // 放 SS 會離開 L，但這次 SS 的傷害還用 L 的攻擊力算（5-2 T2 天穹實測）
  u.ssCount = (u.ssCount || 0) + 1; // 給「第二次之後縮短回合數」用
  st.ssUsedInBattle++;
  st.ssUsedTotal = (st.ssUsedTotal || 0) + 1;
  count(st, "ss:" + (ss.type || "").replace(/\([^)]*\)/g, ""), 1); // 各 SS 發動次數（達成型潛能「隊友發動特殊技能<X>」用）
  log(st, `　${u.name}：${ss.name}`);
  const castPrev = st.cur; st.cur = ev(st, "cast", { src: uRef(st, u), cause: ss.name, causeType: "SS", note: ss.type, fx: ss.fx.map((g) => g.type) }); // 事件：這次施放（底下的傷害／回復都掛在它下面）；useSS 結尾還原
  const ctx = ctxOf(st, u);
  // 秘技結晶：SS 類型對得上就加效果值（類型名去掉「(全體)」「(單體)」後比對）
  const base = (t) => (t || "").replace(/\([^)]*\)/g, "");
  const bs = [...openPots(u.card, u.spec), ...u.crystals.filter((c) => c.active)].flatMap((c) => c.fx).filter((g) => g.type === "ssBoost" && g.skills.some((k) => base(k) === base(ss.type)) && (!g.mainAttr || g.mainAttr.includes(u.attrs[0])));
  if (bs.length) log(st, `　　潛能／結晶強化 SS：${bs.map((g) => ["value", "turns", "cap", "perAlive", "selfDmg", "asAtk", "mult"].filter((k) => g[k]).map((k) => `${k} ${g[k]}`).join("、")).join("；")}`);
  const dead0 = st.enemies.filter((e) => e.dead).length;
  const spirit = /強化精靈/.test(ss.type || "") && { buffs: [...(st.team.buffs || [])], reduces: [...(st.team.reduces || [])], stat: st.party.map((x) => ({ ...x.statUp })) };
  if (ss.fx.some((g) => g.type === "panelSet")) st.team.panelSpecial = null; // 盤面轉換效果共用同一欄位（K10 玩家確認）：後放的轉換蓋掉先放的轉換與其附帶效果（本 SS 自己的 panelSpecial 之後才設）
  u.hpAtCast = (u.hp / maxHp(st, u)) * 100; st.chainPaid = ss.parse?.supplement ? new Set() : null;
  for (const f of bs.length ? ss.fx.flatMap((f) => boostSS(f, bs)) : ss.fx) ssEffect(st, u, f, ctx, { wasLB, totalBefore, ss });
  u.hpAtCast = null; st.chainPaid = null;
  // 結晶「SS「X」的效果之外，再賦予…」：同一次 SS 多加的效果
  for (const f of [...openPots(u.card, u.spec), ...u.crystals.filter((c) => c.active)].flatMap((c) => c.fx).filter((g) => g.type === "ssAddFx" && g.skills.some((k) => base(k) === base(ss.type))).flatMap((g) => g.fx)) ssEffect(st, u, f, ctx, { wasLB, totalBefore, ss });
  // 雙重施放：期間符合的隊友放攻擊 SS（shortcut: fx 有傷害＝攻擊 SS，不含回合結束後傷害）→ 自動再發動一次，所有 fx 的效果值 ×mult（取最大者），目標重新挑（ssEffect 每次重算）
  const atkSS = isAtkSS(ss), twin = atkSS ? Math.max(0, ...(st.team.ssTwices || []).filter((x) => attrMatch(x.filter, u)).map((x) => x.mult)) : 0;
  if (twin) {
    log(st, `　　${u.name}：${ss.name}（連續發動第 2 次，效果值 ×${twin}）`);
    // 第 2 次也算一次 SS 發動（使用次數、類型計數；充能只歸零一次；玩家確認）。shortcut: 「僅限N次」ssLimit 不多扣
    u.ssCount++; st.ssUsedInBattle++; st.ssUsedTotal++; count(st, "ss:" + (ss.type || "").replace(/\([^)]*\)/g, ""), 1);
    const again = [...(bs.length ? ss.fx.flatMap((f) => boostSS(f, bs)) : ss.fx), ...[...openPots(u.card, u.spec), ...u.crystals.filter((c) => c.active)].flatMap((c) => c.fx).filter((g) => g.type === "ssAddFx" && g.skills.some((k) => base(k) === base(ss.type))).flatMap((g) => g.fx)];
    for (const f of again) if (f.type !== "ssTwice") ssEffect(st, u, scaleFx(f, twin), ctx, { wasLB, totalBefore, ss });
  }
  if (u.leaveL) { u.inL = false; u.leaveL = false; u.hp = Math.min(u.hp, maxHp(st, u)); } // 失去 L 潛能的 HP，HP 不超過新的上限（實測：塔 2）
  // 強化精靈：持續回合內，被詛咒等解除的效果會在回合結束時補回（玩家說明）
  if (spirit) st.team.spirit = { turns: Math.max(1, ...ss.fx.map((g) => g.turns || 0)), buffs: (st.team.buffs || []).filter((b) => !spirit.buffs.includes(b)), reduces: (st.team.reduces || []).filter((r) => !spirit.reduces.includes(r)), regen: st.team.regen, stat: st.party.map((x, i) => ({ u: x, hp: (x.statUp?.hp || 0) - (spirit.stat[i]?.hp || 0), atk: (x.statUp?.atk || 0) - (spirit.stat[i]?.atk || 0) })) };
  for (const f of ss.fx) if (f.type === "chainPerKill") { const k = Math.min(f.max ?? 99, st.enemies.filter((e) => e.dead).length - dead0); if (k > 0) { st.chain += f.value * k; log(st, `　　擊殺 ${k} 隻 → 連鎖 +${f.value * k}`); } } // 擊殺才加連鎖
  for (const f of ss.fx) if (f.type === "healPerKill") { const k = Math.min(f.max, st.enemies.filter((e) => e.dead).length - dead0); if (k > 0) { st.party.filter((x) => !x.dead).forEach((x) => healUnit(st, x, maxHp(st, x) * f.pct * k / 100)); log(st, `　　擊殺 ${k} 隻 → 全體回復 ${f.pct * k}%`); } }
  for (const f of ss.fx) if (f.type === "chargePerKill") { // 逆襲大魔術：依這次的擊殺數給全體隊友充填
    const kills = Math.min(f.max, st.enemies.filter((e) => e.dead).length - dead0);
    if (kills > 0) { st.party.filter((x) => !x.dead && (!f.self || x === u)).forEach((x) => addCharge(st, x, f.value * kills)); log(st, `　　擊殺 ${kills} 隻 → 全員充能 +${f.value * kills}`); }
  }
  if (lim?.refund) { // 刃滅大魔術：這次 SS 打死幾隻就加回幾次可用次數（每隻 per 次），剩餘可用次數最多留 cap
    const k = st.enemies.filter((e) => e.dead).length - dead0, left = lim.max + (u.ssBonus?.[ss.name] || 0) - (u.ssUses?.[ss.name] || 0), add = Math.max(0, Math.min(lim.refund.cap, left + k * lim.refund.per) - left);
    if (add > 0) { ((u.ssBonus ||= {})[ss.name] = (u.ssBonus[ss.name] || 0) + add); log(st, `　　最後一擊 ${k} 隻 → ${ss.name} 可使用次數 +${add}（剩 ${left + add} 次）`); ev(st, "buff", { note: "ssLimitRefund", fx: { 擊殺: k, 增加次數: add, 剩餘次數: left + add, 上限: lim.refund.cap } }); }
  }
  (u.ssBase ||= {})[ss.name] = { ...st.counters }; // 累積型計數放完這個 SS 就歸零重算
  if (atkSS) st.party.forEach((x) => { if (x !== u) x.allyAtkSS = (x.allyAtkSS || 0) + (twin ? 2 : 1); }); // 連續發動的第 2 次也算一次
  if (ss.cdGrows) u.k = Math.min(ss.cdMax, (u.k ?? ss.cd) + 1);
  if (!ss.fx.some((g) => g.type === "copySkill")) st.lastSS = { u, ss }; // 給「技能複製」用
  afterDamage(st, "ss");
  syncIcons(st);
  for (const e of st.enemies) checkAnger(st, e); // 「本戰第 N 次 SS」
  if (st.rules.lCheckInSS) checkL(st, "SS 階段");
  st.cur = castPrev;
}

// 隨機效果（「隨機賦予…其中之一」）：持續 N 回合的每回合各抽一次（K8-7）：手順該回合加 抽(連鎖)／抽(中獎連鎖)／抽(連鎖5)（turn.rnd → st.turnRnd），施放那一回合也可以寫 1PSS(連鎖) 當那回合的抽籤；
// 沒標的回合＝第一個效果、範圍取下限，並警告（玩家確認）。w＝{name, jack?, miss?, value?}
const RND_ALIAS = { 減輕: "減傷", 減輕傷害: "減傷", 技能充填: "充填", 特殊技能充填: "充填", 增加連鎖: "連鎖", 增加連鎖數: "連鎖", 連鎖提升: "連鎖", 提升攻擊: "攻擊", 攻擊力: "攻擊", 提升攻擊力: "攻擊", 回復HP: "回復", 回血: "回復" };
function randPick(st, u, opts, w = st.ssRnd) {
  const want = w && (RND_ALIAS[w.name] || w.name), o = (want && opts.find((x) => x.name === want)) || opts[0], lo = (v) => (Array.isArray(v) ? v[0] : v), at = `第${st.battle}戰 T${st.turn}：${u.name}`;
  if (!w) st.warnings.push(`${at} 的 SS 隨機效果這回合未指定（手順加 抽(${opts[0].name})），取第一個「${o.name}」（範圍取下限）`);
  else if (o.name !== want) st.warnings.push(`${at} 的 SS 隨機效果「${w.name}」不在選項（${opts.map((x) => x.name).join("、")}）裡，取第一個「${o.name}」`);
  const alt = w?.big && o.big != null ? o.big : w?.jack && o.jack != null ? o.jack : w?.miss && o.miss != null ? o.miss : o.v;
  if (w && (w.jack || w.miss || w.big) && alt === o.v) st.warnings.push(`${at} 的 SS 沒有中獎／沒中獎的另一組效果值，照一般效果值算`);
  const v = w?.value ?? lo(alt);
  log(st, `　　隨機效果：${o.name} ${v}${w ? "" : "（未指定）"}`);
  return { [o.key]: v };
}

// 持續型隨機效果：這回合的抽籤（手順 抽(…)，施放那回合沒寫就用 1PSS(…)），沒標＝第一個並警告
function rollRand(st, sp) {
  const w = st.turnRnd || sp.pre || null; sp.pre = null;
  return { ...sp.base, ...randPick(st, sp.caster, sp.rand, w) };
}

// 把 SS 效果的「效果值」乘上 k（雙重施放的第 2 次）。只動數值欄位：pct（數字／分段表／byCounter 上限）、value、eff、各種額外加成；回合數、連擊數、條件門檻不動
// shortcut: 欄位名單是猜的（pct／value／eff／atk／hp／cap／max／extra／perCount／alt／special／byCounter／extraByAttrs／caps／perAlive／pctPerK），新的效果型別有別的欄位名要補
function scaleFx(f, k) {
  const VAL = new Set(["pct", "value", "eff", "atk", "hp", "flat", "max", "kill", "big", "byCrystals", "v", "extraByAttrs", "caps", "perAlive", "pctPerK", "perAttr"]), TIER = new Set(["bySsUsed", "byChain", "byColorsTotal"]);
  const SKIP = new Set(["cond", "who", "filter", "turns", "hits", "attrs", "attr", "type", "target", "ignoreReflect", "count", "dir", "min", "counter", "cap"]);
  const go = (x, key, on) => (typeof x === "number" ? (on ? x * k : x) : Array.isArray(x) ? (TIER.has(key) ? x.map((t) => [t[0], t[1] * k]) : x.map((t) => go(t, key, on))) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([a, v]) => [a, SKIP.has(a) ? v : go(v, a, on || VAL.has(a))])) : x);
  return go(f, "", false);
}

// 潛能／結晶的 ssBoost 套到單一 SS 效果上（回傳 fx 陣列：賦予雙重AS 會多出一個攻擊力強化）
// shortcut: 依 fx 類型猜「效果值」是哪個欄位（傷害類→pct，強化／毒／弱化／阻隔／減傷→value）；cap 只處理 statUp／連鎖解放，其餘 SS 沒對應就不加
function boostSS(f, bs) {
  const PCT = ["damage", "dot", "ratioDamage"], VAL = ["enemyPoison", "atkBuff", "attrWeaken", "allyBlock", "teamReduce"], TURN = [...VAL, "dot", "asMult", "asExtra", "guts", "selfSeal"];
  const out = [];
  for (const g of bs) {
    const add = (k, d) => { if (typeof f[k] === "number") f = { ...f, [k]: Math.max(0, f[k] + d) }; };
    const partOK = !g.part || (g.part === "dot") === (f.type === "dot"); // 殘滅大魔術：初期傷害（damage）／持續傷害（dot）分開加
    if (g.value && partOK) { if (g.special && f.special) f = { ...f, special: { ...f.special, eff: f.special.eff + g.value } }; else if (!g.special) { if (PCT.includes(f.type)) add("pct", g.value); else if (VAL.includes(f.type)) add("value", g.value); } }
    if (g.turns && TURN.includes(f.type)) add("turns", g.turns);
    if (g.init != null && (f.type === "ssField" || (f.type === "atkBuff" && f.field))) { add("value", g.init); if (f.byCounter) f = { ...f, byCounter: f.byCounter.map((b) => ({ ...b, max: Math.max(0, b.max + g.capUp - g.init) })) }; } // 強化領域：初始值＋上限（上限是總值，累積段＝上限−初始）
    if (g.mult && f.type === "asMult") add("max", g.mult); // AS倍率強化：強化倍率（上限倍數）增加
    if (g.hits && f.type === "damage") add("hits", g.hits); // 多重魔術：連擊數增加
    if (g.perAlive && f.type === "damage") add("perAlive", g.perAlive);
    if (g.selfDmg && (f.type === "hpDrain" || f.type === "teamDamagePct")) add("pct", g.selfDmg);
    if (g.cap) { if (f.type === "statUp") for (const k of ["atk", "hp", "cap", "value"]) add(k, g.cap); else if (f.consumeAllChain) f = { ...f, consumeAllChain: { ...f.consumeAllChain, max: f.consumeAllChain.max + g.cap } }; }
    if (g.asAtk && f.type === "asExtra") out.push({ type: "atkBuff", who: f.who, value: g.asAtk, turns: f.turns + bs.reduce((a, x) => a + (x.turns || 0), 0) });
  }
  return [f, ...out];
}

function ssEffect(st, u, f, ctx, meta) {
  const n0 = st.events.length;
  ssEffect0(st, u, f, ctx, meta);
  evEffect(st, f, n0, { u, ctx });
}
function ssEffect0(st, u, f, ctx, meta) {
  // 回合數加成（「消耗N連鎖時又再減輕M回合」等）：統一在這裡加總，縮短回合的充填用 value
  if (f.upgrade && condOK(st, u, f.upgrade.cond)) { // 消耗連鎖換成更強版本
    const g = f.upgrade; if (g.cond.consumeChain) st.chain -= g.cond.consumeChain;
    f = { ...f, ...(g.value != null && { value: g.value }), ...(g.pct != null && { pct: g.pct }), turns: Math.max(f.turns + (g.addTurns || 0), g.turnsTo || 0) };
  }
  if (f.extra && ["teamReduce", "allyBlock", "delay", "chainProtect"].includes(f.type)) f = { ...f, turns: f.turns + extraSum(st, u, f.extra, "turns") };
  else if (f.extra && f.type === "chargeTeam") f = { ...f, value: f.value + extraSum(st, u, f.extra, "value") };
  if (f.cond && f.type !== "teamDamagePct" && f.type !== "cover" && f.type !== "asAll" && f.type !== "asStateSp" && !condOK(st, u, f.cond)) { ev(st, "block", { note: `未發動：條件不符（${f.type}）`, fx: fxSum(f.cond) }); return; } // SS 效果自帶條件（剩餘 HP 等）
  if (st.chainPaid && f.cond) payChain(st, f.cond);
  const alive = duelOf(u) ? [duelOf(u)] : targetsOf(st); // 決鬥中：自己的全體 SS 也只打決鬥對象
  const R = st.rules.rand;
  if (f.turnsPer) f = { ...f, turns: f.turns + f.turnsPer.value * Math.min(f.turnsPer.stages, countWho(st, f.turnsPer.who)) }; // 持續回合隨隊伍中符合的精靈數增加（上限 N 階段）
  switch (f.type) {
    case "limitBreak":
      st.team.limitBreak = f.turns; st.team.lbFor = f.teamAttr; st.team.lbMult = f.mult || 2; st.team.lbUnits = lbUnits(st, u, f); st.team.lbAttr = f.self || f.adj ? null : f.attr; // mult：突破極限‧光系列是 1.5／2 倍
      if (!meta.wasLB) addCharge(st, u, f.selfChargeIfNot);
      break;
    case "statUp": {
      // 兩種寫法：融強式 {value, cap}（突破極限時上限 ×2）；其他 {atk, hp, scale, per, cap}（依精靈數／屬性數放大）
      const targets = f.self ? [u] : st.party.filter((x) => !x.dead && matches(st, f.filter, x) && whoMatch(x, f.who));
      const k = scaleOf(st, f);
      const cnt = f.scale === "perCount" ? Math.min(f.stages ?? Infinity, countWho(st, f.perWho ?? f.who)) : 0;
      let addA, addH;
      if (f.value != null) { addA = addH = f.value; }
      else if (f.per != null) { addA = addH = Math.min(f.cap ?? Infinity, (f.base || 0) + f.per * cnt); }
      else if (f.byLegend) addA = addH = f.byLegend[Math.min(f.byLegend.length - 1, countWho(st, { legend: true }))] * k; // 融合強化：EX-AS 精靈越多上限越高
      else { addA = (f.atk || 0) * k; addH = (f.hp || 0) * k; }
      let capAdd = 0;
      for (const x of f.extra || []) if (condOK(st, u, x.cond)) { addA += x.atk ?? x.value ?? 0; addH += x.hp ?? x.value ?? 0; capAdd += x.capAdd || 0; } // 自身（施放者）詛咒／HP 低的加成
      if (f.fewNeighbors) { const g = f.fewNeighbors.per * Math.max(0, f.fewNeighbors.stages - sameNeighbors(st, u)); addA += g; addH += g; } // 與自己鄰近的同屬性隊友越少越多
      if (f.only === "hp") addA = 0; else if (f.only === "atk") addH = 0;
      if (lawOn(st, "stat")) { addA = -addA; addH = -addH; } // 法則反轉【能力數值】：提升變下降（shortcut: 只接在能力值提升 SS 上，其他增減不處理）
      const capOf = (x) => f.value != null && st.team.limitBreak > 0 && (!st.team.lbAttr || pureOf(x, st.team.lbAttr)) && (!st.team.lbUnits || st.team.lbUnits.includes(x)) ? (f.cap + capAdd) * (st.team.lbMult || 2) : (f.cap ?? Infinity) + capAdd; // 突破極限‧X：只對「純屬性：X」的卡生效（玩家確認）
      targets.forEach((x) => {
        const before = maxHp(st, x), cap = capOf(x);
        const s0 = x.statUp;
        // 有寫上限的（融強式、per）累加到上限；只依屬性／精靈數放大的不疊加（取大），但再放時 HP 仍 +效果值（實測：塔 6）
        const keep = f.value == null && f.per == null && f.cap == null && !f.timed && !f.byLegend && addA >= 0 && addH >= 0, up = (a, b) => (keep ? Math.max(a, b) : Math.min(cap, a + b));
        x.statUp = { hp: up(x.statUp.hp, addH), atk: up(x.statUp.atk, addA) };
        if (f.timed) (st.team.statExp ||= []).push({ u: x, atk: x.statUp.atk - s0.atk, hp: x.statUp.hp - s0.hp, left: f.timed }); // 有時效的基礎能力數值提升：到期扣回（同打倒隻數的 statExp）
        x.hp = Math.min(maxHp(st, x), Math.max(1, x.hp + (keep ? addH : maxHp(st, x) - before)));
      });
      if (!meta.wasLB && f.selfChargeIfNotLB) addCharge(st, u, f.selfChargeIfNotLB);
      log(st, `　　能力提升（${targets.map((x) => x.name).join("、") || "無對象"}）攻 +${fmt(addA)}／HP +${fmt(addH)}`);
      break;
    }
    case "adversity": st.team.adversity = f.turns; break;
    case "reservePanels": if (st.panel && !st.panel.selfDmg) st.panel.turns = Math.max(st.panel.turns, f.turns); else setPanel(st, "ALL", f.turns, "保留盤面", f.partial); if (f.selfCharge && (!f.needAttrs || ctx.attrCount >= f.needAttrs)) st.panel.chargeAll = f.selfCharge; break; // 「再賦予技能充填的效果」＝轉換格上的 SP+N：答那格全員 +N（5-2 T1／T2 實測），不是放的人自己充能
    case "asStateSp": { // 賦予 AS 狀態特效：敵人處於指定狀態時，該隊員答題攻擊（AS）的特效傷害 +效果值（對象同突破極限；條件＝各隊員自己提升的能力數值）
      const tg = (lbUnits(st, u, f) || st.party.filter((x) => pureOf(x, f.attr))).filter((x) => !x.dead && condOK(st, x, f.cond));
      if (tg.length) (st.team.asStateSp ||= []).push({ units: tg, states: f.states, eff: f.value, turns: f.turns, ss: f.ss });
      break;
    }
    case "panelLink": st.team.panelLink = { count: f.countIf && condOK(st, u, f.countIf.cond) ? f.countIf.count : f.count, left: f.turns, cats: f.cats }; break; // 連結題數：連結期間答對一題＝連續答對 N 題（見 answer）；cats＝連結類別，這題要標了才連到
    case "panelSpecial": { // 隨機效果：f.rand＝[{name,key,v,jack?,miss?}]，抽到哪個由手順指定（st.ssRnd），見 randPick
      if (f.rand) { st.team.panelSpecial = { ...f, pre: st.ssRnd || null, caster: u }; break; } // 每回合答題時各抽一次（見 answer 的盤面特殊效果）；pre＝施放那一回合 1PSS(連鎖) 指定的抽籤
      // unify：「X 的精靈越多又再提升（上限值：N）」＝依 X 精靈數取上限的比例（沿用統一系列 1:10% 2:15% 3:20% 4:25% 5:100%，推測）
      // unify 可以是多個欄位；scale:"attr"／attrs（持有屬性數）用別的比例；alt＝條件成立時換上限；extra＝條件成立時加（add）或換成（set），都在施放當下判斷
      const capU = (x) => (x.alt || []).reduce((c, a) => (condOK(st, u, a.cond) ? (payChain(st, a.cond), a.cap) : c), x.cap);
      const o = f.unify && Object.fromEntries([].concat(f.unify).map((x) => [x.key, Math.round(capU(x) * tier(x.scale === "attr" ? ATTR_SCALE : UNIFY_SCALE, x.attrs ? ctx.attrCount : countWho(st, x.who)))]));
      const sp = o ? { ...f, c1: o, c2: o, c3: o } : { ...f };
      for (const x of f.extra || []) if (condOK(st, u, x.cond)) {
        payChain(st, x.cond);
        for (const c of ["c1", "c2", "c3"]) { sp[c] = { ...sp[c], ...x.set }; for (const k in x.add) sp[c][k] = (sp[c][k] || 0) + x.add[k]; }
      }
      st.team.panelSpecial = sp;
      break;
    }
    case "catChain": (st.team.chainHits ||= []).push({ who: null, value: f.value, cats: f.cats, turns: f.turns, gained: 0 }); log(st, `　　智慧的引導領域 ${f.turns} 回合：${f.cats === "any" ? "任意類別" : f.cats.join("、")}答對 → 答題攻擊連鎖 +${f.value}`); break; // 領域內標了指定類別且答對的題（手順 (文)…），每位有打到傷害的隊友每題 +N 連鎖；四選一變二選一不影響模擬
    case "asPierce": { // 答題攻擊貫穿 what（連鎖 ≥ chainWhat.n 時再貫穿 chainWhat.what），全體隊友 N 回合；承受傷害不變
      const mk = (w) => { const p = {}; for (const x of w) if (NODEF_KEY[x]) p[NODEF_KEY[x]] = true; return p; };
      (st.team.noDefs ||= []).push({ units: st.party.filter((x) => !x.dead), turns: f.turns, pierce: mk(f.what), plus: 0, asOnly: true, ...(f.chainWhat ? { chainPierce: { n: f.chainWhat.n, pierce: mk(f.chainWhat.what) } } : {}) });
      log(st, `　　全體答題攻擊貫穿${f.what.join("、")}${f.chainWhat ? `（連鎖 ≥${f.chainWhat.n} 再貫穿${f.chainWhat.what.join("、")}）` : ""}（${f.turns} 回合）`); break;
    }
    case "noDef": { // 賦予無防禦：指定隊友 N 回合內 AS 貫穿防禦等、承受傷害貫穿防禦；hpSplit（漩渦穴位破）＝剩餘 HP ≥at% 時消耗全體 HP cost%、加重改成 plus、多貫穿物理反擊，否則全體回復 heal%
      const tg = f.self ? [u] : st.party.filter((x) => !x.dead && whoMatch(x, f.who));
      let what = f.what, plus = f.plus || 0;
      if (f.hpSplit) { if (condOK(st, u, { hpAbove: f.hpSplit.at })) { plus = f.hpSplit.plus; what = [...what, "物理反擊"]; allyCost(st, f.hpSplit.cost, "ss", 0, u); } else st.party.filter((x) => !x.dead).forEach((x) => healUnit(st, x, maxHp(st, x) * f.hpSplit.heal / 100)); } // 發動者自己最低留 1 HP（玩家確認）；其他隊友 HP 太低照樣會死。一般「消耗全體HP」是否同規則待問玩家
      const pierce = {}; for (const w of what) if (NODEF_KEY[w]) pierce[NODEF_KEY[w]] = true;
      if (tg.length) (st.team.noDefs ||= []).push({ units: tg, turns: f.turns, pierce, plus });
      log(st, `　　無防禦 ${f.turns} 回合：${tg.map((x) => x.name).join("、")}（AS 貫穿${what.join("、")}${plus ? `，貫穿後 +${plus}` : ""}）`); break;
    }
    case "ssTwice": { // 賦予攻擊特殊技能連續發動 2 次（見 useSS）；同類狀態重複賦予時舊的被蓋掉
      const mult = f.alt && condOK(st, u, f.alt.cond) ? f.alt.mult : f.mult;
      st.team.ssTwices = (st.team.ssTwices || []).filter((x) => x.turns <= 0 || x.filter !== f.filter).concat({ filter: f.filter, mult, turns: f.turns }); log(st, `　　攻擊 SS 連續發動 2 次（第 2 次 ×${mult}，${f.turns} 回合）`); break;
    }
    case "ssAmp": { // 提升鄰近隊友的攻擊特殊技能效果值：同屬性鄰居 1／2 名時換成 byNeighbor 的值
      const k = sameNeighbors(st, u), v = (k && f.byNeighbor ? f.byNeighbor[Math.min(k, 2) - 1] : f.value) + extraSum(st, u, f.extra, "value");
      drainUnits(st, u, "neighbors").forEach((x) => (st.team.ssAmp ||= []).push({ unit: x, value: v, left: f.turns }));
      log(st, `　　鄰近隊友攻擊 SS 效果值 +${v}（${f.turns} 回合）`);
      break;
    }
    case "ssAmpAll": for (const x of f.self ? [u] : st.party.filter((y) => !y.dead)) (st.team.ssAmp ||= []).push({ unit: x, value: f.value, left: f.turns }); break; // 提升攻擊特殊技能效果值（自己／全體隊友）
    case "subSeal": for (const x of f.self ? [u] : st.party.filter((y) => !y.dead)) x.subSeal = true; log(st, `　　封印答題複屬性攻擊（${f.self ? u.name : "全隊"}）`); break;
    case "panelSet": setPanel(st, f.colors, f.turns ?? 0, "技能", f.partial); break;
    case "damage": {
      // 基本倍率：死中（少的 HP）／依結晶數／一般效果值；條件替代值（詛咒時、隊長時）；條件加成；融合／純屬性加重
      let pct = f.pct?.missingHp ? Math.max(1, Math.min(f.pct.missingHp, maxHp(st, u) - u.hp)) : pick(f.pct, ctx);
      if (f.alt && condOK(st, u, f.alt.cond)) pct = f.alt.pct;
      if (f.consumeTiers) { const th = Math.max(0, ...f.pct.byChain.map((t) => t[0]).filter((t) => t > 0 && t <= st.chain)); st.chain -= th; } // 依連鎖消耗數：消耗達標的最高一階
      if (f.allyDecay) pct *= f.allyDecay.factor ** Math.min(u.allyAtkSS || 0, f.allyDecay.times); // 奇襲：隊友放過攻擊 SS 後遞減
      pct += extraSum(st, u, f.extra, "value");
      pct += perCountSum(st, f.perCount, u);                                                       // 「X 的精靈越多提升初期效果值」
      pct += fewN(st, u, f);
      if (f.byNeighbor) pct += f.byNeighbor[sameNeighbors(st, u) - 1] ?? 0;                        // 鄰近同屬性隊友 1／2 名
      pct += (st.team.ssAmp || []).filter((a) => a.unit === u).reduce((a, b) => a + b.value, 0);   // 隊友的「攻擊 SS 效果值提升」
      const capOf = (o, base) => { const a = [].concat(o?.alt || []).filter((x) => condOK(st, u, x.cond)); if (st.chainPaid) a.forEach((x) => payChain(st, x.cond)); return a.length ? a.at(-1).max : base; }; // 低 HP／高連鎖時「上限值提升至」（alt 可多段，取最後一個成立的）
      const gv = f.gauge && (u.gauges?.[meta.ss?.name] || 0); // 計量表目前值
      if (f.gauge) pct += capOf(f.gauge, f.gauge.max) * gv / f.gauge.cap; // 線性：滿表＝上限值（同「最後一擊」計量表，推測）
      if (f.extraByAttrs) pct += capOf({ alt: f.extraByAttrsAlt }, f.extraByAttrs) * tier(ATTR_SCALE, ctx.attrCount);
      if (f.extraByPure) pct += capOf(f.extraByPure, f.extraByPure.max) * tier(ATTR_SCALE, st.party.filter((x) => !x.dead && x.attrs.length === 1 && x.attrs[0] === f.extraByPure.attr).length);
      if (f.perConsume) pct *= Math.min(ctx.colors ?? panelColorCount(st), 5);
      if (f.perAlive) pct += (f.perAlive + extraSum(st, u, f.extraPerAlive, "value")) * st.party.filter((x) => !x.dead).length; // 犧牲魔術：精靈數×N（消耗連鎖時加成也是精靈數×N）
      for (const b of f.byCounter || []) pct += (capOf(b, b.max) + (b.capPer ? b.capPer.per * Math.min(b.capPer.max, countWho(st, b.capPer.who)) : 0)) * Math.min(1, counterVal(st, b, ssBaseOf(u, meta)) / b.cap); // 依累計數字（線性；推測）；SS 的計數從上次放這個 SS 後重算
      if (f.consumeAllChain) { pct += f.consumeAllChain.max * Math.min(1, st.chain / f.consumeAllChain.cap); st.chain = 0; }
      if (f.drainCharge) { const got = st.party.filter((x) => x !== u && !x.dead).reduce((a, x) => { const c = x.charge; x.charge = 0; x.inL = false; return a + c; }, 0); pct += capOf(f.drainCharge, f.drainCharge.max) * Math.min(1, got / f.drainCharge.cap); log(st, `　　吃掉隊友充能 ${got}`); }
      if (f.escalate) { u.escalate = (u.escalate ?? -1) + 1; pct *= f.escalate.mult ** Math.min(u.escalate, f.escalate.max); } // 激化：每用一次 ×N
      const leaveOne = (f.leaveOneUnder && meta.totalBefore < f.leaveOneUnder) || (f.leaveOneExtra != null && (st.counters?.extraDmg || 0) < f.leaveOneExtra); // leaveOneExtra：答題攻擊累積追加傷害量未滿 N（任務累計）
      const uCaps = (f.extraByUnify?.alt || []).reduce((c, x) => (condOK(st, u, x.cond) ? (payChain(st, x.cond), x.caps) : c), f.extraByUnify?.caps); // 條件成立時換成另一組上限
      if (f.perAttr) pct += f.perAttr * ctx.attrCount; // 融合多重魔術：各屬性傷害 N×屬性數
      const attrs = (f.attrs === "party" ? ["火", "水", "雷", "光", "闇"].filter((a) => st.party.some((x) => x.attrs.includes(a))) : f.attrs || [f.attr]).map((a) => (a === "self" ? u.attrs[0] : a === "sub" ? u.attrs[1] : a)).filter(Boolean);
      let hits = pick(f.hits ?? 1, ctx) || 1;
      if (f.hitsByNeighbor) hits += f.hitsByNeighbor[sameNeighbors(st, u) - 1] ?? 0; // 鄰近同屬性隊友 1／2 名多幾連擊（總倍率不變）
      if (f.hitsByK) { hits = Math.max(1, Math.min(f.hitsByK, u.k ?? meta.ss.cd)); pct *= hits; } // 詠唱多重：連擊數＝答對數，效果值是每一擊
      if (f.fastHits && fastOK(st)) { pct *= (hits + f.fastHits) / hits; hits += f.fastHits; } // 回答快追加傷害：每擊權重同原本
      if (f.consumeEach) { // 每消耗 1 連鎖＝多 1 次攻擊，效果值線性推到上限
        const per = f.consumeEach.per || 1, k = Math.min(f.consumeEach.maxHits, Math.floor(st.chain / per)); st.chain -= k * per;
        hits = Math.max(1, k); pct += (f.consumeEach.max - (f.pct || 0)) * k / f.consumeEach.maxHits;
      }
      let targets = alive;
      if (f.target === "single") targets = [first1(st, alive, u)].filter(Boolean);
      if (f.target === "neighbors") { const i = st.enemies.indexOf(first1(st, alive, u)); targets = [st.enemies[i - 1], st.enemies[i + 1]].filter((e) => e && !e.dead); }
      const kills0 = st.enemies.filter((e) => e.dead).length;
      const tot = new Map();
      // 計量表滿時貫穿（防禦／阻隔傷害／屬性吸收／鐵壁防禦／多層防護；屬性免疫、防護牆沒建模）：每條 {what,cond}，條件成立才算
      const pw = f.gauge && gv >= f.gauge.cap ? (f.gauge.pierce || []).filter((x) => condOK(st, u, x.cond)).flatMap((x) => x.what) : [];
      const pOpts = pw.length ? { pierce: { def: pw.includes("防禦"), absorb: pw.includes("屬性吸收"), block: pw.includes("阻隔傷害") }, pierceIronwall: pw.includes("鐵壁防禦"), pierceBarrier: pw.includes("多層防護") } : {};
      if (f.gauge) { log(st, `　　計量表 ${gv}/${f.gauge.cap}${pw.length ? "（滿：貫穿" + pw.join("、") + "）" : ""}`); (u.gauges ||= {})[meta.ss.name] = 0; } // 先讀值再歸零；這一發自己打出去的算進下一輪
      let reflectOK = false;
      if (f.ignoreReflectAt && f.ignoreReflect === false && targets.some((e) => e.reflect) && st.chain >= f.ignoreReflectAt) { st.chain -= f.ignoreReflectAt; reflectOK = true; } // 消耗 N 連鎖才無視反彈
      if (f.ignoreReflectIf && condOK(st, u, f.ignoreReflectIf)) reflectOK = true; // 條件成立時才解除技能反彈（剩餘 HP 低時）
      for (const e of targets) {
        if (e.reflect && f.ignoreReflect === false && !reflectOK) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的 SS 會被 ${e.pos} 反彈（沒有無視技能反彈）`); if (e.reflectAct) { log(st, `　　${e.pos} 反彈 ${u.name} 的 SS`); enemyAction(st, e, e.reflectAct, "enemy"); } continue; } // shortcut: 反彈行動打前排，不一定是出手的精靈
        // 特效：對符合屬性的敵人 +效果值，且倍率另加 100（維基實測）
        const sp = f.special && (!f.special.fast || fastOK(st)) && (f.special.except ? !f.special.attrs.includes(e.attr) : f.special.attrs.includes(e.attr)) ? pick(f.special.alt && condOK(st, u, f.special.alt.cond) ? f.special.alt.eff : f.special.eff, ctx) : 0;
        const spS = !f.atTurnEnd && isAtkSS(meta.ss) ? (st.team.asStateSp || []).filter((b) => b.ss && b.units.includes(u) && enemyHas(e, b.states)).reduce((a, b) => a + b.eff, 0) : 0; // 「AS與攻擊特殊技能狀態特效」：攻擊 SS 也吃（比例削減等不在攻擊型表內的另算）
        const p = pct + sp + spS + (f.plus100 ? 100 : 0);
        attrs.forEach((at, ai) => {
          // 統一大魔術：每個屬性依「持有該屬性的隊友數」各自取上限的比例
          const pu = f.extraByUnify ? uCaps[ai] * tier(UNIFY_SCALE, st.party.filter((x) => !x.dead && x.attrs.includes(at)).length) : 0;
          const nh = f.alternate ? Math.floor(hits / attrs.length) + (ai < hits % attrs.length ? 1 : 0) : hits; // 輪流：第 h 擊用 attrs[h % 屬性數]
          for (let h = 0; h < nh; h++) tot.set(e, (tot.get(e) || 0) + hitEnemy(st, e, atkOf(st, u) * Math.max(0, p + pu + ssFieldOf(st, at) - domainSum(st, "ss", at)) / 100 / hits * ssMult(st, u) * R, at, "ss", { leaveOne, phase: f.atTurnEnd ? "turnEnd" : undefined, by: u, ...pOpts, mods: { 基礎攻擊: atkOf(st, u), 效果值: p + pu, 連擊: hits, SS倍率: ssMult(st, u) * R } }));
        });
      }
      if (f.chainPerHit) st.chain += hits * attrs.length; // 斬擊：每一擊加 1 連鎖
      if (f.chainPerKill) st.chain += f.chainPerKill * (st.enemies.filter((e) => e.dead).length - kills0);
      log(st, `　　${attrs.join("、")} ${fmt(pct)}%${hits > 1 ? `×${hits}連` : ""}：${[...tot].map(([e, d]) => e.pos + fmt(d)).join("、")}${leaveOne ? "（留 1 滴血）" : ""}`);
      break;
    }
    case "multiAttrDamage": {
      const k = u.k ?? meta.ss.cd;
      const pctK = f.pctPerK * k + extraSum(st, u, f.extra, "value");
      const tot = new Map();
      for (const at of f.attrs) for (const e of alive) tot.set(e, (tot.get(e) || 0) + hitEnemy(st, e, atkOf(st, u) * pctK / 100 * ssMult(st, u) * R, at, "ss", { by: u }));
      log(st, `　　k=${k}，每屬性 ${pctK}%：${[...tot].map(([e, d]) => e.pos + fmt(d)).join("、")}`);
      break;
    }
    case "ratioDamage": {
      const targets = f.target === "single" ? [first1(st, alive, u)].filter(Boolean) : alive;
      let rp = pick(f.pct, ctx);
      if (f.alt && condOK(st, u, f.alt.cond)) { rp = f.alt.pct; if (f.alt.cond.consumeChain) st.chain -= f.alt.cond.consumeChain; } // 「則減少」換成較大比例
      log(st, `　　比例削減 ${rp}%：${targets.map((e) => e.pos + fmt(hitEnemy(st, e, e.hp * rp / 100, "無", "fixed"))).join("、")}`);
      const more = extraSum(st, u, f.extra, "pct"); // 消耗連鎖才有的第二刀：砍剩下的目前血量
      if (more) log(st, `　　再削減 ${more}%：${targets.map((e) => e.pos + fmt(hitEnemy(st, e, e.hp * more / 100, "無", "fixed"))).join("、")}`);
      break;
    }
    case "enemyCurse": for (const e of alive) e.curse = { ...f }; log(st, `　　敵全體咒印：攻擊力 −${f.atkDown}%、回合結束 −${f.pct}%（下限 ${f.floor}%）× ${f.turns}`); break;
    case "enemyPoison": {
      const v = pick(f.value, ctx) + extraSum(st, u, f.extra, "value"), tn = f.turns + extraSum(st, u, f.extraTurns, "turns"); // 顏色累計達標時提升效果值、多撐回合
      for (const e of f.target === "single" ? [first1(st, alive, u)].filter(Boolean) : alive) { e.poison = v; e.poisonTurns = tn; }
      log(st, `　　敵人中毒 ${fmt(v)}／回合 × ${tn}`); break;
    }
    case "dot": (st.team.dots ||= []).push({ attr: f.attr, raw: atkOf(st, u) * (f.pct + 100) / 100 * ssMult(st, u), turns: f.turns }); log(st, `　　殘滅：之後 ${f.turns} 回合每回合 ${f.attr} ${f.pct + 100}%`); break;
    case "timedDamage": { // target all＝每隻敵人各掛一個；威力可依 SS 使用次數分段、連鎖加成（放技能當下決定）
      const pctT = pick(f.pct, ctx) + extraSum(st, u, f.extra, "value"), t1 = first1(st, alive, u);
      for (const e of f.target === "all" ? alive : [t1].filter(Boolean)) (st.team.timed ||= []).push({ e, attr: f.attr, raw: atkOf(st, u) * pctT / 100 * ssMult(st, u), after: f.after });
      log(st, `　　時限：${f.after} 回合後打 ${f.target === "all" ? "全體" : t1?.pos} ${pctT}%`); break;
    }
    case "selfDamagePct": u.hp = Math.max(0, u.hp - ownLoss(st, u, maxHp(st, u) * f.pct / 100, "ss")); if (u.hp <= 0) { u.dead = true; log(st, `　★ ${u.name} 犧牲倒下`); } break;
    case "selfSacrifice": u.hp = 0; u.dead = true; log(st, `　★ ${u.name} 犧牲倒下`); break;
    case "ssLimit": break; // 次數限制在 useSS 開頭檢查
    case "selfDamageFlat": u.hp = Math.max(0, u.hp - ownLoss(st, u, f.value, "ss")); if (u.hp <= 0) u.dead = true; break;
    case "teamDamagePct": if (!condOK(st, u, f.cond)) break; allyCost(st, f.pct, "ss", 0); break;
    case "cover": { const tg = f.who === "self" ? [u] : st.party.filter((x) => !x.dead && (!f.attr || pureOf(x, f.attr)) && condOK(st, x, f.cond)); tg.forEach((x) => (st.team.covers ||= []).push({ unit: x, value: f.value, turns: f.turns, mode: f.mode })); log(st, `　　${tg.map((x) => x.name).join("、") || "無人"} 賦予掩護（${f.value}，${f.turns} 回合）`); break; }
    case "hpDrain": st.team.drain = { pct: pick(f.pct, ctxOf(st, u)), flat: f.flat, ...(f.self ? { self: u } : {}), ...(f.who ? { units: drainUnits(st, u, f.who) } : {}), ...(f.filter ? { units: st.party.filter((x) => attrMatch(f.filter, x)) } : {}), turns: f.turns ?? Math.max(...(meta.ss.fx.filter((g) => g.turns).map((g) => g.turns)), 1) }; break;
    case "chargeUp": st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的 SS 要蓄力 ${f.turns} 回合（模擬器先當作立刻發動）`); break;
    case "chainAdd": addChain(st, f.value); break;
    case "chainCounter": st.team.chainCounterTurns = f.turns; st.team.chainCounterEff = f.eff; log(st, `　　連鎖數反擊 ${f.turns} 回合（敵方減少／封印連鎖無效並反擊 ${f.eff}）`); break;
    case "chainProtect":st.team.chainProtTurns = Math.max(st.team.chainProtTurns || 0, f.turns); if (f.bonus) st.team.chainGuard = { owner: u, bonus: f.bonus, colors: f.colors, hpFull: f.hpFull, up: f.up }; log(st, `　　保護連鎖數 ${f.turns} 回合`); break; // 打倒敵人潛能：答錯不歸零
    case "teamHpCost": st.party.filter((x) => !x.dead).forEach((x) => { x.hp = Math.max(1, x.hp - ownLoss(st, x, maxHp(st, x) * f.pct / 100, "ss")); }); log(st, `　　隊友 MAXHP 消耗 ${f.pct}%`); break; // shortcut: 扣現有 HP，最低留 1
    case "chainOnHit": { // 連鎖強擊／爆裂連鎖：答題攻擊打到敵人（或最後一擊、單次大傷害）時加連鎖（見 answer）
      const wm = (x) => whoMatch(x, f.who), pickIt = f.one || f.scope === "one", one = pickIt ? pickOne(st, u, wm) : null;
      if (pickIt && !one) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的連鎖強擊找不到符合條件的隊友`); break; }
      const units = f.scope === "self" ? [u] : f.scope === "left" ? [st.party[u.slot - 1]].filter((x) => x && !x.dead && wm(x)) : f.scope === "selfNeighbors" ? drainUnits(st, u, "selfNeighbors").filter(wm) : null;
      // 「本技能發動時…再提升增加連鎖數的數值（效果值：a、b）」：HP 夠高（施放者）加一次；依精靈數則每隻加（上限階段）。shortcut: a＝最後一擊、b＝單次大傷害的加成（推測）
      const rp = f.riderPer, rh = f.riderHp && u.hp >= maxHp(st, u) * f.riderHp.pct / 100 ? f.riderHp : null, nr = rp ? Math.min(rp.max, countWho(st, rp.who)) : rh ? 1 : 0, rv = rp || rh || { kill: 0, big: 0 };
      const rc = (f.riders || []).filter((r) => condOK(st, u, r.cond)); // 「20連鎖以上再提升…，40連鎖時又再提升…」：放 SS 當下判斷一次，兩段疊加；「若攻擊力能力數值在N以上」＝施放者放 SS 當下的最終攻擊力（atkOf，玩家確認）
      const rk = rc.reduce((a, r) => a + r.kill, 0), rb = rc.reduce((a, r) => a + r.big, 0);
      (st.team.chainHits ||= []).push({ one, units, who: f.who, value: f.value || 0, kill: f.kill && f.kill + nr * rv.kill + rk, big: f.big && { min: f.bigAbn && condOK(st, u, { abnormal: true }) ? f.bigAbn : f.big.min, v: f.big.v + nr * rv.big + rb }, turns: f.turns, extendAt: f.extendAt, extendBy: f.extendBy, gained: 0 }); break;
    }
    case "chainByTargets": { const k = alive.length; st.chain += f.list[Math.min(k, f.list.length) - 1] || 0; break; } // 一閃斬擊
    case "chainPerKill": break; // 由 damage 結算
    case "chargePerKill": break; // 由 useSS 結算
    case "cdReduce": break; // 由 ssCd 結算
    case "allyFixedDmg": { // 貫穿防禦固定傷害：無視減傷直接扣 HP（同 teamDamagePct；屬性不影響）
      const hit = st.party.filter((x) => !x.dead && !(f.exceptSelf && x === u) && (f.not ? !whoMatch(x, f.who) : whoMatch(x, f.who)));
      hit.forEach((x) => { x.hp = Math.max(0, x.hp - ownLoss(st, x, f.value, "ss")); if (x.hp <= 0) x.dead = true; });
      log(st, `　　隊友固定傷害 ${fmt(f.value)}：${hit.map((x) => x.name).join("、") || "無對象"}`);
      break;
    }
    case "attrSwap": { // EX-AS 模式在 L 時上不了；先反轉、後進 L 也會被消除（見 checkL）。強化反轉：主／複屬性對調 N 回合，基礎能力數值倍率依發動次數線性升到上限
      u.swapUses = (u.swapUses || 0) + 1;
      count(st, "swaps", 1); // 「反轉主・複屬性的次數」＝強化反轉的發動次數（shortcut: 全隊合計，不分人）
      const mult = f.capAt > 1 ? f.first + (f.cap - f.first) * (Math.min(u.swapUses, f.capAt) - 1) / (f.capAt - 1) : f.cap;
      const hit = st.party.filter((x) => !x.dead && !lLock(x) && (x.swap ? x.swap.who === f.who : x.attrs.length > 1 && whoMatch(x, f.who)));
      hit.forEach((x) => {
        const before = maxHp(st, x);
        x.swap = { who: f.who, turns: f.turns, mult, orig: x.swap?.orig || x.attrs };
        x.attrs = [x.swap.orig[1], x.swap.orig[0], ...x.swap.orig.slice(2)];
        x.hp = Math.max(1, x.hp + maxHp(st, x) - before);
      });
      log(st, `　　屬性反轉 ${f.turns} 回合，基礎能力 ×${mult.toFixed(2)}：${hit.map((x) => x.name).join("、") || "無對象"}`);
      break;
    }
    case "unswap": { // 解除全體隊友的反轉屬性；依解除的人數（0～5）取對應段的效果
      const hit = st.party.filter((x) => !x.dead && x.swap);
      hit.forEach((x) => { x.attrs = x.swap.orig; x.swap = null; x.hp = Math.min(x.hp, maxHp(st, x)); });
      const t = [...f.tiers].reverse().find((g) => hit.length >= g.min);
      log(st, `　　解除反轉 ${hit.length} 名`);
      for (const g of t?.fx || []) ssEffect(st, u, g, ctx, meta);
      break;
    }
    case "heal": {
      const pct = (f.pct + extraSum(st, u, f.extra, "value") + perCountSum(st, f.perCount, u)) * advFor(st, u).heal;
      let who = f.self ? [u] : st.party.filter((x) => !x.dead && attrMatch(f.filter, x));
      if (f.one) who = st.ssTo && who.includes(st.party[st.ssTo - 1]) ? [st.party[st.ssTo - 1]] : [who.includes(u) ? u : who[0]].filter(Boolean); // 一位隊友：手順指定（1PSS→3）優先，沒指定＝回復施放者自己（K14 玩家確認；施放者倒下不會發動，不會走到 fallback）
      who.forEach((x) => healUnit(st, x, f.flat != null ? f.flat * advFor(st, u).heal : maxHp(st, x) * (pct + (f.subBonus && subBonusOK(x, f.subBonus) ? f.subBonus.value * advFor(st, u).heal : 0)) / 100));
      log(st, f.flat != null ? `　　回復 ${fmt(f.flat)}` : `　　回復 ${pct.toFixed(0)}%`);
      break;
    }
    // --- 機制類 ---
    case "asMult": { // AS 倍率強化：上限 R 倍，依同屬性精靈數取 1+(R−1)×比例
      const alt = f.alt && condOK(st, u, f.alt.cond) ? f.alt : null, R = alt ? alt.max : f.max;
      const mult = f.fixed ? R : 1 + (R - 1) * tier(UNIFY_SCALE, countWho(st, f.who)); // fixed：固定倍率（不看精靈數）
      const tn = alt?.turns ?? f.turns; (st.team.asMults ||= []).push({ who: f.who, mult, turns: tn, ...(f.once ? { once: true } : {}) });
      log(st, `　　AS 倍率 ×${mult.toFixed(2)}（${tn} 回合）`);
      break;
    }
    case "asExtra": (st.team.asExtras ||= []).push({ who: f.self ? { unit: u } : f.who, times: f.times, eff: f.eff || 0, turns: f.turns }); log(st, `　　AS 多發動 ${f.times} 次（${f.turns} 回合）`); break;
    case "asBoostTeam": (st.team.asBoosts ||= []).push({ units: f.self ? [u] : null, attrs: f.attrs, turns: f.turns, boosts: f.boosts }); log(st, `　　提升${f.attrs ? f.attrs.join("") : "全"}屬性隊友的 AS「${f.boosts.map((b) => b.skill).join("」「")}」效果值（${f.turns} 回合）`); break;
    case "counter": u.counter = { turns: f.turns, eff: f.eff + extraSum(st, u, f.extra, "eff"), lowHp: f.lowHp, ...(f.charge ? { charge: f.charge, chargeCursed: f.chargeCursed || 0 } : {}) }; log(st, `　　${u.name} 反擊待機 ${f.turns} 回合`); break;
    case "timedKill": { for (const e of f.all ? alive : [first1(st, alive, u)].filter(Boolean)) (st.team.timed ||= []).push({ e, kill: true, after: f.after }); log(st, `　　虛無之瞳：${f.after} 回合後秒殺 ${f.all ? "全體" : (st.team.timed.at(-1)?.e.pos ?? "")}${st.team.timed.at(-1)?.e.boss ? "（Boss 無效）" : ""}`); break; }
    case "copySkill": {
      const lastSS = st.lastSS;
      if (!lastSS) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的技能複製沒有可複製的 SS`); break; }
      log(st, `　　複製 ${lastSS.u.name} 的 ${lastSS.ss.name}`);
      for (const g of lastSS.ss.fx) if (g.type !== "copySkill") ssEffect(st, u, g, ctx, { ...meta, ss: lastSS.ss });
      break;
    }
    case "regen": { // stack：「20連鎖時又逐漸回復…」另一層（條件不成立就沒有）
      if (!condOK(st, u, f.cond)) break;
      const r = { pct: f.pct + extraSum(st, u, f.extra, "value"), turns: f.turns };
      if (f.selfOnly) (st.team.regenPlus ||= []).push({ ...r, units: [u] });
      else if (f.stack) (st.team.regenPlus ||= []).push(r);
      else if (f.add && st.team.regen?.turns > 0) { st.team.regen.pct += r.pct; st.team.regen.turns = Math.max(st.team.regen.turns, r.turns); } // 結晶追加的持續回復：跟 SS 的合成一個（玩家截圖：15＋5＝20）。shortcut: 追加部分的回合數沒分開算
      else st.team.regen = r;
      break;
    }
    case "ssReuse": { // shortcut: 次數+1 近似成「下一次放 SS 不扣充能」且只算一次；真實是回合內可再放一次，要精確時改成記使用次數
      const to = f.to === "all" ? st.party.filter((x) => !x.dead) : f.to === "self" ? [u] : drainUnits(st, u, f.to);
      to.forEach((x) => { if (!(x.ssReuse?.turns > 0)) x.ssReuse = { uses: f.uses, turns: f.turns }; }); // 效果不重複
      log(st, `　　SS 使用次數 +${f.uses}（${f.turns} 回合）`); break;
    }
    case "chargeTeam": (f.one ? drainUnits(st, u, "one") : st.party).filter((x) => !x.dead && attrMatch(f.filter, x) && !inField(st, x)).forEach((x) => addCharge(st, x, f.value)); log(st, `　　充能 +${f.value}`); break;
    case "chargeSelf": addCharge(st, u, f.value); break;
    case "chargeLeft": { const x = st.party[u.slot - 1]; if (x) addCharge(st, x, f.value); break; }
    case "sealImmune": { const t = (st.team.sealImm ||= {}); for (const w of f.what) t[w] = Math.max(t[w] || 0, f.turns); log(st, `　　全體隊友${f.what.map((w) => ({ as: "答題技能", ss: "特殊技能" }[w])).join("、")}封印失效 ${f.turns} 回合`); break; } // 敵方封印（seal）打不上（見 seal 案例）
    case "abnImmune":st.team.abnImmune = Math.max(st.team.abnImmune || 0, f.turns); log(st, `　　全體隊友異常狀態失效 ${f.turns} 回合`); break; // shortcut: 只擋 ABN 那幾種敵方技能（詛咒／中毒／封印／恐怖／放電／死亡秒針），已經掛上的不解除
    case "swapImmune": st.team.swapImm = Math.max(st.team.swapImm || 0, f.turns); log(st, `　　全體隊友反轉屬性無效 ${f.turns} 回合`); break; // 敵方反轉屬性（swapAttr）整個擋下；已經反轉的不解除
    case "subConv": { // 複屬性轉換：自己＋符合 who 的左右鄰（沒人就不算）複屬性換成 to；單色卡視為新增該複屬性（shortcut: 維基沒寫單色卡的處理，要更準再問）
      const tg = [u, ...drainUnits(st, u, "neighbors").filter((x) => whoMatch(x, f.who))];
      for (const x of tg) { const prev = x.subConv ? x.subConv.prev : subOf(x); setSub(x, f.to); x.subConv = { to: f.to, prev, turns: f.turns }; }
      log(st, `　　複屬性轉換為${f.to}屬性 ${f.turns} 回合：${tg.map((x) => x.name).join("、")}`); break;
    }
    case "cleanseFear":st.party.forEach((x) => { x.fearSS = x.fearAS = null; }); st.team.healRev = null; log(st, `　　解除全體隊友的恐怖及回復反轉`); break;
    case "ssField": { // 領域效果（不是隊員身上的狀態）：施放當下定值；若處於 AS 倍率強化狀態，持續回合延長
      const left = f.turnsIfAsMult && (st.team.asMults || []).some((m) => m.turns > 0) ? f.turnsIfAsMult : f.turns;
      let v = f.value;
      for (const b of f.byCounter || []) v += b.max * Math.min(1, counterVal(st, b, ssBaseOf(u, meta)) / b.cap);
      fieldReplace(st);
      (st.team.ssField ||= []).push({ attrs: f.attrs, value: v, left });
      log(st, `　　SS 強化領域：${f.attrs.join("")} 攻擊 SS 效果值 +${fmt(v)}（${left} 回合）`);
      break;
    }
    case "chargeSide": for (let k = 1; k <= f.count; k++) { const x = st.party[u.slot + f.dir * k]; if (x && !x.dead) addCharge(st, x, f.value); } break; // 左／右方相鄰的 N 名隊友
    case "asAll": (lbUnits(st, u, f) || st.party.filter((x) => pureOf(x, f.attr))).filter((x) => !x.dead && condOK(st, x, f.cond)).forEach((x) => { x.asAll = f.turns; }); break; // AS 範圍轉為全體化 N 回合（純屬性隊友）
    case "chargeNeighbors": [st.party[u.slot - 1], st.party[u.slot + 1]].filter(Boolean).forEach((x) => addCharge(st, x, f.value)); break;
    case "atkBuff": {
      const v = (pick(f.value, ctxOf(st, u)) + extraSum(st, u, f.extra, "value") + (f.byNeighbor ? f.byNeighbor[sameNeighbors(st, u) - 1] ?? 0 : 0) + fewN(st, u, f)) * scaleOf(st, f);
      (st.team.buffs ||= []).push({ units: f.to === "one" && f.filter ? [pickOne(st, u, (x) => attrMatch(f.filter, x))].filter(Boolean) : f.to ? drainUnits(st, u, f.to) : null, value: v, turns: f.turns, filter: f.filter, who: f.who, owner: f.self ? u : null, subBonus: f.subBonus, crit: pick(f.crit, ctxOf(st, u)), critExtra: f.critExtra, critPerCount: f.critPerCount, perCount: f.perCount, drain: f.drain, perKill: f.perKill, perHit: f.perHit, raceBonus: f.raceBonus, byCounter: f.byCounter, base: ssBaseOf(u, meta) });
      if (f.field) { fieldReplace(st); st.team.buffs.at(-1).field = true; } // AS 強化領域：蓋掉其他領域（先放的 buff 本身要留下，所以先清再標記）
      log(st, `　　攻擊提升 +${fmt(v)}（${f.turns} 回合）`);
      break;
    }
    case "engrave": { // 刻印：金剛（傷害失效）／會心（答題必爆）／反擊。上在自己或「目標種族」的單一隊友身上；L 狀態也上得去（刻印例外）
      // shortcut: 目標種族的單一隊友實際由玩家指定，這裡取第一位符合的（沒有就不發動）；金剛的「部份技能效果除外」沒區分，傷害全擋
      const t = f.races ? st.party.find((x) => !x.dead && f.races.includes(x.card.race)) : u;
      if (!t) break;
      if (f.kind === "會心") (st.team.buffs ||= []).push({ value: 0, crit: 100, turns: f.turns, owner: t });
      else if (f.kind === "反擊") t.counter = { turns: f.turns, eff: f.eff };
      else t.invul = Math.max(t.invul || 0, f.turns);
      log(st, `　　${t.name} 刻印「${f.kind}」${f.turns} 回合`);
      break;
    }
    case "dodge": for (const x of f.self ? [u] : st.party.filter((y) => !y.dead)) x.invul = Math.max(x.invul || 0, f.turns); log(st, `　　${f.self ? u.name : "全隊"}迴避敵人攻擊 ${f.turns} 回合`); break; // shortcut: 機率（p）已由 procOK 決定算不算，算的話整段時間全部迴避
    case "duelLock": { const e = first1(st, alive, u); if (e) { u.duelE = e; log(st, `　　${u.name} 與 ${e.pos} 決鬥（敵人行動集中打自己、自己行動只打對方）`); } break; } // 鎖定對象＝單體 SS 預設目標
    case "duel": { const e = first1(st, alive, u); if (e) u.duelE = e; } (st.team.reduces ||= []).push({ value: f.reduce, turns: 99, owner: u, exas: true }); (st.team.regenPlus ||= []).push({ pct: f.regen, turns: 99, units: [u], exas: true }); log(st, `　　${u.name} 決鬥：減傷 ${f.reduce}%、回復 ${f.regen}%`); break; // 決鬥鎖定見 duelOf；減傷／回復以 99 回合代表到決鬥結束
    case "teamReduce": (st.team.reduces ||= []).push({ value: f.value, turns: f.turns, attrs: f.attrs, owner: f.selfOnly ? u : null, ...(f.filter ? { units: st.party.filter((x) => matches(st, f.filter, x)) } : {}) }); log(st, `　　減傷 ${f.value}%（${f.turns} 回合）`); break;
    case "allyBlock": st.team.allyBlock = pick(f.value, ctx) + perCountSum(st, f.perCount, u); st.team.allyBlockOnly = null; st.team.allyBlockTurns = f.turns; st.team.allyBlockMode = f.mode || "threshold"; st.team.allyBlockSS = true; st.team.allyBlockLow = null; break;
    case "guts": {
      if (f.one) { // 起死回生（單體）：手順 1PSS→3 指定，只有那位有；一定要選，沒寫就是施放者自己（警告）
        if (!st.ssTo) st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的起死回生（單體）沒指定對象（1PSS→N），預設施放者自己`);
        const t = pickOne(st, u); st.team.guts = { pct: f.pct, turns: f.turns, unit: t }; if (t) t.gutsUsed = false; log(st, `　　起死回生（單體）：${t?.name}`); break;
      }
      st.team.guts = { pct: f.pct, turns: f.turns }; st.party.forEach((x) => { x.gutsUsed = false; }); break;
    }
    case "revive": st.party.filter((x) => x.dead && attrMatch(f.filter, x)).forEach((x) => { x.dead = false; x.hp = maxHp(st, x) * pick(f.pct, ctx) / 100; log(st, `　　${x.name} 復活`); }); break;
    case "delay": { const tn = pick(f.turns, ctx); for (const e of f.one ? [first1(st, alive, u)].filter(Boolean) : alive) { e.delay = (e.delay || 0) + tn; if (e.reflect && e.reflectAct && !f.ignoreReflect) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的延遲會引發 ${e.pos} 的技能反彈`); log(st, `　　${e.pos} 反彈 ${u.name} 的 SS`); enemyAction(st, e, e.reflectAct, "enemy"); } } log(st, `　　敵人攻擊延遲 ${tn} 回合`); break; } // 技能反彈：延遲照樣生效，但會挨反擊（實測：後篇困難Smile）。shortcut: 毒、弱化等其他對敵輔助技沒量過，先不套
    case "selfSeal": (f.team ? st.party : [u]).forEach((x) => { x.sealed = f.turns; }); break;
    case "crystalNullify": { // 結晶解放強化：使全體隊友裝備中的潛在結晶在該場戰鬥中無效化（f.max＝每位精靈最多幾個），依無效化的數量給符合的隊友基礎能力數值提升（攻擊力＆HP 各 per×數量）。被無效的人有佩刀就弱化發動的我（隊友技能）
      let k = 0;
      for (const x of st.party) { const got = brokenCrystals(x, f.max); for (const c of got) { c.active = false; c.releasedThisBattle = true; } if (got.length) { k += got.length; x.hp = Math.min(x.hp, maxHp(st, x)); swordTrigger(st, x, got.flatMap((c) => c.fx), { ally: u }); } }
      log(st, `　　無效化隊友的潛在結晶 ${k} 個`);
      if (k) ssEffect(st, u, { type: "statUp", atk: f.per * k, hp: f.per * k, who: f.who }, ctx, meta);
      break;
    }
    case "crystalBomb": {
      let pct = f.base;
      if (meta.totalBefore >= f.teamThreshold) {
        let n = 0;
        for (const x of st.party) {
          if (x.dead) continue;
          const c = x.crystals.filter((c) => c.active && c.releasable).at(-1); // 後裝的先拆
          if (!c) continue;
          c.active = false; c.releasedThisBattle = true; n++; swordTrigger(st, x, c.fx, { ally: u });
          const hpBefore = maxHp(st, x);
          log(st, `　　解放 ${x.name} 的【${c.name}】`);
          for (const g of c.fx) if (g.type === "onRelease") for (const h of g.fx) if (h.type === "enemyPoison") { const t = alive[0]; if (t) t.poison = (t.poison || 0) + h.value; }
          x.hp = Math.min(x.hp, maxHp(st, x)); void hpBefore;
        }
        if (n > 0) pct = f.teamPct;
      }
      const parts = alive.map((e) => `${e.pos}${fmt(hitEnemy(st, e, atkOf(st, u) * pct / 100 * ssMult(st, u) * R, f.attr, "ss"))}`);
      log(st, `　　結晶彈 ${pct}%：${parts.join("、")}`);
      break;
    }
    case "attrWeaken": { const wv = pick(f.value, ctx) + extraSum(st, u, f.extra, "value"); for (const e of f.one ? [first1(st, alive, u)].filter(Boolean) : alive) for (const at of f.attr === "all" ? ["火", "水", "雷", "光", "闇", "無"] : [f.attr]) { e.weaken[at] = wv; e.weakenTurns[at] = f.turns; } log(st, `　　敵全體 ${f.attr === "all" ? "全屬性" : f.attr} 弱化 ×${1 + wv / 100}`); break; }
    case "dispel": { // what（＋extra 依屬性數追加的段）逐項解除敵方狀態；沒建模的（防護牆、多層防護、屬性吸收、屬性免疫）略過。shortcut: 舊行為（任何解除都清屬性結界與阻隔）改成只清有列出的
      const w = [f.what, ...(f.extra || []).filter((x) => condOK(st, u, x.cond)).map((x) => x.what)].join("、").split(/[、，]/).map((x) => x.trim());
      for (const e of alive) {
        if (w.includes("防禦")) e.defs = [];
        if (w.includes("阻隔傷害")) { e.block = 0; e.blockTurns = null; }
        if (w.includes("屬性吸收")) e.absorbs = [];
        if (w.includes("鐵壁防禦") || w.includes("鐵壁")) e.ironwall = false;
        if (w.includes("技能反彈")) { e.reflect = false; e.reflectAct = null; }
        if (w.includes("物理反擊")) e.asCounter = null; // shortcut: 「單體」也解除所有敵人的（玩家會對準有反擊的那隻），要精準再讓 SS 指定對象
        if (w.includes("SS抗性/AS弱化") || w.includes("AS抗性/SS弱化")) { e.ssTaken = e.asTaken = 1; e.resTurns = null; }
        for (const [k, b] of Object.entries(e.barrier || {})) if (w.includes(b.mode === "layers" ? "屬性多重結界" : "屬性結界")) delete e.barrier[k];
      }
      break;
    }
    case "curseGuard": st.party.filter((x) => !x.dead && whoMatch(x, f.who)).forEach((x) => { x.guard = { pct: f.alt && condOK(st, u, f.alt.cond) ? f.alt.pct : f.pct }; }); break; // 擋掉一次詛咒前，每回合結束消耗 MAXHP 的 N%
    case "fieldChain": fieldReplace(st); (st.team.fieldChains ||= []).push({ who: f.who, value: f.value, thr: f.thr, cap: f.cap, turns: f.turns, acc: {}, got: { as: 0, ss: 0 }, turn: -1 }); break;
    case "hitCharge": (st.team.hitCharges ||= []).push({ counter: f.counter, every: f.every, value: f.value, filter: f.filter, turns: f.turns, seen: st.counters?.[f.counter] || 0 }); log(st, `　　答題攻擊每累計 ${fmt(f.every)}${f.counter === "asHits" ? " 次" : " 傷害"} → 充能 +${f.value}（${f.turns} 回合）`); break; // 由 answer10 結算
    case "stealGuard": st.party.filter((x) => !x.dead && (f.self ? x === u : whoMatch(x, f.who))).forEach((x) => { x.stealGuard = f.pct; }); break; // shortcut: 原文只寫「特定主、複屬性」時全隊適用
    case "accumField": st.team.accum = { units: st.party.filter((x) => whoMatch(x, f.who)), turns: f.turns, right: f.right, wrong: Math.abs(f.wrong || 0), cats: f.cats, catRight: f.catRight }; log(st, `　　領域：答對累積 +${f.right}（${f.turns} 回合）`); break;
    default: unsupported(st, `SS 效果 ${f.type}`);
  }
}

// ---------- 盤面 ----------
// st.panel = { colors: [屬性...] | "ALL", turns: 保留（期間答題不消耗格子）, cells: 剩幾格轉換格, partial?: 只有部分格轉換, src }；後設定的蓋掉先設定的（我方或敵方）。
// 轉換格與盤面特殊效果（panelSpecial）一起留在盤上：保留結束後仍在，每次答轉換格消耗 1 格，用完為止。部分轉換時預設答自然單色題，手順寫 答SP／答轉換題／答ALL 才答轉換格。
// shortcut: 整盤轉換假設 4 格，玩家確認格數不同再改
function setPanel(st, colors, turns, src, partial) {
  st.panel = { colors, turns, src, cells: partial ?? 4, ...(partial ? { partial } : {}) };
  log(st, `　　盤面設定：${colors === "ALL" ? "全屬性" : colors.join("、")}${partial ? `（${partial} 格）` : "（整盤）"}，保留 ${turns} 回合（${src}）`);
}
const panelColorCount = (st) => (st.panel && !st.panel.partial ? (st.panel.colors === "ALL" ? 6 : st.panel.colors.length) : 1);
// 預設答題顏色：隊伍潛能「較容易出現」加總最高者；同分看隊伍主屬性數；再同分照隊伍順序
function defaultColor(st) {
  const ATT = ["火", "水", "雷", "光", "闇"];
  const bias = (a) => st.party.reduce((s, u) => s + openPots(u.card, u.spec).reduce((t, p) => t + p.fx.filter((f) => f.type === "panelBias" && f.attr === a).reduce((x, f) => x + f.value, 0), 0), 0);
  const main = (a) => st.party.filter((u) => u.attrs[0] === a).length;
  return ATT.sort((a, b) => bias(b) - bias(a) || main(b) - main(a))[0];
}

// ---------- 答題 ----------
// ans: { color: "雷"|"水"|...|"ALL", colors?: 幾色, sp?: 7|3, selfDmgPct?, target?: 位置, wrong? }
// EX-AS「類型為演藝、動漫和遊戲、生活常識時，提升全體隊友的能力數值（攻擊力：A、HP：H）（上限值：C）」：L 期間答到那類題就加一次基礎能力數值（上限 C）
function catStat(st, cat) {
  for (const o of st.party) {
    const c = !o.dead && o.inL && o.ex?.mods?.catStat; if (!c || !(c.cats.includes(cat) || (c.cats.includes("特") && st.team.panelSpecial))) continue;
    for (const x of st.party.filter((y) => !y.dead)) { const before = maxHp(st, x); x.statUp = { hp: Math.min(c.cap, x.statUp.hp + c.hp), atk: Math.min(c.cap, x.statUp.atk + c.atk) }; x.hp = Math.max(1, x.hp + maxHp(st, x) - before); }
    log(st, `　　${o.name} EX-AS：${cat} 類題 → 全體能力數值 +${c.atk}／+${c.hp}（上限 ${c.cap}）`);
  }
}
// 連結問題（panelLink）：連結期間答對一題（有連結類別的要標了符合的類別）＝連續答對 N 題，每題各自當一次答對結算（AS、連鎖 +1、每題加傷都算）；
// SS 充能依題數（runTurn 回合結束補 N−1）；盤面附加效果（充能／連鎖／回復…）只發動一次（st.linkRepeat 時略過）。答錯照一般答錯，連結不觸發。
function answer(st, ans) {
  const L = st.team.panelLink, n = !ans.wrong && L?.left > 0 && (!L.cats || L.cats.includes(ans.cat)) ? L.count : 1;
  st.linkExtra = 0;
  if (n > 1) log(st, `　連結問題：連續答對 ${n} 題`);
  for (let i = 0; i < n; i++) {
    st.linkRepeat = i > 0; answer1(st, ans); if (i > 0) st.linkExtra++;
    if (st.enemies.every((e) => e.dead)) break;
  }
  st.linkRepeat = false;
}
function answer1(st, ans) {
  const prev = st.cur;
  st.cur = ev(st, "cast", { src: { side: "field", pos: 0, name: "盤面" }, cause: ans.wrong ? "答錯" : "答題", causeType: "答題" });
  try { return answer10(st, ans); } finally { st.cur = prev; }
}
function answer10(st, ans) {
  checkL(st, "答題前"); // SS 把連鎖加到門檻的 EX-AS，這一題就用傳奇的 AS；SS 讓連鎖掉到門檻下的，這一題就不是
  const alive = () => st.party.filter((u) => !u.dead);
  // 答題顏色：手順指定 > 轉換格（整盤，或部分轉換且手順寫答轉換格） > 預設自然單色
  const pn = st.panel;
  const wantConv = !!(ans.converted || ans.sp || ans.color === "ALL");
  const onConv = !!pn && (!pn.partial || wantConv);
  st.answerNatural = !onConv; // 天然題才有複色爆擊
  let cols, why;
  if (ans.color) { cols = ans.color === "ALL" ? "ALL" : [ans.color]; why = "手順指定"; }
  else if (onConv) { cols = pn.colors; why = `轉換格，${pn.src}，保留剩${pn.turns}回合、轉換格剩${pn.cells}`; }
  else { cols = [defaultColor(st)]; why = pn ? `自然單色（預設）；另有 ${pn.cells} 格轉色未選` : "預設：潛能偏向／主屬性最多"; }
  const color = cols === "ALL" ? "ALL" : cols.join("、");
  log(st, `　盤面：${color === "ALL" ? "全屬性" : color}（${why}）`);
  const colors = ans.colors ?? (cols === "ALL" ? 6 : cols.length);
  st.maxColors = Math.max(st.maxColors || 0, colors);
  st.colorsNow = colors; // 這題的顏色數（防禦連鎖的 EX-AS 條件用）
  count(st, "colorsTotal", Math.min(colors, 5));
  if (st.big && !ans.wrong) for (let n = 2; n <= Math.min(colors, 5); n++) count(st, "ansColors" + n, 1); // 大結晶條件
  log(st, `　答題：${color}${colors > 1 ? `（${colors >= 6 ? "ALL" : colors + "色"}）` : ""}${ans.selfDmgPct ? `，自傷 ${ans.selfDmgPct}%` : ""}`);
  st.answerTime = ans.time ?? null; st.ansWrong = !!ans.wrong;
  if (ans.wrong && st.undoWrong > 0) { st.undoWrong--; ans = { ...ans, wrong: false }; log(st, "　答錯重選（潛能）：當作答對同一題"); } // shortcut: 玩家重選會答對，直接視為答對這一題
  const kd = ans.wrong && st.knowledgeDrive; // 知識驅動答錯：照答對流程（AS 發動），但連鎖不加不減、答題數不算、SS 不充能（回合結束的 +1 只給答對）
  if (ans.wrong && !kd) {
    const prot = st.team.chainProtTurns > 0 || st.chainProtectTimes > 0;
    if (prot) { if (!(st.team.chainProtTurns > 0)) st.chainProtectTimes--; log(st, "　答錯：保護連鎖數，連鎖保留"); } else { const c0 = st.chain; st.chain = Math.floor(st.chain / 2); log(st, `　答錯：連鎖減半 ${c0} → ${st.chain}、AS 不發動、不加充能`); }
    st.team.panelAtk = 0; st.team.panelAsMult = 0;
    if (pn && onConv && pn.turns <= 0 && --pn.cells <= 0) { st.panel = null; st.team.panelSpecial = null; } else if (pn && onConv && pn.turns <= 0) pn.partial = pn.cells; // 轉換格照常消耗；盤面特殊效果（答對才給）不發動
    return;
  }
  if (kd) log(st, "　答錯（知識驅動）：AS 照常發動、連鎖不變、SS 不充能");
  if (pn?.chargeAll && onConv) { st.panelCharge = pn.chargeAll; log(st, `　　轉換格 SP+${pn.chargeAll}：AS 後全員充能 +${pn.chargeAll}`); } // 知識驅動答錯也給（5-2 T2 實測：純粹夢魔／伊萊恩 1→4、拉吉特進 L）
  const selfDmg = () => { if (ans.selfDmgPct) alive().forEach((u) => { u.hp = Math.max(1, u.hp - ownLoss(st, u, maxHp(st, u) * ans.selfDmgPct / 100, "as")); }); };
  if (st.rules.selfDmgPanelBeforeAS) selfDmg();
  // 盤面特殊效果（特殊變換問題類型）：依題目顏色數取 c3／c2／c1，欄位 reduce／charge／chain／atk
  const sp0 = !kd && (!pn || onConv || pn.turns > 0) ? st.team.panelSpecial : null, sp = sp0 && (!sp0.cats || sp0.cats.includes(ans.cat)) ? sp0 : null; // 有盤面狀態時，特殊效果只在轉換格上，但保留期內（pn.turns>0）每題都吃：「將2格問題類型化為X，並賦予…效果N回合」（K10 玩家確認）；cats＝連結類別的加傷只給連到的題
  st.team.panelAtk = 0; st.team.panelAsMult = 0;
  if (sp) {
    // fast＝「依據回答時間」的效果：assumeFastAnswer 關掉時（答不快）只付 HP 代價（slowHpCost）
    // byTime：[[秒, 累計效果]…]，取回答秒數以內最好的一段；沒有一段達標＝只付代價
    const tier = sp.byTime && [...sp.byTime].reverse().find(([sec]) => fastOK(st, sec));
    let t = (sp.rand ? (st.linkRepeat ? {} : rollRand(st, sp)) : sp.fast && !(sp.byTime ? tier : fastOK(st)) ? { hpCost: sp.slowHpCost } : sp.byTime ? tier[1] : colors >= 3 ? sp.c3 : colors >= 2 ? sp.c2 : sp.c1 || sp.c2) || {};
    // shortcut: 低 HP 判斷取「任一存活隊友 HP 在門檻以下」，之後要更精確再改成隊伍總 HP
    if (sp.alt && alive().some((u) => condOK(st, u, sp.alt.cond))) t = { ...t, ...(sp.alt.reduce != null ? { reduce: sp.alt.reduce } : {}), ...(sp.alt.atk != null ? { atk: sp.alt.atk } : {}) };
    for (const x of sp.atkTiers || []) if (alive().some((u) => condOK(st, u, x.cond))) t = { ...t, atk: x.atk }; // 依累積數字（追加傷害量）分段：高一階換成更大的加傷
    if (st.linkRepeat) t = { atk: t.atk, reduce: t.reduce, asMult: t.asMult }; // 連結問題的第 2 題起：盤面附加效果（充能／連鎖／回復／代價）不再發動
    st.team.panelAsMult = t.asMult ? t.asMult - 1 : 0;
    st.team.panelReduce = t.reduce || 0;
    if (t.charge) alive().forEach((u) => addCharge(st, u, t.charge));
    if (t.chain) addChain(st, t.chain);
    if (t.heal) alive().forEach((u) => healUnit(st, u, maxHp(st, u) * t.heal / 100));
    if (t.hpCost) alive().forEach((u) => { u.hp = Math.max(1, u.hp - ownLoss(st, u, maxHp(st, u) * t.hpCost / 100, "as")); });
    st.team.panelAtk = t.atk || 0;
    log(st, `　　盤面效果：${[t.heal && `回復 ${t.heal}%`, t.hpCost && `消耗 HP ${t.hpCost}%`, t.reduce && `減傷 ${t.reduce}%`, t.charge && `全員充能 +${t.charge}`, t.chain && `連鎖 +${t.chain}`, t.atk && `攻擊 +${t.atk}`, t.asMult && `AS 倍率 ×${t.asMult}`].filter(Boolean).join("、")}`);
  } else if (ans.sp) st.warnings.push(`第${st.battle}戰 T${st.turn}：手順寫了 SP+${ans.sp}，但盤面沒有特殊效果`);
  if (pn && onConv && pn.turns <= 0 && --pn.cells <= 0) { st.panel = null; st.team.panelSpecial = null; } else if (pn && onConv && pn.turns <= 0) pn.partial = pn.cells;
  if (!kd) { st.answers++; addChain(st, 1); exCount(st, colors); }
  st.curCat = ans.cat || null;
  if (ans.cat && st.cats && !st.cats.includes(ans.cat)) st.warnings.push(`第${st.battle}戰 T${st.turn}：手順標了題目類別 (${ans.cat})，但關卡的題目類別選項是 ${st.cats.join("／")}`); // 進關卡前最多自選 6 種類別（stage.cats／run.cats）
  if (ans.cat && !ans.wrong) { count(st, "cat:" + ans.cat, 1); catStat(st, ans.cat); }
  st.team.asEffDown = 0; st.team.asSubSealNow = false;
  const sps = st.team.asSpecial; // AS 特殊變化：依回答秒數（答得比該秒數慢才中）
  if (sps && sps.turns <= sps.max) for (const t of sps.tiers) if (!fastOK(st, t.sec)) {
    if (t.effDown) st.team.asEffDown += t.effDown;
    if (t.chainDown) addChain(st, -t.chainDown); // 法則反轉時變成 +N（5-2 T2 實測 0→10，這題 AS 就吃到）
    if (t.subSeal) st.team.asSubSealNow = true; // 複屬性封印只限當題 AS 結算（K14），不是持續狀態
    if (t.hpPct) alive().forEach((u) => { u.hp = Math.max(1, u.hp - ownLoss(st, u, maxHp(st, u) * t.hpPct / 100, "as")); }); // shortcut: 損失 HP 不致死
    log(st, `　　AS 特殊變化（${t.sec} 秒以上）：${[t.effDown && `傷害效果 −${t.effDown}`, t.subSeal && "複屬性封印（本題）", t.chainDown && `連鎖 −${t.chainDown}`, t.hpPct && `HP −${t.hpPct}%`].filter(Boolean).join("、")}`);
  }
  checkL(st, "答題", st.rules.lAfterAS); // 進 L 在 AS 之前（用 AS2），神雷等 AS 結算完才打
  // AS：主或複屬性對得上題目顏色才出手，照隊伍順序
  const target = tauntOf(st) || (ans.target && st.enemies.find((e) => e.pos === ans.target && !e.dead)) || st.enemies.find((e) => !e.dead);
  st.asAutoTarget = !tauntOf(st) && (st.team.panic > 0 || !(ans.target && st.enemies.some((e) => e.pos === ans.target && !e.dead))); // 沒集火：單體 AS 自動打屬性有利的敵人（實測 5-2 T1：雷打水、火打雷）
  st.team.asReduce = 0;
  const hits0 = st.counters?.asHits || 0;

  const actors = st.party.filter((u) => !u.dead && !asSealed(u) && (cols === "ALL" || (u.subSeal || st.team.asSubSealNow ? [u.attrs[0]] : u.attrs).some((a) => cols.includes(a)))); // 複屬性封印：只認主屬性顏色
  for (const u of st.party) if (!u.dead && !actors.includes(u)) ev(st, "block", { src: uRef(st, u), cause: "AS", causeType: "AS", note: asSealed(u) ? "未發動：答題技能被封印" : `未發動：盤面顏色不符（本題 ${color}，${u.attrs.join("")}${u.subSeal || st.team.asSubSealNow ? "，複屬性封印只認主屬性" : ""}）` });
  const asOf = (u) => (st.rules.asSlots != null && st.party.indexOf(u) >= st.rules.asSlots ? null : u.inL && u.card.as2 ? u.card.as2 : u.card.as1); // asSlots：只有左邊 N 張發動 AS
  for (const u of actors) for (const f of asOf(u)?.fx || []) if (f.type === "asChain") st.team.chainTemp = (st.team.chainTemp || 0) + pick(f.value, ctxOf(st, u)); // 整題都吃到（5-2 T3：排在拉吉特前面的也算）
  const chasers = actors.filter((u) => u.exas && u.inL);
  // 強化攻擊（含隊友）的 AS 先算，這一題全員的 AS 都吃得到
  st.team.asTeamBuff = [];
  for (const u of actors) for (const f of asOf(u)?.fx || []) if (f.type === "asTeamBuff" && condOK(st, u, f.cond, colors)) {
    const km = asOf(u).fx.find((g) => g.type === "asTeamBuffMult"), k = km && condOK(st, u, km.cond, colors) ? km.k : 1; // 「提升自己的複屬性強化攻擊倍率（N倍）」：自己這個 AS 的強化攻擊（含複屬性加成）×N，當題
    st.team.asTeamBuff.push({ ...f, value: (f.value + extraSum(st, u, f.extra, "eff", colors)) * k, ...(f.subBonus && k !== 1 ? { subBonus: { ...f.subBonus, value: f.subBonus.value * k } } : {}) });
    if (k !== 1) ev(st, "buff", { src: uRef(st, u), note: "asTeamBuffMult", fx: { 倍數: k, 條件: "鄰近 2 名隊友主複屬性與自己相同" } });
  }
  // （掩護、）HP 代價和回復先結算，攻擊後結算（實測：回復反轉中答火題，全隊先被代價 10%＋「回復」25% 打倒，沒有人攻擊；5-1 第 1 戰幫手的回血也在別人攻擊之前）
  // shortcut: EX-AS 期間的精靈照舊在自己的順位一起結算，量到不同再改
  const EARLY = ["asCover", "asTeamCost", "asHeal"], early = new Set(actors.filter((u) => (!(u.exas && u.inL) || st.team.healRev) && asOf(u)?.fx.some((f) => EARLY.includes(f.type))));
  const timesOf = (u, ex) => { const extras = (st.team.asExtras || []).filter((x) => !lLock(u) || x.exas).filter((x) => whoMatch(u, x.who)), rep = asOf(u)?.fx.find((g) => g.type === "asRepeat" && condOK(st, u, g.cond, colors)); return { extras, times: (ex?.times || 1) + extras.reduce((a, x) => a + x.times, 0) + (rep ? rep.times - 1 : 0) }; }; // 賦予雙重 AS＋「鄰近的 2 名隊友的主複屬性與自己完全相同時發動 N 次 AS」；連續化：AS 一共發動 N 次
  if (st.team.healRev) { healRevOn(st, {attrs: []}); if (st.team.healRev) st.team.healRev.hold = true; }
  for (const type of EARLY) for (const u of early) {
    const as = asOf(u), fxs = as.fx.filter((f) => f.type === type);
    if (u.dead || !fxs.length) continue;
    const prev = st.cur; st.cur = ev(st, "cast", { src: uRef(st, u), cause: "AS", causeType: "AS", note: as.text, fx: fxs.map((g) => g.type), parent: prev?.id ?? null });
    for (let k = timesOf(u).times; k > 0; k--) for (const f of fxs) asEffect(st, u, f, { ...ctxOf(st, u), colors, cols, asType: as.type, ex: null }, target, 1);
    st.cur = prev;
  }
  if (st.team.healRev) st.team.healRev.hold = false;
  for (const u of actors) {
    if (u.dead) continue;
    const as = asOf(u) || (st.rules.asSlots != null && st.party.indexOf(u) >= st.rules.asSlots ? null : { fx: [] }); // 沒有 AS 的卡只有普通攻擊
    if (!as) continue;
    const hitsBefore = st.counters?.asHits || 0, cnt0 = { ...st.counters };
    let ex = u.exas && u.inL ? u.ex.mods : null; // EX-AS 模式 L 期間：全體化／連續化／貫穿／加重傷害（進 L 當題就生效）
    if (ex?.timesV) ex = { ...ex, times: pick(ex.timesV, ctxOf(st, u)) };
    if (ex?.when) { ex = { ...ex }; for (const w of ex.when) if (condOK(st, u, w.cond, colors)) { if (w.pierce) ex.pierce = Object.fromEntries(Object.keys({ ...ex.pierce, ...w.pierce }).map((k) => [k, !!(ex.pierce?.[k] || w.pierce[k])])); if (w.all) ex.all = true; if (w.times) ex.times = w.times; if (w.chain) ex.chainTemp = (ex.chainTemp || 0) + w.chain; if (w.eff) ex.eff = (ex.eff || 0) + w.eff; } } // EX-AS 條件式：達門檻才貫穿／全體化／加重
    const ctx = { ...ctxOf(st, u), colors, cols, asType: as.type, ex };
    if (ex) {
      ctx.exEff = (ex.eff || 0) + (ex.effV ? pick(ex.effV, ctx) : 0) + (ex.effCounter || []).reduce((a, b) => a + b.max * Math.min(1, counterVal(st, b) / b.cap), 0) + (ex.effChainAt && st.chain >= ex.effChainAt.n ? ex.effChainAt.eff : 0) + (ex.effHp && (u.hp / maxHp(st, u) >= ex.effHp.pct / 100) !== !!ex.effHp.below ? ex.effHp.eff : 0) + (ex.effAbn && condOK(st, u, { abnormal: true }) ? ex.effAbn : 0); // shortcut: 「剩餘HP」＝自己的 HP 比例
      if (ex.drain) { const nb = st.party[st.party.indexOf(u) + (ex.drain.side === "右" ? 1 : -1)]; if (nb && !nb.dead) { const c = Math.max(0, Math.min(nb.hp - 1, ownLoss(st, nb, maxHp(st, nb) * ex.drain.pct / 100, "as"))); nb.hp -= c; ctx.exEff += ex.drain.capEff * Math.min(1, c / ex.drain.capHp); healUnit(st, u, c * ex.drain.absorb / 100); log(st, `　　${u.name} EX-AS 消耗${ex.drain.side}方 ${nb.name} HP ${fmt(c)}，加重 +${Math.round(ex.drain.capEff * Math.min(1, c / ex.drain.capHp))}，吸收 ${ex.drain.absorb}%`); } } // 消耗左／右方精靈 HP（不致死）；吸收在回合結束後，這裡當下結算
      if (ex.effChain && st.chain >= ex.effChain.n) { st.chain -= ex.effChain.n; ctx.exEff += ex.effChain.eff; log(st, `　　${u.name} EX-AS 消耗 ${ex.effChain.n} 連鎖，加重 +${ex.effChain.eff}`); } // 每位精靈每題消耗一次
      if (ex.chainTemp || ex.chainV || ex.chainPerPure) addChain(st, (ex.chainTiers || []).reduce((v, [c, k]) => (st.chain >= c ? k : v), ex.chainV ? pick(ex.chainV, ctxOf(st, u)) : ex.chainTemp) + (ex.chainPerCount ? perCountSum(st, [ex.chainPerCount], u) : 0) + (ex.chainPerPure ? ex.chainPerPure * pureN(st) : 0)); // EX-AS「增加連鎖數 N 次」：L 期間每題每位 EX-AS 精靈觸發一次，直接加到連鎖（玩家確認；不是暫時連鎖）
    }
    count(st, "asCount", 1);
    let mult = 1;
    const left = st.party[st.party.indexOf(u) - 1]; // 左邊隊友 AS 裡的「降低右方相鄰隊友的答題攻擊倍率」
    const pen = left && !left.dead && asOf(left)?.fx.find((g) => g.type === "asRightNeighborMult" && (!g.cond || (actors.includes(left) && condOK(st, left, g.cond, colors)))); // 有條件的（鄰近同屬性）只在左邊隊友這題有發動 AS 時才算（當題）
    if (pen) mult *= pick(pen.value, ctxOf(st, left));
    if (ans.asMult) mult *= ans.asMult; // 手順「AS倍率N」：知識驅動段位效果（S／A／B ×1.25、D／E／F ×0.75，只對該段位指定的題目類型；C 無）。Pt 增減數值不明，段位沒建模，手動標
    // AS 倍率強化：多個來源「相加再減 1」（維基）
    const mults = (st.team.asMults || []).filter((m) => !lLock(u) || m.exas).filter((m) => whoMatch(u, m.who));
    const pm = st.team.panelAsMult || 0; // 盤面特殊效果的 AS 倍率強化，一樣「相加再減 1」
    if (mults.length || pm) mult *= 1 + mults.reduce((a, m) => a + (m.mult - 1), 0) + pm;
    if (mults.some((m) => m.once)) st.team.asMults = st.team.asMults.filter((m) => !(m.once && mults.includes(m))); // 「轉換出來的那一題」專用倍率：答一題就用掉
    const { extras, times } = timesOf(u, ex);
    ctx.extraEff = extras.reduce((a, x) => a + x.eff, 0);
    // 「發動左方相鄰精靈的答題技能」：把左邊隊友的 AS 效果當成自己的來算（shortcut: 以自己的攻擊力／條件結算；左邊的強化攻擊 asTeamBuff 不重複發動；左邊也是 copy 或已倒下則無效）
    const fxs = as.fx.flatMap((f) => (f.type === "asCopyLeft" ? (left && !left.dead ? (asOf(left)?.fx || []).filter((g) => g.type !== "asCopyLeft") : []) : [f]));
    mergeHits(st, u, fxs, st.asAutoTarget ? autoTargetFor(st, u.attrs[0]) : target, colors);
    if (st.rules.basicAttack && !fxs.some((f) => f.type === "asDamage" && condOK(st, u, f.cond, colors))) fxs.push({ type: "asDamage", target: "single", eff: 0 }); // 沒有攻擊類 AS（或條件沒成立）也會打一下：效果值 0，吃隊友強化（實測：塔 1～3、7，庫耶斯 2-1 賽羅）
    const asPrev = st.cur; st.cur = ev(st, "cast", { src: uRef(st, u), cause: u.exas ? "EX-AS" : "AS", causeType: u.exas ? "EX-AS" : "AS", note: as.text, fx: fxs.map((g) => g.type), parent: asPrev?.id ?? null, mods: { 倍率: mult, 連鎖: st.chain, 發動次數: times } }); // 事件：這位精靈的答題技能
    for (let k = 0; k < times; k++) for (const f of fxs) if (f.type !== "asTeamBuff" && !(early.has(u) && EARLY.includes(f.type) && as.fx.includes(f))) asEffect(st, u, f, ctx, duelOf(u) || target, mult);
    st.cur = asPrev;
    // 連鎖強擊：符合對象的隊友這次答題攻擊有打到傷害 → 連鎖 +N（shortcut: 每位隊友每題算一次，不論連擊數）；1 回合內累計達標則持續回合 +extendBy（每回合一次）
    for (const b of st.team.chainHits || []) if ((b.units ? b.units.includes(u) : b.one ? b.one === u : whoMatch(u, b.who)) && (!b.cats || b.cats === "any" || b.cats.includes(st.curCat))) {
      const cd = (k) => (st.counters?.[k] || 0) - (cnt0[k] || 0), g = ((st.counters?.asHits || 0) > hitsBefore ? b.value : 0) + (b.kill || 0) * cd("asKills") + (b.big ? b.big.v * cd("big" + b.big.min) : 0); // 爆裂連鎖：最後一擊次數＋單次大傷害次數
      if (!g) continue;
      st.chain += g; b.gained += g;
      if (b.extendAt && !b.extended && b.gained >= b.extendAt) { b.turns += b.extendBy; b.extended = true; }
    }
  }
  if (hits0 < (st.counters?.asHits || 0)) for (const b of st.team.buffs || []) if (b.perHit) b.value = Math.min(b.perHit.cap, b.value + b.perHit.value); // 解答給予傷害 → 強化再提升
  for (const b of st.team.hitCharges || []) { // 「答題攻擊每累計 N 次／N 傷害時技能充填」（可重複）
    const k = Math.floor(((st.counters?.[b.counter] || 0) - b.seen) / b.every);
    if (k > 0) { b.seen += k * b.every; st.party.filter((x) => attrMatch(b.filter, x)).forEach((x) => addCharge(st, x, b.value * k, true)); }
  }
  bigCheck(st);
  if (!st.rules.selfDmgPanelBeforeAS) selfDmg();
  if (pn?.selfDmg) { // 敵方盤面附加「自傷 MAXHP N%」（K14）：答完題後全員扣；掩護照上限擋、可致死（起死回生照 hurtAlly）、在回合結束的回復之前。shortcut: 只在答對時發動，答錯跳過
    const s = pn.selfDmg, pc = st.cur; st.cur = ev(st, "cast", { src: eRef(s.e), cause: `敵方盤面（${s.label}）`, causeType: "敵方盤面", note: `自傷 MAXHP ${s.pct}%`, parent: pc?.id ?? null });
    for (const u of alive()) hurtAlly(st, u, ownLoss(st, u, maxHp(st, u) * s.pct / 100, "as"), "panel", `敵方盤面自傷 ${s.pct}%`, undefined, true);
    st.cur = pc;
  }
  if (st.panelCharge) { st.party.filter((u) => !u.dead).forEach((u) => addCharge(st, u, st.panelCharge)); st.panelCharge = 0; } // 轉換格 SP+N：AS 之後、答題後的 L 判定之前（5-2 T2：美幌這題用 AS1，進 L 的煌眼回復在敵人攻擊前）
  if (st.rules.lAfterAS) { checkL(st, "答題後", true); flushL(st, "答題後"); }
  exChase(st, chasers);
  afterDamage(st, "answer");
  syncIcons(st);
}

// SS 給的攻擊提升（強化傷害）＋這一題的 AS 強化攻擊＋盤面攻擊提升 → 加到 AS 效果值上（維基：AS 倍率＝100%＋各種效果值）
// 同類狀態覆蓋取大（玩家確認）：隊員身上 SS 給的加攻（st.team.buffs）互相不疊加，取數值最大的；AS 當題加攻（asTeamBuff）與盤面加攻（panelAtk）另外相加
function asBuffFor(st, u) {
  const one = (b) => {
    if (b.owner && b.owner !== u) return null;
    if (b.units && !b.units.includes(u)) return null;
    if (!attrMatch(b.filter, u) || (b.filter?.attr && !u.attrs.includes(b.filter.attr)) || (b.filter?.race && u.card.race !== b.filter.race) || (b.filter?.races && !b.filter.races.includes(u.card.race)) || !whoMatch(u, b.who)) return null;
    let v = b.value + perCountSum(st, b.perCount, u);
    for (const bc of b.byCounter || []) v += bc.max * Math.min(1, counterVal(st, bc, b.base) / bc.cap); // 累計（回復量）：SS 給的從上次放這個 SS 後算（b.base），AS 的任務累計
    if (b.subBonus && subBonusOK(u, b.subBonus)) v += b.subBonus.value;
    if (b.raceBonus && b.raceBonus.races.includes(u.card.race)) v += b.raceBonus.eff;
    return v;
  };
  let best = 0;
  for (const b of (st.team.buffs || []).filter((x) => !lLock(u) || x.exas)) best = Math.max(best, one(b) ?? 0); // L 狀態的 EX-AS 精靈上不了 SS 給的狀態（EX-AS 自己給的 exas 吃得到）
  return (st.team.panelAtk || 0) + best + sum((st.team.asTeamBuff || []).map((b) => one(b) ?? 0));
}
// 精靈大結晶：條件的計數達標就在這一題 AS 之後發動，計數重算（使用者確認可重複使用）
// shortcut: 效果值當成傷害量（沒有實測）；「發動指定 SS」的條件用「任何 SS」計數；多屬性時每個屬性各打一次全額
function bigCheck(st) {
  const b = st.big;
  if (!b?.cond) return;
  const cur = { answers: st.answers, hitsTaken: st.hitsTaken || 0, ssUsed: st.ssUsedTotal || 0 }[b.cond.counter] ?? st.counters?.[b.cond.counter] ?? 0;
  if (cur - b.since < b.cond.n) return;
  b.since = cur;
  log(st, `　大結晶「${b.name}」發動`);
  const owner = st.party.find((u) => !u.dead), prev = st.cur;
  st.cur = ev(st, "cast", { src: { side: "field", pos: 0, name: "大結晶" }, cause: b.name, causeType: "大結晶" });
  for (const f of b.fx) {
    if (f.type !== "bigDamage") { if (owner) ssEffect(st, owner, f, ctxOf(st, owner), { ss: { name: b.name, fx: b.fx } }); continue; }
    const val = f.value * (f.staged ? f.staged.mult ** Math.min(b.fired || 0, f.staged.stages - 1) : 1) + (f.byHealed ? f.byHealed.max * Math.min(1, ((st.counters?.healed || 0) - (b.healed || 0)) / f.byHealed.cap) : 0);
    const alive = targetsOf(st), es = f.target === "single" ? alive.slice(0, 1) : f.target === "ironwall" ? alive.filter((e) => e.ironwall && f.attrs.includes(e.attr)) : alive;
    const opts = { phase: "answer", ...(f.pierce ? { pierceIronwall: true, pierceBarrier: true, pierce: { def: true, absorb: true, block: true } } : {}) };
    for (const e of es) for (const a of f.attrs) for (let i = 0; i < (f.hits || 1); i++) hitEnemy(st, e, val / (f.hits || 1), a, "fixed", opts);
    if (f.target === "both") st.party.filter((u) => !u.dead).forEach((u) => hurtAlly(st, u, val, "big", "大結晶"));
    log(st, `　　大結晶傷害 ${fmt(val)}（${f.attrs.join("、")}）`);
  }
  b.fired = (b.fired || 0) + 1; b.healed = st.counters?.healed || 0;
  st.cur = prev;
}
// 爆擊機率（%）：盤面（複色／全色）＋強化附帶的爆擊率，相加、上限 100；答題攻擊用期望值 ×(1＋p×(倍率−1))
function critOf(st, u, colors) {
  let p = st.answerNatural === false ? 0 : colors >= 3 ? st.rules.critPanel3 : colors >= 2 ? st.rules.critPanel2 : 0; // 轉換格沒有天然爆擊
  const one = (b, inLok) => { // 單一強化的爆擊率：附帶爆擊率＋條件加成（連鎖、HP、詛咒、隊伍精靈數）
    if ((b.owner && b.owner !== u) || (b.units && !b.units.includes(u)) || !attrMatch(b.filter, u) || !whoMatch(u, b.who)) return 0;
    let v = b.crit && inLok ? b.crit : 0;
    for (const x of b.critExtra || []) if (condOK(st, u, x.cond, colors)) v += x.value;
    return v + perCountSum(st, b.critPerCount, u);
  };
  let top = 0; // 同類強化取大（玩家確認）：SS 給的強化爆擊率不疊加；AS 當題的（asTeamBuff）另外相加
  for (const b of st.team.buffs || []) top = Math.max(top, one(b, !lLock(u) || b.exas));
  p += top + sum((st.team.asTeamBuff || []).map((b) => one(b, true)));
  for (const x of [...openPots(u.card, u.spec), ...u.crystals.filter((c) => c.active)]) for (const f of x.fx) if (f.type === "selfCrit") p += f.value;
  return Math.min(100, p);
}
// 「擁有複屬性的精靈又再提升」／「複屬性為 X 屬性（以外）時」
function subBonusOK(u, sb) {
  const sub = u.attrs[1];
  if (sb.pure) return u.attrs.length === 1 && u.attrs[0] === sb.pure;
  if (sb.any) return !!sub;
  if (sb.noSub) return !sub; // 「純屬性的精靈又再提升」
  const list = sb.attrs || [sb.attr];
  return sb.except ? !!sub && !list.includes(sub) : list.includes(sub);
}
// 「隊伍中單屬性／純屬性／某組合的精靈越多」「持有的屬性越多」：每多一隻（種）加一次，上限 5 階段
function perCountSum(st, list, u) {
  let v = 0;
  for (const p of list || []) {
    if (p.forSub && u && u.attrs.length < 2) continue; // 「擁有複屬性的精靈」才吃
    v += (p.eff || 0) * Math.min(p.max ?? 5, perK(st, p));
  }
  return v;
}
// perCount 一項的「符合數」：races＝指定種族的精靈數、raceKinds＝種族種類數、mainKinds＝主屬性種類數、attrs＝屬性數、其餘看 who
const perK = (st, p) => p.races ? st.party.filter((x) => !x.dead && p.races.includes(x.card.race)).length : p.raceKinds ? new Set(st.party.filter((x) => !x.dead).map((x) => x.card.race)).size : p.mainKinds ? new Set(st.party.filter((x) => !x.dead).map((x) => x.attrs[0])).size : p.attrs ? attrCount(st) : st.party.filter((x) => !x.dead && (p.who?.anyPure ? x.attrs.length === 1 : whoMatch(x, p.who))).length;
// 同一批 perCount 裡的「再增加連擊數」（hits）
function perCountHits(st, list, u) {
  let v = 0;
  for (const p of list || []) if (p.hits) v += p.hits * Math.min(p.max ?? 5, perK(st, p));
  return v;
}

// 結晶／潛能的「答題技能「X」效果值上升」：AS 類型（例：回復・強化攻擊）有包含那個名稱才算；回復加在回復量，其餘加在傷害效果值。shortcut: 不分 AS 內哪一段，複合類型時整個傷害 fx 都加，要精準再把 fx 對到類型段落
function asBoostOf(u, ctx, st) {
  const parts = (ctx.asType || "").split("・").map((t) => t.replace(/[（(].*$/, ""));
  const r = { eff: 0, heal: 0, hits: 0, reduce: 0 };
  for (const g of [...openPots(u.card, u.spec), ...u.crystals.filter((c) => c.active)].flatMap((x) => x.fx)) if (g.type === "asBoost" && (!g.mainAttr || g.mainAttr.includes(u.attrs[0])) && (!g.leader || u.slot <= 0)) for (const k of g.skills) if (parts.includes(k)) { if (k === "回復") r.heal += g.value; else if (k === "防禦") r.reduce += g.value; else { r.eff += g.value; r.hits += g.hits || 0; } }
  // SS「提升X屬性全體隊友的AS「Y」效果值」：限期（st.team.asBoosts），同樣依 AS 類型名稱比對
  for (const b of st?.team.asBoosts || []) if ((!b.units || b.units.includes(u)) && (!b.attrs || b.attrs.includes(u.attrs[0]))) for (const g of b.boosts) if (parts.includes(g.skill)) { if (g.skill === "回復") r.heal += g.value; else if (g.skill === "防禦") r.reduce += g.value; else { r.eff += g.value; r.hits += g.hits || 0; } }
  return r;
}
// 沒指定目標時：先打自己屬性剋制的敵人；沒有剋制的就照順序打第一隻活著的，不管會不會被剋（實測：庫耶斯 2-1 王戰，水打第一隻雷、不打闇，3 次都是）
function autoTargetFor(st, attr) {
  const es = st.enemies.filter((e) => !e.dead);
  // 恐慌吶喊：每位、每一下都隨機挑活著的，不看集火和相剋（實測：偶像ω喵 困難絕級 3 回合）。shortcut: 用輪流代替亂數
  if (st.team.panic > 0 && es.length) return es[(st.panicPick = (st.panicPick ?? -1) + 1) % es.length];
  return es.find((e) => aff(attr, e.attr) > 1) || es[0] || null;
}
// 多段的單體 AS 每一下各自挑目標：有利屬性的優先，同樣有利的有好幾隻就隨機分；目標倒了剩下的打別隻，不會浪費
//（實測：偶像ω喵 絕級 埃利安娜 6 下分在兩隻火屬；5-2 純粹夢魔 5 下全打唯一有利的那隻；集火時打到倒才換）
// shortcut: 用輪流代替亂數
function* hopTargets(st, first, attr, n) {
  for (let i = 0; i < n; i++) {
    const es = st.enemies.filter((e) => !e.dead), good = es.filter((e) => aff(attr, e.attr) > 1), pool = good.length && !(st.team.panic > 0) ? good : es;
    if (!es.length) return;
    yield !st.asAutoTarget && !first.dead ? first : pool[(Math.max(0, pool.indexOf(first)) + i) % pool.length];
  }
}
// 同一次 AS 的多段單體傷害（「提升傷害 A」＋「特效 N 連擊 B」）合成一擊：效果值相加、下數取連擊那段（實測：ARES 4-2 履歷，孔秋每次 AS 3 下、青龍 1 下）
// shortcut: 只合併單純的單體段；帶吸收、低血加成、種族特效等的照舊分開打，有實測再放寬。沒集火時「只打某屬性」用主屬性的自動目標判斷
const MERGE_KEYS = new Set(["type", "target", "eff", "cond", "extra", "hits", "onlyAttr", "byCounter", "perCount"]);
function mergeHits(st, u, fxs, e, colors) {
  const all = fxs.filter((f) => f.type === "asDamage");
  if (all.length < 2 || !e || all.some((f) => (f.target && f.target !== "single") || Object.keys(f).some((k) => !MERGE_KEYS.has(k)) || f.onlyAttr?.party)) return;
  const on = all.filter((f) => condOK(st, u, f.cond, colors) && (!f.onlyAttr || !!f.onlyAttr.except !== f.onlyAttr.attrs.includes(e.attr)));
  if (on.length < 2) return;
  const main = on.find((f) => f.hits) || on[0], at = fxs.indexOf(all[0]), rest = fxs.filter((f) => f.type !== "asDamage");
  rest.splice(fxs.slice(0, at).filter((f) => f.type !== "asDamage").length, 0, { ...main, onlyAttr: undefined, cond: undefined, plus: on.filter((f) => f !== main) });
  fxs.splice(0, fxs.length, ...rest);
}
function asEffect(st, u, f, ctx, target, mult) {
  const n0 = st.events.length;
  asEffect0(st, u, f, ctx, target, mult);
  if (st.events.length === n0 || !["asDamage", "asHeal"].includes(f.type)) evEffect(st, f, n0, { u, ctx });
}
function asEffect0(st, u, f, ctx, target, mult) {
  if (!condOK(st, u, f.cond, ctx.colors)) { ev(st, "block", { note: `未發動：條件不符（${f.type}）`, fx: fxSum(f.cond || {}) }); return; }
  switch (f.type) {
    case "asHeal": {
      if (f.flat != null) { healUnit(st, u, f.flat); log(st, `　　${u.name} 回復 ${f.flat}`); break; } // 「回復自己N點HP」固定值
      const pct = Math.floor((pick(f.pct, ctx) + asBoostOf(u, ctx, st).heal + extraSum(st, u, f.extra, "eff", ctx.colors) + perCountSum(st, f.perCount, u)) * advFor(st, u).heal + 1e-9); // 乘完回復倍率取整數 %（實測 21×1.6→33%）
      st.party.filter((x) => !x.dead && matches(st, f.filter, x) && attrMatch(f.filter, x)).forEach((x) => healUnit(st, x, Math.floor(maxHp(st, x) * (pct + (f.subBonus && subBonusOK(x, f.subBonus) ? f.subBonus.value * advFor(st, u).heal : 0) + (f.raceBonus?.races.includes(x.card.race) ? f.raceBonus.eff * advFor(st, u).heal : 0)) / 100)));
      log(st, `　　${u.name} 回復 ${pct}%`);
      break;
    }
    case "asDamage": {
      let eff = pick(f.eff, ctx) + (f.lowHpBonus && u.hp / maxHp(st, u) <= (f.lowHpAt ?? 50) / 100 ? f.lowHpBonus : 0) + extraSum(st, u, f.extra, "eff", ctx.colors) + asBuffFor(st, u) + (ctx.extraEff || 0) + asBoostOf(u, ctx, st).eff - (st.team.asEffDown || 0) + (ctx.exEff || 0);
      eff += perCountSum(st, f.perCount, u) - domainSum(st, "as", u.attrs[0]);
      for (const b of f.byCounter || []) eff += b.max * Math.min(1, counterVal(st, b) / b.cap); // 依任務累計數字（線性；推測）
      if (f.raceBonus && f.raceBonus.races.includes(u.card.race)) eff += f.raceBonus.eff;
      if (f.perDead) eff += f.perDead * st.party.filter((x) => x.dead).length;            // 悲嘆的憤怒
      if (f.perRace) eff += (f.perRace.leaderEff && u.slot === 0 ? f.perRace.leaderEff : f.perRace.eff) * st.party.filter((x) => !x.dead && f.perRace.races.includes(x.card.race)).length; // 種族數攻擊
      const alt = f.hitsIf && condOK(st, u, f.hitsIf.cond), combo = ctx.ex?.combo && pick(ctx.ex.combo, ctx), hits0 = alt ? f.hitsIf.hits : pick(f.hits ?? 1, ctx) * (combo ? combo.hits : 1), hits = alt ? hits0 : hits0 + perCountHits(st, f.perCount, u) + asBoostOf(u, ctx, st).hits; // hitsIf：條件成立時連擊數改成 N
      if (combo) eff += combo.eff;
      for (const g of f.plus || []) eff += pick(g.eff, ctx) + extraSum(st, u, g.extra, "eff", ctx.colors) + perCountSum(st, g.perCount, u) + (g.byCounter || []).reduce((a, b) => a + b.max * Math.min(1, counterVal(st, b) / b.cap), 0); // mergeHits 併進來的段
      const selfMult = f.selfMult ? pick(f.selfMult, ctx) : 1;
      let tot = 0, targets;
      const nd = noDefOf(st, u, true); // 無防禦（含只管答題攻擊的貫穿）
      // 複屬性：主屬性打完再用副屬性打一輪，傷害 ×subAttrMult（5-2 T3 實測約一半），目標照副屬性重新挑；複屬性封印時沒有
      // 全額的是對上題目顏色的屬性，另一個打一半（實測：塔 8 三十組、塔 7 希瑞爾 火／水 答水題）；兩個都對上時主屬性全額（5-2）
      const two = u.attrs[1] && !(u.subSeal || st.team.asSubSealNow), flip = two && Array.isArray(ctx.cols) && !ctx.cols.includes(u.attrs[0]);
      for (const [atA, pass] of !two ? [[u.attrs[0], 1]] : flip ? [[u.attrs[1], 1], [u.attrs[0], st.rules.subAttrMult]] : [[u.attrs[0], 1], [u.attrs[1], st.rules.subAttrMult]]) {
      targets = f.target === "all" || f.target === "spread" || ctx.ex?.all || (f.allAt && condOK(st, u, f.allAt)) || u.asAll > 0 ? targetsOf(st) : [st.asAutoTarget ? autoTargetFor(st, atA) : target].filter((e) => e && !e.dead);
      const t0 = targets.length;
      if (duelOf(u)) targets = [duelOf(u)]; // 決鬥中：全體化的 AS 也只打決鬥對象
      // 屬性特效 AS 只打符合屬性的敵人
      if (f.onlyAttr) { const oa = f.onlyAttr.party ? st.party.flatMap((x) => x.attrs) : f.onlyAttr.attrs; targets = targets.filter((e) => (f.onlyAttr.except ? !oa.includes(e.attr) : oa.includes(e.attr))); } // party：X＝隊伍擁有的屬性
      if (f.onlyRace) targets = targets.filter((e) => f.onlyRace.includes(e.race)); // 種族特效 AS 只打符合種族的敵人
      const split = f.target === "spread" ? Math.max(1, targets.length) : 1;
      if (!targets.length && pass === 1) ev(st, "block", { note: t0 ? "沒有目標：屬性／種族特效篩掉所有敵人" : "沒有目標：敵人已全滅", fx: fxSum({ onlyAttr: f.onlyAttr, onlyRace: f.onlyRace }) });
      const hop = hits > 1 && targets.length === 1 && f.target !== "all" && f.target !== "spread" && !duelOf(u) && !f.onlyAttr && !f.onlyRace, met = new Set();
      for (const e of hop ? hopTargets(st, targets[0], atA, hits) : targets) {
        const sp = (f.perPartyAttr ? f.perPartyAttr * Math.min(5, st.party.filter((x) => !x.dead && x.attrs.includes(e.attr)).length) : 0) + (f.special && f.special.attrs.includes(e.attr) && condOK(st, u, f.special.cond, ctx.colors) ? f.special.eff : 0) + [...(ctx.ex?.specials || []), ...(f.stateSpecial || []), ...(st.team.asStateSp || []).filter((b) => b.units.includes(u)).map((b) => ({ states: b.states, eff: b.eff }))].reduce((a, s) => a + (s.party ? (st.party.some((x) => !x.dead && x.attrs.includes(e.attr)) ? s.eff + s.per * Math.min(5, st.party.filter((x) => !x.dead && x.attrs.includes(e.attr)).length - 1) : 0) : (s.attrs ? s.attrs.includes(e.attr) : enemyHas(e, s.states)) ? s.eff : 0), 0) + [].concat(f.raceSpecial || []).reduce((a, r) => a + (r.races.includes(e.race) !== !!r.except ? r.eff : 0), 0); // raceSpecial 可以是陣列；except＝「X 以外」
        const cp = critOf(st, u, ctx.colors);
        const raw = Math.max(1, (1 + cp / 100 * (st.rules.critMult - 1)) * atkOf(st, u) / 2 * Math.max(0, 100 + eff + sp + (nd?.plus && pierceable(e, u.attrs[0], nd.pierce) ? nd.plus : 0)) / 100 * (1 + (st.chain + (st.team.chainTemp || 0)) / 100) * advFor(st, u).dealt * u.dmgMult * (u.colorMult && ctx.colors >= u.colorMult.n ? u.colorMult.value : 1) * selfMult) * mult / split; // AS：攻擊力÷2 ×（100＋效果值）% × 連鎖 (1+N/100) × 逆境等給予傷害 × 潛能／結晶倍率（GameWith 與傷害計算；5-2 第 1 戰 T2～T4 實測 ±10%）；SS 沒有 ÷2；傷害最低 1（效果值被扣到負也打 1）；colorMult：shortcut 「答對 N 色」當成 N 色以上，要精準再改成剛好 N 色
        // AS 連擊：(100＋效果值) 平分到每一下（實測：5-2 T3 純粹夢魔、塔 7／10 賽羅浦斯特、庫耶斯 2-1 埃利安娜）；「再增加連擊數」多出來的下數每下一樣大（推測，沒有實測）
        // 鐵壁：只有爆擊打得進去（期望值＝爆擊率×爆擊傷害）；黃金鐵壁連爆擊也擋
        const pierce = nd ? { ...ctx.ex?.pierce, ...Object.fromEntries(Object.keys(nd.pierce).map((k) => [k, true])) } : ctx.ex?.pierce; // 無防禦＋EX-AS 貫穿：只無視寫到的那一類（防禦／阻隔傷害；屬性吸收沒模擬），鐵壁、結界照擋
        const wall = e.ironwall && e.ironwall !== "gold" && cp > 0 && !pierce?.iron, hraw = wall ? raw / (1 + cp / 100 * (st.rules.critMult - 1)) * st.rules.critMult * cp / 100 : raw;
        for (let i = 0; i < (hop ? 1 : hits); i++) { const d = hitEnemy(st, e, hraw * pass / hits0, atA, "as", { pierceBarrier: f.pierceBarrier || pierce?.barrier, pierceWall: !!(f.pierceBarrier || pierce?.wall), pierceIronwall: wall || pierce?.iron, pierce, phase: "answer", by: u, mods: { 基礎攻擊: atkOf(st, u), 效果值: eff + sp, 連鎖: st.chain + (st.team.chainTemp || 0), 爆擊率: cp, 爆擊期望: 1 + cp / 100 * (st.rules.critMult - 1), 連擊: hits, ...(pass !== 1 ? { 副屬性: pass } : {}), ...(mult !== 1 ? { AS倍率: mult } : {}), ...(split > 1 ? { 平分: split } : {}), ...(wall ? { 鐵壁爆擊: true } : {}) } }); tot += d; if (d > 0) { count(st, "asHits", 1); count(st, "extraDmg", d * (eff + sp) / (100 + eff + sp)); } /* 追加傷害＝效果值（加重）那段：shortcut: 以效果值占 (100+效果值) 的比例拆，連鎖／爆擊倍率照比例分；要精準再拆基礎段 */ for (const t of [1e5, 1.3e5, 1.5e5, 2e5, 2.5e5]) if (d >= t) count(st, "big" + t, 1); }
        if (hop) met.add(e); else counterBack(st, e, u);
      }
      for (const e of met) counterBack(st, e, u);
      }
      count(st, "asDmg", tot);
      const cpl = critOf(st, u, ctx.colors);
      if (targets.length && cpl) log(st, `　　${u.name} 爆擊率 ${cpl}%（期望值 ×${(1 + cpl / 100 * (st.rules.critMult - 1)).toFixed(3)}）`);
      if (f.lifesteal && tot > 0) { if (healRevOn(st, u)) hurtHeal(st, u, tot * f.lifesteal / 100); else u.hp = Math.min(maxHp(st, u), u.hp + tot * f.lifesteal / 100); } // 吸收（假設依造成的傷害回復）
      log(st, `　　${u.name} AS ${fmt(tot)}（未校驗）${f.lifesteal ? `，吸收 ${f.lifesteal}%` : ""}`);
      break;
    }
    case "asTeamCost": { // AS 的代價：消耗全體隊友 MAXHP 的 N%（累計承受傷害次數夠多時降低）
      const pct = f.reduced && condOK(st, u, f.reduced.chainAtLeast != null ? { chainAtLeast: f.reduced.chainAtLeast } : { hitsTakenAtLeast: f.reduced.hitsTakenAtLeast }) ? f.reduced.pct : f.pct;
      allyCost(st, pct, "as", 1);
      break;
    }
    case "asSelfCost": u.hp = Math.max(1, u.hp - ownLoss(st, u, maxHp(st, u) * f.pct / 100, "as")); break; // shortcut: 至少剩 1 HP（同 asTeamCost），要算 AS 自殺時再改
    case "asSelfCharge": addCharge(st, u, pick(f.value, ctx), true); break; // 每題都加（實測：5-2 拉吉特），不受 chargeOnce 限制
    case "asGuts": st.party.forEach((x) => { x.asGuts = 0; }); u.asGuts = f.pct; // 隊伍只留最後施放的一個（玩家確認）
 log(st, `　　${u.name} 賦予自己起死回生 ${f.pct}%`); break;
    case "asPartyReduce": st.team.asReduce = asBoostOf(u, ctx, st).reduce + Math.min(f.cap, pick(f.value, ctx) * Math.min(ctx.attrCount, f.stages)) + extraSum(st, u, f.extra, "eff", ctx.colors) + perCountSum(st, f.perCount, u); break; // 隊長加成不受 cap 限制
    case "asChargeRight": { const r = st.party[u.slot + 1]; if (r) addCharge(st, r, pick(f.value, ctx), true); break; } // 右方相鄰隊友技能充填（沒有則無效）
    case "asAllyBlock": st.team.allyBlock = (f.upgrade && condOK(st, u, f.upgrade.cond) ? f.upgrade.value : pick(f.value, ctx)) + perCountSum(st, f.perCount, u); st.team.allyBlockTurns = f.turns; st.team.allyBlockMode = "subtract"; st.team.allyBlockSS = false; st.team.allyBlockOnly = f.self && !(f.teamAt && condOK(st, u, f.teamAt)) ? u : null; break; // AS 給的阻隔：L 狀態也吃得到（5-2 純粹夢魔實測）
    case "asChain": break; // answer10 在所有 AS 之前先加（5-2 T3：排在前面的隊友也吃到）； // EX-AS「增加連鎖數（持續 1 回合）」：只加在當回合的 AS 傷害，不計入敵人看的連鎖數（5-1 實戰第 2 戰沒有被 C≥10 詛咒）
    case "asChainAdd": addChain(st, pick(f.value, ctx)); break; // AS 賦予增加連鎖數：答題後直接加到連鎖（shortcut: 立刻生效，不分到下一題）
    case "asWeaken": { // 答題攻擊的對象附上屬性弱化
      const e = st.asAutoTarget ? autoTargetFor(st, u.attrs[0]) : target, v = pick(f.value, ctx);
      if (e && !e.dead) for (const at of f.attrs) { e.weaken[at] = Math.max(e.weaken[at] || 0, v); e.weakenTurns[at] = Math.max(e.weakenTurns[at] || 0, f.turns); }
      break;
    }
    case "asCover": { // 「將來自隊友的傷害變化為 N% 的比例傷害」：當題（到回合結束）；在 HP 代價之前生效（推測）
      const tg = st.party.filter((x) => !x.dead && attrMatch(f.filter, x)); tg.forEach((x) => (st.team.covers ||= []).push({ unit: x, pct: f.pct, turns: 1 }));
      log(st, `　　${tg.map((x) => x.name).join("、") || "無人"} 來自隊友的傷害最多 MAXHP ${f.pct}%`); break;
    }
    case "asChargeLeft": { const l = st.party[u.slot - 1]; if (l && !l.dead) addCharge(st, l, pick(f.value, ctx), true); break; } // 左方相鄰隊友技能充填（沒有則無效；可重複＝每次都加）
    case "asTeamBuffMult": case "asRepeat": break; // 由 answer() 讀取（強化攻擊倍數／發動次數）
    case "asRightNeighborMult": break; // 由 answer() 對右邊隊友套用
    case "note": break;
    default: unsupported(st, `AS 效果 ${f.type}`);
  }
}

// ---------- 回合 ----------
// 敵人下一次行動（給手順編輯器預告用）；跟 enemyTurn 同一套索引
function nextActs(e) {
  if (e.dead || e.delay > 0) return [];
  const cyc = e.angry ? e.anger.cycle : e.cycle;
  if (!cyc || !cyc.length) return [];
  const from = (e.angry ? e.anger.repeatFrom : e.repeatFrom) ?? 0;
  return cyc[e.actIdx < cyc.length ? e.actIdx : from + ((e.actIdx - from) % (cyc.length - from))] || [];
}
function snapshot(st) {
  return {
    battle: st.battle, turn: st.turn,
    allies: st.party.map((u) => ({ name: u.name, attrs: u.attrs, swapTo: swapPartner(st, st.party.indexOf(u) + 1)?.name ?? null, hp: Math.round(u.hp), max: maxHp(st, u), atk: atkOf(st, u), charge: u.charge, need1: ssCd(u, u.card.ss1), need2: u.card.ss2 ? ssCd(u, u.card.ss2) : null, inL: u.inL, ...(needsPick(u.card.ss1) || needsPick(u.card.ss2) ? { pick: [needsPick(u.card.ss1), needsPick(u.card.ss2)] } : {}), ...(randOf(u.card.ss1) || randOf(u.card.ss2) ? { rand: [randOf(u.card.ss1), randOf(u.card.ss2)] } : {}), ...(u.achieve ? { asset: assetInfo(st, u) } : {}), ...(manualOf(u) ? { manual: { name: manualOf(u).name, ready: manualReady(u), used: !!u.manualUsed } } : {}),...(canTransform(u) ? { transformed: !!u.transformed, tf: transformState(st, u) } : {}), ...(u.exas ? { exas: true, exLeft: u.ex.in ? u.ex.left : null, exProg: exProg(st, u) } : {}), dead: u.dead, sealed: u.sealed > 0 || u.sealSS > 0 || u.sealAS > 0, poison: u.poison || 0 })),
    enemies: st.enemies.map((e) => ({ pos: e.pos, name: e.name, attr: e.attr, hp: Math.round(e.hp), max: e.maxHp, dead: e.dead, angry: e.angry, ironwall: e.ironwall, barrier: Object.keys(e.barrier || {}).length > 0, next: nextActs(e) })),
    chain: st.chain,
    rndNow: st.team.panelSpecial?.rand ? { names: st.team.panelSpecial.rand.map((o) => o.name), alt: st.team.panelSpecial.rand.some((o) => o.jack != null) ? "中獎" : st.team.panelSpecial.rand.some((o) => o.miss != null) ? "沒中獎" : null, big: st.team.panelSpecial.rand.some((o) => o.big != null) } : null, // 持續中的隨機效果（編輯器每回合出抽籤選項）
    panel: st.panel ? { colors: st.panel.colors, turns: st.panel.turns, cells: st.panel.cells } : null,
  };
}
const fastOK = (st, within = 4) => st.rules.assumeFastAnswer !== false && (st.answerTime ?? st.rules.answerTime) <= within;

export function runTurn(st, t) {
  st.turn++; st.curCat = null; st.ansWrong = false; st.turnRnd = t.rnd || null; // 這回合持續型隨機效果的抽籤（手順 抽(連鎖)）
  log(st, `T${st.turn}`);
  st.evPhase = "我方SS"; st.cur = null;
  st.ssTarget = (t.answer?.target && st.enemies.find((e) => e.pos === t.answer.target && !e.dead)) || null; // 手順「集火X」：單體 SS 也打它
  for (const s of t.ss || []) {
    const mc = (name, fn) => evCast(st, { src: uRef(st, st.party[s.pos - 1]), cause: name, causeType: "手順" }, fn); // 事件：換人／資產魔法／變身／解除恐怖
    if (s.swap) { mc("吃蛋糕換人", () => swapToHelper(st, s.pos)); continue; }
    if (s.asset) { const what = s.asset === true ? "資產魔法" : s.asset; mc(what, () => castAsset(st, s.pos, what)); continue; }
    if (s.cleanse) { mc("解除恐怖", () => castManual(st, s.pos)); continue; }
    if (s.transform) { mc("變身", () => toggleTransform(st, s.pos)); continue; }
    const u = st.party[s.pos - 1];
    if (!u || u.dead) { st.warnings.push(`第${st.battle}戰 T${st.turn}：第 ${s.pos} 位不能放 SS`); continue; }
    st.ssTo = s.to || null; st.ssRnd = s.rnd || null; useSS(st, u, s.which); st.ssTo = null; st.ssRnd = null;
    if (st.enemies.every((e) => e.dead)) break;
  }
  const cleared = st.enemies.every((e) => e.dead);
  st.evPhase = "答題";
  if (!cleared && t.answer !== null) answer(st, t.answer || {});
  st.evPhase = "敵方行動";
  if (!st.enemies.every((e) => e.dead)) enemyTurn(st);
  st.evPhase = "回合結束"; st.cur = null;
  // 回合結束
  const answered = !cleared && t.answer !== null && !t.answer?.wrong;
  const won = st.enemies.every((e) => e.dead); // 這回合打完整戰：我方 buff 的持續回合不減，debuff 照減（玩家說明）
  const SC = { limitBreak: "突破極限", adversity: "逆境", allyBlockTurns: "阻隔傷害", abnImmune: "異常狀態失效", chainProtTurns: "連鎖保護", chainCounterTurns: "連鎖反擊" }, sc0 = Object.fromEntries(Object.keys(SC).map((k) => [k, st.team[k] > 0]));
  st.team.panelReduce = 0;
  st.team.chainTemp = 0;
  for (const u of st.party) if (u.tfCd > 0) u.tfCd--; // 解除變身後的等待回合
  if (!won && st.team.limitBreak > 0) st.team.limitBreak--;
  if (!won && st.team.adversity > 0) st.team.adversity--;
  if (!won && st.team.allyBlockTurns > 0) st.team.allyBlockTurns--;
  if (!won && st.team.abnImmune > 0) st.team.abnImmune--;
  if (!won && st.team.swapImm > 0) st.team.swapImm--;
  for (const x of st.party) if (x.subConv && !won && --x.subConv.turns <= 0) subConvEnd(x);
  for (const w in st.team.sealImm || {}) if (!won && st.team.sealImm[w] > 0) st.team.sealImm[w]--;
  if (!won && st.team.chainProtTurns > 0) st.team.chainProtTurns--;
  if (!won && st.team.chainCounterTurns > 0) st.team.chainCounterTurns--;
  if (!(st.team.chainProtTurns > 0)) st.team.chainGuard = null;
  for (const k in SC) if (sc0[k] && !(st.team[k] > 0)) ev(st, "expire", { cause: "回合結束", note: `${SC[k]}結束` });
  for (const b of won ? [] : st.team.statExp || []) if (--b.left <= 0) { b.u.statUp.atk = Math.max(0, b.u.statUp.atk - b.atk); b.u.statUp.hp = Math.max(0, b.u.statUp.hp - b.hp); b.u.hp = Math.min(b.u.hp, maxHp(st, b.u)); }
  if (st.team.statExp) st.team.statExp = st.team.statExp.filter((b) => b.left > 0);
  for (const x of st.party) if (x.swap && (!won || x.swap.enemy) && --x.swap.turns <= 0) { x.attrs = x.swap.orig; x.swap = null; x.hp = Math.min(x.hp, maxHp(st, x)); } // 反轉屬性到期
  if (st.team.domains) st.team.domains = st.team.domains.filter((d) => --d.left > 0);
  if (st.team.ssAmp && !won) st.team.ssAmp = st.team.ssAmp.filter((a) => --a.left > 0);
  if (st.team.ssField && !won) st.team.ssField = st.team.ssField.filter((a) => --a.left > 0);
  if (st.team.panelLink && --st.team.panelLink.left <= 0) st.team.panelLink = null;
  if (st.panel) st.panel.turns = Math.max(0, st.panel.turns - 1);
  else { const sp = st.team.panelSpecial; if (sp && (sp.left = (sp.left ?? sp.turns ?? 1) - 1) <= 0) st.team.panelSpecial = null; } // 沒有盤面狀態的特殊效果：照 turns 回合數
  for (const e of st.enemies) {
    const b4 = { defs: (e.defs || []).length, block: e.block, res: e.resTurns, weak: Object.keys(e.weaken || {}).length }, gone = (what) => ev(st, "expire", { src: null, tgt: eRef(e), cause: "回合結束", note: `${what}結束` });
    tickEnemy(e);
    for (const at of Object.keys(e.weakenTurns)) if (--e.weakenTurns[at] <= 0) { delete e.weaken[at]; delete e.weakenTurns[at]; gone(`${at}屬性弱化`); }
    if (b4.defs > (e.defs || []).length) gone("防禦"); if (b4.block && !e.block) gone("阻隔傷害"); if (b4.res != null && e.resTurns == null) gone("SS／AS 耐性");
    if (!e.dead && e.poison) {
      const h0 = e.hp; e.hp = Math.max(0, e.hp - e.poison);
      ev(st, "damage", { src: { side: "other", pos: 0, name: "狀態" }, tgt: eRef(e), amount: h0 - e.hp, raw: e.poison, cause: "毒", causeType: "狀態" });
      if (e.poisonTurns != null && --e.poisonTurns <= 0) { e.poison = 0; e.poisonTurns = null; gone("中毒"); }
    }
    if (!e.dead && e.curse?.turns > 0) {
      const h0 = e.hp; e.hp = Math.min(e.hp, Math.max(e.maxHp * e.curse.floor / 100, e.hp - e.hp * e.curse.pct / 100));
      ev(st, "damage", { src: { side: "other", pos: 0, name: "狀態" }, tgt: eRef(e), amount: h0 - e.hp, raw: h0 * e.curse.pct / 100, cause: "咒印", causeType: "狀態", blocked: e.hp > h0 - h0 * e.curse.pct / 100 ? [{ by: `最低 ${e.curse.floor}%`, amount: e.hp - (h0 - h0 * e.curse.pct / 100) }] : undefined });
      if (--e.curse.turns <= 0) { e.curse = null; gone("咒印"); }
    }
  }
  // 殘滅（領域）與時限大魔術：敵方行動後結算
  for (const d of st.team.dots || []) { st.cur = { id: null, src: { side: "field", pos: 0, name: "領域" }, cause: "殘滅（持續傷害）", causeType: "領域" }; for (const e of targetsOf(st)) hitEnemy(st, e, d.raw, d.attr, "ss", { phase: "turnEnd" }); d.turns--; st.cur = null; }
  st.team.dots = (st.team.dots || []).filter((d) => d.turns > 0);
  for (const t of st.team.timed || []) {
    if (--t.after > 0 || t.e.dead) continue;
    if (t.kill) {
      if (t.e.boss) { log(st, `　虛無之瞳：${t.e.pos} 是 Boss，無效`); continue; }
      log(st, `　虛無之瞳：${t.e.pos} 化為虛無`);
      t.e.hp = 0; t.e.dead = true;
      for (const a of t.e.onDeath || []) enemyAction(st, t.e, a, "turnEnd");
    } else log(st, `　時限大魔術爆發：${t.e.pos} ${fmt(hitEnemy(st, t.e, t.raw, t.attr, "ss", { phase: "turnEnd" }))}`);
  }
  st.team.timed = (st.team.timed || []).filter((t) => t.after > 0);
  // 我方持續效果
  const alive = st.party.filter((u) => !u.dead);
  if (!won) for (const r of [st.team.regen, ...(st.team.regenPlus || [])]) if (r?.turns > 0) { alive.filter((u) => (!lLock(u) || r.exas) && (!r.units || r.units.includes(u))).forEach((u) => { const h = Math.floor(maxHp(st, u) * r.pct / 100 * advFor(st, u).heal + 1e-9), h0 = u.hp; if (healRevOn(st, u)) hurtHeal(st, u, h); else u.hp = Math.min(maxHp(st, u), u.hp + h); ev(st, "heal", { src: { side: "other", pos: 0, name: "狀態" }, tgt: uRef(st, u), amount: u.hp - h0, raw: h, cause: `持續回復 ${r.pct}%`, causeType: "狀態", blocked: healRevOn(st, u) ? [{ by: "回復反轉", amount: h }] : undefined }); }); if (!won && --r.turns <= 0) ev(st, "expire", { cause: "回合結束", note: "持續回復結束", fx: fxSum(r) }); }
  for (const u of alive) if (u.stealGuard) u.hp = Math.max(1, u.hp - ownLoss(st, u, maxHp(st, u) * u.stealGuard / 100)); // 盜取失效：擋到之前每回合消耗 HP
  if (st.team.drain?.turns > 0) { const d = st.team.drain; (d.self ? alive.filter((x) => x === d.self) : d.units ? alive.filter((x) => d.units.includes(x)) : alive).forEach((u) => { const raw = d.flat ?? maxHp(st, u) * d.pct / 100, l = ownLoss(st, u, raw), h0 = u.hp; u.hp = Math.max(1, u.hp - l); ev(st, "cost", { src: { side: "other", pos: 0, name: "狀態" }, tgt: uRef(st, u), amount: h0 - u.hp, raw, cause: "每回合消耗 HP", causeType: "狀態", blocked: l < raw ? [{ by: "掩護", amount: raw - l }] : undefined }); }); st.team.drain.turns--; }
  for (const b of st.team.buffs || []) if (b.drain) st.chain = Math.max(0, st.chain - b.drain); // 犧牲連鎖強化：每回合扣連鎖
  if (!won) for (const k of ["buffs", "reduces", "asMults", "asExtras", "chainHits", "fieldChains", "asBoosts", "covers", "asStateSp", "ssTwices", "noDefs", "hitCharges"]) { const old = st.team[k] || []; st.team[k] = old.filter((b) => --b.turns > 0); for (const b of old) if (!st.team[k].includes(b)) ev(st, "expire", { src: null, cause: "回合結束", note: `${EXP[k]}結束`, fx: fxSum(b) }); }
  for (const b of st.team.chainHits || []) { b.gained = 0; b.extended = false; }
  if (!won) st.party.forEach((u) => { if (u.counter && --u.counter.turns <= 0) u.counter = null; if (u.invul > 0) u.invul--; if (u.asAll > 0) u.asAll--; });
  if (!won) for (const u of st.party) if (u.exas && u.ex.in && u.ex.left != null && --u.ex.left <= 0) { u.inL = false; exLeave(st, u, "持續回合結束"); } // EX-AS 的 L：持續回合到就離開（條件式的靠 exLeaveCheck）
  if (!won) st.party.forEach((u) => { if (u.ssReuse && --u.ssReuse.turns <= 0) u.ssReuse = null; });
  if (!won && st.team.guts && --st.team.guts.turns <= 0) st.team.guts = null;
  st.party.forEach((u) => { for (const k of ["sealed", "sealSS", "sealAS"]) if (u[k] > 0) u[k]--; if (u.curseTurns != null && --u.curseTurns <= 0) { u.curse = 0; u.curseTurns = null; } if (!u.dead && u.doom != null && --u.doom <= 0) doomKill(st, u); });
  if (st.team.panic > 0) st.team.panic--;
  if (st.team.chainLock > 0) st.team.chainLock--;
  if (st.team.allyWeak) st.team.allyWeak = st.team.allyWeak.filter((b) => --b.turns > 0);
  for (const k of ["stat", "chain"]) if (st.team.lawRev?.[k] > 0) st.team.lawRev[k]--;
  st.turnEnding = true; afterDamage(st, "turnEnd"); st.turnEnding = false;
  if (answered && st.rules.baseChargeAt === "turnEnd") { st.baseCharge = true; st.party.forEach((u) => addCharge(st, u, 1 + (st.linkExtra || 0))); st.baseCharge = false; } // 連結問題：答對 N 題充能 N
  const fd = st.team.field; // 反轉力場：答對／答錯把對象屬性精靈的充能扣回
  if (fd) { const n = t.answer?.wrong ? fd.wrong : fd.right; if (fd.turns <= fd.max && t.answer !== null && !cleared) for (const u of st.party) if (!u.dead && inField(st, u)) u.charge = Math.max(0, u.charge - n); if (--fd.turns <= 0) st.team.field = null; }
  const ac = st.team.accum; // 領域「答對增加累積次數、答錯減少」：答對時共 +right（取代原本的 +1）；期間其他充能都無效
  if (ac) {
    if (t.answer !== null && !cleared) for (const u of st.party) if (!u.dead && ac.units.includes(u)) { if (t.answer?.wrong) u.charge = Math.max(0, u.charge - ac.wrong); else { st.baseCharge = true; addCharge(st, u, (ac.cats?.includes(st.curCat) ? ac.catRight : ac.right) - 1); st.baseCharge = false; } }
    if (!won && --ac.turns <= 0) st.team.accum = null;
  }
  if (st.team.asSpecial && --st.team.asSpecial.turns <= 0) st.team.asSpecial = null;
  if (st.ad?.turns > 0 && --st.ad.turns <= 0) st.ad.rate = 0;
  for (const e of st.enemies) if (!e.dead && e.riot) { e.riotAtk = (e.riotAtk || 0) + e.riot.atkUp; if (--e.riot.turns <= 0) e.riot = null; }
  // 強化精靈：回合結束時把被解除的效果補回來（補回也算新的狀態圖示）
  const sp = st.team.spirit;
  if (sp && (won ? sp.turns : sp.turns--) > 0) {
    for (const b of sp.buffs) if (b.turns > 0 && !(st.team.buffs ||= []).includes(b)) st.team.buffs.push(b);
    for (const r of sp.reduces) if (r.turns > 0 && !(st.team.reduces ||= []).includes(r)) st.team.reduces.push(r);
    if (sp.regen?.turns > 0 && !st.team.regen) st.team.regen = sp.regen;
    for (const s of sp.stat) if (!s.u.dead) s.u.statUp = { hp: Math.max(s.u.statUp?.hp || 0, s.hp), atk: Math.max(s.u.statUp?.atk || 0, s.atk) };
  }
  if (sp && sp.turns <= 0) st.team.spirit = null;
  syncIcons(st);
  const snap = snapshot(st);
  if (!st.enemies.every((e) => e.dead)) { log(st, `T${st.turn + 1} 開始`); checkL(st, `T${st.turn + 1} 開始`); }
  return snap;
}

// 跑完整個任務：quest = { battles: [battleDef...] }，hands = [[turn...], ...]（每戰一組）
export function simulate(run, db, quest, hands, opts = {}) {
  const st = buildParty(run, db, opts.rules);
  const result = { battles: [], st };
  st.adRank = quest.adRank || null; // 活動關的 AD 計量表段位（B／A／S）：AD 減傷／失效類潛能結晶依此套用
  if (st.adRank) for (const u of st.party) for (const f of unitFx(u)) if (f.type === "immune" && f.ad && procOK(st, { p: f.ad[st.adRank] || 0 })) f.what.forEach((w) => u.immune.add(w)); // shortcut: 機率型失效當成「≥50% 且 luckyProc」才算，變身後不重算
  st.cats = quest.cats || run.cats || null; // 題目類別選項（最多 6 種，簡稱動／生／文…；沒設＝不限制）
  if (st.cats?.length > 6) st.warnings.push(`題目類別選項最多 6 種，目前選了 ${st.cats.length} 種`);
  if (quest.ssReady) { // 「以特殊技能可以發動的狀態下開始」：SS2 充滿、開場就在傳奇型態、HP 以傳奇型態的上限全滿（實測：偶像ω喵 後篇，5 人 10 個數字全對）
    for (const u of st.party) u.charge = u.charge0 = maxCd(u);
    st.enemies ||= []; checkL(st, "開場"); // shortcut: 敵人還沒上場，進 L 的攻擊（神雷）打不到人；有這種隊伍打這種關時再改
    for (const u of st.party) u.hp = maxHp(st, u);
  }
  st.chainMad = quest.chainMad || null; // 關卡效果「連鎖狂化」：{ dealt, taken }＝每 1 連鎖給予傷害 +dealt%、被打時另扣最大 HP 的 taken%
  st.knowledgeDrive = !!quest.knowledgeDrive; // 知識驅動關卡：答錯 AS 照放、連鎖不變、只是不充能；一般關卡答錯連鎖減半、AS 不發動
  quest.battles.forEach((b, i) => {
    if (opts.onlyBattle && opts.onlyBattle !== i + 1) return;
    startBattle(st, b, i + 1);
    if (opts.start && opts.start[i + 1]) {
      const s0 = opts.start[i + 1];
      if (s0.swap && !st.party.includes(st.helper)) swapToHelper(st, s0.swap); // 要在加能力值前換，幫手才吃得到
      if (s0.fullStats) st.party.forEach((u) => { u.statUp = { hp: s0.fullStats, atk: s0.fullStats }; u.hp = maxHp(st, u); });
      applyStart(st, s0);
    }
    const start = snapshot(st);
    const turns = hands[i] || [];
    if (!turns.length) st.warnings.push(`第${i + 1}戰：沒有手順`);
    const snaps = [];
    for (const t of turns) {
      snaps.push(runTurn(st, t));
      if (st.enemies.every((e) => e.dead) || st.party.every((u) => u.dead)) break;
    }
    const cleared = st.enemies.every((e) => e.dead);
    if (cleared) for (const u of st.party) if (!u.dead) for (const f of unitFx(u)) { // 戰鬥結束後回復／最後一擊回復
      if (f.type !== "endHeal" && f.type !== "lastHitHeal") continue;
      if (f.needL && !u.inL) continue;
      for (const x of st.party) if (!x.dead && (!f.series || x.card.name.includes(f.series))) healUnit(st, x, maxHp(st, x) * f.pct / 100); // shortcut: 系列精靈＝卡名含系列名（卡片資料沒有系列欄位）；最後一擊回復當成戰鬥結束時結算
    }
    result.battles.push({ index: i + 1, name: b.name, start, turns: snaps, cleared, dead: st.party.filter((u) => u.dead).map((u) => u.name) });
    if (!cleared) st.warnings.push(`第${i + 1}戰：手順跑完敵人還沒死光`);
  });
  result.log = st.log; result.events = st.events; result.warnings = st.warnings;
  result.allAlive = st.party.every((u) => !u.dead);
  return result;
}

// 從實戰中途開始（例：進 Boss 時的狀態）
export function applyStart(st, s) {
  if (s.swap && !st.party.includes(st.helper)) swapToHelper(st, s.swap); // 中途狀態：第 swap 位已經換成幫手
  for (const [name, v] of Object.entries(s.allies || {})) {
    const u = st.party.find((x) => x.name === name);
    if (!u) throw new Error("找不到隊員 " + name);
    Object.assign(u, v.statUp ? { statUp: v.statUp } : {});
    if (v.charge != null) u.charge = v.charge;
    if (v.k != null) u.k = v.k;
    if (v.inL != null) u.inL = v.inL;
    if (v.hp != null) u.hp = v.hp;
  }
  const { reserve, ...team } = s.team || {};
  Object.assign(st.team, team);
  if (reserve > 0) setPanel(st, "ALL", reserve, "保留盤面（開場狀態）", 2); // 實戰中途開始：還在保留的上面 2 格
  if (s.chain != null) st.chain = s.chain;
  if (s.answers != null) st.answers = s.answers;
  if (s.maxColors != null) st.maxColors = s.maxColors;
  for (const [pos, v] of Object.entries(s.enemies || {})) Object.assign(st.enemies.find((e) => e.pos === pos), v);
  for (const e of st.enemies) checkAnger(st, e);
}

// 關卡檔 → 任務（battle 定義的陣列）
export function questOf(stage, key) {
  const ids = stage.quests[key];
  if (!ids) throw new Error(`關卡 ${stage.id} 沒有任務 ${key}（有：${Object.keys(stage.quests).join("、")}）`);
  return { name: `${stage.name} ${key}`, battles: ids.map((b) => stage.battles[b]), knowledgeDrive: !!stage.knowledgeDrive, ssReady: !!stage.ssReady, adRank: stage.adRank || null, chainMad: stage.chainMad || null, cats: stage.cats || null };
}
