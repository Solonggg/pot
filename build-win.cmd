@echo off
setlocal
chcp 65001 >nul

cd /d "%~dp0"
if errorlevel 1 goto :fail

set "OLD_HEAD="
for /f "delims=" %%i in ('git rev-parse HEAD 2^>nul') do set "OLD_HEAD=%%i"

echo [1/3] Pulling latest code...
git pull --ff-only
if errorlevel 1 goto :fail

set "NEW_HEAD="
for /f "delims=" %%i in ('git rev-parse HEAD 2^>nul') do set "NEW_HEAD=%%i"

set "NEED_INSTALL=0"
if not exist "%~dp0desktop\node_modules" set "NEED_INSTALL=1"
if defined OLD_HEAD if defined NEW_HEAD if /i not "%OLD_HEAD%"=="%NEW_HEAD%" (
  git diff --quiet "%OLD_HEAD%" "%NEW_HEAD%" -- desktop/package-lock.json
  if errorlevel 1 set "NEED_INSTALL=1"
)

cd /d "%~dp0desktop"
if errorlevel 1 goto :fail

if "%NEED_INSTALL%"=="1" (
  echo [2/3] Dependencies changed, running npm ci...
  call npm ci
  if errorlevel 1 goto :fail
) else (
  echo [2/3] Dependencies up to date, skipping npm ci.
)

echo [3/3] Building Windows app...
call npm run dist:win
if errorlevel 1 goto :fail

echo.
echo [OK] Build finished: %~dp0desktop\dist\win-unpacked\Pot.exe
if /i not "%~1"=="--no-pause" pause
exit /b 0

:fail
echo.
echo [ERROR] Build failed. Check the log above.
if /i not "%~1"=="--no-pause" pause
exit /b 1
