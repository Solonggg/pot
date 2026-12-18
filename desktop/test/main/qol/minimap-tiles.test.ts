/**
 * 方案 C 未探索区小地图预烘焙图集原位叠画（`_.index.high.bin` BC3 图集）单测：
 *   - `.mtp` 解析/序列化往返字节级精确对齐 EOF；
 *   - `stampIconsIntoBc3Atlas` 在原版 DX10 BC3 sRGB (`dxgi=78`) 图集上原位叠画 4 类哨兵徽标，
 *     仅改目标像素框中心 4×4 块、非目标区域逐字节原样保留且文件长度不变；
 *   - `buildUnexploredTileHighlights` 端到端产出 `auxIndexes`（`_.index.high.bin` / `PotHighQ`）。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  buildUnexploredTileHighlights,
  POC_MINIMAP_TILE_TARGETS
} from '../../../src/main/qol/minimap-tiles'
import {
  decodeBc3Block,
  MINIMAP_ROLE_SENTINEL_RGB,
  parseMtp,
  serializeMtp,
  stampIconsIntoBc3Atlas
} from '../../../src/main/qol/mtp-atlas'
import type { QolPlanIO } from '../../../src/main/qol/plan'

/** 构造最小合法 DX10 BC3 sRGB (`dxgi=78`, single mip) 预烘焙小地图图集用于单元测试。 */
function buildSyntheticBc3Atlas(width: number, height: number): Buffer {
  const hdr = Buffer.alloc(148)
  hdr.write('DDS ', 0, 4, 'ascii')
  hdr.writeUInt32LE(124, 4)
  hdr.writeUInt32LE(0xa1007, 8)
  hdr.writeUInt32LE(height, 12)
  hdr.writeUInt32LE(width, 16)
  hdr.writeUInt32LE(width * height, 20)
  hdr.writeUInt32LE(1, 24)
  hdr.writeUInt32LE(1, 28)
  hdr.writeUInt32LE(32, 76)
  hdr.writeUInt32LE(4, 80)
  hdr.write('DX10', 84, 4, 'ascii')
  hdr.writeUInt32LE(0x1000, 108)
  hdr.writeUInt32LE(78, 128) // DXGI_FORMAT_BC3_UNORM_SRGB
  hdr.writeUInt32LE(3, 132)
  hdr.writeUInt32LE(1, 140)
  const payload = Buffer.alloc((width / 4) * (height / 4) * 16)
  // 填充 GGG 原生透明空块
  const empty = Buffer.from('ff004992244992240000000000000000', 'hex')
  for (let o = 0; o < payload.length; o += 16) empty.copy(payload, o)
  return Buffer.concat([hdr, payload])
}

function buildSampleMtp(): Buffer {
  return serializeMtp({
    version: 1,
    atlases: ['Minimap/Metadata_Terrain_Woods_Features_Cairns.dds'],
    records: [
      {
        tdtPath: 'Metadata/Terrain/Woods/Features_Cairns/CairnBrecon.tdt',
        rot: 0,
        width: 120,
        heightCells: 3,
        x0: 8,
        y0: 8,
        y1: 128,
        x1: 128,
        atlasIdx: 0
      },
      {
        tdtPath: 'Metadata/Terrain/Woods/Features_Cairns/GrassHole_01.tdt',
        rot: 0,
        width: 100,
        heightCells: 3,
        x0: 140,
        y0: 8,
        y1: 128,
        x1: 240,
        atlasIdx: 0
      }
    ]
  })
}

describe('qol/mtp-atlas · .mtp 解析与 BC3 原位徽标叠画', () => {
  it('parseMtp / serializeMtp 往返字节完全一致并精确对齐 EOF', () => {
    const raw = buildSampleMtp()
    const parsed = parseMtp(raw)
    expect(parsed.version).toBe(1)
    expect(parsed.atlases).toEqual(['Minimap/Metadata_Terrain_Woods_Features_Cairns.dds'])
    expect(parsed.records).toHaveLength(2)
    expect(serializeMtp(parsed).equals(raw)).toBe(true)
  })

  it('stampIconsIntoBc3Atlas 保持图集长度与外部像素块零改动，并在 4 类角色中心写入精确纯哨兵色', () => {
    const base = buildSyntheticBc3Atlas(512, 256)
    const roles = ['exit', 'reward', 'boss', 'waypoint'] as const
    const stamps = roles.map((role, i) => ({
      x0: i * 128 + 4,
      y0: 4,
      x1: (i + 1) * 128 - 4,
      y1: 124,
      role
    }))
    const out = stampIconsIntoBc3Atlas(base, stamps)
    expect(out.length).toBe(base.length)
    // 下半区 (y=128..255) 完全无徽标，须与原图逐字节一致
    const halfOff = 148 + (512 / 4) * (128 / 4) * 16
    expect(out.subarray(halfOff).equals(base.subarray(halfOff))).toBe(true)

    // 校验 4 个角色中心块解码出的 RGBA 精确等于纯哨兵色 + 不透明 alpha=255
    const blocksX = 512 / 4
    roles.forEach((role, i) => {
      const cx = i * 128 + 64
      const cy = 64
      const off = 148 + (Math.floor(cy / 4) * blocksX + Math.floor(cx / 4)) * 16
      const px = decodeBc3Block(out, off)
      const [sr, sg, sb] = MINIMAP_ROLE_SENTINEL_RGB[role]
      expect([px[0], px[1], px[2], px[3]]).toEqual([sr, sg, sb, 255])
    })
  })
})

describe('qol/minimap-tiles · 目标表与端到端 HighQ 副索引产出', () => {
  it('先行验证目标表覆盖皆伐/猎场/泥泞巢穴共 22 条不重复 .tdt，涵盖 4 类角色', () => {
    expect(POC_MINIMAP_TILE_TARGETS).toHaveLength(22)
    expect(new Set(POC_MINIMAP_TILE_TARGETS.map((t) => t.tdtPath.toLowerCase())).size).toBe(22)
    expect(new Set(POC_MINIMAP_TILE_TARGETS.map((t) => t.role))).toEqual(
      new Set(['exit', 'reward', 'boss', 'waypoint'])
    )
  })

  it('buildUnexploredTileHighlights 零改动主索引，产出 _.index.high.bin 副索引 BC3 图集替换', async () => {
    const sampleMtp = buildSampleMtp()
    const sampleDds = buildSyntheticBc3Atlas(256, 256)
    const mtpPath = 'minimap/metadata_terrain_woods_features_cairns.mtp'
    const ddsPath = 'minimap/metadata_terrain_woods_features_cairns.dds'
    const written = new Map<string, Buffer>()
    const io: QolPlanIO = {
      async list() {
        return [mtpPath]
      },
      async extract(paths) {
        const res: Record<string, string> = {}
        for (const p of paths) if (p === mtpPath) res[p] = `vfs:${p}`
        return res
      },
      async extractAux(indexName, paths) {
        if (indexName !== '_.index.high.bin') return {}
        const res: Record<string, string> = {}
        for (const p of paths) if (p === ddsPath) res[p] = `aux:${p}`
        return res
      },
      readFile: (f) => {
        if (f === `vfs:${mtpPath}`) return sampleMtp
        if (f === `aux:${ddsPath}`) return sampleDds
        return written.get(f)!
      },
      writeTemp: (name, data) => {
        written.set(`tmp:${name}`, data)
        return `tmp:${name}`
      }
    }

    const res = await buildUnexploredTileHighlights(io, [
      {
        mtpPath,
        tdtPath: 'Metadata/Terrain/Woods/Features_Cairns/CairnBrecon.tdt',
        role: 'reward',
        zone: 'G1_11',
        label: '鸦铃石冢'
      }
    ])
    expect(res.replacements).toHaveLength(0)
    expect(res.additions).toHaveLength(0)
    expect(res.auxIndexes).toHaveLength(1)
    expect(res.auxIndexes[0].indexName).toBe('_.index.high.bin')
    expect(res.auxIndexes[0].bundleName).toBe('PotHighQ')
    expect(res.auxIndexes[0].replacements.map((r) => r.path)).toEqual([ddsPath])
    expect(res.stats).toEqual({ targetsMatched: 1, targetsTotal: 1, atlasesPatched: 1 })
  })
})
