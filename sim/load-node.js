// node 用的資料載入（瀏覽器版在 web/app.js 用 fetch）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setAtkSsTypes } from "./engine.js";
import { modelSkills } from "./wiki.js";
export const SIM_ROOT = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => JSON.parse(fs.readFileSync(path.resolve(SIM_ROOT, p), "utf8"));
// 卡片：手建（data/cards.json，已實測）優先，其次是 sim/tools/wiki-card.js 從維基建好的（data/wiki/cards/）
export const loadDb = () => {
  setAtkSsTypes(read("data/atk-ss-types.json")); // 「攻擊特殊技能」類型表
  const cards = {};
  const dir = path.resolve(SIM_ROOT, "data/wiki/cards");
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.endsWith(".json")) { const c = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); cards[c.id] = modelSkills(c); } // 快取的卡用現在的規則重新解析
  const big = path.resolve(SIM_ROOT, "data/wiki/bigcrystal.json"); // 精靈大結晶（node sim/tools/wiki-snapshot.js bigcrystal）
  return { cards: { ...cards, ...read("data/cards.json") }, crystals: read("data/crystals.json"), bigCrystals: fs.existsSync(big) ? read("data/wiki/bigcrystal.json") : {} };
};
export const loadStage = (id) => read(`data/stages/${id}.json`);
export const loadJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
