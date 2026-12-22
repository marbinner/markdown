import { expect, test } from '@playwright/test'
import { give, look, photo, place } from './photos'
import { put, text } from './typing'

test.beforeEach(async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await put(page, '')
})

test('a photo in a note never says where it was taken', async ({ page }) => {
  // This one is small enough to stay as it is.
  const small = await photo(page, 'IMG_1.jpg', 400, 300)
  expect(small.buffer.length).toBeLessThan(100_000)
  expect(small.buffer.toString('latin1')).toContain(place)
  await give(page.locator('.cm-activeLine'), 'paste', small)
  await expect(page.locator('.cm-image-data')).toHaveCount(1)
  const [url] = /data:image\/[^)]+/.exec(await text(page))!
  const { bytes, ...size } = await look(page, url)
  expect(size).toEqual({ width: 400, height: 300 })
  expect(bytes).not.toMatch(/Exif|GPS/)
})

test('a photo that cannot lose its location stays out of the note', async ({ page }) => {
  const { name, mimeType, buffer } = await photo(page)
  const broken = { name, mimeType, buffer: buffer.subarray(0, 60) }
  await give(page.locator('.cm-activeLine'), 'paste', broken)
  await expect(page.locator('#toast')).toHaveText('Could not read this image.')
  expect(await text(page)).toBe('')
})
