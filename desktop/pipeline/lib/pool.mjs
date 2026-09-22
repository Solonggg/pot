/**
 * 并发池（上限 CONCURRENCY 的 worker 调度）——纯逻辑，无 fs / 网络依赖，
 * 供构建管线（http.mjs）与运行时应用内同步（datasync gamedetails 域）共用同一实现。
 * author: wangjie
 */

export const CONCURRENCY = 6

/**
 * 并发跑一批任务（上限 concurrency）。
 * @param {T[]} items
 * @param {(item:T, idx:number)=>Promise<R>} worker
 * @param {number} [concurrency]
 * @returns {Promise<R[]>}
 * @template T,R
 */
export async function pool(items, worker, concurrency = CONCURRENCY) {
  const results = new Array(items.length)
  let next = 0
  async function run() {
    while (true) {
      const i = next++
      if (i >= items.length) return
      results[i] = await worker(items[i], i)
    }
  }
  const runners = []
  for (let k = 0; k < Math.min(concurrency, items.length); k++) runners.push(run())
  await Promise.all(runners)
  return results
}
