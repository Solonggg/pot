/**
 * 从桌面三语文案表抽取 iOS 用到的 key，合并手机独有文案 ios/Resources/strings.extra.json，
 * 生成 ios/Resources/strings.json（{ cn, tw, en }，键排序）。任一语言缺文案即报错退出。
 * 用法：npm run export:ios-strings
 * author: wangjie
 */
import { readFileSync, writeFileSync } from 'node:fs'

const LOCALES = new URL('../src/renderer/src/i18n/locales/', import.meta.url)
const RES = new URL('../../ios/Resources/', import.meta.url)
const LANGS = ['cn', 'tw', 'en']

// 以 . 结尾的按前缀匹配，其余按整个 key 匹配
const KEEP = [
  'prices.', 'builds.', 'mods.', 'craftGroup.', 'items.', 'time.',
  'view.prices.title', 'view.builds.title', 'view.mods.title', 'view.craftsim.title', 'view.items.title', 'view.settings.title', 'app.league',
  'settings.lang.uiLang', 'settings.game.defaultLeague',
  'settings.prices.', 'settings.app.', 'settings.sync.', 'settings.system.'
]
const keep = (k) => KEEP.some((p) => (p.endsWith('.') ? k.startsWith(p) : k === p))

const fail = (msg) => {
  console.error(`export-ios-strings: ${msg}`)
  process.exit(1)
}

// 逐行读 'key': '值' 或 'key': "值"；认不出的行直接报错，避免漏条
function parse(lang) {
  const out = {}
  readFileSync(new URL(`${lang}.ts`, LOCALES), 'utf8').split('\n').forEach((line, i) => {
    const s = line.trim()
    if (!s || /^(\/\/|\/\*|\*|}|const |export )/.test(s)) return
    const m = s.match(/^'((?:[^'\\]|\\.)*)':\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"),?$/)
    if (!m) fail(`${lang}.ts 第 ${i + 1} 行无法解析：${s}`)
    out[m[1]] = Function(`return ${m[2]}`)()
  })
  return out
}

const src = Object.fromEntries(LANGS.map((l) => [l, parse(l)]))
const keys = Object.keys(src.cn).filter(keep)
const extra = JSON.parse(readFileSync(new URL('strings.extra.json', RES), 'utf8'))

const out = {}
const missing = []
for (const l of LANGS) {
  const d = {}
  for (const k of keys) d[k] = src[l][k]
  for (const [k, v] of Object.entries(extra)) d[k] = v[l]
  const sorted = Object.keys(d).sort()
  missing.push(...sorted.filter((k) => !d[k]).map((k) => `${l} ${k}`))
  out[l] = Object.fromEntries(sorted.map((k) => [k, d[k]]))
}
if (missing.length) fail(`以下文案缺失（ios.* 在 strings.extra.json，其余在 locales/<语言>.ts）：\n  ${missing.join('\n  ')}`)

writeFileSync(new URL('strings.json', RES), JSON.stringify(out, null, 1) + '\n')
console.log(`strings.json 写入：${LANGS.map((l) => `${l} ${Object.keys(out[l]).length}`).join('，')}`)
