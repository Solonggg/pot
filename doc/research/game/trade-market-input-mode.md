# 手柄模式下交易市集使用键鼠布局

作者：wangjie

日期：2026-09-26

## 结论

通过改游戏数据文件做不到，Pot 不做这个功能。

## 依据

- 市集的两套布局（键鼠：可折叠的过滤区；手柄：一列大按钮）没有对应的 `.ui` 布局文件。
  - `metadata/ui/` 下只有角色面板、HUD、死亡画面等少数面板有 `_console` 版本。
  - `uisettings.console.xml` 只覆盖字体与尺寸。
  - 市集布局由引擎内部代码决定。
- 布局跟随全局输入模式。输入模式存在 `Documents/My Games/Path of Exile 2/poe2_production_Config.ini`：
  - `user_input_mode=gamepad`
  - `auto_input_method_switching`（对应游戏选项「自動偵測輸入法」）
  - `last_selected_KBM_input_mode`
- 游戏文案写明，输入模式只能在离开游戏后，于主菜单或选角画面更改（clientstrings `OptionsGameInputModeCannotChangeInGameText`）；「自動偵測輸入法」也只在这两个画面生效（`InputOptionsAutoChangeInputMethodDescription`）。
- 所以游戏内不能单独让市集改用键鼠布局，也不能中途切换输入模式。改客户端可执行文件超出 Pot 的边界，不做。

## 可行的替代

- 需要大量交易时，在选角画面把输入法切到键鼠，交易完再切回手柄。这是游戏官方支持的做法，但需要退回选角画面。
- 用官方网页交易站（trade2）在浏览器或 Pot 窗口里用鼠标搜索，交易站的「前往藏身处」等操作不依赖游戏内市集布局。
