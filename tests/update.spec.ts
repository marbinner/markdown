import { expect, test } from '@playwright/test'

// Stand in for a published update. The real worker keeps serving the app.
test('a waiting update is offered, blocked by other windows and restarts the editor', async ({
  page,
  context,
}) => {
  await context.addInitScript(() => {
    const target = new EventTarget()
    const waiting = {
      postMessage(message: string) {
        sessionStorage.setItem('asked', message)
        target.dispatchEvent(new Event('controllerchange'))
      },
    }
    const worker = Object.assign(new EventTarget(), {
      waiting: sessionStorage.getItem('asked') ? null : waiting,
      update: async () => {},
    })
    Object.assign(target, { controller: {}, register: async () => worker })
    Object.defineProperty(navigator, 'serviceWorker', { value: target })
  })
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  const update = page.getByRole('button', { name: 'Update', exact: true })
  await expect(update).toBeVisible()
  const other = await context.newPage()
  await other.goto('./')
  await expect(other.locator('.cm-content')).toBeFocused()
  await update.click()
  await expect(page.locator('#toast')).toHaveText('Close your other editor windows, then update.')
  await other.close()
  await page.locator('.cm-content').focus()
  await page.keyboard.type('iUnsaved words ')
  // Some browsers notice a moment later that the other window has gone.
  await expect(async () => {
    await update.click()
    await expect(update).toBeHidden({ timeout: 1000 })
  }).toPass()
  await expect(page.locator('.cm-content')).toContainText('Unsaved words')
  expect(await page.evaluate(() => sessionStorage.getItem('asked'))).toBe('update')
})
