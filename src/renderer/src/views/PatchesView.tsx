import { useState } from 'react'
import type { PatchEntry } from '@shared/patches'
import type { TranslatorTool } from '@shared/auth'

/** 官方补丁：master-detail + 原文/译文 tab（design-spec §9.3） */
export function PatchesView({
  patches,
  refreshing,
  onRefresh,
  onTranslate,
  translatingId,
  translateError,
  translator
}: {
  patches: PatchEntry[]
  refreshing: boolean
  onRefresh(): void
  onTranslate(threadId: string): void
  translatingId: string | null
  translateError: string | null
  translator: TranslatorTool
}): JSX.Element {
  const [activeIdx, setActiveIdx] = useState(0)
  const [tab, setTab] = useState<'cn' | 'en'>('cn')

  if (patches.length === 0) {
    return (
      <div className="empty-note">
        暂无补丁数据。
        <button className="btn small" style={{ marginLeft: 10 }} disabled={refreshing} onClick={onRefresh}>
          {refreshing ? '刷新中…' : '从官方论坛拉取'}
        </button>
      </div>
    )
  }

  const active = patches[Math.min(activeIdx, patches.length - 1)]
  const hasCn = !!active.htmlCn
  const showTab = hasCn ? tab : 'en'

  return (
    <div className="patch-layout">
      <div className="patch-list">
        {patches.map((p, i) => (
          <button key={p.threadId} className={`patch-item${i === activeIdx ? ' active' : ''}`} onClick={() => setActiveIdx(i)}>
            <span className="patch-version">{p.version ?? '—'}</span>
            <span className="patch-date">{p.date?.replace(/,.*$/, '') ?? ''}</span>
            <h3>
              {p.title}
              {!p.htmlCn && <span className="patch-new-tag">原文</span>}
            </h3>
          </button>
        ))}
      </div>
      <div className="patch-reader">
        <article>
          <span className="patch-version">PATH OF EXILE 2{active.version ? ` · ${active.version}` : ''}</span>
          <h2>{active.title}</h2>
          <div className="patch-meta">
            {active.date ?? ''}
            {active.author ? ` · ${active.author}` : ''}
          </div>
          <div className="patch-tabs">
            <button className={showTab === 'cn' ? 'active' : ''} disabled={!hasCn} onClick={() => setTab('cn')}>
              译文
            </button>
            <button className={showTab === 'en' ? 'active' : ''} onClick={() => setTab('en')}>
              原文
            </button>
            {!hasCn &&
              (translatingId === active.threadId ? (
                <span className="pending-hint">翻译中（{translator}）…</span>
              ) : (
                <button
                  className="btn small ghost"
                  style={{ marginLeft: 8 }}
                  disabled={!!translatingId}
                  onClick={() => onTranslate(active.threadId)}
                >
                  用 {translator} 翻译
                </button>
              ))}
            {translateError && translatingId === null && <span className="pending-hint">{translateError}</span>}
          </div>
          {/* 正文来源：官方论坛首楼，经管线/服务白名单清洗 */}
          <div className="patch-body" dangerouslySetInnerHTML={{ __html: showTab === 'cn' ? active.htmlCn! : active.htmlEn }} />
          <div className="patch-actions">
            <button className="btn" onClick={() => window.open(active.url)}>
              查看官方原文
            </button>
            <button className="btn ghost" style={{ marginLeft: 8 }} disabled={refreshing} onClick={onRefresh}>
              {refreshing ? '检查中…' : '检查新补丁'}
            </button>
          </div>
        </article>
      </div>
    </div>
  )
}
