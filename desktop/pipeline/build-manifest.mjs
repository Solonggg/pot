/**
 * GitHub Manifest 与增量图标索引生成器（PC + iOS 双端手动热更新单一真相源）：
 *   1. 读取 shared/data/game.db 的 meta（game_version / data_rev / user_version）与核心表行数、计算 SHA-256；
 *   2. 扫描 shared/assets/{item-icons,unique-icons,skill-icons} 下全部图像文件，写出紧凑的
 *      shared/data/assets-manifest.json（相对路径 → 16 位 sha256），供双端仅按差量下载新增/变更图标；
 *   3. 计算 shared/data/dat-schema.json 与 ios/Resources/strings.json 的 SHA-256；
 *   4. 写出 shared/data/data-manifest.json，直接随仓库 git push 到 GitHub，PC / iOS 手动点击更新时从
 *      https://raw.githubusercontent.com/Solonggg/pot/main/shared/data/data-manifest.json 拉取。
 *
 * 用法：npm run pipeline:manifest [--bump-rev]
 * author: wangjie
 */
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const DB_PATH = resolve(ROOT, 'shared/data/game.db')
const DAT_SCHEMA_PATH = resolve(ROOT, 'shared/data/dat-schema.json')
const STRINGS_PATH = resolve(ROOT, 'ios/Resources/strings.json')
const ASSETS_ROOT = resolve(ROOT, 'shared/assets')
const ASSETS_MANIFEST_PATH = resolve(ROOT, 'shared/data/assets-manifest.json')
const DATA_MANIFEST_PATH = resolve(ROOT, 'shared/data/data-manifest.json')

const ASSET_DIRS = ['item-icons', 'unique-icons', 'skill-icons', 'class-icons', 'hover-art', 'passive-tree']
const SUMMARY_TABLES = ['item_class', 'item', 'item_unique_detail', 'item_gem_detail', 'modifier', 'atlas_map', 'league', 'build_archetype', 'build_entry']

function sha256Of(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

function fileEntry(absPath, relPath) {
  const buf = readFileSync(absPath)
  return { path: relPath, sha256: sha256Of(buf), size: buf.length }
}

function collectAssetHashes() {
  const files = {}
  const walk = (dir) => {
    if (!existsSync(dir)) return
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    for (const ent of entries) {
      const full = join(dir, ent.name)
      if (ent.isDirectory()) {
        walk(full)
      } else if (ent.isFile() && /\.(webp|png|jpg|jpeg|json)$/i.test(ent.name)) {
        const rel = relative(ASSETS_ROOT, full).replace(/\\/g, '/')
        files[rel] = sha256Of(readFileSync(full)).slice(0, 16)
      }
    }
  }
  for (const sub of ASSET_DIRS) walk(join(ASSETS_ROOT, sub))
  return files
}

export function buildDataManifest(opts = {}) {
  const db = new DatabaseSync(DB_PATH, { readOnly: !opts.bumpRev })
  let schemaVersion, meta, tables
  try {
    schemaVersion = db.prepare('PRAGMA user_version').get().user_version
    meta = Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value]))
    if (opts.bumpRev) {
      const today = new Date().toISOString().slice(0, 10).replace(/-/g, '')
      const prev = meta.data_rev ?? ''
      let nextRev = `${today}.1`
      if (prev.startsWith(`${today}.`)) {
        const seq = Number(prev.split('.')[1] ?? '0')
        nextRev = `${today}.${Number.isFinite(seq) ? seq + 1 : 1}`
      }
      db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('data_rev', nextRev)
      db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('data_updated_at', new Date().toISOString())
      meta.data_rev = nextRev
    }
    tables = {}
    for (const t of SUMMARY_TABLES) {
      tables[t] = db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c
    }
  } finally {
    db.close()
  }

  const assetFiles = collectAssetHashes()
  const assetsManifest = {
    version: 1,
    dataRev: meta.data_rev ?? '',
    count: Object.keys(assetFiles).length,
    files: assetFiles
  }
  const assetsJson = JSON.stringify(assetsManifest, null, 2) + '\n'
  writeFileSync(ASSETS_MANIFEST_PATH, assetsJson)

  const manifest = {
    manifestVersion: 1,
    repo: 'Solonggg/pot',
    branch: 'main',
    generatedAt: new Date().toISOString(),
    gameVersion: meta.game_version ?? '',
    dataRev: meta.data_rev ?? '',
    schemaVersion,
    db: fileEntry(DB_PATH, 'shared/data/game.db'),
    datSchema: existsSync(DAT_SCHEMA_PATH) ? fileEntry(DAT_SCHEMA_PATH, 'shared/data/dat-schema.json') : null,
    strings: existsSync(STRINGS_PATH) ? fileEntry(STRINGS_PATH, 'ios/Resources/strings.json') : null,
    assets: {
      indexPath: 'shared/data/assets-manifest.json',
      sha256: sha256Of(Buffer.from(assetsJson)),
      size: statSync(ASSETS_MANIFEST_PATH).size,
      count: assetsManifest.count
    },
    tables
  }
  writeFileSync(DATA_MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n')
  return manifest
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bumpRev = process.argv.includes('--bump-rev')
  const m = buildDataManifest({ bumpRev })
  console.log(
    `[build-manifest] ✓ dataRev=${m.dataRev} gameVersion=${m.gameVersion} schema=v${m.schemaVersion} db=${(m.db.size / 1024 / 1024).toFixed(2)}MB assets=${m.assets.count}`
  )
}
