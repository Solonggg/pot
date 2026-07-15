import { useEffect, useState } from 'react'
import { currencyDisplay } from '../modifier'
import { iconSrc } from '../lib/icon'
import type { DisplayLang } from '../modifier/match'
import type { TradeItem } from '@shared/trade'
import type { HandoffResult } from '@shared/auth'
import { t } from '../i18n'

/** 购买交接抽屉：复制定位信息 + 聚焦游戏窗口 + 步骤指引，见 doc/standards/ui-design.md */
export function PurchaseDrawer({
  lang,
  item,
  open,
  onClose
}: {
  lang: DisplayLang
  item: TradeItem | null
  open: boolean
  onClose(): void
}): JSX.Element | null {
  const [result, setResult] = useState<HandoffResult | null>(null)
  // 组件常驻挂载（App 全程渲染），换物品必须清掉上一件的交接结果，避免误导用户跳过复制耳语步骤
  const itemId = item?.id ?? null
  useEffect(() => setResult(null), [itemId])
  if (!item) return null
  const cur = item.listing.price ? currencyDisplay(item.listing.price.currency, lang) : null

  const launch = async (): Promise<void> => {
    const r = await window.pot.game.handoff(item.listing.whisper)
    setResult(r)
  }

  return (
    <>
      <div className={`drawer-backdrop${open ? ' open' : ''}`} onClick={onClose} />
      <aside className={`purchase-drawer${open ? ' open' : ''}`} aria-hidden={!open} aria-label={t('purchase.aria', lang)}>
        <div className="drawer-head">
          <strong>{t('purchase.title', lang)}</strong>
          <button className="icon-btn" onClick={onClose} aria-label={t('purchase.close', lang)}>
            ×
          </button>
        </div>
        <div className="drawer-content">
          <div className="handoff-notice">
            <strong>{t('purchase.noticeTitle', lang)}</strong>
            <br />
            {t('purchase.noticeDesc', lang)}
          </div>
          <div className="handoff-grid">
            <div className="handoff-row">
              <span>{t('purchase.item', lang)}</span>
              <span className={item.rarity === 'rare' ? 'rare' : ''}>{item.name || item.baseType}</span>
            </div>
            <div className="handoff-row">
              <span>{t('purchase.price', lang)}</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {cur?.image && <img className="currency-icon" src={iconSrc(cur.image)} alt="" />}
                {item.listing.price ? `${item.listing.price.amount} ${cur!.text}` : t('item.unpriced', lang)}
              </span>
            </div>
            <div className="handoff-row">
              <span>{t('purchase.seller', lang)}</span>
              <span>{item.listing.seller}</span>
            </div>
            <div className="handoff-row">
              <span>{t('purchase.status', lang)}</span>
              <span className={`status-label ${item.listing.sellerStatus === 'online' ? 'online' : ''}`}>
                {t('purchase.sellerPrefix', lang)}
                {t(item.listing.sellerStatus === 'online' ? 'item.online' : item.listing.sellerStatus === 'afk' ? 'item.afk' : 'item.offline', lang)}
              </span>
            </div>
          </div>
          <div>
            <div className="summary-label" style={{ marginBottom: 9 }}>
              {t('purchase.steps', lang)}
            </div>
            <div className="flow-steps">
              <div className="flow-step">
                <i>1</i>
                <span>{t('purchase.step1', lang)}</span>
              </div>
              <div className="flow-step">
                <i>2</i>
                <span>{t('purchase.step2', lang)}</span>
              </div>
              <div className="flow-step">
                <i>3</i>
                <span>{t('purchase.step3', lang)}</span>
              </div>
            </div>
          </div>
          {result && (
            <div className={`handoff-result${result.gameFocused ? '' : ' partial'}`}>
              {result.copied ? t('purchase.resultCopied', lang) : t('purchase.resultNoWhisper', lang)}
              {result.gameFocused ? t('purchase.resultFocused', lang) : t('purchase.resultNotFocused', lang)}
            </div>
          )}
        </div>
        <div className="drawer-actions">
          <button className="btn ghost" onClick={onClose}>
            {t('purchase.cancel', lang)}
          </button>
          <button className="btn primary" onClick={launch}>
            {t('item.buy', lang)}
          </button>
        </div>
      </aside>
    </>
  )
}
