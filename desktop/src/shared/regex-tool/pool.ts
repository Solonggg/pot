/**
 * 场景词缀池（换界石/石板/遗物）：从 GameData.craft.classes 的 modifier 行构建正则工具语料。
 * game.db 的 text_* 是多显示行连排（可见行 + 隐藏内部 stat 直接拼接，无分隔符），
 * 此处按行边界启发式拆行、剔除隐藏 stat（小写开头 / 含 [N] 内部值 / 中文列的未翻译英文块）、
 * 数值归一化为 # 模板，跨 tier 折叠为一个词缀选项（聚合 tier 数与数值区间）。
 * 纯函数、零依赖（仅类型依赖 gamedb/types）。
 * author: wangjie
 */
import type { CraftClass, CraftMod } from '../gamedb/types'

/** 池场景（general/vendor 沿用 trade 词库语料，不走本模块） */
export type PoolScene = 'waystone' | 'tablet' | 'relic'

/** 场景 → item_class 代码（group_code 已在库中标注 waystone/tablet/relic） */
export const POOL_CLASS_CODES: Record<PoolScene, string[]> = {
  waystone: ['Waystone Low', 'Waystone Mid', 'Waystone Top'],
  tablet: [
    'Irradiated Tablet',
    'Breach Tablet',
    'Delirium Tablet',
    'Ritual Tablet',
    'Expedition Tablet',
    'Abyss Tablet',
    'Temple Tablet',
    'Overseer Tablet'
  ],
  relic: [
    'Urn Relic',
    'Amphora Relic',
    'Vase Relic',
    'Seal Relic',
    'Coffer Relic',
    'Tapestry Relic',
    'Incense Relic'
  ]
}

/** 池词缀选项（跨 tier 折叠；lines 为 # 模板显示行，首行为区分行） */
export interface PoolAffix {
  /** 稳定键 family|name|首行 */
  key: string
  family: string
  name: string
  gen: string
  linesEn: string[]
  linesCn: string[]
  linesTw: string[]
  /** 折叠的 tier 数 */
  tiers: number
  /** 首行首个数值的跨 tier 聚合区间（无数值为 null） */
  valueMin: number | null
  valueMax: number | null
}

/** 英文行边界：小写/%/)/] 后紧跟 大写/(/+ 或数字 = 新行开始（显示行无分隔符连排） */
const EN_BOUNDARY = /(?<=[a-z%)\]])(?=[A-Z(+])|(?<=[a-z)\]])(?=\d)/g
/** 英文隐藏 stat 尾巴：字母后直接拼小写内部 stat（map …/ground …/art …） */
const EN_HIDDEN = /(?<=[a-z)\]])(?=(?:map|ground|art)\s)/g
/** 中文列的未翻译英文块（≥10 连续拉丁字符段，无中文）→ 行边界 */
const CJK_LATIN_BLOCK = /(?<![A-Za-z])[A-Za-z][A-Za-z0-9%+\-—()'’,.: ]{9,}/g
/** 中文行边界：%/）/) 后紧跟 +(（第二显示行以 + 开头的情形；不在汉字后切分，避免拆断「探險擁有+(30—40)%」等单行句） */
const CJK_BOUNDARY = /(?<=[%）)])(?=[+＋]\()/g

/** 数值 → # 模板：范围 (a—b)/（a—b） 与裸数字统一为 #；孤立 %（数值缺位）补 #%。
 * 范围两数之间容忍 ≤6 个杂字符：poe2db 繁中存在 "(-8—玩家-6)%" 这类范围内混入词的脏数据 */
export function normalizeTemplate(line: string): string {
  return line
    .replace(/[（(]\s*-?\d+(?:\.\d+)?[^）)]{0,6}?-?\d+(?:\.\d+)?\s*[）)]/g, '#')
    .replace(/\d+(?:\.\d+)?/g, '#')
    .replace(/#(?:\s*#)+/g, '#')
    .replace(/(?<![#\d])%/g, '#%')
    .trim()
}

/** 拆显示行（en）：边界切分 → 剔隐藏 stat（小写开头/含 [ ）→ 去空 */
export function cleanLinesEn(text: string): string[] {
  if (!text) return []
  return text
    .replace(EN_HIDDEN, '\n')
    .replace(EN_BOUNDARY, '\n')
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s.length >= 3 && !s.includes('[') && !/^[a-z]/.test(s))
}

/** 拆显示行（cn/tw）：剔未翻译英文块 → 中文行边界切分 → 去空（纯英文残段一并丢弃）。
 * 行尾紧贴中文的孤儿数字/字母（属于被剔英文行的残留，如 "恢復率15%"、"魂灵s"）一并剪除 */
export function cleanLinesCjk(text: string): string[] {
  if (!text) return []
  return text
    .replace(CJK_LATIN_BLOCK, '\n')
    .replace(CJK_BOUNDARY, '\n')
    .split('\n')
    .map((s) =>
      s
        .trim()
        .replace(/(?<=[一-鿿])\d+(?:\.\d+)?%?$/, '')
        .replace(/(?<=[一-鿿])[a-z]{1,2}$/, '')
    )
    .filter((s) => s.length >= 2 && /[一-鿿]/.test(s))
}

/** 提取行内首个数值（范围取下/上界，负值取绝对值段；无数值 null） */
function firstValueRange(rawLine: string): { min: number; max: number } | null {
  const range = rawLine.match(/[（(](-?\d+(?:\.\d+)?)\s*[—\-~]\s*(-?\d+(?:\.\d+)?)[）)]/)
  if (range) return { min: Number(range[1]), max: Number(range[2]) }
  const single = rawLine.match(/\d+(?:\.\d+)?/)
  if (single) return { min: Number(single[0]), max: Number(single[0]) }
  return null
}

/** 从 CraftClass 池位收集 mods（normal prefix/suffix + desecrated prefix/suffix + corrupted） */
function classMods(cls: CraftClass): { mod: CraftMod; gen: string }[] {
  return [
    ...cls.prefix.map((mod) => ({ mod, gen: 'prefix' })),
    ...cls.suffix.map((mod) => ({ mod, gen: 'suffix' })),
    ...(cls.desecrated?.prefix ?? []).map((mod) => ({ mod, gen: 'desecrated' })),
    ...(cls.desecrated?.suffix ?? []).map((mod) => ({ mod, gen: 'desecrated' })),
    ...cls.corrupted.map((mod) => ({ mod, gen: 'corrupted' }))
  ]
}

/**
 * 构建场景词缀池：指定 class 代码（石板/遗物可按类型收窄；空数组=场景全部类），
 * 跨类/跨 tier 按 family|name|首行 折叠，聚合 tier 数与数值区间。
 */
export function buildScenePool(classes: CraftClass[], scene: PoolScene, codes?: string[]): PoolAffix[] {
  const wanted = new Set(codes && codes.length ? codes : POOL_CLASS_CODES[scene])
  const byKey = new Map<string, PoolAffix & { rawFirstLines: string[] }>()
  for (const cls of classes) {
    if (!wanted.has(cls.code)) continue
    for (const { mod, gen } of classMods(cls)) {
      const rawLinesEn = cleanLinesEn(mod.textEn)
      if (rawLinesEn.length === 0) continue
      const linesEn = rawLinesEn.map(normalizeTemplate)
      const key = `${mod.family}|${mod.name}|${linesEn[0]}`
      let entry = byKey.get(key)
      if (!entry) {
        entry = {
          key,
          family: mod.family,
          name: mod.name,
          gen,
          linesEn,
          linesCn: cleanLinesCjk(mod.textCn ?? '').map(normalizeTemplate),
          linesTw: cleanLinesCjk(mod.textTw ?? '').map(normalizeTemplate),
          tiers: 0,
          valueMin: null,
          valueMax: null,
          rawFirstLines: []
        }
        byKey.set(key, entry)
      }
      entry.tiers += 1
      entry.rawFirstLines.push(rawLinesEn[0])
    }
  }
  const out: PoolAffix[] = []
  for (const entry of byKey.values()) {
    for (const raw of entry.rawFirstLines) {
      const v = firstValueRange(raw)
      if (!v) continue
      entry.valueMin = entry.valueMin == null ? v.min : Math.min(entry.valueMin, v.min)
      entry.valueMax = entry.valueMax == null ? v.max : Math.max(entry.valueMax, v.max)
    }
    const { rawFirstLines: _drop, ...affix } = entry
    void _drop
    out.push(affix)
  }
  return out
}

/** 场景语料：池内全部显示行（客户端语言；tw 缺失的行不在 tw 客户端出现，跳过） */
export function poolCorpus(pool: PoolAffix[], clientLang: 'en' | 'tw'): string[] {
  const out: string[] = []
  for (const a of pool) {
    for (const line of clientLang === 'en' ? a.linesEn : a.linesTw) out.push(line)
  }
  return out
}

/** 词缀选项在指定客户端语言下的条件文本（首行=区分行；tw 缺失回退 null 表示该客户端不可选） */
export function poolAffixText(affix: PoolAffix, clientLang: 'en' | 'tw'): string | null {
  const lines = clientLang === 'en' ? affix.linesEn : affix.linesTw
  return lines[0] ?? null
}
