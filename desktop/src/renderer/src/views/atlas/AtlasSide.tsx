/**
 * 异界标记页右栏：游戏内效果示意（按客户端语言）、传言注释开关、应用到游戏。
 * author: wangjie
 */
import type { AtlasMap, AtlasMarkAffix, AtlasMarksConfig, ExpeditionRumour, RumourColorFrom } from '@shared/atlas-marks'
import { annotateRumourText, islandTraitText, normalizeExpeditionMarks, rumourGrade } from '@shared/atlas-marks'
import { GamePatchActions } from '../../components/GamePatchActions'
import { Switch } from '../../components/Switch'
import { t as tr, useT } from '../../i18n'
import type { UseGamePatch } from '../useGamePatch'
import { clientIsEnglish, currentMin, isEnabled, isListed, sampleText, tabPool, type AtlasTab } from './shared'

/** 游戏内效果：示意 tooltip（换界石 / 碑牌）。 */
export function AffixPreview({
  tab,
  affixes,
  config,
  clientLang
}: {
  tab: AtlasTab
  affixes: AtlasMarkAffix[]
  config: AtlasMarksConfig
  clientLang: string
}): JSX.Element {
  const t = useT()
  const en = clientIsEnglish(clientLang)
  const gl = en ? 'en' : 'tw'
  const pool = tabPool(affixes, tab)
  const marked = pool.filter((a) => isListed(a, config) && isEnabled(a, config)).slice(0, 5)
  const plain = pool.filter((a) => !isListed(a, config)).slice(0, 2)
  const label = config.style.withLabel ? (en ? ' [Value]' : '【高價】') : ''
  const head = tab === 'waystone' ? (en ? 'Waystone (Tier 15)' : '換界石（階級 15）') : tr(`atlasMarks.title.${tab}`, gl)
  return (
    <section className="regex-panel">
      <h4>{t('atlasMarks.preview.title')}</h4>
      <div className="game-shot">
        <div className={`gs-head${tab === 'waystone' ? '' : ' normal'}`}>{head}</div>
        <div className="gs-body">
          {tab !== 'waystone' && (
            <>
              <div className="gs-prop">{tr('atlasMarks.preview.uses', gl, { n: 10 })}</div>
              <div className="gs-sep" />
            </>
          )}
          {plain[0] && <div className="gs-mod">{sampleText(plain[0], null, en)}</div>}
          {marked.map((a) => (
            <div key={a.key} className="gs-mod hi">
              {sampleText(a, currentMin(a, config), en)}
              {label}
            </div>
          ))}
          {plain[1] && <div className="gs-mod">{sampleText(plain[1], null, en)}</div>}
        </div>
      </div>
    </section>
  )
}

/** 游戏内效果：异界地图提示框示意（第一张重点地图，标题为「★地图名 备注」；没有重点地图时按原样显示第一张）。 */
export function MapPreview({
  maps,
  config,
  clientLang
}: {
  maps: AtlasMap[]
  config: AtlasMarksConfig
  clientLang: string
}): JSX.Element {
  const t = useT()
  const en = clientIsEnglish(clientLang)
  const map = maps.find((m) => config.maps[m.areaId]) ?? maps[0]
  const mark = map ? config.maps[map.areaId] : undefined
  const name = map ? (en ? map.name.en : map.name.tw) : ''
  return (
    <section className="regex-panel">
      <h4>{t('atlasMarks.preview.title')}</h4>
      <div className="game-map">
        <div className={`gm-head${mark ? ' hi' : ''}`}>
          {mark ? `★${[name, mark.note.trim()].filter(Boolean).join(' ')}` : name}
        </div>
      </div>
    </section>
  )
}

/** 游戏内效果：探险日志对话框示意（最高、居中、最低评级各一条）。 */
export function RumourPreview({
  rumours,
  config,
  clientLang
}: {
  rumours: ExpeditionRumour[]
  config: AtlasMarksConfig
  clientLang: string
}): JSX.Element {
  const t = useT()
  const en = clientIsEnglish(clientLang)
  const gl = en ? 'en' : 'tw'
  const sorted = [...rumours].sort((a, b) => a.sort - b.sort)
  const picks = [sorted[sorted.length - 1], sorted[Math.floor(sorted.length / 2)], sorted[0]].filter(Boolean)
  return (
    <section className="regex-panel">
      <h4>{t('atlasMarks.preview.title')}</h4>
      <div className="game-dialog">
        <div className="gd-title">{tr('atlasMarks.preview.dialogTitle', gl)}</div>
        <div className="gd-list">
          <div className="gd-opt head">{tr('atlasMarks.preview.dialogHead', gl)}</div>
          {picks.map((r) => {
            const out = annotateRumourText(
              en ? r.rumour.en : r.rumour.tw,
              en ? r.map.en : r.map.tw,
              rumourGrade(r, config),
              config,
              config.rumour.notes[r.areaId],
              islandTraitText(r.areaId, gl)
            )
            return (
              <div key={r.areaId} className="gd-opt">
                {en ? r.rumour.en : r.rumour.tw}
                {out.note && <span className={`gd-note${out.highlight ? ' hi' : ''}`}> {out.note}</span>}
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

/** 传言注释内容开关。 */
export function RumourOptions({
  config,
  onChange
}: {
  config: AtlasMarksConfig
  onChange(next: AtlasMarksConfig): void
}): JSX.Element {
  const t = useT()
  const r = config.rumour
  const exp = normalizeExpeditionMarks(config.expedition)
  const set = (patch: Partial<AtlasMarksConfig['rumour']>): void => onChange({ ...config, rumour: { ...r, ...patch } })
  return (
    <section className="regex-panel">
      <h4>{t('atlasMarks.rumour.optionsTitle')}</h4>
      <div className="gp-toggles">
        <Switch checked={r.showMap} label={t('atlasMarks.rumour.showMap')} onChange={(v) => set({ showMap: v })} />
        <Switch checked={r.showGrade} label={t('atlasMarks.rumour.showGrade')} onChange={(v) => set({ showGrade: v })} />
        <Switch
          checked={exp.rumourShowTraits}
          label={t('atlasMarks.rumour.showTraits')}
          onChange={(v) => onChange({ ...config, expedition: { ...exp, rumourShowTraits: v } })}
        />
        <Switch
          checked={r.colorFrom !== null}
          label={t('atlasMarks.rumour.colorize')}
          onChange={(v) => set({ colorFrom: v ? 'A' : null })}
        />
        {r.colorFrom !== null && (
          <div className="rumour-from">
            <span>{t('atlasMarks.rumour.colorFrom')}</span>
            <div className="chip-list" role="radiogroup" aria-label={t('atlasMarks.rumour.colorFrom')}>
              {(['S', 'A', 'B'] as RumourColorFrom[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  className="chip"
                  role="radio"
                  aria-checked={r.colorFrom === g}
                  aria-pressed={r.colorFrom === g}
                  onClick={() => set({ colorFrom: g })}
                >
                  {t('atlasMarks.rumour.from', { g })}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

/** 应用到游戏：未应用改动数 + 标签开关 + 应用 / 还原（只撤异界标记，其余补丁保留）。 */
export function AtlasApplyPanel({
  gp,
  pending,
  applied,
  config,
  onChange,
  onApply,
  onRestore
}: {
  gp: UseGamePatch
  pending: number
  applied: boolean
  config: AtlasMarksConfig
  onChange(next: AtlasMarksConfig): void
  onApply(): void
  onRestore(): void
}): JSX.Element {
  const t = useT()
  const running = gp.status?.gameRunning ?? false
  const noPath = !(gp.status?.hasGamePath ?? false)
  const appliedAt = gp.status?.appliedAt
  return (
    <section className="regex-panel">
      <h4>{t('atlasMarks.apply.title')}</h4>
      <div className="gp-status-head">
        {pending > 0 ? (
          <span className="gp-badge warn">
            <i className="state-dot" />
            {t('atlasMarks.apply.pending', { n: pending })}
          </span>
        ) : (
          <span className={`gp-badge${applied ? ' on' : ''}`}>
            <i className="state-dot" />
            {applied ? t('atlasMarks.apply.applied') : t('gamefiles.state.unpatched')}
          </span>
        )}
        {appliedAt && (
          <span className="gp-status-time">
            {t('gamefiles.status.appliedAt', { time: new Date(appliedAt).toLocaleString() })}
          </span>
        )}
      </div>
      <Switch
        checked={config.style.withLabel}
        label={t('atlasMarks.apply.withLabel')}
        onChange={(v) => onChange({ ...config, style: { ...config.style, withLabel: v } })}
      />
      {running && <div className="gp-restore-hint">{t('gamefiles.status.gameRunning')}</div>}
      {noPath && <div className="gp-restore-hint">{t('gamefiles.status.noGamePath')}</div>}
      <GamePatchActions
        disabled={gp.busy || running || noPath}
        busy={gp.busy}
        progress={gp.progress}
        stages={gp.stages}
        result={gp.lastResult}
        onApply={onApply}
        onRestore={onRestore}
        canRestore={gp.status?.state === 'patched'}
      />
      {gp.lastResult?.warnings?.map((w) => (
        <div key={w} className="gp-restore-hint">
          {w}
        </div>
      ))}
    </section>
  )
}
