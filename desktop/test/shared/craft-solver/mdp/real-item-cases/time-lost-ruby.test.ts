import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Blasting: Notable Passive Skills in Radius also grant (2—3)% increased Area of Effect
// - Shattering: Small Passive Skills in Radius also grant Break (1—2)% increased Armour
// - Combat: Small Passive Skills in Radius also grant (1—2)% increased Attack Damage
// 后缀：
// - of Resonating: Notable Passive Skills in Radius also grant (5—10)% increased Armour Break Duration
// - of Inspiring: Small Passive Skills in Radius also grant Banner Skills have (3—4)% increased Duration
// - of Valour: Notable Passive Skills in Radius also grant (8—12)% increased Glory generation for Banner Skills
runRealFullAffixCase("Time-Lost Ruby", [
  { gen: "prefix", family: "AreaOfEffect", name: "Blasting", tier: 1 },
  { gen: "prefix", family: "ArmourBreak", name: "Shattering", tier: 1 },
  { gen: "prefix", family: "AttackDamage", name: "Combat", tier: 1 },
  { gen: "suffix", family: "ArmourBreakDuration", name: "of Resonating", tier: 1 },
  { gen: "suffix", family: "BannerDuration", name: "of Inspiring", tier: 1 },
  { gen: "suffix", family: "BannerValourGained", name: "of Valour", tier: 1 },
])
