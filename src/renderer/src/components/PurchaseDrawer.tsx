import { useState } from 'react'
import { currencyDisplay } from '../lexicon'
import { iconSrc } from '../lib/icon'
import type { DisplayLang } from '../lexicon/match'
import type { TradeItem } from '@shared/trade'
import type { HandoffResult } from '@shared/auth'

/** 购买交接抽屉（保底方案，design-spec 抽屉规格）：复制定位信息 + 聚焦游戏窗口 + 步骤指引 */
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
  if (!item) return null
  const cur = item.listing.price ? currencyDisplay(item.listing.price.currency, lang) : null

  const launch = async (): Promise<void> => {
    const r = await window.pocket.game.handoff(item.listing.whisper)
    setResult(r)
  }

  return (
    <>
      <div className={`drawer-backdrop${open ? ' open' : ''}`} onClick={onClose} />
      <aside className={`purchase-drawer${open ? ' open' : ''}`} aria-hidden={!open} aria-label="游戏内购买">
        <div className="drawer-head">
          <strong>在游戏内完成购买</strong>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>
        <div className="drawer-content">
          <div className="handoff-notice">
            <strong>最终购买将在 Path of Exile 2 中完成。</strong>
            <br />
            请先启动游戏并进入对应联盟；PoePocket 不会扣款、确认交易或自动操作角色。
          </div>
          <div className="handoff-grid">
            <div className="handoff-row">
              <span>物品</span>
              <span className={item.rarity === 'rare' ? 'rare' : ''}>{item.name || item.baseType}</span>
            </div>
            <div className="handoff-row">
              <span>价格</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {cur?.image && <img className="currency-icon" src={iconSrc(cur.image)} alt="" />}
                {item.listing.price ? `${item.listing.price.amount} ${cur!.text}` : '未标价'}
              </span>
            </div>
            <div className="handoff-row">
              <span>卖家角色</span>
              <span>{item.listing.seller}</span>
            </div>
            <div className="handoff-row">
              <span>状态</span>
              <span className={`status-label ${item.listing.sellerStatus === 'online' ? 'online' : ''}`}>
                卖家{item.listing.sellerStatus === 'online' ? '在线' : item.listing.sellerStatus === 'afk' ? '暂离' : '离线'}
              </span>
            </div>
          </div>
          <div>
            <div className="summary-label" style={{ marginBottom: 9 }}>
              购买步骤
            </div>
            <div className="flow-steps">
              <div className="flow-step">
                <i>1</i>
                <span>检查 PoE2 客户端与当前联盟。</span>
              </div>
              <div className="flow-step">
                <i>2</i>
                <span>点击下方按钮：定位信息进入剪贴板，游戏窗口被聚焦。</span>
              </div>
              <div className="flow-step">
                <i>3</i>
                <span>在游戏聊天框粘贴（Ctrl+V）联系卖家，自行确认最终购买。</span>
              </div>
            </div>
          </div>
          {result && (
            <div className={`handoff-result${result.gameFocused ? '' : ' partial'}`}>
              {result.copied ? '定位信息已复制' : '该条目无私聊文本'}
              {result.gameFocused ? '，游戏窗口已聚焦。' : '；未找到运行中的游戏窗口，请手动切换到游戏。'}
            </div>
          )}
        </div>
        <div className="drawer-actions">
          <button className="btn ghost" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" onClick={launch}>
            进入游戏购买
          </button>
        </div>
      </aside>
    </>
  )
}
