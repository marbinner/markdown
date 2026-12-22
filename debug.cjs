const { chromium } = require('@playwright/test'); const { spawn } = require('child_process')
;(async () => {
  const srv = spawn('npx', ['vite','preview','--port','4421','--strictPort','--bypass-lock'], { stdio: 'ignore', detached: true }); await new Promise(r => setTimeout(r, 4000))
  const wide = Array.from({ length: 20 }, (_, i) => 'x_{' + i + '}').join(' + ')
  const measure = (page, sel) => page.locator(sel + ' .katex-display').evaluateAll(ds => ds.map(d => { const r = e => { const b = e.getBoundingClientRect(); return [b.left, b.right].map(x => +x.toFixed(1)) }; const all = s => [...d.querySelectorAll(s)].map(r); const st = getComputedStyle(d); return { display: r(d), katex: r(d.querySelector('.katex')), html: r(d.querySelector('.katex-html')), pad: getComputedStyle(d.querySelector('.katex-html')).padding, base: all('.katex-html > .katex-base'), tag: all('.katex-tag'), last: all('.katex-tag > *'), num: all('.katex-tag :is(.equation-number, .text)'), numSize: [...d.querySelectorAll('.katex-tag :is(.equation-number, .text)')].map(e => getComputedStyle(e).fontSize + ' ' + getComputedStyle(e).fontFamily), style: d.getAttribute('style'), size: st.fontSize } }))
  try {
    const b = await chromium.launch(); console.log(b.version())
    for (const wait of [0, 1500]) {
    const page = await b.newPage({ viewport: { width: 1400, height: 900 } })
    await page.goto('http://localhost:4421/markdown/'); await page.locator('.cm-content:focus').waitFor()
    const row = '\\begin{align} a &= ' + wide + ' \\end{align}'
    await page.locator('#upload').setInputFiles({ name: 'Math.md', mimeType: 'text/markdown', buffer: Buffer.from(`# Title\n\n$$\n${row}\n$$\n\n$$\\frac{${wide}}{2} \\tag{A long name}$$\n\nEnd`) })
    await page.waitForFunction(() => document.querySelectorAll('.live-block .katex-display').length === 2)
    await page.waitForTimeout(wait)
    await page.setViewportSize({ width: 643, height: 900 }); await page.evaluate(() => document.fonts.ready.then(() => dispatchEvent(new Event('beforeprint'))))
    console.log('SCREEN', JSON.stringify(await measure(page, 'body > article')))
    await page.emulateMedia({ media: 'print' })
    console.log('PRINT', JSON.stringify(await measure(page, 'body > article')))
    await page.waitForTimeout(500); console.log('LATER', JSON.stringify((await measure(page, 'body > article')).map(({ base, num }) => ({ base, num }))))
    console.log('fonts', await page.evaluate(() => [...document.fonts].filter(f => f.status !== 'unloaded').map(f => f.family + f.weight + f.style + f.status).join(' ')))
    }
    await b.close()
  } finally { process.kill(-srv.pid) }
})()
