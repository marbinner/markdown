import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import { expect, test, type Page } from '@playwright/test'
import { connect, open, openLogin, repository } from './github'

async function command(page: Page, name: string) {
  await page.keyboard.type(':' + name)
  await page.keyboard.press('Enter')
}

test('version history says how to get one', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type(' h')
  await expect(page.locator('#title')).toHaveText('Version history')
  await expect(page.locator('#body')).toContainText('Connect a private repository')
  await page.getByRole('button', { name: 'Connect a repository' }).click()
  await expect(page.locator('#title')).toHaveText('Sign in to GitHub')
})

test('each older version shows when it was made', async ({ page }) => {
  const github = repository({ 'Lemma.md': 'Zorn' })
  await github.install(page)
  await page.route('**/repos/someone/notes/commits?**', (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: [
        {
          sha: 'a'.repeat(40),
          commit: { message: 'Update Lemma.md', author: { date: '2026-03-04T10:20:00Z' } },
        },
      ],
    }),
  )
  await connect(page)
  await open(page, 'Lemma.md')
  await page.keyboard.type(' h')
  const row = page.locator('dialog .item')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('2026')
  await expect(row.locator('small')).toHaveText('aaaaaaa')
  await expect(row).toBeFocused()
})

test('a refused token and a failed sync say what to do', async ({ page }) => {
  const github = repository({ 'Lemma.md': 'Zorn' })
  await github.install(page)
  let status = 401
  await page.route('https://api.github.com/**', (route) =>
    status
      ? route.fulfill({ status, headers: { 'Access-Control-Allow-Origin': '*' }, json: {} })
      : route.fallback(),
  )
  await page.goto('./')
  await openLogin(page)
  await page.locator('[name=repo]').fill('someone/notes')
  await page.locator('[name=token]').fill('expired')
  await page.getByText('Connect private repository').click()
  const error = page.locator('dialog .error')
  await expect(error).toHaveText(/^GitHub did not accept this token\. Check that it has not expired/)
  status = 0
  await page.getByText('Connect private repository').click()
  await expect(page.locator('dialog')).toBeHidden()
  await open(page, 'Lemma.md')
  await expect(page.locator('#status')).toHaveText('Synced')
  status = 500
  await page.locator('.cm-content').focus()
  await command(page, 'sync')
  await expect(page.locator('#status')).toHaveText('Sync failed')
  await page.locator('#status').click()
  await expect(page.locator('#details')).toContainText('GitHub has a problem (500). Try again later.')
  // The sign-in still works, so there is nothing to enter again.
  await expect(page.locator('[name=token]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sync now' })).toBeVisible()
})

test('Cancel in a dialog changes nothing', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type(' r')
  await page.getByLabel('File name').fill('Other.md')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#filename')).toHaveText('Gaussian integral.md')
  await expect(page.locator('.cm-content')).toBeFocused()
})

test('“Saved locally” says what could lose the notes and offers a copy of them', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.locator('#status').click()
  await expect(page.locator('dialog')).toContainText('Clearing this site’s data deletes them.')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download all notes as ZIP' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('notes.zip')
  expect(Object.keys(unzipSync(await readFile(await file.path())))).toContain('Gaussian integral.md')
  await expect(page.locator('dialog')).toBeHidden()
})
