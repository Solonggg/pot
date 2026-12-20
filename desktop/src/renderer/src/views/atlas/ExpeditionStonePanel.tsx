/**
 * 探险 · 石碑原生符文角标 & 符形密典「未發現」高亮 & 小地图/3D光柱设置（零浮层，纯游戏原生补丁）。
 * author: wangjie
 */
import type { AtlasMarksConfig } from '@shared/atlas-marks'
import { EXPEDITION_RUNES, normalizeExpeditionMarks } from '@shared/atlas-marks'
import type { DisplayLang } from '../../modifier/match'
import { Switch } from '../../components/Switch'
import { useT } from '../../i18n'
import { clientIsEnglish, pick } from './shared'

const RARE_RUNES = EXPEDITION_RUNES.filter((r) => r.rare)
const COMMON_RUNES = EXPEDITION_RUNES.filter((r) => !r.rare)
const PREVIEW_STONE_IDS = ['fire', 'celestial', 'soul', 'time', 'opulent', 'stone'] as const

export function ExpeditionStonePanel({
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
  const st = exp.stone
  const mm = exp.minimap
  const missingSet = new Set(st.missingRunes)

  const updateStone = (patch: Partial<typeof st>): void => {
    onChange({ ...config, expedition: { ...exp, stone: { ...st, ...patch } } })
  }

  const updateMinimap = (patch: Partial<typeof mm>): void => {
    onChange({ ...config, expedition: { ...exp, minimap: { ...mm, ...patch } } })
  }

  const toggleMissing = (id: string): void => {
    const next = new Set(missingSet)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    updateStone({ missingRunes: [...next] })
  }

  return (
    <>
      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasMarks.exp.stone.title')}</h4>
          <span className="atlas-tag preset">{t('atlasMarks.exp.zeroOverlay')}</span>
        </div>

        <div className="exp-switches">
          <div className="exp-switch-item">
            <Switch
              checked={st.highlightUndiscovered}
              label={t('atlasMarks.exp.stone.undiscovered')}
              onChange={(v) => updateStone({ highlightUndiscovered: v })}
            />
            <p className="exp-hint">{t('atlasMarks.exp.stone.undiscoveredHint')}</p>
          </div>
          <div className="exp-switch-item">
            <Switch
              checked={st.highlightRareRunes}
              label={t('atlasMarks.exp.stone.rareFrame')}
              onChange={(v) => updateStone({ highlightRareRunes: v })}
            />
            <p className="exp-hint">{t('atlasMarks.exp.stone.rareFrameHint')}</p>
          </div>
        </div>

        <div className="exp-rune-section">
          <div className="exp-rune-head">
            <div className="exp-rune-title">
              <span>{t('atlasMarks.exp.stone.missingTitle')}</span>
              <span className="exp-tier-count">
                {t('atlasMarks.exp.stone.missingCount', { n: st.missingRunes.length, total: EXPEDITION_RUNES.length })}
              </span>
            </div>
            <div className="exp-rune-actions">
              <button
                type="button"
                className="btn ghost small"
                onClick={() => updateStone({ missingRunes: RARE_RUNES.map((r) => r.id) })}
              >
                {t('atlasMarks.exp.stone.markRare')}
              </button>
              <button
                type="button"
                className="btn ghost small"
                onClick={() => updateStone({ missingRunes: EXPEDITION_RUNES.map((r) => r.id) })}
              >
                {t('atlasMarks.exp.stone.markAll')}
              </button>
              <button
                type="button"
                className="btn ghost small"
                disabled={st.missingRunes.length === 0}
                onClick={() => updateStone({ missingRunes: [] })}
              >
                {t('atlasMarks.exp.stone.clearAll')}
              </button>
            </div>
          </div>
          <p className="exp-hint">{t('atlasMarks.exp.stone.missingHint')}</p>

          <div className="exp-rune-group-label rare">{t('atlasMarks.exp.stone.groupRare')}</div>
          <div className="exp-rune-grid is-rare-grid" role="group" aria-label={t('atlasMarks.exp.stone.groupRare')}>
            {RARE_RUNES.map((r) => {
              const active = missingSet.has(r.id)
              return (
                <button
                  key={r.id}
                  type="button"
                  className={`chip exp-rune-chip${active ? ' is-missing' : ''}`}
                  aria-pressed={active}
                  onClick={() => toggleMissing(r.id)}
                >
                  <span>{pick(r.name, lang)}</span>
                  {active && <span className="exp-chip-miss">{t('atlasMarks.exp.stone.missTag')}</span>}
                </button>
              )
            })}
          </div>

          <div className="exp-rune-group-label">{t('atlasMarks.exp.stone.groupCommon')}</div>
          <div className="exp-rune-grid" role="group" aria-label={t('atlasMarks.exp.stone.groupCommon')}>
            {COMMON_RUNES.map((r) => {
              const active = missingSet.has(r.id)
              return (
                <button
                  key={r.id}
                  type="button"
                  className={`chip exp-rune-chip${active ? ' is-missing' : ''}`}
                  aria-pressed={active}
                  onClick={() => toggleMissing(r.id)}
                >
                  <span>{pick(r.name, lang)}</span>
                  {active && <span className="exp-chip-miss">{t('atlasMarks.exp.stone.missTag')}</span>}
                </button>
              )
            })}
          </div>
        </div>
      </section>

      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasMarks.exp.minimap.title')}</h4>
        </div>
        <div className="exp-switches">
          <div className="exp-switch-item">
            <Switch
              checked={mm.boostIcons}
              label={t('atlasMarks.exp.minimap.boostIcons')}
              onChange={(v) => updateMinimap({ boostIcons: v })}
            />
            <p className="exp-hint">{t('atlasMarks.exp.minimap.boostIconsHint')}</p>
          </div>
          <div className="exp-switch-item">
            <Switch
              checked={mm.specialBeams}
              label={t('atlasMarks.exp.minimap.specialBeams')}
              onChange={(v) => updateMinimap({ specialBeams: v })}
            />
            <p className="exp-hint">{t('atlasMarks.exp.minimap.specialBeamsHint')}</p>
          </div>
        </div>
      </section>
    </>
  )
}

/** 右栏实时游戏内预览：维里西姆石碑 6 槽原生符文图标 + 符形密典「未發現」行。 */
export function ExpeditionStonePreview({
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
  const st = exp.stone
  const missingSet = new Set(st.missingRunes)

  return (
    <section className="regex-panel">
      <h4>{t('atlasMarks.preview.title')}</h4>
      <div className="game-shot exp-stone-shot">
        <div className="gs-head normal">{en ? 'Verisium Remnant · Rune Slots' : '維里西姆石碑 · 原生符文欄'}</div>
        <div className="exp-preview-slots">
          {PREVIEW_STONE_IDS.map((id) => {
            const rune = EXPEDITION_RUNES.find((r) => r.id === id)!
            const isRare = st.highlightRareRunes && rune.rare
            const isMissing = missingSet.has(id)
            const cls = [
              'exp-slot-box',
              isRare ? 'is-rare' : '',
              isMissing ? 'is-missing' : ''
            ]
              .filter(Boolean)
              .join(' ')
            return (
              <div key={id} className={cls}>
                {isRare && <span className="exp-badge-rare">{en ? 'R' : '稀'}</span>}
                {isMissing && <span className="exp-badge-miss">{en ? '!' : '缺'}</span>}
                <span className="exp-slot-name">{rune.name[lk]}</span>
              </div>
            )
          })}
        </div>

        <div className="gs-sep" />

        <div className="exp-tome-preview">
          <div className="exp-tome-title">{en ? 'Runeshape Tome' : '符形密典 · 選擇組合'}</div>
          <div className="exp-tome-row unlocked">
            <span>{en ? '6-Slot · Olroth Logbook ×1' : '6 槽 · 歐羅什的日誌 ×1'}</span>
          </div>
          <div className={`exp-tome-row${st.highlightUndiscovered ? ' undisc-hi' : ' undisc'}`}>
            <span>
              {st.highlightUndiscovered
                ? en
                  ? '★ Undiscovered · New'
                  : '★ 未發現 · 開圖鑑'
                : en
                  ? 'Undiscovered'
                  : '未發現'}
            </span>
          </div>
          <div className="exp-tome-row unlocked">
            <span>{en ? '7-Slot · Celestial Alloy ×1' : '7 槽 · 星界合金 ×1'}</span>
          </div>
          <div className={`exp-tome-row${st.highlightUndiscovered ? ' undisc-hi' : ' undisc'}`}>
            <span>
              {st.highlightUndiscovered
                ? en
                  ? '★ Undiscovered · New'
                  : '★ 未發現 · 開圖鑑'
                : en
                  ? 'Undiscovered'
                  : '未發現'}
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}
