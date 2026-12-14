import { useState } from 'react'
import { stripLeadingTitle, type PatchEntry } from '@shared/patches'
import { useT } from '../i18n'

/** 官方补丁：主从视图 + 原文/译文 tab，见 doc/standards/ui-design.md */
export function PatchesView({
  patches,
  loaded = true,
  refreshing,
  onRefresh,
  onTranslate,
  translatingId,
  translateError
}: {
  patches: PatchEntry[]
  loaded?: boolean
  refreshing: boolean
  onRefresh(): void
  onTranslate(threadId: string): void
  translatingId: string | null
  translateError: { threadId: string; message: string } | string | null
}): JSX.Element {
  const t = useT()
  const [activeIdx, setActiveIdx] = useState(0)
  const [tab, setTab] = useState<'cn' | 'en'>('cn')

  if (patches.length === 0) {
    if (!loaded) {
      return <div className="empty-note">{t('patches.refreshing')}</div>
    }
    return (
      <div className="empty-note">
        {t('patches.empty')}
        <button className="btn small" style={{ marginLeft: 10 }} disabled={refreshing} onClick={onRefresh}>
          {refreshing ? t('patches.refreshing') : t('patches.fetchFromForum')}
        </button>
      </div>
    )
  }

  const safeIdx = Math.min(activeIdx, patches.length - 1)
  const active = patches[safeIdx]
  const hasCn = !!active.htmlCn
  const showTab = hasCn ? tab : 'en'
  const activeTranslateError =
    typeof translateError === 'string'
      ? translateError
      : translateError && translateError.threadId === active.threadId
        ? translateError.message
        : null

  return (
    <div className="patch-layout">
      {/* 双列约定：正文主体在左（宽），版本列表窄栏在右。 */}
      <div className="patch-reader">
        <article>
          <span className="patch-version">PATH OF EXILE 2{active.version ? ` · ${active.version}` : ''}</span>
          <h2>{active.title}</h2>
          <div className="patch-meta">
            {active.date ?? ''}
            {active.author ? ` · ${active.author}` : ''}
          </div>
          <div className="tabs patch-tabs" role="tablist">
            <button role="tab" aria-selected={showTab === 'cn'} className={showTab === 'cn' ? 'active' : ''} disabled={!hasCn} onClick={() => setTab('cn')}>
              {t('patches.translation')}
            </button>
            <button role="tab" aria-selected={showTab === 'en'} className={showTab === 'en' ? 'active' : ''} onClick={() => setTab('en')}>
              {t('patches.original')}
            </button>
            {!hasCn &&
              (translatingId === active.threadId ? (
                <span className="pending-hint">{t('patches.translating')}</span>
              ) : (
                <button
                  className="btn small ghost"
                  style={{ marginLeft: 8 }}
                  disabled={!!translatingId}
                  onClick={() => onTranslate(active.threadId)}
                >
                  {t('patches.translateWith')}
                </button>
              ))}
            {activeTranslateError && translatingId === null && <span className="pending-hint">{activeTranslateError}</span>}
          </div>
          {/* 正文来源：官方论坛首楼，经管线/服务白名单清洗；渲染时剥掉与页头重复的开头标题行（兼容本地已缓存的旧译文） */}
          <div
            className="patch-body"
            dangerouslySetInnerHTML={{
              __html: stripLeadingTitle(showTab === 'cn' ? active.htmlCn! : active.htmlEn, active.title, active.version)
            }}
          />
          <div className="patch-actions">
            <button className="btn" onClick={() => window.open(active.url)}>
              {t('patches.viewOfficial')}
            </button>
            <button className="btn ghost" style={{ marginLeft: 8 }} disabled={refreshing} onClick={onRefresh}>
              {refreshing ? t('patches.checking') : t('patches.checkNew')}
            </button>
          </div>
        </article>
      </div>
      <div className="patch-list">
        {patches.map((p, i) => (
          <button key={p.threadId} className={`patch-item${i === safeIdx ? ' active' : ''}`} onClick={() => setActiveIdx(i)}>
            <span className="patch-version">{p.version ?? '—'}</span>
            <span className="patch-date">{p.date?.replace(/,.*$/, '') ?? ''}</span>
            <h3>
              {p.title}
              {/* 只给已翻译条目挂标签：绝大多数条目未翻译，反过来标记会整列噪音 */}
              {p.htmlCn && <span className="patch-new-tag">{t('patches.translated')}</span>}
            </h3>
          </button>
        ))}
      </div>
    </div>
  )
}
