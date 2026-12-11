// 結晶／潛能新增效果：解析（維基原文）＋引擎行為
// 引擎行為多為「依維基說明」，未經實測；推測的部分在 engine.js 註解標了「推測」
import test from "node:test";
import assert from "node:assert/strict";
import { parsePotential as P } from "../potfx.js";
import { parseSS, parseAS } from "../skillfx.js";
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
  const st = buildParty({ team: [{ card: "a", crystals: crystalTexts.map((_, i) => "c" + i) }, ...Object.keys(cards || {}).map((c) => ({ card: c }))] }, db, { normalAttackEff: 0 });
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

test("引擎：種族限定的自身能力值與隊友能力值", () => {
  const hp = (cr, race) => maxHp(rig({ race }, cr), rig({ race }, cr).party[0]);
  assert.equal(hp(["神族的HP上升300點"], "神族") - hp([], "神族"), 300);
  assert.equal(hp(["神族的HP上升300點"], "戰士") - hp([], "戰士"), 0);
  const st = rig({ race: "天使" }, ["提升隊伍中天使種族的全體隊友500點攻擊力"], { cards: { b: { race: "龍族", name: "b", short: "b", attr: ["火"], base: { hp: 9800, atk: 9800 }, potentials: [] } } });
  assert.equal(atkOf(st, st.party[0]) - 10000, 500);
  assert.equal(atkOf(st, st.party[1]) - 10000, 0);
});

test("引擎：ssCut 縮短 CD、quick2 放完後從 N 充能、ssTurns 延長回合、ssBoost 主屬性取代", () => {
  const ss = (info, type, cd) => ({ name: "S", type, cd, fx: parseSS(info, { type }).fx });
  // ssCut：CD 3 的比例削減，結晶 −1 → 充能 2 就能放
  let st = rig({ ss1: ss("減少敵方單體20%HP [目前血量]", "比例削減", 3) }, ["縮短特殊技能「比例削減」發動回合數1回合"]);
  st.party[0].charge = 2;
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.enemies[0].hp, 0.8e9);
  // quick2：放完 SS 後充能從 1 開始（不是 0）
  st = rig({ ss1: ss("減少敵方單體20%HP [目前血量]", "比例削減", 3) }, ["縮短第二次之後發動特殊技能回合數1回合"]);
  st.party[0].charge = 3;
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.party[0].charge, 1);
  // ssTurns：毒 4 回合 +2
  st = rig({ ss1: ss("給予敵方全體毒攻擊傷害4回合（效果值：40000）", "毒", 1) }, ["特殊技能「毒」的持續回合數增加2"]);
  st.party[0].charge = 1;
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.enemies[0].poisonTurns, 6 - 1, "6 回合，放的當回合結束扣 1");
  // ssBoost 主屬性：火屬性精靈用 1200（取代 300）；水屬性精靈只有 300。特效傷害加在 special.eff
  const sp = (attr) => {
    const s = rig({ attr: [attr], ss1: ss("給予敵方全體闇屬性傷害（效果值：200），並給予雷屬性敵方特效傷害（效果值：1500）", "特效大魔術", 1) }, ["特殊技能「特效大魔術」的特效傷害效果值上升300點，裝備此結晶之精靈的主屬性若為火屬性，則效果值上升1200點"]);
    s.party[0].charge = 1;
    runTurn(s, { ss: [{ pos: 1 }], answer: null });
    return 1e9 - s.enemies[0].hp;
  };
  assert.ok(sp("火") > sp("水") * 1.4, "主屬性符合：特效效果值 1200 > 300（屬性相剋倍率另計）");
});

test("引擎：答題技能加成（種族數攻擊每隻 +10、屬性特效 +100、連擊 +eff +hits）", () => {
  const dmg = (asText, crystal, cardOver = {}) => {
    const st = rig({ as1: parseAS(asText), ...cardOver }, crystal ? [crystal] : [], { enemies: [{ pos: "中", attr: "火", hp: 1e9 }] });
    runTurn(st, { ss: [], answer: { color: "火" } });
    return 1e9 - st.enemies[0].hp;
  };
  const per = "依照戰士夥伴數大幅提升給予敵方的傷害（效果值：50），若為隊長時提升更多（效果值：170）";
  // 隊長（slot 0）、隊裡 1 隻戰士：(170+10) vs 170
  assert.ok(Math.abs(dmg(per, "答題技能「種族數攻擊」的效果值上升10點") / dmg(per) - (100 + 180) / (100 + 170)) < 0.001);
  const combo = "連續攻擊敵方單體3次 [共 140% ?]";
  assert.ok(dmg(combo, "答題技能「連擊」的連擊數增加3") > 0, "連擊數 +3 不爆");
  // 連擊：總傷害平分到每一下，所以只有效果值 +200 影響總量：(100+40+200)/(100+40)
  assert.ok(Math.abs(dmg(combo, "答題技能「連擊」的效果值上升200點，並增加2連擊數") / dmg(combo) - 340 / 140) < 0.001);
});

test("引擎：戰鬥結束回復、擊殺觸發、答對 3 色加傷", () => {
  const card = { name: "x", short: "x", attr: ["火"], base: { hp: 1000, atk: 1000 }, potentials: [], lPotentials: [], as1: { fx: [{ type: "asDamage", target: "single", eff: 0 }] } };
  const db = { cards: { a: card }, crystals: { h: { fx: P("結晶：戰鬥結束後回復全體隊友10%HP").fx } } };
  // 戰鬥結束後回復 10%：第 1 戰開場被打 300，打完後 +10%MAXHP（1200）→ 1000+200-300+120
  const q = { battles: [{ enemies: [{ pos: "中", attr: "火", hp: 1, preemptive: [{ type: "attackAll", dmg: 300 }] }] }] };
  const r = simulate({ team: [{ card: "a", crystals: ["h"] }] }, db, q, [[{ ss: [], answer: { color: "火" } }]]);
  assert.equal(r.st.party[0].hp, 1020);
  const r0 = simulate({ team: [{ card: "a" }] }, db, q, [[{ ss: [], answer: { color: "火" } }]]);
  assert.equal(r0.st.party[0].hp, 900);
  // 每打倒 1 個：連鎖 +2；打倒 2 隻 → +4（再加答題本身的連鎖）
  const dbk = { cards: { a: card }, crystals: { k: { fx: [{ type: "onKill", n: 1, fx: [{ type: "chainAdd", value: 2 }] }] } } };
  const stk = buildParty({ team: [{ card: "a", crystals: ["k"] }] }, dbk);
  startBattle(stk, { enemies: [{ pos: "左", attr: "火", hp: 1 }, { pos: "右", attr: "火", hp: 1 }] }, 1);
  const c0 = stk.chain;
  runTurn(stk, { ss: [], answer: { color: "火", target: "左" } });
  assert.equal(stk.kills, 1);
  assert.ok(stk.chain >= c0 + 2, "打倒 1 隻 → 連鎖 +2");
  // 答對 3 色：×1.3（AS）
  const dmg = (colors, crystals) => {
    const d = { cards: { a: card }, crystals: { m: { fx: P("結晶：答對3色問題類型時，將給予敵方的傷害變為1.3倍。").fx } } };
    const s = buildParty({ team: [{ card: "a", crystals }] }, d, { normalAttackEff: 0 });
    startBattle(s, { enemies: [{ pos: "中", attr: "火", hp: 1e9 }] }, 1);
    runTurn(s, { ss: [], answer: { color: "火", colors } });
    return 1e9 - s.enemies[0].hp;
  };
  assert.ok(Math.abs(dmg(3, ["m"]) / dmg(3, []) - 1.3) < 1e-9);
  assert.equal(dmg(2, ["m"]), dmg(2, []));
});

test("解析＋引擎：毒傷害、持續傷害、比例削減 %、瀕死攻擊", () => {
  assert.deepEqual(fx("特殊技能「毒」的傷害上升15000點"), [{ type: "ssBoost", skills: ["毒"], value: 15000, field: "poison" }]);
  assert.deepEqual(fx("特殊技能「殘滅大魔術」的持續傷害效果值上升150點"), [{ type: "ssBoost", skills: ["殘滅大魔術"], value: 150, field: "dot" }]);
  assert.deepEqual(fx("特殊技能「比例削減」的效果值上升9%"), [{ type: "ssBoost", skills: ["比例削減"], value: 9 }]);
  assert.deepEqual(fx("答題技能「瀕死攻擊」的效果值上升150點"), [{ type: "asBoost", kinds: ["lowHp"], value: 150 }]);
  const ss = (info, type) => ({ name: "S", type, cd: 1, fx: parseSS(info, { type }).fx });
  let st = rig({ ss1: ss("給予敵方全體毒攻擊傷害4回合（效果值：40000）", "毒") }, ["特殊技能「毒」的傷害上升15000點"]);
  st.party[0].charge = 1;
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.enemies[0].hp, 1e9 - 55000);
  st = rig({ ss1: ss("減少敵方單體20%HP [目前血量]", "比例削減") }, ["特殊技能「比例削減」的效果值上升9%"]);
  st.party[0].charge = 1;
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.equal(st.enemies[0].hp, 0.71e9);
  const dmg = (crystal) => {
    const s = rig({ as1: parseAS("剩餘HP在35%以下時，可提升給予敵方的傷害（效果值：1500）") }, crystal ? [crystal] : [], { enemies: [{ pos: "中", attr: "火", hp: 1e9 }] });
    s.party[0].hp = 1;
    runTurn(s, { ss: [], answer: { color: "火" } });
    return 1e9 - s.enemies[0].hp;
  };
  assert.ok(Math.abs(dmg("答題技能「瀕死攻擊」的效果值上升150點") / dmg() - 1750 / 1600) < 0.001);
});

test("答題技能：固定值回復自己、憑運氣（負下限、[x~y%] 舊寫法）", () => {
  const a = parseAS("回復自己100點HP");
  assert.equal(a.status, "full"); assert.deepEqual(a.fx, [{ type: "asHealFlat", value: 100 }]);
  assert.deepEqual(parseAS("憑運氣提升給予敵方的傷害（效果值：-100～500）").fx, [{ type: "asDamage", target: "single", eff: 200 }]);
  assert.deepEqual(parseAS("憑運氣提升給予敵方的傷害 [100 ~ 250%]").fx, [{ type: "asDamage", target: "single", eff: 75 }]);
  const st = rig({ as1: a }, [], { enemies: [{ pos: "中", attr: "火", hp: 1e9 }] });
  st.party[0].hp = 1000;
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.equal(st.party[0].hp, 1100);
});
