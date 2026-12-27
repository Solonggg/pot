import { join } from 'path'
import { locateCastles, parseEzomyteCastles, type CastleDirectory } from '@shared/atlas-castles'
import type { AtlasNodeRecord } from '@shared/atlas-nav'
import { readJson, writeJsonAtomic } from '../lib/storage'

const FRESH_MS = 5 * 60_000
interface CachedCastles { league: string; updatedAt: number; payload?: unknown; blocks?: ReturnType<typeof parseEzomyteCastles> }

/** 主窗口与 HUD 共用请求和缓存。只传联盟名，离线仍可用上次成功拉取的编号。 */
export class CastleService {
  private blocks: ReturnType<typeof parseEzomyteCastles> = []
  private updatedAt = 0
  private retryAt = 0
  private status: CastleDirectory['status'] = 'idle'
  private readonly file: string

  constructor(
    readonly league: string,
    dir: string,
    private readonly fetchData: (url: string) => Promise<unknown>,
    private readonly notify: () => void
  ) {
    this.file = join(dir, `atlas-castles-${encodeURIComponent(league)}.json`)
    if (!/\bConquerors of Wraeclast$/i.test(league)) {
      this.status = 'unsupported'
      return
    }
    const cached = readJson<CachedCastles | null>(this.file, null)
    if (cached?.league !== league || !Number.isSafeInteger(cached.updatedAt) ||
        cached.updatedAt <= 0 || cached.updatedAt > Date.now()) return
    try {
      if (Array.isArray(cached.blocks)) {
        this.blocks = cached.blocks.map(({ block, index, frontline }) => {
          if (!Number.isSafeInteger(index) || index < 0 || typeof block !== 'string' ||
              !/^-?\d+,-?\d+$/.test(block) || typeof frontline !== 'boolean') throw new Error('Invalid castle cache')
          return { block, index, frontline }
        })
      } else {
        this.blocks = parseEzomyteCastles(cached.payload)
        writeJsonAtomic(this.file, { league, updatedAt: cached.updatedAt, blocks: this.blocks })
      }
      this.updatedAt = cached.updatedAt
      if (Date.now() - this.updatedAt < FRESH_MS) this.status = 'ready'
    } catch { /* 无效缓存由首次同步替换。 */ }
  }

  snapshot(nodes: AtlasNodeRecord[], lang: 'cn' | 'tw' | 'en'): CastleDirectory {
    return {
      league: this.league, updatedAt: this.updatedAt, status: this.status,
      marks: locateCastles(this.blocks, nodes, lang)
    }
  }

  async sync(): Promise<void> {
    if (this.status === 'loading' || this.status === 'unsupported' || Date.now() < this.retryAt ||
        Date.now() - this.updatedAt < FRESH_MS) return
    this.status = 'loading'
    this.notify()
    try {
      const payload = await this.fetchData(`https://web.poecdn.com/api/endgame-castles/${encodeURIComponent(this.league)}`)
      this.blocks = parseEzomyteCastles(payload)
      this.updatedAt = Date.now()
      this.status = 'ready'
      try {
        writeJsonAtomic(this.file, { league: this.league, updatedAt: this.updatedAt, blocks: this.blocks })
      } catch (error) {
        console.warn('[atlas] Failed to cache castles', error)
      }
    } catch (error) {
      this.status = 'error'
      this.retryAt = Date.now() + 60_000
      console.warn('[atlas] Castle sync failed', error)
    } finally {
      this.notify()
    }
  }
}
