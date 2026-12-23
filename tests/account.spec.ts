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
  await expect(page.locator('#body')).toContainText('Older versions come from your backup')
  await page.getByRole('button', { name: 'Set up the backup' }).click()
  await expect(page.locator('#title')).toHaveText('Back up your notes')
})

test('older versions are listed by day, show what changed and can come back', async ({ page }) => {
  const github = repository({ 'Lemma.md': 'Zorn' })
  const at = (time: string) => () => new Date(time).getTime()
  github.now = at('2026-03-04T10:20:00')
  github.set('Lemma.md', 'Zorn\n\nEvery chain is bounded.')
  github.now = at('2026-03-04T16:45:00')
  github.set('Lemma.md', 'Zorn\n\nEvery chain has a bound.')
  // The note got another name later.
  github.now = at('2026-03-05T09:00:00')
  github.change((files) => {
    files.set('Lemma of Zorn.md', files.get('Lemma.md')!)
    files.delete('Lemma.md')
  }, 'Rename Lemma.md to Lemma of Zorn.md')
  github.now = at('2026-03-06T09:00:00')
  github.set('Lemma of Zorn.md', 'Something else')
  github.now = undefined
  await github.install(page)
  await connect(page)
  await open(page, 'Lemma of Zorn.md')
  await page.keyboard.type(' h')
  const rows = page.locator('#history .item')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toBeFocused()
  await expect(page.locator('#history h3').first()).toContainText('2026')
  await page.getByRole('button', { name: 'Show older versions' }).click()
  await expect(page.locator('#history h3')).toHaveCount(4)
  await expect(page.locator('#history section').nth(2).locator('.item')).toHaveCount(2)
  await expect(page.locator('#older')).toBeHidden()
  await rows.nth(3).click()
  await expect(page.locator('#versions')).toContainText('Every chain is bounded.')
  await expect(page.locator('#versions')).toContainText('Something else')
  // Back leads to the same place in the list.
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(rows.nth(3)).toBeFocused()
  await rows.nth(3).click()
  const text = page.getByRole('textbox', { name: 'Markdown editor' })
  await page.getByRole('button', { name: 'Go back to this version' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect(text).toContainText('Every chain is bounded.')
  // It counts like an edit, so it is saved and goes to GitHub.
  await page.keyboard.press('Control+s')
  await expect.poll(() => github.text('Lemma of Zorn.md')).toBe('Zorn\n\nEvery chain is bounded.')
  await page.reload()
  await expect(text).toContainText('Every chain is bounded.')
  await expect(text).toBeFocused()
})

test('Undo after going back to a version works from any note and in the reading view', async ({
  page,
}) => {
  const github = repository({ 'Lemma.md': 'Zorn', 'Other.md': 'Mine' })
  github.set('Lemma.md', 'Something else')
  await github.install(page)
  await connect(page)
  await open(page, 'Other.md')
  await page.keyboard.type('A words')
  await page.keyboard.press('Escape')
  await open(page, 'Lemma.md')
  const text = page.getByRole('textbox', { name: 'Markdown editor' })
  const goBack = async () => {
    await page.keyboard.press('Control+p')
    await page.getByRole('combobox').fill('Version history')
    await page.keyboard.press('Enter')
    await page.locator('#history .item').last().click()
    await page.getByRole('button', { name: 'Go back to this version' }).click()
    await expect(page.locator('#versions')).toHaveCount(0)
  }
  const undo = page.locator('#toast').getByRole('button', { name: 'Undo' })
  await goBack()
  await expect(text).toHaveText('Zorn')
  await open(page, 'Other.md')
  await undo.click()
  await expect(page.locator('#filename')).toHaveText('Lemma.md')
  await expect(text).toHaveText('Something else')
  await page.keyboard.press('Control+Shift+E')
  await expect(page.locator('.cm-reading')).toContainText('Something else')
  await goBack()
  await expect(page.locator('.cm-reading')).toContainText('Zorn')
  await undo.click()
  await expect(page.locator('.cm-reading')).toContainText('Something else')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Synced')
  expect(github.text('Lemma.md')).toBe('Something else')
  expect(github.text('Other.md')).toBe('Mine words')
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
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  const error = page.locator('dialog .error')
  await expect(error).toHaveText(/^GitHub does not know this token\. Copy all of it/)
  status = 0
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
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
  // The sign-in ends while the dialog is open.
  status = 401
  await page.getByRole('button', { name: 'Sync now' }).click()
  await expect(page.locator('#title')).toHaveText('Sign in to GitHub again')
  await expect(page.locator('[name=token]')).toBeVisible()
})

test('a note that GitHub refuses does not count as waiting', async ({ page }) => {
  const github = repository({ 'Lemma.md': 'Zorn', 'Other.md': 'Mine' })
  github.refuse = (path) => (path === 'Lemma.md' ? 413 : undefined)
  await github.install(page)
  await connect(page)
  await open(page, 'Lemma.md')
  await page.keyboard.type('A implies choice')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Sync issue')
  await page.locator('#status').click()
  await expect(page.locator('#details')).toHaveText('Everything else is backed up.')
  await expect(page.locator('#sync-issues li')).toHaveText(/^Lemma\.md · This note is too large/)
})

test('a note that is renamed right after an upload keeps its history', async ({ page }) => {
  const github = repository({ 'Draft.md': 'Zorn' })
  await github.install(page)
  await page.clock.install()
  await connect(page)
  await open(page, 'Draft.md')
  await page.keyboard.type('A implies choice')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+s')
  await expect.poll(() => github.text('Draft.md')).toBe('Zorn implies choice')
  await page.keyboard.type(' r')
  await page.getByLabel('File name').fill('Lemma.md')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Lemma.md')
  await expect(page.locator('dialog')).toBeHidden()
  // Before GitHub knows the new name.
  await page.locator('.cm-content').focus()
  await page.keyboard.type(' h')
  await expect(page.locator('#history .item')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await page.clock.runFor(60000)
  await expect.poll(() => github.text('Lemma.md')).toBe('Zorn implies choice')
  expect(github.text('Draft.md')).toBeUndefined()
  expect(github.commits[0].message.split('\n')[0]).toBe('Rename Draft.md to Lemma.md')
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
  await expect(page.locator('dialog')).toContainText(
    /If its data is cleared, they are gone|Safari deletes them/,
  )
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download all notes as ZIP' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('notes.zip')
  expect(Object.keys(unzipSync(await readFile(await file.path())))).toContain('Gaussian integral.md')
  await expect(page.locator('dialog')).toBeHidden()
})
