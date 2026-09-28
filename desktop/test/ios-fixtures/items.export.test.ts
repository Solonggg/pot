/**
 * iOS 比对样例 items.json（I1–I6）：分类常量、parseReqLevel、classRank、传奇基底分类、compareNumericName、
 * itemName / uniqueDisplayName、[DNT] 过滤、分类计数与可见组、分桶排序、搜索分组。
 * 数据取桌面真实 IPC 返回值（gamefiles.itemDetails / uniqueDetails）。
 * 取样（控制文件大小）：分桶排序只导出 Waystones、Rings、Life_Flasks、Omen、Map_Fragments、Quivers 六个分类桶
 * 与 weapon 传奇组；parseReqLevel 按解析出的等级去重；compareNumericName 取三语全量按比较排序后的相邻对，
 * 含数字的对全收，其余等距取样，每对正反各比一次；搜索只放命中项与少量未命中项，查询串的归一化单独成例。
 * 用例里的 lines 只保留 k==='req' 的行（parseReqLevel 只读首个 req 行，结果不变）；
 * 基础物品排序结果用 slug 表示，传奇排序与搜索结果里的传奇用 input 列表下标表示。
 * ItemsView 里的 hit / hitUnique、[DNT] 过滤、分桶比较器、搜索分组、计数是组件内联代码，无法调用，按原文照写并标注。
 * author: wangjie
 */
import { describe, it, vi } from 'vitest'
import { IPC } from '@shared/ipc'
import { ITEM_CLASS_GROUPS, ITEM_GROUP_ORDER } from '@shared/items'
import { FLAT_ITEM_CLASSES, classRank, compareNumericName, parseReqLevel } from '@shared/itemsort'
import type { ItemDetail, ItemDetails, Line, UniqueEntry } from '@shared/gamefiles'
import { uniqueDisplayName } from '@/components/poe-tooltip/UniqueHoverTooltip'
import { itemSearchKey } from '@/modifier/craft'
import { normalizeForMatch } from '@shared/modifier/normalize'
import { initRenderer } from '../helpers/game-data'
import { EXPORT, ipc, privateFns, writeFixture, type Case } from './fixture'

vi.mock('electron', async () => (await import('./fixture')).electronMock())

const LANGS = ['cn', 'tw', 'en'] as const
type Lang = (typeof LANGS)[number]
type Item = { slug: string; detail: ItemDetail }
/** ItemsView 未导出的 itemName，导出用例开始时取 */
let itemName: (d: ItemDetail, lang: Lang) => string

const BASE_BUCKETS = ['Waystones', 'Rings', 'Life_Flasks', 'Omen', 'Map_Fragments', 'Quivers']
const UNIQUE_BUCKETS = ['weapon']
const UNIQUE_GRPS = ['weapon', 'armour', 'other', 'cultivated']
const QUERY_RAWS = ['戒指', 'ring', 'RING', '  Ring  ', 'Tier 1', '(tier 1', '之拥', '擁', '', '   ', '\tＲｉｎｇ\n']
const QUERIES = ['戒指', 'ring', 'tier 1', '(tier 1', '之拥', '擁', 'wxs', '剝離石', 'xyz 不存在', '']
const PAIR_SAMPLE = 40

/** ItemsView 内联：按英文名取物品搜索串，包含已归一化的查询串 */
const hit = (d: ItemDetail, q: string): boolean => itemSearchKey(d.en.name).includes(q)
const hitUnique = (u: UniqueEntry, q: string): boolean => itemSearchKey(u.nameEn).includes(q)
/** ItemsView 内联：分类桶比较器与传奇桶比较器 */
const cmpItem = (lang: Lang) => (a: Item, b: Item): number =>
  parseReqLevel(a.detail.en.lines) - parseReqLevel(b.detail.en.lines) || compareNumericName(itemName(a.detail, lang), itemName(b.detail, lang))
const cmpUnique = (lang: Lang, baseCls: Map<string, string>) => (a: UniqueEntry, b: UniqueEntry): number =>
  classRank(baseCls.get(a.base ?? '')) - classRank(baseCls.get(b.base ?? '')) ||
  parseReqLevel(a.en.lines) - parseReqLevel(b.en.lines) ||
  compareNumericName(uniqueDisplayName(a, lang), uniqueDisplayName(b, lang))

const reqOnly = (lines: Line[]): Line[] => lines.filter((l) => l.k === 'req')
const slimItem = ({ slug, detail: d }: Item) => ({
  slug,
  cls: d.cls,
  en: { name: d.en.name, lines: reqOnly(d.en.lines) },
  ...(d.cn && { cn: { name: d.cn.name } }),
  ...(d.tw && { tw: { name: d.tw.name } }),
  searchKey: itemSearchKey(d.en.name)
})
const slimUnique = (u: UniqueEntry, baseCls: Map<string, string>) => ({
  nameEn: u.nameEn,
  ...(u.nameCn != null && { nameCn: u.nameCn }),
  ...(u.nameTw != null && { nameTw: u.nameTw }),
  grp: u.grp,
  ...(u.base != null && { base: u.base }),
  ...(baseCls.has(u.base ?? '') && { baseCls: baseCls.get(u.base ?? '') }),
  en: { lines: reqOnly(u.en.lines) },
  searchKey: itemSearchKey(u.nameEn)
})
const stride = <T,>(list: T[], n: number): T[] => {
  const step = Math.max(1, Math.floor(list.length / n))
  return list.filter((_, i) => i % step === 0).slice(0, n)
}

describe.runIf(EXPORT)('iOS 比对样例 items', () => {
  it('导出 items.json', async () => {
    await initRenderer()
    ;({ itemName } = await privateFns<{ itemName: typeof itemName }>('renderer/src/views/ItemsView.tsx', ['itemName']))
    const details = await ipc<ItemDetails>(IPC.gamefilesItemDetails)
    const uniques = await ipc<UniqueEntry[]>(IPC.gamefilesUniqueDetails)
    const cases: Case[] = []
    const add = (name: string, input: unknown, output: unknown): void => {
      cases.push({ name, input, output })
    }

    // I1 分类常量
    add('constants 分类常量', null, { ITEM_CLASS_GROUPS, ITEM_GROUP_ORDER, FLAT_ITEM_CLASSES })

    // I5 [DNT] 过滤（ItemsView 内联：en 名以 [DNT] 开头即剔除）
    const dnt = ['Ring', '[DNT] Test Ring', '[dnt] lower', ' [DNT] leading space', 'Foo [DNT]', '[DNT]']
    add('dntFilter', { names: dnt }, dnt.map((n) => !n.startsWith('[DNT]')))
    const items: Item[] = Object.entries(details)
      .map(([slug, detail]) => ({ slug, detail }))
      .filter(({ detail }) => !detail.en.name.startsWith('[DNT]'))
    const uniqueItems = uniques.filter((u) => !u.nameEn.startsWith('[DNT]'))
    const baseCls = new Map(items.map(({ detail }) => [detail.en.name, detail.cls]))

    // I2 需求等级：全量 req 行去重 + 边界
    const reqSeen = new Map<number, Line[]>()
    for (const lines of [...items.map((it) => it.detail.en.lines), ...uniqueItems.map((u) => u.en.lines)]) {
      const r = reqOnly(lines)
      if (!reqSeen.has(parseReqLevel(r))) reqSeen.set(parseReqLevel(r), r)
    }
    const reqInputs: (Line[] | null)[] = [
      ...reqSeen.values(),
      null,
      [],
      [{ k: 'prop', s: [{ t: 'Level 5' }] }],
      [{ k: 'req' }],
      [{ k: 'req', s: [{ t: 'Requires: Lev' }, { t: 'el 12' }] }],
      [{ k: 'req', s: [{ t: 'Requires: Level (1–90)' }] }],
      [{ k: 'req', s: [{ t: 'level 5' }] }],
      [{ k: 'req', s: [{ t: 'Level 007' }] }],
      [{ k: 'req', s: [{ t: 'Str 10' }] }, { k: 'req', s: [{ t: 'Level 30' }] }]
    ]
    add('parseReqLevel', { lines: reqInputs }, reqInputs.map((l) => parseReqLevel(l ?? undefined)))

    // I3 分类位次：全部分类 + 传奇基底分类 + 缺失
    const clsInputs = [...new Set([...FLAT_ITEM_CLASSES, ...items.map((it) => it.detail.cls), 'Unknown_Class', ''])]
    add('classRank', { classes: [...clsInputs, null] }, [...clsInputs.map((c) => classRank(c)), classRank(undefined)])
    // 传奇基底名 → 分类（ItemsView baseClsByName：基础物品英文名 → cls）
    const bases = [...new Set(uniqueItems.map((u) => u.base ?? ''))]
    add('baseCls 传奇基底分类', { bases }, bases.map((b) => baseCls.get(b) ?? null))

    // I4 名称比较：三语全量按比较排序后的相邻对
    for (const lang of LANGS) {
      const names = [...new Set([...items.map((it) => itemName(it.detail, lang)), ...uniqueItems.map((u) => uniqueDisplayName(u, lang))])].sort(compareNumericName)
      const pairs = names.slice(1).map((b, i) => [names[i], b])
      const digit = pairs.filter(([a, b]) => /\d/.test(a + b))
      const picked = [...digit, ...stride(pairs.filter(([a, b]) => !/\d/.test(a + b)), PAIR_SAMPLE)]
      const both = picked.flatMap(([a, b]) => [[a, b], [b, a]])
      add(`compareNumericName ${lang}`, { pairs: both }, both.map(([a, b]) => Math.sign(compareNumericName(a, b))))
    }
    const edgePairs = [['a', 'a'], ['', 'a'], ['a', 'A'], ['Tier 2', 'Tier 10'], ['x2y', 'x10y'], ['1.5', '1.10'], ['a-1', 'a1'], ['2', '١٠'], ['二', '十'], ['ｂ', 'b'], ["O'Brien", 'Obrien'], ['Z', 'a'], ['之', '一']]
    add('compareNumericName 边界', { pairs: edgePairs }, edgePairs.map(([a, b]) => Math.sign(compareNumericName(a, b))))

    // itemName / uniqueDisplayName 缺译回退
    const nameItems = [
      { cls: 'X', grp: 'g', en: { name: 'En', lines: [] }, cn: { name: '简', lines: [] }, tw: { name: '繁', lines: [] } },
      { cls: 'X', grp: 'g', en: { name: 'En', lines: [] } }
    ] as ItemDetail[]
    add('itemName', { details: nameItems }, nameItems.map((d) => Object.fromEntries(LANGS.map((l) => [l, itemName(d, l)]))))
    const nameUniques = [
      { nameEn: 'En', nameCn: '简', nameTw: '繁', grp: 'g', en: { lines: [] } },
      { nameEn: 'En', grp: 'g', en: { lines: [] } }
    ] as UniqueEntry[]
    add('uniqueDisplayName', { uniques: nameUniques }, nameUniques.map((u) => Object.fromEntries(LANGS.map((l) => [l, uniqueDisplayName(u, l)]))))

    // 分类计数与可见组（ItemsView 内联 countByCls / groupCount / visibleGroups / subClasses）
    const groupsOf = (countByCls: Record<string, number>, uniqueCountByGrp: Record<string, number>) => {
      const groupCount = (g: string): number =>
        g === 'unique' ? Object.values(uniqueCountByGrp).reduce((s, n) => s + n, 0) : ITEM_CLASS_GROUPS[g].reduce((s, c) => s + (countByCls[c] ?? 0), 0)
      const order = [...ITEM_GROUP_ORDER, 'unique']
      return {
        groupCount: Object.fromEntries(order.map((g) => [g, groupCount(g)])),
        visibleGroups: order.filter((g) => groupCount(g) > 0),
        subClasses: Object.fromEntries(
          order.map((g) => [g, g === 'unique' ? UNIQUE_GRPS.filter((u) => (uniqueCountByGrp[u] ?? 0) > 0).map((u) => `unique_${u}`) : ITEM_CLASS_GROUPS[g].filter((c) => (countByCls[c] ?? 0) > 0)])
        )
      }
    }
    const countByCls: Record<string, number> = {}
    for (const it of items) countByCls[it.detail.cls] = (countByCls[it.detail.cls] ?? 0) + 1
    const uniqueCountByGrp: Record<string, number> = {}
    for (const u of uniqueItems) uniqueCountByGrp[u.grp] = (uniqueCountByGrp[u.grp] ?? 0) + 1
    add('groups 真实计数', { countByCls, uniqueCountByGrp }, groupsOf(countByCls, uniqueCountByGrp))
    const sparse = { countByCls: { Rings: 3, Omen: 0 }, uniqueCountByGrp: { armour: 2 } }
    add('groups 空组隐藏', sparse, groupsOf(sparse.countByCls, sparse.uniqueCountByGrp))

    // I6 分桶排序（桶内保持 IPC 返回序作为初始序）
    for (const cls of BASE_BUCKETS) {
      const bucket = items.filter((it) => it.detail.cls === cls)
      add(`sortBase ${cls}`, { items: bucket.map(slimItem) }, Object.fromEntries(LANGS.map((l) => [l, [...bucket].sort(cmpItem(l)).map((it) => it.slug)])))
    }
    for (const grp of UNIQUE_BUCKETS) {
      const bucket = uniqueItems.filter((u) => u.grp === grp)
      add(`sortUnique ${grp}`, { uniques: bucket.map((u) => slimUnique(u, baseCls)) }, Object.fromEntries(LANGS.map((l) => [l, [...bucket].sort(cmpUnique(l, baseCls)).map((u) => bucket.indexOf(u))])))
    }

    // 搜索：查询串 normalizeForMatch 归一，跨组命中后按扁平分类序 / 传奇四组分组（ItemsView searchBase / searchBaseGroups 等内联）
    add('searchQuery 查询串处理', { raws: QUERY_RAWS }, QUERY_RAWS.map((raw) => ({ q: normalizeForMatch(raw), searching: normalizeForMatch(raw).length > 0 })))
    for (const raw of QUERIES) {
      const q = normalizeForMatch(raw)
      const baseHits = q ? items.filter(({ detail }) => hit(detail, q)) : []
      const uniqueHits = q ? uniqueItems.filter((u) => hitUnique(u, q)) : []
      const baseInput = [...baseHits, ...stride(items.filter((it) => !baseHits.includes(it)), 5)]
      const uniqueInput = [...uniqueHits, ...stride(uniqueItems.filter((u) => !uniqueHits.includes(u)), 5)]
      const output = Object.fromEntries(
        LANGS.map((lang) => {
          const sb = [...baseHits].sort(cmpItem(lang))
          const su = [...uniqueHits].sort(cmpUnique(lang, baseCls))
          return [lang, {
            base: FLAT_ITEM_CLASSES.map((cls) => ({ cls, slugs: sb.filter((it) => it.detail.cls === cls).map((it) => it.slug) })).filter((g) => g.slugs.length > 0),
            unique: UNIQUE_GRPS.map((grp) => ({ grp, idx: su.filter((u) => u.grp === grp).map((u) => uniqueInput.indexOf(u)) })).filter((g) => g.idx.length > 0)
          }]
        })
      )
      add(`search ${JSON.stringify(raw)}`, { q, items: baseInput.map(slimItem), uniques: uniqueInput.map((u) => slimUnique(u, baseCls)) }, output)
    }
    writeFixture('items', cases)
  })
})
