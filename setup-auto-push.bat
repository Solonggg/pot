@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "TASK=PoT Auto Push"
echo === 注册"开机自动推送"后台任务（一辈子只需运行这一次）===
schtasks /Create /TN "%TASK%" /TR "powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"%CD%\auto-push.ps1\"" /SC ONLOGON /RL LIMITED /F
if errorlevel 1 (
  echo.
  echo [失败] 注册失败。请右键本文件 -^> 以管理员身份运行，再试一次。
  pause
  exit /b 1
)
echo.
echo === 现在立即启动一次（以后每次开机会自动后台运行）===
schtasks /Run /TN "%TASK%"
echo.
echo 完成！从现在起：Claude 每次自动提交后，约 8 秒内会自动推送到 GitHub，你无需再跑任何命令。
echo.
echo 想停止自动推送时运行：  schtasks /Delete /TN "%TASK%" /F
pause
