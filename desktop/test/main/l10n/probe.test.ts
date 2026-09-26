/**
 * 探针 P2（通货改名 roundtrip）纯逻辑单测。
 * 真实游戏提取类验证以独立脚本执行（不进 CI），本测试用合成 buffer。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { probeCurrencyRename } from '../../../src/main/l10n/probe-currency'
import { buildDat } from './fixtures/build-dat'

describe('P2 probeCurrencyRename', () => {
  it('英文名定位行 → 繁中改名生效，其它行不变', () => {
    // 英文表：row0 Chaos Orb, row1 Divine Orb, row2 Other
    const en = buildDat(3, 40, [
      { offset: 32, values: ['Chaos Orb', 'Divine Orb', 'Other'] }
    ])
    const tw = buildDat(3, 40, [{ offset: 32, values: ['混沌石', '神聖石', '其他'] }])
    const r = probeCurrencyRename(en, tw, [
      { enName: 'Chaos Orb', suffix: '30E' },
      { enName: 'Mirror of Kalandra', suffix: '6356D' } // 不存在
    ])
    const chaos = r.items.find((i) => i.enName === 'Chaos Orb')!
    expect(chaos.found).toBe(true)
    expect(chaos.row).toBe(0)
    expect(chaos.newTwName).toBe('混沌石 30E')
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
    const r = probeCurrencyRename(en, tw, [{ enName: 'Chaos Orb', suffix: '30E' }])
    expect(r.ok).toBe(true)
  })
})
