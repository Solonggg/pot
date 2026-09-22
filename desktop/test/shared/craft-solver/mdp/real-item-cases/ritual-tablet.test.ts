import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Azmeri's: % increased Quantity of Waystones found in MapMap contains 1 additional Azmeri Spirits
// - Treasurer's: Map contains (2—3) additional Rare Chests
// - Crystallised: Map contains 1 additional Essences% increased Quantity of Waystones found in Map
// 后缀：
// - of Omens: Ritual Favours in Map have (35—70)% increased chance to be Omens
// - of the Devoted: % reduced Pack Size in Map% increased Quantity of Waystones found in MapMap contains 1 additional Shrines
// - of the Exile: Map has (70—100)% increased chance to contain Rogue Exiles
runRealFullAffixCase("Ritual Tablet", [
  { gen: "prefix", family: "MapAdditionalAzmeriWisp", name: "Azmeri's", tier: 1 },
  { gen: "prefix", family: "MapAdditionalChests", name: "Treasurer's", tier: 1 },
  { gen: "prefix", family: "MapAdditionalEssence", name: "Crystallised", tier: 1 },
  { gen: "suffix", family: "RitualOmenChance", name: "of Omens", tier: 1 },
  { gen: "suffix", family: "MapAdditionalShrine", name: "of the Devoted", tier: 1 },
  { gen: "suffix", family: "MapAdditionalExile", name: "of the Exile", tier: 1 },
])
