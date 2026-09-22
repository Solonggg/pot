# 任务：做装自动方案重建

<!-- 每个任务四字段：status / depends / evidence / next
     status 取值：todo | doing | blocked | 待真机回归 | done
     evidence：磁盘上真实存在的测试输出、日志或截图路径，done 前置条件
     next：一句话下一步，供下次开会话续上 -->

## T0 特大块线性求解实验：ILU(0)-BiCGSTAB 与聚合/解聚
- status: done
- depends:
- evidence: .vibeflow/specs/2026-09-22-做装自动方案重建/evidence/T0-measure3.txt（ILU(0)+BiCGSTAB 10 块 12–23 次迭代、单块 ≤15ms、误差 ≤3.3e-11、合计 69ms；聚合/解聚发散或 500 轮不达标；SOR ω>1 全发散）；脚本 doc/research/evidence/crafting-mdp-bench-20260922/measure3.ts
- next: 无；评估器定为 ILU(0)-BiCGSTAB（design.md）

## T1 求解内核原型（仍在副本上，不进 src）
- status: todo
- depends: T0
- evidence:
- next: 副本 `git worktree add <scratch>/mdp-old 26a1be3 --detach` + 软链 desktop/node_modules；按 design.md 实现模板化建图、分页 TypedArray、策略迭代 + SCC + ILU(0)-BiCGSTAB、过程详解复用、第二矩分布、候选热启动；用 bench.ts 同输入对拍 V0=40,680.80，记录 CPU 与峰值内存（验收 1–3）

## T2 宿主与时间片：utilityProcess + 25% 占空比 + 100ms 窗口采样
- status: todo
- depends: T1
- evidence:
- next: ipc.ts 加求解/进度/取消通道，主进程 fork utilityProcess，求解循环按块推进并让出；验收 4 与 2 的 Electron 口径

## T3 方案面板原型评审
- status: todo
- depends: T1
- evidence:
- next: 按记忆 ui-prototype-before-code 先出原型：候选卡、成本区间、每步结果、少见阶段折叠；评审通过后再改 CraftSimView

## T4 做装页落地与截图核验
- status: todo
- depends: T2, T3
- evidence:
- next: CraftSimView 接线，POT_SHOT 核验，更新 doc/architecture/crafting-solver.md

## T5 跑测试并留证据
- status: todo
- depends: T4
- evidence:
- next: 走 /vibe-flow:verify，重型基准用例单独命令运行不进默认测试集
