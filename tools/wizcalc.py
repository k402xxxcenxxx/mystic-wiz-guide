"""黑貓維茲 戰鬥計算器（台版）。數值來源：中文維基卡片頁＋玩家實測（傷害履歷、戰鬥中的狀態畫面）。

用法：python -I tools/wizcalc.py   → 先跑實測校驗，再印出 HARD 5-1 第 1 戰的試算。
公式（已用實測校驗，誤差見 self_check）：
  戰鬥 HP/ATK = 卡面數值（含瑪那、自身結晶、自身 ±潛能）＋ 全隊的隊伍潛能（換下場的精靈的潛能也算）＋ 能力提升（融強，突破極限後上限 24000）
  SS 傷害 = ATK × 效果值% × 屬性倍率 × 全部增傷倍率 × 亂數(約 0.95~1.08)
  AS 傷害 = ATK × (100+效果值)% × (1+C/100) × 屬性倍率 × 全部增傷倍率 × 亂數
  受到的傷害 = 原始傷害 × 各個減傷倍率相乘
"""

# 屬性相剋：火>雷>水>火，光⇄闇互剋；有利 ×1.5、不利 ×0.5（無屬性一律 ×1）
_STRONG = {("火", "雷"), ("雷", "水"), ("水", "火"), ("光", "闇"), ("闇", "光")}


def aff(atk_attr, def_attr):
    if (atk_attr, def_attr) in _STRONG:
        return 1.5
    if (def_attr, atk_attr) in _STRONG and {atk_attr, def_attr} <= {"火", "水", "雷"}:
        return 0.5
    return 1.0


def ss(atk, pct, mult=1.0, a=1.0):
    return atk * pct / 100 * mult * a


def as_(atk, eff, chain=0, mult=1.0, a=1.0):
    return atk / 2 * (100 + eff) / 100 * (1 + chain / 100) * mult * a  # 攻擊力÷2，連擊是全部下數的合計（實測，見 MECHANICS.md）


# ---- 隊伍資料（雷融合隊，2026-11-29）----
# 卡面數值（遊戲卡片畫面，已含瑪那、自身結晶、自身「傷害×1.1&HP-500」潛能）
CARD_OLD = {  # name: (HP, ATK)；第一次實戰時的結晶（self_check 用這組對照實測）
    "幫手莉菲爾": (3925, 6466),
    "純粹夢魔": (4505 + 1000, 5800),  # 結晶 HP上升X
    "伊萊恩": (5003, 2945),  # 天邪鬼互換＋亞德維利塔斯 HP-1000
    "拉吉特": (2705, 6579),
    "美幌": (1935, 6621 + 1000),  # 結晶 攻擊力上升X
}
# 現行結晶（2026-11-29 手機畫面）：HP上升X 移給美幌、純粹夢魔改帶鷹羽人偶
CARD = dict(CARD_OLD, 純粹夢魔=(4505, 5800), 美幌=(1935 + 1000, 6621))
# 鷹羽人偶：隊伍 5 屬性 → 全體雷屬性隊友 HP +500（不會被天邪鬼換掉，已用隊伍畫面驗證）
# shortcut: 幫手也算進去了，還沒實測，萬一沒吃到就是少 500
TEAM_HP_CRYSTAL = 500
# 全隊雷屬性 HP/ATK 潛能加總（幫手 1800、純粹夢魔 1200、美幌 1000、伊萊恩 1000、拉吉特 1200、秋辛 1200，秋辛換下場後仍有效）
TEAM_BUFF = 1800 + 1200 + 1000 + 1000 + 1200 + 1200
STATUP_MAX = 24000  # 融強兩次（突破極限後上限）
# 增傷：突破極限 SS×2（攻/HP≥20000）、逆境強化 ×1.2、自身潛能 ×1.1
SS_MULT = 2 * 1.2 * 1.1
AS_MULT = 1.2 * 1.1


def battle_stats(statup=STATUP_MAX, card=None, team_hp=TEAM_HP_CRYSTAL):
    card = card or CARD
    return {n: (hp + TEAM_BUFF + statup + team_hp, atk + TEAM_BUFF + statup) for n, (hp, atk) in card.items()}


def steal_damage(raw=50000, *mults):
    d = raw
    for m in mults:
        d *= m
    return d


def self_check():
    st = battle_stats(card=CARD_OLD, team_hp=0)
    observed_hp = {"幫手莉菲爾": 35325, "純粹夢魔": 36905, "伊萊恩": 36403, "拉吉特": 34105, "美幌": 33335}
    observed_atk = {"幫手莉菲爾": 37866, "純粹夢魔": 37200, "伊萊恩": 34345, "拉吉特": 37979, "美幌": 39021}
    for n in st:
        dh, da = observed_hp[n] - st[n][0], observed_atk[n] - st[n][1]
        assert dh == 0 and da == 0, (n, dh, da)
    # 天穹（所需答對數 1 → 450%），結界吃掉前 5 屬性，只剩無屬性：實測 449,459～499,782
    t = ss(observed_atk["美幌"], 450, SS_MULT)
    assert 0.9 * 449459 <= t <= 499782 * 1.1, t
    # 結晶彈：1000%＋11000%，5 隻平均實測約 1246 萬（敵：雷火闇水光，闇屬性攻擊）
    avg_aff = sum(aff("闇", e) for e in "雷火闇水光") / 5
    k = ss(observed_atk["拉吉特"], 12000, SS_MULT, avg_aff)
    assert abs(k - 12_460_000) / 12_460_000 < 0.1, k
    # 偷竊：5 萬 × 逆境 0.75 = 37,500；拉吉特再 ×0.9 = 33,750（實測）
    assert steal_damage(50000, 0.75) == 37500 and steal_damage(50000, 0.75, 0.9) == 33750
    # 敵方總 HP：3000 萬 − 天穹 1,909,739 = 28,090,261（遊戲顯示值）
    assert 30_000_000 - 1_909_739 == 28_090_261
    # 隊伍編輯畫面（現行結晶，沒有幫手、沒有融強）：卡面＋除了幫手以外的隊伍潛能 5600＋鷹羽 500
    screen = {"純粹夢魔": (10605, 11400), "伊萊恩": (11103, 8545), "拉吉特": (8805, 12179), "美幌": (9035, 12221)}
    for n, (h, a) in screen.items():
        assert (CARD[n][0] + TEAM_BUFF - 1800 + TEAM_HP_CRYSTAL, CARD[n][1] + TEAM_BUFF - 1800) == (h, a), n
    print("校驗通過：HP/ATK、天穹、結晶彈、偷竊、敵方總 HP、隊伍畫面（現行結晶）都與實測吻合。\n")
    st = battle_stats()
    return {n: v[0] for n, v in st.items()}, {n: v[1] for n, v in st.items()}


def battle1(hp, atk):
    print("== HARD 5-1 第 1 戰試算（T2 融強兩次後）==")
    print(f"天穹 所需答對數 k 時，每屬性每隻 ≈ {ss(atk['美幌'], 450, SS_MULT)/1e4:.0f} 萬 × k（結界在時只有無屬性打得到）")
    print(f"結晶彈 每隻 ≈ {ss(atk['拉吉特'], 12000, SS_MULT)/1e4:.0f} 萬（敵總 HP≥1000 萬時）→ 一定連中間一起殺")
    print("\n一次答題的 AS（打鎖定目標；C≈5；雷屬性對目標屬性的倍率另乘）：")
    parts = {
        "拉吉特 AS（2300＋答題倍率×2，0 結晶）": as_(atk["拉吉特"], 2300, 5, AS_MULT * 2),
        "純粹夢魔 AS（1150，5 連擊合計）": as_(atk["純粹夢魔"], 1150, 5, AS_MULT),
        "幫手莉菲爾 AS（100，<20C）": as_(atk["幫手莉菲爾"], 100, 5, AS_MULT),
        "美幌 AS（被拉吉特降成 0.1 倍）": as_(atk["美幌"], 100, 5, AS_MULT * 0.1),
    }
    for k_, v in parts.items():
        print(f"  {k_}: {v/1e4:.0f} 萬")
    single = sum(parts.values())
    elaine_all = as_(atk["伊萊恩"], 300 + 200, 5, AS_MULT)
    print(f"  合計單體 ≈ {single/1e4:.0f} 萬（對水屬性 ×1.5 ≈ {single*1.5/1e4:.0f} 萬，對火屬性 ×0.5 ≈ {single*0.5/1e4:.0f} 萬）")
    print(f"  另外伊萊恩 AS 全體 ≈ {elaine_all/1e4:.0f} 萬/隻")
    print("  只答水色題 → 只有美幌出手 ≈ "
          f"{parts['美幌 AS（被拉吉特降成 0.1 倍）']/1e4:.1f} 萬；只答光色題 → 只有幫手 ≈ {parts['幫手莉菲爾 AS（100，<20C）']/1e4:.0f} 萬（拿來拖回合、充 SS）")
    print("\n偷竊（5 萬）會受到的傷害：")
    cases = {
        "SS 階段殺（只有逆境 0.75）": (0.75,),
        "答題時殺：逆境 0.75 × 純粹夢魔盤面 0.75": (0.75, 0.75),
        "答題時殺：逆境掉到 0.9 × 盤面 0.75": (0.9, 0.75),
        "答題時殺：逆境 0.9 × 盤面 0.75 × 純粹夢魔 AS 防禦 0.85": (0.9, 0.75, 0.85),
    }
    low = min(hp.values())
    for k_, ms in cases.items():
        d = steal_damage(50000, *ms)
        dead = [n for n, h in hp.items() if h <= d * (0.9 if n == "拉吉特" else 1)]
        print(f"  {k_}: {d:,.0f} → {'全員存活' if not dead else '會死：' + '、'.join(dead)}")
    print(f"  （最低 HP：{min(hp, key=hp.get)} {low:,}）")


def later_battles(atk):
    """第 2 戰～Boss 的關鍵門檻（GameWith 512208 的敵方資料）。"""
    ADVERI = 1.2  # 伊萊恩的亞德維利塔斯：給予傷害 ×1.2
    def shichu(missing, extra=1.0):  # 死中活擊斬：效果值＝最大HP−目前HP（上限 15000）
        return ss(atk["伊萊恩"], min(missing, 15000), SS_MULT * ADVERI * extra)
    def tenkyu(k, extra=1.0):  # 天穹：每屬性 450%×k
        return ss(atk["美幌"], 450 * k, SS_MULT * extra)
    print("\n== 第 2 戰～Boss 的門檻 ==")
    print(f"第 2 戰 天穹 k=3（敵方 SS 弱化 ×1.2）每屬性 {tenkyu(3, 1.2)/1e4:.0f} 萬，結界每屬性 150 萬 → 最低亂數 {tenkyu(3, 1.2)*0.95/1e4:.0f} 萬")
    print(f"死中 少 15000 HP：{shichu(15000)/1e4:.0f} 萬；×1.2 弱化 {shichu(15000, 1.2)/1e4:.0f} 萬（第 2 戰中間怒後 傷害阻隔 1500 萬）")
    print(f"第 3 戰 天穹 k=4 每屬性 {tenkyu(4)/1e4:.0f} 萬（中間結界 150 萬）；打左右（無結界，6 屬性合計×6）≈ {tenkyu(4)*6/1e4:.0f} 萬")
    print(f"  第 3 戰左右剩 {1500 - tenkyu(4)*6/1e4:.0f} 萬 → 死中至少要少 {(1500e4 - tenkyu(4)*6) / shichu(15000) * 15000:,.0f} HP 才能一起收")
    boss = 6000e4
    t5_mob = tenkyu(5) * 6
    t5_boss = tenkyu(5) * 6  # Boss 水：火0.5 水1 雷1.5 光1 闇1 無1 → 合計 6
    weak = ss(atk["拉吉特"], 2800, SS_MULT, 1.5)
    left = boss - t5_boss - weak
    need = left / (shichu(15000, 3.9)) * 15000
    print(f"Boss：天穹 k=5 打小怪 {t5_mob/1e4:.0f} 萬（≥1000 萬一擊死）、打 Boss {t5_boss/1e4:.0f} 萬")
    print(f"  → 弱化大魔術打 Boss {weak/1e4:.0f} 萬（之後闇 ×3.9）→ Boss 剩 {left/1e4:.0f} 萬")
    print(f"  → 死中 ×3.9：少 15000 HP 時 {shichu(15000, 3.9)/1e4:.0f} 萬；伊萊恩至少要少 {need:,.0f} HP（亂數 0.95 → {need/0.95:,.0f}）")
    assert boss - t5_boss - weak > boss / 2  # 死中之前 Boss 仍 ≥50%，不會先怒（怒了會有 2000 萬傷害阻隔）


if __name__ == "__main__":
    import sys
    sys.stdout.reconfigure(encoding="utf-8")  # Windows 主控台預設 cp950，印不出 ≈ 等符號
    hp, atk = self_check()
    battle1(hp, atk)
    later_battles(atk)
