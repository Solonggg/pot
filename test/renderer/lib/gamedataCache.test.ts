// @vitest-environment jsdom
/**
 * 渲染层游戏数据缓存单测：记忆化工厂（记忆化/失败重试/peek/invalidate）+ 模块单例的
 * datasyncChanged 失效链路（window.pot 桩化）。
 * author: wangjie
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  createMemoized,
  getFxSkills,
  getFxGemDetails,
  peekFxSkills
} from '@/lib/gamedataCache'
import type { FxSkillEntry } from '@shared/gamefiles'

describe('createMemoized', () => {
  it('记忆化：多次 get 只发一次 fetcher，peek 就绪后同步取值', async () => {
    const fetcher = vi.fn(async () => [1, 2, 3])
    const m = createMemoized(fetcher)
    expect(m.peek()).toBeNull()
    const a = m.get()
    const b = m.get()
    expect(a).toBe(b) // 复用同一 promise
    await a
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(m.peek()).toEqual([1, 2, 3])
    await m.get()
    expect(fetcher).toHaveBeenCalledTimes(1) // 命中缓存，不再发
  })

  it('失败重试：reject 清掉记忆化并向上抛，下次 get 重发', async () => {
    const fetcher = vi
      .fn<() => Promise<number>>()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(42)
    const m = createMemoized(fetcher)
    await expect(m.get()).rejects.toThrow('boom') // 错误继续抛出
    expect(m.peek()).toBeNull() // 失败不写入 peek
    await expect(m.get()).resolves.toBe(42) // 记忆化已清，重试成功
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(m.peek()).toBe(42)
  })

  it('invalidate：清空 promise 与 peek，下次 get 重发', async () => {
    const fetcher = vi.fn(async () => 'v')
    const m = createMemoized(fetcher)
    await m.get()
    m.invalidate()
    expect(m.peek()).toBeNull()
    await m.get()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
})

describe('模块单例 + datasyncChanged 失效', () => {
  let fxSkills: ReturnType<typeof vi.fn>
  let fxGemDetails: ReturnType<typeof vi.fn>
  let onChanged: ReturnType<typeof vi.fn>
  let changedCb: ((domain: string) => void) | null

  const SKILL: FxSkillEntry = { dir: 'a', nameEn: 'A', common: true }

  beforeEach(() => {
    changedCb = null
    fxSkills = vi.fn(async () => [SKILL])
    fxGemDetails = vi.fn(async () => ({ g1: { icon: 'i' } }))
    onChanged = vi.fn((cb: (domain: string) => void) => {
      changedCb = cb
      return () => {}
    })
    ;(window as unknown as { pot: unknown }).pot = {
      gamefiles: { fxSkills, fxGemDetails },
      datasync: { onChanged }
    }
  })

  it('首调发 IPC 后续复用；onChanged 触发后两项缓存均失效并重发；订阅只注册一次', async () => {
    await getFxSkills()
    await getFxSkills()
    await getFxGemDetails()
    await getFxGemDetails()
    expect(fxSkills).toHaveBeenCalledTimes(1)
    expect(fxGemDetails).toHaveBeenCalledTimes(1)
    expect(peekFxSkills()).toEqual([SKILL])
    // 懒订阅只注册一次
    expect(onChanged).toHaveBeenCalledTimes(1)
    expect(changedCb).toBeTypeOf('function')

    // 数据同步换库：任意域变更即清空两项缓存
    changedCb!('fx')
    expect(peekFxSkills()).toBeNull()
    await getFxSkills()
    await getFxGemDetails()
    expect(fxSkills).toHaveBeenCalledTimes(2)
    expect(fxGemDetails).toHaveBeenCalledTimes(2)
    // 复用既有订阅，未重复注册
    expect(onChanged).toHaveBeenCalledTimes(1)
  })
})
