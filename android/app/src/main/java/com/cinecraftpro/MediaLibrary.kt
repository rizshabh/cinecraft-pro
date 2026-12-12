package com.cinecraftpro

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import java.io.File

/**
 * The app's media library. The phone's gallery (MediaStore, folders Movies/CineCraft and
 * Pictures/CineCraft) is the single source of truth:
 *  - an item deleted in the phone's gallery disappears from the app automatically;
 *  - an item deleted in the app is deleted from the gallery too;
 *  - graded copies are added next to the original.
 * Without any storage permission, Android only lets the app see the items it created itself, so the
 * app never reads anyone else's photos.
 */
object MediaLibrary {
  data class Item(
    val uri: String, val name: String, val isVideo: Boolean, val mtimeMs: Long, val bytes: Long,
    val durationMs: Long, val width: Int, val height: Int,
  )

  private const val VIDEO_DIR = "Movies/CineCraft"
  private const val PHOTO_DIR = "Pictures/CineCraft"

  private fun privateDirs(ctx: Context) = listOfNotNull(
    ctx.getExternalFilesDir(Environment.DIRECTORY_MOVIES),
    ctx.getExternalFilesDir(Environment.DIRECTORY_PICTURES),
    ctx.filesDir,
  )

  private fun privateFiles(ctx: Context) = privateDirs(ctx)
    .flatMap { d -> d.listFiles()?.toList().orEmpty() }
    .filter { it.isFile && it.name.startsWith("CineCraft_") &&
      (it.name.endsWith(".mp4", true) || it.name.endsWith(".jpg", true)) }
    .distinctBy { it.absolutePath }

  @androidx.annotation.RequiresApi(29)
  private fun query(ctx: Context, video: Boolean): List<Item> {
    val collection = if (video) MediaStore.Video.Media.EXTERNAL_CONTENT_URI else MediaStore.Images.Media.EXTERNAL_CONTENT_URI
    val cols = mutableListOf(
      MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.DATE_ADDED,
      MediaStore.MediaColumns.DATE_MODIFIED, MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.WIDTH,
      MediaStore.MediaColumns.HEIGHT,
    )
    if (video) cols.add(MediaStore.Video.VideoColumns.DURATION)
    val out = mutableListOf<Item>()
    ctx.contentResolver.query(
      collection, cols.toTypedArray(),
      "${MediaStore.MediaColumns.RELATIVE_PATH} LIKE ?", arrayOf((if (video) VIDEO_DIR else PHOTO_DIR) + "%"),
      "${MediaStore.MediaColumns.DATE_ADDED} DESC",
    )?.use { c ->
      val id = c.getColumnIndexOrThrow(MediaStore.MediaColumns._ID)
      val name = c.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME)
      val added = c.getColumnIndexOrThrow(MediaStore.MediaColumns.DATE_ADDED)
      val size = c.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE)
      val w = c.getColumnIndexOrThrow(MediaStore.MediaColumns.WIDTH)
      val h = c.getColumnIndexOrThrow(MediaStore.MediaColumns.HEIGHT)
      val dur = if (video) c.getColumnIndexOrThrow(MediaStore.Video.VideoColumns.DURATION) else -1
      while (c.moveToNext()) {
        val bytes = c.getLong(size)
        if (bytes <= 0) continue
        out.add(Item(
          uri = ContentUris.withAppendedId(collection, c.getLong(id)).toString(),
          name = c.getString(name) ?: "", isVideo = video, mtimeMs = c.getLong(added) * 1000, bytes = bytes,
          durationMs = if (dur >= 0) c.getLong(dur) else 0, width = c.getInt(w), height = c.getInt(h),
        ))
      }
    }
    return out
  }

  /** Everything the app has captured, newest first. Also tidies up old private duplicates. */
  fun list(ctx: Context): List<Item> {
    if (Build.VERSION.SDK_INT < 29) {
      return privateFiles(ctx).filter { it.length() > 0 }.sortedByDescending { it.lastModified() }.map {
        Item("file://${it.absolutePath}", it.name, it.name.endsWith(".mp4", true), it.lastModified(), it.length(), 0, 0, 0)
      }
    }
    val items = (query(ctx, true) + query(ctx, false)).sortedByDescending { it.mtimeMs }
    // Older versions kept a second private copy of every capture. A private copy whose gallery twin
    // exists is a duplicate; one whose twin is gone was deleted by the user in the gallery. Either way
    // it goes (files still being written — a recording in progress — are left alone).
    val galleryNames = items.mapTo(HashSet()) { it.name }
    val now = System.currentTimeMillis()
    val orphans = mutableListOf<Item>()
    for (f in privateFiles(ctx)) {
      if (now - f.lastModified() < 120_000) continue
      if (f.name in galleryNames || f.length() == 0L) { f.delete(); continue }
      if (!legacyMigrated(ctx)) { f.delete(); continue } // old copy of something deleted in the gallery
      // Since this version a private file only remains when the gallery save failed: retry it.
      publishFile(ctx, f)?.let { orphans.add(it) }
    }
    markLegacyMigrated(ctx)
    return (items + orphans).sortedByDescending { it.mtimeMs }
  }

  private fun prefs(ctx: Context) = ctx.getSharedPreferences("cinecraft_media", Context.MODE_PRIVATE)
  private fun legacyMigrated(ctx: Context) = prefs(ctx).getBoolean("legacyMigrated", false)
  private fun markLegacyMigrated(ctx: Context) { prefs(ctx).edit().putBoolean("legacyMigrated", true).apply() }

  /** Copies a private file into the gallery and deletes the private copy. */
  @androidx.annotation.RequiresApi(29)
  private fun publishFile(ctx: Context, f: File): Item? = runCatching {
    val video = f.name.endsWith(".mp4", true)
    val uri = insertInto(ctx, f, f.name, video)
    f.delete()
    Item(uri.toString(), f.name, video, f.lastModified(), f.length(), 0, 0, 0)
  }.getOrNull()

  /** Inserts a finished file into Movies/CineCraft or Pictures/CineCraft. */
  @androidx.annotation.RequiresApi(29)
  fun insertInto(ctx: Context, src: File, displayName: String, video: Boolean): Uri {
    val resolver = ctx.contentResolver
    val collection = if (video) MediaStore.Video.Media.EXTERNAL_CONTENT_URI else MediaStore.Images.Media.EXTERNAL_CONTENT_URI
    val values = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, displayName)
      put(MediaStore.MediaColumns.MIME_TYPE, if (video) "video/mp4" else if (displayName.endsWith(".png", true)) "image/png" else "image/jpeg")
      put(MediaStore.MediaColumns.RELATIVE_PATH, if (video) VIDEO_DIR else PHOTO_DIR)
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val item = resolver.insert(collection, values) ?: error("The gallery refused the new item.")
    try {
      resolver.openOutputStream(item)?.use { out -> src.inputStream().use { it.copyTo(out) } } ?: error("Could not write to the gallery.")
      resolver.update(item, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
      return item
    } catch (e: Exception) {
      runCatching { resolver.delete(item, null, null) }
      throw e
    }
  }

  /** Deletes items the app owns. Returns the ones Android wants the user to confirm (not owned). */
  fun delete(ctx: Context, uris: List<String>): List<Uri> {
    val needConsent = mutableListOf<Uri>()
    for (s in uris) {
      val uri = Uri.parse(s)
      if (uri.scheme == "file") { uri.path?.let { File(it).delete() }; continue }
      // Only ever touch our own gallery folders.
      if (uri.authority != MediaStore.AUTHORITY) continue
      try {
        ctx.contentResolver.delete(uri, null, null)
      } catch (e: SecurityException) {
        needConsent.add(uri)
      }
    }
    return needConsent
  }

  fun safeName(original: String, suffix: String): String {
    val base = original.substringBeforeLast('.').let { if (it.startsWith("CineCraft_")) it else "CineCraft_$it" }
    val tag = suffix.replace(Regex("[^A-Za-z0-9]+"), "").take(16).ifEmpty { "Graded" }
    val stamp = java.text.SimpleDateFormat("HHmmss", java.util.Locale.US).format(java.util.Date())
    return "${base}_${tag}_$stamp"
  }

  val main = Handler(Looper.getMainLooper())
}
