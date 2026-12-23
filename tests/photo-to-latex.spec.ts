import { expect, test, type Page } from '@playwright/test'
import { ask, enterKey, model, modelsUrl, open, router, url } from './agentMock'
import { blind, give, holdImages, listModels, look, photo, place, seeing } from './photos'
import { put, text } from './typing'

const page1 = 'Let $f$ be continuous.\n\n$$\nf \\le \\max f\n$$'
const jobs = (page: Page) => page.locator('#photo-jobs')
const toast = (page: Page) => page.locator('#toast')
const dialog = (page: Page) => page.locator('#photo-to-text')
const button = (page: Page, name: string) => jobs(page).getByRole('button', { name })
const added = 'The text of the photo is in your note.'

/** An answer that comes when the test says so. */
function later() {
  let answer!: (text: string) => void
  const reply = new Promise<string>((resolve) => (answer = resolve))
  return { reply, answer }
}
async function run(page: Page, command: string) {
  await page.keyboard.press('Escape')
  await page.keyboard.type(':' + command)
  await page.keyboard.press('Enter')
}
async function useKey(page: Page) {
  await open(page)
  await enterKey(page)
  await page.keyboard.press('Control+k')
  await expect(page.locator('.cm-content')).toBeFocused()
}
/** Start with the cursor of the note. */
async function send(page: Page, name = 'IMG_1.jpg') {
  const file = await photo(page, name)
  await run(page, 'transcribe')
  await expect(dialog(page)).toBeVisible()
  await give(dialog(page), 'drop', file)
  await expect(dialog(page)).toHaveCount(0)
}

test('a photo becomes text at the cursor, as one edit', async ({ page }) => {
  const { requests, errors } = await router(page, ['```markdown\n' + page1 + '\n```'], true)
  await listModels(page, seeing)
  await useKey(page)
  await put(page, 'One‸.\n\nTwo.')

  // The palette knows it by many names.
  await page.keyboard.press('Control+p')
  await page.keyboard.type('scan handwriting')
  await expect(page.locator('#results [aria-selected="true"]')).toContainText('Photo to LaTeX')
  await page.keyboard.press('Enter')
  await expect(dialog(page)).toContainText(
    'It copies mistakes, too, and marks what it cannot read with [?].',
  )
  await expect(dialog(page)).toContainText('Images go to Plain, without location data.')
  const chosen = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Take or choose photos' }).click()
  await (await chosen).setFiles([await photo(page, 'a.jpg', 3000, 4000), await photo(page, 'b.jpg')])

  await expect(toast(page)).toContainText('The text of the 2 photos is in your note.')
  await expect(jobs(page)).toBeHidden()
  expect(await text(page)).toBe('One.\n\n' + page1 + '\n\nTwo.')
  await page.keyboard.press('Escape')
  await page.keyboard.type('u')
  await expect.poll(() => text(page)).toBe('One.\n\nTwo.')

  // Everything that left the browser, apart from the pictures.
  const [body] = requests
  const [system, sent] = body.messages
  const urls = (sent.content as { image_url?: { url: string } }[]).flatMap(
    ({ image_url }) => image_url?.url ?? [],
  )
  expect(body).toEqual({
    model,
    messages: [
      {
        role: 'system',
        content: expect.stringMatching(/^You transcribe photos[^]*\\R = \\mathbb\{R\}/),
      },
      {
        role: 'user',
        content: [
          ...urls.map((url) => ({ type: 'image_url', image_url: { url } })),
          { type: 'text', text: 'Transcribe these 2 pages.' },
        ],
      },
    ],
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: expect.any(Number),
    provider: { require_parameters: true },
  })
  expect(system.content).not.toContain('Gaussian')
  expect(urls).toHaveLength(2)
  expect(await look(page, urls[0])).toMatchObject({ width: 1536, height: 2048 })
  for (const url of urls) expect((await look(page, url)).bytes).not.toContain(place)
  expect((await photo(page)).buffer.toString('latin1')).toContain(place)

  // The chat has the photos, the change and what it cost.
  await open(page)
  await expect(page.locator('.chat-photo img')).toHaveCount(2)
  await expect(page.locator('.chat-photo')).toContainText('Text of 2 photos for ')
  await expect(page.locator('.chat-change')).toHaveCount(1)
  await expect(page.locator('#chat-usage')).toHaveText('120 tokens · $0.0004')
  expect(errors).toEqual([])
})

test('the text finds its place while someone types and opens other notes', async ({ page }) => {
  const first = later()
  const second = later()
  await router(page, [first.reply, second.reply])
  await listModels(page, seeing)
  await useKey(page)
  await run(page, 'e Lecture')
  await expect(page.locator('#filename')).toHaveText('Lecture.md')
  await put(page, 'One.\n\nTwo‸.\n\nThree.')
  await send(page)
  await expect(jobs(page)).toContainText('Reading the photo…')
  await put(page, '# Title\n\nOne.\n\nTwo, and more‸.\n\nThree.')
  await page.keyboard.type(' typed')
  first.answer(page1)
  await expect(toast(page)).toContainText(added)
  const before = '# Title\n\nOne.\n\nTwo, and more typed.\n\n'
  expect(await text(page)).toBe(before + page1 + '\n\nThree.')
  // The cursor stayed where the person writes.
  await page.keyboard.type('!')
  await expect.poll(() => text(page)).toContain('typed!.')

  await send(page)
  await expect(jobs(page)).toContainText('Reading the photo…')
  await run(page, 'e Other')
  await expect(page.locator('#filename')).toHaveText('Other.md')
  second.answer('$$\nx\n$$')
  await expect(jobs(page)).toBeHidden()
  expect(await text(page)).toBe('')
  await toast(page).getByRole('button', { name: 'Show' }).click()
  await expect(page.locator('#filename')).toHaveText('Lecture.md')
  const whole = await text(page)
  expect(whole).toContain('typed!.\n\n$$\nx\n$$\n\nLet $f$')
  await page.keyboard.press('Escape')
  await page.keyboard.type('u')
  await expect.poll(() => text(page)).toBe(whole.replace('$$\nx\n$$\n\n', ''))
})

test('photos can be dropped, however late the palette says that it closed', async ({ page }) => {
  await router(page, [page1])
  await listModels(page, seeing)
  await useKey(page)
  await put(page, 'One‸.')
  await page.keyboard.press('Control+p')
  await page.keyboard.type('scan handwriting')
  await page.keyboard.press('Enter')
  await expect(dialog(page)).toBeVisible()
  // Browsers tell a moment later, perhaps only once this dialog is open.
  await page.locator('dialog').dispatchEvent('close')
  await give(dialog(page), 'drop', await photo(page))
  await expect(toast(page)).toContainText(added)
  expect(await text(page)).toBe('One.\n\n' + page1)
})

test('a phrase never cuts the character or word under the cursor in half', async ({ page }) => {
  await router(page, ['$x$', '$y$'])
  await listModels(page, seeing)
  await useKey(page)
  await put(page, 'So ‸\u{1F600} holds.')
  await page.keyboard.press('Escape')
  // Escape goes one to the left in Vim.
  await page.keyboard.type('l')
  await send(page)
  await expect.poll(() => text(page)).toBe('So \u{1F600} $x$ holds.')
  await put(page, 'So ‸that holds.')
  await page.keyboard.press('Escape')
  await page.keyboard.type('l')
  await send(page)
  await expect.poll(() => text(page)).toBe('So that $y$ holds.')
})

test('stopping is quick, whatever the photo waits for', async ({ page }) => {
  await router(page, [])
  await page.unroute(modelsUrl)
  await page.route(modelsUrl, () => {})
  await useKey(page)
  await put(page, 'One‸.')
  await send(page)
  const stop = button(page, 'Stop')
  await expect(stop).toBeVisible()
  await stop.click()
  // Looking up the model gives up after five seconds.
  await expect(jobs(page)).toBeHidden({ timeout: 1500 })
  await expect(page.locator('.cm-content')).toBeFocused()
})

test('several photos do not have to fit into memory at once', async ({ page }) => {
  await router(page, [page1])
  await listModels(page, seeing)
  await useKey(page)
  await put(page, '‸')
  const all = [await photo(page, '1.jpg'), await photo(page, '2.jpg'), await photo(page, '3.jpg')]
  await run(page, 'transcribe')
  const held = await holdImages(page)
  await page.getByLabel('Keep the photo below the text').check()
  await give(dialog(page), 'drop', ...all)
  await expect.poll(held.most).toBe(1)
  await held.go()
  await expect(toast(page)).toContainText('is in your note.')
  expect((await text(page)).match(/!\[Photo\]/g)).toHaveLength(3)
  expect(await held.most()).toBe(1)
})

test('a file that the browser cannot read says so', async ({ page }) => {
  await router(page, [])
  await listModels(page, seeing)
  await useKey(page)
  await run(page, 'transcribe')
  await page.getByLabel('Keep the photo below the text').check()
  const broken = { name: 'scan.heic', mimeType: 'image/heic', buffer: Buffer.from('x') }
  await give(dialog(page), 'drop', broken)
  await expect(jobs(page)).toContainText('This browser cannot read scan.heic. Try a JPEG or PNG file.')
  await button(page, 'Close').click()
  await expect(jobs(page)).toBeHidden()
})

test('chat keeps what arrived before the connection broke', async ({ page }) => {
  await router(page, [])
  await listModels(page, seeing)
  await useKey(page)
  await put(page, 'One‸.')
  const half = { choices: [{ index: 0, delta: { content: 'Half of a page' }, finish_reason: null }] }
  const body = 'data: ' + JSON.stringify(half) + '\n\n'
  const headers = { 'Access-Control-Allow-Origin': '*' }
  await page.route(url, (route) => route.fulfill({ headers, contentType: 'text/event-stream', body }))
  await send(page)
  await expect(jobs(page)).toContainText(
    'Could not add the text of the photo. The answer broke off. Try again.',
  )
  expect(await text(page)).toBe('One.')
  await page.keyboard.press('Control+k')
  await page.locator('.chat-photo summary').click()
  await expect(page.locator('.chat-photo pre')).toHaveText('Half of a page')
})

test('stopping leaves the note alone, from the note and from chat', async ({ page }) => {
  const never = [later().reply, later().reply]
  const { requests } = await router(page, never)
  await listModels(page, seeing)
  await useKey(page)
  await put(page, 'One‸.')
  await send(page)
  await expect.poll(() => requests.length).toBe(1)
  await button(page, 'Stop').click()
  await expect(jobs(page)).toBeHidden()
  await expect(page.locator('.cm-content')).toBeFocused()

  await send(page)
  await expect.poll(() => requests.length).toBe(2)
  await page.keyboard.press('Control+k')
  await expect(page.locator('#chat-state')).toHaveText('Reading photo')
  await ask(page, 'Hello')
  await expect(page.locator('#chat-alert')).toHaveText('Wait until this is done, then send it again.')
  await expect(page.getByLabel('Message agent')).toHaveValue('Hello')
  await page.getByRole('button', { name: 'Stop agent' }).click()
  await expect(jobs(page)).toBeHidden()
  await expect(page.locator('#chat-progress')).toBeHidden()
  expect(await text(page)).toBe('One.')
})

test('without a key, a model or an answer the photo waits for another try', async ({ page }) => {
  const { requests } = await router(page, [page1])
  await listModels(page, blind)
  await put(page, '‸')
  await run(page, 'transcribe')
  await expect(dialog(page)).toContainText('Plain cannot read images.')
  await give(dialog(page), 'paste', await photo(page))
  await expect(jobs(page)).toContainText('Enter your OpenRouter key in chat, then try again.')
  await enterKey(page)
  await button(page, 'Try again').click()
  await expect(jobs(page)).toContainText('Choose a model that can, then try again.')
  await expect(page.getByRole('option')).toHaveText([/^Eyes/])
  await page.keyboard.press('Enter')
  await expect(page.locator('#chat-panel')).toBeHidden()
  expect(requests).toEqual([])

  const error = { message: 'No endpoints found that support image input', code: 404 }
  await page.route(url, (route) => route.fulfill({ status: 404, json: { error } }), { times: 1 })
  await button(page, 'Try again').click()
  await expect(jobs(page)).toContainText(
    'OpenRouter: No endpoints found that support image input (404). Choose a model for images',
  )
  expect(await text(page)).toBe('')
  await button(page, 'Try again').click()
  await expect(toast(page)).toContainText(added)
  await expect(jobs(page)).toBeHidden()
  expect(await text(page)).toBe(page1)
  expect(requests[0].model).toBe('demo/eyes')
})

test('the photo stays below the text only if someone asks for that', async ({ page }) => {
  await router(page, ['A phrase'])
  await listModels(page, seeing)
  // Only Chromium would let a test copy an image.
  const copy = (await photo(page, 'c.jpg', 300, 400)).buffer.toString('base64')
  await page.addInitScript((copy) => {
    const blob = async () => (await fetch('data:image/jpeg;base64,' + copy)).blob()
    const read = async () => [{ types: ['text/html', 'image/jpeg'], getType: blob }]
    Object.defineProperty(navigator, 'clipboard', { value: { read } })
  }, copy)
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await useKey(page)
  await put(page, 'One‸')
  await run(page, 'ocr')
  await page.getByLabel('Keep the photo below the text').check()
  await page.getByRole('button', { name: 'Use the copied image' }).click()
  await expect(toast(page)).toContainText(added)
  const note = await text(page)
  expect(note).toMatch(/^One\n\nA phrase\n\n!\[Photo\]\(data:image\/\w+;base64,[\w+/=]+\)$/)
  const [image] = /data:[^)]+/.exec(note)!
  expect((await look(page, image)).bytes).not.toContain(place)
})

test('a formula that does not render gets one repair, which has to be better', async ({ page }) => {
  const broken = '$\\foo$ and $\\frac{1}$ and [?], says [?].'
  const better = '$\\phi$ and $\\frac{1}$ and [?], says [?].'
  const { requests } = await router(page, [broken, better, broken, 'Sorry.'])
  await listModels(page, seeing)
  await useKey(page)
  await put(page, '‸')
  await send(page)
  await expect(toast(page)).toContainText(
    added + ' Check 2 places marked [?]. One formula does not render.',
  )
  expect(await text(page)).toBe(better)
  const repair = requests[1].messages.at(-1)!.content
  expect(repair).toContain('These formulas do not render:')
  expect(repair).toContain('Repair how these formulas are written, not what they say.')

  await put(page, '‸')
  await send(page)
  await expect(toast(page)).toContainText('2 formulas do not render.')
  expect(await text(page)).toBe(broken)
})

test('the reading view starts nothing, but does not hold up what was asked for', async ({ page }) => {
  const { reply, answer } = later()
  await router(page, [reply])
  await listModels(page, seeing)
  await useKey(page)
  await put(page, 'One‸.')
  await send(page)
  await expect(jobs(page)).toContainText('Reading the photo…')
  await page.keyboard.press('Control+Shift+E')
  await expect(page.locator('.cm-reading')).toBeVisible()
  answer(page1)
  await expect(toast(page)).toContainText(added)
  await expect(page.locator('.cm-reading')).toContainText('be continuous')
  await expect(page.locator('.cm-reading')).toBeVisible()

  await page.keyboard.press('Control+p')
  await page.keyboard.type('photo to latex')
  await page.keyboard.press('Enter')
  await expect(toast(page)).toHaveText('Go back to editing to change this note.')
  await expect(dialog(page)).toHaveCount(0)
  await page.keyboard.press('Control+Shift+E')
  expect(await text(page)).toBe('One.\n\n' + page1)
})

test('turning the plugin off stops it', async ({ page }) => {
  const { requests } = await router(page, [later().reply])
  await listModels(page, seeing)
  await useKey(page)
  await put(page, 'One‸.')
  await send(page)
  await expect.poll(() => requests.length).toBe(1)
  await run(page, 'plugins')
  await page.getByRole('checkbox', { name: 'Photo to LaTeX' }).uncheck()
  await expect(jobs(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('#agent-status')).toBeHidden()
  expect(await text(page)).toBe('One.')
})

test('the text waits in chat while its note is gone', async ({ page }) => {
  const { reply, answer } = later()
  const { requests } = await router(page, [reply])
  await listModels(page, seeing)
  await useKey(page)
  await run(page, 'e Lecture')
  await expect(page.locator('#filename')).toHaveText('Lecture.md')
  await put(page, 'One‸.')
  await send(page)
  await run(page, 'remove')
  await page.getByRole('button', { name: 'Delete note' }).click()
  await expect(page.locator('#filename')).not.toHaveText('Lecture.md')
  answer(page1)
  await expect(jobs(page)).toContainText('Lecture.md is gone. The text is in chat.')
  await run(page, 'undomove')
  await expect(page.locator('#filename')).toHaveText('Lecture.md')
  // Nobody pays twice for the same photo.
  await button(page, 'Try again').click()
  await expect(toast(page)).toContainText(added)
  expect(await text(page)).toBe('One.\n\n' + page1)
  expect(requests).toHaveLength(1)
})

test('two photos at the same cursor keep their order and leave the bottom bar free', async ({
  page,
}) => {
  const [first, second] = [later(), later()]
  await router(page, [first.reply, second.reply])
  await listModels(page, seeing)
  await useKey(page)
  await put(page, 'One‸.')
  await send(page)
  await expect(jobs(page)).toContainText('Reading the photo…')
  await run(page, 'transcribe')
  // The page behind a dialog is out of reach, also for messages.
  await give(dialog(page), 'drop', ...Array(9).fill(await photo(page, 'a.jpg', 60, 80)))
  await expect(dialog(page)).toContainText('Choose up to 8 photos at once.')
  await give(dialog(page), 'drop', await photo(page))
  await expect(jobs(page)).toContainText('Waiting for the agent…')
  first.answer('Page 1.\n\nMore.')
  await expect(toast(page)).toContainText(added)
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!
  const { y, height } = await box('#toast')
  expect(y + height).toBeLessThanOrEqual((await box('footer')).y + 1)
  second.answer('Page 2.\n\nMore.')
  await expect(jobs(page)).toBeHidden()
  expect(await text(page)).toBe('One.\n\nPage 1.\n\nMore.\n\nPage 2.\n\nMore.')
})

test('a photo waits until the agent has answered', async ({ page }) => {
  const { reply, answer } = later()
  const { requests } = await router(page, [reply, page1])
  await listModels(page, seeing)
  await useKey(page)
  await put(page, 'One‸.')
  await page.keyboard.press('Control+k')
  await ask(page, 'Hello')
  await expect.poll(() => requests.length).toBe(1)
  await page.keyboard.press('Control+k')
  await expect(page.locator('.cm-content')).toBeFocused()
  await send(page)
  await expect(jobs(page)).toContainText('Waiting for the agent…')
  answer('Hello.')
  await expect(toast(page)).toContainText(added)
  expect(await text(page)).toBe('One.\n\n' + page1)
})
