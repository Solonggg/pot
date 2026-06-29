/**
 * 从 cn.ts 生成/更新 tw.ts 繁中文案（OpenCC 直译初稿）。
 * tw.ts 是独立静态文本：已存在的值（手工校准）保留，仅为新增 key 补译，运行时不再依赖 OpenCC。
 * 用法：node pipeline/build-i18n-tw.mjs
 * author: wangjie
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import * as OpenCC from 'opencc-js'

const CN = 'src/renderer/src/i18n/locales/cn.ts'
const TW = 'src/renderer/src/i18n/locales/tw.ts'

const convert = (OpenCC.Converter ?? OpenCC.default.Converter)({ from: 'cn', to: 'tw' })

/**
 * 逐行抽出 'key': 'value' 文案。相比旧的全局 matchAll：
 *  - 不会跨行误匹配（旧正则会把头部注释块 + const 行匹配成一个垃圾 key，并截断首个真实 key）；
 *  - 对无法识别的文案行直接抛错，杜绝「不匹配就静默丢条」导致漏译。
 * 跳过注释 / 空行 / 大括号 / const|export 声明行；其余行必须是合法的 'key': 'value'。
 */
const parsePairs = (src) => {
  const out = {}
  src.split('\n').forEach((line, i) => {
    const t = line.trim()
    if (!t || t.startsWith('//') || t.startsWith('/*') || t.startsWith('*') || t === '}' || t.startsWith('const ') || t.startsWith('export ')) return
    const m = t.match(/^'((?:[^'\\]|\\.)*)':\s*'((?:[^'\\]|\\.)*)',?$/)
    if (!m) throw new Error(`build-i18n-tw: 第 ${i + 1} 行无法解析为 'key': 'value'，请检查文案格式：\n  ${line}`)
    out[m[1]] = m[2]
  })
  return out
}

const cn = parsePairs(readFileSync(CN, 'utf8'))
// 仅当 tw.ts 已是静态表时其值才有意义；动态旧版解析出的垃圾 key 不在 cn 中、自然忽略
const existing = existsSync(TW) ? parsePairs(readFileSync(TW, 'utf8')) : {}

const lines = Object.entries(cn).map(([k, v]) => `  '${k}': '${existing[k] ?? convert(v)}'`)
const out = `/**
 * 繁中文案（key 与 cn.ts 一致），独立静态维护。
 * 初稿由 pipeline/build-i18n-tw.mjs 经 OpenCC 直译生成；之后可在本文件直接手工校准（重跑脚本会保留已有值）。
 * author: wangjie
 */
const tw: Record<string, string> = {
${lines.join(',\n')}
}

export default tw
`
writeFileSync(TW, out)
console.log(`tw.ts 写入 ${lines.length} 条`)
