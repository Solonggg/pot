/**
 * 通货交换页签图标单测：构造最小 currencyexchangecategories（rowLen 16：Id@0、Name@8）。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  CX_CATEGORIES_EN,
  CX_TAB_ICONS,
  cxCategoriesPath,
  iconToken,
  injectCxTabIcons,
  usesGamepad
} from '@main/qol/cx-tab-icons'
import { buildQolPlan, type QolPlanIO } from '@main/qol/plan'
import { parseDat, readCellString } from '@main/l10n/datc64'

/** 构造 datc64：每行两列字符串（Id, Name）。 */
function buildTable(rows: [string, string][]): Buffer {
  const fixed = Buffer.alloc(4 + rows.length * 16)
  fixed.writeUInt32LE(rows.length, 0)
  const vars: Buffer[] = [Buffer.alloc(8, 0xbb)]
  let cursor = 8
  const put = (s: string): number => {
    const b = Buffer.concat([Buffer.from(s, 'utf16le'), Buffer.from([0, 0])])
    const at = cursor
    vars.push(b)
    cursor += b.length
    return at
  }
  rows.forEach(([id, name], r) => {
    fixed.writeUInt32LE(put(id), 4 + r * 16)
    fixed.writeUInt32LE(put(name), 4 + r * 16 + 8)
  })
  return Buffer.concat([fixed, ...vars])
}

const nameAt = (buf: Buffer, row: number): string =>
  readCellString(parseDat(buf), row, { name: 'Name', offset: 8 })

const EN = buildTable([
  ['Currency', 'Currency'],
  ['CurrencyQuality', 'Quality Currency'],
  ['Essences', 'Essences'],
  ['Conquerors', 'Conquerors']
])
const TW = buildTable([
  ['Currency', '通貨'],
  ['CurrencyQuality', '品質通貨'],
  ['Essences', '精髓'],
  ['Conquerors', '征服者']
])

describe('通货交换输入模式', () => {
  it('识别游戏配置中的手柄模式，忽略注释、键鼠记录和缺省值', () => {
    expect(usesGamepad('\uFEFF[GENERAL]\r\nuser_input_mode=gamepad\r\nlast_selected_KBM_input_mode=mouse_and_keyboard')).toBe(true)
    expect(usesGamepad('user_input_mode = mouse_and_keyboard\r\n;user_input_mode=gamepad')).toBe(false)
    expect(usesGamepad('auto_input_method_switching=true\nlast_user_input_mode=gamepad')).toBe(false)
    expect(usesGamepad('')).toBe(false)
  })
})

describe('injectCxTabIcons', () => {
  it('按分类 Id 给繁中名加图标前缀，其余行不变', () => {
    const out = injectCxTabIcons(EN, TW, { Currency: 'CurrencyAddModToRare', Essences: 'CurrencyEssenceLife' })
    expect(out).not.toBeNull()
    expect(nameAt(out!, 0)).toBe('<<itemvisual:CurrencyAddModToRare>>通貨')
    expect(nameAt(out!, 1)).toBe('品質通貨')
    expect(nameAt(out!, 2)).toBe('<<itemvisual:CurrencyEssenceLife>>精髓')
  })

  it('默认映射覆盖 15 个一级分类（含 1.0.0 征服者），子分类不加图标', () => {
    expect(Object.keys(CX_TAB_ICONS)).toHaveLength(15)
    const out = injectCxTabIcons(EN, TW)!
    expect(nameAt(out, 0)).toBe(iconToken('CurrencyModValues') + '通貨')
    expect(nameAt(out, 1)).toBe('品質通貨')
    expect(nameAt(out, 2)).toBe(iconToken('CurrencyGreaterEssenceAttribute') + '精髓')
    expect(nameAt(out, 3)).toBe(iconToken('ConquerorsReforgeWeaponLow') + '征服者')
  })

  it('升级现有前缀不叠图，保留外观 ID 尾部下划线、神庙和探险子分类', () => {
    const old = buildTable([
      ['Currency', '<<itemvisual:CurrencyAddModToRare>><<itemvisual:CurrencyModValues>>通貨'],
      ['Runes', '<<itemvisual:RuneFire>>符文'],
      ['Ritual', '祭祀'],
      ['Incursion', '<<itemvisual:CurrencyIncursionDoubleCorrupt>>神廟'],
      ['Verisium', '維里西姆']
    ])
    const out = injectCxTabIcons(old, old)!
    expect(nameAt(out, 0)).toBe('<<itemvisual:CurrencyModValues>>通貨')
    expect(nameAt(out, 1)).toBe('<<itemvisual:RuneLightning_>>符文')
    expect(nameAt(out, 2)).toBe('<<itemvisual:CurrencyOmenOnVaalRemoveDoNothingOutcome_>>祭祀')
    expect(nameAt(out, 3)).toBe(nameAt(old, 3))
    expect(nameAt(out, 4)).toBe(nameAt(old, 4))
    expect(injectCxTabIcons(old, out)).toBeNull()
  })

  it('替换深渊、碎片和宝石的旧图标，保留未切割的宝石', () => {
    const old = buildTable([
      ['Abyss', '<<itemvisual:AbyssEyeSocketableTecrod_T_T>>深淵'],
      ['Fragments', '<<itemvisual:BreachFragment>>碎片'],
      ['Gems', '<<itemvisual:SupportGemWildshardsLineage>>寶石'],
      ['UncutGems', '<<itemvisual:UncutSupportGem>>未切割的寶石']
    ])
    const out = injectCxTabIcons(old, old)!
    expect(nameAt(out, 0)).toBe('<<itemvisual:OmenOnAnnulRemoveAbyssMod_>>深淵')
    expect(nameAt(out, 1)).toBe('<<itemvisual:PinnacleKey2>>碎片')
    expect(nameAt(out, 2)).toBe('<<itemvisual:SupportGemRakiataLineage>>寶石')
    expect(nameAt(out, 3)).toBe(nameAt(old, 3))
    expect(injectCxTabIcons(old, out)).toBeNull()
  })

  it('手柄分类独立设定图标和字号，重复应用、切回键鼠均保留正文和子分类', () => {
    const keyboard = injectCxTabIcons(EN, TW)!
    const pad = injectCxTabIcons(EN, keyboard, undefined, null, true)!
    expect(nameAt(pad, 0)).toBe('<size:24>{<<itemvisual:CurrencyModValues>>}<size:35>{通貨}')
    expect(nameAt(pad, 1)).toBe('品質通貨')
    expect(injectCxTabIcons(EN, pad, undefined, null, true)).toBeNull()
    const restored = injectCxTabIcons(EN, pad)!
    for (let i = 0; i < 4; i++) expect(nameAt(restored, i)).toBe(nameAt(keyboard, i))
  })

  it('英文客户端直接改基准表', () => {
    const out = injectCxTabIcons(EN, EN)!
    expect(nameAt(out, 0)).toBe('<<itemvisual:CurrencyModValues>>Currency')
  })

  it('已带前缀不重复添加；Id 不存在返回 null', () => {
    const once = injectCxTabIcons(EN, TW)!
    expect(injectCxTabIcons(EN, once)).toBeNull()
    expect(injectCxTabIcons(EN, TW, { NoSuchCategory: 'X' })).toBeNull()
  })

  it('语言表行数与基准表不一致时报错', () => {
    const short = buildTable([['Currency', '通貨']])
    expect(() => injectCxTabIcons(EN, short)).toThrow(/行数/)
  })

  it('按客户端语言选表路径', () => {
    expect(cxCategoriesPath('english')).toBe(CX_CATEGORIES_EN)
    expect(cxCategoriesPath('traditional chinese')).toBe(
      'data/balance/traditional chinese/currencyexchangecategories.datc64'
    )
  })
})

describe('buildQolPlan 通货交换页签图标', () => {
  const TW_PATH = cxCategoriesPath('traditional chinese')
  function io(): { io: QolPlanIO; store: Map<string, Buffer> } {
    const index: Record<string, Buffer> = { [CX_CATEGORIES_EN]: EN, [TW_PATH]: TW }
    const store = new Map<string, Buffer>()
    let n = 0
    return {
      store,
      io: {
        list: async () => Object.keys(index),
        extract: async (paths) => {
          const out: Record<string, string> = {}
          for (const p of paths) if (index[p]) (store.set(`ex:${p}`, index[p]), (out[p] = `ex:${p}`))
          return out
        },
        readFile: (f) => store.get(f)!,
        writeTemp: (name, data) => {
          const key = `tmp:${n++}:${name}`
          store.set(key, data)
          return key
        }
      }
    }
  }

  it('开关关闭时不进 plan', async () => {
    const { io: fake } = io()
    const plan = await buildQolPlan({ minimapReveal: false, atlasReveal: false, viewDistance: 1 }, fake)
    expect(plan.replacements).toEqual([])
  })

  it('开关打开时改繁中表', async () => {
    const { io: fake, store } = io()
    const plan = await buildQolPlan(
      { minimapReveal: false, atlasReveal: false, viewDistance: 1, cxTabIcons: true, clientLang: 'traditional chinese' },
      fake
    )
    expect(plan.replacements.map((r) => r.path)).toEqual([TW_PATH])
    expect(nameAt(store.get(plan.replacements[0].srcFile)!, 0)).toBe('<<itemvisual:CurrencyModValues>>通貨')
  })

  it('手柄方案只改客户端分类表，不改全局字体', async () => {
    const { io: fake, store } = io()
    const plan = await buildQolPlan(
      { minimapReveal: false, atlasReveal: false, viewDistance: 1, cxTabIcons: true, cxGamepad: true },
      fake
    )
    expect(plan.replacements.map((r) => r.path)).toEqual([TW_PATH])
    expect(nameAt(store.get(plan.replacements[0].srcFile)!, 0)).toBe('<size:24>{<<itemvisual:CurrencyModValues>>}<size:35>{通貨}')
  })

  it('游戏文件缺失时报错', async () => {
    const { io: fake } = io()
    await expect(
      buildQolPlan(
        { minimapReveal: false, atlasReveal: false, viewDistance: 1, cxTabIcons: true, clientLang: 'thai' },
        fake
      )
    ).rejects.toThrow(/游戏文件缺失/)
  })
})
