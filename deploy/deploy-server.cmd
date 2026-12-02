@echo off
rem ==========================================================================
rem  Deploy Gempa NTT di server Windows (aman dijalankan lewat SSH).
rem  Pemakaian, dari folder Gempa-NTT:   deploy\deploy-server.cmd
rem  Syarat: Docker Desktop menyala, repo PABD-databrick-kel2 ada di sebelah
rem  folder Gempa-NTT, dan .env sudah diisi (dibuat otomatis bila belum ada).
rem ==========================================================================
setlocal EnableExtensions
cd /d "%~dp0.."
set "COMPOSE=docker compose -f docker-compose.server.yml"

rem --- 1. .env ---------------------------------------------------------------
if not exist ".env" (
  copy /y "deploy\server.env.example" ".env" >nul
  echo [info] .env belum ada, dibuat dari deploy\server.env.example.
)
set "WEB_PORT=8080"
set "SITE_PREFIX="
for /f "usebackq tokens=1,* delims==" %%a in (".env") do (
  if /i "%%a"=="WEB_PORT" set "WEB_PORT=%%b"
  if /i "%%a"=="SITE_PREFIX" set "SITE_PREFIX=%%b"
)

rem --- 2. Repo PABD ----------------------------------------------------------
findstr /b /i "PABD_DIR=" ".env" >nul 2>&1
if errorlevel 1 if not exist "..\PABD-databrick-kel2\serving\app\public_api.py" (
  echo [gagal] ..\PABD-databrick-kel2\serving\app\public_api.py tidak ditemukan.
  echo         Clone repo PABD di sebelah folder Gempa-NTT dan pastikan adapter /api/v1 sudah di-push.
  exit /b 1
)

rem --- 3. Docker tanpa Windows Credential Manager ---------------------------
set "DOCKER_CONFIG=%USERPROFILE%\.docker-gempa"
if not exist "%DOCKER_CONFIG%" mkdir "%DOCKER_CONFIG%"
>"%DOCKER_CONFIG%\config.json" echo {"credsStore":"none"}
set "PATH=%~dp0bin;%PATH%"

docker version >nul 2>&1
if errorlevel 1 (
  echo [gagal] Docker tidak bisa dihubungi. Nyalakan Docker Desktop di server, lalu ulangi.
  exit /b 1
)

rem --- 4. Build dan jalankan -------------------------------------------------
echo.
echo === [1/3] Membangun image API dan portal ===
%COMPOSE% build
if errorlevel 1 goto fail

echo.
echo === [2/3] Menyiapkan tabel Delta (pertama kali bisa 10-20 menit) ===
%COMPOSE% run --rm pipeline
if errorlevel 1 goto fail

echo.
echo === [3/3] Menjalankan API dan portal ===
%COMPOSE% up -d
if errorlevel 1 goto fail
%COMPOSE% ps

rem --- 5. Firewall (butuh hak admin; dilewati bila gagal) --------------------
netsh advfirewall firewall show rule name="Gempa NTT %WEB_PORT%" >nul 2>&1
if errorlevel 1 (
  netsh advfirewall firewall add rule name="Gempa NTT %WEB_PORT%" dir=in action=allow protocol=TCP localport=%WEB_PORT% >nul 2>&1
  if errorlevel 1 (
    echo [info] Aturan firewall untuk port %WEB_PORT% tidak bisa dibuat tanpa hak admin.
  ) else (
    echo [info] Port %WEB_PORT% dibuka di firewall Windows.
  )
)

echo.
echo Selesai. Tunggu sekitar 30 detik sampai status api dan web "healthy".
echo   Cek di server : curl http://127.0.0.1:%WEB_PORT%/healthz
echo   Buka portal   : http://^<ip-server^>:%WEB_PORT%%SITE_PREFIX%/
exit /b 0

:fail
echo.
echo [gagal] Deploy berhenti. Lihat pesan di atas, atau jalankan:
echo         %COMPOSE% logs --tail=50
exit /b 1
