/**
 * 打包前数据副本一致性校验：resources/ 与 src/renderer/src/assets/ 下的同名数据文件
 * 是同一份产物的两个副本（main 进程运行时读 resources，renderer 打包内联 assets）。
 * 若只重建了其中一条管线就打包，会导致 Overlay 与主窗口用不同词库、行为静默分叉。
 * 此脚本比对两副本内容（md5），不一致即以非零码中断打包。
 * author: wangjie
 */
import { readFileSync } from 'fs'
import { createHash } from 'crypto'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const FILES = ['craft.json', 'lexicon.json']

const md5 = (p) => createHash('md5').update(readFileSync(p)).digest('hex')

let failed = false
for (const name of FILES) {
  const a = join(root, 'resources', name)
  const b = join(root, 'src/renderer/src/assets', name)
  let ha, hb
  try {
    ha = md5(a)
    hb = md5(b)
  } catch (err) {
    console.error(`[check-data] 读取失败：${err.message}`)
    failed = true
    continue
  }
  if (ha !== hb) {
    console.error(`[check-data] ✗ ${name} 两副本不一致：\n    ${a} = ${ha}\n    ${b} = ${hb}\n    请重新运行对应 pipeline 使两副本同步后再打包。`)
    failed = true
  } else {
    console.log(`[check-data] ✓ ${name} 一致 (${ha})`)
  }
}

if (failed) process.exit(1)
console.log('[check-data] 数据副本一致性校验通过')
