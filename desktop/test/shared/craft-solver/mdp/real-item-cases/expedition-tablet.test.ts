import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Azmeri's: % increased Quantity of Waystones found in MapMap contains 1 additional Azmeri Spirits
// - Treasurer's: Map contains (2—3) additional Rare Chests
// - Crystallised: Map contains 1 additional Essences% increased Quantity of Waystones found in Map
// 后缀：
// - of Verisium: Monsters from Verisium Remnants drop (15—25)% increased Verisium
// - of the Devoted: % reduced Pack Size in Map% increased Quantity of Waystones found in MapMap contains 1 additional Shrines
// - of the Demolition: (5—10)% increased Expedition Explosive Area of Effect in Map
runRealFullAffixCase("Expedition Tablet", [
  { gen: "prefix", family: "MapAdditionalAzmeriWisp", name: "Azmeri's", tier: 1 },
  { gen: "prefix", family: "MapAdditionalChests", name: "Treasurer's", tier: 1 },
  { gen: "prefix", family: "MapAdditionalEssence", name: "Crystallised", tier: 1 },
  { gen: "suffix", family: "ExpeditionIncreasedVerisium", name: "of Verisium", tier: 1 },
  { gen: "suffix", family: "MapAdditionalShrine", name: "of the Devoted", tier: 1 },
  { gen: "suffix", family: "ExpeditionExplosionRadius", name: "of the Demolition", tier: 1 },
])
