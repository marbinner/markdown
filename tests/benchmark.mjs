import { chromium } from 'playwright'

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(process.env.BENCH_URL || 'http://localhost:4173/markdown/')
  await page.waitForSelector('.cm-content')
  await page.waitForSelector('.live-block h2')
  const text =
    '# Draft\n' +
    Array.from(
      { length: 300 },
      (_, i) => String.raw`
## Computation ${i}

Differentiating with respect to $x$ gives the integrand below.

$$
\int_0^1 x^{${i}} \, dx = \frac{1}{${i + 1}}
$$
`,
    ).join('\n')
  const start = performance.now()
  await page
    .locator('#upload')
    .setInputFiles({ name: 'long.md', mimeType: 'text/markdown', buffer: Buffer.from(text) })
  await page.locator('.live-block h2').filter({ hasText: 'Computation 0' }).waitFor()
  await page.locator('.live-block .katex-display').first().waitFor()
  console.log(
    'Import 600 formulas and render visible blocks (ms):',
    Math.round(performance.now() - start),
  )
  await page.locator('.cm-content').focus()
  await page.keyboard.type('A')
  await page.evaluate(() => {
    window.metrics = []
    window.started = 0
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key.length === 1 && document.querySelector('#mode').textContent === 'INSERT')
          window.started = performance.now()
      },
      true,
    )
    const source = document.querySelector('.cm-content')
    new MutationObserver(() => {
      if (window.started) {
        window.metrics.push({ start: window.started, input: performance.now() - window.started })
        window.started = 0
      }
      const item = window.metrics.at(-1)
      if (item && !item.preview && source.querySelector('.live-block h1'))
        item.preview = performance.now() - item.start
    }).observe(source, { subtree: true, childList: true, characterData: true })
  })
  for (const c of 'abcdefghijklmnopqrstu') {
    await page.keyboard.type(c)
    await page.keyboard.press('Escape')
    await page.keyboard.type('j')
    await page.locator('.live-block h1').waitFor()
    await page.keyboard.type('kA')
  }
  const metrics = await page.evaluate(() => window.metrics)
  for (const key of ['input', 'preview']) {
    const sorted = metrics
      .map((m) => m[key])
      .filter(Number.isFinite)
      .sort((a, b) => a - b)
    console.log(key, '(ms)', {
      samples: sorted.length,
      median: sorted[Math.floor(sorted.length / 2)],
      p95: sorted[Math.floor(sorted.length * 0.95)],
    })
  }
} finally {
  await browser.close()
}
