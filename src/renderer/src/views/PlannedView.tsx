/** 预留模块占位视图：说明规划范围与风险，功能开发中 */
export interface PlannedModule {
  intro: string
  features: string[]
  risk: string | null
}

export function PlannedView({ module }: { module: PlannedModule }): JSX.Element {
  return (
    <div className="planned-layout">
      <div className="regex-panel">
        <h4>模块规划</h4>
        <p className="planned-intro">{module.intro}</p>
        <ul className="planned-features">
          {module.features.map((f, i) => (
            <li key={i}>{f}</li>
          ))}
        </ul>
        {module.risk && <div className="planned-risk">{module.risk}</div>}
        <div className="planned-state">
          <span className="state-tag">规划中</span>
          功能尚未开放，本页为模块入口预留。
        </div>
      </div>
    </div>
  )
}
