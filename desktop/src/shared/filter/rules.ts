/**
 * 过滤器规则表（Pot 预设）：顺序即优先级，物品命中第一条规则即停止。
 * 四列默认档位依次为 剧情阶段 / 异界升级 / 异界后期 / 速刷；玩家修改存在 settings.itemFilter，不改这里。
 * 分档清单来自 presets.ts（NeverSink 分档）；物品名为游戏英文名，界面显示时从 game.db 取中文名。
 * author: wangjie
 */
import type { Cell, Cond, NumKey, Op, Rule, TriText } from './model'
import { P } from './presets'

const t = (cn: string, tw: string, en: string): TriText => ({ cn, tw, en })
const cls = (...values: string[]): Cond => ({ key: 'class', values })
const base = (...values: string[]): Cond => ({ key: 'base', values })
const baseLike = (...values: string[]): Cond => ({ key: 'base', values, partial: true })
const rarity = (...values: string[]): Cond => ({ key: 'rarity', values })
const num = (key: NumKey, op: Op, value: number): Cond => ({ key, op, value })
const mods = (count: number, ...values: string[]): Cond => ({ key: 'mods', values, count })
const I = (n: string): string => `item-icons/${n}.webp`
const cells = (a: Cell, b: Cell, c: Cell, d: Cell): [Cell, Cell, Cell, Cell] => [a, b, c, d]

const CURRENCY = cls('Stackable Currency', 'Incubators')
const GEMS = cls('Skill Gems', 'Support Gems')
const WAYSTONES = cls('Waystones')
const FLASKS = cls('Life Flasks', 'Mana Flasks')
const JEWELLERY = cls('Amulets', 'Belts', 'Rings')
const GEAR_CLASSES = [
  'Amulets', 'Belts', 'Body Armours', 'Boots', 'Bows', 'Bucklers', 'Crest Shields', 'Crossbows', 'Daggers',
  'Foci', 'Gloves', 'Helmets', 'One Hand Maces', 'One Hand Swords', 'Quarterstaves', 'Quivers', 'Rings',
  'Sceptres', 'Spears', 'Staves', 'Talismans', 'Targes', 'Tower Shields', 'Traps', 'Two Hand Maces',
  'Two Hand Swords', 'Wands'
]
const GEAR = cls(...GEAR_CLASSES)
/** 满孔：双手武器与胸甲 3 孔，其余 2 孔（对齐 NeverSink 1.0.1a 实际可掉落武器与盾牌类别）。 */
const TWO_SLOT = cls('Body Armours', 'Bows', 'Crossbows', 'Quarterstaves', 'Staves', 'Talismans', 'Traps', 'Two Hand Maces', 'Two Hand Swords')
const ONE_SLOT = cls('Boots', 'Bucklers', 'Crest Shields', 'Daggers', 'Foci', 'Gloves', 'Helmets', 'One Hand Maces', 'One Hand Swords', 'Sceptres', 'Spears', 'Targes', 'Tower Shields', 'Wands')
const NOT_CORRUPTED: Cond = { key: 'corrupted', value: false }
const NOT_MIRRORED: Cond = { key: 'mirrored', value: false }
const SPLINTERS = base('Breach Splinter', 'Petition Splinter', 'Runic Splinter', 'Simulacrum Splinter')
const TRIAL = base('Djinn Barya', 'Inscribed Ultimatum')
const RELIC_BASES = base('Amphora Relic', 'Coffer Relic', 'Incense Relic', 'Seal Relic', 'Tapestry Relic', 'Urn Relic', 'Vase Relic')

export const RULES: Rule[] = [
  // ---- 任务物品：剧情阶段重点显示 ----
  { id: 'quest', section: 'quest', name: t('任务物品', '任務物品', 'Quest items'), icon: I('ultimatumtrialitem'), conds: [cls('Quest Items')], cells: cells('S', 'A', 'A', 'A'), voice: ['任务物品', '任务道具'] },
  { id: 'quest-local', section: 'quest', name: t('区域任务道具', '區域任務道具', 'Area quest items'), icon: I('ultimatumtrialitem'), conds: [cls('Instance Local Items')], cells: cells('S', 'A', 'A', 'A'), voice: ['任务道具', '任务物品'] },
  { id: 'trial-keys', section: 'quest', name: t('试炼钥匙', '試煉鑰匙', 'Trial keys'), icon: I('twilightorderreliquarykeyworld'), conds: [base('Bronze Key', 'Silver Key', 'Gold Key')], cells: cells('A', 'A', 'A', 'A'), voice: ['神秘钥匙', '迷宫钥匙'] },

  // ---- 通货 ----
  { id: 'cur-s', section: 'currency', name: t('顶级通货', '頂級通貨', 'Top currency'), icon: I('currencyduplicate'), conds: [CURRENCY, base(...P.curS)], cells: cells('S', 'S', 'S', 'S'), voice: ['神圣石'] },
  { id: 'cur-a', section: 'currency', name: t('稀有通货', '稀有通貨', 'Rare currency'), icon: I('currencygemquality'), conds: [CURRENCY, base(...P.curA)], cells: cells('A', 'A', 'A', 'A'), voice: ['宝石匠的棱镜'] },
  { id: 'cur-b', section: 'currency', name: t('高价通货', '高價通貨', 'Valuable currency'), icon: I('currencyrerollrare'), conds: [CURRENCY, base(...P.curB)], cells: cells('B', 'B', 'B', 'B'), voice: ['混沌石'] },
  { id: 'cur-exalt-stack', section: 'currency', name: t('崇高石 · 堆叠', '崇高石 · 堆疊', 'Exalted Orb stack'), icon: I('currencyaddmodtorare'), conds: [base('Exalted Orb'), num('stack', '>=', 3)], cells: cells('B', 'B', 'B', 'B'), voice: ['崇高石'] },
  { id: 'cur-c', section: 'currency', name: t('中价通货', '中價通貨', 'Mid currency'), icon: I('currencyaddmodtorare'), conds: [CURRENCY, base(...P.curC)], cells: cells('C', 'C', 'C', 'D'), voice: ['崇高石'] },
  { id: 'cur-quality', section: 'currency', name: t('品质 · 打孔通货', '品質 · 打孔通貨', 'Quality · socket currency'), icon: I('currencyarmourquality'), conds: [CURRENCY, base(...P.curQuality)], cells: cells('C', 'C', 'D', 'hide') },
  { id: 'cur-d', section: 'currency', name: t('常用通货', '常用通貨', 'Common currency'), icon: I('currencyupgrademagictorare'), conds: [CURRENCY, base(...P.curD)], cells: cells('C', 'D', 'D', 'E') },
  { id: 'cur-e', section: 'currency', name: t('低级通货', '低級通貨', 'Basic currency'), icon: I('currencyaddmodtomagic'), conds: [CURRENCY, base("Lesser Jeweller's Orb", 'Orb of Transmutation', 'Orb of Augmentation')], cells: cells('D', 'D', 'E', 'E') },
  { id: 'cur-shard', section: 'currency', name: t('通货碎片', '通貨碎片', 'Currency shards'), icon: I('currencyupgradetomagicshard'), conds: [CURRENCY, base('Alchemy Shard', "Artificer's Shard", 'Regal Shard', 'Transmutation Shard')], cells: cells('E', 'E', 'E', 'E') },
  { id: 'wisdom', section: 'currency', name: t('知识卷轴', '知識卷軸', 'Scroll of Wisdom'), icon: I('currencyidentification'), conds: [base('Scroll of Wisdom')], cells: cells('E', 'E', 'E', 'E') },
  { id: 'gold-big', section: 'currency', name: t('金币 · 大堆', '金幣 · 大堆', 'Gold · large pile'), icon: I('coinpiletier2'), conds: [base('Gold'), num('stack', '>=', 1000)], cells: cells('E', 'E', 'E', 'E') },
  { id: 'gold-mid', section: 'currency', name: t('金币 · 中堆', '金幣 · 中堆', 'Gold · medium pile'), icon: I('coinpiletier2'), conds: [base('Gold'), num('stack', '>=', 250)], cells: cells('E', 'E', 'dim', 'dim') },
  { id: 'gold', section: 'currency', name: t('金币', '金幣', 'Gold'), icon: I('coinpiletier2'), conds: [base('Gold')], cells: cells('dim', 'dim', 'dim', 'dim') },

  // ---- 玩法通货：1.0 征服者锻印 · 胎赠 · 合金 · 溶剂 · 星耀矿石等分档组 + 兜底防漏 ----
  { id: 'conq-mat', section: 'league', name: t('征服者 · 锻印与血瓶', '征服者 · 鍛印與血瓶', 'Conquerors · Forgemarks & Bloodvials'), icon: I('perfectcrimsoniron'), conds: [CURRENCY], groups: { S: P.conqMatS, A: P.conqMatA, B: P.conqMatB, C: P.conqMatC }, cells: cells('E', 'E', 'E', 'E'), voice: ['锻印', '血瓶', '征服者'] },
  { id: 'wombgift', section: 'league', name: t('胎赠', '胎贈', 'Wombgifts'), icon: I('breachfruit4'), conds: [cls('Wombgifts')], groups: { S: P.wombS, A: P.wombA }, cells: cells('E', 'E', 'E', 'E'), voice: ['孕赐', '胎赠'] },
  { id: 'wombgift-rest', section: 'league', name: t('其余胎赠', '其餘胎贈', 'Other wombgifts'), icon: I('breachfruit4'), conds: [cls('Wombgifts')], cells: cells('A', 'A', 'A', 'B'), voice: ['孕赐', '胎赠'] },
  { id: 'coin', section: 'league', name: t('特殊硬币', '特殊硬幣', 'Coins'), icon: I('coinpiletier2'), conds: [cls('Coin')], cells: cells('A', 'A', 'A', 'A') },
  { id: 'alloy', section: 'league', name: t('维金合金', '維里西姆合金', 'Verisium alloys'), icon: I('alloy4'), conds: [CURRENCY], groups: { S: P.alloyS, A: P.alloyA }, cells: cells('E', 'E', 'E', 'E'), voice: ['合金'] },
  { id: 'starlit-ore', section: 'league', name: t('星耀矿石', '星耀礦石', 'Starlit ores'), icon: I('verisiumore_starlit_2x2'), conds: [CURRENCY], groups: { B: P.starlitB, C: P.starlitC }, cells: cells('E', 'E', 'E', 'E') },
  { id: 'flux', section: 'league', name: t('探险溶剂', '探險熔劑', 'Expedition fluxes'), icon: I('arcaneflux'), conds: [CURRENCY], groups: { A: P.fluxA, B: P.fluxB, C: P.fluxC, D: P.fluxD }, cells: cells('E', 'E', 'E', 'E'), voice: ['溶剂'] },
  { id: 'essence', section: 'league', name: t('精华', '精髓', 'Essences'), icon: I('corruptedessencehysteria'), conds: [CURRENCY], groups: { S: P.essS, A: P.essA, B: P.essB, C: P.essC, D: P.essD, E: P.essE }, cells: cells('E', 'E', 'E', 'E'), voice: ['精华'] },
  { id: 'emotion', section: 'league', name: t('液化情感', '液化情緒', 'Liquid emotions'), icon: I('concentrateddistilledisolation'), conds: [CURRENCY], groups: { S: P.emoS, A: P.emoA, B: P.emoB, C: P.emoC, D: P.emoD, E: P.emoE }, cells: cells('E', 'E', 'E', 'E'), voice: ['液化情感', '液化通货'] },
  { id: 'catalyst', section: 'league', name: t('催化剂', '催化劑', 'Catalysts'), icon: I('jewelcatalystattack'), conds: [CURRENCY], groups: { S: P.catS, A: P.catA, B: P.catB, C: P.catC }, cells: cells('E', 'E', 'E', 'E'), voice: ['催化剂'] },
  { id: 'omen', section: 'league', name: t('预兆', '預兆', 'Omens'), icon: I('voodooomens1dark'), conds: [cls('Omen')], groups: { S: P.omenS, A: P.omenA, B: P.omenB, C: P.omenC, D: P.omenD, E: P.omenE }, cells: cells('E', 'E', 'E', 'E'), voice: ['预兆'] },
  { id: 'omen-rest', section: 'league', name: t('其余预兆', '其餘預兆', 'Other omens'), icon: I('voodooomens1dark'), conds: [cls('Omen')], cells: cells('B', 'B', 'B', 'B'), voice: ['预兆'] },
  { id: 'augment', section: 'league', name: t('符文 · 灵核 · 神像', '符文 · 靈核 · 神像', 'Runes · Soul Cores · Idols'), icon: I('greatersoulcorewealthrarity'), conds: [cls('Augment')], groups: { S: P.augS, A: P.augA, B: P.augB, C: P.augC, D: P.augD, E: P.augE }, cells: cells('E', 'E', 'E', 'E'), voice: ['符文'] },
  { id: 'aug-legacy', section: 'league', name: t('传奇传承符文', '傳奇傳承符文', 'Legacy augments'), icon: I('greatersoulcorewealthrarity'), conds: [cls('Augment'), baseLike('Legacy of')], cells: cells('B', 'B', 'B', 'B'), voice: ['符文'] },
  { id: 'aug-rest', section: 'league', name: t('其余符文 · 灵核 · 神像', '其餘符文 · 靈核 · 神像', 'Other augments'), icon: I('greatersoulcorewealthrarity'), conds: [cls('Augment')], cells: cells('B', 'B', 'B', 'B'), voice: ['符文'] },
  { id: 'splinter-big', section: 'league', name: t('裂片 · 大堆', '斷片 · 大堆', 'Splinters · large stack'), icon: I('breachstonesplinter'), conds: [SPLINTERS, num('stack', '>=', 8)], cells: cells('C', 'C', 'C', 'C'), voice: ['裂隙碎片'] },
  { id: 'splinter', section: 'league', name: t('裂片', '斷片', 'Splinters'), icon: I('breachstonesplinter'), conds: [SPLINTERS], cells: cells('D', 'D', 'E', 'E') },
  { id: 'verisium-special', section: 'league', name: t('特殊维金', '特殊維里西姆', 'Special Verisium'), icon: I('refinedverisium'), conds: [base('Mutated Verisium', 'Corrupted Verisium', 'Founders Verisium')], cells: cells('A', 'A', 'A', 'A'), voice: ['维金', '卓越维金'] },
  { id: 'verisium-big', section: 'league', name: t('维金 · 大堆', '維里西姆 · 大堆', 'Verisium · large stack'), icon: I('refinedverisium'), conds: [base('Verisium'), num('stack', '>=', 150)], cells: cells('C', 'C', 'C', 'C'), voice: ['维金', '卓越维金'] },
  { id: 'verisium', section: 'league', name: t('维金', '維里西姆', 'Verisium'), icon: I('refinedverisium'), conds: [base('Verisium')], cells: cells('E', 'E', 'E', 'E') },
  { id: 'trial-ultimatum-reward', section: 'league', name: t('奖励贪婪战书', '獎勵銘刻最後通牒', 'Rewarded Ultimatum'), icon: I('balbalacoin4'), conds: [base('Inscribed Ultimatum'), rarity('Magic', 'Rare', 'Unique')], cells: cells('A', 'A', 'A', 'A'), voice: ['巨灵巴雅', '巨灵之币'] },
  { id: 'trial-high', section: 'league', name: t('试炼通行物 · 物等 75', '試煉通行物 · 物等 75', 'Trial tokens · ilvl 75'), icon: I('balbalacoin1'), conds: [TRIAL, num('itemLevel', '>=', 75)], cells: cells('B', 'B', 'B', 'B'), voice: ['巨灵巴雅', '巨灵之币'] },
  { id: 'trial-special', section: 'league', name: t('试炼巴雅', '試煉巴雅', 'Trial Baryas'), icon: I('balbalacoin4'), conds: [base('Test of Cunning Barya', 'Test of Strength Barya', 'Test of Time Barya', 'Test of Will Barya')], cells: cells('C', 'C', 'C', 'C'), voice: ['巨灵巴雅', '巨灵之币'] },
  { id: 'trial', section: 'league', name: t('试炼通行物', '試煉通行物', 'Trial tokens'), icon: I('balbalacoin1'), conds: [TRIAL], cells: cells('D', 'D', 'E', 'E') },

  // ---- 宝石 ----
  { id: 'gem-20', section: 'gems', name: t('未切割宝石 20 级', '未切割寶石 20 級', 'Uncut gems level 20'), icon: I('uncutskillgem'), conds: [baseLike('Uncut Skill Gem', 'Uncut Spirit Gem'), num('gemLevel', '>=', 20)], cells: cells('S', 'S', 'S', 'S'), voice: ['超级技能宝石', '技能宝石'] },
  { id: 'gem-19', section: 'gems', name: t('未切割宝石 19 级', '未切割寶石 19 級', 'Uncut gems level 19'), icon: I('uncutskillgem'), conds: [baseLike('Uncut Skill Gem', 'Uncut Spirit Gem'), num('gemLevel', '=', 19)], cells: cells('B', 'B', 'C', 'D'), voice: ['技能宝石'] },
  { id: 'gem-spirit', section: 'gems', name: t('未切割精神宝石', '未切割精神寶石', 'Uncut spirit gems'), icon: I('uncutskillgembuff'), conds: [baseLike('Uncut Spirit Gem')], cells: cells('C', 'C', 'C', 'D'), voice: ['精神宝石', '精魂宝石'] },
  { id: 'gem-skill', section: 'gems', name: t('未切割技能宝石', '未切割技能寶石', 'Uncut skill gems'), icon: I('uncutskillgem'), conds: [baseLike('Uncut Skill Gem')], cells: cells('C', 'D', 'hide', 'hide') },
  { id: 'gem-support', section: 'gems', name: t('未切割辅助宝石', '未切割輔助寶石', 'Uncut support gems'), icon: I('uncutsupportgem'), conds: [baseLike('Uncut Support Gem')], cells: cells('C', 'D', 'E', 'hide'), voice: ['辅助宝石'] },
  { id: 'gem-lineage', section: 'gems', name: t('血脉宝石', '血脈寶石', 'Lineage gems'), icon: 'skill-icons/dialla.webp', conds: [GEMS], groups: { S: P.linS, A: P.linA, B: P.linB, C: P.linC }, cells: cells('C', 'C', 'B', 'B'), voice: ['血脉宝石'] },
  { id: 'gem-twice', section: 'gems', name: t('双重腐化宝石', '雙重腐化寶石', 'Twice-corrupted gems'), icon: I('uncutskillgem'), conds: [GEMS, { key: 'twiceCorrupted', value: true }], cells: cells('A', 'A', 'A', 'A') },
  { id: 'gem-rest', section: 'gems', name: t('其余宝石', '其餘寶石', 'Other gems'), icon: I('uncutskillgem'), conds: [GEMS], cells: cells('D', 'D', 'D', 'E') },

  // ---- 换界石 · 碑牌 · 碎片 ----
  { id: 'ws-16', section: 'maps', name: t('换界石 16 阶', '換界石 16 階', 'Waystones tier 16'), icon: I('endgamemap15'), conds: [WAYSTONES, num('waystoneTier', '>=', 16)], cells: cells('off', 'S', 'S', 'S'), voice: ['地图', '终局地图'] },
  { id: 'ws-enchanted', section: 'maps', name: t('附魔换界石', '附魔換界石', 'Enchanted waystones'), icon: I('endgamemap15'), conds: [WAYSTONES, { key: 'enchanted', value: true }, num('waystoneTier', '>=', 14)], cells: cells('off', 'A', 'A', 'B'), voice: ['地图', '附魔地图'] },
  { id: 'ws-15', section: 'maps', name: t('换界石 15 阶', '換界石 15 階', 'Waystones tier 15'), icon: I('endgamemap15'), conds: [WAYSTONES, num('waystoneTier', '=', 15)], cells: cells('off', 'A', 'A', 'B'), voice: ['地图', '高级地图'] },
  { id: 'ws-13', section: 'maps', name: t('换界石 13–14 阶', '換界石 13–14 階', 'Waystones tier 13–14'), icon: I('endgamemap15'), conds: [WAYSTONES, num('waystoneTier', '>=', 13)], cells: cells('off', 'B', 'B', 'C') },
  { id: 'ws-7', section: 'maps', name: t('换界石 7–12 阶', '換界石 7–12 階', 'Waystones tier 7–12'), icon: I('endgamemap5'), conds: [WAYSTONES, num('waystoneTier', '>=', 7)], cells: cells('off', 'C', 'D', 'E') },
  { id: 'ws-low', section: 'maps', name: t('换界石 1–6 阶', '換界石 1–6 階', 'Waystones tier 1–6'), icon: I('endgamemap5'), conds: [WAYSTONES], cells: cells('off', 'D', 'E', 'E') },
  { id: 'tablet', section: 'maps', name: t('碑牌', '碑牌', 'Tablets'), icon: I('precursortabletbreach'), conds: [cls('Tablet'), rarity('Normal', 'Magic', 'Rare')], groups: { A: P.tabletA, B: P.tabletB, D: P.tabletD }, cells: cells('off', 'E', 'B', 'B'), voice: ['先驱石板'] },
  { id: 'fragment', section: 'maps', name: t('地图碎片 · 印记', '地圖碎片 · 印記', 'Map fragments · Signets'), icon: I('twilightorderreliquarykeyworld'), conds: [cls('Map Fragments')], groups: { S: P.fragS, A: P.fragA, B: P.fragB }, cells: cells('B', 'B', 'B', 'B'), voice: ['地图碎片'] },
  { id: 'frag-tablet-rest', section: 'maps', name: t('其余碎片 · 碑牌', '其餘碎片 · 碑牌', 'Other fragments · tablets'), icon: I('precursortabletbreach'), conds: [cls('Map Fragments', 'Tablet'), rarity('Normal', 'Magic', 'Rare')], cells: cells('B', 'B', 'B', 'B'), voice: ['地图碎片'] },
  { id: 'pinnacle', section: 'maps', name: t('巅峰钥匙', '巔峰鑰匙', 'Pinnacle keys'), icon: I('twilightorderreliquarykeyworld'), conds: [cls('Pinnacle Keys')], cells: cells('S', 'S', 'S', 'S'), voice: ['圣物厅钥匙', '宝库钥匙'] },
  { id: 'vault-key', section: 'maps', name: t('保险库钥匙', '保險庫鑰匙', 'Vault keys'), icon: I('twilightorderreliquarykeyworld'), conds: [cls('Vault Keys')], groups: { S: P.vaultKeyS, A: P.vaultKeyA }, cells: cells('A', 'A', 'A', 'A'), voice: ['宝库钥匙', '圣物厅钥匙'] },
  { id: 'vault-key-rest', section: 'maps', name: t('其余保险库钥匙', '其餘保險庫鑰匙', 'Other vault keys'), icon: I('twilightorderreliquarykeyworld'), conds: [cls('Vault Keys')], cells: cells('A', 'A', 'A', 'A'), voice: ['宝库钥匙', '圣物厅钥匙'] },
  { id: 'logbook', section: 'maps', name: t('探险日志', '探險日誌', 'Expedition logbooks'), icon: I('expeditionlogbook5'), conds: [cls('Expedition Logbook')], cells: cells('A', 'A', 'A', 'A'), voice: ['先祖秘藏日志', '先祖密藏日志'] },

  // ---- 传奇 ----
  { id: 'build-uniques', section: 'uniques', name: t('BD 核心暗金底材', 'BD 核心傳奇底材', 'Build core unique bases'), icon: 'unique-icons/veilpiercer.webp', conds: [rarity('Unique'), base('Heavy Belt')], cells: cells('off', 'off', 'off', 'off'), voice: ['传奇装备', '金色传说'] },
  { id: 'uniq-twice', section: 'uniques', name: t('传奇 · 双重腐化', '傳奇 · 雙重腐化', 'Uniques · twice corrupted'), icon: 'unique-icons/veilpiercer.webp', conds: [rarity('Unique'), { key: 'twiceCorrupted', value: true }], cells: cells('S', 'S', 'S', 'S'), voice: ['双瓦传奇', '双瓦传奇装备'] },
  { id: 'uniq-vaal', section: 'uniques', name: t('瓦尔传奇', '瓦爾傳奇', 'Vaal uniques'), icon: 'unique-icons/veilpiercer.webp', conds: [rarity('Unique'), { key: 'vaalUnique', value: true }], cells: cells('A', 'A', 'A', 'A'), voice: ['瓦尔传奇', '瓦尔传奇装备'] },
  { id: 'uniq-base', section: 'uniques', name: t('传奇 · 按底材', '傳奇 · 按底材', 'Uniques by base'), icon: 'unique-icons/veilpiercer.webp', conds: [rarity('Unique')], groups: { S: P.uniqS, A: P.uniqA, B: P.uniqB, C: P.uniqC, E: P.uniqE }, cells: cells('E', 'E', 'C', 'B'), voice: ['传奇装备', '金色传说'] },
  { id: 'uniq-quality', section: 'uniques', name: t('传奇 · 超品质', '傳奇 · 超品質', 'Uniques · over-quality'), icon: 'unique-icons/veilpiercer.webp', conds: [rarity('Unique'), num('quality', '>=', 21)], cells: cells('B', 'B', 'B', 'B') },
  { id: 'uniq-socket-2', section: 'uniques', name: t('传奇 · 双手 3 孔', '傳奇 · 雙手 3 孔', 'Uniques · 3 sockets'), icon: 'unique-icons/veilpiercer.webp', conds: [rarity('Unique'), TWO_SLOT, num('sockets', '>=', 3)], cells: cells('B', 'B', 'B', 'B'), voice: ['三孔传奇'] },
  { id: 'uniq-socket-1', section: 'uniques', name: t('传奇 · 单手 2 孔', '傳奇 · 單手 2 孔', 'Uniques · 2 sockets'), icon: 'unique-icons/veilpiercer.webp', conds: [rarity('Unique'), ONE_SLOT, num('sockets', '>=', 2)], cells: cells('B', 'B', 'B', 'B'), voice: ['两孔传奇'] },
  { id: 'uniq-rest', section: 'uniques', name: t('其余传奇', '其餘傳奇', 'Other uniques'), icon: 'unique-icons/veilpiercer.webp', conds: [rarity('Unique')], cells: cells('D', 'D', 'D', 'D') },

  // ---- 装备 · 异界（高价值规则置于普通特殊底材之前，避免降级） ----
  { id: 'build-gear', section: 'gear', name: t('BD 专属底材高亮', 'BD 專屬底材高亮', 'Build target gear bases'), icon: I('bow13'), conds: [cls('Bows', 'Quivers'), rarity('Normal', 'Magic', 'Rare'), num('itemLevel', '>=', 81)], cells: cells('off', 'off', 'off', 'off'), voice: ['高物等装备'] },
  { id: 'chance-base', section: 'gear', name: t('机会石底材', '機會石底材', 'Chance bases'), icon: I('belt09'), conds: [base('Heavy Belt', 'Utility Belt', 'Stellar Amulet', 'Sapphire Ring', 'Golden Charm'), rarity('Normal'), NOT_CORRUPTED, NOT_MIRRORED], cells: cells('off', 'A', 'A', 'A'), voice: ['机会石底材'] },
  { id: 'over-quality', section: 'gear', name: t('超品质装备', '超品質裝備', 'Over-quality gear'), icon: I('bow13'), conds: [GEAR, rarity('Normal', 'Magic', 'Rare'), num('quality', '>=', 21), NOT_CORRUPTED], cells: cells('B', 'B', 'B', 'C'), voice: ['卓越品质装备', '卓越装备'] },
  { id: 'over-socket-2', section: 'gear', name: t('满孔装备 · 3 孔', '滿孔裝備 · 3 孔', 'Full sockets · 3'), icon: I('bow13'), conds: [TWO_SLOT, rarity('Normal', 'Magic', 'Rare'), num('sockets', '>=', 3), NOT_CORRUPTED], cells: cells('B', 'B', 'B', 'C'), voice: ['卓越三孔装备', '卓越装备'] },
  { id: 'over-socket-1', section: 'gear', name: t('满孔装备 · 2 孔', '滿孔裝備 · 2 孔', 'Full sockets · 2'), icon: I('focus08'), conds: [ONE_SLOT, rarity('Normal', 'Magic', 'Rare'), num('sockets', '>=', 2), NOT_CORRUPTED], cells: cells('B', 'B', 'B', 'C'), voice: ['卓越两孔装备', '卓越装备'] },
  { id: 'twice-corrupted', section: 'gear', name: t('双重腐化装备', '雙重腐化裝備', 'Twice-corrupted gear'), icon: I('bow13'), conds: [rarity('Normal', 'Magic', 'Rare'), { key: 'twiceCorrupted', value: true }], cells: cells('B', 'B', 'B', 'C'), voice: ['双瓦装备'] },
  { id: 'unid-5', section: 'gear', name: t('未鉴定 · 词缀阶级 5', '未鑑定 · 詞綴階級 5', 'Unidentified · mod tier 5'), icon: I('solaramulet'), conds: [GEAR, rarity('Rare'), num('unidTier', '>=', 5)], cells: cells('off', 'A', 'A', 'B') },
  { id: 'eco-a', section: 'gear', name: t('经济底材 · 物等 82', '經濟底材 · 物等 82', 'Crafting bases · ilvl 82'), icon: I('goldring'), conds: [base(...P.ecoA), rarity('Normal'), num('itemLevel', '>=', 82), NOT_CORRUPTED, NOT_MIRRORED], cells: cells('off', 'A', 'A', 'B'), voice: ['高物等装备'] },
  { id: 'eco-b', section: 'gear', name: t('次级底材 · 物等 82', '次級底材 · 物等 82', 'Secondary bases · ilvl 82'), icon: I('goldring'), conds: [base(...P.ecoB), rarity('Normal'), num('itemLevel', '>=', 82), NOT_CORRUPTED, NOT_MIRRORED], cells: cells('off', 'B', 'B', 'C'), voice: ['高物等装备'] },
  { id: 'exotic', section: 'gear', name: t('特殊底材', '特殊底材', 'Exotic bases'), icon: I('breachring'), conds: [base(...P.exotic), rarity('Normal', 'Magic', 'Rare')], cells: cells('B', 'B', 'B', 'B') },
  { id: 'breach-ring', section: 'gear', name: t('裂隙戒指', '裂痕戒指', 'Breach Ring'), icon: I('breachring'), conds: [base('Breach Ring'), rarity('Normal', 'Magic', 'Rare')], cells: cells('C', 'C', 'C', 'D') },
  { id: 'unid-4', section: 'gear', name: t('未鉴定 · 词缀阶级 4', '未鑑定 · 詞綴階級 4', 'Unidentified · mod tier 4'), icon: I('solaramulet'), conds: [GEAR, rarity('Rare'), num('unidTier', '>=', 4)], cells: cells('off', 'B', 'C', 'hide') },
  { id: 'unid-3', section: 'gear', name: t('未鉴定 · 词缀阶级 3', '未鑑定 · 詞綴階級 3', 'Unidentified · mod tier 3'), icon: I('solaramulet'), conds: [GEAR, rarity('Rare'), num('unidTier', '>=', 3)], cells: cells('off', 'C', 'hide', 'hide') },
  { id: 'mods-weapon', section: 'gear', name: t('已鉴定 · 武器好词缀', '已鑑定 · 武器好詞綴', 'Identified · weapon mods'), icon: I('bow13'), conds: [cls('Bows', 'Crossbows', 'Daggers', 'One Hand Maces', 'One Hand Swords', 'Quarterstaves', 'Spears', 'Talismans', 'Traps', 'Two Hand Maces', 'Two Hand Swords'), { key: 'identified', value: true }, rarity('Magic', 'Rare'), mods(1, 'Merciless', "Dictator's", 'of the Sniper', 'of Many', 'Flaring', "Amazon's", 'of War', 'of Pyrotechnics'), NOT_CORRUPTED], cells: cells('off', 'B', 'B', 'hide') },
  { id: 'mods-caster', section: 'gear', name: t('已鉴定 · 法系好词缀', '已鑑定 · 法系好詞綴', 'Identified · caster mods'), icon: I('focus08'), conds: [cls('Staves', 'Wands', 'Sceptres', 'Foci'), { key: 'identified', value: true }, rarity('Magic', 'Rare'), mods(1, 'Runic', "Sorceror's", 'Immolating', 'Glacial', 'Storming', 'Annihilating', 'Desolating', 'Infernal', "Winter's", 'Thunderous', 'Apocalyptic', 'Ravaging', "Slavedriver's", "King's", "Occultist's", "Mage's"), NOT_CORRUPTED], cells: cells('off', 'B', 'B', 'hide') },
  { id: 'mods-boots', section: 'gear', name: t('已鉴定 · 移速鞋子', '已鑑定 · 移速鞋子', 'Identified · speed boots'), icon: I('focus08'), conds: [cls('Boots'), { key: 'identified', value: true }, rarity('Magic', 'Rare'), mods(1, "Hellion's"), NOT_CORRUPTED], cells: cells('C', 'B', 'B', 'hide') },
  { id: 'rare-jewel-82', section: 'gear', name: t('稀有首饰 · 物等 82', '稀有飾品 · 物等 82', 'Rare jewellery · ilvl 82'), icon: I('goldring'), conds: [base(...P.jewelT1, ...P.jewelT2), rarity('Rare'), num('itemLevel', '>=', 82)], cells: cells('off', 'C', 'C', 'hide') },
  { id: 'jewel-base-82', section: 'gear', name: t('首饰底材 · 物等 82', '飾品底材 · 物等 82', 'Jewellery bases · ilvl 82'), icon: I('solaramulet'), conds: [base(...P.jewelT1), rarity('Normal', 'Magic'), num('itemLevel', '>=', 82), NOT_CORRUPTED], cells: cells('off', 'C', 'D', 'hide') },

  // ---- 药剂 · 咒符 · 珠宝 · 其他 ----
  { id: 'charm-quality', section: 'other', name: t('卓越咒符', '卓越護符', 'Quality charms'), icon: I('goldencharm'), conds: [cls('Charms'), num('quality', '>=', 18), NOT_CORRUPTED], cells: cells('B', 'B', 'B', 'C'), voice: ['卓越咒符', '高阶咒符'] },
  { id: 'flask-quality', section: 'other', name: t('卓越药剂', '卓越藥劑', 'Quality flasks'), icon: I('flasklife09'), conds: [FLASKS, num('quality', '>=', 20), NOT_CORRUPTED], cells: cells('B', 'B', 'B', 'C'), voice: ['卓越药剂', '高阶药剂'] },
  { id: 'flask-83', section: 'other', name: t('终极药剂 · 物等 83', '終極藥劑 · 物等 83', 'Ultimate flasks · ilvl 83'), icon: I('flasklife09'), conds: [base('Ultimate Life Flask', 'Ultimate Mana Flask', 'Anemic Flask'), rarity('Normal', 'Magic'), num('itemLevel', '>=', 83)], cells: cells('off', 'D', 'hide', 'hide') },
  { id: 'charm-83', section: 'other', name: t('咒符 · 物等 83', '護符 · 物等 83', 'Charms · ilvl 83'), icon: I('goldencharm'), conds: [cls('Charms'), rarity('Normal', 'Magic'), num('itemLevel', '>=', 83)], cells: cells('off', 'D', 'E', 'hide') },
  { id: 'jewel-timelost', section: 'other', name: t('失落珠宝', '時迭珠寶', 'Time-Lost jewels'), icon: I('specialrubyjewel'), conds: [base('Time-Lost Emerald', 'Time-Lost Ruby', 'Time-Lost Sapphire', 'Time-Lost Diamond')], cells: cells('B', 'B', 'B', 'B'), voice: ['失落珠宝', '永恒珠宝'] },
  { id: 'jewel-rare', section: 'other', name: t('稀有珠宝', '稀有珠寶', 'Rare jewels'), icon: I('specialrubyjewel'), conds: [cls('Jewels'), rarity('Rare')], cells: cells('C', 'C', 'C', 'D'), voice: ['珠宝'] },
  { id: 'jewel', section: 'other', name: t('珠宝', '珠寶', 'Jewels'), icon: I('specialrubyjewel'), conds: [cls('Jewels')], cells: cells('D', 'D', 'E', 'hide') },
  { id: 'relic', section: 'other', name: t('遗物', '聖物', 'Relics'), icon: I('relicbase1x4'), conds: [RELIC_BASES], cells: cells('D', 'D', 'E', 'hide'), voice: ['遗物'] },
  { id: 'relic-rest', section: 'other', name: t('其余遗物', '其餘聖物', 'Other relics'), icon: I('relicbase1x4'), conds: [cls('Relics')], cells: cells('D', 'D', 'E', 'hide'), voice: ['遗物'] },
  { id: 'fishing-rod', section: 'other', name: t('鱼竿', '魚竿', 'Fishing Rods'), icon: I('endgamemap15'), conds: [cls('Fishing Rods')], cells: cells('S', 'S', 'S', 'S') },

  // ---- 装备 · 开荒（区域 ≤ 64） ----
  { id: 'lv-rare-jewel', section: 'leveling', name: t('稀有首饰', '稀有飾品', 'Rare jewellery'), icon: I('solaramulet'), conds: [JEWELLERY, rarity('Rare'), num('areaLevel', '<=', 64)], cells: cells('C', 'off', 'off', 'off') },
  { id: 'lv-rare', section: 'leveling', name: t('稀有装备', '稀有裝備', 'Rare gear'), icon: I('bow13'), conds: [GEAR, rarity('Rare'), num('areaLevel', '<=', 64)], cells: cells('D', 'off', 'off', 'off') },
  { id: 'lv-jewel', section: 'leveling', name: t('首饰（普通 · 魔法）', '飾品（普通 · 魔法）', 'Jewellery (normal · magic)'), icon: I('solaramulet'), conds: [JEWELLERY, rarity('Normal', 'Magic'), num('areaLevel', '<=', 64)], cells: cells('D', 'off', 'off', 'off') },
  { id: 'lv-boots', section: 'leveling', name: t('魔法鞋子', '魔法鞋子', 'Magic boots'), icon: I('focus08'), conds: [cls('Boots'), rarity('Magic'), num('areaLevel', '<=', 32)], cells: cells('D', 'off', 'off', 'off') },
  { id: 'lv-flask', section: 'leveling', name: t('生命 · 魔力药剂', '生命 · 魔力藥劑', 'Life · mana flasks'), icon: I('flasklife09'), conds: [FLASKS, rarity('Normal', 'Magic'), num('areaLevel', '<=', 64)], cells: cells('D', 'off', 'off', 'off') },
  { id: 'lv-charm', section: 'leveling', name: t('咒符', '護符', 'Charms'), icon: I('goldencharm'), conds: [cls('Charms'), rarity('Normal', 'Magic'), num('areaLevel', '<=', 64)], cells: cells('D', 'off', 'off', 'off') },
  { id: 'lv-quality', section: 'leveling', name: t('品质装备（可回收）', '品質裝備（可回收）', 'Quality gear (salvage)'), icon: I('bow13'), conds: [GEAR, rarity('Normal', 'Magic'), num('quality', '>=', 1), num('areaLevel', '<=', 64)], cells: cells('dim', 'off', 'off', 'off') },
  { id: 'lv-socket', section: 'leveling', name: t('带孔装备（可回收）', '帶孔裝備（可回收）', 'Socketed gear (salvage)'), icon: I('bow13'), conds: [GEAR, rarity('Normal', 'Magic'), num('sockets', '>=', 1), num('areaLevel', '<=', 64)], cells: cells('dim', 'off', 'off', 'off') },
  { id: 'lv-magic', section: 'leveling', name: t('魔法装备 · 前期', '魔法裝備 · 前期', 'Magic gear · early'), icon: I('bow13'), conds: [GEAR, rarity('Magic'), num('areaLevel', '<=', 24)], cells: cells('E', 'off', 'off', 'off') },
  { id: 'lv-normal', section: 'leveling', name: t('普通装备 · 第一章', '普通裝備 · 第一章', 'Normal gear · act 1'), icon: I('bow13'), conds: [GEAR, rarity('Normal'), num('areaLevel', '<=', 12)], cells: cells('E', 'off', 'off', 'off') },

  // ---- 隐藏与安全兜底（对齐 NeverSink [3704]/[3705]：只隐藏明确列举的普通/魔法/稀有杂装，其余新/未知高价值物品一律高亮防漏） ----
  { id: 'hide-normal-magic', section: 'rest', name: t('其余普通 · 魔法装备', '其餘普通 · 魔法裝備', 'Other normal · magic gear'), icon: I('bow13'), conds: [cls(...GEAR_CLASSES, 'Charms', 'Life Flasks', 'Mana Flasks'), rarity('Normal', 'Magic')], cells: cells('hide', 'hide', 'hide', 'hide') },
  { id: 'hide-rare', section: 'rest', name: t('其余稀有装备', '其餘稀有裝備', 'Other rare gear'), icon: I('bow13'), conds: [GEAR, rarity('Rare')], cells: cells('dim', 'dim', 'hide', 'hide') },
  { id: 'cur-rest', section: 'rest', name: t('其余通货', '其餘通貨', 'Other currency'), icon: I('currencyidentification'), conds: [CURRENCY], cells: cells('B', 'B', 'B', 'B') },
  { id: 'rest', section: 'rest', name: t('其余未归类物品', '其餘未歸類物品', 'Everything else'), icon: I('currencyidentification'), conds: [], cells: cells('A', 'A', 'A', 'A') }
]

export const RULE_BY_ID: Record<string, Rule> = Object.fromEntries(RULES.map((r) => [r.id, r]))
