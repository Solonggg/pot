/**
 * 做装词缀库抓取 + 解析 + 聚合（poe2db 各基底类别页）——纯逻辑层，无 node:sqlite / 固定磁盘缓存依赖，
 * 供构建管线（node，pipeline/build-craft/index.mjs）与运行时应用内同步（Electron 主进程，datasync craft 域）
 * 共用同一实现（照 build-modifier 的 modifier-fetch/modifier-transform 抽取先例）。
 *
 * 页抓取（fetchPage）与英文模板→stat id 解析（statId）由调用方注入：
 *   - 管线：fetchPage 走 pipeline/build-craft/cache 磁盘缓存；statId 读打包 game.db 的 stat 流；
 *   - 运行时：fetchPage 走 userData 缓存（或直连）；statId 读当前生效库的 stat 流。
 * 由此保证两条构建流的抓取/解析/tier 推导/关联零漂移。
 * author: wangjie
 */
import { CLASS_LABELS, normWeightKey, numUpperBound } from '../build-craft/write-db.mjs'

/**
 * 基础类别页名：武器类单页即 ItemClass 页含词缀池；护甲/盾等聚合页无池，
 * 自动回退抓属性变体页（_str/_dex/_int/...），按 ItemClassesCode 聚合去重。
 */
export const BASES = [
  'Wands', 'Bows', 'Crossbows', 'Quarterstaves', 'Staves', 'One_Hand_Maces', 'Two_Hand_Maces',
  'Sceptres', 'Spears', 'Daggers', 'Claws', 'One_Hand_Swords', 'Two_Hand_Swords', 'One_Hand_Axes', 'Two_Hand_Axes',
  'Bucklers', 'Quivers', 'Foci', 'Tower_Shields', 'Targes', 'Crest_Shields',
  'Helmets', 'Body_Armours', 'Gloves', 'Boots',
  'Amulets', 'Rings', 'Belts',
  'Life_Flasks', 'Mana_Flasks', 'Charms', 'Talismans',
  // 珠宝 8 基底 + 遗物 7 基底：按 poe2db 索引页官方基底分列，独立类目（CLS_OVERRIDE 页面级拆分，池各不相同）
  'Emerald', 'Sapphire', 'Ruby', 'Diamond', 'Time-Lost_Emerald', 'Time-Lost_Sapphire', 'Time-Lost_Ruby', 'Time-Lost_Diamond',
  'Urn_Relic', 'Amphora_Relic', 'Vase_Relic', 'Seal_Relic', 'Coffer_Relic', 'Tapestry_Relic', 'Incense_Relic',
  // 2026-07 补全：连枷(0.3 新武器)/陷阱/换界石三档/碑牌八种
  'Flails', 'Traps',
  'Waystones_low_tier', 'Waystones_mid_tier', 'Waystones_top_tier',
  'Breach_Tablet', 'Expedition_Tablet', 'Delirium_Tablet', 'Ritual_Tablet',
  'Irradiated_Tablet', 'Overseer_Tablet', 'Abyss_Tablet', 'Temple_Tablet'
]

/**
 * slug → 强制类目代码：Waystone 三档共享 ItemClassesCode=Map、八种碑牌共享 TowerAugmentation，
 * 按 proximity 聚合会把不同池错误合并（三档换界石/八种碑牌的池各不相同），改用页面级拆分。
 * 珠宝 8 基底 / 遗物 7 基底共享 ItemClassesCode（Jewel / SanctumSpecialRelic），但各基底词缀池不同，
 * 同样按索引页基底页面级拆分为独立类目。
 */
export const CLS_OVERRIDE = {
  Waystones_low_tier: 'Waystone Low', Waystones_mid_tier: 'Waystone Mid', Waystones_top_tier: 'Waystone Top',
  Breach_Tablet: 'Breach Tablet', Expedition_Tablet: 'Expedition Tablet', Delirium_Tablet: 'Delirium Tablet',
  Ritual_Tablet: 'Ritual Tablet', Irradiated_Tablet: 'Irradiated Tablet', Overseer_Tablet: 'Overseer Tablet',
  Abyss_Tablet: 'Abyss Tablet', Temple_Tablet: 'Temple Tablet',
  Ruby: 'Ruby', Emerald: 'Emerald', Sapphire: 'Sapphire', Diamond: 'Diamond',
  'Time-Lost_Ruby': 'Time-Lost Ruby', 'Time-Lost_Emerald': 'Time-Lost Emerald',
  'Time-Lost_Sapphire': 'Time-Lost Sapphire', 'Time-Lost_Diamond': 'Time-Lost Diamond',
  Urn_Relic: 'Urn Relic', Amphora_Relic: 'Amphora Relic', Vase_Relic: 'Vase Relic', Seal_Relic: 'Seal Relic',
  Coffer_Relic: 'Coffer Relic', Tapestry_Relic: 'Tapestry Relic', Incense_Relic: 'Incense Relic'
}

/** 属性变体后缀（基础页无词缀池时尝试，覆盖 str/dex/int 单双三属性护甲；仅胸甲有全属页，其余 404 正常跳过） */
export const VARIANTS = ['', '_str', '_dex', '_int', '_str_dex', '_str_int', '_dex_int', '_str_dex_int']

/**
 * 做装途径对应的词缀池：
 * normal=基础通货RNG / desecrated=墓园 / corrupted=瓦尔（三者有 tier）
 * essence+perfect_essence=精华保证mod / socketable+bonded=符文魂晶镶嵌（无 tier）
 * 页面 config 里列出的其余池（起源之树、探险符文、液化情感、Orb of Sacrifice 等）也一并提取，只进词缀库
 */
const ALL_POOLS = ['normal', 'desecrated', 'corrupted', 'essence', 'perfect_essence', 'socketable', 'bonded']

/** 从 start 处的开括号起做括号状态机匹配，返回完整数组 / 对象源串（正确跳过字符串内括号） */
function extractArray(s, start, open = '[', close = ']') {
  const j = s.indexOf(open, start)
  let depth = 0, instr = false, esc = false
  for (let p = j; p < s.length; p++) {
    const c = s[p]
    if (esc) { esc = false; continue }
    if (c === '\\') { esc = true; continue }
    if (c === '"') { instr = !instr; continue }
    if (instr) continue
    if (c === open) depth++
    else if (c === close) { if (--depth === 0) return s.slice(j, p + 1) }
  }
  return null
}

/** 页面 config 里各词缀池的标题（去标签后的纯文本），按页面顺序；取不到返回空对象 */
export function poolTitles(html) {
  const i = html.indexOf('"config":{')
  if (i < 0) return {}
  let cfg
  try { cfg = JSON.parse(extractArray(html, i + 9, '{', '}')) } catch { return {} }
  const out = {}
  for (const [k, v] of Object.entries(cfg)) {
    const title = cleanStr(String(v?.title ?? ''))
    if (title) out[k] = title
  }
  return out
}

/** 提取页面内全部词缀池块，每块带 ItemClassesCode 与池类型 */
export function extractAllPools(html) {
  const blocks = []
  for (const key of [...ALL_POOLS, ...Object.keys(poolTitles(html)).filter((k) => !ALL_POOLS.includes(k))]) {
    let idx = 0
    for (;;) {
      // 带前引号精确匹配："essence":[{ 不会误命中 "perfect_essence":[{
      const nk = html.indexOf(`"${key}":[{`, idx)
      if (nk < 0) break
      idx = nk + key.length + 4
      const arr = extractArray(html, nk)
      if (!arr) continue
      let mods
      try { mods = JSON.parse(arr) } catch { continue }
      if (!mods.length) continue
      let cls = '', best = Infinity
      for (const m of html.matchAll(/"ItemClassesCode":"([^"]*)"/g)) {
        const d = Math.abs(m.index - nk)
        if (d < best) { best = d; cls = m[1] }
      }
      blocks.push({ cls, key, mods })
    }
  }
  return blocks
}

/** HTML 词缀文本 → 纯文本（保留数值区间，去标签与实体；一条词缀含多个效果时 <br> 转成换行） */
export function cleanStr(s) {
  return s
    .replace(/<span class="ndash">—<\/span>/g, '—')
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;|&apos;/g, "'")
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
}

/**
 * 同名英文页与本地化页（如 /cn/）按池块 + 数组下标对齐，收集「英文词缀文本 → 本地化原文」。
 * 块的池类型或条数不同整块跳过；逐条校验 Level、DropChance、ModGenerationTypeID，不一致的跳过。
 * @returns {number} 本次新收的条数
 */
export function alignPageText(usBlocks, locBlocks, into) {
  let n = 0
  usBlocks.forEach((blk, i) => {
    const loc = locBlocks[i]
    if (!loc || loc.key !== blk.key || loc.mods.length !== blk.mods.length) return
    blk.mods.forEach((m, j) => {
      const o = loc.mods[j]
      if (m.Level !== o.Level || m.DropChance !== o.DropChance || m.ModGenerationTypeID !== o.ModGenerationTypeID) return
      const en = cleanStr(m.str || '')
      const text = cleanStr(o.str || '')
      if (en && text && !into.has(en)) { into.set(en, text); n++ }
    })
  })
  return n
}

/** 关联键：仅留小写字母与空格（消去数值/符号/#），en 模板与 poe2db 文本对齐 */
export function normKey(s) {
  return s.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** 攻击武器类：攻击速度、暴击率、命中值在交易站均为武器本地 stat（Global 查不到任何武器） */
const ATTACK_WEAPON_CLASSES = new Set([
  'Bow', 'Crossbow', 'Warstaff', 'One Hand Mace', 'Two Hand Mace', 'Spear', 'Dagger', 'Claw',
  'One Hand Sword', 'Two Hand Sword', 'One Hand Axe', 'Two Hand Axe', 'Talisman', 'Flail', 'TrapTool'
])

/** 防具与副手防御类：护甲/闪避/能量护盾基础值与百分比在交易站均为 (Local) stat */
const ARMOUR_DEFENCE_CLASSES = new Set([
  'Body Armour', 'Helmet', 'Gloves', 'Boots', 'TowerShield', 'Targe', 'CrestShield', 'Buckler', 'Focus'
])

/** 盾牌类：格挡率提升在交易站为 (Local) stat */
const SHIELD_CLASSES = new Set(['TowerShield', 'Targe', 'CrestShield', 'Buckler'])

/** 法系武器与法器类：#% more Spell Damage 对应 stat_586295982（stat_2886964002 在交易站查不到） */
const CASTER_WEAPON_CLASSES = new Set(['Wand', 'Staff', 'Focus'])

/** 珠宝类：击杀回蓝对应 (Jewel) stat */
const JEWEL_CLASSES = new Set([
  'Ruby', 'Emerald', 'Sapphire', 'Diamond',
  'Time-Lost Ruby', 'Time-Lost Emerald', 'Time-Lost Sapphire', 'Time-Lost Diamond', 'Jewel'
])

/** 护符与药剂类：持续时间带 (Charm)/(Flask) 括号区分 */
const CHARM_CLASSES = new Set(['UtilityFlask', 'Charm'])
const FLASK_CLASSES = new Set(['LifeFlask', 'ManaFlask'])

/**
 * 按物品类别把全局/错域 stat id 规范化为交易站真实生效的 stat id（本地/珠宝/圣物/法系等）。
 * 纯函数，供构建管线、运行时同步与存量数据修正共用。
 */
export function canonicalCraftStatId(id, classCode) {
  if (!id || !classCode) return id
  if (classCode.endsWith('Relic')) {
    switch (id) {
      case 'explicit.stat_3523867985': return 'sanctum.stat_1016362888'
      case 'explicit.stat_3855016469': return 'sanctum.stat_2948404493'
      case 'explicit.stat_983749596': return 'sanctum.stat_1200789871'
      case 'pseudo.pseudo_increased_movement_speed':
      case 'explicit.stat_2250533757': return 'sanctum.stat_1416455556'
      default: return id
    }
  }
  if (id === 'pseudo.pseudo_increased_movement_speed') return 'explicit.stat_2250533757'
  if (ATTACK_WEAPON_CLASSES.has(classCode)) {
    switch (id) {
      case 'explicit.stat_681332047': return 'explicit.stat_210067635'   // #% increased Attack Speed (Local)
      case 'explicit.stat_803737631': return 'explicit.stat_691932474'   // # to Accuracy Rating (Local)
      case 'explicit.stat_587431675': return 'explicit.stat_2375316951'  // #% increased Critical Hit Chance (Weapon Local)
      default: break
    }
  }
  if (ARMOUR_DEFENCE_CLASSES.has(classCode)) {
    switch (id) {
      case 'explicit.stat_809229260': return 'explicit.stat_3484657501'  // # to Armour (Local)
      case 'explicit.stat_2866361420': return 'explicit.stat_1062208444' // #% increased Armour (Local)
      case 'explicit.stat_2144192055': return 'explicit.stat_53045048'   // # to Evasion Rating (Local)
      case 'explicit.stat_2106365538': return 'explicit.stat_124859000'  // #% increased Evasion Rating (Local)
      case 'explicit.stat_3489782002': return 'explicit.stat_4052037485' // # to maximum Energy Shield (Local)
      default: break
    }
  }
  if (SHIELD_CLASSES.has(classCode) && id === 'explicit.stat_4147897060') {
    return 'explicit.stat_2481353198' // #% increased Block chance (Local)
  }
  if (CASTER_WEAPON_CLASSES.has(classCode) && id === 'explicit.stat_2886964002') {
    return 'explicit.stat_586295982' // #% more Spell Damage (Wand/Staff/Focus)
  }
  if (JEWEL_CLASSES.has(classCode) && id === 'explicit.stat_1030153674') {
    return 'explicit.stat_1604736568' // Recover #% of maximum Mana on Kill (Jewel)
  }
  return id
}

/**
 * 由 statStreamSql() 行流构建按物品类别感知的英文模板 → stat id 解析器：
 *   1. 圣物类优先命中 sanctum.*；普通装备优先命中 explicit.*（避免 pseudo.* 抢占 explicit 移速）；
 *   2. 补齐护符/药剂 (Charm)/(Flask) 括号词缀；
 *   3. 按物品类别应用 canonicalCraftStatId 区分武器/防具/盾牌/法器/珠宝本地词缀。
 */
export function createCraftStatResolver(statRows) {
  const explicitByNorm = new Map()
  const sanctumByNorm = new Map()
  const fallbackByNorm = new Map()
  for (const r of statRows) {
    const id = String(r.id ?? '')
    const k = normKey(String(r.text_en ?? ''))
    if (!k || !id) continue
    if (id.startsWith('explicit.')) {
      if (!explicitByNorm.has(k)) explicitByNorm.set(k, id)
    } else if (id.startsWith('sanctum.')) {
      if (!sanctumByNorm.has(k)) sanctumByNorm.set(k, id)
    }
    if (!fallbackByNorm.has(k)) fallbackByNorm.set(k, id)
  }
  return (textEn, classCode) => {
    const k = normKey(textEn)
    if (!k) return null
    if (k === 'increased duration') {
      if (CHARM_CLASSES.has(classCode)) return 'explicit.stat_2541588185'
      if (FLASK_CLASSES.has(classCode)) return 'explicit.stat_1256719186'
    }
    let raw = null
    if (classCode?.endsWith('Relic')) raw = sanctumByNorm.get(k) ?? null
    if (!raw) raw = explicitByNorm.get(k) ?? fallbackByNorm.get(k) ?? null
    return canonicalCraftStatId(raw, classCode)
  }
}

/**
 * 抓取 targets 各类别页 → 按 ItemClassesCode × 池类型聚合 → tier 推导 + 三语 stat 关联 →
 * 产出 classes 对象（craft.json 同形状）与统计。纯聚合逻辑，网络/缓存/stat 源由调用方注入。
 *
 * @param {object} opts
 * @param {string[]} opts.targets   要抓取的类别页名（子集或 BASES 全量）
 * @param {(page:string)=>Promise<string|null>} opts.fetchPage  抓单页 HTML；404/缺页返回 null，网络失败应抛错
 * @param {(page:string)=>Promise<string|null>} [opts.fetchPageCn]  抓同名 poe2db 简中页；给了才产出 textCn
 * @param {(page:string)=>Promise<string|null>} [opts.fetchPageTw]  抓同名 poe2db 繁中页；给了才补池名繁中（每个池只抓它首次出现的那一页）
 * @param {(textEn:string)=>(string|null)} opts.statId  英文模板 → stat id（已含 normKey 处理由调用方决定）
 * @param {(info:{done:number,total:number,base:string})=>void} [opts.onPage]  每类别页完成回调（进度）
 * @param {(msg:string)=>void} [opts.log]  可选日志
 * @returns {Promise<{classes:object, classCounts:Record<string,object>, statTotal:number, statLinked:number, unmappedClasses:string[], tags:{byStat:Record<string,string[]>, byFamily:Record<string,string[]>}, weights:object, textCn:Record<string,string>, pools:{pool:string, sort:number, en:string, cn:string|null, tw:string|null}[]}>}
 */
export async function aggregateCraftClasses({ targets, fetchPage, fetchPageCn, fetchPageTw, statId, onPage, log }) {
  const noop = () => {}
  const say = log ?? noop

  // ---- 1. 抓取 + 按 ItemClassesCode × 池类型 聚合（跨属性变体页合并）----
  /** cls -> { normal/desecrated/corrupted/essence/socketable: Map(dedupKey -> raw)，extra: Map(池名 -> Map(dedupKey -> raw)) } */
  const byClass = new Map()
  const classBag = (cls) => {
    if (!byClass.has(cls)) byClass.set(cls, { normal: new Map(), desecrated: new Map(), corrupted: new Map(), essence: new Map(), socketable: new Map(), extra: new Map() })
    return byClass.get(cls)
  }
  /** 池名 -> 三语标题、首次出现的页与页面顺序（有词缀的池才记） */
  const titles = new Map()
  const noteTitles = (page, html, blocks, lang) => {
    const t = poolTitles(html)
    const order = Object.keys(t)
    for (const { key } of blocks) {
      if (!t[key]) continue
      let rec = titles.get(key)
      if (!rec) { rec = { page, sort: order.indexOf(key), en: null, cn: null, tw: null }; titles.set(key, rec) }
      if (!rec[lang]) rec[lang] = t[key]
    }
  }

  // 词条 tag（poe2db 逐条 fossil_no 机器码，与游戏 mod tag 词表一致）：
  //   famTags：family(join'+') → tag 并集（跨池跨页，byFamily 兜底层——互斥 family 跨伤害系时并集偏宽，可接受）；
  //   statTags：stat hash → 行级 fossil_no 并集（byStat 精确层——WeaponDamageTypePrefix 等共用 family
  //   下火/冰/雷/混沌各行 tag 不同，必须按行积累，不能用 family 并集摊宽）。
  const famTags = new Map()
  const statTags = new Map()
  const addTags = (cls, fam, m, textEn) => {
    const list = m.fossil_no
    if (!Array.isArray(list) || !list.length) return
    let set = famTags.get(fam)
    if (!set) { set = new Set(); famTags.set(fam, set) }
    for (const t of list) if (typeof t === 'string' && t) set.add(t)
    const id = statId(textEn, cls)
    if (typeof id !== 'string' || !id.startsWith('explicit.stat_')) return
    const hash = id.slice('explicit.stat_'.length)
    let ss = statTags.get(hash)
    if (!ss) { ss = new Set(); statTags.set(hash, ss) }
    for (const t of list) if (typeof t === 'string' && t) ss.add(t)
  }

  // 真实权重（poe2db 逐条 DropChance）保留属性变体页维度：同一词缀在单属/混合属基底权重不同
  // （如 # to Dexterity 纯敏胸甲 1000 / 敏智胸甲 500），跨页 dedup 取 max 会抹掉该粒度，故独立收集。
  // 键 = 变体基底名（cls 大写 + 变体括注，与 renderer weightsBaseFor 命名一致）× gen。
  const wRows = new Map()
  const addWeightRow = (wBase, m) => {
    const gen = m.ModGenerationTypeID
    if (gen !== '1' && gen !== '2') return
    const textEn = cleanStr(m.str || '')
    if (!textEn) return
    const genName = gen === '1' ? 'prefix' : 'suffix'
    const ilvl = Number(m.Level) || 1
    const k = wBase + '\u0000' + genName
    let map = wRows.get(k)
    if (!map) { map = new Map(); wRows.set(k, map) }
    const dk = `${m.Name}|${ilvl}|${textEn}`
    if (!map.has(dk)) map.set(dk, { ilvl, weight: Number(m.DropChance) || 0, textEn })
  }

  /** 一块词缀按池类型归并到对应 bag（去重，tier 池同词缀取较大权重）；variant 为属性变体后缀（权重基底命名用） */
  const ingest = (blocks, forcedCls, variant = '') => {
    let hit = 0
    for (const { cls: pageCls, key, mods } of blocks) {
      const cls = forcedCls ?? pageCls
      if (!cls) continue
      const bag = classBag(cls)
      const wBase = cls.toUpperCase() + (variant ? ` (${variant.slice(1).split('_').map((s) => s.toUpperCase()).join('/')})` : '')
      if (key === 'normal' || key === 'desecrated') {
        const map = bag[key]
        for (const m of mods) {
          const gen = m.ModGenerationTypeID
          if (gen !== '1' && gen !== '2') continue
          const textEn = cleanStr(m.str || '')
          if (!textEn) continue // 过滤空文本内部 mod（如换界石 MapWildwoodWisp*）
          const fam = (m.ModFamilyList || []).join('+') || cleanStr(m.Name || '')
          addTags(cls, fam, m, textEn)
          if (key === 'normal') addWeightRow(wBase, m)
          const ilvl = Number(m.Level) || 1
          const weight = Number(m.DropChance) || 0
          const dk = `${gen}|${fam}|${m.Name}|${ilvl}`
          const prev = map.get(dk)
          if (prev) { if (weight > prev.weight) prev.weight = weight; continue }
          map.set(dk, { gen, fam, name: cleanStr(m.Name || ''), ilvl, weight, textEn })
        }
      } else if (key === 'corrupted') {
        // 瓦尔腐化 = corrupted implicit（gen=5，不分前后缀）
        const map = bag.corrupted
        for (const m of mods) {
          const fam = (m.ModFamilyList || []).join('+') || cleanStr(m.Name || '')
          const ilvl = Number(m.Level) || 1
          const weight = Number(m.DropChance) || 0
          const textEn = cleanStr(m.str || '')
          if (!textEn) continue
          addTags(cls, fam, m, textEn)
          const dk = `${fam}|${m.Name}|${ilvl}`
          const prev = map.get(dk)
          if (prev) { if (weight > prev.weight) prev.weight = weight; continue }
          map.set(dk, { fam, name: cleanStr(m.Name || ''), ilvl, weight, textEn })
        }
      } else if (key === 'essence' || key === 'perfect_essence') {
        const map = bag.essence
        for (const m of mods) {
          const gen = m.ModGenerationTypeID
          if (gen !== '1' && gen !== '2') continue
          const essenceName = cleanStr(m.Name || '')
          const textEn = cleanStr(m.str || '')
          if (!textEn) continue
          const isPerfect = key === 'perfect_essence' || m.IsPerfect === '1' || m.IsPerfect === 1 ? 1 : 0
          const removes = m.Removes === true || m.Removes === 'true' ? 1 : 0
          const dk = `${isPerfect}|${gen}|${essenceName}|${textEn}`
          if (!map.has(dk)) map.set(dk, { gen, essenceName, textEn, isPerfect, removes })
        }
      } else if (key === 'socketable' || key === 'bonded') {
        const map = bag.socketable
        for (const m of mods) {
          const name = cleanStr(m.Name || '')
          const textEn = cleanStr(m.str || '')
          if (!textEn) continue
          const dk = `${name}|${textEn}`
          if (!map.has(dk)) map.set(dk, { name, textEn })
        }
      } else {
        // 其余池：前缀 / 后缀 / 固有（其余生成类型）各自推 tier，只进词缀库
        if (!bag.extra.has(key)) bag.extra.set(key, new Map())
        const map = bag.extra.get(key)
        for (const m of mods) {
          const textEn = cleanStr(m.str || '')
          if (!textEn) continue
          const gen = m.ModGenerationTypeID === '1' || m.ModGenerationTypeID === '2' ? m.ModGenerationTypeID : 'i'
          const fam = (m.ModFamilyList || []).join('+') || cleanStr(m.Name || '')
          const ilvl = Number(m.Level) || 1
          const weight = Number(m.DropChance) || 0
          const dk = `${gen}|${fam}|${m.Name}|${ilvl}|${textEn}`
          if (!map.has(dk)) map.set(dk, { gen, fam, name: cleanStr(m.Name || ''), ilvl, weight, textEn })
        }
      }
      hit++
    }
    return hit
  }

  // 词缀简中原文：同名 poe2db 简中页按位置对齐（给了 fetchPageCn 才收集）
  const textCn = new Map()
  const collectCn = async (page, blocks) => {
    if (!fetchPageCn) return
    const html = await fetchPageCn(page)
    if (!html) return
    alignPageText(blocks, extractAllPools(html), textCn)
    noteTitles(page, html, blocks, 'cn')
  }

  const total = targets.length
  let done = 0
  for (const base of targets) {
    const forced = CLS_OVERRIDE[base]
    const first = await fetchPage(base)
    const firstBlocks = first ? extractAllPools(first) : []
    // 聚合页（无 normal 池）回退抓属性变体
    const pages = firstBlocks.some((b) => b.key === 'normal') ? [''] : VARIANTS.filter((v) => v)
    let hit = 0
    for (const v of pages) {
      if (v === '') { hit += ingest(firstBlocks, forced); noteTitles(base, first, firstBlocks, 'en'); await collectCn(base, firstBlocks); continue }
      const html = await fetchPage(base + v)
      if (!html) continue
      const blocks = extractAllPools(html)
      hit += ingest(blocks, forced, v)
      noteTitles(base + v, html, blocks, 'en')
      await collectCn(base + v, blocks)
    }
    say(`抓取 ${base}${pages.length > 1 ? '（属性变体）' : ''} ... ${hit ? `OK (${hit} 块)` : '无词缀池'}`)
    done++
    onPage?.({ done, total, base })
  }

  // ---- 2. 每类别：tier 推导 + 三语关联 + 各池落紧凑数组 ----
  let statTotal = 0
  let statLinked = 0
  const countLink = (id) => { statTotal++; if (id) statLinked++ }

  /** tier 池（normal/desecrated/corrupted）→ {prefix,suffix}，行 [family,name,tier,ilvl,weight,textEn,statId] */
  const emitTierPool = (cls, map) => {
    const rowsArr = [...map.values()]
    const fams = new Map()
    for (const r of rowsArr) {
      const k = `${r.gen}|${r.fam}`
      if (!fams.has(k)) fams.set(k, [])
      fams.get(k).push(r)
    }
    for (const lst of fams.values()) {
      lst.sort((a, b) => b.ilvl - a.ilvl || b.weight - a.weight)
      lst.forEach((r, i) => (r.tier = i + 1))
    }
    const prefix = [], suffix = []
    for (const r of rowsArr) {
      const id = statId(r.textEn, cls)
      countLink(id)
      ;(r.gen === '1' ? prefix : suffix).push([r.fam, r.name, r.tier, r.ilvl, r.weight, r.textEn, id])
    }
    const order = (a, b) => a[0].localeCompare(b[0]) || a[2] - b[2]
    prefix.sort(order); suffix.sort(order)
    return { prefix, suffix }
  }

  /** 其余池 → {prefix,suffix,implicit}，按侧 × 词缀族推 tier，行同 emitTierPool */
  const emitExtraPool = (cls, map) => {
    const fams = new Map()
    for (const r of map.values()) {
      const k = `${r.gen}|${r.fam}`
      if (!fams.has(k)) fams.set(k, [])
      fams.get(k).push(r)
    }
    for (const lst of fams.values()) {
      lst.sort((a, b) => b.ilvl - a.ilvl || b.weight - a.weight)
      lst.forEach((r, i) => (r.tier = i + 1))
    }
    const out = { prefix: [], suffix: [], implicit: [] }
    for (const r of map.values()) {
      const id = statId(r.textEn, cls)
      countLink(id)
      out[r.gen === '1' ? 'prefix' : r.gen === '2' ? 'suffix' : 'implicit'].push([r.fam, r.name, r.tier, r.ilvl, r.weight, r.textEn, id])
    }
    const order = (a, b) => a[0].localeCompare(b[0]) || a[2] - b[2]
    for (const list of Object.values(out)) list.sort(order)
    return out
  }

  /** 不分前后缀的 tier 池（corrupted implicit）→ flat 行 [family,name,tier,ilvl,weight,textEn,statId] */
  const emitFlatPool = (cls, map) => {
    const rowsArr = [...map.values()]
    const fams = new Map()
    for (const r of rowsArr) {
      if (!fams.has(r.fam)) fams.set(r.fam, [])
      fams.get(r.fam).push(r)
    }
    for (const lst of fams.values()) {
      lst.sort((a, b) => b.ilvl - a.ilvl || b.weight - a.weight)
      lst.forEach((r, i) => (r.tier = i + 1))
    }
    return rowsArr.map((r) => { const id = statId(r.textEn, cls); countLink(id); return [r.fam, r.name, r.tier, r.ilvl, r.weight, r.textEn, id] })
      .sort((a, b) => a[0].localeCompare(b[0]) || a[2] - b[2])
  }

  // ---- 2a. 权重结构（modifier_weight 同形状）：{ 变体基底: { gen: { 归一化模板: [T1w,T2w,...] } } }
  // 组内序与 write-db recomputeTiers 一致（ilvl 降序 → 数值上界降序），保证 weightFor(tier) 对位。
  // 跳过全部权重均为占位值（max <= 1）的基底（如 poe2db 暂缺真实 DropChance 的 1.0.0 新武器/三属胸甲），
  // 避免 1 覆盖 modifier.weight=1000 造成 1000× 概率扭曲或在界面显示无意义权重 "1"。
  const weights = {}
  const baseMaxW = new Map()
  for (const [k, map] of wRows) {
    const wBase = k.slice(0, k.indexOf('\u0000'))
    let mx = baseMaxW.get(wBase) ?? 0
    for (const r of map.values()) if (r.weight > mx) mx = r.weight
    baseMaxW.set(wBase, mx)
  }
  for (const [k, map] of wRows) {
    const i = k.indexOf('\u0000')
    const wBase = k.slice(0, i)
    if ((baseMaxW.get(wBase) ?? 0) <= 1) continue
    const genName = k.slice(i + 1)
    const byTmpl = new Map()
    for (const r of map.values()) {
      const tk = normWeightKey(r.textEn)
      if (!byTmpl.has(tk)) byTmpl.set(tk, [])
      byTmpl.get(tk).push(r)
    }
    for (const [tk, lst] of byTmpl) {
      lst.sort((a, b) => b.ilvl - a.ilvl || numUpperBound(b.textEn) - numUpperBound(a.textEn))
      const byGen = (weights[wBase] ??= {})
      const byKey = (byGen[genName] ??= {})
      byKey[tk] = lst.map((r) => r.weight)
    }
  }

  const classes = {}
  const classCounts = {}
  const unmappedClasses = []
  for (const [cls, bag] of byClass) {
    const normal = emitTierPool(cls, bag.normal)
    const desecrated = emitTierPool(cls, bag.desecrated)
    const corrupted = emitFlatPool(cls, bag.corrupted)
    // 精华：[gen(p/s), essenceName, textEn, statId, isPerfect, removes]
    const essence = [...bag.essence.values()].map((e) => { const id = statId(e.textEn, cls); countLink(id); return [e.gen === '1' ? 'p' : 's', e.essenceName, e.textEn, id, e.isPerfect, e.removes] })
    // 镶嵌：[name, textEn, statId]
    const socketable = [...bag.socketable.values()].map((s) => { const id = statId(s.textEn, cls); countLink(id); return [s.name, s.textEn, id] })
    const extra = Object.fromEntries([...bag.extra].map(([pool, map]) => [pool, emitExtraPool(cls, map)]))

    const label = CLASS_LABELS[cls]
    if (!label) unmappedClasses.push(cls)
    classes[cls] = {
      label: { en: cls, cn: label?.[0] ?? cls, tw: label?.[1] ?? cls },
      // prefix/suffix 保持 normal 池，兼容词缀库与旧版模拟
      prefix: normal.prefix, suffix: normal.suffix,
      desecrated, corrupted, essence, socketable, extra
    }
    classCounts[cls] = {
      normal: normal.prefix.length + normal.suffix.length,
      desecrated: desecrated.prefix.length + desecrated.suffix.length,
      corrupted: corrupted.length,
      essence: essence.length, socketable: socketable.length,
      extra: Object.values(extra).reduce((n, e) => n + e.prefix.length + e.suffix.length + e.implicit.length, 0)
    }
  }

  // ---- 2b. tag 结构（modifier_tag source='poe2db' 源）：byFamily=family 并集兜底层；
  // byStat=行级 fossil_no 精确层（键为 bare 数字 hash），聚合期已按行积累。
  const byFamily = {}
  for (const [fam, set] of famTags) byFamily[fam] = [...set].sort()
  const byStat = {}
  for (const [hash, set] of statTags) byStat[hash] = [...set].sort()

  // ---- 2c. 池名三语：英文、简中取已抓的页；繁中每个池只抓它首次出现的那一页 ----
  if (fetchPageTw) {
    const twPages = new Map()
    for (const [key, rec] of titles) {
      if (rec.tw) continue
      if (!twPages.has(rec.page)) twPages.set(rec.page, await fetchPageTw(rec.page))
      const html = twPages.get(rec.page)
      if (html) rec.tw = poolTitles(html)[key] ?? null
    }
  }
  const pools = [...titles].filter(([, r]) => r.en).map(([pool, r]) => ({ pool, sort: r.sort, en: r.en, cn: r.cn, tw: r.tw })).sort((a, b) => a.sort - b.sort)

  return { classes, classCounts, statTotal, statLinked, unmappedClasses, tags: { byStat, byFamily }, weights, textCn: Object.fromEntries(textCn), pools }
}
