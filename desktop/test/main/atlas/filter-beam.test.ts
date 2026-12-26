import { describe, expect, it } from 'vitest'
import { buildFilterBeamMesh, FILTER_BEAM_HEIGHT } from '@main/atlas/filter-beam'

const positions = 92 + 15 * 2
function fixture(): Buffer {
  const names = Buffer.from([
    'EGM_MapPin01Shape', '', 'MapPinBase07_04Shape',
    'loftedSurfaceShape7', 'loftedSurfaceShape8', 'loftedSurfaceShape9'
  ].join('\0'), 'utf16le')
  const src = Buffer.alloc(positions + 15 * 24 + 52)
  src[0] = 9
  src.writeUInt32LE(5, 1)
  src.write('DOLm', 31)
  src[37] = 1
  src.writeUInt16LE(5, 38)
  src.writeUInt32LE(5, 44)
  src.writeUInt32LE(15, 48)
  for (let i = 0; i < 5; i++) {
    src.writeUInt32LE(i * 3, 52 + 8 * i)
    src.writeUInt32LE(3, 56 + 8 * i)
  }
  for (let i = 0; i < 15; i++) {
    src.writeUInt16LE(i, 92 + 2 * i)
    src.writeFloatLE(50, positions + i * 24)
    src.writeFloatLE(i % 3 ? 0 : -4474, positions + i * 24 + 8)
  }
  return Buffer.concat([src, names])
}

describe('异界光柱模型', () => {
  it('保留图钉底座、索引和原文件，光柱缩短且顶部渐细', () => {
    const src = fixture()
    const result = buildFilterBeamMesh(src)
    expect(src.equals(fixture())).toBe(true)
    expect(result.subarray(0, positions + 6 * 24)).toEqual(src.subarray(0, positions + 6 * 24))
    for (const v of [6, 9, 12]) {
      const tip = positions + v * 24
      expect(result.readFloatLE(tip)).toBeGreaterThan(0)
      expect(result.readFloatLE(tip)).toBeLessThan(result.readFloatLE(tip + 24) / 10)
      expect(result.readFloatLE(tip + 8)).toBeGreaterThanOrEqual(-FILTER_BEAM_HEIGHT)
      expect(result.readFloatLE(tip + 32)).toBe(0)
    }
    const [halo, core, inner] = [7, 10, 13].map((v) => result.readFloatLE(positions + v * 24))
    expect(halo).toBeGreaterThan(core)
    expect(core).toBeGreaterThan(inner)
    expect(core).toBe(34)
    expect(result.readFloatLE(positions + 9 * 24 + 8)).toBe(-1840)
  })

  it('拒绝越界索引、跨组共享顶点、未知网格及截断数据', () => {
    for (const idx of [15, 0]) {
      const src = fixture()
      src.writeUInt16LE(idx, 92 + 6 * 2)
      expect(() => buildFilterBeamMesh(src)).toThrow()
    }
    const src = fixture()
    src[0] = 8
    expect(() => buildFilterBeamMesh(src)).toThrow()
    expect(() => buildFilterBeamMesh(fixture().subarray(0, 92))).toThrow()
  })
})
