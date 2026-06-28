# PoT 自动推送（后台常驻）。
# 背景：Claude 在沙箱里每次都会自动 git commit，但沙箱被防火墙挡住（GitHub 22/443 均返回 403），
# 无法在沙箱内 push。本脚本在你本机后台运行，检测到新提交就自动 git push，你无需再跑任何命令。
$ErrorActionPreference = 'Continue'
$repo = Split-Path -Parent $MyInvocation.MyCommand.Definition
Set-Location $repo
Write-Host "PoT auto-push 监视中: $repo  (Ctrl+C 退出)"
while ($true) {
  try {
    $local  = (git rev-parse HEAD 2>$null)
    $remote = (git rev-parse origin/main 2>$null)
    if ($local -and $local -ne $remote) {
      Write-Host ("[{0}] 新提交 {1} -> 推送中…" -f (Get-Date -Format 'HH:mm:ss'), $local.Substring(0,7))
      git push origin main 2>&1 | ForEach-Object { Write-Host "  $_" }
    }
  } catch { Write-Host "  推送出错: $_" }
  Start-Sleep -Seconds 8
}
