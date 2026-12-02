@echo off
rem Credential helper kosong untuk Docker di sesi SSH Windows.
rem Sesi SSH tidak bisa membuka Windows Credential Manager, sehingga helper bawaan
rem (desktop/wincred) gagal dengan "A specified logon session does not exist".
rem Helper ini selalu menjawab "tidak ada kredensial", jadi image publik diunduh tanpa login.
if "%~1"=="get" goto notfound
if "%~1"=="list" goto list
exit /b 0
:notfound
echo credentials not found in native keychain
exit /b 1
:list
echo {}
exit /b 0
