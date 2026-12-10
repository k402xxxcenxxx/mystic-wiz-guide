// 回歸測試：2026-12-10 初心者之塔 第2階層（新帳號，adb 讀精靈詳情面板，sim/runs/validate/tower2/t3*.json）
// 安格菈放 純屬性強化（上限值 3000、4000，5 隻單火 → 100%）：
//   其他人 ATK +2800、HP 上限 +4000、HP +4000；安格菈自己 HP 上限 +3500，HP 補到全滿。
//   差額 = 她放 SS 離開 L，失去 L 潛能「全隊 ATK +200」「自己 HP +500」。
import test from "node:test";
import assert from "node:assert/strict";
import { buildParty, startBattle, runTurn, maxHp, atkOf } from "../engine.js";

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
