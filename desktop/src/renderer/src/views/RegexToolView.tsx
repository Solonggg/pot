import { useEffect, useMemo, useRef, useState } from 'react'
import { modifier } from '../modifier'
import { craftClasses, classLabel } from '../modifier/craft'
import type { DisplayLang, StatSuggestion } from '../modifier/match'
import { GAME_SEARCH_LIMIT } from '@shared/regex-tool'
import { compileGroups, previewCompiledGroups, type ConditionGroup } from '@shared/regex-tool/groups'
import { buildScenePool, poolCorpus, POOL_CLASS_CODES } from '@shared/regex-tool/pool'
import {
  buildVendorRegex,
  composeSearchString,
  quoteVendorFragment,
  VENDOR_CATEGORIES,
  type VendorFilters,
  type VendorRarity
} from '@shared/regex-tool/vendor'
import { buildWaystoneRegex, type WaystoneFilters } from '@shared/regex-tool/waystone'
import { buildTabletRegex, type TabletFilters } from '@shared/regex-tool/tablet'
import { BUILTIN_FAVORITES, builtinOutput, type BuiltinFavorite, type BuiltinStage } from '@shared/regex-tool/builtin-favorites'
import type { RegexPreset, RegexScene, RegexClientLang } from '@shared/regex-presets'
import { AffixPicker } from './regex/AffixPicker'
import { PoolAffixPicker } from './regex/PoolAffixPicker'
import { GroupEditor } from './regex/GroupEditor'
import { useAppStore } from '../store'
import { t } from '../i18n'
import { PageTabs } from '../components/PageTabs'

/** UI 顶部标签：五个编辑场景 + 收藏页 */
type SceneTab = RegexScene | 'favorites'

const EDIT_SCENES: RegexScene[] = ['general', 'vendor', 'waystone', 'tablet', 'relic']
/** 场景页签图标（游戏物品图标）；收藏无对应图标。 */
const SCENE_ICONS: Partial<Record<SceneTab, string>> = {
  general: 'item-icons/currencyrerollrare.webp',
  vendor: 'item-icons/coinpiletier2.webp',
  waystone: 'item-icons/endgamemap1.webp',
  tablet: 'item-icons/precursortabletgeneric.webp',
  relic: 'item-icons/relicbase1x2.webp'
}
const RARITIES: VendorRarity[] = ['normal', 'magic', 'rare']

const newId = (): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

/** 设置页客户端语言 → 正则语料语言（PoE2 文本仅英文/繁中可生成，其余回退英文） */
function toRegexClientLang(clientLang: string): RegexClientLang {
  return clientLang === 'traditional chinese' ? 'tw' : 'en'
}

/**
 * 正则工具 v3（需求 doc/requirements/20260716-regex-v3.md）：
 * 五场景（通用/商店/换界石/石板/遗物）共用词缀条件组编辑器（组间=且/组内=或/排除=非），
 * 换界石/石板叠加结构化条件（token 移植自 poe2.re 0.5 已验证片段），
 * 收藏页 = 内置收藏（0.5 调研清单，只读）+ 我的收藏（增删改载入）。
 * 客户端语言读设置页 settings.clientLang，工具内不切换。
 * author: wangjie
 */
export function RegexToolView({ lang }: { lang: DisplayLang }): JSX.Element {
  const settings = useAppStore((s) => s.settings)
  const pendingRegexBridge = useAppStore((s) => s.pendingRegexBridge)
  const clearRegexBridge = useAppStore((s) => s.clearRegexBridge)
  const clientLang = toRegexClientLang(settings.clientLang)

  // 深链参数（POT_SHOT 截图核验 / 外部跳转）：?rscene=场景 初始定位，?rload=内置收藏 key 载入其状态
  const [scene, setScene] = useState<SceneTab>(() => {
    const sc = new URLSearchParams(window.location.search).get('rscene')
    return sc && ([...EDIT_SCENES, 'favorites'] as string[]).includes(sc) ? (sc as SceneTab) : 'general'
  })
  // 条件组按场景各自持有（切场景不串词缀池）
  const [groupsByScene, setGroupsByScene] = useState<Record<RegexScene, ConditionGroup[]>>({
    general: [],
    vendor: [],
    waystone: [],
    tablet: [],
    relic: []
  })
  const [vendor, setVendor] = useState<VendorFilters>({})
  const [waystone, setWaystone] = useState<WaystoneFilters>({ roundTo10: true })
  const [tablet, setTablet] = useState<TabletFilters>({})
  const [relicCats, setRelicCats] = useState<string[]>([])
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const copyTimer = useRef<number | null>(null)
  const [previewText, setPreviewText] = useState('')
  // 收藏（我的）
  const [presets, setPresets] = useState<RegexPreset[]>([])
  const [favStage, setFavStage] = useState<'all' | BuiltinStage>('all')
  const [favScene, setFavScene] = useState<'all' | RegexScene>('all')
  const [saveName, setSaveName] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameText, setRenameText] = useState('')
  const skipRenameBlur = useRef(false)

  useEffect(() => {
    let alive = true
    window.pot.regexPresets
      .list()
      .then((list) => {
        if (alive) setPresets(list)
      })
      .catch(() => {})
    return () => {
      alive = false
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
    }
  }, [])

  // 深链 ?rload=内置 key：settings 异步就绪会改变 clientLang，跟随重载保证词缀文本与语料同语言（幂等覆盖）
  useEffect(() => {
    const key = new URLSearchParams(window.location.search).get('rload')
    const builtin = key && BUILTIN_FAVORITES.find((f) => f.key === key)
    if (builtin) loadBuiltin(builtin)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadBuiltin 每渲染新建，仅需随语言变化重载
  }, [clientLang])

  // 热门 Build 跨视图桥接（开荒淘货 / 换界石避坑）→ 自动切场景并灌入条件组
  useEffect(() => {
    if (!pendingRegexBridge) return
    const { scene: targetScene, exclude, rawTerms, label } = pendingRegexBridge
    const picked = new Set<string>()
    if (targetScene === 'waystone') {
      const wsPool = buildScenePool(craftClasses, 'waystone')
      for (const term of rawTerms) {
        const parts = term.split('|').map((x) => x.trim().toLowerCase()).filter(Boolean)
        for (const a of wsPool) {
          const line = (clientLang === 'en' ? a.linesEn[0] : a.linesTw[0]) || a.linesEn[0]
          if (!line) continue
          const low = line.toLowerCase()
          if (parts.some((p) => low.includes(p))) {
            picked.add(line)
            if (picked.size >= 8) break
          }
        }
        if (picked.size >= 8) break
      }
    } else {
      const col = clientLang === 'en' ? 2 : 3
      for (const term of rawTerms) {
        const low = term.toLowerCase()
        // 优先匹配最短的 explicit 真实词缀，避免匹配到过长复合句
        let best: string | null = null
        for (const r of modifier.stats) {
          if (r[1] !== 'explicit') continue
          const enText = (r[2] as string | null) ?? ''
          const txt = (r[col] as string | null) || enText
          if (!txt) continue
          if (enText.toLowerCase().includes(low) || txt.toLowerCase().includes(low)) {
            if (!best || txt.length < best.length) best = txt
          }
        }
        if (best) picked.add(best)
      }
    }
    const affixes = [...picked].map((text) => ({ text }))
    setScene(targetScene)
    if (affixes.length > 0) {
      setGroupsByScene((m) => ({
        ...m,
        [targetScene]: [{ id: newId(), mode: exclude ? 'exclude' : 'include', affixes }]
      }))
    }
    if (label) setSaveName(label)
    clearRegexBridge()
  }, [pendingRegexBridge, clearRegexBridge, clientLang])

  const editScene: RegexScene = scene === 'favorites' ? 'general' : scene
  const groups = groupsByScene[editScene]
  const setGroups = (gs: ConditionGroup[]): void => setGroupsByScene((m) => ({ ...m, [editScene]: gs }))

  // —— 场景语料与词缀池（过滤 pseudo 虚拟汇总词缀，避免碰撞与污染繁中映射）——
  const tradeCorpus = useMemo(() => {
    const col = clientLang === 'en' ? 2 : 3
    const out: string[] = []
    for (const r of modifier.stats) {
      if (r[1] === 'pseudo') continue
      const txt = r[col] as string | null
      if (txt) out.push(txt)
    }
    return out
  }, [clientLang])

  const pool = useMemo(() => {
    if (editScene === 'waystone') return buildScenePool(craftClasses, 'waystone')
    if (editScene === 'tablet') return buildScenePool(craftClasses, 'tablet', tablet.types)
    if (editScene === 'relic') return buildScenePool(craftClasses, 'relic', relicCats)
    return null
  }, [editScene, tablet.types, relicCats])

  const corpus = useMemo(() => (pool ? poolCorpus(pool, clientLang) : tradeCorpus), [pool, clientLang, tradeCorpus])

  // 池场景数值取整开关跟 waystone.roundTo10（其余场景不取整）
  const roundTo10 = editScene === 'waystone' ? (waystone.roundTo10 ?? false) : false

  // —— 编译：结构化片段 + 条件组片段 → 总串（英文 & 繁中原版双客户端原生支持）——
  const structuralFragments = useMemo(() => {
    if (scene === 'vendor') return buildVendorRegex(vendor, clientLang).map(quoteVendorFragment)
    if (scene === 'waystone') return buildWaystoneRegex(waystone, clientLang).map(quoteVendorFragment)
    if (scene === 'tablet') return buildTabletRegex(tablet, clientLang).map(quoteVendorFragment)
    return []
  }, [clientLang, scene, vendor, waystone, tablet])

  const groupResult = useMemo(() => compileGroups(groups, corpus, roundTo10), [groups, corpus, roundTo10])

  const compose = useMemo(
    () => composeSearchString([...structuralFragments, ...groupResult.fragments]),
    [structuralFragments, groupResult]
  )

  const preview = useMemo(
    () => (previewText.trim() ? previewCompiledGroups(previewText, groupResult.compiled, structuralFragments) : null),
    [previewText, groupResult, structuralFragments]
  )

  /** 词库建议项 → 客户端语言文本（tw 客户端无此词缀文本则不可加入） */
  const pickText = (s: StatSuggestion): string | null => {
    const row = modifier.stats.find((r) => r[0] === s.id && r[2] === s.en)
    if (!row) return null
    return clientLang === 'en' ? row[2] : (row[3] ?? null)
  }

  const copy = async (text: string, key = 'output'): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      return
    }
    setCopiedKey(key)
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
    copyTimer.current = window.setTimeout(() => setCopiedKey(null), 1400)
  }

  // —— vendor 条件操作（沿用 v2）——
  const toggleCategory = (key: string): void =>
    setVendor((v) => {
      const cur = new Set(v.categories ?? [])
      cur.has(key) ? cur.delete(key) : cur.add(key)
      return { ...v, categories: [...cur] }
    })
  const toggleRarity = (r: VendorRarity): void =>
    setVendor((v) => {
      const cur = new Set(v.rarity ?? [])
      cur.has(r) ? cur.delete(r) : cur.add(r)
      return { ...v, rarity: [...cur] }
    })
  const setNumField = (field: 'quality' | 'sockets', raw: string): void =>
    setVendor((v) => {
      const n = Number(raw)
      if (!raw || isNaN(n) || n <= 0) return { ...v, [field]: undefined }
      return { ...v, [field]: { min: n } }
    })
  const setIlvl = (which: 'min' | 'max', raw: string): void =>
    setVendor((v) => {
      const n = Number(raw)
      const cur = { ...(v.itemLevel ?? {}) }
      if (!raw || isNaN(n) || n <= 0) delete cur[which]
      else cur[which] = n
      const empty = cur.min == null && cur.max == null
      return { ...v, itemLevel: empty ? undefined : cur }
    })

  // —— waystone 条件操作 ——
  const setWsNum = (
    field: 'monsterEffectiveness' | 'monsterRarity' | 'quantity' | 'rarity' | 'packSize' | 'dropChance' | 'magicMonsters' | 'rareMonsters',
    raw: string
  ): void =>
    setWaystone((w) => {
      const n = Number(raw)
      return { ...w, [field]: !raw || isNaN(n) || n <= 0 ? undefined : n }
    })
  const setWsRange = (field: 'tier' | 'revives', which: 'min' | 'max', raw: string): void =>
    setWaystone((w) => {
      const n = Number(raw)
      const cur = { ...(w[field] ?? {}) }
      if (raw === '' || isNaN(n) || n < 0) delete cur[which]
      else cur[which] = n
      const empty = cur.min == null && cur.max == null
      return { ...w, [field]: empty ? undefined : cur }
    })
  const toggleWsRarity = (r: VendorRarity): void =>
    setWaystone((w) => {
      const cur = new Set(w.itemRarity ?? [])
      cur.has(r) ? cur.delete(r) : cur.add(r)
      return { ...w, itemRarity: [...cur] }
    })

  const toggleTabletType = (code: string): void =>
    setTablet((f) => {
      const cur = new Set(f.types ?? [])
      cur.has(code) ? cur.delete(code) : cur.add(code)
      return { ...f, types: [...cur] }
    })
  const toggleTabletRarity = (r: VendorRarity): void =>
    setTablet((f) => {
      const cur = new Set(f.itemRarity ?? [])
      cur.has(r) ? cur.delete(r) : cur.add(r)
      return { ...f, itemRarity: [...cur] }
    })
  const toggleRelicCat = (code: string): void =>
    setRelicCats((cs) => (cs.includes(code) ? cs.filter((c) => c !== code) : [...cs, code]))

  // —— 跨语言词缀映射（explicit 优先于 pseudo，支持 EN↔TW 双向翻译）——
  const translateGroups = (
    gs: ConditionGroup[],
    targetScene: RegexScene,
    fromLang: RegexClientLang,
    toLang: RegexClientLang,
    tabletTypes?: string[],
    relicCategories?: string[]
  ): ConditionGroup[] => {
    if (fromLang === toLang || gs.length === 0) return gs
    const dict = new Map<string, string>()
    if (targetScene === 'waystone' || targetScene === 'tablet' || targetScene === 'relic') {
      const scenePool = buildScenePool(
        craftClasses,
        targetScene,
        targetScene === 'tablet' ? tabletTypes : targetScene === 'relic' ? relicCategories : undefined
      )
      for (const a of scenePool) {
        const src = fromLang === 'en' ? a.linesEn[0] : a.linesTw[0]
        const dst = toLang === 'en' ? a.linesEn[0] : a.linesTw[0]
        if (src && dst && !dict.has(src)) dict.set(src, dst)
      }
    } else {
      // 第一轮只收 explicit，第二轮兜底其余非 pseudo 词缀，避免 pseudo 误覆盖真实显式词缀
      const srcCol = fromLang === 'en' ? 2 : 3
      const dstCol = toLang === 'en' ? 2 : 3
      for (const pass of [0, 1]) {
        for (const r of modifier.stats) {
          if (r[1] === 'pseudo') continue
          if (pass === 0 && r[1] !== 'explicit') continue
          const src = r[srcCol] as string | null
          const dst = r[dstCol] as string | null
          if (src && dst && !dict.has(src)) dict.set(src, dst)
        }
      }
    }
    return gs.map((g) => ({
      ...g,
      affixes: g.affixes.map((a) => {
        const mapped = dict.get(a.text)
        return mapped ? { ...a, text: mapped } : a
      })
    }))
  }

  // —— 收藏操作 ——
  const doSave = async (): Promise<void> => {
    if (scene === 'favorites') return
    const now = Date.now()
    const entry: RegexPreset = {
      id: newId(),
      name: saveName.trim() || t('regex.preset.untitled', lang),
      scene,
      clientLang,
      groups: groupsByScene[scene],
      vendor: scene === 'vendor' ? vendor : undefined,
      waystone: scene === 'waystone' ? waystone : undefined,
      tablet: scene === 'tablet' ? tablet : undefined,
      relicCategories: scene === 'relic' && relicCats.length ? relicCats : undefined,
      output: compose.output,
      createdAt: now,
      updatedAt: now
    }
    const saved = await window.pot.regexPresets.save(entry)
    setPresets((ps) => [saved, ...ps.filter((p) => p.id !== saved.id)])
    setSaveName('')
  }

  const loadPreset = (p: RegexPreset): void => {
    setScene(p.scene)
    const translated = translateGroups(p.groups, p.scene, p.clientLang, clientLang, p.tablet?.types, p.relicCategories)
    setGroupsByScene((m) => ({ ...m, [p.scene]: translated }))
    setVendor(p.vendor ?? {})
    setWaystone({ roundTo10: true, ...(p.waystone ?? {}) })
    setTablet(p.tablet ?? {})
    setRelicCats(p.relicCategories ?? [])
  }

  const loadBuiltin = (f: BuiltinFavorite): void => {
    if (!f.state) return
    setScene(f.scene)
    const translated = translateGroups(
      f.state.groups ?? [],
      f.scene,
      'en',
      clientLang,
      f.state.tablet?.types,
      f.state.relicCategories
    )
    setGroupsByScene((m) => ({ ...m, [f.scene]: translated }))
    setVendor(f.state.vendor ?? {})
    setWaystone({ roundTo10: true, ...(f.state.waystone ?? {}) })
    setTablet(f.state.tablet ?? {})
    setRelicCats(f.state.relicCategories ?? [])
  }

  const saveBuiltinAsMine = async (f: BuiltinFavorite): Promise<void> => {
    const now = Date.now()
    const groupsForLang = translateGroups(
      f.state?.groups ?? [],
      f.scene,
      'en',
      clientLang,
      f.state?.tablet?.types,
      f.state?.relicCategories
    )
    const entry: RegexPreset = {
      id: newId(),
      name: f.name[lang] ?? f.name.cn,
      scene: f.scene,
      clientLang,
      groups: groupsForLang,
      vendor: f.state?.vendor,
      waystone: f.state?.waystone,
      tablet: f.state?.tablet,
      relicCategories: f.state?.relicCategories,
      output: builtinOutput(f, clientLang),
      createdAt: now,
      updatedAt: now
    }
    const saved = await window.pot.regexPresets.save(entry)
    setPresets((ps) => [saved, ...ps])
  }

  const removePreset = async (id: string): Promise<void> => {
    await window.pot.regexPresets.remove(id)
    setPresets((ps) => ps.filter((p) => p.id !== id))
  }

  const commitRename = async (p: RegexPreset): Promise<void> => {
    const name = renameText.trim() || p.name
    const updated: RegexPreset = { ...p, name, updatedAt: Date.now() }
    const saved = await window.pot.regexPresets.save(updated)
    setPresets((ps) => ps.map((x) => (x.id === saved.id ? saved : x)))
    setRenamingId(null)
  }

  // —— 条件组编辑器（场景注入选择器）——
  const groupPanel = (
    <div className="regex-panel">
      <h4>{t('regex.group.title', lang)}</h4>
      <div className="hint">{t('regex.group.hint', lang)}</div>
      <GroupEditor
        lang={lang}
        groups={groups}
        onChange={setGroups}
        corpus={corpus}
        roundTo10={roundTo10}
        renderPicker={(onPick) =>
          pool ? (
            <PoolAffixPicker
              lang={lang}
              clientLang={clientLang}
              pool={pool}
              placeholder={t('regex.group.searchPool', lang)}
              onPick={onPick}
            />
          ) : (
            <AffixPicker
              lang={lang}
              placeholder={t('regex.group.searchTrade', lang)}
              onPick={(s) => {
                const text = pickText(s)
                if (text) onPick(text)
              }}
            />
          )
        }
      />
    </div>
  )

  const previewPanel = (
    <div className="regex-panel regex-preview">
      <h4>{t('regex.previewTitle', lang)}</h4>
      <div className="hint">{t('regex.previewHint', lang)}</div>
      <textarea value={previewText} onChange={(e) => setPreviewText(e.target.value)} placeholder={t('regex.previewPlaceholder', lang)} />
      {preview && (
        <>
          <div className="preview-lines">
            {preview.lines.map((l, i) => (
              <div key={i} className={`preview-line${l.hit ? ' hit' : ''}${l.excluded ? ' excl' : ''}`}>
                {l.text}
              </div>
            ))}
          </div>
          {preview.excluded ? (
            <div className="preview-excluded">
              {t('regex.preview.groupSummary', lang, { hit: preview.includeHit, total: preview.includeTotal })}
              {t('regex.previewExcluded', lang)}
            </div>
          ) : preview.includeTotal > 0 ? (
            <div className={preview.includeHit >= preview.includeTotal ? 'preview-ok' : 'preview-partial'}>
              {t('regex.preview.groupSummary', lang, { hit: preview.includeHit, total: preview.includeTotal })}
              {preview.includeHit >= preview.includeTotal ? t('regex.previewOk', lang) : t('regex.preview.partial', lang)}
            </div>
          ) : null}
        </>
      )}
    </div>
  )

  // —— 各场景结构化条件面板 ——
  const vendorPanel = (
    <div className="regex-panel regex-vendor">
      <h4>{t('regex.vendor.title', lang)}</h4>
      <div className="hint">{t('regex.vendor.hint', lang)}</div>
      <div className="rv-group">
        <span className="rv-label">{t('regex.vendor.category', lang)}</span>
        <div className="rv-chips">
          {VENDOR_CATEGORIES.map((c) => {
            const on = (vendor.categories ?? []).includes(c.key)
            return (
              <button key={c.key} type="button" className={`rv-chip${on ? ' active' : ''}`} onClick={() => toggleCategory(c.key)} data-cat={c.key}>
                {t(`regex.vendor.cat.${c.key}`, lang)}
              </button>
            )
          })}
        </div>
      </div>
      <div className="rv-group">
        <span className="rv-label">{t('regex.vendor.rarity', lang)}</span>
        <div className="rv-chips">
          {RARITIES.map((r) => {
            const on = (vendor.rarity ?? []).includes(r)
            return (
              <button key={r} type="button" className={`rv-chip${on ? ' active' : ''}`} onClick={() => toggleRarity(r)} data-rarity={r}>
                {t(`regex.vendor.rarity.${r}`, lang)}
              </button>
            )
          })}
        </div>
      </div>
      <div className="rv-nums">
        <label className="rv-num">
          <span>{t('regex.vendor.quality', lang)}</span>
          <input className="input" type="number" min={0} max={100} value={vendor.quality?.min ?? ''} onChange={(e) => setNumField('quality', e.target.value)} />
        </label>
        <label className="rv-num">
          <span>{t('regex.vendor.sockets', lang)}</span>
          <input className="input" type="number" min={0} max={6} value={vendor.sockets?.min ?? ''} onChange={(e) => setNumField('sockets', e.target.value)} />
        </label>
        <label className="rv-num">
          <span>{t('regex.vendor.ilvlMin', lang)}</span>
          <input className="input" type="number" min={0} max={100} value={vendor.itemLevel?.min ?? ''} onChange={(e) => setIlvl('min', e.target.value)} />
        </label>
        <label className="rv-num">
          <span>{t('regex.vendor.ilvlMax', lang)}</span>
          <input className="input" type="number" min={0} max={100} value={vendor.itemLevel?.max ?? ''} onChange={(e) => setIlvl('max', e.target.value)} />
        </label>
      </div>
    </div>
  )

  const WS_NUM_FIELDS = [
    ['monsterEffectiveness', waystone.monsterEffectiveness],
    ['monsterRarity', waystone.monsterRarity],
    ['quantity', waystone.quantity],
    ['rarity', waystone.rarity],
    ['packSize', waystone.packSize],
    ['dropChance', waystone.dropChance],
    ['magicMonsters', waystone.magicMonsters],
    ['rareMonsters', waystone.rareMonsters]
  ] as const

  const waystonePanel = (
    <>
      <div className="regex-panel regex-vendor">
        <h4>{t('regex.ws.title', lang)}</h4>
        <div className="hint">{t('regex.ws.hint', lang)}</div>
        <div className="rv-nums rv-nums-4">
          {WS_NUM_FIELDS.map(([field, value]) => (
            <label key={field} className="rv-num">
              <span>{t(`regex.ws.${field}`, lang)}</span>
              <input className="input" type="number" min={0} max={999} value={value ?? ''} onChange={(e) => setWsNum(field, e.target.value)} data-ws={field} />
            </label>
          ))}
        </div>
        <label className="rv-round10">
          <input
            type="checkbox"
            checked={waystone.roundTo10 ?? false}
            onChange={(e) => setWaystone((w) => ({ ...w, roundTo10: e.target.checked }))}
          />
          {t('regex.ws.round10', lang)}
        </label>
      </div>
      <div className="regex-panel regex-vendor">
        <h4>{t('regex.ws.base', lang)}</h4>
        <div className="rv-group">
          <span className="rv-label">{t('regex.ws.tier', lang)}</span>
          <div className="rv-range">
            <input className="input" type="number" min={1} max={16} value={waystone.tier?.min ?? ''} onChange={(e) => setWsRange('tier', 'min', e.target.value)} data-ws="tierMin" />
            <span className="rv-range-sep">—</span>
            <input className="input" type="number" min={1} max={16} value={waystone.tier?.max ?? ''} onChange={(e) => setWsRange('tier', 'max', e.target.value)} data-ws="tierMax" />
          </div>
        </div>
        <div className="rv-group">
          <span className="rv-label">
            {t('regex.ws.revives', lang)}
            <span className="rv-label-hint">{t('regex.ws.revivesHint', lang)}</span>
          </span>
          <div className="rv-range">
            <input className="input" type="number" min={0} max={6} value={waystone.revives?.min ?? ''} onChange={(e) => setWsRange('revives', 'min', e.target.value)} data-ws="revivesMin" />
            <span className="rv-range-sep">—</span>
            <input className="input" type="number" min={0} max={6} value={waystone.revives?.max ?? ''} onChange={(e) => setWsRange('revives', 'max', e.target.value)} data-ws="revivesMax" />
          </div>
        </div>
        <div className="rv-group">
          <span className="rv-label">{t('regex.vendor.rarity', lang)}</span>
          <div className="rv-chips">
            {RARITIES.map((r) => {
              const on = (waystone.itemRarity ?? []).includes(r)
              return (
                <button key={r} type="button" className={`rv-chip${on ? ' active' : ''}`} onClick={() => toggleWsRarity(r)}>
                  {t(`regex.vendor.rarity.${r}`, lang)}
                </button>
              )
            })}
          </div>
        </div>
        <div className="rv-flags-row">
          <div className="rv-group">
            <span className="rv-label">{t('regex.ws.corrupted', lang)}</span>
            <div className="rv-chips">
              {([
                [undefined, 'regex.ws.corrAny'],
                [false, 'regex.ws.corrNo'],
                [true, 'regex.ws.corrYes']
              ] as const).map(([val, key]) => (
                <button
                  key={key}
                  type="button"
                  className={`rv-chip${waystone.corrupted === val ? ' active' : ''}`}
                  onClick={() => setWaystone((w) => ({ ...w, corrupted: val }))}
                >
                  {t(key, lang)}
                </button>
              ))}
            </div>
          </div>
          <div className="rv-group">
            <span className="rv-label">{t('regex.ws.delirious', lang)}</span>
            <div className="rv-chips">
              {([
                [undefined, 'regex.ws.corrAny'],
                [false, 'regex.ws.delirNo'],
                [true, 'regex.ws.delirYes']
              ] as const).map(([val, key]) => (
                <button
                  key={key}
                  type="button"
                  className={`rv-chip${waystone.delirious === val ? ' active' : ''}`}
                  onClick={() => setWaystone((w) => ({ ...w, delirious: val }))}
                >
                  {t(key, lang)}
                </button>
              ))}
            </div>
          </div>
          <div className="rv-group">
            <span className="rv-label">{t('regex.ws.unidentified', lang)}</span>
            <div className="rv-chips">
              {([
                [undefined, 'regex.ws.corrAny'],
                [false, 'regex.ws.unidNo'],
                [true, 'regex.ws.unidYes']
              ] as const).map(([val, key]) => (
                <button
                  key={key}
                  type="button"
                  className={`rv-chip${waystone.unidentified === val ? ' active' : ''}`}
                  onClick={() => setWaystone((w) => ({ ...w, unidentified: val }))}
                >
                  {t(key, lang)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  )

  const tabletClasses = craftClasses.filter((c) => POOL_CLASS_CODES.tablet.includes(c.code))
  const relicClasses = craftClasses.filter((c) => POOL_CLASS_CODES.relic.includes(c.code))

  const tabletPanel = (
    <div className="regex-panel regex-vendor">
      <h4>{t('regex.tb.title', lang)}</h4>
      <div className="hint">{t('regex.tb.hint', lang)}</div>
      <div className="rv-group">
        <span className="rv-label">{t('regex.tb.types', lang)}</span>
        <div className="rv-chips">
          {tabletClasses.map((c) => {
            const on = (tablet.types ?? []).includes(c.code)
            return (
              <button key={c.code} type="button" className={`rv-chip${on ? ' active' : ''}`} onClick={() => toggleTabletType(c.code)} data-tablet={c.code}>
                {classLabel(c, lang)}
              </button>
            )
          })}
        </div>
      </div>
      <div className="rv-flags-row">
        <label className="rv-num rv-uses">
          <span>{t('regex.tb.uses', lang)}</span>
          <input
            className="input"
            type="number"
            min={0}
            max={20}
            value={tablet.usesRemaining ?? ''}
            onChange={(e) => {
              const n = Number(e.target.value)
              setTablet((f) => ({ ...f, usesRemaining: !e.target.value || isNaN(n) || n <= 0 ? undefined : Math.min(20, Math.floor(n)) }))
            }}
          />
        </label>
        <div className="rv-group">
          <span className="rv-label">{t('regex.vendor.rarity', lang)}</span>
          <div className="rv-chips">
            {RARITIES.map((r) => {
              const on = (tablet.itemRarity ?? []).includes(r)
              return (
                <button key={r} type="button" className={`rv-chip${on ? ' active' : ''}`} onClick={() => toggleTabletRarity(r)}>
                  {t(`regex.vendor.rarity.${r}`, lang)}
                </button>
              )
            })}
          </div>
        </div>
        <div className="rv-group">
          <span className="rv-label">{t('regex.ws.corrupted', lang)}</span>
          <div className="rv-chips">
            {([
              [undefined, 'regex.ws.corrAny'],
              [false, 'regex.ws.corrNo'],
              [true, 'regex.ws.corrYes']
            ] as const).map(([val, key]) => (
              <button
                key={key}
                type="button"
                className={`rv-chip${tablet.corrupted === val ? ' active' : ''}`}
                onClick={() => setTablet((f) => ({ ...f, corrupted: val }))}
              >
                {t(key, lang)}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )

  const relicPanel = (
    <div className="regex-panel regex-vendor">
      <h4>{t('regex.rl.title', lang)}</h4>
      <div className="hint">{t('regex.rl.hint', lang)}</div>
      <div className="rv-chips">
        <button type="button" className={`rv-chip${relicCats.length === 0 ? ' active' : ''}`} onClick={() => setRelicCats([])}>
          {t('regex.rl.all', lang)}
        </button>
        {relicClasses.map((c) => {
          const on = relicCats.includes(c.code)
          return (
            <button key={c.code} type="button" className={`rv-chip${on ? ' active' : ''}`} onClick={() => toggleRelicCat(c.code)} data-relic={c.code}>
              {classLabel(c, lang)}
            </button>
          )
        })}
      </div>
    </div>
  )

  // —— 收藏页（按「开荒阶段 / 异界阶段」分栏 + 场景次级筛选）——
  const campaignCount = BUILTIN_FAVORITES.filter((f) => f.stage === 'campaign').length
  const endgameCount = BUILTIN_FAVORITES.filter((f) => f.stage === 'endgame').length
  const filteredBuiltins = BUILTIN_FAVORITES.filter(
    (f) => (favStage === 'all' || f.stage === favStage) && (favScene === 'all' || f.scene === favScene)
  )
  const builtinStages: BuiltinStage[] = favStage === 'all' ? ['campaign', 'endgame'] : [favStage]

  const renderBuiltinCard = (f: BuiltinFavorite): JSX.Element => {
    const out = builtinOutput(f, clientLang)
    return (
      <div key={f.key} className="regex-preset-item" data-builtin={f.key}>
        <div className="regex-preset-head">
          <span className={`builtin-tag stage-${f.stage}`}>{t(`regex.fav.stage.${f.stage}`, lang)}</span>
          <span className={`regex-scene-tag ${f.scene}`}>{t(`regex.scene.${f.scene}`, lang)}</span>
          <span className="regex-preset-name">{f.name[lang] ?? f.name.cn}</span>
          <span className="regex-preset-len">{out.length} / {GAME_SEARCH_LIMIT}</span>
        </div>
        <div className="regex-preset-desc">
          {f.desc[lang] ?? f.desc.cn} · {t('regex.fav.source', lang)}：{f.source[lang] ?? f.source.cn}
        </div>
        <div className="regex-preset-out">{out}</div>
        <div className="regex-preset-actions">
          <button className="btn small primary" onClick={() => copy(out, `builtin:${f.key}`)}>
            {copiedKey === `builtin:${f.key}` ? t('item.copied', lang) : t('regex.copy', lang)}
          </button>
          {f.state ? (
            <button className="btn small" onClick={() => loadBuiltin(f)}>
              {t('regex.fav.loadEdit', lang)}
            </button>
          ) : (
            <span className="fav-copy-only">{t('regex.fav.copyOnly', lang)}</span>
          )}
          <button className="btn small" onClick={() => saveBuiltinAsMine(f)}>
            {t('regex.fav.saveAsMine', lang)}
          </button>
        </div>
      </div>
    )
  }

  const favoritesPanel = (
    <div className="regex-presets-panel regex-panel">
      <div className="fav-group-title">
        {t('regex.fav.builtin', lang)}
        <span className="fav-count">{filteredBuiltins.length} / {BUILTIN_FAVORITES.length}</span>
        <span className="fav-note">
          {t('regex.fav.builtinNote', lang)} · {t(clientLang === 'en' ? 'regex.clientEn' : 'regex.clientTw', lang)}
        </span>
      </div>
      <div className="fav-toolbar">
        <div className="seg-group" role="group" aria-label={t('regex.fav.stageAria', lang)}>
          {([
            ['all', `${t('regex.fav.stage.all', lang)} (${BUILTIN_FAVORITES.length})`],
            ['campaign', `${t('regex.fav.stage.campaign', lang)} (${campaignCount})`],
            ['endgame', `${t('regex.fav.stage.endgame', lang)} (${endgameCount})`]
          ] as const).map(([st, label]) => (
            <button
              key={st}
              type="button"
              className="seg-btn"
              aria-pressed={favStage === st}
              onClick={() => setFavStage(st)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="chip-list">
          {(['all', 'vendor', 'waystone', 'tablet', 'relic'] as const).map((sc) => (
            <button
              key={sc}
              type="button"
              className="chip"
              aria-pressed={favScene === sc}
              onClick={() => setFavScene(sc)}
            >
              {sc === 'all' ? t('regex.fav.sceneAll', lang) : t(`regex.scene.${sc}`, lang)}
            </button>
          ))}
        </div>
      </div>
      {filteredBuiltins.length === 0 ? (
        <div className="regex-empty">{t('regex.fav.emptyFilter', lang)}</div>
      ) : (
        builtinStages.map((st) => {
          const stageItems = filteredBuiltins.filter((f) => f.stage === st)
          if (stageItems.length === 0) return null
          return (
            <div key={st} className="fav-stage-block">
              <div className="fav-stage-head">
                <span className="fav-stage-title">{t(`regex.fav.stage.${st}`, lang)}</span>
                <span className="fav-stage-sub">{t(`regex.fav.stageDesc.${st}`, lang)}</span>
                <span className="fav-count">{stageItems.length}</span>
              </div>
              <div className="regex-preset-list">{stageItems.map(renderBuiltinCard)}</div>
            </div>
          )
        })
      )}

      <div className="fav-group-title fav-mine">
        {t('regex.fav.mine', lang)}
        <span className="fav-count">{presets.length}</span>
      </div>
      {presets.length === 0 && <div className="regex-empty">{t('regex.preset.empty', lang)}</div>}
      <div className="regex-preset-list">
        {presets.map((p) => (
          <div key={p.id} className="regex-preset-item">
            {renamingId === p.id ? (
              <input
                className="input regex-preset-rename"
                value={renameText}
                autoFocus
                onChange={(e) => setRenameText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    skipRenameBlur.current = true
                    void commitRename(p)
                  }
                  if (e.key === 'Escape') {
                    skipRenameBlur.current = true
                    setRenamingId(null)
                  }
                }}
                onBlur={() => {
                  if (skipRenameBlur.current) {
                    skipRenameBlur.current = false
                    return
                  }
                  void commitRename(p)
                }}
              />
            ) : (
              <>
                <div className="regex-preset-head">
                  <span className={`regex-scene-tag ${p.scene}`}>{t(`regex.scene.${p.scene}`, lang)}</span>
                  <span className="regex-preset-name">{p.name}</span>
                  <span className="regex-preset-len">{p.output.length}</span>
                </div>
                <div className="regex-preset-out">{p.output || t('regex.outputEmpty', lang)}</div>
                <div className="regex-preset-actions">
                  <button className="btn small" onClick={() => loadPreset(p)}>{t('regex.preset.load', lang)}</button>
                  <button className="btn small" onClick={() => copy(p.output, `preset:${p.id}`)}>
                    {copiedKey === `preset:${p.id}` ? t('item.copied', lang) : t('regex.copy', lang)}
                  </button>
                  <button className="btn small" onClick={() => { setRenamingId(p.id); setRenameText(p.name) }}>{t('regex.preset.rename', lang)}</button>
                  <button className="btn small" onClick={() => removePreset(p.id)}>{t('regex.preset.delete', lang)}</button>
                </div>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  )

  return (
    <div className="regex-scene-wrap">
      <div className="regex-scenebar">
        <PageTabs
          ariaLabel={t('regex.sceneAria', lang)}
          value={scene}
          onChange={setScene}
          tabs={([...EDIT_SCENES, 'favorites'] as SceneTab[]).map((sc) => ({
            key: sc,
            label: t(`regex.scene.${sc}`, lang),
            icon: SCENE_ICONS[sc]
          }))}
        />
      </div>

      {scene === 'favorites' ? (
        favoritesPanel
      ) : (
        <div className="regex-layout">
          <div className="regex-left">
            {scene === 'vendor' && vendorPanel}
            {scene === 'waystone' && waystonePanel}
            {scene === 'tablet' && tabletPanel}
            {scene === 'relic' && relicPanel}
            {groupPanel}
            {previewPanel}
          </div>

          <aside className="regex-panel regex-output-panel ornate">
            <span className="corner" />
            <h4>{t('regex.outputTitle', lang)}</h4>
            <div className="regex-client-note">{t('regex.clientNote', lang, { lang: t(clientLang === 'en' ? 'regex.clientEn' : 'regex.clientTw', lang) })}</div>
            <div className={`regex-output${compose.output ? '' : ' empty'}`}>{compose.output || t('regex.outputEmpty', lang)}</div>

            {compose.usages.length > 0 && (
              <div className="regex-budget">
                <div className={`regex-budget-bar${compose.overLimit ? ' over' : ''}`}>
                  {compose.usages.map((u, i) => (
                    <span key={i} className="regex-budget-seg" style={{ flexGrow: u.length }} title={`${u.fragment} · ${u.length}`} data-seg={i} />
                  ))}
                  {!compose.overLimit && compose.length < GAME_SEARCH_LIMIT && (
                    <span className="regex-budget-free" style={{ flexGrow: GAME_SEARCH_LIMIT - compose.length }} />
                  )}
                </div>
                {compose.overLimit && compose.largest && (
                  <div className="regex-budget-tip">{t('regex.budget.overTip', lang, { frag: compose.largest.fragment, n: compose.largest.length })}</div>
                )}
              </div>
            )}

            <div className="regex-meta">
              <span className={`regex-count${compose.overLimit ? ' over' : ''}`}>
                <b>{compose.length}</b> / {GAME_SEARCH_LIMIT}
                {compose.overLimit ? t('regex.overLimit', lang) : ''}
              </span>
              <button className="btn primary small" disabled={!compose.output} onClick={() => copy(compose.output, 'output')}>
                {copiedKey === 'output' ? t('item.copied', lang) : t('regex.copy', lang)}
              </button>
            </div>

            <div className="regex-save-row">
              <input
                className="input"
                placeholder={t('regex.preset.namePlaceholder', lang)}
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && compose.output) doSave() }}
              />
              <button className="btn small" disabled={!compose.output} onClick={doSave}>
                {t('regex.fav.save', lang)}
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}
