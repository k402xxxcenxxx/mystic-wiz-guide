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
  // 連鎖 1：×1.01。水題：水 1000×1.5 ＋ 火 500×1.0；火題：火 1000×1.0 ＋ 水 500×1.5
  assert.ok(Math.abs(dealt("水") - 1000 * 1.01 * 2.0) < 1);
  assert.ok(Math.abs(dealt("火") - 1000 * 1.01 * 1.75) < 1);
});

// 塔 8 w4t1／w4t3：單體 AS 的另一半各自挑剋制的敵人（火打 雷／火、水打 火／光），不跟主傷害同一個目標。
test("複屬性 AS 另一半打它剋制的敵人", () => {
  const card = { name: "犬", short: "犬", attr: ["水", "火"], base: { hp: 1000, atk: 1000 - 200 }, potentials: [], lPotentials: [], as1: { fx: [{ type: "asDamage", target: "single", eff: 0 }] } };
  const st = buildParty({ team: [{ card: "a" }] }, { cards: { a: card }, crystals: {} });
  startBattle(st, { enemies: [{ pos: "左", hp: 1e9, attr: "火" }, { pos: "右", hp: 1e9, attr: "雷" }] }, 1);
  runTurn(st, { ss: [], answer: { color: "水", target: "左" } });
  const [l, r] = st.enemies.map((e) => 1e9 - e.hp);
  assert.ok(Math.abs(l - 1000 * 1.01 * 1.5) < 1 && Math.abs(r - 500 * 1.01 * 1.5) < 1, `${l} ${r}`);
});

// 2026-12-11 初心者之塔 2（tower2b/log.tsv＋w2t2.json）：回復／強化 AS 的 4 張卡答對時也各打一下，
//   每下 ≈ ATK×1.05～1.19（連鎖 3～4，亂數 ±10%）；主線 3-1 沒有 AS 的 火之半人馬 也會打。
test("AS 不是攻擊類、或沒有 AS 的精靈，答對時也會普通攻擊（效果值 0）", () => {
  const heal = { name: "回復", short: "回", attr: ["火"], base: { hp: 1000, atk: 1000 - 200 }, potentials: [], lPotentials: [], as1: { fx: [{ type: "asHeal", pct: 10 }] } };
  const none = { ...heal, name: "無", short: "無", as1: undefined };
  for (const card of [heal, none]) {
    const st = buildParty({ team: [{ card: "a" }] }, { cards: { a: card }, crystals: {} });
    startBattle(st, { enemies: [{ pos: "中", hp: 1e9, attr: "光" }] }, 1);
    runTurn(st, { ss: [], answer: { color: "火" } });
    assert.ok(Math.abs(1e9 - st.enemies[0].hp - 1000 * 1.06 * 1.01) < 1);
  }
});

// 2026-12-11 初心者之塔 3、3、2（tower3c／3d／2c，敵人都是主屬性雷 → 火打 ×1.5）：
//   拉茲瑪（未進 L）「全體 效果值 50」÷(ATK×1.5×連鎖) ＝ 1.03／1.02／0.97 → (100＋50)%，塔妲絲露伊特「攻擊力+20」沒加上去（加的話 1.13）。
//   回復／強化 AS 的 4 張普通攻擊 ＝ ATK×1.059／1.074／1.053（51 下）。答題 3.6 秒和 15 秒每下一樣。
test("AS 傷害 ＝ ATK ×（100%＋效果值）×（1＋連鎖/100）；隊友「攻擊力提升」不加；普通攻擊 ×1.06", () => {
  const c = (name, fx) => ({ name, short: name, attr: ["火"], base: { hp: 1000, atk: 9001 - 200 }, potentials: [], lPotentials: [], as1: { fx } });
  const db = { cards: { a: c("拉茲瑪", [{ type: "asDamage", target: "all", eff: 50 }]), b: { ...c("塔妲", [{ type: "asTeamBuff", value: 20, filter: { attrs: ["火"] } }]), base: { hp: 1000, atk: 6501 - 200 } } }, crystals: {} };
  const st = buildParty({ team: [{ card: "a" }, { card: "b" }] }, db);
  startBattle(st, { enemies: [{ pos: "中", hp: 1e9, attr: "雷" }] }, 1);
  st.chain = 2;
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.ok(Math.abs(1e9 - st.enemies[0].hp - 1.03 * 1.5 * (9001 * 1.5 + 6501 * 1.06)) < 1);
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
  assert.ok(Math.abs(1e9 - st.enemies[0].hp - 1000 * 2.0 * 1.01) < 1e-6);
});

// 2026-12-11 塔 5 w3t1：賽羅「回復雷屬性隊友的HP（效果值：3），屬性越多則回復更多（效果值：2）（上限：5階段）」5 屬性 → 13%，五個值完全一致
test("AS 回復：屬性越多則回復更多（perCount）；複屬性回復更多只加在符合的隊友", async () => {
  const { parseAS } = await import("../skillfx.js");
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

test("引擎：回合結束後的 SS 傷害在敵方行動後才結算；連鎖每回合扣；左方 AS 複製", () => {
  const mk = (n, extra) => ({ name: n, short: n, attr: ["火"], base: { hp: 9800, atk: 9800 }, potentials: [], lPotentials: [], ...extra });
  const db = { cards: {
    a: mk("a", { as1: { fx: [{ type: "asDamage", target: "single", eff: 100 }] } }),
    b: mk("b", { as1: { fx: [{ type: "asCopyLeft" }] }, ss1: { cd: 1, fx: [{ type: "damage", target: "all", attrs: ["火"], pct: 100, atTurnEnd: true }, { type: "chainDrain", value: 2, turns: 3 }] } }),
  }, crystals: {} };
  const st = buildParty({ team: [{ card: "a" }, { card: "b" }] }, db, { normalAttackEff: 0 });
  startBattle(st, { enemies: [{ pos: "中", hp: 1e9, attr: "火" }] }, 1);
  st.party[1].charge = 1; st.chain = 5;
  runTurn(st, { ss: [{ pos: 2, which: 1 }], answer: { color: "火" } });
  const log = st.log.map((l) => l.msg).join("\n");
  assert.match(log, /b：回合結束後再結算傷害/);
  // a、b 各打一發 AS（b 複製 a 的 200%），再加 SS 100%；連鎖 5→6（答題）→4（回合結束扣 2）
  assert.equal(st.chain, 4);
  const asDmg = 10000 * 2 * 1.06 * 2, ss = 10000;
  assert.ok(Math.abs((1e9 - st.enemies[0].hp) / (asDmg + ss) - 1) < 0.02, String(1e9 - st.enemies[0].hp));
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

test("asSlots：只有由左數 N 張發動 AS，其餘普通攻擊（使用者 2026-12-12）", () => {
  const atk = { ...plain("攻", 1000, 1000), as1: { fx: [{ type: "asDamage", target: "single", eff: 400 }] } };
  const dealt = (slots) => {
    const st = buildParty({ team: ["x", "x"].map((card) => ({ card })) }, { cards: { x: atk }, crystals: {} }, { ...DEFAULT_RULES, asSlots: slots, normalAttackEff: 0 });
    startBattle(st, { enemies: [{ pos: "中", hp: 1e9, attr: "光" }] }, 1);
    runTurn(st, { answer: { color: "火" } });
    return 1e9 - st.enemies[0].hp;
  };
  const all = dealt(null), one = dealt(1);
  assert.ok(Math.abs(one / all - 6 / 10) < 0.02, `左 1 張 AS 500%＋右 1 張普攻 100% ＝ 全部的 6/10（實際 ${one / all}）`);
});
