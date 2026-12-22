/**
 * 维度扫描纯映射单测：文件清单 + 每文件非空块名集合 → 目录维度表。
 * 覆盖扩展名维度与块体维度并集、排除 monsters_effects/ground_effects*、路径归一、固定维度顺序。
 * author: wangjie
 */
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { computeDimsTable, loadFxDimsCache } from '@main/fx/dims'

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

  it('支持暗金技能（燃焰漩渦双路径）、升华子目录与辅助/诅咒子目录分组', () => {
    const files = [
      'metadata/effects/microtransactions/misc/uniques/theflameofhope/fx/tornado.pet',
      'metadata/effects/microtransactions/misc/uniques/theflameofhope/tornado.ao',
      'metadata/effects/misc/uniques/weapons/twohandweapons/bow/theflameofhope/arrow_proj_loop.epk',
      'metadata/effects/spells/ascendancy_classes/disciple_of_the_djinns/djinn_fire/djinn_impact_wave.ao',
      'metadata/effects/spells/ascendancy_classes/stormweaver/pet/storm_fire.pet',
      'metadata/effects/spells/supports/doedresundoing/a.pet',
      'metadata/effects/spells/curse_aura/enfeeble/enfeeble_audio.ao'
    ]
    const blockSets = {
      'metadata/effects/microtransactions/misc/uniques/theflameofhope/tornado.ao': new Set(['Lights']),
      'metadata/effects/spells/ascendancy_classes/disciple_of_the_djinns/djinn_fire/djinn_impact_wave.ao': new Set(['ScreenShake']),
      'metadata/effects/spells/curse_aura/enfeeble/enfeeble_audio.ao': new Set(['SoundEvents'])
    }
    const dims = computeDimsTable(files, blockSets)
    expect(dims['metadata/effects/microtransactions/misc/uniques/theflameofhope']).toEqual(['particles', 'lights'])
    expect(dims['metadata/effects/misc/uniques/weapons/twohandweapons/bow/theflameofhope']).toEqual(['epk'])
    expect(dims['metadata/effects/spells/ascendancy_classes/disciple_of_the_djinns/djinn_fire']).toEqual(['shake'])
    expect(dims['metadata/effects/spells/ascendancy_classes/stormweaver']).toEqual(['particles'])
    expect(dims['metadata/effects/spells/supports/doedresundoing']).toEqual(['particles'])
    expect(dims['metadata/effects/spells/curse_aura/enfeeble']).toEqual(['sounds'])
  })
})

describe('loadFxDimsCache（只读缓存，绝不哈希扫描）', () => {
  let dir: string
  const cachePath = (): string => join(dir, 'fx-dims-cache.json')

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'pot-fxdims-test-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('有效缓存：返回 indexSha / dims / builtAt', () => {
    writeFileSync(
      cachePath(),
      JSON.stringify({
        version: 2,
        indexSha: 'abc123',
        builtAt: '2026-07-18T00:00:00.000Z',
        dims: { 'metadata/effects/spells/arc': ['particles'] }
      })
    )
    expect(loadFxDimsCache(dir)).toEqual({
      indexSha: 'abc123',
      dims: { 'metadata/effects/spells/arc': ['particles'] },
      builtAt: '2026-07-18T00:00:00.000Z'
    })
  })

  it('文件缺失：返回 null', () => {
    expect(loadFxDimsCache(dir)).toBeNull()
  })

  it('JSON 损坏：返回 null', () => {
    writeFileSync(cachePath(), '{ not valid json')
    expect(loadFxDimsCache(dir)).toBeNull()
  })

  it('版本不符：返回 null', () => {
    writeFileSync(
      cachePath(),
      JSON.stringify({ version: 99, indexSha: 'abc', builtAt: 'x', dims: {} })
    )
    expect(loadFxDimsCache(dir)).toBeNull()
  })
})
