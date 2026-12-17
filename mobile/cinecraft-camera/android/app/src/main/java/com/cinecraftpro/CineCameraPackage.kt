package com.cinecraftpro

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class CineCameraPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(CineCameraModule(context), CineMaskCompositorModule(context), CineVideoExportModule(context), CineMediaDecodeModule(context), CineGpuMaskRendererModule(context), StudioModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    listOf(CineCameraPreviewManager(), StudioViewManager(), HdrImageViewManager())
}
