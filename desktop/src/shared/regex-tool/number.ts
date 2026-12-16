/**
 * 数字范围正则生成器（游戏内搜索框语法：无环视、支持 [] \d ()）：
 * - numberGte(n)：匹配 ≥ n 的整数（1-3 位数，所有任意数字位使用 \d 而非 .，避免在非锚定行中误配 % / 空格）
 * - numberRange(min,max)：匹配闭区间 [min,max] 的整数（0-999）
 * - round10 选项：阈值向下取整到十位，省字符（游戏内数值锚常用）
 * 纯函数、零依赖，供正则工具 vendor 场景与异界共用
 * author: wangjie
 */

/** 单数字位区间片段：lo===hi 返回该数字；0-9 全域返回 `\d`（不误配非数字）；否则 `[lo-hi]` */
function digitRange(lo: number, hi: number): string {
  if (lo === hi) return `${lo}`
  if (lo === 0 && hi === 9) return '\\d'
  return `[${lo}-${hi}]`
}

/**
 * 生成匹配 ≥ n 的最短正则（1-3 位数）。
 * n<=0 返回 ''（无约束，不生成片段）；n>999 截断按 999 处理（游戏数值通常 <1000）。
 * round10：先把 n 向下取整到十位再生成（如 45→40）。
 */
export function numberGte(n: number, round10 = false): string {
  let quant = Math.floor(n)
  if (round10) quant = Math.floor(quant / 10) * 10
  if (isNaN(quant) || quant <= 0) return ''
  if (quant > 999) quant = 999
  if (quant >= 100) return threeDigitMin(quant)
  if (quant > 9) return twoDigitMin(quant)
  // 1..9：单数字位 digitRange(n, 9)，或任意 2 位/3 位数（都 ≥ 该值）
  return `(${digitRange(quant, 9)}|\\d\\d\\d?)`
}

/** ≥ 两位数 n（10..99） */
function twoDigitMin(n: number): string {
  const str = n.toString()
  const d0 = Number(str[0])
  const d1 = Number(str[1])
  // 十位相同则个位 ≥d1；十位更大则任意个位；再或任意三位数
  if (d1 === 0) return `(${digitRange(d0, 9)}\\d|\\d\\d\\d)`
  if (d0 === 9) return `(9${digitRange(d1, 9)}|\\d\\d\\d)`
  return `(${d0}${digitRange(d1, 9)}|${digitRange(d0 + 1, 9)}\\d|\\d\\d\\d)`
}

/** ≥ 三位数 n（100..999） */
function threeDigitMin(n: number): string {
  const str = n.toString()
  const D0 = Number(str[0])
  const D1 = Number(str[1])
  const D2 = Number(str[2])
  if (D1 === 0 && D2 === 0) {
    return `${digitRange(D0, 9)}\\d\\d`
  }
  let head: string
  if (D2 === 0) {
    head = `${D0}${digitRange(D1, 9)}\\d`
  } else if (D1 === 0) {
    head = `${D0}(0${digitRange(D2, 9)}|[1-9]\\d)`
  } else if (D1 === 9 && D2 === 9) {
    head = `${D0}99`
  } else if (D1 === 9) {
    head = `${D0}9${digitRange(D2, 9)}`
  } else {
    head = `${D0}(${D1}${digitRange(D2, 9)}|${digitRange(D1 + 1, 9)}\\d)`
  }
  return D0 === 9 ? head : `(${head}|${digitRange(D0 + 1, 9)}\\d\\d)`
}

/**
 * 生成匹配闭区间 [min,max] 的最短正则（0-999）。
 * 入参非法（min>max、越界、NaN）返回 ''。round10：min/max 各向下取整到十位。
 * 覆盖 1-3 位数，按十位/百位分段拼 alternation。
 */
export function numberRange(min: number, max: number, round10 = false): string {
  let lo = Math.floor(min)
  let hi = Math.floor(max)
  if (round10) {
    lo = Math.floor(lo / 10) * 10
    hi = Math.floor(hi / 10) * 10
  }
  if (isNaN(lo) || isNaN(hi) || lo < 0 || hi > 999 || hi < lo) return ''
  if (lo === hi) return `${lo}`

  const parts: string[] = []
  // 个位段 [max(lo,0) .. min(hi,9)]
  if (lo <= 9) parts.push(digitRange(lo, Math.min(hi, 9)))
  // 两位段 [max(lo,10) .. min(hi,99)]
  if (hi >= 10 && lo <= 99) parts.push(...twoDigitParts(Math.max(lo, 10), Math.min(hi, 99)))
  // 三位段 [max(lo,100) .. hi]
  if (hi >= 100) parts.push(...threeDigitParts(Math.max(lo, 100), hi))

  return parts.length > 1 ? `(${parts.join('|')})` : parts[0]
}

/** 两位数区间 [lo,hi]（10<=lo<=hi<=99）分段 */
function twoDigitParts(lo: number, hi: number): string[] {
  const a = Math.floor(lo / 10)
  const b = lo % 10
  const c = Math.floor(hi / 10)
  const d = hi % 10
  if (a === c) {
    if (b === d) return [`${a}${b}`]
    return [`${a}${digitRange(b, d)}`]
  }
  const parts: string[] = []
  if (b !== 0) parts.push(`${a}${digitRange(b, 9)}`)
  const fullLo = b === 0 ? a : a + 1
  const fullHi = d === 9 ? c : c - 1
  if (fullLo <= fullHi) parts.push(fullLo === fullHi ? `${fullLo}\\d` : `[${fullLo}-${fullHi}]\\d`)
  if (d !== 9) parts.push(`${c}${digitRange(0, d)}`)
  return parts
}

/** 三位数区间 [lo,hi]（100<=lo<=hi<=999）分段：按百位拆，边界百位再降到两位段处理 */
function threeDigitParts(lo: number, hi: number): string[] {
  const aHund = Math.floor(lo / 100)
  const cHund = Math.floor(hi / 100)
  const loRem = lo % 100 // 0..99
  const hiRem = hi % 100
  if (aHund === cHund) {
    return [`${aHund}${twoDigitRemainder(loRem, hiRem)}`]
  }
  const parts: string[] = []
  // 起始百位组：[loRem..99]
  if (loRem === 0) parts.push(`${aHund}\\d\\d`)
  else parts.push(`${aHund}${twoDigitRemainder(loRem, 99)}`)
  // 中间整百位组：百位 [aHund+1 .. cHund-1] + 任意两位
  const midLo = aHund + 1
  const midHi = cHund - 1
  if (midLo <= midHi) parts.push(midLo === midHi ? `${midLo}\\d\\d` : `[${midLo}-${midHi}]\\d\\d`)
  // 结束百位组：[00..hiRem]
  if (hiRem === 99) parts.push(`${cHund}\\d\\d`)
  else parts.push(`${cHund}${twoDigitRemainder(0, hiRem)}`)
  return parts
}

/** 百位组内两位余数 [lo,hi]（0..99）→ 定长两数字位正则（十位 + 个位） */
function twoDigitRemainder(lo: number, hi: number): string {
  const a = Math.floor(lo / 10)
  const b = lo % 10
  const c = Math.floor(hi / 10)
  const d = hi % 10
  if (a === c) return `${a}${digitRange(b, d)}`
  const alt: string[] = []
  if (b !== 0) alt.push(`${a}${digitRange(b, 9)}`)
  const fullLo = b === 0 ? a : a + 1
  const fullHi = d === 9 ? c : c - 1
  if (fullLo <= fullHi) alt.push(fullLo === fullHi ? `${fullLo}\\d` : `[${fullLo}-${fullHi}]\\d`)
  if (d !== 9) alt.push(`${c}${digitRange(0, d)}`)
  return alt.length > 1 ? `(${alt.join('|')})` : alt[0]
}
