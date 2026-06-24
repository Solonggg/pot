/**
 * 繁中文案：由简中经 OpenCC 直译生成（key 与 cn.ts 一致）。
 * 个别用词需校准时在 overrides 里逐条覆盖，不必整表手维护。
 * author: wangjie
 */
import * as OpenCC from 'opencc-js'
import cn from './cn'

const s2t = OpenCC.Converter({ from: 'cn', to: 'tw' })

/** 台繁惯用词覆盖（OpenCC 直译不贴的逐条修正） */
const overrides: Record<string, string> = {}

const tw: Record<string, string> = Object.fromEntries(
  Object.entries(cn).map(([k, v]) => [k, overrides[k] ?? s2t(v)])
)

export default tw
