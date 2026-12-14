/**
 * 特效文件变换器（纯函数，无 I/O）。
 * 全部规则从 tiny-poe2smoother 的 src/patches.rs 逐条移植，字节写法有其实测验证。
 *
 * 文件类型（PoE2 客户端资源 DSL，均为 UTF-16 LE + BOM 文本）：
 *   .pet/.trl —— 粒子/拖尾数据；置空写法 = BOM + "0"（引擎容忍）
 *   .epk      —— 特效包；置空写法 = 纯 BOM（写 "0" 会让解析器抛 "Unexpected token 0" 崩溃）
 *   .ao/.aoc  —— 动画/脚本；剥掉 client{} 内非白名单块，或清空 SoundEvents/SoundParams 块体
 *   .env      —— 环境设置（JSON 风格）；rain/clouds 强度归零、fog 等键名破坏
 *
 * author: wangjie
 */
import type { FxDim } from '@shared/gamefiles'

/** UTF-16 LE BOM（FF FE）。 */
const BOM: readonly number[] = [0xff, 0xfe]

/** 将 JS 字符串编码为「BOM + UTF-16 LE」字节。对照 patches.rs::encode_utf16_bom。 */
export function encodeUtf16Bom(text: string): Buffer {
  const buf = Buffer.allocUnsafe(2 + text.length * 2)
  buf[0] = BOM[0]
  buf[1] = BOM[1]
  buf.write(text, 2, 'utf16le')
  return buf
}

/**
 * 解码「UTF-16 LE(+可选 BOM)」字节为字符串，并去掉前导 BOM 字符。
 * 对照 patches.rs::decode_utf16（奇数字节长度视为非法）。
 */
export function decodeUtf16(bytes: Buffer): string {
  if (bytes.length % 2 !== 0) {
    throw new Error('UTF-16 文件字节长度为奇数')
  }
  let text = bytes.toString('utf16le')
  // 去掉前导 BOM（U+FEFF），与 Rust 端 trim_start_matches('\u{feff}') 一致。
  while (text.startsWith('﻿')) text = text.slice(1)
  return text
}

/** .pet/.trl 置空：BOM + "0"（FF FE 30 00）。 */
export function petTrlEmpty(): Buffer {
  return encodeUtf16Bom('0')
}

/** .epk 置空：纯 BOM（FF FE）。注意：写 "0" 会崩，单测锁死这两个字节。 */
export function epkEmpty(): Buffer {
  return encodeUtf16Bom('')
}

// ---- .ao/.aoc client 块剥离（技能特效） ----

/**
 * client{} 内需保留的块名白名单（对照 patches.rs::EFFECT_KEEP_BLOCKS）。
 * 剥掉其余块后，动画骨架/声音/网格等结构仍在，避免"Skin mesh not found"类崩溃。
 */
export const EFFECT_KEEP_BLOCKS: readonly string[] = [
  'ClientAnimationController',
  'SoundEvents',
  'BoneGroups',
  'AnimatedRender',
  'SkinMesh'
]

/**
 * 声音清空针对的块名（对照 patches.rs::SOUND_EMPTY_BLOCKS）。
 * 只清空这两个块的「块体」（SoundEvents{...} → SoundEvents{}），其余字节不动。
 */
export const SOUND_EMPTY_BLOCKS: readonly string[] = ['SoundEvents', 'SoundParams']

/**
 * 跳过一段"语法结构"，返回其后第一个下标。对照 patches.rs::skip_syntax。
 * 处理：双引号字符串（含 \\ 转义）、// 行注释、块注释、[] 方括号数组（可嵌套、内部含字符串）。
 * .ao/.aoc 里 animations = '[ ... ]' 这类数组内部含 { }，必须跳过才能正确做花括号平衡。
 */
function skipSyntax(text: string, i: number): number {
  const ch = text[i]
  if (ch === '"') {
    let j = i + 1
    while (j < text.length) {
      if (text[j] === '\\' && j + 1 < text.length) {
        j += 2
        continue
      }
      if (text[j] === '"') return j + 1
      j++
    }
    return text.length
  }
  if (ch === '/' && i + 1 < text.length && text[i + 1] === '/') {
    const p = text.indexOf('\n', i + 2)
    return p < 0 ? text.length : p + 1
  }
  if (ch === '/' && i + 1 < text.length && text[i + 1] === '*') {
    const p = text.indexOf('*/', i + 2)
    return p < 0 ? text.length : p + 2
  }
  if (ch === '[') {
    let depth = 1
    let j = i + 1
    while (j < text.length && depth > 0) {
      const c = text[j]
      if (
        c === '"' ||
        (c === '/' && j + 1 < text.length && (text[j + 1] === '/' || text[j + 1] === '*'))
      ) {
        j = skipSyntax(text, j)
        continue
      }
      if (c === '[') depth++
      else if (c === ']') depth--
      j++
    }
    return j
  }
  return i + 1
}

/** 找到 open 处 '{' 的匹配 '}' 下标（考虑字符串/注释/方括号）。对照 find_matching_brace。 */
function findMatchingBrace(text: string, open: number): number | null {
  let depth = 1
  let i = open + 1
  while (i < text.length) {
    const c = text[i]
    if (
      c === '"' ||
      c === '[' ||
      (c === '/' && i + 1 < text.length && (text[i + 1] === '/' || text[i + 1] === '*'))
    ) {
      i = skipSyntax(text, i)
      continue
    }
    if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) return i
    }
    i++
  }
  return null
}

/** 是否 ASCII 字母。 */
function isAlpha(c: string): boolean {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
}
/** 是否 ASCII 字母数字。 */
function isAlnum(c: string): boolean {
  return isAlpha(c) || (c >= '0' && c <= '9')
}
/** 是否 ASCII 空白。 */
function isSpace(c: string): boolean {
  return c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\f' || c === '\v'
}

/**
 * 从 from 起找下一个「标识符 {」形式的子块，返回 [名字起始下标, 块名, '{' 下标]。
 * 对照 patches.rs::find_next_sub_block。
 */
function findNextSubBlock(
  text: string,
  from: number
): [number, string, number] | null {
  let i = from
  while (i < text.length) {
    const c = text[i]
    if (
      c === '"' ||
      c === '[' ||
      (c === '/' && i + 1 < text.length && (text[i + 1] === '/' || text[i + 1] === '*'))
    ) {
      i = skipSyntax(text, i)
      continue
    }
    if (isAlpha(c) || c === '_') {
      const start = i
      i++
      while (i < text.length && (isAlnum(text[i]) || text[i] === '_')) i++
      const nameEnd = i
      while (i < text.length && isSpace(text[i])) i++
      if (i < text.length && text[i] === '{') {
        return [start, text.slice(start, nameEnd), i]
      }
      continue
    }
    i++
  }
  return null
}

/** 找顶层名为 name 的块的 '{' 下标。对照 find_top_level_block。 */
function findTopLevelBlock(text: string, name: string): number | null {
  let pos = 0
  for (;;) {
    const found = findNextSubBlock(text, pos)
    if (!found) return null
    const [, blockName, open] = found
    if (blockName === name) return open
    const close = findMatchingBrace(text, open)
    if (close === null) return null
    pos = close + 1
  }
}

/**
 * 剥掉 client{} 块内除 keep 白名单外的所有子块。对照 patches.rs::strip_client_blocks。
 * 无 client 块则原样返回。
 */
export function stripClientBlocks(data: string, keep: readonly string[]): string {
  const keepSet = new Set(keep)
  const clientOpen = findTopLevelBlock(data, 'client')
  if (clientOpen === null) return data
  const clientClose = findMatchingBrace(data, clientOpen)
  if (clientClose === null) return data
  const body = data.slice(clientOpen + 1, clientClose)
  let result = ''
  let pos = 0
  for (;;) {
    const found = findNextSubBlock(body, pos)
    if (!found) break
    const [nameStart, name, open] = found
    const close = findMatchingBrace(body, open)
    if (close === null) {
      result += body.slice(pos)
      pos = body.length
      break
    }
    result += body.slice(pos, nameStart)
    if (keepSet.has(name)) {
      result += body.slice(nameStart, close + 1)
    }
    pos = close + 1
  }
  result += body.slice(pos)
  return data.slice(0, clientOpen + 1) + result + data.slice(clientClose)
}

/**
 * 将 names 集合中每个块的「块体」原地替换为 {}（任意嵌套深度）。对照 empty_named_blocks。
 * 已经为空（仅空白）的块体保持原样，与实测捕获输出一致。
 */
export function emptyNamedBlocks(data: string, names: readonly string[]): string {
  const nameSet = new Set(names)
  let out = data
  let pos = 0
  for (;;) {
    const found = findNextSubBlock(out, pos)
    if (!found) break
    const [nameStart, name, open] = found
    const close = findMatchingBrace(out, open)
    if (close === null) break
    if (nameSet.has(name) && out.slice(open + 1, close).trim() !== '') {
      const replacement = `${name} {}`
      out = out.slice(0, nameStart) + replacement + out.slice(close + 1)
      // 跳过已清空块，避免无限循环再匹配。
      pos = nameStart + replacement.length
    } else {
      pos = open + 1
    }
  }
  return out
}

/**
 * .ao/.aoc 技能特效剥块：解码 → 剥 client 非白名单块 → 重新编码。
 * 对照 patches.rs::effects（保护白名单过滤由上层 categories 负责，此处只做变换）。
 */
export function aoStripClient(bytes: Buffer): Buffer {
  if (bytes.length % 2 !== 0) return bytes
  const text = decodeUtf16(bytes)
  return encodeUtf16Bom(stripClientBlocks(text, EFFECT_KEEP_BLOCKS))
}

/**
 * 声音清空：清空 SoundEvents/SoundParams 块体。对照 patches.rs::strip_sounds。
 * decode 失败（非合法 UTF-16）时原样返回，与 Rust 端 decode_utf16_lossless 语义一致。
 */
export function soundsEmpty(bytes: Buffer): Buffer {
  if (bytes.length % 2 !== 0) return bytes
  let text: string
  try {
    text = decodeUtf16(bytes)
  } catch {
    return bytes
  }
  return encodeUtf16Bom(emptyNamedBlocks(text, SOUND_EMPTY_BLOCKS))
}

// ---- 维度化屏蔽（每技能自定义维度 → .ao/.aoc 块清空） ----

/**
 * 维度 → .ao/.aoc 内需清空的块名（风力扰动/贴花归入粒子维度）。
 * 反向映射（块名→维度）由维度扫描 dims.ts 复用本表构建。
 */
export const FX_DIM_BLOCKS: Record<FxDim, readonly string[]> = {
  particles: ['ParticleEffects', 'WindEvents', 'DecalEvents'],
  trails: ['TrailsEffects'],
  lights: ['Lights'],
  shake: ['ScreenShake'],
  sounds: ['SoundEvents', 'SoundParams'],
  epk: ['EffectPack']
}

/** 五个视觉维度（不含声音）：全选时等价旧「整体剥 client 块」。 */
const VISUAL_DIMS: readonly FxDim[] = ['particles', 'trails', 'lights', 'shake', 'epk']

/**
 * 按维度集合屏蔽 .ao/.aoc：
 * - 解码失败（奇数长度/异常）原样返回（同 soundsEmpty 语义）。
 * - 含全部五个视觉维度 → 走 stripClientBlocks(EFFECT_KEEP_BLOCKS)（与旧整体屏蔽逐字节一致），
 *   若还含 sounds 则再 emptyNamedBlocks(SOUND_EMPTY_BLOCKS)；
 * - 否则（部分维度）→ emptyNamedBlocks(所选维度映射块名的并集)。
 */
export function aoStripDims(bytes: Buffer, dims: readonly FxDim[]): Buffer {
  if (bytes.length % 2 !== 0) return bytes
  let text: string
  try {
    text = decodeUtf16(bytes)
  } catch {
    return bytes
  }
  const set = new Set(dims)
  const fullVisual = VISUAL_DIMS.every((d) => set.has(d))
  if (fullVisual) {
    let out = stripClientBlocks(text, EFFECT_KEEP_BLOCKS)
    if (set.has('sounds')) out = emptyNamedBlocks(out, SOUND_EMPTY_BLOCKS)
    return encodeUtf16Bom(out)
  }
  // 部分维度：清空所选维度对应块体的并集。
  const blocks: string[] = []
  for (const d of dims) blocks.push(...FX_DIM_BLOCKS[d])
  return encodeUtf16Bom(emptyNamedBlocks(text, blocks))
}

/**
 * 扫描全文（任意嵌套深度，含 client 内），收集「块体非空白」的块名集合。
 * 供维度扫描判定某技能目录实际存在哪些维度（空块体如 `Lights {}` 不计）。
 * 复用 findNextSubBlock/findMatchingBrace，字符串/注释/方括号内的花括号不干扰。
 */
export function collectNonEmptyBlocks(text: string): Set<string> {
  const out = new Set<string>()
  let pos = 0
  for (;;) {
    const found = findNextSubBlock(text, pos)
    if (!found) break
    const [, name, open] = found
    const close = findMatchingBrace(text, open)
    if (close === null) break
    if (text.slice(open + 1, close).trim() !== '') out.add(name)
    // 下探块体：pos=open+1 令下一轮从块内起找，遍历任意嵌套深度。
    pos = open + 1
  }
  return out
}

// ---- .env 环境天气 ----

/**
 * rain_intensity / clouds_intensity 归零。对照 patches.rs 的 RAIN/CLOUDS 正则。
 * 形如 `"rain_intensity": 1.0,` → `"rain_intensity": 0.0,`（保留尾随逗号）。
 */
const RAIN_INTENSITY_RE = /("rain_intensity":\s*)([^,\r\n}]+)(,?)/g
const CLOUDS_INTENSITY_RE = /("clouds_intensity":\s*)([^,\r\n}]+)(,?)/g

/**
 * .env 平静化：破坏 fog/area/screenspace_fog/effect_spawner/post_processing 键名（首字母改 x
 * 使引擎读不到该键从而跳过对应系统），rain/clouds 强度归零。
 * 对照 patches.rs::env_particles（合并了 Fog + EnvParticles + Rain + Clouds 效果）。
 * 说明：改键名而非删行是 tiny 的实测手法——键名不匹配即等价于该系统被禁用，且不破坏文件结构。
 */
export function envCalm(content: string): string {
  let text = content
  for (const [from, to] of [
    ['"area"', '"xrea"'],
    ['"fog"', '"xog"'],
    ['"screenspace_fog"', '"xcreenspace_fog"'],
    ['"effect_spawner"', '"xffect_spawner"'],
    ['"post_processing"', '"xost_processing"']
  ] as const) {
    text = text.split(from).join(to)
  }
  text = text.replace(RAIN_INTENSITY_RE, '$10.0$3')
  text = text.replace(CLOUDS_INTENSITY_RE, '$10.0$3')
  return text
}

/** .env 变换器（字节版本）：解码 → envCalm → 编码；奇数非法字节原样回退。 */
export function envEmpty(bytes: Buffer): Buffer {
  if (bytes.length % 2 !== 0) return bytes
  const text = decodeUtf16(bytes)
  return encodeUtf16Bom(envCalm(text))
}
