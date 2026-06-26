/**
 * 做装通货声明式目录（版本可演进的单一事实来源）。
 *
 * 设计目标：随版本更新只改数据，不改逻辑。
 *   - 新增通货：加一条 Currency
 *   - 删除通货：填 `until`（自该版本起不再返回）
 *   - 改动机制：改对应条目的 pre/effect 字段
 * 引擎（./index.ts）只读这份数据做合法性判定与状态转移，绝不写死任何通货分支。
 *
 * 这里建模的是「机制类型」（蓝精髓 / 金精髓 / 遗骨 / 催化剂…），约 18 条；
 * 具体个体（哪种精髓、哪条保证词缀）由 craft.json 提供，二者解耦。
 * author: wangjie
 */
import type { Currency } from './index'

/**
 * 全量目录。`since`/`until` 用形如 '0.5.0' 的版本串；缺省表示一直可用。
 * 顺序即做装序列大致顺序（准备底材 → 锚定 → 填充 → 清理 → 终调 → 打孔 → 腐化）。
 */
export const CATALOG: Currency[] = [
  // ——— 准备底材：普通 → 魔法 / 稀有 ———
  {
    id: 'transmute',
    name: { en: 'Orb of Transmutation', cn: '蜕变石', tw: '蛻變石' },
    category: 'orb',
    deterministic: false,
    pre: { rarity: ['normal'] },
    effect: { setRarity: 'magic', addMods: 1 }
  },
  {
    id: 'augment',
    name: { en: 'Orb of Augmentation', cn: '增幅石', tw: '增幅石' },
    category: 'orb',
    deterministic: false,
    // 魔法且仅 1 词缀时补对侧
    pre: { rarity: ['magic'], maxMods: 1, openAffix: true },
    effect: { addMods: 1 }
  },
  {
    id: 'alteration',
    name: { en: 'Orb of Alteration', cn: '改造石', tw: '改造石' },
    category: 'orb',
    deterministic: false,
    pre: { rarity: ['magic'] },
    effect: { reroll: 'mods' }
  },
  {
    id: 'regal',
    name: { en: 'Regal Orb', cn: '富豪石', tw: '富豪石' },
    category: 'orb',
    deterministic: false,
    pre: { rarity: ['magic'] },
    effect: { setRarity: 'rare', addMods: 1 }
  },
  {
    id: 'alchemy',
    name: { en: 'Orb of Alchemy', cn: '点金石', tw: '點金石' },
    category: 'orb',
    deterministic: false,
    pre: { rarity: ['normal'] },
    effect: { setRarity: 'rare', addMods: 4 }
  },
  {
    id: 'chance',
    name: { en: 'Orb of Chance', cn: '机会石', tw: '機會石' },
    category: 'orb',
    deterministic: false,
    pre: { rarity: ['normal'] },
    effect: { toUnique: true }
  },

  // ——— 确定性锚点：精髓（共享 1 个制造槽）———
  {
    id: 'essence_magic',
    name: { en: 'Essence', cn: '精髓', tw: '精髓' },
    category: 'essence',
    deterministic: true,
    // Lesser/Essence/Greater：仅限魔法，蓝→金 + 加 1 保证词缀
    pre: { rarity: ['magic'], craftedFree: true },
    effect: { setRarity: 'rare', guarantee: true, useCrafted: true },
    note: 'Lesser/Essence/Greater 仅作用于魔法物品'
  },
  {
    id: 'essence_rare',
    name: { en: 'Perfect Essence', cn: '完美精髓', tw: '完美精髓' },
    category: 'essence',
    deterministic: true,
    // Perfect/Corrupted/Alloy：仅限稀有，移除 1 随机 + 加 1 保证（共用制造槽）
    pre: { rarity: ['rare'], craftedFree: true, minMods: 1 },
    effect: { removeMods: 1, guarantee: true, useCrafted: true },
    note: '完美/腐化精髓、合金共用制造槽；移除目标需预兆或填满对侧控制'
  },

  // ——— 确定性锚点：遗骨亵渎（独立亵渎槽）———
  {
    id: 'desecrate',
    name: { en: 'Abyssal Bone', cn: '遗骨', tw: '遺骨' },
    category: 'bone',
    deterministic: true,
    // 稀有、亵渎槽空、总词缀 < 6（灵魂之井三选一后锁定）
    pre: { rarity: ['rare'], desecratedFree: true, maxMods: 5 },
    effect: { useDesecrated: true, guarantee: true },
    note: '灵魂之井三选一；可用左/右亡灵术预兆定向前/后缀'
  },

  // ——— 填充 / 清理 ———
  {
    id: 'exalted',
    name: { en: 'Exalted Orb', cn: '崇高石', tw: '崇高石' },
    category: 'orb',
    deterministic: false,
    pre: { rarity: ['rare'], openAffix: true },
    effect: { addMods: 1 }
  },
  {
    id: 'chaos',
    name: { en: 'Chaos Orb', cn: '混沌石', tw: '混沌石' },
    category: 'orb',
    deterministic: false,
    pre: { rarity: ['rare'], minMods: 1 },
    effect: { removeMods: 1, addMods: 1 }
  },
  {
    id: 'annul',
    name: { en: 'Orb of Annulment', cn: '无效石', tw: '無效石' },
    category: 'orb',
    deterministic: false,
    pre: { rarity: ['magic', 'rare'], minMods: 1 },
    effect: { removeMods: 1 }
  },

  // ——— 裂界（不可逆，独立锁定）———
  {
    id: 'fracture',
    name: { en: 'Fracturing Orb', cn: '分裂石', tw: '分裂石' },
    category: 'orb',
    deterministic: false,
    pre: { rarity: ['rare'], minMods: 4, notFractured: true },
    effect: { fracture: true },
    since: '0.5.0'
  },

  // ——— 终调：品质 / 数值 ———
  {
    id: 'catalyst',
    name: { en: 'Catalyst', cn: '催化剂', tw: '催化劑' },
    category: 'catalyst',
    deterministic: true,
    // 仅首饰（戒指 / 项链）；按标签增强对应词缀品质
    pre: { rarity: ['normal', 'magic', 'rare'], itemTags: ['jewellery'] },
    effect: { quality: 1 },
    note: '换不同催化剂会覆盖并重置品质'
  },
  {
    id: 'whetstone',
    name: { en: "Blacksmith's Whetstone", cn: '磨刀石', tw: '磨刀石' },
    category: 'quality',
    deterministic: true,
    pre: { rarity: ['normal', 'magic', 'rare'], itemTags: ['weapon'] },
    effect: { quality: 5 }
  },
  {
    id: 'scrap',
    name: { en: "Armourer's Scrap", cn: '护甲片', tw: '護甲片' },
    category: 'quality',
    deterministic: true,
    pre: { rarity: ['normal', 'magic', 'rare'], itemTags: ['armour'] },
    effect: { quality: 5 }
  },
  {
    id: 'divine',
    name: { en: 'Divine Orb', cn: '神圣石', tw: '神聖石' },
    category: 'orb',
    deterministic: false,
    pre: { rarity: ['rare'], minMods: 1 },
    effect: { reroll: 'values' }
  },

  // ——— 打孔 + 镶嵌 ———
  {
    id: 'artificer',
    name: { en: "Artificer's Orb", cn: '工匠石', tw: '工匠石' },
    category: 'orb',
    deterministic: true,
    pre: { rarity: ['normal', 'magic', 'rare'] },
    effect: { socket: 1 }
  },

  // ——— 腐化（终点，不可逆）———
  {
    id: 'vaal',
    name: { en: 'Vaal Orb', cn: '瓦尔宝珠', tw: '瓦爾寶珠' },
    category: 'orb',
    deterministic: false,
    pre: { rarity: ['normal', 'magic', 'rare', 'unique'] },
    effect: { corrupt: true }
  }
]
