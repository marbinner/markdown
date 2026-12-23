import { devices, expect, test, type Page } from '@playwright/test'
import { ask, enterKey, seedConversation } from './agentMock'
import { blind, give, listModels, photo } from './photos'

const chat = (page: Page) => page.locator('#chat')
/** How much of the chat is out of its view. */
const scrolled = (page: Page) => chat(page).evaluate((el) => el.scrollTop)

/** A chat with some messages and two images that the model cannot read. */
async function start(page: Page) {
  await listModels(page, blind)
  await page.goto('./')
  await expect(page.locator('.live-block').first()).toBeVisible()
  await seedConversation(page, Array(12).fill('Hello'))
  await page.keyboard.press('Control+k')
  await enterKey(page)
  await expect(page.locator('.chat-user')).toHaveCount(12)
  const one = await photo(page)
  await give(chat(page), 'paste', one, one)
  await expect(page.locator('#chat-images img[src]')).toHaveCount(2)
  await expect(page.locator('#chat-images p')).toContainText('Plain cannot read images.')
}

test('in a low window, the list of models covers the chat', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 450 })
  await start(page)
  await page.getByRole('button', { name: 'Choose a model for images' }).click()
  await expect(page.getByRole('option')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Back to chat' })).toBeInViewport({ ratio: 1 })
  expect(await scrolled(page)).toBe(0)
  await expect(page.locator('#chat-panel')).toBeInViewport({ ratio: 0.99 })
  // Whatever gets the focus, nothing below the panel comes into view.
  await chat(page).evaluate((el) => el.scrollBy(0, 200))
  const top = (el: Element) => el.getBoundingClientRect().top
  const [panel, area] = await Promise.all([
    page.locator('#chat-panel').evaluate(top),
    chat(page).evaluate(top),
  ])
  expect(Math.abs(panel - area)).toBeLessThan(2)
})

const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
test.describe('on a phone', () => {
  test.use(phone)
  test('a message beside images can be read', async ({ page }) => {
    await start(page)
    await ask(page, 'Read these')
    const alert = page.locator('#chat-alert')
    await expect(alert).toHaveText('Choose a model that reads images, or remove them.')
    expect(await alert.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
    await expect(alert).toBeInViewport({ ratio: 0.99 })
    expect(await scrolled(page)).toBe(0)
    await expect(page.getByRole('button', { name: 'Send message' })).toBeInViewport({ ratio: 0.99 })
  })
})
