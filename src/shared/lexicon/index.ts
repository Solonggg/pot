/**
 * 词库限界上下文统一出口（types / normalize / match / overrides）
 * author: wangjie
 */
export type { LexStatRow, DisplayLang } from './types'
export { normalize, normalizeForMatch } from './normalize'
export { searchStats, type StatSuggestion } from './match'
export { overrideKey, stripStatPrefix, type LexiconOverride } from './overrides'
