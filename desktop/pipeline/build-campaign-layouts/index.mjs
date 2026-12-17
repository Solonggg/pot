#!/usr/bin/env node
/**
 * 从 PoE2 1.0.0 Bundles2 提取 1–6 章战役官方地形图模板（.dgr / .tgr）→ shared/data/campaign-layouts.json。
 *
 * 数据用途（Layer 2 · 零探索 Tab 小地图轮廓识别 + 透明覆盖标注）：
 *   - 解析每个战役区域（G1_1..G6_7）的全部非虚空（N）拓扑节点、连边骨架与语义地标
 *     （entrance / exit / reward / boss / waypoint）；
 *   - 将节点坐标归一化到 [0, 1000] 并保留真实长宽比（aspect），按拓扑签名去重，
 *     供桌面端 `minimap-matcher.ts` 在 16 组对称/等距投影姿态下匹配玩家屏幕中的浅冰蓝未探索轮廓，
 *     并在 0% 探索度时即刻于透明点击穿透层上标出出入口、永久奖励点、首领与传送点。
 *
 * 用法：
 *   node desktop/pipeline/build-campaign-layouts/index.mjs [--bundles /Volumes/poe2/Bundles2]
 * author: wangjie
 */
import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(__dirname, '../../..')
const OUT_FILE = join(REPO_ROOT, 'shared/data/campaign-layouts.json')

const BUNDLES_DIR = (() => {
  const idx = process.argv.indexOf('--bundles')
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1]
  return '/Volumes/poe2/Bundles2'
})()

const POT_BUNDLE = (() => {
  const candidates = [
    join(REPO_ROOT, 'desktop/resources/bin/pot-bundle'),
    '/Users/wangjie/.local/bin/pot-bundle',
    'pot-bundle'
  ]
  for (const c of candidates) {
    if (c === 'pot-bundle' || existsSync(c)) return c
  }
  return 'pot-bundle'
})()

/** 含永久属性奖励的战役区域映射（用于在 .dgr/.tgr 中将对应 Boss/祭坛节点升格标记为 `reward`）。 */
const PERMANENT_REWARD_BY_AREA = {
  G1_2: { tag: '+10%冰抗', hints: ['boss', 'crone', 'beira', 'unique1'] },
  G1_11: { tag: '+2天賦', hints: ['crowbell', 'boss', 'unique1'] },
  G1_12: { tag: '+30精魂', hints: ['arena', 'king', 'mist', 'unique1'] },
  G1_13_1: { tag: '+2天賦', hints: ['lute', 'una', 'hut', 'unique1'] },
  G1_15: { tag: '+20生命', hints: ['candle', 'gargoyle', 'chapel', 'boss', 'unique1'] },
  G2_4_1: { tag: '+2天賦', hints: ['boss2', 'kabala', 'boss', 'unique3'] },
  G2_6: { tag: '+1護符欄', hints: ['altar', 'medallion', 'fragment', 'shrine', 'unique1'] },
  G2_8: { tag: '+2天賦', hints: ['letter', 'shrine', 'unique1', 'landmark'] },
  G2_9_2: { tag: '+10%電抗', hints: ['shrine', 'lightning', 'sisters', 'unique1', 'landmark'] },
  G3_3: { tag: '+2天賦', hints: ['silverback', 'ape', 'gorilla', 'boss', 'unique1'] },
  G3_4: { tag: '毒藥3選1', hints: ['snake', 'corpse', 'potion', 'boss', 'unique1', 'landmark'] },
  G3_6_1: { tag: '+10%火抗', hints: ['blackjaw', 'boss', 'unique1'] },
  G3_7: { tag: '+30精魂', hints: ['ignagduk', 'witch', 'bog', 'boss', 'unique1'] },
  G3_16: { tag: '+2天賦', hints: ['heart', 'sacrifice', 'altar', 'blood', 'unique1', 'landmark'] },
  G4_1_1: { tag: '+2天賦', hints: ['arena', 'beast', 'boss', 'unique1'] },
  G4_3_1: { tag: '防禦專精', hints: ['shark', 'boss', 'arena', 'unique1'] },
  G4_4_1: { tag: '+5%魔力', hints: ['navali', 'shrine', 'waterfall', 'unique1', 'landmark'] },
  G4_4_2: { tag: '+2天賦·刺青', hints: ['yama', 'boss', 'arena', 'tribe', 'unique1'] },
  G4_5_1: { tag: '藥劑+30%', hints: ['goddess', 'justice', 'altar', 'statue', 'unique1'] },
  G4_5_2: { tag: '藥劑+30%', hints: ['goddess', 'justice', 'altar', 'statue', 'unique1'] },
  G5_3_1: { tag: '+5%生命', hints: ['waterwheel', 'dam', 'wheel', 'unique1'] },
  G5_4: { tag: '+2天賦', hints: ['boss', 'arena', 'unique1'] },
  G5_6: { tag: '+2天賦', hints: ['boss', 'arena', 'unique1'] },
  G5_8_2: { tag: '+40精魂', hints: ['boss', 'arena', 'unique1'] },
  G6_5: { tag: '+2天賦', hints: ['boss', 'arena', 'unique1'] }
}

/** 清理房间名为简明可读标签。 */
function formatRoomLabel(raw, kind, rewardTag) {
  if (kind === 'reward' && rewardTag) return `★ ${rewardTag}`
  const clean = raw
    .replace(/^(entrance|exit)_?/i, '')
    .replace(/_(v\d+|\d+|cc|cv|st|en|ew|ne|nw|se|sw|sn|we|n|s|e|w)$/i, '')
    .replace(/_/g, ' ')
    .trim()
  if (kind === 'entrance') return '入口'
  if (kind === 'waypoint') return '傳送點'
  if (kind === 'boss') return clean ? `首領·${clean}` : '首領'
  if (kind === 'exit') return clean ? `出口→${clean}` : '出口'
  return clean || kind
}

/** 解析单个 UTF-16LE .dgr / .tgr 文件。 */
function parseGraphFile(buf, areaId) {
  let text = buf.toString('utf16le')
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)

  let sizeW = 0
  let sizeH = 0
  let nodeCount = 0
  let edgeCount = 0
  let edgesLineIdx = -1

  for (let i = 0; i < Math.min(lines.length, 24); i++) {
    const l = lines[i]
    const sm = l.match(/^Size:\s*(\d+)\s+(\d+)/)
    if (sm) {
      sizeW = Number(sm[1])
      sizeH = Number(sm[2])
    }
    const nm = l.match(/^Nodes:\s*(\d+)/)
    if (nm) nodeCount = Number(nm[1])
    const em = l.match(/^Edges:\s*(\d+)/)
    if (em) {
      edgeCount = Number(em[1])
      edgesLineIdx = i
    }
  }
  if (edgesLineIdx < 0 || nodeCount < 3) return null

  // 同时兼容 .dgr（含 Default%: 行 + 标记行）与 .tgr（无 Default%: 行，三个 "" 后直接是节点行）
  let headerIdx = -1
  for (let i = edgesLineIdx + 1; i < Math.min(lines.length, edgesLineIdx + 15); i++) {
    if (/^\d+\s+\d+\s+\d+\b.*"/.test(lines[i])) {
      headerIdx = i
      break
    }
  }
  if (headerIdx < 0) return null

  const rawNodes = []
  for (let i = 0; i < nodeCount && headerIdx + i < lines.length; i++) {
    const line = lines[headerIdx + i]
    // 节点行格式：x y deg e0..e_{deg-1} "room" rot tagCount "t0".. ... N|V ...
    const q1 = line.indexOf('"')
    const q2 = q1 >= 0 ? line.indexOf('"', q1 + 1) : -1
    if (q1 < 0 || q2 < 0) continue
    const head = line.slice(0, q1).trim().split(/\s+/)
    const x = Number(head[0])
    const y = Number(head[1])
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    const room = line.slice(q1 + 1, q2)
    const rest = line.slice(q2 + 1).trim()
    // 提取尾部非虚空标志（末尾倒数第二 token 常见为 N / V / B / I）
    const tailTokens = rest.split(/\s+/)
    const isVoid = tailTokens.length >= 2 && tailTokens[tailTokens.length - 2] === 'V'
    // 提取所有双引号标签
    const tags = [...rest.matchAll(/"([^"]+)"/g)].map((m) => m[1])
    rawNodes.push({ idx: i, x, y, room, tags, isVoid })
  }

  // 解析非虚空边
  const edgeStart = headerIdx + nodeCount
  const rawEdges = []
  for (let i = 0; i < edgeCount && edgeStart + i < lines.length; i++) {
    const line = lines[edgeStart + i]
    if (line.includes('void.et') || line.includes('Void')) continue
    const m = line.match(/^(\d+)\s+(\d+)\b/)
    if (!m) continue
    const u = Number(m[1])
    const v = Number(m[2])
    if (u < rawNodes.length && v < rawNodes.length && !rawNodes[u].isVoid && !rawNodes[v].isVoid) {
      rawEdges.push([u, v])
    }
  }

  const playable = rawNodes.filter((n) => !n.isVoid)
  if (playable.length < 3) return null

  // 归一化到 [0, 1000]
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const n of playable) {
    if (n.x < minX) minX = n.x
    if (n.x > maxX) maxX = n.x
    if (n.y < minY) minY = n.y
    if (n.y > maxY) maxY = n.y
  }
  const spanX = Math.max(1, maxX - minX)
  const spanY = Math.max(1, maxY - minY)
  if (spanX < 20 && spanY < 20) return null

  const oldToNew = new Map()
  const nodes = playable.map((n, newIdx) => {
    oldToNew.set(n.idx, newIdx)
    return [
      Math.round(((n.x - minX) / spanX) * 1000),
      Math.round(((n.y - minY) / spanY) * 1000)
    ]
  })
  const edges = []
  const edgeSeen = new Set()
  for (const [u, v] of rawEdges) {
    const nu = oldToNew.get(u)
    const nv = oldToNew.get(v)
    if (nu == null || nv == null || nu === nv) continue
    const key = nu < nv ? `${nu}:${nv}` : `${nv}:${nu}`
    if (edgeSeen.has(key)) continue
    edgeSeen.add(key)
    edges.push([nu, nv])
  }

  // 语义地标分类（entrance / exit / reward / boss / waypoint）
  const rewardMeta = PERMANENT_REWARD_BY_AREA[areaId]
  const pois = []
  let hasRewardPoi = false

  for (const n of playable) {
    const rl = n.room.toLowerCase()
    const tl = n.tags.map((t) => t.toLowerCase())
    const nx = Math.round(((n.x - minX) / spanX) * 1000)
    const ny = Math.round(((n.y - minY) / spanY) * 1000)

    const isDefaultEntrance =
      tl.includes('default') ||
      tl.includes('entrance1') ||
      rl === 'entrance' ||
      rl.startsWith('town_') ||
      rl === 'start'
    const isSecondaryExit =
      !isDefaultEntrance &&
      (rl.startsWith('exit') ||
        rl.startsWith('entrance_') ||
        tl.some((t) => /^entrance[2-9]$/.test(t)) ||
        rl.includes('_exit') ||
        rl === 'stairs_down' ||
        rl === 'stairs_up')
    const isWaypoint = rl.includes('waypoint') || rl.includes('campsite') || tl.includes('waypoint')

    const matchesReward =
      rewardMeta &&
      !isDefaultEntrance &&
      !isSecondaryExit &&
      rewardMeta.hints.some((h) => rl.includes(h) || tl.some((t) => t.includes(h)))

    const isBoss =
      !isDefaultEntrance &&
      !isSecondaryExit &&
      (rl.includes('boss') ||
        rl === 'arena' ||
        rl.includes('arena_') ||
        tl.some((t) => t.includes('arena')))

    let kind = null
    if (matchesReward) {
      kind = 'reward'
      hasRewardPoi = true
    } else if (isSecondaryExit) {
      kind = 'exit'
    } else if (isDefaultEntrance) {
      kind = 'entrance'
    } else if (isBoss) {
      kind = 'boss'
    } else if (isWaypoint) {
      kind = 'waypoint'
    }

    if (kind) {
      pois.push({
        k: kind,
        x: nx,
        y: ny,
        l: formatRoomLabel(n.room, kind, rewardMeta?.tag)
      })
    }
  }

  // 若永久奖励区未命中专属提示名，但存在 landmark/unique 节点则兜底升格一个 reward 点
  if (rewardMeta && !hasRewardPoi) {
    for (const n of playable) {
      const rl = n.room.toLowerCase()
      const tl = n.tags.map((t) => t.toLowerCase())
      if (rl.includes('landmark') || tl.some((t) => t.startsWith('unique'))) {
        pois.push({
          k: 'reward',
          x: Math.round(((n.x - minX) / spanX) * 1000),
          y: Math.round(((n.y - minY) / spanY) * 1000),
          l: `★ ${rewardMeta.tag}`
        })
        break
      }
    }
  }

  // 合并同类型且距离过近（< 70/1000）的重复变体点（如同一入口的 3 个备选刷点）
  const dedupPois = []
  for (const p of pois) {
    const dup = dedupPois.find((q) => q.k === p.k && Math.hypot(q.x - p.x, q.y - p.y) < 110)
    if (!dup) dedupPois.push(p)
  }

  // 必须至少包含 1 个有效出口/奖励/首领地标才值得入库
  if (!dedupPois.some((p) => p.k === 'exit' || p.k === 'reward' || p.k === 'boss')) return null

  return {
    aspect: Number((spanX / spanY).toFixed(2)),
    w: sizeW,
    h: sizeH,
    nodes,
    edges,
    pois: dedupPois
  }
}

/** 粗粒度拓扑签名，用于去重同区域内几乎完全相同的 .dgr 变体。 */
function layoutSignature(tpl) {
  const nBucket = Math.round(tpl.nodes.length / 2)
  const aBucket = Math.round(tpl.aspect * 5)
  const poiSig = tpl.pois
    .map((p) => `${p.k}:${Math.round(p.x / 200)},${Math.round(p.y / 200)}`)
    .sort()
    .join('|')
  return `${nBucket}_${aBucket}_${poiSig}`
}

function main() {
  if (!existsSync(BUNDLES_DIR)) {
    console.error(`Bundles2 目录不存在：${BUNDLES_DIR}`)
    process.exit(1)
  }
  console.log(`Listing campaign layout graphs from ${BUNDLES_DIR} ...`)
  const listOut = execFileSync(POT_BUNDLE, ['list', BUNDLES_DIR, '--filter', 'metadata/terrain/'], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024
  })
  const files = JSON.parse(listOut.trim().split(/\r?\n/).pop()).files.map((f) => f.path)

  const candidates = []
  for (const p of files) {
    if (!p.endsWith('.dgr') && !p.endsWith('.tgr')) continue
    const m = p.match(/\/act([1-6])\/([^/]+)\//)
    if (!m) continue
    const sub = m[2]
    if (sub === 'graphs' || sub.includes('town') || sub.includes('ship')) continue
    // 1_2 → G1_2, 4_11_1b → G4_11_1b
    if (!/^[1-6]_/.test(sub)) continue
    const areaId = `G${sub}`
    candidates.push({ path: p, areaId, file: p.split('/').pop() })
  }
  console.log(`Found ${candidates.length} candidate Act 1–6 graph files across ${new Set(candidates.map((c) => c.areaId)).size} areas`)

  const tmp = mkdtempSync(join(tmpdir(), 'pot-dgr-'))
  try {
    const pathsFile = join(tmp, 'paths.txt')
    writeFileSync(pathsFile, candidates.map((c) => c.path).join('\n'), 'utf8')
    const exOut = execFileSync(POT_BUNDLE, ['extract', BUNDLES_DIR, tmp, '--paths-file', pathsFile], {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024
    })
    const exRes = JSON.parse(exOut.trim().split(/\r?\n/).pop())
    if (!exRes.ok || exRes.extracted.length !== candidates.length) {
      throw new Error(`extract failed: ${exRes.failures?.length ?? 0} failures`)
    }

    const byArea = {}
    let totalTemplates = 0
    for (let i = 0; i < candidates.length; i++) {
      const { areaId, file } = candidates[i]
      const buf = readFileSync(exRes.extracted[i])
      const parsed = parseGraphFile(buf, areaId)
      if (!parsed) continue
      byArea[areaId] ??= []
      const sig = layoutSignature(parsed)
      if (byArea[areaId].some((t) => t._sig === sig)) continue
      // 每区域最多保留 10 套高区分度模板（按节点数降序优先保留主图而非小房间子图）
      byArea[areaId].push({ id: file.replace(/\.(dgr|tgr)$/i, ''), ...parsed, _sig: sig })
    }

    const areas = {}
    for (const areaId of Object.keys(byArea).sort()) {
      const list = byArea[areaId]
        .sort((a, b) => b.nodes.length - a.nodes.length)
        .slice(0, 10)
        .map(({ _sig, w, h, ...rest }) => rest)
      if (list.length > 0) {
        areas[areaId] = list
        totalTemplates += list.length
      }
    }

    const output = {
      version: 1,
      gameVersion: '1.0.0',
      generatedAt: new Date().toISOString().slice(0, 10),
      areaCount: Object.keys(areas).length,
      templateCount: totalTemplates,
      areas
    }
    mkdirSync(dirname(OUT_FILE), { recursive: true })
    writeFileSync(OUT_FILE, JSON.stringify(output), 'utf8')
    const kb = (Buffer.byteLength(JSON.stringify(output)) / 1024).toFixed(1)
    console.log(`Wrote ${OUT_FILE}: ${output.areaCount} areas, ${totalTemplates} templates (${kb} KB)`)

    // 打印 25 个永久奖励区的模板覆盖情况
    const rewardAreas = Object.keys(PERMANENT_REWARD_BY_AREA)
    const covered = rewardAreas.filter((id) => areas[id]?.length > 0)
    const withRewardPoi = rewardAreas.filter((id) => areas[id]?.some((t) => t.pois.some((p) => p.k === 'reward')))
    console.log(`Permanent reward areas covered: ${covered.length}/${rewardAreas.length} (with explicit reward POI: ${withRewardPoi.length})`)
    const missing = rewardAreas.filter((id) => !areas[id]?.length)
    if (missing.length) console.log('Missing reward areas:', missing)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

main()
