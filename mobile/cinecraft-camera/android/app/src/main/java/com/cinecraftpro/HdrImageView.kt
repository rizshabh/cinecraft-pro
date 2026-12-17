package com.cinecraftpro

import android.app.Activity
import android.content.pm.ActivityInfo
import android.graphics.BitmapFactory
import android.os.Build
import android.widget.ImageView
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import java.util.concurrent.Executors

/**
 * Shows an Ultra HDR JPEG in real HDR: Android 14+ draws the gain map when the window is in HDR colour mode, which
 * this view switches on while it is on screen (and back off when it goes away). On SDR screens it shows the SDR base.
 */
class HdrImageView(private val rctx: ThemedReactContext) : ImageView(rctx) {
  private var uri: String? = null
  init { scaleType = ScaleType.FIT_CENTER }

  fun setUri(u: String?) {
    if (u == uri) return
    uri = u
    if (u == null) { setImageDrawable(null); return }
    loader.execute {
      val bmp = runCatching { BitmapFactory.decodeFile(android.net.Uri.parse(u).path) }.getOrNull()
      post { if (uri == u) setImageBitmap(bmp) }
    }
  }

  private fun activity(): Activity? = rctx.currentActivity
  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (Build.VERSION.SDK_INT >= 26) activity()?.window?.colorMode = ActivityInfo.COLOR_MODE_HDR
  }
  override fun onDetachedFromWindow() {
    if (Build.VERSION.SDK_INT >= 26) activity()?.window?.colorMode = ActivityInfo.COLOR_MODE_DEFAULT
    super.onDetachedFromWindow()
  }

  companion object { private val loader = Executors.newSingleThreadExecutor() }
}

class HdrImageViewManager : SimpleViewManager<HdrImageView>() {
  override fun getName() = "CineHdrImageView"
  override fun createViewInstance(ctx: ThemedReactContext) = HdrImageView(ctx)
  @ReactProp(name = "uri") fun setUri(v: HdrImageView, u: String?) { v.setUri(u) }
}
