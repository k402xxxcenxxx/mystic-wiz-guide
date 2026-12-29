package wiz.hint

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.util.Base64
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions
import java.text.Normalizer
import java.util.Locale
import java.util.zip.Inflater
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/** Finds a four-choice question in a picture 900 pixels wide and picks the option that looks like the bank's answer. Port of tools/autoplay/quiz.py. */
class Reader(private val bank: Bank) {
    /** Dark-on-light picture as ink strength 0..255. */
    class Ink(val w: Int, val h: Int, val p: FloatArray)

    /** answer = the bank's answer that led to pick; pick = option 0-3 or null; known = sure enough to trust. */
    class Answer(val question: String, val hit: Double, val answer: String?, val pick: Int?, val sure: Double) { val known get() = pick != null && hit >= 0.8 && sure >= 0.5 }

    private val ocr = TextRecognition.getClient(ChineseTextRecognizerOptions.Builder().build())

    /** Centres of the four option buttons, or null when this is not a question. Phones are taller than the 900x1600 the game was measured on: try every height. */
    fun options(im: Bitmap): IntArray? {
        if (im.width != 900 || im.height < 1600) return null
        val px = IntArray(40 * im.height); im.getPixels(px, 0, 40, 175, 0, 40, im.height)
        val a = FloatArray(im.height) { y -> var s = 0f; for (x in 0 until 40) s += luma(px[y * 40 + x]); s / 40 }
        fun low(y0: Int, y1: Int): Float { var m = 255f; for (y in y0 until min(y1, a.size)) m = min(m, a[y]); return m }
        val spare = im.height - 1600
        for (ys in ROWS) {
            val on = (0..spare).filter { o -> ys.all { y -> low(o + y - 38, o + y + 39) > 235 && low(o + y - 66, o + y - 40) < 215 && low(o + y + 40, o + y + 66) < 215 } }
            if (on.isNotEmpty()) return IntArray(4) { ys[it] + on[on.size / 2] }
        }
        return null
    }

    /** The four option texts, or null while one is still empty. */
    fun inks(im: Bitmap, ys: IntArray): List<Ink>? = ys.map { ink(im, 160, it - 34, 640, 68) ?: return null }

    /** look = 0, 1, 2: every look at the same question reads it in another way, a still picture would give the same mistake again. */
    fun read(im: Bitmap, ys: IntArray, inks: List<Ink>, look: Int = 0): Answer {
        val q = question(im, ys[0], look); val hits = bank.lookup(q).filter { it.score >= 0.65 && (it.question == Bank.CALC || Bank.norm(q).length >= 4) }  // below that it was another question; 0.69-0.78 were right ones with misread characters
        var (k, sure, answer) = choose(hits, inks)
        if ((k == null || sure < 0.5) && hits.isNotEmpty() && hits[0].question != Bank.CALC) {  // the drawing did not decide (the phone's font may not be the game's): read the options
            val want = Bank.key(hits[0].answer)
            val v = ys.map { y -> readings(im, y).maxOfOrNull { t -> Bank.ratio(want, Bank.key(t)) } ?: 0.0 }; val o = v.sorted()
            if (o[3] >= 0.5 && o[3] > o[2] && hits[0].score * o[3] > sure) { k = v.indexOf(o[3]); sure = hits[0].score * o[3]; answer = null }
        }
        return Answer(q, hits.firstOrNull()?.score ?: 0.0, answer ?: hits.firstOrNull()?.answer, k, sure)
    }

    /** One option read in several ways, as far as the caller wants to go. */
    private fun readings(im: Bitmap, y: Int): Sequence<String> {
        val a = ink(im, 160, y - 34, 640, 68) ?: return emptySequence(); val one = Bitmap.createBitmap(IntArray(a.p.size) { val v = 255 - a.p[it].toInt(); Color.rgb(v, v, v) }, a.w, a.h, Bitmap.Config.ARGB_8888)
        fun row(n: Int) = Bitmap.createBitmap((a.w + 14) * n + 40, a.h + 40, Bitmap.Config.ARGB_8888).also { b -> Canvas(b).run { drawColor(Color.WHITE); repeat(n) { drawBitmap(one, 20f + it * (a.w + 14), 20f, null) } } }
        return sequence {
            yield(text(big(Bitmap.createBitmap(im, 160, y - 34, 640, 68)))); yield(text(big(row(1)))); yield(text(row(1)))
            if (a.w <= 130) yield(text(big(row(4))).let { if (a.w < 46 && it.isNotEmpty() && it[0] >= '\u2e80') it.take(1) else it.take(it.length / 4) })  // a lone character is often missed, four copies are not
        }.filter { it.isNotBlank() }
    }

    /** What the four options say, for a question to be kept: the reading that looks most like the option when drawn. */
    fun texts(im: Bitmap, ys: IntArray) = ys.map { y ->
        var best = ""; var top = -1.0; val a = ink(im, 160, y - 34, 640, 68)
        for (t in readings(im, y)) { val v = similarity(t, listOf(a!!))[0]; if (v > top) { top = v; best = t }; if (top > 0.93) break }
        best
    }

    /** The option the game stamped with the red target after the tap, or null. In battle the rows slide down then, so go by the number ball left of the target. top = first option's centre while the question was up. */
    fun marked(im: Bitmap, top: Int): Int? {
        val y0 = top - 73; val h = min(550, im.height - y0); val w = 208; val px = IntArray(w * h); im.getPixels(px, 0, w, 72, y0, w, h)
        val on = BooleanArray(h) { y -> (98 until w).count { x -> val c = px[y * w + x]; Color.red(c) > 200 && Color.green(c) < 110 && Color.blue(c) < 90 } > 6 }
        val runs = ArrayList<IntRange>(); var from = 0
        for (y in 0..h) if (y == h || !on[y]) { if (y - from > 40) runs += from until y; from = y + 1 }
        val r = runs.singleOrNull()?.takeIf { it.last + 1 - it.first <= 120 } ?: return null
        val y = (r.first + r.last + 1) / 2; if (y < 30 || y + 30 > h) return null
        val ball = (0 until 60 * 64).map { px[(y - 30 + it / 64) * w + it % 64] }.map { intArrayOf(Color.red(it), Color.green(it), Color.blue(it)) }.filter { it.max() - it.min() > 90 }
        if (ball.size < 600) return null
        return BALLS.indices.minByOrNull { k -> ball.map { c -> (0..2).sumOf { abs(c[it] - BALLS[k][it]) } }.sorted()[ball.size / 2] }
    }

    /** White text above the first option; both question screens fit in this box, and all but the white text is wiped out (not in the second look). The box may cut into the small line under the question (genre, score): text that touches its lower edge is left out. */
    fun question(im: Bitmap, first: Int, look: Int): String {
        val h = 205; val w = 820; val px = IntArray(w * h); im.getPixels(px, 0, w, 40, first - 385, w, h)
        val v = IntArray(px.size) { i -> 255 - min(255, max(0, (min(min(Color.red(px[i]), Color.green(px[i])), Color.blue(px[i])) - 90) * 255 / 130)) }
        var end = h; while (end > 0 && (0 until w).any { v[(end - 1) * w + it] < 200 }) end--
        if (h - end > 24) end = h  // higher than that small line: the question itself
        if (look != 1) for (i in px.indices) px[i] = Color.rgb(v[i], v[i], v[i])
        val b = Bitmap.createBitmap(px, w, end, Bitmap.Config.ARGB_8888); return text(if (look == 2) b else big(b))
    }

    private fun text(b: Bitmap) = Tasks.await(ocr.process(InputImage.fromBitmap(b, 0))).textBlocks.flatMap { it.lines }.sortedBy { it.boundingBox?.top ?: 0 }.joinToString("") { it.text }
    private fun big(b: Bitmap) = Bitmap.createScaledBitmap(b, b.width * 2, b.height * 2, true)

    private fun choose(hits: List<Bank.Hit>, inks: List<Ink>): Triple<Int?, Double, String?> {
        var best = 0.0; var from = 1.0; var k: Int? = null; var answer: String? = null; val wrong = HashSet<String>()
        if (hits.firstOrNull()?.question == Bank.CALC) {  // the right reading is the one whose answer is an option; two such: not sure
            val fit = hits.mapNotNull { h -> val v = similarity(h.answer, inks); val o = v.sorted(); if (o[3] >= 0.6 && o[3] - o[2] > 0.1) Triple(v.indexOf(o[3]), o[3], h.answer) else null }
            return if (fit.isNotEmpty() && fit.all { it.first == fit[0].first }) fit[0] else Triple(null, 0.0, null)
        }
        for (h in hits) {
            if (h.score < hits[0].score - 0.15 || best >= 0.5 && h.score < from) break  // a less similar question does not overrule one that fits
            if (Bank.key(h.answer) in wrong) continue
            val v = similarity(h.answer, inks); val o = v.sorted(); val sure = h.score * o[3] * if (o[3] - o[2] > 0.12) 1.0 else 0.5
            if (sure > best) { best = sure; from = h.score; k = v.indexOf(o[3]); answer = h.answer }
            if (sure >= 0.3) h.wrong?.let { wrong += Bank.key(it) }  // only when the corrected answer is on the screen: 「下列何者正確?」 is many questions
        }
        if (from < 0.8) best = min(best, 0.49)  // the pick came from a less similar question than hits[0]: never sure
        return if (best >= 0.3) Triple(k, best, answer) else Triple(null, best, null)
    }

    /** Which of these options would be marked, how sure, from which answer (for the self-check). */
    fun pick(q: String, opts: List<String>) = choose(bank.lookup(q), opts.map { drawn(it)!! })

    private fun similarity(text: String, targets: List<Ink>) = pictures(text).map { similar(it, targets) }.maxByOrNull { it.max() } ?: List(targets.size) { 0.0 }

    /** The answer in the ways the game may show it: as it is, half-width, full-width. 'img:' = a kept picture of an option that could not be read. */
    private fun pictures(text: String): List<Ink> {
        if (text.isEmpty()) return emptyList()
        if (text.startsWith("img:")) {
            val (_, w, d) = text.split(':'); val n = w.toInt() * 32; val bits = ByteArray(n / 8 + 1)
            Inflater().run { setInput(Base64.decode(d, Base64.DEFAULT)); inflate(bits); end() }
            return listOf(Ink(w.toInt(), 32, FloatArray(n) { if (bits[it / 8].toInt() shr (7 - it % 8) and 1 == 1) 255f else 0f }))
        }
        val t = if (text.any { it in 'ㄅ'..'ㄩ' }) text.replace('一', 'ㄧ') else text  // the banks write the phonetic ㄧ as the wider 一
        val half = Normalizer.normalize(t, Normalizer.Form.NFKC); val wide = half.map { if (it == ' ') '\u3000' else if (it in '!'..'~') it + 0xfee0 else it }.joinToString("")
        val v = listOf(t, half, wide)  // and the ・ in a name mostly as a narrow ·
        return (v + v.map { it.replace('・', '·') }).distinct().mapNotNull(::drawn)
    }

    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 40f; color = Color.BLACK; textLocale = Locale.TRADITIONAL_CHINESE }  // the game writes with the phone's own font too

    private fun drawn(text: String): Ink? {
        val w = paint.measureText(text).roundToInt() + 20; if (w > 4000) return null
        val b = Bitmap.createBitmap(w, 80, Bitmap.Config.ARGB_8888); Canvas(b).run { drawColor(Color.WHITE); drawText(text, 10f, 55f, paint) }
        return ink(b, 0, 0, w, 80)
    }

    private fun similar(a: Ink, targets: List<Ink>): List<Double> {
        val ra = a.w.toDouble() / a.h
        val out = targets.map { t -> val rt = t.w.toDouble() / t.h; val w = max(24, (32 * rt).toInt()); corr(fit(a, w), fit(t, w), null) * min(ra, rt) / max(ra, rt) }.toMutableList()
        // options that differ in one character: decide on the pixels where they differ; too close to call (tone marks ˊ／ˋ) = not sure
        val top = out.max(); val near = out.indices.filter { out[it] > top - 0.25 && out[it] > 0.4 }
        if (near.size > 1) {
            val w = max(24, (32 * ra).toInt()); val pics = near.map { fit(targets[it], w) }
            val sd = FloatArray(w * 32) { i -> val m = pics.sumOf { it[i].toDouble() } / pics.size; sqrt(pics.sumOf { (it[i] - m) * (it[i] - m) } / pics.size).toFloat() }
            val limit = max(20f, sd.max() * 0.4f); val on = BooleanArray(sd.size) { sd[it] > limit }
            if (on.count { it } > 20) {
                val x = fit(a, w); val c = pics.map { corr(x, it, on) }; val m = c.max()
                near.forEachIndexed { i, k -> if (c[i] != m) out[k] *= if (c[i] > m - 0.2) 0.95 else 0.75 * min(1.0, (0.3 + c[i]) / (0.3 + m)) }
            }
        }
        return out
    }

    companion object {
        private val ROWS = arrayOf(intArrayOf(1033, 1163, 1292, 1422), intArrayOf(1017, 1148, 1279, 1409))  // battle, practice
        private val BALLS = arrayOf(intArrayOf(190, 40, 200), intArrayOf(60, 160, 50), intArrayOf(20, 110, 200), intArrayOf(225, 110, 30))  // number balls 1-4
        private fun luma(c: Int) = 0.299f * Color.red(c) + 0.587f * Color.green(c) + 0.114f * Color.blue(c)

        fun ink(im: Bitmap, x0: Int, y0: Int, w: Int, h: Int): Ink? {
            val px = IntArray(w * h); im.getPixels(px, 0, w, x0, y0, w, h); val a = FloatArray(w * h) { val v = 255 - luma(px[it]); if (v < 70) 0f else v }
            var l = w; var r = -1; var t = h; var b = -1; var n = 0
            for (i in a.indices) if (a[i] > 110) { n++; val x = i % w; val y = i / w; l = min(l, x); r = max(r, x); t = min(t, y); b = max(b, y) }
            if (n < 12) return null
            val iw = r - l + 1; return Ink(iw, b - t + 1, FloatArray(iw * (b - t + 1)) { a[(t + it / iw) * w + l + it % iw] })
        }

        /** Resized to w x 32, averaging when it shrinks. */
        private fun fit(a: Ink, w: Int): FloatArray {
            fun weights(from: Int, to: Int) = Array(to) { i ->
                val s = from.toDouble() / to; val c = (i + 0.5) * s; val r = max(1.0, s); val lo = max(0, (c - r).toInt()); val hi = min(from, (c + r + 1).toInt())
                val k = DoubleArray(hi - lo) { max(0.0, 1 - abs(lo + it + 0.5 - c) / r) }; val sum = k.sum(); lo to FloatArray(k.size) { (k[it] / sum).toFloat() }
            }
            val wx = weights(a.w, w); val wy = weights(a.h, 32); val mid = FloatArray(w * a.h)
            for (y in 0 until a.h) for (x in 0 until w) { val (lo, k) = wx[x]; var s = 0f; for (i in k.indices) s += k[i] * a.p[y * a.w + lo + i]; mid[y * w + x] = s }
            return FloatArray(w * 32) { val (lo, k) = wy[it / w]; var s = 0f; for (i in k.indices) s += k[i] * mid[(lo + i) * w + it % w]; s }
        }

        private fun corr(x: FloatArray, y: FloatArray, on: BooleanArray?): Double {
            var n = 0; var mx = 0.0; var my = 0.0
            for (i in x.indices) if (on == null || on[i]) { n++; mx += x[i]; my += y[i] }
            mx /= n; my /= n; var xy = 0.0; var xx = 0.0; var yy = 0.0
            for (i in x.indices) if (on == null || on[i]) { val u = x[i] - mx; val v = y[i] - my; xy += u * v; xx += u * u; yy += v * v }
            return max(0.0, xy / sqrt(xx * yy + 1e-9))
        }
    }
}
