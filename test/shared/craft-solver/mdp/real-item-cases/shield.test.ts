import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Unmoving: +(249—277) to Armour
// - Victor's: (101—110)% increased Armour and Evasion
// - Sentinel's: (39—42)% increased Armour and Energy Shield+(95—136) to Stun Threshold
// 后缀：
// - of the Span: +(17—18)% to all Elemental Resistances
// - of Furring: +(38—43)% of Armour also applies to Elemental Damage
// - of Expulsion: +(16—19)% to Chaos Resistance
runRealFullAffixCase("Shield", [
  { gen: "prefix", family: "BaseLocalDefences", name: "Unmoving", tier: 1 },
  { gen: "prefix", family: "DefencesPercent", name: "Victor's", tier: 1 },
  { gen: "prefix", family: "DefencesPercentAndStunThreshold", name: "Sentinel's", tier: 1 },
  { gen: "suffix", family: "AllResistances", name: "of the Span", tier: 1 },
  { gen: "suffix", family: "ArmourAppliesToElementalDamage", name: "of Furring", tier: 2 },
  { gen: "suffix", family: "ChaosResistance", name: "of Expulsion", tier: 3 },
])
