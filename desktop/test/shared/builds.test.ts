/**
 * 热门 Build 领域单元测试：
 *   1. 真实 shared/data/game.db（Schema v6）全量读取与双轨/双阶段完整性；
 *   2. 全部内置黄装槽 100% 通过 CraftSim 做装池与可行性校验；
 *   3. 实时暗金造价核算（必需/可选拆分与 ex/div 换算）；
 *   4. PoB2 Base64 + Zlib XML 解码与 pobb.in 识别；
 *   5. PoE2 1.0.0 游戏内 `.build` JSON 导出结构验证；
 *   6. poe.ninja 深链、正则工具桥接与过滤器规则同步（通过 generateFilter 语法验证）。
 * author: wangjie
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { deflateSync, inflateSync } from 'node:zlib'
import initSqlJs from 'sql.js'
import { loadGameData } from '@shared/gamedb/load'
import type { GameData } from '@shared/gamedb/types'
import { craftFeasibility } from '@shared/craft-solver/feasibility'
import type { TargetAffixSpec } from '@shared/craft-solver/types'
import { DEFAULT_ITEM_FILTER } from '@shared/filter/model'
import { generateFilter, validateFilter } from '@shared/filter/generate'
import {
  applyBuildFilterHighlight,
  buildAscendancyIconPath,
  buildClassIconPath,
  buildEntryToIngameFile,
  buildNinjaUrl,
  buildToRegexBridge,
  computeBuildCostOverview,
  computeStageCost,
  decodePobBase64Payload,
  formatAnointEmotion,
  formatBuildCost,
  parsePobXml,
  personalBuildToIngameFile,
  pobXmlToPersonalBuild,
  resolvePobbinRawUrl,
  sanitizeBuildFileSlug,
  slotToCraftBridge,
  summarizePassiveStats,
  type BuildPriceIndex
} from '@shared/builds'

const DB_PATH = resolve(__dirname, '../../../shared/data/game.db')
const ASSETS_DIR = resolve(__dirname, '../../../shared/assets')

let gameData: GameData

beforeAll(async () => {
  const SQL = await initSqlJs()
  const db = new SQL.Database(readFileSync(DB_PATH))
  try {
    gameData = loadGameData(db)
  } finally {
    db.close()
  }
})

describe('热门 Build 真库加载与做装联动（Schema v8）', () => {
  it('加载 1.0 起精选 Build 目录（无 1.0 前常驻凑数条目）与官方 1.0 天赋树', () => {
    const { archetypes, entries, gems, uniques, passiveTree } = gameData.builds
    expect(archetypes.length).toBeGreaterThanOrEqual(20)
    expect(new Set(archetypes.map((a) => a.classCode)).size).toBe(10)
    expect(archetypes.every((a) => a.introducedVersion === '1.0.0')).toBe(true)
    const season = entries.filter((e) => e.track === 'season')
    const standard = entries.filter((e) => e.track === 'standard')
    expect(season.length).toBe(archetypes.length)
    expect(standard.length).toBe(0)
    expect(season.every((e) => e.gameVersion === '1.0.0')).toBe(true)
    const totalShare = season.reduce((s, e) => s + (e.ninjaStats?.sharePct ?? 0), 0)
    expect(totalShare).toBeGreaterThan(50)
    expect(totalShare).toBeLessThanOrEqual(100)
    expect(Object.keys(gems).length).toBeGreaterThan(100)
    expect(Object.keys(uniques).length).toBeGreaterThan(25)

    // 官方 1.0 天赋树完整入库（节点、弯曲弧形拓扑边、Mastery 簇心、涂油配方）
    expect(Object.keys(passiveTree.nodes).length).toBeGreaterThan(5000)
    expect(passiveTree.edges.length).toBeGreaterThan(5500)
    expect(passiveTree.edges.filter((e) => e.length === 4).length).toBeGreaterThan(1500)
    expect(Object.values(passiveTree.nodes).filter((n) => n.kind === 'mastery').length).toBeGreaterThan(300)
    expect(formatAnointEmotion('ConcentratedLiquidIsolation', 'cn')).toBe('浓缩孤独')

    // 官方天赋树图集素材包完整落盘（shared/assets/passive-tree/）
    for (const f of ['atlas-meta.json', 'skills.webp', 'skills-disabled.webp', 'frame.webp', 'background.webp', 'main-circle.webp', 'main-circle-active.webp', 'mastery.webp']) {
      expect(existsSync(resolve(ASSETS_DIR, 'passive-tree', f)), `missing passive-tree/${f}`).toBe(true)
    }

    // 全部阶段均包含完整技能栏、真实官方天赋节点与升华节点，且不含非法 mastery 节点；装备按规范栏位顺序排布且覆盖主要槽位
    const SLOT_RANK: Record<string, number> = {
      weapon1: 0, offhand: 1, weapon2: 2, offhand2: 3, helm: 4, body: 5, gloves: 6, boots: 7,
      amulet: 8, ring1: 9, ring2: 10, belt: 11, flask: 12, jewel: 13
    }
    for (const entry of entries) {
      for (const st of entry.stages) {
        expect(st.skillGroups.length, `${entry.id}/${st.stageKey} skillGroups`).toBeGreaterThanOrEqual(
          st.stageKey === 'starter' ? 5 : 7
        )
        expect(st.slots.length, `${entry.id}/${st.stageKey} slots`).toBeGreaterThanOrEqual(8)
        for (let i = 1; i < st.slots.length; i++) {
          const prev = SLOT_RANK[st.slots[i - 1].slot] ?? 99
          const curr = SLOT_RANK[st.slots[i].slot] ?? 99
          expect(curr, `${entry.id}/${st.stageKey} slot order ${st.slots[i - 1].slot} -> ${st.slots[i].slot}`).toBeGreaterThanOrEqual(prev)
        }
        // 带 Sigil of Power（能量法印）的阶段必须配武器组 II 鸣谐长杖
        if (st.skillGroups.some((g) => g.activeNameEn === 'Sigil of Power')) {
          expect(st.slots.some((sl) => sl.slot === 'weapon2' && sl.baseCode === 'Staff'), `${entry.id}/${st.stageKey} missing weapon2 Chiming Staff`).toBe(true)
        }
        expect(st.passiveNodes.length, `${entry.id}/${st.stageKey} passiveNodes`).toBeGreaterThan(5)
        expect(st.ascendancyNodes.length, `${entry.id}/${st.stageKey} ascendancyNodes`).toBeGreaterThan(2)
        for (const id of st.passiveNodes) {
          const n = passiveTree.nodes[id]
          expect(n, `missing node ${id}`).toBeDefined()
          expect(n.kind, `illegal mastery allocation ${id}`).not.toBe('mastery')
        }
        if (st.passiveMeta?.ascendancyId) {
          expect(
            existsSync(resolve(ASSETS_DIR, 'passive-tree', `asc-${st.passiveMeta.ascendancyId}.webp`)),
            `missing asc-${st.passiveMeta.ascendancyId}.webp`
          ).toBe(true)
        }
        if (st.passiveMeta?.anointSkill != null) {
          expect(passiveTree.nodes[st.passiveMeta.anointSkill]?.recipe?.length).toBe(3)
        }
      }
    }
    const sampleStage = season[0].stages[0]
    expect(summarizePassiveStats(passiveTree, sampleStage.passiveNodes, 'cn').length).toBeGreaterThan(0)

    // Season 条目应含 poe.ninja 统计与 Patch Delta，1.0 期间 Standard 为空（待 2.0 归档 1.0）
    expect(season.every((e) => e.ninjaStats !== null && e.patchDelta !== null)).toBe(true)
    expect(standard).toEqual([])

    // 衔接类型齐全（直通 / 转型 / 纯后期二号机）
    const transitions = new Set(season.map((e) => e.transitionType))
    expect(transitions.has('direct')).toBe(true)
    expect(transitions.has('pivot')).toBe(true)
    expect(transitions.has('endgame_only')).toBe(true)

    // 新增火弓冰射（Fubgun 1.0）双武器组完整入库：武器组 I 黄弓 + 箭袋、武器组 II 希望之火
    const fireIce = season.find((e) => e.archetypeId === 'deadeye-fire-ice-shot')
    expect(fireIce).toBeDefined()
    const fireIceBis = fireIce!.stages.find((s) => s.stageKey === 'endgame_bis')!
    expect(fireIceBis.slots.some((sl) => sl.slot === 'weapon1' && sl.baseCode === 'Bow')).toBe(true)
    expect(fireIceBis.slots.some((sl) => sl.slot === 'offhand' && sl.baseCode === 'Quiver')).toBe(true)
    expect(fireIceBis.slots.some((sl) => sl.slot === 'weapon2' && sl.itemKind === 'unique' && uniques[sl.itemId!]?.nameEn === 'The Flame of Hope')).toBe(true)

    // 新增唤雷师时空剔骨（AquaMiko 1.0）双武器组完整入库：武器组 I 翠绿獠牙 + 仁善之心、武器组 II 巨血双手剑 + 斯瓦林、时空之肌
    const aquaMiko = season.find((e) => e.archetypeId === 'invoker-temporalis-eviscerate')
    expect(aquaMiko).toBeDefined()
    const aquaMikoBis = aquaMiko!.stages.find((s) => s.stageKey === 'endgame_bis')!
    expect(aquaMikoBis.slots.some((sl) => sl.slot === 'weapon1' && sl.itemKind === 'unique' && uniques[sl.itemId!]?.nameEn === 'Greentusk')).toBe(true)
    expect(aquaMikoBis.slots.some((sl) => sl.slot === 'offhand' && sl.itemKind === 'unique' && uniques[sl.itemId!]?.nameEn === 'Benevolence')).toBe(true)
    expect(aquaMikoBis.slots.some((sl) => sl.slot === 'weapon2' && sl.baseCode === 'Two Hand Sword')).toBe(true)
    expect(aquaMikoBis.slots.some((sl) => sl.slot === 'offhand2' && sl.itemKind === 'unique' && uniques[sl.itemId!]?.nameEn === 'Svalinn')).toBe(true)
    expect(aquaMikoBis.slots.some((sl) => sl.slot === 'body' && sl.itemKind === 'unique' && uniques[sl.itemId!]?.nameEn === 'Temporalis')).toBe(true)
    expect(aquaMikoBis.keystones).toContain("Giant's Blood")
    expect(aquaMikoBis.keystones).toContain('Unwavering Stance')

    // 新增追猎者奥法箭术火弓冰射（CloudConega#4427 / NerfshadowRadahn 1.0）双武器组弓+法杖完整入库
    const pfArcane = season.find((e) => e.archetypeId === 'pathfinder-arcane-archery-ice-shot')
    expect(pfArcane).toBeDefined()
    const pfArcaneBis = pfArcane!.stages.find((s) => s.stageKey === 'endgame_bis')!
    expect(pfArcaneBis.keystones).toContain('Arcane Archery')
    expect(pfArcaneBis.slots.some((sl) => sl.slot === 'weapon1' && sl.itemKind === 'unique' && uniques[sl.itemId!]?.nameEn === 'The Flame of Hope')).toBe(true)
    expect(pfArcaneBis.slots.some((sl) => sl.slot === 'offhand' && sl.baseCode === 'Wand')).toBe(true)
    expect(pfArcaneBis.slots.some((sl) => sl.slot === 'weapon2' && sl.baseCode === 'Bow')).toBe(true)
    expect(pfArcaneBis.slots.some((sl) => sl.slot === 'offhand2' && sl.itemKind === 'unique' && uniques[sl.itemId!]?.nameEn === "Runeseeker's Call")).toBe(true)
    expect(pfArcaneBis.skillGroups.length).toBeGreaterThanOrEqual(11)

    // 新增武器大师双玄锋血魔流血（Xx_Rusi0216_xX#8433 / ハードな剣士ルシ 1.0）
    const rusiBleed = season.find((e) => e.archetypeId === 'duelist-maa-sable-edge-bleed')
    expect(rusiBleed).toBeDefined()
    const rusiBis = rusiBleed!.stages.find((s) => s.stageKey === 'endgame_bis')!
    expect(rusiBis.keystones).toContain("Giant's Blood")
    expect(rusiBis.keystones).toContain('Blood Magic')
    expect(rusiBis.keystones).toContain('Iron Reflexes')
    expect(rusiBis.slots.filter((sl) => (sl.slot === 'weapon1' || sl.slot === 'offhand') && sl.itemKind === 'unique' && uniques[sl.itemId!]?.nameEn === 'Sable Edge').length).toBe(2)
    expect(rusiBis.slots.some((sl) => sl.slot === 'weapon2' && sl.itemKind === 'unique' && uniques[sl.itemId!]?.nameEn === 'Benevolence')).toBe(true)
    expect(rusiBis.slots.some((sl) => sl.slot === 'offhand2' && sl.itemKind === 'unique' && uniques[sl.itemId!]?.nameEn === 'Crest of Ardura')).toBe(true)

    // 新增潜行者希望之火完美狙击（Yucled#2544 / ゆくゆくりっど 1.0）
    const yucledSnipe = season.find((e) => e.archetypeId === 'shadow-infiltrator-flame-snipe')
    expect(yucledSnipe).toBeDefined()
    const yucledBis = yucledSnipe!.stages.find((s) => s.stageKey === 'endgame_bis')!
    expect(yucledBis.keystones).toContain('Avatar of Fire')
    expect(yucledBis.slots.some((sl) => sl.slot === 'weapon1' && sl.itemKind === 'unique' && uniques[sl.itemId!]?.nameEn === 'The Flame of Hope')).toBe(true)
    expect(yucledBis.slots.some((sl) => sl.slot === 'helm' && sl.itemKind === 'unique' && uniques[sl.itemId!]?.nameEn === 'Decree of Acuity')).toBe(true)
    expect(yucledBis.slots.some((sl) => sl.slot === 'flask' && sl.itemKind === 'unique' && uniques[sl.itemId!]?.nameEn === 'Opportunity')).toBe(true)

    // 全部流派的职业与升华官方立绘均存在于 shared/assets/class-icons/
    for (const arch of archetypes) {
      const clsIcon = buildClassIconPath(arch.classCode)
      const ascIcon = buildAscendancyIconPath(arch.ascendancy.en, arch.classCode)
      expect(existsSync(resolve(ASSETS_DIR, clsIcon)), `missing ${clsIcon}`).toBe(true)
      expect(existsSync(resolve(ASSETS_DIR, ascIcon)), `missing ${ascIcon}`).toBe(true)
    }
  })

  it('全部内置黄装槽在 CraftSim 真实词缀池中 100% 命中且可求解', () => {
    const classByCode = new Map(gameData.craft.classes.map((c) => [c.code, c]))
    let rareSlotCount = 0

    for (const entry of gameData.builds.entries) {
      for (const stage of entry.stages) {
        for (const slot of stage.slots) {
          if (slot.itemKind !== 'rare_craft') continue
          rareSlotCount++
          const payload = slotToCraftBridge(entry, slot, entry.title.en)
          expect(payload, `${entry.id}/${slot.id}`).not.toBeNull()
          const cls = classByCode.get(payload!.baseCode)
          expect(cls, `missing craft class ${payload!.baseCode}`).toBeDefined()

          const modKeyOf = (m: { statId: string | null; textEn: string }): string =>
            m.statId || 't:' + m.textEn.toLowerCase().replace(/[0-9]/g, '').replace(/[()[\]+%.,\-–—]/g, ' ').replace(/\s+/g, ' ').trim()

          const normalPool = [
            ...cls!.prefix.map((m) => ({ statId: modKeyOf(m), family: m.family, gen: 'prefix' as const, tier: m.tier, ilvl: m.ilvl, weight: Math.max(1, m.weight), tags: [] })),
            ...cls!.suffix.map((m) => ({ statId: modKeyOf(m), family: m.family, gen: 'suffix' as const, tier: m.tier, ilvl: m.ilvl, weight: Math.max(1, m.weight), tags: [] }))
          ]
          const targets: TargetAffixSpec[] = slot.craftTargets.map((ct, idx) => ({
            targetId: `t${idx}`,
            statId: ct.modKey,
            family: ct.family,
            gen: ct.gen,
            label: ct.labelEn,
            tier: { mode: 'minimum', tier: ct.tier },
            source: 'normal',
            required: true
          }))

          const feas = craftFeasibility(
            targets,
            { normal: normalPool, desecrated: [], essence: [], socket: [] },
            payload!.itemLevel
          )
          expect(feas.legal, `不可打造槽位 ${entry.id}/${slot.id}: ${feas.reasons.join('; ')}`).toBe(true)
        }
      }
    }
    expect(rareSlotCount).toBeGreaterThan(200)
  })
})

describe('实时暗金估价与格式化', () => {
  it('按必需/可选暗金汇总 ex 与 div 造价', () => {
    const fi = gameData.builds.entries.find((e) => e.id === 's10-deadeye-fire-ice-shot')!
    const bis = fi.stages.find((s) => s.stageKey === 'endgame_bis')!
    const prices: BuildPriceIndex = {
      league: 'Conquerors of Wraeclast',
      syncedAt: '2026-12-24T00:00:00Z',
      divinePrice: 120,
      byNameLower: {
        'the flame of hope': { nameEn: 'The Flame of Hope', priceEx: 600, quantity: 24, history: [] },
        headhunter: { nameEn: 'Headhunter', priceEx: 4800, quantity: 32, history: [] },
        pragmatism: { nameEn: 'Pragmatism', priceEx: 240, quantity: 14, history: [] }
      }
    }

    const summary = computeStageCost(bis, gameData.builds.uniques, prices)
    expect(summary.requiredEx).toBe(840)
    expect(summary.requiredDiv).toBe(7)
    expect(summary.optionalEx).toBe(4800)
    expect(summary.totalEx).toBe(5640)
    expect(summary.mostExpensive?.nameEn).toBe('Headhunter')

    const overview = computeBuildCostOverview(fi, gameData.builds.uniques, prices)
    expect(overview.hasPrices).toBe(true)
    expect(overview.bisDiv).toBe(7)
    expect(formatBuildCost(4800, 40, 120)).toBe('40d')
    expect(formatBuildCost(45, 45 / 120, 120)).toBe('45e')
    expect(formatBuildCost(0, 0, 120)).toBe('0e')
  })
})

describe('PoB2 / pobb.in 解析与 PoE2 1.0 .build 导出', () => {
  const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding>
  <Build className="Ranger" ascendClassName="Deadeye" level="94"/>
  <Notes>Conquerors 1.0 Lightning Arrow test note</Notes>
  <Skills>
    <Skill label="Main Clear" enabled="true">
      <Gem nameSpec="Ice Shot" skillId="IceShot" enabled="true"/>
      <Gem nameSpec="Rapid Attacks II" skillId="SupportRapidAttacksTwo" enabled="true"/>
      <Gem nameSpec="Fork" skillId="SupportFork" enabled="true"/>
    </Skill>
  </Skills>
  <Items>
    <Item id="1">
Rarity: UNIQUE
Headhunter
Heavy Belt
    </Item>
    <Slot name="Belt" itemId="1"/>
  </Items>
  <Tree>
    <Spec nodes="101,202,303,404"/>
  </Tree>
</PathOfBuilding>`

  it('URL-safe Base64 + Zlib 往返解码并绑定本地 game.db ID', () => {
    const compressed = deflateSync(Buffer.from(SAMPLE_XML, 'utf8'))
    const urlSafeCode = compressed.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
    const rawBytes = decodePobBase64Payload(urlSafeCode)
    const xml = inflateSync(rawBytes).toString('utf8')
    const parsed = parsePobXml(xml)

    expect(parsed.className).toBe('Ranger')
    expect(parsed.ascendancy).toBe('Deadeye')
    expect(parsed.level).toBe(94)
    expect(parsed.passiveNodeIds).toEqual(['101', '202', '303', '404'])
    expect(parsed.skillGroups[0].gems.map((g) => g.name)).toEqual(['Ice Shot', 'Rapid Attacks II', 'Fork'])
    expect(parsed.uniques[0]).toEqual({ slot: 'Belt', name: 'Headhunter', baseType: 'Heavy Belt' })

    const gemMap = new Map(Object.values(gameData.builds.gems).map((g) => [g.nameEn.toLowerCase(), g]))
    const uniqueMap = new Map(Object.values(gameData.builds.uniques).map((u) => [u.nameEn.toLowerCase(), u]))

    const { entry, warnings } = pobXmlToPersonalBuild(
      parsed,
      {
        gemIdByNameLower: (n) => {
          const g = gemMap.get(n)
          return g ? { id: g.id, gemKind: g.gemKind } : null
        },
        uniqueIdByNameLower: (n) => uniqueMap.get(n)?.id ?? null
      },
      { source: 'pob2', rawPobCode: urlSafeCode }
    )
    expect(warnings).toEqual([])
    expect(entry.skillGroups[0].activeItemId).not.toBeNull()
    expect(entry.uniqueNames[0].itemId).not.toBeNull()

    // 导出个人导入为游戏内 .build JSON
    const exported = personalBuildToIngameFile(entry)
    expect(exported.version).toBe(1)
    expect(exported.ascendancy).toBe('Deadeye')
    expect(exported.passives).toEqual(['101', '202', '303', '404'])
    expect(exported.skills[0].name).toBe('Ice Shot')
    expect(exported.inventory_slots[0].name).toBe('Headhunter')
  })

  it('正确识别 pobb.in 链接并生成 raw 端点', () => {
    expect(resolvePobbinRawUrl('https://pobb.in/AbCd_1234')).toBe('https://pobb.in/AbCd_1234/raw')
    expect(resolvePobbinRawUrl('eNrt1234')).toBeNull()
    expect(sanitizeBuildFileSlug('Deadeye / Lightning: Arrow*')).toBe('Deadeye-Lightning-Arrow')
  })

  it('内置 Build 导出符合 PoE2 1.0.0 .build 规范', () => {
    const entry = gameData.builds.entries.find((e) => e.id === 's10-deadeye-fire-ice-shot')!
    const arch = gameData.builds.archetypes.find((a) => a.id === entry.archetypeId)!
    const stage = entry.stages[0]
    const file = buildEntryToIngameFile(entry, arch, stage, gameData.builds.uniques, buildNinjaUrl(entry, arch))
    expect(file.version).toBe(1)
    expect(file.ascendancy).toBe('Deadeye')
    expect(file.passives.length).toBeGreaterThan(10)
    expect(file.skills.length).toBeGreaterThan(0)
    expect(file.inventory_slots.length).toBeGreaterThan(0)
  })
})

describe('生态联动（poe.ninja / Regex / Filter）', () => {
  it('构造 poe.ninja URL、正则桥接载荷并生成合法 .filter 规则', () => {
    const entry = gameData.builds.entries.find((e) => e.id === 's10-deadeye-fire-ice-shot')!
    const arch = gameData.builds.archetypes.find((a) => a.id === entry.archetypeId)!
    const starter = entry.stages[0]

    const url = buildNinjaUrl(entry, arch, 'Conquerors of Wraeclast')
    expect(url).toContain('https://poe.ninja/poe2/builds/conquerorsofwraeclast')
    expect(url).toContain('class=Deadeye')

    const rxStarter = buildToRegexBridge(entry, arch, starter, 'starter', 'en', entry.title.en)
    expect(rxStarter.scene).toBe('vendor')
    expect(rxStarter.exclude).toBe(false)
    expect(rxStarter.rawTerms.length).toBeGreaterThan(0)

    const rxAvoid = buildToRegexBridge(entry, arch, starter, 'avoid_maps', 'tw', entry.title.tw)
    expect(rxAvoid.scene).toBe('waystone')
    expect(rxAvoid.exclude).toBe(true)
    expect(rxAvoid.rawTerms.length).toBeGreaterThan(0)

    const { nextConfig, gearClasses, uniqueBases } = applyBuildFilterHighlight(arch, DEFAULT_ITEM_FILTER)
    expect(gearClasses).toContain('Bows')
    expect(uniqueBases.length).toBeGreaterThan(0)
    expect(validateFilter(nextConfig)).toEqual([])
    const text = generateFilter('late', nextConfig, { pack: null, files: new Set(), cnName: () => undefined })
    expect(text).toContain('# Pot build-gear')
    expect(text).toContain('# Pot build-uniques')
    expect(text).toContain('"Bows"')
  })
})
