/**
 * 异界策略存档：userData/atlas.json（原子读写，仿 favorites）
 * author: wangjie
 */
import { app } from 'electron'
import { join } from 'path'
import type { AtlasStrategy } from '@shared/atlas'
import { readJson, writeJsonAtomic } from '../lib/storage'

const file = (): string => join(app.getPath('userData'), 'atlas.json')

export function list(): AtlasStrategy[] {
  return readJson<AtlasStrategy[]>(file(), [])
}

/** 新增或按 id 覆盖（保存即 upsert，新建走前置补 id） */
export function save(entry: AtlasStrategy): AtlasStrategy {
  const rest = list().filter((s) => s.id !== entry.id)
  writeJsonAtomic(file(), [entry, ...rest])
  return entry
}

export function remove(id: string): void {
  writeJsonAtomic(file(), list().filter((s) => s.id !== id))
}
