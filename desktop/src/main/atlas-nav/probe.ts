/**
 * pot-atlas-probe.exe 独立只读探针 Sidecar 生命周期管理器（NDJSON over stdio）。
 * 仅在用户显式启用 probeEnabled 时启动；默认纯只读权限，按需切换 camera-write 权限。
 * author: wangjie
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { app } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'
import {
  classifyNodeKind,
  gridKey,
  type AtlasBookmarkEntry,
  type AtlasBookmarkState,
  type AtlasBookmarkTarget,
  type AtlasJumpMode,
  type AtlasJumpState,
  type AtlasNodeRecord,
  type AtlasViewport,
  type InGameSearchTags
} from '@shared/atlas-nav'

const PROBE_BIN = process.platform === 'win32' ? 'pot-atlas-probe.exe' : 'pot-atlas-probe'

export function atlasProbePath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'bin', PROBE_BIN)
    : join(app.getAppPath(), 'resources', 'bin', PROBE_BIN)
}

export interface ProbeStatusEvent {
  attached: boolean
  pid: number
  atlasOpen: boolean
  gameFocused: boolean
  gameRect: { x: number; y: number; w: number; h: number } | null
  message: string
}

export interface ProbeFrameEvent {
  atlasOpen: boolean
  viewport: AtlasViewport | null
  nodes: AtlasNodeRecord[]
  edges: [string, string][]
  bookmarks: AtlasBookmarkEntry[]
}

export interface ProbeJumpEvent {
  state: AtlasJumpState
  message: string
}

export interface ProbeBookmarkEvent {
  state: AtlasBookmarkState
  message: string
}

export interface AtlasProbeCallbacks {
  onStatus(ev: ProbeStatusEvent): void
  onFrame(ev: ProbeFrameEvent): void
  onJump(ev: ProbeJumpEvent): void
  onBookmark(ev: ProbeBookmarkEvent): void
  onExit(err: string | null): void
}

interface RawNode {
  gx: number
  gy: number
  wx: number
  wy: number
  sx: number | null
  sy: number | null
  id: string
  name: string
  b: number
  acc: boolean
  done: boolean
  fail: boolean
  rr: number | null
  rtId?: string | null
  ru: number | null
  hrId: string | null
  hrName: string | null
  hrSc: boolean
}

function parseRect(raw: unknown): { x: number; y: number; w: number; h: number } | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null
  const [x, y, w, h] = raw.map(Number)
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null
  return { x, y, w, h }
}

export class AtlasProbeClient {
  private child: ChildProcessWithoutNullStreams | null = null
  private buf = ''

  constructor(private readonly cb: AtlasProbeCallbacks) {}

  get running(): boolean {
    return this.child !== null && !this.child.killed
  }

  start(allowWrite: boolean): { ok: boolean; error?: string } {
    if (this.running) {
      this.sendConfig(280, allowWrite)
      return { ok: true }
    }
    if (process.platform !== 'win32') {
      return { ok: false, error: '异界实时探针仅支持 Windows 客户端' }
    }
    const exe = atlasProbePath()
    if (!existsSync(exe)) {
      return { ok: false, error: `探针程序缺失：${exe}` }
    }

    this.buf = ''
    const child = spawn(exe, [], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    })
    this.child = child

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      if (this.child !== child) return
      this.buf += chunk
      let idx = this.buf.indexOf('\n')
      while (idx >= 0) {
        const line = this.buf.slice(0, idx).trim()
        this.buf = this.buf.slice(idx + 1)
        if (line) this.handleLine(line)
        idx = this.buf.indexOf('\n')
      }
    })

    let stderrText = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      stderrText = (stderrText + chunk).slice(-400)
    })

    const finish = (message: string | null): void => {
      if (this.child !== child) return
      this.child = null
      this.cb.onExit(message)
    }
    child.on('error', (err) => finish(err.message))
    child.stdin.on('error', (err) => {
      if (this.child !== child) return
      child.kill()
      finish(err.message)
    })
    child.on('exit', (code) => {
      finish(code === 0 ? null : stderrText.trim() || `探针进程退出（code=${code ?? 'null'}）`)
    })

    this.sendConfig(280, allowWrite)
    return { ok: true }
  }

  stop(): void {
    if (!this.child) return
    const proc = this.child
    this.child = null
    try {
      proc.stdin.write('{"cmd":"quit"}\n')
    } catch {
      /* ignore */
    }
    setTimeout(() => {
      try {
        if (!proc.killed) proc.kill()
      } catch {
        /* ignore */
      }
    }, 300).unref()
  }

  sendConfig(pollMs: number, allowWrite: boolean): void {
    this.send({ cmd: 'config', pollMs, allowWrite })
  }

  sendSearchTags(tags: InGameSearchTags): void {
    const recruits = Object.entries(tags.recruitByRow).map(([k, v]) => [Number(k), v])
    const troops = Object.entries(tags.recruitByTroopId)
    const rewards = Object.entries(tags.rewardById)
    this.send({ cmd: 'search_tags', recruits, troops, rewards })
  }

  sendJump(mode: AtlasJumpMode, worldX: number, worldY: number, grid?: { x: number; y: number }): void {
    this.send({
      cmd: 'jump',
      mode,
      worldX,
      worldY,
      ...(grid ? { gridX: grid.x, gridY: grid.y } : {})
    })
  }

  abortJump(): void {
    this.send({ cmd: 'abort_jump' })
  }

  sendBookmark(mode: AtlasJumpMode, targets: AtlasBookmarkTarget[]): void {
    const packed = targets.map((t) => [t.worldX, t.worldY, Math.round(t.gridX), Math.round(t.gridY), t.label])
    this.send({ cmd: 'bookmark', mode, targets: packed })
  }

  abortBookmark(): void {
    this.send({ cmd: 'abort_bookmark' })
  }

  private send(payload: Record<string, unknown>): void {
    if (!this.child || this.child.killed) return
    try {
      this.child.stdin.write(`${JSON.stringify(payload)}\n`)
    } catch {
      /* ignore */
    }
  }

  private handleLine(line: string): void {
    let obj: Record<string, unknown>
    try {
      obj = JSON.parse(line) as Record<string, unknown>
    } catch {
      return
    }
    const type = obj.type
    if (type === 'status') {
      this.cb.onStatus({
        attached: !!obj.attached,
        pid: Number(obj.pid) || 0,
        atlasOpen: !!obj.atlasOpen,
        gameFocused: !!obj.gameFocused,
        gameRect: parseRect(obj.gameRect),
        message: typeof obj.message === 'string' ? obj.message : ''
      })
      return
    }
    if (type === 'jump') {
      const st = obj.state
      const state: AtlasJumpState =
        st === 'flying' || st === 'centering' || st === 'arrived' || st === 'aborted' || st === 'error'
          ? st
          : 'idle'
      this.cb.onJump({
        state,
        message: typeof obj.message === 'string' ? obj.message : ''
      })
      return
    }
    if (type === 'bookmark') {
      const st = obj.state
      const state: AtlasBookmarkState =
        st === 'running' || st === 'done' || st === 'aborted' || st === 'error' ? st : 'idle'
      this.cb.onBookmark({
        state,
        message: typeof obj.message === 'string' ? obj.message : ''
      })
      return
    }
    if (type === 'frame') {
      const now = Date.now()
      const rawNodes = Array.isArray(obj.nodes) ? (obj.nodes as RawNode[]) : []
      const nodes: AtlasNodeRecord[] = rawNodes.map((r) => ({
        key: gridKey(r.gx, r.gy),
        gridX: r.gx,
        gridY: r.gy,
        worldX: r.wx,
        worldY: r.wy,
        worldZ: 0,
        screenX: r.sx,
        screenY: r.sy,
        loaded: true,
        areaId: r.id,
        name: r.name,
        biome: r.b ?? 0,
        accessible: !!r.acc,
        completed: !!r.done,
        failed: !!r.fail,
        kind: classifyNodeKind(r.id),
        recruitRow: r.rr,
        recruitTroopId: r.rtId ?? null,
        recruitUnits: r.ru,
        hideoutRewardId: r.hrId,
        hideoutRewardName: r.hrName,
        hideoutScarce: !!r.hrSc,
        lastSeenAt: now
      }))
      const rawEdges = Array.isArray(obj.edges) ? (obj.edges as number[][]) : []
      const edges: [string, string][] = []
      for (const e of rawEdges) {
        if (Array.isArray(e) && e.length === 4) {
          edges.push([gridKey(e[0], e[1]), gridKey(e[2], e[3])])
        }
      }
      const rawVp = obj.viewport as Record<string, unknown> | null
      const viewport: AtlasViewport | null = rawVp
        ? {
            centerX: Number(rawVp.centerX) || 0,
            centerY: Number(rawVp.centerY) || 0,
            worldWidth: Number(rawVp.worldWidth) || 1200,
            worldHeight: Number(rawVp.worldHeight) || 720,
            screenW: Number(rawVp.screenW) || 1920,
            screenH: Number(rawVp.screenH) || 1080,
            gameRect: parseRect(rawVp.gameRect) ?? undefined
          }
        : null
      const rawBookmarks = Array.isArray(obj.bookmarks) ? (obj.bookmarks as unknown[][]) : []
      const bookmarks: AtlasBookmarkEntry[] = []
      for (const b of rawBookmarks) {
        if (Array.isArray(b) && b.length >= 3) {
          const gx = Number(b[0])
          const gy = Number(b[1])
          if (!Number.isFinite(gx) || !Number.isFinite(gy)) continue
          bookmarks.push({
            gridX: Math.round(gx),
            gridY: Math.round(gy),
            nodeKey: gridKey(Math.round(gx), Math.round(gy)),
            label: typeof b[2] === 'string' ? b[2] : '',
            icon: Number(b[3]) || 0
          })
        }
      }
      this.cb.onFrame({
        atlasOpen: !!obj.atlasOpen,
        viewport,
        nodes,
        edges,
        bookmarks
      })
    }
  }
}
