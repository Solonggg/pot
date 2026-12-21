/**
 * 做装工坊纯领域层公共出口（零 I/O，双端可复用）：
 *   - 盈利推荐雷达（42 套热门 BD 聚合、三起点底材对比、降本防爆建议、本金排序）
 *   - 剪贴板装备文本解析（EN/TW/CN 精准 T 阶识别）
 *   - 歪货副产物变现雷达（跨 42 套 BD 实时检测）
 *   - 批量洗底仓库高亮正则生成器（≤ 250 字符）
 *   - 官方 trade2 双向精准查价构造器与去钓鱼中位价计算
 *
 * author: wangjie
 */
export * from './profit-radar'
export * from './clipboard-parser'
export * from './collateral'
export * from './batch-regex'
export * from './trade-query'
