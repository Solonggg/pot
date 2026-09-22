import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Azmeri's: % increased Quantity of Waystones found in MapMap contains 1 additional Azmeri Spirits
// - Treasurer's: Map contains (2—3) additional Rare Chests
// - Crystallised: Map contains 1 additional Essences% increased Quantity of Waystones found in Map
// 后缀：
// - TowerIncursionBossChance: (10—25)% chance to add a Vaal Beacon Unique Monster to the Map
// - TowerIncursionExtraPacksChance: (30—60)% chance for an extra packs of Monsters around Vaal Beacons in Map
// - TowerIncursionPackSize: (10—30)% increased Pack Size for Monsters around Vaal Beacons in Map
runRealFullAffixCase("Temple Tablet", [
  { gen: "prefix", family: "MapAdditionalAzmeriWisp", name: "Azmeri's", tier: 1 },
  { gen: "prefix", family: "MapAdditionalChests", name: "Treasurer's", tier: 1 },
  { gen: "prefix", family: "MapAdditionalEssence", name: "Crystallised", tier: 1 },
  { gen: "suffix", family: "IncursionBossChance", name: "TowerIncursionBossChance", tier: 1 },
  { gen: "suffix", family: "IncursionExtraPacks", name: "TowerIncursionExtraPacksChance", tier: 1 },
  { gen: "suffix", family: "IncursionPackSize", name: "TowerIncursionPackSize", tier: 1 },
])
