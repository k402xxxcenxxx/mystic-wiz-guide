package wiz.hint

import android.graphics.Bitmap
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.OutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** A question the bank could not answer, or answered wrong. right = option 0-3; a = its text, null until there is one; not = the wrong answer the bank gave. */
class Note(val id: Long, val q: String, val opts: List<String>, val right: Int?, private val given: String? = null) {
    val a get() = right?.let { opts[it] }?.ifBlank { null }
    val not get() = given?.takeIf { Bank.key(it) != a?.let(Bank::key) }  // the same: the answer was right, only the wrong option was marked
    /** A line of quiz-learned.jsonl; the options are kept because the wiki wants them too. */
    fun json() = JSONObject().put("q", q).put("a", a).put("opts", JSONArray(opts)).put("not", not)
}

/** The questions kept on this phone, in the file that Bank reads as well, each with a picture to check the text against. */
class Notes(private val dir: File) {
    private val file = File(dir, Bank.MINE)
    private var list = if (file.exists()) file.readLines().mapNotNull { l -> runCatching {
        val o = JSONObject(l); val p = o.getJSONArray("opts"); Note(o.getLong("id"), o.getString("q"), List(4, p::getString), if (o.has("right")) o.getInt("right") else null, o.opt("not") as? String)
    }.getOrNull() } else emptyList()

    @Synchronized fun all() = list
    @Synchronized fun put(n: Note) = save(list.map { if (it.id == n.id) n else it })
    @Synchronized fun remove(ids: Set<Long>) { save(list.filter { it.id !in ids }); ids.forEach { picture(it).delete() } }
    fun picture(id: Long) = File(dir, "$id.jpg")

    /** The id of the new note, or of the one that has this question already (same = how alike they must be). */
    @Synchronized fun add(q: String, opts: List<String>, im: Bitmap, same: Double = 0.9): Long {
        val key = Bank.norm(q + opts.joinToString(""))
        list.find { Bank.ratio(Bank.norm(it.q + it.opts.joinToString("")), key) >= same }?.let { return it.id }
        val id = System.currentTimeMillis(); dir.mkdirs()
        picture(id).outputStream().use { im.compress(Bitmap.CompressFormat.JPEG, 80, it) }
        save(list + Note(id, q, opts, null)); return id
    }

    /** What the game showed; an answer set by hand stays, unless it is the one that was wrong just now. */
    @Synchronized fun answer(id: Long, right: Int, not: String? = null) { list.find { it.id == id && (it.right == null || not != null) }?.let { put(Note(id, it.q, it.opts, right, not)) } }

    /** The lines for quiz-learned.jsonl; with pictures: a zip of quiz.jsonl and N.jpg = the screen of line N, to correct misread characters by. */
    fun export(which: List<Note>, out: OutputStream, pictures: Boolean) {
        val text = which.joinToString("") { "${it.json()}\n" }.toByteArray(); if (!pictures) return out.write(text)
        ZipOutputStream(out).use { z ->
            z.putNextEntry(ZipEntry("quiz.jsonl")); z.write(text)
            which.forEachIndexed { i, n -> picture(n.id).takeIf { it.exists() }?.let { z.putNextEntry(ZipEntry("${i + 1}.jpg")); z.write(it.readBytes()) } }
        }
    }

    private fun save(new: List<Note>) {
        Bank.write(file, new.joinToString("") { "${it.json().put("id", it.id).put("right", it.right)}\n" }); list = new
    }
}
