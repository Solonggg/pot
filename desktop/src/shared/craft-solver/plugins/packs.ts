/**
 * PoE2 1.0.0 赛季做装通货插件注册表（单一真相源）。
 * 新赛季新增做装通货只需在此追加一个 CraftPluginPack（必要时附带 behavior），求解器与 UI 自动生效。
 * author: wangjie
 */
import type { AbstractState } from '../mdp/state'
import { sideCap, slotUsage } from '../mdp/state'
import type { MdpAction } from '../mdp/actions'
import type { CraftRoutePools, TargetAffixSpec } from '../types'
import { EXALT_FLOORS } from '../catalog'
import type { CraftPluginPack, CraftPluginPackId } from './types'

/** 核心包扩展：补充无定向预兆的普通崇高石（基础 / 高阶 / 完美），避免必须依赖预兆才能加词。 */
function enumeratePlainExalts(
  s: AbstractState,
  targets: TargetAffixSpec[],
  _pools: CraftRoutePools,
  ctx: { enabledPacks: ReadonlySet<CraftPluginPackId>; allowPerfectTier: boolean }
): MdpAction[] {
  if (s.rarity !== 'rare' || s.corrupted) return []
  const missing = targets.filter((_, i) => s.targetHits[i] === 'miss')
  if (missing.length === 0) return []
  const use = slotUsage(s, targets)
  const openP = use.prefix < sideCap(s, 'prefix')
  const openS = use.suffix < sideCap(s, 'suffix')
  const missP = missing.some((t) => t.gen === 'prefix' && (t.source === 'normal' || t.source === 'any'))
  const missS = missing.some((t) => t.gen === 'suffix' && (t.source === 'normal' || t.source === 'any'))
  if (!((openP && missP) || (openS && missS))) return []

  const floors = [0, ...EXALT_FLOORS.filter((v) => ctx.allowPerfectTier || v.floor < 50).map((v) => v.floor)]
  return floors.map((floor) => ({
    kind: 'exalt' as const,
    label: floor === 50 ? '完美崇高石（随机）' : floor === 35 ? '高阶崇高石（随机）' : '崇高石（随机）',
    ...(floor ? { minFloor: floor } : {})
  }))
}

export const CRAFT_PLUGIN_PACKS: readonly CraftPluginPack[] = [
  {
    id: 'core',
    seasonTag: 'Core',
    label: { cn: '核心通货', tw: '核心通貨', en: 'Core Orbs' },
    desc: {
      cn: '蜕变、增幅、富豪、点金、普通/高阶/完美崇高、混沌与湮灭石。',
      tw: '蛻變、增幅、富豪、點金、普通/高階/完美崇高、混沌與湮滅石。',
      en: 'Transmute, Augment, Regal, Alchemy, Exalted (Base/Greater/Perfect), Chaos & Annul.'
    },
    defaultEnabled: true,
    locked: true,
    actionKinds: ['transmute', 'augment', 'regal', 'alchemy', 'exalt', 'chaos', 'annul'],
    keyCurrencies: [
      'Orb of Transmutation',
      'Orb of Augmentation',
      'Regal Orb',
      'Orb of Alchemy',
      'Exalted Orb',
      'Greater Exalted Orb',
      'Perfect Exalted Orb',
      'Chaos Orb',
      'Greater Chaos Orb',
      'Perfect Chaos Orb',
      'Orb of Annulment'
    ],
    extraEnumerate: enumeratePlainExalts
  },
  {
    id: 'essences',
    seasonTag: 'Core',
    label: { cn: '精华系', tw: '精華系', en: 'Essences' },
    desc: {
      cn: '蓝转金定向精华与金装完美精华（保底锁定指定目标词缀）。',
      tw: '藍轉金定向精華與金裝完美精華（保底鎖定指定目標詞綴）。',
      en: 'Regular / Greater / Perfect Essences for deterministic target affixes.'
    },
    defaultEnabled: true,
    actionKinds: ['essence', 'perfect-essence'],
    keyCurrencies: ['Perfect Essence of Battle', 'Perfect Essence of Haste', 'Perfect Essence of Sorcery']
  },
  {
    id: 'omens',
    seasonTag: 'Ritual',
    label: { cn: '仪式预兆', tw: '儀式預兆', en: 'Ritual Omens' },
    desc: {
      cn: '左/右旋定向崇高、结晶、抹除、废止、削切之兆、同化预兆与悉妮蔻拉的发丝。',
      tw: '左/右旋定向崇高、結晶、抹除、廢止、削切之兆、同化預兆與悉妮蔻拉的髮絲。',
      en: 'Sinistral/Dextral Exaltation, Crystallisation, Erasure, Whittling, Homogenising & Lock.'
    },
    defaultEnabled: true,
    actionKinds: [],
    controlsOmens: true,
    keyCurrencies: [
      'Omen of Sinistral Exaltation',
      'Omen of Dextral Exaltation',
      'Omen of Greater Exaltation',
      'Omen of Sinistral Crystallisation',
      'Omen of Dextral Crystallisation',
      'Omen of Sinistral Erasure',
      'Omen of Dextral Erasure',
      'Omen of Whittling',
      'Omen of Sinistral Annulment',
      'Omen of Dextral Annulment',
      'Omen of Homogenising Exaltation',
      "Hinekora's Lock"
    ]
  },
  {
    id: 'abyss',
    seasonTag: 'Abyss',
    label: { cn: '深渊亵渎', tw: '深淵褻瀆', en: 'Abyssal Desecration' },
    desc: {
      cn: '保存良好/远古遗骨揭示词缀，含死灵定向、深渊回响、领主预兆与光明之兆重洗成本。',
      tw: '保存良好/遠古遺骨揭示詞綴，含死靈定向、深淵迴響、領主預兆與光明之兆重洗成本。',
      en: 'Preserved/Ancient Bones, Abyssal Echoes, Lich Omens & Omen of Light retries.'
    },
    defaultEnabled: true,
    actionKinds: ['desecrate'],
    keyCurrencies: [
      'Preserved Jawbone',
      'Ancient Jawbone',
      'Preserved Rib',
      'Ancient Rib',
      'Preserved Collarbone',
      'Ancient Collarbone',
      'Preserved Cranium',
      'Omen of Sinistral Necromancy',
      'Omen of Dextral Necromancy',
      'Omen of Abyssal Echoes',
      'Omen of Light'
    ]
  },
  {
    id: 'fracture',
    seasonTag: 'Core',
    label: { cn: '分裂锁词', tw: '分裂鎖詞', en: 'Fracturing' },
    desc: {
      cn: '分裂石随机锁定 1 条成型词缀，后续混沌/湮灭不再损毁该词。',
      tw: '分裂石隨機鎖定 1 條成型詞綴，後續混沌/湮滅不再損毀該詞。',
      en: 'Fracturing Orb locks one explicit modifier permanently against rerolls.'
    },
    defaultEnabled: true,
    actionKinds: ['fracture'],
    keyCurrencies: ['Fracturing Orb']
  },
  {
    id: 'sockets',
    seasonTag: '1.0.0',
    label: { cn: '符文与特化镶嵌', tw: '符文與特化鑲嵌', en: 'Sockets & Talismans' },
    desc: {
      cn: '巧匠石开孔、符文/灵魂核心、瑟雷的凯旋（+1 后缀）与阿斯垂德的创造（+1 工艺）。',
      tw: '巧匠石開孔、符文/靈魂核心、瑟雷的凱旋（+1 後綴）與阿斯垂德的創造（+1 工藝）。',
      en: "Artificer's Orb, Runes/Soul Cores, Serle's Triumph & Astrid's Creativity."
    },
    defaultEnabled: true,
    actionKinds: ['socket', 'serle', 'astrid'],
    keyCurrencies: ["Artificer's Orb", "Serle's Triumph", "Astrid's Creativity"]
  },
  {
    id: 'expedition',
    seasonTag: '1.0.0',
    label: { cn: '探险合金', tw: '探險合金', en: 'Expedition Alloys' },
    desc: {
      cn: '1.0.0 远征合金（Alloy）保底词缀注入（按完美精华规则计价与插件开关控制）。',
      tw: '1.0.0 遠征合金（Alloy）保底詞綴注入（按完美精華規則計價與外掛開關控制）。',
      en: '1.0.0 Expedition Alloy deterministic modifiers (pluggable league module).'
    },
    defaultEnabled: true,
    actionKinds: [],
    keyCurrencies: ['Runic Alloy', "The Runefather's Alloy", "The Runebinder's Alloy"]
  },
  {
    id: 'delirium',
    seasonTag: '1.0.0',
    label: { cn: '谵妄液化情感', tw: '譫妄液化情感', en: 'Liquid Emotions' },
    desc: {
      cn: '1.0.0 液化情感珠宝定向打造（适用于稀有珠宝/失落珠宝插件通道）。',
      tw: '1.0.0 液化情感珠寶定向打造（適用於稀有珠寶/失落珠寶外掛通道）。',
      en: '1.0.0 Delirium Liquid Emotions for Rare/Time-Lost Jewel crafting.'
    },
    defaultEnabled: true,
    actionKinds: [],
    keyCurrencies: ['Liquid Despair', 'Concentrated Liquid Fear', 'Concentrated Liquid Isolation']
  }
]

export const DEFAULT_ENABLED_PACKS: readonly CraftPluginPackId[] = CRAFT_PLUGIN_PACKS.filter(
  (p) => p.defaultEnabled
).map((p) => p.id)

export const PLUGIN_PACK_BY_ID: Readonly<Record<CraftPluginPackId, CraftPluginPack>> = Object.fromEntries(
  CRAFT_PLUGIN_PACKS.map((p) => [p.id, p])
) as Record<CraftPluginPackId, CraftPluginPack>
