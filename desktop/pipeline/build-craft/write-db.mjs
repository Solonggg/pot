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
 * 附加数据 aux {weights,tags,exclusions} 展开入库：weights/tags 由 craft-scrape 聚合 poe2db 逐条
 * DropChance/fossil_no 产出（tag 落 source='poe2db'）；exclusions 为本地维护的游戏互斥机制知识。
 * author: wangjie
 */
import { CRAFT_TABLES, statStreamSql } from '../lib/schema.mjs'
import { enrichItemClasses } from '../lib/class-metadata.mjs'
import { createTranslator } from '../lib/translate-stats.mjs'
import { createManualFiller } from '../lib/manual-mod-translations.mjs'
import { itemId } from '../lib/item-id.mjs'
import { COARSE_CLASSES } from '../build-item-graph/class-map.mjs'
import { fillEffectTextsFromTooltip } from '../lib/effect-text-from-tooltip.mjs'
import { fillSearchKeys } from '../lib/search-key.mjs'

/**
 * CRAFT_GROUPS —— 对齐 poe2db /cn/Modifiers 与 /tw/Modifiers 索引页的 14 组行分组（设计 §22）。
 * 组序 = 索引页页面顺序；组内 code 序 = 页面内基底链接顺序。
 * 用于派生 craft_class.group_code 与组内 sort（运行时 craft.ts 由 craft_class 表反派生 CRAFT_GROUPS）。
 * 珠宝/遗物已按 poe2db Modifiers 索引页官方基底分列（珠宝 8、遗物 7，组内 code 序 = 索引页顺序，§25）。
 * 归属说明：poe2db 将魔符(Talisman)/陷阱(TrapTool)归入双手武器组，随页归组；护甲/头盔/手套/鞋子各自成组；
 * 腰带独立成组；石板(碑牌)与引路石(换界石)各自成组。
 */
const CRAFT_GROUPS = [
  { group: 'weapon1h', codes: ['Claw', 'Dagger', 'Wand', 'One Hand Sword', 'One Hand Axe', 'One Hand Mace', 'Sceptre', 'Spear', 'Flail'] },
  { group: 'weapon2h', codes: ['Bow', 'Staff', 'Two Hand Sword', 'Two Hand Axe', 'Two Hand Mace', 'Warstaff', 'Crossbow', 'TrapTool', 'Talisman'] },
  { group: 'accessory', codes: ['Amulet', 'Ring'] },
  { group: 'belt', codes: ['Belt'] },
  { group: 'gloves', codes: ['Gloves'] },
  { group: 'boots', codes: ['Boots'] },
  { group: 'bodyArmour', codes: ['Body Armour'] },
  { group: 'helmet', codes: ['Helmet'] },
  { group: 'offhand', codes: ['Quiver', 'TowerShield', 'Targe', 'CrestShield', 'Shield', 'Buckler', 'Focus'] },
  { group: 'jewel', codes: ['Ruby', 'Emerald', 'Sapphire', 'Diamond', 'Time-Lost Ruby', 'Time-Lost Emerald', 'Time-Lost Sapphire', 'Time-Lost Diamond'] },
  { group: 'flask', codes: ['LifeFlask', 'ManaFlask', 'UtilityFlask'] },
  { group: 'relic', codes: ['Urn Relic', 'Amphora Relic', 'Vase Relic', 'Seal Relic', 'Coffer Relic', 'Tapestry Relic', 'Incense Relic'] },
  { group: 'tablet', codes: ['Breach Tablet', 'Expedition Tablet', 'Delirium Tablet', 'Ritual Tablet', 'Irradiated Tablet', 'Overseer Tablet', 'Abyss Tablet', 'Temple Tablet'] },
  { group: 'waystone', codes: ['Waystone Low', 'Waystone Mid', 'Waystone Top'] }
]

/**
 * CLASS_LABELS —— ItemClassesCode → [简中, 繁中]（设计 §22，对齐 poe2db /cn/ 与 /tw/Modifiers 索引页官方名）。
 * 权威命名源：writeCraftDb 用此覆盖 craft_class.name_cn/tw，使抓取流与 --from-json 快照流命名一致
 * （快照携带的旧 label 一律以此为准重写；name_en 沿用 code）。poe2db 简繁不一致处如实保留。
 * 偏离：Body Armour 保留 胸甲（poe2db "护甲" 与所在组名同字会造成组内按钮与组头重名，胸甲 更可辨且与 tw 一致）；
 *       珠宝 8 基底 / 遗物 7 基底按 poe2db 索引页官方名分列（§25），聚合类目 Jewel/SanctumSpecialRelic 退场。
 * 石板系 cn 用官方"石板"、tw 用官方"碑牌"；引路石 cn=引路石·档位、tw=換界石·档位。
 */
const CLASS_LABELS = {
  Wand: ['法杖', '法杖'], Bow: ['弓类', '弓'], Crossbow: ['战弩', '十字弓'],
  Warstaff: ['节杖', '細杖'], Staff: ['长杖', '長杖'],
  'One Hand Mace': ['单手锤', '單手錘'], 'Two Hand Mace': ['双手锤', '雙手錘'],
  'One Hand Sword': ['单手剑', '單手劍'], 'Two Hand Sword': ['双手剑', '雙手劍'],
  'One Hand Axe': ['单手斧', '單手斧'], 'Two Hand Axe': ['双手斧', '雙手斧'],
  Dagger: ['匕首', '匕首'], Claw: ['爪类', '爪'],
  Sceptre: ['权杖', '權杖'], Spear: ['战矛', '長矛'],
  Buckler: ['轻盾', '輕盾'], Quiver: ['箭袋', '箭袋'], Focus: ['法器', '法器'], Shield: ['盾牌', '盾'],
  TowerShield: ['塔盾', '塔盾'], Targe: ['圆盾', '圓盾'], CrestShield: ['纹章盾', '紋章盾'],
  Helmet: ['头盔', '頭部'], 'Body Armour': ['胸甲', '胸甲'], Gloves: ['手套', '手套'], Boots: ['鞋子', '鞋子'],
  Amulet: ['项链', '項鍊'], Ring: ['戒指', '戒指'], Belt: ['腰带', '腰帶'],
  LifeFlask: ['生命药剂', '生命藥劑'], ManaFlask: ['魔力药剂', '魔力藥劑'],
  UtilityFlask: ['咒符', '護符'], Talisman: ['魔符', '魔符'],
  Flail: ['连枷', '鏈錘'], TrapTool: ['陷阱', '陷阱'],
  Ruby: ['红玉', '紅寶石'], Emerald: ['翡翠', '綠寶石'], Sapphire: ['蓝玉', '藍寶石'], Diamond: ['宝钻', '鑽石'],
  'Time-Lost Ruby': ['失落的红玉', '時迭紅寶石'], 'Time-Lost Emerald': ['失落的翡翠', '時迭綠寶石'],
  'Time-Lost Sapphire': ['失落的蓝玉', '時迭藍寶石'], 'Time-Lost Diamond': ['失落的宝钻', '時迭鑽石'],
  'Urn Relic': ['壶瓮遗物', '古甕聖物'], 'Amphora Relic': ['土罐遗物', '陶罐聖物'], 'Vase Relic': ['花瓶遗物', '器皿聖物'],
  'Seal Relic': ['封印遗物', '草紙聖物'], 'Coffer Relic': ['匣柜遗物', '寶箱聖物'],
  'Tapestry Relic': ['挂毯遗物', '聖經聖物'], 'Incense Relic': ['熏香遗物', '香爐聖物'],
  'Waystone Low': ['引路石·低阶', '換界石·低階'], 'Waystone Mid': ['引路石·中阶', '換界石·中階'], 'Waystone Top': ['引路石·高阶', '換界石·高階'],
  'Breach Tablet': ['裂隙石板', '裂痕碑牌'], 'Expedition Tablet': ['先祖秘藏石板', '探險碑牌'],
  'Delirium Tablet': ['惊悸迷雾石板', '譫妄碑牌'], 'Ritual Tablet': ['驱灵仪式石板', '祭祀碑牌'],
  'Irradiated Tablet': ['能量辐照石板', '輻照碑牌'], 'Overseer Tablet': ['霸主石板', '總督碑牌'],
  'Abyss Tablet': ['深渊石板', '深淵碑牌'], 'Temple Tablet': ['神庙石板', '神廟碑牌']
}

/**
 * FAMILY_LABEL_OVERRIDE —— 从 src/renderer/src/modifier/craft.ts 复制（本阶段不改 craft.ts）。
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

/**
 * code → {group_code, sort}。sort 为全局组主序（组间按 CRAFT_GROUPS 顺序、组内按 codes 顺序递增），
 * 使加载器 ORDER BY sort 直接复现 CRAFT_GROUPS 展示顺序（与 craft_mod 插入序解耦，组序稳定）。
 * 未归组的类目回退 group_code=other，sort 大数（排在末尾）。
 */
function classGroupIndex() {
  const idx = new Map()
  let g = 0
  CRAFT_GROUPS.forEach((grp) => grp.codes.forEach((code) => idx.set(code, { group: grp.group, sort: g++ })))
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
 * 词缀身份键（与 craft.ts modKey 语义一致，复制保持同步）：区分"独立词缀"。
 * poe2db 的 family 是互斥组（如 BaseLocalDefences 含纯护甲 / 护甲+闪避 / 护甲+能护 多条独立词缀），
 * 不能当成同一条排 tier。优先用 statId；无 statId 的复合词缀用去数值的英文模板归一。
 */
function craftModKey(statId, textEn) {
  if (statId) return statId
  return 't:' + textEn.toLowerCase().replace(/[0-9]/g, '').replace(/[()[\]+%.,\-–—]/g, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * 文本数值区间上界（同 ilvl 时的 tier 次序判据）：取文本内所有数值的最大值（区间 (a—b) 取 b）。
 * 无数值返回 0。仅用于稳定同 ilvl 组内高低阶排序（高值靠前）；craft-scrape 权重数组构造同款排序复用。
 */
export function numUpperBound(textEn) {
  let max = -Infinity
  for (const m of textEn.matchAll(/\d+(?:\.\d+)?/g)) {
    const v = parseFloat(m[0])
    if (v > max) max = v
  }
  return max === -Infinity ? 0 : max
}

/**
 * 按独立词缀重算 tier（设计 §13）：入参为单一 (class_code, pool, gen) 的行数组
 * （row=[family,name,tier,ilvl,weight,textEn,statId]）。按 modKey 分独立词缀组，组内
 * ilvl 降序（同 ilvl 按数值区间上界降序，再同则保持原相对序）编 T1..Tn。快照携带的旧 tier 一律丢弃。
 * 原地改写 row[2]；返回同一数组（保持插入序不变，仅 tier 列重算）。
 */
function recomputeTiers(rows) {
  const groups = new Map()
  rows.forEach((r, i) => {
    const key = craftModKey(r[6] ?? null, r[5])
    let g = groups.get(key)
    if (!g) { g = []; groups.set(key, g) }
    g.push({ r, i })
  })
  for (const g of groups.values()) {
    // 稳定排序：ilvl 降序 → 数值上界降序 → 原相对序（i 升序）兜底
    g.sort((a, b) => b.r[3] - a.r[3] || numUpperBound(b.r[5]) - numUpperBound(a.r[5]) || a.i - b.i)
    g.forEach((x, t) => { x.r[2] = t + 1 })
  }
  return rows
}

/**
 * 写做装域全部表。db 已含词库域（stat 表可查）。事务内先清空做装域表再重写。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {object} craftObj  craft.json 同形状对象
 * @param {object} aux { weights, exclusions, tags }  weights/tags=craft-scrape 聚合（poe2db）；exclusions=本地互斥知识
 * @returns {object} 统计摘要（含翻译覆盖率）
 */
export function writeCraftDb(db, craftObj, aux) {
  // 翻译器模板源（Schema v3）：stat_base 布尔列按固定块序重组全量行 [text_en, text_tw, text_cn]，
  // 块内 ORDER BY sort——createTranslator 内部按 en 长度稳定排序，初始顺序决定同长度模板胜出者。
  // 块间序不变，仅 7 策展组组内序改为首次出现序（设计 §9 偏离；craft 翻译零漂移由金标核验）。
  const templates = db
    .prepare(statStreamSql())
    .all()
    .map((r) => [r.text_en, r.text_tw, r.text_cn])
  const rawTranslate = createTranslator(templates)
  // 手工补充表回填器（设计 §21）：预翻译 miss 后按归一化模板补录官方缺口文案。
  const manualFill = createManualFiller()
  // 先整段翻译（官方模板本身可能含换行）；译不全再按行：每行先走官方模板再走手工表，
  // 译不全时与下一行拼成一句再试（poe2db 偶有句中换行），仍不中保留英文行；一行都没译出才落 NULL
  const complete = (t) => t != null && !/[A-Za-z]{3,}/.test(t)
  // 官方模板只译出一部分（残留英文）时，手工表有完整文案就用手工表
  const translateLine = (line, lang) => {
    const t = rawTranslate(line, lang)
    return complete(t) ? t : manualFill(line, lang) ?? t
  }
  const translate = (text, lang) => {
    const whole = translateLine(text, lang)
    if (complete(whole)) return whole
    const lines = text.split('\n')
    const out = []
    let any = false
    for (let i = 0; i < lines.length; i++) {
      let t = translateLine(lines[i], lang)
      if (!complete(t) && i + 1 < lines.length) {
        const joined = translateLine(lines[i] + ' ' + lines[i + 1], lang)
        if (complete(joined)) { t = joined; i++ }
      }
      if (t != null) any = true
      out.push(t ?? lines[i])
    }
    return any ? out.join('\n') : null
  }

  // essence 名三语解析：feed 名（item.market_name_*）打底 + item_term 覆盖（与 load.ts currencyAlias 派生同序）
  const alias = new Map()
  for (const r of db.prepare('SELECT name_en, market_name_cn, market_name_tw FROM item WHERE market_id IS NOT NULL').all())
    alias.set(r.name_en, { cn: r.market_name_cn, tw: r.market_name_tw })
  for (const r of db.prepare('SELECT term_en, term_cn, term_tw FROM item_term').all())
    alias.set(r.term_en, { cn: r.term_cn, tw: r.term_tw })

  const grpIdx = classGroupIndex()

  const st = {
    classes: 0, mod: 0, essence: 0, socketable: 0, familyLabel: 0,
    weight: 0, exclusion: 0, tag: 0,
    modTotal: 0, modCn: 0, modTw: 0,
    essName: 0, essNameResolved: 0
  }

  // 物品脊柱共享写入器（v4）：essence/socketable 的镶嵌名/精髓名先成为 currency item（脊柱片），
  // item_currency_effect.item_id 硬连接指回。id 由 itemId 确定性 hash——与 build-modifier 已插入的
  // trade2 通货物品收敛到同一行（INSERT OR IGNORE，既有不覆盖）。
  const insItem = db.prepare(
    'INSERT OR IGNORE INTO item (id, kind, class_code, name_en, name_cn, name_tw, base_type_en, base_type_cn, base_type_tw, icon, sort) VALUES (?,?,?,?,?,?,?,?,?,?,?)'
  )
  const upsertCurrency = (name) => {
    const id = itemId('currency', name)
    insItem.run(id, 'currency', 'Currency', name, null, null, null, null, null, null, id)
    return id
  }

  db.exec('BEGIN')

  // 清空做装 solver 域（重复运行幂等）：CRAFT_TABLES 子表在前父表殿后，FK 开启下删除不违约。
  for (const t of CRAFT_TABLES) db.exec(`DELETE FROM ${t}`)
  // modifier_tag 与 trade2 共表，只清 poe2db 行（trade2 行由 modifier writer 维护）。
  db.exec("DELETE FROM modifier_tag WHERE source='poe2db'")

  // ---- item_class（升格全库物品分类主数据）：装备类由 CRAFT_GROUPS 权威排序/分组（覆盖 build-items 先行占位）；粗类 INSERT OR IGNORE ----
  const upClass = db.prepare(
    `INSERT INTO item_class (code, group_code, sort, name_en, name_cn, name_tw) VALUES (?,?,?,?,?,?)
     ON CONFLICT(code) DO UPDATE SET group_code=excluded.group_code, sort=excluded.sort,
       name_en=excluded.name_en, name_cn=excluded.name_cn, name_tw=excluded.name_tw`
  )
  const insCoarse = db.prepare('INSERT OR IGNORE INTO item_class (code, group_code, sort, name_en, name_cn, name_tw) VALUES (?,?,?,?,?,?)')
  const classes = craftObj.classes ?? {}
  for (const [code, c] of Object.entries(classes)) {
    const gi = grpIdx.get(code) ?? { group: 'other', sort: 9999 }
    // 名称权威源 = CLASS_LABELS（§22 对齐 poe2db）；覆盖快照/抓取携带的 label，保证两条构建流命名一致
    const lbl = CLASS_LABELS[code]
    const nameCn = lbl ? lbl[0] : c.label?.cn ?? null
    const nameTw = lbl ? lbl[1] : c.label?.tw ?? null
    upClass.run(code, gi.group, gi.sort, c.label?.en ?? code, nameCn, nameTw)
    st.classes++
  }
  for (const cc of COARSE_CLASSES) insCoarse.run(cc.code, cc.group_code, cc.sort, cc.name_en, cc.name_cn, cc.name_tw)

  // ---- modifier_family（全量维度：所有 mod 行去重 family + FAMILY_LABEL_OVERRIDE 标签）----
  // FK：modifier.family 引用本表，须先建。
  const families = new Set()
  for (const c of Object.values(classes)) {
    const extra = Object.values(c.extra ?? {}).flatMap((e) => [e.prefix, e.suffix, e.implicit])
    for (const arr of [c.prefix, c.suffix, c.desecrated?.prefix, c.desecrated?.suffix, c.corrupted, ...extra]) {
      for (const r of arr ?? []) families.add(r[0])
    }
  }
  const insFam = db.prepare('INSERT OR IGNORE INTO modifier_family (family, name_cn, name_tw) VALUES (?,?,?)')
  for (const family of families) {
    const l = FAMILY_LABEL_OVERRIDE[family]
    const info = insFam.run(family, l?.cn ?? null, l?.tw ?? null)
    if (info.changes) st.familyLabel++
  }

  // ---- modifier（现 craft_mod：normal/desecrated/corrupted 三池统一；stat_id 拆 stat_scope+stat_hash）----
  // 旧库没有 fixed 列时补上
  if (!db.prepare('PRAGMA table_info(modifier)').all().some((c) => c.name === 'fixed'))
    db.exec('ALTER TABLE modifier ADD COLUMN fixed INTEGER NOT NULL DEFAULT 0')
  const insMod = db.prepare(
    'INSERT INTO modifier (class_code, pool, gen, family, name, tier, ilvl, weight, stat_scope, stat_hash, text_en, text_cn, text_tw, fixed) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  )
  const statTemplate = db.prepare('SELECT text_en FROM modifier_stat WHERE hash = ?')
  // 固定值：文字里没有 (a—b) 范围，且数字个数与交易站该 stat 模板的 # 个数一致
  const isFixed = (hash, textEn) => {
    if (hash == null || textEn.includes('\n') || textEn.includes('—')) return 0
    const nums = textEn.match(/\d+(?:\.\d+)?/g)?.length ?? 0
    const slots = statTemplate.get(hash)?.text_en?.split('#').length - 1
    return nums > 0 && nums === slots ? 1 : 0
  }
  const splitStat = (statId) => {
    if (statId == null) return [null, null]
    const i = statId.indexOf('.')
    return i < 0 ? [null, statId] : [statId.slice(0, i), statId.slice(i + 1)]
  }
  const emitMod = (code, pool, gen, row) => {
    // row = [family, name, tier, ilvl, weight, textEn, statId]
    const [family, name, tier, ilvl, weight, textEn, statId] = row
    // 简中优先取 poe2db 简中页原文（aux.textCn）；单页缺译或未抓简中页时回退交易站模板套译
    const cn = aux.textCn?.[textEn] ?? translate(textEn, 'cn')
    const tw = translate(textEn, 'tw')
    const [scope, hash] = splitStat(statId ?? null)
    insMod.run(code, pool, gen, family, name, tier, ilvl, weight, scope, hash, textEn, cn, tw, isFixed(hash, textEn))
    st.mod++
    st.modTotal++
    if (cn != null) st.modCn++
    if (tw != null) st.modTw++
  }
  for (const [code, c] of Object.entries(classes)) {
    // 设计 §13：写库前按独立词缀（modKey）在 (class_code, pool, gen) 内重算 tier，
    // 快照/抓取携带的旧 tier 一律丢弃。essence/socketable 无 tier 概念不动。
    for (const r of recomputeTiers(c.prefix ?? [])) emitMod(code, 'normal', 'prefix', r)
    for (const r of recomputeTiers(c.suffix ?? [])) emitMod(code, 'normal', 'suffix', r)
    for (const r of recomputeTiers(c.desecrated?.prefix ?? [])) emitMod(code, 'desecrated', 'prefix', r)
    for (const r of recomputeTiers(c.desecrated?.suffix ?? [])) emitMod(code, 'desecrated', 'suffix', r)
    for (const r of recomputeTiers(c.corrupted ?? [])) emitMod(code, 'corrupted', 'implicit', r)
    // 其余池（起源之树、探险符文、液化情感等）只进词缀库
    for (const [pool, e] of Object.entries(c.extra ?? {})) {
      for (const gen of ['prefix', 'suffix', 'implicit']) for (const r of recomputeTiers(e[gen] ?? [])) emitMod(code, pool, gen, r)
    }
  }

  // ---- modifier_pool（库里出现的池 + poe2db 页面三语标题；没给标题时英文用池名）----
  const insPool = db.prepare('INSERT INTO modifier_pool (pool, sort, name_en, name_cn, name_tw) VALUES (?,?,?,?,?)')
  const titleOf = new Map((aux.pools ?? []).map((p) => [p.pool, p]))
  const used = db.prepare('SELECT pool, MIN(id) first FROM modifier GROUP BY pool').all()
  for (const { pool, first } of used) {
    const t = titleOf.get(pool)
    insPool.run(pool, t?.sort ?? 1000 + first, t?.en ?? pool, t?.cn ?? null, t?.tw ?? null)
  }

  // ---- item_currency_effect（现 craft_essence + craft_socketable 合并；essence 全类先、socketable 全类后，
  //      与 迁移期 rebuild 脚本 的 effId 序一致——保读侧按 id 重建 essence/socketable 序无损）----
  const insEff = db.prepare(
    'INSERT INTO item_currency_effect (item_id, class_code, kind, gen, is_perfect, removes, stat_id, text_en, text_cn, text_tw) VALUES (?,?,?,?,?,?,?,?,?,?)'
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
      const iid = upsertCurrency(essenceName)
      insEff.run(iid, code, 'essence', gen, isPerfect ? 1 : 0, removes ? 1 : 0, statId ?? null, textEn, cn, tw)
      st.essence++
      st.modTotal++
      if (cn != null) st.modCn++
      if (tw != null) st.modTw++
    }
  }
  for (const [code, c] of Object.entries(classes)) {
    for (const s of c.socketable ?? []) {
      // s = [name, textEn, statId]；镶嵌名（符文/魂晶）经 alias 解析（多数查不到→NULL）
      const [name, textEn, statId] = s
      const cn = translate(textEn, 'cn')
      const tw = translate(textEn, 'tw')
      const iid = upsertCurrency(name)
      insEff.run(iid, code, 'socketable', null, 0, 0, statId ?? null, textEn, cn, tw)
      st.socketable++
      st.modTotal++
      if (cn != null) st.modCn++
      if (tw != null) st.modTw++
    }
  }

  // ---- modifier_weight（{ base:{ gen:{ tmplKey:[w1,w2,...] } } } → 展开；craft-scrape 聚合 poe2db 变体页维度）----
  const insW = db.prepare('INSERT OR IGNORE INTO modifier_weight (base, gen, tmpl_key, tier, weight) VALUES (?,?,?,?,?)')
  const weights = aux.weights ?? {}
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

  // ---- modifier_exclusion（string[][] → (group_no, tmpl_key)；本地维护的游戏互斥机制知识）----
  const insEx = db.prepare('INSERT OR IGNORE INTO modifier_exclusion (group_no, tmpl_key) VALUES (?,?)')
  const exclusions = aux.exclusions ?? []
  exclusions.forEach((grp, gno) => {
    for (const key of grp) {
      const info = insEx.run(gno, key)
      if (info.changes) st.exclusion++
    }
  })

  // ---- modifier_tag（poe2db 侧：byStat/byFamily → kind/key/tag，source='poe2db'）----
  // 键格式统一（与 迁移期 rebuild 脚本 一致）：kind=stat 且 key 为纯数字时加 'stat_' 前缀（对齐 modifier_stat.hash 格式）。
  const insTag = db.prepare("INSERT OR IGNORE INTO modifier_tag (kind, key, tag, source) VALUES (?,?,?,'poe2db')")
  const tags = aux.tags ?? {}
  for (const [key, arr] of Object.entries(tags.byStat ?? {})) {
    const k = /^\d+$/.test(key) ? 'stat_' + key : key
    for (const tag of arr) { const info = insTag.run('stat', k, tag); if (info.changes) st.tag++ }
  }
  for (const [key, arr] of Object.entries(tags.byFamily ?? {})) {
    for (const tag of arr) { const info = insTag.run('family', key, tag); if (info.changes) st.tag++ }
  }

  // ---- item_class v5 扩展元数据回填 ----
  enrichItemClasses(db)

  // ---- meta ----
  const insMeta = db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?,?)')
  insMeta.run('craft_version', craftObj.version ?? '')
  insMeta.run('craft_built_at', new Date().toISOString())

  db.exec('COMMIT')
  // 精髓 / 镶嵌物效果译文改取 poe2db 详情页原文（通货详情已在库时生效；全量重建时由通货详情写库后再取一次）
  st.effectText = fillEffectTextsFromTooltip(db)
  st.searchKey = fillSearchKeys(db, ['item', 'item_class', 'modifier', 'item_currency_effect'])

  st.cnPct = st.modTotal ? Number(((st.modCn / st.modTotal) * 100).toFixed(2)) : 0
  st.twPct = st.modTotal ? Number(((st.modTw / st.modTotal) * 100).toFixed(2)) : 0
  return st
}

export { CRAFT_GROUPS, CLASS_LABELS, FAMILY_LABEL_OVERRIDE, normWeightKey }
