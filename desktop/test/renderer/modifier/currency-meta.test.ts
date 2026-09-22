/**
 * currencyMeta 匹配链单测（做装方案通货图标 + 游戏内表述 tip · 设计 §8）：
 *   - 图标：精确匹配 name_en，miss 优雅降级（image=undefined）；
 *   - effect：精确匹配 → 归一化基名（去 Lesser/Greater/Perfect 前缀与括号注记）回退 → miss=undefined；
 *   - currencyBaseName 归一化规则。
 * 数据源为真实 shared/data/game.db（currency + currency_effect 表）。
 * author: wangjie
 */
import { describe, expect, it, beforeAll } from 'vitest'
import { currencyMeta, currencyBaseName } from '../../../src/renderer/src/modifier/craft'
import { initRenderer } from '../../helpers/game-data'

beforeAll(async () => {
  await initRenderer()
})

describe('currencyBaseName 归一化', () => {
  it('去档位前缀 Lesser/Greater/Perfect', () => {
    expect(currencyBaseName('Greater Essence of the Body')).toBe('Essence of the Body')
    expect(currencyBaseName('Lesser Adept Rune')).toBe('Adept Rune')
    expect(currencyBaseName('Perfect Exalted Orb')).toBe('Exalted Orb')
  })
  it('去尾部括号注记', () => {
    expect(currencyBaseName('Fractured Base (with target mod)')).toBe('Fractured Base')
  })
  it('无前缀无括号原样返回', () => {
    expect(currencyBaseName('Chaos Orb')).toBe('Chaos Orb')
  })
})

describe('currencyMeta 匹配链', () => {
  it('精确命中：图标 + 游戏内表述均在（Chaos Orb）', () => {
    const m = currencyMeta('Chaos Orb')
    expect(m.image).toBeTruthy()
    // 图标双源：poe2db 本地 icon 优先（item-icons/ 相对路径），官方 CDN 回退（/ 开头）
    expect(m.image!.startsWith('item-icons/') || m.image!.startsWith('/')).toBe(true)
    expect(m.effect).toBeTruthy()
    expect(m.effect!.cn).toBeTruthy() // 中文表述非空
  })

  it('effect 档位变体精确命中自身条目（tt 派生后 Greater 档有独立数值，不再回退基础档）', () => {
    const m = currencyMeta('Greater Essence of the Body')
    // currencyEffects 由 item_currency_detail.tt 派生后，档位变体本身就是物品、有自己的表述；
    // 断言其与基础档不同（Greater 数值段更高），钉住「精确命中优先于基名回退」的匹配链语义
    const exact = currencyMeta('Essence of the Body')
    expect(m.effect).toBeTruthy()
    expect(exact.effect).toBeTruthy()
    expect(m.effect!.en).not.toBe(exact.effect!.en)
  })

  it('图标精确命中（Greater 变体有独立图标）', () => {
    expect(currencyMeta('Greater Exalted Orb').image).toBeTruthy()
  })

  it('miss 优雅降级：不存在的通货名 image/effect 均为 undefined', () => {
    const m = currencyMeta('Nonexistent Fabricated Orb XYZ')
    expect(m.image).toBeUndefined()
    expect(m.effect).toBeUndefined()
  })

  it('图标 miss 但仍返回对象（不抛错，降级为不显示图标）', () => {
    // Abyssal Bone 为 MDP 兜底泛称，官方 currency 静态表无此名 → 无图标
    const m = currencyMeta('Abyssal Bone')
    expect(m.image).toBeUndefined()
  })
})
