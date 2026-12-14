/**
 * 通用分页控件：首页/上一页/页码信息/下一页/末页 + 页码跳转输入。
 * 从 ModifierWorkbenchView 抽出，供词库与物价等多列表复用；跳转输入自持内部态（回车确认，
 * 非纯数字忽略，钳到 [1, pageCount]，跳转后清空）。author: wangjie
 */
import { useState } from 'react'
import { useT } from '../i18n'

export function Pager({
  page,
  pageCount,
  onPage
}: {
  page: number
  pageCount: number
  onPage(p: number): void
}): JSX.Element {
  const t = useT()
  const [jumpInput, setJumpInput] = useState('') // 页码跳转输入（回车确认）

  const safeCount = Math.max(1, pageCount)
  const safePage = Math.min(Math.max(0, page), safeCount - 1)

  return (
    <span className="pager-controls">
      <button className="btn small ghost" disabled={safePage === 0} onClick={() => onPage(0)}>{t('pager.first')}</button>
      <button className="btn small ghost" disabled={safePage === 0} onClick={() => onPage(safePage - 1)}>{t('pager.prev')}</button>
      <span className="pager-info">{safePage + 1} / {safeCount}</span>
      <button className="btn small ghost" disabled={safePage >= safeCount - 1} onClick={() => onPage(safePage + 1)}>{t('pager.next')}</button>
      <button className="btn small ghost" disabled={safePage >= safeCount - 1} onClick={() => onPage(safeCount - 1)}>{t('pager.last')}</button>
      <input
        className="input pager-jump"
        type="text"
        inputMode="numeric"
        aria-label={t('pager.jumpAria')}
        placeholder={t('pager.jumpPlaceholder')}
        value={jumpInput}
        onChange={(e) => setJumpInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          const raw = jumpInput.trim()
          // 非法输入（空/非纯数字）忽略；合法则钳到 [1, 总页数]
          if (!/^\d+$/.test(raw)) return
          const target = Math.min(safeCount, Math.max(1, parseInt(raw, 10)))
          onPage(target - 1)
          setJumpInput('')
        }}
      />
    </span>
  )
}
