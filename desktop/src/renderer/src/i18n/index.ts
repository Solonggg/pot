/**
 * 轻量 i18n：一语言一文件（locales/<lang>.ts），按显示语言取文案。
 * 新增语言：加 locales/<lang>.ts + 在 LOCALES 登记，并在 App 的 LANGS 加按钮。
 * author: wangjie
 */
import { useAppStore } from '../store'
import type { DisplayLang } from '../modifier/match'
import cn from './locales/cn'
import tw from './locales/tw'
import en from './locales/en'

const LOCALES: Record<DisplayLang, Record<string, string>> = { cn, tw, en }

type Vars = Record<string, string | number>

function interpolate(s: string, vars?: Vars): string {
  if (!vars) return s
  return s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`))
}

/** 纯函数取文案（工具函数或已持有 lang 处用）；缺失回退简中、再回退 key 本身 */
export function t(key: string, lang: DisplayLang, vars?: Vars): string {
  return interpolate(LOCALES[lang]?.[key] ?? cn[key] ?? key, vars)
}

/** 组件内用：返回绑定当前显示语言的取词函数 */
export function useT(): (key: string, vars?: Vars) => string {
  const lang = useAppStore((s) => s.lang)
  return (key, vars) => t(key, lang, vars)
}
