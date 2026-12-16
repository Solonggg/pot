/**
 * 客户端字体替换补丁（qol）：
 *   - semibold：内置「思源黑体加粗」（Art/2DArt/Fonts/NotoSansSC-SemiBold.ttf，PoE2 1.0.0 Bundles2 自带，
 *     实测繁中字形覆盖 100%，只改 uisettings XML、零额外字体体积、秒级写回）。
 *   - custom  ：用户选择本机任意 .ttf / .otf 字体文件，校验头魔数、从 OpenType `name` 表解析真实
 *     typeface 族名并检测繁中字形覆盖率；写回时替换对应客户端语言字体槽并同步更新 uisettings*.xml。
 *
 * uisettings*.xml 实测（1.0.0 Bundles2）：
 *   - 编码为 UTF-16LE 带 BOM（0xFF 0xFE），CRLF 换行；
 *   - 繁中客户端加载 metadata/ui/uisettings.xml（声明 <InstalledFont id="NotoSansCJKTC" typeface="Noto Sans CJK TC"
 *     value="Art/2DArt/Fonts/NotoSansCJKtc-Regular.ttf"/>）与 metadata/ui/uisettings.traditional chinese.xml
 *     （全部 <Font> 的 typeface="Noto Sans CJK TC"）。
 *
 * author: wangjie
 */
import type { FontFileInspectResult } from '@shared/gamefiles'
import { decodeUtf16, encodeUtf16Bom } from '../fx/transforms'

/** PoE2 1.0.0 内置加粗思源黑体（Bundles2 原生自带，实测繁简字形全覆盖）。 */
export const SEMIBOLD_FONT_VALUE = 'Art/2DArt/Fonts/NotoSansSC-SemiBold.ttf'
export const SEMIBOLD_FONT_TYPEFACE = 'Noto Sans SC SemiBold'

export const UISETTINGS_BASE = 'metadata/ui/uisettings.xml'

/** 检测常用 PoE2 繁中游戏词条的字形覆盖样本（40 个去重高频字）。 */
const TW_SAMPLE_CHARS = [
  ...'傳送點裝備精魂頭目護符藥劑天賦數奧格姆宅第皆伐弗雷索恩劇毒墓穴凋落陵墓通貨崇高神聖鏡子技能輔助防禦抗性生命魔力'
].filter((ch, i, arr) => arr.indexOf(ch) === i)

export interface FontLangTarget {
  baseXml: string
  langXml: string | null
  /** Bundles2 内小写正斜杠字体路径（custom 模式覆盖此槽位）。 */
  bundleFontPath: string
  /** XML value 属性用的原始大小写路径。 */
  xmlFontValue: string
  /** 该客户端语言原默认 typeface。 */
  oldTypeface: string
}

/** 按客户端语言解析需要改写的 uisettings 与字体槽路径。 */
export function resolveFontLangTarget(clientLang = 'traditional chinese'): FontLangTarget {
  const lang = clientLang.trim().toLowerCase()
  if (lang === 'english') {
    return {
      baseXml: UISETTINGS_BASE,
      langXml: null,
      bundleFontPath: 'art/2dart/fonts/fontin-regular.ttf',
      xmlFontValue: 'Art/2DArt/Fonts/Fontin-Regular.ttf',
      oldTypeface: 'Fontin'
    }
  }
  if (lang === 'tencent' || lang === 'simplified chinese') {
    return {
      baseXml: UISETTINGS_BASE,
      langXml: 'metadata/ui/uisettings.tencent.xml',
      bundleFontPath: 'art/2dart/fonts/notosanssc-regular.ttf',
      xmlFontValue: 'Art/2DArt/Fonts/NotoSansSC-Regular.ttf',
      oldTypeface: 'FZFWZhuZiAOldMinchoD_POE2 D'
    }
  }
  // 默认：国际服繁体中文（traditional chinese）
  return {
    baseXml: UISETTINGS_BASE,
    langXml: 'metadata/ui/uisettings.traditional chinese.xml',
    bundleFontPath: 'art/2dart/fonts/notosanscjktc-regular.ttf',
    xmlFontValue: 'Art/2DArt/Fonts/NotoSansCJKtc-Regular.ttf',
    oldTypeface: 'Noto Sans CJK TC'
  }
}

interface SfntTable {
  offset: number
  length: number
}

function parseSfntTables(buf: Buffer): { ok: true; tables: Record<string, SfntTable> } | { ok: false; error: string } {
  if (buf.length < 12) return { ok: false, error: '字体文件过小或已损坏' }
  const magic = buf.readUInt32BE(0)
  const tag = buf.subarray(0, 4).toString('ascii')
  if (tag === 'ttcf') {
    return { ok: false, error: '暂不支持 .ttc 字体集合，请选用单个 .ttf 或 .otf 字体文件' }
  }
  // 0x00010000 = TrueType, 'OTTO' = OpenType CFF, 'true' = Apple TrueType
  if (magic !== 0x00010000 && tag !== 'OTTO' && tag !== 'true') {
    return { ok: false, error: '不是有效的 .ttf / .otf 字体文件' }
  }
  const numTables = buf.readUInt16BE(4)
  if (numTables === 0 || 12 + numTables * 16 > buf.length) {
    return { ok: false, error: '字体表头损坏，无法解析' }
  }
  const tables: Record<string, SfntTable> = {}
  for (let i = 0; i < numTables; i++) {
    const off = 12 + i * 16
    const t = buf.subarray(off, off + 4).toString('ascii')
    const offset = buf.readUInt32BE(off + 8)
    const length = buf.readUInt32BE(off + 12)
    if (offset + length <= buf.length) {
      tables[t] = { offset, length }
    }
  }
  return { ok: true, tables }
}

function decodeUtf16Be(slice: Buffer): string {
  const len = slice.length - (slice.length % 2)
  const swapped = Buffer.allocUnsafe(len)
  for (let i = 0; i < len; i += 2) {
    swapped[i] = slice[i + 1]
    swapped[i + 1] = slice[i]
  }
  return swapped.toString('utf16le')
}

/** 从 OpenType `name` 表提取最适合 Windows DirectWrite/GDI 匹配的 Font Family 名称。 */
function extractFontFamily(buf: Buffer, nameTable: SfntTable | undefined): string {
  if (!nameTable || nameTable.length < 6) return ''
  const base = nameTable.offset
  const count = buf.readUInt16BE(base + 2)
  const storageOffset = base + buf.readUInt16BE(base + 4)
  if (base + 6 + count * 12 > buf.length || storageOffset > buf.length) return ''

  const candidates: Array<{ score: number; value: string }> = []
  for (let i = 0; i < count; i++) {
    const rec = base + 6 + i * 12
    const platformId = buf.readUInt16BE(rec)
    const encodingId = buf.readUInt16BE(rec + 2)
    const languageId = buf.readUInt16BE(rec + 4)
    const nameId = buf.readUInt16BE(rec + 6)
    const length = buf.readUInt16BE(rec + 8)
    const strOff = buf.readUInt16BE(rec + 10)
    // 优先 nameID=1（Font Family，DirectWrite/GDI 兼容性最好），次选 16（Typographic Family）与 4（Full Name）
    if (nameId !== 1 && nameId !== 16 && nameId !== 4) continue
    if (storageOffset + strOff + length > buf.length) continue
    const slice = buf.subarray(storageOffset + strOff, storageOffset + strOff + length)
    let value = ''
    if (platformId === 3 || platformId === 0) {
      value = decodeUtf16Be(slice).replace(/\0/g, '').trim()
    } else if (platformId === 1 && encodingId === 0) {
      value = slice.toString('latin1').replace(/\0/g, '').trim()
    }
    if (!value) continue

    let score = 0
    if (nameId === 1) score += 100
    else if (nameId === 16) score += 70
    else score += 30
    if (platformId === 3) score += 50
    else if (platformId === 0) score += 30
    else if (platformId === 1) score += 10
    if (languageId === 0x0409 || languageId === 0) score += 20 // 英文家族名最稳（XML 不含非 ASCII 风险）
    candidates.push({ score, value })
  }
  candidates.sort((a, b) => b.score - a.score)
  return candidates[0]?.value ?? ''
}

/** 扫描 `cmap`（format 4 / format 12）检测常用繁中游戏字形覆盖率。 */
function checkTwCoverage(
  buf: Buffer,
  cmapTable: SfntTable | undefined
): { covered: number; total: number; missing: string } {
  const present = new Set<string>()
  if (cmapTable && cmapTable.length >= 4) {
    const base = cmapTable.offset
    const numSub = buf.readUInt16BE(base + 2)
    for (let i = 0; i < numSub; i++) {
      const rec = base + 4 + i * 8
      if (rec + 8 > buf.length) break
      const subOff = base + buf.readUInt32BE(rec + 4)
      if (subOff + 14 > buf.length) continue
      const format = buf.readUInt16BE(subOff)
      if (format === 4) {
        const segCount = buf.readUInt16BE(subOff + 6) / 2
        const endOff = subOff + 14
        const startOff = endOff + segCount * 2 + 2
        if (startOff + segCount * 2 > buf.length) continue
        for (const ch of TW_SAMPLE_CHARS) {
          const cp = ch.codePointAt(0)!
          if (cp > 0xffff) continue
          for (let s = 0; s < segCount; s++) {
            const ec = buf.readUInt16BE(endOff + s * 2)
            const sc = buf.readUInt16BE(startOff + s * 2)
            if (cp >= sc && cp <= ec) {
              present.add(ch)
              break
            }
          }
        }
      } else if (format === 12 && subOff + 16 <= buf.length) {
        const numGroups = buf.readUInt32BE(subOff + 12)
        if (subOff + 16 + numGroups * 12 > buf.length) continue
        for (const ch of TW_SAMPLE_CHARS) {
          const cp = ch.codePointAt(0)!
          for (let g = 0; g < numGroups; g++) {
            const go = subOff + 16 + g * 12
            const sc = buf.readUInt32BE(go)
            const ec = buf.readUInt32BE(go + 4)
            if (cp >= sc && cp <= ec) {
              present.add(ch)
              break
            }
          }
        }
      }
    }
  }
  const missing = TW_SAMPLE_CHARS.filter((c) => !present.has(c)).join('')
  return { covered: present.size, total: TW_SAMPLE_CHARS.length, missing }
}

/** 校验并解析本地 .ttf / .otf 字体字节，提取 typeface 族名与繁中字形覆盖信息。 */
export function inspectFontBuffer(buf: Buffer, filePath?: string): FontFileInspectResult {
  const parsed = parseSfntTables(buf)
  if (!parsed.ok) {
    return { ok: false, error: parsed.error }
  }
  const family = extractFontFamily(buf, parsed.tables.name)
  if (!family) {
    return { ok: false, error: '无法从字体文件读取字体族名（name 表缺失）' }
  }
  const twCoverage = checkTwCoverage(buf, parsed.tables.cmap)
  return {
    ok: true,
    path: filePath,
    family,
    sizeBytes: buf.length,
    twCoverage
  }
}

function escapeXmlAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 改写基线 metadata/ui/uisettings.xml：
 *   - 若为 semibold 预设：确保注册了 <InstalledFont id="PotSemiBold" typeface="Noto Sans SC SemiBold" value="Art/2DArt/Fonts/NotoSansSC-SemiBold.ttf"/>；
 *   - 若为 custom 预设：将对应语言槽（如 NotoSansCJKtc-Regular.ttf）的 InstalledFont 的 typeface 改为用户字体的真实 family。
 * 保持 UTF-16LE + BOM 与原始换行风格不变。
 */
export function patchBaseUiSettingsXml(
  buf: Buffer,
  opts: {
    mode: 'semibold' | 'custom'
    targetXmlFontValue: string
    newTypeface: string
  }
): Buffer {
  const xml = decodeUtf16(buf)
  const eol = xml.includes('\r\n') ? '\r\n' : '\n'
  const safeFace = escapeXmlAttr(opts.newTypeface)

  if (opts.mode === 'semibold') {
    if (xml.includes(SEMIBOLD_FONT_VALUE)) {
      return buf
    }
    const anchorRe = /(<InstalledFont\b[^>]*NotoSansCJKtc-Regular\.ttf[^>]*\/>)/i
    if (!anchorRe.test(xml)) {
      throw new Error('客户端字体替换：uisettings.xml 缺少 NotoSansCJKTC 字体锚点，可能版本未适配')
    }
    const injected = `$1${eol}\t<InstalledFont id="PotSemiBold" typeface="${safeFace}" value="${SEMIBOLD_FONT_VALUE}"/>`
    return encodeUtf16Bom(xml.replace(anchorRe, injected))
  }

  // custom 模式：把目标槽位的 InstalledFont 行的 typeface 替换为新字体的 family 名称
  const escapedVal = escapeRegExp(opts.targetXmlFontValue)
  const lineRe = new RegExp(`(<InstalledFont\\b[^>]*\\bvalue="${escapedVal}"[^>]*/>)`, 'i')
  if (!lineRe.test(xml)) {
    throw new Error(`客户端字体替换：uisettings.xml 找不到目标字体槽 ${opts.targetXmlFontValue}，可能版本未适配`)
  }
  const next = xml.replace(lineRe, (tag) => tag.replace(/\btypeface="[^"]*"/i, `typeface="${safeFace}"`))
  return encodeUtf16Bom(next)
}

/**
 * 改写语言配置 XML（如 metadata/ui/uisettings.traditional chinese.xml）：
 * 将所有 typeface="<oldTypeface>"（如 "Noto Sans CJK TC"）替换为新字体族名。
 */
export function patchLangUiSettingsXml(buf: Buffer, oldTypeface: string, newTypeface: string): Buffer {
  const xml = decodeUtf16(buf)
  const safeFace = escapeXmlAttr(newTypeface)
  const re = new RegExp(`(\\btypeface=")${escapeRegExp(oldTypeface)}(")`, 'g')
  let count = 0
  const next = xml.replace(re, (_, p1: string, p2: string) => {
    count++
    return `${p1}${safeFace}${p2}`
  })
  if (count === 0) {
    throw new Error(`客户端字体替换：语言配置文件中未找到 typeface="${oldTypeface}"，可能版本未适配`)
  }
  return encodeUtf16Bom(next)
}
