# 模拟做装环节重设计实现计划

> **给代理式执行者：** 必须使用 `superpowers:subagent-driven-development`（推荐）或 `superpowers:executing-plans`，按任务逐项执行本计划。步骤统一使用复选框语法 `- [x]` 进行追踪。

**目标：** 将模拟做装求解从候选模板拼装升级为可测试的轻量状态矩阵搜索，并让 UI 展示可切换 Top-N 路径。

**架构：** 在 `src/shared/craft-solver` 内保留旧接口，新增状态、池过滤、动作传播和 beam search 小内核。`solvePaths()` 优先使用新搜索器，必要时回退旧实现，降低一次性迁移风险。UI 继续复用 `CraftSimView` 右侧结果面板，但增加当前候选选择状态、风险和不可达提示。

**技术栈：** TypeScript、React、Vitest、Electron Vite。

---

## 文件结构

- 新建 `src/shared/craft-solver/matrix-types.ts`：搜索状态、目标、边、路径上下文类型。
- 新建 `src/shared/craft-solver/matrix-state.ts`：初始状态构建、状态签名、目标命中、坏词识别、proximity。
- 新建 `src/shared/craft-solver/matrix-pool.ts`：统一词缀池过滤、权重和命中率计算。
- 新建 `src/shared/craft-solver/matrix-propagators.ts`：Transmutation、Augmentation、Regal、Exalted、Chaos、Annulment、Essence、Desecration、Socket 传播器。
- 新建 `src/shared/craft-solver/matrix-search.ts`：beam search、路径排序、旧 `CraftStep` 映射。
- 修改 `src/shared/craft-solver/index.ts`：导出新接口，`solvePaths()` 接入新搜索器并保留回退。
- 修改 `src/renderer/src/views/CraftSimView.tsx`：右侧候选列表可切换，展示当前候选 warning / blocked reason。
- 修改 `src/renderer/src/styles/craftsim.css`：补候选选中态与 warning 区样式。
- 修改 `src/renderer/src/i18n/locales/cn.ts`、`tw.ts`、`en.ts`：新增提示文案。
- 新建或修改 `test/shared/craft-solver/craft-matrix.test.ts`：矩阵核心测试。
- 修改 `test/shared/craft-solver/craft-paths.test.ts`：确认 `solvePaths()` 新行为兼容旧验收。
- 修改 `test/renderer/views/CraftSimView.test.tsx`：覆盖候选切换。
- 修改 `doc/feat/feat_20260628_craft_path_matrix.md`：更新交付记录。

## 任务 1：矩阵状态与池过滤

**文件：**
- 新建：`src/shared/craft-solver/matrix-types.ts`
- 新建：`src/shared/craft-solver/matrix-state.ts`
- 新建：`src/shared/craft-solver/matrix-pool.ts`
- 测试：`test/shared/craft-solver/craft-matrix.test.ts`

- [x] **步骤 1：写失败测试**

新增测试覆盖：

```ts
import { describe, expect, it } from 'vitest'
import { buildInitialState, stateSignature, targetProximity } from '@shared/craft-solver/matrix-state'
import { eligibleMods, hitChance } from '@shared/craft-solver/matrix-pool'
import type { SolverInput, SolMod } from '@shared/craft-solver'

const mod = (statId: string, gen: 'prefix' | 'suffix', weight: number, tier = 1, family = statId): SolMod =>
  ({ statId, family, gen, tier, ilvl: 1, weight })

const input = (extra: Partial<SolverInput> = {}): SolverInput => ({
  normal: [mod('life', 'prefix', 1000, 1), mod('life', 'prefix', 500, 2), mod('mana', 'prefix', 1000), mod('res', 'suffix', 1000)],
  desecrated: [],
  essence: [],
  socket: [],
  itemLevel: 82,
  rarity: 'rare',
  used: { prefix: 1, suffix: 0 },
  targets: [{ statId: 'life', gen: 'prefix', label: 'Life', maxTier: 1 }],
  ...extra
})

describe('craft matrix state and pool', () => {
  it('unknown existing affixes occupy slots but do not block target family', () => {
    const state = buildInitialState(input())
    expect(state.prefix).toHaveLength(1)
    expect(eligibleMods(state, input(), 'prefix').some((m) => m.family === 'life')).toBe(true)
  })

  it('state signature ignores affix order but keeps semantic flags', () => {
    const a = buildInitialState(input({ used: { prefix: 2, suffix: 0 } }))
    const b = { ...a, prefix: [...a.prefix].reverse() }
    expect(stateSignature(a)).toBe(stateSignature(b))
  })

  it('maxTier changes weighted hit chance', () => {
    const state = buildInitialState(input({ used: { prefix: 0, suffix: 0 } }))
    const strict = hitChance(eligibleMods(state, input(), 'prefix'), input().targets[0])
    const looseInput = input({ targets: [{ statId: 'life', gen: 'prefix', label: 'Life', maxTier: 2 }] })
    const loose = hitChance(eligibleMods(state, looseInput, 'prefix'), looseInput.targets[0])
    expect(loose).toBeGreaterThan(strict)
  })

  it('proximity decreases when target is present and increases with bad affixes', () => {
    const missing = buildInitialState(input({ used: { prefix: 0, suffix: 0 } }))
    const bad = buildInitialState(input({ used: { prefix: 1, suffix: 0 } }))
    const hit = buildInitialState(input({
      used: { prefix: 0, suffix: 0 },
      existingAffixes: [{ id: 'life-hit', statId: 'life', family: 'life', gen: 'prefix', tier: 1, source: 'target', target: true }]
    } as Partial<SolverInput>))
    expect(targetProximity(hit, input())).toBeLessThan(targetProximity(missing, input()))
    expect(targetProximity(bad, input())).toBeGreaterThanOrEqual(targetProximity(missing, input()))
  })
})
```

- [x] **步骤 2：运行测试并确认失败**

运行：`npm test -- --run test/shared/craft-solver/craft-matrix.test.ts`

预期：FAIL，失败原因为找不到 `matrix-state` / `matrix-pool` 模块。

- [x] **步骤 3：写最小实现**

实现类型、状态构建、签名、池过滤和命中率。`existingAffixes` 先通过类型扩展在新模块内部消费，不破坏旧 `SolverInput`。

- [x] **步骤 4：运行测试并确认通过**

运行：`npm test -- --run test/shared/craft-solver/craft-matrix.test.ts`

预期：PASS。

## 任务 2：动作传播器

**文件：**
- 新建：`src/shared/craft-solver/matrix-propagators.ts`
- 修改：`test/shared/craft-solver/craft-matrix.test.ts`

- [x] **步骤 1：写失败测试**

新增测试覆盖：

```ts
import { propagateAll } from '@shared/craft-solver/matrix-propagators'

it('propagates exalted target edges with weighted chance', () => {
  const state = buildInitialState(input({ rarity: 'rare', used: { prefix: 0, suffix: 0 } }))
  const edges = propagateAll(state, input())
  const exalt = edges.find((e) => e.action === 'Exalted Orb' && e.method === 'rng')
  expect(exalt).toBeTruthy()
  expect(exalt?.chance).toBeGreaterThan(0)
  expect(exalt?.next.prefix.some((a) => a.statId === 'life')).toBe(true)
})

it('propagates essence as deterministic crafted target and blocks second crafted target', () => {
  const withEssence = input({ rarity: 'magic', used: { prefix: 1, suffix: 0 }, essence: [{ statId: 'life', gen: 'prefix', essenceName: 'Essence of the Body', isPerfect: false, removes: false }] })
  const edges = propagateAll(buildInitialState(withEssence), withEssence)
  const essence = edges.find((e) => e.method === 'essence')
  expect(essence?.chance).toBe(1)
  expect(essence?.next.craftedUsed).toBe(true)
})

it('propagates annulment only when it can remove a bad affix', () => {
  const state = buildInitialState(input({ used: { prefix: 1, suffix: 0 } }))
  const annul = propagateAll(state, input()).find((e) => e.action === 'Orb of Annulment')
  expect(annul).toBeTruthy()
  expect(annul?.chance).toBeGreaterThan(0)
  expect(annul?.next.prefix).toHaveLength(0)
})

it('does not mark desecration as deterministic success', () => {
  const desInput = input({
    rarity: 'rare',
    desecrated: [mod('abyss', 'suffix', 1)],
    targets: [{ statId: 'abyss', gen: 'suffix', label: 'Abyss' }]
  })
  const edges = propagateAll(buildInitialState(desInput), desInput)
  const des = edges.find((e) => e.method === 'desecrate')
  expect(des).toBeTruthy()
  expect(des?.deterministic).toBe(false)
  expect(des?.chance).toBeGreaterThan(0)
  expect(des?.chance).toBeLessThan(1)
})
```

- [x] **步骤 2：运行测试并确认失败**

运行：`npm test -- --run test/shared/craft-solver/craft-matrix.test.ts`

预期：FAIL，失败原因为找不到 `matrix-propagators` 或传播器未返回边。

- [x] **步骤 3：写最小实现**

实现 `propagateAll(state, input)` 和以下动作：

- Transmutation。
- Augmentation。
- Regal。
- Exalted。
- Normal Essence。
- Perfect Essence。
- Desecration。
- Annulment。
- Chaos。
- Socket。

先覆盖测试中需要的核心行为，再补齐设计要求的通用限制。

- [x] **步骤 4：运行测试并确认通过**

运行：`npm test -- --run test/shared/craft-solver/craft-matrix.test.ts`

预期：PASS。

## 任务 3：beam search 与 solvePaths 接入

**文件：**
- 新建：`src/shared/craft-solver/matrix-search.ts`
- 修改：`src/shared/craft-solver/index.ts`
- 修改：`test/shared/craft-solver/craft-paths.test.ts`

- [x] **步骤 1：写失败测试**

新增测试覆盖：

```ts
it('finds a chaos cleanup path before adding the target', () => {
  const paths = solvePaths(baseInput({
    rarity: 'rare',
    used: { prefix: 1, suffix: 0 },
    essence: [],
    targets: [{ statId: 'life', gen: 'prefix', label: '+Life' }]
  }), { topN: 5 })

  expect(paths.some((p) => p.steps.some((s) => s.action === 'Chaos Orb' || s.action === 'Orb of Annulment'))).toBe(true)
})

it('returns blocked reasons when a target has no source', () => {
  const paths = solvePaths(baseInput({
    normal: [],
    essence: [],
    desecrated: [],
    socket: [],
    targets: [{ statId: 'missing', gen: 'prefix', label: 'Missing' }]
  }), { topN: 3 })
  expect(paths.length).toBeGreaterThan(0)
  expect(paths[0].warnings.join(' ')).toContain('不可达')
})
```

- [x] **步骤 2：运行测试并确认失败**

运行：`npm test -- --run test/shared/craft-solver/craft-paths.test.ts`

预期：FAIL，当前旧模板搜索不能稳定输出 cleanup 路径或 blocked reason。

- [x] **步骤 3：写最小实现**

实现 `solveMatrixPaths(input, options)`：

- 维护 frontier。
- 每步调用 `propagateAll`。
- 按 `stateSignature` 去重。
- 收集满足目标的路径。
- 无满足目标时返回一条带 warning 的不可达候选。
- 将 `CraftEdge` 映射成旧 `CraftStep`。
- `solvePaths()` 优先调用 `solveMatrixPaths()`；新搜索无正常候选时回退旧实现。

- [x] **步骤 4：运行核心路径测试**

运行：`npm test -- --run test/shared/craft-solver/craft-paths.test.ts test/shared/craft-solver/craft-solver.test.ts`

预期：PASS。

## 任务 4：UI 候选切换与风险展示

**文件：**
- 修改：`src/renderer/src/views/CraftSimView.tsx`
- 修改：`src/renderer/src/styles/craftsim.css`
- 修改：`src/renderer/src/i18n/locales/cn.ts`
- 修改：`src/renderer/src/i18n/locales/tw.ts`
- 修改：`src/renderer/src/i18n/locales/en.ts`
- 修改：`test/renderer/views/CraftSimView.test.tsx`

- [x] **步骤 1：写失败测试**

更新 UI 测试，断言候选按钮可点击并切换步骤展示；断言 warning 文案可见。

- [x] **步骤 2：运行测试并确认失败**

运行：`npm test -- --run test/renderer/views/CraftSimView.test.tsx`

预期：FAIL，当前 UI 只展示第一条完整候选，缺少当前候选状态切换。

- [x] **步骤 3：写最小实现**

- 增加 `selectedRank` state。
- 当 `pathPlans` 变化时重置为第一条。
- `plan` 改为当前候选。
- 候选列表按钮点击切换。
- warning / blockedReasons 在步骤前展示。
- i18n 增加风险、不可达、查看方案等文案。

- [x] **步骤 4：运行 UI 测试**

运行：`npm test -- --run test/renderer/views/CraftSimView.test.tsx`

预期：PASS。

## 任务 5：全量验证、App 截图和交付记录

**文件：**
- 修改：`doc/feat/feat_20260628_craft_path_matrix.md`

- [x] **步骤 1：运行相关自动化测试**

运行：

```bash
npm test -- --run test/shared/craft-model/craft-model.test.ts test/shared/craft-sim/craft-sim.test.ts test/shared/craft-solver/craft-solver.test.ts test/shared/craft-solver/craft-paths.test.ts test/shared/craft-solver/craft-matrix.test.ts test/renderer/views/CraftSimView.test.tsx
```

预期：PASS。

- [x] **步骤 2：运行类型检查**

运行：`npm run typecheck`

预期：PASS。

- [x] **步骤 3：启动 App**

运行：`npm run dev`

预期：Electron App 启动，终端无阻塞性编译错误。

- [x] **步骤 4：操作截图验证**

打开做装模拟页面，选择戒指或胸甲基底，勾选两个目标，确认：

- 候选列表显示 Top-N。
- 可点击切换候选。
- 推荐路径步骤显示完整。
- 风险或不可达提示不会遮挡布局。

保存截图到 `doc/feat/craft-matrix-app-verify.png`。

- [x] **步骤 5：更新交付记录**

记录：

- 新增模块。
- 自动化测试命令。
- App 截图路径。
- 已知限制。

- [x] **步骤 6：最终状态检查**

运行：

```bash
git status --short
git diff --stat
```

确认只包含本任务相关文件。

## 自审结果

- 覆盖 `requirements.md` 中多路径、概率、状态限制、UI 展示和验证要求。
- 覆盖 `design.md` 中状态、池、传播器、搜索、兼容旧接口、测试和 UI 调整。
- 未发现空洞待补内容。
- 新类型、函数和文件名在任务间保持一致。

