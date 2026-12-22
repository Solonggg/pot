/**
 * 物品域 UI 分类树顺序常量：九大组 → 各组 poe2db 分类 slug 列表（组序与组内序即 UI 呈现序）。
 *
 * 镜像关系：本表是 pipeline/lib/items.mjs 的 CLASS_GROUPS 的 TS 复制体（该文件为 .mjs，TS 无法直接引）。
 * 两处顺序与成员必须保持一致——改分类分组时两边同步。管线以 CLASS_GROUPS 抓取入库（grp 列取组名），
 * UI 以本表渲染分类树；空分类（数据 0 条）由视图层按实际计数自动隐藏。
 * author: wangjie
 */

/** UI 九大组 → poe2db 分类 slug 列表（与 pipeline/lib/items.mjs CLASS_GROUPS 镜像）。 */
export const ITEM_CLASS_GROUPS: Record<string, string[]> = {
  weapon: [
    'Claws', 'Daggers', 'Wands', 'One_Hand_Swords', 'One_Hand_Axes', 'One_Hand_Maces',
    'Sceptres', 'Spears', 'Flails', 'Bows', 'Staves', 'Two_Hand_Swords', 'Two_Hand_Axes',
    'Two_Hand_Maces', 'Quarterstaves', 'Crossbows', 'Talismans', 'Traps'
  ],
  offhand: ['Quivers', 'Tower_Shields', 'Targes', 'Crest_Shields', 'Bucklers', 'Foci'],
  armour: ['Gloves', 'Boots', 'Body_Armours', 'Helmets'],
  jewellery: ['Amulets', 'Rings', 'Belts'],
  flask: ['Life_Flasks', 'Mana_Flasks', 'Charms'],
  jewel: ['Jewels'],
  currency: [
    'Conquerors_Currency', 'Verisium_Currency', 'Expedition_Flux', 'Wombgifts',
    'Stackable_Currency', 'Augment', 'Omen', 'Incubators', 'Liquid_Emotions',
    'Essence', 'Splinter', 'Catalysts'
  ],
  map: [
    'Waystones', 'Map_Fragments', 'Misc_Map_Items', 'Inscribed_Ultimatum', 'Tablet',
    'Trial_Coins', 'Pinnacle_Keys'
  ],
  other: ['Vault_Keys', 'Relics']
}

/** 九大组顺序（分类树分节顺序）。 */
export const ITEM_GROUP_ORDER: string[] = Object.keys(ITEM_CLASS_GROUPS)
