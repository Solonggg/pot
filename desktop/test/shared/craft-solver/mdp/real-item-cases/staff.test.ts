import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Frostbound: Gain (55—60)% of Damage as Extra Cold Damage
// - Infernal: Gain (49—54)% of Damage as Extra Fire Damage
// - Chalybeous: +(209—248) to maximum Mana
// 后缀：
// - of Destruction: (53—59)% increased Critical Spell Damage Bonus
// - of the Hyperboreal: (61—70)% increased Freeze Buildup
// - of Incineration: (71—80)% increased Flammability Magnitude
runRealFullAffixCase("Staff", [
  { gen: "prefix", family: "ColdDamage", name: "Frostbound", tier: 1 },
  { gen: "prefix", family: "FireDamage", name: "Infernal", tier: 2 },
  { gen: "prefix", family: "IncreasedMana", name: "Chalybeous", tier: 3 },
  { gen: "suffix", family: "CriticalStrikeMultiplier", name: "of Destruction", tier: 1 },
  { gen: "suffix", family: "FreezeDamageIncrease", name: "of the Hyperboreal", tier: 2 },
  { gen: "suffix", family: "IgniteChanceIncrease", name: "of Incineration", tier: 3 },
])
