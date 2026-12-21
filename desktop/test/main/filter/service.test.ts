/**
 * 物品过滤器主进程服务测试：语音包扫描、状态检查、四份 .filter 写入/移除、试听路径穿越防护、预览与按市价重排。
 * author: wangjie
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

let mockDocsDir = ''
let mockSettings: Record<string, unknown> = {}
let mockPriceCache: unknown = null

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => (name === 'documents' ? mockDocsDir : mockDocsDir)
  }
}))

vi.mock('@main/settings/service', () => ({
  loadSettings: () => mockSettings
}))

vi.mock('@main/prices/sync', () => ({
  readCache: () => mockPriceCache
}))

vi.mock('@main/gamedata/sqlite', () => ({
  withGameDb: async (fn: (db: { exec: (sql: string) => { values: (string | null)[][] }[] }) => void) => {
    fn({
      exec: () => [
        {
          values: [
            ['currency', 'Divine Orb', '神圣石', '神聖石', '神圣石', null, null, null, 'item-icons/divine.webp'],
            ['currency', 'Crimson Copper', '猩红赤铜', '猩紅赤銅', '猩红赤铜', null, null, null, 'item-icons/copper.webp']
          ]
        }
      ]
    })
  }
}))

import {
  apply,
  catalog,
  filterDir,
  invalidateFilterCatalogCache,
  listPacks,
  preview,
  rebalanceByPrices,
  remove,
  sound,
  status
} from '@main/filter/service'
import { PROFILE_FILE, PROFILES } from '@shared/filter/model'

describe('main/filter/service', () => {
  let root: string
  let poeDir: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'pot-filter-svc-'))
    mockDocsDir = root
    poeDir = join(root, 'My Games', 'Path of Exile 2')
    mockSettings = {}
    mockPriceCache = null
    invalidateFilterCatalogCache()
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('filterDir 不存在时 status 返回 dirExists=false 且 apply 返回 no-dir', async () => {
    expect(filterDir()).toBe(poeDir)
    const st = await status()
    expect(st.dirExists).toBe(false)
    expect(st.packs).toEqual([])
    expect(st.files.every((f) => f.state === 'none')).toBe(true)

    const res = await apply()
    expect(res).toEqual({ ok: false, error: 'no-dir' })
  })

  it('listPacks 扫描含 .mp3 的子目录并排序，忽略无 mp3 目录', () => {
    mkdirSync(join(poeDir, '语音B'), { recursive: true })
    mkdirSync(join(poeDir, '语音A'), { recursive: true })
    mkdirSync(join(poeDir, '空目录'), { recursive: true })
    writeFileSync(join(poeDir, '语音B', '神圣石.mp3'), Buffer.from('mp3b'))
    writeFileSync(join(poeDir, '语音A', '任务物品.MP3'), Buffer.from('mp3a'))
    writeFileSync(join(poeDir, '语音A', 'notes.txt'), 'ignore')

    const packs = listPacks(poeDir)
    expect(packs).toEqual([
      { name: '语音A', files: ['任务物品'] },
      { name: '语音B', files: ['神圣石'] }
    ])
  })

  it('apply 写入四份 Pot-*.filter，status 转为 current，篡改后识别 stale，remove 清理四份且不碰玩家自建过滤器', async () => {
    mkdirSync(poeDir, { recursive: true })
    const userFilter = join(poeDir, 'NeverSink.filter')
    writeFileSync(userFilter, 'Show # user own filter', 'utf8')

    expect(await apply()).toEqual({ ok: true })
    for (const p of PROFILES) {
      const f = join(poeDir, `${PROFILE_FILE[p]}.filter`)
      expect(existsSync(f)).toBe(true)
      expect(readFileSync(f, 'utf8')).toContain('Show')
    }

    const st1 = await status()
    expect(st1.dirExists).toBe(true)
    expect(st1.files.every((f) => f.state === 'current')).toBe(true)

    // 模拟配置修改或文件过期 → stale
    writeFileSync(join(poeDir, `${PROFILE_FILE.speed}.filter`), '# outdated', 'utf8')
    const st2 = await status()
    expect(st2.files.find((f) => f.profile === 'speed')?.state).toBe('stale')

    expect(remove()).toEqual({ ok: true })
    for (const p of PROFILES) {
      expect(existsSync(join(poeDir, `${PROFILE_FILE[p]}.filter`))).toBe(false)
    }
    expect(existsSync(userFilter)).toBe(true)
  })

  it('sound 读取合法 mp3 为 data URL，严格拦截路径穿越与非法名称', () => {
    mkdirSync(join(poeDir, 'pack1'), { recursive: true })
    writeFileSync(join(poeDir, 'pack1', 'divine.mp3'), Buffer.from('ABC'))

    expect(sound('pack1', 'divine')).toBe(`data:audio/mpeg;base64,${Buffer.from('ABC').toString('base64')}`)
    expect(sound('pack1', 'missing')).toBeNull()
    expect(sound('../pack1', 'divine')).toBeNull()
    expect(sound('pack1', '../secret')).toBeNull()
    expect(sound('..', 'divine')).toBeNull()
    expect(sound('pack1/sub', 'divine')).toBeNull()
    expect(sound('', 'divine')).toBeNull()
  })

  it('catalog 合并热修别名（Sanguar Oil/Resin/Thread）且 preview 与 rebalanceByPrices 正常工作', async () => {
    const items = await catalog()
    expect(items.some((i) => i.en === 'Divine Orb' && i.cn === '神圣石')).toBe(true)
    expect(items.some((i) => i.en === 'Sanguar Oil')).toBe(true)

    const pv = await preview('speed')
    expect(pv.profile).toBe('speed')
    expect(pv.blocks).toBeGreaterThan(20)
    expect(pv.lines).toBeGreaterThan(100)
    expect(pv.text).toContain('Sanguar Oil')

    // 无物价缓存返回 no-prices
    expect(rebalanceByPrices(true)).toEqual({ ok: false, error: 'no-prices' })

    // 注入实时物价缓存可成功重排
    mockPriceCache = {
      version: 3,
      league: 'Conquerors of Wraeclast',
      syncedAt: '2026-12-20T00:00:00Z',
      meta: { leagues: [{ value: 'Conquerors of Wraeclast', isCurrent: true, divinePrice: 200 }], currency: [], unique: [] },
      data: {
        'currency|currency': [
          { id: 'divine', name: 'Divine Orb', iconUrl: '', category: 'currency', currentPrice: 200, quantity: 100, history: [] }
        ]
      }
    }
    const reb = rebalanceByPrices(true)
    expect(reb.ok).toBe(true)
    expect(reb.league).toBe('Conquerors of Wraeclast')
    expect(reb.divinePrice).toBe(200)
  })
})
