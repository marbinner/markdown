import { devices, expect, test, type Page } from '@playwright/test'
import { cards as comments, commented } from './comments'
import { connect, open as openNote, repository } from './github'
import { newNote, open, put } from './typing'

const content = (page: Page) => page.locator('.cm-content')
const toast = (page: Page) => page.locator('#toast')
const menu = (page: Page) => page.locator('#menu')
const theorem = '> [!theorem] Fatou\n> Let $f_n \\ge 0$ be measurable.'

async function run(page: Page, command: string) {
  await page.keyboard.press('Escape')
  await page.keyboard.type(`:${command}\n`)
}
/** Get a message with the button Undo. */
async function addToReview(page: Page) {
  await put(page, theorem)
  await run(page, 'review note')
  await expect(toast(page)).toContainText('This note is in review')
  return toast(page).getByRole('button', { name: 'Undo' })
}
const box = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!

test('a message waits while the keyboard is at its button', async ({ page }) => {
  await page.clock.install()
  await open(page)
  await page.clock.pauseAt(Date.now() + 60000)
  const undo = await addToReview(page)
  await undo.focus()
  await page.clock.runFor(30000)
  await expect(undo).toBeFocused()
  // The keys go on working in the text afterwards.
  await page.keyboard.press('Enter')
  await expect(toast(page)).toBeEmpty()
  await expect(content(page)).toBeFocused()

  // It goes soon after the keyboard has left the button without pressing it.
  await run(page, 'review note')
  await undo.focus()
  await page.clock.runFor(30000)
  await content(page).focus()
  await page.clock.runFor(2000)
  await expect(toast(page)).toBeEmpty()
})

test('a screen reader finds the place for messages before there is one', async ({ page }) => {
  await open(page)
  await expect(toast(page)).toBeEmpty()
  // It is in the page, but nobody sees it.
  await expect(toast(page)).toHaveCSS('display', 'block')
  await expect(toast(page)).toBeHidden()
})

test('a full device never hides the message about the text that is missing', async ({ page }) => {
  page.on('dialog', (question) => question.accept())
  await page.addInitScript(() => {
    const { put } = IDBObjectStore.prototype
    IDBObjectStore.prototype.put = function (value, key) {
      if (sessionStorage.getItem('full') !== null) throw new DOMException('Full', 'QuotaExceededError')
      return put.call(this, value, key)
    }
  })
  await open(page)
  await newNote(page, 'Other')
  await openNote(page, 'Gaussian integral.md')
  await page.evaluate(() => sessionStorage.setItem('full', ''))
  await page.keyboard.type('A one')
  await expect(toast(page)).toContainText('Saving failed.')
  await openNote(page, 'Other.md')
  await expect(toast(page)).toContainText('Saving failed.')
  await page.reload()
  await expect(content(page)).toBeFocused()
  await expect(toast(page)).toContainText('Your last changes are not back yet.')
  // It is of no use to people, but the problem report has it.
  await run(page, 'report')
  await expect(page.getByLabel('Report', { exact: true })).toContainText('Could not save recent notes')
})

test('the message about a conflict leads to the review', async ({ page }) => {
  const path = 'FunctionalAnalysis/Compact_operators_on_Hilbert_spaces.md'
  const github = repository({ [path]: 'Zorn' })
  await github.install(page)
  await connect(page)
  await openNote(page, path)
  await page.keyboard.type('A here')
  github.set(path, 'Zorn there')
  await page.keyboard.press('Control+s')
  await expect(toast(page)).toContainText(`Sync conflict in ${path}.`)
  const review = toast(page).getByRole('button', { name: 'Review' })
  // A long name leaves room for the button on a phone.
  const { width, height } = page.viewportSize()!
  await page.setViewportSize({ width: 390, height })
  await expect(review).toBeInViewport({ ratio: 1 })
  await page.setViewportSize({ width, height })
  await review.click()
  await expect(page.locator('.cm-merge-a')).toContainText('Zorn there')
  await expect(page.locator('.cm-merge-b')).toContainText('Zorn here')
})

test('a menu closes when Tab leaves it', async ({ page }) => {
  await open(page)
  const layout = page.locator('#layout')
  await layout.click()
  await expect(menu(page).locator('button').first()).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(menu(page)).toBeHidden()
  await layout.click()
  // The sliders come after the buttons, so Tab stays inside until the last one.
  const [, last] = await menu(page).getByRole('slider').all()
  await menu(page).getByRole('slider').first().focus()
  await page.keyboard.press('Tab')
  await expect(last).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(menu(page)).toBeHidden()
  await expect(page.locator('body')).not.toBeFocused()
})

test('checks and shortcuts in a menu stand in columns', async ({ page }) => {
  await open(page)
  /** How far each check and shortcut ends from the edge of the menu. */
  const ends = (selector: string) =>
    menu(page)
      .locator(selector)
      .evaluateAll((all) => {
        const { right } = document.querySelector('#menu')!.getBoundingClientRect()
        return all.map((el) => right - el.getBoundingClientRect().right)
      })
  for (const vim of [true, false]) {
    if (!vim) await page.locator('#mode').click()
    await page.locator('#layout').click()
    for (const selector of ['.check', 'small']) {
      const [first, ...others] = await ends(selector)
      expect(others.length).toBeGreaterThan(0)
      expect(first).toBeGreaterThan(10)
      for (const other of others) expect(Math.abs(other - first)).toBeLessThan(1.5)
    }
    await page.keyboard.press('Escape')
  }
})

test('the problem report counts a single minute', async ({ page }) => {
  await page.clock.install()
  await open(page)
  await page.clock.fastForward(60000)
  await run(page, 'report')
  await expect(page.getByLabel('Report', { exact: true })).toContainText(/open for 1 minute(?!s)/)
})

// WebKit cannot simulate these colors.
test('forced colors show what has the focus', { tag: '@chromium' }, async ({ page }) => {
  await commented(page, 'Series.md', 'First line.\n\nSecond line.', [
    { quote: 'First', kind: 'problem', text: 'One' },
    { quote: 'Second', kind: 'problem', text: 'Two' },
  ])
  await page.emulateMedia({ forcedColors: 'active' })
  await page.keyboard.press('Control+.')
  const [first, second] = [comments(page).first(), comments(page).last()]
  await expect(first).toBeFocused()
  await expect(first).toHaveCSS('outline-style', 'solid')
  await expect(second).toHaveCSS('outline-style', 'none')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+k')
  const key = page.getByPlaceholder('OpenRouter API key')
  await expect(key).toBeFocused()
  await expect(key).toHaveCSS('outline-style', 'solid')
})

test.describe('on a phone', { tag: '@chromium' }, () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
  const { defaultBrowserType: __, ...sideways } = devices['iPhone 13 landscape']
  for (const [name, device] of Object.entries({ upright: phone, sideways }))
    test.describe(name, () => {
      test.use(device)
      test('a message never covers the box that someone writes in', async ({ page }) => {
        await page.goto('./')
        await expect(page.locator('.live-block').first()).toBeVisible()
        await page.locator('#upload').setInputFiles({
          name: 'Fatou.md',
          mimeType: 'text/markdown',
          buffer: Buffer.from(theorem),
        })
        await expect(page.locator('#filename')).toHaveText('Fatou.md')
        const command = async (name: string) => {
          await page.locator('#commands').tap()
          await page.getByRole('combobox').fill(name)
          await page.keyboard.press('Enter')
        }
        await command('agent chat')
        await expect(page.locator('#chat')).toBeVisible()
        await command('add this note to review')
        await expect(toast(page)).toContainText('This note is in review')
        const message = await box(page, '#toast')
        expect(message.y).toBeGreaterThanOrEqual(0)
        for (const selector of ['.chat-entry', 'footer']) {
          const { x, y, width } = await box(page, selector)
          const beside = message.x + message.width <= x || x + width <= message.x
          if (!beside) expect(message.y + message.height).toBeLessThanOrEqual(y)
        }
        // The button is large enough for a finger.
        const undo = toast(page).getByRole('button', { name: 'Undo' })
        expect((await undo.boundingBox())!.height).toBeGreaterThanOrEqual(43)
      })
    })
})
