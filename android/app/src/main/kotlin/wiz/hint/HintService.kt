package wiz.hint

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.util.DisplayMetrics
import android.util.Log
import android.view.View
import android.view.WindowManager
import java.io.File
import java.util.concurrent.FutureTask
import kotlin.concurrent.thread

/** Watches the screen; while a question is up, marks the answer over the game. Pictures stay in memory; only a question the bank lacks or has wrong is kept on the phone (Notes), nothing is ever sent. */
class HintService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private var projection: MediaProjection? = null
    private var overlay: Hint? = null
    @Volatile private var running = false

    override fun onBind(i: Intent?): IBinder? = null

    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        val consent = if (Build.VERSION.SDK_INT >= 33) i?.getParcelableExtra(CONSENT, Intent::class.java) else @Suppress("DEPRECATION") i?.getParcelableExtra(CONSENT)
        if (consent == null) { stopSelf(); return START_NOT_STICKY }  // the 停止 button of the notification
        if (running) return START_NOT_STICKY
        running = true; on = true
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("hint", "答題提示", NotificationManager.IMPORTANCE_LOW))
        val stop = PendingIntent.getService(this, 0, Intent(this, HintService::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n = Notification.Builder(this, "hint").setSmallIcon(R.drawable.icon).setContentTitle("答題提示執行中").addAction(Notification.Action.Builder(null, "停止", stop).build()).build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION) else startForeground(1, n)
        val p = getSystemService(MediaProjectionManager::class.java).getMediaProjection(Activity.RESULT_OK, consent); projection = p
        p.registerCallback(object : MediaProjection.Callback() { override fun onStop() = stopSelf() }, main)
        thread(name = "watch") { runCatching { watch(p) }.onFailure { Log.e("wiz.hint", "watch", it) }; main.post(::stopSelf) }
        return START_NOT_STICKY
    }

    override fun onDestroy() { running = false; on = false; show(null); projection?.stop(); super.onDestroy() }

    private fun watch(p: MediaProjection) {
        val m = DisplayMetrics(); @Suppress("DEPRECATION") getSystemService(WindowManager::class.java).defaultDisplay.getRealMetrics(m)
        val h = m.heightPixels * 900 / m.widthPixels  // the system scales the picture for us
        val bank = bank(this); val notes = notes(this); val reader = Reader(bank); val images = ImageReader.newInstance(900, h, PixelFormat.RGBA_8888, 3)
        val display = p.createVirtualDisplay("hint", 900, h, m.densityDpi, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, images.surface, null, main)
        var im: Bitmap? = null; var best: Reader.Answer? = null; var tries = 0
        var note: FutureTask<Long>? = null; var hint: Reader.Answer? = null; var asked = ""; var top = 0; var last = 0L; var mark: Int? = null; var same = 0  // the question whose right answer the game is about to show; hint = what was marked as sure
        try {
            while (running) {
                Thread.sleep(50)
                images.acquireLatestImage()?.use { i ->
                    val pl = i.planes[0]; val w = pl.rowStride / pl.pixelStride
                    val b = im?.takeIf { it.width == w } ?: Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { im = it }
                    b.copyPixelsFromBuffer(pl.buffer)
                }
                val b = im ?: continue; val view = if (b.width == 900) b else Bitmap.createBitmap(b, 0, 0, 900, h)
                val ys = reader.options(view); val inks = ys?.let { reader.inks(view, it) }
                if (inks != null) last = SystemClock.uptimeMillis()
                note?.let { kept ->
                    val k = reader.marked(view, top); same = if (k != null && k == mark) same + 1 else 0; mark = k
                    if (same == 2) {
                        val h = hint; note = null; Log.d("wiz.hint", "${if (h == null) "learned" else if (h.pick == k) "confirmed" else "WRONG"} $asked -> ${k!! + 1}")
                        if (h?.pick != k) thread { kept.run(); notes.answer(kept.get(), k, h?.answer); bank.load() }
                    }  // three looks: the stamp flies across the options first
                    else if (SystemClock.uptimeMillis() - last > 5000) note = null
                }
                if (inks == null) { if (tries > 0) { tries = 0; best = null; show(null) }; continue }
                if (best?.known == true || tries >= 3) continue  // the text may still be fading in, so an unsure answer gets three looks
                val a = reader.read(view, ys, inks, tries++)
                if (note != null && Bank.ratio(Bank.norm(asked), Bank.norm(a.question)) < 0.8) note = null  // the next question; the same one again = its rows on their way out
                if (best.let { it == null || a.known || a.sure >= it.sure }) best = a  // equal: the later look, the text has settled
                Log.d("wiz.hint", "${a.question} -> ${a.answer} ${a.pick} ${a.hit} ${a.sure}")
                if (best!!.known || tries == 3) show(Mark(best!!, ys, m.widthPixels / 900f))
                if ((tries == 3 || best!!.known) && note == null && settings(this).getBoolean(RECORD, true) && Bank.norm(best!!.question).length >= 4) {
                    val y = ys[0] - 415; val pic = Bitmap.createBitmap(view, 0, y, 900, ys[3] - ys[0] + 485); val h = best!!.takeIf { it.known }; hint = h; asked = h?.question ?: reader.question(pic, 415, 0)
                    top = ys[0]; mark = null; same = 0
                    note = FutureTask { notes.add(reader.question(pic, 415, 0), reader.texts(pic, IntArray(4) { ys[it] - y }), pic, if (h == null) 0.9 else 1.0) }  // read once more: the text has settled by now, and this way makes the fewest mistakes. After a wrong hint only the very same question may be changed, a similar one has its own answer
                    if (h == null) note!!.let { thread { it.run() } }  // takes a second: the player may have answered by then. After a sure hint only once it proves wrong
                }
            }
        } finally { display.release(); images.close() }
    }

    private class Mark(val a: Reader.Answer, val ys: IntArray, val scale: Float)

    private fun show(mark: Mark?) { main.post {
        val wm = getSystemService(WindowManager::class.java)
        overlay?.let { wm.removeView(it) }; overlay = null
        if (mark == null || !running) return@post
        val lp = WindowManager.LayoutParams(-1, -1, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS, PixelFormat.TRANSLUCENT)
        lp.alpha = 0.79f  // from Android 12 on, touches do not reach the game through a window above 0.8
        lp.layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= 30) WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS else WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        overlay = Hint(this, mark).also { wm.addView(it, lp) }
    } }

    /** A frame around the right option. It stays off the parts of the screen that Reader looks at, because it is in the next picture too. */
    private class Hint(c: Context, val m: Mark) : View(c) {
        private val at = IntArray(2); private val p = Paint(Paint.ANTI_ALIAS_FLAG)
        override fun onDraw(c: Canvas) {
            getLocationOnScreen(at); c.translate(-at[0].toFloat(), -at[1].toFloat()); c.scale(m.scale, m.scale)
            val a = m.a; val k = a.pick; p.textSize = 34f; p.textAlign = Paint.Align.CENTER
            val text = if (a.known) null else if (k != null) "不確定：可能是 ${k + 1}" else "題庫沒有這一題"
            if (text != null) {
                val y = m.ys[0] - 420f; val w = p.measureText(text) / 2 + 24
                p.style = Paint.Style.FILL; p.color = Color.BLACK; c.drawRoundRect(450 - w, y - 28, 450 + w, y + 28, 28f, 28f, p); p.color = Color.YELLOW; c.drawText(text, 450f, y + 12, p)
            }
            if (k == null) return
            val y = m.ys[k].toFloat(); val color = if (a.known) Color.rgb(0, 200, 0) else Color.rgb(255, 170, 0)
            p.style = Paint.Style.STROKE; p.strokeWidth = 12f; p.color = color; c.drawRoundRect(48f, y - 55, 852f, y + 55, 50f, 50f, p)
            p.style = Paint.Style.FILL; c.drawCircle(852f, y, 38f, p); p.color = Color.WHITE; p.textSize = 50f; c.drawText(if (a.known) "✓" else "?", 852f, y + 18, p)
        }
    }

    companion object {
        const val CONSENT = "consent"
        const val RECORD = "record"
        @Volatile var on = false; private set
        private var shared: Bank? = null; private var kept: Notes? = null
        private fun dir(c: Context) = File(c.applicationContext.filesDir, "bank")
        @Synchronized fun bank(c: Context) = shared ?: Bank(dir(c)).also { it.load(); shared = it }
        @Synchronized fun notes(c: Context) = kept ?: Notes(dir(c)).also { kept = it }
        fun settings(c: Context): SharedPreferences = c.getSharedPreferences("settings", MODE_PRIVATE)
    }
}
