/**
 * 深渊遗骨缩池（Ancient 档「最低词缀等级 40」）单测：与崇高 EXALT_FLOORS 缩池同构。
 * 覆盖 catalog 派生（BONE_FLOORS / bonesForBase / 部位映射）与 propagators 亵渎揭示池按 floor 过滤的行为。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import {
  BONE_FLOORS,
  bonesForBase,
  bonePartFor,
  boneLichOk,
  solveCraftRoutes,
  type CraftItemState,
  type CraftRoutePools,
  type SolMod,
  type TargetAffixSpec,
} from '@shared/craft-solver'

const item = (over: Partial<CraftItemState> = {}): CraftItemState => ({
  baseCode: 'Body Armour', itemLevel: 82, rarity: 'rare', corrupted: false,
  prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false, ...over,
})
const T = (o: Partial<TargetAffixSpec>): TargetAffixSpec => ({
  targetId: 't', statId: 's', family: 'F', gen: 'prefix', label: 'x',
  tier: { mode: 'exact', tier: 1 }, source: 'any', required: true, ...o,
})
const pools = (o: Partial<CraftRoutePools> = {}): CraftRoutePools => ({ normal: [], desecrated: [], essence: [], socket: [], ...o })
const mod = (statId: string, ilvl: number, weight: number, tier = 1): SolMod => ({ statId, family: statId, gen: 'prefix', tier, ilvl, weight })

describe('BONE_FLOORS 缩池（Ancient 遗骨最低词缀等级 40）', () => {
  it('catalog 派生：仅 Ancient 三部位有 floor=40，从 bones.json min_mod_level 派生', () => {
    // Ancient Rib / Jawbone / Collarbone 三条，floor 均 40；珠宝/地图石无 Ancient 档
    expect(BONE_FLOORS.map((v) => v.name).sort()).toEqual(['Ancient Collarbone', 'Ancient Jawbone', 'Ancient Rib'])
    expect(BONE_FLOORS.every((v) => v.floor === 40)).toBe(true)
  })

  it('部位映射：护甲=Rib / 武器=Jawbone / 首饰=Collarbone / 珠宝=Cranium', () => {
    expect(bonePartFor('Body Armour')).toBe('rib')
    expect(bonePartFor('Bow')).toBe('jawbone')
    expect(bonePartFor('Ring')).toBe('collarbone')
    expect(bonePartFor('Diamond')).toBe('cranium')
    // 领主系预兆只对武器/首饰生效
    expect(boneLichOk('Bow')).toBe(true)
    expect(boneLichOk('Ring')).toBe(true)
    expect(boneLichOk('Body Armour')).toBe(false)
  })

  it('bonesForBase：护甲有 Preserved+Ancient 两档（升序），珠宝仅 Preserved', () => {
    const rib = bonesForBase('Body Armour')
    expect(rib.map((v) => [v.name, v.floor])).toEqual([['Preserved Rib', 0], ['Ancient Rib', 40]])
    const cranium = bonesForBase('Diamond')
    expect(cranium.map((v) => [v.name, v.floor])).toEqual([['Preserved Cranium', 0]])
  })

  it('Ancient 档缩掉低阶竞争词 → 高阶目标揭示命中更高（Ancient Rib 优于 Preserved Rib）', () => {
    // life T1 在 ilvl 80；mana(ilvl 1) 是低阶竞争词。Ancient floor=40 缩掉 mana → life 命中占比升高。
    const normal = [mod('life', 80, 100), mod('mana', 1, 900)]
    const targets = [T({ targetId: 'p|life', statId: 'life', family: 'life' })]
    const result = solveCraftRoutes({ state: item(), targets, pools: pools({ normal }) }, { topN: 3, maxDepth: 1 })
    const anc = result.routes.find((r) => r.steps[0]?.action === 'Ancient Rib')
    const pre = result.routes.find((r) => r.steps[0]?.action === 'Preserved Rib')
    expect(anc).toBeTruthy()
    expect(pre).toBeTruthy()
    // Ancient 缩池后命中更高 → 期望次数更少，排在 Preserved 之前
    expect(anc!.successRate).toBeGreaterThan(pre!.successRate)
    expect(result.routes[0].steps[0].action).toBe('Ancient Rib')
  })

  it('Ancient 档揭示池为空（全部竞争词与目标均 ilvl<40）→ 剪掉该档，只留 Preserved', () => {
    const normal = [mod('life', 10, 100), mod('mana', 1, 900)] // 目标 life 也在 ilvl 10 < 40
    const targets = [T({ targetId: 'p|life', statId: 'life', family: 'life' })]
    const result = solveCraftRoutes({ state: item(), targets, pools: pools({ normal }) }, { topN: 3, maxDepth: 1 })
    expect(result.routes.some((r) => r.steps[0]?.action === 'Preserved Rib')).toBe(true)
    expect(result.routes.some((r) => r.steps[0]?.action === 'Ancient Rib')).toBe(false)
  })

  it('Ancient 不改变命中（无低于 floor 的竞争词）→ 去重跳过，只保留 Preserved', () => {
    // 全部词 ilvl≥40，Ancient floor=40 过滤后池不变 → 命中与 Preserved 相同 → 不重复产出 Ancient 候选
    const normal = [mod('life', 80, 100), mod('mana', 50, 900)]
    const targets = [T({ targetId: 'p|life', statId: 'life', family: 'life' })]
    const result = solveCraftRoutes({ state: item(), targets, pools: pools({ normal }) }, { topN: 3, maxDepth: 1 })
    expect(result.routes.some((r) => r.steps[0]?.action === 'Preserved Rib')).toBe(true)
    expect(result.routes.some((r) => r.steps[0]?.action === 'Ancient Rib')).toBe(false)
  })
})
