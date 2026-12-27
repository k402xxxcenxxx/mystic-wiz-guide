package wiz.hint

import android.app.Activity
import android.graphics.BitmapFactory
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
    override fun onCreate(s: Bundle?) {
        super.onCreate(s)
        "show.png".takeIf { !File(getExternalFilesDir(null), "eval").exists() }?.let { f ->  // no pictures to read: fill the screen with files/show.png like the game does, to try the hint of the real app on it
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            window.attributes = window.attributes.apply { layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES }
            return setContentView(ImageView(this).apply { scaleType = ImageView.ScaleType.FIT_XY; setImageBitmap(BitmapFactory.decodeFile(File(getExternalFilesDir(null), f).path)); setOnTouchListener { _, e -> Log.d("wiz.hint", "touch ${e.rawX} ${e.rawY}"); true } })
        }
        thread {
            val dir = getExternalFilesDir(null)!!; val out = File(dir, "eval.tmp"); val bank = Bank(File(filesDir, "bank")); bank.load(); val reader = Reader(bank)
            out.printWriter().use { w -> File(dir, "eval").listFiles()!!.sorted().forEach { f ->
                val im = BitmapFactory.decodeFile(f.path); val t = System.nanoTime(); val ys = reader.options(im); val inks = ys?.let { reader.inks(im, it) }; val a = inks?.let { reader.read(im, ys, it) }
                w.println(JSONObject().put("f", f.name).put("y", ys?.get(0)).put("q", a?.question).put("hit", a?.hit).put("a", a?.answer).put("pick", a?.pick?.plus(1)).put("sure", a?.sure).put("known", a?.known).put("ms", (System.nanoTime() - t) / 1000000))
            } }
            out.renameTo(File(dir, "eval.jsonl")); runOnUiThread { finish() }
        }
    }
}
