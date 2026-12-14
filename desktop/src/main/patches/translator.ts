/**
 * 公告翻译：调用本地 CLI（claude -p / codex exec），stdin 传指令+原文，stdout 取译文
 * author: wangjie
 */
import { spawn } from 'child_process'
import { homedir } from 'os'
import { join, delimiter } from 'path'
import type { TranslatorTool } from '@shared/auth'

const IS_WIN = process.platform === 'win32'

/**
 * GUI 启动的 app 不继承 shell PATH（claude/codex 装在用户目录），补常见 CLI 安装路径。
 * 按平台区分：Windows 上 npm 全局 CLI 是 %APPDATA%\npm 下的 .cmd，路径与类 Unix 完全不同。
 */
const EXTRA_PATHS = IS_WIN
  ? [
      // npm 全局（claude.cmd/codex.cmd 所在）
      join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'npm'),
      // 原生安装器
      join(homedir(), '.local', 'bin'),
      // bun
      join(homedir(), '.bun', 'bin')
    ]
  : [
      join(homedir(), '.local/bin'),
      join(homedir(), '.npm-global/bin'),
      join(homedir(), '.bun/bin'),
      '/usr/local/bin',
      '/opt/homebrew/bin'
    ]

/** 在基础 PATH 前并入常见 CLI 目录并去重 */
export function extendedPath(base: string | undefined): string {
  const parts = [...EXTRA_PATHS, ...(base ? base.split(delimiter) : [])]
  return parts.filter((p, i) => p && parts.indexOf(p) === i).join(delimiter)
}

/**
 * 返回覆写了 PATH 的环境变量副本。
 * Windows 上环境变量键名通常是 `Path`（大小写不敏感），若直接写入 `PATH` 键会产生大小写
 * 重复键（Node 传给子进程后行为未定义）。故先按大小写不敏感找出原键名，仅覆写该键，不新增键。
 */
export function withExtendedPath(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
  return { ...env, [key]: extendedPath(env[key]) }
}

const INSTRUCTION =
  '你是专业的游戏本地化翻译。把下面这段《流放之路2》(Path of Exile 2) 官方公告 HTML 翻译成简体中文。' +
  '严格保留所有 HTML 标签与结构，只翻译标签之间的可见文本；专有名词沿用官方简中习惯。' +
  '直接输出翻译后的完整 HTML，不要加任何解释、前后缀或 ``` 代码块标记。\n\n原文：\n'

/** 剥离模型可能附加的 ```html ... ``` 代码块围栏 */
export function stripFence(out: string): string {
  const t = out.trim()
  const m = t.match(/^```(?:html|HTML)?\s*\n([\s\S]*?)\n```$/)
  return (m ? m[1] : t).trim()
}

/** 翻译器对应的命令与参数（内容走 stdin） */
function cmdOf(tool: TranslatorTool): [string, string[]] {
  return tool === 'codex' ? ['codex', ['exec', '-']] : ['claude', ['-p']]
}

/** 单次翻译 CLI 超时（ms）：避免子进程挂起永久阻塞 IPC。 */
const TRANSLATE_TIMEOUT_MS = 180_000

function run(cmd: string, args: string[], input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    // Windows 上 claude/codex 是 .cmd，只有经 cmd.exe 才能解析；shell 模式按 Node 建议传拼好的命令串
    // （避免 DEP0190）。命令与参数均为静态字面量，无注入面；正文走 stdin 不进命令行。
    const child = IS_WIN
      ? spawn([cmd, ...args].join(' '), { stdio: ['pipe', 'pipe', 'pipe'], env: withExtendedPath(process.env), shell: true, windowsHide: true })
      : spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], env: withExtendedPath(process.env) })
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      try {
        child.kill()
      } catch {
        /* 忽略 */
      }
      reject(new Error(`${cmd} 翻译超时（>${Math.round(TRANSLATE_TIMEOUT_MS / 1000)}s），已终止进程`))
    }, TRANSLATE_TIMEOUT_MS)
    const done = (fn: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn()
    }
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    // spawn 失败后写 stdin 会触发未捕获的 EPIPE，拖垮主进程；显式吞掉
    child.stdin.on('error', () => {})
    child.on('error', (e) => {
      const enoent = (e as NodeJS.ErrnoException).code === 'ENOENT'
      done(() => reject(new Error(enoent ? `未找到 ${cmd} 命令，请确认已安装并在 PATH 中` : `无法启动 ${cmd}：${e.message}`)))
    })
    child.on('close', (code) => {
      done(() => {
        if (code === 0 && stdout.trim()) resolve(stdout)
        // shell 模式下命令缺失不触发 'error' 事件，而是退出码 1 + cmd.exe 的“不是内部或外部命令”报错
        else if (code !== 0 && /not recognized as an internal or external command|不是内部或外部命令|无法将.*识别/i.test(stderr))
          reject(new Error(`未找到 ${cmd} 命令，请确认已安装并在 PATH 中`))
        else reject(new Error(`${cmd} 退出码 ${code}${stderr ? `：${stderr.slice(0, 300)}` : ''}`))
      })
    })
    child.stdin.write(input)
    child.stdin.end()
  })
}

/** 翻译一段公告 HTML（英文 → 简体中文），返回干净 HTML */
export async function translateHtml(htmlEn: string, tool: TranslatorTool): Promise<string> {
  const [cmd, args] = cmdOf(tool)
  const out = await run(cmd, args, INSTRUCTION + htmlEn)
  return stripFence(out)
}
