/**
 * PatchPlan 三开关组合逻辑单测（纯变换 buildModsEdits / buildBaseEdits + generatePlan 组合）。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import type { PricesCache } from '../../../src/shared/prices'
import { parseDat, readColumn, rewriteCells, type StringColumn } from '../../../src/main/l10n/datc64'
import { Converter } from '../../../src/main/l10n/convert'
import {
  buildModsEdits,
  buildBaseEdits,
  generatePlan,
  type PlanIO,
  L10N_PATHS
} from '../../../src/main/l10n/plan'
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
      unique: []
    },
    data: {
      'currency|currency': [
        { id: '', name: 'Chaos Orb', iconUrl: '', category: 'currency', currentPrice: 30, quantity: null, history: [] }
      ]
    }
  }
}

describe('buildBaseEdits', () => {
  const twBase = () =>
    parseDat(buildDat(2, 40, [{ offset: 32, values: ['混沌石', '其他'] }]))
  const enNames = ['Chaos Orb', 'Other']

  it('仅物价注入（不简中）：命中英文名追加后缀', () => {
    const edits = buildBaseEdits(
      twBase(),
      enNames,
      BASE_NAME,
      { simplified: false, tierGold: false, priceInject: true },
      null,
      priceCache()
    )
    expect(edits).toHaveLength(1)
    expect(edits[0].newValue).toBe('混沌石 [30E]')
  })

  it('简中 + 物价：先转简再追加后缀', () => {
    const edits = buildBaseEdits(
      twBase(),
      enNames,
      BASE_NAME,
      { simplified: true, tierGold: false, priceInject: true },
      new Converter((s) => s, []),
      priceCache()
    )
    expect(edits[0].newValue).toBe('混沌石 [30E]')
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
      [L10N_PATHS.baseEn]: buildDat(1, 40, [{ offset: 32, values: ['Chaos Orb'] }])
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

  it('仅物价 → 只改 base', async () => {
    const plan = await generatePlan(
      { simplified: false, tierGold: false, priceInject: true },
      memIO()
    )
    const paths = plan.replacements.map((r) => r.path)
    expect(paths).toEqual([L10N_PATHS.baseTw])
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
      '43|55 61|68 "<rgb(170,158,120)>{攻击附加}{0}<rgb(170,158,120)>{至}{1}<rgb(170,158,120)>{火焰伤害}"'
    )
    const modsRep = plan.replacements.find((r) => r.path === L10N_PATHS.modsTw)!
    const names = readColumn(parseDat(io.readFile(modsRep.srcFile)), MODS_NAME)
    expect(names[0]).toBe('魔镜之')
  })
})

// 触碰 rewriteCells 以确保导出可用（plan 内部使用）。
describe('sanity', () => {
  it('rewriteCells 导出可用', () => {
    const buf = buildDat(1, 16, [{ offset: 0, values: ['x'] }])
    expect(rewriteCells(parseDat(buf), []).equals(buf)).toBe(true)
  })
})
