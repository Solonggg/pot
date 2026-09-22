/**
 * Words 表探针：定位暗金名称所在表及其英/繁中 Name 列偏移（只读）。
 * 运行：$env:POT_E2E_READONLY='1'; npx vitest run test/main/l10n/words-probe.manual.test.ts
 * author: wangjie
 */
import { describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const GAME_PATH = 'F:\\Steam\\steamapps\\common\\Path of Exile 2'
const BUNDLES2 = join(GAME_PATH, 'Bundles2')
const ENABLED = process.env.POT_E2E_READONLY === '1' && existsSync(join(BUNDLES2, '_.index.bin'))
const WORK = mkdtempSync(join(tmpdir(), 'pot-words-probe-'))

vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => process.cwd() }
}))

import { list, extractMapped } from '@main/gamefiles/sidecar'
import { parseDat, readCellOffset, readVarString } from '@main/l10n/datc64'

describe.runIf(ENABLED)('Words 表探针', () => {
  it('定位 words 表与 Name 列偏移', async () => {
    const res = await list(BUNDLES2, 'data/')
    const hits = res.files
      .map((f) => f.path.replace(/\\/g, '/').toLowerCase())
      .filter((p) => p.includes('words') && p.endsWith('.datc64'))
    console.log('words 候选路径:', hits)

    const enPath = hits.find((p) => !p.includes('chinese') && !p.includes('french') && !p.includes('german') && !p.includes('russian') && !p.includes('spanish') && !p.includes('portuguese') && !p.includes('thai') && !p.includes('japanese') && !p.includes('korean'))
    const twPath = hits.find((p) => p.includes('traditional chinese'))
    console.log('en:', enPath, 'tw:', twPath)
    if (!enPath || !twPath) return

    const extracted = await extractMapped(BUNDLES2, join(WORK, 'raw'), [enPath, twPath])
    const en = parseDat(readFileSync(extracted[enPath]))
    const tw = parseDat(readFileSync(extracted[twPath]))
    console.log(`en rows=${en.rowCount} rowLen=${en.rowLen}; tw rows=${tw.rowCount} rowLen=${tw.rowLen}`)

    // 扫描每个 8 对齐偏移：统计能读出合法字符串的行占比，并找包含 Headhunter 的列。
    const targets = ['Headhunter', 'Mageblood', 'Temporalis']
    for (let off = 0; off + 8 <= en.rowLen; off += 8) {
      let valid = 0
      let sample = ''
      let hitName = ''
      for (let r = 0; r < en.rowCount; r++) {
        try {
          const v = readCellOffset(en, r, off)
          if (v < 8 || v >= en.buffer.length - en.varBase) continue
          const s = readVarString(en, v)
          if (s.length > 0 && s.length < 80 && /^[\x20-\x7e]+$/.test(s)) {
            valid++
            if (!sample) sample = s
            if (targets.includes(s)) hitName = s
          }
        } catch {
          /* 越界跳过 */
        }
      }
      if (valid > en.rowCount * 0.5 || hitName) {
        console.log(`off=${off} valid=${valid}/${en.rowCount} sample="${sample}" hit=${hitName}`)
      }
    }
    expect(en.rowCount).toBeGreaterThan(0)

    // 匹配率：真实 prices 缓存中的暗金英文名 vs words EN(offset 48) 列
    const cachePath = join(process.env.APPDATA ?? '', 'pot', 'prices-cache.json')
    if (existsSync(cachePath)) {
      const cache = JSON.parse(readFileSync(cachePath, 'utf8'))
      const uniqueNames = new Set<string>()
      for (const cat of cache.meta.unique) {
        for (const e of cache.data[`unique|${cat.apiId}`] ?? []) uniqueNames.add(e.name)
      }
      const enCol = new Map<string, number>()
      const col = { name: 'Text', offset: 48 }
      for (let r = 0; r < en.rowCount; r++) {
        try {
          const s = readVarString(en, readCellOffset(en, r, col.offset))
          if (s) enCol.set(s, r)
        } catch { /* skip */ }
      }
      const missed: string[] = []
      let hit = 0
      for (const n of uniqueNames) {
        if (enCol.has(n)) hit++
        else if (missed.length < 20) missed.push(n)
      }
      console.log(`暗金名匹配: ${hit}/${uniqueNames.size}`)
      console.log('未匹配样本:', missed)
      // TW 列样例
      const someRow = enCol.get('Temporalis')
      if (someRow !== undefined) {
        const twName = readVarString(tw, readCellOffset(tw, someRow, col.offset))
        console.log(`Temporalis TW 名 = "${twName}"`)
      }
    }
  }, 300_000)
})
