/**
 * T5 端到端验收（真实游戏文件）：POT_E2E=1 时才执行，普通 npm test 跳过。
 *
 * 全链路：生产装配（makeDeps）→ applyPatches（简中化+T1金色+物价注入+火球术屏蔽）
 * → sidecar 提取回改后文件断言标记 → restorePatches → index 与备份字节级一致。
 *
 * 前置：本机安装 PoE2（Steam）、游戏未运行、%APPDATA%/pot 有 prices-cache.json。
 * 运行：$env:POT_E2E='1'; npx vitest run test/main/gamefiles/e2e-real.manual.test.ts
 * author: wangjie
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const GAME_PATH = 'F:\\Steam\\steamapps\\common\\Path of Exile 2'
const REAL_PRICES = join(process.env.APPDATA ?? '', 'pot', 'prices-cache.json')
const ENABLED = process.env.POT_E2E === '1' && existsSync(GAME_PATH) && existsSync(REAL_PRICES)

/** 模拟 electron：userData 指向临时目录（隔离备份/缓存/设置），appPath 指向仓库根。 */
const USER_DATA = mkdtempSync(join(tmpdir(), 'pot-e2e-'))
vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => process.cwd(),
    getPath: (k: string) => (k === 'userData' ? USER_DATA : tmpdir())
  },
  ipcMain: { handle: () => undefined }
}))

import { makeDeps } from '@main/gamefiles/index'
import { applyPatches, restorePatches } from '@main/gamefiles/apply'
import { extract, list } from '@main/gamefiles/sidecar'
import { backupRoot, indexPath, sha256File } from '@main/gamefiles/backup'
import { readBackupMeta } from '@main/gamefiles/backup'
import { L10N_PATHS } from '@main/l10n/plan'
import { parseDat, readColumn } from '@main/l10n/datc64'

/** Buffer 内查找 UTF-16LE 编码的子串。 */
function containsUtf16(buf: Buffer, text: string): boolean {
  return buf.includes(Buffer.from(text, 'utf16le'))
}

describe.runIf(ENABLED)('T5 真实游戏端到端验收', () => {
  const outDir = join(USER_DATA, 'e2e-out')

  beforeAll(() => {
    // 生产装配读 userData/settings.json 与 prices-cache.json：预置真实值。
    writeFileSync(
      join(USER_DATA, 'settings.json'),
      JSON.stringify({ gamePath: GAME_PATH, gameClient: 'steam' })
    )
    copyFileSync(REAL_PRICES, join(USER_DATA, 'prices-cache.json'))
    mkdirSync(outDir, { recursive: true })
  })

  afterAll(() => {
    rmSync(USER_DATA, { recursive: true, force: true })
  })

  it(
    '应用(简中+金色+物价+屏蔽火球) → 断言标记 → 还原字节级一致',
    async () => {
      const deps = makeDeps(null)
      const before = await deps.getStatus()
      expect(before.gameRunning).toBe(false) // 游戏运行中不做 E2E

      // --- 应用（按域两次：先特效屏蔽火球，再汉化；第二次组合会沿用上次已应用的特效）---
      const fxRes = await applyPatches(
        {
          domain: 'fx',
          fx: { categories: [] },
          skillDirs: ['metadata/effects/spells/fireball', 'metadata/effects/spells/fire_fireball']
        },
        deps
      )
      if (!fxRes.ok) console.error('FX APPLY FAILED:', JSON.stringify(fxRes))
      expect(fxRes.ok).toBe(true)
      const res = await applyPatches(
        { domain: 'l10n', l10n: { simplified: true, tierGold: true, tierGold2: true, priceInject: true } },
        deps
      )
      if (!res.ok) console.error('APPLY FAILED:', JSON.stringify(res))
      expect(res.ok).toBe(true)
      expect(res.replaced ?? 0).toBeGreaterThan(0)

      // --- 断言 1：繁中 baseitemtypes 简中化 + 物价后缀 ---
      const b2 = join(GAME_PATH, 'Bundles2')
      await extract(b2, outDir, [L10N_PATHS.baseTw])
      const base = readFileSync(join(outDir, 'baseitemtypes.datc64'))
      expect(containsUtf16(base, '卡兰德的魔镜')).toBe(true) // 蘭→兰 鏡→镜
      expect(containsUtf16(base, 'D]')).toBe(true) // 至少一个 Divine 计价后缀

      // --- 断言 2：BaseItemTypes → 新增分类 .it → 差异 CSD 可按路径 hash 读取 ---
      const routeRef = readColumn(parseDat(base), { name: 'InheritsFrom', offset: 40 })
        .find((value) => value.startsWith('Metadata/Items/Pot/Tier_'))
      expect(routeRef).toBeDefined()
      const routeItemPath = `${routeRef!.toLowerCase()}.it`
      const routeDir = join(outDir, 'tier-route')
      mkdirSync(routeDir, { recursive: true })
      await extract(b2, routeDir, [routeItemPath])
      const routeItemName = routeItemPath.slice(routeItemPath.lastIndexOf('/') + 1)
      const routeItem = readFileSync(join(routeDir, routeItemName))
      const routeItemText = routeItem.subarray(2).toString('utf16le')
      const csdMatch = /stat_description_list\s*=\s*"Data\/StatDescriptions\/(pot\/[^\"]+)"/i
        .exec(routeItemText)
      expect(csdMatch).not.toBeNull()
      const csdPath = `data/statdescriptions/${csdMatch![1]}`.toLowerCase()
      const csdDir = join(outDir, 'csd')
      mkdirSync(csdDir, { recursive: true })
      await extract(b2, csdDir, [csdPath])
      const csdName = csdPath.slice(csdPath.lastIndexOf('/') + 1)
      const csd = readFileSync(join(csdDir, csdName))
      expect(containsUtf16(csd, '<rgb(64,226,180)>')).toBe(true)

      // --- 断言 3：火球术目录粒子已置空（BOM+"0"）---
      const fireDir = join(outDir, 'fireball')
      mkdirSync(fireDir, { recursive: true })
      const fireList = await list(b2, 'metadata/effects/spells/fireball/')
      const pet = fireList.files.find((f) => f.path.endsWith('.pet'))
      expect(pet).toBeDefined()
      await extract(b2, fireDir, [pet!.path])
      const petBase = pet!.path.slice(pet!.path.lastIndexOf('/') + 1)
      const petBuf = readFileSync(join(fireDir, petBase))
      expect([...petBuf]).toEqual([0xff, 0xfe, 0x30, 0x00])

      // --- 状态：已应用 + 备份存在 ---
      const mid = await deps.getStatus()
      expect(mid.state).toBe('patched')
      expect(mid.appliedAt).not.toBeNull()

      // --- 还原 ---
      const r = await restorePatches(deps)
      expect(r.ok).toBe(true)

      // index 与备份的应用前 sha256 完全一致；自建 bundle 已清除
      const metaDirRoot = backupRoot(USER_DATA)
      const firstBackup = readdirSync(metaDirRoot)[0] ?? ''
      const meta = readBackupMeta(join(metaDirRoot, firstBackup))
      expect(meta).not.toBeNull()
      expect(sha256File(indexPath(GAME_PATH))).toBe(meta!.indexSha256)
      expect(existsSync(join(b2, 'Pot'))).toBe(false)
    },
    900_000
  )
})
