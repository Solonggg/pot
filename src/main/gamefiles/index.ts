/**
 * 游戏文件补丁 IPC wiring：status / apply / restore / fxSkills + 进度推送。
 * 组装真实依赖（sidecar / l10n plan IO / fx plan / backup / settings），
 * 编排逻辑委托 apply.ts（可测），本文件只做「接线 + IO 实现」。
 * author: wangjie
 */
import { app, ipcMain, type WebContents } from 'electron'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { IPC } from '@shared/ipc'
import type {
  ApplyRequest,
  FxGemDetails,
  FxSkillEntry,
  GamePatchResult,
  GamePatchStatus,
  ProgressEvent
} from '@shared/gamefiles'
import { loadSettings, saveSettings } from '../settings/service'
import { extractMapped, list, apply as sidecarApply } from './sidecar'
import {
  bundles2Dir,
  createBackup as fsCreateBackup,
  indexPath,
  isGameRunning,
  restoreBackup,
  sha256File,
  stampPatchedHash
} from './backup'
import { findActiveBackup, getStatus as deriveStatus } from './status'
import { applyPatches, restorePatches, type ApplyDeps, type EffectiveOptions } from './apply'
import type { PatchPlan } from './types'
import { generatePlan, type L10nToggles, type PlanIO } from '../l10n/plan'
import { tw2s } from '../l10n/opencc'
import { loadTerms, termsPath } from '../l10n/convert'
import { readCache as readPricesCache } from '../prices/sync'
import { buildFxPlan } from '../fx/plan'
import type { FxCategory } from '../fx/categories'

/** fx-skills.json 路径（区分开发 / 打包）。 */
function fxSkillsPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'fx-skills.json')
    : join(app.getAppPath(), 'resources', 'fx-skills.json')
}

/** fx-gem-details.json 路径（区分开发 / 打包，与 fxSkillsPath 同规则）。 */
function fxGemDetailsPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'fx-gem-details.json')
    : join(app.getAppPath(), 'resources', 'fx-gem-details.json')
}

/** 术语表（打包 / 开发路径解析）。 */
function resolveResource(rel: string): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', rel)
    : join(app.getAppPath(), rel)
}

/** 读取 fx-skills.json（容错：失败返回空表）。 */
function readFxSkills(): FxSkillEntry[] {
  try {
    return JSON.parse(readFileSync(fxSkillsPath(), 'utf8')) as FxSkillEntry[]
  } catch {
    return []
  }
}

/** 读取 fx-gem-details.json（容错：失败返回空表，缺文件不影响网格渲染）。 */
function readFxGemDetails(): FxGemDetails {
  try {
    return JSON.parse(readFileSync(fxGemDetailsPath(), 'utf8')) as FxGemDetails
  } catch {
    return {}
  }
}

/** 综合状态：引擎 getStatus + 是否有 gamePath / 备份时间等 UI 附加字段。 */
async function buildStatus(): Promise<GamePatchStatus> {
  const settings = loadSettings()
  const gamePath = settings.gamePath || ''
  if (!gamePath) {
    return {
      state: 'unpatched',
      foreignPatch: false,
      foreignPatchFiles: [],
      gameRunning: await isGameRunning(),
      indexHashShort: '',
      hasGamePath: false,
      gamePath: '',
      appliedAt: null
    }
  }
  const userDataDir = app.getPath('userData')
  const s = await deriveStatus(userDataDir, gamePath)
  return {
    state: s.state,
    foreignPatch: s.foreignPatch,
    foreignPatchFiles: s.foreignPatchFiles,
    gameRunning: s.gameRunning,
    indexHashShort: s.indexHashShort,
    hasGamePath: true,
    gamePath,
    appliedAt: s.backup?.createdAt ?? null
  }
}

/** 构造 l10n PlanIO：sidecar extract + opencc + terms + prices + csd 路径发现。 */
async function makeL10nIo(gamePath: string, workDir: string): Promise<PlanIO> {
  const b2 = bundles2Dir(gamePath)
  const indexHash = existsSync(indexPath(gamePath)) ? sha256File(indexPath(gamePath)) : ''
  const terms = loadTerms(termsPath(resolveResource))
  // 简中化需全量繁中 csd：list 出 data/statdescriptions 下的 .csd。
  const csdRes = await list(b2, 'data/statdescriptions/')
  const csdPaths = csdRes.files
    .map((f) => f.path.replace(/\\/g, '/').toLowerCase())
    .filter((p) => p.endsWith('.csd'))

  return {
    // 分块提取 + 按输入下标映射（见 sidecar.extractMapped）：
    // 规避命令行超长（593 路径 ENAMETOOLONG），且正确区分 en/tw 同 basename 的路径。
    extract: (paths) => extractMapped(b2, workDir, paths),
    readFile: (f) => readFileSync(f),
    writeTemp: (name, data) => {
      const file = join(workDir, `out_${name.replace(/[\\/:*?"<>|]/g, '_')}`)
      writeFileSync(file, data)
      return file
    },
    indexHash,
    userDataDir: app.getPath('userData'),
    priceCache: readPricesCache(),
    opencc: tw2s(),
    terms,
    markGold: true, // P1 结论：rgb 语法可用。
    csdPaths
  }
}

/** 组装真实编排依赖（导出供 E2E 验收测试直接走生产装配）。 */
export function makeDeps(sender: WebContents | null): ApplyDeps {
  const settings = loadSettings()
  const gamePath = settings.gamePath || ''
  const userDataDir = app.getPath('userData')
  const b2 = bundles2Dir(gamePath)
  // 每次应用共用一个临时工作目录（提取源 + 转换产物）。
  const workDir = mkdtempSync(join(tmpdir(), 'pot-apply-'))

  const push = (ev: ProgressEvent): void => {
    if (sender && !sender.isDestroyed()) sender.send(IPC.gamefilesProgress, ev)
  }

  return {
    userDataDir,
    gamePath,
    isGameRunning,
    getStatus: buildStatus,
    restoreToBaseline() {
      const active = findActiveBackup(userDataDir, gamePath)
      if (active) restoreBackup(active.dir)
    },
    async buildL10nPlan(toggles: L10nToggles): Promise<PatchPlan> {
      const io = await makeL10nIo(gamePath, workDir)
      return generatePlan(toggles, io)
    },
    async buildFxPlan(categories: FxCategory[], skillDirs: string[]): Promise<PatchPlan> {
      const res = await buildFxPlan({ bundles2Dir: b2, categories, skillDirs, workDir })
      return res.plan
    },
    async writePlan(plan: PatchPlan): Promise<number> {
      const res = await sidecarApply(b2, plan)
      if (!res.ok) throw new Error(`写回失败：${res.failures.map((f) => f.error).join('; ')}`)
      return res.replaced
    },
    createBackup(paths, bundleName) {
      fsCreateBackup(userDataDir, gamePath, paths, bundleName)
    },
    stampPatched() {
      const active = findActiveBackup(userDataDir, gamePath)
      if (active) stampPatchedHash(active.dir, gamePath)
    },
    getAppliedOptions(): EffectiveOptions {
      const s = loadSettings()
      return {
        l10n: s.appliedL10n ?? { simplified: false, tierGold: false, priceInject: false },
        fx: (s.appliedFx?.categories ?? []) as FxCategory[],
        skillDirs: s.appliedFxSkills ?? []
      }
    },
    persistApplied(effective: EffectiveOptions) {
      // 记录「上次实际应用」的组合开关，与 UI 编辑态（l10nOptions/fxOptions/fxSkills）分离。
      saveSettings({
        ...loadSettings(),
        appliedL10n: effective.l10n,
        appliedFx: { categories: effective.fx },
        appliedFxSkills: effective.skillDirs
      })
    },
    clearApplied() {
      // 还原后清空「上次实际应用」记录（两页补丁均已撤销）。
      const s = loadSettings()
      delete s.appliedL10n
      delete s.appliedFx
      delete s.appliedFxSkills
      saveSettings(s)
    },
    onProgress: push
  }
}

/** 注册游戏文件补丁 IPC。 */
export function registerGamefilesIpc(): void {
  ipcMain.handle(IPC.gamefilesStatus, (): Promise<GamePatchStatus> => buildStatus())

  ipcMain.handle(IPC.gamefilesFxSkills, (): FxSkillEntry[] => readFxSkills())

  ipcMain.handle(IPC.gamefilesFxGemDetails, (): FxGemDetails => readFxGemDetails())

  ipcMain.handle(
    IPC.gamefilesApply,
    (e, req: ApplyRequest): Promise<GamePatchResult> => applyPatches(req, makeDeps(e.sender))
  )

  ipcMain.handle(
    IPC.gamefilesRestore,
    (e): Promise<GamePatchResult> => restorePatches(makeDeps(e.sender))
  )
}
