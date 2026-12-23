import { expect, test, type Page } from '@playwright/test'
import { card, cards, commented, opened } from './comments'

const text = `# Compactness

$$K_n \\to K \\label{eq:net}$$

By \\eqref{eq:net} it is compact, see [the paper](https://example.org/a) and [mine](Other.md).

The end.
`
const size = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize))

test('a comment shows the numbers of its own note without the name of that', async ({ page }) => {
  await commented(page, 'Compactness.md', text, [
    {
      quote: 'it is compact',
      kind: 'suggestion',
      text: 'Say how \\eqref{eq:net} helps.\n\n$$x = y$$',
      replacement: 'the limit in \\eqref{eq:net} is compact',
    },
  ])
  await expect(cards(page).locator('.live-block p').first()).toHaveText('Say how (1) helps.')
  await expect(cards(page).locator('.comment-change')).toContainText('the limit in (1) is compact')
  // It is no part of the note, so nothing in it counts.
  await expect(cards(page).locator('.katex-display')).toBeVisible()
  await expect(cards(page).locator('.equation-number')).toHaveCount(0)
  await cards(page).getByRole('link', { name: '(1)' }).first().click()
  await expect(page.locator('.cm-activeLine')).toContainText('\\label{eq:net}')
})

test('the address of a web page shows before a click opens it', async ({ page, context }) => {
  await context.route('https://example.org/**', (route) => route.fulfill({ body: 'A page' }))
  await commented(page, 'Compactness.md', text, [
    {
      quote: 'The end',
      kind: 'question',
      text: 'Compare [Definition 2](https://example.org/b) with [Lemma 1](Lemma.md).',
    },
  ])
  const web = cards(page).getByRole('link', { name: 'Definition 2' })
  await expect(web).toHaveAttribute('title', 'https://example.org/b')
  await expect(cards(page).getByRole('link', { name: 'Lemma 1' })).not.toHaveAttribute('title')
  const opened = context.waitForEvent('page')
  await web.click()
  const tab = await opened
  await expect(tab).toHaveURL('https://example.org/b')
  expect(await tab.evaluate(() => opener)).toBeNull()
  await expect(page.locator('#filename')).toHaveText('Compactness.md')

  // In the note, a click places the cursor. The address is there, too.
  await page.keyboard.press('Control+Home')
  const links = page.locator('.cm-content a[data-href]')
  await expect(links.filter({ hasText: 'the paper' })).toHaveAttribute('title', 'https://example.org/a')
  await expect(links.filter({ hasText: 'mine' })).not.toHaveAttribute('title')
  await page.keyboard.press('Control+Shift+E')
  const again = context.waitForEvent('page')
  await links.filter({ hasText: 'the paper' }).click()
  await expect(await again).toHaveURL('https://example.org/a')
})

test('a card says what it is about when it gets the focus', async ({ page }) => {
  await commented(page, 'Compactness.md', text, [
    { quote: 'it is compact', kind: 'problem', text: 'Only if it is **closed**.', replacement: 'so' },
    { quote: 'The end', kind: 'question', text: 'Is it?' },
  ])
  await page.keyboard.press('Control+.')
  const first = card(page, 'Only if')
  await expect(first).toBeFocused()
  await expect(first).toHaveAccessibleName('Problem')
  await expect(first).toHaveAccessibleDescription(/^Only if it is closed\.\s*Replace with\s*so$/)
  await page.keyboard.press('n')
  await expect(card(page, 'Is it?')).toBeFocused()
  await expect(card(page, 'Is it?')).toHaveAccessibleDescription('Is it?')
})

test('comments grow with the text of the note', async ({ page }) => {
  await commented(page, 'Compactness.md', text, [
    {
      quote: 'it is compact',
      kind: 'question',
      text: 'Why $x^2$ and\n\n$$' + 'a_n + '.repeat(30) + '1$$' + '\n\nAnd this?'.repeat(10),
    },
  ])
  const body = '.comment .live-block'
  const before = await size(page, body)
  expect(before).toBeCloseTo(14.55, 1)
  for (let i = 0; i < 13; i++) await page.keyboard.type(' +')
  await expect.poll(() => size(page, body)).toBe(22)
  await page.keyboard.press('Control+.')
  await expect(opened(page)).toBeFocused()
  // The column stays as narrow as it is, so a wide formula scrolls.
  const { width, height, right } = await opened(page).evaluate((el) => ({
    width: el.scrollWidth - el.clientWidth,
    height: el.clientHeight,
    right: innerWidth - el.getBoundingClientRect().right,
  }))
  expect(width).toBeLessThanOrEqual(0)
  // It shows more at once than a card with small text ever does.
  expect(height).toBeGreaterThan(450)
  expect(right).toBeGreaterThanOrEqual(0)
})
