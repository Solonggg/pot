// @vitest-environment jsdom
/**
 * 模拟做装：按钮选基底/类别/物等；点击词条切换目标；护甲按属性类别筛词缀；精确权重方案。
 * author: wangjie
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { CraftSimView, CraftExplainRail, CurrencyChip } from '@/views/CraftSimView'
import { ModsCraftBrowser } from '@/views/mods/ModsCraftBrowser'
import { solveMdp, extractTopPlans, extractExplain, mdpCostItems, type MdpExplain, type TargetAffixSpec } from '@shared/craft-solver'
import { essenceModsFor, weightsBaseFor, variantsFor, variantShortLabel, groupStripsBasePrefix } from '@/modifier/craft'
import type { MdpWorkerRequest, MdpWorkerResponse } from '@/workers/mdp.worker'
import { initRenderer } from '../../helpers/game-data'

beforeAll(async () => {
  await initRenderer()
})

Element.prototype.scrollIntoView = vi.fn()
// jsdom 无 Worker:stub 成同步跑真实求解逻辑(与 mdp.worker.ts 一致)、异步回消息的假 Worker
// 有 prices 则按崇高石成本(costOf)求解并收集缺价，无则单位成本(期望操作次数)；disabled 透传剔除动作
class FakeMdpWorker {
  onmessage: ((ev: { data: MdpWorkerResponse }) => void) | null = null
  onerror: ((e: unknown) => void) | null = null
  postMessage(req: MdpWorkerRequest): void {
    const { state, targets, pools, prices, disabled } = req
    const missing = new Set<string>()
    const costOf = prices
      ? (a: Parameters<typeof mdpCostItems>[0]): number => mdpCostItems(a, targets, pools, state.baseCode).reduce((s, it) => {
          const p = prices[it.currency]
          if (p == null) missing.add(it.currency)
          return s + it.count * (p ?? 1)
        }, 0)
      : undefined
    const sol = solveMdp({ state, targets, pools }, { homogenisingOk: true, costOf, disabled })
    const tops = sol.solvable ? extractTopPlans(sol, 3) : []
    const explain = extractExplain(sol, (a) => mdpCostItems(a, targets, pools, state.baseCode))
    setTimeout(() => this.onmessage?.({ data: { tops, missingPrices: [...missing], explain } }), 0)
  }
  terminate(): void {}
}
vi.stubGlobal('Worker', FakeMdpWorker)
afterEach(cleanup)

const pickBase = (c: HTMLElement, base: string): void => { fireEvent.click(c.querySelector(`.cs2-pick-btn[data-base="${base}"]`) as HTMLElement) }
// 点某基底某属性变体（§25 平铺；data-base=code, data-cat=变体）
const pickVariant = (c: HTMLElement, base: string, cat: string): void => { fireEvent.click(c.querySelector(`.cs2-pick-btn[data-base="${base}"][data-cat="${cat}"]`) as HTMLElement) }
const prefixRows = (c: HTMLElement): HTMLElement[] => Array.from(c.querySelectorAll('.cs2-aff-col:first-child .cs2-aff')) as HTMLElement[]

describe('CraftSimView 选择 + 方案', () => {
  it('基底/物等用按钮点选；选非护甲基底后列出词缀，T 阶常显且只到 T4', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    expect(container.querySelectorAll('.cs2-pick-btn[data-base]').length).toBeGreaterThan(5)
    expect(container.querySelectorAll('.cs2-pick-btn[data-ilvl]').length).toBe(5)
    pickBase(container, 'Wand')
    expect(container.querySelectorAll('.cs2-aff-col').length).toBe(2)
    expect(container.querySelector('.cs2-aff-cb')).toBeNull()
    const row = prefixRows(container)[0]
    expect(row.querySelectorAll('.cs2-tier-btn').length).toBeGreaterThan(0)
    Array.from(container.querySelectorAll('.cs2-tier-btn')).forEach((b) => expect(Number(b.getAttribute('data-tier'))).toBeLessThanOrEqual(4))
  })

  it('点击词条切换目标（默认 T1），再点取消', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const row = prefixRows(container)[0]
    fireEvent.click(row)
    expect(row.className).toContain('target')
    expect(row.querySelector('.cs2-tier-btn.active')?.getAttribute('data-tier')).toBe('1')
    fireEvent.click(row)
    expect(row.className).not.toContain('target')
  })

  it('点击 T 阶/已有 按钮不会误触发整行选择以外的行为；已有按钮文案为「底材」', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const row = prefixRows(container)[0]
    const have = row.querySelector('.cs2-have-btn') as HTMLElement
    expect(have.textContent).toBe('底材')
    fireEvent.click(have)
    expect(row.className).toContain('existing')
    expect(row.className).not.toContain('target') // 点已有不应同时设为目标
  })

  it('词缀卡显示语义标签 chips（只保留 TAG_LABELS 覆盖项），且随语言三语切换', () => {
    // 火焰伤害词缀 tag 含 damage/elemental/fire/ailment（覆盖项），内部标记（unveiled_mod 等）隐藏
    const findFireCard = (c: HTMLElement): HTMLElement | undefined =>
      prefixRows(c).find((r) => /火焰伤害|火焰傷害|Fire Damage/.test(r.querySelector('.cs2-aff-name')?.textContent ?? ''))
    const cn = render(<CraftSimView lang="cn" />)
    pickBase(cn.container, 'Wand')
    const cnCard = findFireCard(cn.container)!
    const cnTags = Array.from(cnCard.querySelectorAll('.cs2-aff-tag')).map((e) => e.textContent)
    expect(cnTags.length).toBeGreaterThan(0)
    expect(cnTags.length).toBeLessThanOrEqual(4)
    expect(cnTags).toContain('伤害')
    expect(cnTags).toContain('火焰')
    // 未映射的内部标记不出现（原文英文不泄漏到卡片）
    expect(cnCard.querySelector('[data-tag="unveiled_mod"]')).toBeNull()
    cleanup()
    const tw = render(<CraftSimView lang="tw" />)
    pickBase(tw.container, 'Wand')
    const twTags = Array.from(findFireCard(tw.container)!.querySelectorAll('.cs2-aff-tag')).map((e) => e.textContent)
    expect(twTags).toContain('傷害')
    cleanup()
    const en = render(<CraftSimView lang="en" />)
    pickBase(en.container, 'Wand')
    const enTags = Array.from(findFireCard(en.container)!.querySelectorAll('.cs2-aff-tag')).map((e) => e.textContent)
    expect(enTags).toContain('Damage')
    expect(enTags).toContain('Fire')
  })

  it('悬停词缀的 tip 有多行 T 阶数值', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const tip = prefixRows(container)[0].querySelector('.cs2-aff-tip') as HTMLElement
    expect(tip.querySelectorAll('.cs2-tip-row').length).toBeGreaterThan(0)
  })

  it('可选词缀标题用 groupTitle：无 statId 复合词缀标题为 # 模板，不含具体数值区间（设计 §18.1）', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickVariant(container, 'Body Armour', 'str') // 力量变体：含 DefencesPercent 复合词缀
    const names = Array.from(container.querySelectorAll('.cs2-aff-name')).map((el) => el.textContent ?? '')
    // 复合护甲词缀（无 statId，护甲值+最大生命）以 # 模板呈现，不含任何具体数值
    const compound = names.find((n) => n.includes('护甲值') && n.includes('最大生命'))
    expect(compound).toBeTruthy()
    expect(compound).toContain('#')
    expect(/\d/.test(compound as string)).toBe(false) // 标题不暴露具体数值区间
    // 纯护甲值块标题亦为模板（旧行为会回退首条文本带 (a—b)% 区间）
    expect(names).toContain('增加#%护甲值')
    // 全部可选词缀标题均不含具体数值区间（# 模板归一）
    expect(names.every((n) => !/\(\d/.test(n))).toBe(true)
  })

  it('防具变体平铺：点变体按钮直接列词缀，无独立"属性类别"第二步与空态（设计 §25）', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    // 护甲有 7 变体按钮（str/dex/int/str_dex/str_int/dex_int/str_dex_int）
    expect(container.querySelectorAll('.cs2-pick-btn[data-base="Body Armour"]').length).toBe(7)
    // 无独立"类别"选择块空态（craftsim.pickCategoryFirst 已删）
    expect(container.textContent).not.toContain('请选择属性类别')
    // 点某一变体直接渲染两列词缀
    pickVariant(container, 'Body Armour', 'str')
    expect(container.querySelectorAll('.cs2-aff-col').length).toBe(2)
  })

  it('选目标后不自动计算(卡顿),点按钮手动触发 → 渲染 Top N 方案', async () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    fireEvent.click(prefixRows(container)[0])
    expect(container.querySelector('.cs2-mdp')).toBeNull() // 不再自动求解
    const btn = container.querySelector('[data-action="compute-mdp"]') as HTMLButtonElement
    expect(btn).toBeTruthy()
    fireEvent.click(btn)
    await new Promise((r) => setTimeout(r, 800)) // 求解在 Worker(测试为 stub)中跑,结果异步回传
    const plans = container.querySelectorAll('.cs2-mdp')
    expect(plans.length).toBeGreaterThanOrEqual(1) // Top N 完整方案(不同起手通货去重)
    expect(container.querySelectorAll('.cs2-mdp .cs2-mstep').length).toBeGreaterThanOrEqual(1)
    // 过程详解单轨图：阶段卡 + 完成卡 + 结果分布条随方案一起渲染
    const rail = container.querySelector('[data-testid="explain-rail"]') as HTMLElement
    expect(rail).toBeTruthy()
    const cards = rail.querySelectorAll('[data-rail-card]')
    expect(cards.length).toBeGreaterThanOrEqual(1)
    expect(rail.querySelector('[data-rail-goal]')).toBeTruthy()
    expect(rail.querySelectorAll('.cs2-rail-bar').length).toBe(cards.length)
    // 点阶段卡展开：命中率 chips 数量 = 目标数(此处 1)
    fireEvent.click(cards[0])
    expect(rail.querySelectorAll('.cs2-rail-hit').length).toBe(1)
  })

  it('计算后再改选择 → 结果失效,重新出现计算按钮', async () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const rows = prefixRows(container)
    fireEvent.click(rows[0])
    fireEvent.click(container.querySelector('[data-action="compute-mdp"]') as HTMLButtonElement)
    await new Promise((r) => setTimeout(r, 800))
    expect(container.querySelector('.cs2-mdp')).toBeTruthy()
    fireEvent.click(rows[0].querySelector('.cs2-tier-btn[data-tier="2"]') as HTMLElement) // 改 T 阶 → 失效
    expect(container.querySelector('.cs2-mdp')).toBeNull()
    expect(container.querySelector('[data-action="compute-mdp"]')).toBeTruthy()
  })

  it('超过 3 条同侧目标判为不可做', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const rows = prefixRows(container)
    for (let i = 0; i < 4; i++) fireEvent.click(rows[i])
    expect(container.querySelector('[data-illegal]')).toBeTruthy()
  })

  it('切换到低于词缀要求的物等时，红色标记超出等级的词缀/阶位', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    // 选一个目标（默认 T1）
    fireEvent.click(prefixRows(container)[0])
    // 切到很低物等 → 高阶词缀超出要求
    fireEvent.click(container.querySelector('.cs2-pick-btn[data-ilvl="70"]') as HTMLElement)
    expect(container.querySelectorAll('.cs2-tier-btn.over').length).toBeGreaterThan(0)
  })
})

describe('方案步骤通货 chip + 游戏内表述 tooltip', () => {
  const solveWandPlan = async (lang: 'cn' | 'en' | 'tw'): Promise<HTMLElement> => {
    const { container } = render(<CraftSimView lang={lang} />)
    pickBase(container, 'Wand')
    fireEvent.click(prefixRows(container)[0])
    fireEvent.click(container.querySelector('[data-action="compute-mdp"]') as HTMLButtonElement)
    await new Promise((r) => setTimeout(r, 800))
    return container
  }

  it('步骤标题渲染通货 chip：图标 + 名字（图标缺失时降级为纯名字）', async () => {
    const container = await solveWandPlan('cn')
    const chips = container.querySelectorAll('.cs2-mstep-title .cs2-cur-chip')
    expect(chips.length).toBeGreaterThanOrEqual(1)
    // 每个 chip 都有名字；图标视命中而定（缺失即无 img，降级不报错）
    chips.forEach((chip) => {
      expect(chip.querySelector('.cs2-cur-chip-name')?.textContent).toBeTruthy()
    })
    // 至少一个 chip 命中官方图标（Wand 起手基础通货必有图标）
    expect(container.querySelectorAll('.cs2-mstep-title .cs2-cur-chip-icon').length).toBeGreaterThanOrEqual(1)
  })

  it('chip tooltip 仿游戏内样式：头部名称条 + 分隔线 + 通用表述行（当前语言）', async () => {
    const cn = await solveWandPlan('cn')
    // 头部名称条与金系分隔线：结构断言
    const tips = cn.querySelectorAll('.cs2-mstep-title .cs2-cur-chip-tip')
    expect(tips.length).toBeGreaterThanOrEqual(1)
    expect(cn.querySelectorAll('.cs2-mstep-title .cs2-cur-chip-tip .cs2-tip-head').length).toBeGreaterThanOrEqual(1)
    // 至少一个 chip 有通用表述行（有 effect 数据者），且非空
    const effects = cn.querySelectorAll('.cs2-mstep-title .cs2-cur-chip-tip .cs2-tip-effect')
    expect(effects.length).toBeGreaterThanOrEqual(1)
    expect(Array.from(effects).every((e) => (e.textContent ?? '').trim().length > 0)).toBe(true)
    expect(cn.querySelectorAll('.cs2-mstep-title .cs2-cur-chip-tip .cs2-tip-sep').length).toBeGreaterThanOrEqual(1)
  })

  it('chip 名字按语言本地化（cn 中文 / en 英文）', async () => {
    const cn = await solveWandPlan('cn')
    const cnNames = Array.from(cn.querySelectorAll('.cs2-mstep-title .cs2-cur-chip-name')).map((n) => n.textContent)
    // 存在中文通货名（含 CJK 字符）
    expect(cnNames.some((n) => /[一-鿿]/.test(n ?? ''))).toBe(true)
    cleanup()
    const en = await solveWandPlan('en')
    const enNames = Array.from(en.querySelectorAll('.cs2-mstep-title .cs2-cur-chip-name')).map((n) => n.textContent)
    // 英文名不含 CJK
    expect(enNames.every((n) => !/[一-鿿]/.test(n ?? ''))).toBe(true)
  })
})

// P1 过程详解单轨图组件级：伪造 explain 数据验证回退车道、hover 联动高亮与候选词缀清单
describe('CraftExplainRail 车道联动 + 候选清单（P1）', () => {
  const target: TargetAffixSpec = {
    targetId: 'tg1', statId: 's1', family: 'F1', gen: 'prefix', label: '增加#%火焰伤害',
    tier: { mode: 'minimum', tier: 1 }, source: 'any', required: true,
  }
  const fakeExplain: MdpExplain = {
    expectedTotal: 10, costSum: 10,
    bill: [{ currency: 'Chaos Orb', count: 8 }],
    stages: [
      {
        kind: 'alchemy', gen: null, costItems: [{ currency: 'Orb of Alchemy', count: 1 }],
        effect: { setRarity: 'rare', added: { side: 'both', count: 4 } },
        uses: 1, cost: 0.2, meanHits: 0, targetHitRates: [0],
        outcome: { forward: 0.1, stay: 0, lateral: 0.9, backward: 0 },
        forwardTo: [{ to: 1, prob: 0.1 }], lateralTo: [{ to: 1, prob: 0.9 }], backwardTo: [],
      },
      {
        kind: 'chaos', gen: null, costItems: [{ currency: 'Chaos Orb', count: 1 }],
        effect: { removed: { side: 'random', count: 1 }, added: { side: 'random', count: 1 } },
        uses: 8, cost: 9.8, meanHits: 0.4, targetHitRates: [0.4],
        outcome: { forward: 0.2, stay: 0.6, lateral: 0, backward: 0.2 },
        forwardTo: [{ to: -1, prob: 0.2 }], lateralTo: [], backwardTo: [{ to: 0, prob: 0.2 }],
      },
    ],
  }
  const stubPool = { guaranteed: null, groups: [{ key: 'prefix|f', label: '增加#%火焰伤害', gen: 'prefix' as const, share: 0.62, tiers: [1, 2, 3] }] }

  it('回退链接画左侧红色虚线车道；hover 回退徽标 → 车道加粗、目标阶段卡高亮', () => {
    const { container } = render(
      <CraftExplainRail explain={fakeExplain} targets={[target]} lang="cn" priced={false} divine={0} classCode="Wand" candidatesFor={() => stubPool} />
    )
    const lanes = container.querySelectorAll('.cs2-rail-overlay path[stroke-dasharray]')
    expect(lanes.length).toBe(1) // 阶段2 → 阶段1 一条回退车道
    const badge = container.querySelector('.cs2-rail-out .back') as HTMLElement
    expect(badge).toBeTruthy()
    const cards = container.querySelectorAll('[data-rail-card]')
    expect(cards[0].className).not.toContain('back-hl')
    fireEvent.mouseEnter(badge)
    expect(cards[0].className).toContain('back-hl') // 回退目标 = 阶段1
    expect((container.querySelector('.cs2-rail-overlay path[stroke-dasharray]') as SVGPathElement).getAttribute('stroke-width')).toBe('2.4')
    fireEvent.mouseLeave(badge)
    expect(cards[0].className).not.toContain('back-hl')
  })

  it('展开阶段卡渲染候选词缀清单（名称/T阶/占比）；guaranteed 效果显示保证词', () => {
    const { container } = render(
      <CraftExplainRail explain={fakeExplain} targets={[target]} lang="cn" priced={false} divine={0} classCode="Wand" candidatesFor={() => stubPool} />
    )
    fireEvent.click(container.querySelectorAll('[data-rail-card]')[0])
    const pool = container.querySelector('[data-testid="rail-pool"]') as HTMLElement
    expect(pool).toBeTruthy()
    const row = pool.querySelector('.cs2-rail-pool-row') as HTMLElement
    expect(row.querySelector('.cs2-rail-pool-name')?.textContent).toBe('增加#%火焰伤害')
    expect(row.querySelector('.cs2-rail-pool-tiers')?.textContent).toBe('T1–T3')
    expect(row.querySelector('.cs2-rail-pool-share')?.textContent).toBe('62%')
    cleanup()
    // guaranteed:候选区显示保证词名 + 「保证命中」
    const g = render(
      <CraftExplainRail explain={fakeExplain} targets={[target]} lang="cn" priced={false} divine={0} classCode="Wand"
        candidatesFor={() => ({ guaranteed: '增加#%火焰伤害', groups: [] })} />
    )
    fireEvent.click(g.container.querySelectorAll('[data-rail-card]')[0])
    const grow = g.container.querySelector('.cs2-rail-pool-row.guaranteed') as HTMLElement
    expect(grow).toBeTruthy()
    expect(grow.querySelector('.cs2-rail-pool-share')?.textContent).toBe('保证命中')
  })
})

// §17 通货 tip 仿游戏内样式 + 精髓显示具体保证词缀
// 样本原为 Flail/Dagger；2026-07-11 未开放分类隐藏后改用可见基底（战矛/生命药剂）
describe('精髓 chip tip 显示该基底具体保证词缀', () => {
  it('essenceModsFor：Spear 完美磨砺精髓返回该基底具体保证前缀词缀（三语齐全）', () => {
    const mods = essenceModsFor('Spear', 'Perfect Essence of Abrasion')
    expect(mods.length).toBe(1)
    expect(mods[0].gen).toBe('prefix')
    expect(mods[0].textCn).toBe('获得等同于伤害(15—20)%的额外物理伤害')
    expect(mods[0].textEn).toBe('Gain (15—20)% of Damage as Extra Physical Damage')
    expect(mods[0].textTw).toBe('獲得等同於傷害(15—20)%的額外物理傷害')
    // 非精髓/无匹配 → 空数组
    expect(essenceModsFor('Spear', 'Exalted Orb')).toHaveLength(0)
    expect(essenceModsFor('Nope', 'Perfect Essence of Abrasion')).toHaveLength(0)
  })

  it('精髓 chip tip：追加「前缀/后缀 + 保证词缀」行，三语切换正确', () => {
    // cn：前缀标 + 中文保证词缀
    const cn = render(<CurrencyChip en="Perfect Essence of Abrasion" lang="cn" classCode="Spear" />)
    const cnRows = cn.container.querySelectorAll('.cs2-cur-chip-tip .cs2-tip-essmod')
    expect(cnRows.length).toBe(1)
    expect(cnRows[0].querySelector('b')?.textContent).toBe('前缀')
    expect(cnRows[0].querySelector('span')?.textContent).toBe('获得等同于伤害(15—20)%的额外物理伤害')
    cleanup()
    // tw：後綴标（此例为前綴）+ 繁体保证词缀
    const tw = render(<CurrencyChip en="Perfect Essence of Abrasion" lang="tw" classCode="Spear" />)
    const twRow = tw.container.querySelector('.cs2-cur-chip-tip .cs2-tip-essmod')!
    expect(twRow.querySelector('b')?.textContent).toBe('前綴')
    expect(twRow.querySelector('span')?.textContent).toBe('獲得等同於傷害(15—20)%的額外物理傷害')
    cleanup()
    // en：Prefixes 标 + 英文保证词缀
    const en = render(<CurrencyChip en="Perfect Essence of Abrasion" lang="en" classCode="Spear" />)
    const enRow = en.container.querySelector('.cs2-cur-chip-tip .cs2-tip-essmod')!
    expect(enRow.querySelector('b')?.textContent).toBe('Prefixes')
    expect(enRow.querySelector('span')?.textContent).toBe('Gain (15—20)% of Damage as Extra Physical Damage')
  })

  it('同名前后缀两条都列（如 Essence of the Abyss 前后缀各一）', () => {
    const rows = essenceModsFor('Body Armour', 'Essence of the Abyss')
    expect(rows.length).toBe(2)
    const { container } = render(<CurrencyChip en="Essence of the Abyss" lang="cn" classCode="Body Armour" />)
    expect(container.querySelectorAll('.cs2-cur-chip-tip .cs2-tip-essmod').length).toBe(2)
    const tags = Array.from(container.querySelectorAll('.cs2-cur-chip-tip .cs2-tip-essmod b')).map((b) => b.textContent).sort()
    expect(tags).toEqual(['前缀', '后缀'])
  })

  it('非精髓 chip 结构不变：有 effect 则头部+分隔线+表述行，无 essmod 行', () => {
    const { container } = render(<CurrencyChip en="Chaos Orb" lang="cn" classCode="Spear" />)
    expect(container.querySelector('.cs2-cur-chip-tip .cs2-tip-head')?.textContent).toBeTruthy()
    expect(container.querySelectorAll('.cs2-cur-chip-tip .cs2-tip-essmod').length).toBe(0)
    // 有游戏内表述数据者显示表述行与分隔线；无则仅头部（见下一用例）
    const effect = container.querySelector('.cs2-cur-chip-tip .cs2-tip-effect')
    if (effect) {
      expect((effect.textContent ?? '').trim().length).toBeGreaterThan(0)
      expect(container.querySelector('.cs2-cur-chip-tip .cs2-tip-sep')).toBeTruthy()
    }
  })

  it('无 effect 且非精髓：tip 仅名称头部（无分隔线/表述/词缀行）', () => {
    // 构造一个库内无 effect、非精髓的通货名（不存在于 currency_effect / craft_essence）
    const fake = '__no_such_currency_zzz__'
    const { container } = render(<CurrencyChip en={fake} lang="cn" classCode="Spear" />)
    expect(container.querySelector('.cs2-cur-chip-tip .cs2-tip-head')?.textContent).toBe(fake)
    expect(container.querySelector('.cs2-cur-chip-tip .cs2-tip-sep')).toBeNull()
    expect(container.querySelector('.cs2-cur-chip-tip .cs2-tip-effect')).toBeNull()
    expect(container.querySelectorAll('.cs2-cur-chip-tip .cs2-tip-essmod').length).toBe(0)
  })
})

// §18.4 跨视图基底分组顺序一致：两视图同源 CRAFT_GROUPS，渲染出的组序须一致且=需求序
// §22：分组结构对齐 poe2db /Modifiers 索引页 14 组，组序=页面顺序
describe('跨视图基底分组顺序一致（设计 §18.4 / §22）', () => {
  const REQUIRED = [
    '单手武器', '双手武器', '饰品', '腰带', '手套', '鞋子', '护甲', '头盔',
    '副手', '珠宝', '药剂', '遗物', '石板', '引路石'
  ]

  it('模拟做装基底分组顺序=需求序', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    // 物等行也是 cs2-base-group（同构），故基底分组标签须限定 cs2-base-groups 内取（排除物等行标签）
    const labels = [...container.querySelectorAll('.cs2-base-groups .cs2-group-label')].map((el) => el.textContent ?? '')
    expect(labels).toEqual(REQUIRED)
  })

  it('模拟做装与词缀库两视图渲染的基底分组顺序完全一致', () => {
    const sim = render(<CraftSimView lang="cn" />)
    const simLabels = [...sim.container.querySelectorAll('.cs2-base-groups .cs2-group-label')].map((el) => el.textContent ?? '')
    cleanup()
    const mods = render(<ModsCraftBrowser lang="cn" />)
    // 词缀库分类交互重构后组名标签类名 .mods-side-label → .craft-group-label（设计 §19.3）
    const modsLabels = [...mods.container.querySelectorAll('.craft-group-label')].map((el) => el.textContent ?? '')
    expect(simLabels).toEqual(modsLabels) // 同源 CRAFT_GROUPS，两处渲染组序须一致
    expect(simLabels).toEqual(REQUIRED)
  })

  it('珠宝组渲染 8 个具体基底、遗物组 7 个，简中名按组内顺序（设计 §25）', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    // 按组标签文本定位组容器，再取该组内 .cs2-pick-btn[data-base] 文本序列
    const btnsOfGroup = (groupLabel: string): string[] => {
      const grp = [...container.querySelectorAll('.cs2-base-group')].find(
        (g) => g.querySelector('.cs2-group-label')?.textContent === groupLabel
      ) as HTMLElement | undefined
      return [...(grp?.querySelectorAll('.cs2-pick-btn[data-base]') ?? [])].map((b) => b.textContent ?? '')
    }
    expect(btnsOfGroup('珠宝')).toEqual([
      '红玉', '翡翠', '蓝玉', '宝钻', '失落的红玉', '失落的翡翠', '失落的蓝玉', '失落的宝钻'
    ])
    expect(btnsOfGroup('遗物')).toEqual([
      '壶瓮遗物', '土罐遗物', '花瓶遗物', '封印遗物', '匣柜遗物', '挂毯遗物', '熏香遗物'
    ])
  })
})

describe('无权重数据类目(生命药剂等 poe2db 全占位)', () => {
  it('生命药剂:全部卡片权重列为空(等权重求解);法杖:至少一张卡片显示权重数字(全阶统一者)', () => {
    // §23.1：全阶权重相同的词缀才显示数字；生命药剂为占位无数据 → 任何卡片都不显示
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'LifeFlask') // craft_mod 中 LifeFlask 权重全占位(distinct=1，poe2db 无数据)
    const dagW = prefixRows(container).map((r) => (r.querySelector('.cs2-aff-w') as HTMLElement).textContent ?? '')
    expect(dagW.every((w) => w === '')).toBe(true)
    cleanup()
    const { container: c2 } = render(<CraftSimView lang="cn" />)
    pickBase(c2, 'Wand')
    // 法杖有真实权重数据：存在全阶统一权重的前缀（如 +#最大魔力）显示数字
    const wandW = prefixRows(c2).map((r) => (r.querySelector('.cs2-aff-w') as HTMLElement).textContent ?? '')
    expect(wandW.some((w) => Number(w) > 0)).toBe(true)
  })
})

// §23.1 权重显示规则修订（推翻 §20 求和）：全阶权重相同→显示该值；有差异→卡片不显示数字；tip 逐阶权重列保留
describe('词缀权重全阶统一显示（设计 §23.1）', () => {
  const affByName = (c: HTMLElement, col: 'prefix' | 'suffix', match: (n: string) => boolean): HTMLElement | undefined => {
    const sel = col === 'prefix' ? '.cs2-aff-col:first-child .cs2-aff' : '.cs2-aff-col:last-child .cs2-aff'
    return Array.from(c.querySelectorAll(sel)).find((el) => match((el.querySelector('.cs2-aff-name')?.textContent ?? ''))) as HTMLElement | undefined
  }
  const wText = (row: HTMLElement): string => (row.querySelector('.cs2-aff-w') as HTMLElement).textContent ?? ''

  it('法杖前缀「增加#%火焰伤害」各阶权重不同（50~500）→ 卡片不显示数字', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const fire = affByName(container, 'prefix', (n) => n.includes('火焰伤害'))!
    expect(fire).toBeTruthy()
    // 火伤 T1..T8 权重 = 50/100/200/300/400/500/500/500（存在差异）→ 卡片无权重数字
    expect(wText(fire)).toBe('')
  })

  it('法杖前缀「+#最大魔力」全阶权重相同（1000）→ 卡片显示 1000', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const mana = affByName(container, 'prefix', (n) => n === '+#最大魔力')! // 独立词缀，非「法术伤害+最大魔力」复合
    expect(mana).toBeTruthy()
    expect(wText(mana)).toBe('1000')
  })

  it('tip 权重列表头存在，各阶权重逐阶显示（火伤 T1..T8 = 50/100/200/300/400/500/500/500）', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const fire = affByName(container, 'prefix', (n) => n.includes('火焰伤害'))!
    const tip = fire.querySelector('.cs2-aff-tip') as HTMLElement
    expect(tip.className).toContain('has-w')
    expect(tip.querySelector('.cs2-tip-head em')?.textContent).toBe('权重')
    const ws = Array.from(tip.querySelectorAll('.cs2-tip-row:not(.cs2-tip-head) .cs2-tip-w')).map((e) => e.textContent)
    expect(ws.slice(0, 8)).toEqual(['50', '100', '200', '300', '400', '500', '500', '500'])
  })

  it('weighted=false 类目（生命药剂）：卡片与 tip 权重列均不渲染', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'LifeFlask')
    const row = prefixRows(container)[0]
    expect(wText(row)).toBe('') // 卡片权重不显示
    const tip = row.querySelector('.cs2-aff-tip') as HTMLElement
    expect(tip.className).not.toContain('has-w')
    expect(tip.querySelector('.cs2-tip-head em')).toBeNull() // 权重表头不渲染
    expect(tip.querySelector('.cs2-tip-w')).toBeNull() // 权重列不渲染
  })
})

// §23.2 标签点击过滤：卡片 tag chip 可点击 → 加入过滤集合（多选 AND）；前后缀两列同时过滤；
// 过滤条显示激活 chips（单击移除 / 清空）；切基底重置
describe('标签点击过滤（设计 §23.2）', () => {
  const rows = (c: HTMLElement, col: 'prefix' | 'suffix'): HTMLElement[] => {
    const sel = col === 'prefix' ? '.cs2-aff-col:first-child .cs2-aff' : '.cs2-aff-col:last-child .cs2-aff'
    return Array.from(c.querySelectorAll(sel)) as HTMLElement[]
  }
  const tagBtn = (c: HTMLElement, label: string): HTMLElement | undefined =>
    Array.from(c.querySelectorAll('.cs2-aff-tag')).find((e) => e.textContent === label) as HTMLElement | undefined
  const hasTag = (row: HTMLElement, label: string): boolean =>
    Array.from(row.querySelectorAll('.cs2-aff-tag')).some((e) => e.textContent === label)

  it('点击「火焰」标签 → 两列仅余含 fire 标签的词缀；再点「伤害」取交集；移除单个恢复；清空恢复全部；切基底重置', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const beforePre = rows(container, 'prefix').length
    const beforeSuf = rows(container, 'suffix').length
    expect(container.querySelector('[data-testid="tag-filterbar"]')).toBeNull() // 无激活时过滤条不渲染

    // 点火伤词缀卡片上的「火焰」chip → 过滤
    const fireCard = rows(container, 'prefix').find((r) => /火焰伤害/.test(r.querySelector('.cs2-aff-name')?.textContent ?? ''))!
    fireEvent.click(tagBtn(fireCard, '火焰') as HTMLElement)
    // 点标签不应把该卡片设为目标（阻止冒泡）
    expect(fireCard.className).not.toContain('target')
    expect(container.querySelector('[data-testid="tag-filterbar"]')).toBeTruthy()
    // 两列均只剩含「火焰」的词缀
    const preFire = rows(container, 'prefix'); const sufFire = rows(container, 'suffix')
    expect(preFire.length).toBeGreaterThan(0)
    expect(preFire.length).toBeLessThan(beforePre)
    expect(preFire.every((r) => hasTag(r, '火焰'))).toBe(true)
    expect(sufFire.every((r) => hasTag(r, '火焰'))).toBe(true)

    // 再点「伤害」→ 交集（AND）：留下的须同时含 火焰 与 伤害
    const dmgBtn = tagBtn(container, '伤害')!
    fireEvent.click(dmgBtn)
    const preBoth = rows(container, 'prefix')
    expect(preBoth.length).toBeGreaterThan(0)
    expect(preBoth.length).toBeLessThanOrEqual(preFire.length)
    expect(preBoth.every((r) => hasTag(r, '火焰') && hasTag(r, '伤害'))).toBe(true)
    // 过滤条含两个激活 chip
    expect(container.querySelectorAll('[data-testid="tag-filterbar"] .cs2-tag-filter').length).toBe(2)

    // 移除「伤害」→ 恢复到仅「火焰」口径
    const chipDmg = Array.from(container.querySelectorAll('.cs2-tag-filter')).find((e) => (e.textContent ?? '').includes('伤害'))!
    fireEvent.click(chipDmg)
    expect(rows(container, 'prefix').length).toBe(preFire.length)
    expect(container.querySelectorAll('.cs2-tag-filter').length).toBe(1)

    // 清空 → 恢复全部，过滤条消失
    fireEvent.click(container.querySelector('[data-action="clear-tags"]') as HTMLElement)
    expect(container.querySelector('[data-testid="tag-filterbar"]')).toBeNull()
    expect(rows(container, 'prefix').length).toBe(beforePre)
    expect(rows(container, 'suffix').length).toBe(beforeSuf)

    // 再次激活后切基底 → 过滤集合重置
    fireEvent.click(tagBtn(container, '火焰') as HTMLElement)
    expect(container.querySelector('[data-testid="tag-filterbar"]')).toBeTruthy()
    pickBase(container, 'Sceptre')
    expect(container.querySelector('[data-testid="tag-filterbar"]')).toBeNull()
  })
})

// §29 T阶 tip 表格化对齐（替换 §24 逐行独立 grid 的 auto 列宽错位方案）
// + §24 底材按钮/标签统一风格 hover-tip（沿用）
describe('§29 tip 表格化对齐 + §24 统一风格 hover-tip', () => {
  // jsdom 不加载外部样式表，直接读 craftsim.css 源文件断言容器 grid 列模板与行 contents
  const css = readFileSync(resolve(process.cwd(), 'src/renderer/src/styles/craftsim.css'), 'utf-8')

  it('§29 tip 容器成单一 grid 表格，各行 display:contents 共享列轨道（替换旧逐行独立 grid）', () => {
    // 旧方案：.cs2-tip-row 逐行独立 grid（26px auto auto minmax… / 26px 30px minmax… 等）—— 不应残留
    expect(css).not.toMatch(/\.cs2-aff-tip(\.has-w)? \.cs2-tip-row\s*\{[^}]*grid-template-columns/)
    // 行改 display:contents（不再生成独立 grid 盒），共享父容器列轨道
    const rowRule = css.match(/^\.cs2-tip-row\s*\{([^}]*)\}/m)?.[1] ?? ''
    expect(rowRule).toContain('display: contents')
    // 容器 .cs2-aff-tip 成 grid：无权重形态三列（T阶 / 等级 / 数值范围）
    // （.cs2-aff-tip 有多条规则，取含 grid-template-columns 的那块）
    const contRule = css.match(/\.cs2-aff-tip\s*\{([^}]*grid-template-columns[^}]*)\}/)?.[1] ?? ''
    expect(contRule).toContain('grid-template-columns: max-content max-content minmax(0, 1fr)')
    expect(contRule).toContain('column-gap: 8px')
    // hover 时以 display:grid 展开（非 block，否则 contents 行失去列轨道）
    expect(css).toMatch(/\.cs2-aff:hover \.cs2-aff-tip\s*\{[^}]*display: grid/)
    // has-w（weighted）追加权重列成四列，列间距收紧到 6px
    const hasWRule = css.match(/\.cs2-aff-tip\.has-w\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(hasWRule).toContain('grid-template-columns: max-content max-content max-content minmax(0, 1fr)')
    expect(hasWRule).toContain('column-gap: 6px')
    // 标题行占满全部列
    expect(css).toMatch(/\.cs2-aff-tip \.cs2-tip-title\s*\{[^}]*grid-column: 1 \/ -1/)
    // 对齐规则：T阶列（文字）左对齐、等级列（数字）右对齐、权重列（数字）右对齐、数值范围列（文字）默认左对齐
    expect(css).toMatch(/\.cs2-tip-row b\s*\{[^}]*text-align: left/)
    expect(css).toMatch(/\.cs2-tip-row i\s*\{[^}]*text-align: right/)
    expect(css).toMatch(/\.cs2-aff-tip \.cs2-tip-w\s*\{[^}]*text-align: right/)
  })

  it('§29 有权重形态：容器 has-w 四列、行 contents，权重列右齐类存在（RTL 结构断言）', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand') // 法杖 weighted=true
    const tip = prefixRows(container)[0].querySelector('.cs2-aff-tip') as HTMLElement
    expect(tip).toBeTruthy()
    expect(tip.className).toContain('has-w') // 四列形态
    // 标题 + 表头行 + 数据行都在同一 tip 容器内（共享列轨道的前提：同父）
    expect(tip.querySelector('.cs2-tip-title')).toBeTruthy()
    expect(tip.querySelectorAll('.cs2-tip-row').length).toBeGreaterThan(1)
    // 表头四列齐全：T阶(b) / 等级(i) / 权重(em) / 数值范围(span)
    const head = tip.querySelector('.cs2-tip-row.cs2-tip-head') as HTMLElement
    expect(head.querySelector('b')).toBeTruthy()
    expect(head.querySelector('i')).toBeTruthy()
    expect(head.querySelector('em')).toBeTruthy()
    expect(head.querySelector('span')).toBeTruthy()
    // 数据行权重单元格用右齐类 .cs2-tip-w、等级用 i（右齐）
    const dataRow = tip.querySelector('.cs2-tip-row:not(.cs2-tip-head)') as HTMLElement
    expect(dataRow.querySelector('.cs2-tip-w')).toBeTruthy()
    expect(dataRow.querySelector('i')).toBeTruthy()
  })

  it('§29 无权重形态（生命药剂）：容器无 has-w（三列），无权重列 em/.cs2-tip-w', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'LifeFlask') // weighted=false
    const tip = prefixRows(container)[0].querySelector('.cs2-aff-tip') as HTMLElement
    expect(tip.className).not.toContain('has-w') // 三列形态
    expect(tip.querySelector('.cs2-tip-head em')).toBeNull()
    expect(tip.querySelector('.cs2-tip-w')).toBeNull()
    // 表头三列：T阶(b) / 等级(i) / 数值范围(span)
    const head = tip.querySelector('.cs2-tip-row.cs2-tip-head') as HTMLElement
    expect(head.querySelector('b')).toBeTruthy()
    expect(head.querySelector('i')).toBeTruthy()
    expect(head.querySelector('span')).toBeTruthy()
  })

  it('底材按钮：hover 态样式存在，且用统一 hover-tip 包裹，文案三语正确', () => {
    // hover 态：.cs2-have-btn:hover 有样式规则（可感知交互）
    expect(css).toMatch(/\.cs2-have-btn:hover\s*\{[^}]+\}/)
    // 通用 hint-tip 结构存在（.cs2-hint 包裹 + .cs2-hint-tip 上方弹出浮层）
    expect(css).toMatch(/\.cs2-hint-tip\s*\{[^}]*bottom: calc\(100% \+ 6px\)/)
    for (const [lang, text] of [['cn', '设为底材自带词缀'], ['tw', '設為底材自帶詞綴'], ['en', "Mark as the base item's own mod"]] as const) {
      cleanup()
      const { container } = render(<CraftSimView lang={lang} />)
      pickBase(container, 'Wand')
      const wrap = (container.querySelector('.cs2-have-btn') as HTMLElement).closest('.cs2-hint') as HTMLElement
      expect(wrap).toBeTruthy() // 底材按钮被 hint-tip 包裹
      expect(wrap.querySelector('.cs2-hint-tip')?.textContent).toBe(text)
    }
  })

  it('tag chip：移除原生 title，改用统一 hover-tip 浮层（文案 tagFilterHint）', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const chip = container.querySelector('.cs2-aff-tag') as HTMLElement
    expect(chip).toBeTruthy()
    expect(chip.getAttribute('title')).toBeNull() // 不再用原生 title
    const wrap = chip.closest('.cs2-hint') as HTMLElement
    expect(wrap).toBeTruthy()
    const tip = wrap.querySelector('.cs2-hint-tip') as HTMLElement
    expect(tip).toBeTruthy()
    expect(tip.classList.contains('cs2-tip')).toBe(true) // 同款深色面板浮层
    expect(tip.textContent).toBe('点击按此标签过滤')
  })
})

// §25 防具属性变体平铺进分类条 + 基底选择区折叠
describe('防具属性变体平铺（设计 §25）', () => {
  it('分类条变体按钮数量与序：手套 6 / 护甲 7 / 盾牌 3（序同 poe2db）', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    const cats = (code: string): (string | null)[] =>
      [...container.querySelectorAll(`.cs2-pick-btn[data-base="${code}"]`)].map((b) => b.getAttribute('data-cat'))
    expect(cats('Gloves')).toEqual(['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int'])
    expect(cats('Body Armour')).toEqual(['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int', 'str_dex_int'])
    expect(cats('Shield')).toEqual(['str', 'str_dex', 'str_int'])
    // 轻盾/法器/武器不变体：单按钮无 data-cat
    expect(cats('Buckler')).toEqual([null])
    expect(cats('Focus')).toEqual([null])
    expect(cats('Wand')).toEqual([null])
  })

  it('点"智"直接渲染两列词缀，权重基底=GLOVES (INT)，不出现纯护甲值词缀', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    const intBtn = container.querySelector('.cs2-pick-btn[data-base="Gloves"][data-cat="int"]') as HTMLElement
    // §27：手套为单基底组，变体按钮去「手套·」前缀，只显着色短名「智」
    expect(intBtn.textContent).toBe('智')
    pickVariant(container, 'Gloves', 'int')
    expect(container.querySelectorAll('.cs2-aff-col').length).toBe(2) // 直接出词缀两列，无第二步
    // 权重基底断言：智慧变体 → GLOVES (INT)
    expect(weightsBaseFor('Gloves', 'int')).toBe('GLOVES (INT)')
    // 词缀池不含纯护甲值/闪避值（int 只允许 es 防御 stat）
    const names = [...container.querySelectorAll('.cs2-aff-name')].map((e) => e.textContent ?? '')
    expect(names.some((n) => n.includes('能量护盾'))).toBe(true)
    expect(names).not.toContain('增加#%护甲值')
    expect(names).not.toContain('增加#%闪避值')
  })

  it('str_dex_int（全属护甲）v5 换源后有权重基底（poe2db 有 Body_Armours_str_dex_int 变体页）', () => {
    expect(weightsBaseFor('Body Armour', 'str_dex_int')).toBe('BODY ARMOUR (STR/DEX/INT)')
    // 六变体有权重基底
    expect(weightsBaseFor('Body Armour', 'str')).toBe('BODY ARMOUR (STR)')
    expect(weightsBaseFor('Body Armour', 'dex_int')).toBe('BODY ARMOUR (DEX/INT)')
    // variantsFor 契约：护甲 7 变体末位为 str_dex_int
    expect(variantsFor('Body Armour').map((v) => v.category)).toEqual(['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int', 'str_dex_int'])
    expect(variantsFor('Wand')).toEqual([{ code: 'Wand', category: null, short: null }])
  })

  it('分类条折叠→摘要行（当前变体名 + 物等）→展开还原', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickVariant(container, 'Gloves', 'int') // 手套·智
    fireEvent.click(container.querySelector('.cs2-pick-btn[data-ilvl="80"]') as HTMLElement) // 固定物等 80（避免 persisted 跨用例残留）
    // 折叠
    fireEvent.click(container.querySelector('[data-action="collapse-setup"]') as HTMLElement)
    const summary = container.querySelector('[data-testid="setup-summary"]') as HTMLElement
    expect(summary).toBeTruthy()
    expect(summary.querySelector('.cs2-summary-base')?.textContent).toBe('手套·智')
    expect(summary.querySelector('.cs2-summary-ilvl')?.textContent).toContain('80') // 物等
    // 折叠态无分组按钮
    expect(container.querySelector('.cs2-base-group')).toBeNull()
    // 展开还原：仍选中手套·智，词缀两列在
    fireEvent.click(container.querySelector('[data-action="expand-setup"]') as HTMLElement)
    expect(container.querySelector('[data-testid="setup-summary"]')).toBeNull()
    expect((container.querySelector('.cs2-pick-btn.active[data-base]') as HTMLElement).getAttribute('data-cat')).toBe('int')
    expect(container.querySelectorAll('.cs2-aff-col').length).toBe(2)
  })
})

// §27 变体按钮去基底名前缀 + 短名纯文本（修订：撤销三色逐字着色）
describe('变体按钮去前缀 + 短名纯文本（设计 §27）', () => {
  const btn = (c: HTMLElement, base: string, cat: string): HTMLElement =>
    c.querySelector(`.cs2-pick-btn[data-base="${base}"][data-cat="${cat}"]`) as HTMLElement

  it('groupStripsBasePrefix：单基底组去前缀，多基底组保留', () => {
    expect(groupStripsBasePrefix(['Gloves'])).toBe(true) // 手套组仅 1 基底
    expect(groupStripsBasePrefix(['Body Armour'])).toBe(true)
    expect(groupStripsBasePrefix(['Quiver', 'Shield', 'Buckler', 'Focus'])).toBe(false) // 副手 4 基底
  })

  it('variantShortLabel：短名纯文本（cn 单字连写 / en 缩写斜杠分隔）', () => {
    expect(variantShortLabel('str', 'cn')).toBe('力')
    expect(variantShortLabel('str_dex', 'cn')).toBe('力敏')
    // 全属为「力敏智」三字（非中性「全属」二字）
    expect(variantShortLabel('str_dex_int', 'cn')).toBe('力敏智')
    expect(variantShortLabel('str_dex', 'en')).toBe('STR/DEX')
    expect(variantShortLabel(null, 'cn')).toBe('')
  })

  it('手套行（单基底组）：按钮文本=力/敏/智/力敏/力智/敏智，无「手套·」前缀', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    const texts = [...container.querySelectorAll('.cs2-pick-btn[data-base="Gloves"]')].map((b) => b.textContent ?? '')
    expect(texts).toEqual(['力', '敏', '智', '力敏', '力智', '敏智'])
    // 短名为纯文本（§27 修订：无逐字着色 span）
    const short = btn(container as HTMLElement, 'Gloves', 'str_dex').querySelector('.cs2-variant-short') as HTMLElement
    expect(short.textContent).toBe('力敏')
    expect(short.querySelectorAll('span').length).toBe(0)
  })

  it('护甲行含「力敏智」（全属，str_dex_int）', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    const allBtn = btn(container as HTMLElement, 'Body Armour', 'str_dex_int')
    expect(allBtn.textContent).toBe('力敏智') // 无前缀、无「全属」二字
  })

  it('副手盾牌（多基底组）保留「盾牌·」前缀；箭袋/轻盾/法器为纯基底名', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    const offhand = [...container.querySelectorAll('.cs2-base-group')].find(
      (g) => g.querySelector('.cs2-group-label')?.textContent === '副手'
    ) as HTMLElement
    const texts = [...offhand.querySelectorAll('.cs2-pick-btn')].map((b) => b.textContent ?? '')
    expect(texts).toEqual(['箭袋', '盾牌·力', '盾牌·力敏', '盾牌·力智', '轻盾', '法器'])
  })

  it('en：手套变体去前缀，STR/DEX/INT 斜杠分隔', () => {
    const { container } = render(<CraftSimView lang="en" />)
    const texts = [...container.querySelectorAll('.cs2-pick-btn[data-base="Gloves"]')].map((b) => b.textContent ?? '')
    expect(texts).toEqual(['STR', 'DEX', 'INT', 'STR/DEX', 'STR/INT', 'DEX/INT'])
    expect(btn(container as HTMLElement, 'Gloves', 'str_int').textContent).toBe('STR/INT')
  })

  it('折叠摘要行同构：手套·智（保留基底名）', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickVariant(container as HTMLElement, 'Gloves', 'int')
    fireEvent.click(container.querySelector('[data-action="collapse-setup"]') as HTMLElement)
    const base = container.querySelector('.cs2-summary-base') as HTMLElement
    expect(base.textContent).toBe('手套·智') // 折叠态无组上下文，保留基底名
  })
})
