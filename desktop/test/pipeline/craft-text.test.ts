/**
 * 做装词缀文本：poe2db 多效果词缀保留换行；手工译文按数值顺序或 #1/#2 指定顺序回填。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { cleanStr } from '../../pipeline/lib/craft-scrape.mjs'
import { createManualFiller } from '../../pipeline/lib/manual-mod-translations.mjs'

describe('cleanStr', () => {
  it('<br> 转成换行，每行内空白折叠', () => {
    const html = `<span class='mod-value'>1</span>% increased Skill Speed for each Corrupted Item Equipped<br>Corrupting will always result in change`
    expect(cleanStr(html)).toBe('1% increased Skill Speed for each Corrupted Item Equipped\nCorrupting will always result in change')
  })

  it('数值区间与单行文本不变', () => {
    expect(cleanStr(`<span class='mod-value'>(15<span class="ndash">—</span>25)</span>%  increased   Pin duration`)).toBe('(15—25)% increased Pin duration')
  })
})

describe('createManualFiller', () => {
  const fill = createManualFiller({
    '# to Level of all Slam Skill Gems': { cn: '所有猛击技能宝石等级提高 #', tw: '#全部重擊技能寶石等級' },
    'Gain #% of damage as Fire damage per #% Chance to Block': { tw: '每擁有#2%格擋率，獲得等同於#1%傷害的火焰傷害' }
  })

  it('按出现顺序回填数值', () => {
    expect(fill('+1 to Level of all Slam Skill Gems', 'tw')).toBe('+1全部重擊技能寶石等級')
  })

  it('#1/#2 按指定序号回填（译文语序与原文相反）', () => {
    expect(fill('Gain 1% of damage as Fire damage per 2% Chance to Block', 'tw')).toBe('每擁有2%格擋率，獲得等同於1%傷害的火焰傷害')
  })

  it('表里没有的模板返回 null', () => {
    expect(fill('+1 to Level of all Totem Skill Gems', 'tw')).toBeNull()
  })
})
