/**
 * 词库原始 JSON（trade2 五端点 EN+TW）→ modifierJson（renderer/writeModifierDb 同形状对象）的纯变换。
 * 无 node:sqlite / fs / 网络依赖，供构建管线（node，附 poe2db 词典增强）与运行时应用内同步
 * （Electron 主进程，无 poe2db 增强，item cn 退化为 OpenCC 直译）共用同一实现。
 *
 * 与拆分前 build-modifier/index.mjs 的 :memory: 装配库逻辑等价：
 *   - stats 按 (id, text_en) 首次出现去重、保插入序（原 INSERT OR IGNORE + 无序 SELECT 回读语义）；
 *   - static→currencies 以 Currency 组优先的稳定分区 + entry_id 首次出现去重（原 ORDER BY CASE + seen 集）；
 *   - items/filters/leagues 按官方顺序原样透视。
 * cn 转换函数由调用方注入（管线/运行时各自的 OpenCC 繁→简），poe2db 词典可选。
 * author: wangjie
 */

import { sortOfficialLeagues } from './modifier-fetch.mjs'

/** 二级语义标签规则（对齐官方 Advanced Mod tags 体系，规则推断，一条词缀可多标签）。 */
export const TAG_RULES = [
  ['physical', /Physical/i],
  ['fire', /Fire|Ignite|Burning/i],
  ['cold', /Cold|Freeze|Chill/i],
  ['lightning', /Lightning|Shock|Electrocute/i],
  ['chaos', /Chaos|Poison|Wither/i],
  ['elemental', /Elemental/i],
  ['damage', /Damage/i],
  ['attack', /Attack|Accuracy/i],
  ['spell', /Spell|Cast/i],
  ['life', /\bLife\b/i],
  ['mana', /\bMana\b/i],
  ['energy-shield', /Energy Shield/i],
  ['defences', /Armour|Evasion|Block|Shield(?! Charge)/i],
  ['resistance', /Resistance/i],
  ['attribute', /Strength|Dexterity|Intelligence|Attributes/i],
  ['speed', /Speed/i],
  ['critical', /Critical/i],
  ['minion', /Minion|Summon|Spectre|Skeleton/i],
  ['projectile', /Projectile|Arrow|Bolt/i],
  ['area', /Area of Effect|\bArea\b/i],
  ['aura', /Aura|Presence/i],
  ['curse', /Curse|Hex|Mark/i],
  ['charge', /Charge|Frenzy|Endurance|Power/i],
  ['ailment', /Ailment|Bleed|Stun|Daze/i],
  ['flask', /Flask|Charm/i],
  ['gem', /\bGem\b|Skill Level|Level of all/i],
  ['drop', /Rarity of Items|Quantity of Items|Gold/i],
  ['leech', /Leech|on Kill|on Hit/i],
  ['regen', /Regenerat|Recover|Recoup/i],
  ['waystone', /Waystone|Map|Pack Size|Magic Monsters|Rare Monsters/i]
]

/** 词缀显示文本 → 语义标签数组（无命中回退 ['other']）。 */
export function semanticTags(textEn) {
  const tags = []
  for (const [tag, re] of TAG_RULES) if (re.test(textEn)) tags.push(tag)
  return tags.length ? tags : ['other']
}

/**
 * 原始五端点 JSON → modifierJson + terms + 统计。
 * @param {object} raw  fetchModifierEndpoints 产出（en_stats/tw_stats/... /en_leagues）
 * @param {object} [options]
 * @param {(text:string|null)=>string|null} [options.cn]  繁→简转换（空值透传）；缺省恒等
 * @param {Map<string,{cn:string|null,tw:string|null}>} [options.dictName]  poe2db 传奇名词典（EN 名→三语），可空
 * @param {Map<string,{cn:string|null,tw:string|null}>} [options.dictType]  poe2db 基底/宝石类型词典（EN 类型→三语），可空
 * @param {string} [options.version]  词库版本串（缺省按当日）
 * @returns {{ modifierJson: object, terms: Array, stats: object }}
 */
export function transformModifier(raw, options = {}) {
  const cn = options.cn ?? ((t) => t)
  const dictName = options.dictName ?? new Map()
  const dictType = options.dictType ?? new Map()
  const version = options.version ?? `poe2-${new Date().toISOString().slice(0, 10)}`

  // ---- statGroups：官方词缀分组 label（一级分类，官方双语） ----
  const twGroupLabel = new Map(raw.tw_stats.result.map((g) => [g.id, g.label]))
  const statGroups = raw.en_stats.result.map((g) => ({
    id: g.id,
    en: g.label ?? g.id,
    tw: twGroupLabel.get(g.id) ?? null,
    cn: cn(twGroupLabel.get(g.id) ?? null)
  }))

  // ---- stats：按稳定 stat id 对齐；同 id 多文本变体按变体序对齐；(id,text_en) 首次出现去重、保插入序 ----
  const twStatTexts = new Map() // id -> text[]（按出现顺序）
  for (const group of raw.tw_stats.result)
    for (const e of group.entries) {
      if (!twStatTexts.has(e.id)) twStatTexts.set(e.id, [])
      twStatTexts.get(e.id).push(e.text)
    }

  const stats = []
  const seenStat = new Set() // `${id}\0${text_en}` 首次出现去重
  const variantCursor = new Map()
  let statTotal = 0
  let statTwHit = 0
  const missingSample = []
  for (const group of raw.en_stats.result) {
    for (const e of group.entries) {
      const vi = variantCursor.get(e.id) ?? 0
      variantCursor.set(e.id, vi + 1)
      const key = `${e.id}\0${e.text}`
      if (seenStat.has(key)) continue
      seenStat.add(key)
      const tw = twStatTexts.get(e.id)?.[vi] ?? twStatTexts.get(e.id)?.[0] ?? null
      if (tw) statTwHit++
      else if (missingSample.length < 10) missingSample.push({ id: e.id, text_en: e.text })
      // modifierJson.stats 行形状：[id, group(type), en, tw, cn, tags]
      stats.push([e.id, e.type, e.text, tw, cn(tw), semanticTags(e.text)])
      statTotal++
    }
  }

  // ---- items：poe2db 词典按 EN 名精确配对（主）；条数一致分类 index 对齐（兜底） ----
  const twItemCats = new Map(raw.tw_items.result.map((g) => [g.id, g.entries]))
  const items = []
  let itemTotal = 0
  let itemAligned = 0
  const unalignedCats = []
  for (const group of raw.en_items.result) {
    const twEntries = twItemCats.get(group.id) ?? []
    const canAlign = twEntries.length === group.entries.length
    if (!canAlign) unalignedCats.push({ category: group.id, en: group.entries.length, tw: twEntries.length })
    group.entries.forEach((e, i) => {
      const twIdx = canAlign ? twEntries[i] : null
      const dn = e.name ? dictName.get(e.name) : null
      const dt = dictType.get(e.type)
      const nameTw = dn?.tw ?? twIdx?.name ?? null
      const nameCn = dn?.cn ?? cn(nameTw)
      const typeTw = dt?.tw ?? twIdx?.type ?? null
      const typeCn = dt?.cn ?? cn(typeTw)
      const aligned = e.name ? nameCn || nameTw : typeCn || typeTw
      if (aligned) itemAligned++
      // modifierJson.items 行形状：[category, type_en, name_en, type_tw, type_cn, name_tw, name_cn, unique(0/1)]
      items.push([
        group.id,
        e.type,
        e.name ?? null,
        typeTw,
        typeCn,
        nameTw,
        nameCn,
        e.flags && e.flags.unique ? 1 : 0
      ])
      itemTotal++
    })
  }

  // ---- filters：按 filter id 对齐（首次出现去重），选项 en/tw/cn 三语合并 ----
  const twFilters = new Map()
  for (const group of raw.tw_filters.result)
    for (const f of group.filters) twFilters.set(f.id, f)

  const filters = []
  const seenFilter = new Set()
  let filterTotal = 0
  for (const group of raw.en_filters.result) {
    for (const f of group.filters) {
      if (seenFilter.has(f.id)) continue
      seenFilter.add(f.id)
      const tw = twFilters.get(f.id)
      let opts = null
      if (f.option?.options) {
        const twOpts = new Map((tw?.option?.options ?? []).map((o) => [o.id, o.text]))
        opts = f.option.options.map((o) => ({
          id: o.id,
          en: o.text,
          tw: twOpts.get(o.id) ?? null,
          cn: cn(twOpts.get(o.id) ?? null)
        }))
      }
      filters.push({
        group: group.id,
        id: f.id,
        en: f.title ?? f.text ?? null,
        tw: tw?.title ?? tw?.text ?? null,
        cn: cn(tw?.title ?? tw?.text ?? null),
        options: opts
      })
      filterTotal++
    }
  }

  // ---- static → currencies：Currency 组优先的稳定分区 + entry_id 首次出现去重 ----
  const twStatic = new Map()
  for (const group of raw.tw_static.result)
    for (const e of group.entries) twStatic.set(`${group.id}/${e.id}`, e.text)

  // 先按官方顺序收集全部 static 条目（跳过 UI 分隔符 sep）
  const staticEntries = []
  const terms = []
  let staticTotal = 0
  for (const group of raw.en_static.result) {
    for (const e of group.entries) {
      const tw = twStatic.get(`${group.id}/${e.id}`) ?? null
      if (e.id !== 'sep') {
        staticEntries.push({ groupId: group.id, entryId: e.id, en: e.text, tw, cn: cn(tw), image: e.image ?? null })
        staticTotal++
      }
      // 术语表（供 build-patches 翻译 prompt）：全部有 tw 的条目（与拆分前一致，不排除 sep）
      if (tw) terms.push({ en: e.text, tw, cn: cn(tw) })
    }
  }
  // Currency 组优先的稳定分区（等价 SQL ORDER BY CASE group_id WHEN 'Currency' THEN 0 ELSE 1 END）
  const currencyGroupFirst = [
    ...staticEntries.filter((s) => s.groupId === 'Currency'),
    ...staticEntries.filter((s) => s.groupId !== 'Currency')
  ]
  const currencies = []
  const seenCur = new Set()
  for (const s of currencyGroupFirst) {
    if (seenCur.has(s.entryId)) continue
    seenCur.add(s.entryId)
    currencies.push({ id: s.entryId, en: s.en, tw: s.tw, cn: s.cn, image: s.image })
  }

  // ---- leagues ----
  const leagues = sortOfficialLeagues(raw.en_leagues.result.map((l) => ({ id: l.id, realm: l.realm, text: l.text })))
  for (const l of leagues) terms.push({ en: l.text, tw: null, cn: null })

  const modifierJson = { version, statGroups, stats, filters, currencies, items, leagues }

  return {
    modifierJson,
    terms,
    stats: {
      version,
      statTotal,
      statTwHit,
      itemTotal,
      itemAligned,
      filterTotal,
      staticTotal,
      unalignedCats,
      missingSample,
      leagues: leagues.map((l) => l.id)
    }
  }
}
