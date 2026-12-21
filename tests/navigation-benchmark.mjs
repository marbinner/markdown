import { chromium } from 'playwright'
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(process.env.BENCH_URL || 'http://localhost:4173/markdown/')
  await page.waitForSelector('.live-block h2')
  // Seed only this throwaway browser context. Exercise the production picker,
  // including ranking, DOM updates and preview, independent of automation latency.
  await page.evaluate(async () => {
    const request = indexedDB.open('folio:' + location.pathname)
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const tx = db.transaction('notes', 'readwrite')
    for (let i = 0; i < 1000; i++) {
      const text = Array.from(
        { length: 50 },
        (_, j) =>
          'Entry ' +
          j +
          ' in paper ' +
          i +
          '. We study how an integral behaves under a change of variables and check its boundary conditions.' +
          (i % 10 === 0 && j === 28 ? ' Taylor series.' : ''),
      ).join('\n\n')
      tx.objectStore('notes').put({ path: 'Papers/Taylor ' + i + '.md', text, cursor: 0 })
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve
      tx.onabort = () => reject(tx.error)
    })
    db.close()
  })
  await page.reload()
  await page.waitForSelector('.cm-content:focus')
  const report = (label, samples) => {
    samples.sort((a, b) => a - b)
    console.log(label, '(ms)', {
      samples: samples.length,
      median: samples[Math.floor(samples.length / 2)],
      p95: samples[Math.floor(samples.length * 0.95)],
    })
  }
  const results = await page.evaluate(async () => {
    const open = [],
      search = [],
      results = [],
      change = []
    const tick = () => new Promise(requestAnimationFrame)
    const key = (key, ctrlKey = false) =>
      document.activeElement.dispatchEvent(
        new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true }),
      )
    for (let i = 0; i < 21; i++) {
      let start = performance.now()
      key('o', true)
      open.push(performance.now() - start)
      const input = document.querySelector('#picker input')
      for (const c of 'taylr ' + i) {
        await tick()
        input.value += c
        start = performance.now()
        input.dispatchEvent(new InputEvent('input', { bubbles: true }))
        search.push(performance.now() - start)
        const rows = document.querySelector('#results')
        if (rows.hasAttribute('aria-busy'))
          await new Promise((resolve) => {
            const observer = new MutationObserver(() => {
              if (!rows.hasAttribute('aria-busy')) {
                observer.disconnect()
                resolve()
              }
            })
            observer.observe(rows, { attributes: true, attributeFilter: ['aria-busy'] })
          })
        results.push(performance.now() - start)
      }
      start = performance.now()
      key('Enter')
      change.push(performance.now() - start)
      if (document.title !== 'Papers/Taylor ' + i + '.md')
        throw new Error('Wrong picker result: ' + document.title)
      await tick()
    }
    return { open, 'query input': search, 'results ready': results, change }
  })
  for (const [name, samples] of Object.entries(results)) report(name, samples)
} finally {
  await browser.close()
}
