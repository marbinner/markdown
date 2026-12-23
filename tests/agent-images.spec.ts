import { devices, expect, test, type Page } from '@playwright/test'
import { ask, enterKey, model, open, router, url } from './agentMock'
import { blind, give, giveAll, holdImages, listModels, look, photo, place, seeing } from './photos'

type Part = {
  type: string
  text?: string
  image_url?: { url: string }
  data?: string
  thumb?: string
}
const parts = (message: { content: unknown }) => message.content as Part[]
const images = (message: { content: unknown }) =>
  parts(message).filter(({ type }) => type === 'image_url')
const chat = (page: Page) => page.locator('#chat')
const previews = (page: Page) => page.locator('#chat-images img[src]')
const about = (page: Page) => page.locator('#chat-images p')
const mine = (page: Page) => page.locator('.chat-user')
const reply = (page: Page, text: string) =>
  expect(page.locator('.chat-reply', { hasText: text })).toBeVisible()

test('a message goes out with its images, smaller and without their location', async ({ page }) => {
  const { requests, errors } = await router(page, ['It is right.', 'Line two.'])
  await listModels(page, seeing)
  await open(page)
  await expect(page.locator('#chat-key')).toContainText('Images that you add are shared, too')
  await enterKey(page)

  const chosen = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Add images' }).click()
  const chooser = await chosen
  expect(chooser.isMultiple()).toBe(true)
  await chooser.setFiles([await photo(page, 'IMG_1.jpg', 3000, 4000), await photo(page, 'IMG_2.jpg')])
  expect(await give(page.getByLabel('Message agent'), 'paste', await photo(page, 'IMG_3.jpg'))).toBe(
    true,
  )
  expect(await give(page.locator('#chat-history'), 'drop', await photo(page, 'IMG_4.jpg'))).toBe(true)
  await expect(previews(page)).toHaveCount(4)
  await page.getByRole('button', { name: 'Remove image 3' }).click()
  await expect(previews(page)).toHaveCount(3)
  await expect(about(page)).toContainText('Images go to Plain, without location data.')
  await ask(page, 'Is this right?')
  await reply(page, 'It is right.')
  await expect(page.locator('#chat-images')).toBeHidden()
  await expect(mine(page)).toHaveText('Is this right?')
  await expect(mine(page).locator('img')).toHaveCount(3)

  // What went over the wire, byte for byte, apart from the context and the pictures.
  const [system, sent, ...rest] = requests[0].messages
  expect(system.role).toBe('system')
  expect(rest).toEqual([])
  const urls = images(sent).map(({ image_url }) => image_url!.url)
  expect(sent).toEqual({
    role: 'user',
    content: [
      { type: 'text', text: expect.stringMatching(/^Editor context: /) },
      ...urls.map((url) => ({ type: 'image_url', image_url: { url } })),
      { type: 'text', text: 'Is this right?' },
    ],
  })
  expect(urls).toHaveLength(3)
  for (const url of urls) {
    // Safari cannot write WebP.
    expect(url).toMatch(/^data:image\/(webp|jpeg);base64,[\w+/=]+$/)
    expect((await look(page, url)).bytes).not.toContain(place)
  }
  expect((await photo(page)).buffer.toString('latin1')).toContain(place)
  expect(await look(page, urls[0])).toMatchObject({ width: 1536, height: 2048 })
  expect(await look(page, urls[1])).toMatchObject({ width: 900, height: 1200 })

  // A question about them still has them. The local copy survives a reload.
  await ask(page, 'Which line?')
  await reply(page, 'Line two.')
  expect(images(requests[1].messages[1])).toHaveLength(3)
  expect(errors).toEqual([])
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page)
  await expect(mine(page).first().locator('img')).toHaveCount(3)
  await expect(page.locator('#chat-usage')).toContainText('tokens')
})

test('a model that cannot read images gets none, and another one only those messages', async ({
  page,
}) => {
  const { requests } = await router(page, ['I see.', 'No images here.'])
  await listModels(page, blind)
  await open(page)
  await enterKey(page)
  await give(chat(page), 'paste', await photo(page))
  await expect(about(page)).toContainText('Plain cannot read images.')
  await ask(page, 'Read this')
  await expect(page.locator('#chat-alert')).toHaveText(
    'Choose a model that reads images, or remove them.',
  )
  await expect(page.getByLabel('Message agent')).toHaveValue('Read this')
  expect(requests).toEqual([])

  const choose = page.getByRole('button', { name: 'Choose a model for images' })
  await expect(choose).toBeFocused()
  await choose.click()
  await expect(page.getByRole('option')).toHaveText([/^Eyes200K context · \$1\.00 in · \$3\.00 out$/])
  await page.keyboard.press('Enter')
  // The line above the images says it, and nothing else does.
  await expect(about(page)).toContainText('Images go to Eyes, without location data.')
  await expect(page.locator('#chat-alert')).toBeEmpty()
  await expect(page.getByLabel('Message agent')).toBeFocused()
  await page.keyboard.press('Enter')
  await reply(page, 'I see.')
  expect(requests[0].model).toBe('demo/eyes')
  expect(images(requests[0].messages[1])).toHaveLength(1)

  await ask(page, 'And now?')
  await reply(page, 'No images here.')
  expect(requests[1].model).toBe(model)
  expect(JSON.stringify(requests[1])).not.toContain('image_url')

  // The usual list says which models read images.
  await ask(page, '/model')
  await expect(page.getByRole('option')).toHaveText([/^Plain · current.*out$/, /^Eyes.*Reads images$/])
})

test('nobody knows whether a model reads images, so the person decides', async ({ page }) => {
  const { requests } = await router(page, ['I do.', 'I still do.'])
  await open(page)
  await enterKey(page)
  await give(chat(page), 'paste', await photo(page))
  await expect(about(page)).toContainText('Nobody could say whether ' + model + ' reads images.')
  await expect(previews(page)).toHaveCount(1)
  // An image needs no words.
  await page.keyboard.press('Enter')
  await reply(page, 'I do.')
  const sent = parts(requests[0].messages[1])
  expect(sent.map(({ type }) => type)).toEqual(['text', 'image_url'])
  await expect(mine(page).locator('img')).toHaveCount(1)
  await ask(page, 'Sure?')
  await reply(page, 'I still do.')
  expect(images(requests[1].messages[1])).toHaveLength(1)
})

test('files that are no image say so, and a message takes eight images at most', async ({ page }) => {
  await router(page, [])
  await open(page)
  await enterKey(page)
  const broken = { name: 'scan.heic', mimeType: 'image/heic', buffer: Buffer.from('x') }
  await give(chat(page), 'drop', broken)
  await expect(page.locator('#chat-alert')).toHaveText(
    'This browser cannot read scan.heic. Try a JPEG or PNG file.',
  )
  await expect(page.locator('#chat-images')).toBeHidden()
  const one = await photo(page, 'a.jpg', 60, 80)
  await give(chat(page), 'drop', ...Array(10).fill(one))
  await expect(page.locator('#chat-alert')).toHaveText('A message takes up to 8 images.')
  await expect(previews(page)).toHaveCount(8)
})

test('the notebook keeps only the latest images at full size', async ({ page }) => {
  const { requests } = await router(page, ['One.', 'Two.'])
  await listModels(page, seeing)
  await open(page)
  await enterKey(page)
  const one = await photo(page, 'a.jpg', 300, 400)
  await give(chat(page), 'paste', one, one)
  await ask(page, 'First')
  await reply(page, 'One.')
  await give(chat(page), 'paste', ...Array(8).fill(one))
  await ask(page, 'Second')
  await reply(page, 'Two.')
  const [, first, , second] = requests[1].messages
  expect(images(second)).toHaveLength(8)
  expect(images(first)).toHaveLength(0)
  expect(JSON.stringify(first)).toContain('[2 images from earlier, no longer attached]')
  const sizes = () =>
    page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const request = indexedDB.open('folio:' + location.pathname)
        request.onsuccess = () => resolve(request.result)
      })
      const all = await new Promise<{ message?: { role: string; content: Part[] } }[]>((resolve) => {
        const request = db.transaction('chat').objectStore('chat').getAll()
        request.onsuccess = () => resolve(request.result)
      })
      db.close()

      return all
        .flatMap(({ message }) => (message?.role === 'user' ? [message.content] : []))
        .map((content) =>
          content.filter(({ type }) => type === 'image').map(({ data, thumb }) => [!!data, !!thumb]),
        )
    })
  await expect.poll(sizes).toEqual([Array(2).fill([false, true]), Array(8).fill([true, true])])
  await expect(mine(page).first().locator('img')).toHaveCount(2)
})

test('images can join a running answer and come back if it stops first', async ({ page }) => {
  let answer!: (text: string) => void
  await router(page, [new Promise<string>((resolve) => (answer = resolve))])
  await listModels(page, seeing)
  await open(page)
  await enterKey(page)
  await give(chat(page), 'paste', await photo(page))
  await expect(previews(page)).toHaveCount(1)
  await ask(page, '/context')
  await expect(page.locator('#agent-context')).toContainText('It goes along with your text and 1 image.')
  await page.keyboard.press('Escape')
  await ask(page, 'First')
  await expect(page.locator('#chat-state')).toHaveText('Thinking')
  await give(chat(page), 'paste', await photo(page))
  await expect(previews(page)).toHaveCount(1)
  await ask(page, 'Second')
  await expect(page.locator('#chat-queue')).toHaveText('Queued · 1 image · Second')
  await expect(page.locator('#chat-images')).toBeHidden()
  await page.getByRole('button', { name: 'Stop agent' }).click()
  await expect(page.locator('#chat-progress')).toBeHidden()
  await expect(page.getByLabel('Message agent')).toHaveValue('Second')
  await expect(previews(page)).toHaveCount(1)
  answer('Too late.')
})

test('images for another model wait until this answer is done', async ({ page }) => {
  let answer!: (text: string) => void
  const { requests } = await router(page, [
    new Promise<string>((resolve) => (answer = resolve)),
    'Seen.',
  ])
  await listModels(page, blind)
  await open(page)
  await enterKey(page)
  await ask(page, '/image-model')
  await page.getByRole('option', { name: 'Eyes' }).click()
  await expect(page.locator('#chat-alert')).toHaveText('Images now go to Eyes.')
  await ask(page, 'No image')
  await expect.poll(() => requests.length).toBe(1)
  await give(chat(page), 'paste', await photo(page))
  await expect(about(page)).toContainText('Images go to Eyes')
  await expect(previews(page)).toHaveCount(1)
  await ask(page, 'Look')
  await expect(page.locator('#chat-alert')).toHaveText(
    'This answer cannot use images. Send them when it is done.',
  )
  await expect(page.getByLabel('Message agent')).toHaveValue('Look')
  answer('Done.')
  await reply(page, 'Done.')
  await page.keyboard.press('Enter')
  await reply(page, 'Seen.')
  expect(requests.map((request) => request.model)).toEqual([model, 'demo/eyes'])
})

test('the trace shows small images and leaves their data out of the requests', async ({ page }) => {
  await router(page, ['Seen.'])
  await listModels(page, seeing)
  await open(page)
  await enterKey(page)
  await give(chat(page), 'paste', await photo(page))
  await ask(page, 'Look')
  await reply(page, 'Seen.')
  await page.goto('./?trace')
  await expect(page.locator('#trace .chat-pictures img')).toHaveCount(1)
  await page.getByText(/^Request body/).click()
  await expect(page.locator('#trace details[open] pre')).toContainText('[image data omitted]')
})

test('after an error the next message still goes to the model for images', async ({ page }) => {
  const { requests } = await router(page, ['I see it now.', 'Just text.'])
  await listModels(page, blind)
  await open(page)
  await enterKey(page)
  await ask(page, '/image-model')
  await page.getByRole('option', { name: 'Eyes' }).click()
  const error = { message: 'No endpoints found that support image input', code: 404 }
  await page.route(url, (route) => route.fulfill({ status: 404, json: { error } }), { times: 1 })
  await give(chat(page), 'paste', await photo(page))
  await expect(previews(page)).toHaveCount(1)
  await ask(page, 'What is this?')
  await expect(page.locator('.chat-reply .error')).toHaveText(
    'OpenRouter: No endpoints found that support image input (404). Choose a model for images with /image-model in chat.',
  )
  // Nobody has answered the image yet, so it must not get lost.
  await ask(page, 'Try again')
  await reply(page, 'I see it now.')
  expect(requests[0].model).toBe('demo/eyes')
  expect(images(requests[0].messages[1])).toHaveLength(1)
  await ask(page, 'Thanks')
  await reply(page, 'Just text.')
  expect(requests[1].model).toBe(model)
})

test('a message waits for its images, but never goes out half written', async ({ page }) => {
  const { requests } = await router(page, ['Done.'])
  await listModels(page, seeing)
  await open(page)
  await enterKey(page)
  const one = await photo(page)
  const alert = page.locator('#chat-alert')
  const held = await holdImages(page)
  await give(chat(page), 'paste', one, one)
  await ask(page, 'What')
  await expect(alert).toHaveText('Preparing…')
  await page.keyboard.type(' is')
  await held.go()
  await expect(alert).toHaveText('The message changed, so it is not sent yet.')
  await expect(previews(page)).toHaveCount(2)
  expect(await held.most()).toBe(1)
  expect(requests).toEqual([])
  await page.keyboard.type(' this?')
  await page.keyboard.press('Enter')
  await reply(page, 'Done.')
  await expect(mine(page)).toHaveText('What is this?')
})

test('copied text stays text, although Word and Excel add a picture of it', async ({ page }) => {
  await router(page, [])
  await open(page)
  await enterKey(page)
  const field = page.getByLabel('Message agent')
  const forms = { 'text/plain': 'Some words', 'text/html': '<b>Some words</b>' }
  // The browser puts in the text itself, since nobody else took it.
  expect(await giveAll(field, 'paste', [await photo(page)], forms)).toBe(false)
  await expect(page.locator('#chat-images')).toBeHidden()
})

test.describe('on a phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
  test.use(phone)

  test('a finger finds the way to another model and each image', async ({ page }) => {
    await page.goto('./')
    await expect(page.locator('.live-block').first()).toBeVisible()
    const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
    test.skip(!touch, 'This browser does not imitate a touch screen')
    await listModels(page, blind)
    await page.keyboard.press('Control+k')
    await enterKey(page)
    const one = await photo(page)
    await give(chat(page), 'paste', ...Array(8).fill(one))
    await expect(previews(page)).toHaveCount(8)
    // Next to the keyboard there is only room for one row.
    const tops = await previews(page).evaluateAll((all) =>
      all.map((img) => img.getBoundingClientRect().y),
    )
    expect(new Set(tops).size).toBe(1)
    const choose = page.getByRole('button', { name: 'Choose a model for images' })
    // What a finger gets at the middle of the button and at a distance from it.
    const hits = (button: typeof choose, x = 0, y = 0) =>
      button.evaluate(
        (button, [x, y]) => {
          const box = button.getBoundingClientRect()
          const at = [box.x + box.width / 2 + x, box.y + box.height / 2 + y] as const
          return button.contains(document.elementFromPoint(...at))
        },
        [x, y],
      )
    for (const y of [-20, 0, 9]) expect(await hits(choose, -60, y)).toBe(true)
    await choose.tap()
    await expect(page.getByRole('option')).toHaveText([/^Eyes/])
    await page.getByRole('option').tap()
    await expect(previews(page)).toHaveCount(8)
    await expect(about(page)).toContainText('Images go to Eyes')
    await page.getByRole('button', { name: 'Remove image 7' }).tap()
    await expect(previews(page)).toHaveCount(7)
    // The keyboard of the phone would hide the images.
    await expect(page.getByLabel('Message agent')).not.toBeFocused()
  })
})
