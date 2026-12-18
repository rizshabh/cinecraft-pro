const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const checks = [];
const add = (name, ok, detail, severity = 'ERROR') => checks.push({name, ok, detail, severity});
const exists = p => fs.existsSync(path.join(root, p));
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

add('Android manifest theme resource', exists('android/app/src/main/res/values/styles.xml'), 'Manifest references @style/AppTheme.');
add('React Native Gradle plugin included', read('android/settings.gradle').includes('@react-native/gradle-plugin'), 'Settings must include the RN Gradle plugin build.');
add('Custom Android package registered', read('android/app/src/main/java/com/cinecraftpro/MainApplication.kt').includes('add(CineCameraPackage())'), 'CineCameraPackage is added to MainApplication.');
const pkg = JSON.parse(read('package.json'));
for (const dep of ['react-native', 'react-native-fs', 'react-native-video', 'react-native-image-picker', 'react-native-document-picker']) {
  add(`Dependency ${dep}`, !!(pkg.dependencies && pkg.dependencies[dep]), 'Declared in package.json.');
}
const packageSource = read('android/app/src/main/java/com/cinecraftpro/CineCameraPackage.kt');
for (const mod of ['CineCameraModule', 'CineMaskCompositorModule', 'CineVideoExportModule', 'CineMediaDecodeModule', 'CineGpuMaskRendererModule']) {
  add(`Android module ${mod}`, packageSource.includes(mod), 'Included in CineCameraPackage.');
}
add('iOS Xcode project', exists('ios/CineCraftPro.xcodeproj/project.pbxproj'), 'An Xcode project is required to compile and link the iOS native bridge sources.', 'BLOCKER');
add('Gradle wrapper', exists('android/gradlew'), 'A Gradle wrapper is recommended for reproducible Android builds.', 'WARNING');
add('Native dependency install', exists('node_modules'), 'Run npm install before native builds.', 'WARNING');
// --- Added in Stage 101 (Milestone 1): checks that encode defects found during the audit ---
const mainApp = read('android/app/src/main/java/com/cinecraftpro/MainApplication.kt');
add('Android SoLoader uses OpenSourceMergedSoMapping (RN 0.76)', mainApp.includes('OpenSourceMergedSoMapping'), 'SoLoader.init(this, false) crashes RN 0.76 at launch.');
add('Android ReactHost via getDefaultReactHost', mainApp.includes('getDefaultReactHost(') && !mainApp.includes('reactNativeHost.reactHost'), 'ReactNativeHost has no reactHost property.');
add('Gradle wrapper jar present', exists('android/gradle/wrapper/gradle-wrapper.jar') && exists('android/gradle/wrapper/gradle-wrapper.properties'), 'gradlew needs the wrapper jar and properties.');
const appGradle = read('android/app/build.gradle');
add('Release build has no debug-key fallback', !/signingConfigs\.debug/.test(appGradle), 'An unsigned release must never be mistaken for a shippable one.');
add('R8/ProGuard rules present', exists('android/app/proguard-rules.pro') && /minifyEnabled/.test(appGradle), 'Release shrinking needs keep rules for bridge classes.');
const manifest = read('android/app/src/main/AndroidManifest.xml');
add('App manifest has no INTERNET permission', !manifest.includes('android.permission.INTERNET'), 'The camera and studio are local-only; INTERNET comes only from the :editor module (speech model downloads) and the debug manifest (Metro).');
const editorManifestPath = 'android/editor/src/main/AndroidManifest.xml';
const editorWantsInternet = exists(editorManifestPath) && read(editorManifestPath).includes('android.permission.INTERNET');
add('Network use is in the privacy policy', !editorWantsInternet || /Speech model downloads/.test(read('docs/PRIVACY_POLICY.md')), 'The :editor module requests INTERNET, so docs/PRIVACY_POLICY.md must say what it downloads.');
add('Debug manifest allows Metro', exists('android/app/src/debug/AndroidManifest.xml'), 'Debug builds need INTERNET + cleartext to reach Metro.');
add('Android allowBackup disabled', /allowBackup="false"/.test(manifest), 'Project data must not be copied to cloud backups by default.');
const podfile = read('ios/Podfile');
add('Podfile iOS target derives from React Native', /min_ios_version_supported/.test(podfile), 'RN 0.76 requires iOS >= 15.1; a hard-coded 15.0 breaks pod install.');
add('Podfile target matches Xcode target', podfile.includes("target 'CineCraftPro'"), 'Pod target must equal the app target name.');
const plist = read('ios/CineCraftPro/Info.plist');
add('iOS camera usage string', plist.includes('NSCameraUsageDescription'), 'Required or iOS terminates the app on camera access.');
add('iOS microphone usage string', plist.includes('NSMicrophoneUsageDescription'), 'Required or iOS terminates the app on microphone access.');
add('iOS photo-library add usage string', plist.includes('NSPhotoLibraryAddUsageDescription'), 'Required by PHPhotoLibrary add-only access used when saving photos.');
const pbx = read('ios/CineCraftPro.xcodeproj/project.pbxproj');
for (const f of ['CineCamera.swift','CineCameraAnalysisEmitter.swift','CineCameraPreviewManager.swift','CineGpuMaskRenderer.swift','CineMaskCompositor.swift','CineMediaDecode.swift','CineVideoExport.swift','CineMaskComposite.metal']) {
  add(`Xcode target compiles ${f}`, pbx.includes(`${f} in Sources`), 'Native source must be in the app target Sources phase.');
}
add('Swift bridging header configured', pbx.includes('SWIFT_OBJC_BRIDGING_HEADER'), 'Swift native modules need the React bridging header.');
add('Release signing credentials not committed', !exists('android/app/release.keystore') && !exists('android/app/upload.keystore'), 'Keystores must never be in the repo.');
for (const d of ['PRIVACY_POLICY','FEATURE_MATRIX','KNOWN_LIMITATIONS','RELEASE_CHECKLIST']) add(`Doc ${d}.md`, exists(`docs/${d}.md`), 'Release documentation present.', 'WARNING');
for (const w of ['ci','android','ios']) add(`CI workflow ${w}.yml`, exists(`.github/workflows/${w}.yml`), 'Automated builds enable first real compile.', 'WARNING');
const failed = checks.filter(c => !c.ok);
for (const c of checks) {
  const status = c.ok ? 'PASS' : c.severity;
  process.stdout.write(`${status.padEnd(8)} ${c.name} — ${c.detail}\n`);
}
process.stdout.write(`\n${checks.length - failed.length}/${checks.length} checks passed; ${failed.length} item(s) need attention.\n`);
if (failed.some(c => c.severity === 'ERROR' || c.severity === 'BLOCKER')) process.exitCode = 1;
