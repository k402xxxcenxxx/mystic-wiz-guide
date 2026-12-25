// 工具頁：cardFinder 連結、傷害試算、搜尋
import test from "node:test";
import assert from "node:assert/strict";
import { CARDFINDER, decodeTeam, encodeTeam, damage, matcher, parseTsv } from "../web/tools-core.js";

test("cardFinder 連結：讀進來再寫出去是同一串", () => {
  const code = "T15557M200E8001E8002T9824M400S6XT10058H15536M200E8001", names = { 8001: "甲", 8002: "乙" }, ids = { 甲: 8001, 乙: 8002 };
  const t = decodeTeam("看這隊 " + CARDFINDER + code, (i) => names[i]);
  assert.deepEqual(t.team, [{ card: 15557, pots: 10, mana: 200, crystals: ["甲", "乙"] }, { card: 9824, pots: 6, mana: 400, crystals: [], exas: true }, { card: 10058, pots: 10, mana: 0, crystals: [] }]);
  assert.deepEqual(t.helper, { card: 15536, pots: 10, mana: 200, crystals: ["甲"] });
  assert.equal(encodeTeam(t, (n) => ids[n]), CARDFINDER + code);
  assert.deepEqual(decodeTeam("L火之魂A+3T5H6", () => null).team.map((x) => x.card), [5]);
  assert.deepEqual(decodeTeam("T5E77", () => null).unknown, ["77"]);
  assert.equal(decodeTeam("隊伍組成：某某某"), null);
});
test("傷害試算：AS／SS 公式、屬性、連擊平分、打死所需效果值", () => {
  assert.equal(damage({ atk: 10000, eff: 100, chain: 10, attr: "水", foe: "火" }).total.avg, 33000);
  assert.equal(damage({ kind: "SS", atk: 10000, eff: 450, mult: 2, attr: "水", foe: "雷" }).total.avg, 45000);
  const d = damage({ atk: 10000, eff: 200, hits: 3, hp: 30000 });
  assert.equal(d.hit.avg, 10000); assert.equal(d.kills, "看亂數");
  assert.equal(damage({ atk: 10000, eff: d.need, hp: 30000 }).kills, "一定打死");
  assert.notEqual(damage({ atk: 10000, eff: d.need - 1, hp: 30000 }).kills, "一定打死");
});
test("搜尋與 TSV", () => {
  assert.ok(matcher("希爾・桑堤　水")("希爾‧桑堤 水屬性")); assert.ok(!matcher("希爾 火")("希爾‧桑堤 水"));
  assert.deepEqual(parseTsv("id\tname\r\n5\t莎夏\n"), [{ id: "5", name: "莎夏" }]);
});
