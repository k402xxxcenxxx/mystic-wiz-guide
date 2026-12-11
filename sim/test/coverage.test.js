import { test } from "node:test";
import assert from "node:assert/strict";
import { patternKey } from "../tools/coverage-md.js";

test("句型：數字、屬性、維基註記、OCR 半形標點都歸成同一個", () => {
  const wiki = "回復火、水屬性全體隊友的HP（效果值：20） [?%]";
  const ocr = "回復雷屬性全體隊友的HP(效果值:17)";
  assert.equal(patternKey(wiki), patternKey(ocr));
  assert.notEqual(patternKey("回復火屬性全體隊友的HP（效果值：12）"), patternKey("提升火屬性全體隊友的攻擊力（效果值：12）"));
});
