import { expect, test, type Page } from '@playwright/test'
import { ask, enterKey, model, modelsUrl, open, router } from './agentMock'
import { give, look, photo, place } from './photos'

const entry = (id: string, name: string, ...inputs: string[]) => ({
  id,
  name,
  context_length: 200000,
  pricing: { prompt: '0.000001', completion: '0.000003' },
  supported_parameters: ['tools'],
  architecture: { input_modalities: ['text', ...inputs] },
})
const blind = [entry(model, 'Plain'), entry('demo/eyes', 'Eyes', 'image')]
const seeing = [entry(model, 'Plain', 'image'), blind[1]]

/** Answer with this list of models, which the pages of the agent otherwise lack. */
async function list(page: Page, data: object[]) {
  await page.unroute(modelsUrl)
  await page.route(modelsUrl, (route) =>
    route.fulfill({ json: { data }, headers: { 'Access-Control-Allow-Origin': '*' } }),
  )
}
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
  await list(page, seeing)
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
  await expect(about(page)).toContainText(`Sent to ${model}, without location data.`)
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
    expect((await look(page, url)).bytes).not.toMatch(/Exif|GPS/)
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
  await list(page, blind)
  await open(page)
  await enterKey(page)
  await give(chat(page), 'paste', await photo(page))
  await expect(about(page)).toContainText(model + ' cannot read images.')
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
  await expect(page.locator('#chat-alert')).toHaveText('Images now go to Eyes.')
  await expect(about(page)).toContainText('Sent to demo/eyes')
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
  const { requests } = await router(page, ['I do.'])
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
  await list(page, seeing)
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
