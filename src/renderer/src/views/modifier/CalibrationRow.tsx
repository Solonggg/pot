/**
 * 词库工作台单行校准：繁中输入 + 简中预览 + 保存/恢复
 * author: wangjie
 */
import { useState } from 'react'
import * as OpenCC from 'opencc-js'
import { modifier, groupLabel, tagLabel } from '../../modifier'
import type { StatRow } from '../../modifier/match'
import type { RowState } from '../../modifier/overrides'
import { stripStatPrefix, type ModifierOverride } from '@shared/modifier'
import { useAppStore } from '../../store'
import { useT } from '../../i18n'

const tw2cn = OpenCC.Converter({ from: 'tw', to: 'cn' })

export function CalibrationRow({
  row,
  groups,
  state,
  override,
  onSave,
  onRemove
}: {
  row: StatRow
  /** 归属组 id（按固定块序），逐个渲染为归属徽标；缺省时回退代表行单组 */
  groups?: string[]
  state: RowState
  override: ModifierOverride | undefined
  onSave(entry: ModifierOverride): void
  onRemove(statId: string, textEn: string): void
}): JSX.Element {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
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
      baseVersion: modifier.version,
      updatedAt: new Date().toISOString()
    })
    setEdited(false)
  }

  return (
    <tr>
      <td>
        {/* 显示去前缀 hash（stat_xxx / stat_a|stat_b）；保存/删除/查询仍用完整代表行 id row[0] */}
        <span className="stable-id">{stripStatPrefix(row[0])}</span>
        {/* 第一行：归属徽标（金色系 type-tag） */}
        <div className="cat-tags">
          {(groups ?? [row[1]]).map((g) => (
            <span key={g} className="type-tag">{groupLabel(g === 'augment' ? 'rune' : g, lang)}</span>
          ))}
        </div>
        {/* 第二行：词缀标签（灰色弱化 tag-label）；无标签则整行不渲染 */}
        {(() => {
          const tags = (row[5] ?? []).filter((t) => t !== 'other').slice(0, 3)
          if (!tags.length) return null
          return (
            <div className="tag-tags">
              {tags.map((t) => (
                <span key={t} className="tag-label">{tagLabel(t, lang)}</span>
              ))}
            </div>
          )
        })()}
      </td>
      <td>
        <span className="source-en">{row[2]}</span>
      </td>
      <td>
        <input
          className="input"
          placeholder={t('calib.placeholder')}
          value={tw}
          onChange={(e) => {
            setTw(e.target.value)
            setEdited(true)
          }}
        />
        {state === 'conflict' && <div className="conflict-base">{t('calib.conflictBase', { tw: row[3] ?? '' })}</div>}
      </td>
      <td>
        <span className="preview-cn">{cnPreview}</span>
      </td>
      <td>
        <div className="row-actions">
          <button className="btn small" onClick={save} disabled={!tw.trim()}>
            {t('calib.save')}
          </button>
          {override && (
            <button className="btn small ghost" title={t('calib.restoreTitle')} onClick={() => onRemove(row[0], row[2])}>
              {t('calib.restore')}
            </button>
          )}
        </div>
        <div className={`save-state ${state === 'conflict' ? 'conflict' : edited ? 'edited' : override ? 'saved' : ''}`}>
          {state === 'conflict' ? t('calib.stateConflict') : edited ? t('calib.stateEdited') : override ? t('calib.stateSaved') : t('calib.stateNone')}
        </div>
      </td>
    </tr>
  )
}
