# 任务：iOS 手机 App 规划

<!-- 每个任务四字段：status / depends / evidence / next
     status 取值：todo | doing | blocked | 待真机回归 | done
     evidence：磁盘上真实存在的测试输出、日志或截图路径，done 前置条件
     next：一句话下一步，供下次开会话续上 -->

## T1 写规划草案（四件套）
- status: done
- depends:
- evidence: .vibeflow/specs/2026-09-22-iOS手机App规划/design.md
- next: 无

## T2 对齐：四轮必须问项全部拍板
- status: done
- depends: T1
- evidence: .vibeflow/specs/2026-09-22-iOS手机App规划/decisions.md
- next: 无

## T3 目录搬迁（MV）：另开「目录拆分」spec 执行，本任务只记结果
- status: done
- depends: T2
- evidence: .vibeflow/specs/2026-09-22-目录拆分/evidence/T6-unit.log（搬迁验收四条在本机全过；Windows 打包回归见该 spec 的 T7）
- next: 无

## T4 技术验证（M0）：模拟器里读随包库、请求物价
- status: done
- depends: T3
- evidence: .vibeflow/specs/2026-09-22-iOS手机App规划/evidence/M0-spike.png（iPhone 18 Pro · iOS 27.0 模拟器：modifier=7378、item=4193 与 evidence/M0-db-mac.log 一致，三语样例逐字相同；URLSession 请求 /poe2/Leagues 返回 HTTP 200、12 个联盟）；M0-console.log、M0-build.log
- next: 无

## T5 规划定稿写入文档中心
- status: done
- depends: T4
- evidence: doc/product/ios-app.md（定位、首版范围、技术路线、目录、M1 拍板的视觉原则、里程碑；T3 搬迁结果与 T4 验证结论已并入）；doc/product/README.md「iOS 端」一节已加链接
- next: 无

## T6 列出后续实现 spec
- status: done
- depends: T5
- evidence: doc/product/ios-app.md（「里程碑与后续 spec」一节）。清单：M1「iOS界面原型」已完成并归档（.vibeflow/specs/completed/2026-09-22-iOS界面原型/）；M2「iOS首版」正式 ios/ 工程 + 物价、词缀库、物品、设置四屏接真实数据 + 移植逻辑基准测试，另开 spec，主会话正在起草；M3「iOS扩展功能」技能、异界策略、补丁公告，M2 完成后开；M4「iOS内测分发」TestFlight 内测包与按需的 game.db 下载更新，等用户开通付费开发者账号；做装是否用 Swift 重写在 M2 完成后由用户拍板；「目录拆分」spec 的 T7 Windows 打包回归仍为待真机回归，与本清单无依赖
- next: 无
