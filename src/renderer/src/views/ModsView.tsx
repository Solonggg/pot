/**
 * 词缀库：本地离线词缀手册（替代编年史在线查阅，访问即时）
 * 直接按基底做装浏览（craft.json）：类别 → 前缀/后缀 → 独立词缀 → tier 表
 * author: wangjie
 */
import { ModsCraftBrowser } from './mods/ModsCraftBrowser'
import type { DisplayLang } from '../modifier/match'

export function ModsView({ lang }: { lang: DisplayLang }): JSX.Element {
  return (
    <div className="mods-wrap">
      <ModsCraftBrowser lang={lang} />
    </div>
  )
}
