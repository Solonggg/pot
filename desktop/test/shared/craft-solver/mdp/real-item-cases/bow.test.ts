import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Crystalising: Adds (72—81) to (110—123) Cold Damage
// - Cremating: Adds (62—85) to (101—129) Fire Damage
// - Ranger's: +(347—450) to Accuracy Rating
// 后缀：
// - of Many: +(175—200)% Surpassing chance to fire an additional Arrow
// - of Ruin: +(3.81—4.4)% to Critical Hit Chance
// - of Fury: +(17—19)% to Critical Damage Bonus
runRealFullAffixCase("Bow", [
  { gen: "prefix", family: "ColdDamage", name: "Crystalising", tier: 1 },
  { gen: "prefix", family: "FireDamage", name: "Cremating", tier: 2 },
  { gen: "prefix", family: "IncreasedAccuracy", name: "Ranger's", tier: 3 },
  { gen: "suffix", family: "AdditionalArrows", name: "of Many", tier: 1 },
  { gen: "suffix", family: "CriticalStrikeChanceIncrease", name: "of Ruin", tier: 2 },
  { gen: "suffix", family: "CriticalStrikeMultiplier", name: "of Fury", tier: 3 },
])
