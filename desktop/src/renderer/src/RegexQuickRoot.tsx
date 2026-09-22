/**
 * 正则速取浮层（?quick=regex 窗口入口）：列出收藏（我的在前 + 内置），
 * 单击 → main 侧写剪贴板并隐藏窗口；Esc 关闭。游戏内 Ctrl+F + Ctrl+V 即用。
 * author: wangjie
 */
import { useEffect, useState } from 'react'
import type { RegexPreset } from '@shared/regex-presets'
import { BUILTIN_FAVORITES } from '@shared/regex-tool/builtin-favorites'
import type { DisplayLang } from './modifier/match'
import { t } from './i18n'

export function RegexQuickRoot(): JSX.Element {
  const [presets, setPresets] = useState<RegexPreset[]>([])
  const [lang, setLang] = useState<DisplayLang>('cn')

  useEffect(() => {
    void window.pot.settings.get().then((s) => setLang(s.displayLang))
    void window.pot.regexPresets.list().then((ps) => setPresets([...ps].sort((a, b) => b.updatedAt - a.updatedAt)))
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') window.pot.regexQuick.hide()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const pick = (text: string): void => {
    if (text) window.pot.regexQuick.copy(text)
  }

  return (
    <div className="regex-quick-root">
      <div className="quick-head">
        <b>{t('regex.quick.title', lang)}</b>
        <span className="quick-hint">{t('regex.quick.hint', lang)}</span>
      </div>
      <div className="quick-list">
        {presets.map((p) => (
          <button key={p.id} className="quick-item" disabled={!p.output} onClick={() => pick(p.output)}>
            <span className={`regex-scene-tag ${p.scene}`}>{t(`regex.scene.${p.scene}`, lang)}</span>
            <span className="nm">{p.name}</span>
            <span className="len">{p.output.length}</span>
          </button>
        ))}
        {BUILTIN_FAVORITES.map((f) => (
          <button key={f.key} className="quick-item" onClick={() => pick(f.output)}>
            <span className="builtin-tag">{t('regex.fav.builtinTag', lang)}</span>
            <span className="nm">{f.name[lang] ?? f.name.cn}</span>
            <span className="len">{f.output.length}</span>
          </button>
        ))}
        {presets.length === 0 && BUILTIN_FAVORITES.length === 0 && (
          <div className="quick-empty">{t('regex.quick.empty', lang)}</div>
        )}
      </div>
    </div>
  )
}
