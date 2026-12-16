/**
 * 异界标记补丁计划：词缀高亮（改 tablet / map 描述文件）+ 岛屿传言注释（改 endgamemaps）
 * + 重点地图（光柱图钉、地图名与备注）→ PatchPlan。
 * 与物价注入、去迷雾等其他域的改动不重叠，由 gamefiles/apply 合并后一次写回。
 * author: wangjie
 */
import type { AtlasMarksConfig, AtlasMarksData } from '@shared/atlas-marks'
import { mapMarksEnabled, resolveMarks, rumourEnabled } from '@shared/atlas-marks'
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
import type { PatchPlan, Replacement } from '../gamefiles/types'
import { decodeCsd, encodeCsd } from '../l10n/csd'
import { buildMarkedCsd, markStyleFor } from './marks-csd'
import { beaconAoSources, beaconSourcePins, buildBeaconPins, clearLeaguePins, mapTablePaths, markAreaNames, markEndgameMaps } from './maps'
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
  /** 可选运行时 dat-schema（提供时在改写 .datc64 前做金丝雀校验）。 */
  datSchema?: DatSchemaFile | null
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
  const additions: Replacement[] = []
  const warnings: string[] = []
  const marks = resolveMarks(data.affixes, config)
  const doRumours = rumourEnabled(config) && data.rumours.length > 0
  const doMaps = mapMarksEnabled(config)
  if (marks.length === 0 && !doRumours && !doMaps) return { plan: { replacements, additions }, warnings }

  const rt = rumourTablePaths(clientLang)
  const mt = mapTablePaths(clientLang)
  const paths: string[] = []
  if (marks.length) paths.push(CSD_PATHS.tablet, CSD_PATHS.map, CSD_PATHS.global)
  if (doRumours) paths.push(rt.egmLoc, rt.waEn, rt.waLoc)
  if (doMaps) paths.push(mt.egmEn, mt.egmLoc, mt.waEn, mt.waLoc, mt.pins, mt.misc, mt.atlas)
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

  // 语言版 endgamemaps 由传言注释和重点地图先后改写，最后一次写出
  let egmLoc: Buffer | null = null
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
        config,
        io.datSchema
      )
      if (buf) egmLoc = buf
    } catch (e) {
      warnings.push(`已跳过岛屿传言注释：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  if (doMaps) {
    try {
      const read = (p: string): Buffer => {
        if (!extracted[p]) throw new Error(`游戏文件缺失 ${p}`)
        return io.readFile(extracted[p])
      }
      const waEn = read(mt.waEn)
      let pinRows = new Map<number, number>()
      const sources = beaconSourcePins(read(mt.egmEn), waEn, read(mt.pins), config.maps, io.datSchema)
      if (sources.length) {
        // 光柱图钉的模板 .ao 要看重点地图原来用哪种图钉，第二次提取
        const aos = await io.extract(beaconAoSources(read(mt.pins), read(mt.misc), sources, io.datSchema))
        const readAo = (p: string): Buffer => {
          if (!aos[p]) throw new Error(`游戏文件缺失 ${p}`)
          return io.readFile(aos[p])
        }
        const pin = buildBeaconPins(read(mt.pins), read(mt.misc), sources, readAo, io.datSchema)
        pinRows = pin.rows
        replacements.push({ path: mt.pins, srcFile: io.writeTemp('endgamemappins.datc64', pin.pins) })
        replacements.push({ path: mt.misc, srcFile: io.writeTemp('miscanimated.datc64', pin.misc) })
        for (const x of pin.additions) {
          additions.push({ path: x.path, srcFile: io.writeTemp(x.path.split('/').pop() ?? 'pin.ao', x.data) })
        }
        // 玩法区域的格子退回地图自己的图钉，光柱在这些区域也生效
        const atlas = clearLeaguePins(read(mt.atlas), read(mt.pins), io.datSchema)
        if (atlas) replacements.push({ path: mt.atlas, srcFile: io.writeTemp('endgamemapatlas.datc64', atlas) })
      }
      egmLoc = markEndgameMaps(egmLoc ?? read(mt.egmLoc), waEn, config.maps, pinRows, io.datSchema) ?? egmLoc
      // 非英文客户端：英文基准表也换图钉
      if (mt.egmEn !== mt.egmLoc && pinRows.size) {
        const en = markEndgameMaps(read(mt.egmEn), waEn, config.maps, pinRows, io.datSchema)
        if (en) replacements.push({ path: mt.egmEn, srcFile: io.writeTemp('endgamemaps_en.datc64', en) })
      }
      const names = markAreaNames(read(mt.waLoc), waEn, config.maps, io.datSchema)
      if (names) replacements.push({ path: mt.waLoc, srcFile: io.writeTemp('worldareas.datc64', names) })
    } catch (e) {
      warnings.push(`已跳过重点地图：${e instanceof Error ? e.message : String(e)}`)
    }
  }
  if (egmLoc) replacements.push({ path: rt.egmLoc, srcFile: io.writeTemp('endgamemaps.datc64', egmLoc) })
  return { plan: { replacements, additions }, warnings }
}
