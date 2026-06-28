# 模拟做装环节重构实现计划

> **给执行者：** 按任务逐项执行。每个生产实现前必须先写失败测试并确认 RED，再写最小实现确认 GREEN。每完成一个任务就提交并推送。

**目标：** 把模拟做装页从 family 勾选方案生成器重构为支持起始物品、目标 T 级、动作传播和路径解释的可用状态模拟器。

**架构：** 在 `src/shared/craft-solver` 内新增轻量状态模拟器，保留旧 `solvePaths()` 作为兼容入口。页面 `CraftSimView` 改为编辑起始物品与目标词缀，再调用新 `solveCraftRoutes()` 输出 Top-N 路线和不可达原因。

**技术栈：** TypeScript、React、Vitest、Electron Vite、当前 `craft.json` 数据。

---

## 文件结构

- 新建 `src/shared/craft-solver/types.ts`：tier 约束、词缀实例、物品状态、目标、动作边、路线结果类型。
- 新建 `src/shared/craft-solver/state.ts`：状态构建、目标分析、wanted/unwanted、签名、槽位与删除池工具。
- 新建 `src/shared/craft-solver/pool.ts`：基于 `SolMod[]` 的词缀池过滤、tier 权重、命中概率。
- 新建 `src/shared/craft-solver/propagators.ts`：Transmute/Augment/Regal/Exalt/Annul/Chaos/Essence/Desecration/Socket 动作传播。
- 新建 `src/shared/craft-solver/search.ts`：beam search、路径回溯、排序、兼容结果转换。
- 修改 `src/shared/craft-solver/index.ts`：导出新 API；保留旧 API；旧 `solvePaths()` 通过适配器接入新路线，必要时回退旧逻辑。
- 修改 `src/renderer/src/views/CraftSimView.tsx`：起始词缀编辑、目标 T 级编辑、路线切换、原因/公式展示。
- 修改 `src/renderer/src/styles/craftsim.css`：新页面布局和紧凑控件样式。
- 修改 `src/renderer/src/i18n/locales/cn.ts`、`tw.ts`、`en.ts`：新增页面文案。
- 新建 `test/shared/craft-solver/craft-routes.test.ts`：新核心模型和搜索测试。
- 修改 `test/shared/craft-solver/craft-paths.test.ts`：兼容旧入口。
- 修改 `test/renderer/views/CraftSimView.test.tsx`：覆盖 T 级目标 UI。
- 新建 `doc/feat/feat_20260628_craft_sim_rebuild.md`：交付记录。

## 任务 1：核心类型、目标分析、签名

**文件：**
- 新建：`src/shared/craft-solver/types.ts`
- 新建：`src/shared/craft-solver/state.ts`
- 新建测试：`test/shared/craft-solver/craft-routes.test.ts`
- 修改：`src/shared/craft-solver/index.ts`

- [ ] **步骤 1：写 RED 测试**

在 `test/shared/craft-solver/craft-routes.test.ts` 写入：

```ts
import { describe, expect, it } from 'vitest'
import {
  analyzeTargets,
  makeUnknownAffix,
  stateSignature,
  type CraftItemState,
  type TargetAffixSpec
} from '@shared/craft-solver'

const baseState = (extra?: Partial<CraftItemState>): CraftItemState => ({
  baseCode: 'Body Armour',
  itemLevel: 82,
  rarity: 'rare',
  corrupted: false,
  prefix: [],
  suffix: [],
  sockets: [],
  craftedUsed: false,
  desecratedUsed: false,
  ...extra
})

const target = (extra?: Partial<TargetAffixSpec>): TargetAffixSpec => ({
  targetId: 'life-t2',
  statId: 'life',
  family: 'Life',
  gen: 'prefix',
  label: '+生命',
  tier: { mode: 'minimum', tier: 2 },
  source: 'normal',
  required: true,
  ...extra
})

describe('craft route state analysis', () => {
  it('已有同 family 但 tier 不满足目标时判定为 unwanted 且目标缺失', () => {
    const state = baseState({
      prefix: [{
        instanceId: 'p1',
        statId: 'life',
        family: 'Life',
        gen: 'prefix',
        tier: 4,
        ilvl: 20,
        weight: 1000,
        source: 'normal',
        fractured: false,
        crafted: false,
        corrupted: false,
        label: 'T4 Life'
      }]
    })

    const result = analyzeTargets(state, [target()])

    expect(result.satisfied).toHaveLength(0)
    expect(result.missing.map((t) => t.targetId)).toEqual(['life-t2'])
    expect(result.unwanted.map((a) => a.instanceId)).toEqual(['p1'])
    expect(result.blocked.some((b) => b.reason.includes('低于目标 T 级'))).toBe(true)
  })

  it('unknown 词缀只占槽不占 family，签名稳定', () => {
    const state = baseState({ prefix: [makeUnknownAffix('u1', 'prefix')] })

    expect(analyzeTargets(state, [target()]).blocked).toEqual([])
    expect(stateSignature(state)).toBe(stateSignature({ ...state, prefix: [...state.prefix] }))
  })

  it('exact T2 不接受 T1，minimum T2 接受 T1', () => {
    const state = baseState({
      prefix: [{
        instanceId: 'p1',
        statId: 'life',
        family: 'Life',
        gen: 'prefix',
        tier: 1,
        ilvl: 82,
        weight: 100,
        source: 'normal',
        fractured: false,
        crafted: false,
        corrupted: false,
        label: 'T1 Life'
      }]
    })

    expect(analyzeTargets(state, [target({ tier: { mode: 'minimum', tier: 2 } })]).satisfied).toHaveLength(1)
    expect(analyzeTargets(state, [target({ tier: { mode: 'exact', tier: 2 } })]).satisfied).toHaveLength(0)
  })
})
```

- [ ] **步骤 2：运行 RED**

运行：

```bash
npm test -- --run test/shared/craft-solver/craft-routes.test.ts
```

预期：失败，原因是新导出函数和类型不存在。

- [ ] **步骤 3：实现最小核心模型**

实现 `types.ts`、`state.ts` 并在 `index.ts` 导出：

- `TargetTierMode`
- `TargetTierConstraint`
- `CraftAffixInstance`
- `CraftItemState`
- `TargetAffixSpec`
- `TargetAnalysis`
- `makeUnknownAffix()`
- `tierMatches()`
- `analyzeTargets()`
- `stateSignature()`

关键规则：

- `unknown` 不加入 occupied family。
- `minimum` 使用 `actualTier <= targetTier`。
- `exact` 使用 `actualTier === targetTier`。
- 已有同 family/stat 但 tier 不满足时加入 unwanted，并记录 blocked reason。
- 腐化且未满足目标时 `canExpand` 为 false。

- [ ] **步骤 4：运行 GREEN**

运行：

```bash
npm test -- --run test/shared/craft-solver/craft-routes.test.ts
```

预期：通过。

- [ ] **步骤 5：提交推送**

```bash
git add src/shared/craft-solver/types.ts src/shared/craft-solver/state.ts src/shared/craft-solver/index.ts test/shared/craft-solver/craft-routes.test.ts
git commit -m "feat(craft-sim): add craft route state model"
git push
```

## 任务 2：词缀池与 tier 概率

**文件：**
- 新建：`src/shared/craft-solver/pool.ts`
- 修改：`test/shared/craft-solver/craft-routes.test.ts`
- 修改：`src/shared/craft-solver/index.ts`

- [ ] **步骤 1：写 RED 测试**

追加测试：

```ts
import { evaluatePoolHit, type SolMod } from '@shared/craft-solver'

const mods: SolMod[] = [
  { statId: 'life', family: 'Life', gen: 'prefix', tier: 1, ilvl: 80, weight: 100 },
  { statId: 'life', family: 'Life', gen: 'prefix', tier: 2, ilvl: 70, weight: 200 },
  { statId: 'life', family: 'Life', gen: 'prefix', tier: 3, ilvl: 60, weight: 300 },
  { statId: 'mana', family: 'Mana', gen: 'prefix', tier: 1, ilvl: 1, weight: 400 }
]

it('按 tier 模式计算目标权重和命中概率', () => {
  const state = baseState()
  const minimum = evaluatePoolHit(mods, state, target({ tier: { mode: 'minimum', tier: 2 } }))
  const exact = evaluatePoolHit(mods, state, target({ tier: { mode: 'exact', tier: 2 } }))

  expect(minimum.totalWeight).toBe(1000)
  expect(minimum.targetWeight).toBe(300)
  expect(minimum.chance).toBeCloseTo(0.3)
  expect(exact.targetWeight).toBe(200)
  expect(exact.chance).toBeCloseTo(0.2)
})

it('已占用 family 会从新增池排除', () => {
  const state = baseState({
    suffix: [{
      instanceId: 's1',
      statId: 'mana',
      family: 'Mana',
      gen: 'suffix',
      tier: 1,
      ilvl: 1,
      weight: 1,
      source: 'normal',
      fractured: false,
      crafted: false,
      corrupted: false,
      label: 'mana'
    }]
  })

  const hit = evaluatePoolHit(mods, state, target({ statId: 'mana', family: 'Mana', gen: 'prefix' }))
  expect(hit.targetWeight).toBe(0)
  expect(hit.blockedReasons.some((r) => r.includes('family 已占用'))).toBe(true)
})
```

- [ ] **步骤 2：运行 RED**

```bash
npm test -- --run test/shared/craft-solver/craft-routes.test.ts
```

预期：失败，`evaluatePoolHit` 不存在。

- [ ] **步骤 3：实现词缀池函数**

实现：

- `occupiedFamilies(state)`
- `eligibleMods(mods, state, gen)`
- `targetWeightForTier(mods, target)`
- `evaluatePoolHit(mods, state, target)`

- [ ] **步骤 4：运行 GREEN**

```bash
npm test -- --run test/shared/craft-solver/craft-routes.test.ts
```

- [ ] **步骤 5：提交推送**

```bash
git add src/shared/craft-solver/pool.ts src/shared/craft-solver/index.ts test/shared/craft-solver/craft-routes.test.ts
git commit -m "feat(craft-sim): add tier aware affix pool"
git push
```

## 任务 3：动作传播与路径搜索

**文件：**
- 新建：`src/shared/craft-solver/propagators.ts`
- 新建：`src/shared/craft-solver/search.ts`
- 修改：`src/shared/craft-solver/index.ts`
- 修改：`test/shared/craft-solver/craft-routes.test.ts`

- [ ] **步骤 1：写 RED 测试**

追加测试：

```ts
import { solveCraftRoutes } from '@shared/craft-solver'

it('稀有装缺 T1 目标时生成 Exalted 路径并显示权重公式', () => {
  const result = solveCraftRoutes({
    state: baseState(),
    targets: [target({ tier: { mode: 'exact', tier: 1 } })],
    pools: { normal: mods, desecrated: [], essence: [], socket: [] }
  }, { topN: 3, maxDepth: 2 })

  expect(result.routes[0].steps[0].action).toBe('Exalted Orb')
  expect(result.routes[0].successRate).toBeCloseTo(0.1)
  expect(result.routes[0].steps[0].formula).toContain('100 / 1000')
})

it('已有低 T 坏词时优先生成 Annul 清理再 Exalt 的路径', () => {
  const result = solveCraftRoutes({
    state: baseState({
      prefix: [{
        instanceId: 'bad-life',
        statId: 'life',
        family: 'Life',
        gen: 'prefix',
        tier: 4,
        ilvl: 1,
        weight: 100,
        source: 'normal',
        fractured: false,
        crafted: false,
        corrupted: false,
        label: 'bad life'
      }],
      suffix: [makeUnknownAffix('u1', 'suffix')]
    }),
    targets: [target({ tier: { mode: 'minimum', tier: 2 } })],
    pools: { normal: mods, desecrated: [], essence: [], socket: [] }
  }, { topN: 3, maxDepth: 3 })

  const actions = result.routes[0].steps.map((s) => s.action)
  expect(actions).toEqual(['Orb of Annulment', 'Exalted Orb'])
  expect(result.routes[0].successRate).toBeCloseTo(0.5 * 0.3)
})

it('目标不可达时返回 blockedReasons 而不是伪路径', () => {
  const result = solveCraftRoutes({
    state: baseState({ corrupted: true }),
    targets: [target()],
    pools: { normal: mods, desecrated: [], essence: [], socket: [] }
  })

  expect(result.routes).toHaveLength(0)
  expect(result.blockedReasons.some((r) => r.includes('腐化'))).toBe(true)
})
```

- [ ] **步骤 2：运行 RED**

```bash
npm test -- --run test/shared/craft-solver/craft-routes.test.ts
```

- [ ] **步骤 3：实现最小动作传播与搜索**

先实现最小闭环：

- `Exalted Orb`：稀有、有空位、目标可从 normal pool 命中。
- `Orb of Annulment`：存在 unwanted，删除池排除 fractured。
- `solveCraftRoutes()`：beam search、路径回溯、blockedReasons。

保留接口位置给 Chaos/Essence/Desecration，但不要写空假逻辑。

- [ ] **步骤 4：运行 GREEN**

```bash
npm test -- --run test/shared/craft-solver/craft-routes.test.ts
```

- [ ] **步骤 5：提交推送**

```bash
git add src/shared/craft-solver/propagators.ts src/shared/craft-solver/search.ts src/shared/craft-solver/index.ts test/shared/craft-solver/craft-routes.test.ts
git commit -m "feat(craft-sim): add route search for exalt and annul"
git push
```

## 任务 4：Chaos、Essence、Desecration、Socket

**文件：**
- 修改：`src/shared/craft-solver/propagators.ts`
- 修改：`src/shared/craft-solver/search.ts`
- 修改：`test/shared/craft-solver/craft-routes.test.ts`

- [ ] **步骤 1：写 RED 测试**

追加测试覆盖：

- Chaos 删除 unwanted 后加目标，概率为乘法。
- fractured 不会进入删除池。
- 普通精髓魔法变稀有并保证目标。
- Perfect Essence 显示删除风险。
- Desecration 使用 desecrated pool 并标记近似。
- Socket 路径是确定性。

- [ ] **步骤 2：运行 RED**

```bash
npm test -- --run test/shared/craft-solver/craft-routes.test.ts
```

- [ ] **步骤 3：实现动作**

实现：

- `Chaos Orb`
- `Essence`
- `Perfect Essence`
- `Abyssal Bone`
- `Socket`

如果当前数据无法支撑精确语义，必须在 `warnings` 或 `blockedReasons` 暴露近似。

- [ ] **步骤 4：运行 GREEN**

```bash
npm test -- --run test/shared/craft-solver/craft-routes.test.ts
```

- [ ] **步骤 5：提交推送**

```bash
git add src/shared/craft-solver/propagators.ts src/shared/craft-solver/search.ts test/shared/craft-solver/craft-routes.test.ts
git commit -m "feat(craft-sim): cover chaos essence desecration routes"
git push
```

## 任务 5：旧入口兼容

**文件：**
- 修改：`src/shared/craft-solver/index.ts`
- 修改：`test/shared/craft-solver/craft-paths.test.ts`
- 修改：`test/shared/craft-solver/craft-solver.test.ts`

- [ ] **步骤 1：写/调整 RED 测试**

增加断言：

- 旧 `SolverTarget.maxTier = 1` 转成 `minimum T1`。
- 旧 `used.prefix/suffix` 转成 unknown 并只占槽。
- 旧 `solvePaths()` 不会在无目标时输出伪路径。

- [ ] **步骤 2：运行 RED**

```bash
npm test -- --run test/shared/craft-solver/craft-paths.test.ts test/shared/craft-solver/craft-solver.test.ts
```

- [ ] **步骤 3：实现适配器**

新增 `legacyInputToRouteInput()`：

- `SolverTarget.maxTier == null` -> `tier.mode = 'any'`
- `maxTier` -> `tier.mode = 'minimum'`
- `used.prefix/suffix` -> `makeUnknownAffix()`
- `normal/desecrated/essence/socket` 原样放入 pools。

- [ ] **步骤 4：运行 GREEN**

```bash
npm test -- --run test/shared/craft-solver/craft-paths.test.ts test/shared/craft-solver/craft-solver.test.ts
```

- [ ] **步骤 5：提交推送**

```bash
git add src/shared/craft-solver/index.ts test/shared/craft-solver/craft-paths.test.ts test/shared/craft-solver/craft-solver.test.ts
git commit -m "refactor(craft-solver): bridge legacy paths to route search"
git push
```

## 任务 6：页面重构

**文件：**
- 修改：`src/renderer/src/views/CraftSimView.tsx`
- 修改：`src/renderer/src/styles/craftsim.css`
- 修改：`src/renderer/src/i18n/locales/cn.ts`
- 修改：`src/renderer/src/i18n/locales/tw.ts`
- 修改：`src/renderer/src/i18n/locales/en.ts`
- 修改：`test/renderer/views/CraftSimView.test.tsx`

- [ ] **步骤 1：写 RED 测试**

在 `CraftSimView.test.tsx` 增加：

- 用户能选择目标 family 后设置 T1。
- 用户能把目标设置为“精确 T2”。
- 用户能添加已有前缀并设置低 T，页面显示需要清理。
- 路径卡片显示概率公式。

- [ ] **步骤 2：运行 RED**

```bash
npm test -- --run test/renderer/views/CraftSimView.test.tsx
```

- [ ] **步骤 3：重构页面**

实现：

- 起始物品面板。
- 目标面板。
- tier 控件。
- 已有词缀编辑。
- 路线 Top 3 切换。
- blockedReasons/warnings/formula 展示。

保持页面紧凑，避免营销式布局。

- [ ] **步骤 4：运行 GREEN**

```bash
npm test -- --run test/renderer/views/CraftSimView.test.tsx
```

- [ ] **步骤 5：提交推送**

```bash
git add src/renderer/src/views/CraftSimView.tsx src/renderer/src/styles/craftsim.css src/renderer/src/i18n/locales/cn.ts src/renderer/src/i18n/locales/tw.ts src/renderer/src/i18n/locales/en.ts test/renderer/views/CraftSimView.test.tsx
git commit -m "feat(craft-sim): rebuild crafting simulator page"
git push
```

## 任务 7：交付记录、全量验证、打包

**文件：**
- 新建：`doc/feat/feat_20260628_craft_sim_rebuild.md`

- [ ] **步骤 1：写交付记录**

记录：

- 目标 tier 模式。
- 起始物品状态模型。
- 通货动作覆盖范围。
- 数据近似边界。
- 测试与打包结果。

- [ ] **步骤 2：运行指定测试**

```bash
npm test -- --run test/shared/craft-model/craft-model.test.ts test/shared/craft-sim/craft-sim.test.ts test/shared/craft-solver/craft-solver.test.ts test/shared/craft-solver/craft-paths.test.ts test/shared/craft-solver/craft-routes.test.ts test/renderer/views/CraftSimView.test.tsx
```

- [ ] **步骤 3：运行类型检查**

```bash
npm run typecheck
```

- [ ] **步骤 4：运行打包**

先检查并关闭占用旧产物的进程：

```powershell
Get-CimInstance Win32_Process -Filter "name = 'Pot.exe'" | Select-Object ProcessId,ExecutablePath,CommandLine
```

只关闭 `E:\pot\dist\win-unpacked\Pot.exe` 对应进程后运行：

```bash
npm run dist
```

如果 `npm run dist` 在 Windows 因 macOS 目标失败，再运行：

```bash
npm run dist:win
```

并在交付记录中明确说明 `dist` 失败原因和 `dist:win` 结果。

- [ ] **步骤 5：提交推送**

```bash
git add doc/feat/feat_20260628_craft_sim_rebuild.md
git commit -m "docs: add craft simulator rebuild delivery note"
git push
```
