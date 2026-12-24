/**
 * 热门 Build 赛季维护半自动助手（开发者本地使用；不在用户客户端运行）：
 *   1. --audit（默认）：对照当前 shared/data/game.db 体检全部 Standard / Season BD，报告断链宝石/暗金/词缀与阶段完整度；
 *   2. --import-snapshot <snapshot.json> --season <file.json>：合入本地保存的 poe.ninja 天梯快照（占比/角色数/快照期）并重排热度；
 *   3. --rollover --from <old.json> --to <new.json> --league "<League>" --version "<ver>"：
 *      换季归档：将上季 Season 优秀条目沉淀进 archetypes.json（Standard 轨道），并基于原型生成新赛季草稿文件待复核。
 *
 * 用法：
 *   npm run builds:sync-ninja
 *   node pipeline/build-builds/sync-ninja.mjs --import-snapshot snapshot.json --season 1.0-conquerors.json
 *   node pipeline/build-builds/sync-ninja.mjs --rollover --from 1.0-conquerors.json --to 1.1-next.json --league "Next League" --version "1.1.0"
 * author: wangjie
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runBuildBuilds } from './index.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const DATA_DIR = join(HERE, 'data')
const ARCHETYPES_PATH = join(DATA_DIR, 'archetypes.json')
const SEASONS_DIR = join(DATA_DIR, 'seasons')

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

const IMPORT_SNAP = flag('--import-snapshot')
const SEASON_FILE = flag('--season') || '1.0-conquerors.json'
const DO_ROLLOVER = args.includes('--rollover')

if (IMPORT_SNAP) {
  const snapPath = resolve(process.cwd(), IMPORT_SNAP)
  const targetPath = join(SEASONS_DIR, SEASON_FILE)
  if (!existsSync(snapPath)) throw new Error(`找不到快照文件：${snapPath}`)
  if (!existsSync(targetPath)) throw new Error(`找不到赛季文件：${targetPath}`)

  const snap = JSON.parse(readFileSync(snapPath, 'utf8'))
  const records = Array.isArray(snap) ? snap : snap.entries || []
  const byId = new Map(records.map((r) => [r.id || r.archetypeId || r.slug, r]))

  const seasonDoc = JSON.parse(readFileSync(targetPath, 'utf8'))
  let updated = 0
  for (const entry of seasonDoc.entries || []) {
    const hit = byId.get(entry.id) || byId.get(entry.archetypeId)
    if (!hit) continue
    entry.ninjaStats = {
      ...(entry.ninjaStats || {}),
      ...(hit.sharePct !== undefined ? { sharePct: Number(hit.sharePct) } : {}),
      ...(hit.charCount !== undefined ? { charCount: Number(hit.charCount) } : {}),
      ...(hit.snapshot ? { snapshot: hit.snapshot } : {}),
      ...(hit.verifiedAt ? { verifiedAt: hit.verifiedAt } : { verifiedAt: new Date().toISOString().slice(0, 10) }),
      ...(hit.hcViable !== undefined ? { hcViable: Boolean(hit.hcViable) } : {}),
      ...(hit.ssfViable !== undefined ? { ssfViable: Boolean(hit.ssfViable) } : {})
    }
    entry.updatedAt = new Date().toISOString().slice(0, 10)
    updated++
  }
  seasonDoc.entries.sort((a, b) => (b.ninjaStats?.sharePct ?? 0) - (a.ninjaStats?.sharePct ?? 0))
  seasonDoc.entries.forEach((e, i) => { e.sort = i })
  writeFileSync(targetPath, JSON.stringify(seasonDoc, null, 2) + '\n')
  console.log(`[sync-ninja] ✓ 已合入 ${updated} 条快照统计并重排 → ${targetPath}`)
  runBuildBuilds({ dryRun: true })
} else if (DO_ROLLOVER) {
  const fromFile = flag('--from')
  const toFile = flag('--to')
  const leagueId = flag('--league')
  const gameVersion = flag('--version')
  if (!fromFile || !toFile || !leagueId || !gameVersion) {
    throw new Error('用法：--rollover --from <old.json> --to <new.json> --league "<League>" --version "<ver>"')
  }
  const fromDoc = JSON.parse(readFileSync(join(SEASONS_DIR, fromFile), 'utf8'))
  const archDoc = JSON.parse(readFileSync(ARCHETYPES_PATH, 'utf8'))
  const stdByArch = new Map((archDoc.standardEntries || []).map((e) => [e.archetypeId, e]))

  let promoted = 0
  archDoc.standardEntries = archDoc.standardEntries || []
  for (const se of fromDoc.entries || []) {
    const stdEntry = {
      ...se,
      id: `std-${se.archetypeId}`,
      leagueId: 'Standard',
      gameVersion: fromDoc.gameVersion,
      status: 'archived',
      ninjaStats: null,
      patchDelta: null,
      updatedAt: new Date().toISOString().slice(0, 10)
    }
    const existing = stdByArch.get(se.archetypeId)
    if (existing) {
      Object.assign(existing, stdEntry)
    } else {
      archDoc.standardEntries.push(stdEntry)
      stdByArch.set(se.archetypeId, stdEntry)
    }
    promoted++
  }
  archDoc.standardEntries.forEach((e, i) => { e.sort = i })
  writeFileSync(ARCHETYPES_PATH, JSON.stringify(archDoc, null, 2) + '\n')

  const slug = leagueId.toLowerCase().replace(/[^a-z0-9]+/g, '')
  const nextDoc = {
    leagueId,
    leagueSlug: slug,
    gameVersion,
    generatedAt: new Date().toISOString().slice(0, 10),
    entries: (fromDoc.entries || []).map((se, i) => ({
      ...se,
      id: `${slug}-${se.archetypeId}`,
      leagueId,
      gameVersion,
      status: 'needs_update',
      ninjaStats: {
        ...(se.ninjaStats || {}),
        sharePct: 0,
        charCount: 0,
        snapshot: 'day1_3',
        verifiedAt: new Date().toISOString().slice(0, 10),
        leagueSlug: slug
      },
      patchDelta: {
        fromVersion: fromDoc.gameVersion,
        summaryEn: `Pending ${gameVersion} verification against patch notes & poe.ninja Day 2 snapshot.`,
        summaryCn: `待结合 ${gameVersion} 更新日志与 poe.ninja 开服快照复核改动。`,
        summaryTw: `待結合 ${gameVersion} 更新日誌與 poe.ninja 開服快照複核改動。`,
        changes: []
      },
      sort: i
    }))
  }
  const outPath = join(SEASONS_DIR, toFile)
  writeFileSync(outPath, JSON.stringify(nextDoc, null, 2) + '\n')
  console.log(`[sync-ninja] ✓ 换季完成：沉淀 ${promoted} 条 Standard 记录，已生成新赛季草稿 → ${outPath}`)
} else {
  // 默认：对照 game.db 做只读全量体检
  const summary = runBuildBuilds({ dryRun: true })
  console.log('[sync-ninja] ✓ 全量强引用体检通过:', summary)
}
