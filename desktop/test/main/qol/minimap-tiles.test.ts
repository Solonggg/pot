/**
 * 方案 B 未探索区小地图原生 `minimaponly: true` 纯矢量徽标补丁单测：
 *   - 4 套共用 240 B 纯色 `.dds.header`（对标 GGG `map.dds.header`）与 `mapc.mat` 同构材质（总计仅 8 新增文件，零新建目录）；
 *   - 4 类纯矢量徽标网格（exit 方门 / reward 四角星 / boss 准星环 / waypoint 空心菱形）的顶点与双面三角形计数；
 *   - `.tgm` v15 两种注入路径（flags===2 新增独立 DOLm 与 flags===3 既有 DOLm 追加，含 0x23b 白色顶点色）往返解析精确对齐 EOF；
 *   - `.tgt` NormalMaterials 与 SubTileMaterialIndices 同步追加校验；
 *   - `buildUnexploredTileHighlights` 端到端产出校验。
 * author: wangjie
 */
import { createHash } from 'crypto'
import { describe, it, expect } from 'vitest'
import {
  buildMinimapOnlyMat,
  buildSharedMinimapEmblemAssets,
  buildSolidColorDdsHeader,
  buildUnexploredTileHighlights,
  MINIMAP_MARK_MAT_DIR,
  MINIMAP_ROLE_SENTINEL_RGB,
  minimapEmblemPaths,
  POC_MINIMAP_TILE_TARGETS
} from '../../../src/main/qol/minimap-tiles'
import {
  appendMinimapMatToTgt,
  buildEmblemMesh2D,
  injectMinimapQuadIntoTgm,
  parseTgm,
  serializeTgm,
  vertexStrideForFormat
} from '../../../src/main/qol/tgm-quad'
import type { QolPlanIO } from '../../../src/main/qol/plan'

/** 构造最小合法 PoE2 `.tgm` v15 缓冲区用于单元测试（支持 3×3 flags=2 中心、1×1 flags=3 及含顶点色 0x23b）。 */
function buildSyntheticTgm(mode: 'gnd-only-center' | 'single-normal' | 'single-vcol'): Buffer {
  if (mode === 'gnd-only-center') {
    const gndDolm = {
      pre: 1,
      ver: 6,
      u1: 1,
      u2: 0,
      vfmt: 0x230,
      nTris: 18,
      nVerts: 36,
      indicesRaw: Buffer.alloc(18 * 3 * 2),
      verticesRaw: Buffer.alloc(36 * vertexStrideForFormat(0x230)),
      footer: Buffer.alloc(8)
    }
    const subtiles = Array.from({ length: 9 }, (_, i) => ({
      index: i,
      flags: 2,
      bbox: [0, 250, 0, 250, -10, 0] as [number, number, number, number, number, number],
      subUnk: 1,
      normHdr: null,
      gndHdr: { dolmIdx: 0, nShapes: 1, nv: 4, ni: 6, ioff: i * 6, u2: 2, vfmt: 0x230 },
      normShapes: [],
      gndShapesRaw: Buffer.alloc(34)
    }))
    return serializeTgm({ version: 15, sx: 3, sy: 3, subtiles, dolms: [gndDolm] })
  }

  const vfmt = mode === 'single-vcol' ? 0x23b : 0x239
  const normDolm = {
    pre: 0,
    ver: 6,
    u1: 1,
    u2: 0,
    vfmt,
    nTris: 4,
    nVerts: 8,
    indicesRaw: Buffer.alloc(4 * 3 * 2),
    verticesRaw: Buffer.alloc(8 * vertexStrideForFormat(vfmt)),
    footer: Buffer.alloc(8)
  }
  const gndDolm = {
    pre: 1,
    ver: 6,
    u1: 1,
    u2: 0,
    vfmt: 0x230,
    nTris: 2,
    nVerts: 4,
    indicesRaw: Buffer.alloc(2 * 3 * 2),
    verticesRaw: Buffer.alloc(4 * vertexStrideForFormat(0x230)),
    footer: Buffer.alloc(8)
  }
  return serializeTgm({
    version: 15,
    sx: 1,
    sy: 1,
    subtiles: [
      {
        index: 0,
        flags: 3,
        bbox: [0, 250, 0, 250, -14, 0],
        subUnk: 1,
        normHdr: { dolmIdx: 0, nShapes: 1, nv: 8, ni: 12, ioff: 0, u2: 2, vfmt },
        gndHdr: { dolmIdx: 1, nShapes: 1, nv: 4, ni: 6, ioff: 0, u2: 2, vfmt: 0x230 },
        normShapes: [{ id: 0, sflags: 0x400, bbox: [0, 250, 0, 250, -14, 0], ioff: 0, icnt: 12 }],
        gndShapesRaw: Buffer.alloc(34)
      }
    ],
    dolms: [normDolm, gndDolm]
  })
}

describe('qol/minimap-tiles · 4 套共用 minimaponly 资产与目标表', () => {
  it('生成 8 个新增文件（4 角色 × (.mat + 240B .dds.header)），全部位于 art/textures/misc/', () => {
    const assets = buildSharedMinimapEmblemAssets()
    expect(assets).toHaveLength(8)
    for (const a of assets) {
      expect(a.path.startsWith(`${MINIMAP_MARK_MAT_DIR}/pot_mmo_`)).toBe(true)
    }
    const matBuf = buildMinimapOnlyMat('reward')
    expect(matBuf[0]).not.toBe(0xff) // 无 BOM UTF-16LE
    const matObj = JSON.parse(matBuf.toString('utf16le'))
    expect(matObj.minimaponly).toBe(true)
    expect(matObj.textures[0].format).toBe('DXT1')
    expect(matObj.graphinstances[0].parent).toBe('Metadata/Effects/Graphs/General/BasicColour.fxgraph')
    expect(matObj.graphinstances[0].custom_parameters[0].parameters[0].path).toBe(minimapEmblemPaths('reward').ddsRef)
  })

  it('4 套 240B 纯色 .dds.header 与 GGG map.dds.header 逐字节同构且 21 个 mip 像素均为纯哨兵 RGBA', () => {
    for (const role of ['exit', 'reward', 'boss', 'waypoint'] as const) {
      const hdr = buildSolidColorDdsHeader(role)
      expect(hdr.length).toBe(240)
      // 前 156 字节须与 GGG 原生 art/textures/misc/map.dds.header 逐位一致（SHA-256 硬校验）
      const prefixSha = createHash('sha256').update(hdr.subarray(0, 156)).digest('hex')
      expect(prefixSha).toBe('5d5764cce373be83055f00e1f5538329321622723112e938b222f3fbe927155b')
      expect(hdr.readUInt32LE(0)).toBe(3) // PoE2 header v3
      expect(hdr.readUInt32LE(4)).toBe(4) // 4x4
      expect(hdr.readUInt32LE(8)).toBe(4)
      expect(hdr.readUInt32LE(12)).toBe(3) // 3 mips (4x4, 2x2, 1x1)
      expect(hdr.toString('ascii', 28, 32)).toBe('DDS ')
      expect(hdr.readUInt32LE(104)).toBe(32) // ddspf.dwSize === 0x20
      expect(hdr.readUInt32LE(108)).toBe(0x41) // ddspf.dwFlags
      expect(hdr.readUInt32LE(136)).toBe(0x00401008) // dwCaps
      const [r, g, b] = MINIMAP_ROLE_SENTINEL_RGB[role]
      for (let i = 0; i < 21; i++) {
        const o = 156 + i * 4
        expect([hdr[o], hdr[o + 1], hdr[o + 2], hdr[o + 3]]).toEqual([r, g, b, 255])
      }
    }
  })

  it('先行验证目标表覆盖皆伐 G1_2 与猎场 G1_11 全部 22 块无重复 .tgt，涵盖 4 类角色', () => {
    expect(POC_MINIMAP_TILE_TARGETS).toHaveLength(22)
    expect(new Set(POC_MINIMAP_TILE_TARGETS.map((t) => t.tgtPath)).size).toBe(22)
    expect(new Set(POC_MINIMAP_TILE_TARGETS.map((t) => t.role))).toEqual(new Set(['exit', 'reward', 'boss', 'waypoint']))
  })
})

describe('qol/tgm-quad · .tgm v15 纯矢量徽标双路径注入与 .tgt 同步更新', () => {
  it('路径 1（flags===2 中心子瓦片）：为四角星追加独立 DOLm，零改动既有地面且往返精确对齐 EOF', () => {
    const src = buildSyntheticTgm('gnd-only-center')
    const starMesh = buildEmblemMesh2D('reward')
    const { tgmBytes, subtileIndex } = injectMinimapQuadIntoTgm(src, 'reward')
    expect(subtileIndex).toBe(4) // 3×3 正中心
    const reparsed = parseTgm(tgmBytes)
    expect(reparsed.dolms).toHaveLength(2)
    expect(reparsed.subtiles[4].flags).toBe(3)
    expect(reparsed.subtiles[4].normHdr?.dolmIdx).toBe(1)
    expect(reparsed.subtiles[4].normShapes).toHaveLength(1)
    expect(reparsed.subtiles[4].normShapes[0].icnt).toBe(starMesh.tris.length * 6)
    expect(reparsed.dolms[1].nVerts).toBe(starMesh.pts.length)
    expect(reparsed.dolms[1].nTris).toBe(starMesh.tris.length * 2)
    // 3×3 瓦片高度钳制在 [-220, -140]
    const z = reparsed.subtiles[4].normShapes[0].bbox[4]
    expect(z).toBeLessThanOrEqual(-140)
    expect(z).toBeGreaterThanOrEqual(-220)
  })

  it('路径 2（1×1 flags===3 既有 NormalMesh）：原地追加传送点菱形，低高度防斜视裁剪', () => {
    const src = buildSyntheticTgm('single-normal')
    const wpMesh = buildEmblemMesh2D('waypoint')
    const { tgmBytes, subtileIndex } = injectMinimapQuadIntoTgm(src, 'waypoint')
    expect(subtileIndex).toBe(0)
    const reparsed = parseTgm(tgmBytes)
    expect(reparsed.dolms).toHaveLength(2)
    expect(reparsed.dolms[0].nVerts).toBe(8 + wpMesh.pts.length)
    expect(reparsed.dolms[0].nTris).toBe(4 + wpMesh.tris.length * 2)
    expect(reparsed.subtiles[0].normShapes).toHaveLength(2)
    expect(reparsed.subtiles[0].normShapes[1].id).toBe(1)
    expect(reparsed.subtiles[0].normShapes[1].ioff).toBe(12)
    expect(reparsed.subtiles[0].normShapes[1].icnt).toBe(wpMesh.tris.length * 6)
    // 1×1 瓦片自适应安全高度：高于 -14 底座且不高于 -75 防裁剪
    const z = reparsed.subtiles[0].normShapes[1].bbox[4]
    expect(z).toBeLessThan(-14)
    expect(z).toBeGreaterThanOrEqual(-75)
  })

  it('路径 2 命中带顶点色 (vfmt=0x23b) 的 DOLm 时显式填充白色 RGBA(255,255,255,255)', () => {
    const src = buildSyntheticTgm('single-vcol')
    const { tgmBytes } = injectMinimapQuadIntoTgm(src, 'boss')
    const reparsed = parseTgm(tgmBytes)
    const d = reparsed.dolms[0]
    const stride = vertexStrideForFormat(0x23b) // 32 B，vcol 在偏移 28..31
    expect(stride).toBe(32)
    // 检查追加的第 1 个顶点（index = 8）的顶点色字节
    const off = 8 * stride + 28
    expect([
      d.verticesRaw[off],
      d.verticesRaw[off + 1],
      d.verticesRaw[off + 2],
      d.verticesRaw[off + 3]
    ]).toEqual([255, 255, 255, 255])
  })

  it('appendMinimapMatToTgt 同步递增 NormalMaterials 并更新目标子瓦片 SubTileMaterialIndices', () => {
    const tgt = Buffer.from(
      [
        'version 3',
        'Size 3 3',
        'NormalMaterials 2',
        '\t"Art/Textures/A.mat"',
        '\t"Art/Textures/B.mat"',
        'MaterialSlots 0',
        'SubTileMaterialIndices',
        '\t0',
        '\t0',
        '\t0',
        '\t0',
        '\t1 1 1',
        '\t0',
        '\t0',
        '\t0',
        '\t0'
      ].join('\r\n'),
      'utf16le'
    )
    const out1 = appendMinimapMatToTgt(tgt, 'Art/Textures/Misc/pot_mmo_reward.mat', 4).toString('utf16le')
    expect(out1).toContain('NormalMaterials 3')
    expect(out1).toContain('\t"Art/Textures/Misc/pot_mmo_reward.mat"')
    expect(out1).toContain('\t2 1 1 2 1')

    const out2 = appendMinimapMatToTgt(tgt, 'Art/Textures/Misc/pot_mmo_exit.mat', 0).toString('utf16le')
    expect(out2).toContain('\t1 2 1')
  })
})

describe('qol/minimap-tiles · buildUnexploredTileHighlights 端到端', () => {
  it('同时产出成对 .tgm/.tgt replacements 与 8 个共用 minimaponly 资产 additions', async () => {
    const tgm = buildSyntheticTgm('single-normal')
    const tgt = Buffer.from(
      'version 3\r\nSize 1 1\r\nNormalMaterials 1\r\n\t"Art/Textures/A.mat"\r\nMaterialSlots 0\r\nSubTileMaterialIndices\r\n\t1 0 1\r\n',
      'utf16le'
    )
    const vfs = new Map<string, Buffer>([
      ['art/models/terrain/wp.tgt', tgt],
      ['art/models/terrain/wp.tgm', tgm]
    ])
    const written = new Map<string, Buffer>()
    const io: QolPlanIO = {
      async list() {
        return [...vfs.keys()]
      },
      async extract(paths) {
        const res: Record<string, string> = {}
        for (const p of paths) if (vfs.has(p)) res[p] = `vfs:${p}`
        return res
      },
      readFile: (f) => (f.startsWith('vfs:') ? vfs.get(f.slice(4))! : written.get(f)!),
      writeTemp: (name, data) => {
        written.set(`tmp:${name}`, data)
        return `tmp:${name}`
      }
    }

    const res = await buildUnexploredTileHighlights(io, [
      { tgtPath: 'art/models/terrain/wp.tgt', role: 'waypoint', zone: 'G1_2', label: 'WP' }
    ])
    expect(res.stats.targetsMatched).toBe(1)
    expect(res.replacements.map((r) => r.path)).toEqual(['art/models/terrain/wp.tgm', 'art/models/terrain/wp.tgt'])
    expect(res.additions).toHaveLength(8)
  })
})
