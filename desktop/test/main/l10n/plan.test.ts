/**
 * 汉化 PatchPlan（物价注入）单测：纯变换 buildNameEdits + generatePlan 组装。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import type { PricesCache } from '../../../src/shared/prices'
import { parseDat, readColumn, type StringColumn } from '../../../src/main/l10n/datc64'
import { buildNameEdits, generatePlan, l10nTablePaths, type PlanIO, L10N_PATHS } from '../../../src/main/l10n/plan'
import { assertDatTableCanary, type DatSchemaFile } from '../../../src/main/l10n/dat-schema'
import { buildPriceSuffixMap } from '../../../src/main/l10n/price-inject'
import { buildDat } from './fixtures/build-dat'

const BASE_NAME: StringColumn = { name: 'Name', offset: 32, localized: true }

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
  it('命中英文名追加价格后缀，未命中的行不动', () => {
    const tw = parseDat(buildDat(2, 40, [{ offset: 32, values: ['混沌石', '其他'] }]))
    const edits = buildNameEdits(tw, ['Chaos Orb', 'Other'], BASE_NAME, buildPriceSuffixMap(priceCache()))
    expect(edits).toHaveLength(1)
    expect(edits[0].newValue).toBe('混沌石 30E')
  })
})

describe('generatePlan', () => {
  /** 内存 IO：extract 返回预置 buffer 的“路径”，readFile 从 map 取。 */
  function memIO(overrides: Partial<PlanIO> = {}): PlanIO {
    const files: Record<string, Buffer> = {
      [L10N_PATHS.baseTw]: buildDat(1, 40, [{ offset: 32, values: ['混沌石'] }]),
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
      priceCache: priceCache(),
      ...overrides
    }
  }

  it('物价注入关闭 → 空 plan', async () => {
    const plan = await generatePlan({ priceInject: false }, memIO())
    expect(plan.replacements).toHaveLength(0)
  })

  it('无价格缓存 → 空 plan', async () => {
    const plan = await generatePlan({ priceInject: true }, memIO({ priceCache: null }))
    expect(plan.replacements).toHaveLength(0)
  })

  it('物价注入 → 改 base（通货价）+ words（暗金价）', async () => {
    const io = memIO()
    const plan = await generatePlan({ priceInject: true }, io)
    expect(plan.replacements.map((r) => r.path)).toEqual([L10N_PATHS.baseTw, L10N_PATHS.wordsTw])
    const words = plan.replacements.find((r) => r.path === L10N_PATHS.wordsTw)!
    const names = readColumn(parseDat(io.readFile(words.srcFile)), { name: 'Text', offset: 48 })
    expect(names[0]).toBe('時空之影 20D') // 2000 exalted / divine 100 = 20 Divine
    expect(names[1]).toBe('其他字') // 无价条目不动
  })

  it('l10nTablePaths 按 clientLang 拼接语言目录', () => {
    expect(l10nTablePaths('english').baseLoc).toBe('data/balance/baseitemtypes.datc64')
    expect(l10nTablePaths('traditional chinese').baseLoc).toBe('data/balance/traditional chinese/baseitemtypes.datc64')
  })

  it('dat-schema 金丝雀校验：列偏移错位时立即抛错阻止写盘', () => {
    const schema: DatSchemaFile = {
      schemaVersion: 1,
      gameVersion: '1.0.0',
      tables: {
        BaseItemTypes: {
          path: 'data/balance/baseitemtypes.datc64',
          columns: { Name: { offset: 32, type: 'string' } },
          canary: { stringCol: 'Name', anchors: ['Chaos Orb'] }
        }
      }
    }
    const okDat = parseDat(buildDat(1, 40, [{ offset: 32, values: ['Chaos Orb'] }]))
    expect(() => assertDatTableCanary('BaseItemTypes', okDat, schema)).not.toThrow()

    const badDat = parseDat(buildDat(1, 40, [{ offset: 32, values: ['Corrupted Garbage'] }]))
    expect(() => assertDatTableCanary('BaseItemTypes', badDat, schema)).toThrow()
  })
})
