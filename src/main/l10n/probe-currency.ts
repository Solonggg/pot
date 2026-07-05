/**
 * 探针 P2：通货名在 BaseItemTypes 的落点确认 + 改名样例 roundtrip（内存，不写回游戏）。
 *
 * 结论（本机实测 baseitemtypes.datc64 英文表 + traditional chinese/baseitemtypes.datc64，见报告）：
 *   - 通货名 = BaseItemTypes.Name 列（行内偏移 32），字符串标量。
 *   - 英文表与繁中表行数/行顺序一致（row N ↔ row N），可用英文名定位、改繁中名。
 *   - 确认行（本机快照）：
 *       row 3  Id=Metadata/Items/Currency/CurrencyRerollRare  EN "Chaos Orb"  TW "混沌石..."
 *       row 7  Id=Metadata/Items/Currency/CurrencyDuplicate   EN "Mirror of Kalandra" TW "卡蘭德的魔鏡..."
 *   （本机游戏已被 Tiny.* 补丁注入过 [价格] 后缀，进一步实证 `原名 [价格]` 格式被游戏接受。）
 *
 * 本模块提供 probeCurrencyRename：定位目标英文名的行 → 对繁中表做改名 → 重解析验证新值生效，
 * 且改名行以外的其它行内容字节级不变（roundtrip 安全）。全程内存，不触碰真实游戏文件。
 *
 * author: wangjie
 */
import { parseDat, readCellString, readColumn, rewriteCells, type StringColumn } from './datc64'

/** BaseItemTypes.Name 列（已校准）。 */
export const BASE_NAME_COL: StringColumn = { name: 'Name', offset: 32, localized: true }

/** P2 单项结果。 */
export interface CurrencyProbeItem {
  enName: string
  found: boolean
  row?: number
  oldTwName?: string
  newTwName?: string
  /** 重解析后新值是否生效。 */
  applied?: boolean
}

/** P2 总结果。 */
export interface CurrencyProbeResult {
  ok: boolean
  items: CurrencyProbeItem[]
  /** 未改名的其它行是否全部保持一致（roundtrip 安全）。 */
  othersUnchanged: boolean
}

/**
 * 用英文表定位一组通货英文名的行，对繁中表做“加后缀改名”样例，内存验证 roundtrip。
 * @param enBuffer 英文 baseitemtypes.datc64
 * @param twBuffer 繁中 baseitemtypes.datc64
 * @param targets 目标英文名 + 追加后缀（如 [6356D]）
 */
export function probeCurrencyRename(
  enBuffer: Buffer,
  twBuffer: Buffer,
  targets: { enName: string; suffix: string }[]
): CurrencyProbeResult {
  const en = parseDat(enBuffer)
  const tw = parseDat(twBuffer)
  const enNames = readColumn(en, BASE_NAME_COL)
  const twNamesBefore = readColumn(tw, BASE_NAME_COL)

  const items: CurrencyProbeItem[] = []
  const edits: { row: number; col: StringColumn; newValue: string }[] = []
  const changedRows = new Set<number>()

  for (const t of targets) {
    const row = enNames.indexOf(t.enName)
    if (row < 0) {
      items.push({ enName: t.enName, found: false })
      continue
    }
    const oldName = twNamesBefore[row]
    const newName = `${oldName} ${t.suffix}`
    edits.push({ row, col: BASE_NAME_COL, newValue: newName })
    changedRows.add(row)
    items.push({ enName: t.enName, found: true, row, oldTwName: oldName, newTwName: newName })
  }

  // 应用改名 → 重解析。
  const out = rewriteCells(tw, edits)
  const tw2 = parseDat(out)

  // 校验：改名行新值生效 + 其它行保持一致。
  for (const it of items) {
    if (!it.found || it.row === undefined) continue
    it.applied = readCellString(tw2, it.row, BASE_NAME_COL) === it.newTwName
  }
  let othersUnchanged = true
  for (let r = 0; r < tw.rowCount; r++) {
    if (changedRows.has(r)) continue
    if (readCellString(tw2, r, BASE_NAME_COL) !== twNamesBefore[r]) {
      othersUnchanged = false
      break
    }
  }

  const ok =
    items.every((i) => i.found && i.applied) && othersUnchanged && items.length > 0
  return { ok, items, othersUnchanged }
}
