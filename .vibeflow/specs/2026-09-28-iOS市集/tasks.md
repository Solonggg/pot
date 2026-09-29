# 任务：iOS 市集

<!-- 每个任务四字段：status / depends / evidence / next
     status 取值：todo | doing | blocked | 待真机回归 | done -->

## T1 原型评审
- status: done
- depends:
- evidence: 画板 https://claude.ai/artifact/H8tpG6iM4isTGkVuiDFuy9；用户 2026-09-28 回复「评审通过，按你的方案实现」
- next: 无

## T2 modifier_stat、item_class 的 search_key
- status: done
- depends: T1
- evidence: desktop `npm run typecheck`、`npx vitest run`（936 通过）、`npm run check:data` 通过；search-key.test.ts 新增类别与伪属性两例
- next: 无

## T3 交易站接口层与解析
- status: done
- depends: T1
- evidence: ios/Tests/MarketTests.swift（请求体、排序切换、链接解码、挂单解析、词缀译文、限流、价格折算、搜索串）；样本 shared/fixtures/trade2（2026-09-28 实测，卖家已匿名）
- next: 无

## T4 市集界面
- status: done
- depends: T2, T3
- evidence: evidence/T4-market-home.png、T4-market-build.png、T4-market-results.png（简中）、T4-market-results-tw.png、T4-market-results-en.png、T4-settings.png；模拟器实测点词缀排序先降后升、点卡片出详情、拼音首字母搜词缀并加条件
- next: 无

## T5 做装联动
- status: done
- depends: T4
- evidence: 模拟器实测：挂单「放进做装」带入加长腰带 4 条词缀（阶与侧都对上）；做装页「查市价」4 个条件统计出在售 141 件、最低 1 崇高石
- next: 无

## T6 截图核验、文档、真机安装
- status: 待真机回归
- depends: T4, T5
- evidence: evidence/T6-ios-test.txt（134 测试全过）；doc/product/ios-app.md「市集」一节、doc/architecture/database/design.md 更新；2026-09-29 发布版装到 iPhone 15 Pro Max（e845df3）
- next: 等用户真机试用市集（搜索、排序、关注、查市价、放进做装），回复后改 done 并归档

## T7 常用条件、防御偏好、官网登录与前往藏身处
- status: 待真机回归
- depends: T6
- evidence: ios/Tests/MarketTests.swift 新增 3 例（请求体与还原、换类别预选、按类别条件），138 测试全过；模拟器截图 evidence/T7-build-chest.png（按偏好预选闪避+护盾）、T7-results-chest.png（条件 chip）、T7-login.png（内嵌官网登录页）、T7-hideout-needlogin.png（未登录提示）；2026-09-29 发布版装到 iPhone 15 Pro Max（c8aee2c）
- next: 用户真机登录官网后点「前往藏身处」看角色是否传送；不通时抓包核对传送凭据字段与请求地址（D11）

