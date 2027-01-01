/**
 * 查价器三语词缀与物品索引（纯函数、零 Electron / Node I/O 依赖）：
 *   - 合并 game.db 离线基线与官方 live trade2 stats/items；
 *   - 自动归一化多语言词缀骨架（剥离 `[Key|Label]` 富文本、去 CJK 空格、处理全角符号、区分 Local/Global）；
 *   - 跨前缀补全繁简译名（例如将 `enchant.stat_2954116742|*` 的 963 条涂油译名回填到 explicit/fractured/crafted）；
 *   - 生成苍白王谕亲和 / 从无到有 / 妄想症等特殊词条的国服简中变体别名（如「获得/赋予」「分配/配置」）。
 * author: wangjie
 */
import type { GameData } from '../gamedb/types'
import { HOTFIX_TRADE2_STATS } from './hotfix-stats'
import type {
  PriceCheckCatalog,
  PriceCheckItemCatalogEntry,
  PriceCheckStatCatalogEntry,
  TradeStatDomain
} from './types'

const VALID_DOMAINS = new Set<TradeStatDomain>([
  'explicit',
  'implicit',
  'enchant',
  'fractured',
  'desecrated',
  'rune',
  'crafted',
  'sanctum',
  'skill',
  'pseudo'
])

/** 剥离 PoE2 文本内的 `[Key|Label]` / `[Label]` 与 `<italic>{...}` / `<rgb(...)>{...}` 富文本标记。 */
export function stripMarkupTags(text: string): string {
  let s = text
    .replace(/\[[^\]|]+\|([^\]]+)\]/g, '$1')
    .replace(/\[([^\]]+)\]/g, '$1')
  // 解包 PoE2 客户端内联格式标签如 <italic>{<rgb(170,170,170)>{ — 無法變動的值}}
  let prev = ''
  while (prev !== s) {
    prev = s
    s = s.replace(/<[a-z]+(?:\([^)]*\))?>\{([^{}]*)\}/gi, '$1')
  }
  return s
}

/**
 * 剥离 Pot 补丁物价注入后缀（如 `苍白王谕 12D`、`崇高石 1E`、`神圣石 1.5D`）
 * 以及普通/魔法底材品质前缀（Superior / 精良的）。
 */
export function stripInjectedNameNoise(name: string): string {
  return name
    .trim()
    .replace(/\s+\d+(?:\.\d+)?[DE]$/, '')
    .replace(/^(?:Superior\s+|精良的\s*|精良\s*)/i, '')
    .trim()
}

/** 规范化物品名 / 底材名用于跨语查找（去空白、小写、统一全角标点）。 */
export function normalizeItemNameKey(raw: string): string {
  return stripInjectedNameNoise(stripMarkupTags(raw))
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/[：]/g, ':')
    .replace(/[·•・]/g, '·')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** 判断词缀文本是否属于官方 trade2 标注的 `(Local)` 本地词条。 */
export function isLocalStatText(text: string): boolean {
  return /\((?:local|區域|区域|局部|本地)\)\s*$/i.test(text.trim())
}

/**
 * 剥离 `Ctrl+Alt+C` 高级词缀描述噪声与来源标记：
 *   - 末尾不可缩放后缀（` — 無法變動的值` / ` — 无法变动的值` / ` — Unscalable Value`）；
 *   - 枚举型词缀的省略号与枚举区间括号（`(...)` / `(…)` / 紧贴词尾的 `Massive(Small-Massive)`，保留数值区间如 `12(10-15)`）；
 *   - `(Local)` / `(區域)` / `(augmented)` / `(implicit)` / `(fractured)` 等来源标注。
 */
export function stripStatDecorators(text: string): string {
  return stripMarkupTags(text)
    .replace(
      /[ \t]*[—–-][ \t]*(?:Unscalable Value|Unscalable|無法變動的值|无法变动的值|不可變動的值|不可变动的值)[ \t]*$/gim,
      ''
    )
    .replace(/[ \t]*\((?:\.\.\.|…+)\)/g, '')
    .replace(
      /(\S)\((?!\s*[+-]?\d+(?:\.\d+)?\s*[-—–−]\s*[+-]?\d+(?:\.\d+)?\s*\))[^()\n]*[-—–−][^()\n]*\)/g,
      '$1'
    )
    .replace(
      /\s*\((?:local|區域|区域|局部|本地|augmented|增幅|已增幅|implicit|enchant|rune|augment|fractured|desecrated|crafted|mutated|sanctified|固定|基底|附魔|符文|鑲嵌|镶嵌|分裂|破裂|褻瀆|亵渎|工藝|工艺|變異|变异|聖化|圣化)\)\s*/gi,
      ''
    )
    .trim()
}

/**
 * 将单行或多行词缀归一化为匹配骨架：
 *   - 剥离富文本标记与 `(Local)` 等后缀；
 *   - 保留换行边界 `\n`（以精确区分多行复合词缀与单行词缀）；
 *   - 剥离 `Ctrl+Alt+C` 实滚区间括号如 `12(10-15)` → `12`，再将数值统一替换为 `#`；
 *   - 去除 CJK 字符相邻空格（解决官方繁中 `增加#%` 与游戏/国服 `增加 #%` 空格差异）；
 *   - 统一全角标点与 `+#`/`-#` → `#`（解决负数值词缀如 `-13% to all Elemental Resistances` 匹配 `+#%`）。
 */
export function normalizeStatSkeleton(text: string): string {
  const cleaned = stripStatDecorators(text)
    .replace(/\r\n/g, '\n')
    .replace(/[’‘`´]/g, "'")
    .replace(/[—–−]/g, '-')
    .replace(/[：]/g, ':')
    .replace(/[，]/g, ',')
    .replace(/[。]/g, '.')
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/[％]/g, '%')
    .replace(/[＋]/g, '+')
    .replace(/[－]/g, '-')
    // 先剥离高级描述的 `(min-max)` 区间（保留前导实滚值），同时兼容独立区间 `(10-15)`
    .replace(/([+-]?\d+(?:\.\d+)?)\(\s*[+-]?\d+(?:\.\d+)?\s*-\s*[+-]?\d+(?:\.\d+)?\s*\)/g, '$1')
    .replace(/\(\s*[+-]?\d+(?:\.\d+)?\s*-\s*[+-]?\d+(?:\.\d+)?\s*\)/g, '#')
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/[+-]#/g, '#')

  return cleaned
    .split('\n')
    .map((line) =>
      line
        .replace(/\s+/g, ' ')
        .trim()
        // 去掉 CJK 字符与任意非拉丁符号（含 `#` `%`）间的多余空格
        .replace(/([\u3400-\u9fff\uf900-\ufaff])\s+/g, '$1')
        .replace(/\s+([\u3400-\u9fff\uf900-\ufaff])/g, '$1')
        .toLowerCase()
    )
    .filter(Boolean)
    .join('\n')
}

/** 构造无换行折叠骨架（解决 EN 两行 vs TW/CN 一行，如 From Nothing）。 */
export function normalizeCollapsedSkeleton(text: string): string {
  return normalizeStatSkeleton(text)
    .replace(/\n+/g, ' ')
    .replace(/([\u3400-\u9fff\uf900-\ufaff])\s+/g, '$1')
    .replace(/\s+([\u3400-\u9fff\uf900-\ufaff])/g, '$1')
    .trim()
}

/** 常见国服简中 / 台服繁中词缀前缀与特殊珠宝变体别名生成器。 */
export function deriveStatAliases(entry: PriceCheckStatCatalogEntry): string[] {
  const out = new Set<string>(entry.aliases ?? [])
  const texts = [entry.textCn, entry.textTw].filter((x): x is string => !!x)

  for (const txt of texts) {
    // 苍白王谕亲和：繁中「賦予低階X親和」/ OpenCC「赋予低阶X亲和」 vs 游戏简中 statdescriptions「获得 低阶X亲和」
    if (/^(?:賦予|赋予)/.test(txt) && /(?:親和|亲和)/.test(txt)) {
      const rest = txt.replace(/^(?:賦予|赋予)\s*/, '')
      out.add(`获得 ${rest}`)
      out.add(`获得${rest}`)
      out.add(`獲得 ${rest}`)
      out.add(`獲得${rest}`)
      out.add(`赋予${rest}`)
      out.add(`賦予${rest}`)
    }
    // 涂油 / 妄想症：繁中「配置X」 vs 简中「分配 X」「配置 X」
    if (/^(?:配置|分配)/.test(txt)) {
      const rest = txt.replace(/^(?:配置|分配)\s*/, '')
      out.add(`配置 ${rest}`)
      out.add(`配置${rest}`)
      out.add(`分配 ${rest}`)
      out.add(`分配${rest}`)
    }
    // 苍白王谕 / 从无到有 / 永恒珠宝等常见词组繁简微差
    if (txt.includes('半徑範圍內')) out.add(txt.replace(/半徑範圍內/g, '範圍內'))
    if (txt.includes('半径范围内')) out.add(txt.replace(/半径范围内/g, '范围内'))
  }

  return [...out]
}

export interface IndexedStatEntry {
  entry: PriceCheckStatCatalogEntry
  lineCount: number
  isLocal: boolean
  skel: string
}

export interface PriceCheckMatcherIndex {
  /** 精确多行骨架 → 候选词缀列表 */
  bySkeleton: Map<string, IndexedStatEntry[]>
  /** 换行折叠骨架 → 候选词缀列表（兼容 EN 两行 / TW 单行差异） */
  byCollapsed: Map<string, IndexedStatEntry[]>
  /** statId → 词缀条目 */
  byStatId: Map<string, PriceCheckStatCatalogEntry>
  /** 最大多行词缀行数（用于纯 Ctrl+C 贪心合并） */
  maxLineCount: number
  /** 归一化物品名 → 暗金/通货/基础条目 */
  uniqueByName: Map<string, PriceCheckItemCatalogEntry[]>
  /** 归一化底材名 → 物品条目 */
  itemByType: Map<string, PriceCheckItemCatalogEntry[]>
}

/** 社区高频别名补充（解决简中口语、国服译名与繁中差异）。 */
const EXTRA_UNIQUE_ALIASES: Record<string, string[]> = {
  "Pale Sovereign's Demand": ['苍白王谕', '蒼白君主的號令', '苍白君主的号令', '苍白君王的号令', '苍白君王珠宝'],
  'From Nothing': ['从无到有', '從無到有', '凭空而生'],
  'Against the Darkness': ['抗衡黑暗', '力抗黑暗', '直面黑暗'],
  'Controlled Metamorphosis': ['可控变形', '受控的蛻變', '受控的蜕变', '受控蜕变'],
  'Heart of the Well': ['泉井之心', '水井之心', '泉源之心'],
  'Prism of Belief': ['信念的棱镜', '信仰棱鏡', '信仰棱镜'],
  Megalomaniac: ['妄想症'],
  'Undying Hate': ['不朽之恨', '不朽恨意', '不朽仇恨'],
  'Heroic Tragedy': ['英雄的悲歌', '英雄悲劇', '英雄悲剧'],
  'The Adorned': ['浮华', '朝氣之靈', '朝气之灵'],
  'Grand Spectrum': ['聚光之石', '巨光譜', '巨光谱'],
  'Flesh Crucible': ['血肉玄炉', '血肉坩堝', '血肉坩埚'],
  'Split Personality': ['人格分裂'],
  Voices: ['天神之音', '嗓音']
}

/** 将 PriceCheckCatalog 编译为 O(1) 哈希索引。 */
export function buildPriceCheckMatcherIndex(catalog: PriceCheckCatalog): PriceCheckMatcherIndex {
  const bySkeleton = new Map<string, IndexedStatEntry[]>()
  const byCollapsed = new Map<string, IndexedStatEntry[]>()
  const byStatId = new Map<string, PriceCheckStatCatalogEntry>()
  let maxLineCount = 1

  const addKey = (map: Map<string, IndexedStatEntry[]>, key: string, item: IndexedStatEntry): void => {
    if (!key) return
    const list = map.get(key)
    if (list) {
      if (!list.some((x) => x.entry.id === item.entry.id && x.skel === item.skel)) {
        list.push(item)
      }
    } else {
      map.set(key, [item])
    }
  }

  for (const entry of catalog.stats) {
    if (!byStatId.has(entry.id)) byStatId.set(entry.id, entry)
    const isLocal = entry.local ?? isLocalStatText(entry.textEn)
    const variants = [entry.textEn, entry.textTw, entry.textCn, ...deriveStatAliases(entry)].filter(
      (t): t is string => !!t && t.trim().length > 0
    )
    const seenSkel = new Set<string>()
    for (const raw of variants) {
      const skel = normalizeStatSkeleton(raw)
      if (!skel || seenSkel.has(skel)) continue
      seenSkel.add(skel)
      const lineCount = skel.split('\n').length
      if (lineCount > maxLineCount && lineCount <= 5) maxLineCount = lineCount
      const rec: IndexedStatEntry = { entry, lineCount, isLocal, skel }
      addKey(bySkeleton, skel, rec)
      const collapsed = normalizeCollapsedSkeleton(raw)
      if (collapsed && collapsed !== skel) {
        addKey(byCollapsed, collapsed, rec)
      }
    }
  }

  const uniqueByName = new Map<string, PriceCheckItemCatalogEntry[]>()
  const itemByType = new Map<string, PriceCheckItemCatalogEntry[]>()

  const pushItem = (map: Map<string, PriceCheckItemCatalogEntry[]>, key: string | null | undefined, it: PriceCheckItemCatalogEntry): void => {
    if (!key) return
    const k = normalizeItemNameKey(key)
    if (!k) return
    const list = map.get(k)
    if (list) {
      if (!list.some((x) => x.typeEn === it.typeEn && x.nameEn === it.nameEn && x.isUnique === it.isUnique)) {
        list.push(it)
      }
    } else {
      map.set(k, [it])
    }
  }

  for (const it of catalog.items) {
    if (it.isUnique && it.nameEn) {
      pushItem(uniqueByName, it.nameEn, it)
      pushItem(uniqueByName, it.nameTw, it)
      pushItem(uniqueByName, it.nameCn, it)
      const extra = EXTRA_UNIQUE_ALIASES[it.nameEn]
      if (extra) {
        for (const a of extra) pushItem(uniqueByName, a, it)
      }
    }
    pushItem(itemByType, it.typeEn, it)
    pushItem(itemByType, it.typeTw, it)
    pushItem(itemByType, it.typeCn, it)
  }

  return {
    bySkeleton,
    byCollapsed,
    byStatId,
    maxLineCount,
    uniqueByName,
    itemByType
  }
}

/**
 * 将官方 trade2 `/fetch` 返回的英文挂单词缀行本地化为当前界面语言（保留实滚数值与正负号）。
 * 找不到译文或当前为英文界面时原样返回。
 */
export function localizeTradeModLine(
  rawEnLine: string,
  index: PriceCheckMatcherIndex | null,
  lang: 'cn' | 'tw' | 'en'
): string {
  const cleaned = stripStatDecorators(rawEnLine)
  if (lang === 'en' || !index || !cleaned) return cleaned || rawEnLine

  const multiline = cleaned.replace(/\s+\/\s+/g, '\n')
  const skel = normalizeStatSkeleton(multiline)
  const col = normalizeCollapsedSkeleton(multiline)
  const cands = (skel ? index.bySkeleton.get(skel) : undefined) ?? (col ? index.bySkeleton.get(col) ?? index.byCollapsed.get(col) : undefined)
  if (!cands?.length) return cleaned

  const pickTpl = (e: PriceCheckStatCatalogEntry): string | null =>
    lang === 'cn' ? e.textCn || e.textTw || null : e.textTw || e.textCn || null

  const best = cands.find((c) => pickTpl(c.entry) != null)
  const tplRaw = best ? pickTpl(best.entry) : null
  if (!tplRaw) return cleaned

  const tpl = tplRaw.replace(/\s*\((?:local|區域|区域|局部|本地)\)\s*$/i, '').replace(/\n+/g, ' / ')
  if (!tpl.includes('#')) return tpl

  const nums = cleaned.match(/[+-]?\d+(?:\.\d+)?/g) ?? []
  if (!nums.length) return tpl

  let idx = 0
  return tpl.replace(/([+-]?)#/g, (_m, sign: string) => {
    const rawNum = nums[idx++]
    if (rawNum === undefined) return `${sign}#`
    if (sign === '+') {
      return rawNum.startsWith('-') ? rawNum : `+${rawNum.replace(/^\+/, '')}`
    }
    if (sign === '-') {
      return rawNum.startsWith('-') ? rawNum : `-${rawNum.replace(/^\+/, '')}`
    }
    return rawNum.replace(/^\+/, '')
  })
}

function domainFromStatId(id: string): TradeStatDomain {
  const dot = id.indexOf('.')
  const prefix = dot > 0 ? id.slice(0, dot) : 'explicit'
  return VALID_DOMAINS.has(prefix as TradeStatDomain) ? (prefix as TradeStatDomain) : 'explicit'
}

/**
 * 从 game.db 的 GameData 离线组装兜底查价词典（0ms 冷启动，无网络也可精准工作）。
 * 自动利用 `builds.passiveTree.nodes` 为 `Allocates` / `From Nothing` 补齐国服简中与台服繁中译名。
 */
export function buildOfflineCatalogFromGameData(gd: GameData): PriceCheckCatalog {
  const passiveNodes = gd.builds?.passiveTree?.nodes ?? {}
  // 按核心 hash 收集已有的繁简译名，跨 domain 补全缺失译文
  const twByHash = new Map<string, string>()
  const cnByHash = new Map<string, string>()

  const rawStats: PriceCheckStatCatalogEntry[] = []
  for (const row of gd.modifier.stats) {
    const id = String(row[0] ?? '')
    if (!id) continue
    const en = String(row[2] ?? '')
    const tw = row[3] != null ? String(row[3]) : null
    const cn = row[4] != null ? String(row[4]) : null
    const dot = id.indexOf('.')
    const hash = dot >= 0 ? id.slice(dot + 1) : id
    if (tw && !twByHash.has(hash)) twByHash.set(hash, tw)
    if (cn && !cnByHash.has(hash)) cnByHash.set(hash, cn)
    rawStats.push({
      id,
      domain: domainFromStatId(id),
      textEn: en,
      textTw: tw,
      textCn: cn,
      local: isLocalStatText(en)
    })
  }

  // 合并 PoE2 1.0 离线热修词缀（全量 97 条苍白王谕亲和完整繁简译文 + 缺失新技能/基石/熔炉标记）
  const statById = new Map<string, PriceCheckStatCatalogEntry>()
  for (const s of rawStats) statById.set(s.id, s)
  for (const [id, textEn, textTw, textCn] of HOTFIX_TRADE2_STATS) {
    const existing = statById.get(id)
    if (existing) {
      if (textTw) existing.textTw = textTw
      if (textCn) existing.textCn = textCn
    } else {
      const added: PriceCheckStatCatalogEntry = {
        id,
        domain: domainFromStatId(id),
        textEn,
        textTw,
        textCn,
        local: isLocalStatText(textEn)
      }
      rawStats.push(added)
      statById.set(id, added)
    }
  }

  // 跨前缀回填译文 + 利用 passiveTree 补齐 Allocates / From Nothing 国服简中别名
  for (const s of rawStats) {
    const dot = s.id.indexOf('.')
    const hash = dot >= 0 ? s.id.slice(dot + 1) : s.id
    if (!s.textTw && twByHash.has(hash)) s.textTw = twByHash.get(hash) ?? null
    if (!s.textCn && cnByHash.has(hash)) s.textCn = cnByHash.get(hash) ?? null

    const pipe = hash.indexOf('|')
    if (pipe > 0) {
      const baseHash = hash.slice(0, pipe)
      const optId = Number(hash.slice(pipe + 1))
      const node = Number.isInteger(optId) ? passiveNodes[optId] : undefined
      if (node) {
        const aliases = s.aliases ? [...s.aliases] : []
        if (baseHash === 'stat_2954116742') {
          // Allocates <Notable>
          if (node.name.cn) {
            aliases.push(`配置 ${node.name.cn}`, `配置${node.name.cn}`, `分配 ${node.name.cn}`, `分配${node.name.cn}`)
          }
          if (node.name.tw) {
            aliases.push(`配置 ${node.name.tw}`, `配置${node.name.tw}`)
          }
          if (!s.textCn && node.name.cn) s.textCn = `配置 ${node.name.cn}`
          if (!s.textTw && node.name.tw) s.textTw = `配置 ${node.name.tw}`
        } else if (baseHash === 'stat_2422708892') {
          // From Nothing: Passives in Radius of <Keystone> can be Allocated without being connected to your tree
          if (node.name.cn) {
            aliases.push(
              `范围${node.name.cn}内的天赋可以在没有连接你的天赋树下被配置`,
              `范围 ${node.name.cn} 内的天赋可以在未连接至你的天赋树时配置`,
              `${node.name.cn} 范围内的天赋可以在未连接至你的天赋树时配置`,
              `${node.name.cn}范围内的天赋可以在没有连接你的天赋树下被配置`
            )
          }
          if (node.name.tw) {
            aliases.push(`範圍${node.name.tw}內的天賦可以在沒有連結你的天賦樹下被配置`)
          }
        }
        if (aliases.length) s.aliases = aliases
      }
    }
  }

  const items: PriceCheckItemCatalogEntry[] = gd.modifier.items.map((r) => ({
    category: String(r[0] ?? ''),
    typeEn: String(r[1] ?? ''),
    nameEn: r[2] != null ? String(r[2]) : null,
    typeTw: r[3] != null ? String(r[3]) : null,
    typeCn: r[4] != null ? String(r[4]) : null,
    nameTw: r[5] != null ? String(r[5]) : null,
    nameCn: r[6] != null ? String(r[6]) : null,
    isUnique: Number(r[7] ?? 0) === 1
  }))

  return {
    version: gd.modifier.version || 'gamedb',
    syncedAt: null,
    source: 'gamedb',
    statCount: rawStats.length,
    stats: rawStats,
    items
  }
}
