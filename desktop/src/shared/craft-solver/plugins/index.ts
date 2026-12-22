/**
 * 赛季通货插件过滤与扩展枚举入口：
 * 在保持原有 REGISTRY_ORDER 行为不变的前提下，按启用插件包动态插拔动作集合，
 * 并注入各插件包的 extraEnumerate（如无预兆普通崇高石、新赛季通货）。
 * author: wangjie
 */
import type { AbstractState } from '../mdp/state'
import { enumerateActions, type MdpAction, type MdpActionKind } from '../mdp/actions'
import { baseSideCap, isDesecratableBase, isMagicOnlyBase, supportsSpecialSockets } from '../catalog'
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

/** 判断一个动作是否依赖 PoE2 0.3.0 已移除掉落的旧预兆（定向富豪 / 定向点金 / 盛大湮灭）。 */
export function actionUsesLegacyRemovedOmen(a: MdpAction): boolean {
  if (a.kind === 'regal' && a.gen != null) return true
  if (a.kind === 'alchemy' && a.gen != null) return true
  if (a.kind === 'annul' && a.annulCount === 2) return true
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

const MAGIC_ONLY_KINDS: ReadonlySet<MdpActionKind> = new Set(['transmute', 'augment'])

/**
 * 插件化动作枚举：合并内置行为（按插件包与基底物理约束过滤）+ 各启用插件的 extraEnumerate。
 * 供新求解器与交互做装沙盒统一调用。
 */
export function enumeratePluginActions(
  s: AbstractState,
  targets: TargetAffixSpec[],
  pools: CraftRoutePools,
  opts: PluginEnumerateOptions
): MdpAction[] {
  const enabledPacks = normalizeEnabledPacks(opts.enabledPacks)
  const baseCode = opts.baseCode ?? ''
  const baseCap = baseCode ? baseSideCap(baseCode) : 3
  const magicOnly = baseCode ? isMagicOnlyBase(baseCode) : false
  const desecratable = baseCode ? isDesecratableBase(baseCode) : true
  const specialSocketsOk = supportsSpecialSockets(baseCode)
  const itemLevel = opts.itemLevel ?? 82
  const allowOmens = enabledPacks.has('omens')
  const allowLegacyOmens = opts.allowLegacyOmens ?? false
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
  if (allowExpedition || allowDelirium) allowedKinds.add('perfect-essence')

  const raw = enumerateActions(
    s,
    targets,
    effPools,
    allowOmens && !!opts.homogenisingOk,
    desecratable ? (opts.boneFloors ?? [0]) : [],
    baseCap
  )

  const out: MdpAction[] = []
  for (const a of raw) {
    if (!allowedKinds.has(a.kind)) continue
    if (magicOnly && !MAGIC_ONLY_KINDS.has(a.kind)) continue
    if (!desecratable && a.kind === 'desecrate') continue
    if (!specialSocketsOk && (a.kind === 'serle' || a.kind === 'astrid')) continue
    if (a.minFloor && itemLevel < a.minFloor) continue
    if (!allowPerfectTier && a.minFloor && a.minFloor >= 50) continue
    if (!allowLock && a.lock) continue
    if (!allowOmens && actionUsesOmen(a)) continue
    if (!allowLegacyOmens && actionUsesLegacyRemovedOmen(a)) continue
    out.push(a)
  }

  // 追加启用插件包的 extraEnumerate（无预兆普通崇高、高阶/完美蜕变/增幅/富豪等）
  for (const pack of CRAFT_PLUGIN_PACKS) {
    if (!enabledPacks.has(pack.id) || !pack.extraEnumerate) continue
    out.push(
      ...pack.extraEnumerate(s, targets, effPools, {
        enabledPacks,
        allowPerfectTier,
        baseCap,
        magicOnly,
        itemLevel,
        homogenisingOk: allowOmens && !!opts.homogenisingOk,
        allowLegacyOmens
      })
    )
  }

  return out
}
