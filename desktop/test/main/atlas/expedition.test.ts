/**
 * 探险纯原生提效套件单测：
 *   - 共享配置与岛屿特性
 *   - 石碑词缀 & 符文词条 CSD 着色
 *   - 符形密典「未發現」ClientStrings 高亮
 *   - BC7 解码回环 + 石碑/密典符文贴图叠加角标
 *   - 探险小地图 1.0 全量图标 + 特殊遗物 3D 光柱 + plan 集成
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  annotateRumourText,
  countPendingChanges,
  DEFAULT_ATLAS_MARKS,
  DEFAULT_EXPEDITION_MARKS,
  EXPEDITION_RUNES,
  islandTraitText,
  normalizeAtlasMarks,
  normalizeExpeditionMarks
} from '@shared/atlas-marks'
import { buildExpeditionRelicCsd, colorizeRuneLine, EXPEDITION_CSD_PATHS, EXPEDITION_RGB } from '../../../src/main/atlas/expedition-csd'
import {
  injectUndiscoveredRecipeHighlight,
  UNDISCOVERED_HOVER_KEY,
  UNDISCOVERED_RECIPE_KEY
} from '../../../src/main/atlas/expedition-clientstrings'
import {
  collectRuneIconJobs,
  compositeRuneOverlay,
  patchExpeditionRuneDds
} from '../../../src/main/atlas/expedition-rune-icons'
import {
  attachExpeditionBeam,
  buildExpeditionBeamAssets,
  EXPEDITION_BEAM_AO,
  EXPEDITION_BEAM_MATS,
  EXPEDITION_SPECIAL_REMNANT_AOS
} from '../../../src/main/atlas/expedition-beams'
import { buildAtlasPlan } from '../../../src/main/atlas/plan'
import { decodeDdsBc7Mip0, encodePoe2WorldMapDds, type RgbaImage } from '../../../src/main/qol/dds-bc7'
import { classifyMinimapIcon, EXPEDITION_MINIMAP_ICON_IDS } from '../../../src/main/qol/minimap-icons'
import { parseDat, readCellString } from '../../../src/main/l10n/datc64'
import { decodeUtf16, encodeUtf16Bom } from '../../../src/main/fx/transforms'
import { encodeCsd } from '../../../src/main/l10n/csd'

/** 构造最小合法 .datc64（双字符串列 Id@0, Text@8，rowLen=16）。 */
function makeClientStringsDat(rows: [string, string][]): Buffer {
  const rowLen = 16
  const fixed = Buffer.alloc(4 + rows.length * rowLen)
  fixed.writeUInt32LE(rows.length, 0)
  const varParts: Buffer[] = [Buffer.alloc(8, 0xbb)]
  let varOff = 8
  const pushStr = (s: string): number => {
    const off = varOff
    const b = Buffer.from(`${s}\0`, 'utf16le')
    varParts.push(b)
    varOff += b.length
    return off
  }
  rows.forEach(([id, text], i) => {
    const base = 4 + i * rowLen
    fixed.writeBigInt64LE(BigInt(pushStr(id)), base)
    fixed.writeBigInt64LE(BigInt(pushStr(text)), base + 8)
  })
  return Buffer.concat([fixed, ...varParts])
}

/** 构造模拟材质模板 .mat（含 Color Look Up RGB R/G/B 曲线）。 */
function makeFakeMat(): Buffer {
  const text =
    '{"Color Look Up RGB":{"R":{"points":[{"time":0.0,"value":0.0},{"time":0.5,"value":0.85},{"time":1.0,"value":1.0}]},"G":{"points":[{"time":0.0,"value":0.0},{"time":0.5,"value":0.48},{"time":1.0,"value":0.6}]},"B":{"points":[{"time":0.0,"value":0.0},{"time":0.5,"value":0.1},{"time":1.0,"value":0.2}]}}}'
  return Buffer.from(text, 'utf16le')
}

describe('shared/expedition-marks', () => {
  it('包含全部 33 枚实机符文（10 枚稀有 + 23 枚常规），ID 与文件名唯一', () => {
    expect(EXPEDITION_RUNES.length).toBe(33)
    expect(EXPEDITION_RUNES.filter((r) => r.rare).length).toBe(10)
    expect(new Set(EXPEDITION_RUNES.map((r) => r.id)).size).toBe(33)
    expect(new Set(EXPEDITION_RUNES.map((r) => r.remnantFile)).size).toBe(33)
    expect(new Set(EXPEDITION_RUNES.map((r) => r.tomeFile)).size).toBe(33)
  })

  it('annotateRumourText 支持附带岛屿特性且关闭时保持原格式', () => {
    const trait = islandTraitText('ExpeditionLogBook_Heath', 'tw')
    expect(trait).toContain('+1')
    const off = annotateRumourText('殞落群星……', '殞空荒原', 'S+', DEFAULT_ATLAS_MARKS, '', trait)
    expect(off.note).toBe('S+殞空荒原')
    const onCfg = normalizeAtlasMarks({
      ...DEFAULT_ATLAS_MARKS,
      expedition: { ...DEFAULT_EXPEDITION_MARKS, rumourShowTraits: true }
    })
    const on = annotateRumourText('殞落群星……', '殞空荒原', 'S+', onCfg, '必刷', trait)
    expect(on.note).toBe(`S+殞空荒原 [${trait}] 必刷`)
    expect(on.highlight).toBe(true)
  })

  it('countPendingChanges 正确感知探险配置改动', () => {
    const base = normalizeAtlasMarks(DEFAULT_ATLAS_MARKS)
    const data = { affixes: [], rumours: [], maps: [] }
    expect(countPendingChanges(data, base, base)).toBe(0)
    const next = normalizeAtlasMarks({
      ...base,
      expedition: {
        ...DEFAULT_EXPEDITION_MARKS,
        stone: { highlightUndiscovered: true, highlightRareRunes: true, missingRunes: ['time'] },
        minimap: { boostIcons: true, specialBeams: false }
      }
    })
    expect(countPendingChanges(data, next, base)).toBe(4)
  })
})

describe('expedition-csd', () => {
  const SAMPLE_MAIN = [
    'description',
    '\t1 base_cold_immunity',
    '\t1',
    '\t\t# "<nemesismod>{{Monsters are Immune to [Cold] Damage}}"',
    '\tlang "Traditional Chinese"',
    '\t1',
    '\t\t# "<nemesismod>{{怪物免疫[Cold|冰冷]傷害}}"',
    '',
    'description',
    '\t1 never_take_critical_strike',
    '\t1',
    '\t\t# "[Hit|Hits] against Monsters cannot be [Critical|Critical Hits]"',
    '\tlang "Traditional Chinese"',
    '\t1',
    '\t\t# "對怪物的[Hit|擊中]不能[Critical|暴擊]"',
    '',
    'description',
    '\t1 dummy_expedition_sentinel_time_rune',
    '\t1',
    '\t\t# "<<ExpedRuneTime>> [TimeRune|Time Rune]"',
    '\tlang "Traditional Chinese"',
    '\t1',
    '\t\t# "<<ExpedRuneTime>> [TimeRune|時間符文]"',
    ''
  ].join('\r\n')

  const SAMPLE_SPECIAL = [
    'description',
    '\t1 expedition_remnant_runic_henge_bouns',
    '\t1',
    '\t\t1|# "<enchanted>{{Adds an Inscribable slot to the Remnant}}"',
    '\tlang "Traditional Chinese"',
    '\t1',
    '\t\t1|# "<enchanted>{{為遺物添加一個銘刻槽位}}"',
    ''
  ].join('\r\n')

  it('剥除 <nemesismod>/<enchanted> 外层标签并按致命红/加槽翠绿着色，符文图标保留在颜色外', () => {
    const cfg = normalizeExpeditionMarks({
      remnant: {
        enabled: true,
        dangerStats: ['base_cold_immunity', 'never_take_critical_strike'],
        warnStats: [],
        rewardStats: ['expedition_remnant_runic_henge_bouns'],
        withLabel: true
      },
      stone: { highlightUndiscovered: false, highlightRareRunes: true, missingRunes: ['time'] }
    })
    const out = buildExpeditionRelicCsd({ main: SAMPLE_MAIN, special: SAMPLE_SPECIAL }, cfg, 'traditional chinese')
    expect(out.main).not.toBeNull()
    expect(out.special).not.toBeNull()
    expect(out.main).toContain(`<rgb(${EXPEDITION_RGB.danger})>{{【致命·冰免】怪物免疫[Cold|冰冷]傷害}}`)
    expect(out.main).not.toContain('<nemesismod>{{怪物免疫')
    expect(out.main).toContain(`<rgb(${EXPEDITION_RGB.danger})>{{【致命·禁暴】對怪物的[Hit|擊中]不能[Critical|暴擊]}}`)
    expect(out.main).toContain(`<<ExpedRuneTime>> <rgb(${EXPEDITION_RGB.rareRune})>{{★[稀有] }}<rgb(${EXPEDITION_RGB.missingRune})>{{[TimeRune|時間符文] [未收集]}}`)
    expect(out.special).toContain(`<rgb(${EXPEDITION_RGB.emerald})>{{★【+1銘刻槽·必炸】為遺物添加一個銘刻槽位}}`)
    expect(out.special).not.toContain('<enchanted>{{為遺物')
  })

  it('colorizeRuneLine 对已着色文本保持幂等', () => {
    const once = colorizeRuneLine('<<ExpedRuneTime>> [TimeRune|時間符文]', {
      isRare: true,
      isMissing: false,
      langKey: 'tw'
    })
    const twice = colorizeRuneLine(once, { isRare: true, isMissing: false, langKey: 'tw' })
    expect(twice).toBe(once)
  })
})

describe('expedition-clientstrings', () => {
  it('改写 RemnantRecipeUndiscovered 与悬停提示为亮金标记', () => {
    const dat = makeClientStringsDat([
      ['OtherKey', '保留不動'],
      [UNDISCOVERED_RECIPE_KEY, '未發現'],
      [UNDISCOVERED_HOVER_KEY, '你尚未發現此配方']
    ])
    const patched = injectUndiscoveredRecipeHighlight(dat, 'traditional chinese')
    expect(patched).not.toBeNull()
    const tbl = parseDat(patched!)
    expect(readCellString(tbl, 0, { name: 'Text', offset: 8 })).toBe('保留不動')
    expect(readCellString(tbl, 1, { name: 'Text', offset: 8 })).toContain('★ 未發現')
    expect(readCellString(tbl, 2, { name: 'Text', offset: 8 })).toContain('★ 尚未收集此配方')
    // 幂等：二次执行无改动
    expect(injectUndiscoveredRecipeHighlight(patched!, 'traditional chinese')).toBeNull()
  })

  it('找不到核心键时抛出校验错误避免静默坏写', () => {
    const dat = makeClientStringsDat([['SomeOtherKey', 'abc']])
    expect(() => injectUndiscoveredRecipeHighlight(dat, 'english')).toThrow(/RemnantRecipeUndiscovered/)
  })
})

describe('BC7 解码回环与符文贴图叠加', () => {
  function makeGradientImage(w: number, h: number): RgbaImage {
    const data = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4
        const inCenter = Math.hypot(x - 40, y - 40) < 22
        data[o] = inCenter ? 180 : 0
        data[o + 1] = inCenter ? 90 : 0
        data[o + 2] = inCenter ? 245 : 0
        data[o + 3] = inCenter ? 255 : 0
      }
    }
    return { width: w, height: h, data }
  }

  it('encodePoe2WorldMapDds → decodeDdsBc7Mip0 回环像素准确且保持 .dds/.dds.header 字节长度一致', () => {
    const src = makeGradientImage(92, 92)
    const encoded = encodePoe2WorldMapDds(src, 2)
    const decoded = decodeDdsBc7Mip0(encoded.dds)
    expect(decoded.width).toBe(92)
    expect(decoded.height).toBe(92)
    expect(decoded.mipCount).toBe(7)
    // 中心亮紫像素回环误差极低
    const cOff = (40 * 92 + 40) * 4
    expect(Math.abs(decoded.data[cOff] - 180)).toBeLessThan(8)
    expect(Math.abs(decoded.data[cOff + 2] - 245)).toBeLessThan(8)
    expect(decoded.data[cOff + 3]).toBeGreaterThan(245)

    // 加工后 .dds 与 .dds.header 尺寸与原版完全一致
    const patched = patchExpeditionRuneDds(encoded.dds, encoded.header, {
      cropSize: 80,
      isRare: true,
      isMissing: true
    })
    expect(patched.dds.length).toBe(encoded.dds.length)
    expect(patched.header.length).toBe(encoded.header.length)
  })

  it('compositeRuneOverlay 仅改动可见裁切区 (0..cropSize) 边缘与角标，不越界污染右侧/底部填充', () => {
    const src = makeGradientImage(92, 92)
    const out = compositeRuneOverlay(src, { cropSize: 80, isRare: true, isMissing: true })
    // 左上角标区域已上色（不再全透明）
    expect(out.data[(8 * 92 + 8) * 4 + 3]).toBeGreaterThan(200)
    // 右上角标区域已上色（猩红红通道主导）
    const tr = (8 * 92 + 70) * 4
    expect(out.data[tr + 3]).toBeGreaterThan(200)
    expect(out.data[tr]).toBeGreaterThan(180)
    // 超出 80×80 可见裁切区的 padding (88, 88) 仍保持原透明
    expect(out.data[(88 * 92 + 88) * 4 + 3]).toBe(0)
  })

  it('collectRuneIconJobs 正确映射 Rage → RemnantRuneEnrage 且每枚覆盖 4K/1K 石碑与密典 4 组贴图', () => {
    const jobs = collectRuneIconJobs(
      normalizeExpeditionMarks({
        stone: { highlightUndiscovered: false, highlightRareRunes: false, missingRunes: ['rage', 'time'] }
      })
    )
    expect(jobs.length).toBe(2)
    const rageJob = jobs.find((j) => j.rune.id === 'rage')!
    expect(rageJob.variants.length).toBe(4)
    expect(rageJob.variants[0].ddsPath).toContain('remnantruneenrage.dds')
    expect(rageJob.variants[2].ddsPath).toContain('tomeruneenrage.dds')
  })
})

describe('探险小地图图标与特殊遗物 3D 光柱', () => {
  it('补齐 PoE2 1.0 探险专属小地图图标并排除已失活残骸', () => {
    expect(classifyMinimapIcon('ExpeditionSpecialRemnant')).toBe('reward')
    expect(classifyMinimapIcon('Expedition2RemnantActive')).toBe('waypoint')
    expect(classifyMinimapIcon('ExpeditionStarfallKnightVerisiumGeodeActive')).toBe('waypoint')
    expect(classifyMinimapIcon('ExpeditionCavernEntrance')).toBe('exit')
    expect(classifyMinimapIcon('ExpeditionBoss')).toBe('boss')
    expect(classifyMinimapIcon('ExpeditionChest2')).toBe('landmark')
    expect(classifyMinimapIcon('ExpeditionPOI')).toBe('landmark')
    expect(classifyMinimapIcon('Expedition2RemnantDeactivated')).toBeNull()
    expect(classifyMinimapIcon('ExpeditionStarfallKnightVerisiumGeodeInactive')).toBeNull()
    expect(EXPEDITION_MINIMAP_ICON_IDS.has('ExpeditionSpecialRemnant')).toBe(true)
  })

  it('attachExpeditionBeam 支持新建与复用 AttachedAnimatedObject 块并保持幂等', () => {
    const plainAo = encodeUtf16Bom('version 3\r\nextends "Metadata/Parent"\r\n\r\nclient\r\n{\r\n}\r\n')
    const out1 = attachExpeditionBeam(plainAo)
    expect(decodeUtf16(out1)).toContain(EXPEDITION_BEAM_AO)
    expect(attachExpeditionBeam(out1)).toEqual(out1)

    const withBlock = encodeUtf16Bom(
      'version 3\r\nextends "Metadata/Parent"\r\n\r\nAttachedAnimatedObject\r\n{\r\n\tattached_object = "<root> foo.ao"\r\n}\r\n'
    )
    const out2 = attachExpeditionBeam(withBlock)
    const text2 = decodeUtf16(out2)
    expect(text2).toContain('foo.ao')
    expect(text2).toContain(EXPEDITION_BEAM_AO)

    const assets = buildExpeditionBeamAssets(() => makeFakeMat())
    expect(assets.map((a) => a.path)).toEqual([
      EXPEDITION_BEAM_AO.toLowerCase(),
      ...EXPEDITION_BEAM_MATS.map((m) => m.target.toLowerCase())
    ])
  })

  it('buildAtlasPlan 集成全套探险补丁并与 fx overlay .ao 无冲突复合', async () => {
    const files = new Map<string, Buffer>()
    const temps = new Map<string, Buffer>()
    const hengePath = EXPEDITION_SPECIAL_REMNANT_AOS[0]
    const fxStrippedAo = encodeUtf16Bom('version 3\r\nextends "Metadata/Parent"\r\n// fx-stripped\r\n')
    const fxSrcFile = '/tmp/fake_fx_henge.ao'
    temps.set(fxSrcFile, fxStrippedAo)

    files.set(
      EXPEDITION_CSD_PATHS.main,
      encodeCsd('description\r\n\t1 never_take_critical_strike\r\n\t1\r\n\t\t# "No crit"\r\n\tlang "Traditional Chinese"\r\n\t1\r\n\t\t# "不能暴擊"\r\n', true)
    )
    files.set(
      'data/balance/traditional chinese/clientstrings.datc64',
      makeClientStringsDat([[UNDISCOVERED_RECIPE_KEY, '未發現']])
    )
    for (const m of EXPEDITION_BEAM_MATS) files.set(m.source.toLowerCase(), makeFakeMat())

    const cfg = normalizeAtlasMarks({
      ...DEFAULT_ATLAS_MARKS,
      rumour: { grades: {}, showMap: false, showGrade: false, colorFrom: null, notes: {} },
      expedition: {
        remnant: { enabled: true, dangerStats: ['never_take_critical_strike'], warnStats: [], rewardStats: [], withLabel: true },
        stone: { highlightUndiscovered: true, highlightRareRunes: false, missingRunes: [] },
        minimap: { boostIcons: false, specialBeams: true },
        rumourShowTraits: false
      }
    })

    const res = await buildAtlasPlan(cfg, { affixes: [], rumours: [], maps: [] }, 'traditional chinese', {
      async extract(paths) {
        const out: Record<string, string> = {}
        for (const p of paths) if (files.has(p)) out[p] = `mem://${p}`
        return out
      },
      readFile(f) {
        if (temps.has(f)) return temps.get(f)!
        return files.get(f.replace('mem://', ''))!
      },
      writeTemp(name, data) {
        const k = `tmp://${name}`
        temps.set(k, data)
        return k
      },
      overlay: { replacements: [{ path: hengePath, srcFile: fxSrcFile }] }
    })

    expect(res.warnings).toEqual([])
    const repPaths = res.plan.replacements.map((r) => r.path)
    expect(repPaths).toContain(EXPEDITION_CSD_PATHS.main)
    expect(repPaths).toContain('data/balance/traditional chinese/clientstrings.datc64')
    expect(repPaths).toContain(hengePath)
    // 确认叠加在 fx-stripped 的 .ao 上而非丢失 fx 改动
    const hengeOut = decodeUtf16(temps.get(res.plan.replacements.find((r) => r.path === hengePath)!.srcFile)!)
    expect(hengeOut).toContain('// fx-stripped')
    expect(hengeOut).toContain(EXPEDITION_BEAM_AO)
    expect(res.plan.additions?.map((a) => a.path)).toContain(EXPEDITION_BEAM_AO.toLowerCase())
  })
})
