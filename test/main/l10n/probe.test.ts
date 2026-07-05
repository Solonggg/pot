/**
 * 探针 P1（标记语法侦测）/ P2（通货改名 roundtrip）纯逻辑单测。
 * 真实游戏提取类验证以独立脚本执行（不进 CI），本测试用合成 buffer。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { scanMarkup, RGB_MARKUP_RE } from '../../../src/main/l10n/probe-markup'
import { probeCurrencyRename } from '../../../src/main/l10n/probe-currency'
import { buildDat } from './fixtures/build-dat'

describe('P1 scanMarkup', () => {
  it('识别 <rgb(R,G,B)>{..} 样本（P1 实测语法）', () => {
    const texts = [
      '普通文本',
      '<rgb(219,217,206)>{火焰符文}',
      '<font:\'fontin\'>{<italic>{<rgb(110,87,66)>{怪物獲得：}}}'
    ]
    const r = scanMarkup(texts)
    expect(r.rgbSupported).toBe(true)
    expect(r.samples.length).toBeGreaterThanOrEqual(2)
    expect(r.scanned).toBe(3)
  })

  it('无标记 → rgbSupported=false（触发降级）', () => {
    expect(scanMarkup(['纯文本', '另一段']).rgbSupported).toBe(false)
  })

  it('RGB_MARKUP_RE 匹配真实样本', () => {
    expect(RGB_MARKUP_RE.test('<rgb(135,134,253)>{額外火焰傷害}')).toBe(true)
    expect(RGB_MARKUP_RE.test('<italic>{x}')).toBe(false)
  })
})

describe('P2 probeCurrencyRename', () => {
  it('英文名定位行 → 繁中改名生效，其它行不变', () => {
    // 英文表：row0 Chaos Orb, row1 Divine Orb, row2 Other
    const en = buildDat(3, 40, [
      { offset: 32, values: ['Chaos Orb', 'Divine Orb', 'Other'] }
    ])
    const tw = buildDat(3, 40, [{ offset: 32, values: ['混沌石', '神聖石', '其他'] }])
    const r = probeCurrencyRename(en, tw, [
      { enName: 'Chaos Orb', suffix: '[30E]' },
      { enName: 'Mirror of Kalandra', suffix: '[6356D]' } // 不存在
    ])
    const chaos = r.items.find((i) => i.enName === 'Chaos Orb')!
    expect(chaos.found).toBe(true)
    expect(chaos.row).toBe(0)
    expect(chaos.newTwName).toBe('混沌石 [30E]')
    expect(chaos.applied).toBe(true)
    const mirror = r.items.find((i) => i.enName === 'Mirror of Kalandra')!
    expect(mirror.found).toBe(false)
    expect(r.othersUnchanged).toBe(true)
    // 有一个未找到 → 整体 ok=false（every found&&applied 不满足），但改名本身成立
    expect(chaos.applied && r.othersUnchanged).toBe(true)
  })

  it('全部命中 → ok=true', () => {
    const en = buildDat(2, 40, [{ offset: 32, values: ['Chaos Orb', 'Divine Orb'] }])
    const tw = buildDat(2, 40, [{ offset: 32, values: ['混沌石', '神聖石'] }])
    const r = probeCurrencyRename(en, tw, [{ enName: 'Chaos Orb', suffix: '[30E]' }])
    expect(r.ok).toBe(true)
  })
})
