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
  FxGemDetail,
  FxGemDetails,
  FxSkillEntry,
  ItemDetails,
  UniqueEntries,
  GamePatchResult,
  GamePatchStatus,
  ProgressEvent
} from '@shared/gamefiles'
import { openGameDb } from '../gamedata/sqlite'
import type { SqlJsDatabase } from '@shared/gamedb/load'

/** sql.js 值类型（与 load.ts 内部一致，避免依赖缺失的 @types/sql.js）。 */
type SqlValue = string | number | Uint8Array | null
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
import {
  baselineIndexFileFor,
  deriveState,
  findActiveBackup,
  getStatus as deriveStatus
} from './status'
import { applyPatches, restorePatches, type ApplyDeps, type EffectiveOptions } from './apply'
import type { PatchPlan } from './types'
import { generatePlan, type L10nToggles, type PlanIO } from '../l10n/plan'
import { tw2s } from '../l10n/opencc'
import { loadTerms, termsPath } from '../l10n/convert'
import { readCache as readPricesCache } from '../prices/sync'
import { buildFxPlan } from '../fx/plan'
import type { FxCategory } from '../fx/categories'

/** 术语表（打包 / 开发路径解析）。 */
function resolveResource(rel: string): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', rel)
    : join(app.getAppPath(), rel)
}

// game.db 读取结果模块级缓存（与旧 JSON 读取一致：首查后复用，避免重复开库）
let fxSkillsCache: FxSkillEntry[] | null = null
let fxGemCache: FxGemDetails | null = null
let itemCache: ItemDetails | null = null
let uniqueCache: UniqueEntries | null = null

/** 失效 fx 详情表缓存（运行时数据同步换库后调用）：下次读重新查生效库。 */
export function invalidateFxCache(): void {
  fxSkillsCache = null
  fxGemCache = null
  itemCache = null
  uniqueCache = null
}

/**
 * 启动预热 fx 缓存：空闲延时后顺序读一次技能特效表与宝石详情表，把模块级缓存填好，
 * 用户首开「特效屏蔽」/「技能库」前主缓存已就绪，省掉首开时两次全量开库（22MB → sql.js）。
 * setTimeout .unref() 不阻塞进程退出；异常吞掉——预热失败不影响功能，下次按需读会再开库。
 */
export function warmFxCache(): void {
  setTimeout(() => {
    void (async () => {
      try {
        await readFxSkills()
        await readFxGemDetails()
      } catch {
        // 预热失败静默：不影响功能，首开时按需读兜底。
      }
    })()
  }, 2500).unref()
}

/** exec 取首结果集行（无结果=空数组）。 */
function dbRows(db: SqlJsDatabase, sql: string): SqlValue[][] {
  const r = db.exec(sql)
  return r.length ? r[0].values : []
}
const str = (v: SqlValue): string => (v == null ? '' : String(v))

/**
 * 读 game.db fx_skill 表 → FxSkillEntry[]（组装回旧 fx-skills.json 数组形状；缺列字段省略）。
 * 容错：开库/查询失败返回空表（缺数据不阻塞补丁面板）。首查后模块级缓存。
 */
async function readFxSkills(): Promise<FxSkillEntry[]> {
  if (fxSkillsCache) return fxSkillsCache
  try {
    const db = await openGameDb()
    try {
      const out: FxSkillEntry[] = []
      for (const r of dbRows(
        db,
        'SELECT dir, name_en, name_tw, name_cn, common, gem_id, icon, color FROM fx_skill ORDER BY dir'
      )) {
        const e: FxSkillEntry = { dir: str(r[0]), nameEn: str(r[1]), common: Number(r[4]) === 1 }
        if (r[2] != null) e.nameTw = str(r[2])
        if (r[3] != null) e.nameCn = str(r[3])
        if (r[5] != null) e.gemId = str(r[5])
        if (r[6] != null) e.icon = str(r[6])
        if (r[7] != null) e.color = str(r[7]) as FxSkillEntry['color']
        out.push(e)
      }
      fxSkillsCache = out
      return out
    } finally {
      db.close()
    }
  } catch {
    return []
  }
}

/**
 * 读 game.db fx_gem_detail 表 → FxGemDetails（tt_* JSON 反序列化回 GemTooltip；缺文件返回空表）。
 * color 不入 fx_gem_detail 表（早期设计字段），由 fx_skill.gem_id→color 反查回填（仅供 tooltip 小图标底色，
 * 无对应技能行时兜底 'blue'）。属性过滤已改走 attr 列。首查后模块级缓存。
 *
 * attr / kind 容错：两列均由 build-fx-skills 管线增补，旧库可能无——
 * 先 PRAGMA 探测列存在与否，缺列或值空回退 attr='none' / kind='active'，避免旧库 SELECT 抛错；
 * 待 build-fx-skills 管线重跑写库后自然生效。
 */
async function readFxGemDetails(): Promise<FxGemDetails> {
  if (fxGemCache) return fxGemCache
  try {
    const db = await openGameDb()
    try {
      // gem_id → color（取该宝石任一技能行的主色，仅供 tooltip 小图标底色）
      const colorByGem = new Map<string, FxGemDetail['color']>()
      for (const r of dbRows(db, 'SELECT gem_id, color FROM fx_skill WHERE gem_id IS NOT NULL AND color IS NOT NULL')) {
        const gid = str(r[0])
        if (!colorByGem.has(gid)) colorByGem.set(gid, str(r[1]) as FxGemDetail['color'])
      }
      // 探测 attr / kind 列是否存在（旧库无此列，避免 SELECT 报错）
      const gemCols = dbRows(db, 'PRAGMA table_info(fx_gem_detail)').map((r) => str(r[1]))
      const hasAttr = gemCols.includes('attr')
      const hasKind = gemCols.includes('kind')
      const cols = ['gem_id', 'icon', 'hover_bg', 'tt_en', 'tt_cn', 'tt_tw']
      if (hasAttr) cols.push('attr')
      if (hasKind) cols.push('kind')
      const sql = `SELECT ${cols.join(', ')} FROM fx_gem_detail`
      const attrIdx = hasAttr ? cols.indexOf('attr') : -1
      const kindIdx = hasKind ? cols.indexOf('kind') : -1
      const out: FxGemDetails = {}
      for (const r of dbRows(db, sql)) {
        const gemId = str(r[0])
        const rawAttr = attrIdx >= 0 ? str(r[attrIdx]) : ''
        const rawKind = kindIdx >= 0 ? str(r[kindIdx]) : ''
        const d: FxGemDetail = {
          icon: str(r[1]),
          color: colorByGem.get(gemId) ?? 'blue',
          attr: (rawAttr || 'none') as FxGemDetail['attr'],
          kind: (rawKind || 'active') as FxGemDetail['kind'],
          en: JSON.parse(str(r[3]))
        }
        if (r[2] != null) d.hoverBg = str(r[2])
        if (r[4] != null) d.cn = JSON.parse(str(r[4]))
        if (r[5] != null) d.tw = JSON.parse(str(r[5]))
        out[gemId] = d
      }
      fxGemCache = out
      return out
    } finally {
      db.close()
    }
  } catch {
    return {}
  }
}

/**
 * 读 game.db item_detail 表 → ItemDetails（tt_* JSON 反序列化回 GemTooltip 结构；缺文件/表返回空表）。
 * 与 readFxGemDetails 同缓存/容错策略：首查后模块级缓存，开库或查询失败返回空表不阻塞网格渲染。
 * cls/grp 直接取列；icon 缺省省略；tt_cn/tt_tw 为 NULL 时不设 cn/tw（运行时回退 en）。
 *
 * 通货详情单源统一：item_detail 与 currency_detail 按 name_en 重名的物品行 tt_* 已在写库时置 NULL，
 * 本读侧 LEFT JOIN currency_detail 后 COALESCE 取 currency 侧全量详情（逐详情页 hover 抓取，比卡片更全），
 * 从而物品页与实时物价页的通货 tooltip 是数据库同一行数据。currency_detail 正文形状为 { lines, headTag? }
 * （无 name），需用 currency 的 name_en/name_cn/name_tw 补出 GemTooltip.name；item_detail 自身 tt 已含 name。
 */
async function readItemDetails(): Promise<ItemDetails> {
  if (itemCache) return itemCache
  try {
    const db = await openGameDb()
    try {
      const out: ItemDetails = {}
      // 组装 currency 侧正文为 GemTooltip：{ lines, headTag? } + 注入 name（名缺省回退英文名）。
      const fromCurrency = (ttJson: string, name: string): unknown => {
        const t = JSON.parse(ttJson) as { lines: unknown; headTag?: unknown }
        const g: Record<string, unknown> = { name, lines: t.lines }
        if (t.headTag != null) g.headTag = t.headTag
        return g
      }
      for (const r of dbRows(
        db,
        `SELECT i.slug, i.cls, i.grp, i.icon, i.name_en,
                i.tt_en, i.tt_cn, i.tt_tw,
                c.tt_en, c.tt_cn, c.tt_tw, c.name_cn, c.name_tw
         FROM item_detail i
         LEFT JOIN currency_detail c ON c.name_en = i.name_en`
      )) {
        const slug = str(r[0])
        const nameEn = str(r[4])
        const cls = str(r[1])
        const grp = str(r[2])
        let d: ItemDetails[string]
        if (r[5] != null) {
          // 本表有自带详情（普通物品）：直接反序列化，行为不变。
          d = { cls, grp, en: JSON.parse(str(r[5])) }
          if (r[6] != null) d.cn = JSON.parse(str(r[6]))
          if (r[7] != null) d.tw = JSON.parse(str(r[7]))
        } else if (r[8] != null) {
          // 通货单源行（tt_* 置空）：从 currency_detail 取全量详情，注入三语显示名。
          d = { cls, grp, en: fromCurrency(str(r[8]), nameEn) as ItemDetails[string]['en'] }
          if (r[9] != null) d.cn = fromCurrency(str(r[9]), r[11] != null ? str(r[11]) : nameEn) as ItemDetails[string]['cn']
          if (r[10] != null) d.tw = fromCurrency(str(r[10]), r[12] != null ? str(r[12]) : nameEn) as ItemDetails[string]['tw']
        } else {
          continue // COALESCE 后仍无详情（断链坏数据）：容错跳过，不进结果集。
        }
        if (r[3] != null) d.icon = str(r[3])
        out[slug] = d
      }
      itemCache = out
      return out
    } finally {
      db.close()
    }
  } catch {
    return {}
  }
}

/**
 * 读 game.db unique_detail 表 → UniqueEntries（供物品页传奇分组网格 + 暗金 tooltip）。
 * 与 readItemDetails 同缓存/容错策略：首查后模块级缓存，开库/查询失败返回空数组。
 * 旧库无 grp/icon/name_* 列时探测缺列即返回空（待 build-fx-skills 重跑写库后生效）。
 */
async function readUniqueEntries(): Promise<UniqueEntries> {
  if (uniqueCache) return uniqueCache
  try {
    const db = await openGameDb()
    try {
      const cols = dbRows(db, 'PRAGMA table_info(unique_detail)').map((r) => str(r[1]))
      if (!cols.includes('grp')) return [] // 旧 schema：待管线重跑
      const out: UniqueEntries = []
      for (const r of dbRows(
        db,
        `SELECT name_en, name_cn, name_tw, grp, icon, base_en, base_cn, base_tw, tt_en, tt_cn, tt_tw
         FROM unique_detail`
      )) {
        const e: UniqueEntries[number] = {
          nameEn: str(r[0]),
          grp: str(r[3]),
          en: JSON.parse(str(r[8]))
        }
        if (r[1] != null) e.nameCn = str(r[1])
        if (r[2] != null) e.nameTw = str(r[2])
        if (r[4] != null) e.icon = str(r[4])
        if (r[5] != null) e.base = str(r[5])
        if (r[6] != null) e.baseCn = str(r[6])
        if (r[7] != null) e.baseTw = str(r[7])
        if (r[9] != null) e.cn = JSON.parse(str(r[9]))
        if (r[10] != null) e.tw = JSON.parse(str(r[10]))
        out.push(e)
      }
      uniqueCache = out
      return out
    } finally {
      db.close()
    }
  } catch {
    return []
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
  const s = await deriveStatus(userDataDir, gamePath, settings.ignoredForeignPatches ?? [])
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

/**
 * 构造 l10n PlanIO：sidecar extract + opencc + terms + prices + csd 路径发现。
 * indexFile：构建期基线 index（已 patched 态传活跃备份 index，从其提原始字节；null 表示现行 index 即基线）。
 */
async function makeL10nIo(
  gamePath: string,
  workDir: string,
  indexFile: string | null
): Promise<PlanIO> {
  const b2 = bundles2Dir(gamePath)
  const indexHash = existsSync(indexPath(gamePath)) ? sha256File(indexPath(gamePath)) : ''
  const terms = loadTerms(termsPath(resolveResource))
  // 简中化需全量繁中 csd：list 出 data/statdescriptions 下的 .csd（list 只枚举路径，与 indexFile 无关）。
  const csdRes = await list(b2, 'data/statdescriptions/')
  const csdPaths = csdRes.files
    .map((f) => f.path.replace(/\\/g, '/').toLowerCase())
    .filter((p) => p.endsWith('.csd'))

  return {
    // 一次提取 + 按输入下标映射（见 sidecar.extractMapped）：正确区分 en/tw 同 basename 的路径；
    // indexFile 透传 --index，已 patched 态从备份基线提原始内容，避免二次变换。
    extract: (paths) => extractMapped(b2, workDir, paths, indexFile ?? undefined),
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
    getBaselineIndexFile(): string | null {
      // 同步判定（须在 restoreToBaseline 前调用）：仅 patched 态返回活跃备份 index 绝对路径。
      const active = findActiveBackup(userDataDir, gamePath)
      if (!active) return null
      const idx = indexPath(gamePath)
      const currentSha = existsSync(idx) ? sha256File(idx) : ''
      const state = deriveState(active.meta, currentSha)
      return baselineIndexFileFor(state, active.dir)
    },
    async buildL10nPlan(toggles: L10nToggles, indexFile: string | null): Promise<PatchPlan> {
      const io = await makeL10nIo(gamePath, workDir, indexFile)
      return generatePlan(toggles, io)
    },
    async buildFxPlan(
      categories: FxCategory[],
      skillDirs: string[],
      indexFile: string | null
    ): Promise<PatchPlan> {
      const res = await buildFxPlan({
        bundles2Dir: b2,
        categories,
        skillDirs,
        workDir,
        indexFile: indexFile ?? undefined,
        // fx 变换增量进度 → transform 阶段增量推送（plan → index.ts → renderer）。
        onProgress: (done, total) => push({ stage: 'transform', done, total })
      })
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

  ipcMain.handle(IPC.gamefilesFxSkills, (): Promise<FxSkillEntry[]> => readFxSkills())

  ipcMain.handle(IPC.gamefilesFxGemDetails, (): Promise<FxGemDetails> => readFxGemDetails())

  ipcMain.handle(IPC.gamefilesItemDetails, (): Promise<ItemDetails> => readItemDetails())

  ipcMain.handle(IPC.gamefilesUniqueDetails, (): Promise<UniqueEntries> => readUniqueEntries())

  ipcMain.handle(
    IPC.gamefilesApply,
    (e, req: ApplyRequest): Promise<GamePatchResult> => applyPatches(req, makeDeps(e.sender))
  )

  ipcMain.handle(
    IPC.gamefilesRestore,
    (e): Promise<GamePatchResult> => restorePatches(makeDeps(e.sender))
  )

  // 忽略第三方补丁痕迹：把传入文件名并入设置忽略集合（去重），返回差集刷新后的状态。
  ipcMain.handle(
    IPC.gamefilesIgnoreForeign,
    (_e, files: string[]): Promise<GamePatchStatus> => {
      const s = loadSettings()
      const merged = new Set([...(s.ignoredForeignPatches ?? []), ...files])
      saveSettings({ ...s, ignoredForeignPatches: [...merged] })
      return buildStatus()
    }
  )
}
