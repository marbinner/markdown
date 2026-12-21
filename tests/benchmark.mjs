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
  async function measure(label) {
    await page.evaluate(() => {
      window.metrics = []
      window.started = 0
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
      console.log(label, key, '(ms)', {
        samples: sorted.length,
        median: sorted[Math.floor(sorted.length / 2)],
        p95: sorted[Math.floor(sorted.length * 0.95)],
      })
    }
  }
  await measure('editor')
  // Drive the real streaming adapter from a synthetic event stream. A
  // throwaway context and an intercepted endpoint keep this benchmark local.
  await page.evaluate(() => {
    const original = window.fetch
    window.fetch = async (input, init) => {
      if (!(input instanceof Request ? input.url : String(input)).startsWith('https://openrouter.ai/'))
        return original(input, init)
      let timer
      const stream = new ReadableStream({
        start(controller) {
          const send = (delta, finish_reason = null) => {
            const payload = {
              id: 'bench',
              object: 'chat.completion.chunk',
              model: 'bench',
              created: 1,
              choices: [{ index: 0, delta, finish_reason }],
            }
            controller.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(payload) + '\n\n'))
          }
          send({ role: 'assistant' })
          timer = setInterval(() => send({ content: ' One more step.' }), 15)
          window.finishStream = () => {
            clearInterval(timer)
            send({}, 'stop')
            controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'))
            controller.close()
          }
        },
        cancel() {
          clearInterval(timer)
        },
      })
      return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
    }
  })
  await page.keyboard.press('Control+k')
  await page.getByLabel('OpenRouter API key').fill('sk-or-v1-benchmark-only')
  await page.getByRole('button', { name: 'Use once' }).click()
  await page.waitForSelector('#chat-compose textarea:focus')
  await page.getByLabel('Message agent').fill('Mock streaming benchmark')
  await page.keyboard.press('Enter')
  await page.locator('#chat-stream').filter({ hasText: 'One more step' }).waitFor()
  await page.keyboard.press('Escape')
  await measure('streaming')
  await page.evaluate(() => window.finishStream())
} finally {
  await browser.close()
}
