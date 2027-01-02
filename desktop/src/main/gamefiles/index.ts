/**
 * 游戏文件补丁 IPC wiring：status / apply / restore / fxSkills + 进度推送。
 * 组装真实依赖（sidecar / l10n plan IO / fx plan / backup / settings），
 * 编排逻辑委托 apply.ts（可测），本文件只做「接线 + IO 实现」。
 * author: wangjie
 */
import { app, ipcMain, type WebContents } from 'electron'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { IPC } from '@shared/ipc'
import type {
  ApplyRequest,
  FxDim,
  FxDimsResult,
  FxDimsSyncResult,
  FxGemDetail,
  FxGemDetails,
  FxSkillEntry,
  ItemDetails,
  UniqueEntries,
  GamePatchResult,
  GamePatchStatus,
  ProgressEvent
} from '@shared/gamefiles'
import { withGameDb } from '../gamedata/sqlite'
import type { SqlJsDatabase } from '@shared/gamedb/load'

/** sql.js 值类型（与 load.ts 内部一致，避免依赖缺失的 @types/sql.js）。 */
type SqlValue = string | number | Uint8Array | null
import { loadSettings, saveSettings } from '../settings/service'
import { extractMapped, healGgpk, apply as sidecarApply } from './sidecar'
import { cachedList } from './list-cache'
import {
  backupRoot,
  createBackup as fsCreateBackup,
  currentIndexSha,
  isGameRunning,
  pruneStaleBackups,
  readBackupMeta,
  resolveStorage,
  stampPatchedHash
} from './backup'
import {
  baselineIndexFileFor,
  deriveState,
  findActiveBackup,
  getStatus as deriveStatus,
  normalizeGamePath,
  restoreToBaselineSafe
} from './status'
import type { GgpkMeta } from './types'
import { appendOpLog, buildOpEntry, readOpLog } from './oplog'
import { applyPatches, restorePatches, type ApplyDeps, type EffectiveOptions, type RestoreDomain } from './apply'
import type { PatchPlan } from './types'
import { generatePlan, type L10nToggles, type PlanIO } from '../l10n/plan'
import { loadDatSchema } from '../l10n/dat-schema'
import { buildAtlasPlan } from '../atlas/plan'
import { renderRecruitNames } from '../atlas/recruit-names'
import { loadAtlasMarks, loadAtlasNavCatalog } from '@shared/gamedb/load'
import { loadAtlasGraphCache } from '../atlas-nav/cache'
import { selectMechanicCells, selectRecruitCells } from '@shared/recruit-beam'
import { anyAtlasMarks, atlasSnapshot, normalizeAtlasMarks, type AtlasMarksConfig, type AtlasMarksData } from '@shared/atlas-marks'
import { readCache as readPricesCache } from '../prices/sync'
import { sync as pricesSync } from '../prices'
import { buildFxPlan } from '../fx/plan'
import { loadFxDimsCache, scanFxDims } from '../fx/dims'
import type { FxCategory } from '../fx/categories'
import { buildQolPlan, type QolPlanIO } from '../qol/plan'
import { usesGamepad } from '../qol/cx-tab-icons'

/** 游戏关闭后读取上次保存的输入模式。配置缺失或不可读时保留原键鼠排版。 */
function readCxGamepadMode(): boolean {
  try {
    const ini = join(app.getPath('documents'), 'My Games', 'Path of Exile 2', 'poe2_production_Config.ini')
    return usesGamepad(readFileSync(ini, 'utf8'))
  } catch {
    return false
  }
}

// game.db 读取结果模块级缓存 + 在途单飞去重（避免并发/重复开库）
let fxSkillsCache: FxSkillEntry[] | null = null
let fxSkillsInFlight: Promise<FxSkillEntry[]> | null = null
let fxGemCache: FxGemDetails | null = null
let fxGemInFlight: Promise<FxGemDetails> | null = null
let itemCache: ItemDetails | null = null
let itemInFlight: Promise<ItemDetails> | null = null
let uniqueCache: UniqueEntries | null = null
let uniqueInFlight: Promise<UniqueEntries> | null = null

let fxCacheEpoch = 0

/** 失效 fx 详情表缓存（运行时数据同步换库后调用）：下次读重新查生效库。 */
export function invalidateFxCache(): void {
  fxCacheEpoch++
  fxSkillsCache = null
  fxSkillsInFlight = null
  fxGemCache = null
  fxGemInFlight = null
  itemCache = null
  itemInFlight = null
  uniqueCache = null
  uniqueInFlight = null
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
 * 读 game.db item_skill_effect 表（原 fx_skill）→ FxSkillEntry[]（组装回旧 fx-skills.json 数组形状；缺列字段省略）。
 * gem_id 经 item_id LEFT JOIN item_ref(source='poe2db-gem') 反查取回原下划线形式（如 'Abiding_Hex'）；
 * color 由物品中心 schema 上移至 item_gem_detail，经同一 item_id LEFT JOIN 取回（原 fx_skill.color 列已废）。
 * 容错：开库/查询失败返回空表（缺数据不阻塞补丁面板）。首查后模块级缓存。
 */
async function readFxSkills(): Promise<FxSkillEntry[]> {
  if (fxSkillsCache) return fxSkillsCache
  if (fxSkillsInFlight) return fxSkillsInFlight
  const epoch = fxCacheEpoch
  const p = (async () => {
    try {
      const out = await withGameDb((db) => {
        const list: FxSkillEntry[] = []
        for (const r of dbRows(
          db,
          `SELECT s.dir, s.name_en, s.name_tw, s.name_cn, s.common, r.ext_key, s.icon, g.color
           FROM item_skill_effect s
           LEFT JOIN item_ref r ON r.item_id = s.item_id AND r.source = 'poe2db-gem'
           LEFT JOIN item_gem_detail g ON g.item_id = s.item_id
           ORDER BY s.dir`
        )) {
          const e: FxSkillEntry = { dir: str(r[0]), nameEn: str(r[1]), common: Number(r[4]) === 1 }
          if (r[2] != null) e.nameTw = str(r[2])
          if (r[3] != null) e.nameCn = str(r[3])
          if (r[5] != null) e.gemId = str(r[5])
          if (r[6] != null) e.icon = str(r[6])
          if (r[7] != null) e.color = str(r[7]) as FxSkillEntry['color']
          list.push(e)
        }
        return list
      })
      if (fxCacheEpoch === epoch) fxSkillsCache = out
      return out
    } catch {
      return []
    }
  })().finally(() => {
    if (fxCacheEpoch === epoch) fxSkillsInFlight = null
  })
  fxSkillsInFlight = p
  return p
}

/**
 * 读 game.db item_gem_detail 表（原 fx_gem_detail + fx_skill.color 上移）→ FxGemDetails
 * （tt_* JSON 反序列化回 GemTooltip；缺文件返回空表）。gem_id 经 item_id JOIN item_ref(source='poe2db-gem')
 * 反查取回原下划线形式；icon 已随物品中心 schema 上移至 item.icon（物品脊柱），经同一 item_id 取；
 * color/attr/gem_kind 新库固定非空列，直取无需容错兜底。首查后模块级缓存。
 */
async function readFxGemDetails(): Promise<FxGemDetails> {
  if (fxGemCache) return fxGemCache
  if (fxGemInFlight) return fxGemInFlight
  const epoch = fxCacheEpoch
  const p = (async () => {
    try {
      const out = await withGameDb((db) => {
        const map: FxGemDetails = {}
        for (const r of dbRows(
          db,
          `SELECT r.ext_key, i.icon, g.color, g.attr, g.gem_kind, g.hover_bg, g.tt_en, g.tt_cn, g.tt_tw
           FROM item_gem_detail g
           JOIN item i ON i.id = g.item_id
           JOIN item_ref r ON r.item_id = g.item_id AND r.source = 'poe2db-gem'`
        )) {
          const gemId = str(r[0])
          const d: FxGemDetail = {
            icon: str(r[1]),
            color: (r[2] != null ? str(r[2]) : 'blue') as FxGemDetail['color'],
            attr: str(r[3]) as FxGemDetail['attr'],
            kind: str(r[4]) as FxGemDetail['kind'],
            en: JSON.parse(str(r[6]))
          }
          if (r[5] != null) d.hoverBg = str(r[5])
          if (r[7] != null) d.cn = JSON.parse(str(r[7]))
          if (r[8] != null) d.tw = JSON.parse(str(r[8]))
          map[gemId] = d
        }
        return map
      })
      if (fxCacheEpoch === epoch) fxGemCache = out
      return out
    } catch {
      return {}
    }
  })().finally(() => {
    if (fxCacheEpoch === epoch) fxGemInFlight = null
  })
  fxGemInFlight = p
  return p
}

/**
 * 读 game.db item_base_detail 表（原 item_detail，+item_id FK，slug/cls/grp/icon 原样保留，
 * doc/archive/designs/20260714-game-db-redesign.md §9.7
 * 修正 4）→ ItemDetails（tt_* JSON 反序列化回 GemTooltip 结构；缺文件/表返回空表）。
 * 与 readFxGemDetails 同缓存/容错策略：首查后模块级缓存，开库或查询失败返回空表不阻塞网格渲染。
 * cls/grp 直接取列；icon 缺省省略；tt_cn/tt_tw 为 NULL 时不设 cn/tw（运行时回退 en）。
 *
 * 通货详情单源统一：item_base_detail 与通货目录页同名的行 tt_* 已在写库时置 NULL（poe2db 编目既有事实，
 * 地图碎片/石板/密藏钥匙类物品与通货详情页同名，详情内容单源来自通货页）。本读侧按 name_en 找同名
 * kind='currency' 物品 ci，LEFT JOIN item_currency_detail 取其全量详情（逐详情页 hover 抓取，比卡片更全），
 * 从而物品页与实时物价页的通货 tooltip 是数据库同一行数据。item_currency_detail 正文形状为 { lines, headTag? }
 * （无 name），需用 ci 的 name_cn/name_tw 补出 GemTooltip.name；item_base_detail 自身 tt 已含 name。
 */
async function readItemDetails(): Promise<ItemDetails> {
  if (itemCache) return itemCache
  if (itemInFlight) return itemInFlight
  const epoch = fxCacheEpoch
  const p = (async () => {
    try {
      const out = await withGameDb((db) => {
        const map: ItemDetails = {}
        // 组装 currency 侧正文为 GemTooltip：{ lines, headTag? } + 注入 name（名缺省回退英文名）。
        const fromCurrency = (ttJson: string, name: string): unknown => {
          const t = JSON.parse(ttJson) as { lines: unknown; headTag?: unknown }
          const g: Record<string, unknown> = { name, lines: t.lines }
          if (t.headTag != null) g.headTag = t.headTag
          return g
        }
        for (const r of dbRows(
          db,
          `SELECT b.slug, b.cls, b.grp, b.icon, i.name_en,
                  b.tt_en, b.tt_cn, b.tt_tw,
                  c.tt_en, c.tt_cn, c.tt_tw, ci.name_cn, ci.name_tw
           FROM item_base_detail b
           JOIN item i ON i.id = b.item_id
           LEFT JOIN item ci ON ci.name_en = i.name_en AND ci.kind = 'currency'
           LEFT JOIN item_currency_detail c ON c.item_id = ci.id`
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
            // 通货单源行（tt_* 置空）：从 item_currency_detail 取全量详情，注入三语显示名。
            d = { cls, grp, en: fromCurrency(str(r[8]), nameEn) as ItemDetails[string]['en'] }
            if (r[9] != null) d.cn = fromCurrency(str(r[9]), r[11] != null ? str(r[11]) : nameEn) as ItemDetails[string]['cn']
            if (r[10] != null) d.tw = fromCurrency(str(r[10]), r[12] != null ? str(r[12]) : nameEn) as ItemDetails[string]['tw']
          } else {
            continue // COALESCE 后仍无详情（断链坏数据）：容错跳过，不进结果集。
          }
          if (r[3] != null) d.icon = str(r[3])
          map[slug] = d
        }
        return map
      })
      if (fxCacheEpoch === epoch) itemCache = out
      return out
    } catch {
      return {}
    }
  })().finally(() => {
    if (fxCacheEpoch === epoch) itemInFlight = null
  })
  itemInFlight = p
  return p
}

/**
 * 读 game.db item_unique_detail 表（原 unique_detail，+item_id FK，grp/base 系列/icon 原样保留，
 * doc/archive/designs/20260714-game-db-redesign.md §9.7
 * 修正 4）→ UniqueEntries（供物品页传奇分组网格 + 暗金 tooltip）。
 * 与 readItemDetails 同缓存/容错策略：首查后模块级缓存，开库/查询失败返回空数组。
 */
async function readUniqueEntries(): Promise<UniqueEntries> {
  if (uniqueCache) return uniqueCache
  if (uniqueInFlight) return uniqueInFlight
  const epoch = fxCacheEpoch
  const p = (async () => {
    try {
      const out = await withGameDb((db) => {
        const list: UniqueEntries = []
        for (const r of dbRows(
          db,
          `SELECT i.name_en, i.name_cn, i.name_tw, u.grp, u.icon, u.base_en, u.base_cn, u.base_tw, u.tt_en, u.tt_cn, u.tt_tw
           FROM item_unique_detail u
           JOIN item i ON i.id = u.item_id AND i.kind = 'unique'
           ORDER BY i.name_en`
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
          list.push(e)
        }
        return list
      })
      if (fxCacheEpoch === epoch) uniqueCache = out
      return out
    } catch {
      return []
    }
  })().finally(() => {
    if (fxCacheEpoch === epoch) uniqueInFlight = null
  })
  uniqueInFlight = p
  return p
}

/**
 * 只读维度缓存（供特效页瞬时渲染 + 设置页读上次同步时刻）：绝不哈希、绝不扫描。
 * 无缓存（含从未同步过）→ 返回空表，renderer 容错为「未同步」。
 */
function readFxDims(): FxDimsResult {
  const userDataDir = app.getPath('userData')
  return loadFxDimsCache(userDataDir) ?? { indexSha: '', dims: {} }
}

/**
 * 主动扫描并重建维度缓存（设置页「特效分类」触发；用户主动路径，可阻塞）。
 * 基线判定复用 getBaselineIndexFile 同源逻辑：已 patched 态用活跃备份基线 index 提取与判 sha
 * （否则会扫到被剥过的文件而漏判维度）；非 patched 态用现行 index。
 * 无 gamePath → error='no-game-path'；扫描前记旧 sha，扫描后 updated=旧缓存缺失或 sha 变更；
 * 异常 → ok:false + error 信息。
 */
async function syncFxDims(): Promise<FxDimsSyncResult> {
  const settings = loadSettings()
  const gamePath = settings.gamePath || ''
  if (!gamePath) return { ok: false, updated: false, dirs: 0, error: 'no-game-path' }
  try {
    const userDataDir = app.getPath('userData')
    const storage = resolveStorage(gamePath)
  const root = storage.root
    const currentSha = await currentIndexSha(gamePath)
    const active = findActiveBackup(userDataDir, gamePath)
    const state = deriveState(active?.meta ?? null, currentSha)
    const baselineFile = baselineIndexFileFor(state, active?.dir ?? null)
    // patched 态基线 sha = 活跃备份记录的原始 index sha256；否则用现行 index sha。
    const indexSha = state === 'patched' && active ? active.meta.indexSha256 : currentSha
    // 扫描前先读旧缓存判定是否有变（首次或 sha 变更 → updated）。
    const prev = loadFxDimsCache(userDataDir)
    const res = await scanFxDims({ root, userDataDir, indexFile: baselineFile, indexSha })
    const updated = !prev || prev.indexSha !== res.indexSha
    return { ok: true, updated, dirs: Object.keys(res.dims).length, builtAt: res.builtAt }
  } catch (e) {
    return { ok: false, updated: false, dirs: 0, error: e instanceof Error ? e.message : String(e) }
  }
}

/** 综合状态：引擎 getStatus + 是否有 gamePath / 备份时间等 UI 附加字段。 */
async function buildStatus(): Promise<GamePatchStatus> {
  const settings = loadSettings()
  const gamePath = settings.gamePath || ''
  const userDataDir = app.getPath('userData')
  if (!gamePath) {
    const opLog = readOpLog(userDataDir)
    const lastWrite = opLog.find((e) => e.ok && e.op === 'apply' && !e.restored)?.ts
    const lastAppliedAt =
      [settings.appliedPatchAt, lastWrite].filter((v): v is string => !!v).sort().pop() ?? null
    return {
      state: 'unpatched',
      gameRunning: await isGameRunning(),
      hasGamePath: false,
      gamePath: '',
      appliedAt: null,
      lastAppliedAt,
      opLog
    }
  }
  const s = await deriveStatus(userDataDir, gamePath)
  const opLog = readOpLog(userDataDir)
  // 备份复用首个干净基线，createdAt 恒为第一次应用时间；综合 meta.patchedAt / settings.appliedPatchAt /
  // 操作日志最近一次成功写回取最新时刻，保证每次重新应用后时间必然刷新，且还原/更新后仍可追溯上次时间。
  const lastWrite = opLog.find((e) => e.ok && ((e.op === 'apply' && !e.restored) || (e.replaced ?? 0) > 0))?.ts
  const lastAppliedAt =
    [s.backup?.patchedAt, settings.appliedPatchAt, lastWrite, s.backup?.createdAt]
      .filter((v): v is string => !!v)
      .sort()
      .pop() ?? null
  return {
    state: s.state,
    gameRunning: s.gameRunning,
    hasGamePath: true,
    gamePath,
    appliedAt: s.state === 'patched' ? lastAppliedAt : null,
    lastAppliedAt,
    opLog
  }
}

/**
 * 构造 l10n PlanIO：sidecar extract + 价格缓存。
 * indexFile：构建期基线 index（已 patched 态传活跃备份 index，从其提原始字节；null 表示现行 index 即基线）。
 */
function makeL10nIo(gamePath: string, workDir: string, indexFile: string | null): PlanIO {
  const storage = resolveStorage(gamePath)
  const root = storage.root
  return {
    // 一次提取 + 按输入下标映射（见 sidecar.extractMapped）：正确区分 en/tw 同 basename 的路径；
    // indexFile 透传 --index，已 patched 态从备份基线提原始内容，避免二次变换。
    extract: (paths) => extractMapped(root, workDir, paths, indexFile ?? undefined),
    readFile: (f) => readFileSync(f),
    writeTemp: (name, data) => {
      const file = join(workDir, `out_${name.replace(/[\/:*?"<>|]/g, '_')}`)
      writeFileSync(file, data)
      return file
    },
    priceCache: readPricesCache(),
    clientLang: loadSettings().clientLang,
    datSchema: loadDatSchema()
  }
}

/** 读 game.db 的异界标记数据（共享读句柄；缺表返回空）。 */
async function readAtlasMarksData(): Promise<AtlasMarksData> {
  return withGameDb((db) => loadAtlasMarks(db))
}

/** 组装真实编排依赖（导出供 E2E 验收测试直接走生产装配）。 */
export function makeDeps(sender: WebContents | null): ApplyDeps {
  const settings = loadSettings()
  const gamePath = settings.gamePath || ''
  const userDataDir = app.getPath('userData')
  const storage = resolveStorage(gamePath)
  const root = storage.root
  // 每次应用共用一个临时工作目录（提取源 + 转换产物）。
  const workDir = mkdtempSync(join(tmpdir(), 'pot-apply-'))
  // ggpk 模式：writePlan 拿到的还原元数据，供 stampPatched 写进 meta.json（loose 模式恒为 undefined）。
  let lastGgpkMeta: GgpkMeta | undefined
  // 本次编排 createBackup 实际落盘/复用的备份目录：stampPatched 优先直用，
  // 避免再经 findActiveBackup 扫描（若扫描 miss 会静默丢 patched 戳，制造记录失联污染态）。
  let lastBackupDir: string | undefined
  // 本次编排内复用的异界标记数据（anyAtlas / buildAtlasPlan 共用，避免重复开库）
  let recruitKeys: string[] | undefined
  let mechanicKeys: string[] | undefined
  let remnantIconsBuilt = false
  let atlasData: AtlasMarksData | undefined

  const push = (ev: ProgressEvent): void => {
    if (sender && !sender.isDestroyed()) sender.send(IPC.gamefilesProgress, ev)
  }

  return {
    userDataDir,
    gamePath,
    workDir,
    isGameRunning,
    getStatus: buildStatus,
    async healSelfPatch() {
      // 仅 ggpk 布局执行；gamePath 为空直接返回。
      if (!gamePath) return
      if (resolveStorage(gamePath).kind !== 'ggpk') return
      // 记自愈前现行 index sha（假基线场景下即污染 index 的 sha，也是假备份记录的 indexSha256）。
      const preSha = await currentIndexSha(gamePath)
      const { healed } = await healGgpk(root)
      if (!healed) return
      // 自愈已把容器翻回官方原始：删除指向污染假基线（preSha）的备份目录，
      // 避免下次把污染 index 当基线。路径归一化匹配（同 findActiveBackup 语义）。
      if (!existsSync(backupRoot(userDataDir))) return
      const target = normalizeGamePath(gamePath)
      for (const name of readdirSync(backupRoot(userDataDir))) {
        const dir = join(backupRoot(userDataDir), name)
        const meta = readBackupMeta(dir)
        if (!meta) continue
        if (normalizeGamePath(meta.gamePath) === target && meta.indexSha256 === preSha) {
          rmSync(dir, { recursive: true, force: true })
        }
      }
    },
    async restoreToBaseline() {
      // 安全还原：仅 patched 态写回备份 index；备份失配（如游戏更新）时旧备份已与现行 bundle 不配对，
      // 写回会让游戏无法启动（2026-07-18 实际事故），此时只清自建 bundle、现行 index 即新基线。
      await restoreToBaselineSafe(userDataDir, gamePath)
    },
    async getBaselineIndexFile(): Promise<string | null> {
      // 判定（须在 restoreToBaseline 前调用）：仅 patched 态返回活跃备份 index 绝对路径。
      const active = findActiveBackup(userDataDir, gamePath)
      if (!active) return null
      const currentSha = await currentIndexSha(gamePath)
      const state = deriveState(active.meta, currentSha)
      return baselineIndexFileFor(state, active.dir)
    },
    async buildL10nPlan(toggles: L10nToggles, indexFile: string | null): Promise<PatchPlan> {
      // 若开启物价注入且本地缓存缺失（如版本升级刚失效、后台同步尚在途中），先复用单飞同步等待最新物价再生成补丁。
      if (toggles.priceInject && !readPricesCache()) {
        await pricesSync.syncAll().catch(() => null)
      }
      return generatePlan(toggles, makeL10nIo(gamePath, workDir, indexFile))
    },
    async anyAtlas(config: AtlasMarksConfig | null): Promise<boolean> {
      if (!config) return false
      atlasData ??= await readAtlasMarksData()
      return anyAtlasMarks(atlasData.affixes, config)
    },
    async buildAtlasPlan(config: AtlasMarksConfig, indexFile: string | null, overlay?: PatchPlan) {
      atlasData ??= await readAtlasMarksData()
      const settings = loadSettings()
      const result = await buildAtlasPlan(config, atlasData, settings.clientLang, {
        renderRecruitNames,
        recruitCells: async (ids, minTier) => {
          const nodes = Object.values(loadAtlasGraphCache(userDataDir).nodes)
          return selectRecruitCells(nodes, await withGameDb(loadAtlasNavCatalog), ids, settings.displayLang, minTier)
        },
        mechanicCells: async (filters, excludeAreas) => {
          const nodes = Object.values(loadAtlasGraphCache(userDataDir).nodes)
          return selectMechanicCells(nodes, filters, settings.displayLang, excludeAreas)
        },
        extract: (paths) => extractMapped(root, join(workDir, 'atlas-raw'), paths, indexFile ?? undefined),
        readFile: (f) => readFileSync(f),
        writeTemp: (name, data) => {
          const file = join(workDir, `atlas_${name.replace(/[\/:*?"<>|]/g, '_')}`)
          writeFileSync(file, data)
          return file
        },
        datSchema: loadDatSchema(),
        overlay
      })
      recruitKeys = result.recruitKeys
      mechanicKeys = result.mechanicKeys
      remnantIconsBuilt = !!result.remnantIconsBuilt
      return result
    },
    async buildFxPlan(
      categories: FxCategory[],
      skillDirs: string[],
      skillDims: Record<string, FxDim[]>,
      indexFile: string | null
    ): Promise<PatchPlan> {
      const res = await buildFxPlan({
        bundles2Dir: root,
        categories,
        skillDirs,
        skillDims,
        workDir,
        indexFile: indexFile ?? undefined,
        // fx 变换增量进度 → transform 阶段增量推送（plan → index.ts → renderer）。
        onProgress: (done, total) => push({ stage: 'transform', done, total }),
        listCache: { indexSha: await currentIndexSha(gamePath), userDataDir }
      })
      return res.plan
    },
    async buildQolPlan(
      toggles: L10nToggles,
      indexFile: string | null,
      overlay: PatchPlan
    ): Promise<PatchPlan> {
      // list 走按 index sha 的缓存（与 fx/l10n 同源）；extract 从基线 index 提原始字节。
      const indexSha = await currentIndexSha(gamePath)
      const io: QolPlanIO = {
        list: async (filters) =>
          (await cachedList(root, filters, indexSha, userDataDir)).map((f) => f.path),
        extract: (paths) => extractMapped(root, join(workDir, 'qol-raw'), paths, indexFile ?? undefined),
        readFile: (f) => readFileSync(f),
        writeTemp: (name, data) => {
          const file = join(workDir, `qol_${name.replace(/[\\/:*?"<>|]/g, '_')}`)
          writeFileSync(file, data)
          return file
        }
      }
      return buildQolPlan(
        {
          minimapReveal: !!toggles.minimapReveal,
          atlasReveal: !!toggles.atlasReveal,
          viewDistance: toggles.viewDistance ?? 1,
          cxTabIcons: !!toggles.cxTabIcons,
          cxGamepad: !!toggles.cxTabIcons && readCxGamepadMode(),
          campaignRewards: !!toggles.campaignRewards,
          minimapIconsBoost: !!toggles.minimapIconsBoost,
          fontReplace: toggles.fontReplace,
          clientLang: loadSettings().clientLang,
          overlay,
          datSchema: loadDatSchema(),
          // 清场变换增量进度 → transform 阶段增量推送。
          onProgress: (done, total) => push({ stage: 'transform', done, total })
        },
        io
      )
    },
    async writePlan(plan: PatchPlan): Promise<number> {
      let totalReplaced = 0
      const hasMain = plan.replacements.length > 0 || (plan.additions?.length ?? 0) > 0
      if (hasMain) {
        const res = await sidecarApply(root, plan)
        if (!res.ok) throw new Error(`写回失败：${res.failures.map((f) => f.error).join('; ')}`)
        // ggpk 模式回传还原元数据，暂存供 stampPatched 归档（loose 模式为 undefined）。
        lastGgpkMeta = res.ggpkMeta
        totalReplaced += res.replaced
      }
      if (storage.kind === 'loose') {
        for (const aux of plan.auxIndexes ?? []) {
          if (aux.replacements.length === 0 && (aux.additions?.length ?? 0) === 0) continue
          const auxIdxPath = join(root, aux.indexName)
          if (!existsSync(auxIdxPath)) continue
          const auxRes = await sidecarApply(
            root,
            {
              replacements: aux.replacements,
              additions: aux.additions,
              bundleName: aux.bundleName
            },
            auxIdxPath
          )
          if (!auxRes.ok) {
            throw new Error(`副索引 ${aux.indexName} 写回失败：${auxRes.failures.map((f) => f.error).join('; ')}`)
          }
          totalReplaced += auxRes.replaced
        }
      }
      return totalReplaced
    },
    async createBackup(paths, bundleName) {
      const { dir } = await fsCreateBackup(userDataDir, gamePath, paths, bundleName)
      lastBackupDir = dir
    },
    async stampPatched() {
      // 优先用本次 createBackup 返回的目录（确定无歧义）；无值（异常路径）回退 findActiveBackup。
      const dir = lastBackupDir ?? findActiveBackup(userDataDir, gamePath)?.dir
      if (!dir) return
      await stampPatchedHash(dir, gamePath, lastGgpkMeta)
      // 写回成功后清掉本游戏目录下其他版本的旧备份（只留本次基线；清理失败不影响应用结果）
      try {
        pruneStaleBackups(userDataDir, gamePath, dir)
      } catch (e) {
        console.error('[gamefiles] 清理旧备份失败：', e)
      }
    },
    getAppliedOptions(): EffectiveOptions {
      const s = loadSettings()
      return {
        l10n: s.appliedL10n ?? { priceInject: false },
        atlas: s.appliedAtlasMarks ? normalizeAtlasMarks(s.appliedAtlasMarks) : null,
        fx: (s.appliedFx?.categories ?? []) as FxCategory[],
        skillDirs: s.appliedFxSkills ?? [],
        skillDims: s.appliedFxSkillDims ?? {}
      }
    },
    persistApplied(effective: EffectiveOptions) {
      // 记录「上次实际应用」的组合开关，与 UI 编辑态（l10nOptions/fxOptions/fxSkills）分离。
      saveSettings({
        ...loadSettings(),
        appliedL10n: effective.l10n,
        appliedAtlasMarks: effective.atlas ?? undefined,
        // anyDomain 判定时已读入 atlasData，这里记下本次实际写入的内容
        appliedAtlasSnapshot: effective.atlas && atlasData
          ? {
              ...atlasSnapshot(atlasData, effective.atlas, remnantIconsBuilt),
              recruitKeys,
              ...(mechanicKeys !== undefined ? { mechanicKeys } : {})
            }
          : undefined,
        appliedFx: { categories: effective.fx },
        appliedFxSkills: effective.skillDirs,
        appliedFxSkillDims: effective.skillDims,
        appliedPatchAt: new Date().toISOString()
      })
    },
    clearApplied() {
      // 还原后清空「上次实际应用」记录（两页补丁均已撤销）。
      const s = loadSettings()
      delete s.appliedL10n
      delete s.appliedAtlasMarks
      delete s.appliedAtlasSnapshot
      delete s.appliedFx
      delete s.appliedFxSkills
      delete s.appliedFxSkillDims
      saveSettings(s)
    },
    onProgress: push
  }
}

/**
 * apply/restore 互斥单飞：两者都直接改写游戏安装目录（备份→写回 _.index.bin），
 * 并发交错会导致写回互相覆盖甚至索引损坏，进行中一律拒绝新请求。
 * 结束后清理本次编排的临时工作目录（提取/变换产物可达数万文件）。
 */
let patchOpInFlight = false
async function runPatchOp(
  op: (deps: ApplyDeps) => Promise<GamePatchResult>,
  sender: WebContents | null
): Promise<GamePatchResult> {
  if (patchOpInFlight) {
    return { ok: false, errorCode: 'op-in-flight', errorMessage: '已有补丁操作进行中，请等待其完成' }
  }
  patchOpInFlight = true
  let deps: ApplyDeps | undefined
  try {
    deps = makeDeps(sender)
    return await op(deps)
  } finally {
    patchOpInFlight = false
    if (deps?.workDir) rmSync(deps.workDir, { recursive: true, force: true })
  }
}

/** 注册游戏文件补丁 IPC。 */
export function registerGamefilesIpc(): void {
  ipcMain.handle(IPC.gamefilesStatus, (): Promise<GamePatchStatus> => buildStatus())

  ipcMain.handle(IPC.gamefilesFxSkills, (): Promise<FxSkillEntry[]> => readFxSkills())

  ipcMain.handle(IPC.gamefilesFxDims, (): FxDimsResult => readFxDims())

  ipcMain.handle(IPC.gamefilesFxDimsSync, (): Promise<FxDimsSyncResult> => syncFxDims())

  ipcMain.handle(IPC.gamefilesFxGemDetails, (): Promise<FxGemDetails> => readFxGemDetails())

  ipcMain.handle(IPC.gamefilesItemDetails, (): Promise<ItemDetails> => readItemDetails())

  ipcMain.handle(IPC.gamefilesUniqueDetails, (): Promise<UniqueEntries> => readUniqueEntries())

  ipcMain.handle(
    IPC.gamefilesApply,
    async (e, req: ApplyRequest): Promise<GamePatchResult> => {
      const res = await runPatchOp((deps) => applyPatches(req, deps), e.sender)
      // 记操作日志（前置拒绝 buildOpEntry 返回 null 不记）；日志失败不影响操作结果。
      try {
        appendOpLog(app.getPath('userData'), buildOpEntry('apply', res, new Date().toISOString(), req.domain))
      } catch (err) {
        console.error('[gamefiles] 写操作日志失败：', err)
      }
      return res
    }
  )

  ipcMain.handle(IPC.gamefilesRestore, async (e, domain?: RestoreDomain): Promise<GamePatchResult> => {
    const res = await runPatchOp((deps) => restorePatches(deps, domain), e.sender)
    try {
      appendOpLog(app.getPath('userData'), buildOpEntry('restore', res, new Date().toISOString(), domain))
    } catch (err) {
      console.error('[gamefiles] 写操作日志失败：', err)
    }
    return res
  })
}
