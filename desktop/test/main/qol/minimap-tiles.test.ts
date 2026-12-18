/**
 * 方案 A 未探索区小地图原生直绘标记单测：
 *   - 4 类角色 FP16 安全对数分档倍率与 22 块皆伐/猎场目标瓦片校验；
 *   - .mat 克隆仅改写 minimapcolourmultiplier，100% 保留原始 3D graphinstances，跳过 shadowonly / no_minimap / mult=0；
 *   - .tgt 仅改写可见材质路径并保留无 BOM UTF-16LE 编码；
 *   - buildUnexploredTileHighlights 端到端去重与目录树规范校验（零新建目录）。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  buildUnexploredTileHighlights,
  clonedMatVirtualPath,
  cloneMatForMinimapMark,
  extractTgtMatPaths,
  MINIMAP_MARK_MAT_DIR,
  MINIMAP_ROLE_MULTIPLIER,
  POC_MINIMAP_TILE_TARGETS,
  rewriteTgtMatPaths,
  shouldSkipMinimapMat
} from '../../../src/main/qol/minimap-tiles'
import type { QolPlanIO } from '../../../src/main/qol/plan'

describe('qol/minimap-tiles · 分档倍率与目标表', () => {
  it('4 类角色倍率严格递增、间隔 >= 5x 且远低于 FP16 上限 65504', () => {
    const vals = [
      MINIMAP_ROLE_MULTIPLIER.exit,
      MINIMAP_ROLE_MULTIPLIER.reward,
      MINIMAP_ROLE_MULTIPLIER.boss,
      MINIMAP_ROLE_MULTIPLIER.waypoint
    ]
    expect(vals[0]).toBeGreaterThan(10)
    for (let i = 1; i < vals.length; i++) {
      expect(vals[i] / vals[i - 1]).toBeGreaterThanOrEqual(5)
    }
    expect(vals[vals.length - 1]).toBeLessThan(10000)
  })

  it('先行验证目标表覆盖皆伐 G1_2 与猎场 G1_11 全部 22 块无重复 .tgt，涵盖 4 类角色', () => {
    expect(POC_MINIMAP_TILE_TARGETS).toHaveLength(22)
    const paths = new Set(POC_MINIMAP_TILE_TARGETS.map((t) => t.tgtPath))
    expect(paths.size).toBe(22)
    const roles = new Set(POC_MINIMAP_TILE_TARGETS.map((t) => t.role))
    expect(roles).toEqual(new Set(['exit', 'reward', 'boss', 'waypoint']))
  })
})

describe('qol/minimap-tiles · .mat 克隆与 .tgt 改写', () => {
  it('跳过 no_minimap / minimapcolourmultiplier=0 / ShadowOnly 材质，不污染小地图轮廓', () => {
    expect(shouldSkipMinimapMat({ no_minimap: true })).toBe(true)
    expect(shouldSkipMinimapMat({ minimapcolourmultiplier: 0.0 })).toBe(true)
    expect(
      shouldSkipMinimapMat({
        graphinstances: [{ parent: 'Metadata/Effects/Graphs/General/ForceAlphaTestWithShadowOnly.fxgraph' }]
      })
    ).toBe(true)
    expect(
      shouldSkipMinimapMat({
        graphinstances: [{ parent: 'Metadata/Materials/DielectricSpecGloss.fxgraph' }]
      })
    ).toBe(false)
  })

  it('克隆正常地形 .mat 时 100% 保留原始 3D graphinstances，仅改写 minimapcolourmultiplier 且维持无 BOM UTF-16LE', () => {
    const rawMat = JSON.stringify({
      version: 4,
      textures: [{ filename: 'Art/Textures/Test.dds', format: 'BC1', count: 1 }],
      graphinstances: [{ parent: 'Metadata/Materials/DielectricSpecGloss.fxgraph', custom_parameters: [] }]
    })
    const input = Buffer.from(rawMat, 'utf16le')
    const out = cloneMatForMinimapMark(input, 'reward')
    expect(out).not.toBeNull()
    expect(out![0]).not.toBe(0xff)
    const parsed = JSON.parse(out!.toString('utf16le'))
    expect(parsed.textures).toHaveLength(1)
    expect(parsed.graphinstances).toHaveLength(1)
    expect(parsed.graphinstances[0].parent).toBe('Metadata/Materials/DielectricSpecGloss.fxgraph')
    expect(parsed.minimapcolourmultiplier).toBe(MINIMAP_ROLE_MULTIPLIER.reward)
  })

  it('改写 .tgt 仅替换映射到的可见材质，跳过阴影材质且保持编码一致', () => {
    const tgtText = [
      'version 3',
      'Size 3 3',
      'NormalMaterials 2',
      '\t"Art/Textures/Environment/Woods/Nature/CairnBreconc.mat"',
      '\t"Art/Textures/Misc/black_shadowonlyc.mat"',
      'MaterialSlots 0'
    ].join('\r\n')
    const buf = Buffer.from(tgtText, 'utf16le')
    expect(extractTgtMatPaths(buf)).toEqual([
      'art/textures/environment/woods/nature/cairnbreconc.mat',
      'art/textures/misc/black_shadowonlyc.mat'
    ])
    const dest = clonedMatVirtualPath('art/textures/environment/woods/nature/cairnbreconc.mat', 'reward')
    const map = new Map([['art/textures/environment/woods/nature/cairnbreconc.mat', dest.tgtRef]])
    const out = rewriteTgtMatPaths(buf, map)
    expect(out).not.toBeNull()
    const outText = out!.toString('utf16le')
    expect(outText).toContain(`"${dest.tgtRef}"`)
    expect(outText).toContain('"Art/Textures/Misc/black_shadowonlyc.mat"')
  })
})

describe('qol/minimap-tiles · buildUnexploredTileHighlights 端到端', () => {
  it('同角色共用 .mat 自动去重，全部 additions 落入既有 art/textures/misc/（零新目录、零额外 fxgraph）', async () => {
    const sharedMat = Buffer.from(
      JSON.stringify({ version: 4, graphinstances: [{ parent: 'Metadata/Materials/DielectricSpecGloss.fxgraph' }] }),
      'utf16le'
    )
    const shadowMat = Buffer.from(
      JSON.stringify({ version: 4, minimapcolourmultiplier: 0.0, graphinstances: [] }),
      'utf16le'
    )
    const tgtA = Buffer.from(
      'version 3\r\nNormalMaterials 2\r\n\t"Art/Textures/SharedGrassc.mat"\r\n\t"Art/Textures/Misc/black_shadowonlyc.mat"\r\n',
      'utf16le'
    )
    const tgtB = Buffer.from('version 3\r\nNormalMaterials 1\r\n\t"Art/Textures/SharedGrassc.mat"\r\n', 'utf16le')

    const vfs = new Map<string, Buffer>([
      ['art/models/terrain/a.tgt', tgtA],
      ['art/models/terrain/b.tgt', tgtB],
      ['art/textures/sharedgrassc.mat', sharedMat],
      ['art/textures/misc/black_shadowonlyc.mat', shadowMat]
    ])
    const written = new Map<string, Buffer>()
    const io: QolPlanIO = {
      async list() {
        return [...vfs.keys()]
      },
      async extract(paths) {
        const res: Record<string, string> = {}
        for (const p of paths) {
          if (vfs.has(p)) res[p] = `vfs:${p}`
        }
        return res
      },
      readFile(file) {
        if (file.startsWith('vfs:')) return vfs.get(file.slice(4))!
        return written.get(file)!
      },
      writeTemp(name, data) {
        written.set(`tmp:${name}`, data)
        return `tmp:${name}`
      }
    }

    const res = await buildUnexploredTileHighlights(io, [
      { tgtPath: 'art/models/terrain/a.tgt', role: 'exit', zone: 'G1_2', label: 'A' },
      { tgtPath: 'art/models/terrain/b.tgt', role: 'exit', zone: 'G1_2', label: 'B' }
    ])

    expect(res.stats.targetsMatched).toBe(2)
    expect(res.stats.clonedMats).toBe(1)
    expect(res.stats.skippedMats).toBe(1)
    expect(res.replacements.map((r) => r.path)).toEqual(['art/models/terrain/a.tgt', 'art/models/terrain/b.tgt'])
    expect(res.additions).toHaveLength(1)
    expect(res.additions[0].path.startsWith(`${MINIMAP_MARK_MAT_DIR}/pot_mm_exit_`)).toBe(true)
  })
})
