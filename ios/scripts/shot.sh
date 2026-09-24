#!/bin/bash
# 逐屏截图：把已编译的 Pot 装到模拟器，按 -pot.* 启动参数逐屏截图到 $1 目录。在 ios/ 下运行，先跑 scripts/run.sh 编译。
# author: wangjie
set -euo pipefail
DEV="${DEV:-iPhone 18 Pro}"
OUT="$1"
APP=build/Build/Products/Debug-iphonesimulator/Pot.app
BID=com.wangjie.pot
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
shot prices -pot.tab prices
shot price-detail -pot.tab prices -pot.detail YES
shot mods-list -pot.tab mods
shot mods-panel -pot.tab mods -pot.panel YES
shot mods-ilvl -pot.tab mods -pot.sheet ilvl
shot items -pot.tab items
shot item-detail -pot.tab items -pot.itemsGroup unique -pot.detail YES
shot settings -pot.tab settings
shot league -pot.tab settings -pot.sheet league
shot offline-cached -pot.tab prices -pot.offline YES
# 删掉物价缓存再截离线空态
rm -f "$(xcrun simctl get_app_container "$DEV" "$BID" data)/Library/Application Support/prices-cache.json"
shot offline-empty -pot.tab prices -pot.offline YES
shot league-fallback -pot.tab prices -pot.league "Settlers of Kalguur"
shot lang-tw -pot.tab prices -pot.lang tw
shot lang-en -pot.tab prices -pot.lang en
# 做装页各状态（细杖、繁中）
for s in empty progress sheet-exalt sheet-chaos sheet-bone stack retry blocked reveal socket base batch; do
  WAIT=8 shot "craft-$s" -pot.tab craft -pot.lang tw -pot.craftBase Warstaff -pot.craftState "$s"
done
shot craft-en -pot.tab craft -pot.lang en -pot.craftBase Warstaff -pot.craftState progress
shot craft-en-bone -pot.tab craft -pot.lang en -pot.craftBase Warstaff -pot.craftState sheet-bone
