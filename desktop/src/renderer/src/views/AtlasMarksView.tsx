/**
 * 异界 · 异界标记：换界石与各玩法碑牌高价值词缀高亮、重点地图（光柱 + 备注）、探险遗物词缀与符文增强、岛屿传言注释。
 * 编辑态即改即存 settings.atlasMarks；应用与还原统一走侧栏全局补丁入口。
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import type { AppSettings } from '@shared/auth'
import {
  EXPEDITION_STONE_ALL_ON,
  normalizeAtlasMarks,
  normalizeExpeditionMarks,
  type AtlasMarksConfig
} from '@shared/atlas-marks'
import { normalizeAtlasNavConfig } from '@shared/atlas-nav'
import type { DisplayLang } from '../modifier/match'
import { atlasMarksData } from '../modifier/atlas-marks'
import { useT } from '../i18n'
import { AffixMarksPanel } from './atlas/AffixMarksPanel'
import { RumourPanel } from './atlas/RumourPanel'
import { AffixPreview, MapPreview, RumourOptions, RumourPreview } from './atlas/AtlasSide'
import { MapMarksPanel } from './atlas/MapMarksPanel'
import { ExpeditionRemnantPanel, ExpeditionRemnantPreview } from './atlas/ExpeditionRemnantPanel'
import { ExpeditionStonePanel, ExpeditionStonePreview } from './atlas/ExpeditionStonePanel'
import {
  ATLAS_NAV_SEGS,
  AtlasNavPanel,
  AtlasNavSide,
  useAtlasNavState,
  type AtlasNavSeg
} from './atlas/AtlasNavPanel'
import { ATLAS_TABS, type AtlasTab } from './atlas/shared'
import { PageTabs } from '../components/PageTabs'
import { AtlasCastles, useCastleFilter } from '../components/AtlasCastles'

type ExpeditionSeg = 'tablet' | 'remnant' | 'stone' | 'rumour'
const EXPEDITION_SEGS: readonly ExpeditionSeg[] = ['tablet', 'remnant', 'stone', 'rumour']

/** 截图深链：?atlasTab=expedition&atlasSeg=stone 或 ?atlasTab=nav&navSeg=hideout（同正则工具 rscene 先例）。 */
const params = new URLSearchParams(window.location.search)
const initialTab = ATLAS_TABS.find((x) => x.key === params.get('atlasTab'))?.key ?? ATLAS_TABS[0].key
const rawSeg = params.get('atlasSeg')
const initialSeg: ExpeditionSeg = EXPEDITION_SEGS.includes(rawSeg as ExpeditionSeg) ? (rawSeg as ExpeditionSeg) : 'tablet'
const rawNavSeg = params.get('navSeg')
const initialNavSeg: AtlasNavSeg = ATLAS_NAV_SEGS.includes(rawNavSeg as AtlasNavSeg) ? (rawNavSeg as AtlasNavSeg) : 'hideout'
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
  const [tab, setTab] = useState<AtlasTab>(initialTab)
  const [expSeg, setExpSeg] = useState<ExpeditionSeg>(initialSeg)
  const [navSeg, setNavSeg] = useState<AtlasNavSeg>(initialNavSeg)
  const data = atlasMarksData
  const navConfig = useMemo(() => normalizeAtlasNavConfig(settings.atlasNav), [settings.atlasNav])
  const { snap: navSnap } = useAtlasNavState(navConfig, lang)
  const showCastles = tab === 'nav' && navSeg === 'castles'
  const castleFilter = useCastleFilter(showCastles ? navSnap : null)
  const config = useMemo(() => {
    const base = normalizeAtlasMarks(settings.atlasMarks)
    if (!demoStoneOn) return base
    const exp = normalizeExpeditionMarks(base.expedition)
    return { ...base, expedition: { ...exp, stone: { ...EXPEDITION_STONE_ALL_ON } } }
  }, [settings.atlasMarks])
  const onChange = (next: AtlasMarksConfig): void => onSaveSettings({ ...settings, atlasMarks: next })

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
      {tab === 'nav' && (
        <div className="seg-group" role="radiogroup" aria-label={t('atlasNav.seg.label')}>
          {ATLAS_NAV_SEGS.map((k) => (
            <button
              key={k}
              type="button"
              className={`seg-btn${navSeg === k ? ' active' : ''}`}
              aria-pressed={navSeg === k}
              onClick={() => setNavSeg(k)}
            >
              {t(`atlasNav.seg.${k}`)}
            </button>
          ))}
        </div>
      )}
      <div className="atlas-layout">
        <div className="atlas-left">
          {tab === 'nav' ? (
            navSeg === 'castles'
              ? <AtlasCastles snap={navSnap} filter={castleFilter} onJump={(req) => void window.pot?.atlasNav?.jump(req)} />
              : <AtlasNavPanel seg={navSeg} lang={lang} settings={settings} snap={navSnap} onSaveSettings={onSaveSettings} />
          ) : tab === 'maps' ? (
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
          {tab === 'nav' ? (
            <AtlasNavSide snap={navSnap} castles={showCastles ? castleFilter.rows : undefined} />
          ) : tab === 'maps' ? (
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
            <AffixPreview
              tab={tab}
              affixes={data.affixes}
              config={config}
              clientLang={settings.clientLang}
              onChange={onChange}
            />
          )}
        </aside>
      </div>
    </div>
  )
}
