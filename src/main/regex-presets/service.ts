/**
 * 正则公式存档：userData/regex-presets.json（原子读写，仿 atlas/favorites）
 * author: wangjie
 */
import { app } from 'electron'
import { join } from 'path'
import type { RegexPreset } from '@shared/regex-presets'
import { readJson, writeJsonAtomic } from '../lib/storage'

const file = (): string => join(app.getPath('userData'), 'regex-presets.json')

export function list(): RegexPreset[] {
  return readJson<RegexPreset[]>(file(), [])
}

/** 新增或按 id 覆盖（保存即 upsert，新建走前置补 id） */
export function save(entry: RegexPreset): RegexPreset {
  const rest = list().filter((p) => p.id !== entry.id)
  writeJsonAtomic(file(), [entry, ...rest])
  return entry
}

export function remove(id: string): void {
  writeJsonAtomic(
    file(),
    list().filter((p) => p.id !== id)
  )
}
