/**
 * PatchPlan 三开关组合逻辑单测（纯变换 buildModsEdits / buildNameEdits + generatePlan 组合）。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import type { PricesCache } from '../../../src/shared/prices'
import { parseDat, readColumn, rewriteCells, type StringColumn } from '../../../src/main/l10n/datc64'
import { Converter } from '../../../src/main/l10n/convert'
import {
  buildModsEdits,
  buildNameEdits,
  generatePlan,
  type PlanIO,
  L10N_PATHS
} from '../../../src/main/l10n/plan'
import { buildPriceSuffixMap } from '../../../src/main/l10n/price-inject'
import { buildModsFixture } from './fixtures/build-mods'
import { buildDat } from './fixtures/build-dat'
import { decodeCsd, encodeCsd } from '../../../src/main/l10n/csd'

const fakeOpencc = (s: string): string => s
  .replace(/魔鏡/g, '魔镜')
  .replace(/混沌/g, '混沌')
  .replace(/獲/g, '获')
  .replace(/攻擊/g, '攻击')
  .replace(/傷害/g, '伤害')
const MODS_NAME: StringColumn = { name: 'Name', offset: 98 }
const BASE_NAME: StringColumn = { name: 'Name', offset: 32, localized: true }

describe('buildModsEdits', () => {
  const twMods = () =>
    parseDat(
      buildModsFixture([
        { name: '魔鏡之', level: 60, domain: 1, gen: 1, families: [1] }, // T1
        { name: '低階之', level: 1, domain: 1, gen: 1, families: [1] }
      ])
    )
  it('仅简中化：转换 Name，不加金', () => {
    const edits = buildModsEdits(
      twMods(),
      MODS_NAME,
      { simplified: true, tierGold: false, priceInject: false },
      new Converter(fakeOpencc, [])
    )
    expect(edits).toHaveLength(1) // 只有含繁体字的“魔鏡之”变了
    expect(edits[0].newValue).toBe('魔镜之')
  })

  it('仅金色不再修改 Mods.Name', () => {
    const edits = buildModsEdits(
      twMods(),
      MODS_NAME,
      { simplified: false, tierGold: true, priceInject: false },
      null
    )
    expect(edits).toHaveLength(0)
  })

  it('简中 + 金色时 Mods.Name 只做繁转简', () => {
    const edits = buildModsEdits(
      twMods(),
      MODS_NAME,
      { simplified: true, tierGold: true, priceInject: false },
      new Converter(fakeOpencc, [])
    )
    expect(edits).toHaveLength(1)
    expect(edits[0].newValue).toBe('魔镜之')
  })
})

function priceCache(): PricesCache {
  return {
    version: 1,
    league: 'S',
    syncedAt: '',
    meta: {
      leagues: [{ value: 'S', isCurrent: true, divinePrice: 100 }],
      currency: [{ apiId: 'currency', label: '', kind: 'currency' }],
      unique: [{ apiId: 'accessory', label: '', kind: 'unique' }]
    },
    data: {
      'currency|currency': [
        { id: '', name: 'Chaos Orb', iconUrl: '', category: 'currency', currentPrice: 30, quantity: null, history: [] }
      ],
      'unique|accessory': [
        { id: '', name: 'Temporalis', baseType: 'Silk Robe', iconUrl: '', category: 'accessory', currentPrice: 2000, quantity: null, history: [] }
      ]
    }
  }
}

describe('buildNameEdits', () => {
  const twBase = () =>
    parseDat(buildDat(2, 40, [{ offset: 32, values: ['混沌石', '其他'] }]))
  const enNames = ['Chaos Orb', 'Other']

  it('仅物价注入（不简中）：命中英文名追加后缀', () => {
    const edits = buildNameEdits(
      twBase(),
      enNames,
      BASE_NAME,
      { simplified: false, tierGold: false, priceInject: true },
      null,
      buildPriceSuffixMap(priceCache())
    )
    expect(edits).toHaveLength(1)
    expect(edits[0].newValue).toBe('混沌石 30E')
  })

  it('简中 + 物价：先转简再追加后缀', () => {
    const edits = buildNameEdits(
      twBase(),
      enNames,
      BASE_NAME,
      { simplified: true, tierGold: false, priceInject: true },
      new Converter((s) => s, []),
      buildPriceSuffixMap(priceCache())
    )
    expect(edits[0].newValue).toBe('混沌石 30E')
  })
})

describe('generatePlan 组合', () => {
  const STATS_PATH = 'data/balance/stats.datc64'
  const CSD_PATH = 'data/statdescriptions/stat_descriptions.csd'
  const csd = encodeCsd([
    'description',
    '\t2 attack_minimum_added_fire_damage attack_maximum_added_fire_damage',
    '\t1',
    '\t\t# # "Adds {0} to {1} Fire Damage"',
    '\tlang "Traditional Chinese"',
    '\t1',
    '\t\t# # "攻擊附加{0}至{1}火焰傷害"',
    ''
  ].join('\r\n'), true)

  /** 内存 IO：extract 返回预置 buffer 的“路径”，readFile 从 map 取。 */
  function memIO(overrides: Partial<PlanIO> = {}): PlanIO {
    const files: Record<string, Buffer> = {
      [L10N_PATHS.modsTw]: buildModsFixture([
        { name: '魔鏡之', level: 60, domain: 1, gen: 1, families: [1] },
        { name: '低階之', level: 40, domain: 1, gen: 1, families: [1] }
      ]),
      [L10N_PATHS.modsEn]: buildModsFixture([
        {
          name: 'of Flame', level: 60, domain: 1, gen: 1, families: [1],
          stats: [{ id: 0, min: 43, max: 55 }, { id: 1, min: 61, max: 68 }]
        },
        {
          name: 'of Lesser Flame', level: 40, domain: 1, gen: 1, families: [1],
          stats: [{ id: 0, min: 30, max: 42 }, { id: 1, min: 45, max: 60 }]
        }
      ]),
      [STATS_PATH]: buildDat(2, 16, [{
        offset: 0,
        values: ['attack_minimum_added_fire_damage', 'attack_maximum_added_fire_damage']
      }]),
      [CSD_PATH]: csd,
      // 含繁体“獲”以便简中化产生实际改动（fakeOpencc: 獲→获）。
      [L10N_PATHS.baseTw]: buildDat(1, 40, [{ offset: 32, values: ['獲得之石'] }]),
      [L10N_PATHS.baseEn]: buildDat(1, 40, [{ offset: 32, values: ['Chaos Orb'] }]),
      [L10N_PATHS.wordsTw]: buildDat(2, 56, [{ offset: 48, values: ['時空之影', '其他字'] }]),
      [L10N_PATHS.wordsEn]: buildDat(2, 56, [{ offset: 48, values: ['Temporalis', 'Other Word'] }])
    }
    const disk = new Map<string, Buffer>()
    return {
      async extract(paths) {
        const out: Record<string, string> = {}
        for (const p of paths) {
          const key = `mem://${p}`
          if (files[p]) disk.set(key, files[p])
          out[p] = key
        }
        return out
      },
      readFile: (f) => disk.get(f) ?? Buffer.alloc(0),
      writeTemp: (name, data) => {
        const key = `tmp://${name}`
        disk.set(key, data)
        return key
      },
      indexHash: 'testhash',
      userDataDir: '/nonexistent',
      priceCache: priceCache(),
      opencc: fakeOpencc,
      terms: [],
      userTerms: [],
      markGold: true,
      csdPaths: [CSD_PATH],
      ...overrides
    }
  }

  it('三开关全关 → 空 plan', async () => {
    const plan = await generatePlan(
      { simplified: false, tierGold: false, priceInject: false },
      memIO()
    )
    expect(plan.replacements).toHaveLength(0)
  })

  it('仅简中化 → 改 mods + base（无 csd）', async () => {
    const plan = await generatePlan(
      { simplified: true, tierGold: false, priceInject: false },
      memIO()
    )
    const paths = plan.replacements.map((r) => r.path)
    expect(paths).toContain(L10N_PATHS.modsTw)
    expect(paths).toContain(L10N_PATHS.baseTw)
  })

  it('仅物价 → 改 base（通货价）+ words（暗金价）', async () => {
    const io = memIO()
    const plan = await generatePlan(
      { simplified: false, tierGold: false, priceInject: true },
      io
    )
    const paths = plan.replacements.map((r) => r.path)
    expect(paths).toEqual([L10N_PATHS.baseTw, L10N_PATHS.wordsTw])
    const wordsRep = plan.replacements.find((r) => r.path === L10N_PATHS.wordsTw)!
    const names = readColumn(parseDat(io.readFile(wordsRep.srcFile)), { name: 'Text', offset: 48 })
    expect(names[0]).toBe('時空之影 20D') // 2000 exalted / divine 100 = 20 Divine
    expect(names[1]).toBe('其他字') // 无价条目不动
  })

  it('仅 T2 标记 → csd 只注入 T² 角标规则、无 T¹ 角标规则', async () => {
    const io = memIO()
    const plan = await generatePlan(
      { simplified: false, tierGold: false, tierGold2: true, priceInject: false },
      io
    )
    const paths = plan.replacements.map((r) => r.path)
    expect(paths).toEqual([CSD_PATH])
    const csdRep = plan.replacements.find((r) => r.path === CSD_PATH)!
    const text = decodeCsd(io.readFile(csdRep.srcFile)).text
    expect(text).toContain(
      '30|42 45|60 "攻擊附加<rgb(64,226,180)>{{{0}}}<rgb(42,156,134)>{{T²}}至<rgb(64,226,180)>{{{1}}}火焰傷害"'
    )
    expect(text).not.toContain('{{T¹}}')
  })

  it('仅金色 → 只改 CSD，不改 Mods.Name', async () => {
    const plan = await generatePlan(
      { simplified: false, tierGold: true, priceInject: false },
      memIO()
    )
    const paths = plan.replacements.map((r) => r.path)
    expect(paths).toEqual([CSD_PATH])
  })

  it('生成的 CSD 含 T1 数值条件金标，Mods.Name 仅做简中化', async () => {
    const io = memIO()
    const plan = await generatePlan(
      { simplified: true, tierGold: true, priceInject: false },
      io
    )
    const csdRep = plan.replacements.find((r) => r.path === CSD_PATH)!
    const text = decodeCsd(io.readFile(csdRep.srcFile)).text
    expect(text).toContain(
      '43|55 61|68 "攻击附加<rgb(64,226,180)>{{{0}}}<rgb(42,156,134)>{{T¹}}至<rgb(64,226,180)>{{{1}}}火焰伤害"'
    )
    const modsRep = plan.replacements.find((r) => r.path === L10N_PATHS.modsTw)!
    const names = readColumn(parseDat(io.readFile(modsRep.srcFile)), MODS_NAME)
    expect(names[0]).toBe('魔镜之')
  })
})

describe('generatePlan 用户校准（userText）', () => {
  const CSD_USER = 'data/statdescriptions/stat_descriptions.csd'
  // TChinese 段含英文残留 "Reduced Cooldown" + 已翻译 "已翻譯冷卻"。
  const userCsd = (): Buffer =>
    encodeCsd(
      [
        'description',
        '\t1 stat_cd',
        '\t1',
        '\t\t# # "Cooldown Recovery"', // 英文默认段（非 TChinese，不参与转换）
        '\tlang "Traditional Chinese"',
        '\t1',
        '\t\t# # "Reduced Cooldown"', // 繁中段英文残留 → 用户校准命中
        '\t\t# # "已翻譯冷卻"', // 已翻译项 → 不动
        ''
      ].join('\r\n'),
      true
    )

  /** 内存 IO：tw 表含英文残留（of the Bear / Iron Ring）+ 已翻译项，注入 userTerms。 */
  function memIO(userTerms: PlanIO['userTerms']): PlanIO {
    const files: Record<string, Buffer> = {
      [L10N_PATHS.modsTw]: buildModsFixture([
        { name: 'of the Bear', level: 1, domain: 1, gen: 1, families: [1] }, // 英文残留
        { name: '獲得', level: 1, domain: 1, gen: 1, families: [1] } // 已翻译（含繁体）
      ]),
      [L10N_PATHS.baseTw]: buildDat(2, 40, [{ offset: 32, values: ['Iron Ring', '鐵戒指'] }]),
      [L10N_PATHS.wordsTw]: buildDat(1, 56, [{ offset: 48, values: ['末日之箭'] }]),
      [CSD_USER]: userCsd()
    }
    const disk = new Map<string, Buffer>()
    return {
      async extract(paths) {
        const out: Record<string, string> = {}
        for (const p of paths) {
          const key = `mem://${p}`
          if (files[p]) disk.set(key, files[p])
          out[p] = key
        }
        return out
      },
      readFile: (f) => disk.get(f) ?? Buffer.alloc(0),
      writeTemp: (name, data) => {
        const key = `tmp://${name}`
        disk.set(key, data)
        return key
      },
      indexHash: 'testhash',
      userDataDir: '/nonexistent',
      priceCache: null,
      opencc: fakeOpencc,
      terms: [],
      userTerms,
      markGold: true,
      csdPaths: [CSD_USER]
    }
  }

  const userTerms = [
    { en: 'of the Bear', tw: '熊之', cn: '熊之', source: 'dat' as const, updatedAt: '' },
    { en: 'Iron Ring', tw: '鐵戒指X', cn: '铁戒指X', source: 'dat' as const, updatedAt: '' },
    { en: 'Reduced Cooldown', tw: '減少冷卻', cn: '减少冷却', source: 'csd' as const, updatedAt: '' }
  ]

  it('仅 userText（simplified 关）：命中英文残留被替换为用户繁中，未命中文本不变', async () => {
    const io = memIO(userTerms)
    const plan = await generatePlan(
      { simplified: false, tierGold: false, priceInject: false, userText: true },
      io
    )
    const paths = plan.replacements.map((r) => r.path)
    expect(paths).toContain(L10N_PATHS.modsTw)
    expect(paths).toContain(L10N_PATHS.baseTw)
    expect(paths).toContain(CSD_USER)
    expect(paths).not.toContain(L10N_PATHS.wordsTw) // words 无命中 → 不改动

    const mods = readColumn(parseDat(io.readFile(plan.replacements.find((r) => r.path === L10N_PATHS.modsTw)!.srcFile)), MODS_NAME)
    expect(mods[0]).toBe('熊之') // 命中用户繁中
    expect(mods[1]).toBe('獲得') // 未命中：恒等不变（不做繁转简）

    const base = readColumn(parseDat(io.readFile(plan.replacements.find((r) => r.path === L10N_PATHS.baseTw)!.srcFile)), BASE_NAME)
    expect(base[0]).toBe('鐵戒指X')
    expect(base[1]).toBe('鐵戒指') // 未命中不变

    const csdText = decodeCsd(io.readFile(plan.replacements.find((r) => r.path === CSD_USER)!.srcFile)).text
    expect(csdText).toContain('減少冷卻')
    expect(csdText).not.toContain('Reduced Cooldown')
    expect(csdText).toContain('已翻譯冷卻') // 已翻译项不动
  })

  it('userText 关时用户校准不生效（英文残留保持原样，无 plan 改动）', async () => {
    const io = memIO(userTerms)
    const plan = await generatePlan(
      { simplified: false, tierGold: false, priceInject: false, userText: false },
      io
    )
    expect(plan.replacements).toHaveLength(0)
  })

  it('simplified + userText 同开：命中项用用户简中优先，未命中繁中走 opencc', async () => {
    const io = memIO(userTerms)
    const plan = await generatePlan(
      { simplified: true, tierGold: false, priceInject: false, userText: true },
      io
    )
    const mods = readColumn(parseDat(io.readFile(plan.replacements.find((r) => r.path === L10N_PATHS.modsTw)!.srcFile)), MODS_NAME)
    expect(mods[0]).toBe('熊之') // 用户简中优先（Iron/Bear 英文残留经 userMap cn）
    expect(mods[1]).toBe('获得') // 未命中：opencc 繁转简（獲→获）

    const csdText = decodeCsd(io.readFile(plan.replacements.find((r) => r.path === CSD_USER)!.srcFile)).text
    expect(csdText).toContain('减少冷却') // 用户简中
  })
})

// 触碰 rewriteCells 以确保导出可用（plan 内部使用）。
describe('sanity', () => {
  it('rewriteCells 导出可用', () => {
    const buf = buildDat(1, 16, [{ offset: 0, values: ['x'] }])
    expect(rewriteCells(parseDat(buf), []).equals(buf)).toBe(true)
  })
})
