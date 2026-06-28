@echo off
REM 一键推送 + 打包。Claude 在沙箱里已 commit，但沙箱被防火墙挡住无法连 GitHub（22/443 均 403），
REM 所以推送与打包在本机执行。双击本文件即可。
chcp 65001 >nul
cd /d "%~dp0"

echo === 当前未推送的提交 ===
git --no-pager log --oneline origin/main..HEAD
echo.

echo === 推送到 GitHub (origin main) ===
git push origin main
if errorlevel 1 (
  echo.
  echo [失败] 推送出错，请检查网络 / GitHub 凭据后重试。
  pause
  exit /b 1
)

echo.
echo === Windows 打包 (npm run dist:win) ===
call npm run dist:win

echo.
echo === 完成 ===
pause
