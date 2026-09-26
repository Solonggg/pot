/**
 * 异界标记补丁计划：词缀高亮（改 tablet / map 描述文件）+ 岛屿传言注释（改 endgamemaps）→ PatchPlan。
 * 与物价注入、去迷雾等其他域的改动不重叠，由 gamefiles/apply 合并后一次写回。
 * author: wangjie
 */
import type { AtlasMarksConfig, AtlasMarksData } from '@shared/atlas-marks'
import { resolveMarks, rumourEnabled } from '@shared/atlas-marks'
import type { PatchPlan, Replacement } from '../gamefiles/types'
import { decodeCsd, encodeCsd } from '../l10n/csd'
import { buildMarkedCsd, markStyleFor } from './marks-csd'
import { injectRumours, rumourTablePaths } from './rumours'

/** 描述文件路径（index 内小写）。 */
export const CSD_PATHS = {
  tablet: 'data/statdescriptions/tablet_stat_descriptions.csd',
  map: 'data/statdescriptions/map_stat_descriptions.csd',
  global: 'data/statdescriptions/stat_descriptions.csd'
} as const

export interface AtlasPlanIO {
  /** 把 index 内多路径提取到临时目录，返回 { path → 磁盘绝对路径 }（缺失的路径不在结果里）。 */
  extract(paths: string[]): Promise<Record<string, string>>
  readFile(file: string): Buffer
  writeTemp(name: string, data: Buffer): string
}

export interface AtlasPlanResult {
  plan: PatchPlan
  /** 非致命提示（如传言列偏移校验失败而跳过）。 */
  warnings: string[]
}

export async function buildAtlasPlan(
  config: AtlasMarksConfig,
  data: AtlasMarksData,
  clientLang: string,
  io: AtlasPlanIO
): Promise<AtlasPlanResult> {
  const replacements: Replacement[] = []
  const warnings: string[] = []
  const marks = resolveMarks(data.affixes, config)
  const doRumours = rumourEnabled(config) && data.rumours.length > 0
  if (marks.length === 0 && !doRumours) return { plan: { replacements }, warnings }

  const rt = rumourTablePaths(clientLang)
  const paths: string[] = []
  if (marks.length) paths.push(CSD_PATHS.tablet, CSD_PATHS.map, CSD_PATHS.global)
  if (doRumours) paths.push(rt.egmLoc, rt.waEn, rt.waLoc)
  const extracted = await io.extract([...new Set(paths)])

  if (marks.length) {
    const read = (p: string): { text: string; hadBom: boolean } => {
      if (!extracted[p]) throw new Error(`异界标记：游戏文件缺失 ${p}`)
      return decodeCsd(io.readFile(extracted[p]))
    }
    const tablet = read(CSD_PATHS.tablet)
    const map = read(CSD_PATHS.map)
    const global = read(CSD_PATHS.global)
    const out = buildMarkedCsd(
      { tablet: tablet.text, map: map.text, global: global.text },
      marks,
      markStyleFor(clientLang, config.style.withLabel)
    )
    if (out.tablet !== null) {
      replacements.push({
        path: CSD_PATHS.tablet,
        srcFile: io.writeTemp('tablet_stat_descriptions.csd', encodeCsd(out.tablet, tablet.hadBom))
      })
    }
    if (out.map !== null) {
      replacements.push({
        path: CSD_PATHS.map,
        srcFile: io.writeTemp('map_stat_descriptions.csd', encodeCsd(out.map, map.hadBom))
      })
    }
    if (out.missing.length) {
      warnings.push(`异界标记：${out.missing.length} 条词缀在描述文件里找不到（${out.missing.map((m) => m.statId).join(', ')}）`)
    }
  }

  if (doRumours) {
    try {
      for (const p of [rt.egmLoc, rt.waEn, rt.waLoc]) {
        if (!extracted[p]) throw new Error(`游戏文件缺失 ${p}`)
      }
      const buf = injectRumours(
        io.readFile(extracted[rt.egmLoc]),
        io.readFile(extracted[rt.waEn]),
        io.readFile(extracted[rt.waLoc]),
        data.rumours,
        config
      )
      if (buf) replacements.push({ path: rt.egmLoc, srcFile: io.writeTemp('endgamemaps.datc64', buf) })
    } catch (e) {
      warnings.push(`已跳过岛屿传言注释：${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return { plan: { replacements }, warnings }
}
