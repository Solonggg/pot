/**
 * 语言工坊扫描器：扫描游戏内未汉化（回退英文）的文本。
 *
 * 两类来源（纯逻辑与 IO 分离，便于测试）：
 *   1. 名词类 datc64（mods / baseitemtypes / words）：英繁六表同 row 对齐，
 *      繁中 cell 未翻译时内容即英文原文 → 同 row 英繁 cell 相等、非空、且不含 CJK 判为未翻译。
 *   2. 词缀描述 csd：`lang "Traditional Chinese"` 段内引号字符串，未翻译条目为英文残留 →
 *      过滤「无 CJK 且含 ≥3 连续拉丁字母」（排除 %1% / {0} / 纯数字等占位）。
 *
 * 聚合去重：同一 en 多处出现合并计数；dat 与 csd 同现取 dat（名词优先）。
 *
 * author: wangjie
 */
import type { L10nScanItem, L10nScanResult } from '@shared/l10n'
import type { DatTable, StringColumn } from './datc64'
import { parseDat, readCellString } from './datc64'
import { decodeCsd, DESC_RE, forEachQuotedString, LANG_RE, TARGET_LANG } from './csd'
import { L10N_PATHS, nameColBase, nameColMods, nameColWords } from './plan'

/** 是否含 CJK 统一表意文字（判定已翻译 / 中文内容）。 */
export function hasCjk(s: string): boolean {
  return /[一-鿿]/.test(s)
}

/** csd 引号字符串是否判为「未翻译英文残留」：无 CJK 且含 ≥3 连续拉丁字母。 */
export function isUntranslatedCsd(s: string): boolean {
  if (hasCjk(s)) return false
  return /[A-Za-z]{3,}/.test(s)
}

/**
 * 扫描一对英繁 datc64 表的某字符串列，返回未翻译（繁中 cell 仍为英文原文）的英文串。
 * 判据：同 row 英繁 cell 相等、非空、且不含 CJK。行数不一致时取 min 并继续。
 */
export function scanDatPairs(en: DatTable, tw: DatTable, col: StringColumn): string[] {
  const n = Math.min(en.rowCount, tw.rowCount)
  const out: string[] = []
  for (let row = 0; row < n; row++) {
    const e = readCellString(en, row, col)
    const w = readCellString(tw, row, col)
    if (!e || !w) continue
    if (e === w && !hasCjk(w)) out.push(w)
  }
  return out
}

/**
 * 收集一份 csd 文本中 `lang "Traditional Chinese"` 段内的未翻译英文残留引号串。
 * 结构解析复用 csd.ts 的 LANG_RE / DESC_RE / forEachQuotedString（不复制大段）。
 */
export function collectCsdUntranslated(text: string): string[] {
  const out: string[] = []
  const lines = text.split('\n')
  let inTarget = false
  for (const raw of lines) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    if (DESC_RE.test(line)) {
      inTarget = false // 新 description → 回到英文默认段
      continue
    }
    const m = LANG_RE.exec(line)
    if (m) {
      inTarget = m[1] === TARGET_LANG
      continue // lang 声明行本身不含待译文本
    }
    if (inTarget && line.includes('"')) {
      forEachQuotedString(line, (s) => {
        if (isUntranslatedCsd(s)) out.push(s)
      })
    }
  }
  return out
}

/**
 * 聚合去重：dat 串与 csd 串合并为 { en, source, count }[]。
 * 同 en 多处出现合并计数；dat 与 csd 同现取 dat（先入 dat 定源，csd 只累加计数不降级）。
 */
export function aggregate(datStrings: string[], csdStrings: string[]): L10nScanItem[] {
  const map = new Map<string, { source: 'dat' | 'csd'; count: number }>()
  for (const en of datStrings) {
    const cur = map.get(en)
    if (cur) cur.count++
    else map.set(en, { source: 'dat', count: 1 })
  }
  for (const en of csdStrings) {
    const cur = map.get(en)
    if (cur) cur.count++ // 已存在（含 dat 源）：只累加，source 不降级
    else map.set(en, { source: 'csd', count: 1 })
  }
  return [...map.entries()].map(([en, v]) => ({ en, source: v.source, count: v.count }))
}

/** 扫描 IO 抽象（注入 sidecar/electron 以便测试）。 */
export interface ScanIO {
  /** 把 index 内多路径提取到磁盘，返回 { path → 绝对路径 }。 */
  extract(paths: string[]): Promise<Record<string, string>>
  /** 读磁盘文件为 Buffer。 */
  readFile(file: string): Buffer
  /** 当前 index hash（写入结果）。 */
  indexHash: string
  /** 全量官方繁中 csd 路径（已排除 data/statdescriptions/pot/）。 */
  csdPaths: string[]
}

/** 名词类六表英繁配对（复用 plan.ts 的列定义）。 */
const DAT_PAIRS: { en: string; tw: string; col: StringColumn }[] = [
  { en: L10N_PATHS.modsEn, tw: L10N_PATHS.modsTw, col: nameColMods },
  { en: L10N_PATHS.baseEn, tw: L10N_PATHS.baseTw, col: nameColBase },
  { en: L10N_PATHS.wordsEn, tw: L10N_PATHS.wordsTw, col: nameColWords }
]

/**
 * 完整扫描编排：提取六表 + 全量官方 csd → 扫描 → 聚合 → 组 L10nScanResult。
 * 纯逻辑经上面的导出函数覆盖测试；本函数只做 extract/parse/decode 编排。
 */
export async function runScan(io: ScanIO): Promise<L10nScanResult> {
  const datPaths = DAT_PAIRS.flatMap((p) => [p.en, p.tw])
  const paths = [...new Set([...datPaths, ...io.csdPaths])]
  const extracted = await io.extract(paths)

  const datStrings: string[] = []
  for (const pair of DAT_PAIRS) {
    const enFile = extracted[pair.en]
    const twFile = extracted[pair.tw]
    if (!enFile || !twFile) continue
    const en = parseDat(io.readFile(enFile))
    const tw = parseDat(io.readFile(twFile))
    datStrings.push(...scanDatPairs(en, tw, pair.col))
  }

  const csdStrings: string[] = []
  for (const p of io.csdPaths) {
    const file = extracted[p]
    if (!file) continue
    const { text } = decodeCsd(io.readFile(file))
    csdStrings.push(...collectCsdUntranslated(text))
  }

  return {
    indexHash: io.indexHash,
    scannedAt: new Date().toISOString(),
    items: aggregate(datStrings, csdStrings)
  }
}
