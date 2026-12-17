/**
 * 下载并裁剪 PoE2 1.0 官方天赋树图集（来源：web.poecdn.com/image/passive-skill/poe2/）：
 *   - 原样保留：skills.webp (520KB)、skills-disabled.webp (343KB)、frame.webp (75KB)、background.webp (4KB)
 *   - 裁剪优化（控制 iOS 解码内存与包体）：
 *     * main-circle.webp / main-circle-active.webp (1024x1024 WebP)
 *     * mastery.webp (0.5x 缩放 976x964 WebP)
 *     * asc/<ascId>.webp (27 升华官方油画圆盘，每张 600x600 WebP，~35KB)
 *   - 生成统一精简坐标清单：shared/assets/passive-tree/atlas-meta.json
 *
 * 用法：
 *   node desktop/pipeline/build-passive-tree/fetch-assets.mjs
 * author: wangjie
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../../..')
const CACHE_DIR = join(HERE, 'cache', 'atlas')
const OUT_DIR = resolve(ROOT, 'shared/assets/passive-tree')
const ELECTRON_BIN = resolve(ROOT, 'desktop/node_modules/.bin/electron')
const CDN_BASE = 'https://web.poecdn.com/image/passive-skill/poe2'

/** 27 个 1.0 正式升华 → 官方 background-{class}.webp 内的 frame 键 */
const ASC_FRAME_MAP = [
  // Duelist
  { id: 'Duelist1', cls: 'duelist', frameKey: 'classDuelist:Class1' },
  { id: 'Duelist2', cls: 'duelist', frameKey: 'classDuelist:Class2' },
  // Shadow
  { id: 'Shadow1', cls: 'shadow', frameKey: 'classShadow:Class1' },
  { id: 'Shadow2', cls: 'shadow', frameKey: 'classShadow:Class2' },
  // Monk
  { id: 'Monk1', cls: 'monk', frameKey: 'classMonk:Class1' },
  { id: 'Monk2', cls: 'monk', frameKey: 'classMonk:Class2' },
  { id: 'Monk3', cls: 'monk', frameKey: 'classMonk:Class3' },
  // Ranger
  { id: 'Ranger1', cls: 'ranger', frameKey: 'classRanger:Class1' },
  { id: 'Ranger3', cls: 'ranger', frameKey: 'classRanger:Class3' },
  // Witch (含 Abyssal Lich = Class4)
  { id: 'Witch1', cls: 'witch', frameKey: 'classWitch:Class1' },
  { id: 'Witch2', cls: 'witch', frameKey: 'classWitch:Class2' },
  { id: 'Witch3', cls: 'witch', frameKey: 'classWitch:Class3' },
  { id: 'Witch3b', cls: 'witch', frameKey: 'classWitch:Class4' },
  // Mercenary
  { id: 'Mercenary1', cls: 'mercenary', frameKey: 'classMercenary:Class1' },
  { id: 'Mercenary2', cls: 'mercenary', frameKey: 'classMercenary:Class2' },
  { id: 'Mercenary3', cls: 'mercenary', frameKey: 'classMercenary:Class3' },
  // Warrior
  { id: 'Warrior1', cls: 'warrior', frameKey: 'classWarrior:Class1' },
  { id: 'Warrior2', cls: 'warrior', frameKey: 'classWarrior:Class2' },
  { id: 'Warrior3', cls: 'warrior', frameKey: 'classWarrior:Class3' },
  // Huntress
  { id: 'Huntress1', cls: 'huntress', frameKey: 'classHuntress:Class1' },
  { id: 'Huntress2', cls: 'huntress', frameKey: 'classHuntress:Class2' },
  { id: 'Huntress3', cls: 'huntress', frameKey: 'classHuntress:Class3' },
  // Sorceress
  { id: 'Sorceress1', cls: 'sorceress', frameKey: 'classSorceress:Class1' },
  { id: 'Sorceress2', cls: 'sorceress', frameKey: 'classSorceress:Class2' },
  { id: 'Sorceress3', cls: 'sorceress', frameKey: 'classSorceress:Class3' },
  // Druid
  { id: 'Druid1', cls: 'druid', frameKey: 'classDruid:Class1' },
  { id: 'Druid2', cls: 'druid', frameKey: 'classDruid:Class2' }
]

const CLASSES = ['duelist', 'shadow', 'monk', 'ranger', 'witch', 'mercenary', 'warrior', 'huntress', 'sorceress', 'druid']

async function ensureDownload(file) {
  mkdirSync(CACHE_DIR, { recursive: true })
  const dest = join(CACHE_DIR, file)
  if (existsSync(dest) && statSync(dest).size > 0) return dest
  const url = `${CDN_BASE}/${file}`
  console.log(`[passive-assets] fetching ${url}`)
  const res = await fetch(url, { headers: { 'User-Agent': 'Pot/0.1 (+https://github.com/Solonggg/pot)' } })
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`)
  const buf = Buffer.from(await res.arrayBuffer())
  writeFileSync(dest, buf)
  return dest
}

async function run() {
  mkdirSync(OUT_DIR, { recursive: true })

  // 1. 并发下载全部核心图集与 10 职业圆盘底图
  const coreFiles = [
    'skills.json',
    'skills.webp',
    'skills-disabled.webp',
    'frame.json',
    'frame.webp',
    'background.webp',
    'group-background.json',
    'group-background.webp',
    'mastery-effect-active.json',
    'mastery-effect-active.webp',
    ...CLASSES.flatMap((c) => [`background-${c}.json`, `background-${c}.webp`])
  ]

  // 分批下载避免连接抖动
  for (let i = 0; i < coreFiles.length; i += 6) {
    await Promise.all(coreFiles.slice(i, i + 6).map(ensureDownload))
  }

  // 2. 直接复制核心小图集
  for (const f of ['skills.webp', 'skills-disabled.webp', 'frame.webp', 'background.webp']) {
    copyFileSync(join(CACHE_DIR, f), join(OUT_DIR, f))
  }

  // 3. 准备裁剪任务清单（由本地 Electron Chromium Canvas 输出高画质 WebP）
  const groupMeta = JSON.parse(readFileSync(join(CACHE_DIR, 'group-background.json'), 'utf8'))
  const masteryMeta = JSON.parse(readFileSync(join(CACHE_DIR, 'mastery-effect-active.json'), 'utf8'))
  const jobs = []

  const mc = groupMeta.frames['startNode:MainCircle'].frame
  const mca = groupMeta.frames['startNode:MainCircleActive'].frame
  jobs.push({
    src: join(CACHE_DIR, 'group-background.webp'),
    dst: join(OUT_DIR, 'main-circle.webp'),
    sx: mc.x,
    sy: mc.y,
    sw: mc.w,
    sh: mc.h,
    dw: 1024,
    dh: 1024,
    quality: 0.86
  })
  jobs.push({
    src: join(CACHE_DIR, 'group-background.webp'),
    dst: join(OUT_DIR, 'main-circle-active.webp'),
    sx: mca.x,
    sy: mca.y,
    sw: mca.w,
    sh: mca.h,
    dw: 1024,
    dh: 1024,
    quality: 0.86
  })

  const mw = Math.round(masteryMeta.meta.size.w * 0.5)
  const mh = Math.round(masteryMeta.meta.size.h * 0.5)
  jobs.push({
    src: join(CACHE_DIR, 'mastery-effect-active.webp'),
    dst: join(OUT_DIR, 'mastery.webp'),
    sx: 0,
    sy: 0,
    sw: masteryMeta.meta.size.w,
    sh: masteryMeta.meta.size.h,
    dw: mw,
    dh: mh,
    quality: 0.84
  })

  // 27 升华官方油画圆盘（600x600 WebP）
  for (const item of ASC_FRAME_MAP) {
    const meta = JSON.parse(readFileSync(join(CACHE_DIR, `background-${item.cls}.json`), 'utf8'))
    const fr = meta.frames[item.frameKey]?.frame
    if (!fr) throw new Error(`Missing frame ${item.frameKey} in background-${item.cls}.json`)
    jobs.push({
      src: join(CACHE_DIR, `background-${item.cls}.webp`),
      dst: join(OUT_DIR, `asc-${item.id}.webp`),
      sx: fr.x,
      sy: fr.y,
      sw: fr.w,
      sh: fr.h,
      dw: 600,
      dh: 600,
      quality: 0.84
    })
  }

  // 写入临时 Electron 裁剪器并在 cache 目录内执行后立即清理
  const jobsFile = join(CACHE_DIR, '_crop-jobs.json')
  const runnerFile = join(CACHE_DIR, '_crop-runner.cjs')
  writeFileSync(jobsFile, JSON.stringify(jobs), 'utf8')
  writeFileSync(
    runnerFile,
    `
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const jobs = JSON.parse(fs.readFileSync(${JSON.stringify(jobsFile)}, 'utf8'));

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 64,
    height: 64,
    webPreferences: { nodeIntegration: false, contextIsolation: true }
  });
  await win.loadURL('data:text/html,<html><body><canvas id="c"></canvas></body></html>');

  for (const job of jobs) {
    const b64 = fs.readFileSync(job.src).toString('base64');
    const outDataUrl = await win.webContents.executeJavaScript(\`
      new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const c = document.getElementById('c');
          c.width = \${job.dw};
          c.height = \${job.dh};
          const ctx = c.getContext('2d');
          ctx.clearRect(0, 0, c.width, c.height);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, \${job.sx}, \${job.sy}, \${job.sw}, \${job.sh}, 0, 0, \${job.dw}, \${job.dh});
          resolve(c.toDataURL('image/webp', \${job.quality}));
        };
        img.onerror = (e) => reject(new Error('load failed'));
        img.src = 'data:image/webp;base64,\${b64}';
      })
    \`);
    const outBuf = Buffer.from(outDataUrl.split(',')[1], 'base64');
    fs.writeFileSync(job.dst, outBuf);
  }
  app.quit();
});
`,
    'utf8'
  )

  console.log(`[passive-assets] slicing & resizing ${jobs.length} official WebP sprites via Electron Canvas...`)
  execFileSync(ELECTRON_BIN, [runnerFile], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '' } })

  // 4. 生成精简统一的 atlas-meta.json（桌面端 HTML5 Canvas 与 iOS SwiftUI Canvas 共用）
  const skillsJson = JSON.parse(readFileSync(join(CACHE_DIR, 'skills.json'), 'utf8'))
  const frameJson = JSON.parse(readFileSync(join(CACHE_DIR, 'frame.json'), 'utf8'))

  const skills = {}
  for (const [key, val] of Object.entries(skillsJson.frames)) {
    const f = val.frame
    skills[key] = [f.x, f.y, f.w, f.h]
  }
  const frames = {}
  for (const [key, val] of Object.entries(frameJson.frames)) {
    const shortKey = key.replace(/^frame:/, '')
    const f = val.frame
    frames[shortKey] = [f.x, f.y, f.w, f.h]
  }
  const mastery = {}
  for (const [key, val] of Object.entries(masteryMeta.frames)) {
    const shortKey = key.replace(/^masteryEffectActive:/, '')
    const f = val.frame
    mastery[shortKey] = [Math.round(f.x * 0.5), Math.round(f.y * 0.5), Math.round(f.w * 0.5), Math.round(f.h * 0.5)]
  }

  const atlasMeta = {
    version: '1.0.0',
    skillsSize: [skillsJson.meta.size.w, skillsJson.meta.size.h],
    frameSize: [frameJson.meta.size.w, frameJson.meta.size.h],
    masterySize: [mw, mh],
    skills,
    frames,
    mastery,
    ascIds: ASC_FRAME_MAP.map((x) => x.id)
  }
  writeFileSync(join(OUT_DIR, 'atlas-meta.json'), JSON.stringify(atlasMeta), 'utf8')

  let totalBytes = 0
  for (const f of ['skills.webp', 'skills-disabled.webp', 'frame.webp', 'background.webp', 'main-circle.webp', 'main-circle-active.webp', 'mastery.webp', 'atlas-meta.json']) {
    totalBytes += statSync(join(OUT_DIR, f)).size
  }
  for (const item of ASC_FRAME_MAP) {
    totalBytes += statSync(join(OUT_DIR, `asc-${item.id}.webp`)).size
  }
  console.log(`[passive-assets] ✓ 已生成官方天赋树素材包 (${(totalBytes / 1024 / 1024).toFixed(2)} MB): ${OUT_DIR}`)
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
