/**
 * 赛季通货插件过滤与扩展枚举入口：
 * 在保持原有 REGISTRY_ORDER 行为不变的前提下，按启用插件包动态插拔动作集合，
 * 并注入各插件包的 extraEnumerate（如无预兆普通崇高石、新赛季通货）。
 * author: wangjie
 */
import type { AbstractState } from '../mdp/state'
import { enumerateActions, type MdpAction, type MdpActionKind } from '../mdp/actions'
import type { CraftRoutePools, TargetAffixSpec } from '../types'
import { CRAFT_PLUGIN_PACKS, DEFAULT_ENABLED_PACKS, PLUGIN_PACK_BY_ID } from './packs'
import type { CraftPluginPackId, PluginEnumerateOptions } from './types'

export * from './types'
export * from './packs'

/** 判断一个动作是否使用了仪式预兆（或悉妮蔻拉的发丝）。 */
export function actionUsesOmen(a: MdpAction): boolean {
  if (a.lock || a.greater || a.homogenising || a.annulCount === 2 || a.echoes || a.removal) return true
  if (a.kind === 'exalt' && a.gen != null) return true
  if (a.kind === 'regal' && a.gen != null) return true
  if (a.kind === 'alchemy' && a.gen != null) return true
  if (a.kind === 'annul' && a.gen != null) return true
  if (a.kind === 'perfect-essence') return true // 默认配结晶预兆保护成型词
  return false
}

/** 根据启用插件包计算允许的 MdpActionKind 集合。 */
export function enabledKindsForPacks(packs: ReadonlySet<CraftPluginPackId>): Set<MdpActionKind> {
  const out = new Set<MdpActionKind>()
  for (const id of packs) {
    const p = PLUGIN_PACK_BY_ID[id]
    if (!p) continue
    for (const k of p.actionKinds) out.add(k)
  }
  // core 始终启用
  for (const k of PLUGIN_PACK_BY_ID.core.actionKinds) out.add(k)
  return out
}

/** 归一化插件集合（保证 core 恒开启）。 */
export function normalizeEnabledPacks(packs?: Iterable<CraftPluginPackId>): Set<CraftPluginPackId> {
  const set = new Set<CraftPluginPackId>(packs ?? DEFAULT_ENABLED_PACKS)
  set.add('core')
  return set
}

/**
 * 插件化动作枚举：合并内置行为（按插件包过滤）+ 各启用插件的 extraEnumerate。
 * 供新求解器与交互做装沙盒统一调用。
 */
export function enumeratePluginActions(
  s: AbstractState,
  targets: TargetAffixSpec[],
  pools: CraftRoutePools,
  opts: PluginEnumerateOptions
): MdpAction[] {
  const enabledPacks = normalizeEnabledPacks(opts.enabledPacks)
  const allowOmens = enabledPacks.has('omens')
  const allowLock = allowOmens && (opts.allowLock ?? true)
  const allowPerfectTier = opts.allowPerfectTier ?? true
  const allowEssences = enabledPacks.has('essences')
  const allowExpedition = enabledPacks.has('expedition')
  const allowDelirium = enabledPacks.has('delirium')

  // 按插件包过滤精华池（剥离已禁用的合金/液化情感或精华）
  const filteredEssence = pools.essence.filter((e) => {
    const isAlloy = /\balloy\b/i.test(e.essenceName)
    const isLiquid = /\bliquid\b/i.test(e.essenceName)
    if (isAlloy) return allowExpedition
    if (isLiquid) return allowDelirium
    return allowEssences
  })
  const effPools: CraftRoutePools =
    filteredEssence.length === pools.essence.length ? pools : { ...pools, essence: filteredEssence }

  const allowedKinds = enabledKindsForPacks(enabledPacks)
  // 若开启了探险合金或谵妄液化情感，即使关闭了常规精华，也允许 perfect-essence 通道承接合金/液化条目
  if (allowExpedition || allowDelirium) allowedKinds.add('perfect-essence')

  const raw = enumerateActions(
    s,
    targets,
    effPools,
    allowOmens && !!opts.homogenisingOk,
    opts.boneFloors ?? [0]
  )

  const out: MdpAction[] = []
  for (const a of raw) {
    if (!allowedKinds.has(a.kind)) continue
    if (!allowPerfectTier && a.minFloor === 50) continue
    if (!allowLock && a.lock) continue
    if (!allowOmens && actionUsesOmen(a)) continue
    out.push(a)
  }

  // 追加启用插件包的 extraEnumerate（如无预兆普通崇高石）
  for (const pack of CRAFT_PLUGIN_PACKS) {
    if (!enabledPacks.has(pack.id) || !pack.extraEnumerate) continue
    out.push(...pack.extraEnumerate(s, targets, effPools, { enabledPacks, allowPerfectTier }))
  }

  return out
}
