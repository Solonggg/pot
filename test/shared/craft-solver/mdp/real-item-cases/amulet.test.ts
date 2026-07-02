import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Countess': +(47—50) to Spirit
// - Indomitable: (39—44)% increased maximum Energy Shield
// - Phantasm's: (33—38)% increased Evasion Rating
// 后缀：
// - of the Infinite: +(23—24) to all Attributes
// - of the Rainbow: +(15—16)% to all Elemental Resistances
// - of Expulsion: +(16—19)% to Chaos Resistance
runRealFullAffixCase("Amulet", [
  { gen: "prefix", family: "BaseSpirit", name: "Countess'", tier: 1 },
  { gen: "prefix", family: "EnergyShieldPercent", name: "Indomitable", tier: 2 },
  { gen: "prefix", family: "EvasionRatingPercent", name: "Phantasm's", tier: 3 },
  { gen: "suffix", family: "AllAttributes", name: "of the Infinite", tier: 1 },
  { gen: "suffix", family: "AllResistances", name: "of the Rainbow", tier: 2 },
  { gen: "suffix", family: "ChaosResistance", name: "of Expulsion", tier: 3 },
])
