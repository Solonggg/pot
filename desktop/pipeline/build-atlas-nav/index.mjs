/**
 * 异界导航（PoE2 1.0 征服者招募兵种 + 玩家藏身处奖励三语词典）数据构建管线。
 * 数据来源：Steam/独立客户端 Bundles2（经 pot-bundle.exe 只读提取）或已解包目录，PoE2DB 兵种页。
 * 写入目标：shared/data/game.db 的 conquerors_troop / conquerors_recruit / hideout_reward。
 *
 * 用法：
 *   node pipeline/build-atlas-nav/index.mjs [游戏根目录或 Bundles2 或解包目录]
 *   node pipeline/build-atlas-nav/index.mjs --details-only  单独刷新现有目录的 PoE2DB 资料
 *
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as OpenCC from 'opencc-js'
import { ATLAS_NAV_DDL, ATLAS_NAV_TABLES } from '../lib/schema.mjs'
import { buildSearchKey } from '../lib/search-key.mjs'
import { loadTroopDetails } from './troops.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const GAME_DB = resolve(ROOT, '../shared/data/game.db')
const ASSETS = resolve(ROOT, '../shared/assets')
const SIDECAR = resolve(ROOT, 'resources/bin/pot-bundle.exe')
const tw2s = OpenCC.Converter({ from: 'tw', to: 'cn' })

const REQUIRED_PATHS = [
  'data/balance/conquerorstrooptypes.datc64',
  'data/balance/traditional chinese/conquerorstrooptypes.datc64',
  'data/balance/conquerorsatlasrecruits.datc64',
  'data/balance/conquerorsfactions.datc64',
  'data/balance/traditional chinese/conquerorsfactions.datc64',
  'data/balance/conquerorstrooptags.datc64',
  'data/balance/traditional chinese/conquerorstrooptags.datc64',
  'data/balance/endgameplayerhideoutrewards.datc64',
  'data/balance/traditional chinese/endgameplayerhideoutrewards.datc64'
]

/** 国服/简中社区高频兵种主名与检索别名（优先匹配国内玩家搜索习惯）。 */
const TROOP_CN_OVERRIDES = {
  'Vampire/ExecratusSpear': { cn: '咒逐者长斧手', aliases: ['诅咒黎明教团戟兵', '长斧手', '戟兵', '咒逐者'] },
  'Ezomyte/PictFemaleBow': { cn: '邪教射手', aliases: ['咒逐者射手', '弓手'] },
  'Ezomyte/PictFemaleStaff': { cn: '邪教女巫', aliases: ['咒逐者女巫'] },
  'Ezomyte/PictFemaleStaffUpgraded': { cn: '邪教占卜师', aliases: ['咒逐者占卜师'] },
  'Ezomyte/CountessDreamAngel': { cn: '盲信六翼天使', aliases: ['天使', '六翼天使'] },
  'Vampire/ChimeraElite': { cn: '桑古尔龙蜥', aliases: ['奇美拉', '龙蜥'] },
  'Vampire/StigmataArcher': { cn: '血缚弓箭手', aliases: ['血缚弓手'] },
  'Vampire/StigmataAxe': { cn: '血缚执斧者', aliases: ['血缚斧手'] },
  'Factionless/ElephantRhino': { cn: '象龟', aliases: ['巨龟'] },
  'Karui/JadeWomanHalberd': { cn: '荣耀战争大师', aliases: ['翠玉长戟', '战争大师'] },
  'Karui/KaruiCalderaRavagerUpgraded': { cn: '拿马乎毁灭者', aliases: ['火山毁灭者'] }
}

/** 玩家藏身处 T0 追梦奖励（赤金双柱 + 弹窗预警）与简中常用简称。 */
const HIDEOUT_T0_IDS = new Set([
  'Mageblood',
  'Headhunter',
  'CurrencyDuplicatex1', // Mirror of Kalandra
  'KalandrasTouch',
  'Astramentis',
  'DreamFragments',
  'Temporalis',
  'OriginalSin'
])

/** 玩家藏身处 T1 默认高亮奖励（锻金光柱，另可叠加实时物价 ≥ 3D 规则）。 */
const HIDEOUT_T1_IDS = new Set([
  'CurrencyModValuesx3',
  'CurrencyModValuesx5',
  'CurrencyModValuesx10',
  'CurrencyModValuesx1',
  'CurrencyAddEquipmentSocketx10',
  'Ingenuity'
])

/** 高频藏身处奖励简中译名与简称别名。 */
const HIDEOUT_CN_ALIASES = {
  Mageblood: { cn: '魔血', aliases: ['魔血腰带', '法血', 'mb'] },
  Headhunter: { cn: '猎首', aliases: ['猎首腰带', 'hh'] },
  CurrencyDuplicatex1: { cn: '卡兰德的魔镜', aliases: ['魔镜', '镜子', 'mirror'] },
  KalandrasTouch: { cn: '卡兰德之触', aliases: ['魔镜戒', '镜戒'] },
  Astramentis: { cn: '均衡之符', aliases: ['全属性项链', '星团项链'] },
  DreamFragments: { cn: '梦语之痕', aliases: ['梦境碎片'] },
  CurrencyModValuesx1: { cn: '神圣石', aliases: ['神圣', '1d', 'div', 'd'] },
  CurrencyModValuesx3: { cn: '3x 神圣石', aliases: ['3d', '神圣', 'div'] },
  CurrencyModValuesx5: { cn: '5x 神圣石', aliases: ['5d', '神圣', 'div'] },
  CurrencyModValuesx10: { cn: '10x 神圣石', aliases: ['10d', '神圣', 'div'] }
}

function fail(msg) {
  console.error(`❌ ${msg}`)
  process.exit(1)
}

function parseDat(filePath) {
  const b = readFileSync(filePath)
  const n = b.readUInt32LE(0)
  const vb = b.indexOf(Buffer.alloc(8, 0xbb), 4)
  if (vb < 4) fail(`无效 datc64：${filePath}`)
  const rl = n ? (vb - 4) / n : 0
  const at = (r, o) => 4 + r * rl + o
  const str = (off) => {
    const start = vb + off
    if (start < vb || start >= b.length) return ''
    let end = start
    while (end + 1 < b.length && !(b[end] === 0 && b[end + 1] === 0)) end += 2
    return b.toString('utf16le', start, end)
  }
  const fk = (r, o) => {
    const lo = b.readUInt32LE(at(r, o))
    const hi = b.readUInt32LE(at(r, o) + 4)
    return (lo === 0xfefefefe && hi === 0xfefefefe) || hi !== 0 ? null : lo
  }
  const fkArr = (r, o) => {
    const cnt = Number(b.readBigUInt64LE(at(r, o)))
    const off = Number(b.readBigUInt64LE(at(r, o) + 8))
    if (cnt <= 0 || cnt > 64) return []
    const out = []
    for (let i = 0; i < cnt; i++) {
      const p = vb + off + i * 16
      if (p + 8 <= b.length) out.push(Number(b.readBigUInt64LE(p)))
    }
    return out
  }
  return {
    n,
    rl,
    s: (r, o) => str(b.readUInt32LE(at(r, o))),
    i32: (r, o) => b.readInt32LE(at(r, o)),
    u32: (r, o) => b.readUInt32LE(at(r, o)),
    fk,
    fkArr
  }
}

function resolveSources(arg) {
  const candidates = [
    arg,
    process.env.POT_GAME_ROOT,
    'F:/steam/steamapps/common/Path of Exile 2',
    'E:/poe2-unpacked/steam'
  ].filter(Boolean)

  for (const cand of candidates) {
    // 1. 已解包目录（存在 data/balance/conquerorstrooptypes.datc64）
    if (existsSync(join(cand, REQUIRED_PATHS[0]))) {
      const map = {}
      for (const p of REQUIRED_PATHS) map[p] = join(cand, p)
      return { files: map, cleanup: () => {} }
    }
    // 2. 游戏根目录或 Bundles2 目录（经 pot-bundle.exe 提取）
    const root = existsSync(join(cand, 'Bundles2/_.index.bin'))
      ? join(cand, 'Bundles2')
      : existsSync(join(cand, '_.index.bin')) || existsSync(join(cand, 'Content.ggpk'))
        ? (existsSync(join(cand, 'Content.ggpk')) ? join(cand, 'Content.ggpk') : cand)
        : null
    if (root && existsSync(SIDECAR)) {
      const tmp = mkdtempSync(join(tmpdir(), 'pot-atlas-nav-'))
      const out = execFileSync(SIDECAR, ['extract', root, tmp, ...REQUIRED_PATHS], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024
      })
      const line = out.trim().split(/\r?\n/).filter(Boolean).pop() ?? '{}'
      const parsed = JSON.parse(line)
      if (!parsed.ok || parsed.extracted.length !== REQUIRED_PATHS.length) {
        rmSync(tmp, { recursive: true, force: true })
        fail(`提取 1.0 表失败：${JSON.stringify(parsed.failures)}`)
      }
      const map = {}
      REQUIRED_PATHS.forEach((p, i) => { map[p] = parsed.extracted[i] })
      return { files: map, cleanup: () => rmSync(tmp, { recursive: true, force: true }) }
    }
  }
  fail('找不到 PoE2 1.0 游戏目录或解包目录（请传入游戏根目录、Bundles2 或解包路径）')
}

function withPoE2DBNames(key, detail) {
  const { name, faction } = detail.text.cn
  const aliases = buildSearchKey(null, [name, faction], [])
  return [...new Set([...key.split('|'), ...aliases.split('|')])].join('|')
}

async function refreshDetails() {
  const db = new DatabaseSync(GAME_DB)
  try {
    const troops = db.prepare('SELECT * FROM conquerors_troop ORDER BY row_idx').all()
    const recruits = db.prepare('SELECT troop_row, cost FROM conquerors_recruit').all()
    const details = await loadTroopDetails(troops, recruits, ASSETS)
    db.exec('BEGIN')
    if (!Object.hasOwn(troops[0], 'detail_json')) db.exec('ALTER TABLE conquerors_troop ADD COLUMN detail_json TEXT')
    const update = db.prepare('UPDATE conquerors_troop SET detail_json = ?, search_key = ? WHERE row_idx = ?')
    for (const troop of troops) {
      const detail = details.get(troop.row_idx)
      const json = JSON.stringify(detail)
      const key = withPoE2DBNames(troop.search_key, detail)
      if (troop.detail_json !== json || troop.search_key !== key) update.run(json, key, troop.row_idx)
    }
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}

async function main() {
  if (!existsSync(GAME_DB)) fail(`找不到数据库：${GAME_DB}`)
  if (process.argv[2] === '--details-only') return refreshDetails()
  const { files, cleanup } = resolveSources(process.argv[2])
  try {
    const facEn = parseDat(files['data/balance/conquerorsfactions.datc64'])
    const facTw = parseDat(files['data/balance/traditional chinese/conquerorsfactions.datc64'])
    const factions = []
    for (let r = 0; r < facEn.n; r++) {
      const id = facEn.s(r, 0)
      const en = facEn.s(r, 20) || id
      const tw = facTw.s(r, 20) || en
      const cn = tw2s(tw)
      factions.push({ id, en, tw, cn })
    }

    const tagEn = parseDat(files['data/balance/conquerorstrooptags.datc64'])
    const tagTw = parseDat(files['data/balance/traditional chinese/conquerorstrooptags.datc64'])
    const tagList = []
    for (let r = 0; r < tagEn.n; r++) {
      const id = tagEn.s(r, 0)
      const nameEn = tagEn.rl >= 16 ? (tagEn.s(r, 8) || id) : id
      const nameTw = tagTw.rl >= 16 ? (tagTw.s(r, 8) || nameEn) : nameEn
      tagList.push({ id, en: nameEn, tw: nameTw, cn: tw2s(nameTw) })
    }

    const trEn = parseDat(files['data/balance/conquerorstrooptypes.datc64'])
    const trTw = parseDat(files['data/balance/traditional chinese/conquerorstrooptypes.datc64'])
    const rawTroops = []
    const byIdName = new Map()
    for (let r = 0; r < trEn.n; r++) {
      const id = trEn.s(r, 0)
      const nameEn = trEn.s(r, 29)
      const nameTw = trTw.s(r, 29) || nameEn
      byIdName.set(id, nameEn)
      rawTroops.push({ row: r, id, nameEn, nameTw })
    }

    const troops = rawTroops.map(({ row, id, nameEn, nameTw }) => {
      // 同 RecruitTracker：只有当去掉 Veteran/Elite 后存在同名基础兵种时才算品级后缀
      let tier = 'basic'
      if (id.endsWith('Veteran') && byIdName.get(id.slice(0, -7)) === nameEn) tier = 'veteran'
      else if (id.endsWith('Elite') && byIdName.get(id.slice(0, -5)) === nameEn) tier = 'elite'

      const facIdx = trEn.fk(row, 8) ?? 0
      const fac = factions[facIdx] ?? factions[0] ?? { id: 'None', en: 'None', tw: '無', cn: '无' }
      const power = trEn.i32(row, 77)
      const tagRows = trEn.fkArr(row, 221)
      const tags = tagRows
        .map((idx) => tagList[idx])
        .filter(Boolean)
        .map((t) => ({ id: t.id, en: t.en, cn: t.cn }))

      const baseId = tier === 'basic' ? id : id.replace(/(?:Veteran|Elite)$/, '')
      const ov = TROOP_CN_OVERRIDES[baseId]
      const nameCn = ov?.cn ?? tw2s(nameTw)
      const cnForms = [nameCn, tw2s(nameTw), fac.cn, ...(ov?.aliases ?? []), ...tags.map((t) => t.cn)]
      const twForms = [nameTw, fac.tw, ...tags.map((t) => t.tw)]
      const enExtra = [nameEn, id, fac.en, ...tags.map((t) => t.en), ...tags.map((t) => t.id)].join(' ')
      const searchKey = buildSearchKey(enExtra, cnForms, twForms)

      return {
        row_idx: row,
        id,
        faction_id: fac.id,
        faction_en: fac.en,
        faction_tw: fac.tw,
        faction_cn: fac.cn,
        name_en: nameEn,
        name_tw: nameTw,
        name_cn: nameCn,
        tier,
        power,
        tags_json: JSON.stringify(tags.map((t) => t.id)),
        search_key: searchKey
      }
    })

    const recDat = parseDat(files['data/balance/conquerorsatlasrecruits.datc64'])
    const recruits = []
    for (let r = 0; r < recDat.n; r++) {
      const troopRow = recDat.fk(r, 24)
      const cost = recDat.i32(r, 40)
      if (troopRow !== null && troopRow < troops.length) {
        recruits.push({ row_idx: r, troop_row: troopRow, cost })
      }
    }

    const hrEn = parseDat(files['data/balance/endgameplayerhideoutrewards.datc64'])
    const hrTw = parseDat(files['data/balance/traditional chinese/endgameplayerhideoutrewards.datc64'])
    // 稀有度列 +39 为指向 GenericItemClasses/HideoutRewardsTier 的外键：取少数类（较大行号）为 Scarce
    const tierFreq = new Map()
    for (let r = 0; r < hrEn.n; r++) {
      const fk = hrEn.fk(r, 39)
      if (fk !== null) tierFreq.set(fk, (tierFreq.get(fk) ?? 0) + 1)
    }
    const scarceFk = [...tierFreq.entries()].sort((a, b) => a[1] - b[1])[0]?.[0] ?? -1

    const rewards = []
    for (let r = 0; r < hrEn.n; r++) {
      const id = hrEn.s(r, 0)
      const nameEn = hrEn.s(r, 30) || id
      const nameTw = hrTw.s(r, 30) || nameEn
      const scarce = hrEn.fk(r, 39) === scarceFk ? 1 : 0
      const ov = HIDEOUT_CN_ALIASES[id]
      const nameCn = ov?.cn ?? tw2s(nameTw)
      const defaultTier = HIDEOUT_T0_IDS.has(id) ? 't0' : HIDEOUT_T1_IDS.has(id) ? 't1' : null
      const cnForms = [nameCn, tw2s(nameTw), ...(ov?.aliases ?? [])]
      const twForms = [nameTw]
      const searchKey = buildSearchKey(`${nameEn} ${id}`, cnForms, twForms)
      rewards.push({
        row_idx: r,
        id,
        name_en: nameEn,
        name_tw: nameTw,
        name_cn: nameCn,
        scarce,
        default_tier: defaultTier,
        search_key: searchKey
      })
    }

    const details = await loadTroopDetails(troops, recruits, ASSETS)
    const db = new DatabaseSync(GAME_DB)
    db.exec('PRAGMA foreign_keys = ON;')
    db.exec('BEGIN;')
    try {
      for (const tbl of ATLAS_NAV_TABLES) db.exec(`DROP TABLE IF EXISTS ${tbl};`)
      db.exec(ATLAS_NAV_DDL)

      const insTroop = db.prepare(`
        INSERT INTO conquerors_troop
          (row_idx, id, faction_id, faction_en, faction_tw, faction_cn, name_en, name_tw, name_cn, tier, power, tags_json, search_key, detail_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      for (const t of troops) {
        const detail = details.get(t.row_idx)
        insTroop.run(
          t.row_idx, t.id, t.faction_id, t.faction_en, t.faction_tw, t.faction_cn,
          t.name_en, t.name_tw, t.name_cn, t.tier, t.power, t.tags_json, withPoE2DBNames(t.search_key, detail), JSON.stringify(detail)
        )
      }

      const insRec = db.prepare('INSERT INTO conquerors_recruit (row_idx, troop_row, cost) VALUES (?, ?, ?)')
      for (const rec of recruits) insRec.run(rec.row_idx, rec.troop_row, rec.cost)

      const insRew = db.prepare(`
        INSERT INTO hideout_reward (row_idx, id, name_en, name_tw, name_cn, scarce, default_tier, search_key)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      for (const rw of rewards) {
        insRew.run(rw.row_idx, rw.id, rw.name_en, rw.name_tw, rw.name_cn, rw.scarce, rw.default_tier, rw.search_key)
      }
      db.exec('COMMIT;')
    } catch (err) {
      db.exec('ROLLBACK;')
      throw err
    } finally {
      db.close()
    }

    console.log(
      `✓ build-atlas-nav 完成：conquerors_troop=${troops.length}，conquerors_recruit=${recruits.length}，hideout_reward=${rewards.length}`
    )
  } finally {
    cleanup()
  }
}

await main()
