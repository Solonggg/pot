import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Entombing: Adds (21—24) to (32—37) Cold damage to Attacks
// - Hailing: (23—26)% increased Cold Damage
// - Incinerating: Adds (13—19) to (27—32) Fire damage to Attacks
// 后缀：
// - of the Comet: +(11—13) to all Attributes
// - of Variegation: +(12—14)% to all Elemental Resistances
// - of Expulsion: +(16—19)% to Chaos Resistance
runRealFullAffixCase("Ring", [
  { gen: "prefix", family: "ColdDamage", name: "Entombing", tier: 1 },
  { gen: "prefix", family: "ColdDamagePercentage", name: "Hailing", tier: 2 },
  { gen: "prefix", family: "FireDamage", name: "Incinerating", tier: 3 },
  { gen: "suffix", family: "AllAttributes", name: "of the Comet", tier: 1 },
  { gen: "suffix", family: "AllResistances", name: "of Variegation", tier: 2 },
  { gen: "suffix", family: "ChaosResistance", name: "of Expulsion", tier: 3 },
])
