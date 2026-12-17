package com.cinecraftpro

import android.content.ContentValues
import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * The user's LUT library for LUT Studio, kept in the app's private storage (never uploaded).
 * Imports Adobe/Resolve .cube (3D and 1D) and HaldCLUT images; everything is stored as a normalised
 * float table so loading is instant.
 */
object LutLibrary {
  private const val MAX_SIZE = 65
  private fun dir(ctx: Context) = File(ctx.filesDir, "luts").apply { mkdirs() }
  private fun index(ctx: Context) = File(dir(ctx), "index.json")
  private val cache = HashMap<String, StudioLut>()

  @Synchronized fun list(ctx: Context): JSONArray =
    runCatching { JSONArray(index(ctx).readText()) }.getOrElse { JSONArray() }

  @Synchronized private fun saveIndex(ctx: Context, a: JSONArray) { index(ctx).writeText(a.toString()) }

  @Synchronized fun load(ctx: Context, id: String): StudioLut? {
    cache[id]?.let { return it }
    if (!id.matches(Regex("[A-Za-z0-9_-]{1,64}"))) return null
    val f = File(dir(ctx), "$id.lut")
    if (!f.exists()) return null
    val bytes = f.readBytes()
    val bb = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
    val size = bb.int
    if (size < 2 || size > MAX_SIZE) return null
    val data = FloatArray(size * size * size * 3) { bb.float }
    val meta = (0 until list(ctx).length()).map { list(ctx).getJSONObject(it) }.firstOrNull { it.optString("id") == id }
    return StudioLut(size, data, meta?.optString("name") ?: id).also { cache[id] = it }
  }

  @Synchronized fun delete(ctx: Context, id: String) {
    val a = list(ctx); val out = JSONArray()
    for (i in 0 until a.length()) if (a.getJSONObject(i).optString("id") != id) out.put(a.getJSONObject(i))
    saveIndex(ctx, out)
    File(dir(ctx), "$id.lut").delete()
    cache.remove(id)
  }

  @Synchronized fun rename(ctx: Context, id: String, name: String) {
    val a = list(ctx)
    for (i in 0 until a.length()) if (a.getJSONObject(i).optString("id") == id) a.getJSONObject(i).put("name", name.take(60))
    saveIndex(ctx, a)
  }

  /** Imports a .cube, a colour .dctl (baked to a 33³ LUT) or a HaldCLUT image from a content/file uri. Returns the library entry. */
  fun import(ctx: Context, uri: Uri, displayName: String?): JSONObject {
    val name = (displayName ?: uri.lastPathSegment ?: "LUT").substringAfterLast('/')
    val lower = name.lowercase()
    var source = "hald"
    val lut = if (lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".tif") || lower.endsWith(".tiff")) {
      parseHald(ctx, uri, name)
    } else {
      val text = ctx.contentResolver.openInputStream(uri)?.use { s ->
        val bytes = s.readBytes()
        require(bytes.size <= 40 * 1024 * 1024) { "This LUT file is too large." }
        String(bytes, Charsets.UTF_8)
      } ?: error("Could not read the file.")
      if (lower.endsWith(".dctl") || (!lower.endsWith(".cube") && text.contains("transform") && text.contains("__DEVICE__"))) {
        source = "dctl"
        try { StudioLut(33, Dctl.bake(text, 33), name.substringBeforeLast('.')) }
        catch (e: Dctl.DctlError) { error("DCTL: ${e.message}") }
      } else { source = "cube"; parseCube(text, name) }
    }
    return add(ctx, lut, name.substringBeforeLast('.'), source)
  }

  @Synchronized private fun add(ctx: Context, lut: StudioLut, name: String, source: String): JSONObject {
    val id = "lut_" + System.currentTimeMillis().toString(36) + (Math.random() * 1e6).toInt().toString(36)
    val bb = ByteBuffer.allocate(4 + lut.data.size * 4).order(ByteOrder.LITTLE_ENDIAN)
    bb.putInt(lut.size); lut.data.forEach { bb.putFloat(it) }
    File(dir(ctx), "$id.lut").writeBytes(bb.array())
    val entry = JSONObject().put("id", id).put("name", name.ifBlank { lut.title }.take(60)).put("size", lut.size)
      .put("source", source).put("created", System.currentTimeMillis())
    val a = list(ctx); a.put(entry); saveIndex(ctx, a)
    cache[id] = StudioLut(lut.size, lut.data, entry.getString("name"))
    return entry
  }

  /** Saves the current grade as a new library LUT (so it can be reused on any clip). */
  fun addBaked(ctx: Context, rgb: FloatArray, n: Int, name: String): JSONObject = add(ctx, StudioLut(n, rgb, name), name, "studio")

  fun parseCube(text: String, fallbackTitle: String): StudioLut {
    var size3 = 0; var size1 = 0; var title = fallbackTitle
    val dMin = floatArrayOf(0f, 0f, 0f); val dMax = floatArrayOf(1f, 1f, 1f)
    val values = ArrayList<Float>()
    for (raw in text.lineSequence()) {
      val line = raw.trim()
      if (line.isEmpty() || line.startsWith("#")) continue
      val parts = line.split(Regex("\\s+"))
      when (parts[0].uppercase()) {
        "TITLE" -> title = line.substringAfter("TITLE").trim().trim('"').ifBlank { title }
        "LUT_3D_SIZE" -> size3 = parts.getOrNull(1)?.toIntOrNull() ?: 0
        "LUT_1D_SIZE" -> size1 = parts.getOrNull(1)?.toIntOrNull() ?: 0
        "DOMAIN_MIN" -> for (k in 0..2) dMin[k] = parts.getOrNull(k + 1)?.toFloatOrNull() ?: 0f
        "DOMAIN_MAX" -> for (k in 0..2) dMax[k] = parts.getOrNull(k + 1)?.toFloatOrNull() ?: 1f
        "LUT_3D_INPUT_RANGE", "LUT_1D_INPUT_RANGE" -> {
          val a = parts.getOrNull(1)?.toFloatOrNull() ?: 0f; val b = parts.getOrNull(2)?.toFloatOrNull() ?: 1f
          for (k in 0..2) { dMin[k] = a; dMax[k] = b }
        }
        else -> {
          if (parts.size >= 3) {
            val r = parts[0].toFloatOrNull(); val g = parts[1].toFloatOrNull(); val b = parts[2].toFloatOrNull()
            if (r != null && g != null && b != null) { values.add(r); values.add(g); values.add(b) }
          }
        }
      }
    }
    if (size3 >= 2) {
      require(size3 <= 129) { "LUT size $size3 is not supported." }
      require(values.size >= size3 * size3 * size3 * 3) { "This .cube file is incomplete." }
      val src = FloatArray(size3 * size3 * size3 * 3) { values[it] }
      val identityDomain = dMin.all { it == 0f } && dMax.all { it == 1f }
      return if (identityDomain && size3 <= MAX_SIZE) StudioLut(size3, src, title)
      else resample(src, size3, dMin, dMax, minOf(size3, MAX_SIZE), title)
    }
    if (size1 >= 2) {
      require(values.size >= size1 * 3) { "This .cube file is incomplete." }
      val n = 33
      val out = FloatArray(n * n * n * 3)
      fun oneD(ch: Int, x: Float): Float {
        val t = ((x - dMin[ch]) / (dMax[ch] - dMin[ch])).coerceIn(0f, 1f) * (size1 - 1)
        val i = t.toInt().coerceAtMost(size1 - 2); val f = t - i
        return values[i * 3 + ch] * (1 - f) + values[(i + 1) * 3 + ch] * f
      }
      for (b in 0 until n) for (g in 0 until n) for (r in 0 until n) {
        val o = 3 * (r + n * (g + n * b))
        out[o] = oneD(0, r / (n - 1f)); out[o + 1] = oneD(1, g / (n - 1f)); out[o + 2] = oneD(2, b / (n - 1f))
      }
      return StudioLut(n, out, title)
    }
    error("Not a valid .cube LUT (no LUT_3D_SIZE).")
  }

  private fun resample(src: FloatArray, n: Int, dMin: FloatArray, dMax: FloatArray, outN: Int, title: String): StudioLut {
    val tmp = StudioLut(n, src, title)
    val out = FloatArray(outN * outN * outN * 3)
    val c = FloatArray(3)
    for (b in 0 until outN) for (g in 0 until outN) for (r in 0 until outN) {
      val x = floatArrayOf(r / (outN - 1f), g / (outN - 1f), b / (outN - 1f))
      for (k in 0..2) x[k] = (x[k] - dMin[k]) / (dMax[k] - dMin[k])
      trilinear(tmp, x[0], x[1], x[2], c)
      val o = 3 * (r + outN * (g + outN * b)); out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]
    }
    return StudioLut(outN, out, title)
  }

  fun trilinear(l: StudioLut, r: Float, g: Float, b: Float, out: FloatArray) {
    val n = l.size; val s = (n - 1).toFloat()
    val fr = r.coerceIn(0f, 1f) * s; val fg = g.coerceIn(0f, 1f) * s; val fb = b.coerceIn(0f, 1f) * s
    val r0 = minOf(n - 2, fr.toInt()); val g0 = minOf(n - 2, fg.toInt()); val b0 = minOf(n - 2, fb.toInt())
    val dr = fr - r0; val dg = fg - g0; val db = fb - b0
    var sr = 0f; var sg = 0f; var sb = 0f
    for (k in 0..1) for (j in 0..1) for (i in 0..1) {
      val w = (if (i == 0) 1 - dr else dr) * (if (j == 0) 1 - dg else dg) * (if (k == 0) 1 - db else db)
      if (w == 0f) continue
      val idx = 3 * ((r0 + i) + n * ((g0 + j) + n * (b0 + k)))
      sr += l.data[idx] * w; sg += l.data[idx + 1] * w; sb += l.data[idx + 2] * w
    }
    out[0] = sr; out[1] = sg; out[2] = sb
  }

  private fun parseHald(ctx: Context, uri: Uri, name: String): StudioLut {
    val opts = BitmapFactory.Options().apply { inScaled = false; inPreferredConfig = android.graphics.Bitmap.Config.ARGB_8888 }
    val bmp = ctx.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, opts) } ?: error("Could not read the HaldCLUT image.")
    try {
      val w = bmp.width
      require(w == bmp.height) { "A HaldCLUT image must be square." }
      val level = Math.cbrt(w.toDouble()).roundToInt()
      require(level * level * level == w) { "This image is not a HaldCLUT (side must be a cube number, e.g. 512 or 1728)." }
      val n = level * level
      val px = IntArray(w * w); bmp.getPixels(px, 0, w, 0, 0, w, w)
      var data = FloatArray(n * n * n * 3)
      for (i in 0 until n * n * n) {
        val p = px[i]
        data[3 * i] = ((p shr 16) and 0xff) / 255f; data[3 * i + 1] = ((p shr 8) and 0xff) / 255f; data[3 * i + 2] = (p and 0xff) / 255f
      }
      val lut = StudioLut(n, data, name)
      return if (n > MAX_SIZE) resample(lut.data, n, floatArrayOf(0f, 0f, 0f), floatArrayOf(1f, 1f, 1f), MAX_SIZE, name) else lut
    } finally { bmp.recycle() }
  }

  /** Writes a .cube to Download/CineCraft (visible in Files) and returns its file name. */
  fun exportCube(ctx: Context, rgb: FloatArray, n: Int, title: String): String {
    val safe = title.replace(Regex("[^A-Za-z0-9 _-]"), "").trim().ifEmpty { "CineCraft Look" }.take(48)
    val fileName = "$safe.cube"
    val text = GradeEngine.toCubeText(rgb, n, safe)
    return saveDownload(ctx, fileName, text.toByteArray(), "application/octet-stream")
  }

  /** Saves a file to Download/CineCraft; returns its display path. */
  fun saveDownload(ctx: Context, fileName: String, bytes: ByteArray, mime: String): String {
    if (Build.VERSION.SDK_INT >= 29) {
      val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
        put(MediaStore.MediaColumns.MIME_TYPE, mime)
        put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/CineCraft")
        put(MediaStore.MediaColumns.IS_PENDING, 1)
      }
      val item = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: error("Could not create the file.")
      try {
        ctx.contentResolver.openOutputStream(item)?.use { it.write(bytes) } ?: error("Could not write the file.")
        ctx.contentResolver.update(item, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
      } catch (e: Exception) { runCatching { ctx.contentResolver.delete(item, null, null) }; throw e }
    } else {
      @Suppress("DEPRECATION")
      val d = File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS), "CineCraft").apply { mkdirs() }
      File(d, fileName).writeBytes(bytes)
    }
    return "Download/CineCraft/$fileName"
  }

  /** Backup: every imported / saved LUT as .cube text. */
  fun backupLuts(ctx: Context): JSONArray {
    val out = JSONArray()
    val idx = list(ctx)
    for (i in 0 until idx.length()) {
      val e = idx.getJSONObject(i)
      val l = load(ctx, e.getString("id")) ?: continue
      out.put(JSONObject().put("id", e.getString("id")).put("name", e.optString("name")).put("cube", GradeEngine.toCubeText(l.data, l.size, e.optString("name"))))
    }
    return out
  }

  /** Restores LUTs from a backup; returns old id → new id. */
  fun restoreLuts(ctx: Context, luts: JSONArray): JSONObject {
    val map = JSONObject()
    for (i in 0 until luts.length()) {
      val e = luts.optJSONObject(i) ?: continue
      runCatching {
        val name = e.optString("name", "LUT")
        val added = add(ctx, parseCube(e.getString("cube"), name), name, "cube")
        map.put(e.optString("id"), added.getString("id"))
      }
    }
    return map
  }

  @Suppress("unused") private fun isPerfectSquare(x: Int) = sqrt(x.toDouble()).roundToInt().let { it * it == x }
}
