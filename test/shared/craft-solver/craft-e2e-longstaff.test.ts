/**
 * C1 端到端验证：用真实 craft.json Warstaff 数据跑长杖类 golden case，
 * 核查 markov 误删惩罚 / estimatedOdds 估算档 / buyAdvice / 风险序 多机制协同输出是否合理。
 * 目标取 craft.json 真实存在的 5 条 T1（物理3前缀 + 暴击2后缀），权重用 craft.json 占位值（数值精度属 C2 权重覆盖率，非本验证重点）。
 */
import { describe, expect, it, beforeAll } from 'vitest'
import { solveGuaranteedPlan, type CraftItemState, type CraftRoutePools, type SolMod, type SolEssence, type TargetAffixSpec } from '@shared/craft-solver'
import { getCraftJson } from '../../helpers/game-data'

type Row = [string, string, number, number, number, string, string | null]
interface Cls { prefix: Row[]; suffix: Row[]; desecrated: { prefix: Row[]; suffix: Row[] }; essence: [string, string, string, string | null, number, number][] }

const toMods = (rows: Row[], gen: 'prefix' | 'suffix'): SolMod[] =>
  rows.map((r) => ({ statId: r[0], family: r[0], gen, tier: r[2], ilvl: r[3], weight: r[4] }))

let pools: CraftRoutePools
beforeAll(async () => {
  const ws = ((await getCraftJson()) as unknown as { classes: Record<string, Cls> }).classes.Warstaff
  pools = {
    normal: [...toMods(ws.prefix, 'prefix'), ...toMods(ws.suffix, 'suffix')],
    desecrated: [...toMods(ws.desecrated.prefix, 'prefix'), ...toMods(ws.desecrated.suffix, 'suffix')],
    essence: ws.essence.map((e): SolEssence => ({ statId: e[3], gen: e[0] === 'p' ? 'prefix' : 'suffix', essenceName: e[1], isPerfect: /^Perfect/.test(e[1]), removes: /^Perfect/.test(e[1]), family: null })),
    socket: []
  }
})

const T = (statId: string, gen: 'prefix' | 'suffix'): TargetAffixSpec => ({
  targetId: `${gen}|${statId}`, statId, family: statId, gen, label: statId,
  tier: { mode: 'exact', tier: 1 }, source: 'any', required: true
})

const state: CraftItemState = {
  baseCode: 'Warstaff', itemLevel: 82, rarity: 'normal', corrupted: false,
  prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false
}

describe('C1 端到端：长杖真实数据 golden', () => {
  const targets = [
    T('LocalPhysicalDamagePercent', 'prefix'),
    T('LocalIncreasedPhysicalDamagePercentAndAccuracyRating', 'prefix'),
    T('PhysicalDamage', 'prefix'),
    T('CriticalStrikeChanceIncrease', 'suffix'),
    T('CriticalStrikeMultiplier', 'suffix')
  ]
  let plan: ReturnType<typeof solveGuaranteedPlan>
  beforeAll(() => {
    plan = solveGuaranteedPlan({ state, targets, pools })
  })

  it('输出诊断（人工核查协同合理性）', () => {
    const lines = plan.steps.map((s) => `  [${s.method}] ${s.targetLabel}(${s.gen}) ×${s.expectedTries.toFixed(1)} certain=${s.certain} est=${!!s.estimatedOdds} conf=${s.confidence}`)
    console.error('\n=== 长杖 5T1 必成方案 ===')
    console.error('reachable=' + plan.reachable + '/' + plan.total + ' guaranteed=' + plan.guaranteed)
    console.error(lines.join('\n'))
    console.error('buyAdvice=' + (plan.buyAdvice ? plan.buyAdvice.kind + ': ' + plan.buyAdvice.reason.slice(0, 60) : 'none'))
    console.error('notes[0]=' + (plan.notes[0] ?? '').slice(0, 80))
    expect(plan.total).toBe(5)
  })

  it('5 条 T1 全可达（物理走崇高/分裂，暴击走崇高/分裂/精髓）', () => {
    expect(plan.reachable).toBe(5)
  })

  it('含高次崇高 RNG → 非确定性必成', () => {
    expect(plan.guaranteed).toBe(false)
  })

  it('完美崇高步标 estimatedOdds（存疑 min_level 不展示绝对概率）', () => {
    const exaltSteps = plan.steps.filter((s) => s.method === 'exalt')
    expect(exaltSteps.length).toBeGreaterThan(0)
    expect(exaltSteps.every((s) => s.estimatedOdds)).toBe(true)
  })

  it('长杖多 T1 高难 → 触发该买别做', () => {
    expect(plan.buyAdvice).toBeTruthy()
  })

  it('估算步天文期望进 estimatedCurrency，不污染精确总价（§6.7/C1 修复）', () => {
    // 暴击/物理崇高(完美崇高,存疑min_level→天文期望)的通货应进 estimatedCurrency
    expect(Object.keys(plan.estimatedCurrency).length).toBeGreaterThan(0)
    // 精确 currency 不应含天文级完美崇高用量(全在 estimatedCurrency)
    expect(plan.currency['Perfect Exalted Orb'] ?? 0).toBeLessThan(100)
  })
})
