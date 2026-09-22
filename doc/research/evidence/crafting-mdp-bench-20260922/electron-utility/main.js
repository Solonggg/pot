const { app, utilityProcess, BrowserWindow, session } = require('electron')
const path = require('path')
app.whenReady().then(async () => {
  const m0 = process.memoryUsage()
  console.log('main rss MB', (m0.rss/1048576).toFixed(1))
  const child = utilityProcess.fork(path.join(__dirname, 'child.js'), [], { serviceName: 'pot-solver' })
  child.on('message', (m) => {
    console.log('child', JSON.stringify(m))
    // 用 ps 看真实 RSS
    const { execSync } = require('child_process')
    console.log(execSync(`ps -o pid,rss,nice,command -p ${child.pid}`).toString())
    console.log('taskpolicy on child:', (()=>{ try { execSync(`taskpolicy -b -p ${child.pid}`); return 'ok' } catch(e){ return 'fail ' + e.message } })())
    console.log('crossOriginIsolated test next')
    const win = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, sandbox: false, nodeIntegration: false } })
    win.loadFile(path.join(__dirname, 'index.html'))
    win.webContents.on('console-message', (_e, _l, msg) => { console.log('renderer:', msg); if (msg.includes('done')) { child.kill(); app.quit() } })
  })
})
