// 把模擬結果輸出成文字：精簡版（像巴哈攻略）＋逐回合詳細版
import { formatTurn } from "./notation.js";

const W = (n) => (n >= 1e4 ? (n / 1e4).toFixed(n >= 1e6 ? 0 : 1) + "萬" : String(Math.round(n)));

export function teamText(run, db) {
  const line = (t, i) => {
    const c = db.cards[t.card];
    const pots = t.pots === 10 || t.pots == null ? "" : ` ${t.pots}潛`;
    const cr = (t.crystals || []).length ? ` (${t.crystals.join(", ")})` : "";
    return `${i + 1}.${c ? c.name : t.card}${pots}${cr}`;
  };
  const rows = run.team.map(line);
  if (run.helper) rows.push(`幫手：${db.cards[run.helper.card]?.name || run.helper.card}${run.helper.pots && run.helper.pots < 10 ? ` ${run.helper.pots}潛` : "（滿潛）"}`);
  return ["隊伍組成", ...rows, "大結晶 " + (run.bigCrystal || "不需要")].join("\n");
}

export function summaryText(result, run, db, questName, hands) {
  const out = [teamText(run, db), ""];
  out.push(`${questName}　${result.battles.every((b) => b.cleared) && result.allAlive ? "✓ 模擬通關、全員存活" : "✗ 模擬沒過"}`);
  result.battles.forEach((b, i) => {
    out.push("", `${b.name} ${b.turns.length}TSS${b.cleared ? "" : "（沒打完）"}`);
    b.turns.forEach((s, j) => {
      const t = (hands[(b.index ?? i + 1) - 1] || [])[j];
      const left = s.enemies.filter((e) => !e.dead).map((e) => `${e.pos}${W(e.hp)}${e.angry ? "怒" : ""}`).join(" ") || "全滅";
      const low = s.allies.filter((a) => !a.dead).reduce((m, a) => (a.hp / a.max < m.hp / m.max ? a : m), s.allies[0]);
      const dead = s.allies.filter((a) => a.dead).map((a) => a.name);
      out.push(`${j + 1}.${t ? formatTurn(t) : ""}`);
      out.push(`   → 敵：${left}｜我方最低 ${low.name} ${W(low.hp)}/${W(low.max)}${dead.length ? "｜倒下：" + dead.join("、") : ""}`);
    });
  });
  if (result.warnings.length) out.push("", "注意：", ...result.warnings.map((w) => "・" + w));
  return out.join("\n");
}

export function logText(result) {
  return result.log.map((l) => l.msg).join("\n");
}
