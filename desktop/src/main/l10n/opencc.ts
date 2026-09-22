/**
 * opencc-js tw→cn 转换适配（生产接线用）。
 * 单例构造 Converter({from:'tw',to:'cn'})；供 plan.generatePlan 的 io.opencc 注入。
 * author: wangjie
 */
import OpenCC from 'opencc-js'

let conv: ((s: string) => string) | null = null

/** 取（缓存的）繁→简字级转换函数。 */
export function tw2s(): (s: string) => string {
  if (!conv) conv = OpenCC.Converter({ from: 'tw', to: 'cn' })
  return conv
}
