#!/bin/bash
# 原型截图：安装到模拟器，按启动参数逐屏截图到 $1 目录。
# author: wangjie
set -euo pipefail
DEV="${DEV:-iPhone 17 Pro}"
OUT="$1"
APP=build/Build/Products/Debug-iphonesimulator/PotProto.app
BID=com.wangjie.pot.proto
mkdir -p "$OUT"
xcrun simctl boot "$DEV" 2>/dev/null || true
xcrun simctl bootstatus "$DEV" -b >/dev/null
xcrun simctl status_bar "$DEV" override --time "9:41" --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3 || true
xcrun simctl install "$DEV" "$APP"
shot() {
  local name=$1; shift
  xcrun simctl terminate "$DEV" "$BID" 2>/dev/null || true
  xcrun simctl launch "$DEV" "$BID" "$@" >/dev/null
  sleep "${WAIT:-5}"
  xcrun simctl io "$DEV" screenshot "$OUT/$name.png" >/dev/null 2>&1
  echo "$name"
}
shot 01-prices -proto.tab prices
shot 02-prices-detail -proto.tab prices -proto.detail YES
shot 03-mods-panel -proto.tab mods
shot 04-mods-segment -proto.tab mods -proto.panel NO -proto.expand 2
shot 05-mods-sections -proto.tab mods -proto.panel NO -proto.modsLayout sections -proto.expand 1
shot 06-mods-armour -proto.tab mods -proto.panel NO -proto.modsBase "Body Armour|str_dex" -proto.expand 1
shot 07-items-list -proto.tab items
shot 08-items-grid -proto.tab items -proto.itemsLayout grid
shot 09-items-unique -proto.tab items -proto.itemsGroup unique
shot 10-items-unique-detail -proto.tab items -proto.itemsGroup unique -proto.detail YES
shot 11-settings -proto.tab settings
