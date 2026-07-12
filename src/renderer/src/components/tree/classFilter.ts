/**
 * 职业下拉数据修正：payload.classes 含 12 项，其中 4 个为 PoE1 遗留（Marauder/Duelist/
 * Shadow/Templar），起点是 TEMP 占位美术、无对应职业底图。官网只列 8 个 PoE2 职业。
 *
 * 判定：payload.spriteAssets 存在 `background-<slug>`（slug = 职业英文名小写）即真 PoE2 职业。
 * 保留原 classIndex 作为选项 value——TreeGraph 的 model.classStart 按原索引取起点，不可重排。
 * 默认选 Monk（与官网截图一致）；Monk 缺失时回退首个 PoE2 职业。
 * author: wangjie
 */
import type { DisplayLang } from '../../lexicon/match'
import type { TreePayload } from '../../../../shared/trees'
import { triName } from './frames'
import { classBgSlug } from './sprites'

export interface ClassOption {
  value: string
  label: string
}

/** 该职业是否为真 PoE2 职业（有对应底图）。 */
function isPoe2Class(payload: TreePayload, index: number): boolean {
  const slug = classBgSlug(payload.classes[index]?.name?.en)
  return Boolean(slug && payload.spriteAssets?.[`background-${slug}`])
}

/**
 * 生成职业下拉选项（仅 8 个 PoE2 职业，value 为原 classIndex 字符串）。
 */
export function poe2ClassOptions(payload: TreePayload, lang: DisplayLang): ClassOption[] {
  const opts: ClassOption[] = []
  payload.classes.forEach((c, i) => {
    if (isPoe2Class(payload, i)) opts.push({ value: String(i), label: triName(c.name, lang) })
  })
  return opts
}

/**
 * 默认职业索引：优先 Monk（英文名匹配），否则首个 PoE2 职业，皆无返回 0。
 */
export function defaultClassIndex(payload: TreePayload): number {
  const monk = payload.classes.findIndex(
    (c, i) => isPoe2Class(payload, i) && classBgSlug(c.name?.en) === 'monk'
  )
  if (monk >= 0) return monk
  const first = payload.classes.findIndex((_c, i) => isPoe2Class(payload, i))
  return first >= 0 ? first : 0
}
