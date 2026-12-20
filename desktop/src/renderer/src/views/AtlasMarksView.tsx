/**
 * 异界 · 异界标记：重点地图（光柱 + 备注）、换界石与 8 种碑牌的高价值词缀高亮、探险日志岛屿传言注释。
 * 页签按标记对象划分（地图、换界石、辐照、各玩法碑牌），探险页内切换「石板词缀 / 岛屿传言」。
 * 编辑态即改即存 settings.atlasMarks；「应用」按 domain='atlas' 提交，其余页补丁由 main 沿用上次实际应用状态。
 * 需求：doc/requirements/20260926-atlas-game-marks.md
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import type { AppSettings } from '@shared/auth'
import {
  countPendingChanges,
  EXPEDITION_STONE_ALL_ON,
  normalizeAtlasMarks,
  normalizeExpeditionMarks,
  type AtlasMarksConfig
} from '@shared/atlas-marks'
import type { DisplayLang } from '../modifier/match'
import { atlasMarksData } from '../modifier/atlas-marks'
import { useAppStore } from '../store'
import { useT } from '../i18n'
import { useGamePatch } from './useGamePatch'
import { AffixMarksPanel } from './atlas/AffixMarksPanel'
import { RumourPanel } from './atlas/RumourPanel'
import { AffixPreview, AtlasApplyPanel, MapPreview, RumourOptions, RumourPreview } from './atlas/AtlasSide'
import { MapMarksPanel } from './atlas/MapMarksPanel'
import { ExpeditionRemnantPanel, ExpeditionRemnantPreview } from './atlas/ExpeditionRemnantPanel'
import { ExpeditionStonePanel, ExpeditionStonePreview } from './atlas/ExpeditionStonePanel'
import { ATLAS_TABS, type AtlasTab } from './atlas/shared'
import { PageTabs } from '../components/PageTabs'

type ExpeditionSeg = 'tablet' | 'rumour' | 'remnant' | 'stone'
const EXPEDITION_SEGS: readonly ExpeditionSeg[] = ['tablet', 'rumour', 'remnant', 'stone']

/** 截图深链：?atlasTab=expedition&atlasSeg=stone[&atlasDemo=stone]（同正则工具 rscene 先例）。 */
const params = new URLSearchParams(window.location.search)
const initialTab = ATLAS_TABS.some((x) => x.key === params.get('atlasTab')) ? (params.get('atlasTab') as AtlasTab) : 'maps'
const rawSeg = params.get('atlasSeg')
const initialSeg: ExpeditionSeg = EXPEDITION_SEGS.includes(rawSeg as ExpeditionSeg) ? (rawSeg as ExpeditionSeg) : 'tablet'
const demoStoneOn = params.get('atlasDemo') === 'stone'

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
  const [expSeg, setExpSeg] = useState<ExpeditionSeg>(initialSeg)
  const data = atlasMarksData
  const config = useMemo(() => {
    const base = normalizeAtlasMarks(settings.atlasMarks)
    if (!demoStoneOn) return base
    const exp = normalizeExpeditionMarks(base.expedition)
    return { ...base, expedition: { ...exp, stone: { ...EXPEDITION_STONE_ALL_ON } } }
  }, [settings.atlasMarks])
  const applied = settings.appliedAtlasMarks ? normalizeAtlasMarks(settings.appliedAtlasMarks) : null
  const pending = countPendingChanges(data, config, applied, settings.appliedAtlasSnapshot)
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
  const remnantPage = tab === 'expedition' && expSeg === 'remnant'
  const stonePage = tab === 'expedition' && expSeg === 'stone'
  return (
    <div className="atlas-page">
      <PageTabs
        ariaLabel={t('atlasMarks.tabsLabel')}
        value={tab}
        onChange={setTab}
        tabs={ATLAS_TABS.map((x) => ({ key: x.key, label: t(`atlasMarks.tab.${x.key}`), icon: x.icon }))}
      />
      {tab === 'expedition' && (
        <div className="seg-group" role="radiogroup" aria-label={t('atlasMarks.seg.label')}>
          {EXPEDITION_SEGS.map((k) => (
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
          {tab === 'maps' ? (
            <MapMarksPanel maps={data.maps} config={config} lang={lang} onChange={onChange} />
          ) : rumourPage ? (
            <RumourPanel rumours={data.rumours} config={config} lang={lang} onChange={onChange} />
          ) : remnantPage ? (
            <ExpeditionRemnantPanel config={config} lang={lang} onChange={onChange} />
          ) : stonePage ? (
            <ExpeditionStonePanel config={config} lang={lang} onChange={onChange} />
          ) : (
            <AffixMarksPanel tab={tab} affixes={data.affixes} config={config} lang={lang} onChange={onChange} />
          )}
        </div>
        <aside className="atlas-right">
          {tab === 'maps' ? (
            <MapPreview maps={data.maps} config={config} clientLang={settings.clientLang} />
          ) : rumourPage ? (
            <>
              <RumourPreview rumours={data.rumours} config={config} clientLang={settings.clientLang} />
              <RumourOptions config={config} onChange={onChange} />
            </>
          ) : remnantPage ? (
            <ExpeditionRemnantPreview config={config} clientLang={settings.clientLang} />
          ) : stonePage ? (
            <ExpeditionStonePreview config={config} clientLang={settings.clientLang} />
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
