import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Impervious: +(278—310) to Armour
// - Antelope's: +(71—90) to Evasion Rating(39—42)% increased Evasion Rating
// - Pope's: (39—42)% increased Energy Shield+(42—49) to maximum Life
// 后缀：
// - of Thermokryptance: +(44—50)% of Armour also applies to Elemental Damage
// - of Exile: +(20—23)% to Chaos Resistance
// - of the Polar Bear: +(31—35)% to Cold Resistance
runRealFullAffixCase("Body Armour", [
  { gen: "prefix", family: "BaseLocalDefences", name: "Impervious", tier: 1 },
  { gen: "prefix", family: "BaseLocalDefencesAndDefencePercent", name: "Antelope's", tier: 2 },
  { gen: "prefix", family: "BaseLocalDefencesAndLife", name: "Pope's", tier: 3 },
  { gen: "suffix", family: "ArmourAppliesToElementalDamage", name: "of Thermokryptance", tier: 1 },
  { gen: "suffix", family: "ChaosResistance", name: "of Exile", tier: 2 },
  { gen: "suffix", family: "ColdResistance", name: "of the Polar Bear", tier: 3 },
])
