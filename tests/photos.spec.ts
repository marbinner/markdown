import { expect, test } from '@playwright/test'
import { give, giveAll, look, photo, place } from './photos'
import { put, text } from './typing'

test.beforeEach(async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await put(page, '')
})

test('a photo in a note never says where it was taken', async ({ page }) => {
  // This one is small enough to stay as it is. Its details name an animal, but it does not move.
  const small = await photo(page, 'IMG_1.jpg', 400, 300, 'ANIMALS ')
  expect(small.buffer.length).toBeLessThan(100_000)
  expect(small.buffer.toString('latin1')).toContain(place)
  await give(page.locator('.cm-activeLine'), 'paste', small)
  await expect(page.locator('.cm-image-data')).toHaveCount(1)
  const [url] = /data:image\/[^)]+/.exec(await text(page))!
  const { bytes, ...size } = await look(page, url)
  expect(size).toEqual({ width: 400, height: 300 })
  expect(bytes).not.toContain(place)
})

test('a photo that cannot lose its location stays out of the note', async ({ page }) => {
  const { name, mimeType, buffer } = await photo(page)
  const broken = { name, mimeType, buffer: buffer.subarray(0, 60) }
  await give(page.locator('.cm-activeLine'), 'paste', broken)
  await expect(page.locator('#toast')).toHaveText('Could not read this image.')
  expect(await text(page)).toBe('')
})

test('copied text stays text, although Word and Excel add a picture of it', async ({ page }) => {
  const line = page.locator('.cm-activeLine')
  const picture = await photo(page, 'image.png', 200, 40)
  await giveAll(line, 'paste', [picture], {
    'text/plain': 'Let x be real.',
    'text/html': '<p>Let <i>x</i> be real.</p>',
  })
  await expect.poll(() => text(page)).toBe('Let x be real.')
  // An image from a website comes with HTML, too.
  await giveAll(line, 'paste', [picture], { 'text/html': '<img src="https://example.com/a.png">' })
  await expect(page.locator('.cm-image-data')).toHaveCount(1)
})
