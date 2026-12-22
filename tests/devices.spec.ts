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
