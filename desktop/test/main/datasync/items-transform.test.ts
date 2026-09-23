/**
 * items 域 transform 形状单测（应用内数据同步 · 第三阶段）：
 * 用注入的 fetchText（内存 fixtures）驱动共享 buildItemDetails，验证 items 条目形状与值域
 * （cls/group/icon + en/cn/tw = {name,lines}）与管线产出一致（同一 transform 模块保证）。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { pool } from '../../../pipeline/lib/pool.mjs'
import { buildItemDetails, CLASS_GROUPS } from '../../../pipeline/lib/items.mjs'

// 极简但合法的 poe2db 分类页片段：一个含「/N」计数的非屏蔽 card-header（物品标签页）+ 一张物品卡。
const claimsPage = (name: string, base: string): string => `
<h5 class="card-header">Claws Item / 1</h5>
<div class="d-flex border-top rounded">
  <div class="flex-shrink-0"><a class="whiteitem ${base}" href="/us/Crude_Claw"><img src="https://cdn/claw.webp"></a></div>
  <div class="flex-grow-1 ms-2"><a class="whiteitem ${base}" href="/us/Crude_Claw">${name}</a>
    <div><div class="property">Physical Damage: 5-10</div><div class="separator"></div>
      <div class="requirements">Requires Level 1</div></div></div>
</div>
<div class="tab-pane fade"></div>`

/** 按 URL 路由内存 fixtures：仅 Claws 分类三语页有内容，其余分类返回空（→ emptyClass）。 */
async function fetchText(url: string): Promise<{ text: string; cached: boolean }> {
  if (url.endsWith('/Claws')) {
    if (url.includes('/us/')) return { text: claimsPage('Crude Claw', 'Crude_Claw'), cached: false }
    if (url.includes('/cn/')) return { text: claimsPage('粗制利爪', 'Crude_Claw'), cached: false }
    return { text: claimsPage('粗製利爪', 'Crude_Claw'), cached: false }
  }
  return { text: '', cached: false }
}

describe('buildItemDetails transform 形状', () => {
  it('物品条目：cls/group/icon + 三语 {name,lines}', async () => {
    const res = await buildItemDetails({ fetchText, pool })

    const it = res.items['Crude_Claw'] as {
      cls: string
      group: string
      icon?: string
      en: { name: string; lines: unknown[] }
      cn?: { name: string }
      tw?: { name: string }
    }
    expect(it).toBeTruthy()
    expect(it.cls).toBe('Claws')
    expect(it.group).toBe('weapon') // CLASS_GROUPS.weapon 含 Claws
    expect(CLASS_GROUPS.weapon).toContain('Claws')
    expect(it.icon).toBe('https://cdn/claw.webp') // 本模块内仍为 CDN URL（本地化由调用方处理）
    expect(it.en.name).toBe('Crude Claw')
    expect(Array.isArray(it.en.lines)).toBe(true)
    expect(it.en.lines.length).toBeGreaterThan(0)
    expect(it.cn?.name).toBe('粗制利爪')
    expect(it.tw?.name).toBe('粗製利爪')

    // 素材 URL 集合按 icon 收集
    expect(res.iconUrls.has('https://cdn/claw.webp')).toBe(true)
    // 只有 Claws 有内容，其余分类记为空
    expect(res.emptyClasses.length).toBeGreaterThan(0)
  })
})

// 2026-09 起 poe2db 标签页改为 <div id="…">，不再带 tab-pane 类
const card = (slug: string, name: string): string => `
<div class="d-flex border-top rounded">
  <div class="flex-shrink-0"><a class="whiteitem Base" href="/us/${slug}"><img src="https://cdn/${slug}.webp"></a></div>
  <div class="flex-grow-1 ms-2"><a class="whiteitem Base" href="/us/${slug}">${name}</a>
    <div><div class="property">Physical Damage: 5-10</div></div></div>
</div>`
const newLayoutPage = (n: number, claimed: number): string =>
  `<div id="WandsItem"><div class="card"><h5 class="card-header">Wands Item /${claimed} </h5>` +
  Array.from({ length: n }, (_, i) => card(`Wand_${i}`, `Wand ${i}`)).join('') +
  `</div></div><div id="EssenceRef"><div class="card"><h5 class="card-header">Essence Ref /1 </h5>${card('Essence_of_Ice', 'Essence of Ice')}</div></div>`

const onlyWands = (page: string) => async (url: string): Promise<{ text: string; cached: boolean }> =>
  ({ text: url.endsWith('/Wands') ? page : '', cached: false })

describe('buildItemDetails 页面结构守卫', () => {
  it('新版 <div id> 标签页：物品区止于下一个标签页，不混入后面的物品', async () => {
    const res = await buildItemDetails({ fetchText: onlyWands(newLayoutPage(6, 6)), pool })
    expect(Object.keys(res.items).filter((s) => s.startsWith('Wand_')).length).toBe(6)
    expect(res.items['Essence_of_Ice']).toBeUndefined()
    expect(res.perClass.find((c) => c.cls === 'Wands')).toMatchObject({ parsed: 6, expected: 6 })
  })

  it('解析数不到标注数 7 成时抛错，不写库', async () => {
    await expect(buildItemDetails({ fetchText: onlyWands(newLayoutPage(3, 10)), pool })).rejects.toThrow(/Wands 解析 3 \/ 标注 10/)
  })
})
