import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Azmeri's: % increased Quantity of Waystones found in MapMap contains 1 additional Azmeri Spirits
// - Treasurer's: Map contains (2—3) additional Rare Chests
// - Crystallised: Map contains 1 additional Essences% increased Quantity of Waystones found in Map
// 后缀：
// - of the Invasion: Unstable Breaches in Map spawn (1—3) additional Rare Monsters when Stabilised
// - of the Devoted: % reduced Pack Size in Map% increased Quantity of Waystones found in MapMap contains 1 additional Shrines
// - of the Commander: Unstable Breaches in Map have (20—50)% increased chance to contain Vruun, Marshal of Xesht
runRealFullAffixCase("Breach Tablet", [
  { gen: "prefix", family: "MapAdditionalAzmeriWisp", name: "Azmeri's", tier: 1 },
  { gen: "prefix", family: "MapAdditionalChests", name: "Treasurer's", tier: 1 },
  { gen: "prefix", family: "MapAdditionalEssence", name: "Crystallised", tier: 1 },
  { gen: "suffix", family: "BreachAdditionalRares", name: "of the Invasion", tier: 1 },
  { gen: "suffix", family: "MapAdditionalShrine", name: "of the Devoted", tier: 1 },
  { gen: "suffix", family: "BreachBossChance", name: "of the Commander", tier: 1 },
])
