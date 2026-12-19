/**
 * 热门 Build 数据管线（Schema v6）：
 * 读取 desktop/pipeline/build-builds/data/archetypes.json（Standard 常驻原型库）与
 * desktop/pipeline/build-builds/data/seasons/*.json（Season 赛季验证库），
 * 针对 shared/data/game.db 的真实 item / item_gem_detail / item_unique_detail / modifier 表做强引用解析与合法性校验，
 * 写入 build_archetype / build_entry / build_stage / build_slot_item 四张表并升级 user_version=6。
 *
 * 用法：
 *   npm run pipeline:builds
 *   node pipeline/build-builds/index.mjs --dry-run
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BUILDS_DDL, BUILDS_TABLES, INDEX_DDL, SCHEMA_VERSION } from '../lib/schema.mjs'
import { buildSearchKey } from '../lib/search-key.mjs'
import { compileEntryPassives, loadPassiveGraph } from './passive-planner.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../../..')
const DB_PATH = process.env.POT_BUILDS_DB || resolve(ROOT, 'shared/data/game.db')
const DATA_DIR = join(HERE, 'data')
const ARCHETYPES_PATH = join(DATA_DIR, 'archetypes.json')
const PASSIVE_PLANS_PATH = join(DATA_DIR, 'passive-plans.json')
const SEASONS_DIR = join(DATA_DIR, 'seasons')

const DRY_RUN = process.argv.includes('--dry-run')

/** 与 src/renderer/src/modifier/craft.ts 保持一致的词缀身份键 */
function modKey(m) {
  if (m.stat_scope && m.stat_hash) return `${m.stat_scope}.${m.stat_hash}`
  return 't:' + m.text_en.toLowerCase().replace(/[0-9]/g, '').replace(/[()[\]+%.,\-–—]/g, ' ').replace(/\s+/g, ' ').trim()
}

/** 词条模板化：数值区间归一为 #，便于前端展示 */
function modTemplate(s) {
  if (!s) return ''
  return s
    .replace(/\(?[+-]?\d+(?:\.\d+)?\s*[–—-]\s*\d+(?:\.\d+)?\)?/g, '#')
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/#(?:\s*#)+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
}

const SLOT_ORDER_RANK = {
  weapon1: 0,
  offhand: 1,
  weapon2: 2,
  offhand2: 3,
  helm: 4,
  body: 5,
  gloves: 6,
  boots: 7,
  amulet: 8,
  ring1: 9,
  ring2: 10,
  belt: 11,
  flask: 12,
  jewel: 13
}

function sideCapFor(groupCode, code) {
  if (groupCode === 'jewel' || groupCode === 'tablet' || code.endsWith('Tablet')) return 2
  if (groupCode === 'flask' || groupCode === 'relic' || code.endsWith('Flask') || code.endsWith('Relic')) return 1
  return 3
}

/** 构建内存查找索引，确保 100% 强引用 real game.db */
function loadDbLookups(db) {
  const gemsByEn = new Map()
  for (const r of db.prepare(`
    SELECT i.id, i.name_en, i.name_cn, i.name_tw, i.icon, g.gem_kind, g.attr, g.color
    FROM item i JOIN item_gem_detail g ON g.item_id = i.id
    WHERE i.kind = 'gem'
  `).all()) {
    gemsByEn.set(r.name_en.toLowerCase(), r)
  }

  const uniquesByEn = new Map()
  for (const r of db.prepare(`
    SELECT i.id, i.name_en, i.name_cn, i.name_tw, i.icon, u.base_en, u.grp
    FROM item i JOIN item_unique_detail u ON u.item_id = i.id
    WHERE i.kind = 'unique'
  `).all()) {
    uniquesByEn.set(r.name_en.toLowerCase(), r)
  }

  const classesByCode = new Map()
  for (const r of db.prepare('SELECT code, group_code, name_en, name_cn, name_tw, craftable FROM item_class').all()) {
    classesByCode.set(r.code, r)
  }

  const modsByClass = new Map()
  for (const r of db.prepare(`
    SELECT id, class_code, gen, family, tier, ilvl, weight, stat_scope, stat_hash, text_en, text_cn, text_tw
    FROM modifier
    WHERE pool = 'normal' AND gen IN ('prefix', 'suffix')
  `).all()) {
    let list = modsByClass.get(r.class_code)
    if (!list) {
      list = []
      modsByClass.set(r.class_code, list)
    }
    list.push(r)
  }

  return { gemsByEn, uniquesByEn, classesByCode, modsByClass }
}

function resolveGem(lookups, nameEn, ctx) {
  const hit = lookups.gemsByEn.get(String(nameEn || '').trim().toLowerCase())
  if (!hit) throw new Error(`[build-builds] 找不到宝石 "${nameEn}"（${ctx}）`)
  return hit
}

function resolveUnique(lookups, nameEn, ctx) {
  const hit = lookups.uniquesByEn.get(String(nameEn || '').trim().toLowerCase())
  if (!hit) throw new Error(`[build-builds] 找不到传奇物品 "${nameEn}"（${ctx}）`)
  return hit
}

function resolveCraftTargets(lookups, baseCode, itemLevel, specs, ctx) {
  const cls = lookups.classesByCode.get(baseCode)
  if (!cls) throw new Error(`[build-builds] 无效的 item_class.code="${baseCode}"（${ctx}）`)
  const rows = lookups.modsByClass.get(baseCode) || []
  if (!rows.length) throw new Error(`[build-builds] class_code="${baseCode}" 无 normal 词缀池（${ctx}）`)

  // 按 modKey 分组并重算连续 T 阶（同 CraftSimView.reTierMods）
  const groups = new Map()
  for (const r of rows) {
    const k = modKey(r)
    let list = groups.get(k)
    if (!list) { list = []; groups.set(k, list) }
    list.push(r)
  }
  const grouped = [...groups.entries()].map(([key, list]) => {
    const sorted = [...list].sort((a, b) => b.ilvl - a.ilvl || b.weight - a.weight)
    return {
      modKey: key,
      statId: sorted[0].stat_scope && sorted[0].stat_hash ? `${sorted[0].stat_scope}.${sorted[0].stat_hash}` : null,
      family: sorted[0].family,
      gen: sorted[0].gen,
      tiers: sorted.map((m, i) => ({ ...m, reTier: i + 1 })),
      top: sorted[0]
    }
  })

  const sideCap = sideCapFor(cls.group_code, cls.code)
  const usedFamilies = new Set()
  let preCount = 0
  let sufCount = 0
  const resolved = []

  for (const spec of specs) {
    const candidates = grouped.filter((g) => {
      if (spec.gen && g.gen !== spec.gen) return false
      if (spec.statId && g.statId !== spec.statId) return false
      if (spec.family && g.family !== spec.family) return false
      if (spec.textIncludes && !g.top.text_en.toLowerCase().includes(spec.textIncludes.toLowerCase())) return false
      return true
    })
    if (candidates.length === 0) {
      throw new Error(`[build-builds] 做装词缀未命中: ${JSON.stringify(spec)} on ${baseCode}（${ctx}）`)
    }
    if (candidates.length > 1) {
      const sample = candidates.map((c) => `${c.family}:${c.top.text_en}`).join(' | ')
      throw new Error(`[build-builds] 做装词缀匹配歧义(${candidates.length}): ${JSON.stringify(spec)} on ${baseCode} -> ${sample}（${ctx}）`)
    }
    const g = candidates[0]
    if (usedFamilies.has(g.family)) {
      throw new Error(`[build-builds] 做装词缀同族冲突 family="${g.family}" on ${baseCode}（${ctx}）`)
    }
    usedFamilies.add(g.family)
    if (g.gen === 'prefix') preCount++
    else sufCount++

    const maxTier = g.tiers.length
    const wantedTier = Math.min(Math.max(1, spec.tier ?? 2), maxTier)
    // 找到 <= itemLevel 可出的最高阶，若目标 tier 要求物等超标则自动报错提示
    const eligible = g.tiers.filter((m) => m.ilvl <= itemLevel)
    if (!eligible.length) {
      throw new Error(`[build-builds] ilvl=${itemLevel} 无法出词缀 ${g.top.text_en} on ${baseCode}（${ctx}）`)
    }
    const effectiveTier = Math.max(wantedTier, eligible[0].reTier)
    resolved.push({
      modKey: g.modKey,
      statId: g.statId,
      family: g.family,
      gen: g.gen,
      tier: Math.min(effectiveTier, maxTier),
      labelEn: modTemplate(g.top.text_en),
      labelCn: modTemplate(g.top.text_cn || g.top.text_en),
      labelTw: modTemplate(g.top.text_tw || g.top.text_cn || g.top.text_en)
    })
  }

  if (preCount > sideCap || sufCount > sideCap) {
    throw new Error(`[build-builds] 词缀数量超出侧上限(${sideCap}): prefix=${preCount}, suffix=${sufCount} on ${baseCode}（${ctx}）`)
  }
  return resolved
}

function loadSourceFiles() {
  if (!existsSync(ARCHETYPES_PATH)) {
    throw new Error(`[build-builds] 缺少源数据文件：${ARCHETYPES_PATH}`)
  }
  const archDoc = JSON.parse(readFileSync(ARCHETYPES_PATH, 'utf8'))
  const passivePlans = existsSync(PASSIVE_PLANS_PATH)
    ? JSON.parse(readFileSync(PASSIVE_PLANS_PATH, 'utf8'))
    : {}
  const seasonDocs = []
  if (existsSync(SEASONS_DIR)) {
    for (const f of readdirSync(SEASONS_DIR).filter((x) => x.endsWith('.json')).sort()) {
      seasonDocs.push({ file: f, doc: JSON.parse(readFileSync(join(SEASONS_DIR, f), 'utf8')) })
    }
  }
  return { archDoc, passivePlans, seasonDocs }
}

/** 校验并归一化单条 build entry（支持 Standard 与 Season 共用逻辑） */
function compileEntry(raw, archetype, lookups, passiveGraph, passivePlan, sortIdx) {
  const ctx = `${raw.track}:${raw.id}`
  const mainGem = resolveGem(lookups, raw.mainSkill || archetype.mainSkill, `${ctx}.mainSkill`)
  const titleEn = raw.titleEn || archetype.nameEn
  const titleCn = raw.titleCn || archetype.nameCn
  const titleTw = raw.titleTw || archetype.nameTw

  const compiledPassives = passivePlan
    ? compileEntryPassives(passiveGraph, archetype, raw.stages || [], passivePlan, ctx)
    : null

  const skillSearchTokens = { en: [mainGem.name_en], cn: [mainGem.name_cn], tw: [mainGem.name_tw] }
  const uniqueSearchTokens = { en: [], cn: [], tw: [] }

  const stages = (raw.stages || []).map((st, sIdx) => {
    const sCtx = `${ctx}.${st.stageKey}`
    const skillGroups = (st.skillGroups || []).map((sg, gIdx) => {
      const act = resolveGem(lookups, sg.active, `${sCtx}.skillGroup[${gIdx}].active`)
      skillSearchTokens.en.push(act.name_en)
      if (act.name_cn) skillSearchTokens.cn.push(act.name_cn)
      if (act.name_tw) skillSearchTokens.tw.push(act.name_tw)
      const supResolved = (sg.supports || []).map((sName) => resolveGem(lookups, sName, `${sCtx}.skillGroup[${gIdx}].support`))
      return {
        role: sg.role || 'main',
        labelEn: sg.labelEn,
        labelCn: sg.labelCn,
        labelTw: sg.labelTw || sg.labelCn,
        levelStep: sg.levelStep || null,
        activeItemId: act.id,
        activeNameEn: act.name_en,
        supportItemIds: supResolved.map((x) => x.id),
        supportNamesEn: supResolved.map((x) => x.name_en),
        noteEn: sg.noteEn || null,
        noteCn: sg.noteCn || null,
        noteTw: sg.noteTw || sg.noteCn || null
      }
    })
    if (skillGroups.length === 0) throw new Error(`[build-builds] 阶段 ${sCtx} 缺少 skillGroups`)

    const orderedRawSlots = [...(st.slots || [])]
      .map((sl, idx) => ({ sl, idx }))
      .sort((a, b) => (SLOT_ORDER_RANK[a.sl.slot] ?? 99) - (SLOT_ORDER_RANK[b.sl.slot] ?? 99) || a.idx - b.idx)
      .map((x) => x.sl)

    const slots = orderedRawSlots.map((sl, slIdx) => {
      const slCtx = `${sCtx}.slot[${slIdx}:${sl.slot}]`
      if (sl.itemKind === 'unique') {
        const u = resolveUnique(lookups, sl.uniqueName, slCtx)
        uniqueSearchTokens.en.push(u.name_en)
        if (u.name_cn) uniqueSearchTokens.cn.push(u.name_cn)
        if (u.name_tw) uniqueSearchTokens.tw.push(u.name_tw)
        return {
          id: `${raw.id}:${st.stageKey}:${sl.slot}:${slIdx}`,
          stageId: `${raw.id}:${st.stageKey}`,
          sort: slIdx,
          slot: sl.slot,
          itemKind: 'unique',
          itemId: u.id,
          isRequired: sl.isRequired === false ? 0 : 1,
          baseCode: null,
          armourCat: null,
          itemLevel: null,
          craftTargetsJson: null,
          noteEn: sl.noteEn || null,
          noteCn: sl.noteCn || null,
          noteTw: sl.noteTw || sl.noteCn || null
        }
      }
      const ilvl = sl.itemLevel || 82
      const targets = resolveCraftTargets(lookups, sl.baseCode, ilvl, sl.craftTargets || [], slCtx)
      return {
        id: `${raw.id}:${st.stageKey}:${sl.slot}:${slIdx}`,
        stageId: `${raw.id}:${st.stageKey}`,
        sort: slIdx,
        slot: sl.slot,
        itemKind: 'rare_craft',
        itemId: null,
        isRequired: sl.isRequired === false ? 0 : 1,
        baseCode: sl.baseCode,
        armourCat: sl.armourCat || null,
        itemLevel: ilvl,
        craftTargetsJson: JSON.stringify(targets),
        noteEn: sl.noteEn || null,
        noteCn: sl.noteCn || null,
        noteTw: sl.noteTw || sl.noteCn || null
      }
    })

    const pv = compiledPassives?.get(st.stageKey)
    const ascOrder = pv?.ascendancyOrder?.length ? pv.ascendancyOrder : st.ascendancyOrder || []
    const keystones = pv?.keystones?.length ? pv.keystones : st.keystones || []

    return {
      id: `${raw.id}:${st.stageKey}`,
      buildId: raw.id,
      stageKey: st.stageKey,
      sort: sIdx,
      titleEn: st.titleEn,
      titleCn: st.titleCn,
      titleTw: st.titleTw || st.titleCn,
      levelRange: st.levelRange,
      ascendancyOrderJson: JSON.stringify(ascOrder),
      keystonesJson: JSON.stringify(keystones),
      skillGroupsJson: JSON.stringify(skillGroups),
      regexPresetJson: st.regexPreset ? JSON.stringify(st.regexPreset) : null,
      passiveNodesJson: pv ? JSON.stringify(pv.passiveNodes) : null,
      ascendancyNodesJson: pv ? JSON.stringify(pv.ascendancyNodes) : null,
      passiveMetaJson: pv ? JSON.stringify(pv.passiveMeta) : null,
      notesEn: st.notesEn || '',
      notesCn: st.notesCn || '',
      notesTw: st.notesTw || st.notesCn || '',
      slots
    }
  })

  if (stages.length === 0) throw new Error(`[build-builds] ${ctx} 至少需要 1 个阶段`)

  const searchKey = buildSearchKey(
    [titleEn, archetype.nameEn, archetype.ascendancyEn, archetype.classCode, raw.track, ...skillSearchTokens.en, ...uniqueSearchTokens.en].join(' '),
    [titleCn, archetype.nameCn, archetype.ascendancyCn, ...skillSearchTokens.cn, ...uniqueSearchTokens.cn],
    [titleTw, archetype.nameTw, archetype.ascendancyTw, ...skillSearchTokens.tw, ...uniqueSearchTokens.tw]
  )

  return {
    row: {
      id: raw.id,
      archetypeId: archetype.id,
      track: raw.track,
      leagueId: raw.leagueId || (raw.track === 'standard' ? 'Standard' : 'Conquerors of Wraeclast'),
      gameVersion: raw.gameVersion || '1.0.0',
      status: raw.status || 'active',
      stageScope: raw.stageScope || 'both',
      transitionType: raw.transitionType || 'direct',
      titleEn,
      titleCn,
      titleTw,
      mainSkillId: mainGem.id,
      ratingsJson: JSON.stringify(raw.ratings),
      ninjaStatsJson: raw.ninjaStats ? JSON.stringify(raw.ninjaStats) : null,
      patchDeltaJson: raw.patchDelta ? JSON.stringify(raw.patchDelta) : null,
      transitionNoteEn: raw.transitionNoteEn || null,
      transitionNoteCn: raw.transitionNoteCn || null,
      transitionNoteTw: raw.transitionNoteTw || raw.transitionNoteCn || null,
      pobCode: raw.pobCode || null,
      ingameBuildJson: raw.ingameBuild ? JSON.stringify(raw.ingameBuild) : null,
      sort: raw.sort ?? sortIdx,
      updatedAt: raw.updatedAt || new Date().toISOString().slice(0, 10),
      searchKey
    },
    stages
  }
}

export function runBuildBuilds({ dbPath = DB_PATH, dryRun = DRY_RUN } = {}) {
  if (!existsSync(dbPath)) throw new Error(`[build-builds] 找不到数据库：${dbPath}`)
  const db = new DatabaseSync(dbPath, { readOnly: dryRun })
  try {
    const lookups = loadDbLookups(db)
    const passiveGraph = loadPassiveGraph(db)
    const { archDoc, passivePlans, seasonDocs } = loadSourceFiles()

    const archMap = new Map()
    const compiledArchetypes = []
    for (let i = 0; i < archDoc.archetypes.length; i++) {
      const a = archDoc.archetypes[i]
      const mainGem = resolveGem(lookups, a.mainSkill, `archetype:${a.id}.mainSkill`)
      // 校验 filterHints 中的暗金名均存在
      const uniqueNames = a.filterHints?.uniqueNames || []
      const uniqueBaseTypes = []
      for (const uName of uniqueNames) {
        const u = resolveUnique(lookups, uName, `archetype:${a.id}.filterHints.uniqueNames`)
        if (u.base_en && !uniqueBaseTypes.includes(u.base_en)) uniqueBaseTypes.push(u.base_en)
      }
      const filterHints = {
        baseClasses: a.filterHints?.baseClasses || [],
        armourDefences: a.filterHints?.armourDefences || [],
        uniqueNames,
        uniqueBaseTypes
      }
      const searchKey = buildSearchKey(
        [a.nameEn, a.ascendancyEn, a.classCode, mainGem.name_en, ...(a.playstyleTags || []), ...(a.damageTypes || [])].join(' '),
        [a.nameCn, a.ascendancyCn, mainGem.name_cn],
        [a.nameTw || a.nameCn, a.ascendancyTw || a.ascendancyCn, mainGem.name_tw]
      )
      archMap.set(a.id, a)
      compiledArchetypes.push({
        id: a.id,
        slug: a.slug,
        nameEn: a.nameEn,
        nameCn: a.nameCn,
        nameTw: a.nameTw || a.nameCn,
        classCode: a.classCode,
        ascendancyEn: a.ascendancyEn,
        ascendancyCn: a.ascendancyCn,
        ascendancyTw: a.ascendancyTw || a.ascendancyCn,
        mainSkillId: mainGem.id,
        playstyleTags: JSON.stringify(a.playstyleTags || []),
        damageTypes: JSON.stringify(a.damageTypes || []),
        defenceLayers: JSON.stringify(a.defenceLayers || []),
        summaryEn: a.summaryEn,
        summaryCn: a.summaryCn,
        summaryTw: a.summaryTw || a.summaryCn,
        mechanicsJson: JSON.stringify(a.mechanics || []),
        avoidMapModsJson: JSON.stringify(a.avoidMapMods || []),
        filterHintsJson: JSON.stringify(filterHints),
        introducedVersion: a.introducedVersion || '0.1.0',
        sort: a.sort ?? i,
        searchKey
      })
    }

    const compiledEntries = []
    // 1. Standard 轨道条目
    for (let i = 0; i < (archDoc.standardEntries || []).length; i++) {
      const raw = { ...archDoc.standardEntries[i], track: 'standard' }
      const arch = archMap.get(raw.archetypeId)
      if (!arch) throw new Error(`[build-builds] standardEntry ${raw.id} 引用未知 archetypeId=${raw.archetypeId}`)
      const plan = passivePlans[arch.id]
      if (!plan) throw new Error(`[build-builds] 缺少流派 ${arch.id} 的天赋树方案（passive-plans.json）`)
      compiledEntries.push(compileEntry(raw, arch, lookups, passiveGraph, plan, i))
    }
    // 2. Season 轨道条目
    for (const { file, doc } of seasonDocs) {
      const leagueId = doc.leagueId
      const gameVersion = doc.gameVersion
      for (let i = 0; i < (doc.entries || []).length; i++) {
        const raw = {
          leagueId,
          gameVersion,
          ...doc.entries[i],
          track: 'season'
        }
        const arch = archMap.get(raw.archetypeId)
        if (!arch) throw new Error(`[build-builds] season(${file}) ${raw.id} 引用未知 archetypeId=${raw.archetypeId}`)
        const plan = passivePlans[arch.id]
        if (!plan) throw new Error(`[build-builds] 缺少流派 ${arch.id} 的天赋树方案（passive-plans.json）`)
        compiledEntries.push(compileEntry(raw, arch, lookups, passiveGraph, plan, i))
      }
    }

    const stageCount = compiledEntries.reduce((s, e) => s + e.stages.length, 0)
    const slotCount = compiledEntries.reduce((s, e) => s + e.stages.reduce((ss, st) => ss + st.slots.length, 0), 0)

    if (dryRun) {
      console.log(
        `[build-builds] ✓ DRY-RUN 校验通过：archetypes=${compiledArchetypes.length}, entries=${compiledEntries.length}, stages=${stageCount}, slots=${slotCount}`
      )
      return { archetypes: compiledArchetypes.length, entries: compiledEntries.length, stages: stageCount, slots: slotCount }
    }

    db.exec('PRAGMA foreign_keys = ON;')
    db.exec('BEGIN')
    try {
      for (const tbl of BUILDS_TABLES) db.exec(`DROP TABLE IF EXISTS ${tbl}`)
      db.exec(BUILDS_DDL)
      db.exec(INDEX_DDL)

      const insArch = db.prepare(`
        INSERT INTO build_archetype (
          id, slug, name_en, name_cn, name_tw, class_code, ascendancy_en, ascendancy_cn, ascendancy_tw,
          main_skill_id, playstyle_tags, damage_types, defence_layers, summary_en, summary_cn, summary_tw,
          mechanics_json, avoid_map_mods_json, filter_hints_json, introduced_version, sort, search_key
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      `)
      for (const a of compiledArchetypes) {
        insArch.run(
          a.id, a.slug, a.nameEn, a.nameCn, a.nameTw, a.classCode, a.ascendancyEn, a.ascendancyCn, a.ascendancyTw,
          a.mainSkillId, a.playstyleTags, a.damageTypes, a.defenceLayers, a.summaryEn, a.summaryCn, a.summaryTw,
          a.mechanicsJson, a.avoidMapModsJson, a.filterHintsJson, a.introducedVersion, a.sort, a.searchKey
        )
      }

      const insEntry = db.prepare(`
        INSERT INTO build_entry (
          id, archetype_id, track, league_id, game_version, status, stage_scope, transition_type,
          title_en, title_cn, title_tw, main_skill_id, ratings_json, ninja_stats_json, patch_delta_json,
          transition_note_en, transition_note_cn, transition_note_tw, pob_code, ingame_build_json, sort, updated_at, search_key
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      `)
      const insStage = db.prepare(`
        INSERT INTO build_stage (
          id, build_id, stage_key, sort, title_en, title_cn, title_tw, level_range,
          ascendancy_order_json, keystones_json, skill_groups_json, regex_preset_json,
          passive_nodes_json, ascendancy_nodes_json, passive_meta_json,
          notes_en, notes_cn, notes_tw
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      `)
      const insSlot = db.prepare(`
        INSERT INTO build_slot_item (
          id, stage_id, sort, slot, item_kind, item_id, is_required,
          base_code, armour_cat, item_level, craft_targets_json, note_en, note_cn, note_tw
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      `)

      for (const { row: e, stages } of compiledEntries) {
        insEntry.run(
          e.id, e.archetypeId, e.track, e.leagueId, e.gameVersion, e.status, e.stageScope, e.transitionType,
          e.titleEn, e.titleCn, e.titleTw, e.mainSkillId, e.ratingsJson, e.ninjaStatsJson, e.patchDeltaJson,
          e.transitionNoteEn, e.transitionNoteCn, e.transitionNoteTw, e.pobCode, e.ingameBuildJson, e.sort, e.updatedAt, e.searchKey
        )
        for (const st of stages) {
          insStage.run(
            st.id, st.buildId, st.stageKey, st.sort, st.titleEn, st.titleCn, st.titleTw, st.levelRange,
            st.ascendancyOrderJson, st.keystonesJson, st.skillGroupsJson, st.regexPresetJson,
            st.passiveNodesJson, st.ascendancyNodesJson, st.passiveMetaJson,
            st.notesEn, st.notesCn, st.notesTw
          )
          for (const sl of st.slots) {
            insSlot.run(
              sl.id, sl.stageId, sl.sort, sl.slot, sl.itemKind, sl.itemId, sl.isRequired,
              sl.baseCode, sl.armourCat, sl.itemLevel, sl.craftTargetsJson, sl.noteEn, sl.noteCn, sl.noteTw
            )
          }
        }
      }

      const upMeta = db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)')
      upMeta.run('schema_version', String(SCHEMA_VERSION))
      upMeta.run('builds_built_at', new Date().toISOString())
      upMeta.run(
        'schema_note',
        'v8 物品中心 32 表：在 v7 基础上为官方 1.0 天赋树补齐节点图集图标、Mastery 簇心纹章与弧形轨道圆心坐标；详见 pipeline/lib/schema.mjs 与 doc/architecture/database/design.md'
      )
      db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }

    const fk = db.prepare('PRAGMA foreign_key_check').all()
    if (fk.length > 0) throw new Error(`[build-builds] foreign_key_check 违规 ${fk.length} 处: ${JSON.stringify(fk[0])}`)
    const qc = db.prepare('PRAGMA quick_check').get()
    if (Object.values(qc)[0] !== 'ok') throw new Error(`[build-builds] quick_check 失败: ${JSON.stringify(qc)}`)
    db.exec('ANALYZE')

    console.log(
      `[build-builds] ✓ 写入 ${dbPath} (schema v${SCHEMA_VERSION})：archetypes=${compiledArchetypes.length}, entries=${compiledEntries.length}, stages=${stageCount}, slots=${slotCount}`
    )
    return { archetypes: compiledArchetypes.length, entries: compiledEntries.length, stages: stageCount, slots: slotCount }
  } finally {
    db.close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runBuildBuilds()
}
