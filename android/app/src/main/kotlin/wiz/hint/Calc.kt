package wiz.hint

import java.text.Normalizer
import kotlin.math.abs

/** 計算 questions: 7－4＋3＝□, 5 □ 10＝50, 33÷4＝8餘□, 「3X＋2＝17」。X是多少? Same rules as tools/autoplay/calc.py. */
object Calc {
    private val SAME = mapOf('-' to "一—–−ー亠‐―─", '+' to "十", 'x' to "✕×XⅩ乂✖", '□' to "囗口ロ", '0' to "Oo〇", '1' to "lI|", '8' to "B", '/' to "÷:").flatMap { (to, from) -> from.map { it to to } }.toMap()

    /** Numbers, + - * / and ( ). Throws on anything else. */
    private class Parser(val s: String) {
        var p = 0
        fun atom(): Double {
            if (s[p] == '-') { p++; return -atom() }
            if (s[p] == '(') { p++; val v = add(); require(s[p++] == ')'); return v }
            val q = p; while (p < s.length && s[p] in '0'..'9') p++
            return s.substring(q, p).toDouble()
        }
        fun mul(): Double { var v = atom(); while (p < s.length && s[p] in "*/") v = if (s[p++] == '*') v * atom() else v / atom(); return v }
        fun add(): Double { var v = mul(); while (p < s.length && s[p] in "+-") v = if (s[p++] == '+') v + mul() else v - mul(); return v }
    }

    fun value(s: String): Double? = runCatching { val x = Parser(s); x.add().takeIf { x.p == s.length && it.isFinite() } }.getOrNull()

    private fun same(a: Double?, b: Double?) = a != null && b != null && abs(a - b) < 1e-6

    /** All answers a formula may have, none for other questions. OCR takes ÷ for + or -, and loses boxes and minus signs: every reading is tried, the options tell which was right. */
    fun answers(q: String): List<String> {
        var s = Normalizer.normalize(q, Normalizer.Form.NFKC).map { SAME[it] ?: it }.joinToString("").replace(Regex("=+"), "=").trim().replace(Regex("""\s*([-+x/()=])\s*"""), "$1")
        val x = Regex("x?是多少").find(s); if (x != null) s = s.substring(0, x.range.first).replace(Regex("""[「」。.,\s]"""), "")
        Regex("""(\d{1,6})[-+/](\d{1,6})=(\d{1,6})\s*[餘余].*""").matchEntire(s)?.let { val (a, b, c) = it.destructured.toList().map(String::toInt); val r = a.toLong() - b.toLong() * c; return if (r in 0 until b) listOf("$r") else emptyList() }
        if (x == null) Regex("""([-(\d)]+?)\s*[□T\s]\s*([-(\d)]+)=(-?\d{1,9})""").matchEntire(s)?.let { val (a, b, c) = it.destructured; return listOf("+" to "+", "-" to "-", "×" to "*", "÷" to "/").filter { (_, o) -> same(value(a + o + b), c.toDouble()) }.map { o -> o.first } }
        s = if (x != null) s.replace(Regex("""(?<=[\dx)])x(?=[\d(])"""), "*").replace(Regex("""(?<=\d)x"""), "*x").replace('x', '□') else s.replace(Regex("=[0D□]?$"), "=□").replace('x', '*')
        if (s.count { it == '□' } != 1 || s.startsWith("□=") || !Regex("""[-\d+*/()□]+=[-\d+*/()□]+""").matches(s)) return emptyList()
        var all = listOf("")
        for (m in Regex("""\(\d+\)|.""").findAll(s)) {
            val t = m.value; val i = m.range.first
            val ways = if (t.length > 1) listOf(t, "(-" + t.drop(1)) else if (t in "+-" && '/' !in s && i > 0 && (s[i - 1] in '0'..'9' || s[i - 1] in ")□")) listOf(t, "/") else listOf(t)
            all = all.flatMap { a -> ways.map { a + it } }.take(64)
        }
        return all.mapNotNull { f ->
            val (l, r) = f.split('=')
            (if (r == "□") listOf(value(l)) else (-99..99).filter { v -> same(value(l.replace("□", "($v)")), value(r)) }.map { it.toDouble() }).filterNotNull().filter { it % 1.0 == 0.0 && abs(it) < 1e9 }.singleOrNull()?.let { "${it.toInt()}" }
        }.distinct()
    }
}
