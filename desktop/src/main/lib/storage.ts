/**
 * userData JSON 持久化基础设施：容错读 + 原子写（tmp + rename）
 * 各服务模块统一经此读写本地 JSON，避免重复实现
 * author: wangjie
 */
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'fs'
import { dirname } from 'path'

/** 读 JSON：文件不存在或解析失败返回 fallback */
export function readJson<T>(file: string, fallback: T): T {
  try {
    if (!existsSync(file)) return fallback
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    return fallback
  }
}

/** 原子写 JSON：先写唯一临时文件再 rename，避免并发覆盖或半截文件 */
export function writeJsonAtomic(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
  writeFileSync(tmp, JSON.stringify(data))
  renameSync(tmp, file)
}
