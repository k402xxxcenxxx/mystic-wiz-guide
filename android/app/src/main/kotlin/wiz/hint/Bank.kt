package wiz.hint

import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.Normalizer
import kotlin.math.sqrt

/** The question bank: the wiki's quiz pages (text under CC BY-SA, nekowiz.fandom.com/zh) + the answers learned while playing, here (Notes) and on the PC. Same rules as tools/autoplay/quiz.py. */
class Bank(private val dir: File) {
    /** wrong = the answer the game proved wrong for this question; mine = from the list on this phone. */
    class Hit(val score: Double, val answer: String, val question: String, val wrong: String?, val mine: Boolean)

    private class Data(val q: List<String>, val seg: List<List<String>>, val a: List<String>, val index: Map<Int, IntArray>, val wrong: Map<Int, String>, val mine: Int)
    @Volatile private var data = Data(emptyList(), emptyList(), emptyList(), emptyMap(), emptyMap(), 0)
    val size get() = data.q.size

    @Synchronized fun load() {
        val q = ArrayList<String>(); val seg = ArrayList<List<String>>(); val a = ArrayList<String>(); val wrong = HashMap<Int, String>(); var mine = 0  // the first rows are the ones kept on this phone
        fun add(question: String, answer: String) { q += fold(question); seg += segments(question); a += answer }
        for (name in listOf(MINE, LEARNED)) File(dir, name).takeIf { it.exists() }?.forEachLine { l ->
            val o = runCatching { JSONObject(l) }.getOrNull() ?: return@forEachLine
            (o.opt("a") as? String)?.let { (o.opt("not") as? String)?.let { w -> wrong[q.size] = w }; add(o.getString("q"), it); if (name == MINE) mine++ }  // a list = pick several of six: not supported
        }
        for ((kind, at) in KINDS) dir.listFiles { f -> f.name.startsWith("$kind-") && !f.name.endsWith(".new") }?.sortedBy { it.name.substringAfter('-').toInt() }?.forEach { f ->
            f.useLines { ls -> ls.drop(1).forEach { l ->
                val c = l.split('|')
                if (c.size > at + 1 && c[0].isNotEmpty() && c[0].all { it in '0'..'9' } && !(kind == "每日" && c.drop(3).any { it.isNotBlank() })) add(c[at], c[at + 1])  // 每日 rows with a picture ask about the picture
            } }
        }
        val index = HashMap<Int, IntArray>(); val n = HashMap<Int, Int>()
        q.forEachIndexed { j, s -> for (g in grams(s)) {
            val k = n[g] ?: 0; var p = index[g] ?: IntArray(4); if (k == p.size) p = p.copyOf(k * 2); p[k] = j; index[g] = p; n[g] = k + 1
        } }
        for ((g, k) in n) index[g] = index[g]!!.copyOf(k)
        data = Data(q, seg, a, index, wrong, mine)
    }

    /** Best first: n of them, and all that may be the same question (「選項中,哪個字是食物?」 is many). */
    fun lookup(question: String, n: Int = 5): List<Hit> {
        Calc.answers(question).takeIf { it.isNotEmpty() }?.let { c -> return c.map { Hit(1.0, it, CALC, null, false) } }
        val d = data; val s = fold(question); val seg = segments(question); val c = DoubleArray(d.q.size)
        for (g in grams(s)) { val p = d.index[g] ?: continue; val w = 1 / sqrt(1.0 + p.size); for (j in p) c[j] += w }
        val seen = c.indices.filter { c[it] > 0 }.sortedByDescending { c[it] }.take(60)
        return seen.map { val r = ratio(d.q[it], s); Hit(if (r > 0.79 && r < 1 && differs(s, seg, d.q[it], d.seg[it])) 0.79 else r, d.a[it], d.q[it], d.wrong[it], it < d.mine) }.sortedWith(compareBy({ -it.score }, { it.wrong == null })).filterIndexed { i, h -> i < n || h.score >= 0.8 }
    }

    /** Many questions are the same but for the quoted word (「埃」這個字怎麼唸?) or a 不: then they ask something else. */
    private fun differs(q: String, a: List<String>, bank: String, b: List<String>) = q.count { it in "不非無沒" } != bank.count { it in "不非無沒" } ||
        a.size == b.size && a.indices.any { ratio(b[it], a[it]) < if ((a[it] + b[it]).all { c -> c in 'a'..'z' || c in '0'..'9' }) 0.9 else 0.51 }

    /** Would this question still get this answer without the list on this phone? */
    fun has(q: String, a: String) = lookup(q, 40).firstOrNull { !it.mine }.let { it != null && it.score >= 0.8 && key(it.answer) == key(a) }

    /** Ask the wiki which pages changed since last time and fetch only those. Returns how many were fetched. */
    fun update(progress: (String) -> Unit): Int {
        dir.mkdirs()
        val count = pages(KINDS.keys.map { "模板:題庫/$it" }, true).associate { (t, _, text) -> t.substringAfterLast('/') to text!!.trim().toInt() }
        val want = KINDS.keys.flatMap { k -> (1..(count.getValue(k) + 499) / 500).map { "模板:題庫/$k/$it" } }
        val old = want.chunked(50).flatMap { pages(it, false) }.filter { (t, rev, _) -> file(t).takeIf { it.exists() }?.useLines { it.first() } != rev }.map { it.first }
        var done = 0
        for (part in old.chunked(10)) {
            progress("下載題庫 $done/${old.size} 頁")
            for ((t, rev, text) in pages(part, true)) write(file(t), "$rev\n$text")
            done += part.size
        }
        write(File(dir, LEARNED), get(LEARNED_URL))
        return done
    }

    private fun file(title: String) = title.split('/').let { File(dir, "${it[1]}-${it[2]}") }

    /** (title, revision, text) of the pages that exist. */
    private fun pages(titles: List<String>, text: Boolean): List<Triple<String, String, String?>> {
        val p = JSONObject(get("$API?action=query&prop=revisions&format=json&formatversion=2&rvslots=main&rvprop=ids${if (text) "%7Ccontent" else ""}&titles=" + URLEncoder.encode(titles.joinToString("|"), "UTF-8"))).getJSONObject("query").getJSONArray("pages")
        return (0 until p.length()).map(p::getJSONObject).filter { it.has("revisions") }.map {
            val r = it.getJSONArray("revisions").getJSONObject(0)
            Triple(it.getString("title"), r.getLong("revid").toString(), if (text) r.getJSONObject("slots").getJSONObject("main").getString("content") else null)
        }
    }

    private fun get(url: String): String {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 10000; c.readTimeout = 20000; c.setRequestProperty("User-Agent", "wiz-hint/0.5")
        try { check(c.responseCode == 200) { "伺服器回應 ${c.responseCode}" }; return c.inputStream.bufferedReader().readText() } finally { c.disconnect() }
    }

    companion object {
        private const val API = "https://nekowiz.fandom.com/zh/api.php"
        private const val LEARNED = "learned.jsonl"
        private const val LEARNED_URL = "https://raw.githubusercontent.com/k402xxxcenxxx/mystic-wiz-guide/main/tools/autoplay/quiz-learned.jsonl"
        const val CALC = "calc"
        const val MINE = "mine.jsonl"
        private val KINDS = mapOf("四選一" to 2, "每日" to 1)  // column of the question; the answer is the next one

        /** Written under another name first, so that a broken download never spoils the page kept from last time. */
        fun write(f: File, text: String) { val t = File(f.path + ".new"); t.writeText(text); check(t.renameTo(f)) }

        fun norm(s: String) = Normalizer.normalize(s, Normalizer.Form.NFKC).filter { it.isLetterOrDigit() || it.isSurrogate() }.lowercase()
        /** Characters OCR takes for one another: every group counts as its first one when questions are compared. Same list as in quiz.py. */
        private const val ALIKE = "間問閉|麼度麽什|產産|棒榛椿捧|氣氟氰氛|者老考|請講諺譴議諮清请|嬤嬷|傳傅博|力カ|載载|項頂須領|義養|較较教蛟|守宁|關開閱|灣湾|妻麦|黑果黒|茲兹|成戍戌|一ー|騾驟|記紀|將将|真頁|東束|孔乳|酒洒|內内|何伺|戰戦戳|接技|理埋|速連達|涎延|數敦|值偵|減滅|壞壊懷|場揚|盜盗|鶴鹤|漫浸|千干|猴候侯|護讓|烏鳥島|樣様|那邦|現现|境竟|藉籍|天夭|葷第革|春奉|宣宜|板扳|組组|徵黴傲|農震|土士|永承|政攻|住佳|城械|週遇|輪輸|宮宫|構横造|素索|損捐|顆颗|星呈|推准|情倩|約豹|賜腸|撰撲|帶带|虛虚|蛾娥|蟲轟|患惠|狀状|質貿|殼穀|雞雛雖雅|肌肥|躁噪|罪罰|美关|己已|銷鎖|未末|構构"
        private val alike = ALIKE.split('|').flatMap { g -> g.drop(1).map { it to g[0] } }.toMap()
        private fun fold(s: String) = norm(s).map { alike[it] ?: it }.joinToString("")
        private val QUOTED = Regex("[「『《【]([^「『《【」』》】]*)[」』》】]")
        private fun segments(q: String) = QUOTED.findAll(q).map { fold(it.groupValues[1]) }.filter { it.isNotEmpty() }.toList()
        /** For comparing answers: some are nothing but a sign (○). */
        fun key(s: String) = norm(s).ifEmpty { s }
        private fun grams(s: String) = (0 until s.length - 1).mapTo(HashSet()) { (s[it].code shl 16) or s[it + 1].code }

        /** difflib.SequenceMatcher(None, a, b, autojunk=False).ratio() */
        fun ratio(a: String, b: String): Double {
            fun match(a0: Int, a1: Int, b0: Int, b1: Int): Int {
                if (a0 >= a1 || b0 >= b1) return 0
                var best = 0; var bi = 0; var bj = 0; var prev = IntArray(b1 - b0 + 1)
                for (i in a0 until a1) {
                    val now = IntArray(b1 - b0 + 1)
                    for (j in b0 until b1) if (a[i] == b[j]) { val k = prev[j - b0] + 1; now[j - b0 + 1] = k; if (k > best) { best = k; bi = i - k + 1; bj = j - k + 1 } }
                    prev = now
                }
                return if (best == 0) 0 else best + match(a0, bi, b0, bj) + match(bi + best, a1, bj + best, b1)
            }
            return if (a.isEmpty() && b.isEmpty()) 1.0 else 2.0 * match(0, a.length, 0, b.length) / (a.length + b.length)
        }
    }
}
