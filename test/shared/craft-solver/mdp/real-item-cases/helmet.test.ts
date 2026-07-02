import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Enveloped: +(191—221) to Armour
// - Stag's: (39—42)% increased Evasion Rating+(42—49) to maximum Life
// - Angel's: (39—42)% increased Energy Shield+(33—39) to maximum Mana
// 后缀：
// - of Furring: +(38—43)% of Armour also applies to Elemental Damage
// - of Exile: +(20—23)% to Chaos Resistance
// - of the Polar Bear: +(31—35)% to Cold Resistance
runRealFullAffixCase("Helmet", [
  { gen: "prefix", family: "BaseLocalDefences", name: "Enveloped", tier: 1 },
  { gen: "prefix", family: "BaseLocalDefencesAndLife", name: "Stag's", tier: 2 },
  { gen: "prefix", family: "BaseLocalDefencesAndMana", name: "Angel's", tier: 3 },
  { gen: "suffix", family: "ArmourAppliesToElementalDamage", name: "of Furring", tier: 1 },
  { gen: "suffix", family: "ChaosResistance", name: "of Exile", tier: 2 },
  { gen: "suffix", family: "ColdResistance", name: "of the Polar Bear", tier: 3 },
])
