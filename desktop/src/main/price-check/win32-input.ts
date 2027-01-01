/**
 * Windows 轻量常驻前台窗口探测与快捷键复制桥（零读内存、零 DLL 注入）：
 *   - 单常驻隐藏 PowerShell 进程一次编译 User32 SendInput + GetForegroundWindow，后续单次调用 < 5ms；
 *   - 用于：
 *     1) 判断前台窗口是否为 PoE2（PathOfExile*.exe）或 Pot，只在游戏前台注册 `Ctrl+D`，绝不劫持浏览器/IDE 快捷键；
 *     2) 按下查价热键时向游戏前台发送 `Ctrl+Alt+C`（高级词缀，含 T 阶与实滚区间）或回退 `Ctrl+C`。
 *   - 非 Windows 平台平滑退化为 no-op。
 * author: wangjie
 */
import { spawn, type ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'

const PS_WORKER_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;

public static class PotWin32PriceCheck {
  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);

  [DllImport("user32.dll")]
  public static extern short GetAsyncKeyState(int vKey);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT {
    public uint type;
    public InputUnion U;
  }

  [StructLayout(LayoutKind.Explicit)]
  public struct InputUnion {
    [FieldOffset(0)] public KEYBDINPUT ki;
    [FieldOffset(0)] public MOUSEINPUT mi;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct MOUSEINPUT {
    public int dx;
    public int dy;
    public uint mouseData;
    public uint dwFlags;
    public uint time;
    public IntPtr dwExtraInfo;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct KEYBDINPUT {
    public ushort wVk;
    public ushort wScan;
    public uint dwFlags;
    public uint time;
    public IntPtr dwExtraInfo;
  }

  private const uint INPUT_KEYBOARD = 1;
  private const uint KEYEVENTF_KEYUP = 0x0002;
  private const ushort VK_SHIFT = 0x10;
  private const ushort VK_CONTROL = 0x11;
  private const ushort VK_MENU = 0x12;
  private const ushort VK_LCONTROL = 0xA2;
  private const ushort VK_LMENU = 0xA4;
  private const ushort VK_C = 0x43;
  private const ushort VK_D = 0x44;

  private static INPUT KeyEvent(ushort vk, bool up) {
    INPUT inp = new INPUT();
    inp.type = INPUT_KEYBOARD;
    inp.U.ki.wVk = vk;
    inp.U.ki.dwFlags = up ? KEYEVENTF_KEYUP : 0u;
    return inp;
  }

  public static string ForegroundProcessName() {
    try {
      IntPtr hwnd = GetForegroundWindow();
      if (hwnd == IntPtr.Zero) return "";
      uint pid = 0;
      GetWindowThreadProcessId(hwnd, out pid);
      if (pid == 0) return "";
      using (Process p = Process.GetProcessById((int)pid)) {
        return p.ProcessName + "|" + pid;
      }
    } catch {
      return "";
    }
  }

  public static void SendCopy(bool advanced) {
    bool ctrlPhys = (GetAsyncKeyState(VK_CONTROL) & 0x8000) != 0;
    bool altPhys = (GetAsyncKeyState(VK_MENU) & 0x8000) != 0;
    bool shiftPhys = (GetAsyncKeyState(VK_SHIFT) & 0x8000) != 0;

    var seq = new System.Collections.Generic.List<INPUT>();
    // 先释放触发热键的字母键与 Shift，避免游戏忽略复制组合键
    seq.Add(KeyEvent(VK_D, true));
    if (shiftPhys) seq.Add(KeyEvent(VK_SHIFT, true));
    if (!ctrlPhys) seq.Add(KeyEvent(VK_LCONTROL, false));
    if (advanced && !altPhys) seq.Add(KeyEvent(VK_LMENU, false));
    if (!advanced && altPhys) seq.Add(KeyEvent(VK_LMENU, true));

    seq.Add(KeyEvent(VK_C, false));
    seq.Add(KeyEvent(VK_C, true));

    if (advanced && !altPhys) seq.Add(KeyEvent(VK_LMENU, true));
    if (!ctrlPhys) seq.Add(KeyEvent(VK_LCONTROL, true));
    var arr = seq.ToArray();
    SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT)));
  }
}
"@
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Write-Output "READY"
[Console]::Out.Flush()
while (($line = [Console]::In.ReadLine()) -ne $null) {
  $cmd = $line.Trim()
  if ($cmd -eq "EXIT") { break }
  if ($cmd -eq "FG") {
    Write-Output ("FG:" + [PotWin32PriceCheck]::ForegroundProcessName())
  } elseif ($cmd -eq "COPY_ADV") {
    [PotWin32PriceCheck]::SendCopy($true)
    Write-Output "OK"
  } elseif ($cmd -eq "COPY_BASIC") {
    [PotWin32PriceCheck]::SendCopy($false)
    Write-Output "OK"
  } else {
    Write-Output "ERR"
  }
  [Console]::Out.Flush()
}
`

export interface ForegroundInfo {
  processName: string
  pid: number
  isGame: boolean
  isPot: boolean
}

const POE2_PROC_RE = /^pathofexile/i

export class Win32PriceCheckBridge {
  private proc: ChildProcessByStdio<Writable, Readable, null> | null = null
  private ready = false
  private disposed = false
  private buf = ''
  private queue: Array<{ cmd: string; resolve: (val: string) => void; timer: ReturnType<typeof setTimeout> }> = []
  private current: { resolve: (val: string) => void; timer: ReturnType<typeof setTimeout> } | null = null

  start(): void {
    if (process.platform !== 'win32' || this.disposed || this.proc) return
    try {
      const encoded = Buffer.from(PS_WORKER_SCRIPT, 'utf16le').toString('base64')
      const child = spawn(
        'powershell.exe',
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
        { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }
      )
      this.proc = child
      this.ready = false
      this.buf = ''

      child.stdout.on('data', (chunk: Buffer) => {
        this.buf += chunk.toString('utf8')
        let idx: number
        while ((idx = this.buf.indexOf('\n')) >= 0) {
          const line = this.buf.slice(0, idx).trim()
          this.buf = this.buf.slice(idx + 1)
          if (!line) continue
          if (!this.ready && line === 'READY') {
            this.ready = true
            this.pump()
            continue
          }
          if (this.current) {
            const cur = this.current
            this.current = null
            clearTimeout(cur.timer)
            cur.resolve(line)
            this.pump()
          }
        }
      })

      child.on('exit', () => {
        this.proc = null
        this.ready = false
        this.flushPending('')
      })
      child.on('error', () => {
        this.proc = null
        this.ready = false
        this.flushPending('')
      })
    } catch {
      this.proc = null
    }
  }

  private flushPending(fallback: string): void {
    if (this.current) {
      clearTimeout(this.current.timer)
      this.current.resolve(fallback)
      this.current = null
    }
    while (this.queue.length) {
      const q = this.queue.shift()!
      clearTimeout(q.timer)
      q.resolve(fallback)
    }
  }

  private pump(): void {
    if (!this.ready || !this.proc || this.current || this.queue.length === 0) return
    const next = this.queue.shift()!
    this.current = { resolve: next.resolve, timer: next.timer }
    try {
      this.proc.stdin.write(`${next.cmd}\n`)
    } catch {
      this.flushPending('')
    }
  }

  private send(cmd: string, timeoutMs = 600): Promise<string> {
    if (process.platform !== 'win32' || this.disposed) return Promise.resolve('')
    if (!this.proc) this.start()
    if (!this.proc) return Promise.resolve('')
    return new Promise<string>((resolve) => {
      const timer = setTimeout(() => {
        if (this.current && this.current.resolve === resolve) {
          this.current = null
          this.pump()
        } else {
          const i = this.queue.findIndex((q) => q.resolve === resolve)
          if (i >= 0) this.queue.splice(i, 1)
        }
        resolve('')
      }, timeoutMs)
      this.queue.push({ cmd, resolve, timer })
      this.pump()
    })
  }

  async getForeground(): Promise<ForegroundInfo> {
    const raw = await this.send('FG', 400)
    if (!raw.startsWith('FG:')) {
      return { processName: '', pid: 0, isGame: false, isPot: false }
    }
    const [name = '', pidStr = '0'] = raw.slice(3).split('|')
    const pid = Number(pidStr) || 0
    return {
      processName: name,
      pid,
      isGame: POE2_PROC_RE.test(name),
      isPot: pid === process.pid
    }
  }

  async sendCopyShortcut(advanced: boolean): Promise<boolean> {
    const res = await this.send(advanced ? 'COPY_ADV' : 'COPY_BASIC', 500)
    return res === 'OK'
  }

  dispose(): void {
    this.disposed = true
    this.flushPending('')
    if (this.proc) {
      try {
        this.proc.stdin.write('EXIT\n')
      } catch {
        /* ignore */
      }
      try {
        this.proc.kill()
      } catch {
        /* ignore */
      }
      this.proc = null
    }
  }
}
