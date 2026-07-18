# T1/T2 词缀游戏内标记实现记录

## 当前客户端路由

- [x] 从 `BaseItemTypes.InheritsFrom` 确认具体基底共享抽象 `.it`，废弃按 Id 猜文件的方案。
- [x] 加入 ItemClasses、ArmourTypes、BaseItemTypes tag 与 Mods SpawnWeight 解析。
- [x] 按装备类型、护甲子型、原父模板和实际可出现词缀池生成稳定路由。
- [x] 新增分类 `.it`，同时改写英文与繁中 BaseItemTypes 继承引用。

## 判阶与渲染

- [x] 支持 T1/T2 独立开关与 `·`/`··` 小点。
- [x] 复合词缀只标首 stat 行，多数值范围逐维判断。
- [x] 不同阶重叠范围用 N 维矩形裁剪。
- [x] 普通首饰生成 0～20 品质最终值规则，详情保留基础值规则。
- [x] 用 include + description 覆盖生成差异 CSD，将真实计划从约 7.55 GB 降至约 27.36 MiB。

## Sidecar 与事务

- [x] PatchPlan、TS sidecar、应用合并与进度统计支持 additions。
- [x] Rust loose/ggpk 写回支持新增 index 文件记录。
- [x] Rust 测试验证新增文件可按路径读取，ggpk 恢复后与原容器字节一致。
- [x] 发布版 `resources/bin/pot-bundle.exe` 已重建并与 release 产物哈希一致。

## 验收

- [x] TypeScript 类型检查通过。
- [x] T1/T2、CSD、路由、计划与 gamefiles 相关测试通过。
- [x] 当前客户端备份基线只读验收通过：裹手、胸甲、细杖、戒指火抗、闪电品质与继承闭环均有断言。
- [x] 使用应用自身事务流程在本机 Steam 客户端重打成功，并从生效 index 反向提取分类 `.it`/CSD，确认新增路径与 `·`/`··` 规则可读。
- [x] 真实计划大小设置 64 MiB 回归上限。
- [ ] 最终游戏进程内视觉截图由实际应用后人工确认小点的字号与垂直居中观感。
