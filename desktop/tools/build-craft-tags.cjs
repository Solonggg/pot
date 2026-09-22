/**
 * 从 repoe-fork/pob-data 提取词缀 tag，生成 src/renderer/src/assets/craft-tags.json。
 * tag 用于 Homogenising 预兆(同 tag 加词)与词缀分类。pinned 到 PoE2 0.5 快照(与 craft.json 同源)。
 *
 * 对齐：pob mod 的 tradeHashes key === Pot 词条 statId 去掉 'explicit.stat_' 前缀(覆盖 93%)；
 *      null statId 的混合词回退按 group(=Pot family) 取 tag。
 *
 * 用法：node tools/build-craft-tags.cjs
 * author: wangjie
 */
const fs = require('fs')
const path = require('path')
const { execSync } = require('child_process')

const POB_REF = 'ce289e6ec1765be4b88859dbe6a1df07b08b758e' // repoe-fork/pob-data @ 2026-06-04 (PoE2 0.5)
const RAW = `https://raw.githubusercontent.com/repoe-fork/pob-data/${POB_REF}/pob-data/poe2`
const FILES = ['ModItem.json', 'ModVeiled.json'] // 常规 + 亵渎词
const CACHE = path.join(__dirname, '.pob-cache')
const OUT = path.join(__dirname, '..', 'src', 'renderer', 'src', 'assets', 'craft-tags.json')

function ensure(file) {
  const dst = path.join(CACHE, file)
  if (fs.existsSync(dst) && fs.statSync(dst).size > 0) return dst
  fs.mkdirSync(CACHE, { recursive: true })
  console.log(`fetch ${file} ...`)
  execSync(`curl -sL --max-time 60 -o "${dst}" "${RAW}/${file}"`, { stdio: 'inherit' })
  return dst
}

const byStat = {} // tradeHash -> Set(tags)
const byFamily = {} // group -> Set(tags)
const add = (map, key, tags) => {
  if (!key) return
  if (!map[key]) map[key] = new Set()
  for (const t of tags) map[key].add(t)
}

for (const file of FILES) {
  const data = JSON.parse(fs.readFileSync(ensure(file), 'utf8'))
  for (const id in data) {
    const m = data[id]
    const tags = m.modTags || []
    if (!tags.length) continue
    add(byFamily, m.group, tags)
    for (const hash in (m.tradeHashes || {})) add(byStat, hash, tags)
  }
}

const sortObj = (map) => {
  const out = {}
  for (const k of Object.keys(map).sort()) out[k] = [...map[k]].sort()
  return out
}

const result = {
  _meta: {
    source: `repoe-fork/pob-data@${POB_REF.slice(0, 9)}`,
    files: FILES,
    note: 'byStat key = trade hash (= Pot statId 去 explicit.stat_ 前缀)；byFamily 为混合词兜底'
  },
  byStat: sortObj(byStat),
  byFamily: sortObj(byFamily)
}
fs.writeFileSync(OUT, JSON.stringify(result) + '\n')
console.log(`byStat=${Object.keys(byStat).length} byFamily=${Object.keys(byFamily).length} → ${path.relative(process.cwd(), OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(0)}KB)`)
