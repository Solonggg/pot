#!/bin/bash
# 单重进程运行器：带 5 分钟看门狗，超时杀掉并记录。用法：run.sh <日志名> <node 参数...>
W=/private/tmp/claude-501/-Users-wangjie-workspace-pot/45d5b3a0-360a-4af1-86e5-469bc5f1e703/scratchpad/mdp-old
cd "$W" || exit 1
LOG="$W/bench-out/$1.log"; shift
export MDP_DEBUG=1
export NODE_PATH="$W/desktop/node_modules"
/usr/bin/time -l node --max-old-space-size=3072 "$@" > "$LOG" 2>&1 &
PID=$!
for i in $(seq 1 300); do
  sleep 1
  kill -0 $PID 2>/dev/null || break
done
if kill -0 $PID 2>/dev/null; then
  echo "[watchdog] 超过 300s，杀掉进程 $PID" | tee -a "$LOG"
  pkill -P $PID; kill $PID
fi
wait $PID
echo "[runner] exit=$? log=$LOG"
