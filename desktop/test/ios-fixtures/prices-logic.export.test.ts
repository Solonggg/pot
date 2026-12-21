/**
 * iOS 比对样例 prices-logic.json（P7–P13）：categoryLabel、formatPrice、trendPct、涨跌分级、
 * resolveLeague、relativeTime、detailKey。
 * 输入：poe2scout 已存样例（联盟、分类、通货两页、暗金武器页）+ 价格/时间/名称边界。
 * author: wangjie
 */
import { describe, it, expect, vi } from 'vitest'
import {
  categoryLabel,
  formatPrice,
  trendPct,
  CURRENCY_CATEGORY_LABELS,
  UNIQUE_CATEGORY_LABELS,
  type PriceKind,
  type PriceLeague
} from '@shared/prices'
import { NINJA_CURRENCY_CATEGORIES, NINJA_UNIQUE_CATEGORIES } from '@main/prices/client'
import { EXPORT, privateFns, readScout, writeFixture, type Case } from './fixture'

type T = (key: string, vars?: Record<string, string | number>) => unknown
type Meta = { leagues: PriceLeague[] } | null
/** 涨跌分级：PricesView 行内表达式（JSX 内联，无法调用），tr 为 null 时同样显示 flat */
const trendClass = (tr: number | null): string => (tr == null ? 'flat' : tr > 0.5 ? 'up' : tr < -0.5 ? 'down' : 'flat')

const LANGS = ['cn', 'tw', 'en'] as const
const NOW = Date.parse('2026-09-22T12:00:00.000Z')
const MIN = 60_000
const PRICE_EDGES = [
  0, 0.001, 0.0049, 0.005, 0.125, 0.375, 1.005, 2.675, 9.99, 9.994, 9.995, 9.996, 10, 10.05, 10.25, 99.94, 99.95,
  99.96, 100, 100.5, 101.5, 999.5, 1000, 1234.5, 99999.5, 1e6, 1e9, 1.5e12
]
const DIVINE = 487.41760280757535

interface RawLegacyItem {
  Text?: string
  Name?: string
  CurrentPrice?: number
  PriceLogs?: ({ Price?: number } | null)[]
}
interface RawPage<T> {
  Items: T[]
}
const toLegacyEntry = (it: RawLegacyItem): { name: string; currentPrice: number; history: number[] } => {
  const history = (it.PriceLogs ?? [])
    .filter((l): l is { Price: number } => !!l && typeof l.Price === 'number')
    .map((l) => l.Price)
    .reverse()
  return { name: it.Name || it.Text || '', currentPrice: it.CurrentPrice ?? history[history.length - 1] ?? 0, history }
}

describe.runIf(EXPORT)('iOS 比对样例 prices-logic', () => {
  it('导出 prices-logic.json', async () => {
    const pricesView = await privateFns<{
      resolveLeague: (meta: Meta, global: string) => { value: string; fellBack: boolean }
      relativeTime: (iso: string, t: T) => unknown
      detailKey: (name: string) => string
    }>('renderer/src/views/PricesView.tsx', ['resolveLeague', 'relativeTime', 'detailKey'])
    // 设置页同款 relativeTime 用 time.* 键（手机统一用 time.*），导出它并断言与物价页版本只差键前缀
    const settingsView = await privateFns<{ relativeTime: (iso: string, t: T) => unknown }>('renderer/src/views/SettingsView.tsx', ['relativeTime'])
    const cases: Case[] = []
    const add = (name: string, input: unknown, output: unknown): void => {
      cases.push({ name, input, output })
    }
    const leaguesRaw = readScout<{ Value: string; IsCurrent: boolean; DivinePrice?: number }[]>('leagues.json')!
    const currency = ['currency-currency.json', 'currency-uncutgems.json'].flatMap((f) =>
      readScout<RawPage<RawLegacyItem>>(f)!.Items.map(toLegacyEntry)
    )
    const uniques = readScout<RawPage<RawLegacyItem>>('unique-weapon.json')!.Items.map(toLegacyEntry)
    const entries = [...currency, ...uniques]

    // P7 分类三语名：接口分类 + 本地表全部键 + 未知分类（有/无缓存 label）+ 大类错配
    const catInputs: [PriceKind, string, string?][] = [
      ...new Set([...NINJA_CURRENCY_CATEGORIES.map((c) => c.apiId), ...Object.keys(CURRENCY_CATEGORY_LABELS)])
    ].map((id) => ['currency', id] as [PriceKind, string])
    catInputs.push(
      ...[...new Set([...NINJA_UNIQUE_CATEGORIES.map((c) => c.apiId), ...Object.keys(UNIQUE_CATEGORY_LABELS)])].map(
        (id) => ['unique', id] as [PriceKind, string]
      ),
      ['currency', 'currency', 'Cached Label'],
      ['currency', 'newcat', 'New Category'],
      ['currency', 'newcat'],
      ['unique', 'relic', ''],
      ['currency', 'armour'],
      ['unique', 'currency', 'Currency']
    )
    for (const [kind, apiId, cached] of catInputs)
      for (const lang of LANGS)
        add(`categoryLabel ${kind} ${apiId} ${lang}${cached !== undefined ? ` cached=${cached}` : ''}`, { kind, apiId, lang, cached }, categoryLabel(kind, apiId, lang, cached))

    // P8 价格展示：样例现价 × {神圣石价, 0} + 边界值 × {神圣石价, 100, 0, -1}
    for (const e of entries)
      for (const dp of [DIVINE, 0]) add(`formatPrice ${e.name} dp=${dp}`, { exalted: e.currentPrice, divinePrice: dp }, formatPrice(e.currentPrice, dp))
    for (const v of PRICE_EDGES)
      for (const dp of [DIVINE, 100, 0, -1]) add(`formatPrice 边界 ${v} dp=${dp}`, { exalted: v, divinePrice: dp }, formatPrice(v, dp))
    for (const v of [DIVINE, DIVINE - 1e-9, DIVINE * 2, DIVINE * 1000.5])
      add(`formatPrice 神圣石临界 ${v}`, { exalted: v, divinePrice: DIVINE }, formatPrice(v, DIVINE))

    // P9 / P13 涨跌：样例历史 + 边界序列
    const histories: [string, number[]][] = entries.map((e) => [e.name, e.history])
    histories.push(
      ['空', []],
      ['单点', [5]],
      ['首点为 0', [0, 5, 10]],
      ['末点为 0', [5, 10, 0]],
      ['含负数', [-1, 2, 4]],
      ['持平', [1, 1]],
      ['下跌一半', [2, 1]],
      ['极小首值', [1e-9, 1]],
      ['三点', [3, 4.5, 6]]
    )
    for (const [name, h] of histories) {
      const pct = trendPct(h)
      add(`trendPct ${name}`, h, pct)
      add(`trendClass ${name}`, pct, trendClass(pct))
    }
    for (const v of [0.5, 0.5000001, -0.5, -0.5000001, 0, 100, -100, null])
      add(`trendClass 边界 ${v}`, v, trendClass(v))

    // P10 联盟解析
    const leagues: PriceLeague[] = leaguesRaw.map((l) => ({ value: l.Value, isCurrent: !!l.IsCurrent, divinePrice: l.DivinePrice ?? 0 }))
    const noCurrent = leagues.slice(2, 5).map((l) => ({ ...l, isCurrent: false }))
    const metas: [string, Meta][] = [
      ['meta 为空', null],
      ['联盟列表为空', { leagues: [] }],
      ['接口联盟', { leagues }],
      ['无当前联盟', { leagues: noCurrent }]
    ]
    const globals = ['Forbidden Rites', 'HC Forbidden Rites', 'Runes of Aldur', 'Standard', '', 'forbidden rites', 'Settlers of Kalguur']
    for (const [mname, meta] of metas)
      for (const g of globals) add(`resolveLeague ${mname} global=${g}`, { meta, globalLeague: g }, pricesView.resolveLeague(meta, g))

    // P11 相对时间：固定 now，偏移覆盖各档边界、未来时刻与非法串
    const t: T = (key, vars) => (vars ? { key, n: vars.n } : { key })
    const isoCases: [string, string][] = [
      ['0', new Date(NOW).toISOString()],
      ['-30s', new Date(NOW - 30_000).toISOString()],
      ['-59.999s', new Date(NOW - 59_999).toISOString()],
      ['-60s', new Date(NOW - MIN).toISOString()],
      ['-61s', new Date(NOW - 61_000).toISOString()],
      ['-59m59s', new Date(NOW - 60 * MIN + 1000).toISOString()],
      ['-60m', new Date(NOW - 60 * MIN).toISOString()],
      ['-61m', new Date(NOW - 61 * MIN).toISOString()],
      ['-23h59m', new Date(NOW - 1439 * MIN).toISOString()],
      ['-24h', new Date(NOW - 1440 * MIN).toISOString()],
      ['-47h59m', new Date(NOW - 2879 * MIN).toISOString()],
      ['-48h', new Date(NOW - 2880 * MIN).toISOString()],
      ['-30d', new Date(NOW - 30 * 1440 * MIN).toISOString()],
      ['-400d', new Date(NOW - 400 * 1440 * MIN).toISOString()],
      ['+30s 未来', new Date(NOW + 30_000).toISOString()],
      ['+2h 未来', new Date(NOW + 120 * MIN).toISOString()],
      ['无毫秒', '2026-09-22T11:00:00Z'],
      ['带时区偏移', '2026-09-22T19:00:00+08:00'],
      ['空串', ''],
      ['非法串', 'not-a-date']
    ]
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    for (const [name, iso] of isoCases) {
      const out = settingsView.relativeTime(iso, t)
      const prices = pricesView.relativeTime(iso, t)
      expect(JSON.stringify(prices).replace('prices.sync.', 'time.')).toBe(JSON.stringify(out))
      add(`relativeTime ${name}`, { iso, nowMs: NOW }, out === '' ? { key: '' } : out)
    }
    vi.useRealTimers()

    // P12 详情键
    const names = [
      ...currency.map((e) => e.name),
      'Uncut Skill Gem (Level 20) extra',
      'Uncut Skill Gem(Level 3)',
      'Uncut Skill Gem (Level )',
      'Uncut Skill Gem (Level 3)(Level 4)',
      'Uncut Skill Gem (Level 3) (Level 4)',
      'Uncut Skill Gem (level 3)',
      'Uncut Skill Gem (Level ３)',
      ' (Level 1)',
      ''
    ]
    for (const n of names) add(`detailKey ${n}`, n, pricesView.detailKey(n))
    writeFixture('prices-logic', cases)
  })
})
