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
- status: done（分支 craft-solver-t1 提交 f7f4bf4；修复轮 2 证据 evidence/T1-fix2-bench2-all.log、T1-fix2-bench2-all-mem.log、T1-fix2-bench2-graph.log、T1-fix2-mask.log、T1-fix2-review-rerun.log：三候选 V0 逐位不变，7 组禁用场景"共用图+回退"与"重建图"V0 相对差 ≤3e-14，单候选 CPU 4.8s、三候选 9.4s，驻留峰值 59.9MB、瞬时 91MB，全量 npm test 156 文件 1014 用例 0 失败）
- depends: T0
- evidence: 首版（分支 craft-solver-t1 提交 2894681）：evidence/T1-bench2-all-log.txt、T1-bench2-all.json（三候选 V0 40680.7845 / 51849.7716 / …，单候选 CPU 4.66–4.72s，三候选 12.4–12.5s，驻留峰值 54.4MB、瞬时 82MB）、T1-bench2-graph-log.txt（89.3 万动作 667 万分支与旧建图逐条一致）、T1-review-verify-all1.log（独立复核重跑）
- next: 修复轮 1 已完成并独立复核（分支提交 abc6049；evidence/T1-fix1-bench2-all.log、T1-fix1-bench2-all-mem.log、T1-fix1-bench2-graph.log、T1-fix1-review-rerun.log：三候选 V0 40680.7845 / 51849.7716 / 54058.3335，单候选 CPU 4.7s，三候选 8.9–9.1s，驻留峰值 49.9MB、瞬时 83MB，graphCore 17.83MB，分位数改为 4000 次抽样）。修复轮 2 进行中：禁用掩码回退到桶内次便宜成员、护栏节奏与 cost/lockTries 比对、rollout 同种子漂移根因、seal 后调用抛错、负值钳位告警、重型用例拆到 test/heavy、全量 npm test。复核通过后 T1 改 done。已知可再省的 CPU：初始策略前 7 轮 V0=∞（策略不可达目标），改用"先保证可达"的初始策略可少跑约 0.4s，留到 T2

## T2 宿主与时间片：utilityProcess + 25% 占空比 + 100ms 窗口采样
- status: blocked（2026-09-23 用户同意暂停，等 ../2026-09-23-iOS做装模拟器 T3 对拍结论再定优化方向；单核口径 10% 与 D9 36% 的冲突待拍板，见 doc/research/crafting/auto-plan-method-2026-09-23.md §6）
- depends: T1
- evidence: T2(a) 内核分块让出已完成并独立复核（分支提交 01d59f6：runner.ts、六处循环改生成器、solveCandidatesSliced；分块版与同步版逐位一致；取消 2–3ms；详解补 targetGainRates/targetLossRates，恒等式 Σuses×(gain−loss)=1；初始策略改"命中概率最大"后候选 1 轮数 28→24、同步 CPU 9.4s）。占空比实测 evidence/T2a-t2-final-duty-20-60.log、-25-75、-15-45、T2a-t2-duty-25-100.log、T2a-t2-duty-coarse.log：20/60 节拍 CPU 20.6s（同步 9.4s）、墙钟 67s、100ms 窗口 p50 27%、35–41% 窗口超 30%；2000/6000 同为 25% 占空比只要 9.9s——短片段被降频/调去小核，惩罚随片长而不随占空比；25/100 超线窗口 7% 但墙钟 106s。强制 gc 细粒度探针驻留峰值 67MB（建图期分页数组，seal 前），高于 60MB 开发线、低于 100MB。
- next: T2(b) 已在主仓分支 craft-solver-t2（提交 50120ba / 8fa1084 / e2d3767，未合入 main）完成移植、utilityProcess 宿主、ipc 三通道、preload 出口与 POT_CRAFT_BENCH 实测入口，独立复核证据 evidence/T2b-electron-bench-run1.json、run2.json：V0 逐位一致；1 秒窗口 p90 27–28%（节拍 200/800，200/600 为 38% 因周期 820ms 短于统计窗口）；footprint 增量 93–103MB 不稳定（根因：每轮重建的 CSR/ILU/BiCGSTAB 缓冲让 external 从 24MB 爬到 90MB，靠强制 gc 治标）；Electron 口径候选 1 CPU 6.2–6.3s 超 6s（gc 与采样开销）；宿主空闲退出撞新请求会丢孤儿进程。T2(c) 修复轮进行中：缓冲跨轮复用去掉 gc hack、host 竞态与取消时序、节拍改 250/750（周期 1s、25% 占空比）并与 200/800 对照实测、footprint 同口径采样。通过后请用户确认节拍，再合入 main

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
