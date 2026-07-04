/**
 * 做装域 writer：craft 对象 → game.db 做装域全部表（含构建期预翻译）。
 * 供 build-craft 正常抓取流程与 --from-json 引导流程共用。
 *
 * 入参 craftObj 为 renderer 现用 craft.json 同形状：
 *   { version, builtAt, classes: { <code>: {
 *       label:{en,cn,tw}, prefix:[row], suffix:[row],
 *       desecrated:{prefix:[row],suffix:[row]}, corrupted:[row],
 *       essence:[ [gen(p/s),essenceName,textEn,statId,isPerfect,removes] ],
 *       socketable:[ [name,textEn,statId] ] } } }
 *   row = [family, name, tier, ilvl, weight, textEn, statId]
 *
 * 预翻译：createTranslator(stat 模板) 对每行 text_en → text_cn/text_tw（不可译=NULL）。
 * essence.name 经 currency_alias 解析（查不到=NULL）。
 * craft_class.group_code/sort 来自 CRAFT_GROUPS；craft_mod.pool/gen 按 design §3 枚举。
 * FAMILY_LABEL_OVERRIDE 写入 craft_family_label。
 * 社区数据 weights/exclusions/tags 三 JSON 展开入库。
 * author: wangjie
 */
import { CRAFT_TABLES } from '../lib/schema.mjs'
import { createTranslator } from '../lib/translate-stats.mjs'

/**
 * CRAFT_GROUPS —— 从 src/renderer/src/lexicon/craft.ts 复制（本阶段不改 craft.ts）。
 * 左栏类别分组；顺序即展示顺序，用于派生 craft_class.group_code 与组内 sort。
 */
const CRAFT_GROUPS = [
  { group: 'weapon1h', codes: ['Wand', 'Sceptre', 'Spear', 'Dagger', 'Claw', 'Flail', 'One Hand Sword', 'One Hand Mace', 'One Hand Axe'] },
  { group: 'weapon2h', codes: ['Bow', 'Crossbow', 'Staff', 'Warstaff', 'Two Hand Sword', 'Two Hand Mace', 'Two Hand Axe'] },
  { group: 'offhand', codes: ['Quiver', 'Focus', 'Buckler', 'Shield', 'TrapTool'] },
  { group: 'armour', codes: ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt'] },
  { group: 'accessory', codes: ['Amulet', 'Ring', 'Talisman', 'SanctumSpecialRelic'] },
  { group: 'jewel', codes: ['Jewel'] },
  { group: 'flask', codes: ['LifeFlask', 'ManaFlask', 'UtilityFlask'] },
  { group: 'map', codes: ['Waystone Low', 'Waystone Mid', 'Waystone Top', 'Breach Tablet', 'Expedition Tablet', 'Delirium Tablet', 'Ritual Tablet', 'Irradiated Tablet', 'Overseer Tablet', 'Abyss Tablet', 'Temple Tablet'] }
]

/**
 * FAMILY_LABEL_OVERRIDE —— 从 src/renderer/src/lexicon/craft.ts 复制（本阶段不改 craft.ts）。
 * 家族标题人工覆盖，写入 craft_family_label。
 */
const FAMILY_LABEL_OVERRIDE = {
  LocalAttributeRequirements: { cn: '降低属性需求', tw: '降低屬性需求' },
  FlaskBuffWhileHealing: { cn: '恢复期间效果', tw: '恢復期間效果' },
  FlaskChargesUsed: { cn: '每次使用消耗充能', tw: '每次使用消耗充能' },
  FlaskRecoverySpeed: { cn: '恢复/持续时间', tw: '恢復/持續時間' },
  SanctumBossReducedDamage: { cn: '首领造成伤害降低', tw: '首領造成傷害降低' },
  SanctumGuardsReducedDamage: { cn: '稀有怪造成伤害降低', tw: '稀有怪造成傷害降低' },
  SanctumMonsterSpeed: { cn: '怪物攻击/施法/移动速度降低', tw: '怪物攻擊/施法/移動速度降低' },
  SanctumTrapDamage: { cn: '陷阱伤害降低', tw: '陷阱傷害降低' },
  SanctumMonstersReducedDamage: { cn: '怪物造成伤害降低', tw: '怪物造成傷害降低' },
  SanctumMerchantExtraOptions: { cn: '商人额外选项', tw: '商人額外選項' },
  SanctumRevealExtraRoomEachFloor: { cn: '每层额外揭示房间', tw: '每層額外揭示房間' },
  SanctumSlowResistance: { cn: '减速减弱抗性', tw: '減速減弱抗性' },
  SanctumMerchantReducedCosts: { cn: '商人价格降低', tw: '商人價格降低' },
  SanctumDodgeRollDistance: { cn: '翻滚距离增加', tw: '翻滾距離增加' },
  IncisionChance: { cn: '攻击命中施加切伤几率', tw: '攻擊命中施加切傷幾率' },
  JewelRadiusLargerRadius: { cn: '珠宝作用范围扩大', tw: '珠寶作用範圍擴大' },
  DazeBuildup: { cn: '命中使目标恍惚几率', tw: '命中使目標恍惚幾率' },
  SlowPotency: { cn: '减速减弱抗性', tw: '減速減弱抗性' }
}

/** code → {group_code, sort}（组内下标即 sort；未归组的类目回退 group_code=other，sort 大数） */
function classGroupIndex() {
  const idx = new Map()
  CRAFT_GROUPS.forEach((g) => g.codes.forEach((code, i) => idx.set(code, { group: g.group, sort: i })))
  return idx
}

/** 归一化模板键（与 craft.ts normWeightKey 一致） */
function normWeightKey(s) {
  let p = s.toUpperCase()
  p = p.replace(/[+\-]?\(?\d+(?:\.\d+)?(?:[–—-]\d+(?:\.\d+)?)?\)?/g, '#')
  p = p.replace(/,/g, '')
  p = p.replace(/\s+/g, ' ').trim().replace(/^[+ ]+/, '').trim()
  return p
}

/**
 * 写做装域全部表。db 已含词库域（stat 表可查）。事务内先清空做装域表再重写。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {object} craftObj  craft.json 同形状对象
 * @param {object} community { weights, exclusions, tags }  三 JSON 内容
 * @returns {object} 统计摘要（含翻译覆盖率）
 */
export function writeCraftDb(db, craftObj, community) {
  // 翻译器模板源（Schema v2）：stat_group_map JOIN stat_base 重组旧 stat 表全量行
  // [text_en, text_tw, text_cn]，ORDER BY map.sort 复现 v1 插入序——createTranslator 内部
  // 按 en 长度稳定排序，初始顺序决定同长度模板的胜出者，必须与 v1 逐位一致（翻译零漂移）。
  const templates = db
    .prepare(
      `SELECT b.text_en AS text_en, b.text_tw AS text_tw, b.text_cn AS text_cn
       FROM stat_group_map m
       JOIN stat_base b ON b.hash = m.hash AND b.text_en = m.text_en AND b.translated = m.translated
       ORDER BY m.sort`
    )
    .all()
    .map((r) => [r.text_en, r.text_tw, r.text_cn])
  const translate = createTranslator(templates)

  // currency_alias 解析 essence 名
  const aliasRows = db.prepare('SELECT name_en, name_cn, name_tw FROM currency_alias').all()
  const alias = new Map(aliasRows.map((r) => [r.name_en, { cn: r.name_cn, tw: r.name_tw }]))

  const grpIdx = classGroupIndex()

  const st = {
    classes: 0, mod: 0, essence: 0, socketable: 0, familyLabel: 0,
    weight: 0, exclusion: 0, tag: 0,
    modTotal: 0, modCn: 0, modTw: 0,
    essName: 0, essNameResolved: 0
  }

  db.exec('BEGIN')

  // 清空做装域（重复运行幂等）
  for (const t of CRAFT_TABLES) db.exec(`DELETE FROM ${t}`)

  // ---- craft_class ----
  const insClass = db.prepare('INSERT INTO craft_class (code, group_code, sort, name_en, name_cn, name_tw) VALUES (?,?,?,?,?,?)')
  const classes = craftObj.classes ?? {}
  for (const [code, c] of Object.entries(classes)) {
    const gi = grpIdx.get(code) ?? { group: 'other', sort: 9999 }
    insClass.run(code, gi.group, gi.sort, c.label?.en ?? code, c.label?.cn ?? null, c.label?.tw ?? null)
    st.classes++
  }

  // ---- craft_mod（normal / desecrated / corrupted 三池统一）----
  const insMod = db.prepare(
    'INSERT INTO craft_mod (class_code, pool, gen, family, name, tier, ilvl, weight, stat_id, text_en, text_cn, text_tw) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)'
  )
  const emitMod = (code, pool, gen, row) => {
    // row = [family, name, tier, ilvl, weight, textEn, statId]
    const [family, name, tier, ilvl, weight, textEn, statId] = row
    const cn = translate(textEn, 'cn')
    const tw = translate(textEn, 'tw')
    insMod.run(code, pool, gen, family, name, tier, ilvl, weight, statId ?? null, textEn, cn, tw)
    st.mod++
    st.modTotal++
    if (cn != null) st.modCn++
    if (tw != null) st.modTw++
  }
  for (const [code, c] of Object.entries(classes)) {
    for (const r of c.prefix ?? []) emitMod(code, 'normal', 'prefix', r)
    for (const r of c.suffix ?? []) emitMod(code, 'normal', 'suffix', r)
    for (const r of c.desecrated?.prefix ?? []) emitMod(code, 'desecrated', 'prefix', r)
    for (const r of c.desecrated?.suffix ?? []) emitMod(code, 'desecrated', 'suffix', r)
    for (const r of c.corrupted ?? []) emitMod(code, 'corrupted', 'implicit', r)
  }

  // ---- craft_essence ----
  const insEss = db.prepare(
    'INSERT INTO craft_essence (class_code, gen, name_en, name_cn, name_tw, is_perfect, removes, stat_id, text_en, text_cn, text_tw) VALUES (?,?,?,?,?,?,?,?,?,?,?)'
  )
  for (const [code, c] of Object.entries(classes)) {
    for (const e of c.essence ?? []) {
      // e = [gen(p/s), essenceName, textEn, statId, isPerfect, removes]
      const [g, essenceName, textEn, statId, isPerfect, removes] = e
      const gen = g === 'p' ? 'prefix' : 'suffix'
      const a = alias.get(essenceName)
      st.essName++
      if (a && (a.cn != null || a.tw != null)) st.essNameResolved++
      const cn = translate(textEn, 'cn')
      const tw = translate(textEn, 'tw')
      insEss.run(
        code, gen, essenceName, a?.cn ?? null, a?.tw ?? null,
        isPerfect ? 1 : 0, removes ? 1 : 0, statId ?? null, textEn, cn, tw
      )
      st.essence++
      st.modTotal++
      if (cn != null) st.modCn++
      if (tw != null) st.modTw++
    }
  }

  // ---- craft_socketable ----
  const insSoc = db.prepare(
    'INSERT INTO craft_socketable (class_code, name_en, name_cn, name_tw, stat_id, text_en, text_cn, text_tw) VALUES (?,?,?,?,?,?,?,?)'
  )
  for (const [code, c] of Object.entries(classes)) {
    for (const s of c.socketable ?? []) {
      // s = [name, textEn, statId]；镶嵌名（符文/魂晶）经 alias 解析（多数查不到→NULL）
      const [name, textEn, statId] = s
      const a = alias.get(name)
      const cn = translate(textEn, 'cn')
      const tw = translate(textEn, 'tw')
      insSoc.run(code, name, a?.cn ?? null, a?.tw ?? null, statId ?? null, textEn, cn, tw)
      st.socketable++
      st.modTotal++
      if (cn != null) st.modCn++
      if (tw != null) st.modTw++
    }
  }

  // ---- craft_family_label ----
  const insLabel = db.prepare('INSERT INTO craft_family_label (family, name_cn, name_tw) VALUES (?,?,?)')
  for (const [family, v] of Object.entries(FAMILY_LABEL_OVERRIDE)) {
    insLabel.run(family, v.cn, v.tw)
    st.familyLabel++
  }

  // ---- craft_weight（{ base:{ gen:{ tmplKey:[w1,w2,...] } } } → 展开）----
  const insW = db.prepare('INSERT OR IGNORE INTO craft_weight (base, gen, tmpl_key, tier, weight) VALUES (?,?,?,?,?)')
  const weights = community.weights ?? {}
  for (const [base, byGen] of Object.entries(weights)) {
    for (const [gen, byKey] of Object.entries(byGen)) {
      for (const [tmplKey, arr] of Object.entries(byKey)) {
        arr.forEach((w, i) => {
          const info = insW.run(base, gen, tmplKey, i + 1, Number(w) || 0)
          if (info.changes) st.weight++
        })
      }
    }
  }

  // ---- craft_exclusion（string[][] → (group_no, tmpl_key)）----
  const insEx = db.prepare('INSERT OR IGNORE INTO craft_exclusion (group_no, tmpl_key) VALUES (?,?)')
  const exclusions = community.exclusions ?? []
  exclusions.forEach((grp, gno) => {
    for (const key of grp) {
      const info = insEx.run(gno, key)
      if (info.changes) st.exclusion++
    }
  })

  // ---- craft_tag（byStat/byFamily → kind/key/tag；跳过 _meta）----
  const insTag = db.prepare('INSERT OR IGNORE INTO craft_tag (kind, key, tag) VALUES (?,?,?)')
  const tags = community.tags ?? {}
  for (const [key, arr] of Object.entries(tags.byStat ?? {})) {
    for (const tag of arr) { const info = insTag.run('stat', key, tag); if (info.changes) st.tag++ }
  }
  for (const [key, arr] of Object.entries(tags.byFamily ?? {})) {
    for (const tag of arr) { const info = insTag.run('family', key, tag); if (info.changes) st.tag++ }
  }

  // ---- meta ----
  const insMeta = db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?,?)')
  insMeta.run('craft_version', craftObj.version ?? '')
  insMeta.run('craft_built_at', new Date().toISOString())

  db.exec('COMMIT')

  st.cnPct = st.modTotal ? Number(((st.modCn / st.modTotal) * 100).toFixed(2)) : 0
  st.twPct = st.modTotal ? Number(((st.modTw / st.modTotal) * 100).toFixed(2)) : 0
  return st
}

export { CRAFT_GROUPS, FAMILY_LABEL_OVERRIDE, normWeightKey }
