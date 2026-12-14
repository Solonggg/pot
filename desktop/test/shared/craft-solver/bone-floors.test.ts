/**
 * 深渊遗骨缩池（Ancient 档「最低词缀等级 40」）单测：与崇高 EXALT_FLOORS 缩池同构。
 * 覆盖 catalog 派生（BONE_FLOORS / bonesForBase / 部位映射）与 MDP 亵渎揭示池按 floor 过滤的行为。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import {
  BONE_FLOORS,
  bonesForBase,
  bonePartFor,
  boneLichOk,
  toAbstract,
  enumerateActions,
  mdpCostItems,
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

  it('Ancient 档缩掉低阶竞争词 → 高阶目标揭示期望轮数显著低于 Preserved 档', () => {
    // life T1 在 ilvl 80；mana(ilvl 1) 是低阶竞争词。Ancient floor=40 缩掉 mana → life 命中占比升高。
    const p = pools({ normal: [mod('life', 80, 100), mod('mana', 1, 900)] })
    const targets = [T({ targetId: 'p|life', statId: 'life', family: 'life' })]
    const abs = toAbstract(item(), targets)
    const acts = enumerateActions(abs, targets, p, false, [0, 40]).filter((a) => a.kind === 'desecrate' && !a.echoes)
    const anc = acts.find((a) => a.minFloor === 40)
    const pre = acts.find((a) => !a.minFloor)
    expect(anc).toBeTruthy()
    expect(pre).toBeTruthy()
    const ancBone = mdpCostItems(anc!, targets, p, 'Body Armour')[0]
    const preBone = mdpCostItems(pre!, targets, p, 'Body Armour')[0]
    expect(ancBone.currency).toBe('Ancient Rib')
    expect(preBone.currency).toBe('Preserved Rib')
    // Ancient 缩池后命中率 100%（1 轮），Preserved 仅 10% 权重（3 选 1 期望 > 3 轮）
    expect(ancBone.count).toBe(1)
    expect(preBone.count).toBeGreaterThan(ancBone.count)
  })

  it('Ancient 档揭示池不含目标（目标本身 ilvl<40）→ 剪掉该档，只留 Preserved', () => {
    const p = pools({ normal: [mod('life', 10, 100), mod('mana', 1, 900)] })
    const targets = [T({ targetId: 'p|life', statId: 'life', family: 'life' })]
    const abs = toAbstract(item(), targets)
    const acts = enumerateActions(abs, targets, p, false, [0, 40]).filter((a) => a.kind === 'desecrate')
    expect(acts.some((a) => !a.minFloor)).toBe(true)
    expect(acts.some((a) => a.minFloor === 40)).toBe(false)
  })

  it('Ancient 不缩掉任何竞争词（全池 ilvl≥40）→ 揭示期望轮数与 Preserved 相等', () => {
    const p = pools({ normal: [mod('life', 80, 100), mod('mana', 50, 900)] })
    const targets = [T({ targetId: 'p|life', statId: 'life', family: 'life' })]
    const abs = toAbstract(item(), targets)
    const acts = enumerateActions(abs, targets, p, false, [0, 40]).filter((a) => a.kind === 'desecrate' && !a.echoes)
    const anc = acts.find((a) => a.minFloor === 40)!
    const pre = acts.find((a) => !a.minFloor)!
    expect(mdpCostItems(anc, targets, p, 'Body Armour')[0].count).toBeCloseTo(
      mdpCostItems(pre, targets, p, 'Body Armour')[0].count,
      6,
    )
  })
})
