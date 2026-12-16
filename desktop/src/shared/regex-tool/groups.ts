/**
 * 词缀条件组：全场景共用的组合搜索模型与编译（需求 doc/requirements/20260716-regex-v3.md）。
 * 与游戏搜索语义一一对应：组间空格=且；include 组内 | =或；exclude 组 = "!a|b"（! 引号内写一次，
 * 语义 非(a 或 b)，与 v2 逐项 "!a" "!b" 等价且更省字符，poe2.re 0.5 生成格式）。
 * 带 # 的词缀可携数值下限 gte：片段与数字正则按模板中数字位置拼接。
 * 纯函数、零依赖。
 * author: wangjie
 */
import { bestToken } from './index'
import type { Corpus } from './index'
import { numberGte } from './number'

/** 词缀条件：词缀模板文本（客户端语言原文，含 # 占位）+ 可选数值下限 */
export interface AffixCondition {
  text: string
  /** 数值下限（仅模板含 # 时生效；编译为 文本片段 + 数字正则） */
  gte?: number
}

/** 条件组：一组 = 游戏内一个引号 token */
export interface ConditionGroup {
  id: string
  mode: 'include' | 'exclude'
  affixes: AffixCondition[]
}

/** 单词缀编译明细（UI chips 展示 token 与碰撞提示） */
export interface GroupTokenDetail {
  text: string
  gte?: number
  /** 最终写进搜索串的片段（含数字正则）；语料无法生成时 null */
  token: string | null
  /** 文本片段部分的误命中（数字段不参与碰撞判定） */
  collisions: string[]
}

/** 单组编译结果 */
export interface CompiledGroup {
  id: string
  mode: 'include' | 'exclude'
  /** 该组最终搜索片段（含引号/!）；组内无有效词缀为 null（不产出） */
  fragment: string | null
  details: GroupTokenDetail[]
}

/**
 * 单词缀 → 搜索片段：文本片段走 bestToken（targetSet=自身），带 gte 时按模板中
 * 首个 # 的位置拼数字正则——# 前有可用文本则「片段.*数字」，# 领头（如 "#% more X"）
 * 则「数字 + # 后紧邻字面量」（数字后文本直接锚定，避免 .* 跨行误配）。
 */
export function compileAffix(affix: AffixCondition, corpus: Corpus, roundTo10 = false): GroupTokenDetail {
  const { text, gte } = affix
  const base = bestToken(text, new Set([text]), corpus)
  if (!base) return { text, gte, token: null, collisions: [] }
  const hashAt = text.indexOf('#')
  if (gte == null || gte <= 0 || hashAt < 0) {
    return { text, gte, token: base.token, collisions: base.collisions }
  }
  const num = numberGte(gte, roundTo10)
  if (!num) return { text, gte, token: base.token, collisions: base.collisions }
  const before = text.slice(0, hashAt)
  // # 前有 ≥3 字符的文本：片段.*数字（模板为 #% 时补 % 锚定，防无锚误配）
  if (before.trim().length >= 3) {
    const beforeToken = bestToken(before, new Set([text, before]), corpus)
    if (beforeToken) {
      const pct = text[hashAt + 1] === '%' ? '%' : ''
      return { text, gte, token: `${beforeToken.token}.*${num}${pct}`, collisions: beforeToken.collisions }
    }
  }
  // # 领头：数字 + 后随字面量前缀（截到下个 # 或 12 字符，转义正则元字符避免非法正则）
  const after = text.slice(hashAt + 1)
  const literal = after
    .split('#')[0]
    .slice(0, 12)
    .toLowerCase()
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return { text, gte, token: `${num}${literal}`, collisions: base.collisions }
}

/** 编译一个条件组为搜索片段（含引号规则：多词缀/含空格加引号；exclude 的 ! 恒在引号内首位） */
export function compileGroup(group: ConditionGroup, corpus: Corpus, roundTo10 = false): CompiledGroup {
  const details = group.affixes.map((a) => compileAffix(a, corpus, roundTo10))
  const tokens = details.filter((d) => d.token).map((d) => d.token!)
  if (tokens.length === 0) return { id: group.id, mode: group.mode, fragment: null, details }
  const joined = tokens.join('|')
  let fragment: string
  if (group.mode === 'exclude') {
    // "!a|b" 语义 非(a或b)；! 必须与内容同引号才作用于整个 alternation
    fragment = `"!${joined}"`
  } else {
    fragment = /\s/.test(joined) || tokens.length > 1 ? `"${joined}"` : joined
  }
  return { id: group.id, mode: group.mode, fragment, details }
}

/** 编译全部条件组：产出搜索片段列表（保持组序）+ 每组明细 */
export function compileGroups(
  groups: ConditionGroup[],
  corpus: Corpus,
  roundTo10 = false
): { fragments: string[]; compiled: CompiledGroup[] } {
  const compiled = groups.map((g) => compileGroup(g, corpus, roundTo10))
  return { fragments: compiled.filter((c) => c.fragment).map((c) => c.fragment!), compiled }
}

function parseStructuralFragment(raw: string): { mode: 'include' | 'exclude'; regex: RegExp } | null {
  const trimmed = raw.trim().replace(/^"(.*)"$/, '$1')
  if (!trimmed) return null
  const exclude = trimmed.startsWith('!')
  const body = exclude ? trimmed.slice(1) : trimmed
  if (!body) return null
  try {
    return { mode: exclude ? 'exclude' : 'include', regex: new RegExp(body, 'i') }
  } catch {
    return null
  }
}

/**
 * 条件组预览（支持同时纳入结构化片段 structuralFragments，避免只测词缀不测阶级/腐化/类别等条件）。
 */
export function previewCompiledGroups(
  itemText: string,
  compiledGroups: CompiledGroup[],
  structuralFragments: string[] = []
): { lines: { text: string; hit: boolean; excluded: boolean }[]; includeHit: number; includeTotal: number; excluded: boolean } {
  const structural = structuralFragments
    .map(parseStructuralFragment)
    .filter((x): x is { mode: 'include' | 'exclude'; regex: RegExp } => !!x)
    .map((x) => ({ mode: x.mode, regexes: [x.regex] }))

  const compiled = [
    ...structural,
    ...compiledGroups.map((g) => ({
      mode: g.mode,
      regexes: g.details
        .map((d) => d.token)
        .filter((t): t is string => !!t)
        .map((t) => {
          try {
            return new RegExp(t, 'i')
          } catch {
            return null
          }
        })
        .filter((r): r is RegExp => !!r)
    }))
  ]
  const lines = itemText
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((text) => {
      const hit = compiled.some((g) => g.mode === 'include' && g.regexes.some((r) => r.test(text)))
      const excluded = compiled.some((g) => g.mode === 'exclude' && g.regexes.some((r) => r.test(text)))
      return { text, hit, excluded }
    })
  const includeGroups = compiled.filter((g) => g.mode === 'include' && g.regexes.length > 0)
  const includeHit = includeGroups.filter((g) =>
    lines.some((l) => g.regexes.some((r) => r.test(l.text)))
  ).length
  const excluded = lines.some((l) => l.excluded)
  return { lines, includeHit, includeTotal: includeGroups.length, excluded }
}

/**
 * 条件组预览：物品文本逐行按组验证（include 组=组内任一片段命中任意行；exclude 组=命中即淘汰）。
 * 片段含数字正则，须按正则匹配（大小写不敏感，与游戏一致）。
 */
export function previewGroups(
  itemText: string,
  groups: ConditionGroup[],
  corpus: Corpus,
  roundTo10 = false
): { lines: { text: string; hit: boolean; excluded: boolean }[]; includeHit: number; includeTotal: number; excluded: boolean } {
  return previewCompiledGroups(itemText, compileGroups(groups, corpus, roundTo10).compiled)
}
