// 結晶／潛能新增效果：解析（維基原文）＋引擎行為
// 引擎行為多為「依維基說明」，未經實測；推測的部分在 engine.js 註解標了「推測」
import test from "node:test";
import assert from "node:assert/strict";
import { parsePotential as P } from "../potfx-more.js";
import { parseSS, parseAS } from "../skillfx-more.js";
import { buildParty, startBattle, runTurn, maxHp, atkOf, simulate } from "../engine.js";

const fx = (t, o) => P("測試：" + t, o).fx;

test("解析：SS 效果值／回合數／CD 與主屬性條件", () => {
  assert.deepEqual(fx("特殊技能「特效大魔術」的特效傷害效果值上升300點，裝備此結晶之精靈的主屬性若為水屬性，則效果值上升1200點"), [{ type: "ssBoost", skills: ["特效大魔術"], value: 300, special: true, mainAttrs: ["水"], mainValue: 1200 }]);
  assert.deepEqual(fx("特殊技能「激化大魔術」的初期效果值上升75點"), [{ type: "ssBoost", skills: ["激化大魔術"], value: 75 }]);
  assert.deepEqual(fx("特殊技能「毒」的持續回合數增加2"), [{ type: "ssTurns", skills: ["毒"], value: 2 }]);
  assert.equal(P("測試：特殊技能「毒」的持續回合數增加2").applied, true);
  assert.deepEqual(fx("特殊技能「回答時間停止」的持續回合數增加1，裝備此結晶之精靈若主屬性為火屬性，則持續回合數增加2"), [{ type: "ssTurns", skills: ["回答時間停止"], value: 1, mainAttrs: ["火"], mainValue: 2 }]);
  assert.deepEqual(fx("縮短特殊技能「比例削減」發動回合數1回合"), [{ type: "ssCut", skills: ["比例削減"], value: 1 }]);
  assert.deepEqual(fx("縮短第二次之後發動特殊技能回合數1回合"), [{ type: "quickSkill2", value: 1 }]);
  // 還有沒吃掉的效果（上限值）→ 只算部分
  assert.equal(P("測試：特殊技能「融合強化」的強化傷害下限值上升500點，持續回合數增加1").applied, "partial");
});

test("解析：答題技能加成", () => {
  assert.deepEqual(fx("答題技能「種族數攻擊」、「強化種族數攻擊」的效果值上升10點"), [{ type: "asBoost", kinds: ["perRace"], value: 10 }]);
  assert.deepEqual(fx("答題技能「連擊」的效果值上升200點，並增加2連擊數"), [{ type: "asBoost", kinds: ["combo"], value: 200, hits: 2 }]);
  assert.deepEqual(fx("答題技能「連擊」的連擊數增加3"), [{ type: "asBoost", kinds: ["combo"], value: 0, hits: 3 }]);
  assert.deepEqual(fx("答題技能「強化複屬性攻擊」之對於複屬性效果值上升40點"), [{ type: "asBoost", kinds: ["subBonus"], value: 40 }]);
  assert.deepEqual(fx("答題技能「回復」的效果值上升2點"), [{ type: "asBoost", kinds: ["heal"], value: 2 }]);
});

test("解析：減傷、種族能力值、擊殺、戰鬥結束", () => {
  assert.deepEqual(fx("減輕10%火屬性傷害"), [{ type: "dmgTakenMult", value: 0.9, attrs: ["火"] }]);
  assert.deepEqual(fx("減輕10%光．闇屬性傷害"), [{ type: "dmgTakenMult", value: 0.9, attrs: ["光", "闇"] }]);
  assert.deepEqual(fx("減輕15%神族、魔族與亞人敵人造成的傷害").map((f) => f.races), [["神族", "魔族", "亞人"]]);
  assert.deepEqual(fx("減輕10％龍族敵人造成的傷害"), [{ type: "dmgTakenMult", value: 0.9, races: ["龍族"] }]);
  assert.deepEqual(fx("減輕500點全屬性傷害"), [{ type: "dmgTakenFlat", value: 500 }]);
  assert.deepEqual(fx("減輕1000點光‧闇屬性傷害"), [{ type: "dmgTakenFlat", value: 1000, attrs: ["光", "闇"] }]);
  assert.deepEqual(fx("提升隊伍中天使種族的全體隊友500點攻擊力"), [{ type: "teamStat", stat: "atk", value: 500, filter: { races: ["天使"] } }]);
  assert.deepEqual(fx("種族為龍族、戰士的全體隊友攻擊力和HP上升500點").map((f) => [f.stat, f.filter.races.join()]), [["atk", "龍族,戰士"], ["hp", "龍族,戰士"]]);
  assert.deepEqual(fx("神族的HP上升300點"), [{ type: "selfStat", stat: "hp", value: 300, hp: 300, races: ["神族"] }]);
  assert.deepEqual(fx("亞人‧龍族的攻擊力和HP上升200點").map((f) => f.stat), ["atk", "hp"]);
  assert.deepEqual(fx("戰鬥結束後回復全體隊友10%HP"), [{ type: "endHeal", pct: 10 }]);
  assert.deepEqual(fx("每當打倒3個敵人時，隊友的HP回復1%"), [{ type: "onKill", n: 3, fx: [{ type: "teamHealPct", pct: 1 }] }]);
  assert.deepEqual(fx("每當打倒8個敵人時，連鎖數加1"), [{ type: "onKill", n: 8, fx: [{ type: "chainAdd", value: 1 }] }]);
  assert.deepEqual(fx("每當打倒1個敵人時，連鎖數減1"), [{ type: "onKill", n: 1, fx: [{ type: "chainAdd", value: -1 }] }]);
  assert.deepEqual(fx("每當打倒5個敵人時，隊友的MAXHP消耗3%"), [{ type: "onKill", n: 5, fx: [{ type: "teamDamagePct", pct: 3 }] }]);
  assert.deepEqual(fx("每當打倒5個敵人時，提升自己的攻擊力2回合（效果值：10）"), [{ type: "onKill", n: 5, fx: [{ type: "atkBuff", self: true, turns: 2, value: 10 }] }]);
  assert.deepEqual(fx("答對3色問題類型時，將給予敵方的傷害變為1.3倍。"), [{ type: "dmgMultColors", colors: 3, value: 1.3 }]);
  assert.deepEqual(fx("將給予敵方的傷害變為1.3倍，並增加100點HP"), [{ type: "dmgMult", value: 1.3, hp: 100 }]);
});

// ---------- 引擎 ----------
function rig(cardOver = {}, crystalTexts = [], { enemies, cards } = {}) {
  const mk = (o) => ({ name: "測試", short: "測試", attr: ["火"], race: "戰士", base: { hp: 9800, atk: 9800 }, potentials: [], lPotentials: [], ...o });
  const db = { cards: { a: mk(cardOver), ...(cards || {}) }, crystals: {} };
  crystalTexts.forEach((t, i) => { db.crystals["c" + i] = { fx: P("結晶：" + t).fx }; });
  const st = buildParty({ team: [{ card: "a", crystals: crystalTexts.map((_, i) => "c" + i) }, ...Object.keys(cards || {}).map((c) => ({ card: c }))] }, db, { normalAttackEff: 0, enemyAffinity: false });
  startBattle(st, { enemies: enemies || [{ pos: "中", attr: "雷", hp: 1e9 }] }, 1);
  return st;
}
const hitBy = (crystals, enemy, cardOver) => {
  const st = rig(cardOver, crystals, { enemies: [{ pos: "中", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 1000 }]], ...enemy }] });
  const u = st.party[0], before = u.hp;
  runTurn(st, { ss: [], answer: null });
  return before - u.hp;
};

test("引擎：屬性／種族減傷只對符合的敵人、固定減傷每下扣", () => {
  assert.equal(hitBy([], { attr: "火", race: "術士" }), 1000);
  assert.equal(hitBy(["減輕10%術士敵人造成的傷害"], { attr: "火", race: "術士" }), 900);
  assert.equal(hitBy(["減輕10%術士敵人造成的傷害"], { attr: "火", race: "龍族" }), 1000);
  assert.equal(hitBy(["減輕10%火屬性傷害"], { attr: "火" }), 900);
  assert.equal(hitBy(["減輕10%火屬性傷害"], { attr: "水" }), 1000);
  assert.equal(hitBy(["減輕500點全屬性傷害"], { attr: "水" }), 500);
  assert.equal(hitBy(["減輕2000點全屬性傷害"], { attr: "水" }), 0);
  assert.equal(hitBy(["減輕1000點光‧闇屬性傷害"], { attr: "水" }), 1000);
});
