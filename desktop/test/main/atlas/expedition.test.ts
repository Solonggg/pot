/**
 * 探险纯原生提效套件单测：
 *   - 共享 33 枚符文目录（4 档分色、文案唯一性、旧配置迁移、岛屿特性）
 *   - 预渲染 117 张 CoreText PNG 资产完整性与精确尺寸（80×80 / 40×40）
 *   - 石碑词缀 & 方案 1 符文行内联大白话效果 CSD 着色
 *   - 符形密典「未發現」ClientStrings 高亮
 *   - 方案 2 符文二级弹窗 keywordpopups.datc64 危词标红与大奖配方提示
 *   - BC7 全覆盖大字贴图回环 + 方案 3 传递槽亮青发光 + 方案 4 怪血条红框预警
 *   - 探险小地图 1.0 全量图标 + 特殊遗物 3D 光柱 + buildAtlasPlan 全套集成
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  annotateRumourText,
  countPendingChanges,
  DEFAULT_ATLAS_MARKS,
  DEFAULT_EXPEDITION_MARKS,
  EXPEDITION_RUNES,
  EXPEDITION_STONE_ALL_ON,
  islandTraitText,
  normalizeAtlasMarks,
  normalizeExpeditionMarks
} from '@shared/atlas-marks'
import {
  buildExpeditionRelicCsd,
  EXPEDITION_CSD_PATHS,
  EXPEDITION_RGB,
  formatInlineRuneLine
} from '../../../src/main/atlas/expedition-csd'
import {
  injectUndiscoveredRecipeHighlight,
  UNDISCOVERED_HOVER_KEY,
  UNDISCOVERED_RECIPE_KEY
} from '../../../src/main/atlas/expedition-clientstrings'
import {
  buildRunePopupDescription,
  injectExpeditionRunePopups,
  KEYWORDPOPUPS_DESC_COL,
  keywordPopupsPath
} from '../../../src/main/atlas/expedition-popups'
import {
  boostPropagationPixels,
  buildFullCoverageRuneCanvas,
  collectRuneIconJobs,
  loadExpeditionRunePng,
  loadExpeditionRunePngForSize,
  patchExpeditionRuneTileDds,
  patchPropagationDds,
  resolveExpeditionRuneAssetRoot,
  RUNE_PROPAGATION_VARIANTS
} from '../../../src/main/atlas/expedition-rune-icons'
import {
  attachExpeditionBeam,
  buildExpeditionBeamAssets,
  EXPEDITION_BEAM_AO,
  EXPEDITION_BEAM_MATS,
  EXPEDITION_BEAM_MESH_AO,
  EXPEDITION_SPECIAL_REMNANT_AOS
} from '../../../src/main/atlas/expedition-beams'
import { buildAtlasPlan } from '../../../src/main/atlas/plan'
import { decodeDdsBc7Mip0, encodePoe2WorldMapDds, type RgbaImage } from '../../../src/main/qol/dds-bc7'
import { classifyMinimapIcon, EXPEDITION_MINIMAP_ICON_IDS } from '../../../src/main/qol/minimap-icons'
import { parseDat, readCellString } from '../../../src/main/l10n/datc64'
import { decodeUtf16, encodeUtf16Bom } from '../../../src/main/fx/transforms'
import { encodeCsd } from '../../../src/main/l10n/csd'

/** 构造最小合法 clientstrings.datc64（双字符串列 Id@0, Text@8，rowLen=16）。 */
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

/** 构造最小合法 keywordpopups.datc64（Id@0, Term@8, Description@16，rowLen=72 与 PoE2 1.0 对齐）。 */
function makeKeywordPopupsDat(rows: [string, string, string][]): Buffer {
  const rowLen = 72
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
  rows.forEach(([id, term, desc], i) => {
    const base = 4 + i * rowLen
    fixed.writeBigInt64LE(BigInt(pushStr(id)), base)
    fixed.writeBigInt64LE(BigInt(pushStr(term)), base + 8)
    fixed.writeBigInt64LE(BigInt(pushStr(desc)), base + 16)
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
  it('包含全部 33 枚实机符文（8 金 / 10 红 / 7 青 / 8 灰），ID、文件名与大字标签全唯一', () => {
    expect(EXPEDITION_RUNES.length).toBe(33)
    expect(EXPEDITION_RUNES.filter((r) => r.rare).length).toBe(10)
    expect(EXPEDITION_RUNES.filter((r) => r.tier === 'gold').length).toBe(8)
    expect(EXPEDITION_RUNES.filter((r) => r.tier === 'danger').length).toBe(10)
    expect(EXPEDITION_RUNES.filter((r) => r.tier === 'tank').length).toBe(7)
    expect(EXPEDITION_RUNES.filter((r) => r.tier === 'muted').length).toBe(8)
    expect(EXPEDITION_RUNES.filter((r) => r.combatAlert).length).toBe(6)
    expect(new Set(EXPEDITION_RUNES.map((r) => r.id)).size).toBe(33)
    expect(new Set(EXPEDITION_RUNES.map((r) => r.remnantFile)).size).toBe(33)
    expect(new Set(EXPEDITION_RUNES.map((r) => r.tomeFile)).size).toBe(33)
    expect(new Set(EXPEDITION_RUNES.map((r) => r.enemyFile)).size).toBe(33)
    expect(new Set(EXPEDITION_RUNES.map((r) => r.keywordPopupId)).size).toBe(33)
    expect(new Set(EXPEDITION_RUNES.map((r) => r.tileLines.cn.join(''))).size).toBe(33)
    expect(new Set(EXPEDITION_RUNES.map((r) => r.tileLines.tw.join(''))).size).toBe(33)
  })

  it('旧版已开启 highlightRareRunes / missingRunes 的配置平滑迁移至新版大字套件', () => {
    const migrated = normalizeExpeditionMarks({
      stone: {
        highlightUndiscovered: true,
        highlightRareRunes: true,
        missingRunes: ['time']
      } as unknown as typeof DEFAULT_EXPEDITION_MARKS.stone
    })
    expect(migrated.stone.highlightUndiscovered).toBe(true)
    expect(migrated.stone.runeTextTiles).toBe(true)
    expect(migrated.stone.inlineRuneEffects).toBe(true)
    expect(migrated.stone.enhanceRunePopups).toBe(true)
    expect(migrated.stone.highlightPropagation).toBe(true)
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

  it('countPendingChanges 正确感知 6 项石碑符文清晰化开关改动', () => {
    const base = normalizeAtlasMarks(DEFAULT_ATLAS_MARKS)
    const data = { affixes: [], rumours: [], maps: [] }
    expect(countPendingChanges(data, base, base)).toBe(0)
    const next = normalizeAtlasMarks({
      ...base,
      expedition: {
        ...DEFAULT_EXPEDITION_MARKS,
        stone: { ...EXPEDITION_STONE_ALL_ON },
        minimap: { boostIcons: true, specialBeams: false }
      }
    })
    expect(countPendingChanges(data, next, base)).toBe(7)
  })
})

describe('预渲染 CoreText 符文 PNG 资源完整性', () => {
  it('tw / cn / en 三语全部 33 枚大字贴图（80/67/59/49 原生尺寸）与 6 枚怪血条红标（40/29）均存在且解码无误', () => {
    const root = resolveExpeditionRuneAssetRoot()
    expect(root).not.toBeNull()
    for (const lang of ['traditional chinese', 'simplified chinese', 'english']) {
      for (const r of EXPEDITION_RUNES) {
        const img = loadExpeditionRunePng(`${r.id}.png`, lang, root)
        expect(img.width).toBe(80)
        expect(img.height).toBe(80)
        for (const sz of [67, 59, 49]) {
          const sized = loadExpeditionRunePngForSize(`${r.id}.png`, sz, lang, root)
          expect(sized.width).toBe(sz)
          expect(sized.height).toBe(sz)
        }
        if (r.combatAlert) {
          const eimg = loadExpeditionRunePng(`enemy_${r.id}.png`, lang, root)
          expect(eimg.width).toBe(40)
          expect(eimg.height).toBe(40)
          const e29 = loadExpeditionRunePngForSize(`enemy_${r.id}.png`, 29, lang, root)
          expect(e29.width).toBe(29)
          expect(e29.height).toBe(29)
        }
      }
    }
  })
})

describe('expedition-csd（石碑词缀 + 方案 1 符文行内联大白话效果）', () => {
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
    '\t1 dummy_expedition_sentinel_power_rune',
    '\t1',
    '\t\t# "<<ExpedRunePower>> [PowerRune|Power Rune]"',
    '\tlang "Traditional Chinese"',
    '\t1',
    '\t\t# "<<ExpedRunePower>> [PowerRune|力量符文]"',
    '',
    'description',
    '\t1 dummy_expedition_sentinel_bloodletting_rune',
    '\t1',
    '\t\t# "<<ExpedRuneBloodletting>> [BloodlettingRune|Bloodletting Rune]"',
    '\tlang "Traditional Chinese"',
    '\t1',
    '\t\t# "<<ExpedRuneBloodletting>> [BloodlettingRune|放血符文]"',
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

  it('剥除 <nemesismod>/<enchanted> 并按 4 档色给符文行直接内联中文效果，保留行首图标与关键词链接', () => {
    const cfg = normalizeExpeditionMarks({
      remnant: {
        enabled: true,
        dangerStats: ['base_cold_immunity', 'never_take_critical_strike'],
        warnStats: [],
        rewardStats: ['expedition_remnant_runic_henge_bouns'],
        withLabel: true
      },
      stone: { ...DEFAULT_EXPEDITION_MARKS.stone, inlineRuneEffects: true }
    })
    const out = buildExpeditionRelicCsd({ main: SAMPLE_MAIN, special: SAMPLE_SPECIAL }, cfg, 'traditional chinese')
    expect(out.main).not.toBeNull()
    expect(out.special).not.toBeNull()
    expect(out.main).toContain(`<rgb(${EXPEDITION_RGB.danger})>{{【致命·冰免】怪物免疫[Cold|冰冷]傷害}}`)
    expect(out.main).not.toContain('<nemesismod>{{怪物免疫')
    expect(out.main).toContain(`<rgb(${EXPEDITION_RGB.danger})>{{【致命·禁暴】對怪物的[Hit|擊中]不能[Critical|暴擊]}}`)
    expect(out.main).toContain(
      `<<ExpedRunePower>> <rgb(${EXPEDITION_RGB.runeGold})>{{★ [PowerRune|力量符文] · 把本遺物其他所有符文的效果和獎勵全部升級（第一核心）}}`
    )
    expect(out.main).toContain(
      `<<ExpedRuneBloodletting>> <rgb(${EXPEDITION_RGB.runeDanger})>{{✕ [BloodlettingRune|放血符文] · 玩家吸不了血 + 被打疊腐化之血}}`
    )
    expect(out.special).toContain(`<rgb(${EXPEDITION_RGB.emerald})>{{★【+1銘刻槽·必炸】為遺物添加一個銘刻槽位}}`)
    expect(out.special).not.toContain('<enchanted>{{為遺物')
  })

  it('formatInlineRuneLine 对已着色文本保持幂等', () => {
    const power = EXPEDITION_RUNES.find((r) => r.id === 'power')!
    const once = formatInlineRuneLine('<<ExpedRunePower>> [PowerRune|力量符文]', power, 'tw')
    const twice = formatInlineRuneLine(once, power, 'tw')
    expect(twice).toBe(once)
  })
})

describe('expedition-clientstrings & expedition-popups（方案 2）', () => {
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
    expect(injectUndiscoveredRecipeHighlight(patched!, 'traditional chinese')).toBeNull()
  })

  it('找不到核心键时抛出校验错误避免静默坏写', () => {
    const dat = makeClientStringsDat([['SomeOtherKey', 'abc']])
    expect(() => injectUndiscoveredRecipeHighlight(dat, 'english')).toThrow(/RemnantRecipeUndiscovered/)
  })

  it('方案 2：改写 keywordpopups.datc64 全部 33 枚符文弹窗 + Expedition2PowerRune 且幂等', () => {
    const rows: [string, string, string][] = [
      ['UnrelatedKeyword', '無關詞條', '保留原文不動'],
      ['Expedition2PowerRune', '力量符文', '舊描述'],
      ...EXPEDITION_RUNES.map(
        (r): [string, string, string] => [
          r.keywordPopupId,
          `${r.name.tw}符文`,
          `<<ExpedRune${r.keywordPopupId.replace(/Rune$/, '')}>><rgb(219,217,206)>{${r.name.tw}符文}\r\n<rgb(135,134,253)>{原版暗藍字}`
        ]
      )
    ]
    const dat = makeKeywordPopupsDat(rows)
    const patched = injectExpeditionRunePopups(dat, 'traditional chinese')
    expect(patched).not.toBeNull()
    const tbl = parseDat(patched!)

    // 非目标行保持原样
    expect(readCellString(tbl, 0, KEYWORDPOPUPS_DESC_COL)).toBe('保留原文不動')
    // Expedition2PowerRune 已重写
    expect(readCellString(tbl, 1, KEYWORDPOPUPS_DESC_COL)).toContain('魔鏡')
    // PowerRune 保留 <<ExpedRunePower>> 图标 + 亮金标题 + 大奖配方
    const powerRow = rows.findIndex((x) => x[0] === 'PowerRune')
    const powerDesc = readCellString(tbl, powerRow, KEYWORDPOPUPS_DESC_COL)
    expect(powerDesc).toContain('<<ExpedRunePower>>')
    expect(powerDesc).toContain(`<rgb(${EXPEDITION_RGB.runeGold})>{★ 力量符文}`)
    expect(powerDesc).toContain('魔鏡')
    // BloodlettingRune 致命红
    const bloodRow = rows.findIndex((x) => x[0] === 'BloodlettingRune')
    const bloodDesc = readCellString(tbl, bloodRow, KEYWORDPOPUPS_DESC_COL)
    expect(bloodDesc).toContain(`<rgb(${EXPEDITION_RGB.runeDanger})>{✕ 放血符文}`)
    expect(bloodDesc).toContain('無法從怪身上偷取生命')
    // SkyRune 明确提醒最水稀有
    const skyRow = rows.findIndex((x) => x[0] === 'SkyRune')
    expect(readCellString(tbl, skyRow, KEYWORDPOPUPS_DESC_COL)).toContain('最水稀有符文')

    // 幂等：二次执行无改动
    expect(injectExpeditionRunePopups(patched!, 'traditional chinese')).toBeNull()
    // 校验 buildRunePopupDescription 单行格式
    const enDesc = buildRunePopupDescription(EXPEDITION_RUNES[0], 'en', '<<ExpedRunePower>>old')
    expect(enDesc).toContain('<<ExpedRunePower>>')
    expect(enDesc).toContain('Power Rune')
  })

  it('keywordpopups.datc64 匹配行数不足 30 时金丝雀抛错保护', () => {
    const dat = makeKeywordPopupsDat([['FireRune', 'Fire Rune', 'old']])
    expect(() => injectExpeditionRunePopups(dat, 'english')).toThrow(/僅匹配到|仅匹配到/)
  })
})

describe('BC7 全覆盖大字贴图 + 方案 3 传递槽发光 + 方案 4 怪血条红标', () => {
  function makeBlankCanvas(w: number, h: number): RgbaImage {
    return { width: w, height: h, data: new Uint8Array(w * h * 4) }
  }

  function makePropRingImage(w: number, h: number): RgbaImage {
    const data = new Uint8Array(w * h * 4)
    for (let y = 10; y < h - 20; y++) {
      for (let x = 10; x < w - 20; x++) {
        const edge = x < 14 || x >= w - 24 || y < 14 || y >= h - 24
        if (!edge) continue
        const o = (y * w + x) * 4
        data[o] = 100
        data[o + 1] = 115
        data[o + 2] = 128
        data[o + 3] = 180
      }
    }
    return { width: w, height: h, data }
  }

  it('全覆盖大字 PNG 写入原版 92×92 DDS 可见区 80×80 并保持 .dds/.dds.header 字节长度与透明 padding 一致', () => {
    const orig = encodePoe2WorldMapDds(makeBlankCanvas(92, 92), 2)
    const tilePng = loadExpeditionRunePng('power.png', 'traditional chinese')
    const patched = patchExpeditionRuneTileDds(orig.dds, orig.header, tilePng, 80)

    expect(patched.dds.length).toBe(orig.dds.length)
    expect(patched.header.length).toBe(orig.header.length)

    const decoded = decodeDdsBc7Mip0(patched.dds)
    // 可见裁切区内中心与金框非透明且带暖金色
    const borderOff = (3 * 92 + 40) * 4
    expect(decoded.data[borderOff + 3]).toBeGreaterThan(220)
    expect(decoded.data[borderOff]).toBeGreaterThan(180)
    // 超出 80×80 可见裁切区的右下 padding (88, 88) 保持纯透明
    expect(decoded.data[(88 * 92 + 88) * 4 + 3]).toBe(0)

    // 缩放到 1K 59×59（68×68 画布）同样不越界
    const canvas1k = buildFullCoverageRuneCanvas(tilePng, 68, 68, 59)
    expect(canvas1k.data[(2 * 68 + 30) * 4 + 3]).toBeGreaterThan(220)
    expect(canvas1k.data[(64 * 68 + 64) * 4 + 3]).toBe(0)
  })

  it('方案 3：boostPropagationPixels 与 patchPropagationDds 将传递框转为高对比翠绿并带深色对比轮廓且不破坏透明外区', () => {
    const origImg = makePropRingImage(116, 184)
    const boosted = boostPropagationPixels(origImg, 107, 175)
    // 环上像素变为高饱和霓虹翠绿（G > 200 且明显高于 R/B，与钴蓝肉度档拉开色相）
    const ringOff = (12 * 116 + 40) * 4
    expect(boosted.data[ringOff + 1]).toBeGreaterThan(205)
    expect(boosted.data[ringOff + 1]).toBeGreaterThan(boosted.data[ringOff + 2] + 30)
    expect(boosted.data[ringOff + 1]).toBeGreaterThan(boosted.data[ringOff] + 90)
    expect(boosted.data[ringOff + 3]).toBeGreaterThan(190)
    // 紧贴环外的 1px 位置产生深翠黑对比外轮廓（避免浅羊皮纸泛白糊边）
    const rimOff = (9 * 116 + 40) * 4
    expect(boosted.data[rimOff + 3]).toBeGreaterThan(40)
    expect(boosted.data[rimOff + 1]).toBeLessThan(60)
    // 远离边框的外部透明区与 padding 保持纯透明
    expect(boosted.data[(2 * 116 + 2) * 4 + 3]).toBe(0)
    expect(boosted.data[(180 * 116 + 112) * 4 + 3]).toBe(0)

    const origDds = encodePoe2WorldMapDds(origImg, 2)
    const patched = patchPropagationDds(origDds.dds, origDds.header, 107, 175)
    expect(patched.dds.length).toBe(origDds.dds.length)
    expect(patched.header.length).toBe(origDds.header.length)
  })

  it('collectRuneIconJobs 正确收集 33 枚大字任务（含 Rage→Enrage）与 6 枚怪血条预警任务', () => {
    const jobs = collectRuneIconJobs(
      normalizeExpeditionMarks({
        stone: { ...DEFAULT_EXPEDITION_MARKS.stone, runeTextTiles: true, alertEnemyBarRunes: true }
      })
    )
    expect(jobs.length).toBe(39)
    const rageJob = jobs.find((j) => j.pngName === 'rage.png')!
    expect(rageJob.variants.length).toBe(4)
    expect(rageJob.variants[0].ddsPath).toContain('remnantruneenrage.dds')
    expect(rageJob.variants[2].ddsPath).toContain('tomeruneenrage.dds')

    const enemyCelestial = jobs.find((j) => j.pngName === 'enemy_celestial.png')!
    expect(enemyCelestial.variants.length).toBe(2)
    expect(enemyCelestial.variants[0].ddsPath).toContain('enemyhealthbars/runes/4k/enemyrunecelestial.dds')
    expect(enemyCelestial.variants[1].ddsPath).toContain('enemyhealthbars/runes/enemyrunecelestial.dds')
  })
})

describe('探险小地图图标、特殊遗物 3D 光柱与 buildAtlasPlan 全套集成', () => {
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

  it('attachExpeditionBeam 追加至 AttachedAnimatedObject 末尾并保持幂等，光柱外壳自带 AnimationController 防闪退', () => {
    const plainAo = encodeUtf16Bom('version 3\r\nextends "Metadata/Parent"\r\n\r\nclient\r\n{\r\n}\r\n')
    const out1 = attachExpeditionBeam(plainAo)
    expect(decodeUtf16(out1)).toContain(EXPEDITION_BEAM_AO)
    expect(attachExpeditionBeam(out1)).toEqual(out1)

    const withBlock = encodeUtf16Bom(
      'version 3\r\nextends "Metadata/Parent"\r\n\r\nAttachedAnimatedObject\r\n{\r\n\tattached_object = "aux_mid foo.ao"\r\n}\r\n'
    )
    const out2 = attachExpeditionBeam(withBlock)
    const text2 = decodeUtf16(out2)
    expect(text2).toContain('foo.ao')
    expect(text2).toContain(EXPEDITION_BEAM_AO)
    // 原挂件必须保留在索引 0，光柱追加在其后
    expect(text2.indexOf('foo.ao')).toBeLessThan(text2.indexOf(EXPEDITION_BEAM_AO))

    const assets = buildExpeditionBeamAssets(() => makeFakeMat())
    expect(assets.map((a) => a.path)).toEqual([
      EXPEDITION_BEAM_AO.toLowerCase(),
      EXPEDITION_BEAM_MESH_AO.toLowerCase(),
      ...EXPEDITION_BEAM_MATS.map((m) => m.target.toLowerCase())
    ])
    // 外壳必须 extends Metadata/Parent 且含 AnimationController，网格挂在其下
    const wrapper = decodeUtf16(assets[0].data)
    expect(wrapper).toContain('extends "Metadata/Parent"')
    expect(wrapper).toContain('AnimationController')
    expect(wrapper).toContain('ClientAnimationController')
    expect(wrapper).toContain(EXPEDITION_BEAM_MESH_AO)
    const mesh = decodeUtf16(assets[1].data)
    expect(mesh).toContain('extends "Metadata/FmtParent"')
    expect(mesh).toContain('FarudinCitadelMap_pin_01.fmt')
  })

  it('buildAtlasPlan 集成全套探险原生套件（大字贴图 + 方案 1~4 + 未發現 + 光柱）且与 fx overlay 无冲突', async () => {
    const files = new Map<string, Buffer>()
    const temps = new Map<string, Buffer>()
    const hengePath = EXPEDITION_SPECIAL_REMNANT_AOS[0]
    const fxStrippedAo = encodeUtf16Bom('version 3\r\nextends "Metadata/Parent"\r\n// fx-stripped\r\n')
    const fxSrcFile = '/tmp/fake_fx_henge.ao'
    temps.set(fxSrcFile, fxStrippedAo)

    files.set(
      EXPEDITION_CSD_PATHS.main,
      encodeCsd(
        [
          'description',
          '\t1 never_take_critical_strike',
          '\t1',
          '\t\t# "No crit"',
          '\tlang "Traditional Chinese"',
          '\t1',
          '\t\t# "不能暴擊"',
          '',
          'description',
          '\t1 dummy_expedition_sentinel_power_rune',
          '\t1',
          '\t\t# "<<ExpedRunePower>> [PowerRune|Power Rune]"',
          '\tlang "Traditional Chinese"',
          '\t1',
          '\t\t# "<<ExpedRunePower>> [PowerRune|力量符文]"',
          ''
        ].join('\r\n'),
        true
      )
    )
    files.set(
      'data/balance/traditional chinese/clientstrings.datc64',
      makeClientStringsDat([[UNDISCOVERED_RECIPE_KEY, '未發現']])
    )
    files.set(
      keywordPopupsPath('traditional chinese'),
      makeKeywordPopupsDat(
        EXPEDITION_RUNES.map((r) => [r.keywordPopupId, `${r.name.tw}符文`, `<<ExpedRune${r.id}>>old`])
      )
    )
    // 放入 1 枚石碑符文、1 枚怪血条符文与 1 组传递槽样本 DDS 验证完整编码管线
    const fakeTile92 = encodePoe2WorldMapDds({ width: 92, height: 92, data: new Uint8Array(92 * 92 * 4) }, 2)
    files.set('art/textures/interface/2d/2dart/uiimages/ingame/expedition/remnant/4k/remnantrarerunepower.dds', fakeTile92.dds)
    files.set('art/textures/interface/2d/2dart/uiimages/ingame/expedition/remnant/4k/remnantrarerunepower.dds.header', fakeTile92.header)

    const fakeEnemy52 = encodePoe2WorldMapDds({ width: 52, height: 52, data: new Uint8Array(52 * 52 * 4) }, 2)
    files.set('art/textures/interface/2d/2dart/uiimages/ingame/enemyhealthbars/runes/4k/enemyrunecelestial.dds', fakeEnemy52.dds)
    files.set('art/textures/interface/2d/2dart/uiimages/ingame/enemyhealthbars/runes/4k/enemyrunecelestial.dds.header', fakeEnemy52.header)

    const fakeProp = encodePoe2WorldMapDds({ width: 116, height: 184, data: new Uint8Array(116 * 184 * 4) }, 2)
    files.set(RUNE_PROPAGATION_VARIANTS[0].ddsPath, fakeProp.dds)
    files.set(RUNE_PROPAGATION_VARIANTS[0].headerPath, fakeProp.header)

    for (const m of EXPEDITION_BEAM_MATS) files.set(m.source.toLowerCase(), makeFakeMat())

    const cfg = normalizeAtlasMarks({
      ...DEFAULT_ATLAS_MARKS,
      rumour: { grades: {}, showMap: false, showGrade: false, colorFrom: null, notes: {} },
      expedition: {
        remnant: { enabled: true, dangerStats: ['never_take_critical_strike'], warnStats: [], rewardStats: [], withLabel: true },
        stone: { ...EXPEDITION_STONE_ALL_ON },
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
    expect(repPaths).toContain(keywordPopupsPath('traditional chinese'))
    expect(repPaths).toContain('art/textures/interface/2d/2dart/uiimages/ingame/expedition/remnant/4k/remnantrarerunepower.dds')
    expect(repPaths).toContain('art/textures/interface/2d/2dart/uiimages/ingame/enemyhealthbars/runes/4k/enemyrunecelestial.dds')
    expect(repPaths).toContain(RUNE_PROPAGATION_VARIANTS[0].ddsPath)
    expect(repPaths).toContain(hengePath)
    // 确认叠加在 fx-stripped 的 .ao 上而非丢失 fx 改动
    const hengeOut = decodeUtf16(temps.get(res.plan.replacements.find((r) => r.path === hengePath)!.srcFile)!)
    expect(hengeOut).toContain('// fx-stripped')
    expect(hengeOut).toContain(EXPEDITION_BEAM_AO)
    expect(res.plan.additions?.map((a) => a.path)).toContain(EXPEDITION_BEAM_AO.toLowerCase())
  })
})
