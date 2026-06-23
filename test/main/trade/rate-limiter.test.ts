import { describe, it, expect } from 'vitest'
import { RateLimiter } from '@main/trade/rate-limiter'

function headers(map: Record<string, string>): Headers {
  return new Headers(map)
}

describe('RateLimiter', () => {
  it('解析多窗口规则与服务端 State', () => {
    const rl = new RateLimiter()
    rl.update(
      headers({
        'x-rate-limit-rules': 'Ip',
        'x-rate-limit-ip': '5:10:60,15:60:120,30:300:1800',
        'x-rate-limit-ip-state': '1:10:0,3:60:0,7:300:0'
      })
    )
    const snap = rl.snapshot()
    expect(snap.windows).toHaveLength(3)
    expect(snap.windows[0]).toMatchObject({ max: 5, periodS: 10 })
    // 服务端 State 校正：本地 0 次但服务端报告 7/300 窗口
    expect(snap.windows[2].used).toBe(7)
    expect(snap.banRemainS).toBe(0)
  })

  it('窗口满时给出等待估算，未满时立即放行', () => {
    const rl = new RateLimiter()
    rl.update(
      headers({
        'x-rate-limit-rules': 'Ip',
        'x-rate-limit-ip': '3:10:60'
      })
    )
    expect(rl.estimateWaitMs()).toBe(0)
    rl.record()
    rl.record()
    expect(rl.estimateWaitMs()).toBe(0) // 2/3 未满
    rl.record()
    const wait = rl.estimateWaitMs() // 3/3 满，需等待最早一次滑出窗口（10+2s 缓冲）
    expect(wait).toBeGreaterThan(10_000)
    expect(wait).toBeLessThanOrEqual(12_100)
  })

  it('State 报告封禁时进入封禁等待', () => {
    const rl = new RateLimiter()
    rl.update(
      headers({
        'x-rate-limit-rules': 'Ip',
        'x-rate-limit-ip': '5:10:60',
        'x-rate-limit-ip-state': '5:10:30'
      })
    )
    expect(rl.estimateWaitMs()).toBeGreaterThan(29_000)
    expect(rl.snapshot().banRemainS).toBeGreaterThanOrEqual(29)
  })

  it('429 Retry-After 进入封禁', () => {
    const rl = new RateLimiter()
    rl.onRejected(15)
    const wait = rl.estimateWaitMs()
    expect(wait).toBeGreaterThan(14_000)
    expect(wait).toBeLessThanOrEqual(15_000)
  })

  it('无规则信息时按冷启动保守间隔', () => {
    const rl = new RateLimiter()
    expect(rl.estimateWaitMs()).toBe(0)
    rl.record()
    const wait = rl.estimateWaitMs()
    expect(wait).toBeGreaterThan(4_000)
    expect(wait).toBeLessThanOrEqual(5_000)
  })
})
