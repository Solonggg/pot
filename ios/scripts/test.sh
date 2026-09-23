#!/bin/bash
# 生成工程并在模拟器上跑单元测试；完整输出写 $LOG，返回 xcodebuild 的退出码。在 ios/ 下运行。
# POT_HEAVY=1 时做装单步对拍每组跑 20,000 次（默认 2,000）。
# author: wangjie
set -uo pipefail
DEV="${DEV:-iPhone 18 Pro}"
LOG="${LOG:-/tmp/pot-ios-test.log}"
# TEST_RUNNER_ 前缀的变量会去掉前缀传给模拟器里的测试进程
[ -n "${POT_HEAVY:-}" ] && export TEST_RUNNER_POT_HEAVY="$POT_HEAVY"
xcodegen generate --quiet || exit 1
xcodebuild test -project Pot.xcodeproj -scheme Pot -destination "platform=iOS Simulator,name=$DEV" -derivedDataPath build 2>&1 \
  | tee "$LOG" | grep -E "Test run|Test Suite|Executed|error:|passed|failed|\*\* TEST"
exit "${PIPESTATUS[0]}"
