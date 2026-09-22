#!/bin/zsh
# 后台 QoS 运行器：启动 node 后立刻 taskpolicy -b，运行期间每 0.5s 用 ps 记录 %cpu 与累计 CPU。
# 用法：DUTY_WORK=.. DUTY_REST=.. run-bg.sh <日志名> <node 参数...>
zmodload zsh/datetime
W=/private/tmp/claude-501/-Users-wangjie-workspace-pot/45d5b3a0-360a-4af1-86e5-469bc5f1e703/scratchpad/mdp-old
cd "$W" || exit 1
NAME=$1; shift
LOG="$W/bench-out/$NAME.log"
PSF="$W/bench-out/$NAME.ps.txt"
export MDP_DEBUG=1
export NODE_PATH="$W/desktop/node_modules"
/usr/bin/time -l node --max-old-space-size=3072 "$@" > "$LOG" 2>&1 &
TPID=$!
sleep 0.2
NPID=$(pgrep -P $TPID node | head -1)
[[ -z $NPID ]] && NPID=$TPID
if taskpolicy -b -p $NPID 2>>"$LOG"; then
  echo "[bg] taskpolicy -b 已应用到 node pid=$NPID (time pid=$TPID)"
else
  echo "[bg] taskpolicy -b 失败 pid=$NPID"
fi
: > "$PSF"
i=0
while kill -0 $TPID 2>/dev/null; do
  line=$(ps -o %cpu=,time= -p $NPID 2>/dev/null)
  [[ -n $line ]] && print -r -- "$EPOCHREALTIME $line" >> "$PSF"
  sleep 0.5
  i=$((i+1))
  if (( i > 600 )); then
    echo "[watchdog] 超过 300s，杀掉 node=$NPID time=$TPID" | tee -a "$LOG"
    kill $NPID 2>/dev/null; kill $TPID 2>/dev/null
    break
  fi
done
wait $TPID
echo "[runner] exit=$? log=$LOG ps=$PSF 采样=$(wc -l < "$PSF") 次"
