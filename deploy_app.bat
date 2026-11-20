@echo off
set "ADB=C:\Users\Carbi_developer\cc-toolchain\android-sdk\platform-tools\adb.exe"
set "APK=C:\Users\Carbi_developer\Downloads\CineCraftPro\CineCraftPro\android\app\build\outputs\apk\debug\app-debug.apk"

echo Reversing Metro port 8081...
"%ADB%" reverse tcp:8081 tcp:8081

echo Uninstalling previous incompatible signature package if present...
"%ADB%" uninstall com.cinecraftpro

echo Installing new freshly built app-debug.apk...
"%ADB%" install -r -d "%APK%"

echo Launching CineCraftPro MainActivity...
"%ADB%" shell am start -n com.cinecraftpro/.MainActivity
echo Done!
