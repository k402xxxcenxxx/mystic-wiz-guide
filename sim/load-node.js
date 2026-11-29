// node 用的資料載入（瀏覽器版在 web/app.js 用 fetch）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
export const SIM_ROOT = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => JSON.parse(fs.readFileSync(path.resolve(SIM_ROOT, p), "utf8"));
export const loadDb = () => ({ cards: read("data/cards.json"), crystals: read("data/crystals.json") });
export const loadStage = (id) => read(`data/stages/${id}.json`);
export const loadJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
