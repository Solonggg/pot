import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Acrimonious: Notable Passive Skills in Radius also grant (3—7)% increased Magnitude of Ailments you inflict
// - Parrying: Small Passive Skills in Radius also grant (2—3)% increased Parry Damage
// - Combat: Small Passive Skills in Radius also grant (1—2)% increased Attack Damage
// 后缀：
// - of Ailing: Notable Passive Skills in Radius also grant (3—7)% increased chance to inflict Ailments
// - of Enduring: Small Passive Skills in Radius also grant (2—3)% increased Elemental Ailment Threshold
// - of Gathering: Notable Passive Skills in Radius also grant (3—5)% increased Flask Charges gained
runRealFullAffixCase("Time-Lost Emerald", [
  { gen: "prefix", family: "AilmentEffect", name: "Acrimonious", tier: 1 },
  { gen: "prefix", family: "AllDamage", name: "Parrying", tier: 1 },
  { gen: "prefix", family: "AttackDamage", name: "Combat", tier: 1 },
  { gen: "suffix", family: "AilmentChance", name: "of Ailing", tier: 1 },
  { gen: "suffix", family: "AilmentThreshold", name: "of Enduring", tier: 1 },
  { gen: "suffix", family: "BeltFlaskChargesGained", name: "of Gathering", tier: 1 },
])
