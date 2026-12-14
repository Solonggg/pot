/**
 * iOS 比对样例 craft.json（M1–M10）：基底清单与组序、classLabel、变体 chip、firstAvailableVariant、
 * 防御词条过滤、modKey / modTemplate / modText、ilvl 解析，以及代表基底的整条流水线
 * （变体过滤 → groupByMod → 块标题 → 块内 ilvl 过滤 → blockMatches）。
 * 取样（控制文件大小）：整条流水线只导出 Ring 前缀（饰品、无变体，配 ilvl 区间）与 Body Armour
 * 前缀（七个属性变体含全属，防御词缀集中在前缀，配搜索词）；后缀的防御词条由防御词条用例覆盖；
 * 其余基底只在导出时断言全部块模板非空；
 * 防御词条按模板去重；modKey、modTemplate 按数值写法去重 + 等距取样。
 * 流水线用例的块内词缀以 input 列表下标表示，块标题按块 key 汇总在 output.titles；
 * ilvl 与搜索只对最后一个变体（Body Armour 为全属）计算，output.filterCategory 标明。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import * as craft from '@/modifier/craft'
import {
  CATEGORIES,
  categoryDefSet,
  classLabel,
  filterModsByCategory,
  groupByMod,
  groupStripsBasePrefix,
  groupTitle,
  isArmourVariantClass,
  modDefenceStats,
  modKey,
  modTemplate,
  modText,
  variantShortLabel,
  variantsFor,
  type CraftClass,
  type CraftMod
} from '@/modifier/craft'
import { normalizeForMatch } from '@shared/modifier/normalize'
import { initRenderer } from '../helpers/game-data'
import { EXPORT, privateFns, writeFixture, type Case } from './fixture'

const LANGS = ['cn', 'tw', 'en'] as const
type Lang = (typeof LANGS)[number]
type Range = { min: number | null; max: number | null }

const browser = (deps: Record<string, unknown>) =>
  privateFns<{
    parseIlvl: (raw: string) => number | null
    parseIlvlRange: (min: string, max: string) => Range
    filterByIlvl: (mods: CraftMod[], range: Range) => CraftMod[]
    blockMatches: (mods: CraftMod[], lang: Lang, query: string) => boolean
    firstAvailableVariant: () => { code: string; category: string | null }
  }>('renderer/src/views/mods/ModsCraftBrowser.tsx', ['parseIlvl', 'parseIlvlRange', 'filterByIlvl', 'blockMatches', 'firstAvailableVariant'], {
    normalizeForMatch,
    groupTitle,
    variantsFor,
    ...deps
  })

const three = <T,>(f: (lang: Lang) => T): Record<Lang, T> => ({ cn: f('cn'), tw: f('tw'), en: f('en') })
const stride = <T,>(list: T[], n: number): T[] => {
  const step = Math.max(1, Math.floor(list.length / n))
  return list.filter((_, i) => i % step === 0).slice(0, n)
}
const ILVL_STRINGS = ['', ' ', '60', ' 60 ', '-1', '75.9', '0', '-0', '+5', '.5', '5.', '1e2', '0x10', 'abc', '60abc', 'Infinity', '٣', '６０', '1_000', '99999999999']
const ILVL_RANGES: [string, string][] = [['', ''], ['60', ''], ['', '60'], ['45', '75'], ['75.9', '80.1'], ['-1', '50'], ['80', '20'], ['60', '60'], ['abc', '70'], ['100', '']]
const QUERIES = ['护甲', '護甲', 'evasion', 'Evasion Rating', '能量', '最大生命', 'LIFE', '% increased', '#', '＋', 'hjtg', 'nlhd', '', '不存在的词']

describe.runIf(EXPORT)('iOS 比对样例 craft', () => {
  it('导出 craft.json', async () => {
    await initRenderer()
    const { craftClasses, craftClassByCode, CRAFT_GROUPS } = craft
    const fns = await browser({ CRAFT_GROUPS, craftClassByCode, craftClasses })
    const cases: Case[] = []
    const add = (name: string, input: unknown, output: unknown): void => {
      cases.push({ name, input, output })
    }
    const classes = craftClasses.map((c) => ({ code: c.code, group: c.group, label: c.label }))

    // M1 基底清单与组序；M2 classLabel；M5 变体 chip
    add('craftGroups 基底分组', { classes }, CRAFT_GROUPS)
    add('classLabel', { classes }, classes.map((c) => three((lang) => classLabel(c as CraftClass, lang))))
    const edgeClasses = [
      { code: 'X', group: 'g', label: { en: 'LifeFlask', cn: '', tw: '' } },
      { code: 'Y', group: 'g', label: { en: 'STR', cn: '力', tw: '力' } },
      { code: 'Z', group: 'g', label: { en: 'aB cD-eF', cn: 'aB', tw: 'aB' } }
    ]
    add('classLabel 驼峰拆词边界', { classes: edgeClasses }, edgeClasses.map((c) => three((lang) => classLabel(c as CraftClass, lang))))
    add('groupStripsBasePrefix', { groups: CRAFT_GROUPS.map((g) => g.codes) }, CRAFT_GROUPS.map((g) => groupStripsBasePrefix(g.codes)))
    add('CATEGORIES', null, CATEGORIES)
    const chips = craftClasses.map((c) => ({
      code: c.code,
      isArmourVariantClass: isArmourVariantClass(c.code),
      variants: variantsFor(c.code).map((v) => ({ ...v, shortLabel: three((lang) => variantShortLabel(v.category, lang)) }))
    }))
    expect(chips.reduce((s, c) => s + c.variants.length, 0)).toBeGreaterThanOrEqual(73)
    add('variantsFor 全部基底', { codes: classes.map((c) => c.code) }, chips)
    add('variantsFor 非防具与未知基底', { codes: ['Ring', 'Nope', ''] }, ['Ring', 'Nope', ''].map((code) => ({ code, isArmourVariantClass: isArmourVariantClass(code), variants: variantsFor(code) })))
    const shortInputs = [null, '', 'str', 'dex_int', 'str_dex_int', 'int_str', 'foo', 'str_foo', 'str__dex']
    add('variantShortLabel 边界', { categories: shortInputs }, shortInputs.map((c) => three((lang) => variantShortLabel(c, lang))))
    const defInputs = [null, '', ...CATEGORIES.map((c) => c.id), 'foo']
    add('categoryDefSet', { categories: defInputs }, defInputs.map((c) => { const s = categoryDefSet(c); return s ? [...s] : null }))

    // M8 默认选中：真实分组 + 注入分组的边界
    add('firstAvailableVariant 真实数据', { groups: CRAFT_GROUPS, available: craftClasses.map((c) => c.code) }, fns.firstAvailableVariant())
    const fake = async (groups: { group: string; codes: string[] }[], available: string[]): Promise<void> => {
      const byCode = new Map(available.map((code) => [code, { code } as CraftClass]))
      const f = await browser({ CRAFT_GROUPS: groups, craftClassByCode: byCode, craftClasses: available.map((code) => ({ code })) })
      add(`firstAvailableVariant 注入 ${available.join(',') || '空'}`, { groups, available }, f.firstAvailableVariant())
    }
    await fake([{ group: 'weapon1h', codes: ['Claw', 'Wand'] }, { group: 'gloves', codes: ['Gloves'] }], ['Gloves', 'Wand'])
    await fake([{ group: 'weapon1h', codes: ['Claw'] }, { group: 'gloves', codes: ['Gloves'] }], ['Gloves'])
    await fake([{ group: 'weapon1h', codes: ['Claw'] }], ['Ring'])

    // M6 防御词条：防具五类 normal 池去重英文词条（含防御词 + 少量非防御）+ 大小写边界
    const armourMods = ['Body Armour', 'Gloves', 'Boots', 'Helmet', 'TowerShield', 'Targe'].flatMap((c) => {
      const cls = craftClassByCode.get(c)
      return cls ? [...cls.prefix, ...cls.suffix] : []
    })
    const allTexts = [...new Set(armourMods.map((m) => m.textEn))]
    const defTexts = [
      ...allTexts.filter((t) => /armour|evasion|energy shield/i.test(t)),
      ...stride(allTexts.filter((t) => !/armour|evasion|energy shield/i.test(t)), 10),
      '+10 to armour',
      'ARMOUR and EVASION',
      'Energy  Shield',
      'Armour Evasion Energy Shield'
    ]
    const uniqDef = [...new Map(defTexts.map((t) => [modTemplate(t), t])).values()]
    const asMods = uniqDef.map((textEn) => ({ textEn }) as CraftMod)
    add('modDefenceStats', { texts: uniqDef, categories: CATEGORIES.map((c) => c.id) }, {
      stats: uniqDef.map(modDefenceStats),
      kept: Object.fromEntries(
        CATEGORIES.map((c) => {
          const kept = new Set(filterModsByCategory(asMods, categoryDefSet(c.id)!))
          return [c.id, asMods.flatMap((m, i) => (kept.has(m) ? [i] : []))]
        })
      )
    })

    // M3 modKey / modTemplate、M7 modText
    const visible = craftClasses.flatMap((c) => [...c.prefix, ...c.suffix])
    const noStat = [...new Set(visible.filter((m) => !m.statId).map((m) => m.textEn))]
    const keyInputs = [
      ...stride(noStat, 40).map((textEn) => ({ statId: null, textEn })),
      { statId: 'explicit.stat_3299347043', textEn: '+(10—20) to maximum Life' },
      { statId: null, textEn: '' },
      { statId: null, textEn: '  +(10–20)% [Fire]  Damage, 1.5x (a-b) ' },
      { statId: '', textEn: 'Empty StatId Falls Back' }
    ]
    add('modKey', { mods: keyInputs }, keyInputs.map(modKey))
    const tplTexts: string[] = []
    for (const lang of LANGS) {
      const texts = [...new Set(visible.map((m) => modText(m, lang)))]
      const bySig = new Map<string, string>()
      for (const t of texts) {
        const sig = t.replace(/\d+/g, '9').replace(/[^9()+\-–—.#%\s]/g, '').replace(/\s+/g, ' ')
        if (!bySig.has(sig)) bySig.set(sig, t)
      }
      tplTexts.push(...bySig.values(), ...stride(texts, 25))
    }
    tplTexts.push('', '   ', '5', '-5', '+(1—2)', '(1-2)(3–4)', '1.5 2.5', '10 # 20', 'Adds 1 to 2 3', '(+1.5—-2.5)', '增加 (8—12)% 护甲', '（10—20）', '1,000', '٣')
    const uniqTpl = [...new Set(tplTexts)]
    add('modTemplate', { texts: uniqTpl }, uniqTpl.map(modTemplate))
    const textMods = [
      { textEn: 'En', textCn: '简', textTw: '繁' },
      { textEn: 'En', textCn: null, textTw: null },
      { textEn: 'En', textCn: '', textTw: '' }
    ]
    add('modText', { mods: textMods }, textMods.map((m) => three((lang) => modText(m as CraftMod, lang))))

    // M9 ilvl 解析
    add('parseIlvl', { raws: ILVL_STRINGS }, ILVL_STRINGS.map(fns.parseIlvl))
    add('parseIlvlRange', { ranges: ILVL_RANGES }, ILVL_RANGES.map(([a, b]) => fns.parseIlvlRange(a, b)))

    // 全部基底：块模板非空（familyTitle 不移植的前提）
    for (const c of craftClasses)
      for (const v of variantsFor(c.code))
        for (const mods of [c.prefix, c.suffix]) {
          const allowed = categoryDefSet(v.category)
          for (const b of groupByMod(allowed ? filterModsByCategory(mods, allowed) : mods))
            for (const lang of LANGS) expect(modTemplate(modText(b.mods[0], lang)), `${c.code} ${b.key} ${lang}`).not.toBe('')
        }

    // 代表基底整条流水线。块内 ilvl 过滤与搜索按桌面 CraftColumn：先分块，再对每块过滤，0 行或未命中的块隐藏，块序不变
    const pipeline = (code: string, gens: ('prefix' | 'suffix')[], ranges: [string, string][], queries: string[]): void => {
      const cls = craftClassByCode.get(code)!
      const idx = (list: CraftMod[]) => (m: CraftMod) => list.indexOf(m)
      const blocksOf = (list: CraftMod[], allowed: Set<string> | null) => groupByMod(allowed ? filterModsByCategory(list, allowed) : list)
      const titles: Record<string, Record<Lang, string>> = {}
      const variants = variantsFor(code).map((v) => {
        const allowed = isArmourVariantClass(code) ? categoryDefSet(v.category) : null
        const col = (list: CraftMod[]) =>
          blocksOf(list, allowed).map((b) => {
            const title = three((lang) => groupTitle(b.mods, lang))
            if (titles[b.key]) expect(titles[b.key]).toEqual(title)
            titles[b.key] = title
            return { key: b.key, family: b.family, statId: b.statId, mods: b.mods.map(idx(list)) }
          })
        return { category: v.category, ...Object.fromEntries(gens.map((g) => [g, col(cls[g])])) }
      })
      const last = variantsFor(code).at(-1)!
      const allowed = isArmourVariantClass(code) ? categoryDefSet(last.category) : null
      const visibleBlocks = (list: CraftMod[], range: Range, lang: Lang, query: string) =>
        blocksOf(list, allowed).flatMap((b) => {
          const rows = fns.filterByIlvl(b.mods, range)
          return rows.length > 0 && fns.blockMatches(rows, lang, query) ? [{ key: b.key, mods: rows.map(idx(list)) }] : []
        })
      const ilvl = ranges.map(([minRaw, maxRaw]) => {
        const range = fns.parseIlvlRange(minRaw, maxRaw)
        return { minRaw, maxRaw, range, ...Object.fromEntries(gens.map((g) => [g, visibleBlocks(cls[g], range, 'cn', '')])) }
      })
      const search = queries.flatMap((raw) =>
        LANGS.map((lang) => {
          const query = normalizeForMatch(raw)
          const keys = (g: 'prefix' | 'suffix') => visibleBlocks(cls[g], { min: null, max: null }, lang, query).map((b) => b.key)
          return { raw, lang, query, ...Object.fromEntries(gens.map((g) => [g, keys(g)])) }
        })
      )
      const input = { code, ...Object.fromEntries(gens.map((g) => [g, cls[g]])) }
      add(`pipeline ${code} ${gens.join('+')}`, input, { titles, variants, filterCategory: last.category, ilvl, search })
    }
    pipeline('Ring', ['prefix'], ILVL_RANGES, [])
    pipeline('Body Armour', ['prefix'], [], QUERIES)
    writeFixture('craft', cases)
  })
})
