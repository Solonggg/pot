/**
 * 语言工坊单行校准：英文原文 / 繁中输入 / 简中预览（opencc tw2cn） / 来源徽标 / 保存·删除。
 * 保存时 cn 由繁中经 opencc 生成（参照 modifier/CalibrationRow 的 tw2cn 用法）。
 * author: wangjie
 */
import { useState } from 'react'
import * as OpenCC from 'opencc-js'
import type { L10nUserOverride } from '@shared/l10n'
import { useT } from '../../i18n'

const tw2cn = OpenCC.Converter({ from: 'tw', to: 'cn' })

export function LangCalibRow({
  en,
  source,
  override,
  onSave,
  onRemove
}: {
  en: string
  source: 'dat' | 'csd'
  /** 已校准条目（已校准页签必有；未翻译页签为空）。 */
  override?: L10nUserOverride
  onSave(entry: L10nUserOverride): void
  onRemove(en: string): void
}): JSX.Element {
  const t = useT()
  const [tw, setTw] = useState(override?.tw ?? '')
  const [edited, setEdited] = useState(false)
  const cnPreview = tw ? tw2cn(tw) : ''

  const save = (): void => {
    if (!tw.trim()) return
    onSave({ en, tw: tw.trim(), cn: tw2cn(tw.trim()), source, updatedAt: new Date().toISOString() })
    setEdited(false)
  }

  return (
    <tr>
      <td>
        <span className="source-en">{en}</span>
      </td>
      <td>
        <input
          className="input"
          placeholder={t('langworkshop.placeholder')}
          value={tw}
          onChange={(e) => {
            setTw(e.target.value)
            setEdited(true)
          }}
        />
      </td>
      <td>
        <span className="preview-cn">{cnPreview}</span>
      </td>
      <td>
        <span className={`lw-source lw-source-${source}`}>{t(`langworkshop.source.${source}`)}</span>
      </td>
      <td>
        <div className="row-actions">
          <button className="btn small" onClick={save} disabled={!tw.trim()}>
            {t('langworkshop.save')}
          </button>
          {override && (
            <button className="btn small ghost" title={t('langworkshop.removeTitle')} onClick={() => onRemove(en)}>
              {t('langworkshop.remove')}
            </button>
          )}
        </div>
        <div className={`save-state ${edited ? 'edited' : override ? 'saved' : ''}`}>
          {edited ? t('langworkshop.stateEdited') : override ? t('langworkshop.stateSaved') : t('langworkshop.stateNone')}
        </div>
      </td>
    </tr>
  )
}
