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
import java.io.File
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
        n.remove(id); check(Notes(dir).all().size == 1 && !n.picture(id).exists()); Log.d("wiz.hint", "notes ok")
    }

    override fun onCreate(s: Bundle?) {
        super.onCreate(s)
        if (intent.getBooleanExtra("forget", false)) {  // --ez forget true: empty wiki pages that count as up to date, so that every question is a new one
            File(filesDir, "bank").listFiles { f -> '-' in f.name }?.forEach { f -> f.writeText(f.useLines { it.first() } + "\n") }; HintService.bank(this).load(); return finish()
        }
        "show.png".takeIf { !File(getExternalFilesDir(null), "eval").exists() }?.let { f ->  // no pictures to read: fill the screen with files/show.png like the game does, to try the hint of the real app on it
            actionBar?.hide(); window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            window.attributes = window.attributes.apply { layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES }
            return setContentView(ImageView(this).apply { scaleType = ImageView.ScaleType.FIT_XY; setImageBitmap(BitmapFactory.decodeFile(File(getExternalFilesDir(null), f).path)); setOnTouchListener { _, e -> Log.d("wiz.hint", "touch ${e.rawX} ${e.rawY}"); true } })
        }
        checkNotes()
        thread {
            val dir = getExternalFilesDir(null)!!; val out = File(dir, "eval.tmp"); val bank = Bank(File(filesDir, "bank")); bank.load(); val reader = Reader(bank); intent.getStringExtra("font")?.let { reader.paint.typeface = Typeface.create(it, Typeface.BOLD) }  // --es font serif: a phone whose font is not the game's
            out.printWriter().use { w -> File(dir, "eval").listFiles()!!.sorted().forEach { f ->
                val im = BitmapFactory.decodeFile(f.path); val t = System.nanoTime(); val ys = reader.options(im); val inks = ys?.let { reader.inks(im, it) }; var a = inks?.let { reader.read(im, ys, it) }; for (k in 1..2) if (a?.known == false) reader.read(im, ys!!, inks!!, k).let { if (it.known || it.sure >= a!!.sure) a = it }; 
                val ms = (System.nanoTime() - t) / 1000000
                w.println(JSONObject().put("f", f.name).put("y", ys?.get(0)).put("q", a?.question).put("hit", a?.hit).put("a", a?.answer).put("pick", a?.pick?.plus(1)).put("sure", a?.sure).put("known", a?.known).put("ms", ms))
            } }
            out.renameTo(File(dir, "eval.jsonl")); runOnUiThread { finish() }
        }
    }
}
