import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Acrimonious: Notable Passive Skills in Radius also grant (3—7)% increased Magnitude of Ailments you inflict
// - Necromantic: Small Passive Skills in Radius also grant (2—3)% increased Damage if you have Consumed a Corpse Recently
// - Blasting: Notable Passive Skills in Radius also grant (2—3)% increased Area of Effect
// 后缀：
// - of Ailing: Notable Passive Skills in Radius also grant (3—7)% increased chance to inflict Ailments
// - of Enduring: Small Passive Skills in Radius also grant (2—3)% increased Elemental Ailment Threshold
// - of Inuring: Small Passive Skills in Radius also grant Gain additional Ailment Threshold equal to (1—2)% of maximum Energy Shield
runRealFullAffixCase("Time-Lost Diamond", [
  { gen: "prefix", family: "AilmentEffect", name: "Acrimonious", tier: 1 },
  { gen: "prefix", family: "AllDamage", name: "Necromantic", tier: 1 },
  { gen: "prefix", family: "AreaOfEffect", name: "Blasting", tier: 1 },
  { gen: "suffix", family: "AilmentChance", name: "of Ailing", tier: 1 },
  { gen: "suffix", family: "AilmentThreshold", name: "of Enduring", tier: 1 },
  { gen: "suffix", family: "AilmentThresholdfromEnergyShield", name: "of Inuring", tier: 1 },
])
