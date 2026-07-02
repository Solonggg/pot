import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Azmeri's: % increased Quantity of Waystones found in MapMap contains 1 additional Azmeri Spirits
// - Treasurer's: Map contains (2—3) additional Rare Chests
// - Crystallised: Map contains 1 additional Essences% increased Quantity of Waystones found in Map
// 后缀：
// - of Schisms: Map has (20—40)% chance to contain four additional Abysses
// - of the Devoted: % reduced Pack Size in Map% increased Quantity of Waystones found in MapMap contains 1 additional Shrines
// - of Hollows: Map contains 1 additional Abysses
runRealFullAffixCase("Abyss Tablet", [
  { gen: "prefix", family: "MapAdditionalAzmeriWisp", name: "Azmeri's", tier: 1 },
  { gen: "prefix", family: "MapAdditionalChests", name: "Treasurer's", tier: 1 },
  { gen: "prefix", family: "MapAdditionalEssence", name: "Crystallised", tier: 1 },
  { gen: "suffix", family: "Abyss4AdditionalChance", name: "of Schisms", tier: 1 },
  { gen: "suffix", family: "MapAdditionalShrine", name: "of the Devoted", tier: 2 },
  { gen: "suffix", family: "AbyssAdditionalChance", name: "of Hollows", tier: 1 },
])
