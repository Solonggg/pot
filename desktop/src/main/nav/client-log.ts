/**
 * 零读内存 PoE2 Client.txt 进图日志尾部监听与解析器：
 *   - 仅以只读方式跟踪 <gamePath>/logs/Client.txt 新增字节（绝不触碰游戏进程内存）；
 *   - 兼容英文（You have entered <Zone>.）、繁中（你已進入<Zone>。）、简中（你已进入<Zone>。）；
 *   - 启动挂载时回扫末尾 32KB 自动捕获玩家当前已在的区域，随后 800ms 轻量增量轮询（支持日志清空/轮转）。
 *
 * author: wangjie
 */
import { existsSync, openSync, readSync, closeSync, statSync } from 'fs'
import { join } from 'path'

/** 解析单行 Client.txt 日志，提取进图区域名；非进图行返回 null。 */
export function parseClientLogZone(line: string): string | null {
  // 英文官方客户端：2026/12/17 01:23:45 ... [INFO Client 1234] : You have entered Clearfell.
  const en = line.match(/:\s*You have entered\s+(.+?)\.\s*$/)
  if (en) return en[1].trim()
  // 繁体中文客户端：: 你已進入皆伐。 或 : 你已進入 皆伐。
  const tw = line.match(/:\s*你已進入\s*(.+?)[。.]\s*$/)
  if (tw) return tw[1].trim()
  // 简体中文客户端：: 你已进入皆伐。
  const cn = line.match(/:\s*你已进入\s*(.+?)[。.]\s*$/)
  if (cn) return cn[1].trim()
  return null
}

/** 从一段多行文本中提取最后一次进图区域名。 */
export function parseLastZoneFromChunk(text: string): string | null {
  const lines = text.split(/\r?\n/)
  for (let i = lines.length - 1; i >= 0; i--) {
    const z = parseClientLogZone(lines[i])
    if (z) return z
  }
  return null
}

/** 根据 gamePath 与可选手动覆盖路径解析 Client.txt 路径。 */
export function resolveClientLogPath(gamePath?: string, overridePath?: string): string {
  const ov = overridePath?.trim()
  if (ov) return ov
  const gp = gamePath?.trim()
  if (!gp) return ''
  return join(gp, 'logs', 'Client.txt')
}

export interface ClientLogWatcherCallbacks {
  onZone(zoneName: string, ts: number): void
  onStatus?(status: { logPath: string; exists: boolean }): void
}

/** 轻量级 Client.txt 尾部增量监听器（< 0.1% CPU，零原生 fsevents 依赖，Windows/macOS 通用）。 */
export class ClientLogWatcher {
  private logPath = ''
  private offset = 0
  private remainder = ''
  private timer: ReturnType<typeof setInterval> | null = null
  private lastExists: boolean | null = null
  private readonly pollMs: number
  private readonly cb: ClientLogWatcherCallbacks

  constructor(cb: ClientLogWatcherCallbacks, pollMs = 800) {
    this.cb = cb
    this.pollMs = pollMs
  }

  /** 启动或切换监听目标路径。 */
  start(logPath: string): void {
    this.stop()
    this.logPath = logPath.trim()
    this.offset = 0
    this.remainder = ''
    this.lastExists = null
    if (!this.logPath) {
      this.cb.onStatus?.({ logPath: '', exists: false })
      return
    }
    this.primeTail()
    this.timer = setInterval(() => this.poll(), this.pollMs)
    this.timer.unref?.()
  }

  /** 停止监听并释放定时器。 */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  /** 挂载时回扫末尾最多 32KB，自动捕获当前所在区域并把指针置到文件尾。 */
  private primeTail(): void {
    if (!existsSync(this.logPath)) {
      this.reportExists(false)
      return
    }
    this.reportExists(true)
    try {
      const st = statSync(this.logPath)
      const tailBytes = Math.min(st.size, 32 * 1024)
      const startPos = st.size - tailBytes
      if (tailBytes > 0) {
        const chunk = this.readRange(startPos, tailBytes)
        const zone = parseLastZoneFromChunk(chunk)
        if (zone) this.cb.onZone(zone, Date.now())
      }
      this.offset = st.size
    } catch {
      /* 文件正被游戏锁定或权限受限时下一拍重试 */
    }
  }

  /** 增量轮询：只读新增字节；文件被清空/轮转时重置 offset。 */
  poll(): void {
    if (!this.logPath) return
    if (!existsSync(this.logPath)) {
      this.offset = 0
      this.remainder = ''
      this.reportExists(false)
      return
    }
    this.reportExists(true)
    try {
      const st = statSync(this.logPath)
      if (st.size < this.offset) {
        // 日志被清空或重启截断
        this.offset = 0
        this.remainder = ''
      }
      if (st.size === this.offset) return
      const delta = Math.min(st.size - this.offset, 256 * 1024)
      const text = this.remainder + this.readRange(this.offset, delta)
      this.offset += delta

      const lines = text.split(/\r?\n/)
      this.remainder = lines.pop() ?? ''
      let latest: string | null = null
      for (const line of lines) {
        const z = parseClientLogZone(line)
        if (z) latest = z
      }
      if (latest) this.cb.onZone(latest, Date.now())
    } catch {
      /* 忽略瞬时 IO 竞争 */
    }
  }

  private readRange(pos: number, len: number): string {
    const fd = openSync(this.logPath, 'r')
    try {
      const buf = Buffer.allocUnsafe(len)
      const n = readSync(fd, buf, 0, len, pos)
      return buf.subarray(0, n).toString('utf8')
    } finally {
      closeSync(fd)
    }
  }

  private reportExists(exists: boolean): void {
    if (this.lastExists === exists) return
    this.lastExists = exists
    this.cb.onStatus?.({ logPath: this.logPath, exists })
  }
}
