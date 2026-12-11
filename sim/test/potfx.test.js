// 潛能文字解析：用維基原文，結果要跟人工建好的 cards.json 一致
import test from "node:test";
import assert from "node:assert/strict";
import { parsePotential, parseLCondition } from "../potfx.js";
import { loadDb } from "../load-node.js";

const db = loadDb();
// 維基原文（2026-11-29 讀取）
const WIKI = {
  15359: ["問題類型屬性提昇Ⅲ‧雷：雷屬性問題類型較容易出現（效果值：３）", "雷屬性攻擊力上升Ⅵ：雷屬性隊友的攻擊力上升600點", "雷屬性HP上升Ⅵ：雷屬性隊友的HP上升600點", "問題類型屬性提昇Ⅲ‧雷：雷屬性問題類型較容易出現（效果值：３）", "快速技能Ⅲ：縮短首次發動特殊技能回合數3回合", "雷屬性攻擊力上升Ⅵ‧屬性數為5個時上升Ⅵ：雷屬性全體隊友的攻擊力上升600點，若牌組內的屬性數有5個時又再上升600點", "雷屬性HP上升Ⅵ‧屬性數為5個時上升Ⅵ：雷屬性全體隊友的HP上升600點，若牌組內的屬性數有5個時又再上升600點", "使敵方技能的特殊技能封印失效", "將給予敵方的傷害變為1.1倍，並減少500點HP", "快速技能Ⅴ：縮短首次發動特殊技能回合數5回合"],
  13395: ["全屬性攻擊力上升Ⅴ：隊友的攻擊力上升500點", "全屬性HP上升Ⅴ：隊友的HP上升500點", "使敵方技能的毒攻擊、屬性弱化、死亡秒針、封印失效", "使敵方技能的特殊技能封印失效", "全屬性攻擊力上升Ⅴ：隊友的攻擊力上升500點", "全屬性HP上升Ⅴ：隊友的HP上升500點", "使敵方技能的消除技能充填失效", "心眼：看穿肉眼無從得見的真實", "將給予敵方的傷害變為1.1倍，並減少500點HP", "問題類型屬性提昇Ⅳ‧雷：雷屬性問題類型較容易出現（效果值：４）"],
  14208: ["問題類型屬性提昇Ⅳ‧雷：雷屬性問題類型較容易出現（效果值：４）", "雷屬性HP上升Ⅴ：雷屬性隊友的HP上升500點", "快速技能Ⅰ：縮短首次發動特殊技能回合數1回合", "複屬性HP上升Ⅴ：擁有複屬性之隊友HP上升500點", "使敵方技能的消除技能充填失效", "雷屬性攻擊力上升Ⅴ：雷屬性隊友的攻擊力上升500點", "複屬性攻擊力上升Ⅴ：擁有複屬性之隊友攻擊力上升500點", "提升連鎖Ⅰ：任務開始時賦予連鎖數加1的效果", "將給予敵方的傷害變為1.1倍，並減少500點HP", "快速技能Ⅲ：縮短首次發動特殊技能回合數3回合"],
  14979: ["問題類型屬性提昇Ⅲ‧雷：雷屬性問題類型較容易出現（效果值：３）", "雷屬性攻擊力上升ⅩⅡ：雷屬性隊友的攻擊力上升1200點", "雷屬性HP上升ⅩⅡ：雷屬性隊友的HP上升1200點", "問題類型屬性提昇Ⅲ‧雷：雷屬性問題類型較容易出現（效果值：３）", "減輕全屬性傷害Ⅰ：減輕10%全屬性傷害", "使敵方技能的特殊技能封印失效", "使敵方技能的消除技能充填失效", "快速技能Ⅱ：縮短首次發動特殊技能回合數2回合", "將給予敵方的傷害變為1.1倍，並減少500點HP", "天選者的庇佑：進入頭目戰時，有極低機率賦予全體隊友提升能力數值上限值的效果4回合（效果值：2倍）和掩護的效果（效果值：100，對象：從隊友受到的傷害）（低於100傷害時無變化）"],
};
const strip = (fxs) => fxs.filter((f) => f.type !== "immune").map((f) => JSON.stringify(f, Object.keys(f).sort()));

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
  assert.deepEqual(parsePotential("福音結晶【因佩拉托拉斯】：賦予特殊技能「強化精靈」的效果，並逐漸回復全體隊友的HP4回合(效果值：10)").fx, [{ type: "ssExtra", skills: ["強化精靈"], fx: [{ type: "regen", pct: 10, turns: 4 }] }]); // 第十批起已建模（round10）
  // 維基潛在結晶清單的原文
  assert.deepEqual(parsePotential("煌眼的碎片：傳奇型態時隊友的攻擊力上升100點，並回復25%HP").fx, [{ type: "lTeamStat", stat: "atk", value: 100 }]);
  assert.deepEqual(parsePotential("羊寶結晶【咩咩‧法恩三世為您服務】：減少534HP，隊伍COST-34").fx, [{ type: "selfStat", hp: -534 }]);
  assert.deepEqual(parsePotential("美味結晶【毒一無餓的蛋糕】：服用後失去戰鬥力，並更換為候補清單中的精靈").fx, [{ type: "swapToHelper" }]);
  assert.equal(parsePotential("擅自演出【子川分】：賦予裝備的精靈中毒效果（效果值：1000，持續回合數：∞）").fx[0].type, "selfPoison");
  assert.deepEqual(parsePotential("旋風之劍【蛋糕切割器】：複屬性為火屬性的全體隊友攻擊力上升200點，裝備此結晶之精靈若為特殊技能型態，又再上升200點").fx[0].filter, { subAttr: "火" });
  assert.deepEqual(parsePotential("100%黑巧克力蛋糕：提升隊伍中神族種族的全體隊友500點HP").fx, [{ type: "teamStat", stat: "hp", value: 500, filter: { races: ["神族"] } }]); // 種族限定隊友（原本標未套用）
});

test("傳奇型態條件", () => {
  assert.deepEqual(parseLCondition("達成「正確答題1次」"), { type: "answers", n: 1 });
  assert.deepEqual(parseLCondition("達成「連鎖數達20次以上」"), { type: "chain", n: 20 });
  assert.deepEqual(parseLCondition("達成「正確答題2次、正確回答2色以上的問題類型1次」任何一個"), { any: [{ type: "answers", n: 2 }, { type: "colorsAnswered", n: 2 }] });
});

test("覆蓋：結晶「提升複屬性為闇屬性的全體隊友600攻擊力」、COST／經驗值不影響模擬", () => {
  assert.deepEqual(parsePotential("提升複屬性為闇屬性的全體隊友600攻擊力").fx, [{ type: "teamStat", stat: "atk", value: 600, filter: { subAttr: "闇" } }]);
  assert.deepEqual(parsePotential("提升複屬性為水屬性的全體隊友300攻擊力和HP").fx.map((f) => f.stat), ["atk", "hp"]);
  for (const t of ["COST-1", "隊伍COST-10", "提升獲得的經驗值50%", "微幅提升獲得的金幣 [+10%]"]) { const r = parsePotential(t); assert.equal(r.applied, true, t); assert.deepEqual(r.fx, []); }
});
