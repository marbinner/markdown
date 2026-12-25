// Takes the pictures that a phone shows before it installs the app. Run it by
// hand once the editor looks different, with a preview of the build next to it:
// npx vite preview --port 4173 and then node scripts/screenshots.mjs
import { writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'

const address = process.env.PAGE ?? 'http://localhost:4173/markdown/'
const notes = {
  'Analysis/Spectral theorem.md': String.raw`# Spectral theorem

> [!theorem] Spectral theorem \label{thm:spectral}
> Let $A \in \R^{n \times n}$ be symmetric. Then there is an orthonormal basis of eigenvectors, and
> $$
> A = \sum_{i=1}^{n} \lambda_i\, v_i v_i^{\top}.
> $$

## Why it is useful

Powers of $A$ become easy, since the $v_i$ are orthonormal:

$$
A^k = \sum_{i=1}^{n} \lambda_i^k\, v_i v_i^{\top}
$$

The largest eigenvalue also solves

$$
\lambda_{\max} = \max_{\|x\| = 1} x^{\top} A x.
$$

By Theorem \ref{thm:spectral}, the maximum is attained at an eigenvector.
`,
  'This week.md': `# This week

- [x] Hand in the exercise sheet
- [x] Buy a birthday card for Mum
- [ ] Read chapter 4 on compact operators
- [ ] Ask Lena about the study group

## Pancakes for Sunday

| For four people | How much |
| --------------- | -------- |
| Flour           | 250 g    |
| Milk            | 500 ml   |
| Eggs            | 3        |

Let the batter **rest for half an hour**. Blueberries go in last.

> A walk after lunch helps more than a third coffee.
`,
  'Analysis/Compact operators.md': '# Compact operators\n',
  'Garden.md': `# Garden

- [ ] Plant the tomatoes before the end of May
- [ ] Ask the neighbours for a ladder
- [ ] Prune the apple tree

## Along the fence

Something that **flowers late**, so that the bees have a reason to come back in September. Asters, maybe.

> The mint needs a pot of its own. It took over the whole bed last year.

## What worked

Watering **in the evening**, and less often. The beans on the south wall were ready two weeks earlier than the others.
`,
}
const pictures = [
  ['voice', 'Garden.md'],
  ['maths', 'Analysis/Spectral theorem.md'],
  ['week', 'This week.md'],
]

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const context = await browser.newContext({
  viewport: { width: 400, height: 800 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  serviceWorkers: 'block',
  permissions: ['microphone'],
})
await context.addInitScript(() => {
  // The microphone here only beeps. This looks like someone who talks.
  let tick = 0
  AnalyserNode.prototype.getFloatTimeDomainData = (samples) => {
    const word = Math.abs(Math.sin(++tick / 3) * Math.cos(tick / 7.3))
    samples.fill(Math.sin(tick / 23) < -0.8 ? 0.002 : 0.004 + 0.12 * word ** 2)
  }
  localStorage.setItem('folio:/markdown/recorded', '9')
  localStorage.setItem('folio:/markdown/install', '{"answered":true}')
})
const page = await context.newPage()
for (const [name, open] of pictures) {
  await page.goto(address)
  await page.locator('.cm-content').waitFor()
  await page.evaluate(
    ([notes, open]) =>
      new Promise((resolve) => {
        const opening = indexedDB.open('folio:' + new URL('.', location.href).pathname)
        opening.onsuccess = () => {
          const tx = opening.result.transaction(['notes', 'meta'], 'readwrite')
          tx.objectStore('notes').clear()
          for (const [path, text] of Object.entries(notes))
            tx.objectStore('notes').put({ path, text, cursor: text.length, dirty: true })
          tx.objectStore('meta').put([open], 'recent')
          tx.oncomplete = resolve
        }
      }),
    [notes, open],
  )
  await page.goto(address)
  await page.locator('.cm-content').waitFor()
  // Without the keys above the keyboard. The cursor is in the empty last line,
  // since the line with the cursor shows its Markdown.
  await page.locator('.cm-content').blur()
  await page.addStyleTag({ content: '.cm-activeLine { background: none !important }' })
  await page.waitForTimeout(1500)
  await page.locator('.cm-scroller').evaluate((scroller) => (scroller.scrollTop = 0))
  await page.waitForTimeout(500)
  if (name === 'voice') {
    await page.getByRole('button', { name: 'Record a voice message' }).tap()
    await page.waitForTimeout(12000)
  }
  const png = (await page.screenshot()).toString('base64')
  // WebP keeps small letters sharp in a small file.
  const webp = await page.evaluate(async (png) => {
    const picture = new Image()
    picture.src = 'data:image/png;base64,' + png
    await picture.decode()
    const canvas = document.createElement('canvas')
    canvas.width = picture.width
    canvas.height = picture.height
    canvas.getContext('2d').drawImage(picture, 0, 0)
    return canvas.toDataURL('image/webp', 0.86).split(',')[1]
  }, png)
  await writeFile(`public/app/${name}.webp`, Buffer.from(webp, 'base64'))
}
await browser.close()
