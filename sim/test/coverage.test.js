import { test } from "node:test";
import assert from "node:assert/strict";
import { patternKey } from "../tools/coverage-md.js";

test("句型：數字、屬性、維基註記、OCR 半形標點都歸成同一個", () => {
  const wiki = "回復火、水屬性全體隊友的HP（效果值：20） [?%]";
  const ocr = "回復雷屬性全體隊友的HP(效果值:17)";
  assert.equal(patternKey(wiki), patternKey(ocr));
  assert.notEqual(patternKey("回復火屬性全體隊友的HP（效果值：12）"), patternKey("提升火屬性全體隊友的攻擊力（效果值：12）"));
});

import { fromOcr, asText } from "../tools/turn-check.js";
test("turn-check：OCR 文字轉回維基寫法、AS 面板判斷 L", () => {
  assert.equal(fromOcr("提升水屬性隊友的攻擊力5回合(效果值:50),複屬性為火屬性時又再提升(效果值:80)還需要答對2題才能發動(所需答對數6題)"), "提升水屬性隊友的攻擊力5回合（效果值：50），複屬性為火屬性時又再提升（效果值：80）");
  assert.deepEqual(asText(["<全體攻擊>說明可以發動AS2", "<全體攻擊>給予敵方全體傷害(效果值:80)可以發動"]), { text: "給予敵方全體傷害（效果值：80）", inL: true });
  assert.deepEqual(asText(["<回復>回復火屬性全體隊友的HP(效果值:12)可以發動"]), { text: "回復火屬性全體隊友的HP（效果值：12）", inL: false });
});
