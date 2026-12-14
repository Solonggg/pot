/**
 * 物品分类映射表（里程碑 A 参照实现用）。
 * poe2db item_detail.cls（复数下划线）→ craft_class.code（显示名）；含泛类、非装备粗类、trade2 category 兜底。
 * author: wangjie
 */

// 新增粗类：craft_class 58 装备类之外覆盖 gem/currency/charm/map/key/jewel/unique/wombgift 物品。
export const COARSE_CLASSES = [
  { code: 'Gem',          group_code: 'gem',      sort: 1000, name_en: 'Gem',          name_cn: '宝石',       name_tw: '寶石' },
  { code: 'Currency',     group_code: 'currency', sort: 1001, name_en: 'Currency',     name_cn: '通货',       name_tw: '通貨' },
  { code: 'Charm',        group_code: 'flask',    sort: 1002, name_en: 'Charm',        name_cn: '护符',       name_tw: '護符' },
  { code: 'Map Fragment', group_code: 'map',      sort: 1003, name_en: 'Map Fragment', name_cn: '地图碎片',   name_tw: '地圖碎片' },
  { code: 'Vault Key',    group_code: 'other',    sort: 1004, name_en: 'Vault Key',    name_cn: '保险库钥匙', name_tw: '保險庫鑰匙' },
  { code: 'Jewel',        group_code: 'jewel',    sort: 1005, name_en: 'Jewel',        name_cn: '珠宝',       name_tw: '珠寶' },
  { code: 'Unique',       group_code: 'other',    sort: 1006, name_en: 'Unique',       name_cn: '暗金',       name_tw: '傳奇' },
  { code: 'Wombgift',     group_code: 'other',    sort: 1007, name_en: 'Wombgift',     name_cn: '孕赐',       name_tw: '孕賜' },
]

// 装备类精确映射（poe2db cls → craft_class code）
export const POE2DB_CLS_TO_CLASS = {
  Body_Armours: 'Body Armour', Boots: 'Boots', Gloves: 'Gloves', Helmets: 'Helmet',
  Life_Flasks: 'LifeFlask', Mana_Flasks: 'ManaFlask',
  Amulets: 'Amulet', Belts: 'Belt', Rings: 'Ring', Talismans: 'Talisman',
  Bucklers: 'Buckler', Foci: 'Focus', Quivers: 'Quiver', Shields: 'Shield',
  Tower_Shields: 'TowerShield', Targes: 'Targe', Crest_Shields: 'CrestShield',
  Bows: 'Bow', Claws: 'Claw', Crossbows: 'Crossbow', Daggers: 'Dagger', Flails: 'Flail',
  One_Hand_Axes: 'One Hand Axe', One_Hand_Maces: 'One Hand Mace', One_Hand_Swords: 'One Hand Sword',
  Quarterstaves: 'Warstaff', Sceptres: 'Sceptre', Spears: 'Spear', Staves: 'Staff', Traps: 'TrapTool',
  Two_Hand_Axes: 'Two Hand Axe', Two_Hand_Maces: 'Two Hand Mace', Two_Hand_Swords: 'Two Hand Sword', Wands: 'Wand',
}

// 泛类：cls 不映射到单一细类，按 item name_en 精确匹配 craft_class code；匹配不到再查 GENERIC_CLS_NAME_FALLBACK。
export const GENERIC_CLS = new Set(['Jewels', 'Relics', 'Tablet'])
export const GENERIC_CLS_NAME_FALLBACK = {
  'Timeless Jewel': 'Jewel',  // 无固定 tier/属性变体，craft_class 无对应细类码，落粗类
}

// 非装备粗类（cls 直接落粗类，不经 name 匹配；Waystones 各 tier 名不对应 craft_class 细类码）
export const POE2DB_CLS_TO_COARSE = {
  Charms: 'Charm',
  Vault_Keys: 'Vault Key',
  Map_Fragments: 'Map Fragment',
  Pinnacle_Keys: 'Map Fragment',
  Trial_Coins: 'Map Fragment',
  Inscribed_Ultimatum: 'Map Fragment',
  Waystones: 'Map Fragment',
}

// trade2-only base 兜底：仅 trade2 收录、poe2db 无 cls、name 又不匹配 craft_class code 时按 category 落粗类。
export const TRADE2_CAT_TO_COARSE = {
  jewel: 'Jewel',
  map: 'Map Fragment',
  wombgift: 'Wombgift',
}
