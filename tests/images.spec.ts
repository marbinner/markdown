import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { connect, open, repository } from './github'

test.beforeEach(async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
})

async function write(page: Page, text: string) {
  await open(page, 'Images.md')
  await page.keyboard.type('i')
  await page.keyboard.insertText(text)
  await page.keyboard.press('Escape')
}

type Sample = { name?: string; type: string; width?: number; height?: number; text?: string }

/** Paste or drop files, as the browser would. Pictures are noise, which is hard to compress. */
async function send(page: Page, how: 'paste' | 'drop', samples: Sample[], over = '.cm-activeLine') {
  const target = page.locator(over).last()
  return target.evaluate(
    async (target, { how, samples }) => {
      const data = new DataTransfer()
      for (const { name = 'file', type, width = 0, height = 0, text } of samples) {
        let file: Blob = new Blob([text ?? ''], { type })
        if (width) {
          const canvas = new OffscreenCanvas(width, height)
          const context = canvas.getContext('2d')!
          const pixels = context.createImageData(width, height)
          for (let i = 0; i < pixels.data.length; i++) pixels.data[i] = (i * i * 7919) >> 8
          // The upper left corner is transparent.
          for (let y = 0; y < 40; y++) pixels.data.fill(0, y * width * 4, y * width * 4 + 160)
          context.putImageData(pixels, 0, 0)
          file = await canvas.convertToBlob({ type })
        }
        data.items.add(new File([file], name, { type }))
      }
      const { left, bottom } = target.getBoundingClientRect()
      const place = { clientX: left + 19, clientY: bottom - 8 }
      const options = { bubbles: true, cancelable: true }
      if (how === 'drop') {
        const over = new DragEvent('dragover', { ...options, ...place, dataTransfer: data })
        target.dispatchEvent(over)
        if (!over.defaultPrevented) throw new Error('The browser would open the file')
        while (target.closest('.cm-content') && !document.querySelector('.cm-dropCursor'))
          await new Promise(requestAnimationFrame)
      }
      const event =
        how === 'paste'
          ? new ClipboardEvent('paste', { ...options, clipboardData: data })
          : new DragEvent('drop', { ...options, ...place, dataTransfer: data })
      target.dispatchEvent(event)
      return event.defaultPrevented
    },
    { how, samples },
  )
}

/** The Markdown of the note, which the labels hide. */
async function markdown(page: Page) {
  await page.evaluate(() => navigator.clipboard.writeText(''))
  await page.keyboard.press('Escape')
  await page.keyboard.type('ggVG')
  await page.keyboard.press('Control+c')
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).not.toBe('')
  return (await page.evaluate(() => navigator.clipboard.readText())).trimEnd()
}

const saved = (page: Page, text: string) =>
  page.evaluate(async (text) => {
    const [, type, data] = /data:image\/(\w+);base64,([^)]+)/.exec(text)!
    const img = new Image()
    img.src = `data:image/${type};base64,${data}`
    await img.decode()
    const canvas = new OffscreenCanvas(img.width, img.height)
    const context = canvas.getContext('2d')!
    context.drawImage(img, 0, 0)
    const [, , , corner] = context.getImageData(5, 5, 1, 1).data
    return { type, width: img.width, height: img.height, corner, length: data.length }
  }, text)

const label = '.cm-image-data'
const dot =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const image = `data:image/png;base64,${dot}`

test('dropped images land where they are dropped, also several at once', async ({ page }) => {
  await write(page, 'First\n\nSecond\n\nLast')
  const files = [
    { type: 'image/png', width: 60, height: 50 },
    { type: 'image/webp', width: 50, height: 60 },
  ]
  // On rendered text, too.
  const second = '.rendered-block:has-text("Second")'
  expect(await send(page, 'drop', files, second)).toBe(true)
  await expect(page.locator(label)).toHaveText([/^PNG, \d+ KB$/, /^WebP, \d+ KB$/])
  await expect(page.locator('.cm-dropCursor')).toHaveCount(0)
  await expect(page.locator('.cm-content')).toBeFocused()
  const text = await markdown(page)
  expect(text).toMatch(
    /^First\n\n!\[Image\]\(data:image\/png;base64,[\w+/=]+\)\n\n!\[Image\]\(data:image\/webp;base64,[\w+/=]+\)Second\n\nLast$/,
  )
  await page.keyboard.type('u')
  await expect(page.locator(label)).toHaveCount(0)
})

test('an image dropped on the line numbers lands beside them', async ({ page }) => {
  await write(page, 'First\n\nLast')
  await expect(page.locator('.rendered-block')).toHaveText('First')
  const number = '.cm-lineNumbers .cm-gutterElement:has-text("2")'
  expect(await send(page, 'drop', [{ type: 'image/png', width: 60, height: 50 }], number)).toBe(true)
  await expect(page.locator(label)).toHaveCount(1)
  expect(await markdown(page)).toMatch(/^!\[Image\]\([^)]+\)First\n\nLast$/)
})

test('a file that is not an image gets a hint, and text is left to the editor', async ({ page }) => {
  await write(page, 'Text')
  expect(await send(page, 'drop', [{ name: 'a.pdf', type: 'application/pdf', text: '%PDF' }])).toBe(true)
  await expect(page.locator('#toast')).toHaveText('Drop an image or a Markdown file here.')
  await expect(page.locator('.cm-content')).toHaveText('Text')
  await send(page, 'drop', [{ name: 'a.txt', type: 'text/plain', text: 'More ' }])
  await expect(page.locator('.cm-content')).toHaveText('More Text')
})

test('large images are saved smaller, and keep their transparency', async ({ page }) => {
  await write(page, 'Photo: ')
  await send(page, 'paste', [{ type: 'image/png', width: 2000, height: 500 }])
  await expect(page.locator(label)).toHaveText(/^WebP, /)
  const { corner, ...result } = await saved(page, await markdown(page))
  expect(result).toMatchObject({ type: 'webp', width: 1600, height: 400 })
  expect(corner).toBe(0)
})

test('small images, animations and unreadable images stay as they are', async ({ page }) => {
  await write(page, 'Images: ')
  await send(page, 'paste', [{ type: 'image/png', width: 80, height: 60 }])
  await expect(page.locator(label)).toHaveText(/^PNG/)
  await page.keyboard.type('cc')
  const gif = 'GIF89a' + 'x'.repeat(150_000)
  await send(page, 'paste', [{ type: 'image/gif', text: gif }])
  await expect(page.locator(label)).toHaveText('GIF, 151 KB')
  expect(await markdown(page)).toBe(
    `![Image](data:image/gif;base64,${Buffer.from(gif).toString('base64')})`,
  )
  await page.keyboard.type('cc')
  await send(page, 'paste', [{ type: 'image/jpeg', text: 'y'.repeat(150_000) }])
  await expect(page.locator(label)).toHaveText('JPEG, 150 KB')
})

test('the original is kept when the browser cannot write a smaller one', async ({ page }) => {
  await write(page, 'Photo: ')
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.toBlob = (done) => done(null)
  })
  await send(page, 'paste', [{ type: 'image/png', width: 1700, height: 100 }])
  await expect(page.locator(label)).toHaveText(/^PNG/)
  expect(await saved(page, await markdown(page))).toMatchObject({ type: 'png', width: 1700 })
})

test('people can keep typing while an image is prepared', async ({ page }) => {
  await write(page, 'Before ')
  await page.keyboard.type('a')
  await page.evaluate(() => {
    const { decode } = HTMLImageElement.prototype
    HTMLImageElement.prototype.decode = async function () {
      await new Promise<void>((go) => Object.assign(window, { go }))
      return decode.call(this)
    }
  })
  await send(page, 'paste', [{ type: 'image/png', width: 60, height: 60 }])
  await page.waitForFunction(() => 'go' in window)
  await page.keyboard.type(' after')
  await page.evaluate(() => (window as unknown as { go(): void }).go())
  await expect(page.locator(label)).toHaveCount(1)
  await page.keyboard.type(' that')
  expect(await markdown(page)).toMatch(/^Before !\[Image\]\([^)]+\) after that$/)
})

test('image data shows as a label that Vim treats as one character', async ({ page }) => {
  const source = `A ![Plot](${image}) here`
  await write(page, source)
  const line = page.locator('.cm-activeLine')
  await expect(line).toHaveText('A ![Plot](PNG, 1 KB) here')
  const column = (column: number) => expect(page.locator('#position')).toHaveText(`Ln 1, Col ${column}`)
  const start = source.indexOf('data:') + 1
  const end = start + image.length
  await page.keyboard.type('0f(l')
  await column(start)
  await expect(page.locator('.cm-on-image')).toHaveCount(1)
  await page.keyboard.type('l')
  await column(end)
  await expect(page.locator('.cm-on-image')).toHaveCount(0)
  await page.keyboard.type('h')
  await column(start)
  await page.keyboard.type('h')
  await column(start - 1)
  await page.keyboard.type('w')
  await column(start)
  await page.keyboard.type('w')
  await column(end)
  await page.keyboard.type('b')
  await column(start)
  // Visual mode steps over it in both directions.
  await page.keyboard.type('hvll')
  await column(end)
  await page.keyboard.type('hhh')
  await column(start - 2)
  await page.keyboard.press('Escape')
  // One key deletes it, and puts it back.
  await page.keyboard.type('0f(lx')
  await expect(line).toHaveText('A ![Plot]() here')
  await page.keyboard.type('hp')
  await expect(line).toHaveText('A ![Plot](PNG, 1 KB) here')
  expect(await markdown(page)).toBe(source)
  await page.keyboard.type('0f)i')
  await page.keyboard.press('Backspace')
  await expect(line).toHaveText('A ![Plot]() here')
  await page.keyboard.press('Escape')
  await page.keyboard.type('u')
  // An edit of single letters leaves the data alone.
  await page.keyboard.type('0f(lrz')
  await page.keyboard.type(':%s/A/B/g')
  await page.keyboard.press('Enter')
  await expect(line).toHaveText('B ![Plot](PNG, 1 KB) here')
  expect(await markdown(page)).toBe(source.replace('A', 'B'))
})

test('changing the case of a line leaves its images alone', async ({ page }) => {
  await write(page, `A ![Plot](${image}) here ![B](${image})`)
  const line = page.locator('.cm-activeLine')
  await page.keyboard.type('gUU')
  await expect(line).toHaveText('A ![PLOT](PNG, 1 KB) HERE ![B](PNG, 1 KB)')
  await page.keyboard.type('0f(l~g~$')
  await expect(line).toHaveText('A ![PLOT](PNG, 1 KB) here ![b](PNG, 1 KB)')
  expect(await markdown(page)).toBe(`A ![PLOT](${image}) here ![b](${image})`)
  await page.keyboard.type('u')
  await expect(line).toHaveText('A ![PLOT](PNG, 1 KB) HERE ![B](PNG, 1 KB)')
})

test('an image that notes cannot show has no preview either', async ({ page }) => {
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg">${' '.repeat(99)}</svg>`)
  await write(page, `![Plot](data:image/svg+xml;base64,${svg.toString('base64')})`)
  await expect(page.locator(label)).toHaveText('SVG, 1 KB')
  await expect(page.locator('.image-preview')).toHaveCount(0)
})

test('a cursor that was saved inside the data starts at the image', async ({ page }) => {
  await write(page, `A ![Plot](${image}) here`)
  await expect(page.locator('#status')).toHaveText('Saved locally')
  // Earlier versions let the cursor into the data.
  await page.evaluate(async () => {
    const request = indexedDB.open('folio:/markdown/')
    const db = await new Promise<IDBDatabase>((done) => (request.onsuccess = () => done(request.result)))
    const notes = db.transaction('notes', 'readwrite').objectStore('notes')
    const note = notes.get('Images.md')
    await new Promise((done) => (note.onsuccess = done))
    const saved = notes.put({ ...note.result, cursor: 60 })
    await new Promise((done) => (saved.onsuccess = done))
    db.close()
  })
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(page.locator('#position')).toHaveText('Ln 1, Col 11')
  await page.keyboard.type('i')
  await page.keyboard.type('new.png or ')
  await expect(page.locator('.cm-activeLine')).toHaveText('A ![Plot](new.png or PNG, 1 KB) here')
})

test('a selected image looks selected', async ({ page }) => {
  await write(page, `A ![Plot](${image}) here`)
  await page.keyboard.type('0v$')
  // The selection is drawn below the text.
  await expect(page.locator(label)).toHaveCSS('background-color', /\/ 0\.\d+\)$|rgba\(.*, 0\.\d+\)$/)
})

test('the arrow keys step over the label without Vim', async ({ page }) => {
  await write(page, `![Plot](${image})`)
  await page.locator('#mode').click()
  await expect(page.locator('#mode')).toHaveText('TEXT')
  await page.keyboard.press('End')
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft')
  await expect(page.locator('#position')).toHaveText('Ln 1, Col 8')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('Control+c')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(image)
  await page.keyboard.press('Backspace')
  await expect(page.locator('.cm-activeLine')).toHaveText('![Plot]()')
})

test('a click on an image edits it, and the image stays in view at its size', async ({ page }) => {
  const plot = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 900
    canvas.height = 450
    canvas.getContext('2d')!.fillRect(0, 0, 900, 450)
    return canvas.toDataURL('image/png')
  })
  await write(page, `First\n\n![Plot|400](${plot})\n\nLast`)
  const rendered = page.locator('.rendered-block img')
  await expect(rendered).toHaveAttribute('alt', 'Plot')
  await expect(page.locator('.image-preview')).toHaveCount(0)
  const box = (await rendered.boundingBox())!
  expect(box).toMatchObject({ width: 400, height: 200 })
  await rendered.click({ position: { x: 300, y: 150 } })
  await expect(page.locator('#position')).toHaveText('Ln 3, Col 1')
  await expect(page.locator('.cm-activeLine')).toHaveText(/^!\[Plot\|400\]\(PNG, \d+ KB\)$/)
  const preview = page.locator('.image-preview img')
  await expect.poll(() => preview.boundingBox()).toMatchObject({ width: 400, height: 200, x: box.x })
  // One line of source is above it now.
  expect((await preview.boundingBox())!.y - box.y).toBeLessThan(45)
  // The width changes as it is typed, up to that of the column.
  await page.keyboard.type('f4r2')
  await expect.poll(async () => (await preview.boundingBox())!.width).toBe(200)
  await page.keyboard.type('i9')
  const column = (await page.locator('.image-preview').boundingBox())!.width
  await expect.poll(async () => (await preview.boundingBox())!.width).toBeCloseTo(column - 36, 0)
  await page.keyboard.press('Escape')
  await page.keyboard.type('gg')
  await expect(preview).toHaveCount(0)
  // The source layout has no pictures.
  await page.keyboard.type('jj')
  await expect(preview).toHaveCount(1)
  await page.keyboard.press('Space')
  await page.keyboard.type('vl')
  await expect(preview).toHaveCount(0)
  await expect(page.locator(label)).toHaveCount(1)
})

test('the width of an image is part of an exported page', async ({ page }) => {
  await write(page, `![Plot|40](${image})`)
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.type(':export html').then(() => page.keyboard.press('Enter')),
  ])
  expect(await readFile((await download.path())!, 'utf8')).toContain(
    `<img src="${image}" alt="Plot" width="40">`,
  )
})

test('the review of a conflict shows labels, too', async ({ page }) => {
  const text = `A\n\n![Plot](${image})`
  const github = repository({ 'Plot.md': text })
  await github.install(page)
  await connect(page)
  await open(page, 'Plot.md')
  await page.keyboard.type('ggA here')
  await page.keyboard.press('Escape')
  github.set('Plot.md', text.replace('A', 'A there'))
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Conflict')
  await page.locator('#status').click()
  await expect(page.locator('#versions .cm-image-data')).toHaveText(['PNG, 1 KB', 'PNG, 1 KB'])
})
