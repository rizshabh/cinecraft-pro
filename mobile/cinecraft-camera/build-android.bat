@echo off
rem CineCraft Pro - one-command Android debug build (Windows).
rem Needs: Node 18+, JDK 17, Android SDK (set ANDROID_HOME). Run from the project root.
setlocal
cd /d "%~dp0"

where node >nul 2>nul || (echo [ERROR] Node.js not found. Install Node 18+ from nodejs.org & exit /b 1)
where java >nul 2>nul || (echo [ERROR] JDK 17 not found. Install Temurin 17 and set JAVA_HOME & exit /b 1)
if "%ANDROID_HOME%"=="" if not "%ANDROID_SDK_ROOT%"=="" set ANDROID_HOME=%ANDROID_SDK_ROOT%
if "%ANDROID_HOME%"=="" (echo [ERROR] ANDROID_HOME is not set. Install Android Studio or the command-line tools and set it. & exit /b 1)

echo sdk.dir=%ANDROID_HOME:\=/%> android\local.properties

set SDKM=%ANDROID_HOME%\cmdline-tools\latest\bin\sdkmanager.bat
if exist "%SDKM%" (
  echo Installing required SDK packages...
  (for /l %%i in (1,1,20) do @echo y) | "%SDKM%" --licenses >nul 2>nul
  call "%SDKM%" "platform-tools" "platforms;android-35" "build-tools;35.0.0" "ndk;26.1.10909125" || exit /b 1
) else (
  echo [WARN] cmdline-tools not found; assuming Android Studio already installed platform 35, build-tools 35.0.0 and NDK 26.1.10909125.
)

call npm ci --legacy-peer-deps || call npm install --legacy-peer-deps || exit /b 1

rem Arm64 only for speed. Remove the -P flag to build all four ABIs.
cd android
call gradlew.bat assembleDebug -PreactNativeArchitectures=arm64-v8a --stacktrace || (echo. & echo BUILD FAILED - send the output above to be fixed. & exit /b 1)

echo.
echo BUILD OK: android\app\build\outputs\apk\debug\app-debug.apk
echo Install on a phone with USB debugging:  adb install -r app\build\outputs\apk\debug\app-debug.apk
endlocal
