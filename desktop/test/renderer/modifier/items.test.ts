/**
 * 物品名三语检索与"中文名→英文"转换（2026-06-12：官方接口只认英文名，发送前必须转换）
 */
import { describe, it, expect } from 'vitest'
import { searchItems, translateNameInput, translateTypeInput, type ItemRow } from '@/modifier/items'

const rows: ItemRow[] = [
  { category: 'armour', typeEn: 'Glorious Plate', nameEn: "Kaom's Heart", typeTw: '榮耀板甲', typeCn: '荣耀板甲', nameTw: '岡姆的壯志', nameCn: '冈姆的壮志', unique: true },
  { category: 'accessory', typeEn: 'Heavy Belt', nameEn: 'Headhunter', typeTw: '沉重腰帶', typeCn: '沉重腰带', nameTw: '獵首', nameCn: '猎首', unique: true },
  { category: 'weapon', typeEn: 'Composite Bow', nameEn: null, typeTw: '複合弓', typeCn: '复合弓', nameTw: null, nameCn: null, unique: false },
  { category: 'gem', typeEn: 'Fireball', nameEn: null, typeTw: '火球', typeCn: '火球', nameTw: null, nameCn: null, unique: false },
  { category: 'armour', typeEn: 'Vile Robe', nameEn: 'The Coming Calamity', typeTw: null, typeCn: null, nameTw: null, nameCn: null, unique: true }
]

describe('translateNameInput（传奇名 → 英文）', () => {
  it('简中 / 繁中 / 英文输入都解析到同一英文名', () => {
    expect(translateNameInput(rows, '冈姆的壮志')).toBe("Kaom's Heart")
    expect(translateNameInput(rows, '岡姆的壯志')).toBe("Kaom's Heart")
    expect(translateNameInput(rows, "kaom's heart")).toBe("Kaom's Heart")
  })
  it('容忍空格差异', () => {
    expect(translateNameInput(rows, ' 猎首 ')).toBe('Headhunter')
  })
  it('未知名返回 null', () => {
    expect(translateNameInput(rows, '不存在的物品')).toBeNull()
  })
})

describe('translateTypeInput（基底/宝石 → 英文）', () => {
  it('三语基底解析', () => {
    expect(translateTypeInput(rows, '复合弓')).toBe('Composite Bow')
    expect(translateTypeInput(rows, '複合弓')).toBe('Composite Bow')
    expect(translateTypeInput(rows, 'composite bow')).toBe('Composite Bow')
  })
  it('宝石名也可解析（宝石按基底搜索）', () => {
    expect(translateTypeInput(rows, '火球')).toBe('Fireball')
  })
})

describe('searchItems（输入建议）', () => {
  it('中文部分输入给出传奇建议，并标注应填字段', () => {
    const s = searchItems(rows, '猎首', 'cn')
    expect(s.length).toBeGreaterThan(0)
    expect(s[0]).toMatchObject({ field: 'name', en: 'Headhunter', display: '猎首' })
  })
  it('基底建议 field 为 type', () => {
    const s = searchItems(rows, '复合', 'cn')
    expect(s[0]).toMatchObject({ field: 'type', en: 'Composite Bow' })
  })
  it('英文前缀匹配优先于包含匹配', () => {
    const s = searchItems(rows, 'head', 'en')
    expect(s[0].en).toBe('Headhunter')
  })
  it('无译文条目仍可按英文搜到', () => {
    const s = searchItems(rows, 'calamity', 'cn')
    expect(s[0].en).toBe('The Coming Calamity')
  })
  it('限制条数', () => {
    expect(searchItems(rows, 'a', 'en', 2).length).toBeLessThanOrEqual(2)
  })
})
