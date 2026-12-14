/**
 * PoE2 tooltip UI 资产切片本地化模块（头框 / 分隔线）。
 *
 * 背景见 doc/requirements/completed/20260711-poe-tooltip-fidelity.md 与
 * doc/research/evidence/tooltip/official-item-popup-facts.json：tooltip 100% 还原需要游戏原版
 * UI 切片（头框三段、分隔线、宝石标题条），poe2db 再托管了这些原图。
 *
 * 流程：
 *   1) 固定清单（UI_ASSETS，非爬取）：每个逻辑资产给出首选 + 备选源相对路径；
 *   2) 逐 URL 探测：先 webp 后 png（复用 http.mjs 的 fetchBinary，带 Referer 与磁盘缓存）；
 *      首选缺则退备选；
 *   3) 下载入 shared/assets/ui/，本地文件名 = 逻辑名 + 实际格式扩展名（格式诚实：
 *      按下载字节的魔数判定 webp/png，不盲信 URL 后缀）；
 *   4) 产出 shared/assets/ui/manifest.json：{ "<逻辑名>": "<实际文件名含扩展名（裸名不含目录）>" }，
 *      渲染层同事按逻辑名从 manifest 取实际文件；
 *   5) 校验：每个 manifest 值对应文件存在、非空、魔数合法；14 组逻辑资产中允许
 *      ui_divider_gem_big 缺失，其余（首选或备选命中）必须齐。
 *
 * 资产命名契约（渲染层引用，不可擅改）：见 UI_ASSETS。头框逻辑名带 _left/_middle/_right
 * 后缀（如 ui_header_double_unique_left），单文件逻辑名即组名（如 ui_sep_normal）。
 *
 * author: wangjie
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { resolve } from 'node:path'
import { fetchBinary } from './http.mjs'

/** poe2db CDN 图片域名（poe2db.tw 主站对图片返回 403，唯 cdn 子域放行）。 */
const CDN = 'https://cdn.poe2db.tw'

/** 三段切片的部件顺序。 */
const LMR = ['left', 'middle', 'right']

/**
 * 固定资产清单。
 *   base     逻辑名前缀（组名）
 *   group    true=三段切片（left/middle/right），false=单文件
 *   primary  首选源相对路径模板（{p}=left|middle|right，{P}=Left|Middle|Right）
 *   fallback 备选源相对路径模板；null 表示无备选
 *   optional true=允许整组缺失（不计为校验失败）
 */
const UI_ASSETS = [
  // —— 头框：三段切片（中段横向平铺）——
  {
    base: 'ui_header_normal',
    group: true,
    primary: '/image/item/popup2/header-normal-{p}.webp',
    fallback: '/image/Art/2DArt/UIImages/InGame/ItemsHeaderWhite{P}.webp'
  },
  {
    base: 'ui_header_magic',
    group: true,
    primary: '/image/Art/2DArt/UIImages/InGame/ItemsHeaderMagic{P}.webp',
    fallback: null
  },
  {
    base: 'ui_header_double_rare',
    group: true,
    primary: '/image/item/popup2/header-double-rare-{p}.webp',
    fallback: '/image/Art/2DArt/UIImages/InGame/ItemsHeaderRare{P}.webp'
  },
  {
    base: 'ui_header_double_unique',
    group: true,
    primary: '/image/item/popup2/header-double-unique-{p}.webp',
    fallback: '/image/Art/2DArt/UIImages/InGame/ItemsHeaderUnique{P}.webp'
  },
  {
    base: 'ui_header_single_rare',
    group: true,
    primary: '/image/Art/2DArt/UIImages/InGame/ItemsHeaderRareSingleLine{P}.webp',
    fallback: null
  },
  {
    base: 'ui_header_single_unique',
    group: true,
    primary: '/image/Art/2DArt/UIImages/InGame/ItemsHeaderUniqueSingleLine{P}.webp',
    fallback: null
  },
  {
    base: 'ui_header_currency',
    group: true,
    primary: '/image/item/popup2/header-currency-{p}.webp',
    fallback: '/image/Art/2DArt/UIImages/InGame/ItemsHeaderCurrency{P}.webp'
  },
  {
    base: 'ui_header_gem',
    group: true,
    primary: '/image/Art/2DArt/UIImages/InGame/ItemsHeaderGem{P}.webp',
    fallback: null
  },
  // —— 宝石 smart hover 标题条（单文件，高 54px）——
  {
    base: 'ui_gemhover_title',
    group: false,
    primary:
      '/image/art/textures/interface/2d/2dart/uiimages/ingame/smarthover/gemhovertitle.webp',
    fallback: null
  },
  // —— 宝石分隔线 ——
  {
    base: 'ui_divider_gem_small',
    group: false,
    primary: '/image/item/popup2/gem-background/divider-small.webp',
    fallback: '/image/item/popup/seperator-gem.webp'
  },
  {
    base: 'ui_divider_gem_big',
    group: false,
    primary: '/image/item/popup2/gem-background/divider-big.webp',
    fallback: null,
    optional: true // 缺则省略
  },
  // —— 装备 / 通货分隔线 ——
  {
    base: 'ui_sep_normal',
    group: false,
    primary: '/image/item/popup/seperator-normal.webp',
    fallback: null
  },
  {
    base: 'ui_sep_currency',
    group: false,
    primary: '/image/item/popup/seperator-currency.webp',
    fallback: null
  },
  {
    base: 'ui_sep_unique',
    group: false,
    primary: '/image/item/popup/seperator-unique.webp',
    fallback: null
  }
]

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)

/** 按魔数判定图像格式：webp（RIFF….WEBP）/ png（89 50 4E 47）/ 非法返回 null。 */
function detectFormat(buf) {
  if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp'
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'png'
  }
  return null
}

/** 模板 → 去扩展名的相对路径（替换部件占位符）。 */
function fillTemplate(tpl, part) {
  let p = tpl
  if (part) p = p.replace(/\{p\}/g, part).replace(/\{P\}/g, cap(part))
  return p.replace(/\.(webp|png)$/i, '')
}

/**
 * 逐候选源 × 逐格式（先 webp 后 png）探测下载单个文件。
 * @returns {Promise<null | {buffer:Buffer, fmt:string, via:'primary'|'fallback', url:string}>}
 */
async function resolveFile(asset, part) {
  const candidates = []
  if (asset.primary) candidates.push({ via: 'primary', tpl: asset.primary })
  if (asset.fallback) candidates.push({ via: 'fallback', tpl: asset.fallback })

  for (const c of candidates) {
    const pathNoExt = fillTemplate(c.tpl, part)
    for (const ext of ['webp', 'png']) {
      const url = `${CDN}${pathNoExt}.${ext}`
      try {
        const { buffer } = await fetchBinary(url)
        const fmt = detectFormat(buffer)
        if (fmt) return { buffer, fmt, via: c.via, url }
        // 魔数非法：视为无效，继续下一候选
      } catch {
        // 404 / 网络失败：继续下一候选
      }
    }
  }
  return null
}

/**
 * 构建全部 UI 资产：下载入 assetsDir、写 ui-manifest.json、校验。
 * @param {{ assetsDir:string, log?:(...a:any[])=>void }} opts
 * @returns {Promise<{ manifest:object, stats:object, validation:object }>}
 */
export async function buildUiAssets({ assetsDir, log = () => {} }) {
  if (!existsSync(assetsDir)) mkdirSync(assetsDir, { recursive: true })
  const manifestPath = resolve(assetsDir, 'manifest.json')

  const manifest = {}
  const perGroup = {} // 组名 → 'primary' | 'fallback' | 'missing'
  const missingFiles = [] // 逻辑名列表
  let filesExpected = 0
  let filesOk = 0

  for (const asset of UI_ASSETS) {
    const parts = asset.group ? LMR : [null]
    let groupVia = null // 组内首个命中的来源层级
    let groupMissing = false

    for (const part of parts) {
      const logical = part ? `${asset.base}_${part}` : asset.base
      filesExpected++
      const r = await resolveFile(asset, part)
      if (!r) {
        groupMissing = true
        missingFiles.push(logical)
        continue
      }
      const file = `${logical}.${r.fmt}`
      writeFileSync(resolve(assetsDir, file), r.buffer)
      manifest[logical] = file
      filesOk++
      if (!groupVia) groupVia = r.via
    }

    if (groupMissing) {
      // 允许缺失的组（如 ui_divider_gem_big）：命中部分记来源，全缺记 missing
      perGroup[asset.base] = groupVia ? `${groupVia}(partial)` : 'missing'
    } else {
      perGroup[asset.base] = groupVia
    }
  }

  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')

  // —— 自愈：ui/ 目录保留 manifest 描述的切片、manifest.json 与异界静态图标（atlas-*）；
  //    删除其余未登记的遗留文件，避免误删手工维护的异界图标 ——
  const keep = new Set([...Object.values(manifest), 'manifest.json'])
  let pruned = 0
  for (const name of readdirSync(assetsDir)) {
    const p = resolve(assetsDir, name)
    if (statSync(p).isFile() && !keep.has(name) && !name.startsWith('atlas-')) {
      rmSync(p)
      pruned++
    }
  }

  // —— 校验：每个 manifest 值对应文件存在、非空、魔数合法 ——
  const vErrors = []
  for (const [logical, file] of Object.entries(manifest)) {
    if (typeof file !== 'string' || file.includes('/') || file.includes(':')) {
      vErrors.push(`${logical}: 非文件名 → ${file}`)
      continue
    }
    const p = resolve(assetsDir, file)
    if (!existsSync(p) || statSync(p).size === 0) {
      vErrors.push(`${logical}: 文件缺失或为空 → ${file}`)
      continue
    }
    if (!detectFormat(readFileSync(p))) vErrors.push(`${logical}: 魔数非法 → ${file}`)
  }

  // —— 校验：必需组必须齐（仅 optional 组允许整组缺失）——
  for (const asset of UI_ASSETS) {
    if (asset.optional) continue
    const parts = asset.group ? LMR : [null]
    for (const part of parts) {
      const logical = part ? `${asset.base}_${part}` : asset.base
      if (!manifest[logical]) vErrors.push(`${logical}: 必需资产缺失（首选与备选均未命中）`)
    }
  }

  // ui/ 目录体积与文件数（排除 manifest.json）
  let uiBytes = 0
  let uiFiles = 0
  for (const name of readdirSync(assetsDir)) {
    if (name === 'manifest.json') continue
    const st = statSync(resolve(assetsDir, name))
    if (st.isFile()) {
      uiBytes += st.size
      uiFiles++
    }
  }

  const validation = {
    checked: Object.keys(manifest).length,
    ok: Object.keys(manifest).length - vErrors.length,
    bad: vErrors.length,
    errors: vErrors.slice(0, 20)
  }

  const stats = {
    logicalGroups: UI_ASSETS.length,
    filesExpected,
    filesOk,
    filesMissing: missingFiles.length,
    pruned,
    perGroup,
    missing: missingFiles,
    fileCount: uiFiles,
    totalSize: `${(uiBytes / 1024).toFixed(1)} KB`,
    manifestPath
  }

  log(
    `UI 资产：逻辑组 ${UI_ASSETS.length}，文件 ${filesOk}/${filesExpected} 命中` +
      (missingFiles.length ? `，缺失 ${missingFiles.length}（${missingFiles.join(', ')}）` : '') +
      `；${uiFiles} 文件 ${(uiBytes / 1024).toFixed(1)} KB`
  )
  if (vErrors.length) {
    log(`❌ UI 资产校验失败 ${vErrors.length} 处：`)
    for (const e of vErrors.slice(0, 20)) log('   ' + e)
  } else {
    log(`✅ UI 资产校验通过：${validation.checked} 个 manifest 引用全部合法`)
  }

  return { manifest, stats, validation }
}
