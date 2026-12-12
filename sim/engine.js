// 黑貓維茲 戰鬥模擬器核心。規則來源與證據等級見 tools/MECHANICS.md。
// 純 ES module，node 與瀏覽器共用；資料（卡片／結晶／關卡）由呼叫端載入後傳入。

// 還沒完全驗證的機制都做成開關，預設值是目前最符合實戰的版本。
export const DEFAULT_RULES = {
  lMode: "ss2AndEx",            // L 型態＝SS2 充滿 且 EX-AS 條件達成（實測推得：伊萊恩 ATK、幫手神雷時機）
  baseChargeAt: "turnEnd",      // 答對的 +1 充能在敵方行動後才加（幫手神雷晚一回合）
  panelSpecialKeptByReserve: true, // 純粹夢魔 SS2 的盤面效果，在 SS1 保留盤面期間延續
  amountBarrierOverflow: true,  // 數值型結界被打穿後，溢出的傷害打得進本體
  fixedDmgHitsBarrier: true,    // 神雷等固定傷害會被結界吸收（5-2 Boss 實測）
  selfDmgPanelBeforeAS: false,  // 自傷題的扣血在 AS 回血之後
  asPartyReduce: true,          // 純粹夢魔 AS 的全屬性減傷在敵方回合生效
  rand: 1.0,                    // SS 亂數：0.95 最差／1.0 平均／1.08 最好
  crystalReleaseSlot: "first",  // 結晶彈解放每人第 1 個可解放的結晶
  centerFirst: true,            // 全體攻擊先結算中間那隻（由偷竊 ×0.75 推得）
  assumeFastAnswer: true,        // 只影響「若回答快則…」的技能；一般傷害不看答題秒數（塔 2、3：3.6 秒和 15 秒每下一樣）
  teamAtkBuffToAS: false,        // AS「提升隊友的攻擊力」不加到 AS 效果值（塔 2、3：拉茲瑪 ≈(100＋50)%，不是 ＋20；塔 8 雅妮茉涅 ＋130 也沒加）
  normalAttackEff: 6,            // 普通攻擊（AS 非攻擊類／沒有 AS）＝ATK×1.06（塔 2、3 三組 51 下：1.059／1.074／1.053）
  critMult: 3,                   // 爆擊倍率 ×3（使用者確認 2026-12-12）
  asSlots: null,                 // 這題能發動 AS 的卡＝由左數 N 張（答題計時條的「N張」，越慢越少；EXCELLENT＝全部；潛能可延長 EXCELLENT 秒數）；其餘只普通攻擊。null＝全部（使用者 2026-12-12）
  critRate: 0,                   // 「有極低機率發動爆擊」的期望機率（推測；預設 0＝忽略）
  lCheckInSS: false,
  lAfterAS: true,               // 答題時「進 L」在 AS 之前（5-2：純粹夢魔這題就用 AS2 的阻隔），但神雷在 AS 之後才打（5-1：中間 222 萬時神雷先打會在回血前殺掉，實戰全員存活）            // SS 階段充滿 SS2 時不會立刻進 L（5-1 實戰中間的血量推得）；要到答題／回合開始才判定       // 「若回答快／2 秒內回答則加重」：假設每題都答得快
};

import { ATTR_SCALE, UNIFY_SCALE, parseBig, parseBigCond } from "./skillfx.js";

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
  if (v.byChain) return tier(v.byChain, ctx.chain);
  if (v.byColors) return tier(v.byColors, ctx.colors ?? 1);
  if (v.bySsUsed) return tier(v.bySsUsed, ctx.ssUsed ?? 0);
  if (v.byAttrTypes) return tier(v.byAttrTypes, ctx.attrCount);
  if (v.byHitsTaken) return tier(v.byHitsTaken, ctx.hitsTaken ?? 0);
  if (v.byAsHits) return tier(v.byAsHits, ctx.asHits ?? 0);
  if (v.byEnemyHp) return tier(v.byEnemyHp, ctx.enemyHp ?? 0);
  if (v.byCtr) return tier(v.byCtr.table, ctx.ctr?.(v.byCtr.k) ?? 0); // 第七批：依各種累計次數分段（ssUsed／hitsTaken／asHits／revCount／statusIcons／cat:類別）
  throw new Error("看不懂的數值 " + JSON.stringify(v));
};
// 第八批：「依照連鎖消耗數」：連鎖夠的最高一檔就消耗那一檔的連鎖數並用該檔的值（[[0, 基本], [7, 1800]]）
function consumePick(st, table) {
  let out = table[0][1];
  for (const [th, val] of table) if (th > 0 && st.chain >= th) { out = val; var used = th; }
  if (used) st.chain -= used;
  return out;
}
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
    attrs: card.attr, dmgMult: 1, takenMult: 1, quick: 0, quick2: 0, chainStart: 0, immune: new Set(),
    statUp: { hp: 0, atk: 0 }, charge: 0, inL: false, dead: false, asMult: 1, curse: 0, isHelper: slot === -1,
  };
  if (crystals.some((c) => c.fx.some((f) => f.type === "swapHpAtk"))) [hp, atk] = [atk, hp];
  const self = (f) => {
    switch (f.type) {
      case "selfStat": if (f.races && !f.races.includes(card.race)) break; hp += f.hp || 0; atk += f.atk || 0; break; // 只認 hp／atk 欄位；races：種族限定（神族的HP上升…）只有該種族的精靈拿得到
      case "dmgTakenFlat": (u.takenFlat ||= []).push(f); break; // 減輕N點（全屬性／某屬性）傷害：每一下扣固定值（推測：每下，扣到 0 為止）
      case "dmgMultColors": u.colorMult = f; break; // 答對 N 色以上問題類型時給予敵方傷害 ×v（只算 AS：推測）
      case "inscription": (u.inscriptions ||= []).push(f); break; // 第十批：刻印（fireInscriptions）
      case "passiveCrit": u.passiveCrit = (u.passiveCrit || 0) + f.rate; break; // 第十批：被動爆擊率（期望值，可疊加）
      case "lastHitHeal": (u.lastHitHeal ||= []).push(f); break;
      case "killScale": (u.killScale ||= []).push(f); break; // 第十批：紋章系（打倒 N 張卡片：AS／SS 傷害線性累積到上限；N 張後限時基礎能力）
      case "onKill": (u.onKill ||= []).push(f); break; // 每當打倒 N 個敵人時發動 fx（累計打倒數：整個任務）
      case "quickSkill2": u.quick2 += f.value; break; // 縮短第二次之後發動特殊技能回合數：放完 SS 後充能從 N 開始
      case "endHeal": if (f.onlyL) u.endHealL = (u.endHealL || 0) + f.pct; else if (f.names) (u.endHealNamed ||= []).push(f); else u.endHeal = (u.endHeal || 0) + f.pct; break; // names：只有卡名含這些字的精靈回復（第十批） const alive0 = (st) => st.party.filter((x) => !x.dead);
// 戰鬥結束後回復全體隊友 N%HP（多個來源疊加：推測）
      case "dmgMult": u.dmgMult *= f.value; hp += f.hp || 0; break;
      case "surviveRoll": (u.survive ||= []).push(f); break; // 第十批：剩餘 HP ≥ hpPct% 時致命傷害有 p 機率剩 1 HP（rules.surviveRoll < p 就存活；預設 1＝不存活）
      case "curseKeep": if (!f.attr || card.attr[0] === f.attr) for (const k of f.stats) (u.curseKeep ||= {})[k] = true; break; // 第十批：詛咒時保留這些欄位的 statUp
      case "curseProof": (u.curseProof ||= []).push(f); break; // 第十批：特殊技能「X」不會因詛咒解除（施放後 statUp 保留：useSS）
      case "dmgTakenMult": if (f.attrs || f.races || f.byAd) (u.takenBy ||= []).push(f); else u.takenMult *= f.value; break; // attrs／races：只減輕該屬性／種族敵人造成的傷害（依敵人的屬性／種族判定：推測）
      case "quickSkill": u.quick += f.value; break;
      case "chainStart": u.chainStart += f.value; break;
      case "immune": if (f.byAd) (u.adImmune ||= []).push(f); else f.what.forEach((w) => u.immune.add(w)); break; // byAd：依 rules.adRank 的機率（buildParty 擲 rules.immuneRoll）
      case "selfPoison": u.poison = f.value; break;
    }
  };
  openPots(card, spec).forEach((p) => p.fx.forEach(self));
  crystals.forEach((c) => c.fx.forEach(self));
  u.cardHp = hp; u.cardAtk = atk;
  return u;
}

export function buildParty(run, db, rules = DEFAULT_RULES) {
  const roster = run.team.map((t, i) => makeUnit(db.cards[t.card], t, db, i));
  const helper = run.helper ? makeUnit(db.cards[run.helper.card], { mana: 400, ...run.helper }, db, -1) : null;
  const party = [...roster];
  const benched = [];
  // 蛋糕：開場換上幫手（換下場的精靈潛能仍有效）
  party.forEach((u, i) => {
    if (helper && u.crystals.some((c) => c.fx.some((f) => f.type === "swapToHelper"))) {
      benched.push(u); helper.slot = i; party[i] = helper;
    }
  });
  const st = {
    rules: { ...DEFAULT_RULES, ...rules, ...(run.rules || {}) },
    party, benched, all: [...party, ...benched],
    enemies: [], battle: 0, turn: 0, chain: 0, answers: 0, log: [],
    team: { limitBreak: 0, adversity: 0, panelSpecial: null, reserve: 0, panelReduce: 0, asReduce: 0, allyBlock: 0, allyBlockTurns: 0 },
    warnings: [], unsupported: new Set(),
  };
  st.chain = sum(st.all.map((u) => u.chainStart));
  // 第十批：協力戰鬥（rules.coop）：致命傷害時隊友以 N%HP 復活一次＝全隊起死回生（沿用 guts）；開場提升隊友 HP／攻擊力（推測：statUp）
  if (st.rules.coop) for (const u of st.all) for (const f of [...openPots(u.card, u.spec), ...u.crystals].flatMap((p) => p.fx).filter((g) => g.type === "coop")) {
    st.team.guts = { pct: f.pct, turns: 1e9 }; for (const x of st.party) x.statUp = { hp: x.statUp.hp + f.stat, atk: x.statUp.atk + f.stat }; for (const x of st.party) x.hp = maxHp(st, x);
  }
  // 第十批：任務開始時，特殊技能「X」以 N% 的狀態開始＝把該 SS 依任務累計的計量表（byCounter）預設到 cap×N%（推測：與同名計數共用）
  for (const u of st.all) for (const f of [...openPots(u.card, u.spec), ...u.crystals].flatMap((p) => p.fx).filter((g) => g.type === "gaugeStart"))
    for (const ss of [u.card.ss1, u.card.ss2]) if (ss && f.skills.some((k) => ssBase(k) === ssBase(ss.type))) for (const g of ss.fx) for (const b of g.byCounter || []) { const c = (st.counters ||= {}); c[b.counter] = Math.max(c[b.counter] || 0, b.cap * f.pct / 100); }
  for (const u of st.all) for (const f of u.adImmune || []) if ((st.rules.immuneRoll ?? 0) < tier(f.byAd, st.rules.adRank || 0) / 100) f.what.forEach((w) => u.immune.add(w)); // 第十批：AD 段位的機率失效（roll＝rules.immuneRoll，預設 0；推測）
  // 精靈大結晶：名稱（維基「系列/等級」，例 庫西/A1）或 { condition, skill }
  const bc = typeof run.bigCrystal === "string" ? db.bigCrystals?.[run.bigCrystal] : run.bigCrystal;
  if (bc?.skill) {
    st.big = { name: typeof run.bigCrystal === "string" ? run.bigCrystal : "大結晶", cond: parseBigCond(bc.condition || ""), fx: parseBig(bc.skill).fx, since: 0 };
    if (!st.big.cond) st.warnings.push(`未模擬：大結晶條件「${bc.condition}」（不會發動）`);
  } else if (run.bigCrystal && run.bigCrystal !== "不需要") st.warnings.push(`資料庫沒有大結晶「${run.bigCrystal}」`);
  for (const u of party) {
    u.charge = Math.min(u.quick, maxCd(u));
    u.hp = maxHp(st, u);
  }
  return st;
}

// ---------- 數值 ----------
export function attrCount(st) { return new Set(st.party.flatMap((u) => u.attrs)).size; }
// 第十批：特殊技能型態＝SS1 已充滿（推測）；EX-AS型態＝EX-AS 生效中
function inForm(st, u, form) { return !u.dead && (form === "ss" ? !!u.card.ss1 && u.charge >= ssCd(u, u.card.ss1) : form === "ex" ? u.exLeft > 0 : false); }
function matches(st, filter, u) {
  if (!filter) return true;
  if (filter.attr && !u.attrs.includes(filter.attr)) return false;
  if (filter.form && !inForm(st, u, filter.form)) return false; // 第十批：型態（ss／ex）
  if (filter.leaderish && !(u.slot === 0 || u.isHelper)) return false; // 隊長或援助者
  if (filter.attrs && !u.attrs.some((x) => filter.attrs.includes(x))) return false; // 第六批：多屬性（火、光、闇屬性全體隊友）
  if (filter.sub && u.attrs.length < 2) return false;
  if (filter.subAttr && u.attrs[1] !== filter.subAttr) return false;
  if (filter.mainAttr && u.attrs[0] !== filter.mainAttr) return false;
  if (filter.race && u.card.race !== filter.race) return false;
  if (filter.races && !filter.races.includes(u.card.race)) return false; // 種族限定（天使、龍族…）
  return true;
}
function teamStat(st, u, stat) {
  let v = 0;
  const ac = attrCount(st);
  const add = (f, owner) => {
    if (f.type !== "teamStat" || f.stat !== stat) return;
    if (f.needAttrs && ac < f.needAttrs) return;
    if (!matches(st, f.filter, u)) return;
    let x = (f.byAttrs ? tier(f.byAttrs, ac) : f.value) + (f.bonusAt5 && ac >= 5 ? f.bonusAt5 : 0);
    if (f.ownerForm && inForm(st, owner, f.ownerForm.form)) x += f.ownerForm.add; // 第十批：若自己為 X 型態時又再上升
    const lead = owner.slot === 0 || owner.isHelper;
    if (f.leaderValue != null && lead) x = f.leaderValue; // 裝備者是隊長／援助者：改用這個值（推測：取代）
    if (f.ownerNotLeader != null && !lead) x += f.ownerNotLeader;
    v += x;
  };
  for (const o of st.all) {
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
    for (const c of o.crystals) if (c.active) for (const f of c.fx) {
      if (f.type === "lTeamStat" && f.stat === stat && matches(st, f.filter, u)) v += f.value;
      if (f.type === "lSelfStat" && f.stat === stat && o === u) v += f.value; // 第十批：結晶的 L 中自己能力值
    }
  }
  return v;
}
export function maxHp(st, u) { return u.cardHp * (u.baseMult || 1) + teamStat(st, u, "hp") + u.statUp.hp - u.curse + (u.tmpStat?.hp || 0) + tauntBonus(st, u, "hp"); }
function tauntBonus(st, u, stat) { const t = st.team.taunt; return t && t.owner === u && t.stat === stat ? Math.min(t.cap, t.per * (u.tauntActs || 0)) : 0; }
export function atkOf(st, u) { return u.cardAtk * (u.baseMult || 1) + teamStat(st, u, "atk") + u.statUp.atk - u.curse + (u.tmpStat?.atk || 0) + tauntBonus(st, u, "atk"); } // 第八批：tmpStat＝限時基礎能力數值提升（不受詛咒影響：加在減詛咒之外；不重複＝取代）
const ssBase = (t) => (t || "").replace(/\((全體|單體|自身|指定屬性)\)/g, ""); // SS 類型名去掉「(全體)」「(單體)」後比對
function maxCd(u) { return Math.max(ssCd(u, u.card.ss1), ssCd(u, u.card.ss2)); }
function ssCd(u, ss) {
  if (!ss) return 0;
  const cut = u.crystals.filter((c) => c.active).flatMap((c) => c.fx).filter((g) => g.type === "ssCut" && g.skills.some((k) => ssBase(k) === ssBase(ss.type))).reduce((a, g) => a + g.value, 0); // 結晶：縮短該 SS 的發動回合數（至少 1）
  const base = ss.cdGrows ? (u.k ?? ss.cd) : ss.cd;
  if (u.cdCut) return Math.max(1, Math.min(base - cut, Math.max(u.cdFloor, base - cut - u.cdCut))); // 「減少所需答對數（下限值 F）」第六批
  return Math.max(1, base - cut);
}
// 第六批：依任務累計的事件數更新「減少所需答對數」（承受傷害次數／答題攻擊命中數；狀態圖示、題目類別沒有計數＝不減：推測）
function endAttrChange(st, x) { // 屬性變化結束（轉無屬性／反轉）：還原屬性與基礎能力倍率
  if (x.attrsBak) x.attrs = x.attrsBak;
  x.attrsBak = null; x.reversed = false; x.attrTurns = 0;
  if (x.baseMult) { x.baseMult = 1; x.hp = Math.min(x.hp, maxHp(st, x)); }
}
// 第六批：「答題攻擊給予最後一擊 +a、一次給予 N 萬以上傷害 +b」增加連鎖數（推測：每一下判定一次；AS 才算）
function chainHit(st, u, d, killed) {
  for (const c of st.team.chainOn) {
    if (!c.units.includes(u)) continue;
    let v = (killed ? c.perLast : 0) + (d >= c.big ? c.perBig : 0);
    if (c.perHit && d > 0 && c.marks.get(u) !== st.turn + "." + st.battle) { c.marks.set(u, st.turn + "." + st.battle); v += c.perHit; } // 第八批：「於任務中解答給予傷害時」每次答題攻擊每位精靈算一次（推測）
    if (v) { st.chain += v; c.gained += v; }
  }
}
function refreshCd(st) {
  for (const u of st.party) if (u.cdRed) { const r = u.cdRed, c = r.event === "hitsTaken" ? st.hitsTaken || 0 : r.event === "asHits" ? st.counters?.asHits || 0 : 0; u.cdCut = Math.floor(c / r.every) * r.value; u.cdFloor = r.floor; }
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
  const lb = st.team.limitBreak > 0 && u.statUp.atk >= 20000 && u.statUp.hp >= 20000 && u.attrs.includes("雷");
  return (lb ? 2 : 1) * advFor(st, u).dealt * u.dmgMult;
}

// ---------- 紀錄 ----------
function log(st, msg) { st.log.push({ battle: st.battle, turn: st.turn, msg }); }
function unsupported(st, what) {
  if (!st.unsupported.has(what)) { st.unsupported.add(what); st.warnings.push(`未模擬：${what}`); }
}

// ---------- 對敵傷害 ----------
// kind: "ss" | "as" | "fixed"
function hitEnemy(st, e, raw, attr, kind, opts = {}) {
  if (e.dead) return 0;
  let d = raw;
  if (kind !== "fixed") d *= aff(attr, e.attr);
  else d *= aff(attr, e.attr); // 神雷打水 150 萬（實測）
  d *= 1 + (e.weaken[attr] || 0) / 100;
  if (kind === "ss") d *= e.ssTaken;
  if (kind === "as") d *= e.asTaken;
  if (e.ironwall && !opts.pierceIronwall) d = 1; // 鐵壁：每下記 1（塔 10 實測 26 下全是 1）
  const b = e.barrier[attr];
  if (b && b.value > 0 && !((kind === "as" || kind === "ss") && opts.pierceBarrier) && !(kind === "fixed" && !st.rules.fixedDmgHitsBarrier)) {
    if (b.mode === "layers") { b.value -= 1; if (b.value <= 0) delete e.barrier[attr]; return 0; }
    const absorbed = Math.min(b.value, d);
    b.value -= absorbed; if (b.value <= 0) delete e.barrier[attr];
    d = st.rules.amountBarrierOverflow ? d - absorbed : 0;
    if (d <= 0) return 0;
  }
  if (e.block && d < e.block && !opts.pierceBlock) return 0;
  let hp = e.hp - d;
  if (opts.leaveOne && hp < 1) hp = 1;
  const dealt = e.hp - Math.max(hp, 0);
  e.hp = Math.max(hp, 0);
  if (dealt > 0 && kind === "as") count(st, "asDmg", dealt); // 第九批：答題攻擊累計傷害（dmgCharge 用）
  if (dealt > 0 && opts.by && (kind === "as" || kind === "ss")) for (const fl of st.team.dmgFields || []) { // 領域：累計屬性傷害每達門檻 → 連鎖數 +V（每回合上限）
    const th = fl.thr[kind][attr]; if (!th || !whoMatch(opts.by, fl.who)) continue;
    const key = kind + attr, acc = ((opts.by.fieldAcc ||= {})[key] = (opts.by.fieldAcc[key] || 0) + dealt), k = Math.floor(acc / th);
    if (k > 0) { opts.by.fieldAcc[key] = acc - k * th; const g = Math.min(k * fl.value, fl.cap[kind] - (fl.gained[kind] || 0)); if (g > 0) { st.chain += g; fl.gained[kind] = (fl.gained[kind] || 0) + g; } }
  }
  if (kind === "as") for (const th of [100000, 250000]) if (dealt >= th) count(st, "big" + th, 1); // 第九批：一次給予 N 以上傷害的次數（計量表）
  if (dealt > 0 && (kind === "as" || kind === "ss")) { count(st, "hit_" + attr, 1); count(st, "hitAll", 1); } // 計量表（屬性傷害次數）用
  // 死亡時行動在這一下打完就觸發，逆境的減傷用「當下」的敵方總 HP
  // （實測：結晶彈同時打死 5 隻時偷竊 ×0.75 → 中間是最先被結算的那隻）
  if (e.hp <= 0 && !e.dead) {
    e.dead = true;
    log(st, `　${e.pos} 被打倒`);
    if (kind === "as") count(st, "lastHits", 1); // 隊友給予最後一擊數（解答打倒）
    for (const o of opts.by ? [opts.by] : []) for (const f of o.lastHitHeal || []) alive0(st).forEach((x) => healUnit(st, x, maxHp(st, x) * f.pct / 100)); // 第十批：最後一擊時全隊回復（只算有 by 的來源：答題攻擊）
    countKill(st);
    for (const a of e.onDeath || []) enemyAction(st, e, a, opts.phase || "ss");
  }
  return dealt;
}
// 全體攻擊的結算順序：中間先（rules.centerFirst）
function targetsOf(st) {
  const alive = st.enemies.filter((e) => !e.dead);
  return st.rules.centerFirst ? [...alive.filter((e) => e.pos === "中"), ...alive.filter((e) => e.pos !== "中")] : alive;
}

// 打倒數 +1，並觸發潛能／結晶的「每當打倒 N 個敵人時」（累計：整個任務）
function countKill(st) {
  st.kills = (st.kills || 0) + 1;
  for (const o of st.all) if (!o.dead) for (const k of o.killScale || []) if (st.kills === k.n) { const was = maxHp(st, o); o.tmpStat = { atk: k.base.atk, hp: k.base.hp, turns: k.base.turns }; o.hp += Math.max(0, maxHp(st, o) - was); log(st, `　${o.name} 打倒 ${k.n} 張卡片：基礎能力 +${k.base.atk}／${k.base.hp}（${k.base.turns} 回合）`); }
  for (const o of st.all) if (!o.dead) for (const k of o.onKill || []) if (!(k.noEx && o.exLeft > 0) && st.kills % k.n === 0) for (const g of k.fx) ssEffect(st, o, g, ctxOf(st, o), {});
}
function afterDamage(st, phase) {
  // 死亡與怒的判定
  for (const e of st.enemies) {
    if (!e.dead && e.hp <= 0) {
      e.dead = true;
      log(st, `　${e.pos} 被打倒`);
      countKill(st);
      for (const a of e.onDeath || []) enemyAction(st, e, a, phase);
    }
  }
  for (const e of st.enemies) checkAnger(st, e);
}

function checkAnger(st, e) {
  if (e.dead || e.angry || !e.anger) return;
  const c = e.anger.cond;
  const others = st.enemies.filter((o) => o !== e);
  const ok =
    (c.type === "hpBelowPct" && e.hp < e.maxHp * c.value / 100) ||
    (c.type === "deadCount" && others.filter((o) => o.dead).length >= c.value) ||
    (c.type === "oneDied" && others.some((o) => o.dead)) ||
    (c.type === "ssUsed" && st.ssUsedInBattle >= c.value) ||
    (c.type === "chainAtLeast" && st.chain >= c.value);
  if (!ok) return;
  e.angry = true; e.actIdx = 0;
  log(st, `　${e.pos} 怒了（${describeCond(c)}）`);
  for (const k of e.anger.clear || []) {
    if (k === "ironwall") e.ironwall = false;
    if (k === "hpUp") { e.maxHp = e.baseHp; e.hp = Math.min(e.hp, e.maxHp); }
    if (k === "barrier") e.barrier = {};
  }
  for (const a of e.anger.preemptive || []) enemyAction(st, e, a, "anger");
}
function describeCond(c) {
  return { hpBelowPct: `HP 低於 ${c.value}%`, deadCount: `${c.value} 隻倒下`, oneDied: "有同伴倒下", ssUsed: `本戰第 ${c.value} 次 SS`, chainAtLeast: `連鎖 ≥${c.value}` }[c.type] || c.type;
}

// ---------- 條件（技能說明裡的「N連鎖以上時」「剩餘HP…」等）----------
export function condOK(st, u, cond, colors = 1) {
  if (!cond) return true;
  const hpPct = (u.hp / maxHp(st, u)) * 100;
  if (cond.chainAtLeast != null && st.chain < cond.chainAtLeast) return false;
  if (cond.consumeChain != null && st.chain < cond.consumeChain) return false;
  if (cond.hpBelow != null && hpPct > cond.hpBelow) return false;
  if (cond.hpAbove != null && hpPct < cond.hpAbove) return false;
  if (cond.cursed && !(u.curse > 0)) return false;
  if (cond.poisoned && !(u.poison > 0)) return false;
  if (cond.leader && u.slot !== 0) return false;
  if (cond.colorsAtLeast != null && colors < cond.colorsAtLeast) return false;
  if (cond.ssUsedAtLeast != null && (st.ssUsedTotal || 0) < cond.ssUsedAtLeast) return false; // 特殊技能使用次數（第六批）
  if (cond.hitsTakenAtLeast != null && (st.hitsTaken || 0) < cond.hitsTakenAtLeast) return false;
  if (cond.counterAtLeast) for (const [k, v] of Object.entries(cond.counterAtLeast)) if ((st.counters?.[k] || 0) < v) return false; // 任務累計數（顏色總數、追加傷害量…）
  if (cond.ctrAtLeast && ctrOf(st, cond.ctrAtLeast.k) < cond.ctrAtLeast.n) return false; // 第七批：依累計次數的條件
  if (cond.baseUp && !((u.baseMult || 1) > 1)) return false; // 基礎能力數值提升狀態（反轉屬性的倍率）
  if (cond.abnormal && !(u.curse > 0 || u.poison > 0 || u.sealed > 0)) return false; // 異常狀態（詛咒／中毒／封印）
  if (cond.limitBreak && !(st.team.limitBreak > 0)) return false; // 第九批：突破極限狀態
  if (cond.exAs != null && st.party.filter((x) => !x.dead && x.card.ex).length < cond.exAs) return false; // 隊伍中 EX-AS 精靈數
  if (cond.statAtLeast != null && !((u.statUp?.atk || 0) >= cond.statAtLeast && (u.statUp?.hp || 0) >= cond.statAtLeast)) return false; // 「攻擊力和HP的能力數值達到 N 以上」：推測＝施放者提升量（statUp）兩項皆達標
  if (cond.hpAtLeast != null && !(u.hp >= cond.hpAtLeast)) return false; // HP 絕對值
  if (cond.onlySelfAttr && (!u.attrs.includes(cond.onlySelfAttr) || st.party.some((x) => x !== u && x.attrs.includes(cond.onlySelfAttr)))) return false; // 第十一批：「隊伍中只有自己是X屬性」
  if (cond.any && !cond.any.some((c0) => condOK(st, u, c0, colors))) return false; // 第十一批：任一條件成立（「攻擊力N或HP M以上」）
  if (cond.hpStatAtLeast != null && !(maxHp(st, u) >= cond.hpStatAtLeast)) return false; // 第十一批：HP 能力數值（MAXHP）
  if (cond.catIn && !cond.catIn.includes(st.curCat)) return false; // 第十一批：這題的問題類別（ans.cat）
  if (cond.atkAtLeast != null && !(atkOf(st, u) >= cond.atkAtLeast)) return false; // 第十一批：攻擊力能力數值（含加成）
  if (cond.attrChanged && !(u.attrTurns > 0)) return false; // 複屬性轉換（屬性變化中）
  if (cond.crystalsAtMost != null && u.crystals.filter((x) => x.active).length > cond.crystalsAtMost) return false; // 裝備中有效的潛在結晶數
  if (cond.noDeathClock && st.rules.deathClock) return false; // 死亡秒針狀態：預設不在（rules.deathClock 才算）
  if (cond.colorsExactly != null && colors !== cond.colorsExactly) return false;
  if (cond.colorsAtMost != null && colors > cond.colorsAtMost) return false;
  if (cond.notEx && u.card.ex) return false; // 第十二批：不為 EX-AS 的精靈
  if (cond.duel && !(u.duel || st.rules.assumeDuel)) return false; // 第十二批：決鬥狀態（推測：預設不在決鬥；規則 assumeDuel 或 u.duel）
  if (cond.subSealed && !(u.subSeal > 0)) return false; // 複屬性封印狀態
  if (cond.sealedOrCursed && !(u.curse > 0 || u.subSeal > 0)) return false;
  if (cond.fastAnswer && !st.rules.assumeFastAnswer) return false; // 「若回答快則…」：預設假設都答得快
  return true;
}
// 符合條件的加成加總；consumeChain 的會真的扣連鎖
function extraSum(st, u, list, key, colors) {
  let v = 0;
  for (const x of list || []) if (condOK(st, u, x.cond, colors)) { v += (x[key] ?? x.value ?? 0) + (x.perAlive ? x.perAlive * st.party.filter((y) => !y.dead).length : 0); if (x.cond?.consumeChain) st.chain -= x.cond.consumeChain; }
  return v;
}
// 任務中的累計數字（依任務累計加重的技能用）
function count(st, k, v) { (st.counters ||= {})[k] = (st.counters[k] || 0) + v; }
// 爆擊：「必定」＝×critMult；「極低機率」＝期望值 1+critRate×(critMult−1)（推測；critRate 預設 0＝不計）
// 第十批：刻印「會心」＝這隻的答題攻擊必定爆擊（與全隊爆擊取大）
function critOfU(st, u) { return Math.max(critOf(st), u.passiveCrit ? 1 + Math.min(1, u.passiveCrit) * ((st.rules.critMult ?? 1.5) - 1) : 1, u.inscr?.["會心"] > 0 ? 1 + (u.critRate ?? 1) * ((st.rules.critMult ?? 1.5) - 1) : 1); }
function critOf(st) {
  const c = st.team.crit, r = st.team.critRate, k = st.rules.critMult ?? 1.5;
  if (c?.turns > 0 && c.always) return k;
  const rate = Math.min(1, (c?.turns > 0 ? st.rules.critRate || 0 : 0) + (r?.turns > 0 ? r.rate : 0)); // 第九批：critRate＝技能給的爆擊率（期望值；推測）
  return rate > 0 ? 1 + rate * (k - 1) : 1;
}
// 第七批：「從隊友受到的傷害變化為固定 N／N% 的比例傷害（低於時無變化）」＝隊友造成的自傷（消耗 MAXHP）取上限 N 或 MAXHP×N%；f 自帶 capFixed／capRatio 優先，否則看這題 AS 已生效的 st.team.allyDmgCap（推測：只管 AS 的消耗）
function capAlly(st, x, amt, f) {
  const c = f?.capFixed != null || f?.capRatio != null ? f : st.team.allyDmgCap;
  if (!c) return amt;
  return c.capFixed != null ? Math.min(amt, c.capFixed) : c.capRatio != null ? Math.min(amt, Math.floor(maxHp(st, x) * c.capRatio / 100)) : amt;
}
// 回復量捨去小數（塔 6：SS 25% 8585→2146、AS 15%→1287；塔 8 潛在回復 10% 6355→635）
const alive0 = (st) => st.party.filter((x) => !x.dead); // （round9 以前這個只定義在 self() 的 switch 裡，teamHealPct 會 ReferenceError）
function healUnit(st, x, amt) { if (lFxOf(x).some((f) => f.type === "lNoHeal")) return; /* 第十批：傳奇型態時任何回復失效 */ const before = x.hp; x.hp = Math.min(maxHp(st, x), x.hp + Math.floor(amt)); count(st, "healed", x.hp - before); }
const attrMatch = (filter, u) => !filter?.attrs || u.attrs.some((a) => filter.attrs.includes(a));
// 「對象」比對：{main, sub("any")}、{pure}、{hasSub}、{or:[...]}
export function whoMatch(u, who) {
  if (!who) return true;
  if (who.or) return who.or.some((w) => whoMatch(u, w));
  if (who.not) return !whoMatch(u, who.not); // 第八批：「X」以外
  if (who.races) return who.races.includes(u.card.race) !== !!who.except; // 種族對象（第五批）
  if (who.pure) return u.attrs.length === 1 && u.attrs[0] === who.pure;
  if (who.hasSub) return u.attrs.length > 1;
  if (who.single) return u.attrs.length === 1; // 單屬性（不分屬性）
  if (who.hasAttr) return u.attrs.includes(who.hasAttr); // 第九批：持有該屬性（主或複）
  if (who.main && u.attrs[0] !== who.main) return false;
  if (who.sub === "any") return true; // 複屬性：不限
  if (who.sub && u.attrs[1] !== who.sub) return false;
  return true;
}
const countWho = (st, who) => st.party.filter((x) => !x.dead && whoMatch(x, who)).length;
// 依精靈數／屬性數取比例：pure、attrs 用 10/15/25/35/100%；unify 用 10/15/20/25/100%
function scaleOf(st, f) {
  if (f.scale === "attrs") return tier(ATTR_SCALE, attrCount(st));
  if (f.scale === "pure") return tier(ATTR_SCALE, countWho(st, f.who));
  if (f.scale === "unify") return tier(UNIFY_SCALE, countWho(st, f.who));
  return 1;
}

// ---------- 我方受到傷害 ----------
function takenMult(st, u, phase, attr, src) {
  if (u.inscr?.["金剛"] > 0 && (phase === "enemy" || phase === "pre" || phase === "anger")) return 0; // 第十批：刻印「金剛」＝敵方傷害失效
  let lt = 1; for (const f of lFxOf(u)) if (f.type === "lTaken") lt *= f.value; // 傳奇型態中受到的傷害 ×N
  if (u.inscr?.["迴避"] > 0 && (phase === "enemy" || phase === "pre" || phase === "anger")) lt *= 1 - (u.dodgeRate ?? 1);
  let m = u.takenMult * advFor(st, u).taken * lt;
  for (const f of u.takenBy || []) if (src && (f.attrs ? f.attrs.includes(src.attr) : f.races.includes(src.race))) m *= f.byAd ? 1 - tier(f.byAd, st.rules.adRank || 0) / 100 : f.value; // 屬性／種族減傷（來源是敵人時才判定）
  if (st.team.panelReduce && phase !== "ss") m *= 1 - st.team.panelReduce / 100;
  if (st.rules.asPartyReduce && st.team.asReduce && phase === "enemy") m *= 1 - st.team.asReduce / 100;
  for (const r of st.team.reduces || []) if ((!r.owner || r.owner === u) && (!r.attrs || !attr || r.attrs.includes(attr))) m *= 1 - r.value / 100;
  return m;
}
function hurtAlly(st, u, raw, phase, why, src) {
  if (u.dead) return;
  let d = raw * takenMult(st, u, phase, undefined, src);
  for (const f of u.takenFlat || []) if (src && (!f.attrs || f.attrs.includes(src.attr))) d = Math.max(0, d - f.value); // 固定減傷（在倍率之後扣：推測）
  if (phase === "enemy" || phase === "pre" || phase === "anger") { st.hitsTaken = (st.hitsTaken || 0) + 1; count(st, "hitsTaken", 1); count(st, "damageTaken", d); } // 累計承受傷害（每位隊友被打一下算一次；推測）
  if (phase === "enemy" && st.team.hitCharge?.turns > 0) addCharge(st, u, st.team.hitCharge.per + (u.curse > 0 ? st.team.hitCharge.cursed : 0)); // 第八批：每遭到敵人的技能攻擊充填（詛咒中再加；推測）
  // 阻隔傷害兩種：EX-AS（純粹夢魔 L）每一下扣固定值（5-2 實戰 HP 對得上）；SS「使 N 以下的傷害失效」是門檻
  if (st.team.allyBlockTurns > 0 && phase === "enemy") d = st.team.allyBlockMode === "threshold" ? (d <= st.team.allyBlock ? 0 : d) : Math.max(0, d - st.team.allyBlock);
  const hp0 = u.hp;
  u.hp -= d;
  if (u.hp <= 0 && st.team.guts && st.team.guts.turns > 0 && !u.gutsUsed && (!st.team.guts.only || st.team.guts.only === u)) {
    u.gutsUsed = true; u.hp = maxHp(st, u) * st.team.guts.pct / 100;
    log(st, `　${u.name} 起死回生（${st.team.guts.pct}%）`);
  }
  if (u.hp <= 0 && (u.survive || []).some((f) => hp0 >= maxHp(st, u) * f.hpPct / 100 && (st.rules.surviveRoll ?? 1) < f.p)) { u.hp = 1; log(st, `　${u.name} 以 1 HP 存活`); } // 第十批：N% 機率存活（預設不存活：不靠運氣；推測：roll＝rules.surviveRoll，預設 0）
  if (u.hp <= 0) { u.hp = 0; u.dead = true; u.inL = false; log(st, `　★ ${u.name} 倒下（${why} ${fmt(d)}）`); }
  return d;
}

// ---------- 敵方行動 ----------
const curseMult = (e) => (e.curse?.turns > 0 ? 1 - e.curse.atkDown / 100 : 1);
function enemyAction(st, e, a, phase) {
  const tn = st.team.taunt, taunter = tn?.turns > 0 && !tn.owner.dead ? tn.owner : null; // 第九批：集中（嘲諷）＝敵方行動只打施放者，並累計承受次數
  if (taunter && phase === "enemy") taunter.tauntActs = (taunter.tauntActs || 0) + 1;
  const alive = taunter ? [taunter] : st.party.filter((u) => !u.dead);
  switch (a.type) {
    case "attackAll": case "pierceAttackAll": {
      const extra = a.perDead ? a.perDead * st.enemies.filter((o) => o.dead).length : 0;
      const raw = (a.dmg + extra) * curseMult(e);
      const ds = alive.map((u) => hurtAlly(st, u, raw, "enemy", `${e.pos}攻擊`, e));
      log(st, `　${e.pos}：全體 ${fmt(raw)} → 每人約 ${fmt(Math.max(...ds, 0))}`);
      // 物理反擊：待機中的隊友被打到就反擊攻擊者（倍率 100%＋效果值；推測）
      for (const u of alive) if (!u.dead && u.counter?.turns > 0 && !e.dead && !(u.counter.pierceOnly && a.type !== "pierceAttackAll")) {
        const d = hitEnemy(st, e, atkOf(st, u) * (100 + u.counter.eff + (a.type === "pierceAttackAll" ? u.counter.pierceEff || 0 : 0) + (u.counter.lowHp && condOK(st, u, { hpBelow: u.counter.lowHp.hpBelow }) ? u.counter.lowHp.eff : 0)) / 100 * advFor(st, u).dealt * u.dmgMult, u.attrs[0], "as", { phase: "enemy" });
        log(st, `　　${u.name} 反擊 ${e.pos} ${fmt(d)}`);
      }
      break;
    }
    case "steal": {
      // 咒印的攻擊力下降也算進偷竊（推測：ふて猫 5-1 用咒印扛偷竊）
      const g = st.team.stealGuard; st.team.stealGuard = null; // 盜取失效：一次性（第六批）
      const ds = alive.map((u) => (g && (g.self ? u === g.owner : whoMatch(u, g.who)) ? 0 : hurtAlly(st, u, a.dmg * curseMult(e), phase, `${e.pos}偷竊`)));
      log(st, `　${e.pos} 死亡時偷竊 ${fmt(a.dmg * curseMult(e))} → 最多 ${fmt(Math.max(...ds, 0))}`);
      break;
    }
    case "ratioAttack": alive.forEach((u) => { u.hp = Math.max(1, u.hp * (1 - a.pct / 100)); }); log(st, `　${e.pos}：割合 ${a.pct}%`); break;
    case "healAll": st.enemies.filter((o) => !o.dead).forEach((o) => { o.hp = Math.min(o.maxHp, o.hp + o.maxHp * a.pct / 100); }); log(st, `　${e.pos}：敵全體回復 ${a.pct}%`); break;
    case "healSelf": e.hp = Math.min(e.maxHp, e.hp + e.maxHp * a.pct / 100); break;
    case "reviveAll": st.enemies.filter((o) => o.dead).forEach((o) => { o.dead = false; o.hp = o.maxHp * a.pct / 100; o.revived = true; o.angry = false; o.actIdx = 0; initEnemyBuffs(o); }); log(st, `　${e.pos}：全體復活`); break;
    case "barrier": {
      const targets = a.target === "self" ? [e] : st.enemies.filter((o) => !o.dead && (!a.targets || a.targets.includes(o.pos)));
      // shared：全體共用一個屬性多重結界，打破了對任一敵人都能造成傷害（實測：5-1 第 2 戰，玩家說明）
      const one = Object.fromEntries(["火", "水", "雷", "光", "闇", "無"].map((at) => [at, { mode: a.mode, value: a.value }]));
      for (const o of targets) for (const at of Object.keys(one)) o.barrier[at] = a.shared ? one[at] : { ...one[at] };
      break;
    }
    case "ironwall": (a.targets ? st.enemies.filter((o) => a.targets.includes(o.pos)) : [e]).forEach((o) => { o.ironwall = true; }); break;
    case "damageBlock": e.block = a.value; break;
    case "reflect": e.reflect = true; break;
    case "hpUp": e.baseHp = e.maxHp; e.maxHp += a.value; e.hp += a.value; break;
    case "ssTaken": st.enemies.forEach((o) => { o.ssTaken = a.mult; o.asTaken = a.asMult ?? o.asTaken; }); break;
    case "chargeAllies": alive.filter((u) => !a.attrs || u.attrs.some((x) => a.attrs.includes(x))).forEach((u) => addCharge(st, u, a.value, "怒的加速")); log(st, `　${e.pos}：給我方加速 +${a.value}`); break;
    case "skillDischarge": alive.forEach((u) => { if (!u.immune.has("skillDischarge") && !(st.team.dischargeGuard > 0) && !(st.team.ailmentGuard > 0)) { u.charge = 0; u.inL = false; } }); log(st, `　${e.pos}：技能放電（有免疫潛能的不受影響）`); break;
    case "curse":
      if (st.team.ailmentGuard > 0) { log(st, `　${e.pos}：詛咒（被異常狀態失效擋下）`); break; }
      st.team.limitBreak = 0; st.team.adversity = 0; st.team.panelSpecial = null;
      alive.forEach((u) => { u.statUp = { hp: u.curseKeep?.hp ? u.statUp.hp : 0, atk: u.curseKeep?.atk ? u.statUp.atk : 0 }; u.curse = a.statDown; u.hp = Math.min(u.hp, maxHp(st, u)); });
      log(st, `　★ ${e.pos}：詛咒！我方全效果解除、攻擊／HP −${fmt(a.statDown)}`); break;
    case "allyPoison": alive.forEach((u) => { if (!u.immune.has("poison") && !(st.team.ailmentGuard > 0)) u.poison = a.value; }); break;
    case "note": break;
    default: unsupported(st, `敵方行動 ${a.type}${a.text ? "（" + a.text + "）" : ""}`);
  }
}
// 敵人的狀態（特效傷害加成用）：中毒／屬性弱化／咒印／阻隔傷害 讀引擎狀態；其餘（盜取／屬性免疫／挑釁／延遲／提升能力數值）讀敵人設定的 states，預設都沒有（第七批）
function enemyHas(e, s) {
  if (s === "中毒") return e.poison > 0;
  if (s === "屬性弱化") return Object.values(e.weakenTurns || {}).some((t) => t > 0);
  if (s === "咒印") return e.curse?.turns > 0; // 推測：咒印＝敵方攻擊力下降的 curse 狀態
  if (s === "阻隔傷害") return e.block > 0;
  return !!e.states?.includes(s);
}
function initEnemyBuffs(e) { e.curse = null; e.barrier = {}; e.ironwall = false; e.block = 0; e.weaken = {}; }

export function startBattle(st, battleDef, idx) {
  st.battle = idx; st.turn = 0; st.ssUsedInBattle = 0;
  st.enemies = battleDef.enemies.map((d) => ({
    ...d, maxHp: d.hp, baseHp: d.hp, hp: d.hp, dead: false, angry: false, actIdx: 0,
    barrier: {}, ironwall: false, block: 0, weaken: {}, weakenTurns: {}, ssTaken: 1, asTaken: 1, reflect: false,
  }));
  for (const u of st.party) for (const c of u.crystals) if (c.releasedThisBattle) { c.active = true; c.releasedThisBattle = false; }
  log(st, `== 第 ${idx} 戰：${battleDef.name || ""} ==`);
  // 第十批：進入頭目戰時（開場有 boss 的戰鬥）：潛能／結晶的 onBossEnter（部分任務中無效的限制不模擬）
  if (st.enemies.some((e) => e.boss)) for (const u of st.party) for (const f of [...openPots(u.card, u.spec), ...u.crystals.filter((c) => c.active)].flatMap((p) => p.fx)) if (f.type === "onBossEnter") for (const g of f.fx) { ssEffect(st, u, g, ctxOf(st, u), {}); log(st, `　${u.name} 頭目戰開場：${g.type}`); }
  for (const e of st.enemies) for (const a of e.preemptive || []) enemyAction(st, e, a, "pre");
}

function enemyTurn(st) {
  for (const e of st.enemies) {
    if (e.dead) continue;
    if (e.revived) { e.revived = false; continue; } // 被復活的當回合不行動（實測）
    if (e.delay > 0) { e.delay--; log(st, `　${e.pos} 延遲中，不行動`); continue; }
    const cyc = e.angry ? e.anger.cycle : e.cycle;
    if (!cyc || !cyc.length) continue;
    const from = (e.angry ? e.anger.repeatFrom : e.repeatFrom) ?? 0;
    const i = e.actIdx < cyc.length ? e.actIdx : from + ((e.actIdx - from) % (cyc.length - from));
    for (const a of cyc[i]) enemyAction(st, e, a, "enemy");
    e.actIdx++;
    afterDamage(st, "enemy");
  }
  for (const u of st.party) if (!u.dead && u.poison) { if (st.team.poisonHeal?.turns > 0) u.hp += u.poison * st.team.poisonHeal.mult; u.hp -= u.poison; if (u.hp <= 0) { u.hp = 0; u.dead = true; log(st, `　★ ${u.name} 毒死`); } }
}

// ---------- 充能與傳奇型態 ----------
function exMet(st, u) {
  const c = u.card.lCondition;
  if (!c) return true; // 維基沒寫條件：只看 SS2 充能
  const one = (x) => (x.type === "answers" && st.answers >= x.n) || (x.type === "chain" && st.chain >= x.n) || (x.type === "colorsAnswered" && (st.maxColors || 0) >= x.n);
  return c.any ? c.any.some(one) : one(c);
}
function addCharge(st, u, n) { if (!u.dead && !(u.accum?.turns > 0 && !st.baseChargeNow)) u.charge = Math.min(maxCd(u), u.charge + n); } // 第十二批：領域「答對累積次數」期間只吃答對的累積，其他技能充填失效
// defer：只切換成 L（這一題就用 AS2），進 L 時的效果（神雷）先排隊，AS 結算完再 flushL
function checkL(st, when, defer = false) {
  for (const u of st.party) {
    if (u.dead || u.inL || !u.card.ss2 || !u.card.lPotentials) continue;
    if (u.charge >= ssCd(u, u.card.ss2) && exMet(st, u)) {
      u.inL = true;
      count(st, "lCount", 1);
      exStart(st, u);
      log(st, `　${u.name} 進入傳奇型態（${when}）`);
      if (defer) { (st.pendingL ||= []).push(u); continue; }
      onLEnter(st, u, when);
    }
  }
}
// EX-AS：達成條件（進 L）的那一題就生效（美幌 L 實戰：進 L 那題 AS2 已是全體化）；SS 句型的效果在這時套用一次
function exStart(st, u) {
  const ex = u.card.ex;
  if (!ex?.fx?.length) return;
  u.exLeft = ex.turns === "L" ? Infinity : ex.turns;
  log(st, `　　${u.name} EX-AS 發動（${ex.turns === "L" ? "L 中有效" : ex.turns + " 回合"}）`);
  for (const f of ex.fx) if (f.exOnce) ssEffect(st, u, f, ctxOf(st, u), {});
}
// 同一題一起進 L 的神雷全部打完才判定怒（5-1 第 2 戰實測：兩發神雷收掉上二，右上的詛咒沒發動）
function flushL(st, when) { const q = st.pendingL || []; st.pendingL = []; for (const u of q) if (!u.dead) onLEnter(st, u, when, true); if (q.length) afterDamage(st, when); }
function onLEnter(st, u, when, batch = false) {
  {
    {
      for (const f of [...u.card.lPotentials.flatMap((p) => p.fx), ...u.crystals.filter((c) => c.active).flatMap((c) => c.fx)]) if (f.type === "onLEnter") {
        for (const g of f.fx) {
          if (g.noEx && u.exLeft > 0) continue; // 第十批：使用 EX-AS 時無效
          if (g.type !== "fixedDamage") { ssEffect(st, u, g, ctxOf(st, u), { wasLB: false, totalBefore: enemyTotal(st), ss: { fx: [g] }, lWhen: when }); continue; } // 第六批：進入傳奇型態時的其他效果（回復、減傷、傷害失效、延遲、弱化）直接當 SS 效果執行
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

// 傳奇型態中才有效的 fx（L 潛能、結晶、潛能）
function lFxOf(u) { return u.inL ? [...(u.card.lPotentials || []).flatMap((p) => p.fx), ...openPots(u.card, u.spec).flatMap((p) => p.fx), ...u.crystals.filter((c) => c.active).flatMap((c) => c.fx)] : []; }
// 刻印：開場有強敵（boss／strong）時第 1 回合、每場第 5 回合開始時發動一次（推測）；金剛／會心記在 u.inscr，反擊直接給 counter
function fireInscriptions(st) {
  if (!(st.turn === 5 || (st.turn === 1 && st.enemies.some((e) => !e.dead && (e.boss || e.strong))))) return;
  for (const u of st.party) if (!u.dead) for (const f of u.inscriptions || []) {
    const tg = f.races ? st.party.find((x) => !x.dead && f.races.includes(x.card.race)) : u;
    if (!tg) continue;
    if (f.kind === "反擊") tg.counter = { turns: f.turns, eff: f.eff }; else { (tg.inscr ||= {})[f.kind] = f.turns; if (f.kind === "會心") tg.critRate = 1; }
    log(st, `　${tg.name} 刻印「${f.kind}」${f.turns} 回合`);
  }
}
// 紋章：打倒張數越多越高（推測：線性，達 n 張滿）
function killBonus(st, u, kind) { return (u.killScale || []).reduce((a, f) => a + (f[kind] || 0) * Math.min(1, (st.kills || 0) / f.n), 0); }
// ---------- SS ----------
function ctxOf(st, u) { return { attrCount: attrCount(st), crystals: u.crystals.filter((c) => c.active).length, chain: st.chain, ssUsed: st.ssUsedTotal || 0, hitsTaken: st.hitsTaken || 0, asHits: st.counters?.asHits || 0, enemyHp: enemyTotal(st), ctr: (k) => ctrOf(st, k) }; }
// 累計數字：cat:A|B＝回答 A、B 類別題目的次數合計（答題指令帶 cat；推測：沒帶就當 0 次）；其餘讀 st.counters
function ctrOf(st, k) { if (k.startsWith("cat:")) return k.slice(4).split("|").reduce((a, c) => a + (st.counters?.["cat:" + c] || 0), 0); return k === "ssUsed" ? st.ssUsedTotal || 0 : k === "hitsTaken" ? st.hitsTaken || 0 : st.counters?.[k] || 0; }

function useSS(st, u, want) {
  const ready = (ss) => ss && u.charge >= ssCd(u, ss);
  let ss = want === 1 ? u.card.ss1 : want === 2 ? u.card.ss2 : ready(u.card.ss2) ? u.card.ss2 : u.card.ss1;
  if (u.sealed > 0) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 封印中，不能放 SS`); return; }
  if (!ready(ss)) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的 ${ss?.name || "SS"} 還沒好（充能 ${u.charge}/${ssCd(u, ss)}）`); log(st, `　✗ ${u.name} SS 還沒好`); return; }
  const ql = ss.fx.find((g) => g.questLimit) && { max: ss.fx.find((g) => g.questLimit).questLimit }; // 第十二批：「於一次任務中僅限 N 次」＝整個任務（跨戰鬥）最多放 N 次
  if (ql) { u.questUses ||= new Map(); if ((u.questUses.get(ss) || 0) >= ql.max) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的 ${ss.name} 一次任務只能用 ${ql.max} 次，已用完`); log(st, `　✗ ${u.name} SS 次數用完`); return; } u.questUses.set(ss, (u.questUses.get(ss) || 0) + 1); }
  if (ss.parse && ss.parse.status !== "full") st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的 ${ss.name} 只有部分建模${ss.parse.rest ? "（沒算到：" + ss.parse.rest + "）" : ""}`);
  const wasLB = st.team.limitBreak > 0;
  const totalBefore = enemyTotal(st);
  u.charge = Math.min(u.quick2, maxCd(u)); u.inL = false; // 快速技能（第二次起）：放完後充能從 quick2 開始
  st.ssUsedInBattle++;
  st.ssUsedTotal = (st.ssUsedTotal || 0) + 1 + (st.team.ssPlus > 0 ? st.team.ssPlusBy || 1 : 0);
  log(st, `　${u.name}：${ss.name}`);
  const ctx = ctxOf(st, u);
  // 秘技結晶：SS 類型對得上就加效果值（類型名去掉「(全體)」「(單體)」後比對）
  const cfx = [...u.crystals.filter((c) => c.active).flatMap((c) => c.fx),
    // 隊友的特殊技能「X」…（team：隊友施放也加成；「裝備此結晶之精靈的主屬性」看裝備者）
    ...st.party.filter((o) => o !== u && !o.dead).flatMap((o) => o.crystals.filter((c) => c.active).flatMap((c) => c.fx.filter((g) => g.type === "ssBoost" && g.team).map((g) => ({ ...g, team: false, value: g.mainAttrs?.includes(o.attrs[0]) ? g.mainValue : g.value, mainAttrs: undefined }))))];
  const mine = (g) => g.skills.some((k) => ssBase(k) === ssBase(ss.type));
  // special：加在特效傷害的效果值；mainAttrs：主屬性符合時改用 mainValue（推測：取代）
  const sb = (special) => cfx.filter((g) => g.type === "ssBoost" && !g.field && !!g.special === special && mine(g)).reduce((a, g) => a + (g.mainAttrs?.includes(u.attrs[0]) ? g.mainValue : g.slotAt === u.slot ? g.slotValue : g.value), 0); // slotAt：隊伍位置（從左數第 N 位）時改用 slotValue（第七批；推測：取代）
  const boost = sb(false), spBoost = sb(true);
  const fld = (name) => cfx.filter((g) => g.type === "ssBoost" && g.field === name && mine(g)).reduce((a, g) => a + (g.mainAttrs?.includes(u.attrs[0]) ? g.mainValue : g.value), 0); // poison：毒每回合傷害；dot：持續傷害效果值
  const tb = cfx.filter((g) => g.type === "ssTurns" && mine(g)).reduce((a, g) => a + (g.mainAttrs?.includes(u.attrs[0]) ? g.mainValue : g.value), 0); // 結晶：持續回合數 +N
  if (boost || spBoost) log(st, `　　秘技結晶：效果值 +${boost + spBoost}`);
  const fxs = ss.fx.map((f) => {
    let g = f;
    if (f.type === "damage" && typeof f.pct === "number" && f.target !== "neighbors" && killBonus(st, u, "ss")) g = { ...g, pct: g.pct + killBonus(st, u, "ss") }; // 第十批：紋章（攻擊特殊技能：單體／全體攻擊）
    if (boost && typeof f.pct === "number") g = { ...g, pct: g.pct + boost };
    if (boost && f.type === "atkBuff" && typeof f.value === "number") g = { ...g, value: f.value + boost }; // 強化傷害系的攻擊提升效果值
    if (f.type === "enemyPoison" && fld("poison")) g = { ...g, value: f.value + fld("poison") };
    if (f.type === "dot" && fld("dot")) g = { ...g, pct: f.pct + fld("dot") };
    // 結晶欄位加成：cap＝各種「上限值」；perAlive＝精靈數×N；selfPct＝自傷 %；ratio＝比例削減；weaken＝弱化效果值
    if (fld("cap")) { const v = fld("cap"); g = { ...g, ...(g.cap != null ? { cap: g.cap + v } : {}), ...(g.extraByAttrs != null ? { extraByAttrs: g.extraByAttrs + v } : {}), ...(g.extraByPure ? { extraByPure: { ...g.extraByPure, max: g.extraByPure.max + v } } : {}), ...(g.byCounter ? { byCounter: g.byCounter.map((x) => ({ ...x, max: x.max + v })) } : {}), ...(g.consumeAnswers ? { consumeAnswers: { ...g.consumeAnswers, max: g.consumeAnswers.max + v } } : {}) }; }
    // 第七批：其他欄位（查表見 potfx.js 的 FIELDS）：mult＝AS 倍率強化的倍率、stat＝強化攻擊力與HP的效果值、hits＝連擊數
    if (f.type === "asMult" && fld("mult")) g = { ...g, max: g.max + fld("mult") };
    if (f.type === "statUp" && fld("stat")) g = g.value != null ? { ...g, value: g.value + fld("stat") } : { ...g, ...(g.atk ? { atk: g.atk + fld("stat") } : {}), ...(g.hp ? { hp: g.hp + fld("stat") } : {}) };
    // 第十批：統一大魔術的主／複屬性效果值（caps）、炸裂大魔術本體／鄰近、反動大魔術的封印延長
    if (f.extraByUnify && (fld("unifyMain") || fld("unifySub"))) g = { ...g, extraByUnify: { ...g.extraByUnify, caps: [g.extraByUnify.caps[0] + fld("unifyMain"), g.extraByUnify.caps[1] + fld("unifySub")] } };
    if (f.type === "asExtra" && fld("asEff")) g = { ...g, eff: (f.eff || 0) + fld("asEff") }; // 賦予雙重AS 的追加效果
    if (f.type === "allyBlock" && fld("block")) g = { ...g, value: f.value + fld("block") };
    if (f.type === "damage" && f.target !== "neighbors" && fld("mainOnly")) g = { ...g, pct: g.pct + fld("mainOnly") };
    if (f.type === "damage" && f.target === "neighbors" && fld("nbr")) g = { ...g, pct: g.pct + fld("nbr") };
    if (f.type === "selfSeal" && fld("seal")) g = { ...g, turns: f.turns + fld("seal") };
    if (f.type === "damage" && fld("hits")) g = { ...g, hits: (g.hits || 1) + fld("hits") };
    if (f.type === "damage" && f.perAlive && fld("perAlive")) g = { ...g, perAlive: f.perAlive + fld("perAlive") };
    if (f.type === "selfDamagePct" && fld("selfPct")) g = { ...g, pct: f.pct + fld("selfPct") };
    if (f.type === "ratioDamage" && fld("ratio")) g = { ...g, pct: f.pct + fld("ratio") };
    if (f.type === "attrWeaken" && fld("weaken") && typeof f.value === "number") g = { ...g, value: f.value + fld("weaken") };
    if (spBoost && f.special && typeof f.special.eff === "number") g = { ...g, special: { ...f.special, eff: f.special.eff + spBoost } };
    if (tb && typeof f.turns === "number" && f.type !== "chargeUp") g = { ...g, turns: Math.max(1, f.turns + tb) };
    return g;
  });
  if (u.curseProof?.some((g) => g.skills.some((k) => ssBase(k) === ssBase(ss.type))) && ss.fx.some((g) => g.type === "statUp")) u.curseKeep = { hp: true, atk: true }; // 第十批：不會因詛咒解除（推測：整個 statUp 保留）
  const ssx = tb ? { ...ss, fx: fxs } : ss;
  const dead0 = st.enemies.filter((e) => e.dead).length;
  for (const f of fxs) ssEffect(st, u, f, ctx, { wasLB, totalBefore, ss: ssx });
  for (const g of cfx) if (g.type === "ssExtra" && mine(g)) for (const x of g.fx) ssEffect(st, u, x, ctx, { wasLB, totalBefore, ss: ssx }); // 第十批：SS 追加效果（強化精靈＋回復／攻擊提升…）
  const lhr = ss.fx.find((g) => g.lastHitReserve); // 第十二批：以此技能擊倒敵人 → 可使用次數 +1／隻（可保留的額外次數上限 lastHitReserve）
  if (lhr && u.questUses) { const k = st.enemies.filter((e) => e.dead).length - dead0; if (k > 0) { u.questUses.set(ss, Math.max(-lhr.lastHitReserve, (u.questUses.get(ss) || 0) - k)); log(st, `　　最後一擊 ${k} 隻 → 可使用次數 +${k}`); } }
  for (const f of ss.fx) if (f.type === "chargePerKill") { // 逆襲大魔術：依這次的擊殺數給全體隊友充填
    const kills = Math.min(f.max, st.enemies.filter((e) => e.dead).length - dead0);
    if (kills > 0) { st.party.filter((x) => !x.dead && (!f.selfOnly || x === u)).forEach((x) => addCharge(st, x, f.value * kills)); log(st, `　　擊殺 ${kills} 隻 → 全員充能 +${f.value * kills}`); }
  }
  if (ss.fx.some((g) => g.type === "damage" || g.type === "multiAttrDamage")) for (const x of st.party) if (x !== u) x.otherAtkSS = (x.otherAtkSS || 0) + 1; // 攻擊特殊技能：其他隊友的「效果值下降」計次
  if (ss.fx.some((g) => g.type === "damage" && g.decay)) u.otherAtkSS = 0; // 自己施放後恢復
  if (ss.cdGrows) u.k = Math.min(ss.cdMax, (u.k ?? ss.cd) + 1);
  if (!ss.fx.some((g) => g.type === "copySkill")) st.lastSS = { u, ss }; // 給「技能複製」用
  afterDamage(st, "ss");
  for (const e of st.enemies) checkAnger(st, e); // 「本戰第 N 次 SS」
  if (st.rules.lCheckInSS) checkL(st, "SS 階段");
}

// 第十二批（推測）：連結的問題視為答對。有效果值者每回合在答題時加到盤面（攻擊提升／減傷／充填／連鎖）；沒有任何效果值者＝多連結的問題各多算一次答對（連鎖 +N−1）
function addLink(st, f) {
  // shortcut: 依能力數值多連結一個（countAlt）不判斷，取基本連結數
  (st.team.links ||= []).push({ atk: f.atk || 0, reduce: f.reduce || 0, charge: f.charge || 0, extra: f.extra, perCount: f.perCount, chain: f.chain ?? (f.atk == null && f.reduce == null && !f.charge ? (f.count || 1) - 1 : 0), turns: f.turns });
}
const STATUS_ICON_FX = new Set(["atkBuff", "teamReduce", "regen", "guts", "chainOnHit", "teamBlock", "asBoostBuff", "timeBuff", "drainBuff"]);
// 第九批：「上限值提升為／至」＝依序評估條件，成立就換掉上限（後面的覆蓋前面；推測）。attr：只換該屬性那一格
function applyCapRaise(st, u, f) {
  const g = { ...f }; if (g.extraByUnify) g.extraByUnify = { ...g.extraByUnify, caps: [...g.extraByUnify.caps] };
  for (const r of f.capRaise) {
    if (!condOK(st, u, r.cond)) continue;
    if (r.cond?.consumeChain) st.chain -= r.cond.consumeChain;
    const [v, w] = r.vals;
    if (g.extraByUnify) { const i = r.attr ? [...r.attr].map((a) => (f.attrs || []).indexOf(a)).filter((x) => x >= 0) : g.extraByUnify.caps.map((_, k) => k); i.forEach((k, j) => { g.extraByUnify.caps[k] = r.vals[r.attr ? 0 : j] ?? v; }); }
    else if (g.extraByPure) g.extraByPure = { ...g.extraByPure, max: v, alt: undefined };
    else if (g.extraByAttrs != null) g.extraByAttrs = v;
    else if (g.type === "asMult") g.max = v;
    else if (g.type === "statUp") { if (g.atk === f.cap) g.atk = v; if (g.hp === f.cap) g.hp = v; g.cap = v; } // 能力數值上限＝攻擊力＆HP 的最大值：一起提高
    else if (g.perWho) g.perWho = { ...g.perWho, caps: r.vals };
    else if (g.consumeAnswers) g.consumeAnswers = { ...g.consumeAnswers, max: v };
    else if (g.consumeAllChain) g.consumeAllChain = { ...g.consumeAllChain, max: v };
    else if (g.gaugeSum) g.gaugeSum = { ...g.gaugeSum, max: v, alt: undefined };
    else if (g.byCounter) g.byCounter = g.byCounter.map((b, k) => ({ ...b, max: r.vals[k] ?? v, alt: undefined }));
    else if (g.perCap != null) g.perCap = r.vals;
  }
  return g;
}
function ssEffect(st, u, f, ctx, meta) {
  if (f.capRaise) f = applyCapRaise(st, u, f);
  if (f.cond && !condOK(st, u, f.cond)) return; // 例：「HP100%時消耗全體隊友MAXHP」
  if (f.cond?.consumeChain) st.chain -= f.cond.consumeChain; // 「消耗N連鎖時又再…」：條件成立才真的扣
  if (STATUS_ICON_FX.has(f.type)) count(st, "statusIcons", st.party.filter((x) => !x.dead).length); // 「隊友獲得狀態圖示的次數」：每個限時強化效果 × 全體活著的隊友（推測）
  const alive = targetsOf(st);
  const R = st.rules.rand;
  switch (f.type) {
    case "limitBreak":
      st.team.limitBreak = f.turns;
      if (!meta.wasLB) addCharge(st, u, f.selfChargeIfNot);
      break;
    case "statUp": {
      // 兩種寫法：融強式 {value, cap}（突破極限時上限 ×2）；其他 {atk, hp, scale, per, cap}（依精靈數／屬性數放大）
      const targets = f.self ? [u] : st.party.filter((x) => !x.dead && matches(st, f.filter, x) && whoMatch(x, f.who));
      const k = scaleOf(st, f);
      const cnt = f.scale === "perEX" ? st.party.filter((x) => !x.dead && x.card.ex).length : f.scale === "perCount" ? countWho(st, f.who) : f.scale === "perL" ? st.party.filter((x) => !x.dead && x.inL).length : 0; // perL：處於傳奇型態的精靈數
      let addA, addH;
      if (f.value != null) { addA = addH = f.value + extraSum(st, u, f.extra, "value"); } // 第八批：extra（詛咒時加成）
      else if (f.per != null) { addA = addH = Math.min(f.cap ?? Infinity, f.per * Math.min(5, cnt)); if (f.atkOnly) addH = 0; }
      else { addA = (f.atk || 0) * k; addH = (f.hp || 0) * k; if (f.leaderPlus && u.slot === 0) { addA += f.leaderPlus.atk; addH += f.leaderPlus.hp; } } // 第八批：leaderPlus＝施放者是隊長再加（不縮放；推測）
      if (f.only === "hp") addA = 0; else if (f.only === "atk") addH = 0; // 第八批：只提升 HP／只提升攻擊力
      const cap = f.value != null && st.team.limitBreak > 0 ? f.cap * 2 : f.cap ?? Infinity;
      // 有寫上限的（融強式、per）會累加到上限；只依屬性／精靈數放大的不疊加，再放取大（2026-12-10 初心者之塔 6 實測）
      const stacks = f.value != null || f.per != null || f.cap != null;
      targets.forEach((x) => {
        const before = maxHp(st, x);
        x.statUp = stacks
          ? { hp: Math.min(cap, x.statUp.hp + addH), atk: Math.min(cap, x.statUp.atk + addA) }
          : { hp: Math.max(x.statUp.hp, addH), atk: Math.max(x.statUp.atk, addA) };
        // 不疊加時 HP 仍 +效果值（塔 6 再放＝全員補滿）；一律夾上限（塔 2：施放者離開 L、上限先變小）
        const gain = stacks ? maxHp(st, x) - before : addH;
        x.hp = Math.min(maxHp(st, x), Math.max(1, x.hp + gain));
      });
      if (!meta.wasLB && f.selfChargeIfNotLB) addCharge(st, u, f.selfChargeIfNotLB);
      log(st, `　　能力提升（${targets.map((x) => x.name).join("、") || "無對象"}）攻 +${fmt(addA)}／HP +${fmt(addH)}`);
      break;
    }
    case "adversity": st.team.adversity = f.turns; break;
    case "reservePanels": st.team.reserve = f.turns; if (!f.needAttrs || ctx.attrCount >= f.needAttrs) addCharge(st, u, f.selfCharge || 0); break;
    case "panelSpecial": st.team.panelSpecial = { ...f }; break;
    case "panelLink": addLink(st, f); break; // 第十二批：見 addLink
    case "ssCountPlus": st.team.ssPlus = Math.max(st.team.ssPlus || 0, f.turns); st.team.ssPlusBy = Math.max(st.team.ssPlusBy || 1, f.by || 1); break; /* by：+N（第十批） */ // 特殊技能使用次數+1（推測：期間每次 SS 讓「使用 SS 次數」多算 1，影響依使用次數加重的技能）
    case "damage": {
      // 「在回合結束後給予…傷害」：整個效果延到敵方行動後再結算（連鎖消耗也在那時）
      if (f.atTurnEnd && !meta.deferred) { (st.team.endSS ||= []).push({ u, f }); log(st, `　　${u.name}：回合結束後再結算傷害`); break; }
      // 基本倍率：死中（少的 HP）／依結晶數／一般效果值；條件替代值（詛咒時、隊長時）；條件加成；融合／純屬性加重
      let pct = f.pct?.missingHp ? Math.max(1, Math.min(f.pct.missingHp, maxHp(st, u) - u.hp)) : f.pct?.byConsume ? consumePick(st, f.pct.byConsume) : pick(f.pct, ctx);
      if (f.alt && condOK(st, u, f.alt.cond)) pct = f.alt.pct;
      pct += extraSum(st, u, f.extra, "value");
      if (f.extraByAttrs) pct += f.extraByAttrs * tier(ATTR_SCALE, ctx.attrCount);
      if (f.extraByPure) pct += (f.extraByPure.alt && condOK(st, u, f.extraByPure.alt.cond) ? f.extraByPure.alt.max : f.extraByPure.max) * tier(ATTR_SCALE, st.party.filter((x) => !x.dead && x.attrs.length === 1 && x.attrs[0] === f.extraByPure.attr).length);
      if (f.perAttr) pct += f.perAttr * Math.min(5, ctx.attrCount); // 隊伍持有的屬性越多每種 +N（推測）
      if (f.perCount) pct += perCountSum(st, f.perCount); // 第六批：隊伍中某類精靈越多每隻 +N，最多 5（推測：同 AS）
      if (f.byNeighbor) { const k = [st.party[u.slot - 1], st.party[u.slot + 1]].filter((x) => x && !x.dead && x.attrs[0] === u.attrs[0]).length; if (k) pct += f.byNeighbor[Math.min(k, 2) - 1]; } // 鄰近同屬性隊友：1 名／2 名的總加成（推測：同主屬性）
      if (f.gaugeSum) { // 第九批：計量表由多種累計加總（每達一次 +N），到 cap 滿；上限值隨某類精靈數再提升（推測：每隻 +per，最多 5）
        const g = f.gaugeSum, lv = g.parts.reduce((a, p) => a + p.per * (st.counters?.[p.counter] || 0), 0);
        const mx = (g.alt && condOK(st, u, g.alt.cond) ? g.alt.max : g.max) + (g.maxPer ? g.maxPer.per * Math.min(5, countWho(st, g.maxPer.who)) : 0);
        pct += mx * Math.min(1, lv / g.cap);
      }
      if (f.gauge) { const g = f.gauge, a = st.counters?.["hit_" + g.attr] || 0, o = (st.counters?.hitAll || 0) - a; pct += g.max * Math.min(1, Math.max(0, g.per * a - g.other * o) / g.cap); } // 計量表：推測＝本屬性命中數×每次值−其他屬性命中數×扣除值（不照時序夾 0）
      if (f.perAlive) pct += f.perAlive * st.party.filter((x) => !x.dead).length;                     // 犧牲魔術：精靈數×N
      for (const b of f.gaugeSum ? [] : f.byCounter || []) pct += (b.alt && condOK(st, u, b.alt.cond) ? b.alt.max : b.max) * Math.min(1, (st.counters?.[b.counter] || 0) / b.cap); // 依任務累計數字（線性；推測）；alt：N 連鎖以上時上限改值
      if (f.perColor) pct += f.perColor * (ctx.colors ?? attrCount(st)); // 消耗問題類型：每種屬性給一份（推測：SS 當下盤面顏色未知，用隊伍屬性種類數）
      if (f.consumeAnswers) { // 消耗隊友的全部回答正確數（推測：＝其他隊友目前的 SS 充能數，上限 cap；扣光）
        const got = Math.min(f.consumeAnswers.cap, sum(st.party.filter((x) => !x.dead && x !== u).map((x) => x.charge)));
        st.party.forEach((x) => { if (x !== u) x.charge = 0; });
        count(st, "answersConsumed", got);
        pct += f.consumeAnswers.max * got / f.consumeAnswers.cap;
      }
      let chainHits = 0;
      if (f.chainScale) { // 消耗 1 連鎖＝攻擊次數 +1、效果值線性加到上限（推測：總效果值不隨次數倍增，與一般連擊一致）
        chainHits = Math.min(f.chainScale.n, Math.floor(Math.max(0, st.chain) / f.chainScale.unit)); st.chain -= chainHits * f.chainScale.unit;
        pct += Math.max(0, f.chainScale.max - pct) * chainHits / f.chainScale.n;
      }
      if (f.consumeAllChain) { pct += f.consumeAllChain.max * Math.min(1, st.chain / f.consumeAllChain.cap); st.chain = 0; }
      if (f.escalate) { u.escalate = (u.escalate ?? -1) + 1; pct *= f.escalate.mult ** Math.min(u.escalate, f.escalate.max); } // 激化：每用一次 ×N
      for (const b of u.ssBuff || []) pct += b.value; // 鄰近隊友給的「攻擊特殊技能效果值」提升
      if (f.decay) pct *= f.decay.factor ** Math.min(u.otherAtkSS || 0, f.decay.max); // 第八批：隊友每發動一次攻擊 SS 效果值 ×factor（最多 max 次）
      const leaveOne = f.leaveOneUnder && meta.totalBefore < f.leaveOneUnder;
      const attrs = (f.attrs || [f.attr]).map((a) => (a === "self" ? u.attrs[0] : a === "sub" ? u.attrs[1] : a)).filter(Boolean);
      const hits = (f.hits || 1) + chainHits, hitScale = f.hitsFast && st.rules.assumeFastAnswer ? (hits + f.hitsFast) / hits : 1; // 第十二批：越快追加 N 擊＝每擊同值，總傷害 ×(hits+N)/hits（推測）
      let reflOK = f.ignoreReflect !== false;
      if (!reflOK && f.reflectIf && condOK(st, u, f.reflectIf)) reflOK = true; // 第九批：「若處於複屬性封印／詛咒狀態則無視技能反彈」
      const gFull = f.gauge && (() => { const g = f.gauge, a = st.counters?.["hit_" + g.attr] || 0, o = (st.counters?.hitAll || 0) - a; return g.per * a - (g.otherAlt && condOK(st, u, g.otherAlt.cond) ? g.otherAlt.other : g.other) * o >= g.cap; })();
      const gp = gFull && f.gauge.pierce && (!f.gauge.pierce.cond || condOK(st, u, f.gauge.pierce.cond)) ? { pierceIronwall: f.gauge.pierce.kinds.includes("ironwall") || (f.gauge.pierce.extraIronwall || []).some((c0) => condOK(st, u, c0)), pierceBlock: f.gauge.pierce.kinds.includes("block"), pierceBarrier: f.gauge.pierce.kinds.includes("barrier") } : {}; // 計量表達上限：貫穿
      if (!reflOK && f.reflectChain && st.chain >= f.reflectChain && alive.some((e) => e.reflect)) { st.chain -= f.reflectChain; reflOK = true; } // 消耗 N 連鎖才無視技能反彈
      let targets = alive;
      if (f.target === "single") targets = [st.ssTarget && !st.ssTarget.dead ? st.ssTarget : alive[0]].filter(Boolean);
      if (f.target === "neighbors") { const i = st.enemies.indexOf(st.ssTarget || alive[0]); targets = [st.enemies[i - 1], st.enemies[i + 1]].filter((e) => e && !e.dead); }
      const kills0 = st.enemies.filter((e) => e.dead).length;
      const tot = new Map();
      for (const e of targets) {
        if (e.reflect && !reflOK) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的 SS 會被 ${e.pos} 反彈（沒有無視技能反彈）`); continue; }
        // 特效：對符合屬性的敵人 +效果值，且倍率另加 100（維基實測）
        const sp = f.special && (!f.special.fast || st.rules.assumeFastAnswer) && (f.special.except ? !f.special.attrs.includes(e.attr) : f.special.attrs.includes(e.attr)) ? pick(f.special.eff, ctx) : 0; // fast：平均回答時間越快才有（assumeFastAnswer）
        const p = pct + sp + (f.plus100 ? 100 : 0);
        attrs.forEach((at, ai) => {
          // 統一大魔術：每個屬性依「持有該屬性的隊友數」各自取上限的比例
          const pu = f.extraByUnify ? f.extraByUnify.caps[ai] * tier(UNIFY_SCALE, st.party.filter((x) => !x.dead && x.attrs.includes(at)).length) : 0;
          for (let h = 0; h < hits; h++) tot.set(e, (tot.get(e) || 0) + hitEnemy(st, e, atkOf(st, u) * (p + pu) * hitScale / 100 / hits * ssMult(st, u) * R * critOf(st), at, "ss", { leaveOne, ...gp, by: u }));
        });
      }
      if (f.chainPerKill) st.chain += f.chainPerKill * (st.enemies.filter((e) => e.dead).length - kills0);
      log(st, `　　${attrs.join("、")} ${fmt(pct)}%${hits > 1 ? `×${hits}連` : ""}：${[...tot].map(([e, d]) => e.pos + fmt(d)).join("、")}${leaveOne ? "（留 1 滴血）" : ""}`);
      break;
    }
    case "rotateDamage": { // 第十二批（推測）：打到的次數＝已答對題數（上限 max），屬性輪流；每擊 pct%
      const e = st.ssTarget && !st.ssTarget.dead ? st.ssTarget : alive[0]; if (!e) break;
      if (e.reflect && !f.ignoreReflect) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的 SS 會被 ${e.pos} 反彈（沒有無視技能反彈）`); break; }
      const k = Math.min(f.max, st.answers || 0); let tot = 0;
      for (let i = 0; i < k && !e.dead; i++) tot += hitEnemy(st, e, atkOf(st, u) * f.pct / 100 * ssMult(st, u) * st.rules.rand, f.attrs[i % f.attrs.length], "ss", { by: u });
      log(st, `　　輪流 ${f.attrs.join("、")} × ${k} 擊：${e.pos}${fmt(tot)}`); break;
    }
    case "multiAttrDamage": {
      const k = u.k ?? meta.ss.cd;
      const pctK = f.pctPerK * k + extraSum(st, u, f.extra, "value");
      const tot = new Map();
      for (const at of f.attrs) for (const e of alive) tot.set(e, (tot.get(e) || 0) + hitEnemy(st, e, atkOf(st, u) * pctK / 100 * ssMult(st, u) * R, at, "ss"));
      log(st, `　　k=${k}，每屬性 ${pctK}%：${[...tot].map(([e, d]) => e.pos + fmt(d)).join("、")}`);
      break;
    }
    case "ratioDamage": {
      let targets = f.target === "single" ? [st.ssTarget && !st.ssTarget.dead ? st.ssTarget : alive[0]].filter(Boolean) : alive;
      if (f.reflectChain && targets.some((e) => e.reflect)) { // 第十二批（推測）：消耗 N 連鎖才無視技能反彈；連鎖不夠就打不到有反彈的敵人
        if (st.chain >= f.reflectChain) st.chain -= f.reflectChain; else targets = targets.filter((e) => !e.reflect);
      }
      log(st, `　　比例削減 ${f.pct}%：${targets.map((e) => e.pos + fmt(hitEnemy(st, e, e.hp * f.pct / 100, "無", "fixed"))).join("、")}`);
      break;
    }
    case "enemyCurse": for (const e of alive) e.curse = { ...f }; log(st, `　　敵全體咒印：攻擊力 −${f.atkDown}%、回合結束 −${f.pct}%（下限 ${f.floor}%）× ${f.turns}`); break;
    case "enemyPoison": { const pv = pick(f.value, ctx); for (const e of f.target === "single" ? alive.slice(0, 1) : alive) { e.poison = pv; e.poisonTurns = f.turns; } log(st, `　　敵人中毒 ${fmt(pv)}／回合 × ${f.turns}`); break; }
    case "dot": (st.team.dots ||= []).push({ attr: f.attr, raw: atkOf(st, u) * (f.pct + 100) / 100 * ssMult(st, u), turns: f.turns }); log(st, `　　殘滅：之後 ${f.turns} 回合每回合 ${f.attr} ${f.pct + 100}%`); break;
    case "timedDamage": { const e = st.ssTarget && !st.ssTarget.dead ? st.ssTarget : alive[0]; if (e) (st.team.timed ||= []).push({ e, attr: f.attr, raw: atkOf(st, u) * (pick(f.pct, ctx) + extraSum(st, u, f.extra, "value")) / 100 * ssMult(st, u), after: f.after }); log(st, `　　時限：${f.after} 回合後打 ${e?.pos} ${pick(f.pct, ctx)}%`); break; }
    case "selfDamagePct": u.hp = Math.max(0, u.hp - maxHp(st, u) * f.pct / 100); if (u.hp <= 0) { u.dead = true; log(st, `　★ ${u.name} 犧牲倒下`); } break;
    case "selfDamageFlat": u.hp = Math.max(0, u.hp - f.value); if (u.hp <= 0) u.dead = true; break;
    case "teamDamagePct": st.party.filter((x) => !x.dead).forEach((x) => { x.hp = Math.max(0, x.hp - maxHp(st, x) * f.pct / 100); if (x.hp <= 0) x.dead = true; }); break;
    case "hpDrain": st.team.drain = { pct: f.pct, turns: Math.max(...((meta.ss?.fx || [f]).filter((g) => g.turns).map((g) => g.turns)), 1), who: f.self ? u : null }; break;
    case "chainDrain": st.team.chainDrain = { value: f.value, turns: Math.max(...((meta.ss?.fx || [f]).filter((g) => g.turns).map((g) => g.turns)), 1) }; break; // 每回合消耗 N 連鎖（回合結束時扣）
    case "chargeUp": if (f.skipIf && condOK(st, u, f.skipIf)) break; st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的 SS 要蓄力 ${f.turns} 回合（模擬器先當作立刻發動）`); break;
    case "chainAdd": st.chain += f.value; break;
    case "chainByTargets": { const k = alive.length; st.chain += f.list[Math.min(k, f.list.length) - 1] || 0; break; } // 一閃斬擊
    case "chainPerKill": break; // 由 damage 結算
    case "chargePerKill": break; // 由 useSS 結算
    case "heal": {
      const pct = (pick(f.pct, ctx) + extraSum(st, u, f.extra, "value") + perCountSum(st, f.perCount)) * advFor(st, u).heal; // 第八批：pct 可依累計次數分段
      (f.self ? [u] : st.party.filter((x) => !x.dead && attrMatch(f.filter, x) && (!f.others || x !== u))).forEach((x) => healUnit(st, x, maxHp(st, x) * (pct + (f.subBonus && subBonusOK(x, f.subBonus) ? f.subBonus.value * advFor(st, u).heal : 0)) / 100 + (f.flat || 0) * advFor(st, u).heal)); // 第八批：flat＝固定 HP、others＝不含施放者
      log(st, `　　回復 ${pct.toFixed(0)}%`);
      break;
    }
    // --- 機制類 ---
    case "asMult": { // AS 倍率強化：上限 R 倍，依同屬性精靈數取 1+(R−1)×比例
      const R = f.alt && condOK(st, u, f.alt.cond) ? f.alt.max : f.max;
      const mult = f.flat ? R : 1 + (R - 1) * tier(UNIFY_SCALE, countWho(st, f.who)); // flat：維基寫死倍率（不看同屬性數）
      (st.team.asMults ||= []).push({ who: f.who, mult, turns: f.turns, ...(f.self ? { owner: u } : {}) }); // 第九批：self＝只加給施放者
      log(st, `　　AS 倍率 ×${mult.toFixed(2)}（${f.turns} 回合）`);
      break;
    }
    case "asExtra": (st.team.asExtras ||= []).push({ who: f.who, owner: f.owner ? u : null, times: f.times, eff: f.eff || 0, turns: f.turns }); log(st, `　　AS 多發動 ${f.times} 次（${f.turns} 回合）`); break;
    case "counter": for (const x of f.team ? st.party.filter((y) => !y.dead) : [u]) x.counter = { turns: f.turns, eff: f.eff, pierceEff: f.pierceEff, pierceOnly: f.pierceOnly, lowHp: f.lowHp }; log(st, `　　${f.team ? "全體" : u.name} 反擊待機 ${f.turns} 回合`); break;
    case "timedKill": { const e = st.ssTarget && !st.ssTarget.dead ? st.ssTarget : alive[0]; for (const x of f.all ? alive : e ? [e] : []) (st.team.timed ||= []).push({ e: x, kill: true, after: f.after }); log(st, `　　虛無之瞳：${f.after} 回合後秒殺 ${e?.pos}${e?.boss ? "（Boss 無效）" : ""}`); break; }
    case "copySkill": {
      const lastSS = st.lastSS;
      if (!lastSS) { st.warnings.push(`第${st.battle}戰 T${st.turn}：${u.name} 的技能複製沒有可複製的 SS`); break; }
      log(st, `　　複製 ${lastSS.u.name} 的 ${lastSS.ss.name}`);
      for (const g of lastSS.ss.fx) if (g.type !== "copySkill") ssEffect(st, u, g, ctx, { ...meta, ss: lastSS.ss });
      break;
    }
    case "regen": (st.team.regens ||= []).push({ pct: f.pct + extraSum(st, u, f.extra, "value"), turns: f.turns, owner: f.selfOnly ? u : null }); break; // 可同時有多段（N連鎖時又再逐漸回復）
    case "chargeTeam": st.party.filter((x) => !x.dead && attrMatch(f.filter, x)).forEach((x) => addCharge(st, x, pick(f.value, ctx))); log(st, `　　充能 +${f.value}`); break;
    case "chargeSelf": addCharge(st, u, f.value); break;
    case "accumField": for (const x of st.party) if (!x.dead && whoMatch(x, f.who)) x.accum = { turns: f.turns, right: f.right, cats: f.cats, catRight: f.catRight }; log(st, `　　領域：答對累積 +${f.right}（${f.turns} 回合）`); break; // 推測：全部答對、不模擬答錯 −N
    case "chargeOne": { // 「使一位隊友縮短…」：可指定 → 給離 SS 最遠的隊友（推測的最佳用法）
      const x = st.party.filter((y) => !y.dead && y !== u).sort((p, q) => (maxCd(q) - q.charge) - (maxCd(p) - p.charge))[0];
      if (x) { addCharge(st, x, f.value); log(st, `　　${x.name} 充能 +${f.value}`); }
      break;
    }
    case "chargeNeighbors": [st.party[u.slot - 1], st.party[u.slot + 1]].filter(Boolean).forEach((x) => addCharge(st, x, f.value)); break;
    case "chainAdd": st.chain = Math.max(0, st.chain + f.value); break; // 每打倒 N 個：連鎖數 ±
    case "teamHealPct": alive0(st).forEach((x) => healUnit(st, x, maxHp(st, x) * f.pct / 100)); break; // 每打倒 N 個：隊友回復 N%HP
    case "atkBuff": {
      const v = (f.value + extraSum(st, u, f.extra, "value")) * scaleOf(st, f);
      // byCounter：累計數字線性推到上限；perEvent：每發生一次（最後一擊／解答給傷）加 per、上限 cap——都在使用時才算（推測）
      (st.team.buffs ||= []).push({ value: v, turns: f.turns, filter: f.filter, who: f.who, owner: f.self ? u : null, subBonus: f.subBonus, raceBonus: f.raceBonus, byCounter: f.byCounter, perCount: f.perCount, perEvent: (f.perEvent || []).map((p) => ({ ...p, base: st.counters?.[p.counter] || 0 })) });
      log(st, `　　攻擊提升 +${fmt(v)}（${f.turns} 回合）`);
      break;
    }
    case "teamReduce": if (f.extend) { const r = (st.team.reduces || []).at(-1); if (r) r.turns += f.extend; break; } (st.team.reduces ||= []).push({ value: pick(f.value, ctx), turns: f.turns, attrs: f.attrs, owner: f.selfOnly ? u : null }); log(st, `　　減傷 ${f.value}%（${f.turns} 回合）`); break;
    case "allyBlock": st.team.allyBlock = pick(f.value, ctx); st.team.allyBlockTurns = f.turns; st.team.allyBlockMode = f.mode || "threshold"; break;
    case "timeBuff": st.team.timeBuff = { turns: f.turns, tiers: f.tiers, cost: f.cost }; break; // 依回答時間（rules.answerSecs；沒給時 assumeFastAnswer→1 秒、否則 4 秒）累加各階段效果；EXCELLENT＝1 秒內（推測）
    case "poisonHeal": st.team.poisonHeal = { turns: f.turns, mult: f.mult }; break; // 隊友受到毒傷害時回復傷害量×mult
    case "dischargeGuard": st.team.dischargeGuard = f.turns; break; // 技能放電（消除技能充填）失效
    case "guts": st.team.guts = { pct: f.pct, turns: f.turns }; st.party.forEach((x) => { x.gutsUsed = false; }); break;
    case "revive": st.party.filter((x) => x.dead && attrMatch(f.filter, x)).forEach((x) => { x.dead = false; x.hp = maxHp(st, x) * f.pct / 100; log(st, `　　${x.name} 復活`); }); break;
    case "delay": if (f.p != null && !((st.rules.procRoll ?? 0) < f.p)) break; /* 第十批：機率事件用 rules.procRoll（預設 0＝發動） */ for (const e of f.single ? alive.slice(0, 1) : alive) e.delay = (e.delay || 0) + pick(f.turns, ctx); log(st, `　　敵人攻擊延遲 ${pick(f.turns, ctx)} 回合`); break;
    case "selfSeal": (f.team ? st.party : f.ends ? [st.party[0], st.party[st.party.length - 1]] : [u]).forEach((x) => { x.sealed = f.turns; }); break; // ends：隊伍最左與最右（「兩側之精靈」推測）
    case "crystalBomb": {
      let pct = f.base;
      if (meta.totalBefore >= f.teamThreshold) {
        let n = 0;
        for (const x of st.party) {
          if (x.dead) continue;
          const c = x.crystals.find((c) => c.active && c.releasable);
          if (!c) continue;
          c.active = false; c.releasedThisBattle = true; n++;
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
    case "crit": st.team.crit = { turns: Math.max(st.team.crit?.turns || 0, f.turns), always: f.always || st.team.crit?.always }; log(st, `　　爆擊${f.always ? "必定" : "（低機率）"} ${f.turns} 回合`); break;
    case "selfCrit": { const k = u.inscr?.["會心"] > 0; (u.inscr ||= {})["會心"] = Math.max(u.inscr["會心"] || 0, f.turns + (meta?.lWhen === "答題後" ? 1 : 0)); /* 進 L 在 AS 之後結算（lAfterAS）：這一題的 AS 已經打完，回合數 +1 才有 N 次 AS 吃到（推測） */ u.critRate = f.rate === "low" ? st.rules.critRate || 0 : f.rate; if (k && f.rate !== 1) u.critRate = Math.max(u.critRate, 0); log(st, `　　${u.name} 爆擊（率 ${u.critRate}）${f.turns} 回合`); break; } // 第十批：自己限時爆擊（必定＝1；N%／極低機率用期望值）
    case "dodge": for (const x of f.self ? [u] : alive0(st)) { (x.inscr ||= {})["迴避"] = Math.max(x.inscr["迴避"] || 0, f.turns); x.dodgeRate = f.rate; } break; // 第十批：迴避敵人的攻擊（期望值：受傷 ×(1−率)）
    case "attrWeaken": for (const e of f.single ? alive.slice(0, 1) : alive) for (const at of f.attr === "all" ? ["火", "水", "雷", "光", "闇", "無"] : [f.attr]) { e.weaken[at] = pick(f.value, ctx); e.weakenTurns[at] = f.turns; } log(st, `　　敵全體 ${f.attr === "all" ? "全屬性" : f.attr} 弱化 ×${1 + pick(f.value, ctx) / 100}`); break;
    case "dispel": for (const e of f.single ? alive.slice(0, 1) : alive) { /* 單體：推測＝第一隻 */ e.barrier = {}; e.block = 0; } break;
    // --- 第六批（模型假設標「推測」）---
    case "cdReduce": u.cdRed = f; refreshCd(st); break; // 每 N 次事件 −V，下限 F
    case "stealGuard": st.team.stealGuard = { pct: f.pct, who: f.who, self: f.self, owner: u }; break; // 推測：who 沒寫（特定主複屬性）時全隊適用；一次性，回合結束扣 MAXHP N% 直到用掉
    case "drainFlat": (st.team.drains ||= []).push({ flat: f.value, pct: 0, turns: f.turns, units: st.party.filter((x) => !x.dead && attrMatch(f.filter, x)) }); log(st, `　　每回合 HP −${f.value}（${f.turns} 回合）`); break; // 第九批：固定值消耗（每回合 HP 減少 N）
    case "drainBuff": { // 每回合消耗 N% MAXHP、提升攻擊力：鄰近＝u.slot±1；一名隊友＝右邊第一位活著的（沒有則左邊）（推測）
      const units = f.scope === "neighbors" ? [st.party[u.slot - 1], st.party[u.slot + 1]].filter((x) => x && !x.dead) : [st.party.find((x) => x !== u && !x.dead && x.slot > u.slot) || st.party.find((x) => x !== u && !x.dead)].filter(Boolean);
      (st.team.drains ||= []).push({ pct: f.pct, turns: f.turns, units });
      (st.team.buffs ||= []).push({ value: f.value, turns: f.turns, units });
      log(st, `　　消耗 ${units.map((x) => x.name).join("、") || "無對象"} MAXHP ${f.pct}%／回合，攻擊 +${f.value}（${f.turns} 回合）`);
      break;
    }
    case "attrNone": for (const x of st.party.filter((y) => !y.dead && attrMatch(f.filter, y))) { x.attrsBak ||= x.attrs; x.attrs = ["無"]; x.attrTurns = f.turns; } break; // 轉為無屬性：攻擊／受傷都用無屬性（推測）
    case "reverseAttr": { // 反轉主複屬性＋基礎能力 ×(首次 first → 第 times 次 cap，線性：推測)
      u.revUses = (u.revUses || 0) + 1;
      count(st, "revCount", st.party.filter((y) => !y.dead && whoMatch(y, f.who)).length); // 反轉主、複屬性的次數＝被反轉的精靈數累計（推測）
      const mult = f.first + (f.cap - f.first) * Math.min(1, (u.revUses - 1) / Math.max(1, f.times - 1));
      for (const x of st.party.filter((y) => !y.dead && whoMatch(y, f.who))) {
        const before = maxHp(st, x);
        x.attrsBak ||= x.attrs; x.attrs = [...x.attrs].reverse(); x.reversed = true; x.attrTurns = f.turns; x.baseMult = mult;
        x.hp += maxHp(st, x) - before;
      }
      break;
    }
    case "unreverse": {
      const xs = st.party.filter((x) => !x.dead && x.reversed);
      for (const x of xs) endAttrChange(st, x);
      if (f.charge && xs.length) { const v = f.charge[Math.max(0, Math.min(xs.length, 5) - 3)]; st.party.filter((x) => !x.dead).forEach((x) => addCharge(st, x, v)); } // 解除 3 名以下／4／5 名：充填 a／b／c
      break;
    }
    case "chainOnHit": { // 推測：單一隊友＝第一位符合的；自己與鄰近＝自己＋slot±1 中符合者
      const nb = [st.party[u.slot - 1], st.party[u.slot + 1]];
      const pool = f.scope === "self" ? [u] : f.scope === "neighbors" ? nb : f.scope === "selfNeighbors" ? nb : st.party;
      let units = pool.filter((x) => x && !x.dead && whoMatch(x, f.who));
      if (f.scope === "selfNeighbors") units = [u, ...units];
      if (f.scope === "one") units = units.slice(0, 1);
      let a = f.perLast, b = f.perBig;
      for (const x of f.bonus || []) { // 施放當下判定的加成（推測）
        const k = x.cond ? (condOK(st, u, x.cond) ? 1 : 0) : Math.min(5, x.per === "L" ? st.party.filter((y) => !y.dead && y.inL).length : countWho(st, x.per));
        a += x.a * k; b += x.b * k;
      }
      (st.team.chainOn ||= []).push({ units, turns: f.turns, perLast: a, perBig: b, big: f.big, perHit: f.perHit || 0, marks: new Map(), gained: 0, age: 0, ext: f.ext });
      break;
    }
    case "ssBuffNeighbors": { // 提升鄰近隊友的攻擊特殊技能效果值：鄰近同屬性 1／2 名時取 byNeighbor 的總值（推測：取代基本值）
      const nb = [st.party[u.slot - 1], st.party[u.slot + 1]].filter((x) => x && !x.dead), k = nb.filter((x) => x.attrs[0] === u.attrs[0]).length;
      const v = (f.byNeighbor && k ? f.byNeighbor[Math.min(k, 2) - 1] : f.value) + extraSum(st, u, f.extra, "value");
      for (const x of nb) (x.ssBuff ||= []).push({ value: v, turns: f.turns });
      break;
    }
    case "baseStatUp": for (const x of st.party.filter((y) => !y.dead)) { const was = maxHp(st, x); x.tmpStat = { atk: f.atk, hp: f.hp, turns: f.turns }; x.hp += Math.max(0, maxHp(st, x) - was); } break;
    case "subSeal": for (const x of st.party) x.subSeal = f.turns; break; // 封印任務中的答題複屬性攻擊：N 回合內答題攻擊只打主屬性那一半
    case "ssBuffAll": for (const x of st.party.filter((y) => !y.dead)) (x.ssBuff ||= []).push({ value: f.value, turns: f.turns }); break;
    case "allyFixedDamage": for (const x of st.party.filter((y) => !y.dead && !(f.excludeSelf && y === u) && whoMatch(y, f.who))) { x.hp = Math.max(0, x.hp - f.value); if (x.hp <= 0) { x.dead = true; x.inL = false; log(st, `　★ ${x.name} 倒下（固定傷害）`); } } break; // 貫穿防禦固定傷害：直接扣 HP（推測：不吃減傷／阻隔）
    case "ailmentGuard": st.team.ailmentGuard = Math.max(st.team.ailmentGuard || 0, f.turns); break; // 異常狀態（詛咒／中毒／技能放電）失效
    case "hitCharge": st.team.hitCharge = { turns: f.turns, per: f.per, cursed: f.cursed }; break;
    case "dmgCharge": (st.team.dmgCharges ||= []).push({ total: f.total, value: f.value, turns: f.turns, filter: f.filter, base: st.counters?.asDmg || 0, given: 0 }); break; // 第九批
    case "dmgCritCost": { // 第九批：提升傷害和爆擊率，回合結束消耗 MAXHP；分段取最後一個成立的
      let t = f.tiers[0]; for (const x of f.tiers.slice(1)) if (condOK(st, u, x.cond)) t = x; if (t.cond?.consumeChain) st.chain -= t.cond.consumeChain;
      ssEffect(st, u, { type: "atkBuff", value: t.atk, turns: f.turns, ...(f.self ? { self: true } : {}), ...(f.filter ? { filter: f.filter } : {}) }, ctx, meta);
      st.team.critRate = { turns: f.turns, rate: t.crit / 100 };
      (st.team.drains ||= []).push({ pct: t.cost, turns: f.turns, units: f.self ? [u] : st.party.filter((x) => !x.dead && attrMatch(f.filter, x)) });
      break;
    }
    case "dmgField": (st.team.dmgFields ||= []).push({ ...f, gained: {} }); break;
    case "asHitCharge": (st.team.asHitCharges ||= []).push({ every: f.every, value: f.value, turns: f.turns, filter: f.filter, base: st.counters?.asHits || 0, given: 0 }); break;
    case "chargeSide": { const x = st.party[u.slot + f.side]; if (x) addCharge(st, x, f.value); break; } // 左／右方相鄰隊友充填
    case "asBoostBuff": for (const x of st.party.filter((y) => !y.dead && (f.self ? y === u : !f.attrs.length || y.attrs.some((a) => f.attrs.includes(a))))) (x.tmpAsBoost ||= []).push({ names: f.names, value: f.value, hits: f.hits, heal: f.heal, reduce: f.reduce, turns: f.turns }); break;
    default: unsupported(st, `SS 效果 ${f.type}`);
  }
}

// ---------- 答題 ----------
// ans: { color: "雷"|"水"|...|"ALL", colors?: 幾色, sp?: 7|3, selfDmgPct?, target?: 位置, wrong? }
function answer(st, ans) {
  const alive = () => st.party.filter((u) => !u.dead);
  const color = ans.color || "雷";
  const colors = ans.colors ?? (color === "ALL" ? 6 : 1);
  st.maxColors = Math.max(st.maxColors || 0, colors);
  count(st, "colorsTotal", Math.min(colors, 5));
  st.curCat = ans.cat;
  if (ans.cat) count(st, "cat:" + ans.cat, 1); // 這題的類別（動漫和遊戲／生活常識／文科／理科／計算…），給「依照回答X類別的次數」用
  log(st, `　答題：${color}${colors > 1 ? `（${colors >= 6 ? "ALL" : colors + "色"}）` : ""}${ans.selfDmgPct ? `，自傷 ${ans.selfDmgPct}%` : ""}`);
  const selfDmg = () => { if (ans.selfDmgPct) alive().forEach((u) => { u.hp = Math.max(1, u.hp - maxHp(st, u) * ans.selfDmgPct / 100); }); };
  if (st.rules.selfDmgPanelBeforeAS) selfDmg();
  // 盤面特殊效果（特殊變換問題類型）：依題目顏色數取 c3／c2／c1，欄位 reduce／charge／chain／atk
  const sp = st.team.panelSpecial;
  st.team.panelAtk = 0;
  if (sp) {
    let t = (colors >= 3 ? sp.c3 : colors >= 2 ? sp.c2 : sp.c1 || sp.c2) || {};
    for (const x of sp.extra || []) if (condOK(st, st.party[0], x.cond, colors)) { // 第八批：連鎖數夠（或消耗連鎖）時盤面效果再加一份
      t = { ...t }; for (const [k, v] of Object.entries(x.add)) t[k] = (t[k] || 0) + v;
      if (x.cond.consumeChain) st.chain -= x.cond.consumeChain;
    }
    if (sp.jackpot) { // 稀有機率：以 p 改用中獎值（沒中獎＝以 p 改用較低值）；t 已是每種 1/N 的期望值
      const jb = sp.jackpot.pBoost, p = Math.min(1, (sp.jackpot.p ?? st.rules.rareRate ?? 0.02) + (jb && condOK(st, st.party[0], jb.cond) ? jb.add : 0)), jt = sp.jackpot.t;
      t = { ...t }; for (const k of new Set([...Object.keys(t), ...Object.keys(jt)])) t[k] = (t[k] || 0) * (1 - p) + (jt[k] || 0) * p;
    }
    if (sp.perWho) { // 第九批：某類精靈越多再提升（每種 cap × 比例）
      const pw = sp.perWho, cnt = pw.attrs ? attrCount(st) : countWho(st, pw.who), k = tier(pw.scale === "attr" || pw.attrs ? ATTR_SCALE : UNIFY_SCALE, cnt);
      t = { ...t }; pw.keys.forEach((key, i) => { t[key] = (t[key] || 0) + pw.caps[i] * k; });
    }
    st.team.panelReduce = t.reduce || 0;
    if (t.charge) alive().forEach((u) => addCharge(st, u, t.charge));
    if (t.chain) st.chain = Math.max(0, st.chain + t.chain); // 第十一批：「減少連鎖數」不會變負
    if (t.drain) alive().forEach((u) => { u.hp = Math.max(1, u.hp - maxHp(st, u) * t.drain / 100); }); // 盤面「消耗HP」：每答一題扣 N% MAXHP（推測）
    if (t.heal) alive().forEach((u) => healUnit(st, u, maxHp(st, u) * t.heal / 100 * advFor(st, u).heal)); // 盤面「回復」：每答對一題回復 N% MAXHP（推測）
    st.team.panelAtk = t.atk || 0;
    log(st, `　　盤面效果：${[t.reduce && `減傷 ${t.reduce}%`, t.charge && `全員充能 +${t.charge}`, t.chain && `連鎖 +${t.chain}`, t.atk && `攻擊 +${t.atk}`].filter(Boolean).join("、")}`);
  } else if (ans.sp) st.warnings.push(`第${st.battle}戰 T${st.turn}：手順寫了 SP+${ans.sp}，但盤面沒有特殊效果`);
  for (const l of st.team.links || []) if (l.turns > 0) { // 第十二批：連結問題（見 panelLink）
    st.team.panelAtk += l.atk + extraSum(st, st.party[0], l.extra, "value", colors) + perCountSum(st, l.perCount);
    st.team.panelReduce = (st.team.panelReduce || 0) + l.reduce;
    st.chain += l.chain;
    if (l.charge) alive().forEach((x) => addCharge(st, x, l.charge));
  }
  const tb = st.team.timeBuff;
  if (tb?.turns > 0) {
    const secs = st.rules.answerSecs ?? (st.rules.assumeFastAnswer ? 1 : 4); // 預設同「若回答快則」：假設都答得快
    for (const t of tb.tiers) if (secs <= t.sec) {
      if (t.kind === "reduce") st.team.panelReduce = (st.team.panelReduce || 0) + t.value;
      else if (t.kind === "atk") st.team.panelAtk += t.value;
      else if (t.kind === "chain") st.chain += t.value;
      else if (t.kind === "heal") alive().forEach((u) => healUnit(st, u, maxHp(st, u) * t.value / 100 * advFor(st, u).heal));
    }
    if (tb.cost && secs > 1) alive().forEach((u) => { u.hp = Math.max(1, u.hp - Math.floor(maxHp(st, u) * tb.cost / 100)); });
  }
  st.answers++;
  st.chain += 1;
  for (let k = 2; k <= Math.min(colors, 6); k++) count(st, "ansColors" + k, 1);
  checkL(st, "答題", st.rules.lAfterAS); // 進 L 在 AS 之前（用 AS2），神雷等 AS 結算完才打
  // AS：主或複屬性對得上題目顏色才出手，照隊伍順序
  const target = (ans.target && st.enemies.find((e) => e.pos === ans.target && !e.dead)) || st.enemies.find((e) => !e.dead);
  st.team.asReduce = 0;
  st.team.allyDmgCap = null;

  const actors = st.party.filter((u) => !u.dead && !(u.sealed > 0) && (color === "ALL" || u.attrs.includes(color)));
  // EX-AS 有效中：AS2 加上 EX 的修飾（全體化、加重、貫穿、多發動）與追加效果
  const exOn = (u) => u.inL && u.exLeft > 0 && u.card.ex;
  const asOf = (u) => {
    const base = u.inL && u.card.as2 ? u.card.as2 : u.card.as1;
    if (!exOn(u)) return base;
    const ex = u.card.ex.fx.filter((f) => !f.exOnce);
    const all = ex.some((f) => f.type === "exAll" && condOK(st, u, f.cond)); // 第十一批：達 N 次／N 種顏色後才全體化、貫穿
    const pierce = ex.filter((f) => f.type === "exPierce" && condOK(st, u, f.cond)).flatMap((f) => f.what);
    const mods = { ...(all ? { target: "all" } : {}), ...(pierce.includes("防禦") ? { pierceIronwall: true } : {}), ...(pierce.includes("阻隔傷害") ? { pierceBlock: true } : {}), ...(pierce.some((w) => /防護/.test(w)) ? { pierceBarrier: true } : {}) };
    const exEff = ex.filter((f) => f.type === "exEff");
    const dmg = (base?.fx || []).filter((f) => f.type === "asDamage");
    const fx = [...(base?.fx || []).map((f) => (f.type === "asDamage" ? { ...f, ...mods, extra: [...(f.extra || []), ...exEff.flatMap((e) => [{ eff: e.eff }, ...(e.extra || [])])] } : f)),
      ...(!dmg.length && (exEff.length || all) ? [{ type: "asDamage", target: "single", eff: 0, ...mods, extra: exEff.flatMap((e) => [{ eff: e.eff }, ...(e.extra || [])]) }] : []),
      ...ex.filter((f) => !/^ex[A-Z]/.test(f.type))];
    return { ...base, fx, times: ex.filter((f) => f.type === "exMulti").reduce((a, f) => a * f.times, 1) };
  };
  // 強化攻擊（含隊友）的 AS 先算，這一題全員的 AS 都吃得到
  st.team.asTeamBuff = [];
 const asOn = (u) => st.rules.asSlots == null || st.party.indexOf(u) < st.rules.asSlots;
  for (const u of actors.filter(asOn)) for (const f of (asOf(u)?.fx || []).flatMap((g) => (g.type === "asTier" && condOK(st, u, g.cond, colors) ? tierOfAs(st, g) : [g]))) if (f.type === "asTeamBuff" && condOK(st, u, f.cond, colors)) st.team.asTeamBuff.push({ ...f, value: f.value + extraSum(st, u, f.extra, "eff", colors), ...(f.subBonus ? { subBonus: { ...f.subBonus, value: f.subBonus.value + asBoostOf(u, "subBonus").value } } : {}) });
  for (const u of actors) {
    const as = (asOn(u) && asOf(u)) || { fx: [] }; // 超過 N 張的只普通攻擊； 沒有 AS 的卡也會普通攻擊（主線 3-1 火之半人馬）
    const ctx = { ...ctxOf(st, u), colors, color };
    let mult = 1;
    const left = st.party[st.party.indexOf(u) - 1]; // 左邊隊友 AS 裡的「降低右方相鄰隊友的答題攻擊倍率」
    const pen = left && !left.dead && asOf(left)?.fx.find((g) => g.type === "asRightNeighborMult");
    if (pen) mult *= pick(pen.value, ctxOf(st, left));
    // AS 倍率強化：多個來源「相加再減 1」（維基）
    const mults = (st.team.asMults || []).filter((m) => (m.owner ? m.owner === u : whoMatch(u, m.who)));
    if (mults.length) mult *= 1 + mults.reduce((a, m) => a + (m.mult - 1), 0);
    // 賦予雙重 AS：多發動幾次，並加傷害
    const extras = (st.team.asExtras || []).filter((x) => whoMatch(u, x.who) && (!x.owner || x.owner === u));
    const times = (1 + extras.reduce((a, x) => a + x.times, 0)) * (as.times || 1) * (as.fx || []).filter((f) => f.type === "asRepeat" && condOK(st, u, f.cond, colors)).reduce((a, f) => a * (f.bySecs ? secTierOf(st, f.bySecs)?.times ?? f.times : f.times), 1);
    ctx.extraEff = extras.reduce((a, x) => a + x.eff, 0);
    // 「發動左方相鄰精靈的答題技能」：用左邊隊友的 AS（左邊沒有隊友或也是複製就不動）
    const fxList = as.fx.some((f) => f.type === "asCopyLeft") ? (left && !left.dead ? (asOf(left)?.fx || []).filter((f) => f.type !== "asCopyLeft") : []) : as.fx;
    count(st, "asFired", times); // 第八批：「發動的AS數量／AS的發動個數」＝每位精靈每次答題的 AS 發動次數累計
    for (let k = 0; k < times; k++) for (const f of fxList) if (f.type !== "asTeamBuff") asEffect(st, u, f, ctx, target, mult);
    // AS 不是攻擊類（回復、強化…）的精靈也會普通攻擊一下（2026-12-11 初心者之塔 2、3 傷害LOG，倍率見 rules.normalAttackEff）
    if (!fxList.some((f) => f.type === "asDamage")) asEffect(st, u, { type: "asDamage", target: "single", eff: st.rules.normalAttackEff }, ctx, target, mult);
  }
  for (const u of actors) if (exOn(u) && Number.isFinite(u.exLeft)) u.exLeft--;
  bigCheck(st);
  if (!st.rules.selfDmgPanelBeforeAS) selfDmg();
  if (st.rules.lAfterAS) { checkL(st, "答題後", true); flushL(st, "答題後"); }
  afterDamage(st, "answer");
}

// 精靈大結晶：條件的計數達標就在這一題 AS 之後發動，計數從頭再算（推測：可重複使用）
// shortcut: 「發動指定 SS」的條件用「任何 SS」計數；多屬性的大結晶傷害每個屬性各打一次全額
function bigCheck(st) {
  const b = st.big;
  if (!b?.cond) return;
  const cur = { answers: st.answers, hitsTaken: st.hitsTaken || 0, ssUsed: st.ssUsedTotal || 0 }[b.cond.counter] ?? st.counters?.[b.cond.counter] ?? 0;
  if (cur - b.since < b.cond.n) return;
  b.since = cur;
  log(st, `　大結晶「${b.name}」發動`);
  const owner = st.party.find((u) => !u.dead);
  for (const f of b.fx) {
    if (f.type === "bigDamage") {
      const alive = targetsOf(st);
      let val = f.value;
      if (f.staged) val *= f.staged.mult ** Math.min(b.fired || 0, f.staged.stages - 1); // 每次發動×mult（上限 stages 階段）
      if (f.byHealed) { val += f.byHealed.max * Math.min(1, ((st.counters?.healed || 0) - (b.healedBase || 0)) / f.byHealed.cap); } // 累積回復量（線性；推測）
      const es = f.target === "single" ? alive.slice(0, 1) : f.target === "ironwall" ? alive.filter((e) => e.ironwall && f.attrs.includes(e.attr)) : alive;
      const opts = f.pierce ? { pierceIronwall: true, pierceBlock: true, pierceBarrier: true, phase: "answer" } : { phase: "answer" };
      for (const e of es) for (const a of f.attrs) for (let i = 0; i < (f.hits || 1); i++) hitEnemy(st, e, val / (f.hits || 1), a, "fixed", opts);
      if (f.target === "both") st.party.filter((u) => !u.dead).forEach((u) => hurtAlly(st, u, val, "big", "大結晶"));
      log(st, `　　大結晶傷害 ${fmt(val)}（${f.attrs.join("、")}，${es.map((e) => e.pos).join("、")}）`);
    } else if (f.type === "chainAdd") st.chain += f.value;
    else if (owner) ssEffect(st, owner, f, ctxOf(st, owner), {});
  }
  b.fired = (b.fired || 0) + 1; b.healedBase = st.counters?.healed || 0;
  afterDamage(st, "answer");
}

// SS 給的攻擊提升（強化傷害）＋這一題的 AS 強化攻擊＋盤面攻擊提升 → 加到 AS 效果值上（維基：AS 倍率＝100%＋各種效果值）
function asBuffFor(st, u) {
  let v = st.team.panelAtk || 0;
  for (const b of [...(st.team.buffs || []), ...(st.rules.teamAtkBuffToAS ? st.team.asTeamBuff || [] : [])]) {
    if (b.owner && b.owner !== u) continue;
    if (b.units && !b.units.includes(u)) continue; // 第六批：只給指定的幾位（鄰近／一名隊友）
    if (!attrMatch(b.filter, u) || (b.filter?.attr && !u.attrs.includes(b.filter.attr)) || !whoMatch(u, b.who)) continue;
    v += b.value + perCountSum(st, b.perCount);
    for (const x of b.byCounter || []) v += x.max * Math.min(1, (st.counters?.[x.counter] || 0) / x.cap);
    for (const x of b.perEvent || []) v += Math.min(x.cap, x.per * ((st.counters?.[x.counter] || 0) - x.base));
    if (b.subBonus && subBonusOK(u, b.subBonus)) v += b.subBonus.value;
    if (b.whoBonus && whoMatch(u, b.whoBonus.who)) v += b.whoBonus.value;
    if (b.subPerCount && u.attrs.length > 1) v += b.subPerCount.eff * Math.min(5, countWho(st, b.subPerCount.who)); // 第十一批：有複屬性的隊友，依「X」精靈數再加
    if (b.raceBonus && b.raceBonus.races.includes(u.card.race) !== !!b.raceBonus.except) v += b.raceBonus.eff;
    if (b.exBonus && u.card.ex) v += b.exBonus; // EX-AS 的精靈另有數值（推測）
  }
  return v;
}
// 「擁有複屬性的精靈又再提升」／「複屬性為 X 屬性（以外）時」
// hitsAlt：單一 {cond,hits} 或陣列（取最後一個成立的；第五批）
function altHits(st, u, alt, colors) { const ok = [].concat(alt || []).filter((a) => condOK(st, u, a.cond, colors)); return ok.length ? ok[ok.length - 1].hits : null; }
// 「給予X屬性敵方的特效傷害（X是隊伍內持有的屬性），X數量越多又再提升」：敵人屬性在隊伍裡才加；每多一隻同屬性隊友 +per，最多 5 隻（推測：X 數量＝同屬性精靈數）
function teamSpecialOf(st, e, ts, ctx) { const k = st.party.filter((x) => !x.dead && x.attrs.includes(e.attr)).length; return k ? pick(ts.eff, ctx) + (ts.per || 0) * Math.min(5, k) : 0; }
function subBonusOK(u, sb) {
  const sub = u.attrs[1];
  if (sb.any) return !!sub;
  const list = sb.attrs || [sb.attr];
  return sb.except ? !!sub && !list.includes(sub) : list.includes(sub);
}
// 「隊伍中單屬性／純屬性／某組合的精靈越多」「持有的屬性越多」：每多一隻（種）加一次，上限 5 階段
function perCountSum(st, list) {
  let v = 0;
  for (const p of list || []) {
    const k = p.legend ? st.party.filter((x) => !x.dead && x.inL).length : p.ex ? st.party.filter((x) => !x.dead && x.card.ex).length : p.attrs ? attrCount(st) : p.races ? st.party.filter((x) => !x.dead && p.races.includes(x.card.race) !== !!p.except).length : p.raceKinds ? new Set(st.party.filter((x) => !x.dead).map((x) => x.card.race)).size : st.party.filter((x) => !x.dead && (p.who?.anyPure ? x.attrs.length === 1 : whoMatch(x, p.who))).length;
    v += p.eff * Math.min(5, k);
  }
  return v;
}

// 結晶：答題技能效果值／連擊數加成（kind：perRace 種族數攻擊／onlyAttr 屬性特效／subBonus 強化複屬性攻擊／combo 連擊／spread 分散攻擊／lowHp 瀕死攻擊／highHp 精神抖擻攻擊／heal 回復）
function asBoostOf(u, kind) {
  const r = u.crystals.filter((c) => c.active).flatMap((c) => c.fx).filter((g) => g.type === "asBoost" && g.kinds.includes(kind)).reduce((a, g) => ({ value: a.value + (g.leaderValue != null && (u.slot === 0 || u.isHelper) ? g.leaderValue : g.mainAttrs?.includes(u.attrs[0]) ? g.mainValue : g.value), hits: a.hits + (g.hits || 0) }), { value: 0, hits: 0 }); // 第十批：隊長／援助者、主屬性條件取代基本值（推測）
  for (const b of u.tmpAsBoost || []) { // 第六批：SS 賦予的限時 AS 效果值強化（連擊／回復／強化攻擊系）
    if (kind === "combo" && b.names.includes("連擊")) { r.value += b.value; r.hits += b.hits; }
    else if (kind === "heal" && b.heal) r.value += b.heal;
    else if (kind === "onlyAttr" && b.names.some((x) => /^屬性特效/.test(x))) r.value += b.value; // 第八批：AS「屬性特效」「屬性特效連擊」效果值 +N
    else if (kind === "atk" && b.names.some((x) => /^強化/.test(x))) r.value += b.value; // 推測：強化攻擊／複屬性／種族攻擊都當成一般 AS 效果值 +N
  }
  return r;
}
// 依回答時間分段（secTiers：{sec,hits?,eff?}，sec 越小越快）：rules.answerSecs，沒給時假設快＝1 秒、否則 4 秒；挑第一個 secs ≤ sec 的（「N 秒以上」＝sec: Infinity）
const secsOf = (st) => st.rules.answerSecs ?? (st.rules.assumeFastAnswer ? 1 : 4);
const secTierOf = (st, tiers) => [...tiers].sort((a, b) => a.sec - b.sec).find((t) => secsOf(st) <= t.sec);
// 依精靈數／屬性數取分段效果（1～5 名）
const tierOfAs = (st, f) => f.tiers[Math.min(5, f.attrs ? attrCount(st) : countWho(st, f.who)) - 1] || [];
function asEffect(st, u, f, ctx, target, mult) {
  if (!condOK(st, u, f.cond, ctx.colors)) return;
  if (f.secTiers) { const t = secTierOf(st, f.secTiers); if (t) f = { ...f, ...(t.eff != null ? { eff: t.eff } : {}), ...(t.hits != null ? { hits: t.hits } : {}) }; }
  if (f.condFlags) for (const cf of f.condFlags) if (condOK(st, u, cf.cond, ctx.colors)) f = { ...f, ...cf.set }; // 第七批：達 N 次後貫穿／全體化
  switch (f.type) {
    case "asHeal": {
      // 「屬性／精靈越多則回復更多」(perCount) 加到全體；「複屬性為 X 時回復更多」(subBonus) 只加在符合的隊友
      const pct = (pick(f.pct, ctx) + extraSum(st, u, f.extra, "eff", ctx.colors) + perCountSum(st, f.perCount) + asBoostOf(u, "heal").value) * advFor(st, u).heal; // 結晶：答題技能「回復」效果值 +N
      st.party.filter((x) => !x.dead && matches(st, f.filter, x) && attrMatch(f.filter, x)).forEach((x) => healUnit(st, x, maxHp(st, x) * (pct + (f.subBonus && subBonusOK(x, f.subBonus) ? f.subBonus.value * advFor(st, u).heal : 0) + (f.exBonus && x.card.ex ? f.exBonus : 0) + (f.raceBonus && f.raceBonus.races.includes(x.card.race) !== !!f.raceBonus.except ? f.raceBonus.eff * advFor(st, u).heal : 0)) / 100));
      log(st, `　　${u.name} 回復 ${pct.toFixed(1)}%`);
      break;
    }
    case "asDamage": {
      // 第七批：消耗自己左／右方精靈 MAXHP N%（鄰居＝u.slot±1，沒有活著的鄰居就不發動）→ 提升傷害＋依消耗量再加重（線性到上限）；回合結束吸收 N%
      let drainEff = 0;
      if (f.drain) {
        const nb = st.party[u.slot + (f.drain.side === "左" ? -1 : 1)];
        if (nb && !nb.dead && nb.hp > 1) {
          const amt = Math.min(nb.hp - 1, capAlly(st, nb, Math.floor(maxHp(st, nb) * f.drain.pct / 100), f)); nb.hp -= amt;
          drainEff = f.drain.eff + f.drain.max * Math.min(1, amt / f.drain.cap);
          (st.team.absorb ||= []).push({ u, amt: Math.floor(amt * f.drain.absorb / 100) });
          log(st, `　　${u.name} 消耗${nb.name} ${fmt(amt)} HP`);
        }
      }
      let eff = drainEff + pick(f.eff, ctx) + (f.lowHpBonus && u.hp / maxHp(st, u) <= (f.lowHpAt ?? 50) / 100 ? f.lowHpBonus : 0) + extraSum(st, u, f.extra, "eff", ctx.colors) + asBuffFor(st, u) + (ctx.extraEff || 0);
      eff += perCountSum(st, f.perCount) + asBoostOf(u, "atk").value; eff += killBonus(st, u, "as"); // 第十批：紋章
      if (f.byCounter) eff += f.byCounter.max * Math.min(1, (f.byCounter.counter === "hitsTaken" ? st.hitsTaken || 0 : st.counters?.[f.byCounter.counter] || 0) / f.byCounter.cap); // 推測：線性累積到上限
      const abx = [f.target === "all" ? "all" : null, f.eff?.byColors || (f.extra || []).some((x) => x.cond?.colorsAtLeast != null) ? "colors" : null].filter(Boolean);
      const ab0 = asBoostOf(u, f.byCounter?.counter === "hitsTaken" ? "counterAtk" : f.perRace ? "perRace" : f.onlyAttr ? "onlyAttr" : f.target === "spread" ? "spread" : f.cond?.hpBelow != null ? "lowHp" : f.cond?.hpAbove != null ? "highHp" : typeof f.hits === "number" && f.hits > 1 ? "combo" : "none");
      const ab = abx.reduce((a, k) => { const b = asBoostOf(u, k); return { value: a.value + b.value, hits: a.hits + b.hits }; }, ab0); // 全體攻擊／問題類型顏色數攻擊 的結晶加成另外疊上
      if (!f.perRace) eff += ab.value; // 屬性特效／連擊：效果值直接加；種族數攻擊：每隻加（下面）
      if (f.raceBonus && f.raceBonus.races.includes(u.card.race) !== !!f.raceBonus.except) eff += f.raceBonus.eff;
      if (f.perDead) eff += f.perDead * st.party.filter((x) => x.dead).length;            // 悲嘆的憤怒
      if (f.perRace) eff += ((f.perRace.leaderEff && u.slot === 0 ? f.perRace.leaderEff : f.perRace.eff) + ab.value) * st.party.filter((x) => !x.dead && f.perRace.races.includes(x.card.race)).length; // 種族數攻擊
      // 「問題類型擁有2種以上的顏色時／剩餘HP在50%以下時則連續攻擊N次」
      const hits = (altHits(st, u, f.hitsAlt, ctx.colors) ?? pick(f.hits ?? 1, ctx)) + ab.hits + perCountSum(st, f.perCountHits);
      const selfMult = f.selfMult ? pick(f.selfMult, ctx) : 1;
      let targets = f.target === "all" || f.target === "spread" ? targetsOf(st) : [target].filter((e) => e && !e.dead);
      // 屬性特效 AS 只打符合屬性的敵人
      if (f.onlyAttr) targets = targets.filter((e) => (f.onlyAttr.except ? !f.onlyAttr.attrs.includes(e.attr) : f.onlyAttr.attrs.includes(e.attr)));
      const split = f.target === "spread" ? Math.max(1, targets.length) : 1;
      let tot = 0;
      for (const e of targets) {
        const sp = (f.special && f.special.attrs.includes(e.attr) !== !!f.special.except ? f.special.eff : 0) + (f.raceSpecial && f.raceSpecial.races.includes(e.race) !== !!f.raceSpecial.except ? f.raceSpecial.eff : 0)
          + (f.stateSpecial || []).filter((x) => (x.states ? x.states.some((t) => enemyHas(e, t)) : x.state === "poison" ? e.poison > 0 : e.block > 0)).reduce((a, x) => a + x.eff, 0)
          + (f.teamSpecial ? teamSpecialOf(st, e, f.teamSpecial, ctx) : 0); // 中毒／阻隔傷害狀態的敵人加成；X 屬性（隊伍裡有的屬性）敵人加成
        const raw = atkOf(st, u) * (100 + eff + sp) / 100 * (1 + (st.chain + (st.team.chainTemp || 0)) / 100) * advFor(st, u).dealt * u.dmgMult * (u.colorMult && ctx.colors >= u.colorMult.colors ? u.colorMult.value : 1) * selfMult * mult * critOfU(st, u) / split / hits;
        // AS 連擊：(100%＋效果值) 平分到每一下（塔 7、8 賽羅浦斯特 連擊 3 次：每下 ÷ 同回合戌居單發 ≈ 0.36～0.40，平分 0.37、每下完整 1.11）
        // shortcut: 「連擊數：N，傷害：X」等其他句型也一律平分，沒有實測；有反例再分開
        // 複屬性：對上題目顏色的屬性打全額，另一個屬性再打一半（2026-12-11 初心者之塔 8 傷害LOG，27 組 ≈2:1，火題時倒過來）
        // 單體 AS 的另一半自己挑剋制的敵人（塔 8 w4t1、w4t3：火的那筆全打 雷／火、水的那筆全打 火／光）
        const main = u.attrs.includes(ctx.color) ? ctx.color : u.attrs[0];
        const parts = [[main, 1], ...(u.subSeal > 0 ? [] : u.attrs.filter((a) => a !== main).slice(0, 1).map((a) => [a, 0.5]))]; // subSeal：複屬性攻擊被封印
        const aim = (a) => (f.target === "all" || f.target === "spread" ? e : targetsOf(st).reduce((b, x) => (aff(a, x.attr) > aff(a, b.attr) ? x : b), e));
        for (let i = 0; i < hits; i++) for (const [a, k] of parts) { const tg = k === 1 ? e : aim(a), was = tg.dead; const d = hitEnemy(st, tg, raw * k, a, "as", { pierceBarrier: f.pierceBarrier, pierceIronwall: f.pierceIronwall, pierceBlock: f.pierceBlock, phase: "answer", by: u }); tot += d; if (st.team.chainOn?.length) chainHit(st, u, d, !was && tg.dead); if (d > 0) count(st, "extraDmg", d * (eff + sp) / (100 + eff + sp)); // 追加傷害量（推測：AS 傷害中超過基本 100% 的部分）
         if (d > 0 && k === 1) count(st, "asHits", 1); }
      }
      if (f.lifesteal && tot > 0) u.hp = Math.min(maxHp(st, u), u.hp + tot * f.lifesteal / 100); // 吸收（假設依造成的傷害回復）
      log(st, `　　${u.name} AS ${fmt(tot)}（未校驗）${f.lifesteal ? `，吸收 ${f.lifesteal}%` : ""}`);
      break;
    }
    case "asTeamCost": { // AS 的代價：消耗全體隊友 MAXHP 的 N%（累計承受傷害次數夠多時降低）
      const pct = f.reduced && condOK(st, u, { hitsTakenAtLeast: f.reduced.hitsTakenAtLeast }) ? f.reduced.pct : f.pct;
      // 每人扣 floor(MAXHP×N%)（2026-12-10 主線 1-1 實測：3225→扣 322、2097→209、1947→194）
      st.party.filter((x) => !x.dead).forEach((x) => { x.hp = Math.max(1, x.hp - capAlly(st, x, Math.floor(maxHp(st, x) * pct / 100), f)); });
      break;
    }
    case "asHealFlat": healUnit(st, u, f.value * advFor(st, u).heal); break; // 回復自己 N 點 HP（固定值；逆境回復倍率套用：推測）
    case "asSelfCharge": addCharge(st, u, pick(f.value, ctx)); break;
    case "asPartyReduce": st.team.asReduce = Math.max(st.team.asReduce || 0, (u.tmpAsBoost || []).reduce((a, b) => a + (b.reduce || 0), 0) + Math.min(f.cap, pick(f.exValue != null && st.party.some((x) => !x.dead && x.card.ex) ? f.exValue : f.leaderValue != null && u.slot === 0 ? f.leaderValue : f.value, ctx) * Math.min(ctx.attrCount, f.stages) + perCountSum(st, f.perCount) + extraSum(st, u, f.extra, "eff", ctx.colors))); break; // exValue：EX-AS 版數值，隊伍有 EX 卡就用（推測）
    case "asSelfCost": u.hp = Math.max(1, u.hp - capAlly(st, u, Math.floor(maxHp(st, u) * f.pct / 100), f)); break;
    case "asStatUp": ssEffect(st, u, { type: "statUp", atk: f.atk, hp: f.hp, cap: f.cap }, ctxOf(st, u), {}); break; // 第七批：AS 的能力數值提升（累加到上限）
    case "asAllyDmgCap": st.team.allyDmgCap = { capFixed: f.capFixed, capRatio: f.capRatio }; break; // 之後（同一題 AS）的隊友自傷取上限 // 自己的 HP 代價（推測：同 asTeamCost 的 floor）
    case "asTier": for (const g of tierOfAs(st, f)) if (g.type !== "asTeamBuff") asEffect(st, u, g, ctx, target, mult); break; // 第九批：asTeamBuff 已在 answer() 開頭收集
    case "asShorten": for (const k of ["buffs", "reduces", "asMults", "asExtras", "chainOn", "regens", "drains", "dmgCharges", "dmgFields", "asHitCharges"]) if (st.team[k]) { st.team[k].forEach((b) => { b.turns -= f.turns; }); st.team[k] = st.team[k].filter((b) => b.turns > 0); } log(st, `　　技能效果縮短 ${f.turns} 回合`); break; // 第九批（推測：隊伍身上限時效果的剩餘回合減 N，歸零就消失）
    case "asChargeSide": ssEffect(st, u, { type: "chargeSide", side: f.side, value: f.value }, ctx, {}); break;
    case "asTaunt": if (st.team.taunt?.owner === u && st.team.taunt.turns > 0) st.team.taunt.turns = Math.max(st.team.taunt.turns, f.turns + 1); else { st.team.taunt = { owner: u, turns: f.turns, stat: f.stat, per: f.per, cap: f.cap }; u.tauntActs = 0; } break; // 效果還在時 AS 再發動＝只續回合、不歸零承受次數（推測；+1 抵回合結束的 −1） // 第九批：敵方行動集中於自己；每承受一次敵方行動 +per（上限 cap）
    case "asRepeat": break; // 由 answer() 乘進發動次數 // 多個來源取大（推測；未實測）
    case "asAllyBlock": st.team.allyBlock = (f.add || (f.perCount && !f.value) ? st.team.allyBlock : 0) + pick(f.value, ctx) + perCountSum(st, f.perCount); st.team.allyBlockTurns = f.turns; st.team.allyBlockMode = "subtract"; break;
    case "panelLink": addLink(st, f); break; // 第十二批：AS「賦予…的效果（效果值：A、B，持續回合數：T）」＝盤面效果 T 回合
    case "asChain": st.team.chainTemp = (st.team.chainTemp || 0) + pick(f.value, ctx) + perCountSum(st, f.perCount) + extraSum(st, u, f.extra, "eff", ctx.colors); break; // EX-AS「增加連鎖數（持續 1 回合）」：只加在當回合的 AS 傷害，不計入敵人看的連鎖數（5-1 實戰第 2 戰沒有被 C≥10 詛咒）
    case "asCounter": { // AS 反擊待機（推測：效果值同 SS 物理反擊，傷害＝ATK×(100+eff)%）
      for (const x of f.who === "team" ? st.party.filter((y) => !y.dead) : [u]) x.counter = { turns: f.turns, eff: f.eff + perCountSum(st, f.perCount) }; // 第十一批：EX-AS 的精靈越多反擊越強
      break;
    }
    case "asGuts": st.team.guts = { pct: f.pct, turns: f.turns, only: f.self ? u : null }; st.party.forEach((x) => { x.gutsUsed = false; }); break;
    case "asPoison": if (target) { target.poison = f.value; target.poisonTurns = f.turns; } break;
    case "asWeaken": if (target) for (const at of f.attrs || ["火", "水", "雷", "光", "闇", "無"]) { target.weaken[at] = pick(f.value, ctx); target.weakenTurns[at] = f.turns; } break;
    case "asRightNeighborMult": break; // 由 answer() 對右邊隊友套用
    case "note": break;
    default: unsupported(st, `AS 效果 ${f.type}`);
  }
}

// ---------- 回合 ----------
function snapshot(st) {
  return {
    battle: st.battle, turn: st.turn,
    allies: st.party.map((u) => ({ name: u.name, hp: Math.round(u.hp), max: maxHp(st, u), atk: atkOf(st, u), charge: u.charge, inL: u.inL, dead: u.dead })),
    enemies: st.enemies.map((e) => ({ pos: e.pos, attr: e.attr, hp: Math.round(e.hp), max: e.maxHp, dead: e.dead, angry: e.angry, ironwall: e.ironwall })),
    chain: st.chain,
  };
}

export function runTurn(st, t) {
  st.turn++;
  refreshCd(st);
  fireInscriptions(st);
  log(st, `T${st.turn}`);
  for (const s of t.ss || []) {
    const u = st.party[s.pos - 1];
    if (!u || u.dead) { st.warnings.push(`第${st.battle}戰 T${st.turn}：第 ${s.pos} 位不能放 SS`); continue; }
    useSS(st, u, s.which);
    if (st.enemies.every((e) => e.dead)) break;
  }
  const cleared = st.enemies.every((e) => e.dead);
  if (!cleared && t.answer !== null) answer(st, t.answer || {});
  if (!st.enemies.every((e) => e.dead)) enemyTurn(st);
  // 回合結束
  const answered = !cleared && t.answer !== null;
  st.team.panelReduce = 0;
  st.team.chainTemp = 0;
  if (st.team.limitBreak > 0) st.team.limitBreak--;
  if (st.team.adversity > 0) st.team.adversity--;
  if (st.team.allyBlockTurns > 0) st.team.allyBlockTurns--;
  if (st.team.dischargeGuard > 0) st.team.dischargeGuard--;
  if (st.team.ailmentGuard > 0) st.team.ailmentGuard--;
  if (st.team.hitCharge && --st.team.hitCharge.turns <= 0) st.team.hitCharge = null;
  if (st.team.timeBuff && --st.team.timeBuff.turns <= 0) st.team.timeBuff = null;
  if (st.team.poisonHeal && --st.team.poisonHeal.turns <= 0) st.team.poisonHeal = null;
  if (st.team.reserve > 0) st.team.reserve--;
  if (st.team.ssPlus > 0) st.team.ssPlus--;
  if (st.team.crit && --st.team.crit.turns <= 0) st.team.crit = null;
  if (!(st.rules.panelSpecialKeptByReserve && st.team.reserve > 0)) st.team.panelSpecial = null;
  for (const e of st.enemies) {
    for (const at of Object.keys(e.weakenTurns)) if (--e.weakenTurns[at] <= 0) { delete e.weaken[at]; delete e.weakenTurns[at]; }
    if (!e.dead && e.poison) {
      e.hp = Math.max(0, e.hp - e.poison);
      if (e.poisonTurns != null && --e.poisonTurns <= 0) { e.poison = 0; e.poisonTurns = null; }
    }
    if (!e.dead && e.curse?.turns > 0) {
      e.hp = Math.min(e.hp, Math.max(e.maxHp * e.curse.floor / 100, e.hp - e.hp * e.curse.pct / 100));
      if (--e.curse.turns <= 0) e.curse = null;
    }
  }
  for (const { u, f } of st.team.endSS || []) if (!u.dead) ssEffect(st, u, f, ctxOf(st, u), { deferred: true });
  st.team.endSS = [];
  if (st.team.chainDrain?.turns > 0) { st.chain = Math.max(0, st.chain - st.team.chainDrain.value); st.team.chainDrain.turns--; }
  // 殘滅（領域）與時限大魔術：敵方行動後結算
  for (const d of st.team.dots || []) { for (const e of targetsOf(st)) hitEnemy(st, e, d.raw, d.attr, "ss", { phase: "turnEnd" }); d.turns--; }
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
  for (const rg of st.team.regens || []) if (rg.turns > 0) { alive.filter((x) => !rg.owner || rg.owner === x).forEach((u) => { healUnit(st, u, maxHp(st, u) * rg.pct / 100 * advFor(st, u).heal); /* 塔3實測：每回合 floor(MAXHP×%) */ }); rg.turns--; }
  st.team.regens = (st.team.regens || []).filter((rg) => rg.turns > 0);
  for (const x of st.team.absorb || []) if (!x.u.dead) healUnit(st, x.u, x.amt); // 第七批：「回合結束後吸收所消耗的 HP」給施放者（推測：吸收的對象＝自己）
  st.team.absorb = [];
  if (st.team.drain?.turns > 0) { (st.team.drain.who ? alive.filter((u) => u === st.team.drain.who) : alive).forEach((u) => { u.hp = Math.max(1, u.hp - maxHp(st, u) * st.team.drain.pct / 100); }); st.team.drain.turns--; }
  for (const d of st.team.drains || []) { d.units.filter((x) => !x.dead).forEach((x) => { x.hp = Math.max(1, x.hp - maxHp(st, x) * d.pct / 100 - (d.flat || 0)); }); d.turns--; }
  st.team.drains = (st.team.drains || []).filter((d) => d.turns > 0);
  if (st.team.stealGuard) for (const x of alive.filter((y) => (st.team.stealGuard.self ? y === st.team.stealGuard.owner : whoMatch(y, st.team.stealGuard.who)))) x.hp = Math.max(1, x.hp - maxHp(st, x) * st.team.stealGuard.pct / 100);
  st.party.forEach((x) => { if (x.attrTurns > 0 && --x.attrTurns <= 0) endAttrChange(st, x); if (x.tmpAsBoost) x.tmpAsBoost = x.tmpAsBoost.filter((b) => --b.turns > 0); if (x.ssBuff) x.ssBuff = x.ssBuff.filter((b) => --b.turns > 0); if (x.subSeal > 0) x.subSeal--; if (x.tmpStat && --x.tmpStat.turns <= 0) { x.tmpStat = null; x.hp = Math.min(x.hp, maxHp(st, x)); } });
  refreshCd(st);
  for (const c of st.team.chainOn || []) { c.age++; if (c.ext && !c.extDone && c.age <= c.ext.within && c.gained >= c.ext.chain) { c.turns += c.ext.turns; c.extDone = true; } }
  for (const h of st.team.asHitCharges || []) { // 第八批：答題攻擊累計命中每 N 次 → 技能充填 +V（可重複；推測：以施放後的累計命中差計）
    const tot = Math.floor(((st.counters?.asHits || 0) - h.base) / h.every);
    if (tot > h.given) { st.party.filter((x) => !x.dead && attrMatch(h.filter, x)).forEach((x) => addCharge(st, x, h.value * (tot - h.given))); h.given = tot; }
    h.turns--;
  }
  for (const h of st.team.dmgCharges || []) { // 累計 AS 傷害每 total → 技能充填 +V（可重複）
    const tot = Math.floor(((st.counters?.asDmg || 0) - h.base) / h.total);
    if (tot > h.given) { st.party.filter((x) => !x.dead && attrMatch(h.filter, x)).forEach((x) => addCharge(st, x, h.value * (tot - h.given))); h.given = tot; }
    h.turns--;
  }
  if (st.team.dmgCharges) st.team.dmgCharges = st.team.dmgCharges.filter((h) => h.turns > 0);
  for (const fl of st.team.dmgFields || []) { fl.turns--; fl.gained = {}; }
  if (st.team.dmgFields) st.team.dmgFields = st.team.dmgFields.filter((fl) => fl.turns > 0);
  if (st.team.asHitCharges) st.team.asHitCharges = st.team.asHitCharges.filter((h) => h.turns > 0);
  if (st.team.critRate && --st.team.critRate.turns <= 0) st.team.critRate = null;
  if (st.team.taunt && --st.team.taunt.turns <= 0) st.team.taunt = null;
  for (const k of ["buffs", "reduces", "asMults", "asExtras", "chainOn", "links"]) st.team[k] = (st.team[k] || []).filter((b) => --b.turns > 0);
  st.party.forEach((u) => { if (u.counter && --u.counter.turns <= 0) u.counter = null; });
  if (st.team.guts && --st.team.guts.turns <= 0) st.team.guts = null;
  for (const x of st.all) for (const k of Object.keys(x.inscr || {})) if (--x.inscr[k] <= 0) delete x.inscr[k];
  st.party.forEach((u) => { if (u.sealed > 0) u.sealed--; });
  afterDamage(st, "turnEnd");
  if (answered && st.rules.baseChargeAt === "turnEnd") {
    st.baseChargeNow = true;
    st.party.forEach((u) => addCharge(st, u, 1 + (u.accum?.turns > 0 ? (u.accum.cats?.includes(st.curCat) ? u.accum.catRight : u.accum.right) - 1 : 0))); // 領域累積：答對 +right（指定類別 +catRight），取代原本的 +1
    st.baseChargeNow = false;
  }
  for (const u of st.party) if (u.accum && --u.accum.turns <= 0) u.accum = null;
  const snap = snapshot(st);
  if (!st.enemies.every((e) => e.dead)) { log(st, `T${st.turn + 1} 開始`); checkL(st, `T${st.turn + 1} 開始`); }
  return snap;
}

// 跑完整個任務：quest = { battles: [battleDef...] }，hands = [[turn...], ...]（每戰一組）
export function simulate(run, db, quest, hands, opts = {}) {
  const st = buildParty(run, db, opts.rules);
  const result = { battles: [], st };
  quest.battles.forEach((b, i) => {
    if (opts.onlyBattle && opts.onlyBattle !== i + 1) return;
    startBattle(st, b, i + 1);
    if (opts.start && opts.start[i + 1]) {
      const s0 = opts.start[i + 1];
      if (s0.fullStats) st.party.forEach((u) => { u.statUp = { hp: s0.fullStats, atk: s0.fullStats }; u.hp = maxHp(st, u); });
      applyStart(st, s0);
    }
    const turns = hands[i] || [];
    if (!turns.length) st.warnings.push(`第${i + 1}戰：沒有手順`);
    const snaps = [];
    for (const t of turns) {
      snaps.push(runTurn(st, t));
      if (st.enemies.every((e) => e.dead) || st.party.every((u) => u.dead)) break;
    }
    const cleared = st.enemies.every((e) => e.dead);
    if (cleared) endHeal(st);
    result.battles.push({ index: i + 1, name: b.name, turns: snaps, cleared, dead: st.party.filter((u) => u.dead).map((u) => u.name) });
    if (!cleared) st.warnings.push(`第${i + 1}戰：手順跑完敵人還沒死光`);
  });
  result.log = st.log; result.warnings = st.warnings;
  result.allAlive = st.party.every((u) => !u.dead);
  return result;
}

// 戰鬥結束後回復全體隊友 N%HP（潛能／結晶 endHeal 加總；倒下的不回）
export function endHeal(st) {
  const pct = sum(st.all.map((u) => (u.endHeal || 0) + (u.inL && !u.dead ? u.endHealL || 0 : 0))); // 第十批：endHealL＝傳奇型態時（戰鬥結束時仍處於 L）才有
  const named = (x) => sum(st.all.flatMap((o) => o.endHealNamed || []).filter((f) => f.names.some((n) => (x.card.name || "").includes(n) || (x.name || "").includes(n))).map((f) => f.pct));
  if (pct > 0) log(st, `　戰鬥結束：全體回復 ${pct}%`);
  for (const u of st.party.filter((x) => !x.dead)) { const v = pct + named(u); if (v > 0) healUnit(st, u, maxHp(st, u) * v / 100); }
}

// 從實戰中途開始（例：進 Boss 時的狀態）
export function applyStart(st, s) {
  for (const [name, v] of Object.entries(s.allies || {})) {
    const u = st.party.find((x) => x.name === name);
    if (!u) throw new Error("找不到隊員 " + name);
    Object.assign(u, v.statUp ? { statUp: v.statUp } : {});
    if (v.charge != null) u.charge = v.charge;
    if (v.k != null) u.k = v.k;
    if (v.inL != null) u.inL = v.inL;
    if (v.hp != null) u.hp = v.hp;
  }
  Object.assign(st.team, s.team || {});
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
  return { name: `${stage.name} ${key}`, battles: ids.map((b) => stage.battles[b]) };
}
