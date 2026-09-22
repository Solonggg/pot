/**
 * 构建期词缀预翻译（ESM）——从 renderer src/modifier/craft.ts 的分桶优化版
 * translateCraftText 移植（含 wordBucket/signBucket/numBucket、templateStartRegex、
 * fillTemplate、stripLocal、valuePattern）。模板源为构造时传入的模板数组
 * （Schema v3：build-craft 由 stat_base 布尔列按固定块序 statStreamSql 重组出
 * 全量 [text_en, text_tw, text_cn] 序列，翻译零漂移由金标核验）。
 *
 * 对每条 craft 词缀 text_en 产出 text_cn/text_tw；不可译（无任何模板命中）返回 null → 落库 NULL。
 * 与运行时实现逐字对齐（金标等价测试保证 0 差异）。
 * author: wangjie
 */

const stripLocal = (s) => s.replace(/\s*[(（](?:Local|部分)[)）]$/, '')
// 数值捕获：支持整数与小数（含小数区间），如 (9—9.9)% —— 设计 §21 修复
// 原 `\d+(?:[–—-]\d+)?` 不认小数，导致 Leech 系（Leeches (9—9.9)% …）失配。
const valuePattern = String.raw`([+-]?\(?\d+(?:\.\d+)?(?:[–—-]\d+(?:\.\d+)?)?\)?)`

/**
 * 构造翻译器。templates: 数组 of [textEn, textTw, textCn]（en 必填，tw/cn 至少一有）。
 * 返回 translate(line, lang) —— lang ∈ {'cn','tw'}，无命中返回 null。
 */
export function createTranslator(templates) {
  // 过滤 + 按 en 长度降序（长模板优先，避免短模板抢占）
  const statTemplates = templates
    .filter((r) => r[0] && (r[1] || r[2]))
    .sort((a, b) => b[0].length - a[0].length)

  // 分桶加速（与运行时同构）：按模板首字符归桶。
  const wordBucket = new Map()
  const signBucket = []
  const numBucket = []
  for (const r of statTemplates) {
    const s = stripLocal(r[0])
    const m = /^[A-Za-z]+/.exec(s)
    if (m) {
      const key = m[0]
      const b = wordBucket.get(key)
      if (b) b.push(r); else wordBucket.set(key, [r])
      continue
    }
    const c0 = s[0]
    if (c0 === '+' || c0 === '-') signBucket.push(r); else numBucket.push(r)
  }
  // 归并 sign+num 两桶保持全局 en 长度降序
  const signPlusNum = []
  {
    let i = 0, j = 0
    while (i < signBucket.length && j < numBucket.length) {
      if (signBucket[i][0].length >= numBucket[j][0].length) signPlusNum.push(signBucket[i++])
      else signPlusNum.push(numBucket[j++])
    }
    while (i < signBucket.length) signPlusNum.push(signBucket[i++])
    while (j < numBucket.length) signPlusNum.push(numBucket[j++])
  }
  const EMPTY_CANDIDATES = []
  const templateStartRegexCache = new Map()
  const cache = new Map()

  function templateStartRegex(templateEn) {
    const cached = templateStartRegexCache.get(templateEn)
    if (cached) return cached
    const escaped = stripLocal(templateEn).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(`^${escaped.replace(/#/g, valuePattern)}`)
    templateStartRegexCache.set(templateEn, regex)
    return regex
  }

  function fillTemplate(template, captures) {
    const slots = (template.match(/#/g) ?? []).length
    if (slots !== captures.length) return null
    let i = 0
    return template.replace(/#/g, () => captures[i++] ?? '#')
  }

  /** line 英文文本 → lang 翻译；无任何模板命中返回 null */
  function translate(line, lang) {
    if (lang === 'en') return line
    const cacheKey = `${lang}|${line}`
    if (cache.has(cacheKey)) return cache.get(cacheKey) ?? null
    let pos = 0
    const out = []
    let translated = false

    while (pos < line.length) {
      let hit = null
      const ch = line.charCodeAt(pos)
      const isLetter = (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122)
      let candidates
      if (isLetter) {
        const km = /^[A-Za-z]+/.exec(line.slice(pos))
        candidates = wordBucket.get(km[0]) ?? []
      } else if (ch === 43 || ch === 45) {
        candidates = signPlusNum
      } else if ((ch >= 48 && ch <= 57) || ch === 40) {
        candidates = numBucket
      } else candidates = EMPTY_CANDIDATES
      const rest = line.slice(pos)
      for (const row of candidates) {
        // row: [en, tw, cn]；tw 取 row[1]，cn 缺失回退 tw（与运行时一致）
        const target = stripLocal((lang === 'tw' ? row[1] : (row[2] ?? row[1])) ?? '')
        if (!target) continue
        const match = templateStartRegex(row[0]).exec(rest)
        if (!match) continue
        const text = fillTemplate(target, match.slice(1))
        if (!text) continue
        hit = { text, length: match[0].length }
        break
      }

      if (hit) {
        out.push(hit.text)
        pos += hit.length
        translated = true
        continue
      }

      out.push(line[pos])
      pos += 1
    }

    const result = translated ? out.join('') : null
    cache.set(cacheKey, result)
    return result
  }

  return translate
}
