import { expect, test } from '@playwright/test'
import { open, put } from './typing'

test('a formula reads from left to right inside Hebrew', async ({ page }) => {
  await open(page)
  await put(page, 'אם $x>0$ אז\n\n‸End')
  await expect(page.locator('.live-block .katex-html')).toBeVisible()
  // A line that starts with a Hebrew letter lets signs and digits trade places.
  const parts = await page.locator('.live-block .katex-html').evaluate((formula) => {
    const words = document.createTreeWalker(formula, NodeFilter.SHOW_TEXT)
    const found: [string, number][] = []
    while (words.nextNode()) {
      const range = document.createRange()
      range.selectNodeContents(words.currentNode)
      const { left, width } = range.getBoundingClientRect()
      if (width) found.push([words.currentNode.textContent!, left])
    }
    return found.sort(([, a], [, b]) => a - b).map(([text]) => text.trim())
  })
  expect(parts.join('')).toBe('x>0')
})
