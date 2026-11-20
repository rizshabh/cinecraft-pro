# React Native / Hermes keep rules are supplied by the RN Gradle plugin and AARs.
# Keep our native modules and view managers: they are looked up by name via the bridge.
-keep class com.cinecraftpro.** { *; }
-keepclassmembers class * { @com.facebook.react.bridge.ReactMethod *; }
-keepclassmembers class * { @com.facebook.react.uimanager.annotations.ReactProp *; }
