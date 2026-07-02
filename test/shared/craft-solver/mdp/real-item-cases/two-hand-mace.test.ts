import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Crystalising: Adds (112—124) to (168—189) Cold Damage
// - Cremating: Adds (102—130) to (155—198) Fire Damage
// - Hunter's: +(237—346) to Accuracy Rating
// 后缀：
// - of Unmaking: +(4.41—5)% to Critical Hit Chance
// - of Ferocity: +(20—22)% to Critical Damage Bonus
// - of Fame: (20—22)% increased Attack Speed
runRealFullAffixCase("Two Hand Mace", [
  { gen: "prefix", family: "ColdDamage", name: "Crystalising", tier: 1 },
  { gen: "prefix", family: "FireDamage", name: "Cremating", tier: 2 },
  { gen: "prefix", family: "IncreasedAccuracy", name: "Hunter's", tier: 3 },
  { gen: "suffix", family: "CriticalStrikeChanceIncrease", name: "of Unmaking", tier: 1 },
  { gen: "suffix", family: "CriticalStrikeMultiplier", name: "of Ferocity", tier: 2 },
  { gen: "suffix", family: "IncreasedAttackSpeed", name: "of Fame", tier: 3 },
])
