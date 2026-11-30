// 把維基的潛能／潛在結晶說明文字轉成模擬器的效果（fx）。
// 認不出來的就回傳 applied:false，畫面上顯示「只顯示、未套用」，不會悄悄略過。
// isL：傳奇型態頁的潛能（只在 L 中有效）→ 能力值改成 lSelfStat／lTeamStat。

const ATTRS = "火|水|雷|光|闇";
const NOOP = [/問題類型屬性提昇/, /心眼/, /較容易出現/];
const IMMUNE = [
  [/消除技能充填/, "skillDischarge"], [/毒/, "poison"], [/屬性弱化/, "attrWeaken"],
  [/特殊技能封印/, "ssSeal"], [/答題技能封印/, "asSeal"], [/死亡秒針/, "deathTimer"],
];

export function parsePotential(raw, { isL = false } = {}) {
  const text = raw.replace(/\s+/g, "");
  // 冒號後面才是效果說明（前面是名稱）
  const desc = text.includes("：") ? text.slice(text.indexOf("：") + 1) : text;
  if (/^傳奇型態時/.test(desc)) isL = true; // 例：煌眼「傳奇型態時隊友的攻擊力上升100點」
  const fx = [];
  const label = [];
  let m;

  if ((m = desc.match(/傷害變為([\d.]+)倍，並減少(\d+)點HP/))) { fx.push({ type: "dmgMult", value: Number(m[1]), hp: -Number(m[2]) }); label.push(`傷害×${m[1]}、HP−${m[2]}`); }
  if ((m = desc.match(/縮短首次發動特殊技能回合數(\d+)回合/))) { fx.push({ type: "quickSkill", value: Number(m[1]) }); label.push(`首次 SS −${m[1]}`); }
  if ((m = desc.match(/減輕(\d+)%全屬性傷害/))) { fx.push({ type: "dmgTakenMult", value: 1 - Number(m[1]) / 100 }); label.push(`受傷 −${m[1]}%`); }
  if ((m = desc.match(/連鎖數加(\d+)/))) { fx.push({ type: "chainStart", value: Number(m[1]) }); label.push(`開場連鎖 +${m[1]}`); }
  if ((m = desc.match(/HP與攻擊力的值對調/))) { fx.push({ type: "swapHpAtk" }); label.push("HP／攻擊互換"); }
  if ((m = desc.match(/^減少(\d+)HP/))) { fx.push({ type: "selfStat", hp: -Number(m[1]) }); label.push(`自己 HP −${m[1]}`); }
  if ((m = desc.match(/賦予裝備的精靈中毒效果（效果值：(\d+)/))) { fx.push({ type: "selfPoison", value: Number(m[1]) }); label.push(`自己中毒 ${m[1]}／回合`); }
  // 秘技結晶：特殊技能「大魔術」的效果值上升400點（依 SS 類型加成，可能有多個類型）
  for (const s of desc.matchAll(/特殊技能((?:「[^」]+」、?)+)的(?:初期傷害)?效果值(?:和持續傷害效果值)?上升(\d+)點/g)) {
    const skills = [...s[1].matchAll(/「([^」]+)」/g)].map((x) => x[1]);
    fx.push({ type: "ssBoost", skills, value: Number(s[2]) });
    label.push(`SS「${skills.join("、")}」效果值 +${s[2]}`);
  }
  if ((m = desc.match(/(火|水|雷|光|闇)屬性問題類型較容易出現(?:（效果值：([\d０-９]+)）)?/))) { const v = m[2] ? Number(m[2].replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248))) : 1; fx.push({ type: "panelBias", attr: m[1], value: v }); label.push(`${m[1]}屬性題較易出現（${v}）`); }
  // 爆擊：selfCrit＝自己答題攻擊的爆擊率（%，與盤面／強化相加）；lCrit＝進 L 時給自己 N 回合爆擊率。「極低機率」沒數字不套用
  if ((m = desc.match(/^有(\d+)[%％]的機率發動爆擊/))) { fx.push({ type: "selfCrit", value: Number(m[1]) }); label.push(`自己爆擊率 +${m[1]}%`); }
  if ((m = desc.match(/^傳奇型態時(?:僅自己)?(?:必定爆擊(\d+)回合|有(\d+)[%％]的機率發動爆擊(\d+)回合)/))) { const p = m[1] ? 100 : Number(m[2]), t = Number(m[1] || m[3]); fx.push({ type: "lCrit", p, turns: t }); label.push(`進 L 時爆擊率 ${p}%（${t} 回合）`); }
  if (/候補清單/.test(desc)) { fx.push({ type: "swapToHelper" }); label.push("換上幫手"); }
  if ((m = desc.match(/給予敵方全體(火|水|雷|光|闇)屬性固定傷害（效果值：(\d+)萬）/)) && /傳奇型態發動時/.test(desc)) {
    fx.push({ type: "onLEnter", fx: [{ type: "fixedDamage", value: Number(m[2]) * 1e4, attr: m[1], pierceIronwall: /貫穿鐵壁/.test(desc) }] });
    label.push(`進 L 時敵全體${m[1]}屬 ${m[2]}萬${/貫穿鐵壁/.test(desc) ? "（貫穿鐵壁）" : ""}`);
  }

  // 能力值：隊友（屬性／複屬性／全體）或自己
  const statRe = new RegExp(`(?:(主屬性為|複屬性為)?(${ATTRS})屬性的?)?(全體)?(擁有複屬性之)?隊友的?(攻擊力和HP|攻擊力＆HP|攻擊力&HP|攻擊力|HP)上升(\\d+)點`, "g");
  let team = false;
  for (const s of desc.matchAll(statRe)) {
    team = true;
    const [, which, attr, , sub, stat, v] = s;
    const filter = sub ? { sub: true } : attr ? (which === "複屬性為" ? { subAttr: attr } : which === "主屬性為" ? { mainAttr: attr } : { attr }) : undefined;
    const bonus = desc.match(/屬性數有?5個時又再上升(\d+)點/);
    const need5 = /屬性數(為|有)?5(個|種)時[^又]*上升/.test(desc) && !bonus;
    for (const st of /攻擊力/.test(stat) && /HP/.test(stat) ? ["atk", "hp"] : [/攻擊力/.test(stat) ? "atk" : "hp"]) {
      const f = { type: isL ? "lTeamStat" : "teamStat", stat: st, value: Number(v), ...(filter ? { filter } : {}) };
      if (bonus) f.bonusAt5 = Number(bonus[1]);
      if (need5) f.needAttrs = 5;
      fx.push(f);
    }
    label.push(`${sub ? "複屬性" : attr ? (which || "") + attr + "屬" : "全體"}隊友 ${stat.replace("攻擊力", "攻擊")} +${v}${bonus ? `（5 屬性再 +${bonus[1]}）` : ""}${need5 ? "（5 屬性時）" : ""}${isL ? "（L 中）" : ""}`);
  }
  if (!team && !fx.some((f) => f.type === "dmgMult")) {
    for (const s of desc.matchAll(/(攻擊力|HP)上升(\d+)點/g)) {
      fx.push({ type: isL ? "lSelfStat" : "selfStat", stat: s[1] === "HP" ? "hp" : "atk", value: Number(s[2]), ...(isL ? {} : s[1] === "HP" ? { hp: Number(s[2]) } : { atk: Number(s[2]) }) });
      label.push(`自己 ${s[1].replace("攻擊力", "攻擊")} +${s[2]}${isL ? "（L 中）" : ""}`);
    }
    for (const s of desc.matchAll(/(攻擊力|HP)(減少|下降)(\d+)點/g)) {
      fx.push({ type: "selfStat", ...(s[1] === "HP" ? { hp: -Number(s[3]) } : { atk: -Number(s[3]) }) });
      label.push(`自己 ${s[1].replace("攻擊力", "攻擊")} −${s[3]}`);
    }
  }
  if (/使敵方技能的.*失效/.test(desc)) {
    const what = IMMUNE.filter(([re]) => re.test(desc)).map(([, k]) => k);
    fx.push({ type: "immune", what: what.length ? what : ["other"] });
    label.push("免疫：" + desc.replace(/^.*使敵方技能的/, "").replace(/失效.*$/, ""));
  }
  // 有沒模擬的條件（種族、技能型態、機率、回合後…）→ 部分套用
  const partial = /種族|型態，|技能型態|機率|回合後|若裝備|裝備此結晶之精靈若/.test(desc.replace(/^(傳奇型態時(僅自己)?)?有\d+[%％]的機率發動爆擊/, ""));
  if (/種族的全體隊友/.test(desc)) return { text: raw, fx: [], applied: false, label: "未套用（種族條件）" };
  if (fx.length) return { text: raw, fx, applied: partial ? "partial" : true, label: label.join("；") + (partial ? "（條件部分未模擬）" : "") };
  if (NOOP.some((re) => re.test(text))) return { text: raw, fx: [], applied: true, label: "不影響模擬" };
  return { text: raw, fx: [], applied: false, label: "未套用（只顯示）" };
}

// 維基「傳奇型態條件」文字 → lCondition
export function parseLCondition(text) {
  const conds = [];
  let m;
  if ((m = text.match(/正確答題(\d+)次/))) conds.push({ type: "answers", n: Number(m[1]) });
  if ((m = text.match(/連鎖數達(\d+)次以上/))) conds.push({ type: "chain", n: Number(m[1]) });
  if ((m = text.match(/正確回答(\d+)色以上/))) conds.push({ type: "colorsAnswered", n: Number(m[1]) });
  if (!conds.length) return null;
  return conds.length === 1 ? conds[0] : { any: conds };
}
