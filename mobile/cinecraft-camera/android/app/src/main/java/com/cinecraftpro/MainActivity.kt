package com.cinecraftpro

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: android.os.Bundle?) {
    super.onCreate(savedInstanceState)
    // The camera UI rotates its own controls; the window itself must never rotate (that stretched the preview).
    requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
    // Coming back from a landscape screen (home screen / lock screen while the phone lies sideways, or
    // screen off → on) Android morphs the window with a rotate-and-scale animation built from an old
    // screenshot: that was the "stretch". Jump-cut instead, and don't keep a screenshot of the camera
    // for the Recents screen (also better privacy: no viewfinder image is stored by the system).
    window.attributes = window.attributes.apply {
      rotationAnimation = android.view.WindowManager.LayoutParams.ROTATION_ANIMATION_JUMPCUT
    }
    if (android.os.Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false)
  }

  override fun getMainComponentName() = "CineCraftPro"
  override fun createReactActivityDelegate(): ReactActivityDelegate =
    DefaultReactActivityDelegate(this, mainComponentName, false)
}
