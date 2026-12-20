/**
 * 探险 · 石碑词缀防翻车与高收益高亮设置 + 游戏内实时预览（纯原生 CSD 补丁，零浮层）。
 * author: wangjie
 */
import type { AtlasMarksConfig, ExpeditionRemnantModDef, ExpeditionRemnantTier } from '@shared/atlas-marks'
import {
  EXPEDITION_REMNANT_MODS,
  EXPEDITION_REMNANT_PRESETS,
  normalizeExpeditionMarks
} from '@shared/atlas-marks'
import type { DisplayLang } from '../../modifier/match'
import { Switch } from '../../components/Switch'
import { useT } from '../../i18n'
import { clientIsEnglish, pick } from './shared'

const TIER_ORDER: readonly ExpeditionRemnantTier[] = ['danger', 'warn', 'reward']

export function ExpeditionRemnantPanel({
  config,
  lang,
  onChange
}: {
  config: AtlasMarksConfig
  lang: DisplayLang
  onChange(next: AtlasMarksConfig): void
}): JSX.Element {
  const t = useT()
  const exp = normalizeExpeditionMarks(config.expedition)
  const rem = exp.remnant

  const updateRem = (patch: Partial<typeof rem>): void => {
    onChange({ ...config, expedition: { ...exp, remnant: { ...rem, ...patch } } })
  }

  const listFor = (tier: ExpeditionRemnantTier): string[] =>
    tier === 'danger' ? rem.dangerStats : tier === 'warn' ? rem.warnStats : rem.rewardStats

  const toggleStat = (mod: ExpeditionRemnantModDef): void => {
    const cur = new Set(listFor(mod.tier))
    if (cur.has(mod.statId)) cur.delete(mod.statId)
    else cur.add(mod.statId)
    const nextArr = [...cur]
    if (mod.tier === 'danger') updateRem({ enabled: true, dangerStats: nextArr })
    else if (mod.tier === 'warn') updateRem({ enabled: true, warnStats: nextArr })
    else updateRem({ enabled: true, rewardStats: nextArr })
  }

  const applyPreset = (key: (typeof EXPEDITION_REMNANT_PRESETS)[number]['key']): void => {
    const p = EXPEDITION_REMNANT_PRESETS.find((x) => x.key === key)
    if (!p) return
    updateRem({
      enabled: true,
      dangerStats: [...p.dangerStats],
      warnStats: [...p.warnStats],
      rewardStats: [...p.rewardStats]
    })
  }

  const selectedCount = rem.dangerStats.length + rem.warnStats.length + rem.rewardStats.length

  return (
    <section className="regex-panel">
      <div className="atlas-panel-head">
        <Switch
          checked={rem.enabled}
          label={t('atlasMarks.exp.remnant.enable')}
          onChange={(v) => updateRem({ enabled: v })}
        />
        <Switch
          checked={rem.withLabel}
          label={t('atlasMarks.exp.remnant.withLabel')}
          onChange={(v) => updateRem({ withLabel: v })}
        />
      </div>

      <div className="exp-toolbar">
        <span className="exp-toolbar-label">{t('atlasMarks.exp.remnant.presets')}</span>
        <div className="chip-list" role="group" aria-label={t('atlasMarks.exp.remnant.presets')}>
          {EXPEDITION_REMNANT_PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              className="chip"
              onClick={() => applyPreset(p.key)}
            >
              {t(`atlasMarks.exp.remnant.preset.${p.key}`)}
            </button>
          ))}
        </div>
      </div>

      <div className={`exp-mod-groups${rem.enabled ? '' : ' is-dim'}`}>
        {TIER_ORDER.map((tier) => {
          const mods = EXPEDITION_REMNANT_MODS.filter((m) => m.tier === tier)
          const selected = new Set(listFor(tier))
          return (
            <table key={tier} className="mark-table exp-mod-table">
              <thead>
                <tr>
                  <th colSpan={2}>
                    <div className="exp-th-inner">
                      <span className={`exp-tier-dot ${tier}`} />
                      <span>{t(`atlasMarks.exp.remnant.tier.${tier}`)}</span>
                      <span className="exp-tier-count">
                        {selected.size}/{mods.length}
                      </span>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {mods.map((mod) => {
                  const checked = selected.has(mod.statId)
                  return (
                    <tr key={mod.statId} className={checked && rem.enabled ? 'is-marked' : undefined}>
                      <td className="num">
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={pick(mod.text, lang)}
                          onChange={() => toggleStat(mod)}
                        />
                      </td>
                      <td className="affix">
                        <label className="exp-mod-label" onClick={() => toggleStat(mod)}>
                          <span>{pick(mod.text, lang)}</span>
                          {rem.withLabel && (
                            <span className={`atlas-tag exp-tag-${tier === 'reward' && mod.accent === 'emerald' ? 'emerald' : tier}`}>
                              {pick(mod.tag, lang).trim()}
                            </span>
                          )}
                        </label>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )
        })}
      </div>

      <div className="atlas-count">
        {t('atlasMarks.exp.remnant.count', { n: selectedCount, total: EXPEDITION_REMNANT_MODS.length })}
      </div>
    </section>
  )
}

/** 右栏实时游戏内预览：模拟维里西姆石碑与加槽符文石阵的悬停词条。 */
export function ExpeditionRemnantPreview({
  config,
  clientLang
}: {
  config: AtlasMarksConfig
  clientLang: string
}): JSX.Element {
  const t = useT()
  const en = clientIsEnglish(clientLang)
  const lk = en ? 'en' : 'tw'
  const exp = normalizeExpeditionMarks(config.expedition)
  const rem = exp.remnant
  const dangerSet = new Set(rem.dangerStats)
  const warnSet = new Set(rem.warnStats)
  const rewardSet = new Set(rem.rewardStats)

  const sampleLine = (
    statId: string,
    vanillaText: { en: string; tw: string },
    vanillaCls: string,
    tier: ExpeditionRemnantTier,
    emerald = false
  ): { text: string; cls: string } => {
    const on =
      rem.enabled &&
      (tier === 'danger' ? dangerSet.has(statId) : tier === 'warn' ? warnSet.has(statId) : rewardSet.has(statId))
    const mod = EXPEDITION_REMNANT_MODS.find((m) => m.statId === statId)
    const raw = en ? vanillaText.en : vanillaText.tw
    if (!on || !mod) return { text: raw, cls: vanillaCls }
    const tag = rem.withLabel ? mod.tag[lk] : ''
    const cls = tier === 'danger' ? 'exp-hi-danger' : tier === 'warn' ? 'exp-hi-warn' : emerald ? 'exp-hi-emerald' : 'exp-hi-reward'
    return { text: `${tag}${raw}`, cls }
  }

  const linesA = [
    sampleLine('base_cold_immunity', { en: 'Monsters are Immune to Cold Damage', tw: '怪物免疫冰冷傷害' }, 'exp-vanilla-nemesis', 'danger'),
    sampleLine('never_take_critical_strike', { en: 'Hits against Monsters cannot be Critical Hits', tw: '對怪物的擊中不能暴擊' }, '', 'danger'),
    sampleLine('apply_petrification_for_X_seconds_on_hit', { en: 'Runic Monsters inflict Petrification for 3 seconds on Hit', tw: '符文怪物擊中時造成石化 3 秒' }, '', 'danger'),
    sampleLine('always_crit', { en: "Monsters' Hits are always Critical Hits", tw: '怪物的擊中必定暴擊' }, '', 'warn'),
    sampleLine('expedition_monsters_logbook_chance_+%', { en: '40% increased Quantity of Expedition Logbooks dropped by Runic Monsters', tw: '增加 40% 符文怪物掉落探險日誌的數量' }, '', 'reward')
  ]

  const linesB = [
    sampleLine('expedition_remnant_runic_henge_bouns', { en: 'Adds an Inscribable slot to the Remnant', tw: '為遺物添加一個銘刻槽位' }, '', 'reward', true),
    sampleLine('expedition_twinned_elites', { en: 'Runic Monsters are Duplicated', tw: '符文怪物被複製' }, '', 'reward'),
    sampleLine('expedition_remnant_azmeri_wisp_bonus', { en: 'Contains an Azmeri Spirit', tw: '含有一個阿茲莫里魂靈' }, '', 'reward', true)
  ]

  return (
    <section className="regex-panel">
      <h4>{t('atlasMarks.preview.title')}</h4>
      <div className="exp-preview-stack">
        <div className="game-shot">
          <div className="gs-head normal">{en ? 'Verisium Remnant (6 Slots)' : '維里西姆殘骸（6 槽）'}</div>
          <div className="gs-body">
            {linesA.map((l, i) => (
              <div key={i} className={`gs-mod ${l.cls}`}>
                {l.text}
              </div>
            ))}
          </div>
        </div>
        <div className="game-shot">
          <div className="gs-head normal">{en ? 'Runic Henge · Special Remnant' : '符文石陣 · 特殊遺物'}</div>
          <div className="gs-body">
            {linesB.map((l, i) => (
              <div key={i} className={`gs-mod ${l.cls}`}>
                {l.text}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
