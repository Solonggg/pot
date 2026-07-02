import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Incandescent: +(81—90) to maximum Energy Shield
// - Heavenly: (33—38)% increased Energy Shield+(27—32) to maximum Mana
// - Dauntless: (68—79)% increased Energy Shield
// 后缀：
// - of Bameth: +(24—27)% to Chaos Resistance
// - of the Ice: +(36—40)% to Cold Resistance
// - of Rage: (20—24)% increased Critical Spell Damage Bonus
runRealFullAffixCase("Focus", [
  { gen: "prefix", family: "BaseLocalDefences", name: "Incandescent", tier: 1 },
  { gen: "prefix", family: "BaseLocalDefencesAndMana", name: "Heavenly", tier: 2 },
  { gen: "prefix", family: "DefencesPercent", name: "Dauntless", tier: 3 },
  { gen: "suffix", family: "ChaosResistance", name: "of Bameth", tier: 1 },
  { gen: "suffix", family: "ColdResistance", name: "of the Ice", tier: 2 },
  { gen: "suffix", family: "CriticalStrikeMultiplier", name: "of Rage", tier: 3 },
])
