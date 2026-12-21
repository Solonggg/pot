/**
 * iOS 比对样例 price-name.json（P14–P16）：currencyName、displayItemName、displayItemType、
 * displayPriceName、displayPriceBase、priceSearchMatches。
 * 首个用例 tables 放三张查询表（通货译名、通货详情名、交易站物品行），其余用例都基于它计算。
 * 查询表按被测名称取子集：译名与详情取被测键；物品行按 nameEn、typeEn 各取全量里的首条命中行并保留原序，
 * 首条命中语义不变，导出时断言子集结果与全量结果一致。
 * 批量用例 input.names 为一批英文名，output 按 cn/tw/en 各给一列结果。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { currencyName, initCraft, itemSearchKey } from '@/modifier/craft'
import { itemRows } from '@/modifier/data'
import { displayItemName, displayItemType, type ItemRow } from '@/modifier/items'
import { displayPriceName, displayPriceBase, priceSearchMatches } from '@/lib/price-name'
import type { CurrencyDetails } from '@shared/gamefiles'
import type { PriceEntry } from '@shared/prices'
import { initRenderer } from '../helpers/game-data'
import { EXPORT, openDb, readScout, writeFixture, type Case } from './fixture'

const LANGS = ['cn', 'tw', 'en'] as const
const SAMPLE = 60
type Lang = (typeof LANGS)[number]
type Calc = (rows: ItemRow[], details: CurrencyDetails | undefined, en: string, lang: Lang) => string

const stride = <T,>(list: T[], n: number): T[] => {
  const step = Math.max(1, Math.floor(list.length / n))
  return list.filter((_, i) => i % step === 0).slice(0, n)
}
const uniq = <T,>(list: T[]): T[] => [...new Set(list)]

describe.runIf(EXPORT)('iOS 比对样例 price-name', () => {
  it('导出 price-name.json', async () => {
    const data = await initRenderer()
    const fullAlias = data.craft.currencyAlias
    const q = await openDb()
    const fullDetails: CurrencyDetails = {}
    for (const [en, cn, tw] of q('SELECT i.name_en, i.name_cn, i.name_tw FROM item_currency_detail d JOIN item i ON i.id = d.item_id')) {
      const d: Record<string, string> = {}
      if (cn != null) d.nameCn = String(cn)
      if (tw != null) d.nameTw = String(tw)
      fullDetails[String(en)] = d as never
    }

    // 物价条目：历史样例通货两页 + 暗金三页（仅取英文名与基底名测试本地化匹配链）
    interface RawSample { Text?: string; Name?: string; ItemMetadata?: { base_type?: string } }
    const page = (f: string): RawSample[] => readScout<{ Items: RawSample[] }>(f)?.Items ?? []
    const entries: Pick<PriceEntry, 'name' | 'baseType'>[] = [
      ...['currency-currency.json', 'currency-uncutgems.json'].flatMap((f) =>
        page(f).map((it) => ({ name: it.Text ?? '' }))
      ),
      ...['unique-weapon.json', 'unique-accessory.json', 'unique-armour.json'].flatMap((f) =>
        page(f).map((it) => ({ name: it.Name || it.Text || '', baseType: it.ItemMetadata?.base_type }))
      )
    ]
    const priceNames = uniq([
      ...entries.map((e) => e.name),
      'Uncut Skill Gem (Level 99)',
      'Unknown Thing (Level 3)',
      'Divine Orb (Level 2)',
      'Mirror of Kalandra ',
      'exalted orb',
      'Not A Real Item',
      ''
    ])
    const bases = uniq([...entries.map((e) => e.baseType).filter((b): b is string => !!b), 'Divine Orb', 'Not A Real Base', ''])

    // 交易站名称：等距取样 + 同键多行且译名不同（首条命中靶子）+ 缺译行
    const firstWins = (key: 'nameEn' | 'typeEn'): string[] => {
      const seen = new Map<string, ItemRow>()
      const out: string[] = []
      for (const r of itemRows) {
        const k = r[key]
        if (!k) continue
        const f = seen.get(k)
        if (!f) seen.set(k, r)
        else if (key === 'nameEn' ? f.nameCn !== r.nameCn || f.nameTw !== r.nameTw : f.typeCn !== r.typeCn || f.typeTw !== r.typeTw)
          out.push(k)
      }
      return uniq(out)
    }
    const itemNames = uniq([
      ...stride(uniq(itemRows.map((r) => r.nameEn).filter((n): n is string => !!n)), SAMPLE),
      ...firstWins('nameEn').slice(0, 10),
      ...itemRows.filter((r) => r.nameEn && r.nameCn == null).map((r) => r.nameEn!).slice(0, 5),
      ...stride(uniq(itemRows.map((r) => r.typeEn)), 20),
      'Not A Real Item'
    ])
    const itemTypes = uniq([
      ...stride(uniq(itemRows.map((r) => r.typeEn)), SAMPLE),
      ...firstWins('typeEn').slice(0, 10),
      ...itemRows.filter((r) => r.typeTw == null).map((r) => r.typeEn).slice(0, 5),
      'Not A Real Base'
    ])
    const aliasKeys = Object.keys(fullAlias)
    const aliasNames = uniq([
      ...stride(aliasKeys, SAMPLE),
      ...aliasKeys.filter((k) => fullAlias[k].cn == null || fullAlias[k].tw == null).slice(0, 10),
      'Not A Currency',
      ''
    ])

    // 查询表子集
    const tested = new Set([...priceNames, ...priceNames.map((n) => n.replace(/ \(Level \d+\)$/, '')), ...bases, ...itemNames, ...itemTypes, ...aliasNames])
    const keep = new Set<number>()
    const seenName = new Set<string>()
    const seenType = new Set<string>()
    itemRows.forEach((r, i) => {
      if (r.nameEn != null && tested.has(r.nameEn) && !seenName.has(r.nameEn)) (seenName.add(r.nameEn), keep.add(i))
      if (tested.has(r.typeEn) && !seenType.has(r.typeEn)) (seenType.add(r.typeEn), keep.add(i))
    })
    const rows = itemRows.filter((_, i) => keep.has(i))
    const details: CurrencyDetails = Object.fromEntries(Object.entries(fullDetails).filter(([en]) => tested.has(en)))
    const alias = Object.fromEntries(Object.entries(fullAlias).filter(([en]) => tested.has(en)))

    const cases: Case[] = [
      {
        name: 'tables 查询表',
        input: { currencyAlias: alias, currencyDetails: details, itemRows: rows },
        output: { currencyAlias: Object.keys(alias).length, currencyDetails: Object.keys(details).length, itemRows: rows.length }
      }
    ]
    /** 子集表与全量表各算一遍，一致才写入 */
    const run = (sub: boolean, names: string[], calc: Calc, withDetails: boolean): Record<string, string[]> => {
      initCraft({ ...data.craft, currencyAlias: sub ? alias : fullAlias })
      const ds = withDetails ? (sub ? details : fullDetails) : undefined
      return Object.fromEntries(LANGS.map((lang) => [lang, names.map((en) => calc(sub ? rows : itemRows, ds, en, lang))]))
    }
    const batch = (name: string, names: string[], calc: Calc, withDetails = true): void => {
      const output = run(true, names, calc, withDetails)
      expect(output).toEqual(run(false, names, calc, withDetails))
      cases.push({ name, input: { names }, output })
    }

    // P15 通货译名（fallback=false 为物价链用法）
    batch('currencyName fallback=false', aliasNames, (_r, _d, en, lang) => currencyName(en, lang, false))
    batch('currencyName fallback=true', aliasNames, (_r, _d, en, lang) => currencyName(en, lang, true))
    // P16 交易站暗金名 / 基底名
    batch('displayItemName', itemNames, (rs, _d, en, lang) => displayItemName(rs, en, lang))
    batch('displayItemType', itemTypes, (rs, _d, en, lang) => displayItemType(rs, en, lang))
    // P14 物价显示名链与基底链
    batch('displayPriceName', priceNames, (rs, ds, en, lang) => displayPriceName(rs, en, lang, ds))
    batch('displayPriceName 无详情表', priceNames.filter((n) => entries.some((e) => e.name === n && !e.baseType)), (rs, _d, en, lang) => displayPriceName(rs, en, lang), false)
    batch('displayPriceBase', bases, (rs, _d, en, lang) => displayPriceBase(rs, en, lang))

    // 搜索：物价条目 cn 显示名（取样 40 条再加 tw）× 查询词，输出每个查询命中的条目下标
    initCraft({ ...data.craft, currencyAlias: alias })
    const items = [
      ...entries.map((e) => ({ display: displayPriceName(rows, e.name, 'cn', details), en: e.name, baseEn: e.baseType })),
      ...stride(entries, 40).map((e) => ({ display: displayPriceName(rows, e.name, 'tw', details), en: e.name, baseEn: e.baseType }))
    ]
    const queries = ['神圣', '神聖', 'divine', 'Divine Orb', 'DIVINE ORB', ' 神圣 ', '', '   ', '#', '崇高石', 'orb of', 'ring', '戒指', '(Level 20)', '20级', 'level 20', '＋', 'uncut', 'Spear', '长矛', '100%', '剝離石', '无效石', 'bls', 'sss']
    // 物品搜索串按去掉等级后缀的英文名查，随样例一起给出
    const keys = Object.fromEntries(
      items.map((it) => it.en.replace(/ \(Level \d+\)$/, '')).filter((en) => itemSearchKey(en)).map((en) => [en, itemSearchKey(en)])
    )
    cases.push({
      name: 'priceSearchMatches',
      input: { items, queries, keys },
      output: queries.map((qs) => items.flatMap((it, i) => (priceSearchMatches(it.display, it.en, it.baseEn, qs) ? [i] : [])))
    })
    writeFixture('price-name', cases)
  })
})
