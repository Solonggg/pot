import { runRealFullAffixCase } from './helpers'

// 真实满词缀组合：3 前缀 + 3 后缀。
// 前缀：
// - Regicidal: Bosses take (21—30)% increased Damage
// - Phalanx: Bosses deal (8—10)% reduced Damage
// - Disgrace's: Rare Monsters take (21—30)% increased Damage
// 后缀：
// - of Merit: +(36—40)% to Honour Resistance
// - of Triumph: Restore (120—150) Honour on killing a Boss
// - of Bloom: Restore (60—75) Honour on venerating a Maraketh Shrine
runRealFullAffixCase("Tapestry Relic", [
  { gen: "prefix", family: "SanctumBossIncreasedDamageTaken", name: "Regicidal", tier: 1 },
  { gen: "prefix", family: "SanctumBossReducedDamage", name: "Phalanx", tier: 1 },
  { gen: "prefix", family: "SanctumGuardsIncreasedDamageTaken", name: "Disgrace's", tier: 1 },
  { gen: "suffix", family: "SanctumHonourResistance", name: "of Merit", tier: 1 },
  { gen: "suffix", family: "SanctumMaximumResolveOnBossKill", name: "of Triumph", tier: 1 },
  { gen: "suffix", family: "SanctumMaximumResolveOnFountainUse", name: "of Bloom", tier: 1 },
])
