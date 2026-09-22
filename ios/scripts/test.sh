#!/bin/bash
# 生成工程并在模拟器上跑单元测试；完整输出写 $LOG，返回 xcodebuild 的退出码。在 ios/ 下运行。
# author: wangjie
set -uo pipefail
DEV="${DEV:-iPhone 18 Pro}"
LOG="${LOG:-/tmp/pot-ios-test.log}"
xcodegen generate --quiet || exit 1
xcodebuild test -project Pot.xcodeproj -scheme Pot -destination "platform=iOS Simulator,name=$DEV" -derivedDataPath build 2>&1 \
  | tee "$LOG" | grep -E "Test run|Test Suite|Executed|error:|passed|failed|\*\* TEST"
exit "${PIPESTATUS[0]}"
