/**
 * 地图页显示名：同一语言下重名的地图带英文名区分。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import type { AtlasMap } from '@shared/atlas-marks'
import { mapLabels } from '@/views/atlas/shared'

const map = (areaId: string, en: string, tw: string, cn: string): AtlasMap => ({ areaId, name: { en, tw, cn }, sort: 0 })
const MAPS = [map('MapFortress', 'Fortress', '堡壘', '堡垒'), map('MapBastille', 'Bastille', '堡壘', '堡垒'), map('MapRiverside', 'Riverside', '河畔', '河畔')]

describe('mapLabels', () => {
  it('重名带英文名，其余原样；英文界面不重名不加', () => {
    const tw = mapLabels(MAPS, 'tw')
    expect([tw.get('MapFortress'), tw.get('MapBastille'), tw.get('MapRiverside')]).toEqual(['堡壘（Fortress）', '堡壘（Bastille）', '河畔'])
    expect(mapLabels(MAPS, 'en').get('MapFortress')).toBe('Fortress')
  })
})
