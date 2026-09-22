/**
 * 工作副本指纹守卫纯判定单测（应用内数据同步 · 第一阶段 §1）：
 * decideEffectiveDb —— 副本存在且指纹一致读副本；否则读打包库，副本存在则标记需重置。
 * fingerprintMatches —— size+mtimeMs 双相等。
 * sqlite.ts 顶层 import electron，故桩最小 app。
 * author: wangjie
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp', getAppPath: () => '/app' } }))

const { decideEffectiveDb, fingerprintMatches } = await import('@main/gamedata/sqlite')

const fp = (size: number, mtimeMs: number): { size: number; mtimeMs: number } => ({ size, mtimeMs })

describe('fingerprintMatches', () => {
  it('两者皆有且 size+mtimeMs 一致才为真', () => {
    expect(fingerprintMatches(fp(10, 5), fp(10, 5))).toBe(true)
    expect(fingerprintMatches(fp(10, 5), fp(10, 6))).toBe(false)
    expect(fingerprintMatches(fp(10, 5), fp(11, 5))).toBe(false)
    expect(fingerprintMatches(null, fp(10, 5))).toBe(false)
    expect(fingerprintMatches(fp(10, 5), null)).toBe(false)
    expect(fingerprintMatches(undefined, undefined)).toBe(false)
  })
})

describe('decideEffectiveDb', () => {
  it('副本存在且记录指纹与当前打包库一致 → 读副本，不重置', () => {
    const d = decideEffectiveDb({
      workingExists: true,
      recordedFingerprint: fp(100, 1),
      currentBundledFingerprint: fp(100, 1)
    })
    expect(d).toEqual({ use: 'working', resetWorking: false })
  })

  it('副本存在但指纹不符（App 更新换库）→ 读打包库并标记重置', () => {
    const d = decideEffectiveDb({
      workingExists: true,
      recordedFingerprint: fp(100, 1),
      currentBundledFingerprint: fp(100, 2)
    })
    expect(d).toEqual({ use: 'bundled', resetWorking: true })
  })

  it('副本存在但无记录指纹 → 读打包库并标记重置', () => {
    const d = decideEffectiveDb({
      workingExists: true,
      recordedFingerprint: undefined,
      currentBundledFingerprint: fp(100, 1)
    })
    expect(d).toEqual({ use: 'bundled', resetWorking: true })
  })

  it('副本不存在 → 读打包库，不重置', () => {
    const d = decideEffectiveDb({
      workingExists: false,
      recordedFingerprint: fp(100, 1),
      currentBundledFingerprint: fp(100, 1)
    })
    expect(d).toEqual({ use: 'bundled', resetWorking: false })
  })

  it('打包库指纹取不到（缺文件）→ 读打包库', () => {
    const d = decideEffectiveDb({
      workingExists: true,
      recordedFingerprint: fp(100, 1),
      currentBundledFingerprint: null
    })
    expect(d).toEqual({ use: 'bundled', resetWorking: true })
  })
})
