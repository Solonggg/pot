/**
 * 维度扫描纯映射单测：文件清单 + 每文件非空块名集合 → 目录维度表。
 * 覆盖扩展名维度与块体维度并集、排除 monsters_effects/ground_effects*、路径归一、固定维度顺序。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import { computeDimsTable } from '@main/fx/dims'

describe('computeDimsTable', () => {
  it('扩展名维度 + 块体维度取并集，按固定顺序输出', () => {
    const files = [
      'metadata/effects/spells/arc/a.pet', // particles
      'metadata/effects/spells/arc/b.trl', // trails
      'metadata/effects/spells/arc/c.ao' // 块体：Lights + SoundEvents
    ]
    const blockSets = {
      'metadata/effects/spells/arc/c.ao': new Set(['Lights', 'SoundEvents'])
    }
    const dims = computeDimsTable(files, blockSets)
    // DIM_ORDER: particles,trails,lights,shake,sounds,epk。
    expect(dims['metadata/effects/spells/arc']).toEqual([
      'particles',
      'trails',
      'lights',
      'sounds'
    ])
  })

  it('块名映射：WindEvents/DecalEvents→particles、ScreenShake→shake、EffectPack→epk', () => {
    const files = ['metadata/effects/spells/nova/x.ao']
    const blockSets = {
      'metadata/effects/spells/nova/x.ao': new Set([
        'WindEvents',
        'DecalEvents',
        'ScreenShake',
        'EffectPack'
      ])
    }
    const dims = computeDimsTable(files, blockSets)
    expect(dims['metadata/effects/spells/nova']).toEqual(['particles', 'shake', 'epk'])
  })

  it('排除 monsters_effects 与 ground_effects*，只保留玩家技能组', () => {
    const files = [
      'metadata/effects/spells/monsters_effects/boss/a.pet',
      'metadata/effects/spells/ground_effects/caustic/b.pet',
      'metadata/effects/spells/ground_effects_v2/x/c.pet',
      'metadata/effects/spells/fireball/d.pet'
    ]
    const dims = computeDimsTable(files, {})
    expect(Object.keys(dims)).toEqual(['metadata/effects/spells/fireball'])
    expect(dims['metadata/effects/spells/fireball']).toEqual(['particles'])
  })

  it('路径归一：反斜杠 + 大小写 + 大写扩展名', () => {
    const files = ['Metadata\\Effects\\Spells\\Arc\\e.EPK']
    const dims = computeDimsTable(files, {})
    expect(dims['metadata/effects/spells/arc']).toEqual(['epk'])
  })

  it('直接落在 spells/ 下（无子目录）不成组', () => {
    const files = ['metadata/effects/spells/loose.pet']
    const dims = computeDimsTable(files, {})
    expect(Object.keys(dims)).toEqual([])
  })
})
