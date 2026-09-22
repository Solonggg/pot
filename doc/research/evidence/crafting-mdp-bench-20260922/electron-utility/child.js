const m = process.memoryUsage()
const sab = new SharedArrayBuffer(8)
process.parentPort.postMessage({ rss: +(m.rss/1048576).toFixed(1), heap: +(m.heapUsed/1048576).toFixed(1), sab: !!sab, node: process.versions.node, wasmSimd: (()=>{ try { return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11])) } catch(e){ return String(e) } })() })
setInterval(()=>{}, 1000)
