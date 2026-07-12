/**
 * 拉取一棵树 payload（一次性，组件内缓存）。返回 { payload, loading }。
 * 大 JSON 经 IPC 拉一次；datasync 换库通知时重拉（invalidate 由 main 缓存处理）。
 * author: wangjie
 */
import { useEffect, useState } from 'react'
import type { TreeKind, TreePayload } from '@shared/trees'

export function useTreePayload(tree: TreeKind): { payload: TreePayload | null; loading: boolean } {
  const [payload, setPayload] = useState<TreePayload | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.pot.trees
      .payload(tree)
      .then((p) => {
        if (alive) {
          setPayload(p)
          setLoading(false)
        }
      })
      .catch(() => {
        if (alive) setLoading(false)
      })
    // datasync 换库后重拉（gamedetails 域可能含树数据）。
    const off = window.pot.datasync.onChanged(() => {
      window.pot.trees.payload(tree).then((p) => {
        if (alive) setPayload(p)
      })
    })
    return () => {
      alive = false
      off()
    }
  }, [tree])

  return { payload, loading }
}
