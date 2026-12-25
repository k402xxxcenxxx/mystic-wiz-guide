// 回歸測試：2026-12-10 初心者之塔 第2階層（新帳號，adb 讀精靈詳情面板，sim/runs/validate/tower2/t3*.json）
// 安格菈放 純屬性強化（上限值 3000、4000，5 隻單火 → 100%）：
//   其他人 ATK +2800、HP 上限 +4000、HP +4000；安格菈自己 HP 上限 +3500，HP 補到全滿。
//   差額 = 她放 SS 離開 L，失去 L 潛能「全隊 ATK +200」「自己 HP +500」。
import test from "node:test";
import assert from "node:assert/strict";
import { buildParty, startBattle, runTurn, maxHp, atkOf, DEFAULT_RULES } from "../engine.js";

const plain = (name, hp, atk) => ({ name, short: name, attr: ["火"], base: { hp, atk }, potentials: [], lPotentials: [] });
// base 已扣掉瑪娜 200，數值取 t3.json（L 中、強化前）倒推
const angela = {
  ...plain("安格菈", 0, 0),
  lPotentials: [
    { fx: [{ type: "lTeamStat", stat: "atk", value: 200 }] },
    { fx: [{ type: "lSelfStat", stat: "hp", value: 500 }] },
  ],
  ss1: { name: "安格菈之盒*", type: "純屬性強化", cd: 4, fx: [{ type: "statUp", who: { pure: "火" }, atk: 3000, hp: 4000, scale: "pure" }], parse: { status: "full" } },
};
const db = {
  cards: {
    a: plain("拉茲瑪", 7095 - 200, 10801 - 200 - 200),
    b: plain("塔妲絲露伊特", 10265 - 200, 6801 - 200 - 200),
    c: plain("愛蜜兒", 10645 - 200, 6378 - 200 - 200),
    d: plain("芙繆", 11215 - 200, 6371 - 200 - 200),
    e: { ...angela, base: { hp: 10115 - 500 - 200, atk: 6715 - 200 - 200 } },
  },
  crystals: {},
};
const run = { team: ["a", "b", "c", "d", "e"].map((card) => ({ card })) };

test("純屬性強化：施放者離開 L，全隊失去 L 的 ATK +200、施放者失去 HP +500；HP 不超過上限", () => {
  const st = buildParty(run, db);
  startBattle(st, { enemies: [{ pos: "中", hp: 1e9, attr: "雷" }] }, 1);
  st.party.forEach((u) => { u.inL = true; });
  const hp0 = [6925, 10113, 10450, 11051, 9952];
  st.party.forEach((u, i) => { u.hp = hp0[i]; });
  st.party[4].charge = 4;
  assert.deepEqual(st.party.map((u) => [maxHp(st, u), atkOf(st, u)]), [[7095, 10801], [10265, 6801], [10645, 6378], [11215, 6371], [10115, 6715]]);
  runTurn(st, { ss: [{ pos: 5, which: 1 }], answer: null });
  assert.deepEqual(st.party.map((u) => atkOf(st, u)), [13601, 9601, 9178, 9171, 9515]);
  assert.deepEqual(st.party.map((u) => maxHp(st, u)), [11095, 14265, 14645, 15215, 13615]);
  assert.deepEqual(st.party.map((u) => u.hp), [10925, 14113, 14450, 15051, 13615]);
});

// 2026-12-10 初心者之塔 6（tower6/w3t3*.json）：融合強化 已在身上時再放一次
//   HP 上限不再增加（不疊加），但每個人 HP +3500（夾上限）→ 全員補滿（7735→8585 等，缺的都 <3500）。
test("能力值提升（依屬性數／精靈數放大的那種）不疊加；再放一次時 HP 仍 +效果值（夾上限）", () => {
  const card = (name, attr) => ({ name, short: name, attr, base: { hp: 5000, atk: 5000 }, potentials: [], lPotentials: [] });
  const caster = { ...card("賽羅浦斯特", ["闇", "雷"]), ss1: { name: "融合強化", type: "融合強化", cd: 4, fx: [{ type: "statUp", filter: { attr: "雷" }, atk: 3500, hp: 3500, scale: "attrs" }], parse: { status: "full" } } };
  const db = { cards: { a: card("a", ["火", "雷"]), b: card("b", ["水", "雷"]), c: card("c", ["光", "雷"]), d: card("d", ["雷"]), e: caster }, crystals: {} };
  const st = buildParty({ team: ["a", "b", "c", "d", "e"].map((c) => ({ card: c })) }, db);
  startBattle(st, { enemies: [{ pos: "中", hp: 1e9, attr: "火" }] }, 1);
  const max0 = st.party.map((u) => maxHp(st, u));
  st.party[4].charge = 4;
  runTurn(st, { ss: [{ pos: 5, which: 1 }], answer: null });
  assert.deepEqual(st.party.map((u) => maxHp(st, u)), max0.map((m) => m + 3500));
  st.party.forEach((u, i) => { u.hp = maxHp(st, u) - [850, 3600, 100, 0, 922][i]; });
  st.party[4].charge = 4;
  runTurn(st, { ss: [{ pos: 5, which: 1 }], answer: null });
  assert.deepEqual(st.party.map((u) => maxHp(st, u)), max0.map((m) => m + 3500));
  assert.deepEqual(st.party.map((u) => maxHp(st, u) - u.hp), [0, 100, 0, 0, 0]);
});

// 2026-12-10 主線 1-1（story1c/w3t1.json＋錄影 r2）：卡多琳 AS「消耗全體隊友MAXHP的10%」
//   畫面上每人扣 350／350／322／209／194＝floor(MAXHP×10%)；放兩次後 3225→2581（不是 2580）。
test("AS 代價：每人扣 floor(MAXHP×N%)，連放兩次各自捨去", () => {
  const card = (name, hp, attr) => ({ name, short: name, attr, base: { hp: hp - 200, atk: 100 }, potentials: [], lPotentials: [] }); // 瑪娜 +200
  const nurse = { ...card("卡多琳", 3225, ["水", "雷"]), as1: { fx: [{ type: "asTeamCost", pct: 10 }] } };
  const db = { cards: { a: card("a", 3501, ["水"]), b: card("b", 3506, ["水"]), c: nurse, d: card("d", 2097, ["水"]), e: card("e", 1947, ["火"]) }, crystals: {} };
  const st = buildParty({ team: ["a", "b", "c", "d", "e"].map((c) => ({ card: c })) }, db);
  startBattle(st, { enemies: [{ pos: "中", hp: 1e9, attr: "火", atkTurn: 99 }] }, 1);
  runTurn(st, { ss: [], answer: { color: "雷" } });
  assert.deepEqual(st.party.map((u) => maxHp(st, u) - u.hp), [350, 350, 322, 209, 194]);
  runTurn(st, { ss: [], answer: { color: "雷" } });
  assert.deepEqual(st.party.map((u) => u.hp), [2801, 2806, 2581, 1679, 1559]);
});

// 2026-12-10 主線 2-1／3-1：只有 火之半人馬 出手、敵人沒死的 22 個 AS 樣本（story/3-1/samples.tsv、REPORT.md）
//   傷害÷ATK 依目標屬性：打雷 ≈1.5 倍、打火 1 倍、打水 ≈0.5 倍（各組平均 0.53／0.50／0.52，同在 ±10% 亂數內）。
test("屬性倍率：剋 1.5、同 1、被剋 0.5", async () => {
  const { aff } = await import("../engine.js");
  assert.deepEqual([aff("火", "雷"), aff("火", "火"), aff("火", "水")], [1.5, 1, 0.5]);
});

// 2026-12-11 初心者之塔 8（tower8b/log.tsv 傷害LOG）：水／火複屬性的 AS，每一下分成「水」「火」兩筆。
//   除掉屬性倍率後，對上題目顏色的那筆 ≈ 另一筆的 2 倍（水題 27 組平均 ≈2.0；火題 3 組倒過來 ≈0.5）。
test("複屬性 AS：題目顏色的屬性打全額，另一個屬性打一半", () => {
  const card = { name: "犬巫女", short: "犬", attr: ["水", "火"], base: { hp: 1000, atk: 1000 - 200 }, potentials: [], lPotentials: [], as1: { fx: [{ type: "asDamage", target: "single", eff: 0 }] } };
  const dealt = (color) => {
    const st = buildParty({ team: [{ card: "a" }] }, { cards: { a: card }, crystals: {} });
    startBattle(st, { enemies: [{ pos: "中", hp: 1e9, attr: "火" }] }, 1);
    runTurn(st, { ss: [], answer: { color } });
    return 1e9 - st.enemies[0].hp;
  };
  // 連鎖 1：×1.01。水題：（全額 1.5 ＋ 半額 0.5）÷2；火題：（火 1.0 ＋ 水 0.75）÷2
  assert.ok(Math.abs(dealt("水") - 500 * 1.01 * 2.0) < 1);
  assert.ok(Math.abs(dealt("火") - 500 * 1.01 * 1.75) < 1);
});

// 塔 8 w4t1／w4t3：單體 AS 的另一半各自挑剋制的敵人（火打 雷／火、水打 火／光），不跟主傷害同一個目標（實測時都沒指定目標）。
test("複屬性 AS 另一半打它剋制的敵人", () => {
  const card = { name: "犬", short: "犬", attr: ["水", "火"], base: { hp: 1000, atk: 1000 - 200 }, potentials: [], lPotentials: [], as1: { fx: [{ type: "asDamage", target: "single", eff: 0 }] } };
  const st = buildParty({ team: [{ card: "a" }] }, { cards: { a: card }, crystals: {} });
  startBattle(st, { enemies: [{ pos: "左", hp: 1e9, attr: "火" }, { pos: "右", hp: 1e9, attr: "雷" }] }, 1);
  runTurn(st, { ss: [], answer: { color: "水" } });
  const [l, r] = st.enemies.map((e) => 1e9 - e.hp);
  assert.ok(Math.abs(l - 500 * 1.01 * 1.5) < 1 && Math.abs(r - 250 * 1.01 * 1.5) < 1, `${l} ${r}`);
});

// 答題傷害 ＝ ATK÷2 ×（100＋效果值＋隊友強化）% × 連鎖 × 屬性，連擊平分；沒有攻擊類 AS 的精靈也打一下（效果值 0）。
//   塔 3／7／10 共 110 下，實測÷公式平均 1.011、標準差 0.056（亂數約 ±10%）。2026-12-25 重算；
//   先前寫的「ATK×1、不吃隊友強化、普通攻擊 ×1.06」是分析錯：把剋制 ×1.5 算了兩次。
const near = (sim, real, tol, what) => assert.ok(Math.abs(sim / real - 1) < tol, `${what} 模擬 ${Math.round(sim)}，實測平均 ${real}`);
const c = (name, attr, atk, fx) => ({ name, short: name, attr, base: { hp: 9000, atk: atk - 200 }, potentials: [], lPotentials: [], as1: fx && { fx } }); // 瑪娜 +200
const hitsOf = (cards, enemy, color, chain) => { // 每位精靈每個屬性打出的每一下
  const st = buildParty({ team: cards.map((_, i) => ({ card: String(i) })) }, { cards: Object.fromEntries(cards.map((x, i) => [i, x])), crystals: {} });
  startBattle(st, { enemies: [{ pos: "中", hp: 1e9, attr: enemy }] }, 1);
  st.chain = chain - 1; // 答對這題 +1
  runTurn(st, { ss: [], answer: { color } });
  return (name, attr) => st.events.filter((e) => e.kind === "damage" && e.src.name === name && e.attr === attr).map((e) => e.amount);
};
test("答題傷害：塔 3 第 3 波（單火隊，拉茲瑪 全體 80、塔妲 強化 40，敵人雷；兩次共 8 回合的平均，平均連鎖 3.6）", () => {
  const boost = { type: "asTeamBuff", value: 40, filter: { attrs: ["火"] } }, heal = [{ type: "asHeal", pct: 12 }];
  const h = hitsOf([{ ...c("拉茲瑪", ["火"], 10801, [{ type: "asDamage", target: "all", eff: 80 }]), potentials: [{ fx: [{ type: "dmgMult", value: 1.1 }] }] }, c("塔妲", ["火"], 6801, [boost]), c("愛蜜兒", ["火"], 6378, heal), c("芙繆", ["火"], 6371, heal)], "雷", "火", 4);
  near(h("拉茲瑪", "火")[0], 20317, 0.05, "拉茲瑪"); near(h("塔妲", "火")[0], 7299, 0.05, "塔妲（強化）"); near(h("愛蜜兒", "火")[0], 6990, 0.05, "愛蜜兒（回復）"); near(h("芙繆", "火")[0], 7259, 0.05, "芙繆（回復）");
});
test("答題傷害：沒有 AS 的卡也打一下（主線 3-1 火之半人馬 ATK 2030，連鎖 9 打火 1142）", () => near(hitsOf([c("馬", ["火"], 2030)], "火", "火", 9)("馬", "火")[0], 1142, 0.1, "火之半人馬"));
test("答題傷害：塔 7 第 2 回合（賽羅 3 連擊平分、希瑞爾 火／水 答水題時水全額）", () => {
  const h = hitsOf([c("賽羅", ["水", "火"], 6255, [{ type: "asDamage", target: "single", eff: 100, hits: 3 }]), c("希瑞爾", ["火", "水"], 5601), c("強化", ["水", "火"], 5984, [{ type: "asTeamBuff", value: 70, filter: { attrs: ["水"] } }])], "火", "水", 1);
  assert.equal(h("賽羅", "水").length, 3);
  near(h("賽羅", "水")[0], 4355, 0.05, "賽羅 水"); near(h("賽羅", "火")[0], 1427, 0.05, "賽羅 火"); near(h("希瑞爾", "水")[0], 7563, 0.1, "希瑞爾 水"); near(h("希瑞爾", "火")[0], 2598, 0.1, "希瑞爾 火");
});

// 2026-12-25 庫耶斯×ARTT 2-1（自動實戰 3 次，sim/runs/validate/couyes-2-1）
test("知識驅動答錯：AS 照放、連鎖不變，但沒有「若回答快」加成（拉茲瑪 實測 10,539／10,864）", () => {
  const dealt = (wrong) => {
    const boost = [{ type: "asTeamBuff", value: 60, filter: { attrs: ["水"] }, extra: [{ cond: { fastAnswer: true }, eff: 40 }] }];
    const st = buildParty({ team: [{ card: "a" }, { card: "b" }] }, { cards: { a: { ...c("拉茲瑪", ["水"], 8901, [{ type: "asDamage", target: "all", eff: 50 }]), potentials: [{ fx: [{ type: "dmgMult", value: 1.1 }] }] }, b: c("賽羅", ["水", "闇"], 8855, boost) }, crystals: {} });
    st.knowledgeDrive = true; startBattle(st, { enemies: [{ pos: "中", hp: 1e9, attr: "水" }] }, 1);
    st.chain = 1;
    runTurn(st, { ss: [], answer: { color: "水", wrong, time: 0.7 } });
    return [st.events.find((e) => e.kind === "damage" && e.src.name === "拉茲瑪").amount, st.chain];
  };
  const [w, cw] = dealt(true), [r, cr] = dealt(false);
  assert.deepEqual([cw, cr], [1, 2]);
  assert.ok(Math.abs(w / r - (210 * 1.01) / (250 * 1.02)) < 1e-9, `${w} ${r}`);
});
test("沒指定目標、也沒有剋制的敵人：打第一隻活著的，不挑倍率高的", () => {
  const st = buildParty({ team: [{ card: "a" }] }, { cards: { a: c("賽羅", ["水"], 1000) }, crystals: {} });
  startBattle(st, { enemies: [{ pos: "左", hp: 1e9, attr: "雷" }, { pos: "右", hp: 1e9, attr: "闇" }] }, 1);
  runTurn(st, { ss: [], answer: { color: "水" } });
  assert.deepEqual(st.enemies.map((e) => e.hp < 1e9), [true, false]);
});

// 回復量捨去小數：塔 6 AS 回復 15%（HP 上限 8585 → 1287）、SS 回復 25%（→ 2146）；塔 8 潛在回復 10%（6355 → 635）。
test("AS 回復量捨去小數", () => {
  const card = { name: "回", short: "回", attr: ["火"], base: { hp: 8585 - 200, atk: 100 }, potentials: [], lPotentials: [], as1: { fx: [{ type: "asHeal", pct: 15 }] } };
  const st = buildParty({ team: [{ card: "a" }] }, { cards: { a: card }, crystals: {} });
  startBattle(st, { enemies: [{ pos: "中", hp: 1e9, attr: "光" }] }, 1);
  st.party[0].hp = 1000;
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.equal(st.party[0].hp, 1000 + 1287);
});

// 塔 7、8（tower7c、tower7d、tower8b）：賽羅浦斯特「連續攻擊敵方單體3次（效果值：100）」每一下 ＝ 總倍率 (100%＋100) 的 1/3。
test("AS 連擊：效果值平分到每一下", () => {
  const card = { name: "連", short: "連", attr: ["火"], base: { hp: 1000, atk: 1000 - 200 }, potentials: [], lPotentials: [], as1: { fx: [{ type: "asDamage", target: "single", eff: 100, hits: 3 }] } };
  const st = buildParty({ team: [{ card: "a" }] }, { cards: { a: card }, crystals: {} });
  startBattle(st, { enemies: [{ pos: "中", hp: 1e9, attr: "光" }] }, 1);
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.ok(Math.abs(1e9 - st.enemies[0].hp - 1000 / 2 * 2.0 * 1.01) < 1e-6);
});

// 2026-12-11 塔 5 w3t1：賽羅「回復雷屬性隊友的HP（效果值：3），屬性越多則回復更多（效果值：2）（上限：5階段）」5 屬性 → 13%，五個值完全一致
test("AS 回復：屬性越多則回復更多（perCount）；複屬性回復更多只加在符合的隊友", async () => {
  const { parseAS } = await import("../skillfx-more.js");
  const heal = parseAS("回復雷屬性隊友的HP（效果值：3），隊伍中精靈持有的屬性越多則回復更多（效果值：2）（上限：5階段）");
  assert.equal(heal.status, "full");
  const attrs = [["雷", "火"], ["水", "雷"], ["光", "雷"], ["雷", "闇"], ["雷"]];
  const maxes = [7085, 8855, 8455, 7955, 9955];
  const cards = Object.fromEntries(attrs.map((a, i) => [i, { name: "c" + i, short: "c" + i, attr: a, base: { hp: maxes[i] - 200, atk: 1000 }, potentials: [], lPotentials: [], ...(i === 3 ? { as1: { fx: heal.fx } } : {}) }]));
  const st = buildParty({ team: attrs.map((_, i) => ({ card: String(i) })) }, { cards, crystals: {} });
  startBattle(st, { enemies: [{ pos: "中", hp: 1e9, attr: "火" }] }, 1);
  st.party.forEach((u) => { u.hp = 1; });
  runTurn(st, { answer: { color: "雷" } });
  assert.deepEqual(st.party.map((u) => u.hp - 1), [921, 1151, 1099, 1034, 1294]);
  const sub = parseAS("回復水屬性隊友的HP（效果值：9），複屬性為光屬性時回復更多（效果值：8）");
  assert.equal(sub.status, "full");
  assert.deepEqual(sub.fx[0].subBonus, { attrs: ["光"], except: false, value: 8 });
});

// 2026-12-11 塔 10 第 2 波：鐵壁中答對，26 下傷害全部是 1
test("鐵壁：每一下 1 點傷害", () => {
  const db = { cards: { a: { name: "a", short: "a", attr: ["火"], base: { hp: 5000, atk: 5000 }, potentials: [], lPotentials: [], as1: { fx: [{ type: "asDamage", target: "single", eff: 100, hits: 3 }] } } }, crystals: {} };
  const st = buildParty({ team: [{ card: "a" }] }, db, { normalAttackEff: 0 });
  startBattle(st, { enemies: [{ pos: "中", hp: 1000, attr: "雷" }] }, 1);
  st.enemies[0].ironwall = true;
  runTurn(st, { answer: { color: "火" } });
  assert.equal(st.enemies[0].hp, 997);
});

test("asSlots：只有由左數 N 張發動 AS，其餘不出手（使用者 2026-12-12）", () => {
  const atk = { ...plain("攻", 1000, 1000), as1: { fx: [{ type: "asDamage", target: "single", eff: 400 }] } };
  const dealt = (slots) => {
    const st = buildParty({ team: ["x", "x"].map((card) => ({ card })) }, { cards: { x: atk }, crystals: {} }, { ...DEFAULT_RULES, asSlots: slots, normalAttackEff: 0 });
    startBattle(st, { enemies: [{ pos: "中", hp: 1e9, attr: "光" }] }, 1);
    runTurn(st, { answer: { color: "火" } });
    return 1e9 - st.enemies[0].hp;
  };
  const all = dealt(null), one = dealt(1);
  assert.ok(Math.abs(one / all - 5 / 10) < 0.02, `左 1 張 AS 500%，右 1 張不出手（main：沒有普通攻擊） ＝ 全部的一半（實際 ${one / all}）`);
});
