/**
 * 异界策略词缀文案：数值范围写进词缀（仿游戏内与编年史），取反 / 除以 100 / 负号按描述规则显示。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import type { AtlasMarkAffix } from '@shared/atlas-marks'
import { affixText, sampleText } from '@/views/atlas/shared'

const affix = (cn: string, rangeMin: number, rangeMax: number, valueScale = 1): AtlasMarkAffix => ({
  key: 'tablet:x',
  target: 'tablet',
  statId: 'x',
  kinds: [],
  gen: 'suffix',
  modIds: [],
  rangeMin,
  rangeMax,
  text: { en: cn.includes('#') ? '#% x' : 'x', tw: cn, cn },
  preset: false,
  presetMin: null,
  sort: 0,
  valueScale
})

describe('affixText', () => {
  it('范围写进词缀，单值直接写数字，无数值原样', () => {
    expect(affixText(affix('怪物伤害提高 #%', 5, 24), 'cn')).toBe('怪物伤害提高 (5—24)%')
    expect(affixText(affix('魔法怪物数量提高 #%', 40, 40), 'cn')).toBe('魔法怪物数量提高 40%')
    expect(affixText(affix('地图额外包含一个深渊', 1, 1), 'cn')).toBe('地图额外包含一个深渊')
  })

  it('negate 的负值显示为正数，除以 100 的按游戏显示，未取反的负值保留负号', () => {
    expect(affixText(affix('贡品降低 #%', -30, -20, -1), 'cn')).toBe('贡品降低 (20—30)%')
    expect(affixText(affix('有 #% 几率不消耗贡品', 300, 600, 100), 'cn')).toBe('有 (3—6)% 几率不消耗贡品')
    expect(affixText(affix('玩家的抗性上限 #%', -10, -3), 'cn')).toBe('玩家的抗性上限 (-10—-3)%')
  })

  it('预览示例值用显示值：有下限取下限', () => {
    expect(sampleText(affix('減少#%貢禮', -30, -20, -1), 27, false)).toBe('減少27%貢禮')
    expect(sampleText(affix('有#%機率', 300, 600, 100), null, false)).toBe('有6%機率')
  })
})
