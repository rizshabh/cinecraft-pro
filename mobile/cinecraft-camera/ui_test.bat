@echo off
cd /d "%~dp0"
if "%ANDROID_HOME%"=="" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
set "ADB=%ANDROID_HOME%\platform-tools\adb.exe"
"%ADB%" shell dumpsys window | findstr /i "mCurrentFocus" > t_focus.txt
"%ADB%" exec-out screencap -p > t_final.png
