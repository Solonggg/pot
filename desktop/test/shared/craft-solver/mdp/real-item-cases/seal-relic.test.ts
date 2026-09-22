import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Girded: (50—70)% increased Armour, Evasion and Energy Shield
// - Venerable: (25—30)% increased maximum Honour
// - Resolute: (21—25)% increased maximum Life
// 后缀：
// - of Eluding: +(0.5—0.7) metres to Dodge Roll distance
// - of Abundance: Fountains have (11—15)% chance to grant double Sacred Water
// - of Merit: +(20—22)% to Honour Resistance
runRealFullAffixCase("Seal Relic", [
  { gen: "prefix", family: "SanctumDefences", name: "Girded", tier: 1 },
  { gen: "prefix", family: "SanctumMaximumHonour", name: "Venerable", tier: 1 },
  { gen: "prefix", family: "SanctumMaximumLife", name: "Resolute", tier: 1 },
  { gen: "suffix", family: "SanctumDodgeRollDistance", name: "of Eluding", tier: 1 },
  { gen: "suffix", family: "SanctumFountainDoubleGoldChance", name: "of Abundance", tier: 1 },
  { gen: "suffix", family: "SanctumHonourResistance", name: "of Merit", tier: 1 },
])
