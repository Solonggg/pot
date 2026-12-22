// @vitest-environment jsdom
/**
 * 词缀库「按基底做装」浏览：块标题去重（groupTitle）+ 三语模糊搜索 + ilvl 区间过滤 + T 阶折叠。
 * 用 game.db 真实数据渲染，断言 Body Armour 的独立词缀块与三项交互行为（设计 §14）。
 * author: wangjie
 */
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest'
import { render, cleanup, fireEvent } from '@testing-library/react'
import { ModsCraftBrowser } from '@/views/mods/ModsCraftBrowser'
import { initRenderer } from '../../helpers/game-data'

beforeAll(async () => {
  await initRenderer()
})

// 自绘控件可能调用 scrollIntoView（jsdom 未实现）
Element.prototype.scrollIntoView = vi.fn()

afterEach(cleanup)

/** 点某基底的某属性变体按钮（§25 平铺；data-base=code, data-cat=变体）；返回按钮 */
function clickVariant(container: HTMLElement, code: string, cat: string): HTMLElement | null {
  const btn = container.querySelector(`.craft-base-btn[data-base="${code}"][data-cat="${cat}"]`) as HTMLElement | null
  if (btn) fireEvent.click(btn)
  return btn
}

/**
 * 渲染并进入 Body Armour 的「全属」变体（str_dex_int：护甲/闪避/能护三防均保留），
 * 使 DefencesPercent 的护甲/闪避/能护三块及四抗都出现（旧两步流程改为变体平铺，§25）。
 */
function enterBodyArmour(lang: 'cn' | 'tw' | 'en' = 'cn'): HTMLElement {
  const { container } = render(<ModsCraftBrowser lang={lang} />)
  clickVariant(container as HTMLElement, 'Body Armour', 'str_dex_int')
  return container as HTMLElement
}

/** 取某列（0=前缀 1=后缀）；点击某块头展开/收起 */
const col = (c: HTMLElement, i: number): HTMLElement => c.querySelectorAll('.craft-col')[i] as HTMLElement
/** 列内「基础」分类（其余分类是渎灵、精华等其他词缀池） */
const baseCat = (c: HTMLElement, i: number): HTMLElement => col(c, i).querySelector('.craft-cat[data-cat^="normal-"]') as HTMLElement
const blockByTitle = (scope: HTMLElement, title: string): HTMLElement =>
  [...scope.querySelectorAll('.craft-fam')].find((b) => b.querySelector('.craft-fam-title')?.textContent === title) as HTMLElement
const expandBlock = (block: HTMLElement): void => {
  fireEvent.click(block.querySelector('.craft-fam-head') as HTMLElement)
}

describe('ModsCraftBrowser 块标题去重', () => {
  it('DefencesPercent 拆出的多块标题互不重复（groupTitle）', () => {
    const container = enterBodyArmour()
    const titles = [0, 1].flatMap((i) => [...baseCat(container, i).querySelectorAll('.craft-fam-title')].map((el) => el.textContent ?? ''))
    expect(titles).toContain('护甲提高 #%')
    expect(titles).toContain('闪避值提高 #%')
    expect(titles).toContain('能量护盾提高 #%')
    expect(new Set(titles).size).toBe(titles.length) // 基础池内无重复标题
  })
})

describe('T 阶详情三语（设计 §18.5：craft-text 用 modText）', () => {
  // 展开「护甲提高 #%」块，取首行 craft-text，断言随语言切换为对应译文（textCn/textTw 回退 textEn）
  // 护甲值块标题随语言：cn 简体「护」/ tw 繁体「護」/ en 英文
  const armourTitle = { cn: '护甲提高 #%', tw: '增加#%護甲值', en: '#% increased Armour' } as const
  const firstTierText = (lang: 'cn' | 'tw' | 'en'): string => {
    const container = enterBodyArmour(lang)
    const block = blockByTitle(col(container, 0), armourTitle[lang])
    expandBlock(block)
    return block.querySelector('.craft-tier-row .craft-text')?.textContent ?? ''
  }

  it('简中：T 阶行显示中文词条文本', () => {
    const txt = firstTierText('cn')
    expect(txt).toContain('护甲') // 中文
    expect(/[a-zA-Z]/.test(txt)).toBe(false) // 非英文原文
  })

  it('繁体：T 阶行显示繁体词条文本', () => {
    const txt = firstTierText('tw')
    expect(txt).toContain('護甲') // 繁体「護」
  })

  it('英文：T 阶行显示英文词条文本', () => {
    const txt = firstTierText('en')
    expect(txt).toContain('Armour')
  })
})

describe('T 阶默认折叠', () => {
  it('默认全部折叠：块头可见但 tier 行不渲染', () => {
    const container = enterBodyArmour()
    expect(container.querySelectorAll('.craft-fam').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('.craft-tier-row').length).toBe(0) // 无展开块
  })

  it('块头显示 tier 数 + ilvl 范围概要 iHi~iLo', () => {
    const container = enterBodyArmour()
    const block = blockByTitle(col(container, 0), '护甲提高 #%') // T1 ilvl75 ~ T8 ilvl2，n=8
    const meta = block.querySelector('.craft-fam-meta')?.textContent ?? ''
    expect(meta).toContain('8 阶')
    expect(meta).toContain('i75~i2')
  })

  it('点击块头展开单块，仅该块 tier 行出现；再点收起', () => {
    const container = enterBodyArmour()
    const block = blockByTitle(col(container, 0), '护甲提高 #%')
    expandBlock(block)
    expect(block.querySelectorAll('.craft-tier-row').length).toBe(8) // 该块 8 阶
    // 只有这一块展开，全列 tier 行数=8
    expect(col(container, 0).querySelectorAll('.craft-tier-row').length).toBe(8)
    expandBlock(block) // 收起
    expect(block.querySelectorAll('.craft-tier-row').length).toBe(0)
  })

  it('列头「全部展开/收起」一键切换（列级）', () => {
    const container = enterBodyArmour()
    const prefixCol = col(container, 0)
    const nBlocks = prefixCol.querySelectorAll('.craft-fam').length
    const btn = prefixCol.querySelector('.craft-toggle-all') as HTMLElement
    expect(btn.textContent).toBe('全部展开')
    fireEvent.click(btn) // 全部展开
    expect(prefixCol.querySelectorAll('.craft-fam.open').length).toBe(nBlocks)
    expect(btn.textContent).toBe('全部收起')
    fireEvent.click(btn) // 全部收起
    expect(prefixCol.querySelectorAll('.craft-fam.open').length).toBe(0)
    expect(btn.textContent).toBe('全部展开')
  })

  it('一键展开只作用于本列，另一列不受影响', () => {
    const container = enterBodyArmour()
    const prefixBtn = col(container, 0).querySelector('.craft-toggle-all') as HTMLElement
    fireEvent.click(prefixBtn)
    expect(col(container, 0).querySelectorAll('.craft-fam.open').length).toBeGreaterThan(0)
    expect(col(container, 1).querySelectorAll('.craft-fam.open').length).toBe(0) // 后缀列仍全折叠
  })

  it('切换基底重置为全折叠', () => {
    const container = enterBodyArmour()
    fireEvent.click(col(container, 0).querySelector('.craft-toggle-all') as HTMLElement) // 展开
    expect(container.querySelectorAll('.craft-fam.open').length).toBeGreaterThan(0)
    clickVariant(container, 'Gloves', 'str') // 切基底（变体按钮）
    expect(container.querySelectorAll('.craft-fam.open').length).toBe(0) // 重置折叠
  })
})

describe('ilvl 区间过滤', () => {
  const setRange = (scope: HTMLElement, min: string, max: string): void => {
    const inputs = scope.querySelectorAll('.craft-ilvl-filter')
    fireEvent.change(inputs[0], { target: { value: min } }) // min
    fireEvent.change(inputs[1], { target: { value: max } }) // max
  }

  it('仅 max：只保留 ilvl ≤ max 的行，高阶块隐藏或行减少', () => {
    const container = enterBodyArmour()
    const prefixCol = col(container, 0)
    setRange(prefixCol, '', '40')
    // 护甲提高 #%：T1 ilvl75 被过滤，低阶仍在 → 块存在，展开后无 ilvl>40 行
    const block = blockByTitle(prefixCol, '护甲提高 #%')
    expandBlock(block)
    const ilvls = [...block.querySelectorAll('.craft-ilvl')].map((e) => Number((e.textContent ?? '').replace('i', '')))
    expect(ilvls.length).toBeGreaterThan(0)
    expect(Math.max(...ilvls)).toBeLessThanOrEqual(40)
  })

  it('仅 min：只保留 ilvl ≥ min 的行', () => {
    const container = enterBodyArmour()
    const prefixCol = col(container, 0)
    setRange(prefixCol, '70', '')
    const block = blockByTitle(prefixCol, '护甲提高 #%')
    expandBlock(block)
    const ilvls = [...block.querySelectorAll('.craft-ilvl')].map((e) => Number((e.textContent ?? '').replace('i', '')))
    expect(ilvls.length).toBeGreaterThan(0)
    expect(Math.min(...ilvls)).toBeGreaterThanOrEqual(70)
  })

  it('min 与 max 同时：只保留区间内的行', () => {
    const container = enterBodyArmour()
    const prefixCol = col(container, 0)
    setRange(prefixCol, '20', '60')
    const block = blockByTitle(prefixCol, '护甲提高 #%')
    expandBlock(block)
    const ilvls = [...block.querySelectorAll('.craft-ilvl')].map((e) => Number((e.textContent ?? '').replace('i', '')))
    expect(ilvls.every((v) => v >= 20 && v <= 60)).toBe(true)
  })

  it('min>max 视为无效：不过滤（显示全部块）', () => {
    const container = enterBodyArmour()
    const prefixCol = col(container, 0)
    const before = prefixCol.querySelectorAll('.craft-fam').length
    setRange(prefixCol, '60', '20') // 无效区间
    expect(prefixCol.querySelectorAll('.craft-fam').length).toBe(before) // 块数不变=不过滤
    const block = blockByTitle(prefixCol, '护甲提高 #%')
    expandBlock(block)
    expect(block.querySelectorAll('.craft-tier-row').length).toBe(8) // 全阶保留
  })

  it('空区间不过滤；非法/负值回退不过滤', () => {
    const container = enterBodyArmour()
    const prefixCol = col(container, 0)
    const before = prefixCol.querySelectorAll('.craft-fam').length
    setRange(prefixCol, 'abc', '-5')
    expect(prefixCol.querySelectorAll('.craft-fam').length).toBe(before)
  })

  it('max=0 时 Body Armour 无 ilvl≤0 行 → 该列全部块隐藏', () => {
    const container = enterBodyArmour()
    const prefixCol = col(container, 0)
    setRange(prefixCol, '', '0')
    // 词缀块全部隐藏；精华效果没有物品等级，不受区间影响
    expect(prefixCol.querySelectorAll('.craft-fam:not(.craft-effect)').length).toBe(0)
  })

  it('两列区间独立：前缀过滤不影响后缀列', () => {
    const container = enterBodyArmour()
    const suffixCol = col(container, 1)
    const suffixBlocksBefore = suffixCol.querySelectorAll('.craft-fam').length
    setRange(col(container, 0), '', '1')
    expect(suffixCol.querySelectorAll('.craft-fam').length).toBe(suffixBlocksBefore)
  })

  it('切换基底重置两列 ilvl 输入', () => {
    const container = enterBodyArmour()
    const input = col(container, 0).querySelectorAll('.craft-ilvl-filter')[0] as HTMLInputElement
    fireEvent.change(input, { target: { value: '40' } })
    expect(input.value).toBe('40')
    clickVariant(container, 'Gloves', 'str') // 切基底（变体按钮）
    const input2 = col(container, 0).querySelectorAll('.craft-ilvl-filter')[0] as HTMLInputElement
    expect(input2.value).toBe('')
  })
})

describe('三语模糊搜索', () => {
  const search = (c: HTMLElement, q: string): void => {
    fireEvent.change(c.querySelector('.craft-search') as HTMLElement, { target: { value: q } })
  }

  it('简中命中：搜「抗性」→ 后缀抗性块保留、护甲块隐藏', () => {
    const container = enterBodyArmour('cn')
    search(container, '抗性')
    const titles = [...container.querySelectorAll('.craft-fam-title')].map((e) => e.textContent ?? '')
    expect(titles.some((t) => t.includes('抗性'))).toBe(true) // 冰冷/火焰/闪电/混沌抗性
    expect(titles).not.toContain('护甲提高 #%') // 前缀护甲块被过滤
  })

  it('繁体命中：搜「閃電抗性」（繁体专属）', () => {
    const container = enterBodyArmour('tw')
    search(container, '閃電抗性')
    const titles = [...baseCat(container, 1).querySelectorAll('.craft-fam-title')].map((e) => e.textContent ?? '')
    expect(titles).toEqual(['+#%閃電抗性']) // 基础池仅闪电抗性块
  })

  it('英文命中：搜「resistance」→ 四抗块保留', () => {
    const container = enterBodyArmour('en')
    search(container, 'resistance')
    const titles = [...container.querySelectorAll('.craft-fam-title')].map((e) => e.textContent ?? '')
    expect(titles).toContain('+#% to Cold Resistance')
    expect(titles).toContain('+#% to Fire Resistance')
    expect(titles).toContain('+#% to Lightning Resistance')
  })

  it('搜块标题文字亦命中（护甲）', () => {
    const container = enterBodyArmour('cn')
    search(container, '护甲提高')
    const titles = [...container.querySelectorAll('.craft-fam-title')].map((e) => e.textContent ?? '')
    expect(titles.some((t) => t.includes('护甲提高'))).toBe(true)
    expect(titles.some((t) => t.includes('抗性'))).toBe(false) // 抗性块不含护甲
  })

  it('无命中 → 无块渲染', () => {
    const container = enterBodyArmour('cn')
    search(container, 'zzznomatchzzz')
    expect(container.querySelectorAll('.craft-fam').length).toBe(0)
  })

  it('清空搜索恢复全部块', () => {
    const container = enterBodyArmour('cn')
    const before = container.querySelectorAll('.craft-fam').length
    search(container, '抗性')
    expect(container.querySelectorAll('.craft-fam').length).toBeLessThan(before)
    search(container, '')
    expect(container.querySelectorAll('.craft-fam').length).toBe(before)
  })

  it('切换基底清空搜索', () => {
    const container = enterBodyArmour('cn')
    search(container, '抗性')
    expect((container.querySelector('.craft-search') as HTMLInputElement).value).toBe('抗性')
    clickVariant(container, 'Gloves', 'str') // 切基底（变体按钮）
    expect((container.querySelector('.craft-search') as HTMLInputElement).value).toBe('')
  })

  it('搜索 + ilvl 区间叠加：块隐藏正确（搜抗性且 max 卡掉高阶）', () => {
    const container = enterBodyArmour('cn')
    // 冰冷抗性块 ilvl 范围（含 T1 高阶）
    search(container, '冰冷')
    const suffixCol = col(container, 1)
    let titles = [...baseCat(container, 1).querySelectorAll('.craft-fam-title')].map((e) => e.textContent ?? '')
    expect(titles).toEqual(['冰霜抗性 +#%']) // 基础池仅冰冷抗性块
    // 叠加 max=0 → 无 ilvl≤0 行，块隐藏
    const inputs = suffixCol.querySelectorAll('.craft-ilvl-filter')
    fireEvent.change(inputs[1], { target: { value: '0' } })
    titles = [...suffixCol.querySelectorAll('.craft-fam:not(.craft-effect) .craft-fam-title')].map((e) => e.textContent ?? '')
    expect(titles.length).toBe(0) // 搜索命中但 ilvl 过滤后 0 行 → 整块隐藏
  })
})

describe('分类交互重构（设计 §19.3）', () => {
  it('无 aside 分组列表、无未选中卡片网格', () => {
    const { container } = render(<ModsCraftBrowser lang="cn" />)
    expect(container.querySelector('.craft-classes')).toBeNull() // 旧左侧 aside 已删
    expect(container.querySelector('.craft-cards')).toBeNull() // 旧卡片网格已删
    expect(container.querySelector('.craft-base-groups')).toBeTruthy() // 顶部分组条
  })

  it('默认选中首个可用基底：进页即渲染前后缀两列（无需点击）', () => {
    const { container } = render(<ModsCraftBrowser lang="cn" />)
    // 有选中基底才会渲染 craft-head 与两列
    expect(container.querySelector('.craft-head')).toBeTruthy()
    expect(container.querySelectorAll('.craft-cols .craft-col').length).toBe(2) // 前缀 + 后缀两列
    // 首个可用基底=首组首个有数据的基底，其对应按钮为 active
    const firstBtn = container.querySelector('.craft-base-btn') as HTMLElement
    expect(firstBtn.classList.contains('active')).toBe(true)
  })
})

describe('顶部分组顺序与标签（设计 §22：对齐 poe2db /Modifiers 索引页 14 组）', () => {
  it('组标签按 poe2db 索引页顺序渲染（14 组）', () => {
    const { container } = render(<ModsCraftBrowser lang="cn" />)
    const labels = [...container.querySelectorAll('.craft-group-label')].map((el) => el.textContent ?? '')
    expect(labels).toEqual([
      '单手武器', '双手武器', '饰品', '腰带', '手套', '鞋子', '护甲', '头盔',
      '副手', '珠宝', '药剂', '遗物', '碑牌', '换界石'
    ])
  })

  it('繁体组标签正确（胸甲/碑牌/換界石）', () => {
    const { container } = render(<ModsCraftBrowser lang="tw" />)
    const labels = [...container.querySelectorAll('.craft-group-label')].map((el) => el.textContent ?? '')
    expect(labels).toEqual([
      '單手武器', '雙手武器', '飾品', '腰帶', '手套', '鞋子', '胸甲', '頭部',
      '副手', '珠寶', '藥劑', '聖物', '碑牌', '換界石'
    ])
  })

  it('英文组标签语义翻译（两视图统一为 craftGroup.* 共享键，取做装单数值）', () => {
    const { container } = render(<ModsCraftBrowser lang="en" />)
    const labels = [...container.querySelectorAll('.craft-group-label')].map((el) => el.textContent ?? '')
    expect(labels).toEqual([
      '1H Weapon', '2H Weapon', 'Jewellery', 'Belts', 'Gloves', 'Boots', 'Body Armour', 'Helmets',
      'Off-hand', 'Jewel', 'Flask', 'Relics', 'Tablets', 'Waystones'
    ])
  })

  it('珠宝/遗物组已拆为具体基底：8 珠宝 + 7 遗物按钮，简中名按组内顺序（设计 §25）', () => {
    const { container } = render(<ModsCraftBrowser lang="cn" />)
    // 按组标签文本定位组容器，再取该组内 .craft-base-btn 文本序列
    const btnsOfGroup = (groupLabel: string): string[] => {
      const grp = [...container.querySelectorAll('.craft-base-group')].find(
        (g) => g.querySelector('.craft-group-label')?.textContent === groupLabel
      ) as HTMLElement | undefined
      return [...(grp?.querySelectorAll('.craft-base-btn') ?? [])].map((b) => b.textContent ?? '')
    }
    expect(btnsOfGroup('珠宝')).toEqual([
      '红玉', '翡翠', '蓝玉', '宝钻', '失落的红玉', '失落的翡翠', '失落的蓝玉', '失落的宝钻'
    ])
    expect(btnsOfGroup('遗物')).toEqual([
      '壶瓮遗物', '土罐遗物', '花瓶遗物', '封印遗物', '匣柜遗物', '挂毯遗物', '熏香遗物'
    ])
  })
})

// §25 防具属性变体平铺进分类条 + 基底选择区折叠
describe('防具属性变体平铺（设计 §25）', () => {
  it('分类条变体按钮数量与序：手套 6 / 护甲 7 / 塔盾与圆盾独立（1.0.0 盾牌拆分）', () => {
    const { container } = render(<ModsCraftBrowser lang="cn" />)
    const cats = (code: string): string[] =>
      [...container.querySelectorAll(`.craft-base-btn[data-base="${code}"]`)].map((b) => b.getAttribute('data-cat') ?? '')
    expect(cats('Gloves')).toEqual(['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int'])
    expect(cats('Body Armour')).toEqual(['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int', 'str_dex_int'])
    expect([...container.querySelectorAll('.craft-base-btn[data-base="TowerShield"]')].map((b) => b.getAttribute('data-cat'))).toEqual([null])
    expect([...container.querySelectorAll('.craft-base-btn[data-base="Targe"]')].map((b) => b.getAttribute('data-cat'))).toEqual([null])
    // 非防具族/轻盾/法器不变体：单按钮 data-cat 为空
    expect([...container.querySelectorAll('.craft-base-btn[data-base="Buckler"]')].map((b) => b.getAttribute('data-cat'))).toEqual([null])
    expect([...container.querySelectorAll('.craft-base-btn[data-base="Focus"]')].map((b) => b.getAttribute('data-cat'))).toEqual([null])
    expect([...container.querySelectorAll('.craft-base-btn[data-base="Wand"]')].map((b) => b.getAttribute('data-cat'))).toEqual([null])
  })

  it('变体按钮去基底名前缀（§27），只显着色短名（力/敏/智…），点击即渲染两列', () => {
    const { container } = render(<ModsCraftBrowser lang="cn" />)
    const intBtn = clickVariant(container, 'Gloves', 'int')!
    // 手套为单基底组，去「手套·」前缀，只显短名「智」
    expect(intBtn.textContent).toBe('智')
    expect(intBtn.classList.contains('active')).toBe(true)
    expect(container.querySelectorAll('.craft-cols .craft-col').length).toBe(2)
    // 手套整行按钮文本序列
    const texts = [...container.querySelectorAll('.craft-base-btn[data-base="Gloves"]')].map((b) => b.textContent ?? '')
    expect(texts).toEqual(['力', '敏', '智', '力敏', '力智', '敏智'])
  })

  it('变体过滤防御词缀：手套·智（int）只出能量护盾，不出纯护甲值/闪避值', () => {
    const { container } = render(<ModsCraftBrowser lang="cn" />)
    clickVariant(container, 'Gloves', 'int') // 智慧变体：仅 es 防御 stat
    const modTitles = (): string[] =>
      [...container.querySelectorAll('.craft-fam:not(.craft-effect) .craft-fam-title')].map((e) => e.textContent ?? '')
    const titles = modTitles()
    expect(titles.some((t) => t.includes('能量护盾'))).toBe(true)
    expect(titles).not.toContain('护甲提高 #%') // 纯护甲值词缀被过滤
    expect(titles).not.toContain('闪避值提高 #%') // 纯闪避值词缀被过滤
    // 切到力量变体：反之词缀池只出护甲值、不出能量护盾（三防通用精髓/符文仍保留在精华与增幅器区）
    clickVariant(container, 'Gloves', 'str')
    const strTitles = modTitles()
    expect(strTitles.some((t) => t.includes('护甲提高'))).toBe(true)
    expect(strTitles.some((t) => t.includes('能量护盾'))).toBe(false)
  })
})

describe('分类条折叠/展开（设计 §25.3）', () => {
  it('折叠→摘要行（当前变体名）→展开还原', () => {
    const { container } = render(<ModsCraftBrowser lang="cn" />)
    clickVariant(container, 'Gloves', 'int') // 手套·智
    // 折叠
    fireEvent.click(container.querySelector('[data-action="collapse-setup"]') as HTMLElement)
    const summary = container.querySelector('[data-testid="mods-setup-summary"]') as HTMLElement
    expect(summary).toBeTruthy()
    expect(summary.querySelector('.craft-summary-base')?.textContent).toBe('手套·智')
    // 折叠态无分组按钮
    expect(container.querySelector('.craft-base-group')).toBeNull()
    // 展开还原
    fireEvent.click(container.querySelector('[data-action="expand-setup"]') as HTMLElement)
    expect(container.querySelector('[data-testid="mods-setup-summary"]')).toBeNull()
    expect(container.querySelectorAll('.craft-base-group').length).toBeGreaterThan(0)
    // 展开后仍保持智慧变体选中（去前缀后按钮文本=智），词缀列仍在
    expect((container.querySelector('.craft-base-btn.active') as HTMLElement).textContent).toBe('智')
    expect(container.querySelectorAll('.craft-cols .craft-col').length).toBe(2)
  })
})

// §27 变体按钮去基底名前缀 + 短名纯文本（修订：撤销三色逐字着色）
describe('变体按钮去前缀 + 短名纯文本（设计 §27）', () => {
  const grpBtnTexts = (c: HTMLElement, label: string): string[] => {
    const grp = [...c.querySelectorAll('.craft-base-group')].find(
      (g) => g.querySelector('.craft-group-label')?.textContent === label
    ) as HTMLElement | undefined
    return [...(grp?.querySelectorAll('.craft-base-btn') ?? [])].map((b) => b.textContent ?? '')
  }

  it('护甲行含「力敏智」（全属），短名为纯文本无着色 span', () => {
    const { container } = render(<ModsCraftBrowser lang="cn" />)
    const allBtn = container.querySelector('.craft-base-btn[data-base="Body Armour"][data-cat="str_dex_int"]') as HTMLElement
    expect(allBtn.textContent).toBe('力敏智')
    const short = allBtn.querySelector('.craft-variant-short') as HTMLElement
    expect(short.textContent).toBe('力敏智')
    expect(short.querySelectorAll('span').length).toBe(0)
  })

  it('副手按钮：箭袋/塔盾/圆盾/纹章盾/轻盾/法器为纯基底名（1.0.0 盾牌拆分）', () => {
    const { container } = render(<ModsCraftBrowser lang="cn" />)
    expect(grpBtnTexts(container as HTMLElement, '副手')).toEqual([
      '箭袋', '塔盾', '圆盾', '纹章盾', '轻盾', '法器'
    ])
  })

  it('en：手套变体去前缀，STR/DEX/INT 斜杠分隔', () => {
    const { container } = render(<ModsCraftBrowser lang="en" />)
    const texts = [...container.querySelectorAll('.craft-base-btn[data-base="Gloves"]')].map((b) => b.textContent ?? '')
    expect(texts).toEqual(['STR', 'DEX', 'INT', 'STR/DEX', 'STR/INT', 'DEX/INT'])
  })
})

describe('按词缀池分类（基础、渎灵、精华、其余池默认展开）', () => {
  const enterBelt = (): HTMLElement => {
    const { container } = render(<ModsCraftBrowser lang="cn" />)
    fireEvent.click(container.querySelector('.craft-base-btn[data-base="Belt"]') as HTMLElement)
    return container as HTMLElement
  }
  const catTitles = (scope: HTMLElement): string[] => [...scope.querySelectorAll('.craft-cat-title')].map((e) => e.textContent ?? '')

  it('腰带：前后缀两列依次是基础、渎灵、精华、完美精华·合金，再接鲜血印记、异界的、起源之树（两池合一），分类默认展开、T 阶收起', () => {
    const container = enterBelt()
    expect(catTitles(col(container, 1))).toEqual(['基础', '渎灵', '精华', '完美精华·合金', '鲜血印记', '异界的', '起源之树'])
    const other = col(container, 1).querySelector('.craft-cat[data-cat="breach_otherworldly-suffix"]') as HTMLElement
    expect([...other.querySelectorAll('.craft-fam-title')].map((e) => e.textContent)).toContain('召唤生物的打击造成近战溅射伤害')
    expect(container.querySelectorAll('.craft-tier-row').length).toBe(0)
  })

  it('不分前后缀区：瓦尔宝珠与 Orb of Sacrifice', () => {
    const container = enterBelt()
    expect(catTitles(container.querySelector('.craft-flat') as HTMLElement)).toEqual(['瓦尔宝珠', 'Orb of Sacrifice'])
  })

  it('点分类名收起该分类', () => {
    const container = enterBelt()
    const cat = col(container, 0).querySelector('.craft-cat[data-cat="desecrated-prefix"]') as HTMLElement
    expect(cat.querySelectorAll('.craft-fam').length).toBeGreaterThan(0)
    fireEvent.click(cat.querySelector('.craft-cat-head') as HTMLElement)
    expect(cat.querySelectorAll('.craft-fam').length).toBe(0)
  })

  it('精华一行合并同种各档，展开列出各档通货', () => {
    const container = enterBelt()
    const cat = col(container, 0).querySelector('.craft-cat[data-cat="essence-prefix"]') as HTMLElement
    const block = cat.querySelector('.craft-effect') as HTMLElement
    expect(block.querySelector('.craft-fam-meta')?.textContent).toMatch(/档$/)
    fireEvent.click(block.querySelector('.craft-fam-head') as HTMLElement)
    expect(block.querySelectorAll('.craft-effect-row').length).toBeGreaterThan(1)
  })

  it('单防变体（头盔·智）保留三防合并文案的增强精华与钢铁符文', () => {
    const { container } = render(<ModsCraftBrowser lang="en" />)
    fireEvent.click(container.querySelector('.craft-base-btn[data-base="Helmet"][data-cat="int"]') as HTMLElement)
    const essCat = col(container as HTMLElement, 0).querySelector('.craft-cat[data-cat="essence-prefix"]') as HTMLElement
    expect(essCat.textContent).toContain('Essence of Enhancement')
    const socketCat = container.querySelector('.craft-flat .craft-cat[data-cat="socket"]') as HTMLElement
    expect(socketCat.textContent).toContain('Iron Rune')
  })
})
