/**
 * 内置收藏：随应用发布的常用搜索公式（只读；可复制/载入/另存为我的收藏）。
 * 清单与串来源：0.5「Return of the Ancients」社区实战调研，逐条出处见
 * doc/research/game/regex-community-presets-0.5.md（poe2.re 0.5 生成数据 / Maxroll / mobalytics 等）。
 * state 可结构化表达的条目支持载入编辑（词缀文本为英文客户端模板，与场景池模板一致）；
 * 社区逐字串（属性行 OR 组合、练级万金油）超出结构化模型，仅复制（state 缺省）。
 * 游戏版本更新会清洗词缀池（0.5 已发生一次），版本升级时本清单需随调研复核。
 * author: wangjie
 */
import type { ConditionGroup } from './groups'
import type { WaystoneFilters } from './waystone'
import type { TabletFilters } from './tablet'
import type { VendorFilters } from './vendor'
import type { RegexScene } from '../regex-presets'

/** 三语文案 */
export interface BuiltinText {
  cn: string
  tw: string
  en: string
}

/** 内置收藏条目 */
export interface BuiltinFavorite {
  key: string
  scene: RegexScene
  name: BuiltinText
  desc: BuiltinText
  /** 出处（展示于详情，台账在调研文档） */
  source: string
  /** 英文客户端成串（社区逐字串或编译快照；载入编辑的条目按当前语料重算） */
  output: string
  /** 可载入编辑的结构化状态；缺省 = 仅复制 */
  state?: {
    groups?: ConditionGroup[]
    waystone?: WaystoneFilters
    tablet?: TabletFilters
    vendor?: VendorFilters
    relicCategories?: string[]
  }
}

/** 生成内置条件组 id（固定前缀，避免与用户存档 id 冲突） */
const gid = (key: string, n: number): string => `builtin-${key}-${n}`

export const BUILTIN_FAVORITES: BuiltinFavorite[] = [
  {
    key: 'waystone-avoid',
    scene: 'waystone',
    name: { cn: '通用避雷（回复/抗性/暴击/快怪）', tw: '通用避雷（回復/抗性/暴擊/快怪）', en: 'Avoid dangerous mods' },
    desc: {
      cn: '非（少回复 或 元素穿透 或 -最大抗性 或 暴击 或 快怪），洗图先排掉打不动的词缀',
      tw: '非（少回復 或 元素穿透 或 -最大抗性 或 暴擊 或 快怪）',
      en: 'Exclude: less recovery / penetration / -max res / crit / fast monsters'
    },
    source: 'poe2.re 0.5 数据',
    output: '"!less r|trates|% ma|ance$|k, c"',
    state: {
      groups: [
        {
          id: gid('waystone-avoid', 1),
          mode: 'exclude',
          affixes: [
            { text: 'Players have #% less Recovery Rate of Life and Energy Shield' },
            { text: 'Monster Damage Penetrates #% Elemental Resistances' },
            { text: '#% maximum Player Resistances' },
            { text: 'Monsters have #% increased Critical Hit Chance' },
            { text: 'Monsters have #% increased Attack, Cast and Movement Speed' }
          ]
        }
      ]
    }
  },
  {
    key: 'waystone-sixmod',
    scene: 'waystone',
    name: { cn: '六词缀满词图', tw: '六詞綴滿詞圖', en: '6-mod waystones' },
    desc: {
      cn: '复活次数=0（游戏内无法直接数词缀，复活数是唯一代理指标）',
      tw: '復活次數=0（遊戲內無法直接數詞綴，復活數是唯一代理指標）',
      en: 'Revives available: 0 (the only proxy for 6-mod waystones)'
    },
    source: 'poe2.re issue #210 + 官方论坛 3858429',
    output: '"le: 0"',
    state: { waystone: { revives: { min: 0, max: 0 } } }
  },
  {
    key: 'waystone-dual-yield',
    scene: 'waystone',
    name: { cn: '双收益起步（数量/稀有度 ≥30%）', tw: '雙收益起步（數量/稀有度 ≥30%）', en: 'Quantity or Rarity ≥30%' },
    desc: {
      cn: '数量≥30% 或 稀有度≥30%（属性行 OR 组合，结构化条件为且故仅复制）',
      tw: '數量≥30% 或 稀有度≥30%',
      en: 'Item Quantity ≥30% OR Item Rarity ≥30%'
    },
    source: 'poe2.re 属性行范式 + Maxroll 阈值',
    output: '"m q.*([3-9].|\\d\\d\\d)%|m rar.*([3-9].|\\d\\d\\d)%"'
  },
  {
    key: 'waystone-dropchance',
    scene: 'waystone',
    name: { cn: '石板流掉率（≥90%）', tw: '石板流掉率（≥90%）', en: 'Waystone Drop Chance ≥90%' },
    desc: {
      cn: '换界石掉落几率≥90%，塔板流刷图基线',
      tw: '換界石掉落幾率≥90%，塔板流刷圖基線',
      en: 'Drop chance ≥90% for tablet farming'
    },
    source: 'poe2.re 范式 + IGGM 0.5 石板 Farm 指南',
    output: '"p c.*(9.|\\d\\d\\d)%"',
    state: { waystone: { dropChance: 90 } }
  },
  {
    key: 'waystone-density',
    scene: 'waystone',
    name: { cn: '稀有怪密度（≥30% / 包≥20%）', tw: '稀有怪密度（≥30% / 包≥20%）', en: 'Rare monsters / pack size' },
    desc: {
      cn: '稀有怪≥30% 或 包大小≥20%（属性行 OR 组合，仅复制）',
      tw: '稀有怪≥30% 或 包大小≥20%',
      en: 'Rare Monsters ≥30% OR Pack Size ≥20%'
    },
    source: 'poe2.re 范式 + Maxroll 阈值思路',
    output: '"e mo.*([3-9].|\\d\\d\\d)%|k s.*([2-9].|\\d\\d\\d)%"'
  },
  {
    key: 'waystone-t15-clean',
    scene: 'waystone',
    name: { cn: 'T15+ 未腐化', tw: 'T15+ 未腐化', en: 'T15-16 uncorrupted' },
    desc: {
      cn: '阶级 15-16 且未腐化（留给自己洗）',
      tw: '階級 15-16 且未腐化（留給自己洗）',
      en: 'Tier 15-16, uncorrupted, ready to roll'
    },
    source: 'poe2.re 生成范式',
    output: '"er 1[5-6]\\)" "!corr"',
    state: { waystone: { tier: { min: 15, max: 16 }, corrupted: false } }
  },
  {
    key: 'tablet-ritual',
    scene: 'tablet',
    name: { cn: 'Ritual 神板（重掷/Omen）', tw: 'Ritual 神板（重擲/Omen）', en: 'Ritual god-tablet' },
    desc: {
      cn: '额外重掷次数 或 Omen 几率——0.5 市场单缀约 17D',
      tw: '額外重擲次數 或 Omen 幾率——0.5 市場單綴約 17D',
      en: 'Reroll Favours or Omen chance — top value mods in 0.5'
    },
    source: 'poe2.re 0.5 数据 + IGGM/timesaver',
    output: '"tual" "allo|l fa"',
    state: {
      tablet: { types: ['Ritual Tablet'] },
      groups: [
        {
          id: gid('tablet-ritual', 1),
          mode: 'include',
          affixes: [
            { text: 'Ritual Altars in Map allow rerolling Favours # additional times' },
            { text: 'Ritual Favours in Map have #% increased chance to be Omens' }
          ]
        }
      ]
    }
  },
  {
    key: 'tablet-breach',
    scene: 'tablet',
    name: { cn: 'Breach 钱板（稀有怪/Hiveblood）', tw: 'Breach 錢板（稀有怪/Hiveblood）', en: 'Breach money-tablet' },
    desc: {
      cn: '稳定后额外稀有怪 或 Hiveblood 数量——0.5 好组合 10-30D',
      tw: '穩定後額外稀有怪 或 Hiveblood 數量',
      en: 'Extra Rares when Stabilised or Hiveblood quantity'
    },
    source: 'poe2.re 0.5 数据 + timesaver',
    output: '"eac" "wh|eb"',
    state: {
      tablet: { types: ['Breach Tablet'] },
      groups: [
        {
          id: gid('tablet-breach', 1),
          mode: 'include',
          affixes: [
            { text: 'Unstable Breaches in Map spawn # additional Rare Monsters when Stabilised' },
            { text: '#% increased Quantity of Hiveblood found in Map' }
          ]
        }
      ]
    }
  },
  {
    key: 'tablet-multiplier',
    scene: 'tablet',
    name: { cn: '石板通用乘区留板', tw: '碑牌通用乘區留板', en: 'Keep-worthy multipliers' },
    desc: {
      cn: 'Effectiveness 或 地图稀有度 或 稀有怪数 或 随机词缀，任一命中就别扔',
      tw: 'Effectiveness 或 地圖稀有度 或 稀有怪數 或 隨機詞綴，任一命中就別扔',
      en: 'Effectiveness / map rarity / rare count / random mods'
    },
    source: 'poe2.re 0.5 数据 + mmoexp 定价逻辑',
    output: '"eness$|ms f|f rare m|ndo"',
    state: {
      groups: [
        {
          id: gid('tablet-multiplier', 1),
          mode: 'include',
          affixes: [
            { text: 'Monsters have #% increased Effectiveness' },
            { text: '#% increased Rarity of Items found in Map' },
            { text: 'Map has #% increased number of Rare Monsters' },
            { text: 'Map has # additional random Modifiers' }
          ]
        }
      ]
    }
  },
  {
    key: 'vendor-leveling-phys',
    scene: 'vendor',
    name: { cn: '练级万金油（物理/通用）', tw: '練級萬金油（物理/通用）', en: 'Leveling all-rounder (phys)' },
    desc: {
      cn: '插槽 或 移速 或 物伤 或 附加伤 或 +投射等级 或 攻速（社区逐字串，仅复制）',
      tw: '插槽 或 移速 或 物傷 或 附加傷 或 +投射等級 或 攻速',
      en: 'Sockets / move speed / phys / added dmg / proj level / attack speed'
    },
    source: 'Maxroll LA Deadeye 0.5.4 指南（2026-06-26）',
    output: '"ts: S|\\d+% i.+mov|d Ph|ds .+Da|ll P|k Sp"'
  },
  {
    key: 'vendor-leveling-caster',
    scene: 'vendor',
    name: { cn: '练级万金油（法系）', tw: '練級萬金油（法系）', en: 'Leveling all-rounder (caster)' },
    desc: {
      cn: '移速 或 法伤 或 +法术等级 或 Spirit 或 施速 或 生命（社区逐字串，仅复制）',
      tw: '移速 或 法傷 或 +法術等級 或 Spirit 或 施速 或 生命',
      en: 'Move speed / spell dmg / spell levels / spirit / cast speed / life'
    },
    source: 'mobalytics Plant Oracle Druid 0.5',
    output: '"\\d+% i.+mov|ph.*da|ell.*ge$|^\\+.*l sp.*ls$|spiri|st spe|\\d.+life"'
  },
  {
    key: 'vendor-boots-ms',
    scene: 'vendor',
    name: { cn: '移速鞋速查', tw: '移速鞋速查', en: 'Movement speed boots' },
    desc: {
      cn: '鞋类 且 任意移速',
      tw: '鞋類 且 任意移速',
      en: 'Boots with any movement speed'
    },
    source: 'poe2.re vendor 积木',
    output: '"s: boo" "vement"',
    state: {
      vendor: { categories: ['boots'] },
      groups: [
        {
          id: gid('vendor-boots-ms', 1),
          mode: 'include',
          affixes: [{ text: '#% increased Movement Speed' }]
        }
      ]
    }
  }
]
