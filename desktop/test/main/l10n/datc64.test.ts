/**
 * datc64 解析 / 重写 roundtrip 单测。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  parseDat,
  readCellString,
  readColumn,
  readInt32,
  readForeignRowArray,
  rewriteCells,
  type StringColumn
} from '../../../src/main/l10n/datc64'
import { buildDat } from './fixtures/build-dat'

const NAME: StringColumn = { name: 'Name', offset: 0 }
const SECOND: StringColumn = { name: 'Second', offset: 8 }

describe('datc64 parse', () => {
  it('推导 rowCount / rowLen / 变长区基准，正确读回字符串', () => {
    const buf = buildDat(3, 16, [
      { offset: 0, values: ['野蠻之', '摔角手之', '乳白色的'] },
      { offset: 8, values: ['A', 'B', 'C'] }
    ])
    const t = parseDat(buf)
    expect(t.rowCount).toBe(3)
    expect(t.rowLen).toBe(16)
    expect(readColumn(t, NAME)).toEqual(['野蠻之', '摔角手之', '乳白色的'])
    expect(readColumn(t, SECOND)).toEqual(['A', 'B', 'C'])
  })

  it('rowCount=0 表可解析', () => {
    const buf = buildDat(0, 0, [])
    const t = parseDat(buf)
    expect(t.rowCount).toBe(0)
  })
})

describe('datc64 rewrite roundtrip', () => {
  it('改一个值 → 重解析该值生效，其余字符串不变', () => {
    const buf = buildDat(4, 16, [
      { offset: 0, values: ['甲', '乙', '丙', '丁'] },
      { offset: 8, values: ['x', 'y', 'z', 'w'] }
    ])
    const t = parseDat(buf)
    const out = rewriteCells(t, [{ row: 1, col: NAME, newValue: '改后的很长的一个新值' }])
    const t2 = parseDat(out)
    expect(readColumn(t2, NAME)).toEqual(['甲', '改后的很长的一个新值', '丙', '丁'])
    // 另一列完全不受影响
    expect(readColumn(t2, SECOND)).toEqual(['x', 'y', 'z', 'w'])
  })

  it('append-only：固定区行数/行宽与分界位置不变，原变长区字节保留为前缀', () => {
    const buf = buildDat(3, 16, [{ offset: 0, values: ['一', '二', '三'] }])
    const t = parseDat(buf)
    const out = rewriteCells(t, [{ row: 0, col: NAME, newValue: '一改' }])
    const t2 = parseDat(out)
    expect(t2.rowCount).toBe(t.rowCount)
    expect(t2.rowLen).toBe(t.rowLen)
    expect(t2.varBase).toBe(t.varBase) // 分界位置不变（append-only）
    // 原文件整体是新文件的前缀（仅在尾部追加了新串）
    expect(out.subarray(0, buf.length - 0).length).toBeGreaterThanOrEqual(buf.length)
    // 固定区 + 分界 + 原变长区 = 原 buffer；新内容只在其后。
    expect(out.subarray(t.varBase, buf.length)).toEqual(buf.subarray(t.varBase))
  })

  it('多行改同值 → 追加区去重（同串复用一个偏移）', () => {
    const buf = buildDat(3, 16, [{ offset: 0, values: ['a', 'b', 'c'] }])
    const t = parseDat(buf)
    const out = rewriteCells(t, [
      { row: 0, col: NAME, newValue: '同一个新值' },
      { row: 2, col: NAME, newValue: '同一个新值' }
    ])
    const t2 = parseDat(out)
    // 两行读到相同内容
    expect(readCellString(t2, 0, NAME)).toBe('同一个新值')
    expect(readCellString(t2, 2, NAME)).toBe('同一个新值')
    // 去重：追加量 = 一份 "同一个新值"(6 字符*2 + 2 结尾) = 14 字节
    const appended = out.length - buf.length
    expect(appended).toBe('同一个新值'.length * 2 + 2)
  })

  it('替换值等于原值 → 跳过，不追加不改偏移（字节完全一致）', () => {
    const buf = buildDat(2, 16, [{ offset: 0, values: ['原', '值'] }])
    const t = parseDat(buf)
    const out = rewriteCells(t, [{ row: 0, col: NAME, newValue: '原' }])
    expect(out).toEqual(buf)
  })
})

describe('datc64 数值 / foreignrow 数组读取', () => {
  it('读 i32 数值列', () => {
    const buf = buildDat(
      3,
      16,
      [{ offset: 0, values: ['a', 'b', 'c'] }],
      [{ offset: 8, values: [1, 11, 46] }]
    )
    const t = parseDat(buf)
    expect([0, 1, 2].map((r) => readInt32(t, r, 8))).toEqual([1, 11, 46])
  })

  it('读 foreignrow 数组（count/offset 头 + 16 字节元素）', () => {
    // 手工构造：一行，col@0 为 array 头（count=2, varOffset=8），元素在偏移 8/24。
    const rowLen = 16
    const fixed = Buffer.alloc(4 + rowLen)
    fixed.writeUInt32LE(1, 0)
    // count=2
    fixed.writeUInt32LE(2, 4 + 0)
    // varOffset=8
    fixed.writeUInt32LE(8, 4 + 8)
    const boundary = Buffer.from([0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb])
    // 变长区从偏移 8（=分界后首字节）起：两个 foreignrow 元素（rowId=147/0）。
    // varr[0] 对应偏移 8。
    const varr = Buffer.alloc(32)
    varr.writeUInt32LE(147, 0) // 元素0 rowId lo（偏移 8）
    varr.writeUInt32LE(0, 16) // 元素1 rowId lo（偏移 24）
    const buf = Buffer.concat([fixed, boundary, varr])
    const t = parseDat(buf)
    expect(readForeignRowArray(t, 0, 0)).toEqual([147, 0])
  })
})
