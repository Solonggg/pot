/**
 * T1 漏标诊断探针 2：以「梯度内最高 Level 行」为基准，检验其在当前（已打补丁）csd 的
 * 全 roll 区间染色情况；识别精华/魂灵等特殊来源行是否劫持 T1；统计低阶误染。
 * 运行：$env:POT_E2E_READONLY='1'; npx vitest run test/main/l10n/t1-diagnose2.manual.test.ts
 * author: wangjie
 */
import { afterAll, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const GAME_PATH = 'F:\\Steam\\steamapps\\common\\Path of Exile 2'
const BUNDLES2 = join(GAME_PATH, 'Bundles2')
const ENABLED = process.env.POT_E2E_READONLY === '1' && existsSync(join(BUNDLES2, '_.index.bin'))
const WORK = mkdtempSync(join(tmpdir(), 'pot-t1-diag2-'))

vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => process.cwd() }
}))

import { extractMapped } from '@main/gamefiles/sidecar'
import { parseDat, readColumn, readForeignRowArray, readForeignRowId, readInt32, readUint32 } from '@main/l10n/datc64'
import { deriveTierStatRanges, MODS_COLS } from '@main/l10n/tier-gold'
import { injectTierGoldText } from '@main/l10n/csd-tier-gold'
import { decodeCsd } from '@main/l10n/csd'

/** 剥掉旧补丁注入的金色规则（磁盘 csd 已打补丁，先还原成基线再做全新注入）。 */
function stripInjected(text: string): string {
  const lines = text.split('\n')
  const out: string[] = []
  let i = 0
  while (i < lines.length) {
    const raw = lines[i].endsWith('\r') ? lines[i].slice(0, -1) : lines[i]
    if (!/^\s*lang\s+"Traditional Chinese"/.test(raw)) {
      out.push(lines[i])
      i++
      continue
    }
    out.push(lines[i])
    i++
    // 空行透传
    while (i < lines.length && (lines[i].endsWith('\r') ? lines[i].slice(0, -1) : lines[i]).trim() === '') {
      out.push(lines[i])
      i++
    }
    const countRaw = lines[i].endsWith('\r') ? lines[i].slice(0, -1) : lines[i]
    const count = Number(countRaw.trim())
    if (!Number.isInteger(count) || count < 1) continue
    const rules = lines.slice(i + 1, i + 1 + count)
    const kept = rules.filter((r) => !r.includes('<rgb(64,226,180)>'))
    const indent = /^\s*/.exec(countRaw)?.[0] ?? ''
    const cr = lines[i].endsWith('\r') ? '\r' : ''
    out.push(`${indent}${kept.length}${cr}`)
    out.push(...kept)
    i += 1 + count
  }
  return out.join('\n')
}

const CSD_PATH = 'data/statdescriptions/stat_descriptions.csd'

afterAll(() => rmSync(WORK, { recursive: true, force: true }))

interface Rule {
  conditions: string[]
  text: string
}
interface Desc {
  stats: string[]
  twRules: Rule[]
}

function withoutCr(s: string): string {
  return s.endsWith('\r') ? s.slice(0, -1) : s
}

function parseCsd(text: string): Desc[] {
  const lines = text.split('\n')
  const descs: Desc[] = []
  const heads: number[] = []
  for (let i = 0; i < lines.length; i++) {
    if (/^description\b/.test(withoutCr(lines[i]))) heads.push(i)
  }
  for (let d = 0; d < heads.length; d++) {
    const start = heads[d]
    const end = d + 1 < heads.length ? heads[d + 1] : lines.length
    if (start + 1 >= end) continue
    const tokens = withoutCr(lines[start + 1]).trim().split(/\s+/)
    const n = Number(tokens[0])
    if (!Number.isInteger(n) || n <= 0 || tokens.length < n + 1) continue
    const stats = tokens.slice(1, n + 1)
    let lang = -1
    for (let i = start + 2; i < end; i++) {
      if (/^\s*lang\s+"Traditional Chinese"/.test(withoutCr(lines[i]))) {
        lang = i
        break
      }
    }
    const twRules: Rule[] = []
    if (lang >= 0) {
      let c = lang + 1
      while (c < end && withoutCr(lines[c]).trim() === '') c++
      const count = Number(withoutCr(lines[c]).trim())
      if (Number.isInteger(count) && count >= 1) {
        for (let i = c + 1; i < c + 1 + count && i < end; i++) {
          const raw = withoutCr(lines[i])
          const q = raw.indexOf('"')
          const e2 = q >= 0 ? raw.indexOf('"', q + 1) : -1
          if (q < 0 || e2 < 0) continue
          const cond = raw.slice(0, q).trim().split(/\s+/).slice(0, stats.length)
          twRules.push({ conditions: cond, text: raw.slice(q + 1, e2) })
        }
      }
    }
    descs.push({ stats, twRules })
  }
  return descs
}

function condMatch(token: string, value: number): boolean {
  if (token === '#') return true
  const pipe = token.indexOf('|')
  if (pipe < 0) return Number(token) === value
  const lo = token.slice(0, pipe) === '#' ? -Infinity : Number(token.slice(0, pipe))
  const hi = token.slice(pipe + 1) === '#' ? Infinity : Number(token.slice(pipe + 1))
  return value >= lo && value <= hi
}

function firstMatch(desc: Desc, values: number[]): Rule | null {
  for (const r of desc.twRules) {
    if (r.conditions.every((t, i) => condMatch(t, values[i]))) return r
  }
  return null
}

const ITEM_DOMAINS = new Set([1, 10, 13, 28])
const ITEM_GENS = new Set([1, 2])

describe.runIf(ENABLED)('T1 漏标诊断 2', () => {
  it('以最高 Level 行为 T1 基准检验染色，统计特殊来源劫持与低阶误染', async () => {
    const extracted = await extractMapped(BUNDLES2, join(WORK, 'raw'), [
      'data/balance/mods.datc64',
      'data/balance/stats.datc64',
      CSD_PATH
    ])
    const en = parseDat(readFileSync(extracted['data/balance/mods.datc64']))
    const stats = parseDat(readFileSync(extracted['data/balance/stats.datc64']))
    const statIds = readColumn(stats, { name: 'Id', offset: 0 })
    const statIdByRow = new Map(statIds.map((id, row) => [row, id]))
    const names = readColumn(en, { name: 'Name', offset: 98 })
    const idCol = readColumn(en, { name: 'Id', offset: 0 })

    interface RowInfo {
      row: number
      id: string
      name: string
      level: number
      statIds: string[]
      ranges: { min: number; max: number }[]
    }
    const ladders = new Map<string, RowInfo[]>()
    for (let row = 0; row < en.rowCount; row++) {
      if (!names[row] || names[row] === 'TBD') continue
      const domain = readUint32(en, row, MODS_COLS.domain)
      const gen = readUint32(en, row, MODS_COLS.generationType)
      if (!ITEM_DOMAINS.has(domain) || !ITEM_GENS.has(gen)) continue
      const sids: string[] = []
      const ranges: { min: number; max: number }[] = []
      let invalid = false
      for (let i = 0; i < MODS_COLS.stats.length; i++) {
        const statRow = readForeignRowId(en, row, MODS_COLS.stats[i])
        if (statRow === null) continue
        const sid = statIdByRow.get(statRow)
        if (!sid) {
          invalid = true
          break
        }
        sids.push(sid)
        ranges.push({
          min: readInt32(en, row, MODS_COLS.statValues[i]),
          max: readInt32(en, row, MODS_COLS.statValues[i] + 4)
        })
      }
      if (invalid || sids.length === 0) continue
      const families = readForeignRowArray(en, row, MODS_COLS.families)
      const level = readInt32(en, row, MODS_COLS.level)
      const key = `${domain}|${gen}|${[...families].sort((a, b) => a - b).join(',')}|${sids.join(',')}`
      const list = ladders.get(key) ?? []
      list.push({ row, id: idCol[row], name: names[row], level, statIds: sids, ranges })
      ladders.set(key, list)
    }

    const statIdByRow2 = statIdByRow
    const t1 = deriveTierStatRanges(en, { name: 'Name', offset: 98 }, statIdByRow2)
    const baseline = stripInjected(decodeCsd(readFileSync(extracted[CSD_PATH])).text)
    if (baseline.includes('<rgb(64,226,180)>')) throw new Error('strip 未净')
    const fresh = injectTierGoldText(baseline, t1, true)
    console.log(`\n新推导 T1 候选数: ${t1.length}，全新注入规则数: ${fresh.injected}`)
    const descs = parseCsd(fresh.text)
    const byStat = new Map<string, Desc[]>()
    for (const d of descs) {
      for (const s of d.stats) {
        const list = byStat.get(s) ?? []
        list.push(d)
        byStat.set(s, list)
      }
    }

    /** 某行在其相关描述上的染色情况：'all'（min/max 都染）| 'partial' | 'none' | 'nodesc' */
    function colorState(r: RowInfo): string {
      const seen = new Set<Desc>()
      for (const s of r.statIds) for (const d of byStat.get(s) ?? []) seen.add(d)
      if (seen.size === 0) return 'nodesc'
      let colored = 0
      let totalPts = 0
      for (const d of seen) {
        if (d.twRules.length === 0) continue
        for (const pick of ['min', 'max'] as const) {
          const values = d.stats.map((s) => {
            const i = r.statIds.indexOf(s)
            if (i < 0) return 0
            const g = r.ranges[i]
            return pick === 'min' ? Math.min(g.min, g.max) : Math.max(g.min, g.max)
          })
          totalPts++
          const hit = firstMatch(d, values)
          if (hit && hit.text.includes('<rgb(')) colored++
        }
      }
      if (totalPts === 0) return 'nodesc'
      if (colored === totalPts) return 'all'
      if (colored > 0) return 'partial'
      return 'none'
    }

    const SPECIAL = /Essence|SoulInfluence|Desecrat|Corrupt|Uhtred|Ritual|Talisman/i

    let multi = 0
    const misses: string[] = []
    const hijacks: string[] = []
    let missCount = 0
    let hijackCount = 0
    let okCount = 0
    let falsePos = 0
    const falseSamples: string[] = []
    let singleTier = 0
    for (const [, rows] of ladders) {
      const levels = new Set(rows.map((r) => r.level))
      if (levels.size < 2) {
        singleTier++
        continue
      }
      multi++
      const maxLevel = Math.max(...levels)
      const topRows = rows.filter((r) => r.level === maxLevel)
      // 特殊来源劫持：最高 Level 行全是特殊来源，且存在更低的普通行
      const normalTop = topRows.filter((r) => !SPECIAL.test(r.id))
      if (normalTop.length === 0 && rows.some((r) => !SPECIAL.test(r.id))) {
        const normals = rows.filter((r) => !SPECIAL.test(r.id))
        const realT1 = normals.filter((r) => r.level === Math.max(...normals.map((x) => x.level)))
        for (const r of realT1) {
          const st = colorState(r)
          if (st !== 'all') {
            hijackCount++
            if (hijacks.length < 25)
              hijacks.push(
                `HIJACK(${st}) [${r.id}] ${r.name} L${r.level} ` +
                  `top=[${topRows.map((t) => t.id).join('/')}] ranges=${r.ranges.map((g) => `${g.min}..${g.max}`).join(' ')}`
              )
          } else okCount++
        }
        continue
      }
      for (const r of topRows) {
        const st = colorState(r)
        if (st === 'all') okCount++
        else {
          missCount++
          if (misses.length < 40)
            misses.push(
              `${st} [${r.id}] ${r.name} L${r.level} stats=${r.statIds.join(',')} ` +
                `ranges=${r.ranges.map((g) => `${g.min}..${g.max}`).join(' ')}`
            )
        }
      }
      // 低阶误染：非最高与次高行的 max roll 染了色（T2 现为有意标记，不计误染）
      const secondLevel = [...levels].sort((a, b) => b - a)[1]
      for (const r of rows) {
        if (r.level === maxLevel || r.level === secondLevel) continue
        const st = colorState(r)
        if (st !== 'none' && st !== 'nodesc') {
          falsePos++
          if (falseSamples.length < 15)
            falseSamples.push(
              `FP(${st}) [${r.id}] ${r.name} L${r.level} ranges=${r.ranges.map((g) => `${g.min}..${g.max}`).join(' ')}`
            )
        }
      }
    }

    console.log(`\n多阶梯度: ${multi}，单阶梯度: ${singleTier}`)
    console.log(`T1 行全染色: ${okCount}，漏标: ${missCount}，被特殊来源劫持后漏标: ${hijackCount}`)
    console.log(`低阶误染(min/max 任一): ${falsePos}`)
    console.log('\n漏标明细(≤40):')
    for (const s of misses) console.log('  ' + s)
    console.log('\n劫持明细(≤25):')
    for (const s of hijacks) console.log('  ' + s)
    console.log('\n低阶误染样本(≤15):')
    for (const s of falseSamples) console.log('  ' + s)

    expect(multi).toBeGreaterThan(0)
  }, 300_000)
})
