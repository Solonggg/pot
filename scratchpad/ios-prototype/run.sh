#!/bin/bash
# 编译并在模拟器里重新安装启动原型（启动日志写到 $1，可带 -proto.* 启动参数）。
# author: wangjie
set -euo pipefail
DEV="${DEV:-iPhone 18 Pro}"
LOG="$1"; shift
xcodebuild -project PotProto.xcodeproj -scheme PotProto -destination "platform=iOS Simulator,name=$DEV" -derivedDataPath build build 2>&1 | grep -E "error:|BUILD (SUCCEEDED|FAILED)"
xcrun simctl install "$DEV" build/Build/Products/Debug-iphonesimulator/PotProto.app
(xcrun simctl launch --console-pty --terminate-running-process "$DEV" com.wangjie.pot.proto "$@" > "$LOG" 2>&1 &)
sleep 5
