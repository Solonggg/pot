# 做装页「自动方案面板」界面原型（T3）

目录：`craft-plan-proto/`

| 文件 | 说明 |
|---|---|
| `index.html` | 原型本体，打开即用，顶栏切四个状态（计算中 / 结果 / 结果·展开 / 无解与缺价） |
| `index.src.html` | 原型源文件，数据位置留 `/*__DATA__*/` 占位 |
| `proto-data.json` | 原型用到的全部数字，由 `dump-stages.cjs` 实跑导出 |
| `dump-stages.cjs` | 取数脚本，在 `bench2-all.cjs` 基础上补了两件事：把 `stages[]` 完整写进 JSON（原脚本只写阶段数），并新增逐目标的「拿到 / 洗掉」统计 |
| `data/plan-data.json`、`data/run.log` | 取数脚本的原始输出与运行日志 |
| `shots/proto-A.png` 等 4 张 | 1440 宽、暗色，见下 |

原型只读本地数据，没有网络请求。本次没有改动 `/Users/wangjie/workspace/pot` 下任何文件。

## 一、用了哪些 tokens 和控件类

**全部取自现有设计系统，没有新增任何颜色。**

- tokens（逐字抄自 `desktop/src/renderer/src/styles/tokens.css`）：`--surface`、`--border`、`--border-soft`、`--gold`、`--gold-bright`、`--gold-dim`、`--gold-line`、`--fg`、`--fg-2`、`--muted`、`--faint`、`--success`、`--warn`、`--danger`、`--craft-prefix`/`-line`/`-bg`、`--craft-suffix`/`-line`/`-bg`、`--font-display`、`--font-body`、`--font-mono`、`--radius-ctl`、`--radius-pill`、`--seg-h`、`--fs-chip`、`--ease`。
- 控件类：`.regex-panel`（面板，14px 内边距 + `gold-bright` 14px 标题）、`.btn` / `.btn.small` / `.btn.ghost`、`.seg-group` + `.seg-btn`（「优先」三档、原型顶栏状态切换）、`.chip`、`.craft-col-head`。
- 做装页既有类：`.cs2-layout.cs2-layout-2`（左右两栏栅格不动）、`.cs2-plancol`、`.cs2-chip-groups` / `.cs2-chip-group` / `.cs2-chip`（已选目标不动）、`.cs2-illegal`（不可做提示不动）、`.cs2-hint`、`.cs2-note`。
- 新增类一律加 `cs2-ap-` 前缀（auto plan），只做布局和本域表现，没有重定义任何基础控件。密度照抄现有面板：11px 说明、10px 等宽数字、6~8px 行距。
- 四段条的颜色沿用旧原型已经过评审的语义：绿 `--success` = 前进、深灰 `#3a342a` = 停留、暗金 `--gold-dim` = 横移、红 `--danger` = 后退。
- 左栏在原型里是静态上下文（折叠态基底摘要 + 词缀两列），词缀文本取自 `shared/data/game.db` 的节杖 T1 真实词条，**没有做任何设计改动**。

## 二、和旧原型（T4-proto-*.png）相比改了什么

用户对旧原型的原话是「没有把每一步的结果写出来」。这一版的改动集中在过程详解：

1. **每个阶段多了「每次对 6 条目标的影响」表**：逐条目标两列——这一次**拿到**的概率、这一次**洗掉**的概率。旧原型完全没有这一块，只有一条合并的转移条。
2. **每次结果四段写全**：前进 / 停留 / 横移 / 后退各自的百分比都写成文字，不只画条。旧原型只画一条彩色条加「X% 转入阶段 N」。
3. **成 / 败分开写去向**：「成 → 阶段 N（p）」「败 → 阶段 M（p）」两行分列，并在分支多于两处时写「等 N 处」。旧原型把推进、原地、转出、回退混在一行。
4. **每阶段的花费口径写全**：平均用几次、每次多少 ex、占总花费百分之多少。旧原型只有「期望 N 轮」和阶段总价。
5. **通货名改用游戏内译名**：直接按 `costItems` 渲染，例如「高级混沌石 + 消减预兆」。求解器内部文案（`混沌石·削切·高阶`）在候选 1 指 Greater Chaos Orb、在候选 2 指 Perfect Chaos Orb，同一串文字指两种通货，界面上不能用。
6. **成本区间条三卡同一线性刻度**（0 到三卡 p90 的最大值 95,547 ex），旧原型用的是对数刻度。
7. **计算中状态改成逐候选的清单**（建图 / 打法 1 / 打法 2 / 打法 3），标明当前轮数与已出结果，可取消；并写明后台占用不超过单核 25%。

## 三、每个数字来自哪个字段

数据源：`scratchpad/craft-plan-proto/data/plan-data.json`，由 `dump-stages.cjs` 在节杖 + 物等 82 + 6 条 T1 目标 + 本机真实物价下实跑导出。候选 1 的 V0 = 40680.7845，与 `mdp-old/bench-out/bench2-all.json` 完全一致，说明是同一次口径的结果。

| 界面上的东西 | 字段 |
|---|---|
| 卡片大数字（期望花费） | `candidates[].moments.cost.exact.mean` |
| 区间条的条身、竖线、菱形 | `moments.cost.sampled.p10` / `.p50` / `.p90`（4,000 次模拟）、菱形是 `exact.mean` |
| 操作次数「一般 / 运气差 / 平均」 | `moments.ops.sampled.p50` / `.p90`、`moments.ops.exact.mean` |
| 「不用 X」 | `candidates[].without`，中文名查 `game.db` 的 `item.name_cn` |
| 卡片上的路线 | `stages[]` 按 `costItems` 组合合并、保持主线顺序，次数取 `uses` 之和；只列 `uses ≥ 0.5` 或花费占比 ≥ 1% 的 |
| 阶段号 | `stages[]` 的下标 + 1（求解器已按「进入这一阶段时平均已拿到几条目标」排好序） |
| 阶段通货 | `stages[].costItems[]`，`count > 1` 时带 ×N（如「远古颚骨 ×79 + 右旋死灵预兆 ×79」） |
| 平均用几次 / 阶段花费 / 每次多少 | `stages[].uses`、`.cost`、两者相除 |
| 占总花费 | `stages[].cost / candidates[].costSum` |
| 四段条与四个百分比 | `stages[].outcome.forward` / `.stay` / `.lateral` / `.backward` |
| 逐目标「拿到」 | `stages[].targetGainRates[k]`（**本次新增**：按策略转移逐条统计目标位由 miss 变 hit 的加权概率） |
| 逐目标「洗掉」 | `stages[].targetLossRates[k]`（**本次新增**：同上，hit 变 miss） |
| 成 → / 败 → / 不增不减 → | `stages[].forwardTo` / `.backwardTo` / `.lateralTo` 的 `to`（-1 表示完成）与 `prob`，条数取完整长度 |
| 折叠那一行 | `uses < 0.5` 且 `cost / costSum < 1%` 的阶段，候选 1 命中 6 个，合计 32 ex（0.08%） |
| 「平均要备的通货」 | `candidates[].bill[]` 前 6 条 |
| 计算中的耗时 | `stats.buildMs` = 1,642ms（写成 1.6 秒）、`rounds` = 28；预计 40 秒 = 三候选 CPU 9.4 秒 ÷ 25% 占空比 ≈ 37.5 秒 |
| 缺价名单 | `missingPrices`（见下方取舍点 5） |

格式：花费保留到整数 ex（小于 10 ex 保留一位）、概率用百分比（小于 1% 保留两位、小于 0.01% 写 `<0.01%`）、次数取整（小于 10 保留一位）。

## 四、待评审的取舍点

1. **「优先」三档在这个样本上排不出差别。** 省钱（均值）、省事（次数 p50）、稳（花费 p90）三种排序算出来都是 1 → 2 → 3，所以打法 1 同时挂了「最省钱 / 最省事 / 最稳」三个角标。要么保留三档（换基底或换目标时才分得开），要么去掉这个切换只留一种排序。原型里先保留。
2. **过程详解放在右栏（约 490px 宽）还是另开宽区。** 现在每阶段的 6 条目标表挤在 490px 里，名称列靠省略号截断（鼠标悬停看全文）。候选 1 展开后整页高 5,600px，要滚很久。备选是把详解做成覆盖左栏的宽抽屉。
3. **「拿到 / 洗掉」的口径是「每用一次的概率」，不是「这条目标最终会丢」。** 例如混沌石那一阶段单次洗掉暴击伤害加成只有 0.05%，但那一阶段平均要用 6,569 次。要不要同时给一个「这一阶段累计丢一次目标的概率」，需要拍板；累计口径要另算，不在现有字段里。
4. **路线只列了前 7 段，余下写「另有 N 段」。** 候选 1 主线合并后有 15 段，全列会占掉卡片一半高度。是截断、还是折叠成可展开。
5. **缺价状态的名单是借用的真实通货名。** 本次实测 `missingPrices` 为空（21 种通货全部有价），截图里那 5 个名字取自同一样本账单，只用来看版式，不是真的缺价。等真出现缺价样本时要再核一次。
