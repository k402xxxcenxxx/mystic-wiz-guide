// 工具頁與模擬器共用的純函式：cardFinder 隊伍連結、傷害試算、文字搜尋。
import { aff } from "../engine.js";

// ---------- cardFinder（NekowizTW，MIT）的隊伍連結：T<卡>M<瑪娜>S<潛能格>X(EX-AS)E<結晶卡號>…、H＝幫手 ----------
export const CARDFINDER = "https://nekowiztw.github.io/cardFinder/#/team/";
// → { team, helper, unknown:[沒有名字的結晶編號] }，找不到隊伍時 null。crystalName(id) → 我們用的結晶名稱
export function decodeTeam(text, crystalName = () => null) {
  const code = text.match(/#\/team\/([^\s"']+)/)?.[1] ?? (/^\s*(L\S+?)?T\d+\S*\s*$/.test(text) ? text.trim() : null);
  if (!code) return null;
  const unknown = [], team = [];
  let helper = null;
  // 隊長 EX（L…）是文字加級數，不會跟 T<數字>、H<數字> 混在一起
  for (const [, who, id, mana, pots, exas, ex] of decodeURIComponent(code).matchAll(/([TH])(\d+)(?:M(\d+))?(?:S(\d+))?(X)?((?:E\d+){0,3})/g)) {
    const crystals = [...ex.matchAll(/E(\d+)/g)].map((m) => { const n = crystalName(m[1]); if (!n) unknown.push(m[1]); return n; }).filter(Boolean);
    const spec = { card: Number(id), pots: Math.min(10, Number(pots ?? 10)), mana: Math.min(400, Number(mana ?? 0)), crystals, ...(exas ? { exas: true } : {}) };
    if (who === "H") helper = spec; else if (team.length < 5) team.push(spec);
  }
  return team.length || helper ? { team, helper, unknown } : null;
}
// 沒填瑪娜＝200（模擬器的預設）；cardFinder 沒寫 M 是 0
export function encodeTeam({ team = [], helper }, crystalId = () => null) {
  const one = (k, s) => `${k}${s.card}${s.mana !== 0 ? `M${s.mana ?? 200}` : ""}${(s.pots ?? 10) !== 10 ? `S${s.pots}` : ""}${s.exas && k === "T" ? "X" : ""}${(s.crystals || []).map(crystalId).filter(Boolean).slice(0, 3).map((i) => `E${i}`).join("")}`;
  return CARDFINDER + [...team.filter((s) => s?.card).map((s) => one("T", s)), helper?.card ? one("H", helper) : ""].join("");
}

// ---------- 傷害試算（公式同 tools/wizcalc.py，依據見 tools/MECHANICS.md）----------
// kind AS：ATK×(100+效果值)%×(1+連鎖/100)；SS：ATK×效果值%。連擊把整份效果值平分到每一下（實測）。
export function damage({ kind = "AS", atk, eff, chain = 0, hits = 1, attr = "無", foe = "無", mult = 1, reduce = 0, weaken = 0, hp = 0 }) {
  const rate = kind === "AS" ? (100 + eff) / 100 * (1 + chain / 100) : eff / 100;
  const other = aff(attr, foe) * mult * (1 - reduce / 100) * (1 + weaken / 100), total = atk * rate * other;
  const R = { min: 0.95, avg: 1, max: 1.08 }, by = (n) => Object.fromEntries(Object.entries(R).map(([k, r]) => [k, Math.floor(total * r / n)]));
  // 要在最差亂數也打死，需要的效果值
  const need = hp > 0 && atk * other > 0 ? Math.max(0, Math.ceil(hp / (atk * other * R.min * (kind === "AS" ? 1 + chain / 100 : 1)) * 100) - (kind === "AS" ? 100 : 0)) : null;
  return { hit: by(hits), total: by(1), aff: aff(attr, foe), need, kills: hp > 0 ? (by(1).min >= hp ? "一定打死" : by(1).max >= hp ? "看亂數" : "打不死") : null };
}

// ---------- 搜尋：空白分開的每個詞都要出現；全形半形、大小寫、間隔號不分 ----------
export const plain = (s) => String(s ?? "").normalize("NFKC").toLowerCase().replace(/[・‧·•]/g, "·").replace(/[，]/g, ",");
export const matcher = (q) => { const T = plain(q).split(/\s+/).filter(Boolean); return (text) => { const t = plain(text); return T.every((x) => t.includes(x)); }; };
export const parseTsv = (s) => { const [h, ...L] = s.trim().split(/\r?\n/).map((l) => l.split("\t")); return L.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""]))); };
