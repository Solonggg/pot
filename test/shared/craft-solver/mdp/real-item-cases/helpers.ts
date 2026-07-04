import { describe, expect, it, beforeAll } from 'vitest'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
import { extractPlan } from '@shared/craft-solver/mdp/plan'
import { isGoal, toAbstract } from '@shared/craft-solver/mdp/state'
import { analyzeTargets } from '@shared/craft-solver/state'
import type { CraftAffixInstance, CraftItemState, CraftRoutePools, SolEssence, SolMod, TargetAffixSpec } from '@shared/craft-solver'
import { getCraftJson } from '../../../../helpers/game-data'

export type Gen = 'prefix' | 'suffix'
type Row = [string, string, number, number, number, string, string | null]
interface CraftClassData {
  prefix: Row[]
  suffix: Row[]
  desecrated: { prefix: Row[]; suffix: Row[] }
  essence: [string, string, string, string | null, number, number][]
}

// game.db 读取器组装的 craft.json 同形状 classes（各 describe 的 beforeAll 内加载）
let classes: Record<string, CraftClassData> = {}
async function loadClasses(): Promise<void> {
  classes = ((await getCraftJson()) as unknown as { classes: Record<string, CraftClassData> }).classes
}

const toMods = (rows: Row[], gen: Gen): SolMod[] =>
  rows.map((r) => ({ statId: r[6] ?? r[0], family: r[0], gen, tier: r[2], ilvl: r[3], weight: r[4] }))

const poolsFor = (cls: CraftClassData): CraftRoutePools => ({
  normal: [...toMods(cls.prefix, 'prefix'), ...toMods(cls.suffix, 'suffix')],
  desecrated: [...toMods(cls.desecrated.prefix, 'prefix'), ...toMods(cls.desecrated.suffix, 'suffix')],
  essence: cls.essence.map((e): SolEssence => ({
    statId: e[3],
    family: null,
    gen: e[0] === 'p' ? 'prefix' : 'suffix',
    essenceName: e[1],
    isPerfect: e[4] === 1,
    removes: e[5] === 1,
  })),
  socket: [],
})

export interface AffixSpec { gen: Gen; family: string; name: string; tier: number }

const classFor = (baseCode: string): CraftClassData => {
  const cls = classes[baseCode]
  if (!cls) throw new Error('missing craft class: ' + baseCode)
  return cls
}

const rowFromSpec = (baseCode: string, cls: CraftClassData, spec: AffixSpec): Row => {
  const row = cls[spec.gen].find((r) => r[0] === spec.family && r[1] === spec.name && r[2] === spec.tier && r[4] > 0)
  if (!row) throw new Error('missing real affix row: ' + baseCode + ' ' + spec.gen + ' T' + spec.tier + ' ' + spec.name + ' ' + spec.family)
  return row
}

const targetFromRow = (row: Row, gen: Gen): TargetAffixSpec => ({
  targetId: gen + '|' + row[1] + '|' + row[0],
  statId: row[6] ?? row[0],
  family: row[0],
  gen,
  label: row[1] + ': ' + row[5],
  tier: { mode: 'exact', tier: row[2] },
  source: 'normal',
  required: true,
})

const affixFromRow = (baseCode: string, row: Row, gen: Gen, index: number): CraftAffixInstance => ({
  instanceId: baseCode + '-' + gen + '-' + index + '-' + row[0] + '-' + row[1],
  statId: row[6] ?? row[0],
  family: row[0],
  gen,
  tier: row[2],
  ilvl: row[3],
  weight: row[4],
  source: 'normal',
  fractured: false,
  crafted: false,
  corrupted: false,
  label: row[5],
})

export function runRealFullAffixCase(baseCode: string, affixes: readonly AffixSpec[]): void {
  describe('MDP ' + baseCode + ' 真实满词缀物品', () => {
    beforeAll(loadClasses)
    it('使用 3 前缀 + 3 后缀实际词缀，不含空词缀', () => {
      expect(affixes.filter((a) => a.gen === 'prefix')).toHaveLength(3)
      expect(affixes.filter((a) => a.gen === 'suffix')).toHaveLength(3)
      expect(new Set(affixes.filter((a) => a.gen === 'prefix').map((a) => a.family)).size).toBe(3)
      expect(new Set(affixes.filter((a) => a.gen === 'suffix').map((a) => a.family)).size).toBe(3)
      // 同 family 词缀全物品互斥(与 transition.ts 的 family 占用建模一致),跨前后缀也不允许重复
      expect(new Set(affixes.map((a) => a.family)).size).toBe(6)

      const cls = classFor(baseCode)
      const rows = affixes.map((spec) => ({ gen: spec.gen, row: rowFromSpec(baseCode, cls, spec) }))
      const targets = rows.map(({ gen, row }) => targetFromRow(row, gen))
      const state: CraftItemState = {
        baseCode,
        itemLevel: Math.max(...rows.map(({ row }) => row[3])),
        rarity: 'rare',
        corrupted: false,
        prefix: rows.filter((x) => x.gen === 'prefix').map(({ gen, row }, i) => affixFromRow(baseCode, row, gen, i)),
        suffix: rows.filter((x) => x.gen === 'suffix').map(({ gen, row }, i) => affixFromRow(baseCode, row, gen, i)),
        sockets: [],
        craftedUsed: false,
        desecratedUsed: false,
      }

      expect(state.prefix).toHaveLength(3)
      expect(state.suffix).toHaveLength(3)
      expect([...state.prefix, ...state.suffix].every((a) => a.family && a.label && a.tier != null && a.weight != null)).toBe(true)

      const analysis = analyzeTargets(state, targets)
      expect(analysis.satisfied).toHaveLength(6)
      expect(analysis.missing).toHaveLength(0)
      expect(analysis.unwanted).toHaveLength(0)
      expect(analysis.blocked).toHaveLength(0)
      expect(isGoal(toAbstract(state, targets))).toBe(true)

      const sol = solveMdp({ state, targets, pools: poolsFor(cls) })
      const plan = extractPlan(sol)
      expect(sol.truncated).toBe(false)
      expect(sol.converged).toBe(true)
      expect(sol.solvable).toBe(true)
      expect(plan.solvable).toBe(true)
      expect(plan.expectedTotal).toBe(0)
      expect(plan.steps).toHaveLength(0)
    })
  })
}

export function runEmptyNormalPoolCase(baseCode: string): void {
  describe('MDP ' + baseCode + ' 无普通词缀库分类', () => {
    beforeAll(loadClasses)
    it('没有普通前后缀词缀时不生成满词缀物品', () => {
      const cls = classFor(baseCode)
      expect(cls.prefix.filter((r) => r[4] > 0)).toHaveLength(0)
      expect(cls.suffix.filter((r) => r[4] > 0)).toHaveLength(0)
    })
  })
}
