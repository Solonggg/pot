import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Crystalising: Adds (112—124) to (168—189) Cold Damage
// - Cremating: Adds (102—130) to (155—198) Fire Damage
// - Ranger's: +(347—450) to Accuracy Rating
// 后缀：
// - of Bursting: Loads 2 additional bolts
// - of Ruin: +(3.81—4.4)% to Critical Hit Chance
// - of Fury: +(17—19)% to Critical Damage Bonus
runRealFullAffixCase("Crossbow", [
  { gen: "prefix", family: "ColdDamage", name: "Crystalising", tier: 1 },
  { gen: "prefix", family: "FireDamage", name: "Cremating", tier: 2 },
  { gen: "prefix", family: "IncreasedAccuracy", name: "Ranger's", tier: 3 },
  { gen: "suffix", family: "AdditionalAmmo", name: "of Bursting", tier: 1 },
  { gen: "suffix", family: "CriticalStrikeChanceIncrease", name: "of Ruin", tier: 2 },
  { gen: "suffix", family: "CriticalStrikeMultiplier", name: "of Fury", tier: 3 },
])
