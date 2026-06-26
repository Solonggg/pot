/**
 * 做装词缀库构建管线：poe2db 各基底类别页 → 词缀池（normal）→ 推导 tier → craft.json
 * 每条 normal 词缀含 Name / str(文本+数值区间) / Level(ilvl) / ModFamilyList(互斥家族)
 * / ModGenerationTypeID(1前缀/2后缀) / DropChance(spawn 权重)；tier = 同 family 按 ilvl 降序序号。
 * 英文模板回查 resources/lexicon.json 关联 stat id，运行时由 id 取 cn/tw（craft.json 不冗余三语）。
 * 用法：node pipeline/build-craft/index.mjs [类别名…]（省略=全量；如 Bows Wands 仅跑子集验证）
 * author: wangjie
 */
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const CACHE_DIR = resolve(ROOT, 'pipeline/build-craft/cache')
const OUT_JSON = resolve(ROOT, 'src/renderer/src/assets/craft.json')
const OUT_RES = resolve(ROOT, 'resources/craft.json')
const REPORT = resolve(ROOT, 'pipeline/build-craft/report.json')
const POE2DB = 'https://poe2db.tw/us'

/**
 * 基础类别页名：武器类单页即 ItemClass 页含词缀池；护甲/盾等聚合页无池，
 * 自动回退抓属性变体页（_str/_dex/_int/...），按 ItemClassesCode 聚合去重。
 */
const BASES = [
  'Wands', 'Bows', 'Crossbows', 'Quarterstaves', 'Staves', 'One_Hand_Maces', 'Two_Hand_Maces',
  'Sceptres', 'Spears', 'Daggers', 'Claws', 'One_Hand_Swords', 'Two_Hand_Swords', 'One_Hand_Axes', 'Two_Hand_Axes',
  'Bucklers', 'Quivers', 'Foci', 'Shields',
  'Helmets', 'Body_Armours', 'Gloves', 'Boots',
  'Amulets', 'Rings', 'Belts',
  'Life_Flasks', 'Mana_Flasks', 'Charms', 'Relics', 'Talismans',
  // 珠宝词缀在具体基底页（同 ItemClass=Jewel，聚合去重）
  'Emerald', 'Sapphire', 'Ruby', 'Diamond', 'Time-Lost_Emerald', 'Time-Lost_Sapphire', 'Time-Lost_Ruby', 'Time-Lost_Diamond'
]
/** 属性变体后缀（基础页无词缀池时尝试，覆盖 str/dex/int 单双属性护甲） */
const VARIANTS = ['', '_str', '_dex', '_int', '_str_dex', '_str_int', '_dex_int']

/** ItemClassesCode → [简中, 繁中]（缺失回退英文 cls 原文，不丢数据） */
const CLASS_LABELS = {
  Wand: ['法杖', '法杖'], Bow: ['弓', '弓'], Crossbow: ['弩', '弩'],
  Warstaff: ['长棍', '長棍'], Staff: ['长杖', '長杖'],
  'One Hand Mace': ['单手锤', '單手錘'], 'Two Hand Mace': ['双手锤', '雙手錘'],
  'One Hand Sword': ['单手剑', '單手劍'], 'Two Hand Sword': ['双手剑', '雙手劍'],
  'One Hand Axe': ['单手斧', '單手斧'], 'Two Hand Axe': ['双手斧', '雙手斧'],
  Dagger: ['匕首', '匕首'], Claw: ['爪', '爪'],
  Sceptre: ['权杖', '權杖'], Spear: ['长矛', '長矛'],
  Buckler: ['小圆盾', '小圓盾'], Quiver: ['箭袋', '箭袋'], Focus: ['法器', '法器'], Shield: ['盾', '盾'],
  Helmet: ['头部', '頭部'], 'Body Armour': ['胸甲', '胸甲'], Gloves: ['手套', '手套'], Boots: ['鞋子', '鞋子'],
  Amulet: ['项链', '項鍊'], Ring: ['戒指', '戒指'], Belt: ['腰带', '腰帶'],
  LifeFlask: ['生命药剂', '生命藥劑'], ManaFlask: ['魔力药剂', '魔力藥劑'],
  UtilityFlask: ['护符', '護符'], Jewel: ['珠宝', '珠寶'],
  SanctumSpecialRelic: ['圣物', '聖物'], Talisman: ['护身符', '護身符']
}

const want = process.argv.slice(2)
const targets = want.length ? BASES.filter((b) => want.includes(b)) : BASES

mkdirSync(CACHE_DIR, { recursive: true })

async function fetchPage(page) {
  const cache = resolve(CACHE_DIR, `${page}.html`)
  if (existsSync(cache)) return readFileSync(cache, 'utf8')
  for (let attempt = 1; attempt <= 4; attempt++) {
    await new Promise((r) => setTimeout(r, 500 * attempt)) // 礼貌限速 + 退避
    const res = await fetch(`${POE2DB}/${page}`, { headers: { 'User-Agent': 'Mozilla/5.0' } })
    if (res.status === 404) return null
    if (res.ok) {
      const html = await res.text()
      writeFileSync(cache, html)
      return html
    }
    console.warn(`  ${page} HTTP ${res.status}，重试 ${attempt}/4`)
  }
  return null
}

/** 从 start 处的 '[' 起做方括号状态机匹配，返回完整数组源串（正确跳过字符串内括号） */
function extractArray(s, start) {
  const j = s.indexOf('[', start)
  let depth = 0, instr = false, esc = false
  for (let p = j; p < s.length; p++) {
    const c = s[p]
    if (esc) { esc = false; continue }
    if (c === '\\') { esc = true; continue }
    if (c === '"') { instr = !instr; continue }
    if (instr) continue
    if (c === '[') depth++
    else if (c === ']') { if (--depth === 0) return s.slice(j, p + 1) }
  }
  return null
}

/** 提取页面内所有 normal 词缀池块，每块带其最近的 ItemClassesCode */
function extractBlocks(html) {
  const blocks = []
  const seen = new Set()
  let idx = 0
  for (;;) {
    const nk = html.indexOf('"normal":[{', idx)
    if (nk < 0) break
    idx = nk + 9
    if (seen.has(nk)) continue
    seen.add(nk)
    const arr = extractArray(html, nk)
    if (!arr) continue
    let mods
    try { mods = JSON.parse(arr) } catch { continue }
    if (!mods.length || !mods[0].ModGenerationTypeID) continue
    // ItemClassesCode 可能在 normal 池之前（武器/护甲）或之后（药剂/护符/圣物）：全页取距池最近者
    let cls = '', best = Infinity
    for (const m of html.matchAll(/"ItemClassesCode":"([^"]*)"/g)) {
      const d = Math.abs(m.index - nk)
      if (d < best) { best = d; cls = m[1] }
    }
    blocks.push({ cls, mods })
  }
  return blocks
}

/** HTML 词缀文本 → 纯文本（保留数值区间，去标签与实体） */
function cleanStr(s) {
  return s
    .replace(/<span class="ndash">—<\/span>/g, '—')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ').trim()
}

/** 关联键：仅留小写字母与空格（消去数值/符号/#），en 模板与 poe2db 文本对齐 */
function normKey(s) {
  return s.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()
}

// ---- lexicon 英文模板 → stat id（关联三语） ----
const lexicon = JSON.parse(readFileSync(resolve(ROOT, 'resources/lexicon.json'), 'utf8'))
const enToStat = new Map()
for (const r of lexicon.stats) {
  const k = normKey(r[2])
  if (k && !enToStat.has(k)) enToStat.set(k, r[0]) // r[0]=stat id
}

console.log('== 做装词缀库构建 ==')
const version = `poe2-craft-${new Date().toISOString().slice(0, 10)}`
const report = { version, builtAt: new Date().toISOString(), classes: {}, unmappedClasses: [], statLinked: 0, statTotal: 0 }

// ---- 1. 抓取 + 按 ItemClassesCode 聚合原始词缀（跨属性变体页合并）----
/** cls -> Map(dedupKey -> 词缀)；同词缀多变体取较大权重（代表最易出现的基底） */
const byClass = new Map()
for (const base of targets) {
  let pages = ['']
  const first = await fetchPage(base)
  const firstBlocks = first ? extractBlocks(first) : []
  // 聚合页（无池）回退抓属性变体；单页有池则只用该页
  if (!firstBlocks.length) pages = VARIANTS.filter((v) => v)
  process.stdout.write(`抓取 ${base}${pages.length > 1 ? '（属性变体）' : ''} ... `)
  let hit = 0
  for (const v of pages) {
    const html = v === '' ? first : await fetchPage(base + v)
    const blocks = v === '' ? firstBlocks : html ? extractBlocks(html) : []
    for (const { cls, mods } of blocks) {
      if (!cls) continue
      if (!byClass.has(cls)) byClass.set(cls, new Map())
      const bag = byClass.get(cls)
      for (const m of mods) {
        const gen = m.ModGenerationTypeID
        if (gen !== '1' && gen !== '2') continue
        const fam = (m.ModFamilyList || []).join('+') || m.Name
        const ilvl = Number(m.Level) || 1
        const weight = Number(m.DropChance) || 0
        const dk = `${gen}|${fam}|${m.Name}|${ilvl}`
        const prev = bag.get(dk)
        if (prev) { if (weight > prev.weight) prev.weight = weight; continue }
        bag.set(dk, { gen, fam, name: m.Name, ilvl, weight, textEn: cleanStr(m.str || '') })
      }
      hit++
    }
  }
  console.log(hit ? `OK (${hit} 块)` : '无词缀池')
}

// ---- 2. 每类别：tier 推导（同 gen+family 按 ilvl 降序）+ 三语关联 + 落紧凑数组 ----
const classes = {}
for (const [cls, bag] of byClass) {
  const rows = [...bag.values()]
  const fams = new Map()
  for (const r of rows) {
    const key = `${r.gen}|${r.fam}`
    if (!fams.has(key)) fams.set(key, [])
    fams.get(key).push(r)
  }
  for (const lst of fams.values()) {
    lst.sort((a, b) => b.ilvl - a.ilvl || b.weight - a.weight)
    lst.forEach((r, i) => (r.tier = i + 1))
  }
  const prefix = [], suffix = []
  for (const r of rows) {
    const statId = enToStat.get(normKey(r.textEn)) ?? null
    // 紧凑行：[family, name, tier, ilvl, weight, textEn, statId]
    ;(r.gen === '1' ? prefix : suffix).push([r.fam, r.name, r.tier, r.ilvl, r.weight, r.textEn, statId])
    report.statTotal++
    if (statId) report.statLinked++
  }
  const order = (a, b) => a[0].localeCompare(b[0]) || a[2] - b[2]
  prefix.sort(order); suffix.sort(order)
  const label = CLASS_LABELS[cls]
  if (!label) report.unmappedClasses.push(cls)
  classes[cls] = { label: { en: cls, cn: label?.[0] ?? cls, tw: label?.[1] ?? cls }, prefix, suffix }
  report.classes[cls] = { prefix: prefix.length, suffix: suffix.length }
}

const craft = { version, builtAt: report.builtAt, classes }
const str = JSON.stringify(craft)
writeFileSync(OUT_JSON, str)
writeFileSync(OUT_RES, str)
writeFileSync(REPORT, JSON.stringify(report, null, 2))

const linkPct = report.statTotal ? ((report.statLinked / report.statTotal) * 100).toFixed(1) : '0'
console.log(`
== 构建完成 ==
类别:     ${Object.keys(classes).length} 个
词缀总数: ${report.statTotal}，关联 lexicon 三语 ${report.statLinked}（${linkPct}%）
产物:     ${OUT_JSON}
报告:     ${REPORT}
`)
