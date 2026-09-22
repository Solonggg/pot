import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Entombing: Adds (21—24) to (32—37) Cold damage to Attacks
// - Lacerating: (43—50)% increased Damage with Bow Skills
// - Incinerating: Adds (13—19) to (27—32) Fire damage to Attacks
// 后缀：
// - of Splintering: +(41—60)% Surpassing chance to fire an additional Arrow
// - of Skewering: (21—23)% chance to Pierce an Enemy
// - of Calamity: (25—29)% increased Critical Hit Chance for Attacks
runRealFullAffixCase("Quiver", [
  { gen: "prefix", family: "ColdDamage", name: "Entombing", tier: 1 },
  { gen: "prefix", family: "DamageWithWeaponTypeSkill", name: "Lacerating", tier: 2 },
  { gen: "prefix", family: "FireDamage", name: "Incinerating", tier: 3 },
  { gen: "suffix", family: "AdditionalArrows", name: "of Splintering", tier: 1 },
  { gen: "suffix", family: "ChanceToPierce", name: "of Skewering", tier: 2 },
  { gen: "suffix", family: "CriticalStrikeChanceIncrease", name: "of Calamity", tier: 3 },
])
