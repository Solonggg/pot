# 设计：做装自动方案重建

## 方案

保留现有抽象模型与通货单步规则（`desktop/src/shared/craft-solver/mdp/{state,actions,transition,step,macro,cost}.ts`、`behaviors/*`），重写求解内核的数据布局与求解算法，宿主改为 Electron utilityProcess。数据流：

1. **模板化建图**。旧建图对 89 万个 (状态, 动作) 逐个调用 `transition()`，每个动作建一份 JS 对象与转移；实测转移分布去重后只有 49,994 个模板（差向量 789 种）。新建图分两层：
   - 模板层：模板键 = 动作编码 × 决定分布的状态特征（命中向量、侧、minFloor、填充四计数、槽位标志）。每个模板算一次分布，存为 `(差向量 id, 概率)` 分支列表（Float64 概率，分支总数 76 万）。
   - 状态层：从起点 BFS，状态用 `packState` 整数 + 自建 Int32 开放寻址表做 id 映射；每个 (状态, 动作) 只存 `模板 id`（Int32）与 `成本`（Float32），按页分配的 TypedArray 承载，不再创建 `MdpAction`/`{action,cost}` 对象；动作编码打包进 Int32，输出阶段按需解码为文案。
   - 后继状态 = `packState(源) + 差向量的进制偏移`，再查表得 id；建图与改进步共用这一算法。
2. **策略迭代（精确）**。不再用乐观策略迭代的近似轮：
   - 评估：只物化当前策略的转移（32.7k 状态 × ≈10 条，3.8MB），Tarjan 缩点，单点块闭式回代，多点块统一用 ILU(0) 预条件 BiCGSTAB（自环预折叠），停止条件相对残差 ≤1e-12。T0 实测 10 个特大块合计 69ms。
   - 改进：遍历全部 (状态, 动作) 的模板分支，算 Q 取 argmin；并列（相对差 <1e-9）保持原动作。
   - 收敛判据：策略不再变化，或相邻两轮 V 相对变化 <1e-9。
   - 初始策略：每状态选"单步命中剩余目标概率 / 成本"最大的动作（只为少跑几轮，不影响结果）。
3. **输出复用评估器**。过程详解的访问次数 = 转置系统 `(I − P_πᵀ) v = e_start`，用同一套 SCC + BiCGSTAB；成本分布用固定策略下的第二矩线性系统（同矩阵、不同右端）算方差与 P10/P50/P90 的正态近似，再用 2000 次 rollout 校验并展示；候选打法按旧 D3 规则禁用通货重解，禁用只是删模板，以上一候选的 V/π 热启动。
4. **宿主**。`desktop/src/main` 用 `utilityProcess.fork` 起求解进程，`ipc.ts` 增加 `craftSolve` / `craftSolveProgress` / `craftSolveCancel`；求解循环按块推进，每块 ≤20ms 后 `await` 让出 ≥60ms（占空比 ≤25%），启动阶段同样受节拍约束；进程内每 100ms 采样 `process.cpuUsage` 自检并回传；`execArgv` 加 `--max-old-space-size=192` 作硬兜底；空闲 60 秒退出以归还内存。

## 取舍

| 备选 | 优点 | 缺点 | 结论 |
|------|------|------|------|
| 全量 CSR（Int32 后继 + Float32 概率）| 改进步无需解码，每遍 12ms | 转移表 53MB + 索引 7MB，加 V8 余量贴着 100MB；建图仍要对 89 万动作逐个算分布 | 放弃（内存无余量，建图 CPU 不降） |
| 模板 + 差向量 | 图本体 12.6–15.5MB；分布只算 5 万次，建图 CPU 预计降数倍 | 改进步每条转移多一次打包与哈希查表，推算每遍 0.2–0.35s | 采用 |
| 乐观策略迭代（旧） | 精确评估贵时省轮数 | 70 轮近似 GS 占 37% CPU；认证轮 8/13 轮截断，V 只准到 1e-5 | 放弃 |
| 策略迭代 + 稀疏 LU | 精确 | 10 块 9.96s/轮 | 放弃 |
| 策略迭代 + ILU(0)-BiCGSTAB | 10 块 69ms/轮，误差 ≤3.3e-11 | 需自写 ILU/BiCGSTAB（约 150 行） | 采用 |
| 聚合/解聚 | 理论上贴合近完全可分解链 | 实测加权 Galerkin 发散（逃逸率浮点零），最小残差版 500 轮只有 1 块达标 | 放弃 |
| 粗抽象（不分档） | 状态 −74%，求解 2.1s | 期望成本翻倍 | 放弃（D4） |
| worker_threads / 渲染进程 Worker | 基线小 | 与主进程/界面同 pid，不能单独限速与回收内存 | 放弃 |
| utilityProcess | 独立 pid、可 kill、退出即归还内存 | 空载 58MB（D2 不计入） | 采用 |
| 候选禁用：每候选重建图（旧） | 语义简单 | 三候选多建两次图，CPU +3.5s | 放弃 |
| 候选禁用：共用图 + 动作级掩码 + 桶内回退 | 只建一次图，热启动可直接沿用下标 | 需在建图时记录被支配成员（D7） | 采用 |

## 影响面

- 代码：`desktop/src/shared/craft-solver/mdp/` 新增 `templates.ts`（模板建图）、`graph.ts`（分页 TypedArray 与状态表）、`linear.ts`（SCC、ILU(0)、BiCGSTAB）、`solve.ts`（策略迭代）、`explain.ts`、`moments.ts`、`candidates.ts`；`desktop/src/main` 新增求解进程入口；`desktop/src/shared/ipc.ts` 加三条通道；`CraftSimView` 方案面板按 T3 原型改。
- 数据：不动 `game.db`；不新增表。
- 兼容：`behaviors/*` 接口不变，`effect-consistency` 等既有测试继续有效。
- 风险：① 模板键漏掉某个影响分布的状态特征会出错分布——用旧求解器全图逐 (状态,动作) 对拍分布一次做回归；② BiCGSTAB 在别的基底/目标组合上可能迭代数上升——按块记录迭代数，超过 200 次退回稀疏 LU 兜底；③ 100ms 窗口 30% 在 GC 尖峰下可能偶发超标——节拍留余量（25%）并采样自检。

## 内存预算（计算进程相对空载，推算）

| 项 | 字节 |
|---|---|
| 模板表（76 万分支 × 12B）+ 差向量字典 | 9.1MB |
| (状态, 动作) 索引（89 万 × (模板 id 4B + 成本 4B + 动作编码 2B + 预知轮数仅 lock 动作)）+ 页表 | 10MB（首版实测 24.4MB，含 Int32 编码与全量预知轮数各 3.5MB，修复轮压缩） |
| 状态表（packState Int32×2 + 开放寻址表 ×2 容量） | 1MB |
| 策略转移 CSR + 行偏移 | 3.8MB |
| V、Q 临时、policy、SCC 工作区、BiCGSTAB 8 个向量 | 3MB |
| ILU(0) 因子（按块，最大块 ≈ 26k 非零） | 1MB |
| V8 新生代与老生代余量 | 30MB |
| 合计 | ≈ 55MB，验收线 100MB |

首版实测（6T1，纯 node）：强制 gc 后驻留峰值 52–54MB；不强制 gc 的瞬时峰值 82–86MB，差额是建图期 90 万次 `transition()` 的临时对象与每轮评估的临时向量。开发口径按驻留峰值 ≤60MB；Electron 验收口径按 private 增量 ≤100MB（D2），utilityProcess 用 `--max-semi-space-size` 限制新生代以压低瞬时峰值。

## 测试策略（验收标准 → 测试层）

| 验收标准 | 测试层 | 怎么验 | 证据形式 |
|----------|--------|--------|----------|
| 1 V0 相对误差 ≤1e-5、首步一致 | 基准脚本（不进默认测试集） | 副本上 `bench.ts` 同输入跑新内核，与 40,680.80 对拍；另对 `real-item-cases` 的 3–4 目标用例逐个对拍旧求解器 | `evidence/T1-bench.log` |
| 2 heapUsed+arrayBuffers 峰值 ≤60MB；Electron private 增量 ≤100MB | 基准脚本 + Electron 实机 | `--trace-gc` 采样峰值；utilityProcess 内 `process.getProcessMemoryInfo()` 空载与峰值差 | `evidence/T1-mem.log`、`evidence/T2-mem.log` |
| 3 单候选 CPU ≤6s、三候选 ≤15s | 基准脚本 | `process.cpuUsage` 包住整段（含详解与分布） | `evidence/T1-bench.log` |
| 4 任意 100ms 窗口 ≤30% | Electron 实机 | 进程内每 100ms 采样 `process.cpuUsage` 增量/墙钟，全程输出，含启动 | `evidence/T2-duty.log` |
| 5 typecheck / test 通过 | 单元测试 | 模板分布对拍旧 `transition()`（抽样 2000 个 (状态,动作)）、ILU/BiCGSTAB 对拍稠密解、SCC、explain 恒等式（每目标净命中 1 次） | `evidence/T5-tests.log` |
| 6 界面截图核验 | 实机冒烟 | `POT_SHOT_VIEW=craftsim` 截图三态（计算中、结果、无解） | `evidence/T4-shot-*.png` |
