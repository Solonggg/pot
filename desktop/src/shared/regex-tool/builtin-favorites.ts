/**
 * 内置收藏：随应用发布的 PoE2 1.0.0「瓦尔克拉斯的征服者」常用搜索公式（只读；可复制/载入编辑/另存为我的）。
 * 按游戏进程明确划分为「开荒阶段（campaign）」与「异界阶段（endgame）」，每条均提供
 * 英文客户端（output）与繁中原版客户端（outputTw）双版本验证串，严格控制在游戏 250 字符上限以内。
 * author: wangjie
 */
import type { ConditionGroup } from './groups'
import type { WaystoneFilters } from './waystone'
import type { TabletFilters } from './tablet'
import type { VendorFilters } from './vendor'
import type { RegexClientLang, RegexScene } from '../regex-presets'

/** 游戏阶段分类：开荒阶段 / 异界阶段 */
export type BuiltinStage = 'campaign' | 'endgame'

/** 三语文案 */
export interface BuiltinText {
  cn: string
  tw: string
  en: string
}

/** 内置收藏条目 */
export interface BuiltinFavorite {
  key: string
  stage: BuiltinStage
  scene: RegexScene
  gameVersion: string
  name: BuiltinText
  desc: BuiltinText
  /** 出处（三语展示，避免繁/英界面出现简中字符） */
  source: BuiltinText
  /** 英文客户端成串（严格 ≤ 250 字符） */
  output: string
  /** 繁中原版客户端成串（严格 ≤ 250 字符） */
  outputTw: string
  /** 可载入编辑的结构化状态（词缀模板为英文标准文本，繁中客户端载入时自动映射为繁中）；缺省 = 仅复制 */
  state?: {
    groups?: ConditionGroup[]
    waystone?: WaystoneFilters
    tablet?: TabletFilters
    vendor?: VendorFilters
    relicCategories?: string[]
  }
}

/** 按当前客户端语言取预设的展示与复制成串 */
export function builtinOutput(f: BuiltinFavorite, clientLang: RegexClientLang): string {
  return clientLang === 'tw' ? f.outputTw : f.output
}

/** 生成内置条件组 id（固定前缀，避免与用户存档 id 冲突） */
const gid = (key: string, n: number): string => `builtin-${key}-${n}`

export const BUILTIN_FAVORITES: BuiltinFavorite[] = [
  // =========================================================================
  // 一、开荒阶段（Campaign · 7 条）
  // =========================================================================
  {
    key: 'campaign-boots-ms',
    stage: 'campaign',
    scene: 'vendor',
    gameVersion: '1.0.0',
    name: { cn: '移速鞋速查', tw: '移速鞋速查', en: 'Movement speed boots' },
    desc: {
      cn: '鞋类 且 含任意移动速度词缀，剧情每次升级回城必扫',
      tw: '鞋類 且 含任意移動速度詞綴，劇情每次升級回城必掃',
      en: 'Boots with any movement speed mod — essential on every town vendor refresh'
    },
    source: { cn: 'PoE2 1.0.0 开荒通用', tw: 'PoE2 1.0.0 開荒通用', en: 'PoE2 1.0.0 campaign' },
    output: '"s: boo" "vement"',
    outputTw: '"類: 鞋子" "移動速度"',
    state: {
      vendor: { categories: ['boots'] },
      groups: [
        {
          id: gid('campaign-boots-ms', 1),
          mode: 'include',
          affixes: [{ text: '#% increased Movement Speed' }]
        }
      ]
    }
  },
  {
    key: 'campaign-salvage',
    stage: 'campaign',
    scene: 'vendor',
    gameVersion: '1.0.0',
    name: { cn: '商店打孔 / 品质回收', tw: '商店插槽 / 品質回收', en: 'Vendor sockets & quality salvage' },
    desc: {
      cn: '任意带孔装备 或 带品质装备，低价买入分解换工匠碎片与磨刀石/护甲片',
      tw: '任意帶插槽裝備 或 帶品質裝備，低價買入分解換工匠碎片與品質通貨',
      en: 'Any socketed or quality vendor item to salvage for Artificer Shards / quality currency'
    },
    source: { cn: 'PoE2 1.0.0 实机商店行', tw: 'PoE2 1.0.0 實機商店行', en: 'PoE2 1.0.0 live vendor' },
    output: '"ts: S|y: \\+"',
    outputTw: '"槽: S|質: \\+"'
  },
  {
    key: 'campaign-phys-bow',
    stage: 'campaign',
    scene: 'vendor',
    gameVersion: '1.0.0',
    name: { cn: '物理 / 弓弩开荒万金油', tw: '物理 / 弓弩開荒萬金油', en: 'Campaign all-rounder (phys / bow)' },
    desc: {
      cn: '插槽 或 移速 或 物理伤害 或 附加点伤 或 +投射物技能 或 攻速（一站扫商店）',
      tw: '插槽 或 移速 或 物理傷害 或 附加點傷 或 +投射物技能 或 攻速',
      en: 'Sockets / move speed / phys / added dmg / +projectile level / attack speed'
    },
    source: { cn: 'Maxroll / 1.0.0 实机校准', tw: 'Maxroll / 1.0.0 實機校準', en: 'Maxroll / 1.0.0 verified' },
    output: '"ts: S|\\d+% i.+mov|d Ph|ds .+Da|ll P|k Sp"',
    outputTw: '"槽: S|移動速度|物理傷害|附加.+傷害|投射物技能|攻擊速度"'
  },
  {
    key: 'campaign-melee-100',
    stage: 'campaign',
    scene: 'vendor',
    gameVersion: '1.0.0',
    name: { cn: '1.0.0 近战剑匕斧锤开荒', tw: '1.0.0 近戰劍匕斧錘開荒', en: '1.0.0 campaign melee (sword/dagger/flail)' },
    desc: {
      cn: '单双手剑 / 匕首 / 链枷 / 单双手斧 且 物理伤害 / 点伤 / 攻速 / +近战等级',
      tw: '單雙手劍 / 匕首 / 鏈錘 / 單雙手斧 且 物理傷害 / 點傷 / 攻速 / +近戰等級',
      en: 'Swords, daggers, flails, axes with phys / added phys / attack speed / +melee skills'
    },
    source: { cn: 'PoE2 1.0.0 新增武器库', tw: 'PoE2 1.0.0 新增武器庫', en: 'PoE2 1.0.0 weapons' },
    output: '"s: (one hand s|two hand s|da|flai|one hand a|two hand a)" "d ph|ds .+ph|k sp|e sk"',
    outputTw: '"類: (單手劍|雙手劍|匕首|鏈錘|單手斧|雙手斧)" "物理傷害|攻擊速度|近戰技能"',
    state: {
      vendor: { categories: ['oneHandSword', 'twoHandSword', 'dagger', 'flail', 'oneHandAxe', 'twoHandAxe'] },
      groups: [
        {
          id: gid('campaign-melee-100', 1),
          mode: 'include',
          affixes: [
            { text: '#% increased Physical Damage' },
            { text: 'Adds # to # Physical Damage' },
            { text: '#% increased Attack Speed' },
            { text: '# to Level of all Melee Skills' }
          ]
        }
      ]
    }
  },
  {
    key: 'campaign-trap-100',
    stage: 'campaign',
    scene: 'vendor',
    gameVersion: '1.0.0',
    name: { cn: '1.0.0 陷阱开荒速查', tw: '1.0.0 陷阱開荒速查', en: '1.0.0 campaign trap build' },
    desc: {
      cn: '陷阱类武器 且 +陷阱技能等级 或 暴击率 或 法术伤害',
      tw: '陷阱類武器 且 +陷阱技能等級 或 暴擊率 或 法術傷害',
      en: 'Traps with +Trap Skills, crit chance, or spell damage'
    },
    source: { cn: 'PoE2 1.0.0 陷阱词库', tw: 'PoE2 1.0.0 陷阱詞庫', en: 'PoE2 1.0.0 trap mods' },
    output: '"s: tr" "p sk|ll da|crit"',
    outputTw: '"類: 陷阱" "陷阱技能|法術傷害|暴擊率"',
    state: {
      vendor: { categories: ['trap'] },
      groups: [
        {
          id: gid('campaign-trap-100', 1),
          mode: 'include',
          affixes: [
            { text: '# to Level of all Trap Skills' },
            { text: '#% more Spell Damage' },
            { text: '#% increased Critical Hit Chance' }
          ]
        }
      ]
    }
  },
  {
    key: 'campaign-caster-minion',
    stage: 'campaign',
    scene: 'vendor',
    gameVersion: '1.0.0',
    name: { cn: '法系 / 召唤开荒万金油', tw: '法系 / 召喚開荒萬金油', en: 'Campaign all-rounder (caster / minion)' },
    desc: {
      cn: '移速 或 法术伤害（含 1.0.0 更多法伤）或 +法术/召唤等级 或 精魂 或 施法速度 或 生命',
      tw: '移速 或 法術傷害（含 1.0.0 更多法傷）或 +法術/召喚等級 或 精魂 或 施法速度 或 生命',
      en: 'Move speed / spell dmg (incl. 1.0.0 more spell) / +spell or minion skills / spirit / cast speed / life'
    },
    source: { cn: 'Mobalytics / 1.0.0 法伤校准', tw: 'Mobalytics / 1.0.0 法傷校準', en: 'Mobalytics / 1.0.0 verified' },
    output: '"\\d+% i.+mov|ll da|l sp.*ls|l mi.*ls|spiri|st spe|\\d.+life"',
    outputTw: '"移動速度|法術傷害|法術技能|召喚物技能|精魂|施法速度|最大生命"'
  },
  {
    key: 'campaign-defense-ward',
    stage: 'campaign',
    scene: 'vendor',
    gameVersion: '1.0.0',
    name: { cn: '开荒防装（生命/抗性/精魂/符文保护）', tw: '開荒防裝（生命/抗性/精魂/符文保護）', en: 'Campaign defense (life / res / spirit / ward)' },
    desc: {
      cn: '防具/三类盾牌/首饰 且 最大生命 或 全元素抗性 或 精魂 或 1.0.0 符文保护',
      tw: '防具/各類盾牌/飾品 且 最大生命 或 全元素抗性 或 精魂 或 1.0.0 符文保護',
      en: 'Armour, shields, jewellery with max life, all elemental res, spirit, or 1.0.0 Runic Ward'
    },
    source: { cn: 'PoE2 1.0.0 防御词库', tw: 'PoE2 1.0.0 防禦詞庫', en: 'PoE2 1.0.0 defence mods' },
    output: '"s: (bod|he|gl|boo|tow|cre|tar|bu|be|ri|am)" "um li|l el|spiri|c wa"',
    outputTw: '"類: (胸甲|頭部|手套|鞋子|塔盾|紋章|圓盾|輕盾|腰帶|戒指|項鍊)" "最大生命|元素抗性|精魂|符文保護"',
    state: {
      vendor: {
        categories: [
          'bodyArmour', 'helmet', 'gloves', 'boots', 'towerShield', 'crestShield', 'targe', 'buckler', 'belt', 'ring', 'amulet'
        ]
      },
      groups: [
        {
          id: gid('campaign-defense-ward', 1),
          mode: 'include',
          affixes: [
            { text: '# to maximum Life' },
            { text: '#% to all Elemental Resistances' },
            { text: '# to Spirit' },
            { text: '# to maximum Runic Ward' }
          ]
        }
      ]
    }
  },

  // =========================================================================
  // 二、异界阶段（Endgame · 18 条）
  // =========================================================================
  {
    key: 'waystone-avoid',
    stage: 'endgame',
    scene: 'waystone',
    gameVersion: '1.0.0',
    name: { cn: '换界石通用避雷（回复/穿透/-抗/暴击/快怪）', tw: '換界石通用避雷（回復/穿透/-抗/暴擊/快怪）', en: 'Waystone: avoid dangerous mods' },
    desc: {
      cn: '排除：更少回复 / 元素穿透 / -最大抗性 / 怪物暴击 / 攻施移速加快',
      tw: '排除：更少回復 / 元素穿透 / -最大抗性 / 怪物暴擊 / 攻施移速加快',
      en: 'Exclude: less recovery / penetration / -max res / monster crit / turbo monsters'
    },
    source: { cn: 'PoE2 1.0.0 换界石池', tw: 'PoE2 1.0.0 換界石池', en: 'PoE2 1.0.0 waystone pool' },
    output: '"!less r|trates|% ma|crit.*ce|k, c"',
    outputTw: '"!更少生命和能量|傷害穿透|最大抗性|怪物的暴擊率|攻擊、施放、移動"',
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
    key: 'waystone-avoid-desecrated',
    stage: 'endgame',
    scene: 'waystone',
    gameVersion: '1.0.0',
    name: { cn: '1.0.0 渎灵换界石避雷（无敌/噬魂/吸蓝/死印）', tw: '1.0.0 褻瀆換界石避雷（無傷/噬魂/吸魔/死印）', en: '1.0.0 waystone: avoid desecrated killers' },
    desc: {
      cn: '排除 1.0.0 渎灵高危词缀：周期无法造成伤害 / 稀有怪噬魂 / 魔力吸收地面 / 施法减速 / 死亡印记',
      tw: '排除 1.0.0 褻瀆高危詞綴：週期無法造成傷害 / 稀有怪噬魂 / 魔力吸收地面 / 施法減速 / 死亡印記',
      en: 'Exclude 1.0.0 desecrated killers: no-damage window / Soul Eater / Mana Siphoning / skill slow / Marked for Death'
    },
    source: { cn: 'PoE2 1.0.0 渎灵换界石池', tw: 'PoE2 1.0.0 褻瀆換界石池', en: 'PoE2 1.0.0 desecrated pool' },
    output: '"!no dam|eat t|siphon|skill sp|marked"',
    outputTw: '"!無法造成傷害|進行噬魂|魔力吸收|移動與技能速度|死亡印記"',
    state: {
      groups: [
        {
          id: gid('waystone-avoid-desecrated', 1),
          mode: 'exclude',
          affixes: [
            { text: 'Players and their Minions deal no damage for # out of every # seconds' },
            { text: 'Natural Rare Monsters in Area Eat the Souls of slain Monsters in their Presence' },
            { text: 'Area has patches of Mana Siphoning Ground' },
            { text: "Players have #% less Movement and Skill Speed for each time they've used a Skill Recently" },
            { text: 'Players are Marked for Death for # seconds' }
          ]
        }
      ]
    }
  },
  {
    key: 'waystone-sixmod',
    stage: 'endgame',
    scene: 'waystone',
    gameVersion: '1.0.0',
    name: { cn: '六词缀满词图（0 复活）', tw: '六詞綴滿詞圖（0 復活）', en: '6-mod waystones (0 revives)' },
    desc: {
      cn: '可用复活数 = 0（游戏内筛满词 6 缀换界石的唯一可靠指标）',
      tw: '可用復活數 = 0（遊戲內篩滿詞 6 綴換界石的唯一可靠指標）',
      en: 'Revives available: 0 — the reliable proxy for 6-mod waystones'
    },
    source: { cn: 'PoE2 1.0.0 实机属性行', tw: 'PoE2 1.0.0 實機屬性行', en: 'PoE2 1.0.0 property lines' },
    output: '"le: 0"',
    outputTw: '"活數: 0"',
    state: { waystone: { revives: { min: 0, max: 0 } } }
  },
  {
    key: 'waystone-dual-yield',
    stage: 'endgame',
    scene: 'waystone',
    gameVersion: '1.0.0',
    name: { cn: '1.0.0 高收益起步（怪物效能/数量/稀有度 ≥30%）', tw: '1.0.0 高收益起步（怪物效能/數量/稀有度 ≥30%）', en: '1.0.0 high-yield waystones (≥30%)' },
    desc: {
      cn: '怪物效能 ≥30% 或 物品数量 ≥30% 或 物品稀有度 ≥30%（多属性行 OR 组合）',
      tw: '怪物效能 ≥30% 或 物品數量 ≥30% 或 物品稀有度 ≥30%',
      en: 'Monster Effectiveness ≥30% OR Item Quantity ≥30% OR Item Rarity ≥30%'
    },
    source: { cn: 'PoE2 1.0.0 换界石属性行', tw: 'PoE2 1.0.0 換界石屬性行', en: 'PoE2 1.0.0 waystone props' },
    output: '"r ef.*([3-9]\\d|\\d\\d\\d)%|m q.*([3-9]\\d|\\d\\d\\d)%|m rar.*([3-9]\\d|\\d\\d\\d)%"',
    outputTw: '"物效.*([3-9]\\d|\\d\\d\\d)%|品數.*([3-9]\\d|\\d\\d\\d)%|品稀.*([3-9]\\d|\\d\\d\\d)%"'
  },
  {
    key: 'waystone-dropchance',
    stage: 'endgame',
    scene: 'waystone',
    gameVersion: '1.0.0',
    name: { cn: '换界石高掉率（≥90%）', tw: '換界石高掉率（≥90%）', en: 'Waystone drop chance ≥90%' },
    desc: {
      cn: '换界石掉落几率 ≥90%，持续自循环与塔板刷图基线',
      tw: '換界石掉落機率 ≥90%，持續自循環與碑牌刷圖基線',
      en: 'Waystone drop chance ≥90% for sustain & tablet farming'
    },
    source: { cn: 'PoE2 1.0.0 实机属性行', tw: 'PoE2 1.0.0 實機屬性行', en: 'PoE2 1.0.0 property lines' },
    output: '"p c.*(9\\d|\\d\\d\\d)%"',
    outputTw: '"落機.*(9\\d|\\d\\d\\d)%"',
    state: { waystone: { dropChance: 90 } }
  },
  {
    key: 'waystone-density',
    stage: 'endgame',
    scene: 'waystone',
    gameVersion: '1.0.0',
    name: { cn: '稀有怪密度（稀有怪 ≥30% / 怪群 ≥20%）', tw: '稀有怪密度（稀有怪 ≥30% / 怪群 ≥20%）', en: 'Rare monsters ≥30% or Pack size ≥20%' },
    desc: {
      cn: '稀有怪物 ≥30% 或 怪群规模 ≥20%（属性行 OR 组合）',
      tw: '稀有怪物 ≥30% 或 怪群大小 ≥20%',
      en: 'Rare Monsters ≥30% OR Pack Size ≥20%'
    },
    source: { cn: 'PoE2 1.0.0 实机属性行', tw: 'PoE2 1.0.0 實機屬性行', en: 'PoE2 1.0.0 property lines' },
    output: '"e mo.*([3-9]\\d|\\d\\d\\d)%|k s.*([2-9]\\d|\\d\\d\\d)%"',
    outputTw: '"有怪.*([3-9]\\d|\\d\\d\\d)%|群大.*([2-9]\\d|\\d\\d\\d)%"'
  },
  {
    key: 'waystone-t15-clean',
    stage: 'endgame',
    scene: 'waystone',
    gameVersion: '1.0.0',
    name: { cn: 'T15–16 未腐化', tw: 'T15–16 未汙染', en: 'T15–16 uncorrupted' },
    desc: {
      cn: '阶级 15–16 且未腐化（留作洗词缀 / 渎灵加工底子）',
      tw: '階級 15–16 且未汙染（留作洗詞綴 / 褻瀆加工底子）',
      en: 'Tier 15–16 and uncorrupted, ready to roll or desecrate'
    },
    source: { cn: 'PoE2 1.0.0 实机属性行', tw: 'PoE2 1.0.0 實機屬性行', en: 'PoE2 1.0.0 property lines' },
    output: '"er 1[5-6]\\)" "!corr"',
    outputTw: '"階級 1[5-6][)）]" "!已汙染"',
    state: { waystone: { tier: { min: 15, max: 16 }, corrupted: false } }
  },
  {
    key: 'tablet-multiplier',
    stage: 'endgame',
    scene: 'tablet',
    gameVersion: '1.0.0',
    name: { cn: '碑牌通用乘区留板（效能/稀有度/稀有怪/随机词缀）', tw: '碑牌通用乘區留板（效用/稀有度/稀有怪/額外詞綴）', en: 'Tablet: keep-worthy multipliers' },
    desc: {
      cn: '怪物效能 / 物品稀有度 / 稀有怪数量 / 额外随机词缀，任意碑牌命中其一都值得保留',
      tw: '怪物效用 / 物品稀有度 / 稀有怪數量 / 額外隨機詞綴，任意碑牌命中其一都值得保留',
      en: 'Monster effectiveness / item rarity / rare monsters / additional random modifiers'
    },
    source: { cn: 'PoE2 1.0.0 全碑牌词池', tw: 'PoE2 1.0.0 全碑牌詞池', en: 'PoE2 1.0.0 tablet pool' },
    output: '"fectiv|ms f|f rare m|ndo"',
    outputTw: '"怪物的效用|物品稀有度|稀有怪物數量|額外詞綴"',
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
    key: 'tablet-ritual',
    stage: 'endgame',
    scene: 'tablet',
    gameVersion: '1.0.0',
    name: { cn: '祭祀神板（重掷/预兆/免贡礼）', tw: '祭祀神板（重骰/預兆/不消耗貢禮）', en: 'Ritual god-tablet' },
    desc: {
      cn: '祭祀碑牌 且（额外重掷次数 / 奖励为预兆几率 / 重掷免消耗贡礼）',
      tw: '祭祀碑牌 且（額外重骰次數 / 獎勵為預兆機率 / 重骰不消耗貢禮）',
      en: 'Ritual Tablet with extra rerolls, Omen chance, or free reroll chance'
    },
    source: { cn: 'PoE2 1.0.0 祭祀词池', tw: 'PoE2 1.0.0 祭祀詞池', en: 'PoE2 1.0.0 Ritual pool' },
    output: '"tual" "reroll.*ti|be om|no tr"',
    outputTw: '"祭祀碑牌" "額外重骰|為預兆|不消耗貢禮"',
    state: {
      tablet: { types: ['Ritual Tablet'] },
      groups: [
        {
          id: gid('tablet-ritual', 1),
          mode: 'include',
          affixes: [
            { text: 'Ritual Altars in Map allow rerolling Favours # additional times' },
            { text: 'Ritual Favours in Map have #% increased chance to be Omens' },
            { text: 'Favours Rerolled at Ritual Altars in Map have #% chance to cost no Tribute' }
          ]
        }
      ]
    }
  },
  {
    key: 'tablet-breach',
    stage: 'endgame',
    scene: 'tablet',
    gameVersion: '1.0.0',
    name: { cn: '裂痕钱板（稀有怪/巢裔之血/1.0.0 胎赠）', tw: '裂痕錢板（稀有怪/巢裔之血/1.0.0 胎贈）', en: 'Breach & Wombgift money-tablet' },
    desc: {
      cn: '裂痕碑牌 且（稳定额外稀有怪 / 巢裔之血数量 / 胎赠等级+1 / 胎赠掉落数量）',
      tw: '裂痕碑牌 且（穩定額外稀有怪 / 巢裔之血數量 / 胎贈等級+1 / 胎贈數量）',
      en: 'Breach Tablet with extra rares, Hiveblood quantity, or 1.0.0 Wombgift mods'
    },
    source: { cn: 'PoE2 1.0.0 裂痕词池', tw: 'PoE2 1.0.0 裂痕詞池', en: 'PoE2 1.0.0 Breach pool' },
    output: '"eac" "stabi|hivebl|wombg"',
    outputTw: '"裂痕碑牌" "穩定後生成|巢裔之血|胎贈"',
    state: {
      tablet: { types: ['Breach Tablet'] },
      groups: [
        {
          id: gid('tablet-breach', 1),
          mode: 'include',
          affixes: [
            { text: 'Unstable Breaches in Map spawn # additional Rare Monsters when Stabilised' },
            { text: '#% increased Quantity of Hiveblood found in Map' },
            { text: 'Wombgifts have #% chance to drop one Level higher in Map' },
            { text: '#% increased Quantity of Wombgifts found in Map' }
          ]
        }
      ]
    }
  },
  {
    key: 'tablet-expedition',
    stage: 'endgame',
    scene: 'tablet',
    gameVersion: '1.0.0',
    name: { cn: '探险神板（复制符文怪/探险日志/维金遗物/冰封头目）', tw: '探險神板（複製符文怪/探險日誌/維里西姆/冰封頭目）', en: 'Expedition god-tablet' },
    desc: {
      cn: '探险碑牌 且（满溢复制符文怪 / 探险日志数量 / 额外维金遗物 / 冰封头目）',
      tw: '探險碑牌 且（滿溢複製符文怪 / 探險日誌數量 / 額外維里西姆遺物 / 冰封頭目）',
      en: 'Expedition Tablet with duplicate Runic Monsters, Logbook quantity, Verisium Remnants, or ice Bosses'
    },
    source: { cn: 'PoE2 1.0.0 探险词池', tw: 'PoE2 1.0.0 探險詞池', en: 'PoE2 1.0.0 Expedition pool' },
    output: '"xped" "dupli|logb|remna|in ice"',
    outputTw: '"探險碑牌" "複製地圖中|探險日誌|額外一個維里|封存於冰霜"',
    state: {
      tablet: { types: ['Expedition Tablet'] },
      groups: [
        {
          id: gid('tablet-expedition', 1),
          mode: 'include',
          affixes: [
            { text: 'Expeditions have +#% Surpassing chance to Duplicate Runic Monsters in Map' },
            { text: '#% increased Quantity of Expedition Logbooks dropped by Runic Monsters in Map' },
            { text: 'Expeditions have +#% Surpassing chance to contain an additional Verisium Remnant' },
            { text: 'Expeditions contain # Additional Bosses encased in ice in Map' }
          ]
        }
      ]
    }
  },
  {
    key: 'tablet-expedition-verisium',
    stage: 'endgame',
    scene: 'tablet',
    gameVersion: '1.0.0',
    name: { cn: '探险维里西姆冲槽板（额外遗物/额外符文词缀/爆炸范围）', tw: '探險維里西姆衝槽板（額外遺物/額外符文詞綴/爆炸範圍）', en: 'Expedition Verisium & Explosive tablet' },
    desc: {
      cn: '探险碑牌 且（额外维里西姆遗物 / 遗物额外符文词缀 / 探险炸药范围 / 维里西姆掉落）',
      tw: '探險碑牌 且（額外維里西姆遺物 / 遺物額外符文詞綴 / 探險炸藥範圍 / 維里西姆掉落）',
      en: 'Expedition Tablet for Verisium Remnant chaining: extra Remnants, extra Runic Modifiers, Explosive AoE, or Verisium'
    },
    source: { cn: 'PoE2 1.0.0 探险词池', tw: 'PoE2 1.0.0 探險詞池', en: 'PoE2 1.0.0 Expedition pool' },
    output: '"xped" "onal veri|runic mod|osive ar|sed veri"',
    outputTw: '"探險碑牌" "維里西姆遺物|額外符文詞綴|探險炸藥的範圍|掉落的維里西姆"',
    state: {
      tablet: { types: ['Expedition Tablet'] },
      groups: [
        {
          id: gid('tablet-expedition-verisium', 1),
          mode: 'include',
          affixes: [
            { text: 'Expeditions have +#% Surpassing chance to contain an additional Verisium Remnant' },
            { text: 'Verisium Remnants have +#% chance to add an additional Runic Modifier in Map' },
            { text: '#% increased Expedition Explosive Area of Effect in Map' },
            { text: 'Monsters from Verisium Remnants drop #% increased Verisium' }
          ]
        }
      ]
    }
  },
  {
    key: 'expedition-logbook-high',
    stage: 'endgame',
    scene: 'general',
    gameVersion: '1.0.0',
    name: { cn: '探险日志高收益速筛（炸药范围/额外炸药/遗物/符文怪）', tw: '探險日誌高收益速篩（炸藥範圍/額外炸藥/遺物/符文怪）', en: 'Expedition Logbook: high-yield rolls' },
    desc: {
      cn: '仓库批量筛探险日志：爆炸范围 / 额外炸药 / 额外维里西姆遗物 / 复制符文怪物 / 符文怪物印记',
      tw: '倉庫批次篩探險日誌：爆炸範圍 / 額外炸藥 / 額外維里西姆遺物 / 複製符文怪物 / 符文怪物印記',
      en: 'Bulk-filter Expedition Logbooks for Explosive Radius/Count, extra Remnants, duplicated Runic Monsters, or Runic Markers'
    },
    source: { cn: 'PoE2 1.0.0 探险日志', tw: 'PoE2 1.0.0 探險日誌', en: 'PoE2 1.0.0 Expedition Logbooks' },
    output: '"logb" "explos|remna|runic|dupli"',
    outputTw: '"探險日誌" "炸藥|爆裂物|遺物|符文怪物|複製"'
  },
  {
    key: 'expedition-logbook-boss',
    stage: 'endgame',
    scene: 'general',
    gameVersion: '1.0.0',
    name: { cn: '探险日志速刷头目与地下区域（含头目/欧罗什/乌特雷德）', tw: '探險日誌速刷頭目與地下區域（含頭目/歐羅什/烏特雷德）', en: 'Expedition Logbook: Bosses & underground' },
    desc: {
      cn: '专筛带探险头目或地下区域的日志，冲欧罗什 / 乌特雷德 / 沃拉娜 / 梅德韦与隐藏配方',
      tw: '專篩帶探險頭目或地下區域的日誌，衝歐羅什 / 烏特雷德 / 沃拉娜 / 梅德偉與隱藏配方',
      en: 'Highlight Logbooks containing Expedition Bosses (Olroth/Uhtred/Vorana/Medved) or underground areas'
    },
    source: { cn: 'PoE2 1.0.0 探险日志', tw: 'PoE2 1.0.0 探險日誌', en: 'PoE2 1.0.0 Expedition Logbooks' },
    output: '"logb" "boss|underg|olroth|uhtred|vorana|medved"',
    outputTw: '"探險日誌" "頭目|地下|歐羅什|烏特雷德|沃拉娜|梅德偉"'
  },
  {
    key: 'tablet-abyss',
    stage: 'endgame',
    scene: 'tablet',
    gameVersion: '1.0.0',
    name: { cn: '深渊神板（+4 深渊/亵渎通货/双倍奖励/无尽深渊）', tw: '深淵神板（+4 深淵/褻瀆通貨/兩倍獎勵/無盡深淵）', en: 'Abyss god-tablet' },
    desc: {
      cn: '深渊碑牌 且（概率额外 4 道深渊 / 亵渎通货掉率 / 坑洞双倍奖励 / 通往无尽深渊）',
      tw: '深淵碑牌 且（機率額外 4 道深淵 / 褻瀆通貨掉率 / 坑洞兩倍獎勵 / 前往無盡深淵）',
      en: 'Abyss Tablet with +4 Abysses, Desecrated currency, double Pit rewards, or Abyssal Depths'
    },
    source: { cn: 'PoE2 1.0.0 深渊词池', tw: 'PoE2 1.0.0 深淵詞池', en: 'PoE2 1.0.0 Abyss pool' },
    output: '"byss" "four|desec|twice|depths"',
    outputTw: '"深淵碑牌" "道額外深淵|褻瀆通貨|兩倍機率|無盡深淵"',
    state: {
      tablet: { types: ['Abyss Tablet'] },
      groups: [
        {
          id: gid('tablet-abyss', 1),
          mode: 'include',
          affixes: [
            { text: 'Map has #% chance to contain four additional Abysses' },
            { text: '#% increased chance for Desecrated Currency from Abysses in Map' },
            { text: 'Abyss Pits in Map are twice as likely to have Rewards' },
            { text: 'Abysses in Map have #% increased chance to lead to an Abyssal Depths' }
          ]
        }
      ]
    }
  },
  {
    key: 'tablet-delirium',
    stage: 'endgame',
    scene: 'tablet',
    gameVersion: '1.0.0',
    name: { cn: '谵妄神板（幻像断片/传奇头目/裂镜碎片/击杀暂停）', tw: '譫妄神板（幻像斷片/傳奇頭目/裂鏡碎片/擊殺暫停）', en: 'Delirium god-tablet' },
    desc: {
      cn: '谵妄碑牌 且（幻像断片堆叠 / 传奇头目几率 / 裂镜碎片 / 击杀稀有怪暂停迷雾）',
      tw: '譫妄碑牌 且（幻像斷片數量 / 傳奇頭目機率 / 裂鏡碎片 / 擊殺稀有怪暫停）',
      en: 'Delirium Tablet with Simulacrum Splinters, Unique Bosses, Mirror Shards, or timer pause'
    },
    source: { cn: 'PoE2 1.0.0 谵妄词池', tw: 'PoE2 1.0.0 譫妄詞池', en: 'PoE2 1.0.0 Delirium pool' },
    output: '"liri" "simula|unique bo|mirror sh|pauses"',
    outputTw: '"譫妄碑牌" "幻像斷片|傳奇頭目|裂鏡碎片|暫停"',
    state: {
      tablet: { types: ['Delirium Tablet'] },
      groups: [
        {
          id: gid('tablet-delirium', 1),
          mode: 'include',
          affixes: [
            { text: '#% increased Stack size of Simulacrum Splinters found in Map' },
            { text: 'Delirium Encounters in Map are #% more likely to spawn Unique Bosses' },
            { text: 'Delirium Fog in Map spawns #% increased Mirror Shards' },
            { text: 'Slaying Rare Monsters in Map pauses the Delirium Mirror Timer for # seconds' }
          ]
        }
      ]
    }
  },
  {
    key: 'tablet-overseer',
    stage: 'endgame',
    scene: 'tablet',
    gameVersion: '1.0.0',
    name: { cn: '总督神板（头目掉落/换界石/传奇额外词缀）', tw: '總督神板（頭目掉落/換界石/傳奇額外詞綴）', en: 'Overseer boss-tablet' },
    desc: {
      cn: '总督碑牌 且（地图头目物品数量 / 稀有度 / 换界石数量 / 传奇额外稀有词缀）',
      tw: '總督碑牌 且（地圖頭目物品數量 / 稀有度 / 換界石數量 / 傳奇怪物額外詞綴）',
      en: 'Overseer Tablet with Map Boss item quantity/rarity, waystones, or extra Unique mods'
    },
    source: { cn: 'PoE2 1.0.0 总督词池', tw: 'PoE2 1.0.0 總督詞池', en: 'PoE2 1.0.0 Overseer pool' },
    output: '"eer" "dropped by map|unique m"',
    outputTw: '"總督碑牌" "地圖頭目掉落|傳奇怪物會擁有"',
    state: {
      tablet: { types: ['Overseer Tablet'] },
      groups: [
        {
          id: gid('tablet-overseer', 1),
          mode: 'include',
          affixes: [
            { text: '#% increased Quantity of Items dropped by Map Bosses' },
            { text: '#% increased Rarity of Items dropped by Map Bosses' },
            { text: '#% increased Quantity of Waystones dropped by Map Bosses' },
            { text: 'Unique Monsters have # additional Rare Modifiers' }
          ]
        }
      ]
    }
  },
  {
    key: 'tablet-temple',
    stage: 'endgame',
    scene: 'tablet',
    gameVersion: '1.0.0',
    name: { cn: '神庙神板（瓦尔烽塔水晶/传奇头目/稀有宝箱）', tw: '神廟神板（瓦爾烽塔水晶/傳奇頭目/稀有寶箱）', en: 'Temple Vaal Beacon tablet' },
    desc: {
      cn: '神庙碑牌 且（瓦尔烽塔额外水晶 / 新增传奇头目 / 烽塔宝箱转稀有）',
      tw: '神廟碑牌 且（瓦爾烽塔額外水晶 / 新增傳奇怪物 / 烽塔寶箱為稀有）',
      en: 'Temple Tablet with extra Vaal Beacon Crystal, Unique Monster, or Rare Chests'
    },
    source: { cn: 'PoE2 1.0.0 神庙词池', tw: 'PoE2 1.0.0 神廟詞池', en: 'PoE2 1.0.0 Temple pool' },
    output: '"empl" "cryst|beacon uni|chests are r"',
    outputTw: '"神廟碑牌" "額外水晶|瓦爾烽塔傳奇|寶箱為稀有"',
    state: {
      tablet: { types: ['Temple Tablet'] },
      groups: [
        {
          id: gid('tablet-temple', 1),
          mode: 'include',
          affixes: [
            { text: '#% chance to gain an additional Crystal from Vaal Beacons in Map' },
            { text: '#% chance to add a Vaal Beacon Unique Monster to the Map' },
            { text: '#% increased chance Vaal Beacon Chests are Rare in Map' }
          ]
        }
      ]
    }
  },
  {
    key: 'relic-farm',
    stage: 'endgame',
    scene: 'relic',
    gameVersion: '1.0.0',
    name: { cn: '试炼圣物打宝（圣物量/揭露房间/商人选项/钥匙升级）', tw: '試煉聖物打寶（聖物量/額外揭露/商人選擇/鑰匙升級）', en: 'Relic: Sekhema farming mods' },
    desc: {
      cn: '筛选丝克玛试炼高收益圣物：圣物掉落数量 / 额外揭露房间 / 商人额外选项 / 通关钥匙升级',
      tw: '篩選絲克瑪試煉高收益聖物：聖物掉落數量 / 額外揭露房間 / 商人額外選擇 / 樓層鑰匙升級',
      en: 'High-value Sekhema relics: Relic quantity, rooms revealed, Merchant choices, Key upgrade'
    },
    source: { cn: 'PoE2 1.0.0 圣物词池', tw: 'PoE2 1.0.0 聖物詞池', en: 'PoE2 1.0.0 relic pool' },
    output: '"of rel|reveal|choice|upgr"',
    outputTw: '"掉落聖物|額外揭露|額外選擇|鑰匙升級"',
    state: {
      groups: [
        {
          id: gid('relic-farm', 1),
          mode: 'include',
          affixes: [
            { text: '#% increased quantity of Relics dropped by Monsters' },
            { text: '# additional Rooms are revealed on the Trial Map' },
            { text: 'The Merchant has # additional Choices' },
            { text: '#% chance for each of your Keys to upgrade on completing a Floor' }
          ]
        }
      ]
    }
  },
  {
    key: 'relic-defense',
    stage: 'endgame',
    scene: 'relic',
    gameVersion: '1.0.0',
    name: { cn: '试炼圣物通关（荣誉抗性/最大荣誉/头目易伤/移速）', tw: '試煉聖物通關（榮譽抗性/最大榮譽/頭目易傷/移速）', en: 'Relic: Honour res & boss clear' },
    desc: {
      cn: '四层升华开荒与稳刷：荣誉抗性 / 最大荣誉 / 头目承受伤害提高 / 移动速度',
      tw: '四層昇華通關與穩刷：榮譽抗性 / 最大榮譽 / 頭目承受傷害提高 / 移動速度',
      en: 'Honour Resistance, max Honour, Bosses take increased damage, or Movement Speed'
    },
    source: { cn: 'PoE2 1.0.0 圣物词池', tw: 'PoE2 1.0.0 聖物詞池', en: 'PoE2 1.0.0 relic pool' },
    output: '"our res|mum hon|bosses ta|movem"',
    outputTw: '"榮譽抗性|最大榮譽|頭目增加承受|移動速度"',
    state: {
      groups: [
        {
          id: gid('relic-defense', 1),
          mode: 'include',
          affixes: [
            { text: '+#% to Honour Resistance' },
            { text: '#% increased maximum Honour' },
            { text: 'Bosses take #% increased Damage' },
            { text: '#% increased Movement Speed' }
          ]
        }
      ]
    }
  },
  {
    key: 'endgame-ilvl82-bases',
    stage: 'endgame',
    scene: 'vendor',
    gameVersion: '1.0.0',
    name: { cn: '异界高物等做装底材（物等 ≥82 普通）', tw: '異界高物等做裝底材（物等 ≥82 普通）', en: 'Endgame crafting bases (ilvl ≥82 Normal)' },
    desc: {
      cn: '从仓库批量挑出物等 ≥82 的普通底材，配合精华 / 完美蜕变 / 裂隙制作',
      tw: '從倉庫批次挑出物等 ≥82 的普通底材，配合精髓 / 完美蛻變製作',
      en: 'Quickly highlight Normal crafting bases with Item Level ≥82 in stash'
    },
    source: { cn: 'PoE2 1.0.0 异界做装', tw: 'PoE2 1.0.0 異界做裝', en: 'PoE2 1.0.0 endgame crafting' },
    output: '"y: n" "m level: (8[2-9]|9\\d|\\d\\d\\d)"',
    outputTw: '"度: 普" "品等級: (8[2-9]|9\\d|\\d\\d\\d)"',
    state: {
      vendor: { rarity: ['normal'], itemLevel: { min: 82 } }
    }
  }
]
