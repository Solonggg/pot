import { describe, expect, it } from 'vitest'
import { buildInitialState, stateSignature, targetProximity } from '@shared/craft-solver/matrix-state'
import { eligibleMods, hitChance } from '@shared/craft-solver/matrix-pool'
import { propagateAll } from '@shared/craft-solver/matrix-propagators'
import type { SolverInput, SolMod } from '@shared/craft-solver'

const mod = (
  statId: string,
  gen: 'prefix' | 'suffix',
  weight: number,
  tier = 1,
  family = statId
): SolMod => ({ statId, family, gen, tier, ilvl: 1, weight })

const input = (extra: Partial<SolverInput> = {}): SolverInput => ({
  normal: [
    mod('life', 'prefix', 1000, 1),
    mod('life', 'prefix', 500, 2),
    mod('mana', 'prefix', 1000),
    mod('res', 'suffix', 1000)
  ],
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
      existingAffixes: [
        { id: 'life-hit', statId: 'life', family: 'life', gen: 'prefix', tier: 1, source: 'target', target: true }
      ]
    } as Partial<SolverInput>))

    expect(targetProximity(hit, input())).toBeLessThan(targetProximity(missing, input()))
    expect(targetProximity(bad, input())).toBeGreaterThanOrEqual(targetProximity(missing, input()))
  })

  it('propagates exalted target edges with weighted chance', () => {
    const rareInput = input({ rarity: 'rare', used: { prefix: 0, suffix: 0 } })
    const state = buildInitialState(rareInput)
    const edges = propagateAll(state, rareInput)
    const exalt = edges.find((e) => e.action === 'Exalted Orb' && e.method === 'rng')

    expect(exalt).toBeTruthy()
    expect(exalt?.chance).toBeGreaterThan(0)
    expect(exalt?.next.prefix.some((a) => a.statId === 'life')).toBe(true)
  })

  it('propagates essence as deterministic crafted target', () => {
    const withEssence = input({
      rarity: 'magic',
      used: { prefix: 0, suffix: 1 },
      essence: [{ statId: 'life', gen: 'prefix', essenceName: 'Essence of the Body', isPerfect: false, removes: false }]
    })
    const edges = propagateAll(buildInitialState(withEssence), withEssence)
    const essence = edges.find((e) => e.method === 'essence')

    expect(essence?.chance).toBe(1)
    expect(essence?.next.craftedUsed).toBe(true)
    expect(essence?.next.prefix.some((a) => a.statId === 'life')).toBe(true)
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
})
