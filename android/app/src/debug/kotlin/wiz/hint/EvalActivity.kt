package wiz.hint

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Typeface
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.WindowManager
import android.widget.ImageView
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.ZipInputStream
import kotlin.concurrent.thread

/** Reads every picture in files/eval on the device and writes files/eval.jsonl; android/eval.py compares it with the PC's quiz.py. */
class EvalActivity : Activity() {
    /** Kept questions: found again, survive a restart, answerable at once. */
    private fun checkNotes() {
        val dir = File(cacheDir, "notes").apply { deleteRecursively() }; val im = Bitmap.createBitmap(9, 9, Bitmap.Config.ARGB_8888); val n = Notes(dir); val o = listOf("鈉", "", "維生素D", "鐵")
        val id = n.add("容易導致何種營養素不足？", o, im); check(n.add("容易導致何種營養素不足?", o, im) == id); Thread.sleep(2); n.add("容易導致何種營養素不足？", listOf("一月", "二月", "三月", "四月"), im); check(n.all().size == 2)
        n.answer(id, 1); check(n.all()[0].let { it.right == 1 && it.a == null })  // option not readable: kept, but no answer yet
        n.put(Note(id, n.all()[0].q, o, 2)); n.answer(id, 0); check(Notes(dir).all()[0].a == "維生素D")  // what was set by hand stays
        val b = Bank(dir); b.load(); check(b.size == 1 && b.lookup("容易導致何種營養素不足")[0].answer == "維生素D")
        val z = ByteArrayOutputStream(); n.export(n.all(), z, true); val names = ZipInputStream(z.toByteArray().inputStream()).use { s -> generateSequence { s.nextEntry }.map { it.name }.toList() }; check(names == listOf("quiz.jsonl", "1.jpg", "2.jpg"))
        n.remove(setOf(id)); check(Notes(dir).all().size == 1 && !n.picture(id).exists())
        val e = n.add("世界最小的鳥是什麼？", o, im); n.answer(e, 0); Thread.sleep(2); val w = n.add("世界最大的鳥是什麼？", o, im, 1.0); check(w != e); n.answer(w, 3, "鈉")  // a wrong hint: the similar question keeps its answer
        b.load(); check(Notes(dir).all().last().not == "鈉" && b.lookup("世界最大的鳥是什麼")[0].let { it.answer == "鐵" && it.wrong == "鈉" } && b.lookup("世界最小的鳥是什麼")[0].answer == "鈉")
        File(dir, "learned.jsonl").writeText(listOf("「鏤」這個字怎麼唸?" to "ㄌㄡˋ", "選項中,哪個字是食物?" to "魚", "選項中,哪個字是食物?" to "米", "「除算」的英文是什麼?" to "division", "被收養的少女是誰?" to "米卡莎・阿卡曼").joinToString("\n") { (q, a) -> "{\"q\":\"$q\",\"a\":\"$a\"}" }); b.load(); val top = { q: String -> b.lookup(q)[0].score }
        check(top("「鏤」這個字怎麼唸?") == 1.0 && top("「埃」這個字怎麼唸?") < 0.8 && top("選項中,哪個字不是食物?") < 0.8 && top("「乘算」的英文是什麼?") < 0.8); check(Reader(b).pick("被收養的少女是誰?", listOf("韓吉·佐耶", "米卡莎·阿卡曼", "莎夏·布勞斯", "克里斯塔·連茲")).let { it.first == 1 && it.second > 0.9 }); check(Reader(b).pick("選項中,哪個字是食物?", listOf("矢", "米", "弓", "皿")).first == 1)
        fun sum(q: String, vararg o: String) = Reader(b).pick(q, o.toList()).first  // 計算, as ML Kit reads it
        check(sum("10+5+8=0", "9", "11", "10", "8") == 2 && sum("5 10=50", "+", "×", "÷", "-") == 1 && sum("33+4=8餘 口", "3", "2", "1", "0") == 2 && sum("「3X+2=17」。X是多少?", "6", "5", "8", "7") == 1)
        check(sum("18-(-3) =口", "-6", "-7", "-9", "-8") == 0 && sum("4-5+1=0", "-1", "1", "0", "2") == null && Calc.answers("2017年,哪個國家透過公投,決定脫離歐盟?").isEmpty()); File(dir, "learned.jsonl").delete()
        n.answer(w, 0, "鈉"); check(n.all().last().not == null)  // the answer was right, only the wrong option was marked
        File(dir, Bank.MINE).writeText("""{"q":"世界最大的鳥","a":"鈉"}""" + "\n" + """{"q":"世界最大的鳥","a":"鐵","not":"鈉"}"""); b.load(); val r = Reader(b)
        fun pick(vararg s: String) = r.pick("世界最大的鳥", s.toList()).first
        File(dir, "learned.jsonl").writeText("""{"q":"世界最大的鳥是什麼","a":"鐵"}"""); b.load(); check(b.has("世界最大的鳥是什麼?", "鐵") && !b.has("世界最大的鳥是什麼?", "鈉") && !b.has("標準的足球比賽", "鐵")); File(dir, "learned.jsonl").delete(); b.load(); check(!b.has("世界最大的鳥", "鐵"))  // only what is not from this phone counts
        check(pick("鈉", "鋅", "銅", "鐵") == 3 && pick("鈉", "鋅", "銅", "維生素D") == 0)
        File(dir, Bank.MINE).writeText("""{"q":"下列何者為三國時期的智將","a":"諸葛亮"}""" + "\n" + """{"q":"下列何者為中國三國時期的魏王","a":"曹操"}"""); b.load(); r.pick("下列何者為三國時期的醫師", listOf("孫權", "關羽", "曹操", "華佗")).let { check(it.first == 2 && it.second < 0.5) }  // the closest question is similar enough, but the pick is from the other one
        Log.d("wiz.hint", "notes ok")
    }

    override fun onCreate(s: Bundle?) {
        super.onCreate(s)
        if (intent.getBooleanExtra("fetch", false)) { File(filesDir, "bank").listFiles { f -> '-' in f.name }?.forEach { it.delete() }; return finish() }  // --ez fetch true: the app downloads the whole bank again when it is opened
        if (intent.getBooleanExtra("forget", false)) {  // --ez forget true: empty wiki pages that count as up to date, so that every question is a new one; files/learned.jsonl = the only answers left, to try wrong ones
            File(filesDir, "bank").listFiles { f -> '-' in f.name }?.forEach { f -> f.writeText(f.useLines { it.first() } + "\n") }; File(getExternalFilesDir(null), "learned.jsonl").takeIf { it.exists() }?.copyTo(File(filesDir, "bank/learned.jsonl"), true); HintService.bank(this).load(); return finish()
        }
        "show.png".takeIf { !File(getExternalFilesDir(null), "eval").exists() }?.let { f ->  // no pictures to read: fill the screen with files/show.png like the game does, to try the hint of the real app on it
            actionBar?.hide(); window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            window.attributes = window.attributes.apply { layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES }
            return setContentView(ImageView(this).apply { scaleType = ImageView.ScaleType.FIT_XY; setImageBitmap(BitmapFactory.decodeFile(File(getExternalFilesDir(null), f).path)); setOnTouchListener { _, e -> Log.d("wiz.hint", "touch ${e.rawX} ${e.rawY}"); true } })
        }
        checkNotes()
        thread {
            val dir = getExternalFilesDir(null)!!; File(dir, "learned.jsonl").takeIf { it.exists() }?.copyTo(File(filesDir, "bank/learned.jsonl"), true); val out = File(dir, "eval.tmp"); val bank = Bank(File(filesDir, "bank")); bank.load(); val reader = Reader(bank); intent.getStringExtra("font")?.let { reader.paint.typeface = Typeface.create(it, Typeface.BOLD) }  // --es font serif: a phone whose font is not the game's
            out.printWriter().use { w -> File(dir, "eval").listFiles()!!.sorted().forEach { f ->
                val im = BitmapFactory.decodeFile(f.path); val t = System.nanoTime(); val ys = reader.options(im); val inks = ys?.let { reader.inks(im, it) }; var a = inks?.let { reader.read(im, ys, it) }; for (k in 1..2) if (a?.known == false) reader.read(im, ys!!, inks!!, k).let { if (it.known || it.sure >= a!!.sure) a = it }; 
                val ms = (System.nanoTime() - t) / 1000000
                w.println(JSONObject().put("f", f.name).put("y", ys?.get(0)).put("q", a?.question).put("hit", a?.hit).put("a", a?.answer).put("pick", a?.pick?.plus(1)).put("sure", a?.sure).put("known", a?.known).put("ms", ms))
            } }
            out.renameTo(File(dir, "eval.jsonl")); runOnUiThread { finish() }
        }
    }
}
