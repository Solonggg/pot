/**
 * 客户端字体替换补丁测试：覆盖 OpenType name/cmap 解析、.ttc/非法文件拒绝、
 * semibold 预设 XML 注入、custom 字体 XML 替换与繁中字形覆盖检测。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  inspectFontBuffer,
  patchBaseUiSettingsXml,
  patchLangUiSettingsXml,
  resolveFontLangTarget,
  SEMIBOLD_FONT_TYPEFACE,
  SEMIBOLD_FONT_VALUE
} from '../../../src/main/qol/font'
import { decodeUtf16, encodeUtf16Bom } from '../../../src/main/fx/transforms'

/** 构造最小合法 TrueType 字体字节（含 name 表 + cmap format 4 表）。 */
function makeSyntheticTtf(family: string, chars: string): Buffer {
  // 1. name table (platform=3 Windows Unicode, encoding=1, lang=0x0409, nameID=1)
  const strUtf16Le = Buffer.from(family, 'utf16le')
  const strUtf16Be = Buffer.alloc(strUtf16Le.length)
  for (let i = 0; i < strUtf16Le.length; i += 2) {
    strUtf16Be[i] = strUtf16Le[i + 1]
    strUtf16Be[i + 1] = strUtf16Le[i]
  }
  const nameTable = Buffer.alloc(6 + 12 + strUtf16Be.length)
  nameTable.writeUInt16BE(0, 0) // format
  nameTable.writeUInt16BE(1, 2) // count
  nameTable.writeUInt16BE(6 + 12, 4) // stringOffset
  nameTable.writeUInt16BE(3, 6) // platformID=3 (Windows)
  nameTable.writeUInt16BE(1, 8) // encodingID=1 (Unicode BMP)
  nameTable.writeUInt16BE(0x0409, 10) // languageID=en-US
  nameTable.writeUInt16BE(1, 12) // nameID=1 (Family)
  nameTable.writeUInt16BE(strUtf16Be.length, 14)
  nameTable.writeUInt16BE(0, 16)
  strUtf16Be.copy(nameTable, 18)

  // 2. cmap table (format 4: each unique char as 1 segment + 0xFFFF sentinel)
  const cps = [...new Set([...chars].map((c) => c.codePointAt(0)!))].sort((a, b) => a - b)
  cps.push(0xffff)
  const segCount = cps.length
  const subLen = 14 + segCount * 2 + 2 + segCount * 2
  const cmapTable = Buffer.alloc(4 + 8 + subLen)
  cmapTable.writeUInt16BE(0, 0) // version
  cmapTable.writeUInt16BE(1, 2) // numTables
  cmapTable.writeUInt16BE(3, 4) // platformID
  cmapTable.writeUInt16BE(1, 6) // encodingID
  cmapTable.writeUInt32BE(12, 8) // subtable offset
  const sub = 12
  cmapTable.writeUInt16BE(4, sub) // format 4
  cmapTable.writeUInt16BE(subLen, sub + 2)
  cmapTable.writeUInt16BE(segCount * 2, sub + 6)
  for (let i = 0; i < segCount; i++) {
    cmapTable.writeUInt16BE(cps[i], sub + 14 + i * 2) // endCode
    cmapTable.writeUInt16BE(cps[i], sub + 14 + segCount * 2 + 2 + i * 2) // startCode
  }

  // 3. SFNT header + 2 table records
  const headerSize = 12 + 2 * 16
  const nameOff = headerSize
  const cmapOff = nameOff + nameTable.length
  const out = Buffer.alloc(cmapOff + cmapTable.length)
  out.writeUInt32BE(0x00010000, 0)
  out.writeUInt16BE(2, 4) // numTables
  out.write('name', 12, 'ascii')
  out.writeUInt32BE(nameOff, 12 + 8)
  out.writeUInt32BE(nameTable.length, 12 + 12)
  out.write('cmap', 28, 'ascii')
  out.writeUInt32BE(cmapOff, 28 + 8)
  out.writeUInt32BE(cmapTable.length, 28 + 12)
  nameTable.copy(out, nameOff)
  cmapTable.copy(out, cmapOff)
  return out
}

describe('qol/font · OpenType 校验与解析', () => {
  it('解析合法 TTF 字体族名与繁中字形覆盖率', () => {
    const sample = '傳送點裝備精魂頭目護符藥劑天賦數奧格姆宅第皆伐弗雷索恩劇毒墓穴凋落陵墓通貨崇高神聖鏡子技能輔助防禦抗性生命魔力'
    const ttf = makeSyntheticTtf('LXGW WenKai', sample)
    const res = inspectFontBuffer(ttf, '/fonts/lxgw.ttf')
    expect(res.ok).toBe(true)
    expect(res.family).toBe('LXGW WenKai')
    expect(res.twCoverage?.missing).toBe('')
    expect(res.twCoverage?.covered).toBe(res.twCoverage?.total)
  })

  it('缺少繁中字形时准确报告缺失字符', () => {
    const ttf = makeSyntheticTtf('SimplifiedOnly', '生命魔力')
    const res = inspectFontBuffer(ttf)
    expect(res.ok).toBe(true)
    expect(res.twCoverage!.covered).toBe(4)
    expect(res.twCoverage!.missing).toContain('傳')
  })

  it('拒绝 .ttc 字体集合与非字体二进制', () => {
    const ttc = Buffer.from('ttcf\x00\x01\x00\x00\x00\x00\x00\x02')
    expect(inspectFontBuffer(ttc).ok).toBe(false)
    expect(inspectFontBuffer(ttc).error).toContain('.ttc')

    const junk = Buffer.from('not a font file at all')
    expect(inspectFontBuffer(junk).ok).toBe(false)
  })
})

describe('qol/font · uisettings XML 变换', () => {
  const sampleBase = encodeUtf16Bom(
    [
      '<?xml version="1.0"?>',
      '<Props id="PathOfExile">',
      '\t<InstalledFont id="NotoSansCJKTC" typeface="Noto Sans CJK TC" value="Art/2DArt/Fonts/NotoSansCJKtc-Regular.ttf"/>',
      '</Props>'
    ].join('\r\n')
  )

  const sampleTw = encodeUtf16Bom(
    [
      '<?xml version="1.0"?>',
      '<Props id="PathOfExile" inherits="Metadata/UI/UISettings.xml">',
      '\t<Font id="Normal" typeface="Noto Sans CJK TC" size="38"/>',
      '\t<Font id="Small" typeface="Noto Sans CJK TC" size="35"/>',
      '</Props>'
    ].join('\r\n')
  )

  it('semibold 预设在 uisettings.xml 注册 NotoSansSC-SemiBold 并改写繁中 XML 全部 typeface', () => {
    const target = resolveFontLangTarget('traditional chinese')
    const baseAfter = patchBaseUiSettingsXml(sampleBase, {
      mode: 'semibold',
      targetXmlFontValue: target.xmlFontValue,
      newTypeface: SEMIBOLD_FONT_TYPEFACE
    })
    const baseTxt = decodeUtf16(baseAfter)
    expect(baseTxt).toContain(`value="${SEMIBOLD_FONT_VALUE}"`)
    expect(baseTxt).toContain(`typeface="${SEMIBOLD_FONT_TYPEFACE}"`)

    const twAfter = patchLangUiSettingsXml(sampleTw, target.oldTypeface, SEMIBOLD_FONT_TYPEFACE)
    const twTxt = decodeUtf16(twAfter)
    expect(twTxt).not.toContain('Noto Sans CJK TC')
    expect(twTxt).toContain(`typeface="${SEMIBOLD_FONT_TYPEFACE}"`)
  })

  it('custom 模式替换目标槽位 typeface 且保持文件槽路径不变', () => {
    const target = resolveFontLangTarget('traditional chinese')
    const baseAfter = patchBaseUiSettingsXml(sampleBase, {
      mode: 'custom',
      targetXmlFontValue: target.xmlFontValue,
      newTypeface: 'LXGW WenKai'
    })
    const baseTxt = decodeUtf16(baseAfter)
    expect(baseTxt).toContain('typeface="LXGW WenKai"')
    expect(baseTxt).toContain('value="Art/2DArt/Fonts/NotoSansCJKtc-Regular.ttf"')
  })

  it('锚点失配时立即抛错', () => {
    const bad = encodeUtf16Bom('<Props></Props>')
    expect(() =>
      patchBaseUiSettingsXml(bad, {
        mode: 'semibold',
        targetXmlFontValue: 'Art/2DArt/Fonts/NotoSansCJKtc-Regular.ttf',
        newTypeface: SEMIBOLD_FONT_TYPEFACE
      })
    ).toThrow(/锚点/)
    expect(() => patchLangUiSettingsXml(bad, 'Noto Sans CJK TC', 'Foo')).toThrow(/未找到/)
  })
})
