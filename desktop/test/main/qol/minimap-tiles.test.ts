/**
 * 方案 A 未探索区小地图原生直绘标记单测：
 *   - pot_minimap_mark.fxgraph 编码（UTF-16LE + BOM）、节点与 IsMinimap 连线结构校验；
 *   - .mat 克隆仅追加小地图通道节点，保留全部 3D graphinstances，跳过 shadowonly / no_minimap / mult=0；
 *   - .tgt 仅改写可见材质路径并保留无 BOM UTF-16LE 编码；
 *   - buildUnexploredTileHighlights 端到端去重与目录树规范校验（零新建目录）。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  buildMinimapMarkFxGraph,
  buildUnexploredTileHighlights,
  clonedMatVirtualPath,
  cloneMatForMinimapMark,
  extractTgtMatPaths,
  MINIMAP_MARK_FXGRAPH_PATH,
  MINIMAP_MARK_MAT_DIR,
  MINIMAP_ROLE_SENTINEL_RGB,
  POC_MINIMAP_TILE_TARGETS,
  rewriteTgtMatPaths,
  shouldSkipMinimapMat
} from '../../../src/main/qol/minimap-tiles'
import type { QolPlanIO } from '../../../src/main/qol/plan'

describe('qol/minimap-tiles · pot_minimap_mark.fxgraph 与目标表', () => {
  it('生成 UTF-16LE + BOM 的合法 PoE2 .fxgraph，同时连接 Texturing 与 PreLighting_Final 且受 IsMinimap 门控', () => {
    const buf = buildMinimapMarkFxGraph()
    expect(buf[0]).toBe(0xff)
    expect(buf[1]).toBe(0xfe)
    const graph = JSON.parse(buf.subarray(2).toString('utf16le'))
    expect(graph.version).toBe(3)
    expect(graph.shader_group).toEqual(['Material'])
    const types = graph.nodes.map((n: { type: string }) => n.type)
    expect(types).toContain('IsMinimap')
    expect(types).toContain('InputAlbedoColor')
    expect(types).toContain('AlbedoColor')
    expect(types).toContain('InputEmissiveColor')
    expect(types).toContain('EmissiveColor')
    expect(types).toContain('ConstantPixel3')
    expect(types.filter((t: string) => t === 'Lerp3')).toHaveLength(2)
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

  it('克隆正常地形 .mat 时保留全部 3D 字段并追加 Pot_MarkColor，维持无 BOM UTF-16LE 编码', () => {
    const rawMat = JSON.stringify({
      version: 4,
      textures: [{ filename: 'Art/Textures/Test.dds', format: 'BC1', count: 1 }],
      graphinstances: [{ parent: 'Metadata/Materials/DielectricSpecGloss.fxgraph', custom_parameters: [] }]
    })
    const input = Buffer.from(rawMat, 'utf16le')
    const out = cloneMatForMinimapMark(input, 'reward')
    expect(out).not.toBeNull()
    // 维持无 BOM UTF-16LE
    expect(out![0]).not.toBe(0xff)
    const parsed = JSON.parse(out!.toString('utf16le'))
    expect(parsed.textures).toHaveLength(1)
    expect(parsed.minimapcolourmultiplier).toBe(1)
    expect(parsed.graphinstances).toHaveLength(2)
    expect(parsed.graphinstances[0].parent).toBe('Metadata/Materials/DielectricSpecGloss.fxgraph')
    expect(parsed.graphinstances[1].parent).toBe('Metadata/Materials/Utility/pot_minimap_mark.fxgraph')
    expect(parsed.graphinstances[1].custom_parameters[0].parameters[0].value).toEqual([...MINIMAP_ROLE_SENTINEL_RGB.reward])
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
  it('同角色共用 .mat 自动去重，全部 additions 落入既有目录（零新目录）', async () => {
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
    expect(res.stats.clonedMats).toBe(1) // 两个 exit 瓦片共用同一克隆 .mat
    expect(res.stats.skippedMats).toBe(1) // black_shadowonlyc 被跳过
    expect(res.replacements.map((r) => r.path)).toEqual(['art/models/terrain/a.tgt', 'art/models/terrain/b.tgt'])
    expect(res.additions).toHaveLength(2) // 1 个 fxgraph + 1 个克隆 .mat
    expect(res.additions[0].path).toBe(MINIMAP_MARK_FXGRAPH_PATH)
    expect(res.additions[1].path.startsWith(`${MINIMAP_MARK_MAT_DIR}/pot_mm_exit_`)).toBe(true)
  })
})
