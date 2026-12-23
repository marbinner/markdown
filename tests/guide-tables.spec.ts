import { expect, test } from '@playwright/test'

for (const width of [390, 320])
  test(`names in the tables of the guide stay whole in a window of ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 760 })
    await page.goto('./')
    await expect(page.locator('.cm-content')).toBeFocused()
    await page.keyboard.type(':guide\n')
    const topics = page.locator('#guide nav button')
    await expect(topics.first()).toHaveAttribute('aria-pressed', 'true')
    for (const topic of await topics.all()) {
      await topic.click()
      await expect(topic).toHaveAttribute('aria-pressed', 'true')
      const { broken, over } = await page.locator('#chapter').evaluate((chapter) => {
        const broken = [...chapter.querySelectorAll('th, td:first-child code')].flatMap((cell) => {
          const text = cell.firstChild
          if (!(text instanceof Text)) return []
          return [...text.data.matchAll(/[\w.]+/g)].flatMap(({ index, 0: word }) => {
            const range = document.createRange()
            range.setStart(text, index)
            range.setEnd(text, index + word.length)
            const [first, ...others] = range.getClientRects()
            return others.some(({ top }) => top > first.top + 2) ? [word] : []
          })
        })
        return { broken, over: chapter.scrollWidth - chapter.clientWidth }
      })
      expect(broken).toEqual([])
      expect(over).toBeLessThanOrEqual(1)
    }
  })
