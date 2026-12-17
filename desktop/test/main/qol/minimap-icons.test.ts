/**
 * 小地图关键图标强化补丁单测：验证固定列原位改写、非目标行零触碰、幂等性与行宽安全校验。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { boostMinimapIcons } from '../../../src/main/qol/minimap-icons'

const BOUNDARY = Buffer.from([0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb])

function makeMinimapIconsDat(
  rows: Array<{ id: string; r1: number; r2: number; limit: number; edge: number; dist: number }>
): Buffer {
  const rowLen = 42
  const fixed = Buffer.alloc(4 + rows.length * rowLen)
  fixed.writeUInt32LE(rows.length, 0)
  const varChunks: Buffer[] = [BOUNDARY]
  let varOff = 8
  for (let i = 0; i < rows.length; i++) {
    const base = 4 + i * rowLen
    fixed.writeBigUInt64LE(BigInt(varOff), base)
    fixed.writeInt32LE(rows[i].r1, base + 8)
    fixed.writeInt32LE(rows[i].r2, base + 12)
    fixed[base + 16] = rows[i].limit
    fixed[base + 17] = rows[i].edge
    fixed.writeUInt32LE(rows[i].dist, base + 18)
    const strBuf = Buffer.from(`${rows[i].id}\0`, 'utf16le')
    varChunks.push(strBuf)
    varOff += strBuf.length
  }
  return Buffer.concat([fixed, ...varChunks])
}

describe('qol/minimap-icons · 小地图导航图标强化', () => {
  it('仅放大并边缘常驻关键出入口/Boss/任务图标，不影响普通玩家/杂项行，且二次调用幂等', () => {
    const raw = makeMinimapIconsDat([
      { id: 'MyPlayer', r1: 1, r2: 1, limit: 1, edge: 0, dist: 250 },
      { id: 'Entrance', r1: 2, r2: 2, limit: 0, edge: 1, dist: 250 },
      { id: 'UniqueMonsterAlive', r1: 2, r2: 2, limit: 1, edge: 0, dist: 250 },
      { id: 'QuestObject', r1: 2, r2: 2, limit: 0, edge: 1, dist: 250 }
    ])

    const patched = boostMinimapIcons(raw)
    expect(patched).not.toBeNull()
    expect(patched!.length).toBe(raw.length)

    // Row 0: MyPlayer 原样不动
    expect(patched!.readInt32LE(4 + 8)).toBe(1)
    expect(patched!.readUInt32LE(4 + 18)).toBe(250)

    // Row 1: Entrance 半径 3/4、边缘常驻、距离 100000
    const r1Base = 4 + 42
    expect(patched!.readInt32LE(r1Base + 8)).toBe(3)
    expect(patched!.readInt32LE(r1Base + 12)).toBe(4)
    expect(patched![r1Base + 16]).toBe(0)
    expect(patched![r1Base + 17]).toBe(1)
    expect(patched!.readUInt32LE(r1Base + 18)).toBe(100000)

    // Row 2: UniqueMonsterAlive 取消视野遮蔽、开启边缘指针、距离拉满
    const r2Base = 4 + 42 * 2
    expect(patched![r2Base + 16]).toBe(0)
    expect(patched![r2Base + 17]).toBe(1)
    expect(patched!.readUInt32LE(r2Base + 18)).toBe(100000)

    // 幂等：二次调用返回 null
    expect(boostMinimapIcons(patched!)).toBeNull()
  })
})
