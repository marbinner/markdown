import { test, expect } from '@playwright/test'
import { connect, open, repository } from './github'

test('a lost reply never makes you conflict with yourself', async ({ page }) => {
  const github = repository({ 'Lemma.md': 'Zorn' })
  await github.install(page)
  await connect(page)
  await open(page, 'Lemma.md')
  github.drop = () => {
    github.drop = undefined
    return true
  }
  await page.keyboard.type('A implies')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Sync failed')
  expect(github.text('Lemma.md')).toBe('Zorn implies')
  await page.keyboard.type(' choice')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Synced')
  await expect(page.locator('#filename')).toHaveText('Lemma.md')
  expect(github.text('Lemma.md')).toBe('Zorn implies choice')
  expect([...github.tree.keys()]).toEqual(['Lemma.md'])
})

test('edits to different lines are combined in the open note, with undo intact', async ({ page }) => {
  const github = repository({ 'Lemma.md': '# Lemma\n\nFirst.\n\nLast.' })
  await github.install(page)
  await connect(page)
  await open(page, 'Lemma.md')
  await page.keyboard.type('4GA mine')
  await page.keyboard.press('Escape')
  await page.keyboard.type('GA words')
  github.set('Lemma.md', '# Lemma of Zorn\n\nNew.\n\nFirst.\n\nLast.')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#toast')).toContainText('another device in Lemma.md')
  await expect(page.locator('#status')).toHaveText('Synced')
  expect(github.text('Lemma.md')).toBe('# Lemma of Zorn\n\nNew.\n\nFirst.\n mine\nLast. words')
  expect([...github.tree.keys()]).toEqual(['Lemma.md'])
  // The cursor stays in place, still inserting, and undo only takes back our own edits.
  await expect(page.locator('#mode')).toHaveText('INSERT')
  await page.keyboard.type(' here')
  await page.keyboard.press('Escape')
  await expect(page.locator('.cm-activeLine')).toHaveText('Last. words here')
  await page.keyboard.type('uuuuu')
  await expect(page.locator('.cm-activeLine')).toHaveText('')
  await page.keyboard.press('Control+s')
  await expect.poll(() => github.text('Lemma.md')).toBe('# Lemma of Zorn\n\nNew.\n\nFirst.\n\nLast.')
})

test('a refused note holds back only the deletion that belongs to its own rename', async ({ page }) => {
  const github = repository({ 'Big.md': 'Large', 'Old.md': 'Old' })
  await github.install(page)
  await connect(page)
  github.refuse = (path) => (path.endsWith('Huge.md') ? 413 : undefined)
  await open(page, 'Big.md')
  for (const name of ['Huge.md', 'Deep/Huge.md']) {
    await page.keyboard.type(' r')
    await page.locator('[name=name]').fill(name)
    await page.keyboard.press('Enter')
    await expect(page.locator('#filename')).toHaveText(name)
    await expect(page.locator('.cm-content')).toBeFocused()
  }
  await open(page, 'Old.md')
  await page.keyboard.type(' d')
  await page.locator('#delete').click()
  await expect(page.locator('dialog')).toBeHidden()
  await open(page, 'Deep/Huge.md')
  await page.keyboard.press('Control+s')
  await expect.poll(() => [...github.tree.keys()]).toEqual(['Big.md'])
  await expect(page.locator('#status')).toHaveText('Sync issue')
  github.refuse = undefined
  await page.keyboard.press('Control+s')
  await expect.poll(() => [...github.tree.keys()]).toEqual(['Big.md', 'Deep/Huge.md'])
  await page.keyboard.press('Control+s')
  await expect.poll(() => [...github.tree.keys()]).toEqual(['Deep/Huge.md'])
  expect(github.text('Deep/Huge.md')).toBe('Large')
})

test('a note can be renamed or deleted while it is being uploaded', async ({ page }) => {
  const github = repository({ 'A.md': 'one' })
  let release = () => {}
  await github.install(page)
  await page.route('**/contents/**', async (route) => {
    if (route.request().method() === 'PUT') await new Promise<void>((resolve) => (release = resolve))
    await route.fallback()
  })
  const uploading = () => page.waitForRequest((request) => request.method() === 'PUT')
  await connect(page)
  await open(page, 'A.md')
  let upload = uploading()
  await page.keyboard.type('A two')
  await page.keyboard.press('Control+s')
  await upload
  await page.keyboard.press('Escape')
  await page.keyboard.type(' r')
  await page.locator('[name=name]').fill('B.md')
  await page.keyboard.press('Enter')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#filename')).toHaveText('B.md')
  release()
  await expect.poll(() => github.text('A.md')).toBe('one two')
  await expect(page.locator('#status')).toHaveText('Backup pending')
  upload = uploading()
  await page.keyboard.press('Control+s')
  await upload
  await page.keyboard.type(' d')
  await page.locator('#delete').click()
  await expect(page.locator('dialog')).toBeHidden()
  release()
  await expect(page.locator('#filename')).toHaveText('Gaussian integral.md')
  await expect.poll(() => github.text('B.md')).toBe('one two')
  // The sample note is saved first. Then both files go, one at a time.
  await page.unroute('**/contents/**')
  for (const gone of ['none', 'A.md', 'B.md']) {
    await expect(page.locator('#status')).not.toHaveText('Syncing')
    await page.keyboard.press('Control+s')
    await expect.poll(() => github.tree.has(gone)).toBe(false)
  }
  expect([...github.tree.keys()]).toEqual(['Gaussian integral.md'])
})
