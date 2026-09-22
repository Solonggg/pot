/**
 * T1/T2 分类路由真实客户端只读验证：只 list/extract/生成 plan，不调用 apply。
 * 运行：$env:POT_E2E_READONLY='1'; npx vitest run test/main/l10n/tier-mark-real.manual.test.ts
 * author: wangjie
 */
import { afterAll, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const GAME_PATH = 'F:\\Steam\\steamapps\\common\\Path of Exile 2'
const BUNDLES2 = join(GAME_PATH, 'Bundles2')
function findBaselineIndex(): string | undefined {
  const root = join(process.env.APPDATA ?? '', 'pot', 'gamefiles-backup')
  if (!existsSync(root)) return undefined
  const target = GAME_PATH.replace(/\\/g, '/').toLowerCase()
  for (const name of readdirSync(root)) {
    const dir = join(root, name)
    const metaFile = join(dir, 'meta.json')
    const indexFile = join(dir, '_.index.bin')
    if (!existsSync(metaFile) || !existsSync(indexFile)) continue
    try {
      const meta = JSON.parse(readFileSync(metaFile, 'utf8')) as { gamePath?: string }
      if (meta.gamePath?.replace(/\\/g, '/').toLowerCase() === target) return indexFile
    } catch {
      // 忽略其他版本留下的损坏备份，继续查找。
    }
  }
  return undefined
}
const BASELINE_INDEX = findBaselineIndex()
const ENABLED = process.env.POT_E2E_READONLY === '1' && existsSync(join(BUNDLES2, '_.index.bin'))
const WORK = mkdtempSync(join(tmpdir(), 'pot-tier-mark-readonly-'))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => process.cwd()
  }
}))

import { extractMapped, list } from '@main/gamefiles/sidecar'
import { generatePlan, type PlanIO, L10N_PATHS } from '@main/l10n/plan'

const CSD_PATHS = [
  'data/statdescriptions/stat_descriptions.csd',
  'data/statdescriptions/advanced_mod_stat_descriptions.csd'
]

afterAll(() => rmSync(WORK, { recursive: true, force: true }))

describe.runIf(ENABLED)('T1/T2 分类路由真实数据只读验证', () => {
  it('真实装备表生成分类 CSD 与 .it 路由，并覆盖截图案例', async () => {
    const itPaths = (await list(BUNDLES2, 'metadata/items/')).files
      .map((f) => f.path.replace(/\\/g, '/').toLowerCase())
      .filter((p) => p.endsWith('.it') && !p.startsWith('metadata/items/pot/'))
    expect(itPaths.length).toBeGreaterThan(100)
    const disk = new Map<string, Buffer>()
    const io: PlanIO = {
      extract: (paths) => extractMapped(
        BUNDLES2,
        join(WORK, 'raw'),
        paths,
        BASELINE_INDEX
      ),
      readFile: (file) => readFileSync(file),
      writeTemp: (name, data) => {
        const file = join(WORK, name)
        writeFileSync(file, data)
        disk.set(file, data)
        return file
      },
      indexHash: 'readonly',
      userDataDir: WORK,
      priceCache: null,
      opencc: (s) => s,
      terms: [],
      userTerms: [],
      markGold: true,
      csdPaths: CSD_PATHS,
      routeTiersByBase: true,
      itPaths
    }

    const plan = await generatePlan(
      { simplified: false, tierGold: true, tierGold2: true, priceInject: false },
      io
    )
    expect(plan.replacements.some((r) => r.path === L10N_PATHS.modsTw)).toBe(false)
    expect(plan.replacements.some((r) => r.path === L10N_PATHS.baseEn)).toBe(true)
    expect(plan.replacements.some((r) => r.path === L10N_PATHS.baseTw)).toBe(true)
    expect(plan.additions?.length).toBeGreaterThan(0)
    expect(plan.additions?.some((r) => r.path.startsWith('metadata/items/pot/'))).toBe(true)
    const additionBytes = (plan.additions ?? []).reduce(
      (sum, replacement) => sum + (disk.get(replacement.srcFile)?.length ?? 0),
      0
    )
    console.info('T1/T2 真实计划规模', {
      routes: (plan.additions ?? []).filter((r) => r.path.endsWith('.it')).length,
      additions: plan.additions?.length ?? 0,
      bytes: additionBytes
    })
    expect(additionBytes).toBeLessThan(64 * 1024 * 1024)

    const readText = (file: string): string => {
      const buffer = disk.get(file) ?? readFileSync(file)
      return buffer.subarray(0, 2).equals(Buffer.from([0xff, 0xfe]))
        ? buffer.subarray(2).toString('utf16le')
        : buffer.toString('utf16le')
    }
    const normalRoutes = (plan.additions ?? []).filter((r) =>
      r.path.startsWith('data/statdescriptions/pot/') && !r.path.includes('_advanced')
    )
    const byClass = (className: string): string[] => normalRoutes
      .filter((r) => r.path.includes(`/pot_tier_${className}_`))
      .map((r) => readText(r.srcFile))
    const markedRules = (texts: string[], statHeader: string): string[] => texts.flatMap((text) => {
      const start = text.indexOf(statHeader)
      if (start < 0) return []
      const end = text.indexOf('\ndescription', start + statHeader.length)
      return text.slice(start, end < 0 ? undefined : end).split(/\r?\n/)
        .filter((line) => line.includes('{{T¹}}') || line.includes('{{T²}}'))
    })
    const ruleMatches = (line: string, values: number[]): boolean => {
      const tokens = line.trim().split(/\s+/).slice(0, values.length)
      if (tokens.length !== values.length) return false
      return tokens.every((token, index) => {
        if (token === '#') return true
        const [lo, hi = lo] = token.split('|')
        return values[index] >= Number(lo) && values[index] <= Number(hi)
      })
    }
    /** 是否有某行同时含条件区间 token 与指定阶级角标（新方案角标在正文内部，非行首）。 */
    const hasMarkedRule = (texts: string[], condition: string, tier: 1 | 2): boolean => {
      const badge = tier === 2 ? '{{T²}}' : '{{T¹}}'
      return texts.some((text) => text.split(/\r?\n/)
        .some((line) => line.includes(condition) && line.includes(badge)))
    }

    // 反空洞断言：首饰与武器必须真的生成路由（此前 tag 集残缺时 ring/warstaff 为 0 条，
    // 下方「不误标」断言全部空洞通过）；赌博 HiddenItems 链无 Mods，必须为 0 条（启动崩溃回归）。
    expect(byClass('ring').length).toBeGreaterThan(0)
    expect(byClass('amulet').length).toBeGreaterThan(0)
    expect(byClass('belt').length).toBeGreaterThan(0)
    expect(byClass('warstaff').length).toBeGreaterThan(0)
    expect(byClass('hiddenitem').length).toBe(0)
    expect((plan.additions ?? []).some((r) => r.path.includes('hiddenitem'))).toBe(false)

    const glove = byClass('gloves')
    expect(hasMarkedRule(glove, '80|91', 2)).toBe(true)
    expect(hasMarkedRule(glove, '92|100', 1)).toBe(true)

    const body = byClass('body_armour')
    expect(hasMarkedRule(body, '101|110', 1)).toBe(true)
    expect(hasMarkedRule(body, '92|100', 2)).toBe(true)

    // 截图二：细杖 T3 的 32 至 54 不能再命中单/双点规则。
    expect(markedRules(
      byClass('warstaff'),
      '2 local_minimum_added_physical_damage local_maximum_added_physical_damage'
    ).some((line) => ruleMatches(line, [32, 54]))).toBe(false)

    // 截图四：戒指的 +33% 火焰抗性是 T3，不能被裹手专属范围污染。
    expect(markedRules(
      byClass('ring'),
      '1 base_fire_damage_resistance_%'
    ).some((line) => ruleMatches(line, [33]))).toBe(false)

    // 戒指普通 tooltip：闪电品质后的 1 至 50 不能被 T2 规则覆盖。
    const ring = byClass('ring')
    const markedLightningRules = ring.flatMap((text) => {
      const start = text.indexOf('attack_minimum_added_lightning_damage attack_maximum_added_lightning_damage')
      if (start < 0) return []
      return text.slice(start, start + 20_000).split(/\r?\n/).filter((line) => line.includes('{{T²}}'))
    })
    expect(markedLightningRules.some((line) => ruleMatches(line, [1, 50]))).toBe(false)

    const itemText = readText(plan.additions!.find((r) => r.path.endsWith('.it'))!.srcFile)
    expect(itemText).toContain('stat_description_list = "Data/StatDescriptions/pot/')
    expect(itemText).toContain('mod_stat_description_list = "Data/StatDescriptions/pot/')

    // 每个被改写的 InheritsFrom 都必须能在 additions 中找到真实模板文件。
    const baseRep = plan.replacements.find((r) => r.path === L10N_PATHS.baseEn)!
    const { parseDat, readColumn } = await import('@main/l10n/datc64')
    const routedParents = readColumn(parseDat(io.readFile(baseRep.srcFile)), {
      name: 'InheritsFrom',
      offset: 40
    }).filter((value) => value.startsWith('Metadata/Items/Pot/Tier_'))
    const addedItems = new Set((plan.additions ?? [])
      .filter((r) => r.path.endsWith('.it'))
      .map((r) => r.path.slice(0, -3).toLowerCase()))
    expect(routedParents.length).toBeGreaterThan(100)
    expect(routedParents.every((value) => addedItems.has(value.toLowerCase()))).toBe(true)
  }, 300_000)
})
