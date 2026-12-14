/**
 * iOS 比对样例 craftsim.json：做装模拟器的词缀池装配（iOS CraftPools.load）应与桌面做装页一致。
 * 每个代表基底（含防具属性变体）导出：按变体过滤后的普通/亵渎池条数、换算真实权重后的权重合计、
 * 精髓（普通/完美类）与镶嵌效果条数、带标签与落在互斥组的词条数、首条前缀；
 * 另导出权重模板键与互斥模板键两个归一函数的输入输出。
 * author: wangjie
 */
import { describe, it } from 'vitest'
import { effectiveDefSet, filterModsByCategory, tagFor, weightFor, weightsBaseFor, type CraftMod } from '@/modifier/craft'
import { initRenderer } from '../helpers/game-data'
import { EXPORT, privateFns, writeFixture, type Case } from './fixture'

const BASES: { code: string; category: string | null }[] = [
  { code: 'Wand', category: null },
  { code: 'Ring', category: null },
  { code: 'Body Armour', category: 'str_dex' },
  { code: 'TowerShield', category: null },
  { code: 'Warstaff', category: null }
]

describe.runIf(EXPORT)('iOS 比对样例 craftsim', () => {
  it('导出 craftsim.json', { timeout: 60000 }, async () => {
    const data = await initRenderer()
    const { normWeightKey, normExclKey } = await privateFns<{ normWeightKey: (s: string) => string; normExclKey: (s: string) => string }>(
      'renderer/src/modifier/craft.ts',
      ['normWeightKey', 'normExclKey']
    )
    const groups = new Set(data.craft.exclusions.flat())
    const cases: Case[] = []
    for (const { code, category } of BASES) {
      const cls = data.craft.classes.find((c) => c.code === code)!
      const allowed = effectiveDefSet(code, category)
      const fit = (list: CraftMod[]): CraftMod[] => (allowed ? filterModsByCategory(list, allowed) : list)
      const base = weightsBaseFor(code, category)
      const pools = {
        prefix: fit(cls.prefix), suffix: fit(cls.suffix),
        dPrefix: fit(cls.desecrated.prefix), dSuffix: fit(cls.desecrated.suffix)
      }
      const wOf = (m: CraftMod, gen: 'prefix' | 'suffix'): number => weightFor(base, gen, m.textEn, m.tier) ?? m.weight
      const rawNormalW = [...pools.prefix.map((m) => wOf(m, 'prefix')), ...pools.suffix.map((m) => wOf(m, 'suffix'))]
      const normalUniform = rawNormalW.length > 0 && rawNormalW.every((w) => w <= 1)
      const wsum = (list: CraftMod[], gen: 'prefix' | 'suffix', isNormal: boolean): number =>
        list.reduce((a, m) => a + (isNormal && normalUniform ? 1000 : wOf(m, gen)), 0)
      const all = [...pools.prefix, ...pools.suffix, ...pools.dPrefix, ...pools.dSuffix]
      const p0 = pools.prefix[0]
      cases.push({
        name: `pools ${code}${category ? ` ${category}` : ''}`,
        input: { code, category },
        output: {
          normal: { prefix: pools.prefix.length, suffix: pools.suffix.length },
          desecrated: { prefix: pools.dPrefix.length, suffix: pools.dSuffix.length },
          weightSum: {
            prefix: wsum(pools.prefix, 'prefix', true), suffix: wsum(pools.suffix, 'suffix', true),
            dPrefix: wsum(pools.dPrefix, 'prefix', false), dSuffix: wsum(pools.dSuffix, 'suffix', false)
          },
          essence: { normal: cls.essence.filter((e) => !e.isPerfect).length, perfect: cls.essence.filter((e) => e.isPerfect).length },
          socketable: cls.socketable.length,
          withTags: all.filter((m) => (tagFor(m.statId, m.family) ?? []).length > 0).length,
          withExclusion: [...pools.prefix, ...pools.suffix].filter((m) => groups.has(normExclKey(m.textEn))).length,
          firstPrefix: { family: p0.family, name: p0.name, tier: p0.tier, ilvl: p0.ilvl, textEn: p0.textEn }
        }
      })
    }
    const samples = [
      '(75—79)% increased Physical Damage\n+(175—200) to Accuracy Rating',
      '+(31—33) to Dexterity',
      'Adds (8—12) to (13—19) Cold Damage',
      '+1 to Level of all Slam Skill Gems',
      '(9—9.9)% of Physical Attack Damage Leeched as Life',
      '+(13—17)% to Cold and Chaos Resistances'
    ]
    for (const s of samples) cases.push({ name: `normWeightKey ${s}`, input: s, output: normWeightKey(s) })
    for (const s of samples) cases.push({ name: `normExclKey ${s}`, input: s, output: normExclKey(s) })
    writeFixture('craftsim', cases)
  })
})
