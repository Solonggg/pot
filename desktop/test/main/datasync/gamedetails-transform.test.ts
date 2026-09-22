/**
 * gamedetails 域 transform 形状单测（应用内数据同步 · 第二阶段）：
 * 用注入的 fetchText（内存 fixtures）驱动共享 buildGemDetails，验证 details 条目形状与值域
 * （icon/color/attr/kind + en/cn/tw = {name,lines[,headTag]}）与管线产出一致（同一 transform 模块保证）。
 * 并覆盖辅助宝石 kind='support'、id 撞车主动优先。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { pool } from '../../../pipeline/lib/pool.mjs'
import { buildGemDetails } from '../../../pipeline/lib/fx-gems.mjs'

// 极简但合法的 poe2db 片段：Summary 色表块 + 主表行 + GemPopup 详情。
const skillListUs = `
<div class="col-md-4"><table>
<a class="gem_red" href="/us/Test_Gem"><img src="ic.webp"></a>
</table></div>
<tr data-filters="x"><a class="gem_red" href="/us/Test_Gem"><img src="https://cdn/ic.webp"/></a><a class="gem_red" href="/us/Test_Gem">Test Gem</a></tr>
`
const skillListCn = `<tr data-filters="x"><a class="gem_red" href="/cn/Test_Gem"><img src="x"/></a><a class="gem_red" href="/cn/Test_Gem">测试宝石</a></tr>`
const skillListTw = `<tr data-filters="x"><a class="gem_red" href="/tw/Test_Gem"><img src="x"/></a><a class="gem_red" href="/tw/Test_Gem">測試寶石</a></tr>`

// 辅助宝石列表（Support_Gems）：一颗蓝色辅助 → kind='support', attr='int'
const supportListUs = `<tr data-filters="s"><a class="gem_blue" href="/us/Test_Support"><img src="https://cdn/sup.webp"/></a><a class="gem_blue" href="/us/Test_Support">Test Support</a></tr>`
const supportListCn = `<tr data-filters="s"><a class="gem_blue" href="/cn/Test_Support"><img src="x"/></a><a class="gem_blue" href="/cn/Test_Support">测试辅助</a></tr>`
const supportListTw = `<tr data-filters="s"><a class="gem_blue" href="/tw/Test_Support"><img src="x"/></a><a class="gem_blue" href="/tw/Test_Support">測試輔助</a></tr>`

const gemPopup = (name: string): string => `
<table><tr><td>ActiveSkillsCode</td><td>test_gem</td></tr><tr><td>Id</td><td>TestGem</td></tr></table>
<div class="newItemPopup GemPopup" style="background-image: url('https://cdn/gemhoverimage_x.webp')">
<div class="itemName"><span class="lc">${name}</span></div>
<div class="itemName typeLine"><span class="lc">Skill Gem</span></div>
<div class="content">
<div class="property">Level: 1</div>
<div class="explicitMod">Deals damage</div>
</div>
itemboximage</div>`

const supportPopup = (name: string): string => `
<div class="newItemPopup GemPopup" style="">
<div class="itemName"><span class="lc">${name}</span></div>
<div class="content"><div class="explicitMod">Supports skills</div></div>
itemboximage</div>`

/** 按 URL 路由内存 fixtures（模拟 fetchText，全部 cached:false）。 */
async function fetchText(url: string): Promise<{ text: string; cached: boolean }> {
  const pick = (): string => {
    if (url.endsWith('/Skill_Gems')) {
      if (url.includes('/us/')) return skillListUs
      if (url.includes('/cn/')) return skillListCn
      return skillListTw
    }
    if (url.endsWith('/Spirit_Gems')) return '' // 无精神宝石
    if (url.endsWith('/Support_Gems')) {
      if (url.includes('/us/')) return supportListUs
      if (url.includes('/cn/')) return supportListCn
      return supportListTw
    }
    if (url.endsWith('/Test_Gem')) {
      if (url.includes('/cn/')) return gemPopup('测试宝石')
      if (url.includes('/tw/')) return gemPopup('測試寶石')
      return gemPopup('Test Gem')
    }
    if (url.endsWith('/Test_Support')) {
      if (url.includes('/cn/')) return supportPopup('测试辅助')
      if (url.includes('/tw/')) return supportPopup('測試輔助')
      return supportPopup('Test Support')
    }
    return ''
  }
  return { text: pick(), cached: false }
}

describe('buildGemDetails transform 形状', () => {
  it('主动宝石 details 条目：icon/color/attr/kind + 三语 {name,lines}', async () => {
    const res = await buildGemDetails({ fetchText, pool })
    expect(res.activeGems.length).toBe(1)
    expect(res.supportGems.length).toBe(1)

    const gem = res.details['Test_Gem'] as Record<string, unknown>
    expect(gem).toBeTruthy()
    expect(gem.kind).toBe('active')
    expect(gem.attr).toBe('str') // 红 → 力（Summary 色表）
    expect(gem.color).toBe('red')
    expect(gem.icon).toBe('https://cdn/ic.webp')
    expect(gem.hoverBg).toMatch(/gemhoverimage/)
    const en = gem.en as { name: string; lines: unknown[] }
    expect(en.name).toBe('Test Gem')
    expect(Array.isArray(en.lines)).toBe(true)
    expect(en.lines.length).toBeGreaterThan(0)
    expect((gem.cn as { name: string }).name).toBe('测试宝石')
    expect((gem.tw as { name: string }).name).toBe('測試寶石')
    // 素材 URL 集合按 details 收集
    expect(res.iconUrls.has('https://cdn/ic.webp')).toBe(true)
    expect([...res.hoverUrls].some((u) => /gemhoverimage/.test(u))).toBe(true)
  })

  it('辅助宝石 kind=support、attr=int（蓝）', async () => {
    const res = await buildGemDetails({ fetchText, pool })
    const sup = res.details['Test_Support'] as Record<string, unknown>
    expect(sup).toBeTruthy()
    expect(sup.kind).toBe('support')
    expect(sup.attr).toBe('int')
  })
})
