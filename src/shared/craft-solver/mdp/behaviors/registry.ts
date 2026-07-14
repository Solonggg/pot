/**
 * 通货行为注册表:MdpActionKind → CurrencyBehavior。
 * REGISTRY_ORDER 为 enumerate 遍历序 —— 各 behavior 自身按稀有度/前置条件门控,
 * 扁平遍历此序即复现旧 enumerateActions 的逐条枚举序(normal=transmute,alchemy;
 * magic=augment,regal,alchemy,essence;rare=exalt,chaos,annul,perfect-essence,desecrate,fracture;
 * 镶嵌类 socket/serle/astrid 不限稀有度、殿后)。
 * author: wangjie
 */
import type { MdpActionKind } from '../actions'
import type { CurrencyBehavior } from './types'
import { transmute } from './transmute'
import { augment } from './augment'
import { regal } from './regal'
import { alchemy } from './alchemy'
import { essence } from './essence'
import { exalt } from './exalt'
import { chaos } from './chaos'
import { annul } from './annul'
import { perfectEssence } from './perfect-essence'
import { desecrate } from './desecrate'
import { fracture } from './fracture'
import { socket } from './socket'
import { serle } from './serle'
import { astrid } from './astrid'

/** enumerate 遍历序(与旧 enumerateActions 逐条枚举序一致) */
export const REGISTRY_ORDER: readonly CurrencyBehavior[] = [
  transmute, augment, regal, alchemy, essence,
  exalt, chaos, annul, perfectEssence, desecrate, fracture,
  socket, serle, astrid,
]

/** kind → behavior 注册表(转移/成本/效果分发) */
export const REGISTRY: Record<MdpActionKind, CurrencyBehavior> = Object.fromEntries(
  REGISTRY_ORDER.map((b) => [b.kind, b]),
) as Record<MdpActionKind, CurrencyBehavior>
