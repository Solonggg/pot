/**
 * 做装求解内核 T2 —— 协作式分块调度器。
 *
 * 内核的每个长循环都写成生成器：每个 yield 是一个可暂停点，中间状态全在 TypedArray 与局部变量里，
 * 暂停处没有半成品对象。驱动器有两种：
 * - runSliced：算满 workMs 就歇 restMs，让出线程，满足任意 100ms 窗口 CPU ≤30%；
 * - runSync：直接排空生成器，测试与基准用，结果与异步版逐位一致（同一份代码，只是不歇）。
 * author: wangjie
 */

/** 进度快照。热路径零分配：全局只有一个实例，onProgress 必须同步读完，不能存引用 */
export interface TaskProgress {
  /** 当前阶段 */
  phase: string
  /** 阶段内已完成的工作单元 */
  done: number
  /** 阶段内工作单元总数，未知为 0 */
  total: number
  /** 候选序号，从 0 起 */
  candidate: number
}

/** 内核任务：yield 进度、return 结果 */
export type Task<T> = Generator<TaskProgress, T, void>

const PROGRESS: TaskProgress = { phase: '', done: 0, total: 0, candidate: 0 }

/** 填好并返回全局进度对象（复用同一实例，不新建） */
export function progress(phase: string, done: number, total: number): TaskProgress {
  PROGRESS.phase = phase
  PROGRESS.done = done
  PROGRESS.total = total
  return PROGRESS
}

/** 设置候选序号（跨阶段保持） */
export function setProgressCandidate(index: number): void {
  PROGRESS.candidate = index
}

export class AbortError extends Error {
  constructor(message = 'mdp2: 求解已取消') {
    super(message)
    this.name = 'AbortError'
  }
}

export interface SliceOptions {
  /** 一个时间片最多连续算多少毫秒，默认 20 */
  workMs?: number
  /** 时间片之间让出多少毫秒，默认 60 */
  restMs?: number
  signal?: AbortSignal
  onProgress?: (p: TaskProgress) => void
}

const rest = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms) })

/** 按 workMs/restMs 节拍推进任务；signal 触发时在下一个 yield 抛 AbortError */
export async function runSliced<T>(task: Task<T>, opts: SliceOptions = {}): Promise<T> {
  const workMs = opts.workMs ?? 20
  const restMs = opts.restMs ?? 60
  const signal = opts.signal
  const onProgress = opts.onProgress
  let sliceStart = performance.now()
  for (;;) {
    const r = task.next()
    if (r.done) return r.value
    if (signal?.aborted) {
      task.return(undefined as unknown as T)
      throw new AbortError()
    }
    if (onProgress) onProgress(r.value)
    if (performance.now() - sliceStart >= workMs) {
      await rest(restMs)
      sliceStart = performance.now()
    }
  }
}

/** 直接排空任务，不让出（测试与基准用） */
export function runSync<T>(task: Task<T>): T {
  for (;;) {
    const r = task.next()
    if (r.done) return r.value
  }
}
