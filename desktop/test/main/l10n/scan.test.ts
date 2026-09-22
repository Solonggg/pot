/**
 * 语言工坊扫描器单测：dat 英繁配对检出、csd 未翻译过滤、聚合去重、runScan 编排。
 * dat 场景用 build-dat 构造英繁表；csd 场景用内联 DSL 文本。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { parseDat, type StringColumn } from '../../../src/main/l10n/datc64'
import { encodeCsd } from '../../../src/main/l10n/csd'
import {
  aggregate,
  collectCsdUntranslated,
  isUntranslatedCsd,
  runScan,
  scanDatPairs,
  type ScanIO
} from '../../../src/main/l10n/scan'
import { L10N_PATHS, nameColMods, nameColBase, nameColWords } from '../../../src/main/l10n/plan'
import { buildDat } from './fixtures/build-dat'
import { buildModsFixture } from './fixtures/build-mods'

const col: StringColumn = { name: 'Name', offset: 0 }

describe('scanDatPairs', () => {
  it('同 row 英繁相等且非空、无 CJK → 判为未翻译英文原文', () => {
    const en = parseDat(buildDat(3, 8, [{ offset: 0, values: ['Chaos Orb', 'Divine Orb', 'Mirror of Kalandra'] }]))
    const tw = parseDat(buildDat(3, 8, [{ offset: 0, values: ['Chaos Orb', '神聖石', 'Mirror of Kalandra'] }]))
    // row0 英繁相等无 CJK → 检出；row1 繁中已翻译（含 CJK）→ 跳过；row2 相等无 CJK → 检出。
    expect(scanDatPairs(en, tw, col)).toEqual(['Chaos Orb', 'Mirror of Kalandra'])
  })

  it('空 cell 跳过', () => {
    const en = parseDat(buildDat(2, 8, [{ offset: 0, values: ['', 'Wisdom'] }]))
    const tw = parseDat(buildDat(2, 8, [{ offset: 0, values: ['', 'Wisdom'] }]))
    expect(scanDatPairs(en, tw, col)).toEqual(['Wisdom'])
  })

  it('行数不一致取 min 并继续', () => {
    const en = parseDat(buildDat(3, 8, [{ offset: 0, values: ['Alpha One', 'Beta Two', 'Gamma Three'] }]))
    const tw = parseDat(buildDat(2, 8, [{ offset: 0, values: ['Alpha One', 'Beta Two'] }]))
    expect(scanDatPairs(en, tw, col)).toEqual(['Alpha One', 'Beta Two'])
  })
})

describe('isUntranslatedCsd', () => {
  it('无 CJK 且含 ≥3 连续拉丁字母 → 未翻译', () => {
    expect(isUntranslatedCsd('Increased Attack Speed')).toBe(true)
    expect(isUntranslatedCsd('Adds Fire Damage')).toBe(true)
  })
  it('含 CJK → 已翻译（false）', () => {
    expect(isUntranslatedCsd('增加火焰傷害')).toBe(false)
    expect(isUntranslatedCsd('提高 Speed 混排')).toBe(false)
  })
  it('占位符 / 纯数字 / 短拉丁 → false', () => {
    expect(isUntranslatedCsd('%1%')).toBe(false)
    expect(isUntranslatedCsd('{0} to {1}')).toBe(false) // 'to' 仅 2 连续字母
    expect(isUntranslatedCsd('123')).toBe(false)
    expect(isUntranslatedCsd('')).toBe(false)
  })
})

describe('collectCsdUntranslated', () => {
  it('只收 Traditional Chinese 段内英文残留，已翻译与占位符跳过', () => {
    const text = [
      'description',
      '\t1 stat_a',
      '\t1',
      '\t\t# "Adds Fire Damage"', // 英文默认段（非 TChinese）→ 不收
      '\tlang "Traditional Chinese"',
      '\t1',
      '\t\t# "增加火焰傷害"', // 已翻译 → 跳过
      'description',
      '\t1 stat_b',
      '\tlang "Traditional Chinese"',
      '\t1',
      '\t\t# "Increased Attack Speed"', // 英文残留 → 检出
      'description',
      '\t1 stat_c',
      '\tlang "Traditional Chinese"',
      '\t\t# "%1%"', // 占位符 → 跳过
      '\t\t# "{0} to {1}"', // 占位符 → 跳过
      ''
    ].join('\r\n')
    expect(collectCsdUntranslated(text)).toEqual(['Increased Attack Speed'])
  })

  it('一行多引号串各自判定', () => {
    const text = [
      'description',
      '\tlang "Traditional Chinese"',
      '\t\t# "Cold Damage" "已翻譯" "Fire Damage"',
      ''
    ].join('\r\n')
    expect(collectCsdUntranslated(text)).toEqual(['Cold Damage', 'Fire Damage'])
  })

  it('lang 切换回英文默认段后不再收集', () => {
    const text = [
      'description',
      '\tlang "Traditional Chinese"',
      '\t\t# "Chaos Damage"',
      '\tlang "German"',
      '\t\t# "German Text Here"', // 非 TChinese → 不收
      ''
    ].join('\r\n')
    expect(collectCsdUntranslated(text)).toEqual(['Chaos Damage'])
  })
})

describe('aggregate', () => {
  it('同 en 合并计数；dat 与 csd 同现取 dat', () => {
    const items = aggregate(['A word', 'A word', 'B word'], ['B word', 'C word'])
    const byEn = new Map(items.map((i) => [i.en, i]))
    expect(byEn.get('A word')).toEqual({ en: 'A word', source: 'dat', count: 2 })
    expect(byEn.get('B word')).toEqual({ en: 'B word', source: 'dat', count: 2 }) // dat+csd 各 1，取 dat
    expect(byEn.get('C word')).toEqual({ en: 'C word', source: 'csd', count: 1 })
  })
})

describe('runScan 编排', () => {
  it('提取六表 + csd → 聚合去重（复用 plan 列定义）', async () => {
    const csd = encodeCsd(
      [
        'description',
        '\t1 stat_x',
        '\tlang "Traditional Chinese"',
        '\t\t# "Reduced Cooldown"',
        ''
      ].join('\r\n'),
      true
    )
    const files: Record<string, Buffer> = {
      // mods：Name 列 offset 98（复用 nameColMods），一条未翻译 + 一条已翻译。
      [L10N_PATHS.modsEn]: buildModsFixture([
        { name: 'of the Bear', level: 1, domain: 1, gen: 1, families: [1] },
        { name: 'of Flame', level: 1, domain: 1, gen: 1, families: [1] }
      ]),
      [L10N_PATHS.modsTw]: buildModsFixture([
        { name: 'of the Bear', level: 1, domain: 1, gen: 1, families: [1] }, // 未翻译
        { name: '烈焰之', level: 1, domain: 1, gen: 1, families: [1] } // 已翻译
      ]),
      // base：Name 列 offset 32。
      [L10N_PATHS.baseEn]: buildDat(2, 40, [{ offset: 32, values: ['Iron Ring', 'Gold Ring'] }]),
      [L10N_PATHS.baseTw]: buildDat(2, 40, [{ offset: 32, values: ['Iron Ring', '黃金戒指'] }]),
      // words：Text 列 offset 48。
      [L10N_PATHS.wordsEn]: buildDat(1, 56, [{ offset: 48, values: ['Doomfletch'] }]),
      [L10N_PATHS.wordsTw]: buildDat(1, 56, [{ offset: 48, values: ['末日之箭'] }]), // 已翻译
      'data/statdescriptions/stat_descriptions.csd': csd
    }
    const disk = new Map<string, Buffer>()
    const io: ScanIO = {
      async extract(paths) {
        const out: Record<string, string> = {}
        for (const p of paths) {
          const key = `mem://${p}`
          if (files[p]) disk.set(key, files[p])
          out[p] = key
        }
        return out
      },
      readFile: (f) => disk.get(f) ?? Buffer.alloc(0),
      indexHash: 'testhash',
      csdPaths: ['data/statdescriptions/stat_descriptions.csd']
    }
    const res = await runScan(io)
    const byEn = new Map(res.items.map((i) => [i.en, i]))
    expect(res.indexHash).toBe('testhash')
    // dat 检出：of the Bear（mods）、Iron Ring（base）；已翻译的不收。
    expect(byEn.get('of the Bear')).toEqual({ en: 'of the Bear', source: 'dat', count: 1 })
    expect(byEn.get('Iron Ring')).toEqual({ en: 'Iron Ring', source: 'dat', count: 1 })
    // csd 检出：Reduced Cooldown。
    expect(byEn.get('Reduced Cooldown')).toEqual({ en: 'Reduced Cooldown', source: 'csd', count: 1 })
    // 已翻译条目不出现。
    expect(byEn.has('of Flame')).toBe(false)
    expect(byEn.has('Gold Ring')).toBe(false)
  })
})

// 触碰列定义导出，确保 scan 与 plan 共享同一偏移事实源。
describe('sanity', () => {
  it('复用 plan.ts 列定义偏移', () => {
    expect(nameColMods.offset).toBe(98)
    expect(nameColBase.offset).toBe(32)
    expect(nameColWords.offset).toBe(48)
  })
})
