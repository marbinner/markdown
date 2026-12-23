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
  // It never takes away what is there, as Enter does at an empty item.
  await check(page, '> - a\n> - ‸', 'o', '> - a\n> - \n>   x‸')
  await check(page, 'On‸e\n\nTwo', 'o', 'One\nx‸\n\nTwo')
  await check(page, '```\n- a‸b\n```', 'o', '```\n- ab\nx‸\n```')
})

test('counts, a dot and undo work with o in a list', async ({ page }) => {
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
})

test('a new row of an equation does not start like the list that the last one looks like', async ({
  page,
}) => {
  await open(page)
  await check(page, '$$\na\n- b‸c\n$$', 'o', '$$\na\n- bc\nx‸\n$$')
  await check(page, '> $$\n> a\n> + b‸c\n> $$', 'o', '> $$\n> a\n> + bc\n> x‸\n> $$')
  await check(page, '- $$\n  > b‸c\n  $$', 'o', '- $$\n  > bc\n  x‸\n  $$')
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
