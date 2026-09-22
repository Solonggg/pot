/**
 * poe2scout 条目名 → 三语别名补充（§28 实时物价三语打通）。
 *
 * 背景：poe2scout 行情条目的英文名/基底名（Text/Name/base_type）在 currency_alias + item 表匹配链
 * 下命中率已达 99.5%（名字）/ 97.8%（基底）。少量 miss 属 poe2scout 与官方 trade2 命名差异
 * （如碑牌 poe2scout 叫 "X Precursor Tablet"，官方叫 "X Tablet"），其三语可与 game.db 既有条目对齐。
 * 此表把这些能对齐的条目并入 currency_alias（source='poe2scout-map'），供 renderer 匹配链兜底。
 *
 * 三语来源：poe2db.tw /cn /tw 页面 + game.db item 表既有对齐条目（core 核对，非编造）。
 * 真无源条目（poe2db 404 的新暗金、无对应基底的类目泛称）不入此表，列入交付「未收录清单」。
 * author: wangjie
 */

/** name_en → { cn, tw }（poe2scout 命名，映射到官方三语） */
export const POE2SCOUT_ALIASES = {
  // 碑牌：poe2scout "X Precursor Tablet" ↔ 官方 trade2 "X Tablet"（game.db item 表既有三语对齐）
  'Ritual Precursor Tablet': { cn: '驱灵仪式石板', tw: '祭祀碑牌' },
  'Expedition Precursor Tablet': { cn: '先祖秘藏石板', tw: '探險碑牌' },
  'Breach Precursor Tablet': { cn: '裂隙石板', tw: '裂痕碑牌' },
  'Overseer Precursor Tablet': { cn: '霸主石板', tw: '總督碑牌' },
  'Delirium Precursor Tablet': { cn: '惊悸迷雾石板', tw: '譫妄碑牌' },
  // "Abyss Precursor Tablet" ↔ game.db item「Abyss Tablet」（深渊石板/深淵碑牌）对齐
  'Abyss Precursor Tablet': { cn: '深渊石板', tw: '深淵碑牌' },
  // 基底：poe2scout 用裸基名 "Verisium Cuffs"，game.db 仅有前缀变体（Runemastered Verisium Cuffs=符文师匠维金袖带）
  // poe2db /cn 核对裸基名 = 维金袖带 / 維金袖帶
  'Verisium Cuffs': { cn: '维金袖带', tw: '維金袖帶' }
}
