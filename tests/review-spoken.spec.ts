import { expect, test, type Page } from '@playwright/test'
import { commented } from './comments'

const text = `# Limits

> [!theorem] Fatou \\label{thm:fatou}
> Let $f_n \\ge 0$.

> [!proof]
> Use **monotone** convergence.

> [!card] What does Theorem \\ref{thm:fatou} need?
> Functions that are not negative.
`
const question = (page: Page) => page.locator('#review').getByRole('heading', { level: 3 })
const part = (page: Page, name: string) => page.getByRole('group', { name })

/** How well the text of an element stands out from what is behind it, from 1 to 21. */
const contrast = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const paint = (color: string, alpha = 1) => {
      context.globalAlpha = alpha
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map((value) => {
        const part = value / 255
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const { color, opacity } = getComputedStyle(el)
    const back = paint(getComputedStyle(el.closest('button')!).backgroundColor)
    const front = paint(color, Number(opacity))
    return (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05)
  })

test('a screen reader hears the answer and the proof as they appear', async ({ page }) => {
  await commented(page, 'Limits.md', text, [])
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type(':review note\n')
  await expect(page.locator('#toast')).toContainText('with 2 cards')
  await page.keyboard.type(':review\n')
  await expect(question(page)).toBeFocused()
  await expect(question(page)).toHaveText('Fatou')
  // The key on the button is text, too.
  expect(await contrast(page, '.review-buttons kbd')).toBeGreaterThanOrEqual(4.5)
  await page.keyboard.press('Space')
  await expect(part(page, 'Answer')).toBeFocused()
  await expect(part(page, 'Answer')).toHaveAccessibleDescription(/^Let .*0/)
  await page.keyboard.press('Space')
  await expect(part(page, 'Proof')).toBeFocused()
  await expect(part(page, 'Proof')).toHaveAccessibleDescription(/^Proof\. Use monotone convergence\./)
  await page.keyboard.press('3')
  // The question knows the labels of its note.
  await expect(question(page)).toHaveText('What does Theorem 1 need?')
  await page.keyboard.press('Space')
  await expect(part(page, 'Answer')).toHaveAccessibleDescription('Functions that are not negative.')
})
