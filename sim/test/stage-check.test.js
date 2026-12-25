// stage-check：依畫面上的名字與數值找卡、用錄到的回合重算
import test from "node:test";
import assert from "node:assert/strict";
import { distance, findCard, predict, perHit } from "../tools/stage-check.js";

const all = {
  1: { name: "向點心祈禱 埃利安娜‧古洛斯", attr: "水", race: "妖精", hp: 2000, atk: 5000, as: "連擊" },
  2: { name: "向點心祈禱 埃利安娜‧古洛斯", attr: "水", race: "妖精", hp: 2900, atk: 7100, as: "連擊" },
  3: { name: "火之半人馬", attr: "火", race: "亞人", hp: 336, atk: 451, as: "無" },
};
test("findCard：標點與一兩個 OCR 錯字不影響；同名取數值合得上的版本", () => {
  assert.equal(distance("abc", "abd"), 1);
  assert.equal(findCard("向點心祈禱埃利安娜·古洛斯U0", { maxHp: 2306, atk: 5346 }, all).id, "1");
  assert.equal(findCard("向點心祈禱埃利安娜·古洛斯", { maxHp: 3506, atk: 7546 }, all).id, "2");
  assert.equal(findCard("相互連綴的虹色閃光鶴音理玲", { maxHp: 1, atk: 1 }, all), null);
});
test("predict：只有對上題目顏色的精靈出手，傷害依屬性分開", () => {
  const db = { all, as: { 連擊: { info: "連續攻擊敵方單體3次（效果值：100）", type: "連擊" }, 無: { info: "" } }, as2: {}, ss: {} };
  const before = { chain: 0, buttons: [{ attr: "水" }], enemies: [{ attr: "火" }], allies: { "向點心祈禱埃利安娜·古洛斯": { hp: 2306, maxHp: 2306, atk: 5346, skills: [] }, 火之半人馬: { hp: 500, maxHp: 536, atk: 651, skills: [] } } };
  const { hits, notes } = predict(before, 1, 0.3, db);
  assert.deepEqual(notes, []);
  assert.deepEqual(Object.keys(perHit(hits)), ["精靈1 水"]);
  assert.equal(perHit(hits)["精靈1 水"].n, 3);
});
