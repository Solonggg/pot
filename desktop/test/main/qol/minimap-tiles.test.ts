/**
 * 方案 C 未探索区小地图预烘焙图集（`minimap/*.mtp` + 共用 BC3 图标图集）单测：
 *   - `.mtp` 解析/序列化往返字节级精确对齐 EOF；
 *   - `patchMtpForTargets` 追加 `atlasIdx = 1` 且仅改目标 `.tdt`，保持原 `width` 与 `heightCells` 约束，非目标瓦片零改动；
 *   - `buildMinimapIconAtlasDds` 1024×1024 DX10 BC3 sRGB (dxgi=78, mips=1) 头部与 4 象限纯哨兵色块校验；
 *   - `buildUnexploredTileHighlights` 端到端产出校验。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  buildUnexploredTileHighlights,
  MINIMAP_ICON_ATLAS_PATH,
  MINIMAP_ICON_ATLAS_REF,
  POC_MINIMAP_TILE_TARGETS
} from '../../../src/main/qol/minimap-tiles'
import {
  buildMinimapIconAtlasDds,
  MINIMAP_ATLAS_QUADRANTS,
  MINIMAP_ICON_ATLAS_SIZE,
  parseMtp,
  patchMtpForTargets,
  serializeMtp
} from '../../../src/main/qol/mtp-atlas'
import type { QolPlanIO } from '../../../src/main/qol/plan'

function buildSampleMtp(): Buffer {
  return serializeMtp({
    version: 1,
    atlases: ['Minimap/Metadata_Terrain_Woods_Features_Cairns.dds'],
    records: [
      {
        tdtPath: 'Metadata/Terrain/Woods/Features_Cairns/CairnBrecon.tdt',
        rot: 0,
        width: 117,
        heightCells: 3,
        x0: 1858,
        y0: 463,
        y1: 583,
        x1: 1975,
        atlasIdx: 0
      },
      {
        tdtPath: 'Metadata/Terrain/Woods/Features_Cairns/CairnBrecon.tdt',
        rot: 1,
        width: 117,
        heightCells: 3,
        x0: 1454,
        y0: 673,
        y1: 793,
        x1: 1571,
        atlasIdx: 0
      },
      {
        tdtPath: 'Metadata/Terrain/Woods/Features_Cairns/GrassHole_01.tdt',
        rot: 0,
        width: 100,
        heightCells: 3,
        x0: 1811,
        y0: 673,
        y1: 793,
        x1: 1911,
        atlasIdx: 0
      }
    ]
  })
}

describe('qol/mtp-atlas · .mtp 编解码与多页图集补丁', () => {
  it('parseMtp / serializeMtp 往返字节完全一致并精确对齐 EOF', () => {
    const raw = buildSampleMtp()
    const parsed = parseMtp(raw)
    expect(parsed.version).toBe(1)
    expect(parsed.atlases).toEqual(['Minimap/Metadata_Terrain_Woods_Features_Cairns.dds'])
    expect(parsed.records).toHaveLength(3)
    expect(serializeMtp(parsed).equals(raw)).toBe(true)
  })

  it('patchMtpForTargets 仅重定向目标 .tdt 到 atlasIdx=1，保持 x1-x0===width 且非目标瓦片零改动', () => {
    const raw = buildSampleMtp()
    const roles = new Map([['metadata/terrain/woods/features_cairns/cairnbrecon.tdt', 'reward' as const]])
    const res = patchMtpForTargets(raw, MINIMAP_ICON_ATLAS_REF, roles)
    expect(res.matchedRecords).toBe(2)
    expect(res.matchedTdts).toEqual(['metadata/terrain/woods/features_cairns/cairnbrecon.tdt'])

    const out = parseMtp(res.mtpBytes)
    expect(out.atlases).toEqual([
      'Minimap/Metadata_Terrain_Woods_Features_Cairns.dds',
      MINIMAP_ICON_ATLAS_REF
    ])
    // 2 条 CairnBrecon 重定向到 reward 象限 [512..1024, 0..512]
    for (const r of out.records.slice(0, 2)) {
      expect(r.atlasIdx).toBe(1)
      expect(r.x1 - r.x0).toBe(r.width)
      expect(r.y1 - r.y0).toBe(r.heightCells * 40)
      expect(r.x0).toBeGreaterThanOrEqual(512)
      expect(r.x1).toBeLessThanOrEqual(1024)
      expect(r.y0).toBeGreaterThanOrEqual(0)
      expect(r.y1).toBeLessThanOrEqual(512)
    }
    // GrassHole_01 保持原样
    const untouched = out.records[2]
    expect(untouched.atlasIdx).toBe(0)
    expect([untouched.x0, untouched.y0, untouched.x1, untouched.y1]).toEqual([1811, 673, 1911, 793])
  })

  it('buildMinimapIconAtlasDds 生成 1024×1024 DX10 BC3 sRGB(dxgi=78, mips=1) 且 4 象限中心含精确哨兵色', () => {
    const dds = buildMinimapIconAtlasDds()
    expect(dds.length).toBe(148 + MINIMAP_ICON_ATLAS_SIZE * MINIMAP_ICON_ATLAS_SIZE)
    expect(dds.toString('ascii', 0, 4)).toBe('DDS ')
    expect(dds.readUInt32LE(8)).toBe(0xa1007)
    expect(dds.readUInt32LE(12)).toBe(1024)
    expect(dds.readUInt32LE(16)).toBe(1024)
    expect(dds.readUInt32LE(28)).toBe(1) // single mip
    expect(dds.toString('ascii', 84, 88)).toBe('DX10')
    expect(dds.readUInt32LE(108)).toBe(0x1000)
    expect(dds.readUInt32LE(128)).toBe(78) // DXGI_FORMAT_BC3_UNORM_SRGB

    // 左上角空块须与 GGG 原生全透明块完全一致
    expect(dds.subarray(148, 164).toString('hex')).toBe('ff004992244992240000000000000000')

    // 4 个象限中心块须包含精确纯饱和哨兵 RGB565
    const expected565 = {
      exit: 0x07e0,
      reward: 0xffe0,
      boss: 0xf81f,
      waypoint: 0x07ff
    } as const
    const blocksPerRow = MINIMAP_ICON_ATLAS_SIZE / 4
    for (const role of ['exit', 'reward', 'boss', 'waypoint'] as const) {
      const { qx, qy } = MINIMAP_ATLAS_QUADRANTS[role]
      const bx = (qx + 256) / 4
      const by = (qy + 256) / 4
      const off = 148 + (by * blocksPerRow + bx) * 16
      expect(dds.readUInt16LE(off + 8)).toBe(expected565[role])
      expect(dds[off]).toBe(255) // a0=255
    }
  })
})

describe('qol/minimap-tiles · 目标表与端到端产出', () => {
  it('先行验证目标表覆盖皆伐/猎场/泥泞巢穴共 22 条不重复 .tdt，涵盖 4 类角色', () => {
    expect(POC_MINIMAP_TILE_TARGETS).toHaveLength(22)
    expect(new Set(POC_MINIMAP_TILE_TARGETS.map((t) => t.tdtPath.toLowerCase())).size).toBe(22)
    expect(new Set(POC_MINIMAP_TILE_TARGETS.map((t) => t.role))).toEqual(
      new Set(['exit', 'reward', 'boss', 'waypoint'])
    )
  })

  it('buildUnexploredTileHighlights 产出 .mtp replacements 与 1 张共用 BC3 图标图集 addition', async () => {
    const sample = buildSampleMtp()
    const mtpPath = 'minimap/metadata_terrain_woods_features_cairns.mtp'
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
      readFile: (f) => (f === `vfs:${mtpPath}` ? sample : written.get(f)!),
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
    expect(res.stats).toEqual({ targetsMatched: 1, targetsTotal: 1, mtpPatched: 1 })
    expect(res.replacements.map((r) => r.path)).toEqual([mtpPath])
    expect(res.additions.map((a) => a.path)).toEqual([MINIMAP_ICON_ATLAS_PATH])
  })
})
