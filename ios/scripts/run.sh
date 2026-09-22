#!/bin/bash
# 生成工程、编译并在模拟器里重新安装启动 Pot（启动日志写到 $1，可带 -pot.* 启动参数）。在 ios/ 下运行。
# author: wangjie
set -euo pipefail
DEV="${DEV:-iPhone 18 Pro}"
LOG="$1"; shift
xcodegen generate --quiet
xcodebuild -project Pot.xcodeproj -scheme Pot -destination "platform=iOS Simulator,name=$DEV" -derivedDataPath build build 2>&1 | grep -E "error:|BUILD (SUCCEEDED|FAILED)"
xcrun simctl install "$DEV" build/Build/Products/Debug-iphonesimulator/Pot.app
(xcrun simctl launch --console-pty --terminate-running-process "$DEV" com.wangjie.pot "$@" > "$LOG" 2>&1 &)
sleep 5
