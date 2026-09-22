import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Acrimonious: (5—15)% increased Magnitude of Ailments you inflict
// - Necromantic: (10—20)% increased Damage if you have Consumed a Corpse Recently
// - Blasting: (4—6)% increased Area of Effect
// 后缀：
// - of Ailing: (5—15)% increased chance to inflict Ailments
// - of Inuring: Gain additional Ailment Threshold equal to (5—15)% of maximum Energy Shield
// - of Continuation: (15—25)% increased Curse Duration
runRealFullAffixCase("Sapphire", [
  { gen: "prefix", family: "AilmentEffect", name: "Acrimonious", tier: 1 },
  { gen: "prefix", family: "AllDamage", name: "Necromantic", tier: 1 },
  { gen: "prefix", family: "AreaOfEffect", name: "Blasting", tier: 1 },
  { gen: "suffix", family: "AilmentChance", name: "of Ailing", tier: 1 },
  { gen: "suffix", family: "AilmentThresholdfromEnergyShield", name: "of Inuring", tier: 1 },
  { gen: "suffix", family: "BaseCurseDuration", name: "of Continuation", tier: 1 },
])
