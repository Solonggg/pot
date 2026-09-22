import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Revolutionary: (28—33)% increased Charm Effect Duration
// - Inspiring: (35—40)% increased Flask Mana Recovery rate
// - Virile: +(100—119) to maximum Life
// 后缀：
// - of Abundance: (35—40)% increased Charm Charges gained
// - of Economy: (20—22)% reduced Charm Charges used
// - of Pouring: (23—28)% increased Flask Charges gained
runRealFullAffixCase("Belt", [
  { gen: "prefix", family: "BeltCharmDuration", name: "Revolutionary", tier: 1 },
  { gen: "prefix", family: "BeltFlaskRecoveryRate", name: "Inspiring", tier: 1 },
  { gen: "prefix", family: "IncreasedLife", name: "Virile", tier: 3 },
  { gen: "suffix", family: "BeltCharmChargesGained", name: "of Abundance", tier: 1 },
  { gen: "suffix", family: "BeltCharmChargesUsed", name: "of Economy", tier: 2 },
  { gen: "suffix", family: "BeltFlaskChargesGained", name: "of Pouring", tier: 3 },
])
