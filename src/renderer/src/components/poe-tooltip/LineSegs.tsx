/**
 * tooltip 单行片段渲染：宝石与通货 tooltip 共用。逐片段拼接文本，
 * hl 段套 .hl（具体高亮色由行类型 css 决定），u 段套 .u（关键词下划线，颜色随文字）；
 * 两者可共存。author: wangjie
 */
import type { Line } from '@shared/gamefiles'

/** 单行片段：hl / u 各自贡献类名，可叠加；无修饰则裸 span。 */
export function LineSegs({ line }: { line: Line }): JSX.Element {
  return (
    <>
      {(line.s ?? []).map((seg, i) => {
        const cls = [seg.hl ? 'hl' : '', seg.u ? 'u' : ''].filter(Boolean).join(' ')
        return (
          <span className={cls || undefined} key={i}>
            {seg.t}
          </span>
        )
      })}
    </>
  )
}
