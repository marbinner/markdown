import { expect, test, type Page } from '@playwright/test'
import { open, put, text, written } from './typing'

const toast = (page: Page) => page.locator('#toast')
const panel = (page: Page) => page.locator('.cm-vim-panel')
const content = (page: Page) => page.locator('.cm-content')

/** Press a key in normal mode with the cursor at the mark, write a letter and look. */
async function check(page: Page, before: string, key: string, after: string) {
  await put(page, before)
  await page.keyboard.press('Escape')
  await page.keyboard.press(key)
  await page.keyboard.type('x')
  expect(await written(page), JSON.stringify(before) + ' ' + key).toBe(after)
  await page.keyboard.press('Escape')
}

test('o and O go on with a theorem, a quote or a list', async ({ page }) => {
  await open(page)
  await check(page, '> [!proof]\n> On‸e', 'o', '> [!proof]\n> One\n> x‸')
  await check(page, '> [!proof]\n> On‸e', 'O', '> [!proof]\n> x‸\n> One')
  await check(page, '- a‸b\n- c', 'o', '- ab\n- x‸\n- c')
  await check(page, '1. ab\n2. c‸d\n3. e', 'O', '1. ab\n2. x‸\n3. cd\n4. e')
  await check(page, '- [x] a‸b', 'o', '- [x] ab\n- [ ] x‸')
  await check(page, 'a‸b\n\n- c', 'O', 'x‸\nab\n\n- c')
  await check(page, 'On‸e\n\nTwo', 'o', 'One\nx‸\n\nTwo')
  await check(page, '```\n- a‸b\n```', 'o', '```\n- ab\nx‸\n```')
})

test('o and O never take away what is there, as Enter does at an empty item', async ({ page }) => {
  await open(page)
  await check(page, '> - a\n> - ‸', 'o', '> - a\n> - \n> - x‸')
  await check(page, '1. a\n2. \n3. b‸', 'O', '1. a\n2. \n3. x‸\n4. b')
  await check(page, '- [ ] ‸\n- [ ] a', 'o', '- [ ] \n- [ ] x‸\n- [ ] a')
  await check(page, '> a\n> \n> \n> b‸', 'O', '> a\n> \n> \n> x‸\n> b')
  await check(page, '> a\n>\n>‸', 'o', '> a\n>\n>\n> x‸')
  // Two spaces at the end break the line.
  await check(page, '> a‸  \n> b', 'o', '> a  \n> x‸\n> b')
})

test('counts, a dot and undo work with o and O in a list', async ({ page }) => {
  await open(page)
  await put(page, '- a‸b')
  await page.keyboard.press('Escape')
  await page.keyboard.type('2ox')
  await page.keyboard.press('Escape')
  expect(await text(page)).toBe('- ab\n- x\n- x')
  await page.keyboard.type('.')
  expect(await text(page)).toBe('- ab\n- x\n- x\n- x\n- x')
  await page.keyboard.type('uu')
  expect(await text(page)).toBe('- ab')
  await put(page, '- ab\n- c‸d')
  await page.keyboard.press('Escape')
  await page.keyboard.type('3Ox')
  await page.keyboard.press('Escape')
  expect(await text(page)).toBe('- ab\n- x\n- x\n- x\n- cd')
  await page.keyboard.type('u')
  expect(await text(page)).toBe('- ab\n- cd')
})

test('a new row of an equation does not start like the list that the last one looks like', async ({
  page,
}) => {
  await open(page)
  await check(page, '$$\na\n- b‸c\n$$', 'o', '$$\na\n- bc\nx‸\n$$')
  await check(page, '> $$\n> a\n> + b‸c\n> $$', 'o', '> $$\n> a\n> + bc\n> x‸\n> $$')
  await check(page, '- $$\n  > b‸c\n  $$', 'o', '- $$\n  > bc\n  x‸\n  $$')
  await check(page, '> $$\n>   - b‸c\n> $$', 'o', '> $$\n>   - bc\n>   x‸\n> $$')
  // The same with Enter, and a list goes on as before.
  for (const [before, after] of [
    ['$$\na\n- b‸\n$$', '$$\na\n- b\nx‸\n$$'],
    ['> $$\n> a\n> - b‸\n> $$', '> $$\n> a\n> - b\n> x‸\n> $$'],
    ['- b‸', '- b\n- x‸'],
  ]) {
    await put(page, before)
    await page.keyboard.press('Enter')
    await page.keyboard.type('x')
    expect(await written(page), JSON.stringify(before)).toBe(after)
  }
})

test('Vim says in plain words what it cannot find, and screen readers hear it', async ({ page }) => {
  await open(page)
  await page.keyboard.press('Control+f')
  const field = page.getByRole('textbox', { name: 'Find in this note' })
  await expect(field).toBeFocused()
  await expect(panel(page)).toHaveText('/')
  await page.keyboard.type('qqq')
  await page.keyboard.press('Enter')
  await expect(content(page)).toBeFocused()
  await expect(page.getByRole('status').filter({ hasText: 'No match' })).toHaveText('No match for “qqq”')
  await expect(panel(page)).toHaveCount(0)

  await page.keyboard.type('/(\n')
  await expect(toast(page)).toContainText('Vim cannot read the pattern “(”')
  await page.keyboard.type(':')
  await expect(page.getByRole('textbox', { name: 'Command' })).toBeFocused()
  await page.keyboard.type('frobnicate\n')
  await expect(toast(page)).toHaveText('There is no command “:frobnicate”')
  await expect(panel(page)).toHaveCount(0)
  await put(page, 'a a\nb')
  await page.keyboard.press('Escape')
  await page.keyboard.type(':%s/a/c/g\n')
  await expect(toast(page)).toHaveText('Found 2 matches for “a”')
  await page.keyboard.type(':%s/b/c/g\n')
  await expect(toast(page)).toHaveText('Found 1 match for “b”')
  await page.keyboard.type(':%s/b/c/g\n')
  await expect(toast(page)).toHaveText('No match for “b”')
  expect(await text(page)).toBe('c c\nc')
})

test('Vim still records and repeats keys, and asks before it replaces text', async ({ page }) => {
  await open(page)
  await put(page, '‸a\nb\nc')
  await page.keyboard.press('Escape')
  await page.keyboard.type('qq')
  await expect(panel(page)).toHaveText('recording @q')
  await page.keyboard.type('Ax')
  await page.keyboard.press('Escape')
  await page.keyboard.type('jq')
  await expect(panel(page)).toHaveCount(0)
  await page.keyboard.type('2@q')
  expect(await text(page)).toBe('ax\nbx\ncx')
  await page.keyboard.type(':%s/x/y/gc\n')
  await expect(page.getByRole('textbox', { name: 'replace with y' })).toBeFocused()
  await page.keyboard.type('yny')
  await expect(content(page)).toBeFocused()
  expect(await text(page)).toBe('ay\nbx\ncy')
})

test('Vim tells how much it copied from three lines on, and lists stay open', async ({ page }) => {
  await open(page)
  await put(page, '‸a\nb\nc\nd')
  await page.keyboard.press('Escape')
  await page.keyboard.type('yy3yy')
  await expect(toast(page)).toHaveText('3 lines yanked')
  await page.keyboard.type(':registers\n')
  await expect(panel(page)).toContainText('Press ENTER')
})
