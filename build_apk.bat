@echo off
set "JAVA_HOME=C:\Users\Carbi_developer\cc-toolchain\jdk"
set "ANDROID_HOME=C:\Users\Carbi_developer\cc-toolchain\android-sdk"
set "PATH=%JAVA_HOME%\bin;%ANDROID_HOME%\platform-tools;%PATH%"

cd /d "C:\Users\Carbi_developer\Downloads\CineCraftPro\CineCraftPro\android"
call .\gradlew.bat assembleDebug --no-daemon
