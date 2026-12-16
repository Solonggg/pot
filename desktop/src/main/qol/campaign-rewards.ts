/**
 * 战役世界地图「永久奖励标记」补丁（A 方案：仅标记永久角色奖励，不标记非永久支线）。
 *
 * 写入目标（客户端语言对应表，英文客户端直写基准表）：
 *   1. data/balance/<lang>/worldareas.datc64（Name@8）：
 *      仅对 1–6 章含永久角色奖励的 25 个区域节点名追加琥珀金标 `<rgb(245,197,66)>{★+30精魂}`，
 *      传送点打开世界地图悬浮节点、传送列表与右上角区域栏立即可见；
 *      若已开启「异界地图标记」（atlas plan 也改写 worldareas），由 qol/plan.ts 经 overlay 复合输入，互不覆盖。
 *   2. data/balance/<lang>/mappins.datc64（Name@40, FlavourText@48）：
 *      - 未完成子图钉：标题追加金标 + 说明末尾追加 `<rgb(245,197,66)>{★ 永久獎勵：…}`（开荒进图前即可看到具体奖励）；
 *      - 已完成子图钉：若原说明缺少 `<white>{...}` 奖励行（如 1.0.0 繁中 2–3 章缺译），自动补全。
 *
 * author: wangjie
 */
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
import { CAMPAIGN_PERMANENT_REWARDS, type CampaignRewardSpec } from '@shared/campaign-rewards'
import { parseDat, readCellString, rewriteCells, type CellEdit, type StringColumn } from '../l10n/datc64'
import { assertDatTableCanary, schemaColOffset } from '../l10n/dat-schema'

/** 琥珀金 RGB（对齐 PoE2 暗金/任务高光色，游戏内 `<rgb(R,G,B)>{...}` 语法已由 atlas/maps.ts 实测验证）。 */
export const CAMPAIGN_REWARD_RGB = '245,197,66'

export const WA_EN_PATH = 'data/balance/worldareas.datc64'
export const MAPPINS_EN_PATH = 'data/balance/mappins.datc64'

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
 *   - 未完成子图钉：名称追加金标 + 说明追加永久奖励行；
 *   - 已完成子图钉：若原说明缺少 `<white>{...}` 奖励描述（修复繁中缺译），追加 `<white>{...}`。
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

  const en = parseDat(pinsEnBuf)
  const loc = parseDat(pinsLocBuf)
  if (schema) {
    assertDatTableCanary('MapPins', en, schema)
    if (pinsLocBuf !== pinsEnBuf) assertDatTableCanary('MapPins', loc, schema)
  }
  if (en.rowCount !== loc.rowCount) {
    throw new Error(`世界地图永久奖励：mappins 语言表行数 ${loc.rowCount} 与基准表 ${en.rowCount} 不一致，可能版本未适配`)
  }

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
    }
  }
  return edits.length ? rewriteCells(loc, edits) : null
}
