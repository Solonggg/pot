import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ConquerorsTroop } from '@shared/atlas-nav'
import { PoeTooltipFrame } from '../../components/poe-tooltip/PoeTooltipFrame'
import { PoeSeparator } from '../../components/poe-tooltip/PoeTooltipSurface'
import { useT } from '../../i18n'
import { fxAssetSrc } from '../../lib/icon'
import type { DisplayLang } from '../../modifier/match'

export function TroopIdentity({ troop, lang, cost }: {
  troop: ConquerorsTroop
  lang: DisplayLang
  cost?: number | null
}): JSX.Element {
  const t = useT()
  const tipId = useId()
  const [anchor, setAnchor] = useState<DOMRect | null>(null)
  const [failed, setFailed] = useState(false)
  const { detail } = troop
  const name = troop.name[lang] || troop.name.en
  const portrait = failed ? undefined : fxAssetSrc(detail?.portrait)
  const info = detail?.text?.[lang]
  useEffect(() => {
    if (!anchor) return
    const close = (): void => setAnchor(null)
    const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', key)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [anchor])

  return (
    <span
      className="an-troop"
      tabIndex={info ? 0 : undefined}
      aria-describedby={anchor ? tipId : undefined}
      onMouseEnter={(e) => info && setAnchor(e.currentTarget.getBoundingClientRect())}
      onMouseLeave={() => setAnchor(null)}
      onFocus={(e) => info && setAnchor(e.currentTarget.getBoundingClientRect())}
      onBlur={() => setAnchor(null)}
    >
      {portrait
        ? <img className="an-portrait" alt="" src={portrait} onError={() => setFailed(true)} />
        : <span className="an-portrait" aria-hidden="true">{name[0]}</span>}
      <span>
        <span>{name}</span>
        {lang !== 'en' && <span className="an-troop-en">{troop.name.en}</span>}
      </span>
      {anchor && detail && info && createPortal(
        <PoeTooltipFrame
          id={tipId}
          anchor={anchor}
          recalcKey={info}
          variant="gem"
          className="an-troop-tip"
          headIcon={portrait}
          nameLines={[info.name === name ? name : `${name} · ${info.name}`]}
          headTag={`${info.faction} · ${info.tags}`}
        >
          <div className="poe-tt-prop an-troop-stats">
            <span>{t('atlasNav.recruit.power')} <span className="hl">{troop.power}</span></span>
            <span>{t('atlasNav.recruit.life')} <span className="hl">{detail.life}</span></span>
            <span>{t('atlasNav.recruit.damage')} <span className="hl">{detail.damage}</span></span>
          </div>
          {info.resistances.length > 0 && <div className="an-troop-resists">{info.resistances.join(' · ')}</div>}
          {info.traits.length > 0 && <PoeSeparator variant="gem" />}
          {info.traits.map((trait, idx) => <div key={idx} className="an-troop-trait">{trait}</div>)}
          {(cost != null || detail.bastionCost != null) && (
            <>
              <PoeSeparator variant="gem" />
              <div className="an-troop-costs">
                {cost != null && <span>{t('atlasNav.recruit.atlasCost')} {cost}G</span>}
                {detail.bastionCost != null && <span>{t('atlasNav.recruit.bastionCost')} {detail.bastionCost}G</span>}
              </div>
            </>
          )}
        </PoeTooltipFrame>, document.body
      )}
    </span>
  )
}
