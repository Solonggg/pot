import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Thief's: When you gain a Key (13—16)% chance to gain another
// - Deceiver's: (9—12)% chance if you were to lose all your Honour to have 1 Honour instead
// - Upgrading: (7—9)% chance for each of your Keys to upgrade on completing a Floor
// 后缀：
// - of Honour: (12—15)% chance to Avoid gaining an Affliction
// - of the Oasis: Gain (21—30) Sacred Water when you complete a Room
// - of Bequeathing: Restore (60—75) Honour on picking up a Key
runRealFullAffixCase("Incense Relic", [
  { gen: "prefix", family: "SanctumAdditionalKeyChance", name: "Thief's", tier: 1 },
  { gen: "prefix", family: "SanctumChanceToPreventHonourDeath", name: "Deceiver's", tier: 1 },
  { gen: "prefix", family: "SanctumKeyUpgradeChance", name: "Upgrading", tier: 1 },
  { gen: "suffix", family: "SanctumAvoidAfflictionChance", name: "of Honour", tier: 1 },
  { gen: "suffix", family: "SanctumGoldOnRoomCompletion", name: "of the Oasis", tier: 1 },
  { gen: "suffix", family: "SanctumHonourOnGainKey", name: "of Bequeathing", tier: 1 },
])
