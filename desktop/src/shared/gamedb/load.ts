/**
 * game.db → GameData 纯函数读取器（输入 sql.js Database 实例，无 I/O）。
 * 词库六区块重组回旧 modifier.json 紧凑行形状；做装区块组装 CraftClass[] + 社区数据。
 *
 * sql.js API 说明：db.exec(sql) 返回 [{ columns, values }]（无结果返回 []）；
 * 一次性 bulk 读全部走 exec（比 prepare/step 逐行更省调用开销）。
 * 三语列在库为 *_en/_cn/_tw；modifier 紧凑行历史顺序为 en/tw/cn，此处按顺序回填。
 * author: wangjie
 */
import type { ModStatRow } from '../modifier'
import { CURRENCY_HOTFIX_ALIASES } from '../prices'
import type { AtlasMarkAffix, AtlasMarksData, ExpeditionRumour, RumourGrade, TabletKind, AtlasMap } from '../atlas-marks'
import type { AtlasNavCatalog, ConquerorsRecruitRow, ConquerorsTroop, HideoutRewardEntry, TroopTier } from '../atlas-nav'
import type {
  BuildArchetype,
  BuildAvoidMapMod,
  BuildCraftTarget,
  BuildEntry,
  BuildFilterHints,
  BuildGemInfo,
  BuildNinjaStats,
  BuildPatchDelta,
  BuildRatings,
  BuildRegexPreset,
  BuildsCatalog,
  BuildSkillGroup,
  BuildSlotItem,
  BuildSlotKey,
  BuildStage,
  BuildStageKey,
  BuildStagePassiveMeta,
  BuildStageScope,
  BuildStatus,
  BuildTrack,
  BuildTransitionType,
  BuildTriText,
  BuildUniqueInfo,
  PassiveNode,
  PassiveNodeKind,
  PassiveTreeData
} from '../builds/types'
import type {
  GameData,
  ModifierData,
  CraftData,
  CraftClass,
  CraftMod,
  EssenceMod,
  SocketMod,
  CraftWeights,
  CraftExclusions,
  CraftTags,
  CraftFamilyLabels,
  CraftCurrencyAlias,
  CraftCurrencyEffects,
  CraftCurrencyImages,
  CraftExtraPool
} from './types'

/** sql.js 最小结构类型（避免依赖缺失的 @types/sql.js） */
type SqlValue = string | number | Uint8Array | null
interface QueryResult {
  columns: string[]
  values: SqlValue[][]
}
export interface SqlJsDatabase {
  exec(sql: string): QueryResult[]
}

/** 执行查询，返回行的二维数组（无结果=空数组） */
function rows(db: SqlJsDatabase, sql: string): SqlValue[][] {
  const r = db.exec(sql)
  return r.length ? r[0].values : []
}

const s = (v: SqlValue): string => (v == null ? '' : String(v))
const sn = (v: SqlValue): string | null => (v == null ? null : String(v))
const num = (v: SqlValue): number => (v == null ? 0 : Number(v))

/** 组装词库区块 */
function loadModifier(db: SqlJsDatabase, meta: Record<string, string>): ModifierData {
  // modifier_stat_group（原 stat_group 改名；按 sort，过滤 build 期补齐的占位组：占位组 name_en=id 且无 stat 引用；
  // 旧 statGroups 即官方原 10 组，占位组 sort 排在官方组之后，取 name_en != id 亦不可靠——
  // 改用「原始官方组 = 有独立 name_en（占位组 name_en 等于 id）」判定：占位组 name_en=id 且 name_cn/tw 均 NULL）。
  const statGroups = rows(db, 'SELECT id, name_en, name_tw, name_cn FROM modifier_stat_group ORDER BY sort')
    .filter((r) => !(s(r[1]) === s(r[0]) && r[2] == null && r[3] == null))
    .map((r) => ({ id: s(r[0]), en: s(r[1]), tw: sn(r[2]), cn: sn(r[3]) }))

  // stats 重组：modifier_stat（原 stat_base）前缀归属为布尔列 in_<prefix>，无 stat_group_map。
  // 固定块序 [pseudo,explicit,implicit,fractured,crafted,enchant,rune,desecrated,sanctum,skill]
  // 逐前缀 WHERE in_<prefix>=1 ORDER BY sort 拼接 8054 行；id = 前缀.hash；组 label 经 rune→augment
  // 映射（其余恒等）；tags 改由 modifier_tag（kind='stat' AND source='trade2'，原 stat_tag 并入）按核心
  // hash 聚合（跨前缀一致已实证）。7 个策展序组（implicit/fractured/crafted/enchant/rune/desecrated/
  // sanctum）组内排列由官方策展序变为首次出现序（sort）——只影响 searchStats 同分建议的并列顺序，
  // 无语义（设计 §9 已定案偏离）。
  const tagMap = new Map<string, string[]>()
  for (const r of rows(db, "SELECT key, tag FROM modifier_tag WHERE kind='stat' AND source='trade2'")) {
    const hash = s(r[0])
    const list = tagMap.get(hash)
    if (list) list.push(s(r[1]))
    else tagMap.set(hash, [s(r[1])])
  }
  // 前缀固定块序 + 组 label（rune→augment，余恒等）；单次全表 ORDER BY sort 扫描按 10 桶分流（替代 10 次全扫）
  const STAT_PREFIX_ORDER = ['pseudo', 'explicit', 'implicit', 'fractured', 'crafted', 'enchant', 'rune', 'desecrated', 'sanctum', 'skill'] as const
  const PREFIX_GROUP: Record<string, string> = { rune: 'augment' }
  const buckets: ModStatRow[][] = STAT_PREFIX_ORDER.map(() => [])
  const inCols = STAT_PREFIX_ORDER.map((p) => `in_${p}`).join(', ')
  for (const r of rows(db, `SELECT hash, text_en, text_tw, text_cn, ${inCols} FROM modifier_stat ORDER BY sort`)) {
    const hash = s(r[0])
    const en = s(r[1])
    const tw = sn(r[2])
    const cn = sn(r[3])
    const tags = tagMap.get(hash) ?? []
    for (let k = 0; k < STAT_PREFIX_ORDER.length; k++) {
      if (r[4 + k] === 1) {
        const prefix = STAT_PREFIX_ORDER[k]
        const gid = PREFIX_GROUP[prefix] ?? prefix
        buckets[k].push([`${prefix}.${hash}`, gid, en, tw, cn, tags] as unknown as ModStatRow)
      }
    }
  }
  const stats: ModStatRow[] = []
  for (const b of buckets) for (const row of b) stats.push(row)

  // item 紧凑行 [category, typeEn, nameEn, typeTw, typeCn, nameTw, nameCn, unique]（trade_item，原 item 改名避与物品脊柱冲突）
  const items = rows(
    db,
    'SELECT category, type_en, name_en, type_tw, type_cn, name_tw, name_cn, is_unique FROM trade_item ORDER BY sort'
  ).map((r) => [s(r[0]), s(r[1]), sn(r[2]), sn(r[3]), sn(r[4]), sn(r[5]), sn(r[6]), num(r[7])])

  // trade2 通货列表：由 item 脊柱的 market_* 镜像列派生（v5 物品中心化，原 currency 表并入）。
  // 三语用 market_name_*（trade2 官方译名体系）；image 双源：poe2db 本地 icon 优先（571/748），
  // 官方 CDN market_image 回退（poe2db 无图的碎片/裂片类 177 个）——渲染层经 currencyIconSrc 统一转换。
  const currencies = rows(
    db,
    'SELECT market_id, name_en, market_name_tw, market_name_cn, COALESCE(icon, market_image) FROM item WHERE market_id IS NOT NULL ORDER BY market_sort'
  ).map((r) => ({
    id: s(r[0]),
    en: s(r[1]),
    tw: sn(r[2]),
    cn: sn(r[3]),
    image: sn(r[4])
  }))

  // market_filter + market_filter_option（按 sort 保序；option 归组到所属 filter）
  const optByFilter = new Map<string, { id: string; en: string; tw: string | null; cn: string | null }[]>()
  for (const r of rows(
    db,
    'SELECT group_id, filter_id, option_id, name_en, name_tw, name_cn FROM market_filter_option ORDER BY sort'
  )) {
    const key = s(r[0]) + '\0' + s(r[1])
    const opt = { id: s(r[2]), en: s(r[3]), tw: sn(r[4]), cn: sn(r[5]) }
    const l = optByFilter.get(key)
    if (l) l.push(opt)
    else optByFilter.set(key, [opt])
  }
  const filters = rows(db, 'SELECT group_id, id, name_en, name_tw, name_cn FROM market_filter ORDER BY sort').map((r) => {
    const key = s(r[0]) + '\0' + s(r[1])
    const opts = optByFilter.get(key) ?? null
    return { group: s(r[0]), id: s(r[1]), en: sn(r[2]), tw: sn(r[3]), cn: sn(r[4]), options: opts }
  })

  const leagues = rows(db, 'SELECT id, realm, text FROM league ORDER BY sort').map((r) => ({
    id: s(r[0]),
    realm: s(r[1]),
    text: s(r[2])
  }))

  return {
    version: meta['modifier_version'] ?? '',
    statGroups,
    stats,
    filters,
    currencies,
    items,
    leagues
  }
}

/** item_class 中「新增粗类」的 code（class-map.mjs COARSE_CLASSES 镜像），做装 58 装备类需剔除这些非装备粗类。 */
const COARSE_CODES = new Set(['Gem', 'Currency', 'Charm', 'Map Fragment', 'Vault Key', 'Jewel', 'Unique', 'Wombgift'])

/** 组装做装区块 */
function loadCraft(db: SqlJsDatabase, meta: Record<string, string>): CraftData {
  // 优先按 Schema v5 列读 item_class 元数据（is_coarse / craftable / trade_category / bone_part / rare_cap / cls_slug），
  // 兼容旧 v4 工作副本（缺列时退回 COARSE_CODES 过滤）。
  const classCols = new Set(rows(db, 'PRAGMA table_info(item_class)').map((r) => s(r[1])))
  const hasV5Cols = classCols.has('is_coarse') && classCols.has('craftable')
  const classList = hasV5Cols
    ? rows(
        db,
        'SELECT code, group_code, name_en, name_cn, name_tw, craftable, trade_category, bone_part, rare_cap, cls_slug FROM item_class WHERE is_coarse = 0 ORDER BY sort'
      ).map((r) => ({
        code: s(r[0]),
        group: s(r[1]),
        label: { en: s(r[2]), cn: s(r[3]) || s(r[2]), tw: s(r[4]) || s(r[2]) },
        craftable: num(r[5]) === 1,
        tradeCategory: sn(r[6]),
        bonePart: sn(r[7]),
        rareCap: r[8] == null ? null : num(r[8]),
        clsSlug: sn(r[9])
      }))
    : rows(db, 'SELECT code, group_code, name_en, name_cn, name_tw FROM item_class ORDER BY sort')
        .filter((r) => !COARSE_CODES.has(s(r[0])))
        .map((r) => ({
          code: s(r[0]),
          group: s(r[1]),
          label: { en: s(r[2]), cn: s(r[3]) || s(r[2]), tw: s(r[4]) || s(r[2]) },
          craftable: undefined as boolean | undefined,
          tradeCategory: undefined as string | null | undefined,
          bonePart: undefined as string | null | undefined,
          rareCap: undefined as number | null | undefined,
          clsSlug: undefined as string | null | undefined
        }))
  const classByCode = new Map<string, CraftClass>()
  for (const c of classList) {
    classByCode.set(c.code, {
      code: c.code,
      group: c.group,
      label: c.label,
      ...(c.craftable !== undefined ? { craftable: c.craftable } : {}),
      ...(c.tradeCategory !== undefined ? { tradeCategory: c.tradeCategory } : {}),
      ...(c.bonePart !== undefined ? { bonePart: c.bonePart } : {}),
      ...(c.rareCap !== undefined ? { rareCap: c.rareCap } : {}),
      ...(c.clsSlug !== undefined ? { clsSlug: c.clsSlug } : {}),
      prefix: [],
      suffix: [],
      desecrated: { prefix: [], suffix: [] },
      corrupted: [],
      essence: [],
      socketable: [],
      extra: []
    })
  }
  // 其余词缀池标题（modifier_pool，按 poe2db 页面顺序）
  const poolTitle = new Map<string, { sort: number; title: CraftExtraPool['title'] }>()
  for (const r of rows(db, "SELECT pool, sort, name_en, name_cn, name_tw FROM modifier_pool WHERE pool NOT IN ('normal','desecrated','corrupted')")) {
    poolTitle.set(s(r[0]), { sort: num(r[1]), title: { en: s(r[2]), cn: sn(r[3]), tw: sn(r[4]) } })
  }

  // modifier（原 craft_mod，stat_id 拆两列 stat_scope/stat_hash）：三池统一 → 归位到 CraftClass；
  // 保持 build 写入序（rowid 隐序，rowid 升序即插入序）；statId 由 scope+hash 还原（scope 有则 scope.hash，否则 hash）。
  for (const r of rows(
    db,
    'SELECT class_code, pool, gen, family, name, tier, ilvl, weight, stat_scope, stat_hash, text_en, text_cn, text_tw, search_key FROM modifier ORDER BY id'
  )) {
    const cls = classByCode.get(s(r[0]))
    if (!cls) continue
    const scope = r[8]
    const hash = r[9]
    const statId = hash != null ? (scope != null ? `${s(scope)}.${s(hash)}` : s(hash)) : null
    const mod: CraftMod = {
      family: s(r[3]),
      name: s(r[4]),
      tier: num(r[5]),
      ilvl: num(r[6]),
      weight: num(r[7]),
      textEn: s(r[10]),
      textCn: sn(r[11]),
      textTw: sn(r[12]),
      statId,
      searchKey: s(r[13])
    }
    const pool = s(r[1])
    const gen = s(r[2])
    if (pool === 'normal') (gen === 'prefix' ? cls.prefix : cls.suffix).push(mod)
    else if (pool === 'desecrated') (gen === 'prefix' ? cls.desecrated.prefix : cls.desecrated.suffix).push(mod)
    else if (pool === 'corrupted') cls.corrupted.push(mod)
    else {
      const meta = poolTitle.get(pool)
      if (!meta) continue
      let extra = cls.extra.find((e) => e.pool === pool)
      if (!extra) {
        extra = { pool, title: meta.title, prefix: [], suffix: [], implicit: [] }
        cls.extra.push(extra)
      }
      extra[gen === 'prefix' ? 'prefix' : gen === 'suffix' ? 'suffix' : 'implicit'].push(mod)
    }
  }
  for (const cls of classByCode.values()) cls.extra.sort((a, b) => poolTitle.get(a.pool)!.sort - poolTitle.get(b.pool)!.sort)

  // item_currency_effect（kind='essence'，原 craft_essence 并入；essenceName 经 item_id JOIN item 取 name_en）
  for (const r of rows(
    db,
    `SELECT e.class_code, e.gen, e.is_perfect, e.removes, e.stat_id, e.text_en, e.text_cn, e.text_tw, i.name_en
     FROM item_currency_effect e JOIN item i ON i.id = e.item_id WHERE e.kind = 'essence' ORDER BY e.id`
  )) {
    const cls = classByCode.get(s(r[0]))
    if (!cls) continue
    const ess: EssenceMod = {
      gen: s(r[1]) === 'prefix' ? 'prefix' : 'suffix',
      essenceName: s(r[8]),
      isPerfect: num(r[2]) === 1,
      removes: num(r[3]) === 1,
      statId: sn(r[4]),
      textEn: s(r[5]),
      textCn: sn(r[6]),
      textTw: sn(r[7])
    }
    cls.essence.push(ess)
  }

  // item_currency_effect（kind='socketable'，原 craft_socketable 并入；name 经 item_id JOIN item 取 name_en）
  for (const r of rows(
    db,
    `SELECT e.class_code, e.stat_id, e.text_en, e.text_cn, e.text_tw, i.name_en
     FROM item_currency_effect e JOIN item i ON i.id = e.item_id WHERE e.kind = 'socketable' ORDER BY e.id`
  )) {
    const cls = classByCode.get(s(r[0]))
    if (!cls) continue
    const soc: SocketMod = {
      name: s(r[5]),
      statId: sn(r[1]),
      textEn: s(r[2]),
      textCn: sn(r[3]),
      textTw: sn(r[4])
    }
    cls.socketable.push(soc)
  }

  // modifier_family（原 craft_family_label 升格为全量维度表，取有中文覆盖的行）
  const familyLabels: CraftFamilyLabels = {}
  for (const r of rows(db, 'SELECT family, name_cn, name_tw FROM modifier_family WHERE name_cn IS NOT NULL')) {
    familyLabels[s(r[0])] = { cn: s(r[1]), tw: s(r[2]) }
  }

  // 通货名三语：游戏内译名一律取 poe2db（简中为国服用词）；没有 poe2db 页的物品只用交易站名 / 本地词典兜底繁中，
  // 简中不用交易站的繁转简名，回退英文
  const currencyAlias: CraftCurrencyAlias = {}
  for (const r of [
    ...rows(db, 'SELECT name_en, NULL, market_name_tw FROM item WHERE market_id IS NOT NULL'),
    ...rows(db, 'SELECT term_en, NULL, term_tw FROM item_term'),
    ...rows(
      db,
      "SELECT DISTINCT i.name_en, i.name_cn, i.name_tw, i.id FROM item_ref r JOIN item i ON i.id = r.item_id WHERE r.source LIKE 'poe2db-%' ORDER BY i.id"
    )
  ]) {
    currencyAlias[s(r[0])] = { cn: sn(r[1]), tw: sn(r[2]) }
  }
  for (const a of CURRENCY_HOTFIX_ALIASES) {
    if (!(a.en in currencyAlias)) currencyAlias[a.en] = { cn: a.cn, tw: a.tw }
  }

  // 通货游戏内表述三语：从 item_currency_detail 的 tt JSON（poe2db 采集的游戏内 tooltip）
  // mod 行派生。原 currency_effect 表已删除——其物品键内容与 tt mod 行同源重复，
  // tt 覆盖面更全（749 物品 vs 161）且随 gamedetails 域同步自动更新。
  const ttModText = (tt: unknown): string | null => {
    if (typeof tt !== 'string' || !tt) return null
    try {
      const lines = (JSON.parse(tt) as { lines?: { k: string; s?: { t?: string }[] }[] }).lines ?? []
      const mods = lines.filter((l) => l.k === 'mod').map((l) => (l.s ?? []).map((seg) => seg.t ?? '').join(''))
      return mods.length ? mods.join('\n') : null
    } catch {
      return null
    }
  }
  const currencyEffects: CraftCurrencyEffects = {}
  for (const r of rows(
    db,
    'SELECT i.name_en, d.tt_en, d.tt_cn, d.tt_tw FROM item_currency_detail d JOIN item i ON i.id = d.item_id'
  )) {
    const en = s(r[0])
    if (!en || en in currencyEffects) continue
    currencyEffects[en] = { en: ttModText(r[1]), cn: ttModText(r[2]), tw: ttModText(r[3]) }
  }

  // currency 图标（name_en → poe2db 本地 icon 优先、官方 CDN market_image 回退；无值跳过）
  const currencyImages: CraftCurrencyImages = {}
  for (const r of rows(
    db,
    'SELECT name_en, COALESCE(icon, market_image) FROM item WHERE market_id IS NOT NULL AND COALESCE(icon, market_image) IS NOT NULL ORDER BY market_sort'
  )) {
    const en = s(r[0])
    if (en && !(en in currencyImages)) currencyImages[en] = s(r[1])
  }

  // 物品搜索串（英文名 → item.search_key；同名不同种类的行合并去重）
  const itemSearchKeys: Record<string, string> = {}
  for (const r of rows(db, 'SELECT name_en, search_key FROM item WHERE search_key IS NOT NULL ORDER BY id')) {
    const en = s(r[0])
    const prev = itemSearchKeys[en]
    itemSearchKeys[en] = prev ? [...new Set([...prev.split('|'), ...s(r[1]).split('|')])].join('|') : s(r[1])
  }
  for (const a of CURRENCY_HOTFIX_ALIASES) {
    if (!(a.en in itemSearchKeys)) itemSearchKeys[a.en] = a.searchKey
  }

  // modifier_weight（原 craft_weight 改名）：展开回 { base: { gen: { tmplKey: [T1,T2,...] } } }
  const weights: CraftWeights = {}
  for (const r of rows(db, 'SELECT base, gen, tmpl_key, tier, weight FROM modifier_weight ORDER BY base, gen, tmpl_key, tier')) {
    const base = s(r[0])
    const gen = s(r[1])
    const key = s(r[2])
    const tier = num(r[3])
    const w = num(r[4])
    const byGen = (weights[base] ??= {})
    const byKey = (byGen[gen] ??= {})
    const arr = (byKey[key] ??= [])
    arr[tier - 1] = w
  }

  // modifier_exclusion（原 craft_exclusion 改名）：(group_no, tmpl_key) → string[][]
  const exclMap = new Map<number, string[]>()
  for (const r of rows(db, 'SELECT group_no, tmpl_key FROM modifier_exclusion ORDER BY group_no')) {
    const gno = num(r[0])
    const list = exclMap.get(gno)
    if (list) list.push(s(r[1]))
    else exclMap.set(gno, [s(r[1])])
  }
  const exclusions: CraftExclusions = [...exclMap.keys()].sort((a, b) => a - b).map((k) => exclMap.get(k)!)

  // modifier_tag（source='poe2db'，v5 换源：craft-scrape 聚合词缀页逐条 fossil_no）：kind/key/tag → { byStat, byFamily }；
  // kind='stat' 的数字键写入时加了 'stat_' 前缀避免与 trade2 侧混淆，此处还原去前缀。
  const tags: CraftTags = { byStat: {}, byFamily: {} }
  for (const r of rows(db, "SELECT kind, key, tag FROM modifier_tag WHERE source='poe2db'")) {
    const kind = s(r[0])
    let key = s(r[1])
    if (kind === 'stat' && /^stat_\d+$/.test(key)) key = key.slice(5)
    const bucket = kind === 'stat' ? tags.byStat : tags.byFamily
    ;(bucket[key] ??= []).push(s(r[2]))
  }

  return {
    version: meta['craft_version'] ?? '',
    classes: [...classByCode.values()],
    weights,
    exclusions,
    tags,
    familyLabels,
    currencyAlias,
    currencyEffects,
    currencyImages,
    itemSearchKeys
  }
}

/**
 * 读异界标记数据（atlas_mark_affix / expedition_rumour / atlas_map，管线 build-atlas-marks 生成）。
 * 表缺失时回退空数组（旧库或未跑管线时异界页显示空列表，不影响其他数据）。
 */
export function loadAtlasMarks(db: SqlJsDatabase): AtlasMarksData {
  const affixes: AtlasMarkAffix[] = []
  const rumours: ExpeditionRumour[] = []
  try {
    for (const r of rows(
      db,
      `SELECT target, stat_id, kinds, gen, mod_ids, range_min, range_max, text_en, text_tw, text_cn,
              preset, preset_min, sort, value_scale
       FROM atlas_mark_affix ORDER BY sort`
    )) {
      const target = s(r[0]) as AtlasMarkAffix['target']
      affixes.push({
        key: `${target}:${s(r[1])}`,
        target,
        statId: s(r[1]),
        kinds: s(r[2]) ? (s(r[2]).split(',') as TabletKind[]) : [],
        gen: s(r[3]) as AtlasMarkAffix['gen'],
        modIds: s(r[4]) ? s(r[4]).split(',') : [],
        rangeMin: r[5] == null ? null : Number(r[5]),
        rangeMax: r[6] == null ? null : Number(r[6]),
        text: { en: s(r[7]), tw: s(r[8]), cn: s(r[9]) },
        preset: num(r[10]) === 1,
        presetMin: r[11] == null ? null : Number(r[11]),
        sort: num(r[12]),
        valueScale: num(r[13]) || 1
      })
    }
    for (const r of rows(
      db,
      `SELECT area_id, rumour_en, rumour_tw, rumour_cn, map_en, map_tw, map_cn, alias_cn, grade, sort
       FROM expedition_rumour ORDER BY sort`
    )) {
      rumours.push({
        areaId: s(r[0]),
        rumour: { en: s(r[1]), tw: s(r[2]), cn: s(r[3]) },
        map: { en: s(r[4]), tw: s(r[5]), cn: s(r[6]) },
        alias: s(r[7]),
        grade: s(r[8]) as RumourGrade,
        sort: num(r[9])
      })
    }
  } catch {
    return { affixes: [], rumours: [], maps: [] }
  }
  // 旧版 game.db 没有 atlas_map：地图页为空，不影响词缀与传言
  const maps: AtlasMap[] = []
  try {
    for (const r of rows(db, 'SELECT area_id, name_en, name_tw, name_cn, sort FROM atlas_map ORDER BY sort')) {
      maps.push({ areaId: s(r[0]), name: { en: s(r[1]), tw: s(r[2]), cn: s(r[3]) }, sort: num(r[4]) })
    }
  } catch {
    maps.length = 0
  }
  // 探险岛屿有独立的区域 ID，部分首领地图不在普通地图生成池里。
  const byArea = new Map(maps.map((m) => [m.areaId, m]))
  for (const { areaId, map, alias } of rumours) {
    const existing = byArea.get(areaId)
    if (existing) existing.alias = alias
    else byArea.set(areaId, { areaId, name: map, alias, sort: byArea.size })
  }
  return { affixes, rumours, maps: [...byArea.values()] }
}

/**
 * 读异界导航三语目录（conquerors_troop / conquerors_recruit / hideout_reward）。
 * 表缺失时回退空数组（兼容旧版或精简测试库）。
 */
export function loadAtlasNavCatalog(db: SqlJsDatabase): AtlasNavCatalog {
  const troops: ConquerorsTroop[] = []
  const recruits: ConquerorsRecruitRow[] = []
  const hideoutRewards: HideoutRewardEntry[] = []
  try {
    const hasDetail = rows(db, 'PRAGMA table_info(conquerors_troop)').some((col) => col[1] === 'detail_json')
    for (const r of rows(
      db,
      `SELECT row_idx, id, faction_id, faction_en, faction_tw, faction_cn,
              name_en, name_tw, name_cn, tier, power, tags_json, search_key, ${hasDetail ? 'detail_json' : 'NULL'}
       FROM conquerors_troop ORDER BY row_idx`
    )) {
      troops.push({
        rowIdx: num(r[0]),
        id: s(r[1]),
        factionId: s(r[2]),
        faction: { en: s(r[3]), tw: s(r[4]), cn: s(r[5]) },
        name: { en: s(r[6]), tw: s(r[7]), cn: s(r[8]) },
        tier: (s(r[9]) === 'elite' || s(r[9]) === 'veteran' ? s(r[9]) : 'basic') as TroopTier,
        power: num(r[10]),
        tags: parseJsonSafe<string[]>(r[11], []),
        searchKey: s(r[12]),
        detail: parseJsonSafe<ConquerorsTroop['detail']>(r[13], undefined)
      })
    }
    for (const r of rows(db, 'SELECT row_idx, troop_row, cost FROM conquerors_recruit ORDER BY row_idx')) {
      recruits.push({ rowIdx: num(r[0]), troopRow: num(r[1]), cost: num(r[2]) })
    }
    for (const r of rows(
      db,
      'SELECT row_idx, id, name_en, name_tw, name_cn, scarce, default_tier, search_key FROM hideout_reward ORDER BY row_idx'
    )) {
      const dt = sn(r[6])
      hideoutRewards.push({
        rowIdx: num(r[0]),
        id: s(r[1]),
        name: { en: s(r[2]), tw: s(r[3]), cn: s(r[4]) },
        scarce: num(r[5]) === 1,
        defaultTier: dt === 't0' || dt === 't1' ? dt : null,
        searchKey: s(r[7])
      })
    }
  } catch {
    return { troops: [], recruits: [], hideoutRewards: [] }
  }
  return { troops, recruits, hideoutRewards }
}

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

/** 热门 Build 域（Schema v6 四表 + 预连接引用到的宝石/暗金元信息与官方 tooltip；旧版 v5 库平滑降级为空集）。 */
/** 组装官方 1.0 天赋树图谱（Schema v7；旧 v6 库静默返回空图谱） */
function loadPassiveTree(db: SqlJsDatabase, meta: Record<string, string>): PassiveTreeData {
  const empty: PassiveTreeData = { version: meta['passive_tree_version'] ?? '1.0.0', nodes: {}, edges: [] }
  const tbl = rows(db, "SELECT name FROM sqlite_master WHERE type='table' AND name='passive_node'")
  if (!tbl.length) return empty
  try {
    const nodeCols = new Set(rows(db, 'PRAGMA table_info(passive_node)').map((r) => s(r[1])))
    const edgeCols = new Set(rows(db, 'PRAGMA table_info(passive_edge)').map((r) => s(r[1])))
    const hasV8Node = nodeCols.has('icon')
    const hasV8Edge = edgeCols.has('arc_cx')

    const nodes: Record<number, PassiveNode> = {}
    for (const r of rows(
      db,
      hasV8Node
        ? `SELECT skill, kind, ascendancy_id, ascendancy_name, x, y,
                  name_en, name_cn, name_tw, stats_en, stats_cn, stats_tw, recipe_json, search_key,
                  icon, is_blighted, linked_skills_json
           FROM passive_node`
        : `SELECT skill, kind, ascendancy_id, ascendancy_name, x, y,
                  name_en, name_cn, name_tw, stats_en, stats_cn, stats_tw, recipe_json, search_key
           FROM passive_node`
    )) {
      const skill = num(r[0])
      nodes[skill] = {
        skill,
        kind: s(r[1]) as PassiveNodeKind,
        ascendancyId: sn(r[2]),
        ascendancyName: sn(r[3]),
        x: num(r[4]),
        y: num(r[5]),
        icon: hasV8Node ? sn(r[14]) : null,
        isBlighted: hasV8Node ? num(r[15]) === 1 : false,
        linkedSkills: hasV8Node && r[16] ? parseJsonSafe<number[] | null>(r[16], null) : null,
        name: { en: s(r[6]), cn: s(r[7]), tw: s(r[8]) },
        statsEn: parseJsonSafe<string[]>(r[9], []),
        statsCn: parseJsonSafe<string[]>(r[10], []),
        statsTw: parseJsonSafe<string[]>(r[11], []),
        recipe: r[12] ? parseJsonSafe<string[] | null>(r[12], null) : null,
        searchKey: s(r[13])
      }
    }
    const edges = hasV8Edge
      ? rows(db, 'SELECT a, b, arc_cx, arc_cy FROM passive_edge').map((r) =>
          r[2] != null && r[3] != null
            ? ([num(r[0]), num(r[1]), num(r[2]), num(r[3])] as [number, number, number, number])
            : ([num(r[0]), num(r[1])] as [number, number])
        )
      : rows(db, 'SELECT a, b FROM passive_edge').map((r) => [num(r[0]), num(r[1])] as [number, number])
    return { version: meta['passive_tree_version'] ?? '1.0.0', nodes, edges }
  } catch {
    return empty
  }
}

function loadBuilds(db: SqlJsDatabase, meta: Record<string, string>): BuildsCatalog {
  const passiveTree = loadPassiveTree(db, meta)
  const empty: BuildsCatalog = { archetypes: [], entries: [], gems: {}, uniques: {}, passiveTree }
  const archetypes: BuildArchetype[] = []
  const entries: BuildEntry[] = []
  const gemIds = new Set<number>()
  const uniqueIds = new Set<number>()

  try {
    for (const r of rows(
      db,
      `SELECT id, slug, name_en, name_cn, name_tw, class_code, ascendancy_en, ascendancy_cn, ascendancy_tw,
              main_skill_id, playstyle_tags, damage_types, defence_layers, summary_en, summary_cn, summary_tw,
              mechanics_json, avoid_map_mods_json, filter_hints_json, introduced_version, sort, search_key
       FROM build_archetype ORDER BY sort, id`
    )) {
      const mainSkillId = r[9] == null ? null : num(r[9])
      if (mainSkillId != null) gemIds.add(mainSkillId)
      archetypes.push({
        id: s(r[0]),
        slug: s(r[1]),
        name: { en: s(r[2]), cn: s(r[3]), tw: s(r[4]) },
        classCode: s(r[5]),
        ascendancy: { en: s(r[6]), cn: s(r[7]), tw: s(r[8]) },
        mainSkillId,
        playstyleTags: parseJsonSafe<string[]>(r[10], []),
        damageTypes: parseJsonSafe<string[]>(r[11], []),
        defenceLayers: parseJsonSafe<string[]>(r[12], []),
        summary: { en: s(r[13]), cn: s(r[14]), tw: s(r[15]) },
        mechanics: parseJsonSafe<BuildTriText[]>(r[16], []),
        avoidMapMods: parseJsonSafe<BuildAvoidMapMod[]>(r[17], []),
        filterHints: parseJsonSafe<BuildFilterHints>(r[18], {
          baseClasses: [],
          armourDefences: [],
          uniqueNames: [],
          uniqueBaseTypes: []
        }),
        introducedVersion: s(r[19]),
        sort: num(r[20]),
        searchKey: s(r[21])
      })
    }

    const slotsByStage = new Map<string, BuildSlotItem[]>()
    for (const r of rows(
      db,
      `SELECT id, stage_id, sort, slot, item_kind, item_id, is_required,
              base_code, armour_cat, item_level, craft_targets_json, note_en, note_cn, note_tw
       FROM build_slot_item ORDER BY stage_id, sort, id`
    )) {
      const itemId = r[5] == null ? null : num(r[5])
      const itemKind = s(r[4]) === 'unique' ? 'unique' : 'rare_craft'
      if (itemKind === 'unique' && itemId != null) uniqueIds.add(itemId)
      const noteEn = sn(r[11])
      const noteCn = sn(r[12])
      const noteTw = sn(r[13])
      const sl: BuildSlotItem = {
        id: s(r[0]),
        stageId: s(r[1]),
        sort: num(r[2]),
        slot: s(r[3]) as BuildSlotKey,
        itemKind,
        itemId,
        isRequired: num(r[6]) === 1,
        baseCode: sn(r[7]),
        armourCat: sn(r[8]),
        itemLevel: r[9] == null ? null : num(r[9]),
        craftTargets: parseJsonSafe<BuildCraftTarget[]>(r[10], []),
        note: noteEn || noteCn || noteTw ? { en: noteEn ?? '', cn: noteCn ?? noteEn ?? '', tw: noteTw ?? noteCn ?? noteEn ?? '' } : null
      }
      const list = slotsByStage.get(sl.stageId)
      if (list) list.push(sl)
      else slotsByStage.set(sl.stageId, [sl])
    }

    const stageCols = new Set(rows(db, 'PRAGMA table_info(build_stage)').map((r) => s(r[1])))
    const hasV7Passives = stageCols.has('passive_nodes_json')
    const stagesByBuild = new Map<string, BuildStage[]>()
    for (const r of rows(
      db,
      hasV7Passives
        ? `SELECT id, build_id, stage_key, sort, title_en, title_cn, title_tw, level_range,
                  ascendancy_order_json, keystones_json, skill_groups_json, regex_preset_json,
                  notes_en, notes_cn, notes_tw, passive_nodes_json, ascendancy_nodes_json, passive_meta_json
           FROM build_stage ORDER BY build_id, sort, id`
        : `SELECT id, build_id, stage_key, sort, title_en, title_cn, title_tw, level_range,
                  ascendancy_order_json, keystones_json, skill_groups_json, regex_preset_json,
                  notes_en, notes_cn, notes_tw
           FROM build_stage ORDER BY build_id, sort, id`
    )) {
      const skillGroups = parseJsonSafe<BuildSkillGroup[]>(r[10], [])
      for (const sg of skillGroups) {
        if (sg.activeItemId != null) gemIds.add(sg.activeItemId)
        for (const sid of sg.supportItemIds ?? []) gemIds.add(sid)
      }
      const st: BuildStage = {
        id: s(r[0]),
        buildId: s(r[1]),
        stageKey: s(r[2]) as BuildStageKey,
        sort: num(r[3]),
        title: { en: s(r[4]), cn: s(r[5]), tw: s(r[6]) },
        levelRange: s(r[7]),
        ascendancyOrder: parseJsonSafe<string[]>(r[8], []),
        keystones: parseJsonSafe<string[]>(r[9], []),
        skillGroups,
        regexPreset: r[11] ? parseJsonSafe<BuildRegexPreset | null>(r[11], null) : null,
        passiveNodes: hasV7Passives && r[15] ? parseJsonSafe<number[]>(r[15], []) : [],
        ascendancyNodes: hasV7Passives && r[16] ? parseJsonSafe<number[]>(r[16], []) : [],
        passiveMeta: hasV7Passives && r[17] ? parseJsonSafe<BuildStagePassiveMeta | null>(r[17], null) : null,
        notes: { en: s(r[12]), cn: s(r[13]), tw: s(r[14]) },
        slots: slotsByStage.get(s(r[0])) ?? []
      }
      const list = stagesByBuild.get(st.buildId)
      if (list) list.push(st)
      else stagesByBuild.set(st.buildId, [st])
    }

    for (const r of rows(
      db,
      `SELECT id, archetype_id, track, league_id, game_version, status, stage_scope, transition_type,
              title_en, title_cn, title_tw, main_skill_id, ratings_json, ninja_stats_json, patch_delta_json,
              transition_note_en, transition_note_cn, transition_note_tw, pob_code, ingame_build_json,
              sort, updated_at, search_key
       FROM build_entry ORDER BY track, sort, id`
    )) {
      const mainSkillId = r[11] == null ? null : num(r[11])
      if (mainSkillId != null) gemIds.add(mainSkillId)
      const tnEn = sn(r[15])
      const tnCn = sn(r[16])
      const tnTw = sn(r[17])
      entries.push({
        id: s(r[0]),
        archetypeId: s(r[1]),
        track: s(r[2]) as BuildTrack,
        leagueId: sn(r[3]),
        gameVersion: s(r[4]),
        status: s(r[5]) as BuildStatus,
        stageScope: s(r[6]) as BuildStageScope,
        transitionType: s(r[7]) as BuildTransitionType,
        title: { en: s(r[8]), cn: s(r[9]), tw: s(r[10]) },
        mainSkillId,
        ratings: parseJsonSafe<BuildRatings>(r[12], { starter: 3, clear: 3, boss: 3, tank: 3 }),
        ninjaStats: r[13] ? parseJsonSafe<BuildNinjaStats | null>(r[13], null) : null,
        patchDelta: r[14] ? parseJsonSafe<BuildPatchDelta | null>(r[14], null) : null,
        transitionNote: tnEn || tnCn || tnTw ? { en: tnEn ?? '', cn: tnCn ?? tnEn ?? '', tw: tnTw ?? tnCn ?? tnEn ?? '' } : null,
        pobCode: sn(r[18]),
        ingameBuildJson: sn(r[19]),
        sort: num(r[20]),
        updatedAt: s(r[21]),
        searchKey: s(r[22]),
        stages: stagesByBuild.get(s(r[0])) ?? []
      })
    }
  } catch {
    return empty
  }

  const gems: Record<number, BuildGemInfo> = {}
  if (gemIds.size > 0) {
    const inList = [...gemIds].filter((x) => Number.isInteger(x)).join(',')
    if (inList) {
      for (const r of rows(
        db,
        `SELECT i.id, i.name_en, i.name_cn, i.name_tw, i.icon, g.gem_kind, g.attr, g.color, g.tt_en, g.tt_cn, g.tt_tw
         FROM item i JOIN item_gem_detail g ON g.item_id = i.id WHERE i.id IN (${inList})`
      )) {
        const id = num(r[0])
        gems[id] = {
          id,
          nameEn: s(r[1]),
          nameCn: sn(r[2]),
          nameTw: sn(r[3]),
          icon: sn(r[4]),
          gemKind: s(r[5]) as BuildGemInfo['gemKind'],
          attr: s(r[6]),
          color: sn(r[7]),
          ttEn: sn(r[8]),
          ttCn: sn(r[9]),
          ttTw: sn(r[10])
        }
      }
    }
  }

  const uniques: Record<number, BuildUniqueInfo> = {}
  if (uniqueIds.size > 0) {
    const inList = [...uniqueIds].filter((x) => Number.isInteger(x)).join(',')
    if (inList) {
      for (const r of rows(
        db,
        `SELECT i.id, i.name_en, i.name_cn, i.name_tw, u.base_en, u.base_cn, u.base_tw, COALESCE(u.icon, i.icon), u.grp, u.tt_en, u.tt_cn, u.tt_tw
         FROM item i JOIN item_unique_detail u ON u.item_id = i.id WHERE i.id IN (${inList})`
      )) {
        const id = num(r[0])
        uniques[id] = {
          id,
          nameEn: s(r[1]),
          nameCn: sn(r[2]),
          nameTw: sn(r[3]),
          baseEn: sn(r[4]),
          baseCn: sn(r[5]),
          baseTw: sn(r[6]),
          icon: sn(r[7]),
          grp: s(r[8]),
          ttEn: sn(r[9]),
          ttCn: sn(r[10]),
          ttTw: sn(r[11])
        }
      }
    }
  }

  return { archetypes, entries, gems, uniques, passiveTree }
}

/**
 * game.db → GameData 全量组装（纯函数，无 I/O）。
 */
export function loadGameData(db: SqlJsDatabase): GameData {
  const meta: Record<string, string> = {}
  for (const r of rows(db, 'SELECT key, value FROM meta')) meta[s(r[0])] = s(r[1])
  return {
    modifier: loadModifier(db, meta),
    craft: loadCraft(db, meta),
    atlasMarks: loadAtlasMarks(db),
    atlasNav: loadAtlasNavCatalog(db),
    builds: loadBuilds(db, meta),
    meta
  }
}
