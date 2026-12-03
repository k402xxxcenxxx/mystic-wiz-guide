// 結構化戰鬥履歷（debug 用）：把引擎的 st.events 畫成巢狀 <details>
// 戰 → 回合 → 階段 → 施放（誰放了什麼）→ 每一筆（來源▶目標、屬性、數值、成因）→ 倍率拆解／被擋原因
// 每層 summary 都有合計；每回合另有「遊戲式合計」四分區（敵→我傷害、我→敵傷害、我→我回復、其他→我回復），方便對遊戲截圖
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const N = (n) => Math.round(n).toLocaleString("en-US");
const ICON = { 火: "🔥", 水: "💧", 雷: "⚡", 光: "☀", 闇: "🌑", 無: "◇" };
const KIND = { unsim: "未模擬", damage: "傷害", heal: "回復", cost: "消耗HP", chain: "連鎖", charge: "充能", death: "倒下", revive: "復活", block: "未發動／被擋", cast: "施放", buff: "強化", debuff: "弱化", expire: "狀態結束" };
const SIDE = { ally: "我", enemy: "敵", field: "場", other: "其他" };
const ref = (r) => (r ? (r.side === "ally" ? `${r.pos}P ${esc(r.name)}` : r.side === "enemy" ? `敵${esc(r.pos)}` : esc(r.name)) : "—");
const side = (r) => r?.side || "other";
// 效果種類／欄位的中文（原始鍵只放在最深一層的「原始」）
const TYPE_ZH = { limitBreak: "突破極限", statUp: "能力數值提升", adversity: "逆境", reservePanels: "保留盤面", asStateSp: "AS 狀態特效", panelLink: "連結問題", panelSpecial: "盤面特殊效果", catChain: "類別連鎖", asPierce: "AS 貫穿", noDef: "無防禦", ssTwice: "雙重施放", ssAmp: "攻擊 SS 效果值提升", ssAmpAll: "攻擊 SS 效果值提升", subSeal: "封印複屬性", panelSet: "盤面轉換", enemyCurse: "敵人咒印", enemyPoison: "敵人中毒", selfDamagePct: "自傷", selfSacrifice: "犧牲", teamDamagePct: "全隊損血", cover: "掩護", hpDrain: "每回合消耗 HP", chargeUp: "充能", chainAdd: "增加連鎖", chainCounter: "連鎖反擊", chainProtect: "連鎖保護", teamHpCost: "全隊消耗 HP", chainOnHit: "連鎖強擊", chainPerKill: "擊殺加連鎖", chargePerKill: "擊殺充能", cdReduce: "縮短 SS 回合", allyFixedDmg: "固定傷害（我方）", attrSwap: "反轉屬性", unswap: "解除反轉", asMult: "AS 倍率強化", asExtra: "雙重 AS", asBoostTeam: "AS 強化", counter: "物理反擊", timedKill: "虛無之瞳", copySkill: "技能複製", regen: "持續回復", ssReuse: "SS 使用次數 +1", chargeTeam: "全隊充能", chargeSelf: "自己充能", chargeLeft: "左方充能", sealImmune: "封印失效", abnImmune: "異常狀態失效", swapImmune: "反轉失效", subConv: "複屬性轉換", cleanseFear: "解除恐怖", ssField: "SS 領域", chargeSide: "旁邊充能", asAll: "AS 全體化", chargeNeighbors: "相鄰充能", atkBuff: "攻擊提升", engrave: "刻印", dodge: "迴避", duelLock: "決鬥鎖定", duel: "決鬥", teamReduce: "減傷", allyBlock: "阻隔傷害", guts: "起死回生", revive: "復活", delay: "延遲", selfSeal: "自我封印", crystalNullify: "結晶無效", crystalBomb: "結晶彈", attrWeaken: "屬性弱化", dispel: "解除效果", curseGuard: "詛咒防護", fieldChain: "重擊連鎖領域", asPartyReduce: "答題時全隊減傷", asTeamCost: "全隊 HP 代價", asSelfCost: "自己 HP 代價", asSelfCharge: "自己充能", asGuts: "賦予起死回生", asChargeRight: "右方充能", asAllyBlock: "阻隔傷害", asChain: "增加連鎖（當回合）", asChainAdd: "增加連鎖", asRightNeighborMult: "右方 AS 倍率", ironwall: "鐵壁", reflect: "技能反擊", barrier: "結界", damageBlock: "阻隔傷害", defense: "防禦", absorb: "屬性吸收", ssResist: "SS 耐性", asResist: "AS 耐性", resurrect: "復甦", hpUp: "HP 上升", taunt: "挑釁", seal: "封印", fear: "恐怖", curse: "詛咒", allyPoison: "我方中毒", panelChange: "盤面變換", asSpecial: "AS 特殊變化", reverseField: "反轉力場", typeChange: "類型變化", healReverse: "回復反轉", swapAttr: "反轉屬性", forceAdvance: "強制前進", timeJump: "時間跳躍", deathClock: "死亡秒針", chainReset: "連鎖歸零", chainDown: "連鎖減少", chainLock: "連鎖封印", allyWeaken: "我方受傷提升", statReset: "能力數值重置", skillDischarge: "技能放電", panicShout: "恐慌吶喊", lawReverse: "法則反轉", charge: "蓄力", split: "分裂", escape: "逃走", asCounter: "物理反擊", asCounterMulti: "多重物理反擊", chargeAllies: "給我方加速", ssSteal: "盜取 SS", crystalSteal: "奪取結晶" };
Object.assign(TYPE_ZH, { ssLimit: "SS 使用次數限制", ssLimitRefund: "SS 可使用次數增加", asCover: "答題時隊友傷害比例化（掩護）", asTeamBuffMult: "複屬性強化攻擊倍數", asRepeat: "AS 重複發動", asChargeLeft: "左方充能" });
const KEY_ZH = { value: "效果值", turns: "回合數", pct: "比例%", mult: "倍率", stages: "階段數", cap: "上限", who: "對象", to: "對象", self: "僅自己", filter: "條件", attrs: "屬性", attr: "屬性", rate: "減免%", times: "次數", eff: "加重", atk: "攻擊", hp: "HP", stat: "能力", selfChargeIfNot: "未突破時自己充能", selfChargeIfNotLB: "未突破時自己充能", c1: "1 色", c2: "2 色", c3: "3 色" };
const zh = (t) => TYPE_ZH[t] || t;

// 一筆事件的合計貢獻：{ dmgOut：我→敵傷害, dmgIn：敵→我傷害, selfLoss：其他→我方損失, healSelf：我→我回復, healOther：其他→我回復 }
function tally(evs) {
  const t = { dmgOut: 0, dmgIn: 0, selfLoss: 0, healSelf: 0, healOther: 0 };
  for (const e of evs) {
    const a = e.amount || 0;
    if (e.kind === "damage") { if (side(e.tgt) === "enemy") t.dmgOut += a; else if (side(e.src) === "enemy") t.dmgIn += a; else t.selfLoss += a; }
    else if (e.kind === "cost") t.selfLoss += a;
    else if (e.kind === "heal" && side(e.tgt) === "ally") { if (side(e.src) === "ally") t.healSelf += a; else t.healOther += a; }
  }
  return t;
}
const chips = (evs) => {
  const t = tally(evs), o = [];
  if (t.dmgOut) o.push(`<b class="bo">我→敵 ${N(t.dmgOut)}</b>`);
  if (t.dmgIn) o.push(`<b class="bi">敵→我 ${N(t.dmgIn)}</b>`);
  if (t.selfLoss) o.push(`<b class="bi">損失 ${N(t.selfLoss)}</b>`);
  if (t.healSelf + t.healOther) o.push(`<b class="bh">回復 ${N(t.healSelf + t.healOther)}</b>`);
  return o.length ? `<span class="bt">${o.join(" ")}</span>` : "";
};

function row(e, kids) {
  const attr = e.attr ? `<span class="a${esc(e.attr)}">${ICON[e.attr] || esc(e.attr)}</span>` : "";
  const blocked = e.blocked?.length ? e.blocked.map((b) => `${esc(b.by)}${b.amount ? ` −${N(b.amount)}` : ""}${b.note ? `（${esc(b.note)}）` : ""}`) : [];
  const mods = e.mods ? Object.entries(e.mods).map(([k, v]) => `${esc(k)} ${Array.isArray(v) ? v.join("、") : typeof v === "number" ? (Number.isInteger(v) ? N(v) : +v.toFixed(4)) : esc(v)}`) : [];
  const num = e.kind === "damage" || e.kind === "heal" || e.kind === "cost" || e.kind === "chain" || e.kind === "charge" ? `${e.kind === "chain" || e.kind === "charge" ? (e.amount > 0 ? "+" : "") + N(e.amount) : N(e.amount)}` : "";
  const plain = ["buff", "debuff", "expire", "block", "unsim"].includes(e.kind);
  const tg = e.tgts?.length ? e.tgts.map((r) => (r.side === "ally" ? `${r.pos}P` : r.side === "enemy" ? `敵${esc(r.pos)}` : esc(r.name))).join("、") : "";
  if (e.kind === "unsim") return `<details class="bl r"><summary><span class="bk bw">⚠ 未模擬（備註）</span> <span class="bw">${esc(e.note)}</span></summary><div class="muted">這段敵方備註只是文字，引擎沒有模擬它的效果。</div></details>`;
  const head = `<span class="bk">${KIND[e.kind] || e.kind}</span> ${e.src && e.kind !== "death" && !plain ? ref(e.src) + " ▶ " : ""}${e.tgt ? ref(e.tgt) : ""} ${plain ? `<b>${esc(zh(e.note || ""))}</b>` + (tg ? ` ▶ ${tg}` : "") + (e.fx && e.fx.value != null && typeof e.fx.value !== "object" ? ` ${esc(e.fx.value)}` : "") + (e.fx?.turns ? ` ${esc(e.fx.turns)} 回合` : "") : ""} ${attr} <span class="bn ${e.kind}">${num}</span>${e.raw != null && Math.round(e.raw) !== Math.round(e.amount) ? ` <span class="muted">（減免前 ${N(e.raw)}）</span>` : ""}${blocked.length ? ` <span class="bb">⛨${blocked.length}</span>` : ""}`;
  const fx = e.fx && Object.keys(e.fx).length ? `<div class="muted">內容：${Object.entries(e.fx).filter(([k]) => k !== "原始").map(([k, v]) => `${esc(KEY_ZH[k] || k)} ${esc(v)}`).join("｜")}</div>${e.fx.原始 ? `<div class="muted">原始分段值：${Object.entries(e.fx.原始).map(([k, v]) => `${esc(KEY_ZH[k] || k)} ${esc(v)}`).join("｜")}</div>` : ""}<div class="muted">原始鍵：${esc(e.note)}</div>` : "";
  const meta = `<div class="muted">成因：${esc(e.cause || "—")}${e.causeType ? `（${esc(e.causeType)}）` : ""}${e.note ? `｜${esc(e.note)}` : ""}</div>`;
  const body = `${meta}${fx}${mods.length ? `<div class="muted">倍率：${mods.join("｜")}</div>` : ""}${blocked.length ? `<div class="bb">被擋：${blocked.join("；")}</div>` : ""}${kids || ""}`;
  return `<details class="bl r"><summary>${head}</summary>${body}</details>`;
}

// 施放節點：底下掛它造成的所有事件
function castNode(c, kidsOf) {
  const all = []; const walk = (id) => { for (const k of kidsOf.get(id) || []) { all.push(k); walk(k.id); } }; walk(c.id);
  const kind = c.causeType ? `${esc(c.causeType)}` : "";
  const hits = all.filter((k) => k.kind === "damage" && side(k.tgt) === "enemy"), zero = hits.filter((k) => !k.amount).length;
  const hitTxt = hits.length ? `<span class="muted">${hits.length} 擊${zero ? `，${zero} 擊 0（${[...new Set(hits.filter((k) => !k.amount).flatMap((k) => (k.blocked || []).map((b) => b.by)))].join("、") || "無傷"}）` : ""}</span>` : "";
  const fxL = all.filter((k) => k.kind === "buff" || k.kind === "debuff"), fxN = fxL.length, fxTxt = fxN ? `<span class="muted">${fxN} 項效果：${esc(fxL.map((k) => zh(k.note)).slice(0, 4).join("、"))}${fxN > 4 ? "…" : ""}</span>` : "";
  const unN = all.filter((k) => k.kind === "unsim").length, unTxt = unN ? `<span class="bw">⚠ 未模擬（備註）</span>` : "";
  const nothing = all.length === 0 ? `<span class="bb">沒有任何效果</span>` : "";
  const empty = all.length === 0 && c.causeType === "潛能"; // 沒產生任何事件的潛能施放：預設收起，「顯示空項目」才看得到
  const fx = c.fx?.length ? `<div class="muted">效果：${esc(c.fx.join("、"))}</div>` : "";
  const mods = c.mods ? `<div class="muted">${Object.entries(c.mods).map(([k, v]) => `${esc(k)} ${typeof v === "number" && !Number.isInteger(v) ? +v.toFixed(3) : esc(v)}`).join("｜")}</div>` : "";
  const kids = (kidsOf.get(c.id) || []).map((k) => (k.kind === "cast" ? castNode(k, kidsOf) : row(k))).join("") || `<div class="muted">（沒有數值事件）</div>`;
  return `<details class="bl c${empty ? " empty" : ""}"><summary><span class="bk">${kind}</span> <b>${ref(c.src)}</b> ${esc(c.cause || "")} ${chips(all)} ${hitTxt}${fxTxt}${unTxt}${nothing}</summary>${c.note ? `<div class="muted">${esc(c.note)}</div>` : ""}${fx}${mods}${kids}</details>`;
}

// 遊戲同款四分區（再加「其他→我方 損失」）
function gameZones(evs) {
  const rows = evs.filter((e) => e.amount && ["damage", "heal", "cost"].includes(e.kind));
  const Z = [
    ["敵人 → 我方：合計傷害", (e) => e.kind === "damage" && side(e.tgt) === "ally" && side(e.src) === "enemy"],
    ["我方 → 敵人：合計傷害", (e) => e.kind === "damage" && side(e.tgt) === "enemy"],
    ["我方 → 我方：合計回復量", (e) => e.kind === "heal" && side(e.tgt) === "ally" && side(e.src) === "ally"],
    ["其他 → 我方：合計回復量", (e) => e.kind === "heal" && side(e.tgt) === "ally" && side(e.src) !== "ally"],
    ["其他 → 我方：損失（自傷、毒、消耗）", (e) => (e.kind === "cost" || (e.kind === "damage" && side(e.tgt) === "ally" && side(e.src) !== "enemy"))],
  ];
  return Z.map(([title, f]) => {
    const l = rows.filter(f), tot = l.reduce((a, e) => a + e.amount, 0);
    return `<details class="bl z"><summary>${title}：<b>${N(tot)}</b> <span class="muted">${l.length} 筆</span></summary>${l.map((e) => row(e)).join("") || `<div class="muted">（無）</div>`}</details>`;
  }).join("");
}

function turnNode(turn, evs, open) {
  const kidsOf = new Map(), top = [];
  const ids = new Set(evs.map((e) => e.id));
  for (const e of evs) { if (e.parent != null && ids.has(e.parent)) (kidsOf.get(e.parent) || kidsOf.set(e.parent, []).get(e.parent)).push(e); else top.push(e); }
  const phases = []; for (const e of top) { let p = phases.find((x) => x.name === e.phase); if (!p) phases.push((p = { name: e.phase, list: [] })); p.list.push(e); }
  const inPhase = (p) => evs.filter((e) => e.phase === p.name);
  const body = phases.map((p) => `<details class="bl p"><summary><b>${esc(p.name || "—")}</b> ${chips(inPhase(p))}</summary>${p.list.map((e) => (e.kind === "cast" ? castNode(e, kidsOf) : row(e))).join("")}</details>`).join("");
  return `<details class="bl t" ${open ? "open" : ""}><summary><b>${turn === 0 ? "先制（開場）" : `第 ${turn} 回合`}</b> ${chips(evs)}</summary>${body}<details class="bl g"><summary>遊戲式合計（四分區，對照遊戲截圖）</summary>${gameZones(evs)}</details></details>`;
}

// events：st.events；opts.battle／opts.turns：只看某一戰／某幾回合（turn 0＝先制）；opts.open：預設展開
let showEmpty = false;
if (typeof document !== "undefined") document.addEventListener("change", (ev) => { const t = ev.target; if (t?.classList?.contains("blEmpty")) { showEmpty = t.checked; document.querySelectorAll(".blroot").forEach((r) => { r.classList.toggle("showEmpty", showEmpty); const c = r.querySelector(".blEmpty"); if (c) c.checked = showEmpty; }); } });
export function battleLogHtml(events, opts = {}) {
  const list = (events || []).filter((e) => (opts.battle == null || e.battle === opts.battle) && (!opts.turns || opts.turns.includes(e.turn)));
  if (!list.length) return `<div class="muted">沒有事件。</div>`;
  const battles = [...new Set(list.map((e) => e.battle))];
  return BL_STYLE + `<div class="blroot${showEmpty ? " showEmpty" : ""}"><label class="muted"><input type="checkbox" class="blEmpty" ${showEmpty ? "checked" : ""}> 顯示空項目（沒有效果的潛能施放）</label>` + battles.map((b) => {
    const be = list.filter((e) => e.battle === b), turns = [...new Set(be.map((e) => e.turn))].sort((x, y) => x - y);
    const inner = turns.map((t) => turnNode(t, be.filter((e) => e.turn === t), opts.open)).join("");
    return opts.battle != null ? inner : `<details class="bl b" open><summary><b>第 ${b} 戰</b> ${chips(be)}</summary>${inner}</details>`;
  }).join("") + "</div>";
}

const BL_STYLE = `<style>
.bl { margin:2px 0 2px 0; border-left:2px solid var(--line); padding-left:6px; font-size:12px; line-height:1.45; min-width:0; }
.bl > summary { cursor:pointer; overflow-wrap:anywhere; }
.bl.b, .bl.t { border-left-color:var(--accent); } .bl.p { border-left-color:var(--muted); } .bl.c { border-left-color:var(--ok); } .bl.z { border-left-color:var(--bad); }
.bl .muted { font-size:11px; overflow-wrap:anywhere; }
.bl .bk { display:inline-block; background:var(--bg); border:1px solid var(--line); border-radius:4px; padding:0 4px; font-size:11px; }
.bl .bt b { font-weight:600; margin-right:4px; } .bl .bo { color:var(--ok); } .bl .bi { color:var(--bad); } .bl .bh { color:var(--accent); }
.bl .bn { font-weight:700; } .bl .bn.damage { color:var(--bad); } .bl .bn.heal { color:var(--ok); }
.bl .bb { color:var(--bad); font-size:11px; overflow-wrap:anywhere; }
.bl.r { border-left-color:transparent; }
.blroot:not(.showEmpty) .bl.empty { display:none; }
.bl .bw { color:#b26b00; } .bl .bk.bw { border-color:#b26b00; }
</style>`;