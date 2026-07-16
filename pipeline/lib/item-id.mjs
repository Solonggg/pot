/**
 * 物品脊柱稳定 id：itemId(kind, nameEn) = 确定性 hash，同 (kind, 归一名) 恒得同 id。
 * 跨 4 条 writer 与 datasync 单域同步各自独立算 id 后 INSERT OR IGNORE INTO item，
 * 无需全局重建即收敛到同一 item 脊柱（迁移期 rebuild 脚本 用顺序 id 仅因它一次性重组）。
 *
 * 算法：FNV-1a 64-bit（over UTF-8 bytes of `kind + '\0' + norm(nameEn)`）取低 52 位，
 * 落在 JS 安全整数范围内（< 2^53），~1.5 万物品下碰撞概率可忽略。
 * 归一（norm）与 迁移期 rebuild 脚本 一致：小写去非字母数字——保证不同来源大小写/标点差异归到同一 id。
 * author: wangjie
 */

/** 与 迁移期 rebuild 脚本 同款归一：小写、去除非字母数字。 */
export const normName = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '')

const FNV_OFFSET = 14695981039346656037n
const FNV_PRIME = 1099511628211n
const MASK64 = (1n << 64n) - 1n
const MASK52 = (1n << 52n) - 1n

/**
 * 确定性物品 id。
 * @param {string} kind  'base' | 'unique' | 'currency' | 'gem' | 'socketable'
 * @param {string} nameEn  英文名（内部归一）
 * @returns {number} 低 52 位整数 id
 */
export function itemId(kind, nameEn) {
  const key = kind + '\0' + normName(nameEn)
  let h = FNV_OFFSET
  const bytes = Buffer.from(key, 'utf8')
  for (const b of bytes) {
    h = (h ^ BigInt(b)) & MASK64
    h = (h * FNV_PRIME) & MASK64
  }
  return Number(h & MASK52)
}
