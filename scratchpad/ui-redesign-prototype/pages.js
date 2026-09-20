/* 原型页面定义：每页 = 页头（标题 / 分页 / 概况 / 操作）+ 模板 + 若干区域 */
const ICON = {
  market: '<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4M11 8v6M8 11h6"/>',
  modifier: '<path d="M4 5h6a3 3 0 0 1 3 3v12a3 3 0 0 0-3-3H4zM20 5h-4a3 3 0 0 0-3 3v12a3 3 0 0 1 3-3h4z"/>',
  prices: '<path d="M3 17l5-5 4 3 6-7"/><path d="M21 8h-4M21 8v4M3 21h18"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  favorites: '<path d="m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2-5.6-3.1-5.6 3.1 1.2-6.2L3 9.5l6.3-.8z"/>',
  craftsim: '<path d="M14 3l7 7-4 4-7-7zM10 7 4 13v4h4l6-6"/><path d="m5 19 2 2"/>',
  atlas: '<path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z"/><path d="M3.5 9h17M3.5 15h17M12 3c2.5 2.5 2.5 15 0 18M12 3c-2.5 2.5-2.5 15 0 18"/>',
  regex: '<path d="M16 3v6m-2.6-4.5 5.2 3m0-3-5.2 3M5 17h.01M9 21h10"/><circle cx="6" cy="18" r="2.4"/>',
  l10n: '<path d="M4 5h7M7.5 3v2c0 4-1.8 7.5-4.5 9.5M5.5 9c1.4 2.6 3.8 4.6 6.5 5.5M13 19l4-9 4 9m-7-2.5h6"/>',
  langworkshop: '<path d="M12 20h9"/><path d="M16.4 3.6a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  fx: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><path d="M4 4 20 20"/>',
  mods: '<path d="M4 6h10M4 12h16M4 18h12"/><path d="M18 5l2 2-2 2"/>',
  skills: '<path d="M7 3h10l4 6-9 12L3 9z"/><path d="M3 9h18M7 3l5 6 5-6M12 9v12"/>',
  items: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  patches: '<path d="M6 3h9l3 3v15H6z"/><path d="M9 10h6M9 14h6M9 18h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  fold: '<path d="M4 4h16v16H4zM9 4v16M15 10l-2 2 2 2"/>'
}
const svg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor">${ICON[k]}</svg>`
const NAV = [
  ['交易', [['market', '市场搜索'], ['modifier', '市场汉化'], ['prices', '实时物价'], ['history', '搜索历史', 12], ['favorites', '我的收藏', 5]]],
  ['终局', [['craftsim', '模拟做装'], ['atlas', '异界策略'], ['regex', '正则工具']]],
  ['工具', [['l10n', '补丁工具'], ['langworkshop', '语言工坊'], ['fx', '特效屏蔽']]],
  ['数据库', [['mods', '词缀'], ['skills', '技能'], ['items', '物品'], ['patches', '补丁']]]
]
const STATE = { market: 'form' }

/* ---- 部件 ---- */
const overlay = `<div class="overlay">${'<i></i>'.repeat(12)}</div>`
const region = (cls, budget, bar, body, flush) =>
  `<section class="region ${cls}" data-budget="${budget}"><div class="region-bar">${bar}</div><div class="region-scroll${flush ? ' flush' : ''}">${body}</div>${cls.includes('rmain') ? overlay : ''}</section>`
const range = () => `<div class="range"><input class="input" placeholder="最小"><span>–</span><input class="input" placeholder="最大"></div>`
const field = (label, ctl, c = 'c6') => `<div class="field ${c}"><label title="${label}">${label}</label>${ctl}</div>`
const sec = (title, small, inner, right = '') => `<div class="sec"><div class="sec-h"><h3>${title}</h3><small>${small}</small><span class="sp"></span>${right}</div>${inner}</div>`
const chips = (list, on = 0, one = true) => `<div class="chips${one ? ' one' : ''}">${list.map((t, i) => `<button class="chip${i === on ? ' on' : ''}">${t}</button>`).join('')}</div>`
const seg = (list, on = 0) => `<div class="seg">${list.map((t, i) => `<button class="${i === on ? 'on' : ''}">${t}</button>`).join('')}</div>`
const ico = (hue) => `<span class="ico" style="${hue === undefined ? '' : `background:hsl(${hue} 45% 22%);border-color:hsl(${hue} 40% 32%)`}"></span>`
const tipSlot = `<div class="tip-slot">物品 tips 区域<br>沿用现有 poe-tooltip 样式，不在本次范围</div>`
const tree = (groups, on) => groups.map(([g, items]) => `<div class="tree-g">${g}</div>${items.map((t) => { const [n, c] = t.split(':'); return `<div class="tree-i${n === on ? ' on' : ''}">${n}<span class="m">${c}</span></div>` }).join('')}`).join('')
const BASES = [['单手武器', ['法杖:185', '单手锤:142', '权杖:96', '战矛:151']], ['双手武器', ['弓类:160', '长杖:171', '双手锤:139', '节杖:120', '战弩:158', '魔符:88']], ['饰品', ['项链:204', '戒指:190', '腰带:133']],
  ['护甲', ['手套 · 力:98', '手套 · 敏:97', '手套 · 智:99', '手套 · 力敏:96', '鞋子 · 力:101', '鞋子 · 敏:100', '护甲 · 力敏智:140', '头盔 · 力智:112']], ['副手', ['箭袋:84', '盾牌 · 力:90', '轻盾:76', '法器:118']],
  ['珠宝', ['红玉:62', '翡翠:64', '蓝玉:60', '失落的红玉:31']], ['药剂', ['生命药剂:40', '魔力药剂:40', '咒符:55']], ['遗物 / 石板 / 引路石', ['壶瓮遗物:22', '裂隙石板:35', '引路石 · 高阶:120']]]
const PREFIX = ['增加#%火焰伤害:8 阶:i81~i2', '增加#%冰冷伤害:8 阶:i81~i2', '增加#%闪电伤害:8 阶:i81~i2', '增加#%混沌伤害:8 阶:i81~i2', '增加#%法术物理伤害:8 阶:i81~i2', '获得等同于伤害#%的额外冰冷伤害:6 阶:i80~i5', '获得等同于伤害#%的额外火焰伤害:6 阶:i80~i5', '获得等同于伤害#%的额外闪电伤害:6 阶:i80~i5', '增加#%法术伤害:8 阶:i80~i1', '+#魔力上限:13 阶:i82~i1', '增加#%法术伤害，+#魔力上限:7 阶:i78~i2', '+#精魂:4 阶:i75~i16']
const SUFFIX = ['全部火焰法术技能等级#:5 阶:i81~i2', '全部冰冷法术技能等级#:5 阶:i81~i2', '全部闪电法术技能等级#:5 阶:i81~i2', '全部混沌法术技能等级#:5 阶:i81~i2', '全部物理法术技能等级#:5 阶:i81~i2', '增加#%施放速度:7 阶:i80~i1', '增加#%魔力回复率:6 阶:i79~i1', '增加#%法术暴击机率:6 阶:i76~i1', '增加#%法术暴击伤害加成:6 阶:i74~i8', '+#智慧:9 阶:i82~i1', '击中时获得#%伤害的生命偷取:3 阶:i60~i21', '增加#%冻结蓄积:5 阶:i75~i15']
const modCols = (pick, picked = []) => `<div class="g12">${[['前缀', 84, PREFIX, '#8888ff'], ['后缀', 101, SUFFIX, 'var(--gold-bright)']].map(([t, n, list, color]) =>
  `<div class="c6"><div class="sec-h"><h3 style="color:${color}">${t}</h3><small>${n}</small></div><div class="rows" style="border-top:0">${list.map((s) => { const [a, b, c] = s.split(':'); const on = picked.includes(a); return `<div class="row${pick ? ' pick' : ''}${on ? ' on' : ''}">${pick ? '<span class="check"></span>' : '<span class="m">▸</span>'}<span class="grow">${a}</span>${on ? '<span class="tag gold">T1</span>' : ''}<span class="m">${b}</span><span class="m">${c}</span></div>` }).join('')}</div></div>`).join('')}</div>`

const LISTINGS = [['凶兆之塔 凋零法杖', '+5 全部混沌法术技能等级 · 增加 118% 混沌伤害 · +164 魔力上限', '12 崇高石', '3 分钟前'], ['苦痛之歌 调谐法杖', '+4 全部冰冷法术技能等级 · 增加 97% 冰冷伤害 · 增加 31% 施放速度', '18 崇高石', '7 分钟前'], ['暴风之握 电流法杖', '+5 全部闪电法术技能等级 · 增加 109% 闪电伤害', '25 崇高石', '12 分钟前'], ['烬火之誓 煎熬法杖', '+3 全部火焰法术技能等级 · 获得等同于伤害 28% 的额外火焰伤害 · +22 精魂', '1 神圣石', '21 分钟前'],
  ['虚空低语 虹吸法杖', '增加 122% 法术伤害 · +189 魔力上限 · 增加 44% 魔力回复率', '1.2 神圣石', '34 分钟前'], ['群星之怒 始源法杖', '+5 全部物理法术技能等级 · 增加 88% 法术物理伤害', '1.5 神圣石', '41 分钟前'], ['亡语者 钙石法杖', '+4 全部混沌法术技能等级 · 增加 35% 施放速度 · 增加 71% 法术暴击机率', '2 神圣石', '1 小时前'], ['深渊回响 批判法杖', '+5 全部冰冷法术技能等级 · 增加 120% 冰冷伤害 · 增加 28% 冻结蓄积', '3 神圣石', '2 小时前']]
const listingRows = (extra) => `<div class="rows pick" style="border-top:0">${LISTINGS.map((r, i) => `<div class="row tall${i === 1 ? ' on' : ''}" style="padding-inline:var(--pad-main)">${ico()}<div class="two"><b style="color:#ffff77;font-weight:400">${r[0]}</b><p>${r[1]}</p></div><span style="color:var(--gold-bright)" class="mono">${r[2]}</span><span class="m" style="width:64px;text-align:right">${extra ? extra(i) : r[3]}</span></div>`).join('')}</div>`
const detailSide = (acts, extraSec) => region('side', '详情面板 · 480（窄窗 380）', `<h2>苦痛之歌 调谐法杖</h2><span class="sp"></span>${acts}`,
  `${tipSlot}<div style="height:var(--sp-5)"></div>${extraSec}`)
const sellerSec = sec('卖家', '', `<div class="rows" style="border-top:0"><div class="row"><span class="grow">帐号</span><span class="m">Wraeclast_Trader#4821</span></div><div class="row"><span class="grow">状态</span><span class="state ok">在线 · 即刻购买</span></div><div class="row"><span class="grow">上架</span><span class="m">7 分钟前</span></div></div>`)
const resultRegions = (bar) => region('rmain', '主区 · 填满 · 结果列表', bar, listingRows() + `<div style="padding:var(--sp-4) var(--pad-main)"><button class="btn" style="width:100%">载入更多（已载入 20 / 87）</button></div>`, true) +
  detailSide(`<button class="btn sm">收藏</button><button class="btn sm primary">购买</button>`, sellerSec)
const patchSide = region('side', '状态栏 · 320', `<h2>补丁状态</h2>`, `<div class="stack loose">
  <div class="stack"><span class="state">未应用</span><p class="warnline">尚未设置游戏安装目录，配置后即可应用补丁。</p><button class="btn sm" style="justify-self:start" data-v="settings">前往设置</button></div>
  <div><b>说明</b><p class="hint">补丁直接修改游戏文件；关闭的选项下次应用时自动移除。还原会恢复官方文件。</p></div></div>`)
const patchActs = `<button class="btn">还原官方文件</button><button class="btn primary">应用</button>`

const PAGES = {
  market: {
    title: '市场搜索', nav: 'market',
    meta: () => (STATE.market === 'form' ? '0 项条件已启用' : '3 项条件 · 共 87 条 · 已载入 20'),
    tpl: () => (STATE.market === 'form' ? 'tpl-split' : 'tpl-split l'),
    acts: () => (STATE.market === 'form'
      ? `<span class="kbd">Ctrl</span><span class="kbd">Enter</span><button class="btn">隐藏筛选</button><button class="btn">重置</button><button class="btn primary" data-act="market:results">搜索市场</button>`
      : `<button class="btn">收藏本次搜索</button><button class="btn primary" data-act="market:form">展开条件</button>`),
    body: () => (STATE.market === 'form'
      ? region('rmain n6', '主区 · 填满 · 12 列', '',
        `<div class="g12">
          ${field('物品名称', '<input class="input" placeholder="支持中文，如：猎首">', 'c4')}
          ${field('基底 / 宝石', '<input class="input" placeholder="支持中文，如：合成长弓">', 'c4')}
          ${field('卖家状态', '<div class="select">即刻购买</div>', 'c4')}
        </div>
        <div style="height:var(--sp-6)"></div>
        ${sec('物品类别与稀有度', '', `<div class="g12">
          ${field('道具分类', '<div class="select">任意</div>')}
          ${field('物品稀有度', chips(['一般', '魔法', '稀有', '传奇', '传奇(贴模)', '非传奇'], -1, false))}
          ${field('物品等级', range())}${field('道具品质', range())}</div>`)}
        ${sec('装备属性', '14 项', `<div class="g12">${['伤害', '每秒攻击速度', '暴击机率', '每秒伤害', '物理伤害', '元素伤害', '重新载入时间', '护甲', '闪避', '能量护盾', 'Runic Ward', '格挡', '精魂', '可增幅插槽'].map((l) => field(l, range())).join('')}</div>`)}
        ${sec('等级与属性需求', '', `<div class="g12">${['等级', '力量', '敏捷', '智慧'].map((l) => field(l, range())).join('')}</div>`)}
        ${sec('换界石与地图', '已折叠', '')}${sec('杂项', '已折叠', '')}
        ${sec('交易筛选', '', `<div class="g12">${field('卖家帐号', '<input class="input">')}${field('上架时间', '<div class="select">任何时间</div>')}${field('一口价', range())}${field('计价通货', '<div class="select">崇高石等价</div>')}</div>`)}`) +
        region('side', '右面板 · 380（窄窗 320）', `<h2>词缀条件组</h2><span class="hint">支持简中 / 繁中 / English</span>`,
          `<div class="card stack">
            <div class="hrow"><div class="select" style="width:120px">AND 全部</div><span class="hint">组内全部满足</span></div>
            <input class="input" placeholder="输入词缀，如：增加物理伤害 / inc">
            <div class="hrow"><div class="range" style="flex:1"><input class="input" placeholder="最小"><span>–</span><input class="input" placeholder="最大"></div><button class="btn sm">移除</button></div>
            <button class="btn sm" style="justify-self:start">+ 添加词缀</button>
          </div>
          <div style="height:var(--sp-4)"></div><button class="btn ghost" style="width:100%">+ 添加词缀组</button>`)
      : resultRegions(`<span class="hint">条件</span>${chips(['稀有 ×', '法杖 ×', '全部冰冷法术技能等级 ≥ 4 ×'], -1, false)}<span class="sp"></span>${seg(['价格升序', '价格降序', '最新上架'])}`))
  },
  results: {
    title: '搜索结果', nav: 'history', meta: '来自搜索历史 · 稀有 法杖 · 共 87 条', tpl: 'tpl-split l',
    acts: `<button class="btn" data-v="history">返回历史</button><button class="btn primary" data-v="market">带入市场搜索</button>`,
    body: () => resultRegions(seg(['价格升序', '价格降序', '最新上架']) + `<span class="sp"></span><span class="hint">仅显示在线卖家</span><span class="switch on"></span>`)
  },
  modifier: {
    title: '市场汉化', tabs: ['缺失 730', '已收录 3,058', '已校准 0', '冲突 0'], tpl: 'tpl-fill',
    acts: `<div class="stats"><span>内置词缀<b>poe2-2026-06-12</b></span><span>英文<b class="ok">3,788</b></span><span>繁中覆盖率<b class="warn">80.7%</b></span><span>我的校准<b>0</b></span></div>`,
    body: () => region('rmain', '主区 · 填满 · 表格出血到边', `<div class="select" style="width:140px">全部分类</div><input class="input" style="width:280px" placeholder="按英文或繁中过滤"><span class="hint">内置词缀只读，你的校准不会被应用升级覆盖</span><span class="sp"></span><button class="btn sm">上一页</button><span class="mono">1 / 15</span><button class="btn sm">下一页</button>`,
      `<table class="tbl"><thead><tr><th style="width:230px">词条 ID</th><th>英文原文</th><th style="width:26%">繁中校准</th><th style="width:20%">简中预览</th><th style="width:120px">状态</th></tr></thead><tbody>${[
        ['stat_3302775221', ['随机属性'], "+# maximum Rage if you've used a Skill that Requires Glory in the past 20 seconds"], ['stat_3910614548', ['随机属性'], "#% increased Attack and Cast Speed if you've summoned a Totem Recently"], ['stat_363924732', ['随机属性', '破裂', '亵渎'], '#% increased Explicit Speed Modifier magnitudes'],
        ['stat_1879206848', ['随机属性', '固性属性', '破裂', '增幅', '亵渎'], '#% increased effect of Fully Broken Armour'], ['stat_1615901249', ['随机属性', '已工艺', '亵渎'], 'Invocated skills have #% increased Maximum Energy'], ['stat_2639983772', ['随机属性'], '#% increased Totem Damage per Curse on you'],
        ['stat_4259875040', ['随机属性', '已工艺', '亵渎'], '#% increased Magnitude of Impales inflicted with Spells'], ['stat_2357996603', ['随机属性'], '#% increased Totem Duration'], ['stat_2416650879', ['随机属性', '破裂', '亵渎'], '#% increased Rage Cost Efficiency'], ['stat_2954116742', ['随机属性'], 'Allies in your Presence Regenerate #% of your Maximum Life per second']
      ].map((r) => `<tr class="h2"><td class="wrap"><span class="mono" style="color:var(--gold-dim)">${r[0]}</span><br>${r[1].map((t) => `<span class="tag">${t}</span>`).join(' ')}</td><td class="wrap mono">${r[2]}</td><td><input class="input" placeholder="输入繁中译文"></td><td class="hint">—</td><td><span class="hrow"><span class="state">未校准</span><button class="btn sm">保存</button></span></td></tr>`).join('')}</tbody></table>`, true)
  },
  prices: {
    title: '实时物价', tabs: ['通货', '暗金物品'], tpl: 'tpl-fill',
    acts: `<span class="state ok">3 分钟前更新 · poe2scout</span><button class="btn">立即同步</button>`,
    body: () => region('rmain', '主区 · 填满 · 表格出血到边', `<input class="input" style="width:240px" placeholder="搜索名称…">${chips(['全部', '通货', '碎片', '符文', '精华', '魂核', '探险', '仪式', '宝库钥匙', '裂隙', '深渊', '未切割宝石', '血脉辅助宝石', '谵妄', '穿越', '神像', '星耀矿石', '瓦尔'])}`,
      `<table class="tbl"><thead><tr><th>名称</th><th class="num">崇高石价</th><th class="num">神圣石价</th><th class="num">7 日变化</th><th class="num">成交量</th></tr></thead><tbody>${[
        ['神圣石', '412.5', '1', '+3.2%', '18,204'], ['镜子碎片', '9,860', '23.9', '-1.1%', '312'], ['崇高石', '1', '0.0024', '0%', '264,118'], ['混沌石', '0.18', '—', '+0.6%', '91,552'],
        ['完美珠宝匠石', '64', '0.155', '+12.4%', '2,037'], ['高阶珠宝匠石', '7.2', '0.017', '+2.0%', '9,914'], ['瓦尔宝珠', '1.9', '—', '-4.3%', '30,771'], ['剥离石', '5.4', '0.013', '+0.9%', '12,640'],
        ['破裂石', '88', '0.21', '+7.7%', '1,845'], ['工匠石', '0.06', '—', '0%', '44,300'], ['富豪石', '0.4', '—', '-0.5%', '71,208'], ['点金石', '0.02', '—', '0%', '25,116'],
        ['高阶富豪石', '3.1', '—', '+1.4%', '8,410'], ['完美富豪石', '41', '0.099', '+5.0%', '1,120'], ['高阶混沌石', '2.6', '—', '-2.2%', '6,730'], ['完美混沌石', '57', '0.138', '+9.1%', '904'],
        ['卡兰德的魔镜', '412,000', '998', '-0.3%', '4'], ['机会石', '0.9', '—', '+0.2%', '15,530'], ['玻璃弹珠', '0.03', '—', '0%', '9,002'], ['护甲片', '0.01', '—', '0%', '20,340']
      ].map((r, i) => `<tr><td>${ico(i * 37 % 360)}${r[0]}</td><td class="num">${r[1]}</td><td class="num">${r[2]}</td><td class="num ${r[3][0] === '+' ? 'up' : r[3][0] === '-' ? 'down' : ''}">${r[3]}</td><td class="num">${r[4]}</td></tr>`).join('')}</tbody></table>`, true)
  },
  history: {
    title: '搜索历史', meta: '12 条 · 最多保留 50 条', tpl: 'tpl-fill',
    acts: `<button class="btn">清空历史</button>`,
    body: () => region('rmain', '主区 · 混合内容封顶 960', '', `<div class="capped rows">${[
      ['稀有 法杖 · 全部冰冷法术技能等级 ≥ 4 · 增加施放速度', '今天 10:42 · Runes of Aldur · 87 条'], ['传奇 猎首 腰带', '今天 09:15 · Runes of Aldur · 214 条'], ['稀有 戒指 · 生命 ≥ 80 · 火焰抗性 ≥ 30 · 冰冷抗性 ≥ 30 · 闪电抗性 ≥ 30 · 一口价 ≤ 5 神圣石', '昨天 23:08 · Runes of Aldur · 31 条'],
      ['引路石 · 高阶 · 物品稀有度 ≥ 40%', '昨天 21:30 · Runes of Aldur · 1,204 条'], ['稀有 合成长弓 · 每秒伤害 ≥ 520 · 暴击机率 ≥ 7', '昨天 20:02 · Runes of Aldur · 12 条'], ['裂隙石板 · 裂痕增加怪物密度', '9 月 18 日 · Runes of Aldur · 96 条'],
      ['稀有 护甲 · 力敏智 · 精魂 ≥ 40', '9 月 18 日 · Runes of Aldur · 8 条'], ['未切割的技能宝石 · 等级 ≥ 19', '9 月 17 日 · Runes of Aldur · 540 条']
    ].map((r) => `<div class="row tall"><div class="two"><span>${r[0]}</span><p>${r[1]}</p></div><button class="btn sm" data-v="results">查看结果</button><button class="btn sm" data-v="market">带入搜索</button><button class="btn sm">删除</button></div>`).join('')}</div>`)
  },
  favorites: {
    title: '我的收藏', meta: '5 件物品', tpl: 'tpl-split l',
    body: () => region('rmain', '主区 · 填满 · 收藏列表', `<input class="input" style="width:240px" placeholder="搜索收藏…">${chips(['全部', '武器', '护甲', '饰品', '其他'])}`, listingRows((i) => ['今天', '今天', '昨天', '9/18', '9/15', '9/12', '9/10', '9/02'][i]), true) +
      detailSide(`<button class="btn sm">移除收藏</button><button class="btn sm primary" data-v="market">复制到搜索</button>`, sec('收藏信息', '', `<div class="rows" style="border-top:0"><div class="row"><span class="grow">收藏时价格</span><span class="m">18 崇高石</span></div><div class="row"><span class="grow">联盟</span><span class="m">Runes of Aldur</span></div><div class="row"><span class="grow">收藏时间</span><span class="m">今天 10:44</span></div></div>`))
  },
  craftsim: {
    title: '模拟做装', meta: '法杖 · 物品等级 82 · 已选 3 / 6', tpl: 'tpl-three',
    acts: `<button class="btn">清空目标</button><button class="btn primary">重新计算</button>`,
    body: () => region('side filter', '筛选栏 · 220（窄窗收起）', `<input class="input" placeholder="搜索基底…">`, tree(BASES, '法杖'), true) +
      region('rmain', '主区 · 填满 · 前后缀各 6 列', `<div class="select narrow-only" style="width:130px">基底：法杖</div><span class="hint">物品等级</span>${seg(['70', '75', '80', '81', '82'], 4)}<input class="input" style="width:64px" value="82"><input class="input" style="width:150px" placeholder="搜索词缀…"><span class="sp"></span>${chips(['只看已选'], -1, false)}`,
        modCols(true, ['增加#%冰冷伤害', '+#魔力上限', '全部冰冷法术技能等级#'])) +
      region('side', '右面板 · 380（窄窗 320）', `<h2>自动做装方案</h2><span class="sp"></span><span class="tag gold">期望花费最低</span>`,
        `<div class="stats" style="margin-bottom:var(--sp-4)"><span>期望花费<b>2.4 神圣石</b></span><span>成功率<b class="ok">91%</b></span><span>期望次数<b>137</b></span></div>
        <p class="hint">概率与花费为估算：官方未公开词缀权重，数值仅供相对参考。</p>
        ${sec('步骤', '4 个阶段', [['蜕变石 → 增幅石', '得到带 T1 冰冷伤害的魔法底', '×18', '0.2 神圣石', 35], ['富豪石', '升为稀有，补第 3 条词缀', '×1', '0.4 崇高石', 8], ['精华 · 冰冷', '保底补「全部冰冷法术技能等级」', '×6', '1.1 神圣石', 62], ['崇高石 + 预兆', '补齐魔力上限，失败则剥离重来', '×24', '1.1 神圣石', 80]]
          .map((r, i) => `<div class="stage-row"><span class="n">${i + 1}</span><b style="font-weight:400">${r[0]}</b><span class="mono" style="color:var(--gold-bright)">${r[3]}</span><p>${r[1]} · ${r[2]}</p><div class="bar"><i style="width:${r[4]}%"></i></div></div>`).join(''))}
        ${sec('禁用通货 / 预兆', '已禁用 2 项', chips(['破裂石', '完美珠宝匠石', '瓦尔宝珠', '剥离石', '高阶精华', '左旋预兆', '右旋预兆', '抹除预兆'], 0, false))}`)
  },
  atlas: {
    title: '异界策略', tabs: ['裂隙', '深渊', '祭坛', '迷雾', '混沌试炼', '探险', '神庙', '丝克玛试炼'], tpl: 'tpl-split',
    body: () => region('rmain', '主区 · 混合内容封顶 960', '', `<div class="capped">
      ${sec('裂隙', '0.5.x Return of the Ancients', `<p>堆裂隙密度与碎片产出，刷 Breach Splinter 合 Breachstone 打 Xesht，副产戒指项链。核心循环：石板保额外裂隙 + 密度 + 碎片量。</p><div style="height:var(--sp-3)"></div><div class="note">0.5 版本 Clasped Hand 掉落价值大跌，相关词缀与节点收益走低。</div>`)}
      ${sec('推荐组合', '2 套', [['毕业 · 裂隙密度', ['增加#%地图内稀有裂痕怪物的效用', '裂痕增加#%怪物密度', '增加#%地图内找到的物品稀有度'], '稳定裂隙额外稀有怪 + 裂隙怪效用 + 裂隙群量，叠通用稀有度前缀，密度流拉满合石。'], ['性价比 · 裂隙起步', ['增加#%地图内找到的物品稀有度'], '只保裂隙额外稀有怪 + 通用稀有度，便宜好合，前期起步够用。']]
        .map((r) => `<div class="card stack"><b>${r[0]}</b><div class="chips">${r[1].map((t) => `<span class="tag gold">${t}</span>`).join('')}</div><p class="hint">${r[2]}</p><div class="hrow"><button class="btn sm">套用到自定义</button><button class="btn sm">生成过滤正则</button><button class="btn sm primary" data-v="market">跳市场搜索</button></div></div>`).join(''))}
      ${sec('天赋关键节点', '社区整理 · 已折叠', '')}</div>`) +
      region('side', '右面板 · 380（窄窗 320）', `<h2>我的策略</h2><span class="sp"></span><button class="btn sm">新建</button>`,
        `<div class="stack"><input class="input" placeholder="策略名称，如：崇高刷量 / 通货碑牌"></div>
        ${sec('想要的词缀', '命中任一即高亮', `<div class="stack"><input class="input" placeholder="搜索地图 / 碑牌词缀"><div class="hrow"><input class="input" placeholder="自定义词缀文本"><button class="btn sm">添加</button></div><span class="hint">尚未添加</span></div>`)}
        ${sec('排除词缀', '命中则不高亮', `<div class="stack"><input class="input" placeholder="搜索要排除的词缀"><span class="hint">尚未添加</span></div>`)}
        ${sec('仓库过滤串', '', `<div class="stack">${field('客户端语言', '<div class="select">English 客户端</div>', '')}<div class="out">添加词缀后生成</div><div class="hrow"><span class="mono">0 / 250</span><span class="sp" style="flex:1"></span><button class="btn sm">保存策略</button><button class="btn sm primary">复制</button></div></div>`)}`)
  },
  regex: {
    title: '正则工具', tabs: ['通用词缀', '商店筛选', '换界石', '石板', '遗物', '收藏'], tpl: 'tpl-split',
    body: () => region('rmain', '主区 · 填满', '', `${sec('词缀条件组', '组与组之间是「且」；组内多个词缀是「或」；排除组命中即淘汰', `<div class="card stack"><div class="hrow"><span class="tag gold">包含组 1</span><span class="hint">任一命中</span><span class="sp" style="flex:1"></span><button class="btn sm">删除组</button></div>
        <div class="rows">${[['增加#%地图内找到的物品稀有度', '≥ 40'], ['增加#%怪物群规模', '≥ 20']].map((r) => `<div class="row"><span class="grow">${r[0]}</span><input class="input" style="width:72px" value="${r[1]}"><button class="btn sm">移除</button></div>`).join('')}</div>
        <input class="input" placeholder="搜索并添加词缀…"></div>
        <div class="card stack"><div class="hrow"><span class="tag" style="color:var(--danger);border-color:var(--danger)">排除组</span><span class="hint">命中即淘汰</span><span class="sp" style="flex:1"></span><button class="btn sm">删除组</button></div><div class="rows"><div class="row"><span class="grow">怪物反射#%元素伤害</span><button class="btn sm">移除</button></div></div></div>
        <div style="height:var(--sp-4)"></div><div class="hrow"><button class="btn sm">+ 包含组（且）</button><button class="btn sm">+ 排除组（非）</button></div>`)}
      ${sec('测试预览', '粘贴物品文本（游戏内 Ctrl+C），命中行按游戏内高亮效果显示', `<div class="out" style="min-height:140px">粘贴物品词缀文本测试匹配效果</div>`)}`) +
      region('side', '右面板 · 380（窄窗 320）', `<h2>游戏搜索串</h2>`, `<div class="stack"><span class="hint">语料语言：繁中客户端（在设置页「客户端语言」修改）</span><div class="out has">"稀有度.*([4-9]\\d|\\d{3})%|群規模.*([2-9]\\d)%" "!反射"</div>
        <div class="hrow"><span class="mono">58 / 250</span><span class="sp" style="flex:1"></span><button class="btn sm primary">复制</button></div></div>
        ${sec('收藏为公式', '', `<div class="hrow"><input class="input" placeholder="公式名称"><button class="btn sm">收藏</button></div>`)}
        ${sec('已收藏', '3 条 · 热键 Ctrl+Shift+F 速取', `<div class="rows" style="border-top:0">${['高稀有度引路石', '裂隙石板密度', '商店 +3 技能等级'].map((t) => `<div class="row"><span class="grow">${t}</span><button class="btn sm">复制</button></div>`).join('')}</div>`)}`)
  },
  l10n: {
    title: '补丁工具', meta: '各项独立生效，直接修改游戏文件', tpl: 'tpl-split s', acts: patchActs,
    body: () => region('rmain', '主区 · 表单封顶 640', '', `<div class="capped form">${sec('汉化', '', `<div class="rows" style="border-top:0">${[['简中化', '暂时停用', 0, 1], ['用户校准', '暂时停用；校准内容来自语言工坊', 0, 1], ['标记 T1 词缀', '数值染青并加 T¹ 角标', 1], ['标记 T2 词缀', '加 T² 角标', 0], ['显示物品物价', '在物品名称旁显示 poe2scout 价格', 1]]
        .map((r) => `<div class="row tall" style="padding-inline:0${r[3] ? ';opacity:.5' : ''}"><div class="two"><span>${r[0]}</span><p>${r[1]}</p></div><span class="switch${r[2] ? ' on' : ''}"></span></div>`).join('')}</div>`)}
      ${sec('画面', '', `<div class="rows" style="border-top:0">${[['小地图去迷雾', 1], ['异界地图去迷雾', 0]].map((r) => `<div class="row" style="padding-inline:0"><span class="grow">${r[0]}</span><span class="switch${r[1] ? ' on' : ''}"></span></div>`).join('')}<div class="row" style="padding-inline:0"><span class="grow">视距</span>${seg(['1×（默认）', '1.1×', '1.25×', '1.5×'])}</div></div>`)}</div>`) + patchSide
  },
  langworkshop: {
    title: '语言工坊', tabs: ['未翻译 42', '已校准 6'], tpl: 'tpl-fill',
    acts: `<div class="stats"><span>上次扫描<b>今天 09:30</b></span></div><button class="btn" data-v="l10n">去补丁工具页应用</button><button class="btn primary">扫描</button>`,
    body: () => region('rmain', '主区 · 填满 · 表格出血到边', `<input class="input" style="width:280px" placeholder="按英文或译文过滤"><span class="hint">校准仅存本地，需在补丁工具页开启「用户校准」并应用后进游戏生效</span><span class="sp"></span><button class="btn sm">上一页</button><span class="mono">1 / 3</span><button class="btn sm">下一页</button>`,
      `<table class="tbl"><thead><tr><th style="width:120px">类型</th><th>游戏内英文</th><th style="width:34%">我的译文</th><th style="width:120px">状态</th></tr></thead><tbody>${[['名词', 'Runic Ward'], ['名词', 'Clasped Hand'], ['词缀描述', 'Invocated skills have #% increased Maximum Energy'], ['词缀描述', '#% increased Rage Cost Efficiency'], ['名词', 'Verisium Anvil'], ['词缀描述', 'Allies in your Presence Regenerate #% of your Maximum Life per second'], ['名词', 'Breachstone'], ['词缀描述', '#% increased Totem Damage per Curse on you']]
        .map((r) => `<tr><td><span class="tag">${r[0]}</span></td><td class="mono">${r[1]}</td><td><input class="input" placeholder="输入译文"></td><td><span class="hrow"><span class="state">未校准</span><button class="btn sm">保存</button></span></td></tr>`).join('')}</tbody></table>`, true)
  },
  fx: {
    title: '特效屏蔽', meta: '显示 139 / 139 · 已选 4', tpl: 'tpl-split s', acts: patchActs,
    body: () => region('rmain', '主区 · 填满 · 技能网格', `<input class="input" style="width:240px" placeholder="搜索技能（中/繁/英）…">${chips(['全部', '收藏', '已选'])}<span class="sp"></span><button class="btn sm">全选</button><button class="btn sm">反选</button><button class="btn sm">清空</button>`,
      `<div class="tiles">${['爆灵术:4', '爆破箭', '奔踏', '鞭笞藤蔓', '冰川长枪', '冰川之刺:2', '冰风暴', '冰裂掌', '冰墙:2', '冰霜飞镖', '冰霜射击', '冰霜新星:3', '冰屑', '赤炼收割', '炽焰战吼', '磁性齐射', '弹幕:3', '刀刃之雨', '电光散射', '电弧:5', '电殛箭', '电流场', '电球', '电涌榴弹', '冻结齐射', '毒爆箭', '毒性领域', '锻造之锤', '法术节魔', '法术图腾', '风暴漩涡:2', '风雷钟', '高爆榴弹', '贯甲弹药', '寒冰弹:3', '寒冰之捷', '寒霜爆:2', '黑暗塑像', '横冲直撞:2', '轰雷弩箭', '幻影射手', '灰烬之捷']
        .map((t, i) => { const [n, c] = t.split(':'); return `<div class="tile pick${[1, 6, 11, 19].includes(i) ? ' on' : ''}"><span class="check"></span>${ico(i * 47 % 360)}<span class="grow">${n}</span>${c ? `<span class="m">×${c}</span>` : ''}<span class="m">☆</span></div>` }).join('')}</div>`) +
      region('side', '状态栏 · 320', `<h2>屏蔽维度</h2>`, `<p class="hint">作用于全部已勾选技能；点技能上的齿轮可单独自定义。</p><div style="height:var(--sp-3)"></div>
        <div class="rows">${[['粒子', '主体视觉特效（含风力扰动与贴花）', 1], ['轨迹', '投射物拖尾与轨迹', 1], ['灯光', '技能光源与打光', 1], ['屏幕震动', '施放与命中时的镜头震动', 1], ['特效包', '打击、充能等特效包', 1], ['声音', '技能音效（默认保留）', 0]]
          .map((r) => `<div class="row tall" style="padding-inline:0"><div class="two"><span>${r[0]}</span><p>${r[1]}</p></div><span class="switch${r[2] ? ' on' : ''}"></span></div>`).join('')}</div>
        ${sec('补丁状态', '', `<div class="stack"><span class="state">未应用</span><p class="warnline">尚未设置游戏安装目录，配置后即可应用补丁。</p><button class="btn sm" style="justify-self:start" data-v="settings">前往设置</button><p class="hint">还原仅撤销特效补丁，补丁工具页不受影响。</p></div>`)}`)
  },
  mods: {
    title: '词缀', meta: '法杖 · 185 条', tpl: 'tpl-filter',
    body: () => region('side filter', '筛选栏 · 220', `<input class="input" placeholder="搜索基底…">`, tree(BASES, '法杖'), true) +
      region('rmain', '主区 · 填满 · 前后缀各 6 列', `<input class="input" style="width:260px" placeholder="搜索词缀（中/繁/英）…"><span class="hint">物品等级</span><div class="range" style="width:150px"><input class="input" placeholder="最低"><span>–</span><input class="input" placeholder="最高"></div><span class="sp"></span><button class="btn sm">全部展开</button>`, modCols(false))
  },
  skills: {
    title: '技能', tabs: ['技能宝石', '辅助宝石', '血脉宝石', '元技能宝石'], meta: '显示 377 / 377', tpl: 'tpl-fill',
    body: () => region('rmain', '主区 · 填满 · 网格', `<input class="input" style="width:240px" placeholder="搜索技能（中/繁/英）…">${chips(['全部', '力量', '敏捷', '智慧', '精神', '其他'])}`,
      [['第 1 阶', ['轰动猛击', '七伤破', '震地', '爆破战矛', '毒爆箭', '回旋挥斩', '闪电箭矢', '逃脱射击', '退避三舍', '旋龙', '引雷针', '冰霜新星', '电球', '寒霜爆', '开掘', '烈焰之墙', '释出', '瘟疫', '冰川之刺', '冰凌座', '高爆榴弹', '贯甲弹药', '火山', '纠缠']],
        ['第 3 阶', ['炽焰战吼', '摧甲重击', '震波图腾', '重盾冲锋', '刺骨寒冰', '冻结齐射', '唤雷箭', '狙击', '闪电战矛', '藤缠箭', '斜掠', '终结弱者', '冰霜飞镖', '风暴漩涡', '画地为牢', '活动炸弹', '火球', '精华吸取']],
        ['第 4 阶', ['持久鏖战', '赤血之捷', '凋零姿态', '愤怒狂灵', '风舞者', '钢铁看守', '寒冰之捷', '灰烬之捷', '极地装甲', '荆刺之缚']]]
        .map(([t, list], gi) => sec(t, String(list.length), `<div class="tiles">${list.map((n, i) => `<div class="tile">${ico((gi * 90 + i * 29) % 360)}<span class="grow">${n}</span></div>`).join('')}</div>`)).join(''))
  },
  items: {
    title: '物品', tabs: ['武器', '副手', '护甲', '饰品', '药剂', '珠宝', '通货', '地图', '其他', '传奇'], meta: '显示 369 / 369', tpl: 'tpl-fill',
    body: () => region('rmain', '主区 · 填满 · 网格', `<input class="input" style="width:240px" placeholder="搜索物品（中/繁/英）…">${chips(['全部', '爪类 13', '匕首 14', '法杖 16', '单手剑 15', '单手斧 13', '单手锤 36', '权杖 13', '战矛 36', '连枷 13', '弓类 34', '长杖 17', '双手剑 13', '双手斧 13', '双手锤 40', '节杖 36', '战弩 34', '陷阱 13'])}`,
      [['爪类', ['粗制利爪', '绘彩利爪', '狼骨利爪', '分叉利爪', '护板利爪', '锋刃利爪', '弧形利爪', '钩齿利爪', '琉锋利爪', '鲨颚爪', '重装利爪', '洞穿利爪', '猛禽利爪']],
        ['匕首', ['玻璃利片', '虚空飞刃', '巫妪小刀', '朴实匕首', '剥皮刀', '月刃匕首', '雕纹小刀', '黑曜石匕首', '放血匕首', '拆信刀', '波刃小刀', '格挡匕首', '秘术短匕', '五指剑']],
        ['法杖', ['凋零法杖', '调谐法杖', '钙石法杖', '虹吸法杖', '易变法杖', '电流法杖', '刻薄法杖', '供奉法杖', '严寒法杖', '煎熬法杖', '批判法杖', '始源法杖', '符文师匠符文之叉', '符文之叉', '决斗法杖', '扭曲法杖']]]
        .map(([t, list]) => sec(t, String(list.length), `<div class="tiles">${list.map((n) => `<div class="tile">${ico()}<span class="grow">${n}</span></div>`).join('')}</div>`)).join(''))
  },
  patches: {
    title: '补丁', meta: '最新 0.5.2 Hotfix 2 · Jun 12', tpl: 'tpl-split',
    acts: `<button class="btn">查看官方原文</button><button class="btn">检查新补丁</button>`,
    body: () => region('rmain', '主区 · 正文封顶 960', seg(['译文', '原文', 'AI 翻译'], 1) + `<span class="sp"></span><span class="hint mono">Jun 12, 2026, 10:21 AM · Kieren_GGG</span>`,
      `<div class="article"><div class="kick">PATH OF EXILE 2 · 0.5.2</div><h2>0.5.2 Hotfix 2</h2><ul><li>Fixed an instance crash when entering the Loathsome Mire.</li><li>Fixed a bug where Runic Ward could fail to recharge after using a Waygate.</li><li>Fixed a client crash that could occur when opening the Atlas with certain Tablets socketed.</li></ul></div>`) +
      region('side', '右面板 · 380（窄窗 320）', `<h2>公告列表</h2>`, `<div class="rows pick" style="border-top:0">${[['0.5.2 Hotfix 2', '0.5.2', 'Jun 12'], ['0.5.2 Hotfix 1', '0.5.2', 'Jun 12'], ['0.5.2 Patch Notes', '0.5.2', 'Jun 12'], ['0.5.1 Hotfix 9', '0.5.1', 'Jun 10'], ['0.5.1 Hotfix 8', '0.5.1', 'Jun 9'], ['0.5.1 Hotfix 7', '0.5.1', 'Jun 9'], ['0.5.1 Hotfix 6', '0.5.1', 'Jun 8'], ['0.5.1 Hotfix 5', '0.5.1', 'Jun 8'], ['0.5.1 Hotfix 4', '0.5.1', 'Jun 6'], ['0.5.1 Hotfix 3', '0.5.1', 'Jun 6'], ['0.5.1 Hotfix 2', '0.5.1', 'Jun 5']]
        .map((r, i) => `<div class="row${i ? '' : ' on'}" style="padding-inline:var(--pad-side)"><span class="tag gold">${r[1]}</span><span class="grow" style="font-family:var(--font-display)">${r[0]}</span><span class="m">${r[2]}</span></div>`).join('')}</div>`, true)
  },
  settings: {
    title: '设置', tpl: 'tpl-split s',
    body: () => region('rmain', '主区 · 表单封顶 640 / 混合 960', '',
      `<div class="capped">${sec('游戏', '安装目录、默认联盟与客户端语言，供补丁工具与特效屏蔽使用', `<div class="stack capped form">
          <div class="field"><label>安装目录</label><div class="hrow"><input class="input" placeholder="D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2"><button class="btn">浏览…</button><button class="btn">自动识别</button></div></div>
          ${field('默认联盟', '<div class="select">Runes of Aldur</div>', '')}${field('客户端语言', '<div class="select">繁體中文</div>', '')}
          ${field('正则速取热键', '<input class="input" value="CommandOrControl+Shift+F">', '')}
          <p class="hint" style="padding-left:100px">全局热键呼出正则收藏速取浮层，点击即复制；清空即禁用。</p></div>`)}
        ${sec('官方网站登录', '可选', `<div class="row tall" style="padding:0;border:0"><div class="two"><span class="state">未登录</span><p>登录后解锁 weight 加权词缀逻辑与更高的市场请求配额，仅会话 cookie 存本地。</p></div><button class="btn">网页登录</button></div>`)}
        ${sec('数据同步', '手动触发各数据域同步', `<div class="rows" style="border-top:0">${[['联盟赛季', '官方 trade2 + poe2scout', '今天 09:12'], ['词缀', '官方 trade2', '今天 09:12'], ['做装数据', 'poe2db', '昨天 22:40'], ['技能 / 通货 / 暗金详情', 'poe2db', '昨天 22:41'], ['物品图鉴', 'poe2db', '尚未同步'], ['特效分类', 'poe2db', '尚未同步']]
          .map((r) => `<div class="row"><span class="grow">${r[0]}<span class="hint">　${r[1]}</span></span><span class="state${r[2] === '尚未同步' ? '' : ' ok'}">${r[2]}</span><button class="btn sm">同步</button></div>`).join('')}</div>`, `<button class="btn sm">全部同步</button>`)}</div>`) +
      region('side', '说明栏 · 320', `<h2>系统说明</h2>`, `<div class="stack loose">
        <div><b>数据来源</b><p class="hint">词缀、技能、通货等游戏数据来自 poe2db；实时物价来自 poe2scout；补丁公告与市场接口来自 pathofexile2.com 官方。</p></div>
        <div><b>免责声明</b><p class="hint">本工具与 Grinding Gear Games 无关，为非官方工具。</p></div></div>`)
  }
}
