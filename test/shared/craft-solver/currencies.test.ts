/**
 * craft_currency 注入契约测试：未 init 访问派生常量抛错；init 后派生结果与已知机制值一致。
 * author: wangjie
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { getGameData } from '../../helpers/game-data'

describe('craft-solver 通货注入', () => {
  beforeEach(() => {
    vi.resetModules() // 每例拿全新未 init 的模块图（不受全局 setup 注入影响）
  })

  it('未 init 访问派生常量抛带指引错误', async () => {
    const catalog = await import('@shared/craft-solver/catalog')
    expect(() => catalog.EXALT_FLOORS.map((v) => v.floor)).toThrow(/initCraftCurrencies/)
    expect(() => catalog.bonesForBase('Body Armour')).toThrow(/initCraftCurrencies/)
    const omens = await import('@shared/craft-solver/omens')
    expect(() => omens.OMEN_EXALT.prefix).toThrow(/initCraftCurrencies/)
    const currencies = await import('@shared/craft-solver/currencies')
    expect(() => currencies.craftCurrencyRows()).toThrow(/initCraftCurrencies/)
  })

  it('init 后 EXALT/BONE/OMEN 派生与已知机制值一致', async () => {
    const rows = (await getGameData()).craftCurrencies
    const currencies = await import('@shared/craft-solver/currencies')
    currencies.initCraftCurrencies(rows)
    const catalog = await import('@shared/craft-solver/catalog')
    const omens = await import('@shared/craft-solver/omens')

    // 崇高缩池：Greater=35 / Perfect=50；基础 Exalted(0) 不入 floors
    expect(catalog.PERFECT_EXALT_MIN_LEVEL).toBe(50)
    expect(catalog.EXALT_FLOORS.find((v) => v.name === 'Greater Exalted Orb')?.floor).toBe(35)
    expect(catalog.EXALT_FLOORS.find((v) => v.name === 'Perfect Exalted Orb')?.floor).toBe(50)
    expect(catalog.EXALT_FLOORS.some((v) => v.floor === 0)).toBe(false)

    // 遗骨变体：Body Armour → rib 部位，含 Preserved(floor 0) 与 Ancient(floor 40)
    const bones = catalog.bonesForBase('Body Armour')
    expect(bones.length).toBeGreaterThan(0)
    expect(bones.every((b) => b.part === 'rib')).toBe(true)
    expect(bones[0].floor).toBe(0) // Preserved 打头

    // 定向预兆：Sinistral=前缀 / Dextral=后缀
    expect(omens.OMEN_EXALT.prefix).toBe('Omen of Sinistral Exaltation')
    expect(omens.OMEN_EXALT.suffix).toBe('Omen of Dextral Exaltation')
    expect(omens.OMEN_HOMOGENISING).toBe('Omen of Homogenising Exaltation')
    expect(omens.OMEN_LICH["Ulaman's"]).toBe('Omen of the Sovereign')
  })
})
