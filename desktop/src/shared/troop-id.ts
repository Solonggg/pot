/** 目录中的品级优先于 ID 后缀。旧版设置只存 ID，没有品级。 */
const BASIC_WITH_SUFFIX = new Set([
  'Vampire/ChimeraElite',
  'Maraketh/MutewindWomanSpearElite',
  'Maraketh/SerpentClanElite'
])

export type TroopTier = 'basic' | 'veteran' | 'elite'

export function matchesTroopTier(tier: TroopTier | undefined, min: TroopTier): boolean {
  return min === 'basic' || tier === 'elite' || (min === 'veteran' && tier === 'veteran')
}

export function baseTroopId(id: string, tier?: 'basic' | 'veteran' | 'elite'): string {
  if (tier === 'basic') return id
  if (tier === undefined && BASIC_WITH_SUFFIX.has(id)) return id
  const base = id.replace(/(?:Veteran|Elite)$/, '')
  // 旧版把普通龙蜥截成了不存在的 Chimera，老兵和精英却存成 ChimeraElite。
  return tier === undefined && base === 'Vampire/Chimera' ? 'Vampire/ChimeraElite' : base
}

export function normalizeTroopIds(ids: readonly string[]): string[] {
  return [...new Set(ids.filter((id) => typeof id === 'string' && id.trim()).map((id) => baseTroopId(id.trim())))]
}
