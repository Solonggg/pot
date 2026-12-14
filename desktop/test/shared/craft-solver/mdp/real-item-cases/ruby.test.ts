import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Blasting: (4—6)% increased Area of Effect
// - Shattering: Break (5—15)% increased Armour
// - Combat: (5—15)% increased Attack Damage
// 后缀：
// - of Resonating: (10—20)% increased Armour Break Duration
// - of Inspiring: Banner Skills have (15—25)% increased Duration
// - of Valour: (15—20)% increased Glory generation for Banner Skills
runRealFullAffixCase("Ruby", [
  { gen: "prefix", family: "AreaOfEffect", name: "Blasting", tier: 1 },
  { gen: "prefix", family: "ArmourBreak", name: "Shattering", tier: 1 },
  { gen: "prefix", family: "AttackDamage", name: "Combat", tier: 1 },
  { gen: "suffix", family: "ArmourBreakDuration", name: "of Resonating", tier: 1 },
  { gen: "suffix", family: "BannerDuration", name: "of Inspiring", tier: 1 },
  { gen: "suffix", family: "BannerValourGained", name: "of Valour", tier: 1 },
])
