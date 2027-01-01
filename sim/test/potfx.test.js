// 潛能文字解析：用維基原文，結果要跟人工建好的 cards.json 一致
import test from "node:test";
import assert from "node:assert/strict";
import { parsePotential, parseLCondition, parseExEffect } from "../potfx.js";
import { loadDb } from "../load-node.js";
import { buildParty, startBattle, runTurn, maxHp, atkOf, condOK, questOf } from "../engine.js";
import { parseAS, parseSS } from "../skillfx.js";

const db = loadDb();
// 維基原文（2026-11-29 讀取）
const WIKI = {
  15359: ["問題類型屬性提昇Ⅲ‧雷：雷屬性問題類型較容易出現（效果值：３）", "雷屬性攻擊力上升Ⅵ：雷屬性隊友的攻擊力上升600點", "雷屬性HP上升Ⅵ：雷屬性隊友的HP上升600點", "問題類型屬性提昇Ⅲ‧雷：雷屬性問題類型較容易出現（效果值：３）", "快速技能Ⅲ：縮短首次發動特殊技能回合數3回合", "雷屬性攻擊力上升Ⅵ‧屬性數為5個時上升Ⅵ：雷屬性全體隊友的攻擊力上升600點，若牌組內的屬性數有5個時又再上升600點", "雷屬性HP上升Ⅵ‧屬性數為5個時上升Ⅵ：雷屬性全體隊友的HP上升600點，若牌組內的屬性數有5個時又再上升600點", "使敵方技能的特殊技能封印失效", "將給予敵方的傷害變為1.1倍，並減少500點HP", "快速技能Ⅴ：縮短首次發動特殊技能回合數5回合"],
  13395: ["全屬性攻擊力上升Ⅴ：隊友的攻擊力上升500點", "全屬性HP上升Ⅴ：隊友的HP上升500點", "使敵方技能的毒攻擊、屬性弱化、死亡秒針、封印失效", "使敵方技能的特殊技能封印失效", "全屬性攻擊力上升Ⅴ：隊友的攻擊力上升500點", "全屬性HP上升Ⅴ：隊友的HP上升500點", "使敵方技能的消除技能充填失效", "心眼：看穿肉眼無從得見的真實", "將給予敵方的傷害變為1.1倍，並減少500點HP", "問題類型屬性提昇Ⅳ‧雷：雷屬性問題類型較容易出現（效果值：４）"],
  14208: ["問題類型屬性提昇Ⅳ‧雷：雷屬性問題類型較容易出現（效果值：４）", "雷屬性HP上升Ⅴ：雷屬性隊友的HP上升500點", "快速技能Ⅰ：縮短首次發動特殊技能回合數1回合", "複屬性HP上升Ⅴ：擁有複屬性之隊友HP上升500點", "使敵方技能的消除技能充填失效", "雷屬性攻擊力上升Ⅴ：雷屬性隊友的攻擊力上升500點", "複屬性攻擊力上升Ⅴ：擁有複屬性之隊友攻擊力上升500點", "提升連鎖Ⅰ：任務開始時賦予連鎖數加1的效果", "將給予敵方的傷害變為1.1倍，並減少500點HP", "快速技能Ⅲ：縮短首次發動特殊技能回合數3回合"],
  14979: ["問題類型屬性提昇Ⅲ‧雷：雷屬性問題類型較容易出現（效果值：３）", "雷屬性攻擊力上升ⅩⅡ：雷屬性隊友的攻擊力上升1200點", "雷屬性HP上升ⅩⅡ：雷屬性隊友的HP上升1200點", "問題類型屬性提昇Ⅲ‧雷：雷屬性問題類型較容易出現（效果值：３）", "減輕全屬性傷害Ⅰ：減輕10%全屬性傷害", "使敵方技能的特殊技能封印失效", "使敵方技能的消除技能充填失效", "快速技能Ⅱ：縮短首次發動特殊技能回合數2回合", "將給予敵方的傷害變為1.1倍，並減少500點HP", "天選者的庇佑：進入頭目戰時，有極低機率賦予全體隊友提升能力數值上限值的效果4回合（效果值：2倍）和掩護的效果（效果值：100，對象：從隊友受到的傷害）（低於100傷害時無變化）"],
};
const strip = (fxs) => fxs.filter((f) => f.type !== "immune" && f.type !== "panelBias").map((f) => JSON.stringify(f, Object.keys(f).sort()));

for (const [id, texts] of Object.entries(WIKI)) {
  test(`${db.cards[id].short}：10 個潛能的效果與手建資料一致`, () => {
    texts.forEach((t, i) => {
      const got = parsePotential(t).fx;
      const want = db.cards[id].potentials[i].fx;
      assert.deepEqual(strip(got), strip(want), `第 ${i + 1} 潛：${t}`);
    });
  });
}

test("L 潛能：神雷與 L 中的能力值", () => {
  const s = parsePotential("神雷：傳奇型態發動時，給予敵方全體雷屬性固定傷害（效果值：100萬），並且貫穿鐵壁防禦與黃金鐵壁", { isL: true });
  assert.deepEqual(s.fx, [{ type: "onLEnter", fx: [{ type: "fixedDamage", value: 1000000, attr: "雷", pierceIronwall: true }] }]);
  assert.deepEqual(parsePotential("攻擊力上升ⅩⅩⅤ：攻擊力上升2500點", { isL: true }).fx, [{ type: "lSelfStat", stat: "atk", value: 2500 }]);
  assert.deepEqual(parsePotential("雷屬性攻擊力上升Ⅳ：雷屬性隊友的攻擊力上升400點", { isL: true }).fx, [{ type: "lTeamStat", stat: "atk", value: 400, filter: { attr: "雷" } }]);
});

test("潛在結晶文字", () => {
  assert.deepEqual(parsePotential("守護者：亞德維利塔斯：將給予敵方的傷害變為1.2倍，並減少1000點HP").fx, [{ type: "dmgMult", value: 1.2, hp: -1000 }]);
  assert.deepEqual(parsePotential("天邪鬼結晶【HP‧攻擊力反轉】：HP與攻擊力的值對調（潛在能力的上升值不會對調）").fx, [{ type: "swapHpAtk" }]);
  assert.equal(parsePotential("福音結晶【因佩拉托拉斯】：賦予特殊技能「強化精靈」的效果，並逐漸回復全體隊友的HP4回合(效果值：10)").applied, true); // K4 round 2：同「SS 的效果之外再賦予」的 ssAddFx
  // 維基潛在結晶清單的原文
  assert.deepEqual(parsePotential("煌眼的碎片：傳奇型態時隊友的攻擊力上升100點，並回復25%HP").fx, [{ type: "lTeamStat", stat: "atk", value: 100 }]);
  assert.deepEqual(parsePotential("羊寶結晶【咩咩‧法恩三世為您服務】：減少534HP，隊伍COST-34").fx, [{ type: "selfStat", hp: -534 }]);
  assert.deepEqual(parsePotential("美味結晶【毒一無餓的蛋糕】：服用後失去戰鬥力，並更換為候補清單中的精靈").fx, [{ type: "swapToHelper" }]);
  assert.equal(parsePotential("擅自演出【子川分】：賦予裝備的精靈中毒效果（效果值：1000，持續回合數：∞）").fx[0].type, "selfPoison");
  assert.deepEqual(parsePotential("旋風之劍【蛋糕切割器】：複屬性為火屬性的全體隊友攻擊力上升200點，裝備此結晶之精靈若為特殊技能型態，又再上升200點").fx[0].filter, { subAttr: "火" });
  assert.equal(parsePotential("100%黑巧克力蛋糕：提升隊伍中神族種族的全體隊友500點HP").applied, true); // 種族隊友已支援（見檔尾）
});

test("傳奇型態條件", () => {
  assert.deepEqual(parseLCondition("達成「正確答題1次」"), { type: "answers", n: 1 });
  assert.deepEqual(parseLCondition("達成「連鎖數達20次以上」"), { type: "chain", n: 20 });
  assert.deepEqual(parseLCondition("達成「正確答題2次、正確回答2色以上的問題類型1次」任何一個"), { any: [{ type: "answers", n: 2 }, { type: "colorsAnswered", n: 2 }] });
});

test("爆擊類潛能：命運之刃 20%、進 L 必定／機率爆擊", () => {
  assert.deepEqual(parsePotential("命運之刃【冥冥中的致命一擊】：有20％的機率發動爆擊（提升爆擊機率的效果可重複）").fx, [{ type: "selfCrit", value: 20 }]);
  assert.deepEqual(parsePotential("冰劍結晶【夕水】：傳奇型態時必定爆擊5回合（僅自己）").fx, [{ type: "lCrit", p: 100, turns: 5 }]);
  const r = parsePotential("困獸結晶【籠中鳥】：傳奇型態時僅自己有80%的機率發動爆擊1回合");
  assert.deepEqual(r.fx, [{ type: "lCrit", p: 80, turns: 1 }]); assert.equal(r.applied, true);
  assert.equal(parsePotential("聖劍：傳奇型態時僅自己有極低機率發動爆擊5回合").applied, false);
});

// ---------- 潛能覆蓋率補強（s8）----------
const P = (t) => parsePotential(t);
test("潛能：減輕指定屬性／種族敵人傷害、固定減傷", () => {
  assert.deepEqual(P("減輕10%闇屬性傷害").fx, [{ type: "dmgTakenMult", value: 0.9, attrs: ["闇"] }]);
  assert.deepEqual(P("減輕20%火‧光‧雷屬性傷害").fx, [{ type: "dmgTakenMult", value: 0.8, attrs: ["火", "光", "雷"] }]);
  assert.deepEqual(P("減輕10%魔族敵人造成的傷害").fx, [{ type: "dmgTakenMult", value: 0.9, races: ["魔族"] }]);
  assert.deepEqual(P("減輕20%神族與魔族敵人造成的傷害").fx[0].races, ["神族", "魔族"]);
  assert.deepEqual(P("減輕500點全屬性傷害").fx, [{ type: "dmgTakenFlat", value: 500 }]);
  assert.deepEqual(P("減輕1000點光‧闇屬性傷害").fx, [{ type: "dmgTakenFlat", value: 1000, attrs: ["光", "闇"] }]);
});
test("潛能：答題技能效果值上升、連擊數增加", () => {
  assert.deepEqual(P("答題技能「回復」的效果值上升4點").fx, [{ type: "asBoost", skills: ["回復"], value: 4 }]);
  assert.deepEqual(P("答題技能「連擊」的效果值上升200點，並增加2連擊數").fx, [{ type: "asBoost", skills: ["連擊"], value: 200, hits: 2 }]);
  assert.deepEqual(P("答題技能「連擊」的連擊數增加3").fx, [{ type: "asBoost", skills: ["連擊"], value: 0, hits: 3 }]);
  assert.equal(P("答題技能「回復」、「防禦」的效果值上升5點").applied, true); // 防禦＝asPartyReduce 效果值（G3 補上）
});
test("潛能：縮短 SS 回合數（指定類型／第二次之後）", () => {
  assert.deepEqual(P("縮短特殊技能「比例削減」發動回合數1回合").fx, [{ type: "ssCdCut", skills: ["比例削減"], value: 1 }]);
  assert.deepEqual(P("縮短第二次之後發動特殊技能回合數1回合").fx, [{ type: "ssCdCut", skills: ["*"], afterFirst: true, value: 1 }]);
});
test("潛能：傷害倍率加 HP、答對 N 色倍率", () => {
  assert.deepEqual(P("將給予敵方的傷害變為1.3倍，並增加100點HP").fx, [{ type: "dmgMult", value: 1.3, hp: 100 }]);
  assert.deepEqual(P("答對3色問題類型時，將給予敵方的傷害變為1.1倍。").fx, [{ type: "colorDmgMult", n: 3, value: 1.1 }]);
});
test("潛能：複屬性／種族／特殊技能型態／隊長加成的隊友能力值", () => {
  assert.deepEqual(P("提升複屬性為闇屬性的全體隊友600攻擊力").fx, [{ type: "teamStat", stat: "atk", value: 600, filter: { subAttr: "闇" } }]);
  assert.equal(P("提升複屬性為雷屬性的全體隊友200攻擊力和HP、COST-10").fx.length, 2);
  assert.deepEqual(P("純屬性「火」的全體隊友HP上升300點").fx, [{ type: "teamStat", stat: "hp", value: 300, filter: { pure: "火" } }]);
  assert.deepEqual(P("擁有複屬性之全體隊友HP上升600點").fx, [{ type: "teamStat", stat: "hp", value: 600, filter: { sub: true } }]);
  assert.deepEqual(P("純屬性「水」全體隊友的攻擊力上升400點").fx, [{ type: "teamStat", stat: "atk", value: 400, filter: { pure: "水" } }]);
  assert.deepEqual(P("提升隊伍中魔族與術士種族的全體隊友300點HP").fx, [{ type: "teamStat", stat: "hp", value: 300, filter: { race: ["魔族", "術士"] } }]);
  assert.deepEqual(P("提升種族為亞人、物質全體隊友的攻擊力300點").fx[0].filter, { race: ["亞人", "物質"] });
  assert.deepEqual(P("種族為龍族、戰士的全體隊友攻擊力和HP上升500點").fx.map((f) => f.filter.race), [["龍族", "戰士"], ["龍族", "戰士"]]);
  assert.deepEqual(P("特殊技能型態的全體隊友HP上升100點"), { ...P("特殊技能型態的全體隊友HP上升100點"), fx: [{ type: "teamStat", stat: "hp", value: 100, formSS: true }], applied: true });
  assert.equal(P("全體隊友攻擊力上升1200點，若自己為特殊技能型態時又再上升500點").fx[0].bonusSS, 500);
  assert.equal(P("火屬性隊友的HP上升300點，若為隊長時又再提升300點").fx[0].bonusLeader, 300);
  const h = P("提升隊伍中戰士種族的全體隊友500點HP，裝備此結晶之精靈若為隊長或援助者，則HP上升300點");
  assert.deepEqual([h.fx[0].bonusLeader, h.fx[0].bonusLeaderHelper, h.applied], [300, true, true]);
  assert.equal(P("若為隊長時，提升隊伍中神族、亞人、物質、魔法生物種族的全體隊友500點攻擊力").applied, false); // 只有隊長才有，沒支援
  assert.equal(P("EX-AS型態的全體隊友HP上升200點，若自己為特殊技能型態時又再上升200點").applied, "partial");
});
test("潛能：只影響獎勵／COST／資訊的不影響模擬", () => {
  for (const t of ["COST-1", "隊伍COST-10", "提升獲得的經驗值50%", "提升獲得的金幣 [+30%]", "延長1秒EXCELLENT回答時間", "使戰鬥中的問答難易度下降", "看穿敵方下次的行動"]) assert.deepEqual([P(t).fx, P(t).applied], [[], true], t);
});

// 引擎：用假卡驗證
const pdb = (card, extra = {}) => ({ cards: { 1: { id: 1, name: "測", short: "測", attr: ["火"], race: "戰士", base: { hp: 10000, atk: 10000 }, potentials: [], ...card } }, crystals: {} });
const run1 = (card, enemy, turns = 1, answer = null, spec = {}) => {
  const st = buildParty({ team: [{ card: 1, mana: 0, ...spec }] }, pdb(card), { enemyAffinity: false });
  startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "雷", hp: 1e9, ...enemy }] }, 1);
  for (let i = 0; i < turns; i++) runTurn(st, { ss: [], answer });
  return st;
};
const atk1000 = { cycle: [[{ type: "attackAll", dmg: 1000 }]] };
test("引擎：減輕指定屬性／種族敵人傷害與固定減傷", () => {
  const lost = (fx, enemy) => { const st = run1({ potentials: [{ fx }] }, { ...atk1000, ...enemy }); return maxHp(st, st.party[0]) - st.party[0].hp; };
  const none = lost([], { attr: "闇" });
  assert.ok(none > 0);
  assert.ok(Math.abs(lost([{ type: "dmgTakenMult", value: 0.9, attrs: ["闇"] }], { attr: "闇" }) / none - 0.9) < 1e-9);
  assert.equal(lost([{ type: "dmgTakenMult", value: 0.9, attrs: ["闇"] }], { attr: "水" }), none, "別的屬性不減");
  assert.ok(Math.abs(lost([{ type: "dmgTakenMult", value: 0.9, races: ["魔族"] }], { attr: "闇", race: "魔族" }) / none - 0.9) < 1e-9);
  assert.equal(lost([{ type: "dmgTakenMult", value: 0.9, races: ["魔族"] }], { attr: "闇", race: "龍族" }), none);
  assert.equal(none - lost([{ type: "dmgTakenFlat", value: 300 }], { attr: "闇" }), 300);
});
test("引擎：asBoost 加 AS 效果值與連擊數、回復加回復量", () => {
  const card = { as1: { type: "連擊", fx: parseAS("提升給予敵方單體的傷害（效果值：100）").fx } };
  const dmg = (fx) => { const st = run1({ ...card, potentials: [{ fx }] }, {}, 1, { color: "火" }); return 1e9 - st.enemies[0].hp; };
  const b = dmg([]);
  assert.ok(dmg([{ type: "asBoost", skills: ["連擊"], value: 100 }]) > b * 1.4, "效果值 100→200 約 ×2");
  assert.ok(Math.abs(dmg([{ type: "asBoost", skills: ["連擊"], value: 0, hits: 1 }]) / b - 2) < 1e-9, "連擊多一下");
  assert.equal(dmg([{ type: "asBoost", skills: ["回復"], value: 100 }]), b, "不相干的 AS 名稱不加");
});
test("引擎：答對 N 色倍率、縮短 SS 回合數、特殊技能型態隊友能力值", () => {
  const card = { as1: { type: "攻擊", fx: parseAS("提升給予敵方單體的傷害（效果值：100）").fx } };
  const dmg = (fx, colors) => { const st = run1({ ...card, potentials: [{ fx }] }, {}, 1, { color: "火", colors }); return 1e9 - st.enemies[0].hp; };
  assert.ok(Math.abs(dmg([{ type: "colorDmgMult", n: 3, value: 1.1 }], 3) / dmg([], 3) - 1.1) < 1e-9);
  assert.equal(dmg([{ type: "colorDmgMult", n: 3, value: 1.1 }], 1), dmg([], 1));
  // 縮短 SS：cd 3 → 2（指定類型）；第二次之後才縮短
  const ss = { name: "S", cd: 3, type: "大魔術(全體)", fx: [] };
  const fired = (fx, uses) => { const st = buildParty({ team: [{ card: 1, mana: 0 }] }, pdb({ ss1: ss, potentials: [{ fx }] })); startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "雷", hp: 1e9 }] }, 1); const u = st.party[0]; u.ssCount = uses; u.charge = 2; runTurn(st, { ss: [{ pos: 1 }], answer: null }); return (st.ssUsedTotal || 0) > 0; };
  assert.equal(fired([], 0), false);
  assert.equal(fired([{ type: "ssCdCut", skills: ["大魔術"], value: 1 }], 0), true);
  assert.equal(fired([{ type: "ssCdCut", skills: ["比例削減"], value: 1 }], 0), false, "類型不符不縮短");
  assert.equal(fired([{ type: "ssCdCut", skills: ["*"], afterFirst: true, value: 1 }], 0), false, "第一次不縮短");
  assert.equal(fired([{ type: "ssCdCut", skills: ["*"], afterFirst: true, value: 1 }], 1), true);
});
test("modelSkills：快取的卡重新解析，保留技能類型", async () => {
  const { modelSkills } = await import("../wiki.js");
  const c = modelSkills({ source: "wiki", ss1: { type: "回復", text: "回復全體隊友的HP（效果值：25）", fx: [] }, potentials: [{ text: "純屬性「水」全體隊友的HP上升400點", fx: [{ type: "teamStat", stat: "hp", value: 400 }] }] });
  assert.equal(c.ss1.type, "回復"); assert.equal(c.ss1.fx[0].pct, 25); assert.deepEqual(c.potentials[0].fx[0].filter, { pure: "水" });
});
test("引擎：特殊技能型態隊友／隊長加成、種族隊友能力值", () => {
  const hpOf = (potFx, mate = {}) => {
    const db = { cards: { 1: { id: 1, name: "A", short: "A", attr: ["火"], race: "戰士", base: { hp: 10000, atk: 10000 }, potentials: [{ fx: potFx }] }, 2: { id: 2, name: "B", short: "B", attr: ["水"], race: "魔族", base: { hp: 10000, atk: 10000 }, potentials: [], ...mate } }, crystals: {} };
    const st = buildParty({ team: [{ card: 1, mana: 0 }, { card: 2, mana: 0 }] }, db);
    return [maxHp(st, st.party[0]), maxHp(st, st.party[1])];
  };
  assert.deepEqual(hpOf([{ type: "teamStat", stat: "hp", value: 500, filter: { race: ["魔族", "術士"] } }]), [10000, 10500]);
  assert.deepEqual(hpOf([{ type: "teamStat", stat: "hp", value: 400, filter: { pure: "水" } }]), [10000, 10400], "純屬性：單屬性水的隊友");
  assert.deepEqual(hpOf([{ type: "teamStat", stat: "hp", value: 400, filter: { pure: "水" } }], { attr: ["水", "闇"] }), [10000, 10000], "純屬性：複屬性的隊友不加");
  assert.deepEqual(hpOf([{ type: "teamStat", stat: "hp", value: 100, bonusLeader: 300 }]), [10400, 10400], "擁有者是隊長（第 1 位）時全隊加成");
  assert.deepEqual(hpOf([], { potentials: [{ fx: [{ type: "teamStat", stat: "hp", value: 100, bonusLeader: 300 }] }] }), [10100, 10100], "擁有者不是隊長就沒加成");
  assert.deepEqual(hpOf([{ type: "teamStat", stat: "hp", value: 100, bonusSS: 50 }]), [10150, 10150], "擁有者在特殊技能型態（未進 L）時加成");
  assert.deepEqual(hpOf([{ type: "teamStat", stat: "hp", value: 100, formSS: true }]), [10100, 10100]);
});
test("潛能：特殊技能「X」的效果值／持續回合／上限／精靈數／自傷 → ssBoost", () => {
  const f = (t) => P(t);
  assert.deepEqual(f("特殊技能「毒」的傷害上升6000點，持續回合數增加1回合").fx, [{ type: "ssBoost", skills: ["毒"], value: 6000, turns: 1 }]);
  assert.deepEqual(f("特殊技能「強化傷害」、「強化複屬性傷害」、「強化種族傷害」的效果值上升60點，持續回合數增加1").fx, [{ type: "ssBoost", skills: ["強化傷害", "強化複屬性傷害", "強化種族傷害"], value: 60, turns: 1 }]);
  assert.equal(f("特殊技能「強化傷害」、「強化複屬性傷害」、「強化種族傷害」的持續回合數增加2").applied, true);
  assert.deepEqual(f("特殊技能「提昇」的傷害上升效果值上升10點，自傷傷害值上升10%").fx, [{ type: "ssBoost", skills: ["提昇"], value: 10, selfDmg: 10 }]);
  assert.deepEqual(f("特殊技能「犧牲魔術」的自傷傷害值下降5%").fx, [{ type: "ssBoost", skills: ["犧牲魔術"], selfDmg: -5 }]);
  assert.deepEqual(f("特殊技能「特效大魔術」的特效傷害效果值上升300點，裝備此結晶之精靈的主屬性若為水屬性，則效果值上升1200點").fx, [{ type: "ssBoost", skills: ["特效大魔術"], value: 300, special: true }, { type: "ssBoost", skills: ["特效大魔術"], mainAttr: ["水"], value: 1200 }]);
  assert.deepEqual(f("特殊技能「反動大魔術‧蝕」的封印延長1回合，效果值上升精靈數x80點").fx, [{ type: "ssBoost", skills: ["反動大魔術‧蝕"], perAlive: 80, turns: 1 }]);
  assert.deepEqual(f("特殊技能「比例削減」的效果值上升9%").fx, [{ type: "ssBoost", skills: ["比例削減"], value: 9 }]);
  assert.deepEqual(f("特殊技能「殘滅大魔術」的持續傷害效果值上升150點").fx, [{ type: "ssBoost", skills: ["殘滅大魔術"], value: 150, part: "dot" }]);
  assert.deepEqual(f("特殊技能「融合強化」的強化傷害上限值上升500點，持續回合數增加1").fx, [{ type: "ssBoost", skills: ["融合強化"], cap: 500, turns: 1 }]);
  assert.deepEqual(f("特殊技能「阻隔傷害」的阻隔效果提升300，持續回合數增加1").fx, [{ type: "ssBoost", skills: ["阻隔傷害"], value: 300, turns: 1 }]);
  assert.equal(f("特殊技能「提昇」的傷害上升效果值上升200點，爆擊率些微增加").applied, "partial");
  assert.equal(f("特殊技能「L次數大魔術」的效果上限值上升500點").applied, "partial", "L 次數大魔術沒建模");
  assert.deepEqual(f("在特殊技能「賦予雙重AS」的效果中，再賦予提升攻擊力的效果（效果值：25）").fx, [{ type: "ssBoost", skills: ["賦予雙重AS"], asAtk: 25 }]);
  assert.deepEqual(f("縮短特殊技能「賦予雙重技能」發動所需的蓄力回合數1回合").fx, [{ type: "ssCdCut", skills: ["賦予雙重技能"], value: 1 }]);
  assert.equal(f("答題技能「種族數攻擊」、「強化種族數攻擊」的效果值上升10點").applied, true);
});
test("引擎：ssBoost 依 SS 效果類型加成（毒／特效傷害／主屬性條件／賦予雙重AS 攻擊力）", () => {
  const cast = (ss, boosts) => {
    const st = buildParty({ team: [{ card: 1, mana: 0 }] }, pdb({ ss1: { name: "S", cd: 1, ...ss }, potentials: [{ fx: boosts }] }));
    startBattle(st, { name: "t", enemies: [{ pos: "中", attr: "雷", hp: 1e9 }] }, 1);
    st.party[0].charge = 1; runTurn(st, { ss: [{ pos: 1 }], answer: null });
    return st;
  };
  const poison = { type: "毒", fx: [{ type: "enemyPoison", target: "all", value: 30000, turns: 4 }] };
  assert.notEqual(JSON.stringify(cast(poison, []).enemies[0]), JSON.stringify(cast(poison, [{ type: "ssBoost", skills: ["毒"], value: 6000, turns: 1 }]).enemies[0]), "毒加成後狀態不同");
  const eff = { type: "特效大魔術(全體)", fx: [{ type: "damage", target: "all", attrs: ["火"], pct: 100, hits: 1, special: { attrs: ["雷"], except: false, eff: 1000 } }] };
  const lost = (st) => 1e9 - st.enemies[0].hp;
  const b = lost(cast(eff, []));
  assert.ok(lost(cast(eff, [{ type: "ssBoost", skills: ["特效大魔術"], value: 600, special: true }])) > b, "特效傷害效果值 +600");
  assert.equal(lost(cast(eff, [{ type: "ssBoost", skills: ["特效大魔術"], mainAttr: ["水"], value: 1200 }])), b, "主屬性不符（火）不加");
  assert.equal(lost(cast(eff, [{ type: "ssBoost", skills: ["比例削減"], value: 600 }])), b, "類型不符不加");
  const dbl = { type: "賦予雙重AS", fx: [{ type: "asExtra", who: null, times: 1, turns: 3 }] };
  const st = cast(dbl, [{ type: "ssBoost", skills: ["賦予雙重AS"], asAtk: 25, turns: 1 }]);
  assert.ok((st.team.buffs || []).some((x) => x.value === 25 && x.turns >= 3), "雙重AS 另賦予攻擊力 +25");
});

// ---------- 觸發型潛能（打倒敵人／戰鬥結束／任務開始／L 發動／致命傷害／連鎖保護…）----------
import { simulate } from "../engine.js";
const p2P = (t) => parsePotential(t);
test("觸發型潛能解析：打倒 N 個敵人", () => {
  assert.deepEqual(p2P("球體魔匠具【霍蒙克魯斯】：每當打倒3個敵人時，隊友的HP回復2%").fx, [{ type: "onKill", n: 3, fx: [{ type: "heal", pct: 2 }] }]);
  assert.deepEqual(p2P("暗器：每當打倒5個敵人時，隊友的MAXHP消耗3%").fx, [{ type: "onKill", n: 5, fx: [{ type: "teamHpCost", pct: 3 }] }]);
  assert.deepEqual(p2P("魔劍弓【夢現射手】：每當打倒5個敵人時，提升自己的攻擊力4回合（效果值：25）").fx, [{ type: "onKill", n: 5, fx: [{ type: "atkBuff", self: true, value: 25, turns: 4 }] }]);
  assert.deepEqual(p2P("刺突劍【注射器】：每當打倒15個敵人時，保護連鎖數1回合").fx, [{ type: "onKill", n: 15, fx: [{ type: "chainProtect", turns: 1 }] }]);
  assert.deepEqual(p2P("笛子結晶【終曲】：每當打倒1個敵人時連鎖數扣10").fx, [{ type: "onKill", n: 1, fx: [{ type: "chainAdd", value: -10 }] }]);
  assert.deepEqual(p2P("魔匠棺【阿爾卡】：每當打倒5個敵人時，連鎖數加1").fx, [{ type: "onKill", n: 5, fx: [{ type: "chainAdd", value: 1 }] }], "不再被當成開場連鎖");
  assert.equal(p2P("擊破：每當打倒5個敵人時，提升自己的攻擊力2回合（效果值：100）。使用EXAS時無效。").applied, "partial");
  assert.deepEqual(p2P("盈缺結晶【嬋娟】：給予敵方最後一擊時，隊友的HP回復15%").fx, [{ type: "lastHitHeal", pct: 15 }]);
});
test("觸發型潛能解析：打倒敵人累積", () => {
  const b = "（提升基礎能力數值的效果不受敵方技能「詛咒」影響，亦不重複）";
  assert.deepEqual(p2P("魔神紋章(AS)：每當打倒敵人時，賦予自己答題攻擊傷害提升的效果（打倒10張卡片達上限值：2000，持續回合數：永續），打倒10張卡片後再賦予提升基礎能力數值的效果（攻擊力：5000、HP：5000、持續回合數：10）" + b).fx, [{ type: "killStack", cards: 10, as: 2000, base: { atk: 5000, hp: 5000, turns: 10 } }]);
  assert.deepEqual(p2P("魔神紋章(SS)：每當打倒敵人時，賦予自己提升攻擊特殊技能傷害的效果（打倒10張卡片達上限值：3000，持續回合數：永續）（攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，「比例削減」、「虛無之瞳」則不列為對象）").fx, [{ type: "killStack", cards: 10, ss: 3000 }]);
  assert.deepEqual(p2P("魔神紋章(雙)：每當打倒敵人時，賦予自己提升攻擊特殊技能傷害及答題攻擊傷害的效果（打倒10張卡片達上限值：2000、1000，持續回合數：永續）").fx, [{ type: "killStack", cards: 10, ss: 2000, as: 1000 }]);
});
test("觸發型潛能解析：戰鬥結束／任務開始／存活／連鎖保護／答錯重選／詛咒", () => {
  assert.deepEqual(p2P("戰鬥結束後HP回復Ⅰ：戰鬥結束後回復全體隊友10%HP").fx, [{ type: "endHeal", pct: 10 }]);
  assert.deepEqual(p2P("涼扇結晶：傳奇型態時，戰鬥結束後回復全體隊友35％HP").fx, [{ type: "endHeal", pct: 35, needL: true }]);
  assert.deepEqual(p2P("夢想與希望之路：戰鬥結束後，回復「家扶系列」精靈10%HP").fx, [{ type: "endHeal", pct: 10, series: "家扶系列" }]);
  assert.deepEqual(p2P("儀式劍結晶：任務開始時，特殊技能「逆襲大魔術」以累積100％的狀態開始").fx, [{ type: "ssStartCharge", skills: ["逆襲大魔術"], pct: 100 }]);
  assert.deepEqual(p2P("永恆結晶：任務開始時，特殊技能「強化蓄積解放‧聖」以蓄積10％的狀態開始").fx, [{ type: "ssStartCharge", skills: ["強化蓄積解放‧聖"], pct: 10 }]);
  assert.deepEqual(p2P("九死一生Ⅰ：剩餘HP在10%以上時，即使遭受致命傷害，也有30%的機率存活").fx, [{ type: "survive", minPct: 10, p: 30 }]);
  assert.equal(p2P("靈魂結晶：剩餘HP在1%以上時，即使遭受致命傷害，也有100%的機率存活").applied, true);
  assert.deepEqual(p2P("防禦連鎖Ⅲ：於一次任務中，僅限三次保護連鎖數").fx, [{ type: "chainProtectTimes", n: 3 }]);
  assert.deepEqual(p2P("鴿子結晶：於一次任務中，僅限八次保護連鎖數").fx, [{ type: "chainProtectTimes", n: 8 }]);
  assert.deepEqual(p2P("答題重置：1次任務中僅1次，可以在問答不正確時將解題狀態回復為選擇問題類型之前（效果不重複）").fx, [{ type: "undoWrong" }]);
  assert.deepEqual(p2P("高雅結晶：裝備此結晶之精靈的攻擊力及HP提升能力數值效果不受詛咒影響").fx, [{ type: "curseProof", stats: ["atk", "hp"] }]);
  assert.deepEqual(p2P("驚天水結晶：裝備此結晶之水屬性精靈的HP提升能力數值效果不受詛咒影響").fx, [{ type: "curseProof", stats: ["hp"], attr: "水" }]);
});
test("觸發型潛能解析：傳奇型態時／頭目戰／其他", () => {
  const L = (t) => p2P(t).fx[0].fx;
  assert.deepEqual(L("昏暗英雄的戰略：傳奇型態時，使敵方單體對全屬性的防禦力弱化2回合（效果值：10）"), [{ type: "attrWeaken", attr: "all", value: 10, turns: 2, one: true }]);
  assert.deepEqual(L("麥克風結晶：傳奇型態時，使敵方全體對光屬性的防禦力弱化5回合（效果值：70)"), [{ type: "attrWeaken", attr: "光", value: 70, turns: 5 }]);
  assert.deepEqual(L("月夜結晶：傳奇型態時有25%機率使攻擊延遲1回合"), [{ type: "delay", turns: 1, p: 25 }]);
  assert.deepEqual(L("摺扇結晶：傳奇型態時使攻擊延遲1回合"), [{ type: "delay", turns: 1 }]);
  assert.deepEqual(L("貝殼結晶：傳奇型態時3回合後使敵方單體化為虛無（對部分敵方無效）"), [{ type: "timedKill", after: 3 }]);
  assert.deepEqual(L("蕗幽結晶：傳奇型態時，100回合後使敵方全體化為虛無（對部分敵方無效）"), [{ type: "timedKill", after: 100, all: true }]);
  assert.deepEqual(L("貓眼結晶：傳奇型態時，在10回合之內，將自己的AS攻擊次數提升為2次，並提升自己的攻擊力(效果值：1000)"), [{ type: "asExtra", self: true, times: 1, turns: 10 }, { type: "atkBuff", self: true, value: 1000, turns: 10 }]);
  assert.deepEqual(L("昏眼：傳奇型態時，在5回合之內將自己的AS攻擊次數提升為2次"), [{ type: "asExtra", self: true, times: 1, turns: 5 }]);
  assert.deepEqual(L("演藝結晶：傳奇型態時回復10%HP"), [{ type: "heal", self: true, pct: 10 }]);
  assert.deepEqual(L("巫毒娃娃結晶：傳奇型態時，賦予連鎖數減20的效果，並賦予隊友減輕傷害25％效果3回合"), [{ type: "chainAdd", value: -20 }, { type: "teamReduce", value: 25, turns: 3 }]);
  assert.deepEqual(L("凜眼：傳奇型態時給予隊友400以下的全屬性傷害失效5回合"), [{ type: "allyBlock", value: 400, turns: 5 }]);
  assert.equal(p2P("聖劍：傳奇型態時僅自己有極低機率發動爆擊5回合").applied, false, "極低機率沒數字：不套用");
  assert.equal(p2P("惺眼：傳奇型態時有極低機率使攻擊延遲1回合").applied, false);
  assert.deepEqual(p2P("變身結晶：進入頭目戰時，使隊伍全體精靈的技能充填全滿").fx, [{ type: "onBossEnter", fx: [{ type: "chargeTeam", value: 999 }] }]);
  assert.deepEqual(p2P("天貓結晶：進入頭目戰時，賦予隊伍全體精靈特殊技能使用次數+2的效果2回合").fx, [{ type: "onBossEnter", fx: [{ type: "ssReuse", uses: 2, turns: 2, to: "all" }] }]);
  assert.equal(p2P("天選者的榮譽：進入頭目戰時，有極低機率賦予隊伍全體精靈技能使用次數+1的效果3回合").applied, false);
  assert.deepEqual(p2P("鐵壁結晶：種族為戰士者HP上升100點").fx, [{ type: "selfStat", race: ["戰士"], stat: "hp", value: 100, hp: 100 }]);
  assert.equal(p2P("公會會長的驕傲Ⅴ：僅於一般地區提升500點攻擊力").fx[0].atk, 500);
  assert.deepEqual(p2P("異神結晶：減輕10％AbCd敵人造成的傷害").fx, [{ type: "dmgTakenMult", value: 0.9, races: ["AbCd"] }]);
  assert.deepEqual(p2P("血氣方剛的鼓棒：減輕來自神族、天使、魔族敵人的全屬性傷害5%").fx, [{ type: "dmgTakenMult", value: 0.95, races: ["神族", "天使", "魔族"] }]);
  assert.deepEqual(p2P("冒險的回憶：任務開始時賦予增加連鎖數1的效果").fx, [{ type: "chainStart", value: 1 }]);
});

// 引擎：用結晶 fx 組隊
function p2team(units, enemies = [{ pos: "中", attr: "雷", hp: 1e9 }], rules) {
  const db = { cards: {}, crystals: {} };
  units.forEach((c, i) => { const { fx = [], ...card } = c; db.cards[i + 1] = { id: i + 1, name: "卡" + (i + 1), short: "卡" + (i + 1), attr: ["火"], race: "戰士", base: { hp: 10000, atk: 10000 }, potentials: [], ...card }; db.crystals["c" + i] = { fx }; });
  const st = buildParty({ team: units.map((_, i) => ({ card: i + 1, pots: 0, mana: 0, crystals: ["c" + i] })) }, db, rules);
  startBattle(st, { name: "t", enemies }, 1);
  return st;
}
const p2As = { as1: { fx: parseAS("提升給予敵方單體的傷害（效果值：100）").fx } };
test("引擎：每打倒 N 隻敵人觸發（回復／消耗 MAXHP／連鎖／保護連鎖）", () => {
  const e = (n) => Array.from({ length: n }, (_, i) => ({ pos: ["中", "左", "右"][i], attr: "雷", hp: 1 }));
  const st = p2team([{ ...p2As, fx: p2P("x：每當打倒2個敵人時，隊友的MAXHP消耗10%").fx }, { fx: p2P("x：每當打倒2個敵人時，隊友的HP回復1%").fx }], e(3));
  st.party.forEach((u) => { u.hp = 5000; });
  st.enemies.forEach((x) => { x.dead = true; });
  runTurn(st, { ss: [], answer: null });
  assert.equal(st.kills, 3);
  assert.equal(st.party[0].hp, 5000 - 1000 + 100, "3 隻只觸發 1 次：−10% +1%");
  const c = p2team([{ fx: p2P("x：每當打倒1個敵人時連鎖數扣10").fx }, { fx: p2P("x：每當打倒1個敵人時，保護連鎖數1回合").fx }], e(1));
  c.chain = 25; c.enemies[0].dead = true;
  runTurn(c, { ss: [], answer: null });
  assert.equal(c.chain, 15);
  assert.equal(c.team.chainProtTurns, 1, "擊殺在回合尾結算：保護延續到下一回合");
  runTurn(c, { ss: [], answer: { color: "火", wrong: true } });
  assert.equal(c.chain, 15, "下一回合答錯：連鎖保留");
  assert.equal(c.team.chainProtTurns, 1, "敵人全滅的回合（打完整戰）buff 回合數不減");
});
test("引擎：打倒敵人累積（答題傷害提升、達標後 ATK／HP）", () => {
  const st = p2team([{ ...p2As, fx: p2P("x：每當打倒敵人時，賦予自己答題攻擊傷害提升的效果（打倒2張卡片達上限值：200，持續回合數：永續），打倒2張卡片後再賦予提升基礎能力數值的效果（攻擊力：500、HP：500、持續回合數：1）").fx }],
    [{ pos: "中", attr: "雷", hp: 1 }, { pos: "左", attr: "雷", hp: 1 }, { pos: "右", attr: "雷", hp: 1e9 }]);
  const u = st.party[0], hp0 = maxHp(st, u);
  st.enemies[0].dead = true;
  runTurn(st, { ss: [], answer: null });
  assert.equal(st.team.buffs[0].value, 100);
  st.enemies[1].dead = true;
  runTurn(st, { ss: [], answer: null });
  assert.equal(st.team.buffs[0].value, 200);
  assert.equal(maxHp(st, u), hp0 + 500);
  runTurn(st, { ss: [], answer: null });
  assert.equal(maxHp(st, u), hp0, "1 回合後到期");
});
test("引擎：戰鬥結束後回復、任務開始 SS 蓄積", () => {
  const db = { cards: { 1: { id: 1, name: "桃娘傳 甲", short: "甲", attr: ["火"], race: "戰士", base: { hp: 10000, atk: 10000 }, potentials: [], as1: p2As.as1, ss1: { name: "大魔術", type: "大魔術", cd: 4, fx: [] } }, 2: { id: 2, name: "乙", short: "乙", attr: ["火"], race: "戰士", base: { hp: 10000, atk: 10000 }, potentials: [] } },
    crystals: { h: { fx: p2P("x：戰鬥結束後，回復「桃娘傳」精靈10%HP").fx }, a: { fx: p2P("x：戰鬥結束後回復全體隊友10%HP").fx }, s: { fx: p2P("x：任務開始時，特殊技能「大魔術」以蓄積50％的狀態開始").fx } } };
  const run = { rules: { enemyAffinity: false }, team: [{ card: 1, pots: 0, mana: 0, crystals: ["h", "s"] }, { card: 2, pots: 0, mana: 0, crystals: ["a"] }] };
  const quest = { battles: [{ name: "t", enemies: [{ pos: "中", attr: "雷", hp: 1, cycle: [[{ type: "attackAll", dmg: 3000 }]] }] }] };
  const r = simulate(run, db, quest, [[{ ss: [], answer: { color: "水" } }, { ss: [], answer: { color: "火" } }]]);
  const [x, y] = r.st.party;
  assert.equal(x.charge, 2 + 1 + 1, "開場蓄積 50% × cd4 = 2，之後答對 +1（兩題）");
  assert.equal(x.hp, 10000 - 3000 + 2000, "甲：全體 10% ＋ 系列 10%（卡名含系列）");
  assert.equal(y.hp, 10000 - 3000 + 1000, "乙：只有全體 10%");
});
test("引擎：九死一生（保守／luckyProc）、答錯保留連鎖、答錯重選、詛咒不清能力值", () => {
  const hit = [{ pos: "中", attr: "無", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 99999 }]] }];
  const sv = (p, rules) => { const st = p2team([{ fx: p2P(`x：剩餘HP在10%以上時，即使遭受致命傷害，也有${p}%的機率存活`).fx }], hit, rules); runTurn(st, { ss: [], answer: null }); return st.party[0]; };
  assert.equal(sv(30).dead, true, "預設不賭機率");
  assert.equal(sv(99).dead, true);
  assert.equal(sv(100).hp, 1);
  assert.equal(sv(66, { luckyProc: true }).hp, 1);
  assert.equal(sv(30, { luckyProc: true }).dead, true);
  const c = p2team([{ fx: p2P("x：於一次任務中，僅限一次保護連鎖數").fx }]);
  c.chain = 30;
  runTurn(c, { ss: [], answer: { color: "火", wrong: true } });
  assert.equal(c.chain, 30);
  runTurn(c, { ss: [], answer: { color: "火", wrong: true } });
  assert.equal(c.chain, 15, "只保護一次：第二次答錯＝一般答錯，連鎖減半 30→15");
  const u = p2team([{ ...p2As, fx: p2P("x：1次任務中僅1次，可以在問答不正確時將解題狀態回復為選擇問題類型之前").fx }]);
  runTurn(u, { ss: [], answer: { color: "火", wrong: true } });
  assert.ok(1e9 - u.enemies[0].hp > 0 && u.chain === 1, "當作答對");
  runTurn(u, { ss: [], answer: { color: "火", wrong: true } });
  assert.equal(u.chain, 0, "第二次答錯就是答錯");
  const curse = [{ pos: "中", attr: "無", hp: 1e9, cycle: [[{ type: "curse", statDown: 100 }]] }];
  for (const [t, hpKeep] of [["高雅結晶：裝備此結晶之精靈的HP提升能力數值效果不受詛咒影響", 500], ["x：裝備此結晶之水屬性精靈的HP提升能力數值效果不受詛咒影響", 0]]) {
    const st = p2team([{ fx: p2P(t).fx }], curse);
    st.party[0].statUp = { hp: 500, atk: 500 };
    runTurn(st, { ss: [], answer: null });
    assert.deepEqual(st.party[0].statUp, { hp: hpKeep, atk: 0 });
  }
});
test("引擎：傳奇型態發動時的弱化／延遲／虛無／AS 次數／減傷", () => {
  const lcard = { ss2: { name: "L", cd: 1, fx: [] }, lPotentials: [] };
  const mk = (t, enemies, rules) => { const st = p2team([{ ...lcard, ...p2As, fx: p2P(t).fx }], enemies, rules); st.party[0].charge = 99; return st; };
  const en = [{ pos: "左", attr: "雷", hp: 1e9 }, { pos: "中", attr: "雷", hp: 1e9 }];
  let st = mk("x：傳奇型態時，使敵方單體對全屬性的防禦力弱化2回合（效果值：10）", en);
  runTurn(st, { ss: [], answer: null });
  assert.equal(st.enemies[0].weaken["火"], 10);
  assert.equal(st.enemies[1].weaken["火"], undefined, "單體：只弱化一隻");
  st = mk("x：傳奇型態時使攻擊延遲1回合", en);
  runTurn(st, { ss: [], answer: null });
  assert.deepEqual(st.enemies.map((e) => e.delay ?? 0), [0, 0].map(() => st.enemies[0].delay ?? 0)); // 進 L 當回合就被敵方回合消耗：只驗證有發動過
  assert.ok(st.log.some((l) => /攻擊延遲 1 回合/.test(l.msg)));
  st = mk("x：傳奇型態時有25%機率使攻擊延遲1回合", en);
  runTurn(st, { ss: [], answer: null });
  assert.ok(!st.log.some((l) => /攻擊延遲/.test(l.msg)), "25% 預設不算");
  st = mk("x：傳奇型態時有80%機率使攻擊延遲1回合", en, { luckyProc: true });
  runTurn(st, { ss: [], answer: null });
  assert.ok(st.log.some((l) => /攻擊延遲 1 回合/.test(l.msg)));
  st = mk("x：傳奇型態時，3回合後使敵方單體化為虛無（對部分敵方無效）", en);
  runTurn(st, { ss: [], answer: null });
  assert.equal(st.team.timed.length, 1);
  st = mk("x：傳奇型態時，在10回合之內，將自己的AS攻擊次數提升為2次，並提升自己的攻擊力(效果值：1000)", en);
  runTurn(st, { ss: [], answer: null });
  assert.deepEqual([st.team.asExtras.length, st.team.buffs[0].value, st.team.buffs[0].owner === st.party[0]], [1, 1000, true]);
  st = mk("x：傳奇型態時，賦予連鎖數減20的效果，並賦予隊友減輕傷害25％效果3回合", en);
  st.chain = 50;
  runTurn(st, { ss: [], answer: null });
  assert.equal(st.team.reduces.length, 1);
  assert.equal(st.chain, 30);
});
test("引擎：進入頭目戰時充填全滿", () => {
  const st = p2team([{ ss1: { name: "大魔術", cd: 5, fx: [] }, fx: p2P("x：進入頭目戰時，使隊伍全體精靈的技能充填全滿").fx }]);
  assert.equal(st.party[0].charge, 0);
  startBattle(st, { name: "b", enemies: [{ pos: "中", attr: "雷", hp: 10, boss: true }] }, 2);
  assert.equal(st.party[0].charge, 5);
});

// ---------- G3：達成型（【條件】達成…／資產魔法）、決鬥 ----------
import { setAssetMagic } from "../potfx.js";
test("達成型潛能解析：條件（傳奇次數／答題／SS 名單／HP 回滿）＋效果走 SS 解析", () => {
  let r = parsePotential("大海之鷗【傳奇啟航】：【條件】達成「全體隊友發動3次傳奇型態」/【效果】提升全體隊友2000攻擊力和HP（上限值：10000）");
  assert.deepEqual([r.fx[0].type, r.fx[0].cond, r.fx[0].fx[0].type, r.fx[0].fx[0].value, r.fx[0].fx[0].cap], ["onAchieve", { key: "lCount", n: 3 }, "statUp", 2000, 10000]);
  assert.equal(r.applied, true);
  r = parsePotential("x：【條件】達成「正確答題2次」/【效果】賦予單一隊友（包含自己）縮短發動特殊技能回合數2回合");
  assert.deepEqual(r.fx[0].cond, { key: "answers", n: 2 });
  r = parsePotential("驚貓結晶：資產貓法：【條件】達成2次「隊友發動特殊技能<L次數大魔術>、<災裂大魔術>或<純屬性強化>」/【效果】賦予自己特殊技能使用次數+1的效果3回合（特殊技能使用次數增加的效果不會重複），並給予右方相鄰的單一隊友技能充填的效果（效果值：5）");
  assert.deepEqual(r.fx[0].cond, { key: "ss", names: ["L次數大魔術", "災裂大魔術", "純屬性強化"], n: 2 });
  r = parsePotential("寂寞糰子：【條件】達成「HP從未滿100％變為100％」5次/【效果】無視技能反彈，與敵方單體進入決鬥狀態，並賦予自己減輕全屬性傷害與持續回復的效果（效果值：50、50）（持續至自己或對方其中一方被打倒為止）");
  assert.deepEqual(r.fx, [{ type: "onAchieve", cond: { key: "hpFull", n: 5 }, name: "", fx: [{ type: "duel", reduce: 50, regen: 50 }] }]);
  assert.equal(r.applied, true); // k3：決鬥鎖定已模擬
  r = parsePotential("x：【條件】達成「隊友精靈受到火、水、雷其中一種屬性傷害60次」/【效果】提升全體隊友100攻擊力和HP（上限值：500）");
  assert.equal(r.applied, false);
  r = parsePotential("Glorious：【條件】達成「全體隊友發動5次傳奇型態」/【效果】賦予我方全體提昇能力數值效果（攻撃力＆HP：1000、上限値：6000），並在三回合之間，給予我方全體特殊效果（回復：1.5倍）");
  assert.deepEqual([r.fx[0].fx[0].type, r.fx[0].fx[0].value, r.fx[0].fx[0].cap], ["statUp", 1000, 6000]);
  assert.equal(r.applied, "partial", "回復 1.5 倍沒模擬");
});
test("資產魔法：依卡片 id 查 asset-magic.json（條件＋SS 說明）", () => {
  setAssetMagic({ 99: { cond: "達成「正確答題3次」", name: "技能充填", ss: "賦予單一隊友（包含自己）縮短發動特殊技能回合數5回合" } });
  const r = parsePotential("資產魔法：詳細敘述請見[[資產魔法]]頁面", { cardId: 99 });
  assert.equal(r.fx[0].type, "onAchieve");
  assert.deepEqual(r.fx[0].cond, { key: "answers", n: 3 });
  assert.equal(parsePotential("資產魔法：詳細敘述請見[[資產魔法]]頁面", { cardId: 1 }).applied, false, "表裡沒有這張卡");
  assert.equal(parsePotential("資產魔法：詳細敘述請見[[資產魔法]]頁面").applied, false);
  setAssetMagic({});
});
test("引擎：達成型——答對 N 題自動施放、之後重數；決鬥＝自己減傷＋回復", () => {
  const ach = (cond, eff) => p2P(`x：【條件】${cond}/【效果】${eff}`).fx;
  const st = p2team([{ fx: ach("達成「正確答題2次」", "賦予全體隊友提升能力數值的效果（攻擊力＆HP：1000，上限值：6000）") }]);
  const ups = () => st.party[0].statUp.atk;
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.equal(ups(), 0, "1 題還沒");
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.equal(ups(), 1000, "2 題達成");
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.equal(ups(), 1000, "從頭再數：第 3 題還沒");
  runTurn(st, { ss: [], answer: { color: "火" } });
  assert.equal(ups(), 2000, "第 4 題再發動");
  // 傳奇次數、決鬥
  const lcard = { ss2: { name: "L", cd: 1, fx: [] }, lPotentials: [] };
  const d = p2team([{ ...lcard, ...p2As, fx: ach("達成「全體隊友發動1次傳奇型態」", "無視技能反彈，與敵方單體進入決鬥狀態，並賦予自己減輕全屬性傷害與持續回復的效果（效果值：50、20）（持續至自己或對方其中一方被打倒為止）") }]);
  d.party[0].charge = 99;
  runTurn(d, { ss: [], answer: null });
  assert.deepEqual([d.team.reduces.at(-1).value, d.team.regenPlus.at(-1).pct, d.team.regenPlus.at(-1).units[0] === d.party[0]], [50, 20, true]);
  // 指定 SS 名稱的發動次數
  const s = p2team([{ ss1: { name: "強化反轉", type: "強化反轉", cd: 1, fx: [] }, fx: ach("達成「隊友發動特殊技能<強化反轉>或<結晶彈>」", "賦予全體隊友提升能力數值的效果（攻擊力＆HP：700，上限值：6000）") }]);
  s.party[0].charge = 99;
  runTurn(s, { ss: [{ pos: 1 }], answer: null });
  assert.equal(s.party[0].statUp.atk, 700);
});

test("G3 解析：多重魔術連擊數、答題技能「防禦」、迴避、刻印", () => {
  let r = parsePotential("x：特殊技能「多重魔術」的效果值上升200點，並使連擊數增加3");
  assert.deepEqual(r.fx, [{ type: "ssBoost", skills: ["多重魔術"], value: 200, hits: 3 }]);
  assert.equal(r.applied, true);
  r = parsePotential("x：答題技能「回復」、「防禦」的效果值上升5點");
  assert.deepEqual(r.fx, [{ type: "asBoost", skills: ["回復", "防禦"], value: 5 }]);
  assert.equal(r.applied, true);
  r = parsePotential("x：傳奇型態時，全隊有30%機率迴避敵人的攻擊3回合。");
  assert.deepEqual(r.fx, [{ type: "onLEnter", fx: [{ type: "dodge", turns: 3, p: 30 }] }]);
  assert.equal(r.applied, true); // 機率類依 rules.luckyProc（procOK）決定算不算，所以算已建模
  r = parsePotential("x：傳奇型態時僅自己可迴避敵人的攻擊1回合");
  assert.deepEqual(r.fx, [{ type: "onLEnter", fx: [{ type: "dodge", turns: 1, self: true }] }]);
  r = parsePotential("真名想刻：反擊：反擊：【效果】賦予自己對敵方的行動進行反擊（效果值：2000）的刻印3回合/【條件】「強敵出現」或是「經過5回合」時可發動（於復活、分裂、增援下出現的強敵則非條件對象）");
  assert.deepEqual(r.fx, [{ type: "onBossEnter", fx: [{ type: "engrave", kind: "反擊", turns: 3, eff: 2000 }] }]);
  assert.equal(r.applied, "partial", "5 回合那條沒模擬");
  r = parsePotential("想刻魔法：會心：會心：【效果】對目標種族的單一隊友賦予答題攻擊必定爆擊的刻印1回合/【目標種族】神族、戰士/【條件】「強敵出現」或是「經過5回合」時可發動（於復活、分裂、增援下出現的強敵則非條件對象）");
  assert.deepEqual(r.fx[0].fx, [{ type: "engrave", kind: "會心", turns: 1, races: ["神族", "戰士"] }]);
});
test("G3 引擎：多重魔術連擊數、AS 防禦效果值、迴避、刻印", () => {
  const ssd = parseSS("無視技能反彈給予敵方單體連續5次水、雷屬性傷害（效果值：600）", { type: "多重魔術" }).fx;
  const st = p2team([{ ss1: { name: "多重", type: "多重魔術", cd: 1, fx: ssd }, fx: p2P("x：特殊技能「多重魔術」的效果值上升200點，並使連擊數增加3").fx }]);
  st.party[0].charge = 9;
  runTurn(st, { ss: [{ pos: 1 }], answer: null });
  assert.ok(st.log.some((l) => /×8連/.test(l.msg)), "5 連 +3＝8 連");
  const as = p2team([{ as1: { name: "防", type: "防禦", fx: parseAS("減輕10%全屬性傷害").fx }, fx: p2P("x：答題技能「回復」、「防禦」的效果值上升5點").fx }]);
  runTurn(as, { ss: [], answer: { color: "火" } });
  assert.equal(as.team.asReduce, 15);
  // 迴避：僅自己 1 回合＝敵方攻擊打不到
  const hit = [{ pos: "中", attr: "無", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 3000 }]] }];
  const lcard = { ss2: { name: "L", cd: 1, fx: [] }, lPotentials: [] };
  const d = p2team([{ ...lcard, ...p2As, fx: p2P("x：傳奇型態時僅自己可迴避敵人的攻擊1回合").fx }, {}], hit);
  d.party[0].charge = 99;
  runTurn(d, { ss: [], answer: null }); // T1 兩人都吃 3000；T2 開始進 L，自己迴避
  runTurn(d, { ss: [], answer: null });
  assert.deepEqual(d.party.map((u) => u.hp), [7000, 4000], "自己 T2 迴避、隊友照吃");
  // 刻印：進頭目戰時自己 3 回合必爆擊
  const e = p2team([{ fx: p2P("真名想刻：會心：會心：【效果】賦予自己答題攻擊必定爆擊的刻印3回合/【條件】「強敵出現」或是「經過5回合」時可發動").fx }]);
  startBattle(e, { name: "b", enemies: [{ pos: "中", attr: "雷", hp: 10, boss: true }] }, 2);
  assert.deepEqual([e.team.buffs.at(-1).crit, e.team.buffs.at(-1).turns, e.team.buffs.at(-1).owner === e.party[0]], [100, 3, true]);
  // 金剛：傷害失效（自己）；目標種族版選第一位符合種族的隊友
  const k = p2team([{ race: "龍族" }, { race: "神族", fx: p2P("想刻魔法：金剛：金剛：【效果】對目標種族的單一隊友賦予傷害和技能的效果（部份技能效果除外）失效的刻印2回合/【目標種族】龍族、物質/【條件】「強敵出現」或是「經過5回合」時可發動").fx }], hit);
  startBattle(k, { name: "b", enemies: [{ pos: "中", attr: "無", hp: 1e9, boss: true, cycle: [[{ type: "attackAll", dmg: 3000 }]] }] }, 2);
  runTurn(k, { ss: [], answer: null });
  assert.deepEqual(k.party.map((u) => u.hp), [10000, 7000], "龍族那位被金剛擋住");
});

// ---------- K4：EX-AS 與潛能／結晶長尾 ----------
const k4Ex = (cards, flags = [], enemies = [{ pos: "中", attr: "雷", hp: 1e9 }]) => {
  const db = { cards: {}, crystals: {} };
  cards.forEach((c, i) => { db.cards[i + 1] = { id: i + 1, name: "卡" + (i + 1), short: "卡" + (i + 1), attr: ["火"], race: "戰士", base: { hp: 10000, atk: 10000 }, potentials: [], ...c }; });
  const st = buildParty({ team: cards.map((_, i) => ({ card: i + 1, pots: 0, exas: flags[i] ?? true })) }, db, { enemyAffinity: false });
  startBattle(st, { name: "t", enemies }, 1);
  return st;
};
const k4Card = (exText, extra = {}) => ({ as1: { fx: parseAS("提升給予敵方單體的傷害（效果值：100）").fx }, as2: { fx: parseAS("提升給予敵方單體的傷害（效果值：100）").fx, exText }, ss1: { name: "x", cd: 1, fx: [] }, lCondition: { type: "chain", n: 0 }, ...extra }); // 連鎖 0：開場就在 L
const k4Ans = { ss: [], answer: { color: "火" } };
test("k4 EX-AS 復活句型：N回合內／僅使自己／效果值＝HP%／讓", () => {
  let r = parseExEffect("1回合內，使遭受致命傷害的隊友精靈以20%HP狀態復活（僅限一次）");
  assert.deepEqual(r.items, [{ k: "guts", pct: 20 }]); assert.equal(r.turns, 1); assert.deepEqual(r.rest, []);
  r = parseExEffect("【持續回合數：3回合】使敵方全體的行動（部份除外）集中於自己，減輕全屬性傷害（效果值：30）。僅使遭受致命傷害的自己復活一次（效果值：30）");
  assert.deepEqual(r.items.find((x) => x.k === "guts"), { k: "guts", pct: 30, self: true });
  r = parseExEffect("2回合內，使全體隊友2000以下的全屬性傷害失效，並讓遭受致命傷害的隊友精靈以50%HP狀態復活（僅限一次）");
  assert.deepEqual(r.items.map((x) => x.k).sort(), ["block", "guts"]); assert.equal(r.turns, 2);
});
test("k4 引擎：自己限定的復活只救 EX-AS 持有者", () => {
  const T = "【持續回合數：3回合】僅使遭受致命傷害的自己復活一次（效果值：50）";
  const st = k4Ex([k4Card(T), k4Card("")], [true, false], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 99999 }]] }]);
  runTurn(st, k4Ans);
  assert.ok(st.party[0].hp > 0 && !st.party[0].dead, "持有者以 50% 復活"); assert.ok(st.party[1].dead, "隊友沒被救");
});
test("k4 EX-AS「賦予EX-AS的全體隊友」只給 EX-AS 模式的隊友；不為 EX-AS 的反之", () => {
  let r = parseExEffect("【持續回合數：2回合】賦予EX-AS的全體隊友回復、減輕全屬性傷害以及提升攻擊力的效果（效果值：20、15、250）");
  assert.deepEqual(r.items, [{ k: "regen", v: 20, only: "ex" }, { k: "reduce", v: 15, only: "ex" }, { k: "atk", v: 250, only: "ex" }]); assert.deepEqual(r.rest, []);
  r = parseExEffect("【持續回合數：2回合】賦予全體隊友不為EX-AS的精靈時減輕全屬性傷害的效果（效果值：20）");
  assert.deepEqual(r.items, [{ k: "reduce", v: 20, only: "nonEx" }]);
  const st = k4Ex([k4Card("【持續回合數：2回合】賦予EX-AS的全體隊友減輕全屬性傷害的效果（效果值：15）"), k4Card("")], [true, false]);
  runTurn(st, k4Ans);
  assert.deepEqual((st.team.reduces || []).map((b) => b.units.map((x) => x.name)), [["卡1"]]);
});
test("k4 EX-AS 條件式（when）／線性累計／結晶數分段／N回合內", () => {
  let r = parseExEffect("【持續回合數：達成條件時】消耗全體隊友MAXHP的10%，貫穿阻隔傷害，並依照累計承受傷害次數提升傷害（上限值：80次3000），40次以上時貫穿防禦，80次以上時AS範圍轉為全體化");
  assert.deepEqual(r.mods.effCounter, [{ counter: "hitsTaken", cap: 80, max: 3000 }]);
  assert.deepEqual(r.mods.when, [{ cond: { hitsTakenAtLeast: 40 }, pierce: { def: true, block: false, absorb: false } }, { cond: { hitsTakenAtLeast: 80 }, all: true }]);
  r = parseExEffect("【持續回合數：達成條件時】依照回答的問題類型的顏色總數量加重傷害（上限值：30種顏色3000），15種顏色以上時再貫穿防禦");
  assert.deepEqual(r.mods.effCounter, [{ counter: "colorsTotal", cap: 30, max: 3000 }]); assert.equal(r.mods.when[0].cond.colorsTotalAtLeast, 15); assert.deepEqual(r.rest, []);
  r = parseExEffect("【持續回合數：1回合】貫穿防禦、阻隔傷害，依照裝備中的潛在結晶數提升傷害（0個：2100、1個：1400、2個：700）");
  assert.deepEqual(r.mods.effV, { byCrystals: [2100, 1400, 700] }); assert.deepEqual(r.rest, []);
  r = parseExEffect("加重傷害（效果值：500，HP50%以上時：1000）");
  assert.equal(r.mods.eff, 500); assert.deepEqual(r.mods.effHp, { pct: 50, eff: 500, below: false });
  r = parseExEffect("加重傷害（效果值：700，陷入特殊技能封印狀態時：3700）"); assert.deepEqual(r.mods.when, [{ cond: { sealed: true }, eff: 3000 }]);
  r = parseExEffect("賦予增加連鎖數的效果（效果值：2），種族為戰士、魔法生物的精靈越多，則又再提升（效果值：1）（上限：5階段）");
  assert.deepEqual(r.mods.chainPerCount, { races: ["戰士", "魔法生物"], eff: 1, max: 5 }); assert.deepEqual(r.rest, []);
  r = parseExEffect("【持續回合數：2回合】AS範圍轉為全體化，並加重傷害（效果值：500）。類型為演藝、動漫和遊戲、生活常識時，提升全體隊友的能力數值（攻擊力：2000、HP：2000）（上限值：12000）");
  assert.deepEqual(r.rest, []); assert.equal(r.fx.length, 0);
  r = parseExEffect("達成條件時，發動2次AS，貫穿防禦、防護牆、阻隔傷害、屬性吸收，並加重傷害（效果值：1500）"); assert.deepEqual(r.mods.pierce, { def: true, block: true, absorb: true, wall: true }); assert.deepEqual(r.rest, []);
  r = parseExEffect("達成條件時，貫穿鐵壁防禦、多層防護，並加重傷害（效果值：100）"); assert.deepEqual(r.mods.pierce, { def: false, block: false, absorb: false, iron: true, barrier: true });
});
test("k4 引擎：EX-AS 累計承受傷害次數線性加重、達門檻才貫穿防禦", () => {
  const T = "【持續回合數：達成條件時】依照累計承受傷害次數提升傷害（上限值：80次3000），40次以上時貫穿防禦";
  const hit = (n, mod) => { const st = k4Ex([k4Card(T)]); st.hitsTaken = n; st.counters = { hitsTaken: n }; mod?.(st.enemies[0]); runTurn(st, k4Ans); return 1e9 - st.enemies[0].hp; };
  const defs = (e) => { e.defs = [{ rate: 50, left: 9 }]; };
  assert.ok(hit(0) < hit(40) && hit(40) < hit(80), "次數越多越痛");
  assert.ok(hit(39, defs) < hit(39) * 0.6, "未達 40 次吃防禦"); assert.ok(Math.abs(hit(40, defs) - hit(40)) < 1e-6 * hit(40), "40 次以上貫穿防禦");
});
test("k4 引擎：EX-AS 依結晶數分段加重、同族精靈數加連鎖", () => {
  const T = "【持續回合數：達成條件時】依照裝備中的潛在結晶數提升傷害（0個：2100、1個：1400、2個：700）";
  const st = k4Ex([k4Card(T)]); runTurn(st, k4Ans);
  const st2 = k4Ex([k4Card("")]); runTurn(st2, k4Ans);
  assert.ok(1e9 - st.enemies[0].hp > 1e9 - st2.enemies[0].hp, "0 個結晶 +2100");
  const c = k4Ex([k4Card("賦予增加連鎖數的效果（效果值：2），種族為戰士的精靈越多，則又再提升（效果值：1）（上限：5階段）"), k4Card("")], [true, false]); runTurn(c, k4Ans);
  assert.equal(c.chain, 1 + 2 + 2, "答對 +1，增加連鎖數 2，戰士 2 名再 +2");
});
test("k4 星光嘉年協奏曲：敵方異常狀態圖示 5 個以上才額外貫穿鐵壁防禦", () => {
  const r = parseSS("無視技能反彈給予敵方全體闇屬性傷害（效果值：100），並依照給予敵方的屬性傷害次數增減計量表（每一次闇屬性：2；闇屬性以外：-10），再依照計量表的計數加重傷害（上限值：計量表100時20000），計量表若達上限則再貫穿特定狀態，若賦予敵方異常狀態圖示達到5個以上時，則額外貫穿鐵壁防禦。【貫穿對象】防禦、防護牆、阻隔傷害、屬性吸收、多層防護");
  assert.equal(r.status, "full"); assert.deepEqual(r.fx[0].gauge.pierce[1], { what: ["鐵壁防禦"], cond: { enemyIconsAtLeast: 5 } });
  const st = p2team([{}], [{ pos: "中", attr: "雷", hp: 1e9 }]);
  const e = st.enemies[0];
  assert.equal(condOK(st, st.party[0], { enemyIconsAtLeast: 1 }), false);
  e.poison = 100; e.weaken = { 火: 10, 水: 10 }; e.delay = 1; e.curse = { turns: 2 };
  assert.equal(condOK(st, st.party[0], { enemyIconsAtLeast: 5 }), true, "中毒＋2 條屬性弱化＋延遲＋咒印＝5");
  assert.equal(condOK(st, st.party[0], { enemyIconsAtLeast: 6 }), false);
});
test("k4 AD 計量表：減傷／失效依關卡 adRank 套用，沒設不套用", () => {
  let r = p2P("異寶大結晶【減輕：火】：依照AD計量表減輕火屬性傷害（B段位：5，A段位：7，S段位：10）");
  assert.equal(r.applied, true); assert.deepEqual(r.fx, [{ type: "dmgTakenMult", value: 1, ad: { B: 5, A: 7, S: 10 }, attrs: ["火"] }]);
  r = p2P("異寶結晶【減輕：魔法生物】：依照AD計量表減輕魔法生物敵人造成的傷害（A段位：8，S段位：12）");
  assert.deepEqual(r.fx[0].ad, { B: 0, A: 8, S: 12 }); assert.deepEqual(r.fx[0].races, ["魔法生物"]);
  assert.deepEqual(p2P("異寶結晶【減輕：水】：依照AD計量表減輕水屬性傷害（B段位：5，A段位以上：7）").fx[0].ad, { B: 5, A: 7, S: 7 });
  assert.deepEqual(p2P("異寶碎片【減輕：火】：依照AD計量表減輕火屬性傷害（B段位以上：5）").fx[0].ad, { B: 5, A: 5, S: 5 });
  r = p2P("異寶大結晶【無效化】：依照AD計量表有機率使敵方技能的毒攻擊、屬性弱化失效（B段位：50，A段位：75，S段位：100）");
  assert.deepEqual(r.fx, [{ type: "immune", what: ["poison", "attrWeaken"], ad: { B: 50, A: 75, S: 100 } }]);
  assert.equal(p2P("重構結晶【AS攻擊倍率上升無效】：使在AD計量表B～S段位發動的AS攻擊倍率上升效果失效").applied, true);
  const hurt = (rank) => { const st = p2team([{ fx: p2P("x：依照AD計量表減輕火屬性傷害（B段位：5，A段位：7，S段位：10）").fx }], [{ pos: "中", attr: "火", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 1000 }]] }]); st.adRank = rank; runTurn(st, { ss: [], answer: null }); return maxHp(st, st.party[0]) - st.party[0].hp; };
  assert.equal(hurt(null), 1000); assert.equal(hurt("B"), 950); assert.equal(hurt("A"), 930); assert.equal(hurt("S"), 900);
  assert.equal(questOf({ id: "s", name: "s", quests: { a: [] }, battles: {}, adRank: "A" }, "a").adRank, "A");
  assert.equal(questOf({ id: "s", name: "s", quests: { a: [] }, battles: {} }, "a").adRank, null);
});
test("k4 潛能：名稱含【…：…】的冒號不當分隔；機率型存活／L 機率效果算已建模（luckyProc 決定）", () => {
  assert.equal(p2P("異寶結晶【減輕：火】：依照AD計量表減輕火屬性傷害（B段位：5，A段位以上：7）").fx[0].type, "dmgTakenMult");
  assert.equal(p2P("x結晶：剩餘HP在6%以上時，即使遭受致命傷害，也有66%的機率存活").applied, true);
  assert.equal(p2P("x：進入頭目戰時，有70%機率賦予隊伍全體精靈特殊技能使用次數+1的效果3回合").applied, true);
});
test("k4 結晶：X族攻擊力及HP上升、同族越多（少）又再上升", () => {
  const r = p2P("流痕結晶【哲學之砂】：提升神族的攻擊力及HP，隊伍中神族精靈越多又再上升（上限值：1000）");
  assert.equal(r.applied, true); assert.deepEqual(r.fx.map((f) => [f.stat, f.value, f.filter, f.byRaceCount]), [["atk", 0, { race: ["神族"] }, { races: ["神族"], cap: 1000 }], ["hp", 0, { race: ["神族"] }, { races: ["神族"], cap: 1000 }]]);
  assert.deepEqual(p2P("隊伍架構能力結晶：戰士、術士的攻擊力及HP上升，隊伍中戰士、術士精靈越少又再上升（上限值：500）").fx[0].byRaceCount, { races: ["戰士", "術士"], cap: 500, less: true });
  const atk = (races) => { const st = p2team(races.map((race, i) => ({ race, ...(i === 0 ? { fx: p2P("x：提升神族的攻擊力及HP，隊伍中神族精靈越多又再上升（上限值：1000）").fx } : {}) }))); return atkOf(st, st.party[0]); };
  assert.equal(atk(["神族"]) - 10000, 200); assert.equal(atk(["神族", "神族", "戰士"]) - 10000, 400);
  const less = (races) => { const st = p2team(races.map((race, i) => ({ race, ...(i === 0 ? { fx: p2P("x：戰士、術士的攻擊力及HP上升，隊伍中戰士、術士精靈越少又再上升（上限值：500）").fx } : {}) }))); return atkOf(st, st.party[0]); };
  assert.equal(less(["戰士"]) - 10000, 400); assert.equal(less(["戰士", "戰士", "戰士", "戰士", "戰士"]) - 10000, 0);
});
test("k4 結晶：傳奇型態時 ATK 提升、受傷增加、任何回復失效；使強制前進失效", () => {
  const r = p2P("蓓琳子結晶【邪惡的遺留物】：傳奇型態時ATK提升3000、受到的傷害增加5%、任何回復失效");
  assert.deepEqual(r.fx, [{ type: "lSelfStat", stat: "atk", value: 3000 }, { type: "lTakenMult", value: 1.05 }, { type: "lNoHeal" }]);
  const heal = { as1: { fx: parseAS("回復全體隊友的HP（效果值：10）").fx } };
  const st = p2team([{ ...heal, fx: r.fx }, {}], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 100 }]] }]);
  const u = st.party[0], a0 = atkOf(st, u);
  u.hp = 5000; runTurn(st, { ss: [], answer: { color: "火" } }); assert.ok(u.hp > 5000, "沒進 L：AS 回復有效");
  u.inL = true; assert.equal(atkOf(st, u) - a0, 3000); u.hp = 5000; runTurn(st, { ss: [], answer: { color: "火" } }); assert.ok(u.hp < 5000, "L 中回復失效（只剩敵方攻擊的傷害）");
  const f = p2P("孔方結晶【招財進寶】：使強制前進失效"); assert.deepEqual(f.fx, [{ type: "immune", what: ["forceAdvance"] }]); assert.equal(f.applied, true);
  const run = (fx) => { const g = p2team([{ fx }, {}], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "forceAdvance", turns: 2 }]] }]); g.party[0].charge = 0; runTurn(g, { ss: [], answer: null }); return g.log.some((l) => /被結晶「使強制前進失效」擋下/.test(l.msg)); };
  assert.ok(run(f.fx) && !run([]), "強制前進被結晶擋下");
});
test("k4 結晶：AS倍率強化強化倍率／答題技能效果值（隊長、主屬性條件）", () => {
  let r = p2P("祭典結晶：特殊技能「AS倍率強化」的強化倍率增加0.5倍，持續回合數增加2。裝備此結晶之精靈的主屬性若為光屬性，則強化倍率再增加0.25倍");
  assert.equal(r.applied, true); assert.deepEqual(r.fx, [{ type: "ssBoost", skills: ["AS倍率強化"], mult: 0.5, turns: 2 }, { type: "ssBoost", skills: ["AS倍率強化"], mainAttr: ["光"], mult: 0.25 }]);
  r = p2P("烏鴉項鍊結晶：特殊技能「AS倍率強化」的強化倍率增加0.5倍，裝備此結晶之精靈的主屬性若為闇屬性，則強化倍率增加1倍");
  assert.deepEqual(r.fx[1], { type: "ssBoost", skills: ["AS倍率強化"], mainAttr: ["闇"], mult: 0.5 }, "沒寫「再」＝總共 1 倍，差額 0.5");
  const mult = (attr) => { const st = p2team([{ attr: [attr], ss1: { name: "強", type: "AS倍率強化", cd: 1, fx: [{ type: "asMult", who: null, max: 3, turns: 3 }] }, fx: r.fx }]); st.party[0].charge = 9; runTurn(st, { ss: [{ pos: 1 }], answer: null }); return st.team.asMults?.[0]?.mult; };
  assert.ok(mult("闇") > mult("火"), "闇屬性強化倍率較高");
  r = p2P("馬克杯結晶：答題技能「瀕死攻擊」的效果值上升500點，裝備此結晶之精靈若為隊長或援助者，則效果值上升1000點");
  assert.equal(r.applied, true); assert.deepEqual(r.fx, [{ type: "asBoost", skills: ["瀕死攻擊"], value: 500 }, { type: "asBoost", skills: ["瀕死攻擊"], value: 500, leader: true }]);
  assert.deepEqual(p2P("飛鼠結晶：答題技能「精神抖擻攻擊」的效果值上升600點，裝備此結晶之精靈的主屬性若為火屬性，則效果值上升1000點").fx[1], { type: "asBoost", skills: ["精神抖擻攻擊"], value: 400, mainAttr: ["火"] });
  assert.deepEqual(p2P("酷海鷗結晶：特殊技能「比例削減」的效果值上升15").fx, [{ type: "ssBoost", skills: ["比例削減"], value: 15 }]);
});

// ---------- K4 第二輪 ----------
test("k4r2 EX-AS：連續攻擊N次＝發動N次AS；依屬性數／承受次數／結晶數分段增加連鎖數", () => {
  let r = parseExEffect("【持續回合數：達成條件時】貫穿阻隔傷害，並加重傷害（效果值：3500）。連續攻擊敵方3次");
  assert.equal(r.mods.times, 3); assert.deepEqual(r.rest, []);
  r = parseExEffect("【持續回合數：5回合】依照隊伍中持有的屬性數，增加連鎖數（效果值：3，3種以上：4，5種：5）");
  assert.deepEqual(r.mods.chainV, { byAttrs: [[0, 3], [3, 4], [5, 5]] }); assert.deepEqual(r.rest, []);
  r = parseExEffect("依照累計承受傷害次數賦予增加連鎖數的效果（效果值：5，40次以上：8，80次以上：12）");
  assert.deepEqual(r.mods.chainV, { byHitsTaken: [[0, 5], [40, 8], [80, 12]] });
  r = parseExEffect("提升給予敵方的傷害（效果值：500），並依照裝備中的潛在結晶數賦予增加連鎖數的效果（0個：7，1個：5，2個：3）");
  assert.deepEqual(r.mods.chainV, { byCrystals: [7, 5, 3] });
  const st = k4Ex([k4Card("賦予增加連鎖數的效果（效果值：2），依照隊伍中持有的屬性數，增加連鎖數（效果值：3，2種以上：6）")]);
  runTurn(st, k4Ans); assert.equal(st.chain, 1 + 3, "1 種屬性 → 3");
});
test("k4r2 EX-AS：依隊伍屬性數那一段、純屬性數、消耗左方 MAXHP、X屬性特效、指定敵方技能失效", () => {
  let r = parseExEffect("【持續回合數：1回合】依照隊伍中持有的屬性賦予全體隊友特殊效果（1種屬性：減輕全屬性傷害「效果值：10」、2種屬性：強化傷害「效果值：150」、3種屬性：阻隔傷害「效果值：1000」、4種屬性：增加連鎖數「效果值：5」、5種屬性：提升1500攻擊力和HP的能力數值「上限值：9500、9500」）");
  assert.deepEqual(r.rest, []); assert.deepEqual(r.attrTier[1].items, [{ k: "reduce", v: 10 }]); assert.equal(r.attrTier[2].eff, 150); assert.equal(r.attrTier[4].chain, 5);
  assert.deepEqual(r.attrTier[5].fx, [{ type: "statUp", atk: 1500, hp: 1500, cap: 9500 }]);
  const st = k4Ex([k4Card("【持續回合數：3回合】依照隊伍中持有的屬性賦予全體隊友特殊效果（1種屬性：減輕全屬性傷害「效果值：10」、2種屬性：強化傷害「效果值：150」）")]);
  runTurn(st, k4Ans); assert.equal(st.team.reduces[0].value, 10);
  r = parseExEffect("依照隊伍中純屬性的精靈數，使全體隊友的全屬性傷害失效（效果值：400）（上限：5階段）。增加連鎖數1次，隊伍中純屬性的精靈越多增加連鎖數越多（效果值：1）（上限：5階段）");
  assert.deepEqual(r.items, [{ k: "block", v: 400, perPure: true }]); assert.equal(r.mods.chainPerPure, 1);
  const dmg = (text, hp0) => { const st2 = k4Ex([k4Card(""), k4Card(text, {})], [false, true]); st2.party[1].lastCtx = 0; if (hp0) st2.party[0].hp = hp0; runTurn(st2, k4Ans); return [1e9 - st2.enemies[0].hp, st2.party[0].hp]; };
  void dmg;
  r = parseExEffect("達成條件時，消耗自己左方精靈MAXHP的10％，提升傷害（效果值：500），並依照此技能效果消耗的HP量再加重傷害（上限值：消耗8萬時4500），在回合結束後進一步吸收以此技能效果所消耗HP的50％");
  assert.deepEqual(r.mods.drain, { side: "左", pct: 10, capHp: 80000, capEff: 4500, absorb: 50 }); assert.deepEqual(r.rest, []);
  const d = k4Ex([k4Card(""), k4Card("達成條件時，消耗自己左方精靈MAXHP的10%，依照此技能效果消耗的HP量再加重傷害（上限值：消耗8萬時4500），在回合結束後進一步吸收以此技能效果所消耗HP的50%")], [false, true]);
  d.party[1].hp = 5000; runTurn(d, k4Ans);
  assert.ok(d.party[0].hp < 9500, "左方被消耗 MAXHP"); assert.ok(d.party[1].hp > 5000, "吸收回復");
  r = parseExEffect("提升給予X屬性的特效傷害1回合（效果值：450）（X是隊伍內擁有的屬性），X數量越多，則又再提升特效傷害（效果值：250）（上限：5階段）");
  assert.deepEqual(r.mods.specials, [{ party: true, eff: 450, per: 250 }]); assert.deepEqual(r.rest, []);
  r = parseExEffect("賦予全體隊友使指定敵方技能失效的效果，敵方技能失效時則再賦予提升基礎能力數值的效果（攻擊力＆HP：5000，持續回合數：8）//【指定的敵方技能】：屬性弱化、答題技能封印、特殊技能封印、消除技能充填");
  assert.deepEqual(r.items, [{ k: "immune", what: ["attrWeaken", "asSeal", "ssSeal", "skillDischarge"] }]);
  const im = k4Ex([k4Card("賦予全體隊友使指定敵方技能失效的效果，敵方技能失效時則再賦予提升基礎能力數值的效果（攻擊力＆HP：5000，持續回合數：8）//【指定的敵方技能】：毒")]);
  runTurn(im, k4Ans); assert.ok(im.party[0].immune.has("poison"));
});
test("k4r2 結晶：強化領域初始值／上限、任務一次解除恐怖、強化精靈另加效果", () => {
  let r = p2P("酷狗勾結晶：特殊技能「AS強化領域」的初始值增加450，且提升效果值上限增加700。裝備此結晶之精靈的主屬性若為雷屬性，則初始值再增加450，且提升效果值上限再增加300");
  assert.equal(r.applied, true); assert.deepEqual(r.fx, [{ type: "ssBoost", skills: ["AS強化領域"], init: 450, capUp: 700 }, { type: "ssBoost", skills: ["AS強化領域"], init: 450, capUp: 300, mainAttr: ["雷"] }]);
  const field = parseSS("賦予領域，提升全體隊友使用攻擊特殊技能時給予的火屬性傷害效果值的效果3回合（效果值：1000），並依照任務中的累積回復量再提升效果值（上限值：10萬回復3000）（攻擊特殊技能以技能名單裡的攻擊（單體）、攻擊（全體）為對象，「比例削減」、「虛無之瞳」則不列為對象）", { type: "SS強化領域" });
  const run = (fx) => { const st = p2team([{ ss1: { name: "域", type: "SS強化領域", cd: 1, fx: field.fx }, fx }]); st.party[0].charge = 9; runTurn(st, { ss: [{ pos: 1 }], answer: null }); return st.team.ssField?.[0]?.value; };
  const rs = p2P("捧花結晶：特殊技能「SS強化領域」的初始值增加450，且提升效果值上限增加700。裝備此結晶之精靈的主屬性若為光屬性，則初始值再增加450，且提升效果值上限再增加300"); assert.equal(run(rs.fx) - run([]), 450, "初始值 +450（火屬性不吃光屬性條件）");
  r = p2P("明珠結晶【一沙一世界】：於一次任務中，僅限一次解除全體隊友的恐怖及回復反轉，再賦予全體隊友阻隔傷害效果5回合（效果值：1500）（處於傳奇模式狀態時可任意發動）");
  assert.equal(r.applied, true); assert.deepEqual(r.fx[0].fx, [{ type: "cleanseFear" }, { type: "allyBlock", value: 1500, turns: 5, mode: "flat" }]);
  assert.deepEqual(p2P("兔兔結晶【挫屎！】：於一次任務中，僅限一次解除全體隊友的恐怖及回復反轉，並回復全部HP（處於傳奇模式狀態時可任意發動）").fx[0].fx[1], { type: "heal", pct: 100 });
  assert.equal(r.fx[0].type, "manualCast"); // 玩家確認：手動施放（傳奇型態燈亮、手順「NP解除恐怖」才放），不再進頭目戰自動發動
  const b = p2team([{ fx: r.fx }]); startBattle(b, { name: "b", enemies: [{ pos: "中", attr: "雷", hp: 1e9, boss: true }] }, 2);
  assert.equal(b.team.allyBlock, 0, "進頭目戰不會自動發動");
  runTurn(b, { ss: [{ pos: 1, cleanse: true }], answer: null });
  assert.equal(b.team.allyBlock, 0, "不在傳奇型態＝沒亮，不能放"); assert.equal(b.warnings.length, 1);
  b.party[0].inL = true; runTurn(b, { ss: [{ pos: 1, cleanse: true }], answer: null });
  assert.equal(b.team.allyBlock, 1500, "傳奇型態手動發動"); assert.equal(b.party[0].manualUsed, true);
  b.team.allyBlock = 0; runTurn(b, { ss: [{ pos: 1, cleanse: true }], answer: null });
  assert.equal(b.team.allyBlock, 0, "僅限一次");
  r = p2P("遵守時間結晶：賦予特殊技能「強化精靈」的效果，並提升全體隊友的攻擊力4回合(效果值：50)");
  assert.deepEqual(r.fx, [{ type: "ssAddFx", skills: ["強化精靈"], fx: [{ type: "atkBuff", value: 50, turns: 4 }] }]);
});
test("k5 EX-AS：依某主／複屬性（純屬性）精靈名數分段、HP 低時阻隔升級／貫穿、掩護、只有自己反擊", () => {
  const T = "【持續回合數：達成條件時】依照隊伍中「主屬性：雷、複屬性：闇」的精靈數賦予全體隊友特殊效果（1名：減輕全屬性傷害「效果值：5」、2名：回復「效果值：10」、3名：增加連鎖數「效果值：2」、4名：提升能力數值「攻擊力＆HP：200、上限：4000」、5名：反擊「效果值：300」）";
  let r = parseExEffect(T);
  assert.deepEqual(r.rest, []); assert.deepEqual(r.mods.tierWho, { main: "雷", sub: "闇" });
  assert.deepEqual(r.attrTier[1].items, [{ k: "reduce", v: 5 }]); assert.equal(r.attrTier[3].chain, 2); assert.deepEqual(r.attrTier[4].fx, [{ type: "statUp", atk: 200, hp: 200, cap: 4000 }]);
  const st = k4Ex([k4Card(T.replace("達成條件時", "3回合"), { attr: ["雷", "闇"] }), k4Card("", { attr: ["雷", "闇"] }), k4Card("", { attr: ["火"] })], [true, false, false]);
  runTurn(st, k4Ans);
  assert.equal(st.team.regenPlus?.[0]?.pct, 10, "隊伍中 2 名雷／闇 → 第 2 段（回復 10）"); assert.equal(st.team.reduces?.[0]?.value, 5, "累加：第 1 段（減輕 5）也有");
  r = parseExEffect("達成條件時，使全體隊友1500以下的全屬性傷害失效，剩餘HP在25%以下時則使全體隊友2500以下的全屬性傷害失效");
  assert.deepEqual(r.rest, []); assert.deepEqual(r.items, [{ k: "block", v: 1500, low: { pct: 25, v: 2500 } }]);
  r = parseExEffect("達成條件時，貫穿防禦、阻隔傷害，並加重傷害（效果值：2500），剩餘HP在20%以下時再貫穿防護牆");
  assert.deepEqual(r.rest, []); assert.deepEqual(r.mods.when, [{ cond: { hpBelow: 20 }, pierce: { def: false, block: false, absorb: false, wall: true } }]);
  r = parseExEffect("【持續回合數：5回合】回復雷屬性全體隊友的HP（效果值：5），從隊友受到的傷害變化為固定100傷害（低於100傷害時無變化）。賦予EX-AS的全體隊友回復和減輕全屬性傷害的效果（效果值：15、10）");
  assert.deepEqual(r.rest, []); assert.deepEqual(r.items.find((x) => x.k === "cover"), { k: "cover", v: 100 });
  const c = k4Ex([k4Card("【持續回合數：5回合】從隊友受到的傷害變化為固定100傷害（低於100傷害時無變化）")]); runTurn(c, k4Ans);
  assert.equal(c.team.covers[0].value, 100); assert.equal(c.team.covers[0].unit, c.party[0]);
  const c2 = k4Ex([k4Card("【持續回合數：5回合】從隊友受到的傷害變化為固定100傷害（低於100傷害時無變化）"), k4Card(""), k4Card("")], [true, false, false]); runTurn(c2, k4Ans);
  assert.deepEqual(c2.team.covers.map((x) => x.unit), c2.party, "沒寫對象＝全體隊友都掩護");
  r = parseExEffect("只有自己對敵方的行動進行反擊3回合（效果值：800）");
  assert.deepEqual(r.rest, []); assert.deepEqual(r.items, [{ k: "counter", self: true, eff: 800 }]);
});
test("k5 佩刀結晶：自己受傷 +15%（K7：弱化敵人的條件改成結晶被拆，不再是免疫擋下技能）", () => {
  const r = p2P("佩刀結晶【這把可是塗滿弱化的刀】：賦予裝備的精靈全屬性弱化效果（效果值：15，持續回合數：∞），因敵方技能或隊友技能而使技能效果失效時，賦予敵方單體全屬性弱化效果（效果值：100，持續回合數：∞）（不會因潛在能力、潛在結晶以及回復異常結晶的效果而失效）/【敵方技能】賦予發動技能的敵人/【隊友技能】賦予目標對象");
  assert.equal(r.applied, "partial"); assert.deepEqual(r.fx, [{ type: "dmgTakenMult", value: 1.15 }, { type: "swordWeak", enemy: 100 }]);
  const st = p2team([{ fx: r.fx }], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "allyPoison", value: 100, turns: 2 }]] }]);
  assert.equal(st.party[0].takenMult, 1.15);
  st.party[0].immune.add("poison"); runTurn(st, { ss: [], answer: null });
  assert.ok(!st.enemies[0].weaken["火"], "毒被免疫擋下不再觸發佩刀"); assert.ok(!st.party[0].poison);
  const st2 = p2team([{ fx: r.fx }], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "crystalSteal", dmg: 100, count: 1 }]] }]);
  runTurn(st2, { ss: [], answer: null });
  assert.equal(st2.enemies[0].weaken["火"], 100, "強制奪取潛在結晶（結晶被拆）→ 對發動的敵人全屬性弱化 100"); assert.equal(st2.enemies[0].weaken["闇"], 100);
});
test("k6 玩家確認：HP 低時阻隔升級只看被打的隊員自己的 HP", () => {
  const st = k4Ex([k4Card("【持續回合數：5回合】使全體隊友1500以下的全屬性傷害失效，剩餘HP在25%以下時則使全體隊友2500以下的全屬性傷害失效"), k4Card("")], [true, false], [{ pos: "中", attr: "雷", hp: 1e9, cycle: [[{ type: "attackAll", dmg: 2000 }]] }]);
  st.party[1].hp = 1000; // 只有 B 低血
  const hp0 = st.party[0].hp; runTurn(st, k4Ans);
  assert.equal(st.party[0].hp, hp0 - 2000, "A 滿血：2000 > 1500 照扣"); assert.equal(st.party[1].hp, 1000, "B 低血：門檻 2500 擋下");
});
test("k6 玩家確認：依屬性數分段的 EX-AS 累加（3 種屬性＝1、2、3 段都有）", () => {
  const T = "【持續回合數：3回合】依照隊伍中持有的屬性賦予全體隊友特殊效果（1種屬性：減輕全屬性傷害「效果值：10」、2種屬性：強化傷害「效果值：150」、3種屬性：阻隔傷害「效果值：1000」、4種屬性：增加連鎖數「效果值：5」）";
  const st = k4Ex([k4Card(T), k4Card("", { attr: ["水"] }), k4Card("", { attr: ["雷"] })], [true, false, false]);
  runTurn(st, k4Ans);
  assert.equal(st.team.reduces[0].value, 10, "第 1 段"); assert.equal(st.team.allyBlock, 1000, "第 3 段"); assert.equal(st.party[0].ex.mods.eff, 150, "第 2 段"); assert.ok(!st.party[0].ex.mods.chainTemp, "第 4 段不到");
});
