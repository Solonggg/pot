/**
 * T1 金色真实客户端只读验证：仅 extract Mods/Stats/CSD 到临时目录并生成 plan，不调用 apply。
 * 运行：$env:POT_E2E_READONLY='1'; npx vitest run test/main/l10n/tier-gold-real.manual.test.ts
 * author: wangjie
 */
import { afterAll, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const GAME_PATH = 'F:\\Steam\\steamapps\\common\\Path of Exile 2'
const BUNDLES2 = join(GAME_PATH, 'Bundles2')
const ENABLED = process.env.POT_E2E_READONLY === '1' && existsSync(join(BUNDLES2, '_.index.bin'))
const WORK = mkdtempSync(join(tmpdir(), 'pot-tier-gold-readonly-'))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => process.cwd()
  }
}))

import { extractMapped } from '@main/gamefiles/sidecar'
import { generatePlan, type PlanIO, L10N_PATHS } from '@main/l10n/plan'

const CSD_PATH = 'data/statdescriptions/stat_descriptions.csd'

afterAll(() => rmSync(WORK, { recursive: true, force: true }))

describe.runIf(ENABLED)('T1 金色真实数据只读验证', () => {
  it('真实 Mods/Stats 能向普通 tooltip CSD 注入金色规则', async () => {
    const disk = new Map<string, Buffer>()
    const io: PlanIO = {
      extract: (paths) => extractMapped(BUNDLES2, join(WORK, 'raw'), paths),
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
      markGold: true,
      csdPaths: [CSD_PATH]
    }

    const plan = await generatePlan(
      { simplified: false, tierGold: true, priceInject: false },
      io
    )
    expect(plan.replacements.some((r) => r.path === L10N_PATHS.modsTw)).toBe(false)
    const csd = plan.replacements.find((r) => r.path === CSD_PATH)
    expect(csd).toBeDefined()
    const text = (disk.get(csd!.srcFile) ?? readFileSync(csd!.srcFile)).toString('utf16le')
    expect(text).toContain('<rgb(170,158,120)>')
    const fireStart = text.indexOf('attack_minimum_added_fire_damage attack_maximum_added_fire_damage')
    expect(fireStart).toBeGreaterThanOrEqual(0)
    const fireBlock = text.slice(fireStart, fireStart + 12_000)
    expect(fireBlock).toContain('<rgb(170,158,120)>')
    // 数值随当前赛季 Mods 数据动态变化，但必须是两个具体区间，不能用 # 通配误染低阶。
    expect(fireBlock).toMatch(/\d+(?:\|\d+)? \d+(?:\|\d+)? "<rgb\(170,158,120\)>/)
  }, 120_000)
})
