/**
 * 物品域三语详情构建（poe2db 各物品分类页「<类名> 物品 /N」标签页）——纯抓取+解析+组装层，
 * 无 node:sqlite / 固定磁盘缓存依赖；fetchText / pool 由调用方注入，供构建管线
 * （pipeline/build-items/index.mjs）与将来运行时同步复用。写库（item_detail）由调用方处理。
 *
 * 与宝石/通货域不同：物品数据不在独立详情页，而是全部内联在各分类列表页的「物品」标签页里——
 * 一张分类页（如 https://poe2db.tw/cn/Claws ）含多个标签页（传奇/物品/瓦尔附魔/Modifiers Calc…），
 * 只有「物品」标签页是基础物品网格。故本模块每类只抓三语分类页各一次，无逐物品详情抓取。
 *
 * 「物品」标签页定位：不能依赖 tab-pane 的 `show active`（有传奇的分类首个激活页是传奇而非物品，
 * 如 Rings 首激活页为「戒指 传奇 /43」）。改按 card-header 文本：按文档序取首个含「/N」计数、
 * 且不在屏蔽词表（传奇/Unique、Ref、mods、附魔、瓦尔、Modifiers Calc…）内的 card-header——
 * us 常为「<类名> Item /N」、cn/tw 为「<类名> 物品 /N」，少数页（如 Essence「Essence /95」）无
 * Item/物品 字样，靠「首个非屏蔽计数头」兜底命中。每个头取其后到下一个标签页（tab-pane 或 <div id>）为网格区；
 * 之后与首个头同名（去掉计数）的头也是物品区，一并合并（如 Map_Fragments 第二区「Map Fragments Item /2」
 * 放 Simulacrum、Sacred Bloom）。
 *
 * 物品卡结构（网格区内每张）：
 *   <div class="d-flex border-top rounded">
 *     <div class="flex-shrink-0"><a class="whiteitem <Base>" href="<slug>"><img src="<icon CDN>"></a></div>
 *     <div class="flex-grow-1 ms-2"><a class="whiteitem <Base>" href="<slug>"><显示名></a>
 *       <div><div class="property">…</div><div class="separator"></div>
 *            <div class="requirements">…</div><div class="implicitMod">…</div>…</div></div></div>
 *   slug（href，跨语言一致）为主键；icon 取 us 卡（缺则回退 cn/tw）；三语页各取名称与行文本。
 *   同一 slug 可能出现多张卡（同基底的元素/符文变体，如 Two-Stone Ring ×3），首张为准。
 *
 * 产出 items[slug] = { cls, group, icon?, en, cn?, tw? }，其中 en/cn/tw = { name, lines }，
 * lines 用与 GemTooltip 相同的 Line 结构（k: prop/req/sep/implicit/explicit/enchant/corrupted/desc/flavour，
 * 与 parse-unique 惯例一致；数值/关键词/元素着色由共享 toSegs 标注）。icon 在本模块仍为 CDN URL，
 * 素材本地化（下载+改写为文件名）由调用方处理。
 *
 * author: wangjie
 */
import { stripText, toSegs } from '../build-fx-skills/html.mjs'
import { parseCurrencyPopup } from '../build-fx-skills/parse-currency.mjs'

const LANGS = ['us', 'cn', 'tw']
const CLASS_URL = (lang, cls) => `https://poe2db.tw/${lang}/${cls}`
const DETAIL_URL = (lang, slug) => `https://poe2db.tw/${lang}/${slug}`

/**
 * UI 大类分组 → poe2db 分类 slug 列表（组值 group 入库，UI 直接用）。
 * 排除宝石组（用户明确不要）与传奇（已有 unique_detail 域）；藏身处/保险箱不在此。
 */
export const CLASS_GROUPS = {
  weapon: [
    'Claws', 'Daggers', 'Wands', 'One_Hand_Swords', 'One_Hand_Axes', 'One_Hand_Maces',
    'Sceptres', 'Spears', 'Flails', 'Bows', 'Staves', 'Two_Hand_Swords', 'Two_Hand_Axes',
    'Two_Hand_Maces', 'Quarterstaves', 'Crossbows', 'Talismans', 'Traps'
  ],
  offhand: ['Quivers', 'Tower_Shields', 'Targes', 'Crest_Shields', 'Bucklers', 'Foci'],
  armour: ['Gloves', 'Boots', 'Body_Armours', 'Helmets'],
  jewellery: ['Amulets', 'Rings', 'Belts'],
  flask: ['Life_Flasks', 'Mana_Flasks', 'Charms'],
  jewel: ['Jewels'],
  currency: [
    'Conquerors_Currency', 'Verisium_Currency', 'Expedition_Flux', 'Wombgifts',
    'Stackable_Currency', 'Augment', 'Omen', 'Incubators', 'Liquid_Emotions',
    'Essence', 'Splinter', 'Catalysts'
  ],
  map: [
    'Waystones', 'Map_Fragments', 'Misc_Map_Items', 'Inscribed_Ultimatum', 'Tablet',
    'Trial_Coins', 'Pinnacle_Keys'
  ],
  other: ['Vault_Keys', 'Relics']
}

/** 合法 group 值域（供 check-data 校验对齐）。 */
export const GROUPS = Object.keys(CLASS_GROUPS)

/** 含「/N」计数的 card-header（纯文本，内含 <a> 的关键词说明头因含 `<` 天然不匹配）。 */
const HDR_RE = /<h5 class="card-header">([^<]*?\/\s*\d[^<]*)<\/h5>/g
/**
 * 非「物品」标签页屏蔽词（命中即跳过该 card-header）：传奇/唯一、Ref 参考、mods 词缀、
 * 天赋、小地图图标、瓦尔附魔腐化、Recipe/配方、Encounter、技能、Modifiers Calc、地图装置、
 * Only Passives、怪物/饰品/夺宝、前哨塔。三语词并列。物品标签页文本（Item/物品/类名）均不含这些词。
 */
const BLOCK_RE =
  /Unique|传奇|傳奇|\bRef\b|参考|參考|mods|Passive|天赋|天賦|Minimap|小地图|小地圖|图标|图示|圖示|圖標|Vaal|瓦尔|瓦爾|Recipe|配方|Encounter|Skill|技能|Gemcutting|\bGems?\b|宝石|寶石|精魂|Modifier|Calc|Device|装置|裝置|\bOnly\b|Monster|怪物|Trinket|Heist|夺宝|奪寶|Tower(?!\s+Shield)|前哨|Corrupt|腐化|附魔/i

/**
 * 定位「物品」标签页网格区：取首个含「/N」且非屏蔽的 card-header，以及其后与它同名（去掉计数）的头，
 * 各取其后到下一个标签页之间的 HTML。找不到返回 null（该页无物品标签页，或结构异常）；多个区的标题用「 + 」连起来。
 * @param {string} html 分类页 HTML
 * @returns {{regions:string[], label:string} | null}
 */
function itemRegions(html) {
  HDR_RE.lastIndex = 0
  const regions = []
  const labels = []
  const nameOf = (label) => label.replace(/\/\s*\d+.*$/, '').trim()
  let m
  while ((m = HDR_RE.exec(html))) {
    const label = m[1].trim()
    if (BLOCK_RE.test(label)) continue
    if (labels.length && nameOf(label) !== nameOf(labels[0])) continue
    const after = html.slice(m.index + m[0].length)
    // 网格区止于下一个标签页：旧版页面标签页带 tab-pane 类，2026-09 起改为 <div id="…">；无则到页尾。
    const next = after.search(/class="tab-pane fade|<div id="/)
    regions.push(next >= 0 ? after.slice(0, next) : after)
    labels.push(label)
  }
  return regions.length ? { regions, label: labels.join(' + ') } : null
}

/** 物品区标题里的「/N」计数之和，没有返回 null */
const expectedOf = (label) => {
  const ns = [...(label ?? '').matchAll(/\/\s*(\d+)/g)].map((m) => Number(m[1]))
  return ns.length ? ns.reduce((a, b) => a + b, 0) : null
}

/** slug 归一：去前导 / 与 us|cn|tw 语言前缀（href 或相对或含语言段，末段跨语言一致）。 */
const normSlug = (raw) => raw.replace(/^\/+/, '').replace(/^(?:us|cn|tw)\//, '')

// 物品卡属性块叶子行分词器（按文档序识别；与 parse-unique 同套路：implicit/explicit/enchant/corrupted 各成一类）。
const LINE_RE = new RegExp(
  [
    '<div class="property">([\\s\\S]*?)<\\/div>', // 1 prop 属性（伤害/攻速/护甲/闪避/能量护盾…）
    '<div class="separator"><\\/div>', // sep 分隔线
    '<div class="requirements">([\\s\\S]*?)<\\/div>', // 2 req 需求（等级/属性）
    '<div class="implicitMod">([\\s\\S]*?)<\\/div>', // 3 implicit 隐式词缀
    '<div class="explicitMod">([\\s\\S]*?)<\\/div>', // 4 explicit 显式词缀
    '<div class="enchantMod">([\\s\\S]*?)<\\/div>', // 5 enchant 附魔
    '<div class="corrupted">([\\s\\S]*?)<\\/div>', // 6 corrupted 腐化标记
    '<div class="secDescrText">([\\s\\S]*?)<\\/div>', // 7 desc 次级描述（药剂/护符等）
    '<div class="FlavourText">([\\s\\S]*?)<\\/div>' // 8 flavour 传奇/风味文本
  ].join('|'),
  'g'
)

/** poe2db 在词缀位附带的内部属性名（如 local jewel effect base radius [1000]），游戏内不显示，解析前丢弃。 */
const SECONDARY_RE = /<span class="secondary">[\s\S]*?<\/span>/g

/** 解析单张物品卡的属性块 → Line[]（逐段容错；空段丢弃）。 */
function parseLines(card) {
  const lines = []
  // 词缀块：一块内多条词缀以 <br> 分行
  const pushMods = (k, html) => {
    for (const part of html.replace(SECONDARY_RE, '').split(/<br\s*\/?>/)) {
      const s = toSegs(part)
      if (s.length) lines.push({ k, s })
    }
  }
  LINE_RE.lastIndex = 0
  let m
  while ((m = LINE_RE.exec(card))) {
    if (m[1] !== undefined) {
      const s = toSegs(m[1])
      if (s.length) lines.push({ k: 'prop', s })
    } else if (m[2] !== undefined) {
      const s = toSegs(m[2])
      if (s.length) lines.push({ k: 'req', s })
    } else if (m[3] !== undefined) {
      pushMods('implicit', m[3])
    } else if (m[4] !== undefined) {
      pushMods('explicit', m[4])
    } else if (m[5] !== undefined) {
      pushMods('enchant', m[5])
    } else if (m[6] !== undefined) {
      const s = toSegs(m[6])
      if (s.length) lines.push({ k: 'corrupted', s })
    } else if (m[7] !== undefined) {
      const s = toSegs(m[7])
      if (s.length) lines.push({ k: 'desc', s })
    } else if (m[8] !== undefined) {
      // 传奇/风味文本：源码以 <br> / 换行分行，逐行拆开
      for (const part of m[8].split(/<br\s*\/?>|\r?\n/)) {
        const t = stripText(part)
        if (t) lines.push({ k: 'flavour', s: [{ t }] })
      }
    } else {
      lines.push({ k: 'sep' }) // separator（无捕获组）
    }
  }
  // 归并分隔线：去掉行首行尾 sep 与连续 sep
  const compact = []
  for (const l of lines) {
    if (l.k === 'sep' && (!compact.length || compact[compact.length - 1].k === 'sep')) continue
    compact.push(l)
  }
  while (compact.length && compact[compact.length - 1].k === 'sep') compact.pop()
  return compact
}

/**
 * 解析一张分类页的「物品」标签页 → Map<slug, {name, icon?, lines}>。
 * 首个 slug 卡为准（同基底变体多卡去重，多个物品区之间同理）。找不到物品标签页返回空 Map。
 * @param {string} html
 * @returns {Map<string, {name:string, icon?:string, lines:object[]}>}
 */
export function parseItemPage(html) {
  const out = new Map()
  const r = itemRegions(html)
  if (!r) return out
  // 网格区按物品卡起始 div 切块；首块（网格前的说明卡等）无 flex-grow-1 名称锚，自然被丢弃。
  const chunks = r.regions.flatMap((region) => region.split(/<div class="d-flex border-top rounded">/).slice(1))
  for (const c of chunks) {
    const nameM = c.match(/flex-grow-1[^>]*>\s*<a[^>]*href="([^"#\s]+)"[^>]*>([\s\S]*?)<\/a>/)
    if (!nameM) continue
    const slug = normSlug(nameM[1])
    const name = stripText(nameM[2])
    if (!slug || !name) continue
    if (out.has(slug)) continue // 同基底变体多卡：首张为准
    const iconM = c.match(/<img[^>]+src="([^"]+)"/)
    out.set(slug, { name, icon: iconM ? iconM[1] : undefined, lines: parseLines(c) })
  }
  return out
}

/**
 * 抓取全部分类三语页 → items 对象 + 素材 URL 集合 + 统计。
 * @param {object} opts
 * @param {(url:string)=>Promise<{text:string,cached:boolean}>} opts.fetchText  注入抓取（磁盘缓存）
 * @param {(items:any[], worker:(x:any)=>Promise<any>)=>Promise<any[]>} opts.pool  注入并发池
 * @param {(info:{done:number,total:number,cls:string})=>void} [opts.onProgress]  每分类一格
 * @param {(msg:string)=>void} [opts.log]
 * @returns {Promise<{
 *   items:Record<string,{cls:string,group:string,icon?:string,en:object,cn?:object,tw?:object}>,
 *   iconUrls:Set<string>, emptyClasses:string[],
 *   fetchErrors:Array<{cls:string,lang:string,msg:string}>,
 *   perClass:Array<{cls:string,group:string,count:number,label?:string,parsed:number,expected:number|null}>,
 *   crossClassDup:number, cnJoined:number, twJoined:number,
 *   backfill:{attempted:number,filled:number,stillEmpty:number,failSample:string[]},
 *   listCacheHits:number, listFetches:number
 * }>}
 * 物品区解析数与页面标注的「/N」相差过大（少于 7 成或多于 1.2 倍）即抛错：说明页面结构变了，
 * 继续写库会整类丢失或把别的标签页物品混进来。
 */
export async function buildItemDetails({ fetchText, pool, onProgress, log = () => {} }) {
  // 展平 (cls, group) 任务列表（保持组内声明序，供跨类 slug 撞键时首类为准）
  const tasks = []
  for (const [group, list] of Object.entries(CLASS_GROUPS)) {
    for (const cls of list) tasks.push({ cls, group })
  }

  let listCacheHits = 0
  let listFetches = 0
  const fetchErrors = [] // {cls, lang, msg}
  // 每类解析结果（保序收集，再按 tasks 序合并，保证跨类撞键确定性）
  const parsed = new Map() // cls → { group, us:Map, cn:Map, tw:Map, label }
  const total = tasks.length
  let done = 0

  await pool(tasks, async ({ cls, group }) => {
    const per = {}
    let label
    for (const lang of LANGS) {
      let text
      try {
        const r = await fetchText(CLASS_URL(lang, cls))
        r.cached ? listCacheHits++ : listFetches++
        text = r.text
      } catch (e) {
        fetchErrors.push({ cls, lang, msg: e.message })
        continue
      }
      const map = parseItemPage(text)
      per[lang] = map
      if (lang === 'us') {
        const r = itemRegions(text)
        label = r?.label
      }
    }
    parsed.set(cls, { group, us: per.us, cn: per.cn, tw: per.tw, label })
    done++
    onProgress?.({ done, total, cls })
  })

  // 按声明序合并（首类首张为准）
  const items = {}
  const perClass = []
  const emptyClasses = []
  let crossClassDup = 0
  let cnJoined = 0
  let twJoined = 0
  for (const { cls, group } of tasks) {
    const p = parsed.get(cls)
    const us = p?.us
    if (!us || us.size === 0) {
      emptyClasses.push(cls)
      perClass.push({ cls, group, count: 0, label: p?.label, parsed: 0, expected: expectedOf(p?.label) })
      continue
    }
    let count = 0
    for (const [slug, u] of us) {
      if (items[slug]) {
        crossClassDup++
        continue // 跨类撞键：首类为准
      }
      const entry = { cls, group, en: { name: u.name, lines: u.lines } }
      const icon = u.icon || p.cn?.get(slug)?.icon || p.tw?.get(slug)?.icon
      if (icon) entry.icon = icon
      const cn = p.cn?.get(slug)
      const tw = p.tw?.get(slug)
      if (cn) {
        entry.cn = { name: cn.name, lines: cn.lines }
        cnJoined++
      }
      if (tw) {
        entry.tw = { name: tw.name, lines: tw.lines }
        twJoined++
      }
      items[slug] = entry
      count++
    }
    perClass.push({ cls, group, count, label: p.label, parsed: us.size, expected: expectedOf(p.label) })
    if (count === 0) emptyClasses.push(cls)
  }

  // 页面标注数只在 N ≥ 5 时比对：同基底变体多卡去重会让解析数略少于标注数
  const mismatch = perClass.filter((c) => c.expected >= 5 && (c.parsed < c.expected * 0.7 || c.parsed > c.expected * 1.2))
  if (mismatch.length) {
    const list = mismatch.map((c) => `${c.cls} 解析 ${c.parsed} / 标注 ${c.expected}`).join('，')
    throw new Error(`物品页解析数与页面标注数不符，疑似 poe2db 页面结构变化：${list}`)
  }

  // 详情补抓：分类列表页卡片对部分物品（钥匙/遗物/试炼币/珠宝/内刻等）只出图标不出正文行，
  // en.lines 为空。对这些逐个抓三语详情页（/us|cn|tw/<slug>）解析 popup（复用 parseCurrencyPopup，
  // 兼容 NormalPopup/CurrencyPopup）补全 flavour/hint/mod 行。命中与否均容错，不中止整域。
  // 通货重名物品即便补到正文，写库时仍走 currency_detail 单源置空（tt 更全），补抓对其无副作用。
  const backfillSlugs = Object.keys(items).filter((s) => items[s].en.lines.length === 0)
  const backfill = { attempted: backfillSlugs.length, filled: 0, stillEmpty: 0, failSample: [] }
  await pool(backfillSlugs, async (slug) => {
    const per = {}
    for (const lang of LANGS) {
      let text
      try {
        const r = await fetchText(DETAIL_URL(lang, slug))
        r.cached ? listCacheHits++ : listFetches++
        text = r.text
      } catch (e) {
        fetchErrors.push({ cls: items[slug].cls, lang, msg: `detail ${slug}: ${e.message}` })
        continue
      }
      const tt = parseCurrencyPopup(text.replace(SECONDARY_RE, ''))
      if (tt && tt.lines.length) per[lang] = tt
    }
    if (!per.us) {
      backfill.stillEmpty++
      if (backfill.failSample.length < 20) backfill.failSample.push(slug)
      return
    }
    const it = items[slug]
    it.en.lines = per.us.lines
    if (per.cn) {
      if (it.cn) it.cn.lines = per.cn.lines
      else it.cn = { name: per.cn.name, lines: per.cn.lines }
    }
    if (per.tw) {
      if (it.tw) it.tw.lines = per.tw.lines
      else it.tw = { name: per.tw.name, lines: per.tw.lines }
    }
    backfill.filled++
  })
  log(
    `详情补抓：待补 ${backfill.attempted}，补全 ${backfill.filled}，仍空 ${backfill.stillEmpty}`
  )

  // 素材 URL 集合（仅 icon）
  const iconUrls = new Set()
  for (const slug in items) if (items[slug].icon) iconUrls.add(items[slug].icon)

  log(
    `物品：分类 ${total}，入库 ${Object.keys(items).length} 条（cn 补 ${cnJoined} / tw 补 ${twJoined}）；` +
      `空分类 ${emptyClasses.length}，跨类撞键 ${crossClassDup}，抓取失败 ${fetchErrors.length}`
  )

  return {
    items,
    iconUrls,
    emptyClasses,
    fetchErrors,
    perClass,
    crossClassDup,
    cnJoined,
    twJoined,
    backfill,
    listCacheHits,
    listFetches
  }
}
