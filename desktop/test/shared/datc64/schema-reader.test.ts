/**
 * datc64 schema-reader 单测：列偏移解析、PoE2 64 位社区 schema 偏移计算、金丝雀合法与漂移拦截。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  computeCommunityOffsets,
  datColWidth,
  resolveDatColumn,
  validateDatTableCanary,
  type DatSchemaFile
} from '@shared/datc64/schema-reader'
import { parseDat } from '../../../src/main/l10n/datc64'

const SCHEMA_PATH = resolve(__dirname, '../../../../shared/data/dat-schema.json')
const SCHEMA = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8')) as DatSchemaFile

/** 构造最小合法 .datc64（仅含 2 个字符串列：col0@0, col1@8，行宽 16） */
function buildMockDat(rows: [string, string][]): Buffer {
  const rowLen = 16
  const fixed = Buffer.alloc(4 + rows.length * rowLen)
  fixed.writeUInt32LE(rows.length, 0)
  const boundary = Buffer.alloc(8, 0xbb)
  const varChunks: Buffer[] = []
  let varOffset = 8
  const appendStr = (s: string): number => {
    const off = varOffset
    const enc = Buffer.from(`${s}\0`, 'utf16le')
    varChunks.push(enc)
    varOffset += enc.length
    return off
  }
  rows.forEach(([a, b], i) => {
    const base = 4 + i * rowLen
    fixed.writeUInt32LE(appendStr(a), base)
    fixed.writeUInt32LE(appendStr(b), base + 8)
  })
  return Buffer.concat([fixed, boundary, ...varChunks])
}

describe('datc64 schema-reader', () => {
  it('shared/data/dat-schema.json 包含全部核心表并可按列名解析', () => {
    expect(resolveDatColumn(SCHEMA, 'EndgameMaps', 'MapPin')).toEqual({ offset: 60, type: 'foreignrow' })
    expect(resolveDatColumn(SCHEMA, 'EndgameMaps', 'Rumour')).toEqual({ offset: 227, type: 'string', localized: true })
    expect(resolveDatColumn(SCHEMA, 'CurrencyExchangeCategories', 'Name')).toEqual({ offset: 8, type: 'string', localized: true })
    expect(() => resolveDatColumn(SCHEMA, 'UnknownTable', 'Id')).toThrow(/缺少表定义/)
  })

  it('PoE2 64 位列宽与社区 schema 偏移计算正确', () => {
    expect(datColWidth('bool')).toBe(1)
    expect(datColWidth('i32')).toBe(4)
    expect(datColWidth('string')).toBe(8)
    expect(datColWidth('foreignrow')).toBe(16)
    expect(datColWidth('i32', true)).toBe(16)

    const calc = computeCommunityOffsets({
      name: 'TestTable',
      columns: [
        { name: 'Id', type: 'string' },
        { name: 'Flag', type: 'bool' },
        { name: 'Count', type: 'i32' },
        { name: 'Ref', type: 'foreignrow' },
        { name: 'Tags', type: 'foreignrow', array: true }
      ]
    })
    expect(calc.columns.Id.offset).toBe(0)
    expect(calc.columns.Flag.offset).toBe(8)
    expect(calc.columns.Count.offset).toBe(9)
    expect(calc.columns.Ref.offset).toBe(13)
    expect(calc.columns.Tags.offset).toBe(29)
    expect(calc.rowLen).toBe(45)
  })

  it('金丝雀校验：合法表与命中锚点通过，列偏移漂移或缺失锚点立即拦截', () => {
    const mockSchema: DatSchemaFile = {
      schemaVersion: 1,
      gameVersion: '0.5.5',
      tables: {
        CurrencyExchangeCategories: {
          path: 'data/balance/currencyexchangecategories.datc64',
          minRows: 2,
          canary: { stringCol: 'Id', anchors: ['Currency'] },
          columns: {
            Id: { offset: 0, type: 'string' },
            Name: { offset: 8, type: 'string', localized: true }
          }
        }
      }
    }
    const okTable = parseDat(buildMockDat([['Currency', '通貨'], ['Essences', '精髓']]))
    expect(validateDatTableCanary('CurrencyExchangeCategories', okTable, mockSchema)).toEqual({ ok: true })

    // 模拟大版本改表导致锚点缺失
    const badAnchor = parseDat(buildMockDat([['OtherA', 'A'], ['OtherB', 'B']]))
    const resAnchor = validateDatTableCanary('CurrencyExchangeCategories', badAnchor, mockSchema)
    expect(resAnchor.ok).toBe(false)
    expect(resAnchor.reason).toContain('未命中预期锚点')

    // 模拟列偏移漂移越界（rowLen=16 但 schema 认为 Name 在 offset 24）
    const shiftedSchema: DatSchemaFile = {
      ...mockSchema,
      tables: {
        CurrencyExchangeCategories: {
          ...mockSchema.tables.CurrencyExchangeCategories,
          columns: { Id: { offset: 0, type: 'string' }, Name: { offset: 24, type: 'string' } }
        }
      }
    }
    const resShift = validateDatTableCanary('CurrencyExchangeCategories', okTable, shiftedSchema)
    expect(resShift.ok).toBe(false)
    expect(resShift.reason).toContain('超出实际 rowLen')
  })
})
