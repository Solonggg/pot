/**
 * PoE2 大版本更新自动差异雷达（Patch Radar）：
 * 对比当前仓库 shared/data/game.db + shared/data/dat-schema.json 与多路外部实时信号，
 * 一键列出每次 PoE2 大版本/赛季到底改了什么（新联盟、新底材/新传奇/新通货、新词缀 stat、
 * 新筛选器、poe2scout 新分类、poe-tool-dev/dat-schema 表列偏移漂移、本地解包 .datc64 金丝雀检验）。
 *
 * 只读探测、无副作用，网络异常时逐项降级并清晰标注，不中断其余探针。
 * 用法：
 *   npm run patch:radar
 *   node pipeline/patch-radar.mjs [--game-dir E:/poe2-unpacked/steam] [--out patch-diff-report.md] [--json]
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const DB_PATH = resolve(ROOT, 'shared/data/game.db')
const DAT_SCHEMA_PATH = resolve(ROOT, 'shared/data/dat-schema.json')
const UA = 'Pot/0.1 (contact: qq723201931@gmail.com)'

const args = process.argv.slice(2)
const getFlag = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const OUT_JSON = args.includes('--json')
const OUT_FILE = getFlag('--out')
const GAME_DIR = getFlag('--game-dir') || process.env.POT_GAME_UNPACKED || ''

async function fetchJson(url, timeoutMs = 20_000) {
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: ac.signal
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

/** PoE2 64 位列宽，与 src/shared/datc64/schema-reader.ts 保持同源规则 */
function colWidth(type, isArray = false) {
  if (isArray || String(type).startsWith('array:')) return 16
  switch (type) {
    case 'bool': return 1
    case 'i16': case 'u16': return 2
    case 'i32': case 'u32': case 'f32': case 'enumrow': return 4
    case 'foreignrow': return 16
    default: return 8
  }
}

function loadLocalSnapshot() {
  const db = new DatabaseSync(DB_PATH, { readOnly: true })
  try {
    const meta = Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value]))
    const leagues = new Set(db.prepare("SELECT id FROM league WHERE realm='poe2'").all().map((r) => r.id))
    const statHashes = new Set(db.prepare('SELECT DISTINCT hash FROM modifier_stat').all().map((r) => r.hash))
    const marketCurIds = new Set(db.prepare('SELECT market_id FROM item WHERE market_id IS NOT NULL').all().map((r) => r.market_id))
    const baseTypes = new Set(db.prepare("SELECT type_en FROM trade_item WHERE is_unique = 0").all().map((r) => r.type_en))
    const uniques = new Set(db.prepare("SELECT name_en FROM trade_item WHERE is_unique = 1 AND name_en IS NOT NULL").all().map((r) => r.name_en))
    const filterKeys = new Set(db.prepare("SELECT group_id || '.' || id k FROM market_filter").all().map((r) => r.k))
    const skillDirs = new Set(db.prepare('SELECT LOWER(dir) d FROM item_skill_effect').all().map((r) => r.d))
    return { meta, leagues, statHashes, marketCurIds, baseTypes, uniques, filterKeys, skillDirs }
  } finally {
    db.close()
  }
}

async function probeTrade2(local) {
  const base = 'https://www.pathofexile.com/api/trade2/data'
  const out = { ok: true, errors: [], leagues: {}, items: {}, stats: {}, currencies: {}, filters: {} }
  const fetchSafe = async (ep) => {
    try {
      return await fetchJson(`${base}/${ep}`)
    } catch (e) {
      out.errors.push(`trade2/${ep}: ${e instanceof Error ? e.message : String(e)}`)
      return null
    }
  }
  const [leaguesRes, itemsRes, statsRes, staticRes, filtersRes] = await Promise.all([
    fetchSafe('leagues'),
    fetchSafe('items'),
    fetchSafe('stats'),
    fetchSafe('static'),
    fetchSafe('filters')
  ])

  if (leaguesRes?.result) {
    const remote = new Set(leaguesRes.result.filter((l) => l.realm === 'poe2').map((l) => l.id))
    out.leagues = {
      added: [...remote].filter((x) => !local.leagues.has(x)),
      removed: [...local.leagues].filter((x) => !remote.has(x)),
      remoteCount: remote.size
    }
  }

  if (itemsRes?.result) {
    const remoteBases = new Set()
    const remoteUniques = new Set()
    for (const grp of itemsRes.result) {
      for (const e of grp.entries ?? []) {
        if (e.flags?.unique && e.name) remoteUniques.add(e.name)
        else if (e.type) remoteBases.add(e.type)
      }
    }
    out.items = {
      addedBases: [...remoteBases].filter((x) => !local.baseTypes.has(x)),
      addedUniques: [...remoteUniques].filter((x) => !local.uniques.has(x)),
      remoteBaseCount: remoteBases.size,
      remoteUniqueCount: remoteUniques.size
    }
  }

  if (statsRes?.result) {
    const remoteHashes = new Set()
    for (const grp of statsRes.result) {
      for (const e of grp.entries ?? []) {
        const dot = String(e.id ?? '').indexOf('.')
        remoteHashes.add(dot >= 0 ? e.id.slice(dot + 1) : e.id)
      }
    }
    out.stats = {
      addedCount: [...remoteHashes].filter((x) => !local.statHashes.has(x)).length,
      removedCount: [...local.statHashes].filter((x) => !remoteHashes.has(x)).length,
      sampleAdded: [...remoteHashes].filter((x) => !local.statHashes.has(x)).slice(0, 15),
      remoteCount: remoteHashes.size
    }
  }

  if (staticRes?.result) {
    const remoteCur = new Set()
    for (const grp of staticRes.result) {
      for (const e of grp.entries ?? []) if (e.id) remoteCur.add(e.id)
    }
    out.currencies = {
      added: [...remoteCur].filter((x) => !local.marketCurIds.has(x)),
      remoteCount: remoteCur.size
    }
  }

  if (filtersRes?.result) {
    const remoteFilters = new Set()
    for (const grp of filtersRes.result) {
      for (const f of grp.filters ?? []) remoteFilters.add(`${grp.id}.${f.id}`)
    }
    out.filters = {
      added: [...remoteFilters].filter((x) => !local.filterKeys.has(x)),
      removed: [...local.filterKeys].filter((x) => !remoteFilters.has(x))
    }
  }

  if (out.errors.length === 5) out.ok = false
  return out
}

async function probePoe2Scout(local) {
  try {
    const leagues = await fetchJson('https://api.poe2scout.com/poe2/Leagues')
    const current = leagues.find((l) => l.IsCurrent) ?? leagues[0]
    const cats = current
      ? await fetchJson(`https://api.poe2scout.com/poe2/Leagues/${encodeURIComponent(current.Value)}/Items/Categories`)
      : { CurrencyCategories: [], UniqueCategories: [] }
    const leagueNames = leagues.map((l) => l.Value)
    return {
      ok: true,
      currentLeague: current?.Value ?? null,
      addedLeagues: leagueNames.filter((l) => !local.leagues.has(l)),
      currencyCategories: (cats.CurrencyCategories ?? []).map((c) => c.ApiId),
      uniqueCategories: (cats.UniqueCategories ?? []).map((c) => c.ApiId)
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

async function probeDatSchema() {
  if (!existsSync(DAT_SCHEMA_PATH)) return { ok: false, error: '缺少 shared/data/dat-schema.json' }
  const potSchema = JSON.parse(readFileSync(DAT_SCHEMA_PATH, 'utf8'))
  try {
    const remote = await fetchJson('https://github.com/poe-tool-dev/dat-schema/releases/latest/download/schema.min.json', 60_000)
    const poe2Tables = new Map()
    for (const t of remote.tables ?? []) {
      if ((t.validFor ?? 0) & 2) poe2Tables.set(t.name, t)
    }
    const diffs = []
    for (const [name, def] of Object.entries(potSchema.tables)) {
      const rt = poe2Tables.get(name)
      if (!rt) {
        diffs.push({ table: name, status: 'missing_in_community_schema' })
        continue
      }
      let off = 0
      const rCols = {}
      for (const c of rt.columns ?? []) {
        if (c.name) rCols[c.name] = { offset: off, type: c.array ? `array:${c.type}` : c.type }
        off += colWidth(c.type, !!c.array)
      }
      const colDiffs = []
      for (const [colName, colDef] of Object.entries(def.columns)) {
        const hit = rCols[colName]
        if (hit && hit.offset !== colDef.offset) {
          colDiffs.push({ column: colName, potOffset: colDef.offset, communityOffset: hit.offset })
        }
      }
      if (colDiffs.length) diffs.push({ table: name, status: 'offset_diff', rowLen: off, colDiffs })
    }
    return { ok: true, communityVersion: remote.version ?? null, createdAt: remote.createdAt ?? null, diffs }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

function probeLocalGameDir(gameDir) {
  if (!gameDir || !existsSync(gameDir)) return { skipped: true, reason: '未指定或找不到本地解包目录（可通过 --game-dir 或 POT_GAME_UNPACKED 传入）' }
  const potSchema = JSON.parse(readFileSync(DAT_SCHEMA_PATH, 'utf8'))
  const tableChecks = []
  const BOUNDARY = Buffer.alloc(8, 0xbb)
  for (const [name, def] of Object.entries(potSchema.tables)) {
    const full = join(gameDir, def.path)
    if (!existsSync(full)) {
      tableChecks.push({ table: name, ok: false, reason: `缺少文件 ${def.path}` })
      continue
    }
    const buf = readFileSync(full)
    const rowCount = buf.readUInt32LE(0)
    const varBase = buf.indexOf(BOUNDARY)
    const rowLen = rowCount > 0 && varBase >= 4 ? (varBase - 4) / rowCount : 0
    let ok = Number.isInteger(rowLen) && (!def.minRows || rowCount >= def.minRows)
    let reason = ok ? 'ok' : `rowCount=${rowCount}, rowLen=${rowLen}`
    if (ok) {
      for (const [colName, col] of Object.entries(def.columns)) {
        const end = col.offset + colWidth(col.type)
        if (end > rowLen) {
          ok = false
          reason = `${colName} 偏移(${end}) > rowLen(${rowLen})`
          break
        }
      }
    }
    tableChecks.push({ table: name, ok, rowCount, rowLen, reason })
  }

  // 扫描潜在新增 Boss 特效目录，提醒人工核验 EFFECT_PROTECTED_PREFIXES
  const monsterFxDir = join(gameDir, 'metadata/effects/monsters')
  const monsterDirs = existsSync(monsterFxDir)
    ? readdirSync(monsterFxDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
    : []

  return { skipped: false, gameDir, tableChecks, monsterFxSubdirsCount: monsterDirs.length }
}

function formatMarkdown(report) {
  const lines = [
    `# PoE2 Patch Radar 差异报告`,
    ``,
    `- 生成时间：${report.generatedAt}`,
    `- 本地库版本：\`game_version=${report.local.gameVersion}\` · \`data_rev=${report.local.dataRev}\``,
    ``
  ]
  const t2 = report.trade2
  lines.push(`## 1. 官方 Trade2 API 差异`)
  if (!t2.ok) {
    lines.push(`- ⚠️ 请求全部失败：${t2.errors.join('; ')}`)
  } else {
    if (t2.errors.length) lines.push(`- ⚠️ 部分接口异常：${t2.errors.join('; ')}`)
    lines.push(`- **赛季**：新增 ${t2.leagues.added?.length ?? 0} 个（${(t2.leagues.added ?? []).join(', ') || '无'}）；下线 ${t2.leagues.removed?.length ?? 0} 个`)
    lines.push(`- **物品**：新增底材 ${t2.items.addedBases?.length ?? 0} 个，新增暗金 ${t2.items.addedUniques?.length ?? 0} 个`)
    if (t2.items.addedBases?.length) lines.push(`  - 底材样例：${t2.items.addedBases.slice(0, 12).join(', ')}`)
    if (t2.items.addedUniques?.length) lines.push(`  - 暗金样例：${t2.items.addedUniques.slice(0, 12).join(', ')}`)
    lines.push(`- **通货**：新增 ${t2.currencies.added?.length ?? 0} 个（${(t2.currencies.added ?? []).slice(0, 15).join(', ') || '无'}）`)
    lines.push(`- **词缀 Stat**：新增 ${t2.stats.addedCount ?? 0} 条，移除 ${t2.stats.removedCount ?? 0} 条`)
    lines.push(`- **筛选器 Filter**：新增 ${t2.filters.added?.length ?? 0} 个（${(t2.filters.added ?? []).join(', ') || '无'}）`)
  }
  lines.push(``)

  const sc = report.poe2scout
  lines.push(`## 2. poe2scout 行情源差异`)
  if (!sc.ok) {
    lines.push(`- ⚠️ 探针失败：${sc.error}`)
  } else {
    lines.push(`- 当前赛季：\`${sc.currentLeague}\`（新增联盟：${sc.addedLeagues.join(', ') || '无'}）`)
    lines.push(`- 通货分类 (${sc.currencyCategories.length})：${sc.currencyCategories.join(', ')}`)
    lines.push(`- 暗金分类 (${sc.uniqueCategories.length})：${sc.uniqueCategories.join(', ')}`)
  }
  lines.push(``)

  const ds = report.datSchema
  lines.push(`## 3. .datc64 社区 Schema 比对（poe-tool-dev/dat-schema）`)
  if (!ds.ok) {
    lines.push(`- ⚠️ 探针失败：${ds.error}`)
  } else if (ds.diffs.length === 0) {
    lines.push(`- ✓ Pot 全部 12 张核心表与社区最新 schema 偏移一致`)
  } else {
    lines.push(`- ⚠️ 发现 ${ds.diffs.length} 张表存在偏移差异（注意：Mods 等表可能含实测校准，请结合解包金丝雀复核）：`)
    for (const d of ds.diffs) {
      if (d.colDiffs) {
        lines.push(`  - **${d.table}** (rowLen=${d.rowLen}): ${d.colDiffs.map((c) => `${c.column} pot=${c.potOffset} vs community=${c.communityOffset}`).join(', ')}`)
      } else {
        lines.push(`  - **${d.table}**: ${d.status}`)
      }
    }
  }
  lines.push(``)

  const gd = report.localGame
  lines.push(`## 4. 本地解包客户端金丝雀检查`)
  if (gd.skipped) {
    lines.push(`- ℹ️ ${gd.reason}`)
  } else {
    for (const tc of gd.tableChecks) {
      lines.push(`- ${tc.ok ? '✓' : '✗'} **${tc.table}**：${tc.reason}（rows=${tc.rowCount ?? 0}, rowLen=${tc.rowLen ?? 0}）`)
    }
    lines.push(`- 怪物特效目录数：${gd.monsterFxSubdirsCount}`)
  }

  lines.push(``, `## 5. 推荐标准同步顺序`, `1. \`POT_REFRESH=1 npm run pipeline:modifier\``, `2. \`POT_REFRESH=1 npm run pipeline:craft\``, `3. \`npm run pipeline:atlas\`（有解包时）`, `4. \`POT_REFRESH=1 npm run pipeline:items\``, `5. \`POT_REFRESH=1 node pipeline/build-fx-skills/index.mjs\``, `6. \`node pipeline/migrate-v5.mjs --game-version <新版本号> --data-rev <YYYYMMDD.1>\``, `7. \`node pipeline/check-data-consistency.mjs --accept-baseline\``, `8. \`npm run export:ios-strings && npm run pipeline:manifest\``, `9. \`git add shared/ ios/Resources/strings.json && git commit && git push\``)
  return lines.join('\n') + '\n'
}

const local = loadLocalSnapshot()
const [trade2, poe2scout, datSchema] = await Promise.all([
  probeTrade2(local),
  probePoe2Scout(local),
  probeDatSchema()
])
const localGame = probeLocalGameDir(GAME_DIR)

const report = {
  generatedAt: new Date().toISOString(),
  local: {
    gameVersion: local.meta.game_version ?? '',
    dataRev: local.meta.data_rev ?? ''
  },
  trade2,
  poe2scout,
  datSchema,
  localGame
}

const output = OUT_JSON ? JSON.stringify(report, null, 2) + '\n' : formatMarkdown(report)
if (OUT_FILE) {
  writeFileSync(resolve(OUT_FILE), output)
  console.log(`[patch-radar] ✓ 报告已写入 ${resolve(OUT_FILE)}`)
} else {
  process.stdout.write(output)
}
