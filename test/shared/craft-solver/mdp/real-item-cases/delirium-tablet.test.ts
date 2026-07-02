import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Azmeri's: % increased Quantity of Waystones found in MapMap contains 1 additional Azmeri Spirits
// - Treasurer's: Map contains (2—3) additional Rare Chests
// - Crystallised: Map contains 1 additional Essences% increased Quantity of Waystones found in Map
// 后缀：
// - of Shattering: Delirium Fog in Map spawns (12—26)% increased MirrorShards
// - of the Devoted: % reduced Pack Size in Map% increased Quantity of Waystones found in MapMap contains 1 additional Shrines
// - of Phobia: Delirium Encounters in Map are (15—30)% more likely to spawn Unique Bosses
runRealFullAffixCase("Delirium Tablet", [
  { gen: "prefix", family: "MapAdditionalAzmeriWisp", name: "Azmeri's", tier: 1 },
  { gen: "prefix", family: "MapAdditionalChests", name: "Treasurer's", tier: 1 },
  { gen: "prefix", family: "MapAdditionalEssence", name: "Crystallised", tier: 1 },
  { gen: "suffix", family: "DeliriumAdditionalShardsChance", name: "of Shattering", tier: 1 },
  { gen: "suffix", family: "MapAdditionalShrine", name: "of the Devoted", tier: 2 },
  { gen: "suffix", family: "DeliriumBossChance", name: "of Phobia", tier: 1 },
])
