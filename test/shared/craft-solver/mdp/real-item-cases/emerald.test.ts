import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Acrimonious: (5—15)% increased Magnitude of Ailments you inflict
// - Parrying: (15—25)% increased Parry Damage
// - Combat: (5—15)% increased Attack Damage
// 后缀：
// - of Ailing: (5—15)% increased chance to inflict Ailments
// - of Enduring: (10—20)% increased Elemental Ailment Threshold
// - of Gathering: (5—10)% increased Flask Charges gained
runRealFullAffixCase("Emerald", [
  { gen: "prefix", family: "AilmentEffect", name: "Acrimonious", tier: 1 },
  { gen: "prefix", family: "AllDamage", name: "Parrying", tier: 1 },
  { gen: "prefix", family: "AttackDamage", name: "Combat", tier: 1 },
  { gen: "suffix", family: "AilmentChance", name: "of Ailing", tier: 1 },
  { gen: "suffix", family: "AilmentThreshold", name: "of Enduring", tier: 1 },
  { gen: "suffix", family: "BeltFlaskChargesGained", name: "of Gathering", tier: 1 },
])
