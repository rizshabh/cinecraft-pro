// The full Concat editor (android-native/) as a module of CineCraft Pro.
// Same sources, resources and engine as the stand-alone app: nothing is
// copied. android-native/build-rust.sh makes the engine (jniLibs) and its
// bindings (uniffi); without them CineCraft Pro still builds, and hides the
// way in.
plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val native = rootProject.file("../../../android-native")
val hasEngine = File(native, "app/src/main/java/uniffi").isDirectory &&
    File(native, "app/src/main/jniLibs/arm64-v8a/libconcat_mobile.so").isFile
val concatVersion: String = Regex("""(?m)^version\s*=\s*"([^"]+)"""")
    .find(File(native, "../src/Cargo.toml").readText())
    ?.groupValues?.get(1)
    ?: throw GradleException("no version in src/Cargo.toml")

apply(from = File(native, "locales.gradle.kts"))

android {
    namespace = "app.concat.editor"
    compileSdk = 35

    defaultConfig {
        minSdk = 26
        consumerProguardFiles("consumer-rules.pro")
        buildConfigField("boolean", "ENGINE_BINDINGS", hasEngine.toString())
        buildConfigField("boolean", "SMOKE", "false")
        // A library has no version of its own; the editor's Settings shows these.
        buildConfigField("String", "VERSION_NAME", "\"$concatVersion\"")
        buildConfigField("int", "VERSION_CODE", concatVersion.substringBefore('-').split('.').map { it.toInt() }
            .let { (major, minor, patch) -> (1 shl 24) + (major shl 16) + (minor shl 8) + patch }.toString())
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures {
        compose = true
        buildConfig = true
    }

    sourceSets.getByName("main") {
        java.srcDir(File(native, "app/src/main/java"))
        if (hasEngine) java.srcDir(File(native, "app/src/native/java"))
        res.srcDir(File(native, "app/src/main/res"))
        assets.srcDir(File(native, "app/src/main/assets"))
        if (hasEngine) jniLibs.srcDir(File(native, "app/src/main/jniLibs"))
    }
}

androidComponents {
    onVariants { variant ->
        variant.sources.res?.addGeneratedSourceDirectory(tasks.named("concatLocales")) {
            it.property("outputDir") as DirectoryProperty
        }
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.12.01"))
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("net.java.dev.jna:jna:5.15.0@aar")
}
