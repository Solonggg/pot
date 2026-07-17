/**
 * 正则公式存档：userData/regex-presets.json（原子读写，仿 atlas/favorites）
 * author: wangjie
 */
import { app } from 'electron'
import { join } from 'path'
import { migratePreset, type RegexPreset, type RegexPresetV2 } from '@shared/regex-presets'
import { readJson, writeJsonAtomic } from '../lib/storage'

const file = (): string => join(app.getPath('userData'), 'regex-presets.json')

export function list(): RegexPreset[] {
  // v2 存档（highlights/excludes）读时迁移为条件组模型（幂等；保存即固化 v3 形状）
  return readJson<(RegexPreset | RegexPresetV2)[]>(file(), []).map(migratePreset)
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
