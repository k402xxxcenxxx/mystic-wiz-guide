// 浪愛延續 超高難度（2026-12-30）：為了模擬這三關補的規則
import test from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../engine.js";
import { parsePotential, parseExEffect } from "../potfx.js";
import { parseAS, parseSS } from "../skillfx.js";

const card = { id: 1, name: "測試", race: "戰士", attr: ["雷"], base: { hp: 10000, atk: 1000 }, potentials: [], lPotentials: [], as1: { fx: [] } };
const play = (enemies, turns, cat) => simulate({ team: [{ card: 1, pots: 0, crystals: [] }] }, { cards: { 1: card }, crystals: {} }, { battles: [{ enemies }] }, [Array.from({ length: turns }, () => ({ ss: [], answer: { colors: ["雷"], ...(cat ? { cat } : {}) } }))]);
const foe = (o) => ({ pos: "中", attr: "光", hp: 1e6, cycle: [[]], ...o });

test("多層防護（attrs 任）：每一下扣 1 層，打完就進得去", () => {
  const r = play([foe({ preemptive: [{ type: "barrier", mode: "layers", value: 2, attrs: ["任"] }] })], 3);
  assert.deepEqual(r.battles[0].turns.map((t) => t.enemies[0].hp < 1e6), [false, false, true]);
});
test("HP 提升 3 回合：到期後回到原本上限", () => {
  const r = play([foe({ preemptive: [{ type: "hpUp", value: 1e9, turns: 3 }] })], 3);
  assert.equal(r.battles[0].turns[1].enemies[0].max, 1e6 + 1e9);
  assert.equal(r.battles[0].turns[2].enemies[0].max, 1e6);
});
test("時間跳躍：把別的敵人身上的 HP 提升推到期", () => {
  const r = play([foe({ pos: "左", attr: "水", hp: 1, onDeath: [{ type: "timeJump", turns: 30, targets: ["enemy"] }] }), foe({ pos: "右", preemptive: [{ type: "hpUp", value: 1e9, turns: 30 }] })], 1);
  assert.equal(r.battles[0].turns[0].enemies[1].max, 1e6);
});
test("恐怖（HP 低於 N%）封答題技能；免疫詛咒的精靈攻擊不變", () => {
  const r = play([foe({ preemptive: [{ type: "ratioAttack", pct: 50 }, { type: "fear", hpPct: 80 }] })], 1);
  assert.equal(r.battles[0].turns[0].enemies[0].hp, 1e6);
  assert.deepEqual(parsePotential("使敵方技能的詛咒失效").fx[0].what, ["curse"]);
  assert.deepEqual(parsePotential("使敵方技能的特殊技能、答題技能封印失效").fx[0].what, ["ssSeal", "asSeal"]);
});
test("生活常識／動漫總答題數觸發怒", () => {
  const e = () => foe({ anger: { cond: { type: "catsAtLeast", cats: ["動", "生"], value: 2 }, cycle: [[]] } });
  assert.equal(play([e()], 2, "生").battles[0].turns[1].enemies[0].angry, true);
  assert.equal(play([e()], 2, "文").battles[0].turns[1].enemies[0].angry, false);
});
test("技能文字：露庫莉雅的複屬性回復、提升能力數值特效；秋辛的連鎖門檻", () => {
  assert.equal(parseAS("回復全體隊友的HP（效果值：25），擁有複屬性的精靈回復更多（效果值：25）。連續攻擊敵方單體5次（效果值：400）。").fx[0].subBonus.value, 25);
  assert.deepEqual(parseExEffect("提升給予提升能力數值、屬性弱化狀態敵人的特效傷害（效果值：20000）").mods.specials, [{ states: ["提升能力數值", "屬性弱化"], eff: 20000 }]);
  assert.equal(parseExEffect("貫穿防禦、阻隔傷害，並加重傷害（效果值：1000，10ch以上：額外貫穿屬性吸收，20ch以上：效果值上升至2000）").mods.when.length, 2);
});
test("屬性特效攻擊（attrs）看主屬性再照相剋：水打雷減半；主屬性闇的不吃", () => {
  const r = play([foe({ attr: "水", preemptive: [{ type: "attackAll", dmg: 8000, attrs: ["火", "水", "雷", "光"] }, { type: "attackAll", dmg: 3000, attrs: ["闇", "無"] }] })], 1);
  const s = r.battles[0].start.allies[0]; assert.equal(s.max - s.hp, 4000);
});
test("屬性弱化連貫穿也加倍，免疫的不加倍；EX-AS 的精靈進 L 時反轉被消除", () => {
  const weak = [{ type: "allyWeaken", rate: 100, turns: 8 }, { type: "pierceAttackAll", dmg: 1000 }];
  const swap = { ...card, id: 2, attr: ["雷", "闇"], ss1: { name: "反轉", cd: 0, fx: [{ type: "attrSwap", who: { main: "雷", sub: "闇" }, turns: 3, first: 2, capAt: 6, cap: 2.5 }] } };
  const imm = { ...swap, id: 3, as2: { fx: [], exText: "貫穿防禦" }, ss2: swap.ss1, lCondition: { type: "answers", n: 1 }, potentials: [parsePotential("使敵方技能的毒攻擊、屬性弱化、死亡秒針、封印失效")].map((p) => ({ ...p, text: "免疫", applied: true })) };
  const r = simulate({ team: [{ card: 2, pots: 0, crystals: [] }, { card: 3, pots: 1, exas: true, crystals: [] }] }, { cards: { 2: swap, 3: imm }, crystals: {} }, { battles: [{ enemies: [foe({ preemptive: weak })] }] }, [[{ ss: [{ pos: 1, which: 1 }], answer: { colors: ["雷"] } }]]);
  const [a, b] = r.battles[0].start.allies; assert.deepEqual([a.max - a.hp, b.max - b.hp], [2000, 1000]);
  assert.deepEqual(r.st.party.map((u) => u.attrs[0]), ["闇", "雷"]);
});
test("梅納德 SS2 的防禦弱化、財神 SS2 的分段解除都有解析到", () => {
  const m = parseSS("無視技能反彈給予敵方全體雷屬性傷害（效果值：800），再使敵方的防禦力弱化3回合（效果值：100），敵人的合計HP為500萬以上時再提升傷害和弱化效果值（效果值：1200、200）。");
  assert.equal(m.status, "full"); assert.deepEqual(m.fx[1], { type: "attrWeaken", attr: "all", value: { byEnemyHp: [[0, 100], [5e6, 200]] }, turns: 3 });
  const c = parseSS("無視技能反彈解除敵方全體的防禦、阻隔傷害、屬性吸收，並給予雷屬性傷害（效果值：1500），賦予自己技能充填效果（效果值：3）；答題攻擊給予敵人傷害的次數達到50次時，又再解除多重反擊、鐵壁防禦，並加重傷害（效果值：700），答題攻擊給予敵人傷害的次數達到100次以上時，再額外解除SS抗性/AS弱化並再加重傷害（效果值：700）");
  assert.equal(c.status, "full"); assert.equal(c.fx[0].extra.length, 2); assert.equal(c.fx[1].pct.byAsHits[2][1], 2900);
});
test("暴亂打其他敵人時無視防禦", () => {
  const riot = [{ type: "riot", enemyDmg: 5e5, allyDmg: 0, turns: 1 }];
  const r = play([foe({ pos: "中", preemptive: [{ type: "defense", rate: 90, attrs: ["無"], turns: 9, all: true }], anger: { cond: { type: "catsAtLeast", cats: ["生"], value: 1 }, preemptive: riot, cycle: [[]] } }), foe({ pos: "右", hp: 1e6 })], 1, "生");
  assert.ok(r.battles[0].turns[0].enemies[1].hp <= 5e5);
});
