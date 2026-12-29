package wiz.hint

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.BitmapFactory
import android.os.Bundle
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.RadioButton
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.concurrent.thread

/** The questions the bank did not know or had wrong: set or correct the answers, and write them to a file for the own bank. */
class NotesActivity : Activity() {
    private val notes by lazy { HintService.notes(this) }
    private lateinit var head: TextView
    private lateinit var export: Button
    private lateinit var clear: Button
    private lateinit var view: ListView

    override fun onCreate(s: Bundle?) {
        super.onCreate(s)
        head = TextView(this).apply { textSize = 16f }
        export = Button(this).apply { setOnClickListener { AlertDialog.Builder(context).setTitle("匯出").setItems(arrayOf("題目＋圖片（.zip，錯字不用先改）", "只有文字（.jsonl）")) { _, i ->
            val name = "wiz-quiz-${SimpleDateFormat("yyyyMMdd-HHmm", Locale.US).format(Date())}.${if (i == 0) "zip" else "jsonl"}"
            @Suppress("DEPRECATION") startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(if (i == 0) "application/zip" else "application/octet-stream").putExtra(Intent.EXTRA_TITLE, name), if (i == 0) ZIP else TEXT)
        }.setNegativeButton("取消", null).show() } }
        clear = Button(this).apply { text = "清除…"; setOnClickListener { clear() } }
        view = ListView(this)
        setPadded(LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; addView(head); addView(export); addView(clear); addView(view, LinearLayout.LayoutParams(-1, 0, 1f)) })
    }

    override fun onResume() { super.onResume(); refresh() }

    private fun refresh() {
        val all = notes.all().sortedWith(compareBy({ it.a != null }, { -it.id })); val done = all.count { it.a != null }
        head.text = if (all.isEmpty()) "還沒有記錄。遇到題庫沒有或答案錯誤的題目時會自動加進來。" else "共 ${all.size} 題，${all.size - done} 題還沒有答案。點一題可以設定答案、改錯字。"
        export.text = "匯出有答案的 $done 題"; export.isEnabled = done > 0; clear.isEnabled = all.isNotEmpty()
        view.adapter = ArrayAdapter(this, android.R.layout.simple_list_item_1, all.map { "${it.q}\n${it.a?.let { a -> "✓ $a" } ?: missing(it)}${it.not?.let { w -> "\n✗ 原本提示：${if (w.startsWith("img:")) "（圖）" else w}" } ?: ""}" })
        view.setOnItemClickListener { _, _, i, _ -> edit(all[i]) }
    }

    private fun missing(it: Note) = if (it.right != null) "？ 答案是選項 ${it.right + 1}，文字沒讀出來" else "？ 還沒有答案"

    private fun edit(n: Note) {
        val pad = (16 * resources.displayMetrics.density).toInt()
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(pad, pad, pad, 0) }
        BitmapFactory.decodeFile(notes.picture(n.id).path)?.let { box.addView(ImageView(this).apply { setImageBitmap(it); adjustViewBounds = true; contentDescription = "題目畫面" }) }
        val q = EditText(this).apply { setText(n.q); hint = "題目" }; box.addView(q)
        box.addView(TextView(this).apply { text = "選出正確答案；文字和圖不一樣時請改正：" })
        val radios = List(4) { RadioButton(this).apply { isChecked = it == n.right; contentDescription = "選項 ${it + 1} 是正確答案" } }
        val texts = List(4) { EditText(this).apply { setText(n.opts[it]); hint = "選項 ${it + 1}" } }
        radios.forEachIndexed { i, r ->
            r.setOnClickListener { radios.forEach { it.isChecked = it === r } }
            box.addView(LinearLayout(this).apply { addView(r); addView(texts[i], LinearLayout.LayoutParams(0, -2, 1f)) })
        }
        val d = AlertDialog.Builder(this).setView(ScrollView(this).apply { addView(box) }).setPositiveButton("儲存", null).setNegativeButton("取消", null)
            .setNeutralButton("刪除") { _, _ -> AlertDialog.Builder(this).setMessage("刪除這一題？\n${n.q}").setPositiveButton("刪除") { _, _ -> notes.remove(setOf(n.id)); changed() }.setNegativeButton("取消", null).show() }.show()
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {  // set here so that a wrong entry does not close the dialog
            val new = Note(n.id, q.text.toString().trim(), texts.map { it.text.toString().trim() }, radios.indexOfFirst { it.isChecked }.takeIf { it >= 0 }, n.not)
            if (Bank.norm(new.q).length < 4) q.error = "題目太短"
            else if (new.right != null && new.a == null) texts[new.right].error = "請填正確答案的文字"
            else { notes.put(new); changed(); d.dismiss() }
        }
    }

    /** Once the own bank is updated and downloaded, the list here is no longer needed. */
    private fun clear() {
        val bank = HintService.bank(this); val all = notes.all()
        thread {
            val had = all.filter { n -> n.a?.let { bank.has(n.q, it) } == true }
            runOnUiThread { if (!isDestroyed) AlertDialog.Builder(this).setTitle("清除記錄").setItems(arrayOf("題庫已經有的 ${had.size} 題（不影響提示）", "全部 ${all.size} 題")) { _, i ->
                if (i == 0) remove(had)
                else AlertDialog.Builder(this).setMessage("清除全部 ${all.size} 題？\n其中 ${all.size - had.size} 題題庫還沒有，清除後就沒有提示，也不能復原。").setPositiveButton("清除") { _, _ -> remove(all) }.setNegativeButton("取消", null).show()
            }.setNegativeButton("取消", null).show() }
        }
    }

    private fun remove(old: List<Note>) { notes.remove(old.map { it.id }.toSet()); changed(); Toast.makeText(this, "已清除 ${old.size} 題", Toast.LENGTH_SHORT).show() }

    private fun changed() { refresh(); thread { HintService.bank(this).load() } }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        val uri = data?.data; if (code != ZIP && code != TEXT || result != RESULT_OK || uri == null) return
        val done = notes.all().filter { it.a != null }
        val ok = runCatching { contentResolver.openOutputStream(uri, "wt")!!.use { notes.export(done, it, code == ZIP) } }.isSuccess
        Toast.makeText(this, if (ok) "已匯出 ${done.size} 題" else "匯出失敗，請換個位置再試", Toast.LENGTH_LONG).show()
    }

    private companion object { const val ZIP = 1; const val TEXT = 2 }
}
