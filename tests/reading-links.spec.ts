import { expect, test } from '@playwright/test'
import { cards, commented, opened } from './comments'
import { photo } from './photos'

const note = (image: string) => `# Notes

By \\eqref{far} it holds.

![A photo](${image})

[![The board](${image})](https://example.org/board)
${'\nText.\n'.repeat(60)}
$$x = 1 \\label{far}$$
`

test('a click on a photo or a reference works while reading', async ({ page, context }) => {
  await context.route('https://example.org/**', (route) => route.fulfill({ body: 'The board' }))
  const { buffer } = await photo(page, 'Board', 240, 90)
  const image = 'data:image/jpeg;base64,' + buffer.toString('base64')
  const quote = `![A photo](${image})`
  await commented(page, 'Notes.md', note(image), [{ quote, kind: 'question', text: 'Which day?' }])
  // With little room, only a click shows the comment.
  await page.setViewportSize({ width: 800, height: 700 })
  await page.keyboard.press('Control+Shift+E')
  await expect(page.locator('.reading-sign')).toBeVisible()
  await expect(cards(page)).toBeHidden()
  await page.getByRole('img', { name: 'A photo' }).click()
  await expect(opened(page)).toContainText('Which day?')
  await page.keyboard.press('Escape')
  await expect(opened(page)).toHaveCount(0)

  const board = page.getByRole('link', { name: 'The board' })
  await expect(board).toHaveAttribute('title', 'https://example.org/board')
  const tab = context.waitForEvent('page')
  await page.getByRole('img', { name: 'The board' }).click()
  await expect(await tab).toHaveURL('https://example.org/board')

  await page.locator('.live-block .equation-link').click()
  await expect(page.locator('.katex-display')).toBeInViewport()
  await expect(page.locator('.reading-sign')).toBeVisible()
})
