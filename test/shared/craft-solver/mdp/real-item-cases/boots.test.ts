import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Encased: +(160—190) to Armour
// - Mirage's: (92—100)% increased Evasion Rating
// - Seraphim's: (39—42)% increased Energy Shield+(95—136) to Stun Threshold
// 后缀：
// - of Furring: +(38—43)% of Armour also applies to Elemental Damage
// - of Exile: +(20—23)% to Chaos Resistance
// - of the Polar Bear: +(31—35)% to Cold Resistance
runRealFullAffixCase("Boots", [
  { gen: "prefix", family: "BaseLocalDefences", name: "Encased", tier: 1 },
  { gen: "prefix", family: "DefencesPercent", name: "Mirage's", tier: 2 },
  { gen: "prefix", family: "DefencesPercentAndStunThreshold", name: "Seraphim's", tier: 3 },
  { gen: "suffix", family: "ArmourAppliesToElementalDamage", name: "of Furring", tier: 1 },
  { gen: "suffix", family: "ChaosResistance", name: "of Exile", tier: 2 },
  { gen: "suffix", family: "ColdResistance", name: "of the Polar Bear", tier: 3 },
])
