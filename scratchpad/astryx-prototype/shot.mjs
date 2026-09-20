import { chromium } from 'playwright'
const PAGES = ['prices','craftsim','atlas','regex','l10n','langworkshop','fx','mods','skills','items','patches','settings']
const b = await chromium.launch()
for (const size of [[1440,900],[1120,720]]) {
  const p = await b.newPage({ viewport: { width: size[0], height: size[1] } })
  for (const name of PAGES) {
    await p.goto(`http://localhost:5178/?page=${name}`, { waitUntil: 'networkidle' })
    await p.waitForTimeout(300)
    await p.screenshot({ path: `shots/${name}-${size[0]}.png` })
  }
  await p.close()
}
await b.close()
console.log('done')
