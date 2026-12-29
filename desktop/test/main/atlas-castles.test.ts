import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CastleService } from '../../src/main/atlas-nav/castles'
import { gridToWorld, type AtlasNodeRecord } from '@shared/atlas-nav'

const league = 'Conquerors of Wraeclast'
const payload = { data: [{ index: 0, account: 'Test#1111', faction: 'Ezomyte', block_x: -1, block_y: 3, adjacent_castle_indices: [] }] }
let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pot-castles-'))
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

describe('城堡同步', () => {
  it('手动勾选按联盟和官方编号保存，离线重开、未定位、切换阵营和清空坐标均保留，取消也落盘', async () => {
    const fetchData = vi.fn().mockResolvedValue(payload)
    const service = (name = league) => new CastleService(name, dir, fetchData, vi.fn())
    const a = service()
    await a.sync()
    a.setGamePid(5)
    a.observe(5, 'Ezomyte', 1)
    expect(a.snapshot([], 'cn').marks[0]).toMatchObject({ index: 0, target: null, marked: false })
    expect(a.setMarked(123, true)).toBe(false)
    expect(a.setMarked(0, 'false' as unknown as boolean)).toBe(false)
    expect(a.setMarked(0, true)).toBe(true)
    expect(a.setMarked(0, true)).toBe(true)
    const file = join(dir, 'atlas-castle-marks-' + encodeURIComponent(league) + '.json')
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual([0])
    a.observe(5, 'Karui', 0)
    a.clearPositions()
    a.observe(5, 'Ezomyte', 1)
    const b = service()
    expect(b.snapshot([], 'tw').marks[0].marked).toBe(true)
    expect(fetchData).toHaveBeenCalledOnce()
    const other = service('HC ' + league)
    await other.sync()
    other.setGamePid(5)
    other.observe(5, 'Ezomyte', 1)
    expect(other.snapshot([], 'tw').marks[0].marked).toBe(false)
    expect(b.setMarked(0, false)).toBe(true)
    expect(service().snapshot([], 'cn').marks[0].marked).toBe(false)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual([])
  })

  it('写入失败不显示未保存的勾选', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const a = new CastleService(league, dir, async () => payload, vi.fn())
    await a.sync()
    a.setGamePid(5)
    a.observe(5, 'Ezomyte', 1)
    mkdirSync(join(dir, 'atlas-castle-marks-' + encodeURIComponent(league) + '.json'))
    expect(a.setMarked(0, true)).toBe(false)
    expect(a.snapshot([], 'cn').marks[0].marked).toBe(false)
  })

  it('两个窗口合并请求，按联盟隔离，短时间重新打开直接读缓存', async () => {
    const fetchData = vi.fn().mockResolvedValue(payload)
    const service = (name = league): CastleService => new CastleService(name, dir, fetchData, vi.fn())
    const a = service()
    await Promise.all([a.sync(), a.sync()])
    expect(a.snapshot([], 'tw').faction).toBeNull()
    a.setGamePid(10)
    a.observe(10, 'Ezomyte', 1)
    await service().sync()
    expect(fetchData).toHaveBeenCalledExactlyOnceWith('https://web.poecdn.com/api/endgame-castles/Conquerors%20of%20Wraeclast')
    expect(service().snapshot([], 'cn').marks).toHaveLength(1)
    expect(service('HC ' + league).snapshot([], 'cn').marks).toEqual([])
    const standard = service('Standard')
    await standard.sync()
    expect(standard.snapshot([], 'cn').status).toBe('unsupported')
    expect(fetchData).toHaveBeenCalledOnce()
  })

  it('迁移旧缓存并在后续刷新时只保存阵营、区块、编号和前线状态', async () => {
    const file = join(dir, 'atlas-castles-' + encodeURIComponent(league) + '.json')
    writeFileSync(file, JSON.stringify({ league, updatedAt: Date.now(), payload }))
    const a = new CastleService(league, dir, async () => payload, vi.fn())
    a.setGamePid(10)
    a.observe(10, 'Ezomyte', 1)
    expect(a.snapshot([], 'tw').marks[0].index).toBe(0)
    for (let n = 0; n < 2; n++) {
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
        league, updatedAt: Date.now(), faction: 'Ezomyte', blocks: [{ index: 0, block: '-1,3', frontline: false, faction: 'Ezomyte' }]
      })
      vi.advanceTimersByTime(300_001)
      await a.sync()
    }
  })

  it('失败保留最后一次成功的编号，限频后按官方最新归属移除易主城堡', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetchData = vi.fn().mockResolvedValueOnce(payload).mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ data: [{ ...payload.data[0], faction: 'Karui' }] })
    const a = new CastleService(league, dir, fetchData, vi.fn())
    await a.sync()
    a.setGamePid(10)
    a.observe(10, 'Ezomyte', 1)
    vi.advanceTimersByTime(300_001)
    const b = new CastleService(league, dir, fetchData, vi.fn())
    await b.sync()
    await b.sync()
    expect(fetchData).toHaveBeenCalledTimes(2)
    expect(b.snapshot([], 'tw')).toMatchObject({ status: 'error', marks: [{ index: 0 }] })
    vi.advanceTimersByTime(60_000)
    await b.sync()
    expect(b.snapshot([], 'tw')).toMatchObject({ status: 'ready', marks: [] })
  })

  it('旧版艾兹麦单阵营文件不阻塞首次同步，换阵营、重开游戏与旧进程消息互不串台', async () => {
    const file = join(dir, 'atlas-castles-' + encodeURIComponent(league) + '.json')
    writeFileSync(file, JSON.stringify({ league, updatedAt: Date.now(), blocks: [{ index: 0, block: '-1,3', frontline: false }] }))
    const data = [payload.data[0], { ...payload.data[0], index: 70, block_x: -17, faction: 'Karui' },
      { ...payload.data[0], index: 32, block_x: 21, faction: 'Maraketh' }]
    const fetchData = vi.fn().mockResolvedValue({ data })
    const a = new CastleService(league, dir, fetchData, vi.fn())
    expect(a.snapshot([], 'tw')).toMatchObject({ faction: null, marks: [] })
    await a.sync()
    expect(fetchData).toHaveBeenCalledOnce()
    a.setGamePid(100)
    a.observe(100, 'Ezomyte', 1)
    a.observe(100, 'Karui', 1)
    expect(a.snapshot([], 'tw')).toMatchObject({ faction: 'Karui', gameTotal: 1, marks: [{ index: 70 }] })
    a.setGamePid(101)
    a.observe(100, 'Ezomyte', 1)
    expect(a.snapshot([], 'tw')).toMatchObject({ faction: 'Karui', gameTotal: null })
    a.observe(101, 'Maraketh', 1)
    a.observe(101, 'Karui', -1)
    expect(a.snapshot([], 'tw')).toMatchObject({ faction: 'Maraketh', gameTotal: 1, marks: [{ index: 32 }] })
    expect(fetchData).toHaveBeenCalledOnce()
    expect(readFileSync(file, 'utf8')).not.toContain('Test#')
    const offline = new CastleService(league, dir, fetchData, vi.fn())
    expect(offline.snapshot([], 'cn')).toMatchObject({ faction: 'Maraketh', gameTotal: null, marks: [{ index: 32 }] })
  })

  it('请求期间换阵营按最新表头过滤，游戏城数领先于官方时每分钟至多复查一次', async () => {
    const karui = { ...payload.data[0], index: 70, block_x: -17, faction: 'Karui' }
    const fetchData = vi.fn().mockResolvedValueOnce(payload).mockResolvedValue({ data: [karui] })
    const a = new CastleService(league, dir, fetchData, vi.fn())
    a.setGamePid(101)
    const pending = a.sync()
    a.observe(101, 'Ezomyte', 1)
    a.observe(101, 'Karui', 1)
    await pending
    expect(a.snapshot([], 'cn')).toMatchObject({ faction: 'Karui', gameTotal: 1, marks: [] })
    vi.advanceTimersByTime(59_999)
    await a.sync()
    expect(fetchData).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(1)
    await a.sync()
    expect(a.snapshot([], 'cn').marks).toMatchObject([{ index: 70 }])
    vi.advanceTimersByTime(60_000)
    await a.sync()
    expect(fetchData).toHaveBeenCalledTimes(2)
  })

  it('同编号易主不重复，接口缺失、销毁、重启后仍保留旧坐标，新增城堡只补充', async () => {
    const karui = { ...payload.data[0], index: 70, block_x: -2, faction: 'Karui' }
    const changed = { ...payload.data[0], faction: 'Karui' }
    const fetchData = vi.fn().mockResolvedValueOnce(payload).mockResolvedValueOnce({ data: [karui, changed] })
      .mockResolvedValueOnce({ data: [karui] })
      .mockResolvedValueOnce({ data: [karui, { ...changed, flags: { Destroyed: true } }] })
    const service = () => new CastleService(league, dir, fetchData, vi.fn())
    const a = service()
    const castle = (gridX: number): AtlasNodeRecord => ({
      gridX, gridY: 49, key: gridX + ',49', worldX: gridToWorld(gridX, 49).x, worldY: gridToWorld(gridX, 49).y,
      areaId: 'Conquerors_Castle_MarakethPvP', name: '城堡', kind: 'castle', biome: 0, loaded: false,
      failed: false, accessible: false, completed: true, lastSeenAt: 1
    })
    await a.sync()
    a.setGamePid(5)
    a.observe(5, 'Ezomyte', 1)
    expect(a.snapshot([castle(-4)], 'cn').recorded[0].target?.nodeKey).toBe('-4,49')
    vi.advanceTimersByTime(300_001)
    const pending = a.sync()
    expect(a.setMarked(0, true)).toBe(true)
    await pending
    a.observe(5, 'Karui', 2)
    expect(a.snapshot([castle(-23)], 'cn').marks.map((m) => m.target?.nodeKey)).toEqual(['-4,49', '-23,49'])
    expect(a.snapshot([], 'cn').marks.map((m) => m.marked)).toEqual([true, false])
    for (const state of ['missing', 'destroyed']) {
      vi.advanceTimersByTime(300_001)
      await a.sync()
      const snapshot = service().snapshot([], 'cn')
      expect(snapshot.marks.map((m) => m.index)).toEqual([70])
      expect(snapshot.recorded.map((m) => m.marked)).toEqual([true, false])
      expect(snapshot.recorded.map((m) => [m.index, m.target?.nodeKey, m.archived]))
        .toEqual([[0, '-4,49', state], [70, '-23,49', undefined]])
    }
    expect(a.snapshot([castle(-4), castle(-5)], 'cn').recorded[0].target).toBeNull()
    a.clearPositions()
    expect(service().snapshot([], 'tw').recorded).toHaveLength(0)
  })
})
