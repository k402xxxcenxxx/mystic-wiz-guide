import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseStagePage, enemyIds, cardDataInfo, fmtTurn, parseTurn } from "../stagewiki.js";
import { buildParty, startBattle, runTurn } from "../engine.js";

// 維基「活動任務/神龍降臨Ⅱ/關卡資訊Ⅲ」上級那一段（CC-BY-SA）
const wt = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/wiki-stage-dragon.txt"), "utf8");

test("維基關卡資訊 → 關卡 JSON：任務、站位、先制、行動順序、怒、cd", () => {
  const s = parseStagePage(wt, "活動任務/神龍降臨Ⅱ/關卡資訊Ⅲ", { 7451: { name: "雷龍", attr: "雷", race: "龍族" } });
  assert.deepEqual(Object.keys(s.quests), ["Q1 上級 發狂的雷龍"]);
  const boss = s.battles["Q1-boss"].enemies;
  assert.deepEqual(boss.map((e) => e.pos), ["左", "中", "右"]);
  const [left, mid, right] = boss;
  assert.equal(mid.attr, "雷"); assert.equal(mid.hp, 500000); assert.equal(mid.boss, true);
  // 先制技反→毒→全體攻擊↺，憤怒後，先制殘滅大魔術→(全體攻擊→蓄力→全體攻擊)↺
  assert.deepEqual(mid.preemptive, [{ type: "reflect" }]);
  assert.deepEqual(mid.cycle, [[{ type: "allyPoison", value: 1500, turns: 3 }], [{ type: "attackAll", dmg: 2000 }]]);
  assert.deepEqual(mid.anger.cond, { type: "hpBelowPct", value: 50 });
  assert.equal(mid.anger.preemptive[0].type, "note"); // 殘滅大魔術：引擎還沒有
  assert.deepEqual(mid.anger.cycle.map((t) => t[0].type), ["attackAll", "note", "attackAll"]);
  // (連擊*2→全屬盾)↺
  assert.deepEqual(right.cycle.map((t) => t[0].type), ["attack", "attack", "note"]);
  assert.deepEqual(right.cycle[0][0], { type: "attack", dmg: 1000, hits: 3, targets: 3 });
  // cd=2{{初始CD|2}}：第 2 回合起每 2 回合一次
  assert.equal(left.attrGuess, true);
  assert.deepEqual(left.cycle, [[], [{ type: "attackAll", dmg: 1333, note: "火屬性特效" }], []]);
  assert.equal(left.repeatFrom, 1);
  assert.ok(enemyIds(wt).includes("7451"));
  assert.deepEqual(cardDataInfo("{{ Card/Data/{{{data}}}\n|id=2162\n|prop=雷\n|breed=龍族\n|name=迅雷白翼飛龍\n}}"), { name: "迅雷白翼飛龍", attr: "雷", race: "龍族" });
});

test("編輯器行動文字：格式化與解析互逆，看不懂的會報錯", () => {
  for (const line of ["全體攻擊 1500＋中毒 1000", "攻擊 2000 連擊3 對象2", "鐵壁 黃金", "結界 層數2 自身", "封印 回合3 對象3", "變換盤面 火水 回合2", "（待機）", "備註 殘滅大魔術 雷"]) assert.equal(fmtTurn(parseTurn(line)), line);
  assert.throws(() => parseTurn("亂寫"), /看不懂的行動/);
});

test("引擎：敵人單體連擊打前排、封印讓隊友不能放 SS", () => {
  const db = { cards: { 1: { id: 1, name: "甲", short: "甲", attr: ["火"], race: "戰士", base: { hp: 10000, atk: 1000 }, potentials: [], ss1: { name: "s", cd: 1, fx: [] } }, 2: { id: 2, name: "乙", short: "乙", attr: ["火"], race: "戰士", base: { hp: 10000, atk: 1000 }, potentials: [] } }, crystals: {} };
  const st = buildParty({ team: [{ card: 1, pots: 0 }, { card: 2, pots: 0 }] }, db);
  startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "水", hp: 1e9, preemptive: [{ type: "seal", turns: 2, targets: 1 }], cycle: [[{ type: "attack", dmg: 1000, hits: 3 }]] }] }, 1);
  const hp0 = st.party.map((u) => u.hp);
  st.party[0].charge = 9;
  runTurn(st, { ss: [{ pos: 1 }], answer: { color: "火" } });
  assert.ok(st.warnings.some((w) => /封印中/.test(w)));
  assert.ok(hp0[0] - st.party[0].hp >= 2999 && st.party[1].hp === hp0[1]);
});
