/**
 * 边框帧键 / 命中半径 / mastery 特效键 / 中心图像键 / tooltip 头牌类型 单测（frames.ts）。
 * 照 renderer-spec §4/§6/§7/§8 逆向规则验证。 author: wangjie
 */
import { describe, it, expect } from 'vitest'
import type { TreeNode } from '@shared/trees'
import {
  frameKey,
  backingKey,
  getNodeRadius,
  masteryEffectKey,
  resolveMasteryEffectKey,
  classArtKey,
  ascArtIndex,
  classHighlightAngle,
  tooltipPlaqueType,
  isOracle
} from '../../../src/renderer/src/components/tree/frames'

const n = (p: Partial<TreeNode>): TreeNode =>
  ({
    kind: 'normal',
    group: 0,
    orbit: 0,
    orbitIndex: 0,
    x: 0,
    y: 0,
    out: [],
    name: { en: '' },
    stats: { en: [] },
    ...p
  }) as TreeNode

describe('frames.getNodeRadius', () => {
  it('按 renderer-spec §4 命中半径表', () => {
    expect(getNodeRadius({ kind: 'notable' })).toBe(70)
    expect(getNodeRadius({ kind: 'keystone' })).toBe(109)
    expect(getNodeRadius({ kind: 'mastery' })).toBe(90)
    expect(getNodeRadius({ kind: 'jewel' })).toBe(70)
    expect(getNodeRadius({ kind: 'ascendancyStart' })).toBe(40)
    expect(getNodeRadius({ kind: 'classStart' })).toBe(0)
    expect(getNodeRadius({ kind: 'normal' })).toBe(51)
  })
})

describe('frames.frameKey', () => {
  it('keystone / notable / normal 三态', () => {
    expect(frameKey(n({ kind: 'keystone' }), 'un')).toBe('frame:KeystoneFrameUnallocated')
    expect(frameKey(n({ kind: 'keystone' }), 'can')).toBe('frame:KeystoneFrameCanAllocate')
    expect(frameKey(n({ kind: 'keystone' }), 'alloc')).toBe('frame:KeystoneFrameAllocated')
    expect(frameKey(n({ kind: 'notable' }), 'un')).toBe('frame:NotableFrameUnallocated')
    expect(frameKey(n({ kind: 'normal' }), 'un')).toBe('frame:PSSkillFrame')
    expect(frameKey(n({ kind: 'normal' }), 'can')).toBe('frame:PSSkillFrameHighlighted')
    expect(frameKey(n({ kind: 'normal' }), 'alloc')).toBe('frame:PSSkillFrameActive')
  })

  it('升华框仅两态：can 回退 Unallocated', () => {
    const asc = { kind: 'notable' as const, ascendancy: 'Monk3' }
    expect(frameKey(n(asc), 'un')).toBe('frame:AscendancyFrameNotableUnallocated')
    expect(frameKey(n(asc), 'can')).toBe('frame:AscendancyFrameNotableUnallocated')
    expect(frameKey(n(asc), 'alloc')).toBe('frame:AscendancyFrameNotableAllocated')
    expect(frameKey(n({ kind: 'normal', ascendancy: 'Monk3' }), 'alloc')).toBe(
      'frame:AscendancyFrameNormalAllocated'
    )
  })

  it('ascendancyStart 无态固定帧；mastery/classStart/root 无框', () => {
    expect(frameKey(n({ kind: 'ascendancyStart', ascendancy: 'Monk3' }), 'un')).toBe(
      'frame:AscendancyStartNode'
    )
    expect(frameKey(n({ kind: 'mastery' }), 'un')).toBeNull()
    expect(frameKey(n({ kind: 'classStart' }), 'un')).toBeNull()
    expect(frameKey(n({ kind: 'root' }), 'un')).toBeNull()
  })

  it('污秽 notable 走 BlightedNotableFrame（renderer-spec §4.2）', () => {
    expect(frameKey(n({ kind: 'notable', blighted: true }), 'un')).toBe(
      'frame:BlightedNotableFrameUnallocated'
    )
    expect(frameKey(n({ kind: 'notable', blighted: true }), 'can')).toBe(
      'frame:BlightedNotableFrameCanAllocate'
    )
    expect(frameKey(n({ kind: 'notable', blighted: true }), 'alloc')).toBe(
      'frame:BlightedNotableFrameAllocated'
    )
    // 污秽 jewel 不走 Blighted（图集仅 notable 系），回退 JewelFrame。
    expect(frameKey(n({ kind: 'jewel', blighted: true }), 'un')).toBe('frame:JewelFrameUnallocated')
  })

  it('Druid Oracle（Druid1）走 Oracle 系框', () => {
    expect(frameKey(n({ kind: 'notable', ascendancy: 'Druid1' }), 'un')).toBe(
      'frame:OracleFrameNotableUnallocated'
    )
    expect(frameKey(n({ kind: 'normal', ascendancy: 'Druid1' }), 'alloc')).toBe(
      'frame:OracleFrameAllocated'
    )
    expect(isOracle({ ascendancy: 'Druid1' })).toBe(true)
    expect(isOracle({ ascendancy: 'Monk3' })).toBe(false)
  })
})

describe('frames.backingKey', () => {
  it('升华 notable/normal 有 backing，其它无', () => {
    expect(backingKey(n({ kind: 'notable', ascendancy: 'Monk3' }))).toBe(
      'frame:AscendancyFrameNotableBacking'
    )
    expect(backingKey(n({ kind: 'normal', ascendancy: 'Monk3' }))).toBe(
      'frame:AscendancyFrameNormalBacking'
    )
    expect(backingKey(n({ kind: 'notable' }))).toBeNull()
    expect(backingKey(n({ kind: 'ascendancyStart', ascendancy: 'Monk3' }))).toBeNull()
  })
})

describe('frames.masteryEffectKey', () => {
  const avail = ['Lightning', 'Poison', 'Blind', 'Life', 'Fire', 'Cold']
  it('从 iconPath 主题词模糊匹配特效键', () => {
    expect(masteryEffectKey('Art/2DArt/SkillIcons/passives/MasteryGroupLightning.png', avail)).toBe(
      'masteryEffectActive:Art/2DArt/UIImages/InGame/PassiveMastery/MasteryBackgroundGraphic/MasteryLightningPattern.png'
    )
    expect(masteryEffectKey('Art/2DArt/SkillIcons/passives/MasteryPoison.png', avail)).toContain(
      'MasteryPoisonPattern.png'
    )
    expect(masteryEffectKey('Art/2DArt/SkillIcons/passives/AttackBlindMastery.png', avail)).toContain(
      'MasteryBlindPattern.png'
    )
  })
  it('无命中 / 无 iconPath → null', () => {
    expect(masteryEffectKey('Art/2DArt/SkillIcons/passives/Unknownzzz.png', avail)).toBeNull()
    expect(masteryEffectKey(undefined, avail)).toBeNull()
  })
})

describe('frames.resolveMasteryEffectKey（精确键优先 / 回退，renderer-spec §8）', () => {
  const avail = ['Lightning', 'Poison']
  const exact = 'Art/2DArt/UIImages/InGame/PassiveMastery/MasteryBackgroundGraphic/MasteryLightningPattern.png'
  it('masteryEffect 精确键存在于图集 → 直接用', () => {
    const key = resolveMasteryEffectKey(
      { masteryEffect: exact, iconPath: 'Art/2DArt/SkillIcons/passives/MasteryPoison.png' },
      (k) => k === `masteryEffectActive:${exact}`,
      avail
    )
    expect(key).toBe(`masteryEffectActive:${exact}`)
  })
  it('精确键不在图集 → 回退 iconPath 模糊匹配', () => {
    const key = resolveMasteryEffectKey(
      { masteryEffect: exact, iconPath: 'Art/2DArt/SkillIcons/passives/MasteryPoison.png' },
      () => false, // 图集无任何键
      avail
    )
    expect(key).toContain('MasteryPoisonPattern.png')
  })
  it('无 masteryEffect 字段 → 走 iconPath 模糊匹配', () => {
    const key = resolveMasteryEffectKey(
      { iconPath: 'Art/2DArt/SkillIcons/passives/MasteryLightning.png' },
      () => false,
      avail
    )
    expect(key).toContain('MasteryLightningPattern.png')
  })
})

describe('frames.classArt / classHighlightAngle', () => {
  it('classArtKey 拼 class<Name>:Class<ascIndex>', () => {
    expect(classArtKey('Monk', 0)).toBe('classMonk:Class0')
    expect(classArtKey('Witch', 2)).toBe('classWitch:Class2')
    expect(classArtKey(undefined, 0)).toBeNull()
  })
  it('ascArtIndex 取升华 id 末尾数字', () => {
    expect(ascArtIndex('Monk3')).toBe(3)
    expect(ascArtIndex('Druid1')).toBe(1)
    expect(ascArtIndex(undefined)).toBe(0)
  })
  it('classHighlightAngle 按职业对映射角', () => {
    expect(classHighlightAngle('Witch')).toBe(0)
    expect(classHighlightAngle('Monk')).toBe(60)
    expect(classHighlightAngle('Ranger')).toBe(120)
    expect(classHighlightAngle('Warrior')).toBe(240)
    expect(classHighlightAngle('Druid')).toBe(300)
    expect(classHighlightAngle('???')).toBe(0)
  })
})

describe('frames.tooltipPlaqueType', () => {
  it('六类型选牌', () => {
    expect(tooltipPlaqueType({ kind: 'keystone' })).toBe('keystone')
    expect(tooltipPlaqueType({ kind: 'notable' })).toBe('notable')
    expect(tooltipPlaqueType({ kind: 'jewel' })).toBe('jewel')
    expect(tooltipPlaqueType({ kind: 'normal' })).toBe('normal')
    expect(tooltipPlaqueType({ kind: 'notable', ascendancy: 'Monk3' })).toBe('ascendancy')
    expect(tooltipPlaqueType({ kind: 'notable', ascendancy: 'Druid1' })).toBe('oracle')
  })
})
