import { describe, expect, it } from 'vitest'
import { mdpCostItems } from '@shared/craft-solver/mdp/cost'
import type { CraftRoutePools, TargetAffixSpec, SolMod } from '@shared/craft-solver'

const T = (o: Partial<TargetAffixSpec>): TargetAffixSpec => ({
  targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', label: 'x',
  tier: { mode: 'minimum', tier: 1 }, source: 'any', required: true, ...o,
})
const mod = (o: Partial<SolMod>): SolMod => ({ statId: 'a', family: 'A', gen: 'suffix', tier: 1, ilvl: 80, weight: 100, ...o })
const pools = (o: Partial<CraftRoutePools> = {}): CraftRoutePools => ({ normal: [], desecrated: [], essence: [], socket: [], ...o })
const names = (items: { currency: string }[]): string[] => items.map((i) => i.currency)

describe('MDP 动作成本分解(cost.ts)', () => {
  const tg = [T({})]

  it('基础崇高 = 仅 Exalted Orb', () => {
    expect(names(mdpCostItems({ kind: 'exalt', label: '', gen: undefined }, tg, pools(), 'Ring'))).toEqual(['Exalted Orb'])
  })

  it('完美崇高+定向+盛大+同化 = 变体名 + 三预兆(旧版全按普通崇高一个价,系统性低估)', () => {
    const items = names(mdpCostItems({ kind: 'exalt', label: '', gen: 'suffix', minFloor: 50, greater: true, homogenising: true }, tg, pools(), 'Ring'))
    expect(items).toEqual(['Perfect Exalted Orb', 'Omen of Dextral Exaltation', 'Omen of Greater Exaltation', 'Omen of Homogenising Exaltation'])
  })

  it('高阶崇高(minFloor=35) = Greater Exalted Orb', () => {
    expect(names(mdpCostItems({ kind: 'exalt', label: '', minFloor: 35 }, tg, pools(), 'Ring'))).toEqual(['Greater Exalted Orb'])
  })

  it('精髓按具体 essenceName 计价(泛名 Essence 在物价表查不到)', () => {
    const p = pools({ essence: [{ statId: 'a', family: 'A', gen: 'suffix', essenceName: 'Essence of the Mind', isPerfect: false, removes: false }] })
    expect(names(mdpCostItems({ kind: 'essence', label: '', gen: 'suffix', targetId: 't1' }, tg, p, 'Ring'))).toEqual(['Essence of the Mind'])
  })

  it('完美精髓 = 具体精髓名 + 结晶预兆(定向删除保护成型词)', () => {
    const p = pools({ essence: [{ statId: 'a', family: 'A', gen: 'suffix', essenceName: 'Perfect Essence of the Mind', isPerfect: true, removes: true }] })
    expect(names(mdpCostItems({ kind: 'perfect-essence', label: '', gen: 'suffix', targetId: 't1' }, tg, p, 'Ring')))
      .toEqual(['Perfect Essence of the Mind', 'Omen of Dextral Crystallisation'])
  })

  it('亵渎按物品类目选骨头 + 期望揭示轮数(3选1几何期望,不再按 1 次骨头计)', () => {
    // 目标在后缀亵渎池权重占比 1/3 → 单轮 3 选 1 命中 1-(2/3)^3≈0.7037 → 期望 ≈1.42 轮
    const p = pools({ desecrated: [mod({ statId: 'a', family: 'A', weight: 1 }), mod({ statId: 'd2', family: 'D2', weight: 1 }), mod({ statId: 'd3', family: 'D3', weight: 1 })] })
    const [item] = mdpCostItems({ kind: 'desecrate', label: '', gen: 'suffix', targetId: 't1' }, tg, p, 'Ring')
    expect(item.currency).toBe('Preserved Collarbone') // Ring=首饰 → Collarbone
    expect(item.count).toBeCloseTo(1 / (1 - Math.pow(2 / 3, 3)), 3)
  })

  it('亵渎揭示池 = normal+专属并集:normal 竞争词摊薄命中率,期望轮数高于只按专属池计', () => {
    // 专属池占比 1/3;并入 normal 竞争词(权重 3)后占比 1/6 → 期望轮数从 ≈1.42 升到 1/(1-(5/6)^3)≈2.36。
    // 回归锚:修复前 desecrateReveals 只用 pools.desecrated,normal 竞争词被无视 → 遗骨/预兆成本系统性低估
    const p = pools({
      desecrated: [mod({ statId: 'a', family: 'A', weight: 1 }), mod({ statId: 'd2', family: 'D2', weight: 1 }), mod({ statId: 'd3', family: 'D3', weight: 1 })],
      normal: [mod({ statId: 'n1', family: 'N1', weight: 3 })],
    })
    const [item] = mdpCostItems({ kind: 'desecrate', label: '', gen: 'suffix', targetId: 't1' }, tg, p, 'Ring')
    expect(item.count).toBeCloseTo(1 / (1 - Math.pow(5 / 6, 3)), 3)
  })

  it('骨头部位映射:武器=Jawbone / 护甲=Rib / 珠宝=Cranium', () => {
    const a = mdpCostItems({ kind: 'desecrate', label: '', targetId: 't1' }, tg, pools(), 'Bow')[0]
    const b = mdpCostItems({ kind: 'desecrate', label: '', targetId: 't1' }, tg, pools(), 'Body Armour')[0]
    const c = mdpCostItems({ kind: 'desecrate', label: '', targetId: 't1' }, tg, pools(), 'Diamond')[0]
    expect([a.currency, b.currency, c.currency]).toEqual(['Preserved Jawbone', 'Preserved Rib', 'Preserved Cranium'])
  })

  it('镶嵌 = Artificer\'s Orb + 具体符文名', () => {
    const sk = [T({ targetId: 'sk', statId: 'rune1', source: 'socket' })]
    const p = pools({ socket: [{ statId: 'rune1', name: 'Greater Desert Rune' }] })
    expect(names(mdpCostItems({ kind: 'socket', label: '', targetId: 'sk' }, sk, p, 'Bow'))).toEqual(["Artificer's Orb", 'Greater Desert Rune'])
  })
})
