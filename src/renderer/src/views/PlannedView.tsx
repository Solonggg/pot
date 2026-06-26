/** 预留模块占位视图：说明规划范围与风险，功能开发中（文案见 i18n planned.*） */
import { useT } from '../i18n'

export function PlannedView({ moduleKey }: { moduleKey: 'l10n' | 'fx' | 'craftsim' }): JSX.Element {
  const t = useT()
  return (
    <div className="planned-layout">
      <div className="regex-panel">
        <h4>{t('planned.title')}</h4>
        <p className="planned-intro">{t(`planned.${moduleKey}.intro`)}</p>
        <ul className="planned-features">
          {[0, 1, 2, 3].map((i) => (
            <li key={i}>{t(`planned.${moduleKey}.feat${i}`)}</li>
          ))}
        </ul>
        <div className="planned-risk">{t(`planned.${moduleKey}.risk`)}</div>
        <div className="planned-state">
          <span className="state-tag">{t('planned.stateTag')}</span>
          {t('planned.stateDesc')}
        </div>
      </div>
    </div>
  )
}
