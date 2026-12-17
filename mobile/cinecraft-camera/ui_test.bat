@echo off
cd /d "%~dp0"
if "%ANDROID_HOME%"=="" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
set "ADB=%ANDROID_HOME%\platform-tools\adb.exe"
mkdir rv 2>nul
"%ADB%" shell input tap 820 310
timeout /t 3 >nul
"%ADB%" exec-out screencap -p > rv\u1_home.png
"%ADB%" shell input tap 180 560
timeout /t 6 >nul
"%ADB%" exec-out screencap -p > rv\u2_editor.png
"%ADB%" shell input tap 817 1415
timeout /t 3 >nul
"%ADB%" exec-out screencap -p > rv\u3_wheels.png
"%ADB%" shell input tap 283 1415
timeout /t 5 >nul
"%ADB%" exec-out screencap -p > rv\u4_luts.png
"%ADB%" shell input tap 639 1415
timeout /t 2 >nul
"%ADB%" exec-out screencap -p > rv\u5_wb.png
echo done > rv\udone.txt
