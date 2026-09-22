/**
 * 繁→简文本转换：opencc-js tw2s + 术语覆盖（resources/terms.json 的 tw→cn 精确整串映射）
 *   + 用户校准覆盖（语言工坊手动校准，en 原文 → 目标译文，整串命中优先级最高）
 *   + 结果缓存（userData/l10n-cache/<indexHash>/，命中不重转换）。
 *
 * 转换语义（整串命中优先级从高到低）：
 *   1. 用户校准 userMap（key=en 原文）：未翻译 cell / csd 英文残留内容即英文原文，整串命中直接用用户译文；
 *   2. 术语 terms（key=tw 繁中）：整串命中官方译名（优先于 opencc 字级）；
 *   3. opencc tw→cn 字级。
 * 颜色标记 / 变量占位（如 <rgb(..)>{..} / {0} / %1%）由字级转换天然透传（不含繁体字则不变）。
 *
 * author: wangjie
 */
import { existsSync, mkdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { readJson, writeJsonAtomic } from '../lib/storage'

/** 术语条目（resources/terms.json）。 */
interface TermEntry {
  en: string
  tw: string
  cn: string
}
interface TermsFile {
  version: string
  terms: TermEntry[]
}

/** 转换器：注入 opencc 转换函数与术语表，暴露 convert(单串) 与整批。 */
export class Converter {
  /** tw→cn 整串覆盖表（仅收录 tw!=cn 的条目；相等的无需覆盖）。 */
  private readonly overrides: Map<string, string>
  /** 用户校准覆盖表（key=en 原文 → 目标译文）；语言工坊校准注入，优先级最高。 */
  private readonly userMap: Map<string, string>

  constructor(
    /** opencc tw2s 字级转换函数。 */
    private readonly opencc: (s: string) => string,
    terms: TermEntry[],
    /** 用户校准整串覆盖（key=en 原文，value=目标译文）；缺省视为无用户校准。 */
    userMap?: Map<string, string>
  ) {
    this.overrides = new Map()
    for (const t of terms) {
      if (t.tw && t.cn && t.tw !== t.cn) this.overrides.set(t.tw, t.cn)
    }
    this.userMap = userMap ?? new Map()
  }

  /** 转换单串：用户校准整串命中 → 术语整串覆盖 → opencc 字级。空串直接返回。 */
  convert(tw: string): string {
    if (!tw) return tw
    const user = this.userMap.get(tw)
    if (user !== undefined) return user
    const ov = this.overrides.get(tw)
    if (ov !== undefined) return ov
    return this.opencc(tw)
  }
}

/** 术语表文件路径（区分开发 / 打包）。传入 appPathResolver 便于测试。 */
export function termsPath(resolve: (rel: string) => string): string {
  return resolve('resources/terms.json')
}

/** 读取术语表（容错：解析失败返回空表）。 */
export function loadTerms(file: string): TermEntry[] {
  try {
    return (JSON.parse(readFileSync(file, 'utf8')) as TermsFile).terms ?? []
  } catch {
    return []
  }
}

/**
 * 缓存：userData/l10n-cache/<indexHash>/<key>.json
 * 以 index hash 作为版本命名空间——游戏更新（index 变化）自动隔离旧缓存。
 * 缓存内容为 { [tw]: cn } 映射，供某个源文件的整体转换结果复用。
 */
export function cacheDir(userDataDir: string, indexHash: string): string {
  return join(userDataDir, 'l10n-cache', indexHash.slice(0, 16))
}

/** 读缓存映射（不存在返回空对象）。 */
export function readCacheMap(userDataDir: string, indexHash: string, key: string): Record<string, string> {
  return readJson<Record<string, string>>(join(cacheDir(userDataDir, indexHash), `${key}.json`), {})
}

/** 写缓存映射（原子）。 */
export function writeCacheMap(
  userDataDir: string,
  indexHash: string,
  key: string,
  map: Record<string, string>
): void {
  const dir = cacheDir(userDataDir, indexHash)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  writeJsonAtomic(join(dir, `${key}.json`), map)
}

/**
 * 批量转换 + 缓存：对 uniqueValues 逐串转换，命中缓存跳过；新算的并入缓存落盘。
 * @returns tw→cn 映射（含缓存命中与新算）。
 */
export function convertWithCache(
  conv: Converter,
  uniqueValues: string[],
  userDataDir: string,
  indexHash: string,
  cacheKey: string
): Record<string, string> {
  const cached = readCacheMap(userDataDir, indexHash, cacheKey)
  let dirty = false
  for (const tw of uniqueValues) {
    if (tw in cached) continue
    cached[tw] = conv.convert(tw)
    dirty = true
  }
  if (dirty) writeCacheMap(userDataDir, indexHash, cacheKey, cached)
  return cached
}
