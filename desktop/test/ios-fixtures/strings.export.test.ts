/**
 * iOS 比对样例 strings.json（T1 interpolate、S1 pick）。
 * interpolate：手机白名单内全部带占位的桌面文案 × 三语（变量齐全）+ 缺变量 + 手机独有文案 + 边界；
 * pick：词缀基底三语名、官方分组名、通货名（含 NULL 列）× 三语 + 空值边界。
 * author: wangjie
 */
import { describe, it } from 'vitest'
import cn from '@/i18n/locales/cn'
import tw from '@/i18n/locales/tw'
import en from '@/i18n/locales/en'
import { pick } from '@/modifier/labels'
import { getGameData } from '../helpers/game-data'
import { EXPORT, privateFns, writeFixture, type Case } from './fixture'

type Vars = Record<string, string | number>

/** 手机端文案白名单（design 第 9 节） */
const PREFIXES = ['prices.', 'mods.', 'craftGroup.', 'items.', 'time.', 'settings.prices.', 'settings.app.', 'settings.sync.', 'settings.system.']
const KEYS = ['view.prices.title', 'view.mods.title', 'view.items.title', 'view.settings.title', 'app.league', 'settings.lang.uiLang', 'settings.game.defaultLeague']
const NUMERIC = new Set(['n', 'shown', 'total', 'done', 'min', 'max', 'count'])

/** 手机独有文案（调研稿 5.2 简中原文）：strings.extra.json 与本导出并行产出，这里直接写原文 */
const IOS_EXTRA: [string, string][] = [
  ['ios.offline.cachedAt', '离线 · 显示 {time} 的缓存'],
  ['ios.prices.syncProgress', '同步中 {done}/{total}'],
  ['ios.mods.ilvlRange', '物品等级 {min}~{max}'],
  ['ios.settings.data.builtAt', '{date} 构建']
]

const varsOf = (s: string): Vars =>
  Object.fromEntries([...s.matchAll(/\{(\w+)\}/g)].map(([, k]) => [k, NUMERIC.has(k) ? 12 : `〈${k}〉`]))

describe.runIf(EXPORT)('iOS 比对样例 strings', () => {
  it('导出 strings.json', async () => {
    const { interpolate } = await privateFns<{ interpolate: (s: string, vars?: Vars) => string }>('renderer/src/i18n/index.ts', ['interpolate'])
    const cases: Case[] = []
    const addI = (name: string, template: string, vars?: Vars): void => {
      cases.push({ name: `interpolate ${name}`, input: { template, vars }, output: interpolate(template, vars) })
    }
    const inList = (k: string): boolean => KEYS.includes(k) || PREFIXES.some((p) => k.startsWith(p))
    for (const [lang, table] of [['cn', cn], ['tw', tw], ['en', en]] as const)
      for (const [k, v] of Object.entries(table as Record<string, string>))
        if (inList(k) && v.includes('{')) addI(`${lang} ${k}`, v, varsOf(v))
    for (const [k, v] of IOS_EXTRA) addI(`cn ${k}`, v, varsOf(v))

    addI('缺变量保留占位', '{n} 项 · 上次 {time}', { n: 3 })
    addI('无变量参数原样返回', '{n} 分钟前')
    addI('空变量表', '{n} 分钟前', {})
    addI('同一占位出现两次', '{n}/{n}', { n: 7 })
    addI('数值 0', '{n} 项', { n: 0 })
    addI('小数', '{n} 小时', { n: 1.5 })
    addI('负数', '{n}', { n: -2 })
    addI('空串变量', '[{s}]', { s: '' })
    addI('变量值含占位不再展开', '{a}', { a: '{b}', b: 'x' })
    addI('多余变量忽略', 'abc', { n: 1 })
    addI('空花括号不替换', '{}', { n: 1 })
    addI('非单词字符不替换', '{a-b} {a b}', { 'a-b': 1 })
    addI('嵌套花括号', '{{n}}', { n: 5 })
    addI('下划线与数字名', '{a_1}{2}', { a_1: 'x', 2: 'y' })
    addI('未闭合', '{n', { n: 1 })

    const { craft, modifier } = await getGameData()
    const addP = (name: string, e: string | null, t: string | null, c: string | null): void => {
      for (const lang of ['cn', 'tw', 'en'] as const)
        cases.push({ name: `pick ${lang} ${name}`, input: { lang, en: e, tw: t, cn: c }, output: pick(lang, e, t, c) })
    }
    for (const c of craft.classes) addP(`基底 ${c.code}`, c.label.en, c.label.tw, c.label.cn)
    for (const g of modifier.statGroups) addP(`分组 ${g.id}`, g.en, g.tw, g.cn)
    const nullCur = modifier.currencies.filter((c) => c.tw == null || c.cn == null).slice(0, 10)
    for (const c of [...modifier.currencies.slice(0, 10), ...nullCur]) addP(`通货 ${c.id}`, c.en, c.tw, c.cn)
    addP('全 null', null, null, null)
    addP('只有 en', 'A', null, null)
    addP('只有 tw', null, '乙', null)
    addP('只有 cn', null, null, '丙')
    addP('cn 空串回退', 'A', '乙', '')
    addP('tw 空串回退', 'A', '', '丙')
    addP('en 空串不再回退', '', '乙', '丙')
    addP('en null 回退 tw', null, '乙', '丙')
    writeFixture('strings', cases)
  })
})
