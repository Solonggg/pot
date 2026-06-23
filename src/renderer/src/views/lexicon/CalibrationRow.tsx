/**
 * 词库工作台单行校准：繁中输入 + 简中预览 + 保存/恢复
 * author: wangjie
 */
import { useState } from 'react'
import * as OpenCC from 'opencc-js'
import { lexicon, groupLabel, tagLabel } from '../../lexicon'
import type { StatRow } from '../../lexicon/match'
import type { RowState } from '../../lexicon/overrides'
import type { LexiconOverride } from '@shared/lexicon'

const tw2cn = OpenCC.Converter({ from: 'tw', to: 'cn' })

export function CalibrationRow({
  row,
  state,
  override,
  onSave,
  onRemove
}: {
  row: StatRow
  state: RowState
  override: LexiconOverride | undefined
  onSave(entry: LexiconOverride): void
  onRemove(statId: string, textEn: string): void
}): JSX.Element {
  const [tw, setTw] = useState(override?.tw ?? row[3] ?? '')
  const [edited, setEdited] = useState(false)
  const cnPreview = tw ? tw2cn(tw) : ''

  const save = (): void => {
    if (!tw.trim()) return
    onSave({
      statId: row[0],
      textEn: row[2],
      tw: tw.trim(),
      cn: tw2cn(tw.trim()),
      baseTw: row[3],
      baseVersion: lexicon.version,
      updatedAt: new Date().toISOString()
    })
    setEdited(false)
  }

  return (
    <tr>
      <td>
        <span className="stable-id">{row[0]}</span>
        <div className="cat-tags">
          <span className="type-tag">{groupLabel(row[1], 'cn')}</span>
          {(row[5] ?? []).filter((t) => t !== 'other').slice(0, 3).map((t) => (
            <span key={t} className="sem-tag">{tagLabel(t, 'cn')}</span>
          ))}
        </div>
      </td>
      <td>
        <span className="source-en">{row[2]}</span>
      </td>
      <td>
        <input
          className="input"
          placeholder="输入繁中译文"
          value={tw}
          onChange={(e) => {
            setTw(e.target.value)
            setEdited(true)
          }}
        />
        {state === 'conflict' && <div className="conflict-base">新版内置：{row[3]}</div>}
      </td>
      <td>
        <span className="preview-cn">{cnPreview}</span>
      </td>
      <td>
        <div className="row-actions">
          <button className="btn small" onClick={save} disabled={!tw.trim()}>
            保存
          </button>
          {override && (
            <button className="btn small ghost" title="恢复官方默认" onClick={() => onRemove(row[0], row[2])}>
              恢复
            </button>
          )}
        </div>
        <div className={`save-state ${state === 'conflict' ? 'conflict' : edited ? 'edited' : override ? 'saved' : ''}`}>
          {state === 'conflict' ? '与新版内置词库冲突' : edited ? '有未保存修改' : override ? '已保存到我的校准' : '未校准'}
        </div>
      </td>
    </tr>
  )
}
