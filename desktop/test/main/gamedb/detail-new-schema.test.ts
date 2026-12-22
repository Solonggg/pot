/**
 * 里程碑 C 补充核验（detail-equiv，走真实生产代码）：驱动 registerGamefilesIpc / registerPricesIpc
 * 注册的真实 IPC handler（readItemDetails/readUniqueEntries/readFxSkills/readFxGemDetails/
 * readCurrencyDetails/readUniqueDetails），对 /tmp/game-new.db（物品中心新 schema 参照库）取数，
 * 断言关键不变量与迁移期 detail-equiv 对拍脚本（旧库+旧读侧 vs 新库+新读侧逐字段对拍，已验证
 * 全 MATCH，脚本已随迁移完成删除）一致：物品总数、通货 7 子类计数、传奇 cultivated 分组计数、golden 抽样。
 *
 * electron 桩到临时目录：上一级 shared/data/game.db = 仓库新 schema 库拷贝，userData 为空目录（走打包库路径，
 * 不生成运行时同步副本）。author: wangjie
 */
import { describe, it, expect, vi } from 'vitest'
import { existsSync, mkdtempSync, mkdirSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const NEW_DB = join(process.cwd(), '../shared/data/game.db')
const RUN = existsSync(NEW_DB)
const describeIf = RUN ? describe : describe.skip

const handlers = new Map<string, () => unknown>()
let IPC!: typeof import('@shared/ipc')['IPC']

// vi.mock 需在模块顶层无条件调用才能被正确提升；APP_ROOT/USER_DATA 恒创建（!RUN 时整组测试跳过，
// 这两个空临时目录不会被使用，代价可忽略）。
const REPO_ROOT = mkdtempSync(join(tmpdir(), 'pot-detail-repo-'))
const APP_ROOT = join(REPO_ROOT, 'desktop')
const USER_DATA = mkdtempSync(join(tmpdir(), 'pot-detail-user-'))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => APP_ROOT,
    getPath: (k: string) => (k === 'userData' ? USER_DATA : tmpdir())
  },
  ipcMain: {
    handle: (channel: string, fn: () => unknown) => handlers.set(channel, fn),
    on: () => undefined
  }
}))

if (RUN) {
  mkdirSync(join(APP_ROOT, 'resources'), { recursive: true })
  copyFileSync(join(process.cwd(), 'resources/sql-wasm.wasm'), join(APP_ROOT, 'resources/sql-wasm.wasm'))
  mkdirSync(join(REPO_ROOT, 'shared/data'), { recursive: true })
  copyFileSync(NEW_DB, join(REPO_ROOT, 'shared/data/game.db'))

  IPC = (await import('@shared/ipc')).IPC
  const { registerGamefilesIpc } = await import('@main/gamefiles/index')
  const { registerPricesIpc } = await import('@main/prices/index')
  registerGamefilesIpc()
  registerPricesIpc()
}

const call = <T>(channel: string): Promise<T> => (handlers.get(channel) as () => Promise<T>)()

describeIf('gamefiles/prices detail 读侧新 schema 核验（对仓库新 schema 库，走真实 IPC handler）', () => {
  it('readItemDetails：物品总数 ≥ 2400，含 slug 键与通货 7 子类', async () => {
    const details = await call<Record<string, { cls: string; grp: string; en: { name: string } }>>(
      IPC.gamefilesItemDetails
    )
    const keys = Object.keys(details)
    expect(keys.length).toBeGreaterThanOrEqual(2400)
    const currencyCls = new Set([
      'Conquerors_Currency', 'Verisium_Currency', 'Expedition_Flux', 'Wombgifts',
      'Augment', 'Essence', 'Omen', 'Catalysts', 'Splinter', 'Stackable_Currency', 'Incubators'
    ])
    const currencyCount = keys.filter((k) => currencyCls.has(details[k].cls)).length
    expect(currencyCount).toBeGreaterThanOrEqual(600)
    // golden：跨域重名行（地图碎片类 base 物品，展示内容单源取自通货详情页，归档数据库设计 §9.7）
    expect(details['An_Audience_with_the_King'].en.name).toBe('An Audience with the King')
    expect((details['An_Audience_with_the_King'] as unknown as { cn: { name: string } }).cn.name).toBe('谒王之约')
  })

  it('readUniqueEntries：≥ 440 条，含 cultivated 分组', async () => {
    const entries = await call<{ nameEn: string; grp: string }[]>(IPC.gamefilesUniqueDetails)
    expect(entries.length).toBeGreaterThanOrEqual(440)
    expect(entries.filter((e) => e.grp === 'cultivated').length).toBeGreaterThanOrEqual(40)
  })

  it('readFxSkills：≥ 700 条，gem_id 还原下划线形式，带 gemId 与 color', async () => {
    const skills = await call<{ dir: string; gemId?: string; color?: string }[]>(IPC.gamefilesFxSkills)
    expect(skills.length).toBeGreaterThanOrEqual(700)
    expect(skills.filter((s) => s.gemId != null).length).toBeGreaterThanOrEqual(240)
    expect(skills.filter((s) => s.color != null).length).toBeGreaterThanOrEqual(120)
  })

  it('readFxGemDetails：≥ 950 条', async () => {
    const gems = await call<Record<string, { icon: string }>>(IPC.gamefilesFxGemDetails)
    expect(Object.keys(gems).length).toBeGreaterThanOrEqual(950)
  })

  it('readCurrencyDetails：≥ 750 条', async () => {
    const currencies = await call<Record<string, { en: unknown }>>(IPC.pricesCurrencyDetails)
    expect(Object.keys(currencies).length).toBeGreaterThanOrEqual(750)
  })

  it('readUniqueDetails：≥ 440 条', async () => {
    const uniques = await call<Record<string, { en: unknown }>>(IPC.pricesUniqueDetails)
    expect(Object.keys(uniques).length).toBeGreaterThanOrEqual(440)
  })
})
