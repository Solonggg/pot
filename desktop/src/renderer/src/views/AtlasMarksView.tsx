/**
 * 异界策略 · 异界标记：换界石与 8 种碑牌的高价值词缀高亮 + 探险日志岛屿传言注释。
 * 页签按标记对象划分（换界石 │ 辐照 · 各玩法碑牌），探险页内切换「石板词缀 / 岛屿传言」。
 * 编辑态即改即存 settings.atlasMarks；「应用」按 domain='atlas' 提交，其余页补丁由 main 沿用上次实际应用状态。
 * 需求：doc/requirements/20260926-atlas-game-marks.md
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import type { AppSettings } from '@shared/auth'
import { countPendingChanges, normalizeAtlasMarks, type AtlasMarksConfig } from '@shared/atlas-marks'
import type { DisplayLang } from '../modifier/match'
import { atlasMarksData } from '../modifier/atlas-marks'
import { useAppStore } from '../store'
import { useT } from '../i18n'
import { useGamePatch } from './useGamePatch'
import { AffixMarksPanel } from './atlas/AffixMarksPanel'
import { RumourPanel } from './atlas/RumourPanel'
import { AffixPreview, AtlasApplyPanel, RumourOptions, RumourPreview } from './atlas/AtlasSide'
import { ATLAS_TABS, tabIcon, type AtlasTab } from './atlas/shared'

/** 截图深链：?atlasTab=breach&atlasSeg=rumour（同正则工具 rscene 先例）。 */
const params = new URLSearchParams(window.location.search)
const initialTab = ATLAS_TABS.some((x) => x.key === params.get('atlasTab')) ? (params.get('atlasTab') as AtlasTab) : 'waystone'
const initialSeg = params.get('atlasSeg') === 'rumour' ? 'rumour' : 'tablet'

export function AtlasMarksView({
  lang,
  settings,
  onSaveSettings
}: {
  lang: DisplayLang
  settings: AppSettings
  onSaveSettings(s: AppSettings): void
}): JSX.Element {
  const t = useT()
  const gp = useGamePatch()
  const reloadSettings = useAppStore((s) => s.reloadSettings)
  const [tab, setTab] = useState<AtlasTab>(initialTab)
  const [expSeg, setExpSeg] = useState<'tablet' | 'rumour'>(initialSeg)
  const data = atlasMarksData
  const config = useMemo(() => normalizeAtlasMarks(settings.atlasMarks), [settings.atlasMarks])
  const applied = settings.appliedAtlasMarks ? normalizeAtlasMarks(settings.appliedAtlasMarks) : null
  const pending = countPendingChanges(data, config, applied)
  const onChange = (next: AtlasMarksConfig): void => onSaveSettings({ ...settings, atlasMarks: next })

  const onApply = async (): Promise<void> => {
    await gp.apply({ domain: 'atlas', atlas: config })
    await reloadSettings()
  }
  const onRestore = async (): Promise<void> => {
    await gp.restore('atlas')
    await reloadSettings()
  }

  if (data.affixes.length === 0) {
    return (
      <div className="atlas-page">
        <section className="regex-panel mark-empty">{t('atlasMarks.noData')}</section>
      </div>
    )
  }

  const rumourPage = tab === 'expedition' && expSeg === 'rumour'
  return (
    <div className="atlas-page">
      <div className="tabs" role="tablist" aria-label={t('atlasMarks.tabsLabel')}>
        {ATLAS_TABS.map((x) => (
          <span key={x.key} style={{ display: 'contents' }}>
            {x.key === 'irradiated' && <span className="tab-sep" aria-hidden="true" />}
            <button
              type="button"
              role="tab"
              className={`tab-icon${tab === x.key ? ' active' : ''}`}
              aria-selected={tab === x.key}
              onClick={() => setTab(x.key)}
            >
              <img src={tabIcon(x.icon)} alt="" width={22} height={22} />
              {t(`atlasMarks.tab.${x.key}`)}
            </button>
          </span>
        ))}
      </div>
      {tab === 'expedition' && (
        <div className="seg-group" role="radiogroup" aria-label={t('atlasMarks.seg.label')}>
          {(['tablet', 'rumour'] as const).map((k) => (
            <button
              key={k}
              type="button"
              className={`seg-btn${expSeg === k ? ' active' : ''}`}
              aria-pressed={expSeg === k}
              onClick={() => setExpSeg(k)}
            >
              {t(`atlasMarks.seg.${k}`)}
            </button>
          ))}
        </div>
      )}
      <div className="atlas-layout">
        <div className="atlas-left">
          {rumourPage ? (
            <RumourPanel rumours={data.rumours} config={config} lang={lang} onChange={onChange} />
          ) : (
            <AffixMarksPanel tab={tab} affixes={data.affixes} config={config} lang={lang} onChange={onChange} />
          )}
        </div>
        <aside className="atlas-right">
          {rumourPage ? (
            <>
              <RumourPreview rumours={data.rumours} config={config} clientLang={settings.clientLang} />
              <RumourOptions config={config} onChange={onChange} />
            </>
          ) : (
            <AffixPreview tab={tab} affixes={data.affixes} config={config} clientLang={settings.clientLang} />
          )}
          <AtlasApplyPanel
            gp={gp}
            pending={pending}
            applied={applied !== null}
            config={config}
            onChange={onChange}
            onApply={() => void onApply()}
            onRestore={() => void onRestore()}
          />
        </aside>
      </div>
    </div>
  )
}
