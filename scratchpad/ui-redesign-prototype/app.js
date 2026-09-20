/* 原型交互：导航、页头、区域渲染、评审工具条 */
const $ = (id) => document.getElementById(id)
const app = $('app')
const q = new URLSearchParams(location.search)
let view = q.get('view') || 'market'
let navManual = false
const val = (x) => (typeof x === 'function' ? x() : x)

function render() {
  const p = PAGES[view]
  const active = p.nav || view
  $('nav').innerHTML = NAV.map(([g, items]) => `<div class="nav-label">${g}</div>` + items.map(([k, t, n]) => `<button class="nav-item${k === active ? ' on' : ''}" data-v="${k}" title="${t}">${svg(k)}<span>${t}</span>${n ? `<span class="cnt">${n}</span>` : ''}</button>`).join('')).join('')
  $('navFoot').innerHTML = `<button class="nav-item${view === 'settings' ? ' on' : ''}" data-v="settings" title="设置">${svg('settings')}<span>设置</span></button><button class="nav-item fold" id="fold" title="收起 / 展开侧栏">${svg('fold')}</button>`
  const tabs = val(p.tabs), meta = val(p.meta)
  $('head').innerHTML = `<h1>${p.title}</h1>${tabs ? `<div class="tabs">${tabs.map((t, i) => `<button class="${i ? '' : 'on'}">${t}</button>`).join('')}</div>` : ''}${meta ? `<span class="meta">${meta}</span>` : ''}<div class="acts">${val(p.acts) || ''}</div>`
  $('body').className = 'page-body ' + val(p.tpl)
  $('body').innerHTML = p.body()
}

document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')
  if (act) { STATE[act.dataset.act.split(':')[0]] = act.dataset.act.split(':')[1]; render(); return }
  const nav = e.target.closest('[data-v]')
  if (nav) { view = nav.dataset.v; render(); return }
  if (e.target.closest('#fold') || e.target.id === 'bNav') { navManual = true; app.classList.toggle('nav-mini'); return }
  if (e.target.id === 'bGrid') { document.body.classList.toggle('show-grid'); e.target.classList.toggle('on'); return }
  if (e.target.dataset.size !== undefined) { setSize(e.target.dataset.size); return }
  /* 单选类部件：同组内切换选中态 */
  const one = e.target.closest('.tabs button, .seg button, .chips.one .chip, .tree-i, .rows.pick .row')
  if (one) { [...one.parentElement.children].forEach((c) => c.classList.toggle('on', c === one)); return }
  /* 多选类部件 */
  const many = e.target.closest('.chip, .tile.pick, .row.pick, .switch')
  if (many) many.classList.toggle('on')
})

function setSize(size) {
  const st = $('stage')
  if (size) { const [w, h] = size.split('x'); st.classList.add('fixed'); st.style.setProperty('--stage-w', w + 'px'); st.style.setProperty('--stage-h', h + 'px') } else st.classList.remove('fixed')
  document.querySelectorAll('[data-size]').forEach((b) => b.classList.toggle('on', b.dataset.size === size))
}
/* 窄窗口契约：宽度小于 1240 时右面板降一档、侧栏默认收成图标栏 */
new ResizeObserver(([e]) => {
  const w = Math.round(e.contentRect.width), narrow = w < 1240
  app.classList.toggle('narrow', narrow)
  if (!navManual) app.classList.toggle('nav-mini', narrow)
  $('sizeInfo').textContent = `${w} × ${Math.round(e.contentRect.height)}${narrow ? ' · 窄窗口' : ''}`
}).observe(app)

if (q.get('grid')) { document.body.classList.add('show-grid'); $('bGrid').classList.add('on') }
if (q.get('state')) q.get('state').split(',').forEach((kv) => { const [k, v] = kv.split(':'); STATE[k] = v })
setSize(q.get('size') || '')
render()
