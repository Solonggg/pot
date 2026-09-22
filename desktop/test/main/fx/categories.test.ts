/**
 * 分类选择器 + 保护白名单单测。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import {
  CATEGORY_RULES,
  EFFECT_PROTECTED_PREFIXES,
  PARTICLE_PROTECTED_PREFIXES,
  RECOMMENDED_CATEGORIES,
  isEffectProtected,
  isParticleProtected,
  isStartupSceneProtected,
  normalizePath
} from '@main/fx/categories'

describe('normalizePath', () => {
  it('反斜杠→正斜杠 + 全小写', () => {
    expect(normalizePath('Metadata\\Effects\\Spells\\Fireball.AO')).toBe(
      'metadata/effects/spells/fireball.ao'
    )
  })
})

describe('开机场景保护', () => {
  it('characterselection / char_selection 两种拼写均命中（任意位置）', () => {
    expect(isStartupSceneProtected('metadata/terrain/characterselection/x.ao')).toBe(true)
    expect(isStartupSceneProtected('metadata/effects/misc/char_selection/x.ao')).toBe(true)
    expect(
      isStartupSceneProtected('metadata/particles/enviro_effects/gallowscharacterselection/f.pet')
    ).toBe(true)
    expect(isStartupSceneProtected('metadata/effects/spells/fireball/fireball.ao')).toBe(false)
  })
})

describe('保护前缀条数（对照 patches.rs）', () => {
  it('粒子保护 9 条', () => {
    expect(PARTICLE_PROTECTED_PREFIXES.length).toBe(9)
  })
  it('技能/地面保护 29 条', () => {
    expect(EFFECT_PROTECTED_PREFIXES.length).toBe(29)
  })
})

describe('致命地板保护命中', () => {
  it('caustic/desecrated/chimera 地面被保护', () => {
    expect(isEffectProtected('metadata/effects/spells/ground_effects/caustic/pool.ao')).toBe(true)
    expect(
      isEffectProtected('metadata/effects/spells/ground_effects_v2/desecrated/pool.ao')
    ).toBe(true)
    expect(
      isEffectProtected('metadata/effects/spells/ground_effects/chimera_smoke/smoke.ao')
    ).toBe(true)
  })
  it('普通技能特效不被保护', () => {
    expect(isEffectProtected('metadata/effects/spells/fireball/fireball.ao')).toBe(false)
  })
  it('粒子机制/首领前缀被保护', () => {
    expect(
      isParticleProtected('metadata/particles/monster_effects/league_legion/rewardsystem/x.pet')
    ).toBe(true)
    expect(isParticleProtected('metadata/particles/animate_armour/base.pet')).toBe(false)
  })
})

describe('分类选择器路径匹配', () => {
  const R = CATEGORY_RULES

  it('particles：只选 metadata/particles 下 .pet/.trl', () => {
    expect(R.particles.selects('metadata/particles/fireball/a.pet')).toBe(true)
    expect(R.particles.selects('metadata/particles/fireball/a.trl')).toBe(true)
    expect(R.particles.selects('metadata/particles/fireball/a.ao')).toBe(false)
    expect(R.particles.selects('metadata/effects/spells/fireball/a.pet')).toBe(false)
  })

  it('effects：spells 下 .ao/.aoc，排除 ground_effects', () => {
    expect(R.effects.selects('metadata/effects/spells/fireball/a.ao')).toBe(true)
    expect(R.effects.selects('metadata/effects/spells/fireball/a.aoc')).toBe(true)
    expect(R.effects.selects('metadata/effects/spells/ground_effects/caustic/a.ao')).toBe(false)
    expect(R.effects.selects('metadata/effects/spells/fireball/a.pet')).toBe(false)
  })

  it('ground：只选 ground_effects* 下 .ao/.aoc', () => {
    expect(R.ground.selects('metadata/effects/spells/ground_effects/fire/a.ao')).toBe(true)
    expect(R.ground.selects('metadata/effects/spells/ground_effects_v3/burning/a.aoc')).toBe(true)
    expect(R.ground.selects('metadata/effects/spells/fireball/a.ao')).toBe(false)
  })

  it('env：只选 environmentsettings 下 .env', () => {
    expect(R.env.selects('metadata/environmentsettings/1_1_1.env')).toBe(true)
    expect(R.env.selects('metadata/environmentsettings/a.txt')).toBe(false)
  })

  it('mtx：microtransactions 下 .epk/.pet/.trl', () => {
    expect(R.mtx.selects('metadata/effects/microtransactions/p/a.epk')).toBe(true)
    expect(R.mtx.selects('metadata/effects/microtransactions/p/a.pet')).toBe(true)
    expect(R.mtx.selects('metadata/effects/microtransactions/p/a.ao')).toBe(false)
  })

  it('allSounds：动画文件在范围内且非 environmentsettings/非开机场景', () => {
    expect(R.allSounds.selects('metadata/effects/spells/fireball/a.ao')).toBe(true)
    expect(R.allSounds.selects('metadata/monsters/x/y.ot')).toBe(true)
    expect(R.allSounds.selects('metadata/environmentsettings/1_1_1.ao')).toBe(false)
    expect(R.allSounds.selects('metadata/effects/spells/fireball/a.pet')).toBe(false) // 粒子非声音目标
    expect(R.allSounds.selects('metadata/terrain/characterselection/g.ao')).toBe(false) // 开机场景
  })

  it('skillSounds：spells 下动画文件，排除 monsters_effects', () => {
    expect(R.skillSounds.selects('metadata/effects/spells/fireball/a.ao')).toBe(true)
    expect(R.skillSounds.selects('metadata/effects/spells/monsters_effects/boss/a.ao')).toBe(false)
  })

  it('monsterSounds：monsters_effects 或 metadata/monsters 下动画文件', () => {
    expect(R.monsterSounds.selects('metadata/effects/spells/monsters_effects/boss/a.aoc')).toBe(
      true
    )
    expect(R.monsterSounds.selects('metadata/monsters/x/y.ao')).toBe(true)
    expect(R.monsterSounds.selects('metadata/effects/spells/fireball/a.ao')).toBe(false)
  })
})

describe('mtx 变换器分扩展名', () => {
  it('.epk → 纯 BOM；.pet/.trl → BOM+"0"', () => {
    const epk = CATEGORY_RULES.mtx.transform(
      Buffer.from([0xff, 0xfe]),
      'metadata/effects/microtransactions/p/a.epk'
    )
    expect([...epk]).toEqual([0xff, 0xfe])
    const pet = CATEGORY_RULES.mtx.transform(
      Buffer.from([0xff, 0xfe]),
      'metadata/effects/microtransactions/p/a.pet'
    )
    expect([...pet]).toEqual([0xff, 0xfe, 0x30, 0x00])
  })
})

describe('推荐档', () => {
  it('推荐档 = 粒子 + MTX + 环境（安全项）', () => {
    expect([...RECOMMENDED_CATEGORIES].sort()).toEqual(['env', 'mtx', 'particles'])
  })
})
