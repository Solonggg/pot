import { describe, expect, it } from 'vitest'
import { decodeUtf16 } from '@main/fx/transforms'
import { decodeBc7Block } from '@main/qol/dds-bc7'
import { addRecruitVisibility, recruitNameLayout, recruitNameMesh, recruitVisibilityGraph, recruitVisibilityMap } from '@main/atlas/recruit-beam'
import { selectRecruitCells } from '@shared/recruit-beam'
import type { AtlasNavCatalog, AtlasNodeRecord } from '@shared/atlas-nav'

const label = { en: 'Scout', cn: '斥候', tw: '斥候' }
const common = { name: label, factionId: 'Faction', faction: label, power: 1, tags: [], searchKey: '' }
const catalog: AtlasNavCatalog = {
  troops: [
    { ...common, rowIdx: 4, id: 'Faction/ScoutVeteran', tier: 'veteran' },
    { ...common, rowIdx: 5, id: 'Faction/Archer', tier: 'basic' }
  ],
  recruits: [{ rowIdx: 0, troopRow: 4, cost: 5 }],
  hideoutRewards: []
}

describe('已识别招募光柱', () => {
  it('从缓存识别老兵与未加载点，排除非目标、无余量、无效记录和越界点', () => {
    const node = {
      kind: 'recruit', areaId: 'Conquerors_Endgame_Recruit', gridX: -40, gridY: 193,
      recruitRow: 0, loaded: false, recruitUnits: null, completed: false, failed: false
    } as AtlasNodeRecord
    const list = [
      node, { ...node, completed: true }, { ...node, failed: true }, { ...node, recruitUnits: 0 },
      { ...node, recruitRow: 999 }, { ...node, gridX: 511 }, { ...node, gridY: -512 },
      { ...node, gridY: NaN }, { ...node, gridX: 1.5 }, { ...node, areaId: 'other' },
      { ...node, recruitTroopId: 'Faction/Archer' }
    ]
    expect(selectRecruitCells(list, catalog, ['Faction/Scout'])).toEqual([{ gridX: -40, gridY: 193 }])
    expect(selectRecruitCells(list, catalog, [])).toEqual([])
    expect(selectRecruitCells(list, catalog, ['Faction/Scout'], 'cn', 'elite')).toEqual([])
    expect(selectRecruitCells(list, catalog, ['Faction/Scout'], 'cn', 'veteran')).toHaveLength(1)
    expect(selectRecruitCells(list, catalog, ['Faction/Scout'], 'tw')[0].name).toBe('斥候')
  })

  it('招募光柱材质只追加一次局部显隐图，模型世界坐标以格为单位分段缩放', () => {
    const material = '{"version":4,"graphinstances":[{"parent":"x/Channel_LookUpColor.fxgraph","v":5.0}]}'
    const result = addRecruitVisibility(Buffer.from(material, 'utf16le')).toString('utf16le')
    expect(result).toContain('"v":5.0')
    expect(JSON.parse(result).graphinstances[1].parent).toContain('pot_recruit_visibility.fxgraph')
    expect(() => addRecruitVisibility(Buffer.from('{}', 'utf16le'))).toThrow()
  })

  it.each([
    recruitVisibilityGraph(), recruitVisibilityGraph(undefined, true),
    recruitVisibilityGraph(recruitNameLayout([{ gridX: 1, gridY: 1, name: '戟兵' }]))
  ])('世界坐标、名称及亮芯遮挡图中的节点均能解析', (source) => {
    const graph = JSON.parse(decodeUtf16(source))
    expect(graph.nodes.filter((n: { type: string }) => n.type === 'MultiplyConst2')
      .map((n: { parameters: { value: number }[] }) => n.parameters[0].value).slice(0, 2)).toEqual([1 / 500, 1 / 1024])
    const ids = new Set(graph.nodes.map((n: { type: string; index: number }) => n.type + n.index))
    expect(ids.size).toBe(graph.nodes.length)
    for (const { src, dst } of graph.links) {
      expect(ids.has(src.type + src.index)).toBe(true)
      expect(ids.has(dst.type + dst.index)).toBe(true)
    }
  })

  it('拒绝未知模型和无法辨识的兵种名', () => {
    expect(() => recruitNameMesh(Buffer.alloc(1018))).toThrow()
    expect(() => recruitNameLayout([{ gridX: 0, gridY: 0 }])).toThrow()
  })

  it('实际 BC7 采样只在命中据点有亮度，邻近据点和边界均保持黑色', () => {
    const cells = [
      { gridX: -40, gridY: 193, name: '戟兵' }, { gridX: 510, gridY: -510, name: '弓兵' },
      { gridX: 28, gridY: 301, name: '剑士' }, { gridX: 30, gridY: 301, name: '骑士' }
    ]
    const { dds, header } = recruitVisibilityMap(cells, recruitNameLayout(cells))
    expect(dds.readUInt32LE(16)).toBe(2048)
    expect(header.length).toBeGreaterThan(128)
    const sample = (x: number, y: number, channel = 2): number => {
      const px = x * 2 + 1024
      const py = y * 2 + 1024
      const block = new Uint8Array(64)
      decodeBc7Block(dds, 148 + 16 * ((py >> 2) * 512 + (px >> 2)), block)
      return block[4 * (4 * (py % 4) + px % 4) + channel]
    }
    expect(sample(-40, 193)).toBe(255)
    expect(sample(510, -510)).toBe(255)
    for (const [i, c] of cells.entries()) {
      expect(sample(c.gridX, c.gridY, 0)).toBe(1 + i * 64)
      expect(sample(c.gridX, c.gridY, 1)).toBe(1)
    }
    for (const [x, y] of [[-40, 191], [-38, 193], [0, 0], [-512, 193], [511.5, -510]]) {
      expect(sample(x, y)).toBe(0)
    }
  }, 15000)
})
