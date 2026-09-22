import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Empowering: Allies in your Presence deal (105—119)% increased Damage
// - Polar: Allies in your Presence deal (16—20) to (25—31) added Attack Cold Damage
// - Incinerating: Allies in your Presence deal (17—19) to (27—30) added Attack Fire Damage
// 后缀：
// - of Metamorphosis: Allies in your Presence have +(17—18)% to all Elemental Resistances
// - of Ruin: Allies in your Presence have (30—34)% increased Critical Hit Chance
// - of Fury: Allies in your Presence have (25—29)% increased Critical Damage Bonus
runRealFullAffixCase("Sceptre", [
  { gen: "prefix", family: "AllDamage", name: "Empowering", tier: 1 },
  { gen: "prefix", family: "ColdDamage", name: "Polar", tier: 2 },
  { gen: "prefix", family: "FireDamage", name: "Incinerating", tier: 3 },
  { gen: "suffix", family: "AllResistances", name: "of Metamorphosis", tier: 1 },
  { gen: "suffix", family: "CriticalStrikeChanceIncrease", name: "of Ruin", tier: 2 },
  { gen: "suffix", family: "CriticalStrikeMultiplier", name: "of Fury", tier: 3 },
])
