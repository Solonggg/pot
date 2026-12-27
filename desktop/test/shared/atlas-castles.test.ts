import { describe, expect, it } from 'vitest'
import { locateCastles, parseEzomyteCastles } from '@shared/atlas-castles'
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

describe('Pot 艾兹麦城堡', () => {
  it('按官方编号保留同领主多城，负坐标向下取整，建筑样式与实际归属分离', () => {
    const blocks = parseEzomyteCastles(payload)
    const result = locateCastles(blocks, [castle(-17, 47), castle(-16, 32), castle(-19, 36, 'Conquerors_Castle_Ezomyte')], 'tw')
    expect(result.map((m) => [m.index, m.target?.nodeKey, m.frontline])).toEqual([[7, '-17,47', true], [19, '-16,32', true]])
    expect(result[1].target).toEqual({ label: '城堡#19', nodeKey: '-16,32', gridX: -16, gridY: 32, worldX: -2688, worldY: -672 })
    const revealed = { ...castle(-16, 32), loaded: true, pinVisible: false }
    expect(locateCastles(blocks, [revealed], 'cn')[1].target?.nodeKey).toBe('-16,32')
    expect(JSON.stringify([blocks, result])).not.toContain('account')
  })

  it('未探索或同区块有多个 PvP 城堡时禁用跳转，新增节点后自动定位', () => {
    const blocks = parseEzomyteCastles(payload)
    expect(locateCastles(blocks, [castle(-18, 36), castle(-20, 36)], 'cn').map((m) => m.target)).toEqual([null, null])
    expect(locateCastles(blocks, [castle(-18, 36)], 'en')[0].target?.label).toBe('Castle #7')
  })

  it('排除已毁城堡，保留编号 0 且不将已毁邻居算为前线', () => {
    const data = [row(0, -2), { ...row(3, -1, 'Karui'), flags: { Destroyed: true } },
      { ...row(4, 0), flags: { Destroyed: true } }]
    expect(parseEzomyteCastles({ data })).toEqual([expect.objectContaining({ index: 0, frontline: false })])
  })

  it('拒绝空响应、重复编号和重复区块', () => {
    for (const data of [[], [null], [row(1, 0), row(1, 1)], [row(2, 0), row(3, 0)]]) {
      expect(() => parseEzomyteCastles({ data })).toThrow()
    }
  })
})
