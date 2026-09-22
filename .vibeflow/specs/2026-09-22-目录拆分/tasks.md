# 任务：目录拆分

<!-- 每个任务四字段：status / depends / evidence / next
     status 取值：todo | doing | blocked | 待真机回归 | done
     evidence：磁盘上真实存在的测试输出、日志或截图路径，done 前置条件
     next：一句话下一步，供下次开会话续上 -->

## T1 记录搬迁前基线
- status: done
- depends:
- evidence: .vibeflow/specs/2026-09-22-目录拆分/evidence/baseline-before.log（154 文件 / 988 用例：979 通过、9 跳过）；check-data-before.log；hash-before.log
- next: 无

## T2 移动文件
- status: done
- depends: T1
- evidence: .vibeflow/specs/2026-09-22-目录拆分/evidence/layout.log（顶层与各目录内容符合验收 1、2；3072 个文件以重命名方式移动）
- next: 无

## T3 改运行时路径与打包配置
- status: done
- depends: T2
- evidence: .vibeflow/specs/2026-09-22-目录拆分/evidence/dist-mac.log（Pot.app 内有 Resources/shared/data 与 assets）；evidence/shot-dist-items.png（打包版物品页）
- next: 无

## T4 改管线、测试、工具与原型里的路径
- status: done
- depends: T2
- evidence: .vibeflow/specs/2026-09-22-目录拆分/evidence/grep-old-paths.log（旧路径残留 0 处）；evidence/check-build-after.log（check:data、build 通过）；evidence/hash-after.log（game.db、patches.json 哈希与搬迁前一致）
- next: 无

## T5 改命令与现行文档
- status: done
- depends: T2
- evidence: .vibeflow/specs/2026-09-22-目录拆分/evidence/grep-old-paths.log（现行文档无旧路径）；evidence/T6-unit.log、evidence/T6-e2e.log（按 config.json 新命令跑通）
- next: 无

## T6 验证：四条命令、截图、打包
- status: done
- depends: T3, T4, T5
- evidence: .vibeflow/specs/2026-09-22-目录拆分/evidence/T6-unit.log（154 文件 / 988 用例：979 通过、9 跳过，跳过列表与基线一致）；evidence/T6-e2e.log + T6-e2e-atlas.png；evidence/shot-prices.png、shot-items.png、shot-mods.png
- next: 无

## T7 Windows 打包回归
- status: 待真机回归
- depends: T6
- evidence:
- next: 在 Windows 机器上 `cd desktop && npm run dist:win`，启动后看物品页图标与数据；本机无法执行
