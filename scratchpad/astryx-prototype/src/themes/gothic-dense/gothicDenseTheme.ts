// 紧凑版 gothic：扩展自官方 gothic，只覆盖密度、字体、主色、焦点等取值，gothic 原件不动（作者 wangjie）
// 目标口径是 Claude Desktop：正文 14、辅助 12、控件高 24/28/32、间距档整体收一档
import {defineTheme} from '@astryxdesign/core/theme';
import {defineSyntaxTheme} from '@astryxdesign/core/theme/syntax';
import {gothicTheme} from '../gothic/gothicTheme';

// 浅色配套（2026-09-16）：每个颜色 token 写成 [浅, 深] 二元组，深色一侧原样照抄 gothic，浅色是它的镜像——
// 冷灰蓝底 #F5F7F8、文字 #101314，分类色底色调浅一半、文字色不动；状态色比深色档略深一点，保证在白底上看得见。
// 由 <Theme mode="light|dark"> 切换，除颜色外一切取值两种模式相同
const gothicDenseSyntax = defineSyntaxTheme({
  name: 'gothic-dense',
  tokens: {
    keyword: ['#7a3fa0', '#c39adb'],
    string: ['#4f7a2a', '#a3c987'],
    comment: ['#8a9099', '#6b7079'],
    number: ['#9a6c00', '#dec074'],
    function: ['#3554a8', '#8aa1d8'],
    type: ['#7a3fa0', '#c39adb'],
    variable: ['#101314', '#E8F1F6'],
    operator: ['#5b6670', '#96A0AB'],
    constant: ['#a86c00', '#e6b85e'],
    tag: ['#b5424e', '#d97580'],
    attribute: ['#9a6c00', '#dec074'],
    property: ['#1f7a68', '#7cc5b3'],
    punctuation: ['#6b7480', '#7a8290'],
    background: ['#F0F2F4', '#101314'],
  },
});

export const gothicDenseTheme = defineTheme({
  name: 'gothic-dense',
  extends: gothicTheme,
  syntax: gothicDenseSyntax,
  // 字级基准 16 → 13，比例 1.25 → 1.2；生成后的几档再按整数像素校正
  // 字体定稿（2026-09-14 用户拍板）：系统字体栈，中文字体显式写进栈里，标题与正文同一栈；
  // Mac 得到 SF Pro + PingFang，Windows 得到 Segoe UI + 微软雅黑，两端观感不一致已接受。
  // 代码字体没有中文字形，注释里的中文回落到 PingFang / 雅黑，属可接受范围
  typography: {
    scale: {base: 14, ratio: 1.2},
    body: {family: '-apple-system', fallbacks: 'BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Segoe UI", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'},
    heading: {family: '-apple-system', fallbacks: 'BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Segoe UI", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'},
    code: {family: 'JetBrains Mono', fallbacks: '"SF Mono", Menlo, Consolas, "PingFang SC", "Microsoft YaHei", monospace'},
  },
  components: {
    // 按钮左右内距 10 → 8，与 Claude Desktop 一致；高度由 size 定
    // 内距 10 → 8 靠改按钮内的间距变量，不直接写 paddingInline：官方 icon-only 按钮写死 paddingInline 0 保持正方形，写属性会把它盖成 32×24
    button: {
      base: {'--spacing-3': '8px'},
      // 主按钮灰底（2026-09-14 用户拍板）：不用浅色胶囊，照 Claude Desktop 的 Create PR，靠位置与字重区分主次
      'variant:primary': {
        backgroundColor: 'var(--color-background-gray)',
        color: 'var(--color-text-primary)',
        fontWeight: 'var(--font-weight-semibold)',
      },
    },
    // 输入框焦点：2px 内描边 → 1px，颜色用次要文字色，等同 Claude Desktop 的"边框变亮一档"
    'text-input': {base: {':focus-within': {boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--color-text-secondary) 60%, transparent)'}}},
    'text-area': {base: {':focus-within': {boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--color-text-secondary) 60%, transparent)'}}},
    // 快捷键标签去掉 2px 键帽底边，照 Claude Desktop 用平的小芯片
    kbd: {base: {borderBottomWidth: '0px'}},
    // 无主色后 text-accent 等于文字主色，链接靠下划线区分（照 Claude Desktop）
    link: {base: {textDecoration: 'underline', textUnderlineOffset: '2px', textDecorationColor: 'color-mix(in srgb, currentColor 50%, transparent)'}},
    // 有序列表的序号位宽度写死 var(--spacing-4)，紧凑档 12px 放不下 14px 的"2."，只在 ol 内把这一档放回 16
    list: {'listStyle:decimal': {'--spacing-4': '16px'}},
    // 图标描边：heroicons outline 在 24 网格上是 1.5，缩到 16px 只剩 1px，配 13px 系统字显得细；统一提到 2（16px 下约 1.33px）
    icon: {base: {strokeWidth: '2'}},
    // 只盖 input 变体：ghost 变体（工具栏筛选器）官方本就不画焦点描边，盖到 base 会让它选完后一直带框
    selector: {'variant:input': {':focus-within': {boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--color-text-secondary) 60%, transparent)'}}},
    // 复选 / 单选 / 开关：官方尺寸是写死的像素，不走 --size-element-*，正文收到 14 后默认的 md 档（24 / 40×24）比字高一倍。
    // 复选 / 单选的 sm 与 md 一律钉到 16（表格选择列的插件写死 sm，盖 sm 才能跟表单一致），开关的 md 钉到官方 sm 的 32×20；
    // 页面不用逐个传 size；包住原生 input 的容器没有主题目标，在 foundation.css 的 app 层同步收
    'checkbox-indicator': {'size:sm': {width: '16px', height: '16px'}, 'size:md': {width: '16px', height: '16px'}},
    'checkbox-indicator-check': {'size:sm': {width: '10px', height: '10px'}, 'size:md': {width: '10px', height: '10px'}},
    'radio-indicator': {'size:sm': {width: '16px', height: '16px'}, 'size:md': {width: '16px', height: '16px'}},
    'radio-indicator-dot': {'size:sm': {width: '6px', height: '6px'}, 'size:md': {width: '6px', height: '6px'}},
    switch: {'size:md': {width: '32px', height: '20px', padding: 'var(--spacing-0-5)'}},
    // 开态滑钮的位移是按 40 宽轨道写死的 14px，轨道收到 32 后要改成 12，否则钮贴出内边距
    'switch-thumb': {
      'size:md': {width: '14px', height: '14px'},
      'size:md+checked': {width: '16px', height: '16px', transform: 'translateX(12px)'},
    },
  },
  tokens: {
    // 字级定稿（2026-09-14）：正文 14、辅助 12，与 Claude 官方 token 的 12/14/16/20 对齐
    '--font-size-xs': '0.625rem', // 10：只给徽章
    '--font-size-sm': '0.75rem', // 12：辅助文字、表头、元数据
    '--font-size-lg': '1rem', // 16：三级标题
    '--font-size-xl': '1.25rem', // 20：二级标题
    '--font-size-2xl': '1.5rem', // 24：页标题
    '--text-supporting-size': '0.75rem',
    // 标题映射（2026-09-14）：页标题 20 一页一处，区块标题 16；官方模板 H1 落在 24 档、H2 在 20 档会把界面撑到五种字号，
    // 这里把 heading-1 压到 xl、heading-2/3 压到 lg，行高按 4px 网格重定（20→28、16→24）
    '--text-heading-1-size': 'var(--font-size-xl)',
    '--text-heading-1-leading': '1.4',
    '--text-heading-2-size': 'var(--font-size-lg)',
    '--text-heading-2-leading': '1.5',
    '--text-heading-3-size': 'var(--font-size-lg)',
    '--text-heading-3-leading': '1.5',
    // 控件高：28/32/36 → 24/28/32
    '--size-element-sm': '24px',
    '--size-element-md': '28px',
    '--size-element-lg': '32px',
    // 间距档：3 档以上各收一级，紧的 0.5/1/1.5/2 不动，紧松对比仍在
    '--spacing-3': '10px',
    '--spacing-4': '12px',
    '--spacing-5': '16px',
    '--spacing-6': '20px',
    '--spacing-8': '24px',
    '--spacing-10': '32px',
    // 圆角：8/12/24 → 6/8/12
    '--radius-inner': '4px',
    '--radius-element': '6px',
    '--radius-container': '8px',
    '--radius-page': '12px',
    // 焦点环：2px 亮白外描边 + 3px 外扩 → 1px、不外扩、次要色；输入框的 2px 内描边靠 accent-muted 降到 8% 透明
    '--focus-outline-width': '1px',
    '--focus-outline-offset': '0px',
    '--focus-outline-color': 'color-mix(in srgb, var(--color-text-secondary) 60%, transparent)',
    '--color-accent-muted': ['#10131414', '#E8F1F614'],
    // 无主色（2026-09-14 用户拍板）：gothic 的 accent 本就是近白，这里把残余的蓝白调统一到文字主色，链接与选中态不再带色相
    '--color-accent': 'var(--color-text-primary)',
    '--color-text-accent': 'var(--color-text-primary)',
    '--color-icon-accent': 'var(--color-text-primary)',

    // ---- 浅色配套：[浅, 深]，深色一侧与 gothic 原件逐字相同 ----
    // 核心
    '--color-neutral': ['#1013141A', '#E8F1F61A'],
    '--color-background-surface': ['#F5F7F8', '#101314'],
    '--color-background-body': ['#F5F7F8', '#101314'],
    '--color-overlay': ['#10131466', '#101314CC'],
    '--color-overlay-hover': ['#1013140A', '#E8F1F60D'],
    '--color-overlay-pressed': ['#10131414', '#E8F1F61A'],
    '--color-background-muted': ['#E8ECEE', '#24292D'],
    // 文字与图标
    '--color-text-primary': ['#101314', '#E8F1F6'],
    '--color-text-secondary': ['#5B6670', '#96A0AB'],
    '--color-text-disabled': ['#A6AFB7', '#495056'],
    '--color-on-accent': ['#F5F7F8', '#101314'],
    '--color-icon-primary': ['#101314', '#E8F1F6'],
    '--color-icon-secondary': ['#5B6670', '#96A0AB'],
    '--color-icon-disabled': ['#A6AFB7', '#495056'],
    // 面
    '--color-background-card': ['#FFFFFF', '#1a1d20'],
    '--color-background-popover': ['#FFFFFF', '#24292D'],
    '--color-background-inverted': ['#101314', '#E8F1F6'],
    // 状态：仍是"浅底配深字"的用法，浅色档取略深的粉彩，白底上才看得见
    '--color-success': ['#9DB884', '#b3c79a'],
    '--color-success-muted': ['#D9E3CC', '#b3c79a'],
    '--color-error': ['#D39A95', '#c6a6a2'],
    '--color-error-muted': ['#E9D2CF', '#c6a6a2'],
    '--color-warning': ['#CFBB7C', '#d3c490'],
    '--color-warning-muted': ['#EBE2C2', '#d3c490'],
    // 边与效果
    '--color-border': ['#1013141A', '#E8F1F61A'],
    '--color-border-emphasized': ['#C3CAD0', '#495056'],
    '--color-skeleton': ['#DDE2E6', '#495056'],
    '--color-shadow': ['#0000001F', '#0000004D'],
    '--color-tint-hover': ['black', 'white'],
    '--shadow-low': ['0 1px 2px #0000000F, 0 2px 6px #00000014', '0 2px 4px #00000033, 0 4px 8px #00000040'],
    '--shadow-med': ['0 1px 2px #0000000F, 0 4px 10px #00000014', '0 2px 4px #00000033, 0 4px 12px #00000040'],
    '--shadow-high': ['0 2px 4px #00000014, 0 10px 20px #0000001A', '0 4px 6px #00000040, 0 12px 24px #0000004D'],
    '--shadow-inset-hover': ['inset 0px 0px 0px 1px #5B667030', 'inset 0px 0px 0px 1px #96A0AB30'],
    '--shadow-inset-selected': ['inset 0px 0px 0px 2px #5B667050', 'inset 0px 0px 0px 2px #96A0AB50'],
    // 分类色：底色调浅一半、边框随底色，图标与文字色不动（深色档本就是深字）；gray 反过来，浅灰底配深字
    '--color-background-blue': ['#D1DAEA', '#a3b5d6'],
    '--color-border-blue': ['#B6C2DA', '#8696b8'],
    '--color-background-cyan': ['#D1E0E7', '#a3c2cf'],
    '--color-border-cyan': ['#C3D5DD', '#86a4b1'],
    '--color-background-gray': ['#E1E5E8', '#3d4248'],
    '--color-border-gray': ['#C3CAD0', '#5d646b'],
    '--color-icon-gray': ['#101314', '#E8F1F6'],
    '--color-text-gray': ['#101314', '#E8F1F6'],
    '--color-background-green': ['#D9E3CC', '#b3c79a'],
    '--color-border-green': ['#CBD8B8', '#96a880'],
    '--color-background-orange': ['#E9DCCC', '#d3b89a'],
    '--color-border-orange': ['#DBC9B3', '#b6987d'],
    '--color-background-pink': ['#E3CCD5', '#c89aab'],
    '--color-border-pink': ['#D4B8C4', '#aa7d8e'],
    '--color-background-purple': ['#D8CDE1', '#b29bc4'],
    '--color-border-purple': ['#C9BBD4', '#947da6'],
    '--color-background-red': ['#E2D2D0', '#c6a6a2'],
    '--color-border-red': ['#D2BFBC', '#a48581'],
    '--color-background-teal': ['#D1E0DA', '#a3c2b6'],
    '--color-border-teal': ['#C2D4CC', '#86a499'],
    '--color-background-yellow': ['#E9E1C7', '#d3c490'],
    '--color-border-yellow': ['#DBD2B0', '#b6a775'],
  },
});
