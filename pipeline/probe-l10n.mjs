/**
 * 真实游戏 L10n 文件级探针 P1/P2（不进 CI，手动执行）。
 * 用法：node pipeline/probe-l10n.mjs "F:/Steam/steamapps/common/Path of Exile 2"
 *
 * 只读提取（sidecar extract），绝不 apply、绝不启动游戏、不改动游戏文件。
 * P1：扫描繁中 Mods.Name 的颜色标记语法，打印原文样本。
 * P2：定位通货英文名对应行，对繁中表做改名 roundtrip（内存），验证生效且它行不变。
 *
 * 逻辑与 src/main/l10n/{datc64,probe-markup,probe-currency}.ts 一致（此处内联最小实现，避免 TS 构建依赖）。
 * author: wangjie
 */
import { execFileSync } from 'child_process'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const gameRoot = process.argv[2] || 'F:/Steam/steamapps/common/Path of Exile 2'
const b2 = join(gameRoot, 'Bundles2')
const exe = join(process.cwd(), 'resources', 'bin', 'pot-bundle.exe')

const P = {
  modsTw: 'data/balance/traditional chinese/mods.datc64',
  baseEn: 'data/balance/baseitemtypes.datc64',
  baseTw: 'data/balance/traditional chinese/baseitemtypes.datc64'
}

const work = mkdtempSync(join(tmpdir(), 'pot-probe-l10n-'))

function extract(paths) {
  const out = execFileSync(exe, ['extract', b2, work, ...paths], {
    maxBuffer: 1 << 30,
    encoding: 'utf8'
  })
  const res = JSON.parse(out.trim().split(/\r?\n/).pop())
  if (!res.ok) throw new Error('extract 失败：' + JSON.stringify(res.failures))
  // sidecar 的 extracted 数组与输入 paths 同序（basename 冲突时加 N_ 前缀），按下标对应。
  const map = {}
  paths.forEach((p, i) => {
    map[p] = res.extracted[i]
  })
  return map
}

// ---- 最小 datc64 读 ----
const BOUNDARY = Buffer.from([0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb])
function parse(buf) {
  const rowCount = buf.readUInt32LE(0)
  const varBase = buf.indexOf(BOUNDARY)
  const rowLen = (varBase - 4) / rowCount
  return { buf, rowCount, rowLen, varBase }
}
function readStr(t, varOff) {
  let end = t.varBase + varOff
  while (end + 1 < t.buf.length && !(t.buf[end] === 0 && t.buf[end + 1] === 0)) end += 2
  return t.buf.toString('utf16le', t.varBase + varOff, end)
}
function cellStr(t, row, colOff) {
  const at = 4 + row * t.rowLen + colOff
  const lo = t.buf.readUInt32LE(at),
    hi = t.buf.readUInt32LE(at + 4)
  return readStr(t, hi * 2 ** 32 + lo)
}

try {
  const files = extract([P.modsTw, P.baseEn, P.baseTw])

  // ===== P1 =====
  console.log('===== P1 颜色标记语法侦测（繁中 Mods.Name @98）=====')
  const mods = parse(readFileSync(files[P.modsTw]))
  const RGB = /<rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)>\{/
  const samples = []
  let rgb = false
  for (let r = 0; r < mods.rowCount; r++) {
    const s = cellStr(mods, r, 98)
    if (s && RGB.test(s)) {
      rgb = true
      if (samples.length < 8 && !samples.includes(s)) samples.push(s)
    }
  }
  console.log('rgbSupported =', rgb, '| 扫描行数 =', mods.rowCount)
  console.log('样本原文：')
  for (const s of samples) console.log('  ' + JSON.stringify(s))

  // ===== P2 =====
  console.log('\n===== P2 通货名落点 + 改名 roundtrip（BaseItemTypes.Name @32）=====')
  const en = parse(readFileSync(files[P.baseEn]))
  const tw = parse(readFileSync(files[P.baseTw]))
  console.log('EN 行数', en.rowCount, '| TW 行数', tw.rowCount, '| 行序一致:', en.rowCount === tw.rowCount)
  const targets = ['Chaos Orb', 'Mirror of Kalandra', 'Divine Orb', 'Exalted Orb']
  for (const tgt of targets) {
    let row = -1
    for (let r = 0; r < en.rowCount; r++)
      if (cellStr(en, r, 32) === tgt) {
        row = r
        break
      }
    if (row < 0) {
      console.log(`  ${tgt}: 未找到`)
      continue
    }
    console.log(
      `  row ${row}: Id=${JSON.stringify(cellStr(en, row, 0))} EN=${JSON.stringify(tgt)} TW=${JSON.stringify(cellStr(tw, row, 32))}`
    )
  }

  // 改名 roundtrip（内存）：给 Chaos Orb 那行繁中名追加 [TEST]，重解析验证生效且它行不变。
  console.log('\n  --- 改名 roundtrip（内存，不写回）---')
  let chaosRow = -1
  for (let r = 0; r < en.rowCount; r++)
    if (cellStr(en, r, 32) === 'Chaos Orb') {
      chaosRow = r
      break
    }
  const before = []
  for (let r = 0; r < tw.rowCount; r++) before.push(cellStr(tw, r, 32))
  const newName = before[chaosRow] + ' [TEST]'
  // append-only 重写：追加新串到末尾 + 改该行 u64。
  const enc = Buffer.concat([Buffer.from(newName, 'utf16le'), Buffer.from([0, 0])])
  const newVarOff = tw.buf.length - tw.varBase
  const out = Buffer.concat([tw.buf, enc])
  const at = 4 + chaosRow * tw.rowLen + 32
  out.writeUInt32LE(newVarOff >>> 0, at)
  out.writeUInt32LE(Math.floor(newVarOff / 2 ** 32), at + 4)
  const tw2 = parse(out)
  const applied = cellStr(tw2, chaosRow, 32) === newName
  let othersOk = true
  for (let r = 0; r < tw2.rowCount; r++) {
    if (r === chaosRow) continue
    if (cellStr(tw2, r, 32) !== before[r]) {
      othersOk = false
      break
    }
  }
  console.log(`  改名生效=${applied}（"${newName}"）| 它行字节级不变=${othersOk}`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
