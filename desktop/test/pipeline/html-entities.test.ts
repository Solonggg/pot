/**
 * decodeEntities 单测（数据修复批次 1 回归锁）：poe2db 详情页词缀空行处产出无分号的 `<div>&nbsp</div>`，
 * 旧实现 `/&nbsp;/g` 因要求分号而漏解，导致 currency/item 详情三语残留字面「&nbsp」。
 * 本测覆盖无分号 nbsp、带分号 nbsp、大小写变体、以及不误吞紧随字母的边界情形。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  decodeEntities,
  stripCollapsedHtml,
  isHiddenEngineText,
  cleanSegText,
  cleanTooltipLines
} from '../../pipeline/build-fx-skills/html.mjs'
import { parseGemTooltip } from '../../pipeline/build-fx-skills/parse-detail.mjs'

describe('decodeEntities · nbsp 缺分号容错', () => {
  it('无分号 &nbsp（poe2db 真实形态 <div>&nbsp</div>）解为空格', () => {
    expect(decodeEntities('<div>&nbsp</div>'.replace(/<[^>]+>/g, ''))).toBe(' ')
    expect(decodeEntities('前&nbsp后')).toBe('前 后')
  })

  it('带分号 &nbsp; 仍解为空格', () => {
    expect(decodeEntities('前&nbsp;后')).toBe('前 后')
  })

  it('大小写变体（&NBSP / &NbSp）均解', () => {
    expect(decodeEntities('前&NBSP后')).toBe('前 后')
    expect(decodeEntities('前&NbSp;后')).toBe('前 后')
  })

  it('词边界防吞：&nbsp 紧随字母不误解', () => {
    expect(decodeEntities('&nbspx')).toBe('&nbspx')
  })

  it('其余实体（amp/lt/gt/quot/apos）不受影响', () => {
    expect(decodeEntities('a&amp;b')).toBe('a&b')
    expect(decodeEntities('&lt;tag&gt;')).toBe('<tag>')
    expect(decodeEntities('&quot;q&quot;')).toBe('"q"')
    expect(decodeEntities('it&apos;s')).toBe("it's")
  })

  it('数字实体仍解', () => {
    expect(decodeEntities('&#65;&#x42;')).toBe('AB')
  })
})

describe('tooltip 隐藏引擎参数与未展开标记清洗', () => {
  it('stripCollapsedHtml 剔除 poe2db secondary collapse 隐藏 span', () => {
    const html =
      '<div class="explicitMod">击中附加流血<span class="secondary collapse">base is projectile [1]</span></div>'
    expect(stripCollapsedHtml(html)).toBe('<div class="explicitMod">击中附加流血</div>')
  })

  it('isHiddenEngineText 识别小写内部 stat ID 与 [DNT] 开发行，且不误伤正常词缀', () => {
    expect(isHiddenEngineText('base is projectile [1]')).toBe(true)
    expect(isHiddenEngineText('blade vortex remove up to X impale stacks from corpses [1]')).toBe(true)
    expect(isHiddenEngineText('skill can fire arrows [1]attack maximum action distance [100]')).toBe(true)
    expect(isHiddenEngineText('[DNT] Internal stat only')).toBe(true)
    expect(isHiddenEngineText('[DNT-UNUSED] foo')).toBe(true)
    expect(isHiddenEngineText('Deals 10 to 20 Physical Damage')).toBe(false)
    expect(isHiddenEngineText('攻擊速度：基础的 110%')).toBe(false)
    expect(isHiddenEngineText('每次击中获得 [1–3] 怒火')).toBe(false)
  })

  it('cleanSegText 展开官方 [KeywordId|中文] 标记并汉化未翻单位', () => {
    expect(cleanSegText('[ReadiedWeapon|準備姿態]时伤害提高', 'tw')).toBe('準備姿態时伤害提高')
    expect(cleanSegText('移动速度：5 metres per Second', 'cn')).toBe('移动速度：5 米/秒')
    expect(cleanSegText('移動速度：5 metres per Second', 'tw')).toBe('移動速度：5 公尺/秒')
    expect(cleanSegText('需要：Unarmed', 'cn')).toBe('需要：空手')
    expect(cleanSegText('辅助<<support_context_spell>>与<<support_context_attack>>技能', 'cn')).toBe(
      '辅助法术与攻击技能'
    )
    expect(cleanSegText('Supports <<support_context_spell>> skills', 'en')).toBe('Supports Spell skills')
  })

  it('cleanTooltipLines 移除被清空的孤立品质标题并归并连续分隔线', () => {
    const lines = [
      { k: 'mod', s: [{ t: '造成物理伤害' }] },
      { k: 'sep' },
      { k: 'qhead', s: [{ t: '品质额外效果：' }] },
      { k: 'mod', s: [{ t: 'base is projectile [1]' }] },
      { k: 'sep' },
      { k: 'mod', s: [{ t: 'blade vortex remove up to X impale stacks from corpses [1]' }] }
    ]
    expect(cleanTooltipLines(lines, 'cn')).toEqual([{ k: 'mod', s: [{ t: '造成物理伤害' }] }])
  })

  it('parseGemTooltip 解析真实 poe2db 片段时不泄漏 collapse 内部参数', () => {
    const html = `
      <div class="newItemPopup GemPopup">
        <div class="itemHeader"><div class="itemName"><span class="lc">旋风利刃</span></div></div>
        <div class="content">
          <div class="property">需要：<span class="colourDefault">Unarmed</span></div>
          <div class="separator"></div>
          <div class="explicitMod">以 5 metres per Second 旋转</div>
          <div class="explicitMod"><span class="secondary collapse">base is projectile [1]</span></div>
          <div class="explicitMod"><span class="secondary collapse">blade vortex remove up to X impale stacks from corpses [1]</span></div>
        </div>
      </div>`
    const parsed = parseGemTooltip(html, 'cn')
    expect(parsed).not.toBeNull()
    const texts = parsed!.lines.map((l) => (l.s ?? []).map((x) => x.t).join(''))
    expect(texts).toContain('需要：空手')
    expect(texts).toContain('以 5 米/秒 旋转')
    expect(texts.some((t) => /base is projectile|impale stacks/i.test(t))).toBe(false)
  })
})
