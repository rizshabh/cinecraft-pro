@echo off
rem Saves a screenshot of the connected phone to phone_shot.png in this folder.
cd /d "%~dp0"
if "%ANDROID_HOME%"=="" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
"%ANDROID_HOME%\platform-tools\adb.exe" shell input keyevent KEYCODE_WAKEUP
"%ANDROID_HOME%\platform-tools\adb.exe" shell am start -n com.cinecraftpro/.MainActivity
timeout /t 5 >nul
"%ANDROID_HOME%\platform-tools\adb.exe" exec-out screencap -p > phone_shot.png
"%ANDROID_HOME%\platform-tools\adb.exe" shell wm size > phone_info.txt
"%ANDROID_HOME%\platform-tools\adb.exe" shell getprop ro.product.model >> phone_info.txt
"%ANDROID_HOME%\platform-tools\adb.exe" shell dumpsys window displays | findstr /i "cur= app= rotation" >> phone_info.txt
