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
  MINIMAP_ROLE_SENTINEL_RGB,
  MINIMAP_SENTINEL_BG_RGB,
  MINIMAP_SENTINEL_WHITE_RGB,
  parseMtp,
  serializeMtp,
  stampIconsIntoBc3Atlas
} from '../../../src/main/qol/mtp-atlas'
import { decodePngRgba } from '../../../src/main/qol/dds-bc7'
import { readFileSync } from 'fs'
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

  it('预渲染 6 哨兵图文徽标 PNG 齐备且支持无损 BC3 块叠画（含文字白像素与黑曜石底板）', () => {
    const root = resolveMinimapStampRoot()
    expect(root).not.toBeNull()
    const passiveTarget = MINIMAP_TILE_TARGETS.find((t) => t.zone === 'G1_13_1' && t.role === 'reward')!
    expect(resolveMinimapStampKey(passiveTarget)).toBe('passive2')
    const tattooTarget = MINIMAP_TILE_TARGETS.find((t) => t.tdtPath.toLowerCase().includes('hinekora'))!
    expect(resolveMinimapStampKey(tattooTarget)).toBe('tattoos')

    const spr = decodePngRgba(readFileSync(join(root!, 'tw', 'passive2.png')))
    const sprSm = decodePngRgba(readFileSync(join(root!, 'tw', 'passive2_sm.png')))
    expect(spr.width % 4).toBe(0)
    expect(spr.height % 4).toBe(0)
    expect(spr.width).toBeGreaterThan(sprSm.width)
    expect(spr.width).toBeLessThanOrEqual(208)
    const atlas = buildSyntheticBc3Atlas(256, 256)
    const out = stampIconsIntoBc3Atlas(atlas, [{ x0: 16, y0: 16, x1: 240, y1: 240, role: 'reward', sprites: [spr, sprSm] }])
    expect(out.length).toBe(atlas.length)

    // 扫描输出 BC3 块，确认同时存在黑曜石底(255,0,0)、锻金框/星(255,255,0)、纯白文字(0,0,255)与 4 级抗锯齿过渡色，
    // 且精灵内部全不透明 4×4 块的 Alpha 通道精确无损编码 212px 宽幅水平偏移斜坡 146 + (sx - W/2)
    let hasBg = false
    let hasGold = false
    let hasWhite = false
    let hasAaText = false
    let rampChecked = 0
    const dstX = Math.round(Math.round((16 + 240 - spr.width) / 2) / 4) * 4
    const dstY = Math.round(Math.round((16 + 240 - spr.height) / 2) / 4) * 4
    const halfW = spr.width >> 1
    const [br, bg, bb] = MINIMAP_SENTINEL_BG_RGB
    const [wr, wg, wb] = MINIMAP_SENTINEL_WHITE_RGB
    const [gr, gg, gb] = MINIMAP_ROLE_SENTINEL_RGB.reward
    for (let by = 0; by < 64; by++) {
      for (let bx = 0; bx < 64; bx++) {
        const px = decodeBc3Block(out, 148 + (by * 64 + bx) * 16)
        for (let py = 0; py < 4; py++) {
          for (let pxCol = 0; pxCol < 4; pxCol++) {
            const i = (py * 4 + pxCol) * 4
            if (px[i + 3] < 40) continue
            if (px[i] === br && px[i + 1] === bg && px[i + 2] === bb) hasBg = true
            if (px[i] === wr && px[i + 1] === wg && px[i + 2] === wb) hasWhite = true
            if (px[i] === gr && px[i + 1] === gg && px[i + 2] === gb) hasGold = true
            if (px[i + 1] === 0 && px[i] > 40 && px[i] < 220 && px[i + 2] > 40 && px[i + 2] < 220) hasAaText = true
            const sx = bx * 4 + pxCol - dstX
            const sy = by * 4 + py - dstY
            // 精灵内部居中水平带（避开圆角透明外缘）应精确命中 0 误差线性斜坡
            if (sx >= 8 && sx < spr.width - 8 && sy >= spr.height - 24 && sy < spr.height - 10) {
              expect(px[i + 3]).toBe(146 + (sx - halfW))
              rampChecked++
            }
          }
        }
      }
    }
    expect(hasBg).toBe(true)
    expect(hasGold).toBe(true)
    expect(hasWhite).toBe(true)
    expect(hasAaText).toBe(true)
    expect(rampChecked).toBeGreaterThan(300)

    // 小瓦片框（容不下高清主图）自动回退紧凑 _sm 图
    const smallOut = stampIconsIntoBc3Atlas(atlas, [
      { x0: 16, y0: 16, x1: 16 + sprSm.width + 4, y1: 16 + sprSm.height + 4, role: 'reward', sprites: [spr, sprSm] }
    ])
    expect(smallOut.equals(atlas)).toBe(false)
  })
})
