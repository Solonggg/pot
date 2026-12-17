/**
 * 战役世界地图「永久奖励标记」补丁（A1 方案 · 无需悬停直显锻金角标 + 悬浮说明补全）。
 *
 * 写入内容：
 *   1. 世界地图直显 108×108 BC7 图标（PatchPlan.additions）：
 *      写入既有目录 `art/textures/interface/2d/2dart/uiimages/ingame/worldmap/potreward_<key>(_done).dds(.header)`：
 *      - 未获得：14 类统一采用「锻金单一配色」（#F5C542 金框 + 黑曜石底 + 大字奖励名，如 `+2 天賦`/`+30 精魂`/`+10% 冰抗`），
 *        传送点打开世界地图后直接显示在对应点位，无需点击或悬停；
 *      - 已获得（Done / Slain / Active）：统一降权为暗灰 + `✓`，立刻与未获得金标拉开视觉层次；
 *      - 非永久支线头目保持原版骷髅图标不变。
 *   2. data/balance/mappins.datc64 与 data/balance/<lang>/mappins.datc64：
 *      - 改写 `WorldMapIcon@124` 指向 `PotReward_<key>` / `PotReward_<key>_done`（基准表与语言表双写，确保引擎命中）；
 *      - 保留语言表 `Name@40` 金标 + `FlavourText@48` 永久奖励说明行（并修复繁中 2–3 章已完成缺译）。
 *   3. data/balance/<lang>/worldareas.datc64（Name@8）：
 *      仅对 1–6 章含永久奖励的 25 个区域节点名追加金标 `<rgb(245,197,66)>{★...}`（与异界标记 overlay 复合互不覆盖）。
 *
 * author: wangjie
 */
import { existsSync, readFileSync } from 'fs'
import { join, resolve } from 'path'
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
import {
  CAMPAIGN_PERMANENT_REWARDS,
  type CampaignRewardBadgeKey,
  type CampaignRewardSpec
} from '@shared/campaign-rewards'
import { parseDat, readCellString, rewriteCells, type CellEdit, type StringColumn } from '../l10n/datc64'
import { assertDatTableCanary, schemaColOffset } from '../l10n/dat-schema'
import { decodePngRgba, encodePoe2WorldMapDds } from './dds-bc7'

/** 琥珀金 RGB（对齐 PoE2 暗金/任务高光色，游戏内 `<rgb(R,G,B)>{...}` 语法已由 atlas/maps.ts 实测验证）。 */
export const CAMPAIGN_REWARD_RGB = '245,197,66'

export const WA_EN_PATH = 'data/balance/worldareas.datc64'
export const MAPPINS_EN_PATH = 'data/balance/mappins.datc64'

/** PoE2 世界地图 2D 图标既有目录（新增文件直接落在此既有目录，不建新子目录以保证 bundle 路径树完全兼容）。 */
export const WORLDMAP_ICON_DIR = 'art/textures/interface/2d/2dart/uiimages/ingame/worldmap'

export type RewardLangKey = 'tw' | 'cn' | 'en'

/** 客户端语言 → 奖励文案语言键。 */
export function rewardLangForClient(clientLang = 'traditional chinese'): RewardLangKey {
  const lang = clientLang.trim().toLowerCase()
  if (lang === 'english') return 'en'
  if (lang === 'tencent' || lang === 'simplified chinese') return 'cn'
  return 'tw'
}

/** 客户端语言对应的 worldareas / mappins 路径（英文客户端即基准表）。 */
export function campaignRewardPaths(clientLang = 'traditional chinese'): {
  waEn: string
  waLoc: string
  pinsEn: string
  pinsLoc: string
} {
  const lang = clientLang.trim().toLowerCase()
  const loc = (table: string): string =>
    !lang || lang === 'english' ? `data/balance/${table}.datc64` : `data/balance/${lang}/${table}.datc64`
  return {
    waEn: WA_EN_PATH,
    waLoc: loc('worldareas'),
    pinsEn: MAPPINS_EN_PATH,
    pinsLoc: loc('mappins')
  }
}

/** 写入 mappins.datc64@124 的图标逻辑名（引擎转小写并拼接 .dds/.dds.header）。 */
export function worldMapBadgeIconName(badgeKey: CampaignRewardBadgeKey, done: boolean): string {
  return done ? `PotReward_${badgeKey}_done` : `PotReward_${badgeKey}`
}

/** 对应 bundle 内的 .dds 与 .dds.header 完整小写虚拟路径。 */
export function worldMapBadgePaths(
  badgeKey: CampaignRewardBadgeKey,
  done: boolean
): { ddsPath: string; headerPath: string } {
  const stem = worldMapBadgeIconName(badgeKey, done).toLowerCase()
  return {
    ddsPath: `${WORLDMAP_ICON_DIR}/${stem}.dds`,
    headerPath: `${WORLDMAP_ICON_DIR}/${stem}.dds.header`
  }
}

/** 格式化金标后缀，如 ` <rgb(245,197,66)>{★+30精魂}`。 */
export function formatRewardTag(tag: string): string {
  return ` <rgb(${CAMPAIGN_REWARD_RGB})>{★${tag}}`
}

/** 格式化子图钉永久奖励说明行。 */
export function formatRewardDetailLine(detail: string, lang: RewardLangKey): string {
  const prefix = lang === 'en' ? '★ Permanent: ' : lang === 'cn' ? '★ 永久奖励：' : '★ 永久獎勵：'
  return `<rgb(${CAMPAIGN_REWARD_RGB})>{${prefix}${detail}}`
}

/** 幂等判定：单元格是否已经包含本补丁的金标 RGB。 */
function alreadyMarked(text: string): boolean {
  return text.includes(`<rgb(${CAMPAIGN_REWARD_RGB})>{★`)
}

/** 解析随包世界地图角标 PNG 目录（兼容 Electron 打包态、开发态与 vitest 测试态）。 */
export function resolveWorldMapBadgeRoot(): string | null {
  const candidates: string[] = []
  if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
    candidates.push(join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'qol', 'worldmap-badges'))
    candidates.push(join(process.resourcesPath, 'resources', 'qol', 'worldmap-badges'))
  }
  candidates.push(resolve(__dirname, '../../../resources/qol/worldmap-badges'))
  candidates.push(resolve(process.cwd(), 'resources/qol/worldmap-badges'))
  candidates.push(resolve(process.cwd(), 'desktop/resources/qol/worldmap-badges'))
  for (const dir of candidates) {
    if (existsSync(dir)) return dir
  }
  return null
}

const badgeAdditionsCache = new Map<string, Array<{ path: string; data: Buffer }>>()

/**
 * 构建当前语言对应的全部世界地图永久奖励 BC7 贴图新增项（14 类 × 未获得/已获得 × (.dds + .dds.header) = 56 文件）。
 */
export function buildCampaignRewardBadgeAdditions(
  clientLang = 'traditional chinese',
  specs: readonly CampaignRewardSpec[] = CAMPAIGN_PERMANENT_REWARDS,
  badgeRoot?: string | null
): Array<{ path: string; data: Buffer }> {
  const root = badgeRoot ?? resolveWorldMapBadgeRoot()
  if (!root) {
    throw new Error('世界地图永久奖励：缺少内置图标资源目录 resources/qol/worldmap-badges，请重新安装或构建应用')
  }
  const lang = rewardLangForClient(clientLang)
  const keys = [...new Set(specs.map((s) => s.badgeKey))]
  const cacheKey = `${root}|${lang}|${keys.join(',')}`
  const cached = badgeAdditionsCache.get(cacheKey)
  if (cached) return cached

  const langDir = join(root, lang)
  const out: Array<{ path: string; data: Buffer }> = []

  for (const key of keys) {
    for (const done of [false, true] as const) {
      const pngFile = join(langDir, done ? `${key}_done.png` : `${key}.png`)
      if (!existsSync(pngFile)) {
        throw new Error(`世界地图永久奖励：缺少图标资源 ${pngFile}`)
      }
      const img = decodePngRgba(readFileSync(pngFile))
      const { dds, header } = encodePoe2WorldMapDds(img)
      const { ddsPath, headerPath } = worldMapBadgePaths(key, done)
      out.push({ path: ddsPath, data: dds })
      out.push({ path: headerPath, data: header })
    }
  }
  badgeAdditionsCache.set(cacheKey, out)
  return out
}

/**
 * 改写客户端语言版 worldareas.datc64：仅给含永久奖励的战役区域节点名追加金标。
 * @returns 改写后的字节；若无任何行命中或已全部标记则返回 null。
 */
export function injectCampaignWorldAreas(
  waEnBuf: Buffer,
  waLocBuf: Buffer,
  clientLang = 'traditional chinese',
  specs: readonly CampaignRewardSpec[] = CAMPAIGN_PERMANENT_REWARDS,
  schema?: DatSchemaFile | null
): Buffer | null {
  const colId: StringColumn = { name: 'Id', offset: schemaColOffset('WorldAreas', 'Id', 0, schema) }
  const colName: StringColumn = {
    name: 'Name',
    offset: schemaColOffset('WorldAreas', 'Name', 8, schema),
    localized: true
  }
  const en = parseDat(waEnBuf)
  const loc = parseDat(waLocBuf)
  if (schema) {
    assertDatTableCanary('WorldAreas', en, schema)
    if (waLocBuf !== waEnBuf) assertDatTableCanary('WorldAreas', loc, schema)
  }
  if (en.rowCount !== loc.rowCount) {
    throw new Error(`世界地图永久奖励：worldareas 语言表行数 ${loc.rowCount} 与基准表 ${en.rowCount} 不一致，可能版本未适配`)
  }

  const lang = rewardLangForClient(clientLang)
  const areaTagMap = new Map<string, string>()
  for (const spec of specs) {
    for (const id of spec.areaIds) {
      if (!areaTagMap.has(id)) areaTagMap.set(id, spec.tag[lang])
    }
  }

  const edits: CellEdit[] = []
  for (let row = 0; row < en.rowCount; row++) {
    const id = readCellString(en, row, colId)
    const tag = areaTagMap.get(id)
    if (!tag) continue
    const cur = readCellString(loc, row, colName)
    if (!cur || alreadyMarked(cur)) continue
    edits.push({ row, col: colName, newValue: `${cur}${formatRewardTag(tag)}` })
  }
  return edits.length ? rewriteCells(loc, edits) : null
}

/**
 * 改写客户端语言版 mappins.datc64：
 *   - `WorldMapIcon@124`：未完成切亮金角标 `PotReward_<key>`，已完成切暗灰角标 `PotReward_<key>_done`（打开世界地图即直显）；
 *   - `Name@40` + `FlavourText@48`：未完成追加金标与永久奖励行；已完成缺 `<white>{...}` 时补全。
 */
export function injectCampaignMapPins(
  pinsEnBuf: Buffer,
  pinsLocBuf: Buffer,
  clientLang = 'traditional chinese',
  specs: readonly CampaignRewardSpec[] = CAMPAIGN_PERMANENT_REWARDS,
  schema?: DatSchemaFile | null
): Buffer | null {
  const colId: StringColumn = { name: 'Id', offset: schemaColOffset('MapPins', 'Id', 0, schema) }
  const colName: StringColumn = {
    name: 'Name',
    offset: schemaColOffset('MapPins', 'Name', 40, schema),
    localized: true
  }
  const colDesc: StringColumn = {
    name: 'FlavourText',
    offset: schemaColOffset('MapPins', 'FlavourText', 48, schema),
    localized: true
  }
  const colIcon: StringColumn = {
    name: 'WorldMapIcon',
    offset: schemaColOffset('MapPins', 'WorldMapIcon', 124, schema)
  }

  const en = parseDat(pinsEnBuf)
  const loc = parseDat(pinsLocBuf)
  if (schema) {
    assertDatTableCanary('MapPins', en, schema)
    if (pinsLocBuf !== pinsEnBuf) assertDatTableCanary('MapPins', loc, schema)
  }
  if (en.rowCount !== loc.rowCount) {
    throw new Error(`世界地图永久奖励：mappins 语言表行数 ${loc.rowCount} 与基准表 ${en.rowCount} 不一致，可能版本未适配`)
  }

  const hasIconCol = loc.rowLen >= colIcon.offset + 8 && en.rowLen >= colIcon.offset + 8
  const lang = rewardLangForClient(clientLang)
  const uncompleted = new Map<string, CampaignRewardSpec>()
  const completed = new Map<string, CampaignRewardSpec>()
  for (const spec of specs) {
    for (const id of spec.uncompletedPinIds) uncompleted.set(id, spec)
    for (const id of spec.completedPinIds) completed.set(id, spec)
  }

  const edits: CellEdit[] = []
  for (let row = 0; row < en.rowCount; row++) {
    const id = readCellString(en, row, colId)
    const specUn = uncompleted.get(id)
    if (specUn) {
      const name = readCellString(loc, row, colName)
      if (name && !alreadyMarked(name)) {
        edits.push({ row, col: colName, newValue: `${name}${formatRewardTag(specUn.tag[lang])}` })
      }
      const desc = readCellString(loc, row, colDesc)
      if (!alreadyMarked(desc)) {
        const line = formatRewardDetailLine(specUn.detail[lang], lang)
        const nextDesc = desc ? `${desc}\r\n\r\n${line}` : line
        edits.push({ row, col: colDesc, newValue: nextDesc })
      }
      if (hasIconCol) {
        const targetIcon = worldMapBadgeIconName(specUn.badgeKey, false)
        if (readCellString(loc, row, colIcon) !== targetIcon) {
          edits.push({ row, col: colIcon, newValue: targetIcon })
        }
      }
      continue
    }

    const specDone = completed.get(id)
    if (specDone) {
      const desc = readCellString(loc, row, colDesc)
      if (!desc.includes('<white>{') && !alreadyMarked(desc)) {
        const fallback = `<white>{${specDone.detail[lang]}}`
        const nextDesc = desc ? `${desc}  ${fallback}` : fallback
        edits.push({ row, col: colDesc, newValue: nextDesc })
      }
      if (hasIconCol) {
        const targetIcon = worldMapBadgeIconName(specDone.badgeKey, true)
        if (readCellString(loc, row, colIcon) !== targetIcon) {
          edits.push({ row, col: colIcon, newValue: targetIcon })
        }
      }
    }
  }
  return edits.length ? rewriteCells(loc, edits) : null
}

/**
 * 同步改写英文基准表 `data/balance/mappins.datc64` 的 `WorldMapIcon@124`：
 * 非英文客户端下部分引擎路径从基准表读取非本地化资源字段，双写保证 100% 生效且不改英文文案。
 */
export function injectCampaignMapPinsBase(
  pinsEnBuf: Buffer,
  specs: readonly CampaignRewardSpec[] = CAMPAIGN_PERMANENT_REWARDS,
  schema?: DatSchemaFile | null
): Buffer | null {
  const colId: StringColumn = { name: 'Id', offset: schemaColOffset('MapPins', 'Id', 0, schema) }
  const colIcon: StringColumn = {
    name: 'WorldMapIcon',
    offset: schemaColOffset('MapPins', 'WorldMapIcon', 124, schema)
  }
  const en = parseDat(pinsEnBuf)
  if (schema) assertDatTableCanary('MapPins', en, schema)
  if (en.rowLen < colIcon.offset + 8) return null

  const uncompleted = new Map<string, CampaignRewardSpec>()
  const completed = new Map<string, CampaignRewardSpec>()
  for (const spec of specs) {
    for (const id of spec.uncompletedPinIds) uncompleted.set(id, spec)
    for (const id of spec.completedPinIds) completed.set(id, spec)
  }

  const edits: CellEdit[] = []
  for (let row = 0; row < en.rowCount; row++) {
    const id = readCellString(en, row, colId)
    const specUn = uncompleted.get(id)
    if (specUn) {
      const targetIcon = worldMapBadgeIconName(specUn.badgeKey, false)
      if (readCellString(en, row, colIcon) !== targetIcon) {
        edits.push({ row, col: colIcon, newValue: targetIcon })
      }
      continue
    }
    const specDone = completed.get(id)
    if (specDone) {
      const targetIcon = worldMapBadgeIconName(specDone.badgeKey, true)
      if (readCellString(en, row, colIcon) !== targetIcon) {
        edits.push({ row, col: colIcon, newValue: targetIcon })
      }
    }
  }
  return edits.length ? rewriteCells(en, edits) : null
}
