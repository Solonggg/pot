/**
 * 公告翻译：调用本地 CLI（claude -p / codex exec），stdin 传指令+原文，stdout 取译文
 * author: wangjie
 */
import { spawn } from 'child_process'
import { homedir } from 'os'
import { join, delimiter } from 'path'
import type { TranslatorTool } from '@shared/auth'

/** GUI 启动的 app 不继承 shell PATH（claude/codex 装在用户目录），补常见 CLI 安装路径 */
const EXTRA_PATHS = [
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

function run(cmd: string, args: string[], input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, PATH: extendedPath(process.env.PATH) }
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', (e) => {
      const enoent = (e as NodeJS.ErrnoException).code === 'ENOENT'
      reject(new Error(enoent ? `未找到 ${cmd} 命令，请确认已安装并在 PATH 中` : `无法启动 ${cmd}：${e.message}`))
    })
    child.on('close', (code) => {
      if (code === 0 && stdout.trim()) resolve(stdout)
      else reject(new Error(`${cmd} 退出码 ${code}${stderr ? `：${stderr.slice(0, 300)}` : ''}`))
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
