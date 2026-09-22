/**
 * mdp2 重型建图对拍（不进默认测试集，用 npm run test:heavy 单跑）：
 * Warstaff 3 目标全量对拍旧 solveMdp，键复用开/关 3 目标全量对拍。
 * author: wangjie
 */
import { describe, expect, it, beforeAll } from 'vitest'
import { compareKeyReuse, compareWithOld, loadClasses, makeCase } from '../../helpers/mdp2-graph-cases'

const THREE = [
  { gen: 'prefix' as const, family: 'PhysicalDamage', name: 'Flaring' },
  { gen: 'prefix' as const, family: 'LocalPhysicalDamagePercent', name: 'Merciless' },
  { gen: 'suffix' as const, family: 'CriticalStrikeMultiplier', name: 'of Destruction' },
]

beforeAll(async () => {
  await loadClasses()
})

describe('mdp2 重型对拍', () => {
  it('Warstaff 3 目标：状态集合/动作数/转移分布/成本对拍旧实现一致', () => {
    compareWithOld(makeCase('Warstaff', THREE), true)
  }, 300000)

  it('Warstaff 3 目标：键复用开/关的全部 (状态,动作) 模板逐条一致', () => {
    const cover = compareKeyReuse(makeCase('Warstaff', THREE))
    expect([...cover.values()].reduce((s, v) => s + v, 0)).toBeGreaterThan(1000)
  }, 300000)
})
