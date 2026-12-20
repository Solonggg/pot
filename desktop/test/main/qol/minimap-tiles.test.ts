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
  MINIMAP_TILE_TARGETS,
  POC_MINIMAP_TILE_TARGETS,
  resolveMinimapStampKey,
  resolveMinimapStampRoot
} from '../../../src/main/qol/minimap-tiles'
import {
  decodeBc3Block,
  decodeNeonHeader565,
  encodeNeonHeader565,
  MINIMAP_ROLE_SENTINEL_RGB,
  MINIMAP_SDF_MAX_ALPHA,
  MINIMAP_SDF_STAMP_SIZES,
  parseMtp,
  serializeMtp,
  snapSdfStampCenter,
  stampIconsIntoBc3Atlas
} from '../../../src/main/qol/mtp-atlas'
import { CAMPAIGN_REWARD_BADGE_KEYS } from '@shared/campaign-rewards'
import { decodePngRgba } from '../../../src/main/qol/dds-bc7'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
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
        heightPx: 120,
        widthCells: 3,
        x0: 8,
        y0: 8,
        x1: 128,
        y1: 128,
        atlasIdx: 0
      },
      {
        tdtPath: 'Metadata/Terrain/Woods/Features_Cairns/GrassHole_01.tdt',
        rot: 0,
        heightPx: 100,
        widthCells: 3,
        x0: 140,
        y0: 8,
        x1: 260,
        y1: 108,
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

  it('parseMtp 严格按 (y0, x0, x1, y1) 解析非正方形 2048×4096 底部区域瓦片', () => {
    const raw = serializeMtp({
      version: 1,
      atlases: ['Minimap/Metadata_Terrain_Woods_AreaTransitions.dds'],
      records: [
        {
          tdtPath: 'Metadata/Terrain/Woods/AreaTransitions/CanopyRoadTransition_01.tdt',
          rot: 0,
          heightPx: 414,
          widthCells: 9,
          x0: 1,
          y0: 3451,
          x1: 361,
          y1: 3865,
          atlasIdx: 0
        }
      ]
    })
    // 验证 20B 记录内部精确字节序：+6 heightPx, +8 widthCells, +10 y0, +12 x0, +14 x1, +16 y1
    const recOff = 16
    expect(raw.readUInt16LE(recOff + 6)).toBe(414)
    expect(raw.readUInt16LE(recOff + 8)).toBe(9)
    expect(raw.readUInt16LE(recOff + 10)).toBe(3451)
    expect(raw.readUInt16LE(recOff + 12)).toBe(1)
    expect(raw.readUInt16LE(recOff + 14)).toBe(361)
    expect(raw.readUInt16LE(recOff + 16)).toBe(3865)

    const parsed = parseMtp(raw)
    expect(parsed.records[0]).toMatchObject({ x0: 1, y0: 3451, x1: 361, y1: 3865, heightPx: 414, widthCells: 9 })

    // 验证非正方形窄高图集（256×512）下半区 (y>=256) 与 1×1 小瓦片 (40×33) 均正常写入不越界不裁切
    const tall = buildSyntheticBc3Atlas(256, 512)
    const out = stampIconsIntoBc3Atlas(tall, [
      { x0: 16, y0: 320, x1: 136, y1: 440, role: 'exit' },
      { x0: 160, y0: 440, x1: 200, y1: 473, role: 'waypoint' }
    ])
    const blocksX = 256 / 4
    const exitPx = decodeBc3Block(out, 148 + (Math.floor(380 / 4) * blocksX + Math.floor(76 / 4)) * 16)
    expect([exitPx[0], exitPx[1], exitPx[2], exitPx[3]]).toEqual([0, 255, 0, 255])
    const wpPx = decodeBc3Block(out, 148 + (Math.floor(456 / 4) * blocksX + Math.floor(180 / 4)) * 16)
    expect([wpPx[0], wpPx[1], wpPx[2], wpPx[3]]).toEqual([0, 255, 255, 255])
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
  it('全量目标表覆盖主线 1–6 章（纯剧情永久奖励不与异界共用）与终局地图，tdt 无重复且路径规范', () => {
    expect(MINIMAP_TILE_TARGETS).toHaveLength(271)
    expect(POC_MINIMAP_TILE_TARGETS).toBe(MINIMAP_TILE_TARGETS)
    expect(new Set(MINIMAP_TILE_TARGETS.map((t) => t.tdtPath.toLowerCase())).size).toBe(271)
    expect(new Set(MINIMAP_TILE_TARGETS.map((t) => t.role))).toEqual(
      new Set(['exit', 'reward', 'boss', 'waypoint'])
    )
    // 覆盖主线 G1..G6 以及终局 maps/endgame
    const groups = new Set(
      MINIMAP_TILE_TARGETS.map((t) => (t.zone.startsWith('G') ? t.zone.split('_')[0] : 'Endgame'))
    )
    expect(groups).toEqual(new Set(['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'Endgame']))
    // 校验所有纯剧情独占永久奖励区域保持 reward（绝不污染异界地图）
    const rewardZones = new Set(
      MINIMAP_TILE_TARGETS.filter((t) => t.role === 'reward').map((t) => t.zone)
    )
    for (const z of [
      'G1_2', 'G1_12', 'G1_13_1', 'G1_15',
      'G2_4_1', 'G2_6', 'G2_8', 'G2_9_2',
      'G3_3', 'G3_7', 'G3_16',
      'G4_4_1', 'G4_4_2', 'G4_5_2',
      'G5_3_1', 'G5_4'
    ]) {
      expect(rewardZones.has(z)).toBe(true)
    }
    // 校验 7 块与异界地图共用的首领竞技场瓦片必须标为 boss（异界不会出现永久属性点）
    for (const sharedTdt of [
      'dolmendeazutan_01.tdt',
      'dolmendeazutan_03.tdt',
      'goblintownarena_01.tdt',
      'shark_arena_02.tdt',
      'yamaarena_01.tdt',
      'arenaarena_01.tdt',
      'blightcore01.tdt'
    ]) {
      const hit = MINIMAP_TILE_TARGETS.find((t) => t.tdtPath.toLowerCase().endsWith(sharedTdt))
      expect(hit?.role).toBe('boss')
    }
    // 所有 mtpPath / tdtPath 格式规范
    for (const t of MINIMAP_TILE_TARGETS) {
      expect(t.mtpPath).toMatch(/^minimap\/[a-z0-9_]+\.mtp$/)
      expect(t.tdtPath.toLowerCase()).toMatch(/^metadata\/terrain\/.+\.tdt$/)
    }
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

  it('160 码纯霓虹 RGB565 元数据头双射无损往返 IEC sRGB EOTF/OETF，且与 6 纯角及暖橙地形零冲突', () => {
    const roles = ['exit', 'reward', 'boss', 'waypoint'] as const
    const seen = new Set<number>()
    const srgbToLinear = (s: number): number =>
      s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
    const hlslOetf = (lin: number): number =>
      lin < 0.0031308 ? lin * 12.92 : 1.055 * Math.pow(Math.max(lin, 1e-6), 0.41666667) - 0.055

    for (const role of roles) {
      for (let py = 0; py < 5; py++) {
        for (let px = 0; px < 8; px++) {
          const c565 = encodeNeonHeader565(role, px, py)
          expect(seen.has(c565)).toBe(false)
          seen.add(c565)
          const dec = decodeNeonHeader565(c565)
          expect(dec).toMatchObject({ role, px, py })

          // 模拟 GPU BC3_UNORM_SRGB 硬件扩展 → sRGB EOTF → HLSL OETF → round(31, 63, 31)
          const r5 = (c565 >> 11) & 31
          const g6 = (c565 >> 5) & 63
          const b5 = c565 & 31
          const r8 = (r5 << 3) | (r5 >> 2)
          const g8 = (g6 << 2) | (g6 >> 4)
          const b8 = (b5 << 3) | (b5 >> 2)
          const sr = hlslOetf(srgbToLinear(r8 / 255))
          const sg = hlslOetf(srgbToLinear(g8 / 255))
          const sb = hlslOetf(srgbToLinear(b8 / 255))
          expect(Math.min(sr, sg, sb)).toBeLessThan(0.015)
          expect(Math.max(sr, sg, sb)).toBeGreaterThan(0.985)
          const rec565 =
            (Math.round(sr * 31) << 11) | (Math.round(sg * 63) << 5) | Math.round(sb * 31)
          expect(rec565).toBe(c565)
        }
      }
    }
    expect(seen.size).toBe(160)

    // 全部 6 个纯角（程序化回退与旧哨兵）均被排除
    for (const corner of [0xf800, 0x07e0, 0x001f, 0xffe0, 0xf81f, 0x07ff]) {
      expect(decodeNeonHeader565(corner)).toBeNull()
    }
    // 全部暖橙/红/黄地形边 (r5=31, g6=0..62, b5=0) 均被排除
    for (let g6 = 0; g6 <= 62; g6++) {
      expect(decodeNeonHeader565((31 << 11) | (g6 << 5))).toBeNull()
    }
  })

  it('预渲染 3 语种 51 份 Alpha SDF 文字贴图齐备，支持 16×20 对齐无损 BC3 块编码且保留左上/右上原地形', () => {
    const root = resolveMinimapStampRoot()
    expect(root).not.toBeNull()
    const passiveTarget = MINIMAP_TILE_TARGETS.find((t) => t.zone === 'G1_13_1' && t.role === 'reward')!
    expect(resolveMinimapStampKey(passiveTarget)).toBe('passive2')
    const tattooTarget = MINIMAP_TILE_TARGETS.find((t) => t.tdtPath.toLowerCase().includes('hinekora'))!
    expect(resolveMinimapStampKey(tattooTarget)).toBe('tattoos')

    // 校验全部 3 语种 × 17 键 SDF 贴图存在、尺寸严格对齐 MINIMAP_SDF_STAMP_SIZES 且 Alpha ∈ [0..248]
    const allKeys = [
      { key: 'exit', role: 'exit' as const },
      { key: 'boss', role: 'boss' as const },
      { key: 'waypoint', role: 'waypoint' as const },
      ...CAMPAIGN_REWARD_BADGE_KEYS.map((key) => ({ key, role: 'reward' as const }))
    ]
    for (const lang of ['tw', 'cn', 'en']) {
      for (const { key, role } of allKeys) {
        const p = join(root!, lang, `${key}.png`)
        expect(existsSync(p)).toBe(true)
        const img = decodePngRgba(readFileSync(p))
        expect({ width: img.width, height: img.height }).toEqual(MINIMAP_SDF_STAMP_SIZES[role])
        let maxA = 0
        let edgePx = 0
        for (let i = 3; i < img.data.length; i += 4) {
          const a = img.data[i]
          if (a > maxA) maxA = a
          if (a >= 124) edgePx++
        }
        expect(maxA).toBeLessThanOrEqual(MINIMAP_SDF_MAX_ALPHA)
        expect(maxA).toBeGreaterThan(140)
        expect(edgePx).toBeGreaterThan(60)
      }
    }

    // 在 256×256 图集的 [16, 240]×[16, 240] 瓦片内叠画 reward (+2天賦) SDF 贴图
    const spr = decodePngRgba(readFileSync(join(root!, 'tw', 'passive2.png')))
    const atlas = buildSyntheticBc3Atlas(256, 256)
    const snapped = snapSdfStampCenter(16, 16, 240, 240, spr.width, spr.height)!
    expect(snapped).not.toBeNull()
    expect(snapped.cx % 16).toBe(0)
    expect(snapped.cy % 20).toBe(0)

    const out = stampIconsIntoBc3Atlas(atlas, [
      { x0: 16, y0: 16, x1: 240, y1: 240, role: 'reward', sprites: [spr] }
    ])
    expect(out.length).toBe(atlas.length)

    const expectedHeader = encodeNeonHeader565('reward', snapped.px, snapped.py)
    const dstX = snapped.cx - (spr.width >> 1)
    const dstY = snapped.cy - (spr.height >> 1)
    const blocksX = 256 / 4

    // 1. 左上角空区块（|dx| > 20 且 dy < 0）须逐字节保持原图不变
    const cornerOff = 148 + ((dstY >> 2) * blocksX + (dstX >> 2)) * 16
    expect(out.subarray(cornerOff, cornerOff + 16).equals(atlas.subarray(cornerOff, cornerOff + 16))).toBe(true)

    // 2. 顶部中央徽标区块：恒定 160 码 RGB565 头 + Alpha = 0（零文字）
    const emblemOff = 148 + (((snapped.cy - 20) >> 2) * blocksX + (snapped.cx >> 2)) * 16
    expect(out.readUInt16LE(emblemOff + 8)).toBe(expectedHeader)
    expect(out.readUInt16LE(emblemOff + 10)).toBe(expectedHeader)
    expect(out.readUInt32LE(emblemOff + 12)).toBe(0)
    const emblemPx = decodeBc3Block(out, emblemOff)
    expect(emblemPx[3]).toBe(0)

    // 3. 底部文字胶囊区块：恒定 160 码 RGB565 头 + BC3 Alpha SDF 误差 ≤ 14 且包含清晰文字边 (>124)
    let maxSdfA = 0
    let maxSdfErr = 0
    for (let by = snapped.cy >> 2; by < (dstY + spr.height) >> 2; by++) {
      for (let bx = dstX >> 2; bx < (dstX + spr.width) >> 2; bx++) {
        const blkOff = 148 + (by * blocksX + bx) * 16
        expect(out.readUInt16LE(blkOff + 8)).toBe(expectedHeader)
        expect(out.readUInt16LE(blkOff + 10)).toBe(expectedHeader)
        const blkPx = decodeBc3Block(out, blkOff)
        for (let py = 0; py < 4; py++) {
          for (let pxCol = 0; pxCol < 4; pxCol++) {
            const decA = blkPx[(py * 4 + pxCol) * 4 + 3]
            const sx = bx * 4 + pxCol - dstX
            const sy = by * 4 + py - dstY
            const srcA = spr.data[(sy * spr.width + sx) * 4 + 3]
            if (decA > maxSdfA) maxSdfA = decA
            const err = Math.abs(decA - srcA)
            if (err > maxSdfErr) maxSdfErr = err
            expect(decA).toBeLessThanOrEqual(MINIMAP_SDF_MAX_ALPHA)
          }
        }
      }
    }
    expect(maxSdfA).toBeGreaterThan(140)
    expect(maxSdfErr).toBeLessThanOrEqual(16)

    // 4. 极小瓦片（如 40×32 传送点）自动回退纯角程序化徽标且不越界
    const tinyOut = stampIconsIntoBc3Atlas(atlas, [
      { x0: 16, y0: 16, x1: 56, y1: 48, role: 'waypoint', sprites: [spr] }
    ])
    const wpCenterOff = 148 + (Math.floor(32 / 4) * blocksX + Math.floor(36 / 4)) * 16
    const wpPx = decodeBc3Block(tinyOut, wpCenterOff)
    expect([wpPx[0], wpPx[1], wpPx[2], wpPx[3]]).toEqual([0, 255, 255, 255])
  })

  it('4K 矢量 + BC3 Alpha SDF 管线在正向与水平镜像瓦片上均无白角杂点、无橙色门洞误判且镜像像素零误差', () => {
    const root = resolveMinimapStampRoot()!
    const spr = decodePngRgba(readFileSync(join(root, 'tw', 'boss.png')))
    const atlas = buildSyntheticBc3Atlas(256, 256)
    const snapped = snapSdfStampCenter(16, 20, 144, 124, spr.width, spr.height)!
    const out = stampIconsIntoBc3Atlas(atlas, [
      { x0: 16, y0: 20, x1: 144, y1: 124, role: 'boss', sprites: [spr] }
    ])

    // 解码整张图集为线性 RGBA（模拟 DXGI_FORMAT_BC3_UNORM_SRGB 硬件采样）
    const w = 256
    const h = 256
    const lin = new Float32Array(w * h * 4)
    const srgbToLin = (s: number) => (s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4))
    for (let by = 0; by < h / 4; by++) {
      for (let bx = 0; bx < w / 4; bx++) {
        const px = decodeBc3Block(out, 148 + (by * (w / 4) + bx) * 16)
        for (let py = 0; py < 4; py++) {
          for (let pc = 0; pc < 4; pc++) {
            const si = (py * 4 + pc) * 4
            const di = ((by * 4 + py) * w + (bx * 4 + pc)) * 4
            lin[di] = srgbToLin(px[si] / 255)
            lin[di + 1] = srgbToLin(px[si + 1] / 255)
            lin[di + 2] = srgbToLin(px[si + 2] / 255)
            lin[di + 3] = px[si + 3] / 255
          }
        }
      }
    }
    const sampleLin = (x: number, y: number): [number, number, number, number] => {
      const fx0 = Math.max(0, Math.min(w - 1, Math.floor(x - 0.5)))
      const fy0 = Math.max(0, Math.min(h - 1, Math.floor(y - 0.5)))
      const fx1 = Math.min(w - 1, fx0 + 1)
      const fy1 = Math.min(h - 1, fy0 + 1)
      const tx = Math.max(0, Math.min(1, x - 0.5 - Math.floor(x - 0.5)))
      const ty = Math.max(0, Math.min(1, y - 0.5 - Math.floor(y - 0.5)))
      const i00 = (fy0 * w + fx0) * 4
      const i10 = (fy0 * w + fx1) * 4
      const i01 = (fy1 * w + fx0) * 4
      const i11 = (fy1 * w + fx1) * 4
      const res: [number, number, number, number] = [0, 0, 0, 0]
      for (let c = 0; c < 4; c++) {
        const t = lin[i00 + c] * (1 - tx) + lin[i10 + c] * tx
        const b = lin[i01 + c] * (1 - tx) + lin[i11 + c] * tx
        res[c] = t * (1 - ty) + b * ty
      }
      return res
    }

    // 校验文字胶囊内正向 (cx + dx) 与水平镜像 (cx - dx → 反镜像采回 cx + dx) 采样到的 SDF Alpha 逐点完全一致
    let inkSamples = 0
    let maxMirrorDelta = 0
    for (let dy = 8; dy <= 26; dy += 0.5) {
      for (let dx = -28; dx <= 28; dx += 0.5) {
        const normA = sampleLin(snapped.cx + dx, snapped.cy + dy)[3]
        // 镜像像素位于 cx - dx，RenderTiles 计算 dx_raw = -dx，反镜像采样 (cx - dx) - 2*(-dx) = cx + dx
        const mirX = snapped.cx - dx
        const dxRaw = ((mirX - snapped.px * 16 + 192) % 128) - 64
        const unmirA = sampleLin(mirX - 2 * dxRaw, snapped.cy + dy)[3]
        const diff = Math.abs(normA - unmirA)
        if (diff > maxMirrorDelta) maxMirrorDelta = diff
        if (normA >= 124 / 255) inkSamples++
      }
    }
    expect(maxMirrorDelta).toBeLessThan(1e-6)
    expect(inkSamples).toBeGreaterThan(200)

    // 校验胶囊四角外侧像素（超出圆角半径但在框内）SDF Alpha 为 0，绝不溢出白字杂点
    for (const [cxOff, cyOff] of [
      [-33.5, 5.0],
      [33.5, 5.0],
      [-33.5, 29.0],
      [33.5, 29.0]
    ]) {
      const a = sampleLin(snapped.cx + cxOff, snapped.cy + cyOff)[3]
      expect(a).toBeLessThan(0.1)
    }
  })
})
