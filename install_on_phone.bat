@echo off
rem CineCraft Pro - build the debug APK and install it on the USB-connected phone.
rem Writes everything to install_log.txt next to this file.
setlocal
cd /d "%~dp0"
set "LOG=%~dp0install_log.txt"
echo ==== CineCraft install %date% %time% ==== > "%LOG%"

if "%ANDROID_HOME%"=="" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
set "ADB=%ANDROID_HOME%\platform-tools\adb.exe"
rem Gradle needs JDK 17+. Prefer Android Studio's bundled JDK, then any installed JDK 17/21.
set "JAVA_HOME="
for %%D in ("C:\Program Files\Android\Android Studio\jbr" "C:\Program Files\Android\Android Studio\jre") do if not defined JAVA_HOME if exist "%%~D\bin\java.exe" set "JAVA_HOME=%%~D"
if not defined JAVA_HOME for /d %%D in ("C:\Program Files\Java\jdk-2*" "C:\Program Files\Java\jdk-17*" "C:\Program Files\Eclipse Adoptium\jdk-21*" "C:\Program Files\Eclipse Adoptium\jdk-17*" "C:\Program Files\Microsoft\jdk-17*" "%USERPROFILE%\.jdks\*17*" "%USERPROFILE%\.jdks\*21*") do if not defined JAVA_HOME if exist "%%~D\bin\java.exe" set "JAVA_HOME=%%~D"
if not defined JAVA_HOME (echo STATUS=NO_JDK17 >> "%LOG%" & echo JDK 17 not found. Install Android Studio or Temurin 17. & pause & exit /b 1)
if not "%JAVA_HOME%"=="" set "PATH=%JAVA_HOME%\bin;%PATH%"
set "PATH=%ANDROID_HOME%\platform-tools;%PATH%"
echo ANDROID_HOME=%ANDROID_HOME% >> "%LOG%"
echo JAVA_HOME=%JAVA_HOME% >> "%LOG%"

echo [1/4] Checking phone...
"%ADB%" devices >> "%LOG%" 2>&1
"%ADB%" get-state >nul 2>nul || (echo NO PHONE FOUND - if it says unauthorized, tap Allow on the phone >> "%LOG%" & echo No phone found. Unlock it and allow USB debugging. & echo STATUS=NO_DEVICE >> "%LOG%" & pause & exit /b 1)

if not exist node_modules\react-native-svg (
  echo Installing new dependency react-native-svg...
  call npm install --legacy-peer-deps --no-audit --no-fund >> "%LOG%" 2>&1
)
if not exist node_modules (
  echo [2/4] Installing JS packages...
  call npm install --legacy-peer-deps >> "%LOG%" 2>&1 || (echo STATUS=NPM_FAILED >> "%LOG%" & pause & exit /b 1)
)

echo [3/4] Type-checking and building app (first build can take several minutes)...
call npx tsc --noEmit > tsc_log.txt 2>&1
echo TSC_EXIT=%errorlevel% >> "%LOG%"
cd android
rem Optimised release build (R8, no debug overhead), signed with this PC's debug key for local install.
set "APK=android\app\build\outputs\apk\release\app-release.apk"
call gradlew.bat assembleRelease -PcinecraftLocalInstall -PreactNativeArchitectures=arm64-v8a >> "%LOG%" 2>&1
if errorlevel 1 (
  echo Release build failed, falling back to debug build... >> "%LOG%"
  set "APK=android\app\build\outputs\apk\debug\app-debug.apk"
  call gradlew.bat assembleDebug -PreactNativeArchitectures=arm64-v8a >> "%LOG%" 2>&1 || (cd .. & echo STATUS=BUILD_FAILED >> "%LOG%" & echo Build failed - see install_log.txt & pause & exit /b 1)
)
cd ..
echo APK=%APK% >> "%LOG%"

echo [4/4] Installing on phone...
"%ADB%" install -r -d "%APK%" >> "%LOG%" 2>&1
if errorlevel 1 (
  echo Reinstalling after signature mismatch... >> "%LOG%"
  "%ADB%" uninstall com.cinecraftpro >> "%LOG%" 2>&1
  "%ADB%" install -r "%APK%" >> "%LOG%" 2>&1 || (echo STATUS=INSTALL_FAILED >> "%LOG%" & echo Install failed - see install_log.txt & pause & exit /b 1)
)
"%ADB%" shell am start -n com.cinecraftpro/.MainActivity >> "%LOG%" 2>&1
timeout /t 7 >nul
"%ADB%" exec-out screencap -p > phone_shot.png
echo STATUS=OK >> "%LOG%"
echo Installed and launched. You can close this window.
timeout /t 8 >nul
endlocal
