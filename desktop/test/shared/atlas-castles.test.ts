import { describe, expect, it } from 'vitest'
import { locateCastles, parseCastles } from '@shared/atlas-castles'
import { gridKey, gridToWorld, type AtlasNodeRecord } from '@shared/atlas-nav'

const row = (index: number, x: number, faction = 'Ezomyte') => ({
  index, block_x: x, block_y: 2, faction, account: 'Example#1234',
  adjacent_castle_indices: [0, 3], flags: {}
})
const payload = { data: [
  row(19, -1), row(7, -2), { ...row(0, 0, 'Karui'), flags: { Destroyed: true } },
  { ...row(3, 1, 'Maraketh'), account: null }
] }
function castle(gridX: number, gridY: number, areaId = 'Conquerors_Castle_MarakethPvP'): AtlasNodeRecord {
  const { x, y } = gridToWorld(gridX, gridY)
  return {
    key: gridKey(gridX, gridY), gridX, gridY, worldX: x, worldY: y, kind: 'castle',
    loaded: false, accessible: false, completed: true, failed: false, areaId, name: '', lastSeenAt: 1, biome: 0
  }
}

describe('Pot 阵营城堡', () => {
  it('按官方编号保留同领主多城，负坐标向下取整，建筑样式与实际归属分离', () => {
    const all = parseCastles(payload).filter((b) => !b.archived)
    expect(all.map(({ index, faction, frontline }) => [index, faction, frontline])).toEqual([
      [3, 'Maraketh', false], [7, 'Ezomyte', true], [19, 'Ezomyte', true]
    ])
    const blocks = all.filter((b) => b.faction === 'Ezomyte')
    const result = locateCastles(blocks, [castle(-17, 47), castle(-16, 32), castle(-19, 36, 'Conquerors_Castle_Ezomyte')], 'tw')
    expect(result.map((m) => [m.index, m.target?.nodeKey, m.frontline])).toEqual([[7, '-17,47', true], [19, '-16,32', true]])
    expect(result[1].target).toEqual({ label: '城堡#19', nodeKey: '-16,32', gridX: -16, gridY: 32, worldX: -2688, worldY: -672 })
    const revealed = { ...castle(-16, 32), loaded: true, pinVisible: false }
    expect(locateCastles(blocks, [revealed], 'cn')[1].target?.nodeKey).toBe('-16,32')
    expect(JSON.stringify([blocks, result])).not.toContain('account')
  })

  it('未探索或同区块有多个 PvP 城堡时禁用跳转，新增节点后自动定位', () => {
    const blocks = parseCastles(payload).filter((b) => b.faction === 'Ezomyte')
    expect(locateCastles(blocks, [castle(-18, 36), castle(-20, 36)], 'cn').map((m) => m.target)).toEqual([null, null])
    expect(locateCastles(blocks, [castle(-18, 36)], 'en')[0].target?.label).toBe('Castle #7')
  })

  it('已毁城堡保留编号并移出当前战况，保留编号 0 且不将已毁邻居算为前线', () => {
    const data = [row(0, -2), { ...row(3, -1, 'Karui'), flags: { Destroyed: true } },
      { ...row(4, 0), flags: { Destroyed: true } }]
    const blocks = parseCastles({ data })
    expect(blocks.filter((b) => !b.archived)).toEqual([expect.objectContaining({ index: 0, frontline: false })])
    expect(blocks.filter((b) => b.archived === 'destroyed').map((b) => b.index)).toEqual([3, 4])
  })

  it('前线按各城实际阵营计算，卡鲁和马拉克斯互为敌人，同阵营相邻不算前线', () => {
    const data = [row(0, 0, 'Karui'), row(3, 1, 'Maraketh'), { ...row(6, 2, 'Karui'), adjacent_castle_indices: [0] }]
    const blocks = parseCastles({ data })
    expect(blocks.map((b) => b.frontline)).toEqual([true, true, false])
    expect(locateCastles(blocks, [castle(1, 32), castle(17, 32)], 'tw').map((item) => item.target?.nodeKey))
      .toEqual(['1,32', '17,32', undefined])
  })

  it('只统计有近距离直连的已完成地图，排除自动完成的征服点、失败、跨区和重复边', () => {
    const c = castle(-17, 47)
    const map = (x: number, y: number) => ({ ...castle(x, y, 'MapCrypt'), name: '静谧陵墓', kind: 'normal' as const })
    const a = map(-16, 48), b = map(-18, 45)
    const adjacent = [
      { ...map(-18, 47), areaId: 'Conquerors_Docks_Endgame', kind: 'mission' as const },
      { ...map(-17, 48), areaId: 'Conquerors_Endgame_Recruit', kind: 'recruit' as const },
      { ...map(-17, 46), failed: true }, { ...map(-16, 46), completed: false },
      map(-17, 51), a, b
    ]
    const edges: [string, string][] = adjacent.map((m) => [m.key, c.key])
    edges.push([c.key, b.key])
    const blocks = parseCastles({ data: [row(70, -2, 'Karui')] })
    const nodes = [c, ...adjacent, map(-18, 48)]
    const mark = locateCastles(blocks, nodes, 'cn', edges)[0]
    expect(mark.completedMaps?.map((m) => [m.gridX, m.gridY])).toEqual([[-16, 48], [-18, 45]])
    a.completed = b.completed = false
    expect(locateCastles(blocks, nodes, 'cn', edges)[0].completedMaps).toBeUndefined()
  })

  it('拒绝空响应、重复编号和重复区块', () => {
    for (const data of [[], [null], [row(1, 0), row(1, 1)], [row(2, 0), row(3, 0)]]) {
      expect(() => parseCastles({ data })).toThrow()
    }
  })
})
