import { describe, expect, it, beforeAll } from 'vitest'
import { targetsConflict, weightsBaseFor, weightFor } from '../../../src/renderer/src/modifier/craft'
import { initRenderer } from '../../helpers/game-data'

beforeAll(async () => {
  await initRenderer()
})

describe('craft 互斥组（社区 exclusion_groups）', () => {
  it('力敏 / 力智 混合属性互斥', () => {
    expect(targetsConflict('+(20—25) to Strength and Dexterity', '+(20—25) to Strength and Intelligence')).toBe(true)
  })
  it('同一词条不算互斥（由 family 处理）', () => {
    expect(targetsConflict('+# to Strength and Dexterity', '+# to Strength and Dexterity')).toBe(false)
  })
  it('无关词条不互斥', () => {
    expect(targetsConflict('#% increased Movement Speed', '+(30—40) to maximum Life')).toBe(false)
  })
})

describe('craft 真实权重（社区 weights.csv）', () => {
  it('属性护甲 → weights 基底名', () => {
    expect(weightsBaseFor('Boots', 'dex_int')).toBe('BOOTS (DEX/INT)')
    expect(weightsBaseFor('Wand', null)).toBe('WAND')
  })
  it('命中词缀返回社区真实权重', () => {
    expect(weightFor('BOOTS (INT)', 'suffix', '#% reduced Attribute Requirements', 1)).toBe(750)
  })
  it('不 roll 的词缀返回 null（调用方回退占位）', () => {
    expect(weightFor('BOOTS (DEX/INT)', 'prefix', '+(91—96) to maximum Energy Shield', 1)).toBeNull()
  })
})
