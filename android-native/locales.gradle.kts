// Applied by the editor app (app/build.gradle.kts) and by CineCraft Pro's
// editor module (mobile/cinecraft-camera/android/editor).

// The app's words: the same locale files the desktop reads
// (src/crates/concat/locales), turned into Android string resources at
// build time, so both apps speak the same 27 languages from one set of
// translations. A key `area.name` is R.string.area_name; `{0}` is the first
// argument of getString/stringResource. Only the keys the Kotlin asks for
// are written. Android then does the rest: the phone's language picks the
// file, right-to-left languages lay out mirrored, and Android 13+ lists the
// languages in the system's per-app language setting (locales_config.xml).
abstract class ConcatLocales : DefaultTask() {
    @get:InputDirectory
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val locales: DirectoryProperty

    @get:InputFiles
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val kotlin: ConfigurableFileCollection

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    // Android's resource folders take the old codes for Hebrew and
    // Indonesian on every version; the scripts of Chinese name the files
    // so that Hong Kong and Macau find Traditional too.
    private fun qualifier(code: String): String = when (code) {
        "en" -> "values"
        "he" -> "values-iw"
        "id" -> "values-in"
        "zh-Hans" -> "values-b+zh+Hans"
        "zh-TW" -> "values-b+zh+Hant"
        else -> if ('-' in code) "values-b+" + code.replace('-', '+') else "values-$code"
    }

    private fun xml(text: String, formatted: Boolean): String {
        var out = text
            .replace("\\", "\\\\")
            .replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace("'", "\\'").replace("\"", "\\\"")
            .replace("\n", "\\n")
        if (formatted) {
            out = out.replace("%", "%%")
            out = Regex("""\{(\d+)\}""").replace(out) { "%${it.groupValues[1].toInt() + 1}\$s" }
        }
        if (out.startsWith("@") || out.startsWith("?")) out = "\\" + out
        return out
    }

    @TaskAction
    fun run() {
        val wanted = sortedSetOf<String>()
        val ref = Regex("""R\.string\.([a-z][A-Za-z0-9]*(?:_[a-z][A-Za-z0-9]*)+)""")
        kotlin.asFileTree.matching { include("**/*.kt") }.forEach { file ->
            ref.findAll(file.readText()).forEach { wanted += it.groupValues[1].replace('_', '.') }
        }
        val slurper = groovy.json.JsonSlurper()
        val dir = locales.get().asFile
        val files = dir.listFiles { f -> f.extension == "json" }!!.sortedBy { it.nameWithoutExtension }
        @Suppress("UNCHECKED_CAST")
        val english = slurper.parse(dir.resolve("en.json")) as Map<String, Any>
        val missing = wanted.filter { english[it] !is String }
        if (missing.isNotEmpty()) {
            throw GradleException(
                "no English for ${missing.joinToString()}: add it to src/crates/concat/locales/en.json " +
                    "and run scripts/locales.py"
            )
        }
        val out = outputDir.get().asFile
        out.deleteRecursively()
        val languages = mutableListOf<Pair<String, String>>()
        for (file in files) {
            val code = file.nameWithoutExtension
            @Suppress("UNCHECKED_CAST")
            val data = slurper.parse(file) as Map<String, Any>
            @Suppress("UNCHECKED_CAST")
            val name = ((data["_"] as? Map<String, Any>)?.get("name") as? String) ?: code
            languages += code to name
            val body = StringBuilder("<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<!-- Made from src/crates/concat/locales/$code.json by the concatLocales task: edit that file. -->\n<resources>\n")
            for (key in wanted) {
                val value = data[key] as? String ?: continue
                val formatted = Regex("""\{\d+\}""").containsMatchIn(english[key] as String)
                val attr = if (formatted) "" else " formatted=\"false\""
                body.append("    <string name=\"${key.replace('.', '_')}\"$attr>${xml(value, formatted)}</string>\n")
            }
            body.append("</resources>\n")
            out.resolve(qualifier(code)).apply { mkdirs() }.resolve("strings.xml").writeText(body.toString())
        }
        // The languages, as the picker in Settings lists them: each in its
        // own words, English first.
        val ordered = languages.sortedBy { if (it.first == "en") "" else it.first }
        val list = StringBuilder("<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<resources>\n    <string-array name=\"concat_language_tags\" translatable=\"false\">\n")
        ordered.forEach { list.append("        <item>${it.first}</item>\n") }
        list.append("    </string-array>\n    <string-array name=\"concat_language_names\" translatable=\"false\">\n")
        ordered.forEach { list.append("        <item>${xml(it.second, false)}</item>\n") }
        list.append("    </string-array>\n</resources>\n")
        out.resolve("values").resolve("languages.xml").writeText(list.toString())
        val config = StringBuilder("<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<locale-config xmlns:android=\"http://schemas.android.com/apk/res/android\">\n")
        ordered.forEach { config.append("    <locale android:name=\"${it.first}\" />\n") }
        config.append("</locale-config>\n")
        out.resolve("xml").apply { mkdirs() }.resolve("locales_config.xml").writeText(config.toString())
    }
}

// Beside this file, whichever build applies it.
val here: File = buildscript.sourceFile!!.parentFile

tasks.register<ConcatLocales>("concatLocales") {
    locales.set(File(here, "../src/crates/concat/locales"))
    kotlin.from(File(here, "app/src/main/java"), File(here, "app/src/native/java"))
    outputDir.set(layout.buildDirectory.dir("generated/concatLocales/res"))
}
