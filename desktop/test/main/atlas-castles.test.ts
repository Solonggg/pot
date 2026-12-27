import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CastleService } from '../../src/main/atlas-nav/castles'

const league = 'Conquerors of Wraeclast'
const payload = { data: [{ index: 0, faction: 'Ezomyte', block_x: -1, block_y: 3, adjacent_castle_indices: [] }] }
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
  it('两个窗口合并请求，按联盟隔离，短时间重新打开直接读缓存', async () => {
    const fetchData = vi.fn().mockResolvedValue(payload)
    const service = (name = league): CastleService => new CastleService(name, dir, fetchData, vi.fn())
    const a = service()
    await Promise.all([a.sync(), a.sync()])
    await service().sync()
    expect(fetchData).toHaveBeenCalledExactlyOnceWith('https://web.poecdn.com/api/endgame-castles/Conquerors%20of%20Wraeclast')
    expect(service().snapshot([], 'cn').marks).toHaveLength(1)
    expect(service('HC ' + league).snapshot([], 'cn').marks).toEqual([])
    const standard = service('Standard')
    await standard.sync()
    expect(standard.snapshot([], 'cn').status).toBe('unsupported')
    expect(fetchData).toHaveBeenCalledOnce()
  })

  it('失败保留最后一次成功的编号，限频后按官方最新归属移除易主城堡', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetchData = vi.fn().mockResolvedValueOnce(payload).mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ data: [{ ...payload.data[0], faction: 'Karui' }] })
    const a = new CastleService(league, dir, fetchData, vi.fn())
    await a.sync()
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
})
