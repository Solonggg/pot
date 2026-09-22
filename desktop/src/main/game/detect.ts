/**
 * 游戏安装路径探测：Steam 版 + 官方独立客户端（仅 win32 有效）
 * 纯解析函数（vdf/acf/启发式分类）与文件系统 / 注册表 I/O 分离，便于单测
 * author: wangjie
 */
import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { readFile } from 'fs/promises'
import { join, normalize } from 'path'
import type { GameClientKind, GamePathCandidate } from '@shared/auth'

/** PoE2 Steam AppID */
const STEAM_APPID = '2694490'
/** 游戏可执行文件名 */
const GAME_EXE = 'PathOfExile.exe'

/**
 * 解析 Steam libraryfolders.vdf，取出全部库根目录
 * 形如：  "path"    "C:\\Games\\SteamLibrary"
 * 反斜杠在 vdf 中转义为 \\，需还原为单反斜杠
 */
export function parseLibraryFoldersVdf(text: string): string[] {
  const out: string[] = []
  const re = /"path"\s*"((?:[^"\\]|\\.)*)"/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    // 还原 vdf 转义：\\ → \、\" → "
    const p = m[1].replace(/\\(.)/g, '$1').trim()
    if (p) out.push(p)
  }
  return out
}

/**
 * 从 appmanifest_*.acf 解析安装子目录名
 * 形如：  "installdir"    "Path of Exile 2"
 */
export function parseAcfInstallDir(text: string): string | null {
  const m = /"installdir"\s*"((?:[^"\\]|\\.)*)"/.exec(text)
  if (!m) return null
  const dir = m[1].replace(/\\(.)/g, '$1').trim()
  return dir || null
}

/**
 * 按路径启发式判断客户端类型（供手动浏览 / 手输时分类用）
 * 路径含 steamapps 段（正反斜杠、大小写均可）→ steam，否则 standalone
 */
export function classifyPathByHeuristic(path: string): GameClientKind {
  if (/[\\/]steamapps[\\/]/i.test(path)) return 'steam'
  return 'standalone'
}

/** 路径归一化（用于候选去重）：normalize + 统一分隔符 + 小写 + 去尾分隔符 */
function normKey(path: string): string {
  return normalize(path).replace(/[\\/]+$/, '').replace(/\//g, '\\').toLowerCase()
}

/** 目录内是否存在 PathOfExile.exe */
function exeExists(dir: string): boolean {
  try {
    return existsSync(join(dir, GAME_EXE))
  } catch {
    return false
  }
}

/** 执行注册表查询，取指定值的数据（失败返回 null）；win32 专用 */
function regQuery(keyPath: string, valueName: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'reg',
      ['query', keyPath, '/v', valueName],
      { windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) return resolve(null)
        resolve(parseRegValue(stdout, valueName))
      }
    )
  })
}

/**
 * 解析 reg query 输出，取出目标值数据
 * 典型行： "    SteamPath    REG_SZ    C:\\Program Files (x86)\\Steam"
 * 值数据可能含空格，故取类型标记（REG_SZ/REG_EXPAND_SZ 等）之后的全部内容
 */
export function parseRegValue(stdout: string, valueName: string): string | null {
  for (const line of stdout.split(/\r?\n/)) {
    const idx = line.indexOf(valueName)
    if (idx < 0) continue
    const m = /\bREG_(?:SZ|EXPAND_SZ|MULTI_SZ|DWORD|QWORD)\b\s+(.*)$/.exec(line)
    if (m) {
      const v = m[1].trim()
      if (v) return v
    }
  }
  return null
}

/** 从 Steam 库探测 PoE2 安装目录 */
async function detectSteam(): Promise<GamePathCandidate[]> {
  const steamPath = await regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath')
  if (!steamPath) return []

  // 库根：SteamPath 自身 + libraryfolders.vdf 所列全部库
  const libs = new Set<string>([steamPath])
  const vdfFile = join(steamPath, 'steamapps', 'libraryfolders.vdf')
  try {
    if (existsSync(vdfFile)) {
      for (const lib of parseLibraryFoldersVdf(await readFile(vdfFile, 'utf8'))) libs.add(lib)
    }
  } catch {
    /* vdf 读取失败则仅用 SteamPath 自身 */
  }

  const out: GamePathCandidate[] = []
  for (const lib of libs) {
    const acf = join(lib, 'steamapps', `appmanifest_${STEAM_APPID}.acf`)
    try {
      if (!existsSync(acf)) continue
      const installDir = parseAcfInstallDir(await readFile(acf, 'utf8'))
      if (!installDir) continue
      const gameDir = join(lib, 'steamapps', 'common', installDir)
      if (existsSync(gameDir)) {
        out.push({ path: gameDir, client: 'steam', exeFound: exeExists(gameDir) })
      }
    } catch {
      /* 单个库解析失败跳过 */
    }
  }
  return out
}

/** 探测官方独立客户端安装目录 */
async function detectStandalone(): Promise<GamePathCandidate[]> {
  const dirs: string[] = []

  // 注册表安装位置（沿用 PoE1 GrindingGearGames 惯例键）
  const regDir = await regQuery(
    'HKCU\\Software\\GrindingGearGames\\Path of Exile 2',
    'InstallLocation'
  )
  if (regDir) dirs.push(regDir)

  // 默认安装目录
  const pf86 = process.env['ProgramFiles(x86)']
  const pf = process.env['ProgramFiles']
  const sub = join('Grinding Gear Games', 'Path of Exile 2')
  if (pf86) dirs.push(join(pf86, sub))
  if (pf) dirs.push(join(pf, sub))

  const out: GamePathCandidate[] = []
  for (const dir of dirs) {
    try {
      if (existsSync(dir)) {
        out.push({ path: dir, client: 'standalone', exeFound: exeExists(dir) })
      }
    } catch {
      /* 跳过 */
    }
  }
  return out
}

/**
 * 探测游戏安装路径候选（Steam 优先，其后官方独立）。
 * 非 win32 平台返回空数组。候选按归一化路径去重（首次出现为准）。
 */
export async function detectGamePaths(): Promise<GamePathCandidate[]> {
  if (process.platform !== 'win32') return []
  const all = [...(await detectSteam()), ...(await detectStandalone())]
  const seen = new Set<string>()
  const out: GamePathCandidate[] = []
  for (const c of all) {
    const key = normKey(c.path)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(c)
  }
  return out
}

/** 依用户选定目录组装候选：启发式分类 + PathOfExile.exe 校验 */
export function buildCandidateForPath(path: string): GamePathCandidate {
  return { path, client: classifyPathByHeuristic(path), exeFound: exeExists(path) }
}
