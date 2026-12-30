/**
 * 探险 · 石碑符文全覆盖大字 & 一眼看穿套件 & 小地图/3D光柱设置（零浮层，纯游戏原生补丁）。
 * author: wangjie
 */
import { useEffect, useRef } from 'react'
import { REMNANT_ICON_SIZE, REMNANT_MARKERS, renderRemnantMarker } from '@shared/expedition-marker'
import type { AtlasMarksConfig } from '@shared/atlas-marks'
import {
  DEFAULT_EXPEDITION_MARKS,
  EXPEDITION_RUNES,
  EXPEDITION_STONE_ALL_ON,
  normalizeExpeditionMarks,
  type ExpeditionRuneTier
} from '@shared/atlas-marks'
import type { DisplayLang } from '../../modifier/match'
import { Switch } from '../../components/Switch'
import { useT } from '../../i18n'
import { clientIsEnglish, pick } from './shared'

const TIER_ORDER: readonly ExpeditionRuneTier[] = ['gold', 'danger', 'tank', 'muted']

const PREVIEW_SLOTS: readonly { id: string; prop: boolean }[] = [
  { id: 'power', prop: true },
  { id: 'opulent', prop: false },
  { id: 'bloodletting', prop: true },
  { id: 'celestial', prop: false },
  { id: 'soul', prop: false },
  { id: 'fire', prop: false }
]

const PREVIEW_INLINE_IDS = ['power', 'bloodletting', 'soul'] as const
const PREVIEW_COMBAT_IDS = ['celestial', 'toxic', 'arcane'] as const

const TIER_PREFIX: Record<ExpeditionRuneTier, string> = {
  gold: '★ ',
  danger: '✕ ',
  tank: '◆ ',
  muted: '○ '
}

function MarkerSample({ index }: { index: number }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const { width, height, data } = renderRemnantMarker(REMNANT_MARKERS[index])
    ctx.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)
  }, [index])
  return <canvas ref={ref} width={REMNANT_ICON_SIZE * 2} height={REMNANT_ICON_SIZE * 2}
    style={{ width: REMNANT_ICON_SIZE, height: REMNANT_ICON_SIZE }} aria-hidden="true" />
}

function RemnantLegend(): JSX.Element {
  const t = useT()
  return (
    <div className="game-shot exp-markers">
      <table aria-label={t('atlasMarks.exp.minimap.boostIcons')}>
        <thead>
          <tr>
            <th rowSpan={2} scope="col">{t('atlasMarks.exp.minimap.sockets')}</th>
            <th colSpan={2} scope="colgroup">{t('atlasMarks.exp.minimap.outside')}</th>
            <th colSpan={2} scope="colgroup">{t('atlasMarks.exp.minimap.covered')}</th>
          </tr>
          <tr>
            {REMNANT_MARKERS.slice(0, 4).map((m, i) => (
              <th key={i} scope="col">{t(m.selected ? 'atlasMarks.exp.minimap.selected' : 'atlasMarks.exp.minimap.open')}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {['≤ 5', '6–8', '9–10'].map((label, row) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              {[0, 1, 2, 3].map(col => <td key={col}><MarkerSample index={row * 4 + col} /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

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

  const allStoneOn =
    st.runeTextTiles &&
    st.inlineRuneEffects &&
    st.enhanceRunePopups &&
    st.highlightPropagation &&
    st.alertEnemyBarRunes &&
    st.highlightUndiscovered
  const allStoneOff =
    !st.runeTextTiles &&
    !st.inlineRuneEffects &&
    !st.enhanceRunePopups &&
    !st.highlightPropagation &&
    !st.alertEnemyBarRunes &&
    !st.highlightUndiscovered

  const updateStone = (patch: Partial<typeof st>): void => {
    onChange({ ...config, expedition: { ...exp, stone: { ...st, ...patch } } })
  }

  const updateMinimap = (patch: Partial<typeof mm>): void => {
    onChange({ ...config, expedition: { ...exp, minimap: { ...mm, ...patch } } })
  }

  return (
    <>
      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasMarks.exp.stone.title')}</h4>
          <div className="exp-head-actions">
            <button
              type="button"
              className="btn small"
              disabled={allStoneOn}
              onClick={() => updateStone(EXPEDITION_STONE_ALL_ON)}
            >
              {t('atlasMarks.exp.stone.enableAll')}
            </button>
            <button
              type="button"
              className="btn ghost small"
              disabled={allStoneOff}
              onClick={() => updateStone(DEFAULT_EXPEDITION_MARKS.stone)}
            >
              {t('atlasMarks.exp.stone.disableAll')}
            </button>
          </div>
        </div>

        <div className="exp-switches">
          <Switch
            checked={st.runeTextTiles}
            label={t('atlasMarks.exp.stone.runeTextTiles')}
            onChange={(v) => updateStone({ runeTextTiles: v })}
          />
          <Switch
            checked={st.inlineRuneEffects}
            label={t('atlasMarks.exp.stone.inlineRuneEffects')}
            onChange={(v) => updateStone({ inlineRuneEffects: v })}
          />
          <Switch
            checked={st.enhanceRunePopups}
            label={t('atlasMarks.exp.stone.enhanceRunePopups')}
            onChange={(v) => updateStone({ enhanceRunePopups: v })}
          />
          <Switch
            checked={st.highlightPropagation}
            label={t('atlasMarks.exp.stone.highlightPropagation')}
            onChange={(v) => updateStone({ highlightPropagation: v })}
          />
          <Switch
            checked={st.alertEnemyBarRunes}
            label={t('atlasMarks.exp.stone.alertEnemyBarRunes')}
            onChange={(v) => updateStone({ alertEnemyBarRunes: v })}
          />
          <Switch
            checked={st.highlightUndiscovered}
            label={t('atlasMarks.exp.stone.undiscovered')}
            onChange={(v) => updateStone({ highlightUndiscovered: v })}
          />
        </div>

        <details className="exp-rune-ref">
          <summary className="exp-rune-ref-summary">{t('atlasMarks.exp.stone.catalogSummary')}</summary>
          <div className="game-shot exp-rune-ref-body">
            {TIER_ORDER.map((tier) => {
              const list = EXPEDITION_RUNES.filter((r) => r.tier === tier)
              return (
                <div key={tier} className="exp-ref-group">
                  <div className={`exp-ref-heading tier-${tier}`}>
                    {t(`atlasMarks.exp.stone.tier.${tier}`, { n: list.length })}
                  </div>
                  <div className="exp-ref-grid">
                    {list.map((r) => {
                      const [l1, l2] = r.tileLines[lang]
                      return (
                        <div
                          key={r.id}
                          className="exp-ref-item"
                          title={`${pick(r.name, lang)}：${pick(r.inlineEffect, lang)}`}
                        >
                          <div className={`exp-mini-tile tier-${tier}`}>
                            {tier === 'gold' && r.jackpot && <span className="exp-tile-star">★</span>}
                            <span>{l1}</span>
                            <span>{l2}</span>
                          </div>
                          <span className="exp-ref-name">{pick(r.name, lang)}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </details>
      </section>

      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasMarks.exp.minimap.title')}</h4>
        </div>
        <div className="exp-switches">
          <Switch
            checked={mm.boostIcons}
            label={t('atlasMarks.exp.minimap.boostIcons')}
            onChange={(v) => updateMinimap({ boostIcons: v })}
          />
          <Switch
            checked={mm.specialBeams}
            label={t('atlasMarks.exp.minimap.specialBeams')}
            onChange={(v) => updateMinimap({ specialBeams: v })}
          />
        </div>
        {mm.boostIcons && <RemnantLegend />}
      </section>
    </>
  )
}

/** 右栏实时游戏内预览：石碑全覆盖大字 + 传递槽发光 + 悬停内联行 + 怪血条红标 + 密典「未發現」。 */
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

  return (
    <section className="regex-panel">
      <h4>{t('atlasMarks.preview.title')}</h4>
      <div className="game-shot exp-stone-shot">
        <div className="gs-head normal">
          {en ? 'Verisium Remnant · Rune Slots' : '維里西姆遺物 · 符文銘刻'}
        </div>

        {/* 1. 石碑 6 槽（含 2 个词缀传递槽） */}
        <div className="exp-preview-slots">
          {PREVIEW_SLOTS.map(({ id, prop }) => {
            const rune = EXPEDITION_RUNES.find((r) => r.id === id)!
            const [l1, l2] = rune.tileLines[lk]
            const slotCls = [
              'exp-slot-frame',
              prop ? (st.highlightPropagation ? 'is-prop-hi' : 'is-prop-vanilla') : ''
            ]
              .filter(Boolean)
              .join(' ')
            return (
              <div key={id} className={slotCls}>
                {prop && (
                  <span className={`exp-prop-tag${st.highlightPropagation ? ' is-hi' : ''}`}>
                    {en ? '▲ PROP' : '▲ 傳遞'}
                  </span>
                )}
                {st.runeTextTiles ? (
                  <div className={`exp-slot-tile tier-${rune.tier}`}>
                    {rune.tier === 'gold' && rune.jackpot && <span className="exp-tile-star">★</span>}
                    <span>{l1}</span>
                    <span>{l2}</span>
                  </div>
                ) : (
                  <div className={`exp-slot-vanilla${rune.rare ? ' is-rare' : ''}`}>
                    <span>{rune.name[lk]}</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>

        <div className="gs-sep" />

        {/* 2. 方案 1：地上石碑悬停内联效果 */}
        <div className="exp-inline-preview">
          <div className="exp-tome-title">
            {en ? 'Remnant Hover Tooltip' : '地上遺物懸停 · 符文詞條'}
          </div>
          {PREVIEW_INLINE_IDS.map((id) => {
            const rune = EXPEDITION_RUNES.find((r) => r.id === id)!
            const fullName = en ? `${rune.name.en} Rune` : `${rune.name.tw}符文`
            return (
              <div
                key={id}
                className={`exp-inline-row ${st.inlineRuneEffects ? `tier-${rune.tier}` : 'vanilla'}`}
              >
                {st.inlineRuneEffects
                  ? `${TIER_PREFIX[rune.tier]}${fullName} · ${rune.inlineEffect[lk]}`
                  : fullName}
              </div>
            )
          })}
        </div>

        <div className="gs-sep" />

        {/* 3. 方案 4：怪血条上方高危预警 + 符形密典「未發現」 */}
        <div className="exp-tome-preview">
          <div className="exp-enemy-preview">
            <span className="exp-enemy-label">{en ? 'Enemy Bar:' : '怪血條預警：'}</span>
            <div className="exp-enemy-chips">
              {PREVIEW_COMBAT_IDS.map((id) => {
                const rune = EXPEDITION_RUNES.find((r) => r.id === id)!
                return (
                  <span
                    key={id}
                    className={`exp-enemy-chip${st.alertEnemyBarRunes ? ' is-alert' : ''}`}
                  >
                    {st.alertEnemyBarRunes ? rune.combatTag?.[lk] ?? rune.name[lk] : '✦'}
                  </span>
                )
              })}
            </div>
          </div>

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
        </div>
      </div>
    </section>
  )
}
