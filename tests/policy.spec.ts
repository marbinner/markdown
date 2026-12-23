import { expect, test } from '@playwright/test'
import { open } from './typing'

test('nothing that gets into the page can run or send anything away', async ({ page }) => {
  await page.route('https://example.org/**', (route) =>
    route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, body: 'reached' }),
  )
  await open(page)
  const reached = await page.evaluate(async () => {
    const image = document.createElement('img')
    const failed = new Promise((resolve) => image.addEventListener('error', resolve))
    image.setAttribute('onerror', 'document.body.dataset.ran = "yes"')
    image.src = 'data:image/png;base64,nothing'
    document.body.append(image)
    await failed
    const script = document.createElement('script')
    script.textContent = 'document.body.dataset.ran = "yes"'
    document.body.append(script)
    image.remove()
    return fetch('https://example.org/key').then(
      (reply) => reply.text(),
      () => 'blocked',
    )
  })
  expect(reached).toBe('blocked')
  await expect(page.locator('body')).not.toHaveAttribute('data-ran')
})
