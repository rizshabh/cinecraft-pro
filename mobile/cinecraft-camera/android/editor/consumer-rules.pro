# The engine's bridge is found by name, and its bindings call the library
# through JNA, which reads classes, fields and methods by reflection.
-keep class app.concat.editor.engine.** { *; }
-keep class app.concat.editor.ConcatNative { *; }
-keep class uniffi.** { *; }
-keep class com.sun.jna.** { *; }
-keep class * implements com.sun.jna.** { *; }
-dontwarn java.awt.**
