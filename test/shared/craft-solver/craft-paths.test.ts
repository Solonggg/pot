/**
 * Path-based crafting solver tests.
 *
 * These tests define the behaviour expected from solvePaths(): multiple
 * candidate routes, explicit probabilities, and no false "must succeed" for
 * inherently random mechanics.
 */
import { describe, expect, it } from 'vitest'
import { solvePaths, type SolEssence, type SolMod, type SolverInput } from '@shared/craft-solver'

const mod = (
  statId: string,
  gen: 'prefix' | 'suffix',
  weight: number,
  tier = 1,
  family = statId
): SolMod => ({ statId, family, gen, tier, ilvl: 1, weight })

const baseInput = (extra: Partial<SolverInput> = {}): SolverInput => ({
  normal: [
    mod('life', 'prefix', 1000, 1),
    mod('life', 'prefix', 500, 2),
    mod('p1', 'prefix', 1000, 1),
    mod('p2', 'prefix', 1000, 1),
    mod('res', 'suffix', 1000, 1),
    mod('s1', 'suffix', 1000, 1),
    mod('s2', 'suffix', 1000, 1)
  ],
  desecrated: [mod('abyss_res', 'suffix', 1, 1)],
  essence: [{ statId: 'life', gen: 'prefix', essenceName: 'Essence of the Body', isPerfect: false, removes: false } as SolEssence],
  socket: [],
  itemLevel: 82,
  rarity: 'magic',
  used: { prefix: 1, suffix: 0 },
  targets: [{ statId: 'life', gen: 'prefix', label: '+Life' }],
  ...extra
})

describe('solvePaths', () => {
  it('returns a must-succeed essence candidate for an essence target', () => {
    const paths = solvePaths(baseInput(), { topN: 3 })

    expect(paths.length).toBeGreaterThan(0)
    expect(paths[0].mustSucceed).toBe(true)
    expect(paths[0].successRate).toBe(1)
    expect(paths[0].currency['Essence of the Body']).toBe(1)
    expect(paths[0].steps.some((s) => s.method === 'essence')).toBe(true)
  })

  it('returns a non-deterministic RNG candidate when only normal pool can hit the target', () => {
    const paths = solvePaths(baseInput({
      essence: [],
      targets: [{ statId: 'res', gen: 'suffix', label: '+Resistance' }]
    }), { topN: 3 })

    expect(paths.length).toBeGreaterThan(0)
    expect(paths[0].mustSucceed).toBe(false)
    expect(paths[0].successRate).toBeGreaterThan(0)
    expect(paths[0].successRate).toBeLessThan(1)
    expect(
      (paths[0].currency['Exalted Orb'] ?? 0) +
      (paths[0].currency['Regal Orb'] ?? 0) +
      (paths[0].currency['Orb of Augmentation'] ?? 0)
    ).toBeGreaterThan(0)
  })

  it('returns multiple candidates for mixed deterministic and RNG targets', () => {
    const paths = solvePaths(baseInput({
      targets: [
        { statId: 'life', gen: 'prefix', label: '+Life' },
        { statId: 'res', gen: 'suffix', label: '+Resistance' }
      ]
    }), { topN: 4 })

    expect(paths.length).toBeGreaterThanOrEqual(2)
    expect(paths.some((p) => p.steps.some((s) => s.method === 'essence'))).toBe(true)
    expect(paths.some((p) => p.steps.every((s) => s.method !== 'essence'))).toBe(true)
  })

  it('does not mark desecration as must-succeed', () => {
    const paths = solvePaths(baseInput({
      rarity: 'rare',
      used: { prefix: 2, suffix: 2 },
      essence: [],
      targets: [{ statId: 'abyss_res', gen: 'suffix', label: 'Abyss Resistance' }]
    }), { topN: 3 })

    const desecrate = paths.find((p) => p.steps.some((s) => s.method === 'desecrate'))
    expect(desecrate).toBeTruthy()
    expect(desecrate?.mustSucceed).toBe(false)
    expect(desecrate?.successRate).toBeGreaterThan(0)
    expect(desecrate?.successRate).toBeLessThan(1)
  })

  it('uses maxTier to change weighted RNG chance', () => {
    const loose = solvePaths(baseInput({
      essence: [],
      targets: [{ statId: 'life', gen: 'prefix', label: '+Life', maxTier: 2 }]
    }), { topN: 1 })
    const strict = solvePaths(baseInput({
      essence: [],
      targets: [{ statId: 'life', gen: 'prefix', label: '+Life', maxTier: 1 }]
    }), { topN: 1 })

    expect(loose[0].successRate).toBeGreaterThan(strict[0].successRate)
  })

  it('uses augmentation for the second RNG mod on a magic item', () => {
    const paths = solvePaths(baseInput({
      rarity: 'normal',
      used: { prefix: 0, suffix: 0 },
      essence: [],
      targets: [
        { statId: 'life', gen: 'prefix', label: '+Life' },
        { statId: 'res', gen: 'suffix', label: '+Resistance' }
      ]
    }), { topN: 1 })

    expect(paths[0].steps.map((s) => s.action)).toContain('Orb of Augmentation')
  })

  it('reports perfect essence removal risk instead of claiming guaranteed success', () => {
    const paths = solvePaths(baseInput({
      rarity: 'rare',
      used: { prefix: 2, suffix: 2 },
      essence: [{ statId: 'life', gen: 'prefix', essenceName: 'Perfect Essence of the Body', isPerfect: true, removes: true }],
      targets: [{ statId: 'life', gen: 'prefix', label: '+Life' }]
    }), { topN: 3 })

    const perfect = paths.find((p) => p.steps.some((s) => s.action === 'Perfect Essence of the Body'))
    expect(perfect).toBeTruthy()
    expect(perfect?.mustSucceed).toBe(false)
    expect(perfect?.successRate).toBeLessThan(1)
    expect(perfect?.warnings.length).toBeGreaterThan(0)
  })

  it('finds a cleanup path before adding a blocked target', () => {
    const paths = solvePaths(baseInput({
      rarity: 'rare',
      used: { prefix: 3, suffix: 0 },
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
})
