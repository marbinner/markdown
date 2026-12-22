const { chromium } = require('@playwright/test'); const { spawn } = require('child_process')
;(async () => {
  const srv = spawn('npx', ['vite','preview','--port','4421','--strictPort','--bypass-lock'], { stdio: 'ignore', detached: true }); await new Promise(r => setTimeout(r, 4000))
  const wide = Array.from({ length: 30 }, (_, i) => 'x_{' + i + '}').join(' + ')
  try { const b = await chromium.launch(); console.log('V', b.version()); const page = await b.newPage({ viewport: { width: 1400, height: 900 } })
    await page.goto('http://localhost:4421/markdown/'); await page.locator('.cm-content:focus').waitFor()
    await page.locator('#upload').setInputFiles({ name: 'Math.md', mimeType: 'text/markdown', buffer: Buffer.from(`# Title\n\n$$\n\\begin{align} a &= ${wide} \\end{align}\n$$\n\nEnd`) })
    await page.locator('.live-block .katex-display').waitFor(); await page.evaluate(() => document.fonts.ready.then(() => dispatchEvent(new Event('beforeprint')))); await page.emulateMedia({ media: 'print' })
    for (const rendering of ['auto', 'geometricPrecision']) for (const fit of [1, 0.8, 0.6, 0.5, 0.4, 0.3]) console.log('V', rendering, fit, JSON.stringify(await page.evaluate(([fit, rendering]) => { const d = document.querySelector('body > article .katex-display'); d.querySelector('.katex').style.textRendering = rendering; d.style.setProperty('--fit', fit); const w = (s) => { const e = d.querySelector(s); return e ? [+(e.getBoundingClientRect().width / fit).toFixed(2), getComputedStyle(e).fontSize, getComputedStyle(e).textRendering] : null }; return { base: w('.katex-base'), x: w('.katex-base .mord.mathnormal'), sub: w('.katex-base .msupsub .mord .mord') ?? w('.katex-base .msupsub'), bin: w('.katex-base .mbin'), space: w('.katex-base .mspace') } }, [fit, rendering])))
    await b.close()
  } finally { process.kill(-srv.pid) }
})()
