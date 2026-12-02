@echo off
rem ==========================================================================
rem  Siapkan Docker untuk sesi SSH di server Windows.
rem  Pemakaian, dari folder Gempa-NTT:   call deploy\docker-ssh-env.cmd
rem  Setelah itu, perintah compose lengkap tersimpan di variabel COMPOSE.
rem
rem  Sesi SSH tidak bisa membuka Windows Credential Manager, sehingga Docker
rem  gagal dengan "A specified logon session does not exist". Skrip ini memberi
rem  Docker folder konfigurasi sendiri dengan credential helper kosong, lalu
rem  menyambungkan kembali plugin compose dari folder konfigurasi bawaan.
rem ==========================================================================
set "DOCKER_CONFIG=%USERPROFILE%\.docker-gempa"
if not exist "%DOCKER_CONFIG%" mkdir "%DOCKER_CONFIG%"
if exist "%USERPROFILE%\.docker\cli-plugins\" if not exist "%DOCKER_CONFIG%\cli-plugins\" mklink /J "%DOCKER_CONFIG%\cli-plugins" "%USERPROFILE%\.docker\cli-plugins" >nul
set "GEMPA_PLUGINS=%ProgramFiles:\=/%/Docker/Docker/resources/cli-plugins"
>"%DOCKER_CONFIG%\config.json" echo {"credsStore":"none","cliPluginsExtraDirs":["%GEMPA_PLUGINS%"]}
set "PATH=%~dp0bin;%PATH%"

set "COMPOSE="
docker compose version >nul 2>&1 && set "COMPOSE=docker compose -f docker-compose.server.yml"
if not defined COMPOSE (
  where docker-compose >nul 2>&1 && set "COMPOSE=docker-compose -f docker-compose.server.yml"
)
if not defined COMPOSE (
  echo [gagal] Docker Compose tidak ditemukan. Pastikan Docker Desktop terpasang lengkap.
  exit /b 1
)
echo [info] Docker siap untuk sesi ini. Perintah compose: %COMPOSE%
exit /b 0
