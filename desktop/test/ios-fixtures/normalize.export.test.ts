/**
 * iOS 比对样例 normalize.json（P17）：normalize / normalizeForMatch。
 * 输入：词缀库 normal 池三语文本按出现序等距取样 + 含少见符号的文本 + 手工边界串。
 * author: wangjie
 */
import { describe, it } from 'vitest'
import { normalize, normalizeForMatch } from '@shared/modifier/normalize'
import { getGameData } from '../helpers/game-data'
import { EXPORT, writeFixture, type Case } from './fixture'

const PER_LANG = 60
const RARE = ['，', '.', '[', '、', ',', "'", '-', '．']

const EDGE: [string, string][] = [
  ['空串', ''],
  ['只有空格', '   '],
  ['全角空格', '最大生命　+10'],
  ['制表换行', '\tLife\n+10\r'],
  ['不换行空格', 'Life +10'],
  ['全角宽空格 U+2003', 'Life +10'],
  ['BOM U+FEFF', '﻿Life'],
  ['零宽空格 U+200B 不算空白', 'Li​fe'],
  ['全角字母数字', 'ＡＢＣｘｙｚ０１２３'],
  ['全角标点', '（＋１０％）：，。！？'],
  ['全角区间两端', '！～'],
  ['全角区间外 U+FF5F', '｟'],
  ['半角片假名不转换', 'ｱｲｳ'],
  ['大写', 'Adds (27—32) To PHYSICAL Damage'],
  ['三种横线', 'a-b–c—d'],
  ['只有符号走回退', '#%+-'],
  ['符号加空格走回退', ' # % '],
  ['只有数字走回退', '123'],
  ['引号', `"quoted" 'single'`],
  ['阿拉伯文数字不算 \\d', 'x٣y'],
  ['土耳其大写 İ', 'İstanbul'],
  ['德文 ß', 'Straße'],
  ['表情符号', 'Life❤️🔥'],
  ['中文冒号与英文冒号', '需求：等级:10'],
  ['全角百分号转半角后剥离', '增加１０％伤害']
]

describe.runIf(EXPORT)('iOS 比对样例 normalize', () => {
  it('导出 normalize.json', async () => {
    const { craft } = await getGameData()
    const texts = { en: [] as string[], cn: [] as string[], tw: [] as string[] }
    const seen = new Set<string>()
    for (const c of craft.classes)
      for (const m of [...c.prefix, ...c.suffix])
        for (const [lang, s] of [['en', m.textEn], ['cn', m.textCn], ['tw', m.textTw]] as const)
          if (s && !seen.has(lang + s)) {
            seen.add(lang + s)
            texts[lang].push(s)
          }

    const cases: Case[] = []
    const add = (name: string, s: string): void => {
      cases.push({ name, input: s, output: { normalize: normalize(s), normalizeForMatch: normalizeForMatch(s) } })
    }
    for (const lang of ['en', 'cn', 'tw'] as const) {
      const list = texts[lang]
      const step = Math.floor(list.length / PER_LANG)
      for (let i = 0; i < PER_LANG; i++) add(`normalize 词缀 ${lang} #${i * step}`, list[i * step])
      for (const ch of RARE)
        list.filter((s) => s.includes(ch)).slice(0, 2).forEach((s, i) => add(`normalize 词缀 ${lang} 含「${ch}」${i + 1}`, s))
    }
    for (const [name, s] of EDGE) add(`normalize 边界 ${name}`, s)
    writeFixture('normalize', cases)
  })
})
