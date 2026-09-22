import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀（沿用旧 jewel 用例的 6 条词缀，基底改为 Diamond）。
// 前缀：
// - Acrimonious: (5—15)% increased Magnitude of Ailments you inflict
// - Necromantic: (10—20)% increased Damage if you have Consumed a Corpse Recently
// - Beating: (6—16)% increased Damage with Maces
// 后缀：
// - of Ailing: (5—15)% increased chance to inflict Ailments
// - of Annihilation: (5—15)% increased Critical Hit Chance
// - of the Wild: (2—4)% increased Skill Speed while Shapeshifted
runRealFullAffixCase("Diamond", [
  { gen: "prefix", family: "AilmentEffect", name: "Acrimonious", tier: 1 },
  { gen: "prefix", family: "AllDamage", name: "Necromantic", tier: 1 },
  { gen: "prefix", family: "SpecificWeaponDamage", name: "Beating", tier: 1 },
  { gen: "suffix", family: "AilmentChance", name: "of Ailing", tier: 1 },
  { gen: "suffix", family: "CriticalStrikeChanceIncrease", name: "of Annihilation", tier: 1 },
  { gen: "suffix", family: "SpecificWeaponSpeed", name: "of the Wild", tier: 1 },
])
