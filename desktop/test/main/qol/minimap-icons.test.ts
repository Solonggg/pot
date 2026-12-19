/**
 * 小地图关键图标强化补丁与 player.dds 原位重绘单测：
 *   - 覆盖 PoE2 1.0 出入口 / 传送点检查点 / 25 项永久奖励 / 章节 Boss / 玩法地标分类；
 *   - 排除普通玩家、杂项及 Inactive/Dead/Done 失活行；
 *   - 验证固定列原位改写（4/5 半径、lim=0、edge=1、dist=100000）、幂等性与图集原位块补丁。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  boostMinimapIcons,
  boostMinimapIconsWithAtlas,
  classifyMinimapIcon,
  TARGET_DISPLAY_DISTANCE,
  TARGET_LARGEMAP_RADIUS,
  TARGET_MINIMAP_RADIUS
} from '../../../src/main/qol/minimap-icons'
import { MINIMAP_ATLAS_COLS, patchMinimapIconAtlas } from '../../../src/main/qol/minimap-atlas'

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

/** 构造最小合法 DX10 BC7 图集（896×128，14×2 格 64×64，5 级 mip）。 */
function makeSyntheticPlayerAtlas(): Buffer {
  const w = MINIMAP_ATLAS_COLS * 64 // 896
  const h = 128 // 2 rows of 64
  const mipCount = 5
  const hdr = Buffer.alloc(148)
  hdr.write('DDS ', 0, 4, 'ascii')
  hdr.writeUInt32LE(124, 4)
  hdr.writeUInt32LE(0x21007, 8)
  hdr.writeUInt32LE(h, 12)
  hdr.writeUInt32LE(w, 16)
  hdr.writeUInt32LE(1, 24)
  hdr.writeUInt32LE(mipCount, 28)
  hdr.writeUInt32LE(32, 76)
  hdr.writeUInt32LE(4, 80)
  hdr.write('DX10', 84, 4, 'ascii')
  hdr.writeUInt32LE(0x401008, 108)
  hdr.writeUInt32LE(98, 128) // BC7
  hdr.writeUInt32LE(3, 132)
  hdr.writeUInt32LE(1, 140)

  let bytes = 0
  let cw = w
  let ch = h
  for (let m = 0; m < mipCount; m++) {
    bytes += Math.ceil(cw / 4) * Math.ceil(ch / 4) * 16
    cw = Math.max(1, Math.floor(cw / 2))
    ch = Math.max(1, Math.floor(ch / 2))
  }
  return Buffer.concat([hdr, Buffer.alloc(bytes)])
}

describe('qol/minimap-icons · PoE2 1.0 图标分类与数值强化', () => {
  it('准确区分出入口/传送检查点/永久奖励/首领/地标，并忽略普通杂项与失活后缀', () => {
    expect(classifyMinimapIcon('Entrance')).toBe('exit')
    expect(classifyMinimapIcon('G6_1_OrianaEntranceActive')).toBe('exit')
    expect(classifyMinimapIcon('Waypoint')).toBe('waypoint')
    expect(classifyMinimapIcon('Checkpoint')).toBe('waypoint')
    expect(classifyMinimapIcon('CroneActive')).toBe('reward')
    expect(classifyMinimapIcon('G5_3_1_WaterwheelActive')).toBe('reward')
    // 与异界地图/征服者城堡共用的首领房图标统一归为 boss，避免异界误标为永久属性点
    expect(classifyMinimapIcon('IsleOfKinBossActive')).toBe('boss')
    expect(classifyMinimapIcon('G5_4_BossActive')).toBe('boss')
    expect(classifyMinimapIcon('G5_6_BossActive')).toBe('boss')
    expect(classifyMinimapIcon('G5_8_2_BossActive')).toBe('boss')
    expect(classifyMinimapIcon('G6_5_BossActive')).toBe('boss')
    expect(classifyMinimapIcon('MillerActive')).toBe('boss')
    expect(classifyMinimapIcon('G6_4_BossActive')).toBe('boss')
    expect(classifyMinimapIcon('Portal')).toBe('landmark')
    expect(classifyMinimapIcon('ShrineActive')).toBe('landmark')
    expect(classifyMinimapIcon('MyPlayer')).toBeNull()
    expect(classifyMinimapIcon('CroneInactive')).toBeNull()
    expect(classifyMinimapIcon('G5_8_2_BossDead')).toBeNull()
  })

  it('放大并边缘常驻关键图标、返回精确图集重绘清单、不影响普通行且二次调用幂等', () => {
    const raw = makeMinimapIconsDat([
      { id: 'MyPlayer', r1: 1, r2: 1, limit: 1, edge: 0, dist: 250 },
      { id: 'Entrance', r1: 2, r2: 2, limit: 0, edge: 1, dist: 250 },
      { id: 'Checkpoint', r1: 2, r2: 2, limit: 0, edge: 0, dist: 250 },
      { id: 'CroneActive', r1: 2, r2: 2, limit: 0, edge: 0, dist: 400 },
      { id: 'UniqueMonsterAlive', r1: 2, r2: 2, limit: 1, edge: 0, dist: 250 },
      { id: 'QuestObject', r1: 2, r2: 2, limit: 0, edge: 1, dist: 250 },
      { id: 'CroneInactive', r1: 2, r2: 2, limit: 0, edge: 0, dist: 250 }
    ])

    const res = boostMinimapIconsWithAtlas(raw)
    expect(res.dat).not.toBeNull()
    expect(res.dat!.length).toBe(raw.length)
    expect(res.boostedCount).toBe(5)
    expect(res.atlasPatches).toEqual([
      { rowIndex: 1, style: 'exit' },
      { rowIndex: 2, style: 'waypoint' },
      { rowIndex: 3, style: 'reward' },
      { rowIndex: 4, style: 'boss' }
    ])

    // Row 0: MyPlayer 与 Row 6: CroneInactive 原样不动
    expect(res.dat!.readInt32LE(4 + 8)).toBe(1)
    expect(res.dat!.readUInt32LE(4 + 42 * 6 + 18)).toBe(250)

    // Row 1: Entrance 半径 4/5、边缘常驻、距离 100000
    const r1Base = 4 + 42
    expect(res.dat!.readInt32LE(r1Base + 8)).toBe(TARGET_MINIMAP_RADIUS)
    expect(res.dat!.readInt32LE(r1Base + 12)).toBe(TARGET_LARGEMAP_RADIUS)
    expect(res.dat![r1Base + 16]).toBe(0)
    expect(res.dat![r1Base + 17]).toBe(1)
    expect(res.dat!.readUInt32LE(r1Base + 18)).toBe(TARGET_DISPLAY_DISTANCE)

    // 幂等：二次调用返回 null
    expect(boostMinimapIcons(res.dat!)).toBeNull()
  })

  it('patchMinimapIconAtlas 仅改写命中格子、保持总字节数不变且未命中格子零变更', () => {
    const atlas = makeSyntheticPlayerAtlas()
    const patched = patchMinimapIconAtlas(atlas, [
      { rowIndex: 18, style: 'exit' }, // row 1, col 4
      { rowIndex: 9, style: 'waypoint' } // row 0, col 9
    ])
    expect(patched).not.toBeNull()
    expect(patched!.length).toBe(atlas.length)
    // 格子 0 (row 0, col 0) 的首块（offset 148）未被触碰（仍全 0）
    expect(patched!.subarray(148, 148 + 16).every((b) => b === 0)).toBe(true)
    // 格子 9 (row 0, col 9) 的块非全 0（已写入 BC7 数据）
    const cell9Start = 148 + 9 * 16 * 16
    expect(patched!.subarray(cell9Start, cell9Start + 256).some((b) => b !== 0)).toBe(true)
  })
})
