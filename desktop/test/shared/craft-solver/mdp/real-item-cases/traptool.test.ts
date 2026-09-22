import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Blue: +(150—164) to maximum Mana
// - Inventor's: (40—44)% increased Trap Damage+(38—41) to maximum Mana
// - Demolishing: (75—89)% increased Trap Damage
// 后缀：
// - of Unmaking: (100—109)% increased Critical Hit Chance with Traps
// - of Ferocity: +(30—34)% to Critical Damage Bonus with Traps
// - of the Leopard: +(25—27) to Dexterity
runRealFullAffixCase("TrapTool", [
  { gen: "prefix", family: "IncreasedMana", name: "Blue", tier: 1 },
  { gen: "prefix", family: "TrapDamageAndMana", name: "Inventor's", tier: 2 },
  { gen: "prefix", family: "WeaponCasterDamagePrefix", name: "Demolishing", tier: 3 },
  { gen: "suffix", family: "CriticalStrikeChanceIncrease", name: "of Unmaking", tier: 1 },
  { gen: "suffix", family: "CriticalStrikeMultiplier", name: "of Ferocity", tier: 2 },
  { gen: "suffix", family: "Dexterity", name: "of the Leopard", tier: 3 },
])
