// 潛能文字解析：用維基原文，結果要跟人工建好的 cards.json 一致
import test from "node:test";
import assert from "node:assert/strict";
import { parsePotential, parseLCondition } from "../potfx.js";
import { loadDb } from "../load-node.js";
import { buildParty, startBattle, runTurn, maxHp } from "../engine.js";
import { parseAS } from "../skillfx.js";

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
  assert.equal(parsePotential("福音結晶【因佩拉托拉斯】：賦予特殊技能「強化精靈」的效果，並逐漸回復全體隊友的HP4回合(效果值：10)").applied, false);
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
  assert.equal(P("答題技能「回復」、「防禦」的效果值上升5點").applied, "partial"); // 防禦沒模擬，回復有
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
  const st = buildParty({ team: [{ card: 1, mana: 0, ...spec }] }, pdb(card));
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
test("引擎：特殊技能型態隊友／隊長加成、種族隊友能力值", () => {
  const hpOf = (potFx, mate = {}) => {
    const db = { cards: { 1: { id: 1, name: "A", short: "A", attr: ["火"], race: "戰士", base: { hp: 10000, atk: 10000 }, potentials: [{ fx: potFx }] }, 2: { id: 2, name: "B", short: "B", attr: ["水"], race: "魔族", base: { hp: 10000, atk: 10000 }, potentials: [], ...mate } }, crystals: {} };
    const st = buildParty({ team: [{ card: 1, mana: 0 }, { card: 2, mana: 0 }] }, db);
    return [maxHp(st, st.party[0]), maxHp(st, st.party[1])];
  };
  assert.deepEqual(hpOf([{ type: "teamStat", stat: "hp", value: 500, filter: { race: ["魔族", "術士"] } }]), [10000, 10500]);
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
