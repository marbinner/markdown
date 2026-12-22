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
