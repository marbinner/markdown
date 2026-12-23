import { expect, type BrowserContext, type Page } from '@playwright/test'
import { fakeGitHub } from './fakeGitHub'

/** The headers that GitHub lets a web page read. */
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers':
    'ETag, Link, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-OAuth-Scopes, X-Accepted-OAuth-Scopes, X-Poll-Interval',
}

/** A private repository for the pages of a test. `null` leaves it empty. */
export function repository(files: Record<string, string> | null = {}) {
  const repo = fakeGitHub(files)
  return Object.assign(repo, {
    async install(target: BrowserContext | Page) {
      await target.route('https://api.github.com/**', async (route) => {
        const request = route.request()
        const asked = request.headers()
        // Playwright cannot send “304 Not Modified” to this browser.
        const context = 'context' in target ? target.context() : target
        if (context.browser()?.browserType().name() === 'webkit') delete asked['if-none-match']
        const {
          drop,
          status,
          json,
          headers: more,
        } = repo.answer({
          method: request.method(),
          url: request.url(),
          body: request.postData() ? request.postDataJSON() : undefined,
          headers: asked,
        })
        if (drop) return route.abort('connectionreset')
        const body = json === undefined ? '' : JSON.stringify(json)
        await route.fulfill({
          headers: { ...headers, 'Content-Type': 'application/json', ...more },
          status,
          body,
        })
      })
    },
  })
}

/** Open the form for a token, which is folded away when the GitHub login works. */
export async function openLogin(page: Page) {
  await expect(page.locator('.cm-content')).toBeVisible()
  await page.locator('#account').click()
  await expect(page.locator('[name=repo]')).toBeAttached()
  if (!(await page.locator('[name=repo]').isVisible())) await page.locator('dialog summary').click()
}

/** Open the editor and sign in with a token. */
export async function connect(page: Page) {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await openLogin(page)
  await page.locator('[name=repo]').fill('someone/notes')
  await page.locator('[name=token]').fill('test-credential')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#account')).toHaveText('Account')
  // The notes arrive after the dialog has closed.
  await expect(page.locator('#status')).not.toHaveText(/Syncing|left/)
}

export async function open(page: Page, path: string) {
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+o')
  await page.getByRole('combobox').fill(path)
  await expect(page.getByRole('option', { selected: true })).toContainText(path)
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText(path)
  await expect(page.locator('.cm-content')).toBeFocused()
}
