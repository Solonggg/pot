/**
 * 异界标记补丁计划：
 *   - 换界石/碑牌词缀高亮（tablet / map 描述文件）
 *   - 探险岛屿传言注释 + 岛屿专属特性（endgamemaps）
 *   - 关键词地图（C 档光柱和地图名）
 *   - 探险纯原生效率套件：
 *       1. 石碑词缀防翻车/高收益 + 方案 1 符文行直接内联中文大白话效果（expedition_relic*_stat_descriptions.csd）
 *       2. 符形密典「未發現」亮金高亮（clientstrings.datc64）
 *       3. 方案 2 符文二级弹窗危词标红 + 大奖配方用途（keywordpopups.datc64）
 *       4. 33 枚石碑/密典符文全覆盖两行大字贴图（RemnantRune*.dds / TomeRune*.dds + .dds.header）
 *       5. 方案 3 词缀传递槽亮青发光外框（RunePropagation*.dds + .dds.header）
 *       6. 方案 4 怪血条上方 6 枚高危战斗符文红框预警（EnemyHealthBars/Runes/EnemyRune*.dds + .dds.header）
 *       7. 探险日志小地图全量图标（minimapicons.datc64 + player.dds）+ 特殊遗物锻金 3D 光柱（.ao）
 * author: wangjie
 */
import type { AtlasMarksConfig, AtlasMarksData, MapFilterMatch } from '@shared/atlas-marks'
import {
  conquerorsPatchEnabled,
  expeditionMarksEnabled,
  expeditionRemnantEnabled,
  resolveMapFilters,
  resolveMechanicFilters,
  filterBeamColor,
  normalizeConquerorsPatch,
  normalizeExpeditionMarks,
  resolveMarks,
  rumourEnabled
} from '@shared/atlas-marks'
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
import type { PatchPlan, Replacement } from '../gamefiles/types'
import { decodeCsd, encodeCsd } from '../l10n/csd'
import { boostMinimapIconsWithAtlas, EXPEDITION_MINIMAP_ICON_IDS, MINIMAP_ICONS_PATH } from '../qol/minimap-icons'
import { MINIMAP_ATLAS_PATH, patchMinimapIconAtlas } from '../qol/minimap-atlas'
import { buildRemnantMarkers, EXPLOSIVE_OT, HIGHLIGHT_OT, localizedMinimapPath, REMNANT_OT } from './expedition-minimap'
import { buildMarkedCsd, markStyleFor } from './marks-csd'
import { beaconAoSources, beaconSourcePins, buildBeaconPins, buildMechanicBeaconPins, clearLeaguePins, mapTablePaths, markAreaNames, markEndgameMaps } from './maps'
import type { MechanicCell, RecruitCell } from '@shared/recruit-beam'
import { NAME_TEMPLATE, recruitNameLayout, recruitNameMesh, namePlateLayout, mapNameAssets, type RecruitNameAtlas, type RecruitNameLayout } from './recruit-beam'
import { BEAM_TEMPLATE, buildFilterBeamMesh, FILTER_BEAM_MESH } from './filter-beam'
import { injectRumours, rumourTablePaths } from './rumours'
import { buildExpeditionRelicCsd, EXPEDITION_CSD_PATHS } from './expedition-csd'
import { clientStringsPath, injectUndiscoveredRecipeHighlight } from './expedition-clientstrings'
import { injectExpeditionRunePopups, keywordPopupsPath } from './expedition-popups'
import {
  collectRuneIconJobs,
  loadExpeditionRunePngForSize,
  patchExpeditionRuneTileDds,
  patchPropagationDds,
  RUNE_PROPAGATION_VARIANTS
} from './expedition-rune-icons'
import {
  attachExpeditionBeam,
  buildExpeditionBeamAssets,
  EXPEDITION_BEAM_MATS,
  EXPEDITION_SPECIAL_REMNANT_AOS
} from './expedition-beams'
import {
  applyConquerorsBeams,
  collectConquerorsBeamSources,
  conquerorsTablePaths,
  highlightHideoutRewardsDat,
  highlightTroopTypesDat
} from './conquerors-patch'

/** 描述文件路径（index 内小写）。 */
export const CSD_PATHS = {
  tablet: 'data/statdescriptions/tablet_stat_descriptions.csd',
  map: 'data/statdescriptions/map_stat_descriptions.csd',
  global: 'data/statdescriptions/stat_descriptions.csd'
} as const

export interface AtlasPlanIO {
  recruitCells?(troopIds: string[], minTier?: import('@shared/troop-id').TroopTier): Promise<RecruitCell[]>
  mechanicCells?(
    filters: ReadonlyMap<string, MapFilterMatch>,
    excludeAreas: ReadonlySet<string>
  ): Promise<MechanicCell[]>
  renderRecruitNames?(layout: RecruitNameLayout, color: string): Promise<Uint8Array>
  /** 把 index 内多路径提取到临时目录，返回 { path → 磁盘绝对路径 }（缺失的路径不在结果里）。 */
  extract(paths: string[]): Promise<Record<string, string>>
  readFile(file: string): Buffer
  writeTemp(name: string, data: Buffer): string
  /** 可选运行时 dat-schema（提供时在改写 .datc64 前做金丝雀校验）。 */
  datSchema?: DatSchemaFile | null
  /** 可选上游已合并 plan（如 fx 声音剥离的 .ao），供探险 3D 光柱在同路径上复合叠加。 */
  overlay?: PatchPlan
  /** 可选预渲染探险符文 PNG 资源根目录覆盖（仅测试使用）。 */
  expeditionRuneAssetRoot?: string | null
}

export interface AtlasPlanResult {
  recruitKeys?: string[]
  mechanicKeys?: string[]
  remnantIconsBuilt?: boolean
  plan: PatchPlan
  /** 非致命提示（如传言列偏移校验失败而跳过）。 */
  warnings: string[]
}

const normPath = (p: string): string => p.replace(/\\/g, '/').toLowerCase()

export async function buildAtlasPlan(
  config: AtlasMarksConfig,
  data: AtlasMarksData,
  clientLang: string,
  io: AtlasPlanIO
): Promise<AtlasPlanResult> {
  const replacements: Replacement[] = []
  const additions: Replacement[] = []
  const warnings: string[] = []
  let recruitKeys: string[] | undefined
  const marks = resolveMarks(data.affixes, config)
  const doRumours = rumourEnabled(config) && data.rumours.length > 0
  const mapFilters = resolveMapFilters(data.maps, config.mapKeywords, config.mapKeywordLabels)
  const areas = new Set(mapFilters.keys())
  const doMaps = areas.size > 0
  const mechanicFilters = resolveMechanicFilters(config.mapKeywords, config.mapKeywordLabels)
  const mechanicCells = mechanicFilters.size
    ? await io.mechanicCells?.(mechanicFilters, areas) ?? []
    : undefined
  let mechanicKeys: string[] | undefined = mechanicFilters.size ? [] : undefined
  if (mechanicCells && !mechanicCells.length) warnings.push('当前探索缓存中没有符合条件的异界玩法点')
  const doMechBeams = !!mechanicCells?.length
  const exp = normalizeExpeditionMarks(config.expedition)
  const doExp = expeditionMarksEnabled(exp)
  const conq = normalizeConquerorsPatch(config.conquerors)
  const doConq = conquerorsPatchEnabled(conq)
  const recruitCells = conq.selectedRecruitBeam && conq.beamTroops.length
    ? await io.recruitCells?.(conq.beamTroops, conq.recruitMinTier) ?? [] : undefined
  if (recruitCells && !recruitCells.length) warnings.push('当前探索缓存中没有符合条件的招募点')
  const recruitBeam = conq.recruitBeam || !!recruitCells?.length
  const doConqBeams = conq.hideoutBeam || recruitBeam

  if (marks.length === 0 && !doRumours && !doMaps && !doMechBeams && !doExp && !doConq) {
    return { plan: { replacements, additions }, warnings, mechanicKeys }
  }

  const doExpCsd = expeditionRemnantEnabled(exp) || exp.stone.inlineRuneEffects
  const doExpUndisc = exp.stone.highlightUndiscovered
  const doExpPopups = exp.stone.enhanceRunePopups
  const runeJobs = collectRuneIconJobs(exp)
  const doExpProp = exp.stone.highlightPropagation
  const doExpMinimap = exp.minimap.boostIcons
  const doExpBeams = exp.minimap.specialBeams

  // 保留上游对探险 .ao、.ot 等文件的修改。
  const overlayByPath = new Map<string, string>()
  for (const r of io.overlay?.replacements ?? []) overlayByPath.set(normPath(r.path), r.srcFile)

  const rt = rumourTablePaths(clientLang)
  const mt = mapTablePaths(clientLang)
  const ct = conquerorsTablePaths(clientLang)
  const csPath = clientStringsPath(clientLang)
  const kpPath = keywordPopupsPath(clientLang)
  const paths: string[] = []
  if (marks.length) paths.push(CSD_PATHS.tablet, CSD_PATHS.map, CSD_PATHS.global)
  if (doRumours) paths.push(rt.egmLoc, rt.waEn, rt.waLoc)
  if (doMaps || doMechBeams || doConqBeams) paths.push(mt.egmEn, mt.egmLoc, mt.waEn, mt.waLoc, mt.pins, mt.misc, mt.atlas)
  if (conq.highlightRewards) paths.push(ct.rewardsEn, ct.rewardsLoc)
  if (conq.highlightTroops) paths.push(ct.troopsEn, ct.troopsLoc)
  if (doExpCsd) paths.push(EXPEDITION_CSD_PATHS.main, EXPEDITION_CSD_PATHS.special)
  if (doExpUndisc) paths.push(csPath)
  if (doExpPopups) paths.push(kpPath)
  if (runeJobs.length) {
    for (const job of runeJobs) {
      for (const v of job.variants) paths.push(v.ddsPath, v.headerPath)
    }
  }
  if (doExpProp) {
    for (const pv of RUNE_PROPAGATION_VARIANTS) paths.push(pv.ddsPath, pv.headerPath)
  }
  if (doExpMinimap) paths.push(MINIMAP_ICONS_PATH, MINIMAP_ATLAS_PATH)
  if (doExpBeams) {
    for (const m of EXPEDITION_BEAM_MATS) paths.push(m.source.toLowerCase())
    for (const ao of EXPEDITION_SPECIAL_REMNANT_AOS) {
      if (!overlayByPath.has(ao)) paths.push(ao)
    }
  }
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

  // 语言版/英文版 endgamemaps、endgamemappins、miscanimated 由关键词地图与征服者静态光柱串联改写，最后一次写出
  let egmLoc: Buffer | null = null
  let egmEnBuf: Buffer | null = null
  let pinsOut: Buffer | null = null
  let miscOut: Buffer | null = null
  let clearedLeagueAtlas = false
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
        io.datSchema,
        clientLang
      )
      if (buf) egmLoc = buf
    } catch (e) {
      warnings.push(`已跳过岛屿传言注释：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // 关键词地图、玩法坐标掩码与征服者图钉共用细光柱模型与名牌模板，按需只提取一次。
  const ensureBeamMesh = async (): Promise<void> => {
    const path = FILTER_BEAM_MESH.toLowerCase()
    if (additions.some((a) => a.path === path)) return
    const mesh = (await io.extract([BEAM_TEMPLATE]))[BEAM_TEMPLATE]
    if (!mesh) throw new Error('缺少异界光柱模型')
    additions.push({ path, srcFile: io.writeTemp('pot_filter_beam.fmt', buildFilterBeamMesh(io.readFile(mesh))) })
  }
  let cachedNameMesh: Buffer | null = null
  const ensureNameMesh = async (): Promise<Buffer> => {
    if (cachedNameMesh) return cachedNameMesh
    const template = (await io.extract([NAME_TEMPLATE]))[NAME_TEMPLATE]
    if (!template) throw new Error('缺少名称模型')
    cachedNameMesh = recruitNameMesh(io.readFile(template))
    return cachedNameMesh
  }

  if (doMaps) {
    try {
      const read = (p: string): Buffer => {
        if (!extracted[p]) throw new Error(`游戏文件缺失 ${p}`)
        return io.readFile(extracted[p])
      }
      const waEn = read(mt.waEn)
      const sources = beaconSourcePins(read(mt.egmEn), waEn, read(mt.pins), areas, io.datSchema)
      if (sources.length) {
        // 光柱图钉的模板 .ao 要看关键词地图原来用哪种图钉，第二次提取
        const aos = await io.extract(beaconAoSources(read(mt.pins), read(mt.misc), sources, io.datSchema))
        const readAo = (p: string): Buffer => {
          if (!aos[p]) throw new Error(`游戏文件缺失 ${p}`)
          return io.readFile(aos[p])
        }
        await ensureBeamMesh()
        const color = filterBeamColor('C')
        const labels = [...new Set([...mapFilters.values()].map((m) => m.label).filter(Boolean))]
        let plates: ReturnType<typeof mapNameAssets> | undefined
        if (labels.length) {
          if (!io.renderRecruitNames) throw new Error('缺少光柱文字渲染器')
          const layout = namePlateLayout(labels)
          const mesh = await ensureNameMesh()
          const data = await io.renderRecruitNames(layout, color)
          plates = mapNameAssets({ ...layout, data, mesh })
        }
        const groups = new Map<string, Set<string>>()
        for (const [area, rule] of mapFilters) {
          const group = groups.get(rule.label) ?? new Set<string>()
          group.add(area)
          groups.set(rule.label, group)
        }
        const assets = new Map(plates?.assets.map(({ path, data }) => [path.toLowerCase(), data]))
        let pins = read(mt.pins)
        let misc = read(mt.misc)
        let loc = egmLoc ?? read(mt.egmLoc)
        let en = read(mt.egmEn)
        for (const [label, group] of groups) {
          const rows = groups.size === 1 ? sources : beaconSourcePins(en, waEn, pins, group, io.datSchema)
          if (!rows.length) continue
          const pin = buildBeaconPins(pins, misc, rows, readAo, io.datSchema, color, plates?.plates.get(label))
          for (const x of pin.additions) assets.set(x.path, x.data)
          pins = pin.pins
          misc = pin.misc
          loc = markEndgameMaps(loc, waEn, group, pin.rows, io.datSchema) ?? loc
          if (mt.egmEn !== mt.egmLoc) en = markEndgameMaps(en, waEn, group, pin.rows, io.datSchema) ?? en
        }
        for (const [path, data] of assets) {
          additions.push({ path, srcFile: io.writeTemp(path.split('/').pop() ?? 'pin.ao', data) })
        }
        pinsOut = pins
        miscOut = misc
        egmLoc = loc
        if (mt.egmEn !== mt.egmLoc) egmEnBuf = en
        // 玩法区域的格子退回地图自己的图钉，光柱在这些区域也生效
        const atlas = clearLeaguePins(read(mt.atlas), read(mt.pins), io.datSchema)
        if (atlas) {
          replacements.push({ path: mt.atlas, srcFile: io.writeTemp('endgamemapatlas.datc64', atlas) })
          clearedLeagueAtlas = true
        }
      }
      const names = markAreaNames(read(mt.waLoc), waEn, areas, io.datSchema, mapFilters)
      if (names) replacements.push({ path: mt.waLoc, srcFile: io.writeTemp('worldareas.datc64', names) })
    } catch (e) {
      warnings.push(`已跳过自定义过滤：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // ---- 异界玩法坐标掩码 3D 光柱与浮动名牌（如宏伟之镜、能量地脉、谵妄迷雾等） ----
  if (doMechBeams && mechanicCells) {
    try {
      const read = (p: string): Buffer => {
        if (!extracted[p]) throw new Error(`游戏文件缺失 ${p}`)
        return io.readFile(extracted[p])
      }
      const curPins = pinsOut ?? read(mt.pins)
      const curMisc = miscOut ?? read(mt.misc)
      const curEgmEn = egmEnBuf ?? read(mt.egmEn)
      const waEn = read(mt.waEn)
      const mechAreas = new Set(mechanicCells.map((c) => c.areaId))
      const sources = beaconSourcePins(curEgmEn, waEn, curPins, mechAreas, io.datSchema)
      if (sources.length) {
        const aos = await io.extract(beaconAoSources(curPins, curMisc, sources, io.datSchema))
        const readAo = (p: string): Buffer => {
          if (!aos[p]) throw new Error(`游戏文件缺失 ${p}`)
          return io.readFile(aos[p])
        }
        await ensureBeamMesh()
        const color = filterBeamColor('C')
        let names: RecruitNameAtlas | undefined
        if (io.renderRecruitNames && mechanicCells.every((c) => !!c.name)) {
          try {
            const layout = recruitNameLayout(mechanicCells)
            const mesh = await ensureNameMesh()
            const data = await io.renderRecruitNames(layout, color)
            names = { ...layout, data, mesh }
          } catch (e) {
            warnings.push(`已跳过异界玩法名牌：${e instanceof Error ? e.message : String(e)}`)
          }
        }
        const pin = buildMechanicBeaconPins(curPins, curMisc, sources, mechanicCells, readAo, io.datSchema, color, names)
        if (pin.additions.length > 0) {
          const baseEgmLoc = egmLoc ?? read(mt.egmLoc)
          const nextLoc = markEndgameMaps(baseEgmLoc, waEn, mechAreas, pin.rows, io.datSchema)
          if (nextLoc) {
            pinsOut = pin.pins
            miscOut = pin.misc
            egmLoc = nextLoc
            if (mt.egmEn !== mt.egmLoc) {
              egmEnBuf = markEndgameMaps(curEgmEn, waEn, mechAreas, pin.rows, io.datSchema) ?? curEgmEn
            }
            for (const x of pin.additions) {
              additions.push({ path: x.path, srcFile: io.writeTemp(x.path.split('/').pop() ?? 'mech.ao', x.data) })
            }
            mechanicKeys = [...new Set(mechanicCells.map(({ gridX, gridY }) => `${gridX},${gridY}`))]
          }
        }
        if (!clearedLeagueAtlas && extracted[mt.atlas]) {
          const atlas = clearLeaguePins(read(mt.atlas), read(mt.pins), io.datSchema)
          if (atlas) {
            replacements.push({ path: mt.atlas, srcFile: io.writeTemp('endgamemapatlas.datc64', atlas) })
            clearedLeagueAtlas = true
          }
        }
      }
    } catch (e) {
      warnings.push(`已跳过异界玩法坐标光柱：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // ---- 招募点、藏身处与游戏搜索高亮 ----
  if (doConqBeams) {
    try {
      const read = (p: string): Buffer => {
        if (!extracted[p]) throw new Error(`游戏文件缺失 ${p}`)
        return io.readFile(extracted[p])
      }
      const hasPinTables = Boolean(extracted[mt.pins] && extracted[mt.misc] && extracted[mt.egmEn] && extracted[mt.waEn])
      if (!hasPinTables) throw new Error('缺少异界图钉表')
      const curPins = pinsOut ?? read(mt.pins)
      const curMisc = miscOut ?? read(mt.misc)
      const curEgmEn = egmEnBuf ?? read(mt.egmEn)
      const waEn = read(mt.waEn)
      const src = collectConquerorsBeamSources(curEgmEn, waEn, curPins, curMisc, { ...conq, recruitBeam }, io.datSchema)
      const needAssets = new Set(src.extractPaths)
      let names: RecruitNameAtlas | undefined
      if (recruitCells?.length && io.renderRecruitNames && 'recruit' in src.byKind) {
        try {
          const layout = recruitNameLayout(recruitCells)
          const mesh = await ensureNameMesh()
          const data = await io.renderRecruitNames(layout, conq.beamColors.recruit)
          names = { ...layout, data, mesh }
        } catch (e) {
          warnings.push(`已跳过招募兵种名：${e instanceof Error ? e.message : String(e)}`)
        }
      }
      const assets = needAssets.size > 0 ? await io.extract([...needAssets]) : {}
      const readAsset = (p: string): Buffer => {
        if (!assets[p]) throw new Error(`游戏文件缺失 ${p}`)
        return io.readFile(assets[p])
      }
      const out = applyConquerorsBeams({
        pinsBuf: curPins,
        miscBuf: curMisc,
        egmLocBuf: egmLoc ?? read(mt.egmLoc),
        egmEnBuf: mt.egmEn !== mt.egmLoc ? curEgmEn : null,
        waEnBuf: waEn,
        byKind: src.byKind,
        readAsset,
        recruitCells,
        names,
        colors: conq.beamColors,
        schema: io.datSchema
      })
      if (out.additions.length > 0) {
        if (Object.keys(src.byKind).length) await ensureBeamMesh()
        const baseEgmLoc = egmLoc ?? read(mt.egmLoc)
        if (Buffer.compare(out.pins, curPins) !== 0) pinsOut = out.pins
        if (Buffer.compare(out.misc, curMisc) !== 0) miscOut = out.misc
        if (Buffer.compare(out.egmLoc, baseEgmLoc) !== 0) egmLoc = out.egmLoc
        if (out.egmEn && Buffer.compare(out.egmEn, curEgmEn) !== 0) egmEnBuf = out.egmEn
        for (const x of out.additions) {
          additions.push({ path: x.path, srcFile: io.writeTemp(x.path.split('/').pop() ?? 'conq.ao', x.data) })
        }
        if (recruitCells && 'recruit' in src.byKind) {
          recruitKeys = recruitCells.map(({ gridX, gridY }) => `${gridX},${gridY}`)
        }
      }
      // 玩法区覆盖图钉置空，确保藏身处的原生 3D 垂直光柱在攻防/玩法区内不被覆盖
      if (doConqBeams && !clearedLeagueAtlas && extracted[mt.atlas]) {
        const atlas = clearLeaguePins(read(mt.atlas), read(mt.pins), io.datSchema)
        if (atlas) {
          replacements.push({ path: mt.atlas, srcFile: io.writeTemp('endgamemapatlas.datc64', atlas) })
          clearedLeagueAtlas = true
        }
      }
    } catch (e) {
      warnings.push(`已跳过征服者原生 3D 光柱：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  if (pinsOut) replacements.push({ path: mt.pins, srcFile: io.writeTemp('endgamemappins.datc64', pinsOut) })
  if (miscOut) replacements.push({ path: mt.misc, srcFile: io.writeTemp('miscanimated.datc64', miscOut) })
  if (egmEnBuf && mt.egmEn !== mt.egmLoc) {
    replacements.push({ path: mt.egmEn, srcFile: io.writeTemp('endgamemaps_en.datc64', egmEnBuf) })
  }
  if (egmLoc) replacements.push({ path: rt.egmLoc, srcFile: io.writeTemp('endgamemaps.datc64', egmLoc) })

  // ---- 征服者 1.0 零内存兜底：高价值藏身处奖励与收藏兵种文本高亮 ----
  if (conq.highlightRewards) {
    try {
      if (!extracted[ct.rewardsEn] || !extracted[ct.rewardsLoc]) {
        throw new Error(`游戏文件缺失 ${ct.rewardsLoc}`)
      }
      const next = highlightHideoutRewardsDat(
        io.readFile(extracted[ct.rewardsLoc]),
        io.readFile(extracted[ct.rewardsEn]),
        conq.watchRewardIds,
        conq.muteRewardIds
      )
      if (next) {
        replacements.push({ path: ct.rewardsLoc, srcFile: io.writeTemp('endgameplayerhideoutrewards.datc64', next) })
      }
    } catch (e) {
      warnings.push(`已跳过藏身处奖励文本高亮：${e instanceof Error ? e.message : String(e)}`)
    }
  }
  if (conq.highlightTroops && conq.starredTroops.length > 0) {
    try {
      if (!extracted[ct.troopsEn] || !extracted[ct.troopsLoc]) {
        throw new Error(`游戏文件缺失 ${ct.troopsLoc}`)
      }
      const next = highlightTroopTypesDat(
        io.readFile(extracted[ct.troopsLoc]),
        io.readFile(extracted[ct.troopsEn]),
        conq.starredTroops, conq.recruitMinTier
      )
      if (next) {
        replacements.push({ path: ct.troopsLoc, srcFile: io.writeTemp('conquerorstrooptypes.datc64', next) })
      }
    } catch (e) {
      warnings.push(`已跳过收藏兵种文本高亮：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // ---- 探险 1：石碑词缀防翻车 / 高收益 + 方案 1 符文行直接内联大白话效果 ----
  if (doExpCsd) {
    try {
      const mainDisk = extracted[EXPEDITION_CSD_PATHS.main]
      if (!mainDisk) throw new Error(`游戏文件缺失 ${EXPEDITION_CSD_PATHS.main}`)
      const mainDec = decodeCsd(io.readFile(mainDisk))
      const specialDisk = extracted[EXPEDITION_CSD_PATHS.special]
      const specialDec = specialDisk ? decodeCsd(io.readFile(specialDisk)) : null
      const out = buildExpeditionRelicCsd(
        { main: mainDec.text, special: specialDec?.text ?? null },
        exp,
        clientLang
      )
      if (out.main !== null) {
        replacements.push({
          path: EXPEDITION_CSD_PATHS.main,
          srcFile: io.writeTemp('expedition_relic_stat_descriptions.csd', encodeCsd(out.main, mainDec.hadBom))
        })
      }
      if (out.special !== null && specialDec) {
        replacements.push({
          path: EXPEDITION_CSD_PATHS.special,
          srcFile: io.writeTemp('expedition_relic_special_stat_descriptions.csd', encodeCsd(out.special, specialDec.hadBom))
        })
      }
    } catch (e) {
      warnings.push(`已跳过探险遗物词缀高亮：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // ---- 探险 2a：符形密典「未發現」超亮高亮 ----
  if (doExpUndisc) {
    try {
      const csDisk = extracted[csPath]
      if (!csDisk) throw new Error(`游戏文件缺失 ${csPath}`)
      const nextCs = injectUndiscoveredRecipeHighlight(io.readFile(csDisk), clientLang)
      if (nextCs) {
        replacements.push({
          path: csPath,
          srcFile: io.writeTemp('expedition_clientstrings.datc64', nextCs)
        })
      }
    } catch (e) {
      warnings.push(`已跳过符形未發現高亮：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // ---- 探险 2b（方案 2）：符文二级弹窗危词标红 + 末尾大奖配方提示 ----
  if (doExpPopups) {
    try {
      const kpDisk = extracted[kpPath]
      if (!kpDisk) throw new Error(`游戏文件缺失 ${kpPath}`)
      const nextKp = injectExpeditionRunePopups(io.readFile(kpDisk), clientLang)
      if (nextKp) {
        replacements.push({
          path: kpPath,
          srcFile: io.writeTemp('expedition_keywordpopups.datc64', nextKp)
        })
      }
    } catch (e) {
      warnings.push(`已跳过探险符文弹窗增强：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // ---- 探险 2c：33 枚全覆盖两行大字符文贴图 + 方案 4 怪血条高危符文红框预警 ----
  if (runeJobs.length) {
    let patchedFiles = 0
    let missingFiles = 0
    for (const job of runeJobs) {
      for (const v of job.variants) {
        const ddsDisk = extracted[v.ddsPath]
        if (!ddsDisk) {
          missingFiles++
          continue
        }
        try {
          const tilePng = loadExpeditionRunePngForSize(
            job.pngName,
            v.cropSize,
            clientLang,
            io.expeditionRuneAssetRoot
          )
          const hdrDisk = extracted[v.headerPath]
          const hdrBuf = hdrDisk ? io.readFile(hdrDisk) : null
          const out = patchExpeditionRuneTileDds(io.readFile(ddsDisk), hdrBuf, tilePng, v.cropSize)
          const tag = `${job.rune.id}_${v.kind}`
          replacements.push({
            path: v.ddsPath,
            srcFile: io.writeTemp(`exp_rune_${tag}.dds`, out.dds)
          })
          if (hdrDisk) {
            replacements.push({
              path: v.headerPath,
              srcFile: io.writeTemp(`exp_rune_${tag}.dds.header`, out.header)
            })
          }
          patchedFiles++
        } catch (e) {
          warnings.push(`符文贴图跳过（${job.rune.id}/${v.kind}）：${e instanceof Error ? e.message : String(e)}`)
        }
      }
    }
    if (patchedFiles === 0 && missingFiles > 0) {
      warnings.push('探险符文贴图：未在游戏文件内找到对应的 RemnantRune/TomeRune/EnemyRune 贴图，可能版本路径已变动')
    }
  }

  // ---- 探险 2d（方案 3）：词缀传递槽亮青发光外框强化 ----
  if (doExpProp) {
    let patchedProp = 0
    for (const pv of RUNE_PROPAGATION_VARIANTS) {
      const ddsDisk = extracted[pv.ddsPath]
      if (!ddsDisk) continue
      try {
        const hdrDisk = extracted[pv.headerPath]
        const hdrBuf = hdrDisk ? io.readFile(hdrDisk) : null
        const out = patchPropagationDds(io.readFile(ddsDisk), hdrBuf, pv.cropW, pv.cropH)
        replacements.push({
          path: pv.ddsPath,
          srcFile: io.writeTemp(`exp_prop_${pv.kind}.dds`, out.dds)
        })
        if (hdrDisk) {
          replacements.push({
            path: pv.headerPath,
            srcFile: io.writeTemp(`exp_prop_${pv.kind}.dds.header`, out.header)
          })
        }
        patchedProp++
      } catch (e) {
        warnings.push(`词缀传递槽外框跳过（${pv.kind}）：${e instanceof Error ? e.message : String(e)}`)
      }
    }
    if (patchedProp === 0) {
      warnings.push('词缀传递槽外框：未在游戏文件内找到 RunePropagation 贴图，可能版本路径已变动')
    }
  }

  // ---- 探险 3a：探险日志小地图全量图标（仅在发现范围后高亮并常驻边缘，不碰迷雾） ----
  if (doExpMinimap) {
    try {
      const mmDisk = extracted[MINIMAP_ICONS_PATH]
      if (!mmDisk) throw new Error(`游戏文件缺失 ${MINIMAP_ICONS_PATH}`)
      const original = io.readFile(mmDisk)
      const res = boostMinimapIconsWithAtlas(original, EXPEDITION_MINIMAP_ICON_IDS, io.datSchema)
      let icons = res.dat
      const atlasDisk = extracted[MINIMAP_ATLAS_PATH]
      let atlas = atlasDisk ? patchMinimapIconAtlas(io.readFile(atlasDisk), res.atlasPatches) : null
      const outputs = new Map<string, Buffer>()
      try {
        if (!atlas) throw new Error('缺少小地图图集')
        const loc = localizedMinimapPath(clientLang)
        const extra = [REMNANT_OT, HIGHLIGHT_OT, EXPLOSIVE_OT, mt.waEn, loc]
          .filter(p => !overlayByPath.has(p) && !extracted[p])
        const scripts = extra.length ? await io.extract(extra) : {}
        const read = (p: string) => {
          const file = overlayByPath.get(p) ?? extracted[p] ?? scripts[p]
          if (!file) throw new Error(`缺少 ${p}`)
          return io.readFile(file)
        }
        const out = buildRemnantMarkers({
          icons: icons ?? original, atlas,
          localized: loc === MINIMAP_ICONS_PATH ? undefined : read(loc),
          areas: read(mt.waEn), encounter: read(REMNANT_OT), highlight: read(HIGHLIGHT_OT), explosive: read(EXPLOSIVE_OT)
        }, io.datSchema)
        icons = out.icons
        atlas = out.atlas
        if (out.localized) outputs.set(loc, out.localized)
        outputs.set(REMNANT_OT, out.encounter)
        outputs.set(HIGHLIGHT_OT, out.highlight)
        outputs.set(EXPLOSIVE_OT, out.explosive)
      } catch (e) {
        warnings.push(`符文石沿用普通标记：${e instanceof Error ? e.message : String(e)}`)
      }
      if (icons) outputs.set(MINIMAP_ICONS_PATH, icons)
      if (atlas) outputs.set(MINIMAP_ATLAS_PATH, atlas)
      replacements.push(...Array.from(outputs, ([path, buf]) => ({
        path, srcFile: io.writeTemp('exp_' + path.replace(/\//g, '_'), buf)
      })))
    } catch (e) {
      warnings.push(`已跳过探险小地图强化：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // ---- 探险 3b：特殊遗物 3D 锻金光柱（符文石阵 +1 槽 / 魂灵 / 图腾 / 瓦尔圣物等） ----
  if (doExpBeams) {
    try {
      const readMat = (p: string): Buffer => {
        if (!extracted[p]) throw new Error(`光柱材质模板缺失 ${p}`)
        return io.readFile(extracted[p])
      }
      const beamAssets = buildExpeditionBeamAssets(readMat)
      let attached = 0
      for (const aoPath of EXPEDITION_SPECIAL_REMNANT_AOS) {
        const disk = overlayByPath.get(aoPath) ?? extracted[aoPath]
        if (!disk) continue
        const before = io.readFile(disk)
        const after = attachExpeditionBeam(before)
        if (Buffer.compare(before, after) !== 0) {
          replacements.push({
            path: aoPath,
            srcFile: io.writeTemp(`exp_beam_${aoPath.split('/').pop() ?? 'remnant.ao'}`, after)
          })
          attached++
        }
      }
      if (attached > 0) {
        for (const asset of beamAssets) {
          additions.push({
            path: asset.path,
            srcFile: io.writeTemp(asset.path.split('/').pop() ?? 'exp_beam', asset.data)
          })
        }
      }
    } catch (e) {
      warnings.push(`已跳过探险特殊遗物光柱：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  return {
    plan: { replacements, additions }, warnings, recruitKeys, mechanicKeys,
    remnantIconsBuilt: replacements.some(r => r.path === REMNANT_OT)
  }
}
