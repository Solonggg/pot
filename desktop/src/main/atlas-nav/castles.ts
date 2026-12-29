import { join } from 'path'
import {
  hasCastleGrid, isCastleFaction, locateCastles, mergeCastleBlocks, parseCastles,
  type CastleBlock, type CastleDirectory, type CastleFaction
} from '@shared/atlas-castles'
import type { AtlasNodeRecord } from '@shared/atlas-nav'
import { readJson, writeJsonAtomic } from '../lib/storage'

const FRESH_MS = 5 * 60_000
const RETRY_MS = 60_000
interface CachedCastles {
  league: string
  updatedAt: number
  faction?: CastleFaction
  payload?: unknown
  blocks?: CastleBlock[]
}

/** 主窗口与 HUD 共用联盟战况。玩家阵营只认游戏城堡表头，城堡归属只认官方接口。 */
export class CastleService {
  private blocks: CastleBlock[] = []
  private faction: CastleFaction | null = null
  private gameTotal: number | null = null
  private gamePid = 0
  private updatedAt = 0
  private retryAt = 0
  private status: CastleDirectory['status'] = 'idle'
  private readonly file: string
  private readonly marksFile: string
  private marked = new Set<number>()

  constructor(
    readonly league: string,
    dir: string,
    private readonly fetchData: (url: string) => Promise<unknown>,
    private readonly notify: () => void
  ) {
    this.file = join(dir, `atlas-castles-${encodeURIComponent(league)}.json`)
    this.marksFile = join(dir, `atlas-castle-marks-${encodeURIComponent(league)}.json`)
    if (!/\bConquerors of Wraeclast$/i.test(league)) {
      this.status = 'unsupported'
      return
    }
    // 手动标记不随战况刷新或探索缓存重建而丢失。
    const saved = readJson<unknown>(this.marksFile, [])
    if (Array.isArray(saved)) {
      for (const index of saved) if (Number.isSafeInteger(index) && index >= 0) this.marked.add(index)
    }
    const cached = readJson<CachedCastles | null>(this.file, null)
    if (cached?.league !== league || !Number.isSafeInteger(cached.updatedAt) ||
        cached.updatedAt < 0 || cached.updatedAt > Date.now()) return
    if (isCastleFaction(cached.faction)) this.faction = cached.faction
    try {
      if (Array.isArray(cached.blocks)) {
        // 旧版只存艾兹麦分区。保留离线编号，不能用它推断玩家阵营或阻塞第一次全量同步。
        const legacy = cached.blocks.length > 0 && cached.blocks.every((b) => b.faction === undefined)
        this.blocks = cached.blocks.map((item) => {
          const { block, index, frontline, faction, archived } = item
          if (!Number.isSafeInteger(index) || index < 0 || typeof block !== 'string' ||
              !/^-?\d+,-?\d+$/.test(block) || typeof frontline !== 'boolean' ||
              (archived != null && archived !== 'destroyed' && archived !== 'missing') ||
              (!legacy && !isCastleFaction(faction) && !(archived && faction === null))) throw new Error('Invalid castle cache')
          const grid = hasCastleGrid(item) ? { gridX: item.gridX, gridY: item.gridY } : {}
          return { block, index, frontline, faction: legacy ? 'Ezomyte' : faction, archived, ...grid }
        })
        if (!legacy && this.blocks.length) this.updatedAt = cached.updatedAt
      } else {
        this.blocks = parseCastles(cached.payload)
        this.updatedAt = cached.updatedAt
        this.persist()
      }
      if (this.updatedAt && Date.now() - this.updatedAt < FRESH_MS) this.status = 'ready'
    } catch { /* 无效缓存由首次同步替换。 */ }
  }

  private persist(): void {
    try {
      writeJsonAtomic(this.file, {
        league: this.league, updatedAt: this.updatedAt, faction: this.faction, blocks: this.blocks
      })
    } catch (error) {
      console.warn('[atlas] Failed to cache castles', error)
    }
  }

  setGamePid(pid: number): void {
    if (this.gamePid === pid) return
    this.gamePid = pid
    this.gameTotal = null
  }

  observe(pid: number, faction: CastleFaction, total: number): void {
    if (!pid || pid !== this.gamePid || this.status === 'unsupported' ||
        !isCastleFaction(faction) || !Number.isSafeInteger(total) || total < 0 || total > 1000 ||
        (this.faction === faction && this.gameTotal === total)) return
    const changed = this.faction !== faction
    this.faction = faction
    this.gameTotal = total
    if (changed) this.persist()
    this.notify()
    void this.sync()
  }

  clearPositions(): void {
    this.blocks = this.blocks.map(({ gridX, gridY, ...block }) => block)
    this.persist()
  }

  setMarked(index: number, marked: boolean): boolean {
    if (!Number.isSafeInteger(index) || typeof marked !== 'boolean' || !this.blocks.some((b) => b.index === index)) return false
    if (this.marked.has(index) === marked) return true
    const next = new Set(this.marked)
    if (marked) next.add(index)
    else next.delete(index)
    try {
      writeJsonAtomic(this.marksFile, [...next].sort((a, b) => a - b))
      this.marked = next
      return true
    } catch (error) {
      console.warn('[atlas] Failed to save castle marks', error)
      return false
    }
  }

  snapshot(nodes: AtlasNodeRecord[], lang: 'cn' | 'tw' | 'en'): CastleDirectory {
    const located = locateCastles(this.blocks, nodes, lang)
    let changed = false
    for (const [i, mark] of located.entries()) {
      mark.marked = this.marked.has(mark.index)
      const { target } = mark
      const block = this.blocks[i]
      if (!target || (block.gridX === target.gridX && block.gridY === target.gridY)) continue
      block.gridX = target.gridX
      block.gridY = target.gridY
      changed = true
    }
    if (changed) this.persist()
    return {
      league: this.league, updatedAt: this.updatedAt, status: this.status,
      faction: this.faction, gameTotal: this.gameTotal,
      marks: located.filter((m) => !m.archived && m.faction === this.faction),
      recorded: located.filter((m, i) => !!m.target || hasCastleGrid(this.blocks[i]))
    }
  }

  async sync(): Promise<void> {
    // CDN 可能落后于游戏，计数不一致时缩短复查间隔，但两个窗口仍共用一个请求。
    const count = this.blocks.filter((b) => !b.archived && b.faction === this.faction).length
    const ttl = this.gameTotal !== null && count !== this.gameTotal ? RETRY_MS : FRESH_MS
    if (this.status === 'loading' || this.status === 'unsupported' || Date.now() < this.retryAt ||
        (this.updatedAt > 0 && Date.now() - this.updatedAt < ttl)) return
    this.status = 'loading'
    this.notify()
    try {
      const payload = await this.fetchData(`https://web.poecdn.com/api/endgame-castles/${encodeURIComponent(this.league)}`)
      this.blocks = mergeCastleBlocks(this.blocks, parseCastles(payload))
      this.updatedAt = Date.now()
      this.status = 'ready'
      this.persist()
    } catch (error) {
      this.status = 'error'
      this.retryAt = Date.now() + RETRY_MS
      console.warn('[atlas] Castle sync failed', error)
    } finally {
      this.notify()
    }
  }
}
