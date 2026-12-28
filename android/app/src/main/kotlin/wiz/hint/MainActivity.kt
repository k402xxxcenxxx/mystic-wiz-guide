package wiz.hint

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.util.Log
import android.view.View
import android.view.WindowInsets
import android.widget.Button
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.concurrent.thread

fun Activity.setPadded(root: View) {
    val pad = (24 * resources.displayMetrics.density).toInt(); root.setPadding(pad, pad, pad, pad); setContentView(root)
    if (Build.VERSION.SDK_INT >= 35) root.setOnApplyWindowInsetsListener { v, i -> val b = i.getInsets(WindowInsets.Type.systemBars()); v.setPadding(pad, pad + b.top, pad, pad + b.bottom); i }  // drawn edge to edge
}

class MainActivity : Activity() {
    private lateinit var status: TextView
    private lateinit var button: Button
    private lateinit var kept: Button
    private var ready = false

    override fun onCreate(s: Bundle?) {
        super.onCreate(s)
        status = TextView(this).apply { textSize = 18f }
        button = Button(this).apply { setOnClickListener { press() } }
        val record = CheckBox(this).apply { text = "記錄題庫沒有或答案錯誤的題目"; isChecked = HintService.settings(context).getBoolean(HintService.RECORD, true); setOnCheckedChangeListener { _, on -> HintService.settings(context).edit().putBoolean(HintService.RECORD, on).apply() } }
        kept = Button(this).apply { setOnClickListener { startActivity(Intent(context, NotesActivity::class.java)) } }
        val note = TextView(this).apply {
            text = "按「開始」後允許擷取螢幕，再回到遊戲。\n有得選時，選「一個應用程式」→ 黑貓，就只看得到遊戲。\n出現四選一的題目時：\n綠框 ✓＝題庫有答案\n橘框 ?＝不確定\n「題庫沒有這一題」＝要自己想\n\n只提示，不會代按。畫面只在手機裡辨識，不會上傳；只有題庫沒有或答案錯誤的題目會存在手機裡，作答後會自動記下遊戲公布的正解。\n請不要用在和真人比賽的模式。\n\n題庫：問答RPG 魔法使與黑貓維茲中文維基（nekowiz.fandom.com/zh），CC BY-SA。"
        }
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; addView(status); addView(button); addView(record); addView(kept); addView(note) }
        setPadded(root)
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 0)
        update()
    }

    override fun onResume() { super.onResume(); refresh() }

    private fun refresh() { button.text = if (HintService.on) "停止" else "開始"; button.isEnabled = ready; kept.text = "記錄的題目（${HintService.notes(this).all().size}）" }

    /** Every time the app is opened: the newest questions, or the ones kept from last time when there is no network. */
    private fun update() {
        status.text = "檢查題庫…"
        thread {
            val bank = HintService.bank(this)
            val text = try { val n = bank.update { t -> runOnUiThread { status.text = t } }; bank.load(); "題庫已是最新：${bank.size} 題" + if (n > 0) "（更新 $n 頁）" else "" }
            catch (e: Exception) { Log.w("wiz.hint", e); bank.load(); if (bank.size > 0) "無法更新題庫，先用上次的 ${bank.size} 題" else "下載題庫失敗，請連上網路後重開" }
            runOnUiThread { status.text = text; ready = bank.size > 0; refresh() }
        }
    }

    private fun press() {
        if (HintService.on) { stopService(Intent(this, HintService::class.java)); button.postDelayed(::refresh, 300); return }
        if (!Settings.canDrawOverlays(this)) { status.text = "請先允許「顯示在其他應用程式上層」，再按一次開始"; startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))); return }
        @Suppress("DEPRECATION") startActivityForResult(getSystemService(MediaProjectionManager::class.java).createScreenCaptureIntent(), 1)
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        if (code != 1 || result != RESULT_OK || data == null) return
        startForegroundService(Intent(this, HintService::class.java).putExtra(HintService.CONSENT, data)); button.postDelayed(::refresh, 500)
        packageManager.getLaunchIntentForPackage("tw.sonet.wiz")?.let(::startActivity)
    }
}
