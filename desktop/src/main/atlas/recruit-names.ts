import { BrowserWindow } from 'electron'
import type { RecruitNameLayout } from './recruit-beam'

/** 补丁生成时借 Chromium 排版中文与拉丁字形。窗口从不显示，结束后客户端只读取本地模型材质。 */
export async function renderRecruitNames(layout: RecruitNameLayout, color: string): Promise<Uint8Array> {
  const page = new BrowserWindow({ show: false, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true } })
  try {
    await page.loadURL('about:blank')
    const data = await page.webContents.executeJavaScript(`(${drawNames.toString()})(${JSON.stringify(layout)},${JSON.stringify(color)})`)
    if (!(data instanceof Uint8ClampedArray) || data.length !== layout.width * layout.height * 4) {
      throw new Error('兵种名字形生成失败')
    }
    return new Uint8Array(data.buffer)
  } finally {
    page.destroy()
  }
}

// 在独立的空白文档内执行。名称只作为 fillText 的纯文本参数。
function drawNames({ names, width, height, columns, rows }: RecruitNameLayout, color: string): Uint8ClampedArray {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const w = width / columns
  const h = height / rows
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const [i, name] of names.entries()) {
    const x = (i % columns + 0.5) * w
    const y = (Math.floor(i / columns) + 0.5) * h
    ctx.font = 'bold 66px "Microsoft JhengHei", "Microsoft YaHei", serif'
    const box = Math.min(w - 36, Math.ceil(ctx.measureText(name).width) + 44)
    ctx.fillStyle = '#090609ff'
    ctx.fillRect(x - box / 2, y - 48, box, 96)
    ctx.strokeStyle = color
    ctx.lineWidth = 5
    ctx.strokeRect(x - box / 2, y - 48, box, 96)
    ctx.fillStyle = '#ffedae'
    ctx.fillText(name, x, y + 1, box - 38)
  }
  return ctx.getImageData(0, 0, width, height).data
}
