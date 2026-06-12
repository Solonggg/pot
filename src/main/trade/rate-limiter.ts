/**
 * 官方 Trade API 动态限流器（implementation-plan §2.1）
 * 规则全部来自响应头，禁止硬编码限流数字；本地滑动窗口 + 服务端 State 校正
 * author: wangjie
 */
import type { RateLimitSnapshot } from '@shared/trade'

interface Rule {
  max: number
  periodS: number
  banS: number
}

/** 服务端窗口额外缓冲（秒），吸收时钟偏差 */
const WINDOW_BUFFER_S = 2
/** 估算等待超过该值直接拒绝，不排队（implementation-plan §2.1） */
export const MAX_WAIT_MS = 1500
/** 无任何响应头信息前的保守间隔 */
const COLD_START_INTERVAL_MS = 5000

export class RateLimiter {
  private rules: Rule[] = []
  /** 本地请求时间戳（毫秒），覆盖最长窗口 */
  private hits: number[] = []
  /** 服务端报告的各窗口已用数（State 头），与本地计数取较大者 */
  private serverUsed = new Map<number, number>()
  private banUntil = 0
  private lastRequestAt = 0

  /**
   * 解析响应头并更新规则与状态
   * X-Rate-Limit-Ip: "5:10:60,15:60:120,30:300:1800"（max:period:ban）
   * X-Rate-Limit-Ip-State: "1:10:0,3:60:0,7:300:0"（used:period:ban-active）
   */
  update(headers: Headers): void {
    const ruleNames = headers.get('x-rate-limit-rules')
    if (!ruleNames) return
    const allRules: Rule[] = []
    for (const name of ruleNames.split(',').map((s) => s.trim().toLowerCase())) {
      const spec = headers.get(`x-rate-limit-${name}`)
      if (!spec) continue
      for (const part of spec.split(',')) {
        const [max, periodS, banS] = part.split(':').map(Number)
        if (Number.isFinite(max) && Number.isFinite(periodS)) allRules.push({ max, periodS, banS: banS || 0 })
      }
      const state = headers.get(`x-rate-limit-${name}-state`)
      if (state) {
        for (const part of state.split(',')) {
          const [used, periodS, banActiveS] = part.split(':').map(Number)
          if (Number.isFinite(used) && Number.isFinite(periodS)) {
            this.serverUsed.set(periodS, used)
            if (banActiveS > 0) this.banUntil = Date.now() + banActiveS * 1000
          }
        }
      }
    }
    if (allRules.length) this.rules = allRules
  }

  /** 收到 429 时调用 */
  onRejected(retryAfterS: number): void {
    this.banUntil = Math.max(this.banUntil, Date.now() + (retryAfterS || 60) * 1000)
  }

  /** 记录一次已发出的请求 */
  record(): void {
    const now = Date.now()
    this.hits.push(now)
    this.lastRequestAt = now
    const maxPeriod = Math.max(...this.rules.map((r) => r.periodS), 300)
    this.hits = this.hits.filter((t) => now - t < (maxPeriod + WINDOW_BUFFER_S) * 1000)
  }

  hasRules(): boolean {
    return this.rules.length > 0
  }

  /** 估算下一次请求需等待的毫秒数；0 表示可立即发 */
  estimateWaitMs(): number {
    const now = Date.now()
    if (this.banUntil > now) return this.banUntil - now
    if (!this.rules.length) {
      // 冷启动：保守间隔
      const since = now - this.lastRequestAt
      return since >= COLD_START_INTERVAL_MS ? 0 : COLD_START_INTERVAL_MS - since
    }
    let wait = 0
    for (const rule of this.rules) {
      const windowMs = (rule.periodS + WINDOW_BUFFER_S) * 1000
      const inWindow = this.hits.filter((t) => now - t < windowMs)
      const used = Math.max(inWindow.length, this.serverUsed.get(rule.periodS) ?? 0)
      if (used >= rule.max) {
        // 最早一次命中滑出窗口的时间即可释放配额
        const oldest = inWindow[0] ?? now
        wait = Math.max(wait, oldest + windowMs - now)
      }
    }
    return Math.ceil(wait)
  }

  snapshot(): RateLimitSnapshot {
    const now = Date.now()
    return {
      windows: this.rules.map((r) => {
        const windowMs = (r.periodS + WINDOW_BUFFER_S) * 1000
        const local = this.hits.filter((t) => now - t < windowMs).length
        return { used: Math.max(local, this.serverUsed.get(r.periodS) ?? 0), max: r.max, periodS: r.periodS }
      }),
      banRemainS: Math.max(0, Math.ceil((this.banUntil - now) / 1000))
    }
  }
}
