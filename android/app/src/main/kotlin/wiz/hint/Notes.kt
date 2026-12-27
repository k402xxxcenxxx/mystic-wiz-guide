package wiz.hint

import android.graphics.Bitmap
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** A question the bank could not answer. right = option 0-3; a = its text, null until there is one. */
class Note(val id: Long, val q: String, val opts: List<String>, val right: Int?) {
    val a get() = right?.let { opts[it] }?.ifBlank { null }
    /** A line of quiz-learned.jsonl; the options are kept because the wiki wants them too. */
    fun json() = JSONObject().put("q", q).put("a", a).put("opts", JSONArray(opts))
}

/** The questions kept on this phone, in the file that Bank reads as well, each with a picture to check the text against. */
class Notes(private val dir: File) {
    private val file = File(dir, Bank.MINE)
    private var list = if (file.exists()) file.readLines().mapNotNull { l -> runCatching {
        val o = JSONObject(l); val p = o.getJSONArray("opts"); Note(o.getLong("id"), o.getString("q"), List(4, p::getString), if (o.has("right")) o.getInt("right") else null)
    }.getOrNull() } else emptyList()

    @Synchronized fun all() = list
    @Synchronized fun put(n: Note) = save(list.map { if (it.id == n.id) n else it })
    @Synchronized fun remove(id: Long) { save(list.filter { it.id != id }); picture(id).delete() }
    fun picture(id: Long) = File(dir, "$id.jpg")

    /** The id of the new note, or of the one that has this question already. */
    @Synchronized fun add(q: String, opts: List<String>, im: Bitmap): Long {
        val key = Bank.norm(q + opts.joinToString(""))
        list.find { Bank.ratio(Bank.norm(it.q + it.opts.joinToString("")), key) > 0.9 }?.let { return it.id }
        val id = System.currentTimeMillis(); dir.mkdirs()
        picture(id).outputStream().use { im.compress(Bitmap.CompressFormat.JPEG, 80, it) }
        save(list + Note(id, q, opts, null)); return id
    }

    /** What the game showed; an answer set by hand stays. */
    @Synchronized fun answer(id: Long, right: Int) { list.find { it.id == id && it.right == null }?.let { put(Note(id, it.q, it.opts, right)) } }

    private fun save(new: List<Note>) {
        Bank.write(file, new.joinToString("") { "${it.json().put("id", it.id).put("right", it.right)}\n" }); list = new
    }
}
