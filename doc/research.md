# PoePocket 技术调研结论

> 调研时间：2026-06-11 ~ 2026-06-12。所有接口数据均为当日实测，限流数值会被服务端动态调整，不可写死。

## 1. 官方 Trade API（未文档化但实测可用）

### 1.1 核心端点

```text
POST /api/trade2/search/poe2/{league}     # 提交查询，返回 queryId 和物品 ID 列表
GET  /api/trade2/fetch/{最多10个ID}?query={queryId}&realm=poe2   # 拉取物品详情
POST /api/trade2/exchange/{league}        # 货币批量兑换查询
```

### 1.2 元数据端点（生成搜索表单的数据源）

```text
/api/trade2/data/leagues
/api/trade2/data/items
/api/trade2/data/stats
/api/trade2/data/filters
/api/trade2/data/static
```

### 1.3 实测结果（2026-06-11）

- 未登录、不携带 `POESESSID`，`search` 和 `fetch` 均返回 200。
- 可获得完整物品、价格、卖家、在线状态和私聊文本。
- 当日限流（响应头动态下发，仅作参考）：
  - 搜索：5 次/10 秒，15 次/分钟，30 次/5 分钟
  - 拉取：12 次/4 秒，16 次/12 分钟
- 限流响应头：`X-Rate-Limit-Rules`、`X-Rate-Limit-Ip`、`X-Rate-Limit-Ip-State`。
- 移动尺寸 Chromium 访问官网 trade2 页面会持续停留在 Cloudflare 验证页（WebView 嵌官网不可行的依据）。

### 1.4 "一次用户操作"的请求构成

一次查价通常是：1 次 `search` + 1~2 次并发 `fetch`，结果重复严重时继续分批拉取，最多处理前 100 个结果。

## 2. 第三方实现参考

### 2.1 Awakened PoE Trade / Exiled Exchange 2（同源分叉）

模式：用户主动触发 → 本地解析 → 请求官方 Trade API → 遵守响应头限流 → 原生展示。

频率控制策略（两项目一致）：

1. 初始保守限制每 5 秒一次。
2. 读取响应头动态更新限制。
3. 服务端窗口额外加约 2 秒缓冲。
4. 相同查询缓存至少 5 分钟。
5. 预计等待超 1.5 秒直接提示重试，不建后台请求队列。
6. 用户修改词缀后暂停搜索，必须再次确认。
7. 不做后台轮询、批量扫价、自动交易。

关键源码：

- [EE2 查询构造与结果解析](https://github.com/Kvan7/Exiled-Exchange-2/blob/master/renderer/src/web/price-check/trade/pathofexile-trade.ts)
- [EE2 限流实现](https://github.com/Kvan7/Exiled-Exchange-2/blob/master/renderer/src/web/price-check/trade/common.ts)
- [EE2 缓存实现](https://github.com/Kvan7/Exiled-Exchange-2/blob/master/renderer/src/web/price-check/trade/Cache.ts)
- [EE2 物品解析器](https://github.com/Kvan7/Exiled-Exchange-2/blob/master/renderer/src/parser/Parser.ts)（约 1800 行，PoePocket 手动筛选模式不需要移植）
- [EE2 本地代理](https://github.com/Kvan7/Exiled-Exchange-2/blob/master/main/src/proxy.ts)
- [Sidekick 查询实现](https://github.com/Sidekick-Poe/Sidekick/blob/main/src/Sidekick.Apis.Poe.Trade/Trade/ItemTradeService.cs)
- [Sidekick Cloudflare 处理](https://github.com/Sidekick-Poe/Sidekick/blob/main/src/Sidekick.Apis.Poe.Trade/Clients/TradeApiHandler.cs)

Cloudflare 处理（Awakened/EE2）：Electron 内置浏览器与请求层共享 Cookie；遇验证时让用户在内置浏览器完成，之后 `cf_clearance` 自动用于后续请求；不读取、不保存用户 `POESESSID`。

购买能力：两者都**只筛选和展示**"即时购买"条目，没有应用内购买按钮。

### 2.2 Exile Companion（移动端先例）

[官方论坛帖](https://www.pathofexile.com/forum/view-thread/3864758)，iOS/Android 已上架，模式：拍照 → 本地 OCR → 词缀映射 → 一次用户操作一次 Trade API 请求 → App 内展示。开发者经验：不需要 PoE 账号登录；Cloudflare 偶尔仍是问题；坚持避免后台自动搜索。

## 3. 多语言数据现状（2026-06-12 实测）

| 数据 | 英文 | 繁中 | 缺口 |
|---|---|---|---|
| 词缀（stats） | 8034 条 | 5547 条 | 缺 2491 条（约三成） |
| 物品选项 | 3813 条 | — | 缺 330 条 |
| 结构化筛选字段 | 56 个 | 56 个 | 无缺口，字段 ID 和选项 ID 稳定对齐 |
| 结构化选项 | 141 个 | — | — |
| 货币及静态资源 | 775 条 | — | — |

英文离线数据约 2.4 MB。

关键结论：

- 繁中端点**不是**英文数据的完整翻译，不能当唯一数据源。
- 词缀有稳定 stat ID 可对齐；**物品接口没有稳定 ID**，需要自建映射管线。
- 词库构建流程：英文官方接口 + 繁中官方接口 + PoE2 游戏数据 → 按 stat ID / 内部物品引用合并 → OpenCC 生成简中 → 追加人工别名 → 差异检测 → 发布版本化数据包。

## 4. 账号与购买边界（2026-06-12 核实）

- 官方 OAuth 2.1 支持桌面端登录（PKCE），见[官方授权文档](https://www.pathofexile.com/developer/docs/authorization)。
- OAuth **没有"购买/交易" scope**，应用内完成扣款交易无公开 API。
- 可行边界：应用内检索和选择目标 → 点击后唤起游戏内官方购买流程 → 用户在游戏中确认。
- 客户端不能保存 OAuth 密钥；若需要 Confidential Client 须走后端。

## 5. 补丁公告数据源

- PoE2 独立版块：[Early Access Patch Notes](https://www.pathofexile.com/forum/view-forum/2212)。
- 页面为服务端渲染 HTML，可提取：标题、版本、公告类型、发布时间、官方作者、帖子地址、首楼正文。
- 注意：完整转载或翻译补丁正文可能涉及版权，正式发布前最好向 GGG 确认；MVP 默认展示标题、时间、摘要和官方链接。

## 6. 政策风险（重要）

- GGG [开发者文档](https://www.pathofexile.com/developer/docs)明确：只支持 API Reference 列出的资源，禁止逆向未文档化接口。
- `/api/trade2` 不在官方支持列表中，属于"长期运行但未获稳定承诺"的灰色区域（Awakened、EE2、Sidekick、Exile Companion 均如此运行）。
- 既定路线：按当前接口做**可替换的**技术验证，同时向 GGG 申请书面许可，把获得许可作为正式上架门槛。
- iOS 上架另有 [App Store 4.2 Minimum Functionality](https://developer.apple.com/app-store/review/guidelines/) 要求（套壳应用不过审）——当前桌面端优先，此项暂不适用。
