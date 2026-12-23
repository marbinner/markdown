import { expect, test } from '@playwright/test'
import { ask, enterKey, open, router, writeNote } from './agentMock'

test('a check leaves the settings alone, and later messages can change them', async ({ page }) => {
  const change: [string, object] = ['update_settings', { fontSize: 20 }]
  const { requests } = await router(page, [[change], 'It is fine.', [change], 'Larger now.'])
  await writeNote(page, 'Fatou', '> [!proof]\n> Clear.')
  await open(page)
  await enterKey(page)
  const log = page.locator('#chat-log')
  const size = () => page.locator('.cm-content').evaluate((el) => getComputedStyle(el).fontSize)
  const before = await size()
  await ask(page, '/check-proof')
  await expect(log).toContainText('It is fine.')
  await expect(log.getByText('Failed · update_settings')).toBeVisible()
  expect(JSON.stringify(requests[1].messages.at(-1))).toContain('the settings stay as they are')
  expect(await size()).toBe(before)
  await ask(page, 'Use larger text.')
  await expect(log).toContainText('Larger now.')
  await expect.poll(size).toBe('20px')
})
