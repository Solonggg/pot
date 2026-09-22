/** 类型声明：pipeline/lib/pool.mjs（供 src/main datasync gamedetails 域 import）。author: wangjie */

export declare const CONCURRENCY: number

export declare function pool<T, R>(
  items: T[],
  worker: (item: T, idx: number) => Promise<R>,
  concurrency?: number
): Promise<R[]>
