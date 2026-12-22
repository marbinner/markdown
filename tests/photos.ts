import type { Locator, Page } from '@playwright/test'
import { model, modelsUrl } from './agentMock'

export type Photo = { name: string; mimeType: string; buffer: Buffer }

/** Where the camera says it was. Nobody else may ever learn that. */
export const place = 'GPS 52.5163 N 13.3777 E'

/** A photo of a page, as a phone saves it. */
export async function photo(
  page: Page,
  name = 'IMG_1.jpg',
  width = 900,
  height = 1200,
  about = '',
): Promise<Photo> {
  const data = await page.evaluate(
    ({ name, width, height }) => {
      const canvas = document.createElement('canvas')
      Object.assign(canvas, { width, height })
      const context = canvas.getContext('2d')!
      context.fillStyle = '#f4f0e4'
      context.fillRect(0, 0, width, height)
      context.fillStyle = '#223'
      context.font = 'italic 48px serif'
      const lines = [name, 'Let f be continuous on [0, 1].', 'Then f has a maximum.']
      lines.forEach((line, i) => context.fillText(line, 60, 150 + 90 * i))
      return canvas.toDataURL('image/jpeg', 0.9).split(',')[1]
    },
    { name, width, height },
  )
  const jpeg = Buffer.from(data, 'base64')
  const details = Buffer.from('Exif\0\0II*\0\x08\0\0\0' + about + place, 'latin1')
  const mark = Buffer.from([0xff, 0xe1, 0, details.length + 2])
  // Right after the first two bytes, where cameras put it.
  const buffer = Buffer.concat([jpeg.subarray(0, 2), mark, details, jpeg.subarray(2)])
  return { name, mimeType: 'image/jpeg', buffer }
}

/** Paste or drop photos on an element, as the browser does. */
export const give = (target: Locator, how: 'paste' | 'drop', ...photos: Photo[]) =>
  giveAll(target, how, photos)

/** The same with other forms of what was copied, such as text. */
export function giveAll(
  target: Locator,
  how: 'paste' | 'drop',
  photos: Photo[],
  forms: Record<string, string> = {},
) {
  const files = photos.map(({ name, mimeType, buffer }) => ({
    name,
    type: mimeType,
    bytes: [...buffer],
  }))
  return target.evaluate(
    (target, { how, files, forms }) => {
      const data = new DataTransfer()
      for (const { name, type, bytes } of files)
        data.items.add(new File([new Uint8Array(bytes)], name, { type }))
      for (const [type, text] of Object.entries(forms)) data.setData(type, text)
      // Firefox leaves the data out of a ClipboardEvent that a script makes.
      const event = new Event(how, { bubbles: true, cancelable: true })
      const field = how === 'paste' ? 'clipboardData' : 'dataTransfer'
      Object.defineProperty(event, field, { value: data })
      return !target.dispatchEvent(event)
    },
    { how, files, forms },
  )
}

/** What a data URL holds, and its size as an image. */
export async function look(page: Page, url: string) {
  const size = await page.evaluate(async (url) => {
    const img = new Image()
    img.src = url
    await img.decode()
    return { width: img.naturalWidth, height: img.naturalHeight }
  }, url)
  return { ...size, bytes: Buffer.from(url.slice(url.indexOf(',') + 1), 'base64').toString('latin1') }
}

const entry = (id: string, name: string, ...inputs: string[]) => ({
  id,
  name,
  context_length: 200000,
  pricing: { prompt: '0.000001', completion: '0.000003' },
  supported_parameters: ['tools'],
  architecture: { input_modalities: ['text', ...inputs] },
})
/** The usual model cannot read images here, and there it can. */
export const blind = [entry(model, 'Plain'), entry('demo/eyes', 'Eyes', 'image')]
export const seeing = [entry(model, 'Plain', 'image'), blind[1]]

/** Answer with this list of models, which the pages of the agent otherwise lack. */
export async function listModels(page: Page, data: object[]) {
  await page.unroute(modelsUrl)
  await page.route(modelsUrl, (route) =>
    route.fulfill({ json: { data }, headers: { 'Access-Control-Allow-Origin': '*' } }),
  )
}

/** Let decoding take until the test says so. Tells how many images were at it at once. */
export async function holdImages(page: Page) {
  const handle = await page.evaluateHandle(() => {
    const { decode } = HTMLImageElement.prototype
    let go!: () => void
    const wait = new Promise<void>((resolve) => (go = resolve))
    const seen = { go, now: 0, most: 0 }
    HTMLImageElement.prototype.decode = async function () {
      seen.most = Math.max(seen.most, ++seen.now)
      await wait
      await decode.call(this)
      seen.now--
    }
    return seen
  })
  return {
    go: () => handle.evaluate((seen) => seen.go()),
    most: () => handle.evaluate((seen) => seen.most),
  }
}
