/**
 * csd 繁中段转换单测。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  convertCsdText,
  convertCsdBuffer,
  decodeCsd,
  encodeCsd
} from '../../../src/main/l10n/csd'

/** 假转换：繁体“緩/獲”→简体“缓/获”，其余不变（够验证定位逻辑）。 */
const fakeT2S = (s: string): string => s.replace(/緩/g, '缓').replace(/獲/g, '获').replace(/發/g, '发')

const SAMPLE = [
  'description',
  '\t1 cannot_be_chilled',
  '\t1',
  '\t\t# table_only "Cannot be Chilled"',
  '\tlang "Simplified Chinese"',
  '\t1',
  '\t\t# table_only "无法被冰缓"',
  '\tlang "Traditional Chinese"',
  '\t1',
  '\t\t# table_only "不能被冰緩"',
  ''
].join('\n')

describe('convertCsdText', () => {
  it('只转换 Traditional Chinese 段内引号字符串', () => {
    const out = convertCsdText(SAMPLE, fakeT2S)
    expect(out).toContain('"不能被冰缓"') // 繁中段 緩→缓
    expect(out).toContain('"Cannot be Chilled"') // 英文默认段不动
    expect(out).toContain('"无法被冰缓"') // 已存在的简中段不动（本就简体）
  })

  it('英文默认段不受影响（含繁体形近字也不误转，因不在目标段）', () => {
    const src = ['description', '\t1 x', '\t1', '\t\t# table_only "獲得"', ''].join('\n')
    expect(convertCsdText(src, fakeT2S)).toContain('"獲得"') // 默认英文段不转
  })

  it('新 description 重置回英文默认段', () => {
    const src = [
      'description',
      '\tlang "Traditional Chinese"',
      '\t\t# table_only "冰緩"',
      'description',
      '\t\t# table_only "冰緩"', // 属新 description 的英文默认段，不转
      ''
    ].join('\n')
    const out = convertCsdText(src, fakeT2S)
    const lines = out.split('\n')
    expect(lines[2]).toContain('"冰缓"') // 第一段繁中 → 转
    expect(lines[4]).toContain('"冰緩"') // 第二段默认英文 → 不转
  })

  it('保留 \\r\\n 换行风格', () => {
    const src = 'description\r\n\tlang "Traditional Chinese"\r\n\t\t# table_only "冰緩"\r\n'
    const out = convertCsdText(src, fakeT2S)
    expect(out).toContain('"冰缓"\r\n')
  })
})

describe('convertCsdBuffer BOM roundtrip', () => {
  it('保留 UTF-16LE BOM 存在性', () => {
    const withBom = encodeCsd('description\n', true)
    expect(withBom[0]).toBe(0xff)
    expect(withBom[1]).toBe(0xfe)
    const { hadBom, text } = decodeCsd(withBom)
    expect(hadBom).toBe(true)
    expect(text).toBe('description\n')
  })

  it('转换真实 csd fixture：Traditional Chinese 段被简化，结构保留', () => {
    const file = join(__dirname, 'fixtures', 'sample_stat_descriptions.csd')
    const buf = readFileSync(file)
    const out = convertCsdBuffer(buf, fakeT2S)
    // BOM 保留
    expect(out[0]).toBe(0xff)
    expect(out[1]).toBe(0xfe)
    const { text } = decodeCsd(out)
    // 繁中 "不能被冰緩" → "不能被冰缓"
    expect(text).toContain('不能被冰缓')
    expect(text).not.toContain('不能被冰緩')
    // 其它语言段保留（德语 / 日语原文仍在）
    expect(text).toContain('Kann nicht unterkühlt werden')
  })
})
