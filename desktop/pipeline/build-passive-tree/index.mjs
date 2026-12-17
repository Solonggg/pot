/**
 * PoE2 官方天赋树数据管线（Schema v7）：
 *   1. 读取 GGG 官方 poe2-skilltree-export@1.0.0 data.json（节点坐标、类型、升华、拓扑边、960 项涂油配方）；
 *   2. 合并 poe2db.tw 中/繁基石与大点页面译文 + 1.0 新升华大点词典 + game.db modifier_stat 小节点词条翻译；
 *   3. 处理 Abyssal Lich (Witch3b) 等 overridePairs 变体升华节点，保留真实官方 skill ID 与拓扑连通边；
 *   4. 写入 shared/data/game.db 的 passive_node / passive_edge 两张表并升级 PRAGMA user_version = 7。
 *
 * 用法：
 *   npm run pipeline:passive-tree
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { INDEX_DDL, PASSIVE_TREE_DDL, PASSIVE_TREE_TABLES, SCHEMA_VERSION } from '../lib/schema.mjs'
import { buildSearchKey } from '../lib/search-key.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../../..')
const DB_PATH = process.env.POT_PASSIVE_DB || resolve(ROOT, 'shared/data/game.db')
const CACHE_DIR = join(HERE, 'cache')

const TREE_VERSION = '1.0.0'
const SOURCES = {
  treeJson: {
    file: `poe2-tree-${TREE_VERSION}.json`,
    url: `https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/${TREE_VERSION}/data.json`
  },
  keystoneCn: { file: 'poe2db-keystone-cn.html', url: 'https://poe2db.tw/cn/Keystone' },
  notableCn: { file: 'poe2db-notable-cn.html', url: 'https://poe2db.tw/cn/Notable' },
  keystoneTw: { file: 'poe2db-keystone-tw.html', url: 'https://poe2db.tw/tw/Keystone' },
  notableTw: { file: 'poe2db-notable-tw.html', url: 'https://poe2db.tw/tw/Notable' }
}

/** 1.0 新增升华大点与极少数 poe2db 标点差异大点的精准三语补全 */
const EXTRA_NOTABLE_I18N = {
  themorrigansbalance: { cn: '莫瑞甘的均衡', tw: '莫瑞甘的均衡' },
  themorigansbalance: { cn: '莫瑞甘的均衡', tw: '莫瑞甘的均衡' },
  themrrigansbalance: { cn: '莫瑞甘的均衡', tw: '莫瑞甘的均衡' },
  warbandtraining: { cn: '战团：历练', tw: '戰團：歷練' },
  warbandmastery: { cn: '战团：专精', tw: '戰團：專精' },
  warbandfighting: { cn: '战团：激斗', tw: '戰團：激鬥' },
  warbandintroduction: { cn: '战团：初阵', tw: '戰團：初陣' },
  weaponmasterymalice: { cn: '武器专精：恶意', tw: '武器專精：惡意' },
  weaponmasteryconviction: { cn: '武器专精：信念', tw: '武器專精：信念' },
  weaponmasteryconsideration: { cn: '武器专精：审慎', tw: '武器專精：審慎' },
  weaponmasterybombardment: { cn: '武器专精：轰击', tw: '武器專精：轟擊' },
  weaponmasteryruin: { cn: '武器专精：毁灭', tw: '武器專精：毀滅' },
  weaponmasterydetermination: { cn: '武器专精：决意', tw: '武器專精：決意' },
  weaponmasterypinpoint: { cn: '武器专精：精准', tw: '武器專精：精準' },
  targetcadigansforge: { cn: '目标：卡迪甘熔炉', tw: '目標：卡迪甘熔爐' },
  targetmaligarosworkshop: { cn: '目标：马雷葛萝工坊', tw: '目標：馬雷葛蘿工坊' },
  targetthelordslabyrinth: { cn: '目标：帝王迷宫', tw: '目標：帝王迷宮' },
  judgejuryandexecutioner: { cn: '审判、裁决与行刑', tw: '審判、裁決與行刑' },
  staylightusecover: { cn: '轻装掩护', tw: '輕裝掩護' },
  cannonsready: { cn: '火炮就位！', tw: '火炮就位！' },
  morganathestormseer: { cn: '风暴先知摩根娜', tw: '風暴先知摩根娜' },
  stewardofkulemak: { cn: '库勒马克管家', tw: '庫勒馬克管家' },
  unwillingoffering: { cn: '非愿奉献', tw: '非願奉獻' },
  rupturetheflesh: { cn: '撕裂血肉', tw: '撕裂血肉' },
  umbralwell: { cn: '幽影之井', tw: '幽影之井' }
}

/** 职业起始点与小天赋常见词组中繁映射 */
const SMALL_NAME_I18N = {
  attribute: ['属性', '屬性'],
  strength: ['力量', '力量'],
  dexterity: ['敏捷', '敏捷'],
  intelligence: ['智慧', '智慧'],
  'jewel socket': ['珠宝插槽', '珠寶插槽'],
  'maximum life': ['最大生命', '最大生命'],
  'maximum energy shield': ['最大能量护盾', '最大能量護盾'],
  'maximum mana': ['最大魔力', '最大魔力'],
  'attack speed': ['攻击速度', '攻擊速度'],
  'cast speed': ['施法速度', '施法速度'],
  'attack damage': ['攻击伤害', '攻擊傷害'],
  'spell damage': ['法术伤害', '法術傷害'],
  'physical damage': ['物理伤害', '物理傷害'],
  'elemental damage': ['元素伤害', '元素傷害'],
  'lightning damage': ['闪电伤害', '閃電傷害'],
  'cold damage': ['冰霜伤害', '冰霜傷害'],
  'fire damage': ['火焰伤害', '火焰傷害'],
  'chaos damage': ['混沌伤害', '混沌傷害'],
  'projectile damage': ['投射物伤害', '投射物傷害'],
  'melee damage': ['近战伤害', '近戰傷害'],
  'minion damage': ['召唤物伤害', '召喚物傷害'],
  'minion life': ['召唤物生命', '召喚物生命'],
  'critical hit chance': ['暴击率', '暴擊率'],
  'critical damage bonus': ['暴击伤害加成', '暴擊傷害加成'],
  'evasion rating': ['闪避值', '閃避值'],
  'evasion': ['闪避', '閃避'],
  'armour': ['护甲', '護甲'],
  'energy shield': ['能量护盾', '能量護盾'],
  'evasion and energy shield': ['闪避与能量护盾', '閃避與能量護盾'],
  'armour and evasion': ['护甲与闪避', '護甲與閃避'],
  'armour and energy shield': ['护甲与能量护盾', '護甲與能量護盾'],
  'movement speed': ['移动速度', '移動速度'],
  'mana regeneration': ['魔力回复', '魔力回復'],
  'life regeneration': ['生命回复', '生命回復'],
  'block chance': ['格挡率', '格擋率'],
  'elemental resistances': ['元素抗性', '元素抗性'],
  'chaos resistance': ['混沌抗性', '混沌抗性'],
  'poison damage': ['中毒伤害', '中毒傷害'],
  'bleeding damage': ['流血伤害', '流血傷害'],
  'trap damage': ['陷阱伤害', '陷阱傷害'],
  'totem damage': ['图腾伤害', '圖騰傷害'],
  'area of effect': ['范围效果', '範圍效果'],
  'bow damage': ['弓伤害', '弓傷害'],
  'crossbow damage': ['战弩伤害', '戰弩傷害'],
  'spear damage': ['长矛伤害', '長矛傷害'],
  'dagger damage': ['匕首伤害', '匕首傷害'],
  'sword damage': ['剑类伤害', '劍類傷害'],
  'quarterstaff damage': ['节杖伤害', '節杖傷害'],
  'mace damage': ['锤类伤害', '錘類傷害'],
  'axe damage': ['斧类伤害', '斧類傷害'],
  'claw damage': ['爪类伤害', '爪類傷害'],
  'stun buildup': ['眩晕累积', '眩暈累積'],
  'freeze buildup': ['冰冻累积', '冰凍累積'],
  'shock chance': ['感电几率', '感電機率'],
  'ignite chance': ['点燃几率', '點燃機率'],
  'deflection': ['偏斜', '偏斜'],
  'deflection and evasion': ['偏斜与闪避', '偏斜與閃避'],
  'warcry speed': ['战吼速度', '戰吼速度'],
  'skill effect duration': ['技能效果持续时间', '技能效果持續時間'],
  'curse effect': ['诅咒效果', '詛咒效果'],
  'spirit': ['精魂', '精魂'],
  'marauder': ['野蛮人/战士起点', '野蠻人/戰士起點'],
  'witch': ['女巫/魔巫起点', '女巫/魔巫起點'],
  'ranger': ['游侠/女猎手起点', '遊俠/女獵手起點'],
  'duelist': ['决斗者/佣兵起点', '決鬥者/傭兵起點'],
  'six': ['暗影/武僧起点', '暗影/武僧起點'],
  'templar': ['圣堂/德鲁伊起点', '聖堂/德魯伊起點']
}

const ASCENDANCY_CN_TW = {
  'Master at Arms': ['武器大师', '武器大師'],
  Knight: ['骑士', '騎士'],
  Infiltrator: ['潜行者', '潛行者'],
  Assassin: ['刺客', '刺客'],
  'Acolyte of Chayula': ['夏乌拉侍僧', '夏烏拉侍僧'],
  Invoker: ['唤雷师', '喚雷師'],
  'Martial Artist': ['武术家', '武術家'],
  Deadeye: ['锐眼', '銳眼'],
  Pathfinder: ['追猎者', '追獵者'],
  Infernalist: ['炼狱师', '煉獄師'],
  'Blood Mage': ['血法师', '血法師'],
  Lich: ['巫妖', '巫妖'],
  'Abyssal Lich': ['深渊巫妖', '深淵巫妖'],
  'Gemling Legionnaire': ['宝石军团', '寶石軍團'],
  Tactician: ['战术家', '戰術家'],
  Witchhunter: ['猎巫人', '獵巫人'],
  Titan: ['泰坦', '泰坦'],
  Warbringer: ['战乱使者', '戰亂使者'],
  'Smith of Kitava': ['奇塔弗铁匠', '奇塔弗鐵匠'],
  Amazon: ['亚马逊', '亞馬遜'],
  'Spirit Walker': ['灵行者', '靈行者'],
  Ritualist: ['祭司', '祭司'],
  Stormweaver: ['织风者', '織風者'],
  'Disciple of Varashta': ['瓦拉什塔信徒', '瓦拉什塔信徒'],
  Chronomancer: ['时空法师', '時空法師'],
  Shaman: ['萨满', '薩滿'],
  Oracle: ['先知', '先知']
}

function normKey(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

function cleanMarkup(s) {
  return String(s || '')
    .replace(/\[([^\]|]+)\|([^\]]+)\]/g, '$2')
    .replace(/\[([^\]]+)\]/g, '$1')
    .replace(/\r/g, '')
    .trim()
}

function splitStats(rawStats) {
  const out = []
  for (const line of rawStats || []) {
    for (const part of cleanMarkup(line).split('\n')) {
      const t = part.trim()
      if (t) out.push(t)
    }
  }
  return out
}

function stripTags(s) {
  return String(s || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

function parsePoe2dbCards(html) {
  const out = new Map()
  const parts = html.split('<div class="flex-grow-1 ms-2">')
  for (let i = 1; i < parts.length; i++) {
    const chunk = parts[i].slice(0, 3000)
    const m = chunk.match(/<a class="PassiveSkills"[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/)
    if (!m) continue
    const slug = m[1].replace(/^\/(?:cn|tw|us)\//, '')
    const name = stripTags(m[2])
    const stats = []
    for (const sm of chunk.matchAll(/<div class="implicitMod">([\s\S]*?)<\/div>/g)) {
      for (const line of sm[1].split(/<br\s*\/?>/i)) {
        const t = stripTags(line)
        if (t) stats.push(t)
      }
    }
    const k = normKey(slug)
    if (!out.has(k)) out.set(k, { slug, name, stats })
  }
  return out
}

async function ensureCached(spec) {
  mkdirSync(CACHE_DIR, { recursive: true })
  const dest = join(CACHE_DIR, spec.file)
  if (existsSync(dest)) return readFileSync(dest, 'utf8')
  console.log(`[passive-tree] fetching ${spec.url} ...`)
  const res = await fetch(spec.url, { headers: { 'User-Agent': 'Pot/0.1 (+https://github.com/Solonggg/pot)' } })
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${spec.url}`)
  const text = await res.text()
  writeFileSync(dest, text, 'utf8')
  return text
}

/** 用 game.db modifier_stat 构建词条模板翻译查找表（把数值归一为 #，匹配后回填原数值） */
function loadStatTranslator(db) {
  const map = new Map()
  const normTmpl = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
      .replace(/\s+/g, ' ')
      .trim()

  for (const r of db.prepare('SELECT text_en, text_cn, text_tw FROM modifier_stat WHERE text_cn IS NOT NULL').all()) {
    const k = normTmpl(r.text_en)
    if (!map.has(k)) map.set(k, { cn: r.text_cn, tw: r.text_tw || r.text_cn })
  }

  return (lineEn, lang) => {
    const nums = []
    const k = lineEn
      .toLowerCase()
      .replace(/[+-]?\d+(?:\.\d+)?/g, (m) => {
        nums.push(m)
        return '#'
      })
      .replace(/\s+/g, ' ')
      .trim()
    const hit = map.get(k)
    if (!hit) return null
    let i = 0
    const tmpl = lang === 'tw' ? hit.tw : hit.cn
    return tmpl.replace(/[+-]?#/g, (tok) => {
      const val = nums[i++]
      if (val === undefined) return tok
      if (tok.startsWith('+') && !val.startsWith('+') && !val.startsWith('-')) return '+' + val
      return val
    })
  }
}

function classifyNode(n) {
  if (n.isMastery) return 'mastery'
  if (n.classStartIndex !== undefined) return 'class_start'
  if (n.isAscendancyStart) return 'asc_start'
  if (n.ascendancyId) return n.isNotable ? 'asc_notable' : 'asc_small'
  if (n.isKeystone) return 'keystone'
  if (n.isNotable) return 'notable'
  if (n.isJewelSocket) return 'jewel'
  return 'small'
}

export async function runBuildPassiveTree({ dbPath = DB_PATH } = {}) {
  if (!existsSync(dbPath)) throw new Error(`[passive-tree] 找不到数据库：${dbPath}`)
  const [treeRaw, keyCnHtml, notCnHtml, keyTwHtml, notTwHtml] = await Promise.all([
    ensureCached(SOURCES.treeJson),
    ensureCached(SOURCES.keystoneCn),
    ensureCached(SOURCES.notableCn),
    ensureCached(SOURCES.keystoneTw),
    ensureCached(SOURCES.notableTw)
  ])

  const tree = JSON.parse(treeRaw)
  const cnCards = new Map([...parsePoe2dbCards(notCnHtml), ...parsePoe2dbCards(keyCnHtml)])
  const twCards = new Map([...parsePoe2dbCards(notTwHtml), ...parsePoe2dbCards(keyTwHtml)])

  // ascendancyId -> official EN name
  const ascNameById = new Map()
  let abyssalLichDef = null
  for (const c of tree.classes || []) {
    for (const a of c.ascendancies || []) {
      if (!a || !a.id || !a.name) continue
      ascNameById.set(a.id, a.name)
      if (a.id === 'Witch3b') abyssalLichDef = a
    }
  }

  const db = new DatabaseSync(dbPath)
  try {
    const translateStat = loadStatTranslator(db)

    const rawNodes = tree.nodes || {}
    const skillByKey = new Map()
    const nodeRows = new Map()

    const localizeNode = (n, kind, ascNameEn) => {
      const nameEn = String(n.name || '').trim() || (kind === 'jewel' ? 'Jewel Socket' : kind === 'asc_start' ? ascNameEn || '' : '')
      const statsEn = splitStats(n.stats)
      const nk = normKey(nameEn)

      let nameCn = nameEn
      let nameTw = nameEn
      let statsCn = null
      let statsTw = null

      if (kind === 'asc_start' && ascNameEn && ASCENDANCY_CN_TW[ascNameEn]) {
        ;[nameCn, nameTw] = ASCENDANCY_CN_TW[ascNameEn]
      } else if (cnCards.has(nk) || twCards.has(nk)) {
        const cHit = cnCards.get(nk)
        const tHit = twCards.get(nk)
        if (cHit) {
          nameCn = cHit.name
          if (cHit.stats.length) statsCn = cHit.stats
        }
        if (tHit) {
          nameTw = tHit.name
          if (tHit.stats.length) statsTw = tHit.stats
        }
        if (!tHit && cHit) {
          nameTw = nameCn
          statsTw = statsCn
        }
      } else if (EXTRA_NOTABLE_I18N[nk]) {
        nameCn = EXTRA_NOTABLE_I18N[nk].cn
        nameTw = EXTRA_NOTABLE_I18N[nk].tw
      } else if (SMALL_NAME_I18N[nameEn.toLowerCase()]) {
        ;[nameCn, nameTw] = SMALL_NAME_I18N[nameEn.toLowerCase()]
      }

      if (!statsCn) {
        statsCn = statsEn.map((line) => translateStat(line, 'cn') || line)
      }
      if (!statsTw) {
        statsTw = statsEn.map((line) => translateStat(line, 'tw') || line)
      }

      const recipe = Array.isArray(n.recipe) && n.recipe.length > 0 ? n.recipe : null
      const searchKey = buildSearchKey(
        [nameEn, ascNameEn || '', ...statsEn].join(' '),
        [nameCn, ascNameEn && ASCENDANCY_CN_TW[ascNameEn]?.[0] || '', ...statsCn],
        [nameTw, ascNameEn && ASCENDANCY_CN_TW[ascNameEn]?.[1] || '', ...statsTw]
      )

      const icon = kind === 'mastery' ? (n.activeEffectImage || null) : (n.icon || null)
      return {
        skill: Number(n.skill),
        kind,
        ascendancyId: n.ascendancyId || null,
        ascendancyName: ascNameEn || null,
        x: Math.round(Number(n.x || 0) * 100) / 100,
        y: Math.round(Number(n.y || 0) * 100) / 100,
        icon,
        isBlighted: n.isBlighted ? 1 : 0,
        linkedSkills: null,
        nameEn,
        nameCn,
        nameTw,
        statsEn,
        statsCn,
        statsTw,
        recipe,
        searchKey
      }
    }

    for (const [key, n] of Object.entries(rawNodes)) {
      if (!n || n.skill == null) continue
      const skill = Number(n.skill)
      skillByKey.set(String(key), skill)
      skillByKey.set(String(skill), skill)
      // 跳过无名字的占位未开放升华节点（如 Marauder/Templar/Ranger2/Shadow3/Duelist3/Druid3 占位）
      if (n.ascendancyId && !ascNameById.has(n.ascendancyId)) continue
      const kind = classifyNode(n)
      const ascNameEn = n.ascendancyId ? ascNameById.get(n.ascendancyId) || null : null
      nodeRows.set(skill, localizeNode(n, kind, ascNameEn))
    }

    // 收集去重无向拓扑边（不含 mastery 装饰簇心边；保留官方弯曲轨道圆心 arc_cx/arc_cy）
    const edgeMap = new Map()
    const addEdge = (a, b, arcCx = null, arcCy = null) => {
      if (!a || !b || a === b) return
      const na = nodeRows.get(a)
      const nb = nodeRows.get(b)
      if (!na || !nb) return
      if (na.kind === 'mastery' || nb.kind === 'mastery') return
      const lo = a < b ? a : b
      const hi = a < b ? b : a
      const key = `${lo}:${hi}`
      const prev = edgeMap.get(key)
      if (!prev) {
        edgeMap.set(key, { a: lo, b: hi, arcCx, arcCy })
      } else if (prev.arcCx == null && arcCx != null) {
        prev.arcCx = arcCx
        prev.arcCy = arcCy
      }
    }

    for (const [key, n] of Object.entries(rawNodes)) {
      if (!n || n.skill == null) continue
      const fromSkill = Number(n.skill)
      const fromRow = nodeRows.get(fromSkill)
      if (!fromRow) continue

      // Mastery 装饰簇心节点不进拓扑边，改记录其关联的可加点簇内节点供渲染高亮
      if (fromRow.kind === 'mastery') {
        const linked = new Set()
        for (const tk of [...(n.out || []), ...(n.in || [])]) {
          const ts = skillByKey.get(String(tk))
          if (ts != null && nodeRows.get(ts) && nodeRows.get(ts).kind !== 'mastery') linked.add(ts)
        }
        fromRow.linkedSkills = linked.size > 0 ? [...linked] : null
        continue
      }

      const isAsc = Boolean(n.ascendancyId)
      if (n.hideConnection && !isAsc) continue

      // 优先读取 official connections[] 中的弯曲轨道圆心 (orbit != 0)
      const curvedByTarget = new Map()
      for (const c of n.connections || []) {
        if (!c || !c.orbit || c.orbit === 0 || c.orbitX == null || c.orbitY == null) continue
        const ts = skillByKey.get(String(c.to))
        if (ts != null) {
          curvedByTarget.set(ts, [
            Math.round(Number(c.orbitX) * 100) / 100,
            Math.round(Number(c.orbitY) * 100) / 100
          ])
        }
      }

      for (const targetKey of [...(n.out || []), ...(n.in || [])]) {
        const targetNode = rawNodes[String(targetKey)]
        if (!targetNode) continue
        if (targetNode.hideConnection && !targetNode.ascendancyId) continue
        const toSkill = skillByKey.get(String(targetKey))
        if (toSkill != null) {
          const arc = curvedByTarget.get(toSkill)
          addEdge(fromSkill, toSkill, arc ? arc[0] : null, arc ? arc[1] : null)
        }
      }
    }

    // 写入 Abyssal Lich (Witch3b) 变体升华覆写节点及其与 Witch3 的拓扑边
    if (abyssalLichDef && abyssalLichDef.overridePairs) {
      const overrides = tree.skillOverrides || {}
      const ovEntries = Object.entries(abyssalLichDef.overridePairs)
      const lichToAbyssal = new Map()
      for (const [origKey, ovSkill] of ovEntries) {
        const origNode = rawNodes[String(origKey)]
        const ovDef = overrides[String(ovSkill)]
        if (!origNode || !ovDef) continue
        const skill = Number(ovSkill)
        lichToAbyssal.set(Number(origNode.skill), skill)
        const synthetic = {
          ...origNode,
          skill,
          name: ovDef.name || origNode.name,
          icon: ovDef.icon || origNode.icon,
          stats: ovDef.stats || origNode.stats,
          isNotable: ovDef.isNotable ?? origNode.isNotable,
          ascendancyId: 'Witch3b'
        }
        nodeRows.set(skill, localizeNode(synthetic, synthetic.isNotable ? 'asc_notable' : 'asc_small', 'Abyssal Lich'))
      }
      // 连接覆写节点与原有 Witch3 邻接节点（继承弯曲轨道圆心）
      for (const [origKey, ovSkill] of ovEntries) {
        const origNode = rawNodes[String(origKey)]
        if (!origNode) continue
        const fromSkill = Number(ovSkill)
        const curvedByOrigTarget = new Map()
        for (const c of origNode.connections || []) {
          if (!c || !c.orbit || c.orbit === 0 || c.orbitX == null || c.orbitY == null) continue
          const ts = skillByKey.get(String(c.to))
          if (ts != null) {
            curvedByOrigTarget.set(ts, [
              Math.round(Number(c.orbitX) * 100) / 100,
              Math.round(Number(c.orbitY) * 100) / 100
            ])
          }
        }
        for (const targetKey of [...(origNode.out || []), ...(origNode.in || [])]) {
          const origTarget = skillByKey.get(String(targetKey))
          if (origTarget == null) continue
          const mapped = lichToAbyssal.get(origTarget) ?? origTarget
          const arc = curvedByOrigTarget.get(origTarget)
          addEdge(fromSkill, mapped, arc ? arc[0] : null, arc ? arc[1] : null)
        }
      }
    }

    db.exec('PRAGMA foreign_keys = ON;')
    db.exec('BEGIN')
    try {
      for (const tbl of PASSIVE_TREE_TABLES) db.exec(`DROP TABLE IF EXISTS ${tbl}`)
      db.exec(PASSIVE_TREE_DDL)
      db.exec(INDEX_DDL)

      const insNode = db.prepare(`
        INSERT INTO passive_node (
          skill, kind, ascendancy_id, ascendancy_name, x, y, icon, is_blighted, linked_skills_json,
          name_en, name_cn, name_tw, stats_en, stats_cn, stats_tw, recipe_json, search_key
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      `)
      for (const r of nodeRows.values()) {
        insNode.run(
          r.skill,
          r.kind,
          r.ascendancyId,
          r.ascendancyName,
          r.x,
          r.y,
          r.icon,
          r.isBlighted,
          r.linkedSkills ? JSON.stringify(r.linkedSkills) : null,
          r.nameEn,
          r.nameCn,
          r.nameTw,
          JSON.stringify(r.statsEn),
          JSON.stringify(r.statsCn),
          JSON.stringify(r.statsTw),
          r.recipe ? JSON.stringify(r.recipe) : null,
          r.searchKey
        )
      }

      const insEdge = db.prepare('INSERT INTO passive_edge (a, b, arc_cx, arc_cy) VALUES (?, ?, ?, ?)')
      for (const e of edgeMap.values()) {
        insEdge.run(e.a, e.b, e.arcCx, e.arcCy)
      }

      const upMeta = db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)')
      upMeta.run('schema_version', String(SCHEMA_VERSION))
      upMeta.run('passive_tree_version', TREE_VERSION)
      upMeta.run('passive_tree_built_at', new Date().toISOString())
      upMeta.run(
        'schema_note',
        'v8 物品中心 32 表：在 v7 基础上为官方 1.0 天赋树补齐节点图集图标、Mastery 簇心纹章与弧形轨道圆心坐标；详见 pipeline/lib/schema.mjs 与 doc/architecture/database/design.md'
      )
      db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }

    const fk = db.prepare('PRAGMA foreign_key_check').all()
    if (fk.length > 0) throw new Error(`[passive-tree] foreign_key_check 违规: ${JSON.stringify(fk[0])}`)
    const qc = db.prepare('PRAGMA quick_check').get()
    if (Object.values(qc)[0] !== 'ok') throw new Error(`[passive-tree] quick_check 失败: ${JSON.stringify(qc)}`)
    db.exec('ANALYZE')

    const curvedEdges = [...edgeMap.values()].filter((e) => e.arcCx != null).length
    const stats = {
      nodes: nodeRows.size,
      edges: edgeMap.size,
      curvedEdges,
      masteries: [...nodeRows.values()].filter((r) => r.kind === 'mastery').length,
      keystones: [...nodeRows.values()].filter((r) => r.kind === 'keystone').length,
      notables: [...nodeRows.values()].filter((r) => r.kind === 'notable').length,
      ascNotables: [...nodeRows.values()].filter((r) => r.kind === 'asc_notable').length,
      recipes: [...nodeRows.values()].filter((r) => r.recipe != null).length
    }
    console.log(`[passive-tree] ✓ 写入 ${dbPath} (v${SCHEMA_VERSION}):`, stats)
    return stats
  } finally {
    db.close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runBuildPassiveTree().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
