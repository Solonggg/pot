/**
 * iOS 比对样例 gamedb.json（S1–S9、D1、D2）：iOS 数据层各查询装配后应与桌面返回值一致。
 * S5 / S6 / S7 与 prices.uniqueDetails 取桌面真实 IPC handler 返回值；S1–S4、S8、S9 取桌面 loadGameData 结果。
 * 取样（全量 tooltip 约 4MB，控制文件大小）：每个查询给行数、全部键（S5 slug、S6 名称序、S7 名称）与汇总统计
 * （计数、分类分布、段数、文字长度），完整条目只取前 3 条加若干特征条目（通货单源、缺译、无图标、宝石头框等）；
 * 文字长度按 UTF-16 码元计（Swift 用 utf16.count）。
 * author: wangjie
 */
import { describe, it, vi } from 'vitest'
import { IPC } from '@shared/ipc'
import type { CurrencyDetails, ItemDetail, ItemDetails, Line, UniqueDetails, UniqueEntry } from '@shared/gamefiles'
import { craftClasses, itemSearchKey } from '@/modifier/craft'
import { itemRows } from '@/modifier/data'
import { initRenderer } from '../helpers/game-data'
import { EXPORT, ipc, openDb, writeFixture, type Case } from './fixture'

vi.mock('electron', async () => (await import('./fixture')).electronMock())

type Tip = { lines: Line[]; headTag?: string } | undefined

/** tooltip 汇总：行数、段数、段文字 UTF-16 长度合计 */
const tipStats = (tips: Tip[]): { lines: number; segs: number; chars: number } => {
  let lines = 0
  let segs = 0
  let chars = 0
  for (const t of tips)
    for (const l of t?.lines ?? []) {
      lines++
      for (const s of l.s ?? []) (segs++, (chars += s.t.length))
    }
  return { lines, segs, chars }
}
const countBy = <T,>(list: T[], key: (x: T) => string | undefined): Record<string, number> => {
  const out: Record<string, number> = {}
  for (const x of list) {
    const k = key(x) ?? '(null)'
    out[k] = (out[k] ?? 0) + 1
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
}
const has = <T,>(list: T[], f: (x: T) => unknown): number => list.filter((x) => f(x) != null).length

describe.runIf(EXPORT)('iOS 比对样例 gamedb', () => {
  it('导出 gamedb.json', { timeout: 60000 }, async () => {
    const data = await initRenderer()
    const q = await openDb()
    const cases: Case[] = []
    const add = (name: string, input: unknown, output: unknown): void => {
      cases.push({ name, input, output })
    }

    // S1 数据版本
    add('meta S1', null, { meta: data.meta, userVersion: q('PRAGMA user_version')[0][0] })
    // S2 联盟兜底（只取 poe2）
    const leagues = data.modifier.leagues.filter((l) => l.realm === 'poe2')
    add('leagues S2', null, { count: leagues.length, rows: leagues })
    // S3 词缀基底
    add('craftClasses S3', null, { count: craftClasses.length, rows: craftClasses.map((c) => ({ code: c.code, group: c.group, label: c.label })) })
    // S4 各基底 normal 池前后缀条数 + Ring 前 3 条
    const withGen = (gen: string) => (m: object) => ({ ...m, gen })
    add('craftMods S4', { firstRowsOf: 'Ring' }, {
      total: craftClasses.reduce((s, c) => s + c.prefix.length + c.suffix.length, 0),
      counts: Object.fromEntries(craftClasses.map((c) => [c.code, { prefix: c.prefix.length, suffix: c.suffix.length }])),
      ringPrefix: craftClasses.find((c) => c.code === 'Ring')!.prefix.slice(0, 3).map(withGen('prefix')),
      ringSuffix: craftClasses.find((c) => c.code === 'Ring')!.suffix.slice(0, 3).map(withGen('suffix'))
    })

    // S5 基础物品（D1 通货单源：item_base_detail.tt_en 为空的行取 item_currency_detail 并注入三语名）
    const details = await ipc<ItemDetails>(IPC.gamefilesItemDetails)
    const slugs = Object.keys(details)
    const list = Object.values(details)
    const single = new Set(q('SELECT b.slug FROM item_base_detail b WHERE b.tt_en IS NULL').map((r) => String(r[0])))
    const pickSlugs = (f: (slug: string, d: ItemDetail) => boolean, n = 1): string[] => slugs.filter((s) => f(s, details[s])).slice(0, n)
    const sampleSlugs = [
      ...slugs.slice(0, 3),
      ...slugs.filter((s) => single.has(s)).filter((_s, i) => i % 200 === 0),
      ...pickSlugs((s, d) => single.has(s) && (d.cn == null || d.tw == null)),
      ...pickSlugs((s, d) => single.has(s) && d.en.headTag != null),
      ...pickSlugs((_s, d) => d.icon == null),
      ...pickSlugs((_s, d) => d.cn == null || d.tw == null),
      ...pickSlugs((_s, d) => d.en.headTag != null && !single.has(_s)),
      'An_Audience_with_the_King',
      'Topaz_Ring'
    ]
    add('itemDetails S5', null, {
      count: slugs.length,
      slugs,
      currencySourced: slugs.filter((s) => single.has(s)).length,
      byCls: countBy(list, (d) => d.cls),
      byGrp: countBy(list, (d) => d.grp),
      withIcon: has(list, (d) => d.icon),
      withCn: has(list, (d) => d.cn),
      withTw: has(list, (d) => d.tw),
      withHeadTag: has(list, (d) => d.en.headTag),
      en: tipStats(list.map((d) => d.en)),
      cn: tipStats(list.map((d) => d.cn)),
      tw: tipStats(list.map((d) => d.tw)),
      // iOS 把物品搜索串放在详情上（桌面按英文名另查）
      samples: Object.fromEntries([...new Set(sampleSlugs)].map((s) => [s, { ...details[s], searchKey: itemSearchKey(details[s].en.name) }]))
    })

    // S6 传奇（+ iOS 追加的 baseCls：基础物品英文名 → 分类，同 ItemsView baseClsByName）
    const uniques = await ipc<UniqueEntry[]>(IPC.gamefilesUniqueDetails)
    const baseCls = new Map(list.map((d) => [d.en.name, d.cls]))
    const pickU = (f: (u: UniqueEntry) => boolean): UniqueEntry[] => uniques.filter(f).slice(0, 1)
    const uSamples = [...uniques.slice(0, 3), ...pickU((u) => u.cn == null || u.tw == null), ...pickU((u) => u.nameCn == null || u.nameTw == null), ...pickU((u) => u.icon == null), ...pickU((u) => u.grp === 'cultivated')]
    add('uniqueEntries S6', null, {
      count: uniques.length,
      names: uniques.map((u) => u.nameEn),
      byGrp: countBy(uniques, (u) => u.grp),
      byBaseCls: countBy(uniques, (u) => baseCls.get(u.base ?? '')),
      withNameCn: has(uniques, (u) => u.nameCn),
      withNameTw: has(uniques, (u) => u.nameTw),
      withIcon: has(uniques, (u) => u.icon),
      withBase: has(uniques, (u) => u.base),
      withBaseCn: has(uniques, (u) => u.baseCn),
      withBaseTw: has(uniques, (u) => u.baseTw),
      withCn: has(uniques, (u) => u.cn),
      withTw: has(uniques, (u) => u.tw),
      en: tipStats(uniques.map((u) => u.en)),
      cn: tipStats(uniques.map((u) => u.cn)),
      tw: tipStats(uniques.map((u) => u.tw)),
      samples: [...new Set(uSamples)].map((u) => ({ ...u, baseCls: baseCls.get(u.base ?? '') ?? null, searchKey: itemSearchKey(u.nameEn) }))
    })
    // prices.uniqueDetails：iOS 由 S6 按 nameEn 派生，应与桌面这份一致
    const ud = await ipc<UniqueDetails>(IPC.pricesUniqueDetails)
    const udKeys = Object.keys(ud)
    add('uniqueDetails 由 S6 派生', null, {
      count: udKeys.length,
      withBase: has(Object.values(ud), (d) => d.base),
      withCn: has(Object.values(ud), (d) => d.cn),
      withTw: has(Object.values(ud), (d) => d.tw),
      samples: Object.fromEntries(udKeys.slice(0, 2).map((k) => [k, ud[k]]))
    })

    // S7 通货详情
    const cd = await ipc<CurrencyDetails>(IPC.pricesCurrencyDetails)
    const cKeys = Object.keys(cd)
    const cList = Object.values(cd)
    const pickC = (f: (k: string) => boolean): string[] => cKeys.filter(f).slice(0, 1)
    const cSamples = [...cKeys.slice(0, 3), ...pickC((k) => cd[k].variant === 'gem'), ...pickC((k) => cd[k].stackMax == null), ...pickC((k) => cd[k].cn == null || cd[k].tw == null), ...pickC((k) => cd[k].nameCn == null), ...pickC((k) => cd[k].en.headTag != null && cd[k].variant !== 'gem')]
    add('currencyDetails S7', null, {
      count: cKeys.length,
      keys: cKeys,
      byVariant: countBy(cList, (d) => d.variant),
      withStackMax: has(cList, (d) => d.stackMax),
      withNameCn: has(cList, (d) => d.nameCn),
      withNameTw: has(cList, (d) => d.nameTw),
      withCn: has(cList, (d) => d.cn),
      withTw: has(cList, (d) => d.tw),
      withHeadTag: has(cList, (d) => d.en.headTag),
      en: tipStats(cList.map((d) => d.en)),
      cn: tipStats(cList.map((d) => d.cn)),
      tw: tipStats(cList.map((d) => d.tw)),
      samples: Object.fromEntries([...new Set(cSamples)].map((k) => [k, cd[k]]))
    })

    // S8 通货译名（market 名打底、item_term 覆盖）
    const alias = data.craft.currencyAlias
    const aKeys = Object.keys(alias)
    const overridden = q('SELECT t.term_en FROM item_term t JOIN item i ON i.name_en = t.term_en AND i.market_id IS NOT NULL WHERE t.term_cn IS NOT i.market_name_cn OR t.term_tw IS NOT i.market_name_tw')
      .map((r) => String(r[0]))
      .slice(0, 5)
    add('currencyAlias S8', null, {
      count: aKeys.length,
      withCn: has(Object.values(alias), (a) => a.cn),
      withTw: has(Object.values(alias), (a) => a.tw),
      first: Object.fromEntries(aKeys.slice(0, 3).map((k) => [k, alias[k]])),
      overridden: Object.fromEntries(overridden.map((k) => [k, alias[k]]))
    })
    // S9 交易站物品名
    add('tradeItemRows S9', null, {
      count: itemRows.length,
      unique: itemRows.filter((r) => r.unique).length,
      byCategory: countBy(itemRows, (r) => r.category),
      first: itemRows.slice(0, 3),
      firstUnique: itemRows.filter((r) => r.unique).slice(0, 2)
    })
    writeFixture('gamedb', cases)
  })
})
