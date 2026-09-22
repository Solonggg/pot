import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Lissome: +(235—261) to Evasion Rating
// - Mirage's: (92—100)% increased Evasion Rating
// - Wasp's: (27—32)% increased Evasion Rating+(41—63) to Stun Threshold
// 后缀：
// - of Bameth: +(24—27)% to Chaos Resistance
// - of the Ice: +(36—40)% to Cold Resistance
// - of the Leopard: +(25—27) to Dexterity
runRealFullAffixCase("Buckler", [
  { gen: "prefix", family: "BaseLocalDefences", name: "Lissome", tier: 1 },
  { gen: "prefix", family: "DefencesPercent", name: "Mirage's", tier: 2 },
  { gen: "prefix", family: "DefencesPercentAndStunThreshold", name: "Wasp's", tier: 3 },
  { gen: "suffix", family: "ChaosResistance", name: "of Bameth", tier: 1 },
  { gen: "suffix", family: "ColdResistance", name: "of the Ice", tier: 2 },
  { gen: "suffix", family: "Dexterity", name: "of the Leopard", tier: 3 },
])
