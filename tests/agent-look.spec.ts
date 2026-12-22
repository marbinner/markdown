import { devices, expect, test } from '@playwright/test'
import { ask, enterKey, open, router } from './agentMock'

test('a refused change and an error of the provider say what happened', async ({ page }) => {
  const { requests } = await router(page, [
    [['write', { path: 'AGENTS.md', content: 'Be brief.' }]],
    'I left it alone.',
  ])
  await open(page)
  await enterKey(page)
  await ask(page, 'Remember this')
  await page.getByRole('button', { name: 'Don’t allow' }).click()
  const call = page.locator('#chat-history details', { hasText: 'write AGENTS.md' })
  await expect(call.locator('summary')).toHaveText('Not allowed · write AGENTS.md')
  await expect(call).not.toHaveClass(/error/)
  await expect(page.locator('#chat-history')).toContainText('I left it alone.')
  expect(JSON.stringify(requests[1])).toContain('did not allow this change')
  await page.route('https://openrouter.ai/api/v1/chat/completions', (route) =>
    route.fulfill({
      status: 402,
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { error: { message: 'Insufficient credits', code: 402 } },
    }),
  )
  await ask(page, 'Go on')
  const error = page.locator('#chat-history .error').last()
  await expect(error).toHaveText(/^OpenRouter: Insufficient credits \(402\)\. Add credits/)
})

test('chat help lists one key on each line', async ({ page }) => {
  await router(page, [])
  await open(page)
  await expect(page.locator('#chat-key')).toContainText('through OpenRouter')
  await enterKey(page)
  await ask(page, '/help')
  const alert = page.locator('#chat-alert')
  await expect(alert.locator('dt', { hasText: 'Ctrl F' }).locator('+ dd')).toHaveText('Search chat')
  const tops = await alert
    .locator('dt')
    .evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().top)))
  expect(new Set(tops).size).toBe(tops.length)
  await ask(page, '/unknown')
  await expect(alert).toHaveText('There is no command /unknown. Type / to see them all.')
})

test('code in a reply has one background and fits the text around it', async ({ page }) => {
  await router(page, ['Use `integral` here.\n\n```python\nprint(1)\n```'])
  await open(page)
  await enterKey(page)
  await ask(page, 'Show me')
  const reply = page.locator('.chat-reply article').last()
  await expect(reply.locator('pre code')).toHaveText('print(1)')
  await expect(reply.locator('pre code')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(reply.locator('pre code')).toHaveCSS('padding', '0px')
  const size = (name: string) =>
    reply.locator(name).evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  const text = await size('p')
  expect(await size('p code')).toBeLessThan(text)
  expect(await size('pre code')).toBeLessThan(text)
})

test.describe('on a phone', { tag: '@chromium' }, () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
  test.use(phone)

  test('chat help leaves keys out', async ({ page }) => {
    await page.route('https://openrouter.ai/**', (route) => route.abort())
    await page.goto('./')
    await expect(page.locator('.live-block').first()).toBeVisible()
    await page.locator('#commands').tap()
    await page.getByRole('combobox').fill('agent chat')
    await page.keyboard.press('Enter')
    await enterKey(page)
    await ask(page, '/help')
    await expect(page.locator('#chat-alert dt')).toHaveText(['/', '/guide'])
    await ask(page, '/search')
    await expect(page.getByRole('button', { name: 'Close search' })).toHaveText('Close')
  })
})
