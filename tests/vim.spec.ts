import { expect, test, type Page } from '@playwright/test'
import { open, put, text, type, written } from './typing'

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
  // The blank line below a list belongs to the theorem, not to the list.
  await check(page, '> [!proof]\n> - a\n>‸\n> End', 'o', '> [!proof]\n> - a\n>\n> x‸\n> End')
  await check(page, '> [!proof]\n> - a\n>\n> E‸nd', 'O', '> [!proof]\n> - a\n>\n> x‸\n> End')
})

test('a new line inside an item keeps the item whole and the numbers below', async ({ page }) => {
  await open(page)
  // The equation stays with its item.
  const proof = (text: string) => text.replace('…', '\n   $$\n   y\n   $$\n2. c')
  await check(page, proof('1. a‸…'), 'o', proof('1. a\n   x‸…'))
  await check(page, '1. a\n   b‸\n2. c', 'o', '1. a\n   b\n   x‸\n2. c')
  await check(page, '> 1. a\n>    b‸\n> 2. c', 'O', '> 1. a\n>    x‸\n>    b\n> 2. c')
  await check(page, '1. a\n\n   b‸\n2. c', 'O', '1. a\n\n   x‸\n   b\n2. c')
  await check(page, '1. a\n   - [x] b‸\n2. c', 'O', '1. a\n   - [ ] x‸\n   - [x] b\n2. c')
  await check(page, '- a‸\n  - b\n- c', 'o', '- a\n- x‸\n  - b\n- c')
  // Also after a blank line, and with tabs.
  await check(
    page,
    '1. a‸\n\n   $$\n   y\n   $$\n\n2. c',
    'o',
    '1. a\n   x‸\n\n   $$\n   y\n   $$\n\n2. c',
  )
  await check(page, '1. a‸\n\t$$\n\ty\n\t$$\n2. c', 'o', '1. a\n\tx‸\n\t$$\n\ty\n\t$$\n2. c')
  await check(page, '-\ta‸\n\tb\n- c', 'o', '-\ta\n\tx‸\n\tb\n- c')
  await check(page, '- a‸\n\nb', 'o', '- a\n- x‸\n\nb')
  // Below its other lines, and above a list with numbers in it.
  await check(page, '- [ ] a\n\n  b‸\n\n- [ ] c', 'o', '- [ ] a\n\n  b\n  x‸\n\n- [ ] c')
  await check(page, '- a\n\t$$\n\ty\n\t$$‸\n- c', 'o', '- a\n\t$$\n\ty\n\t$$\n\tx‸\n- c')
  await check(page, '1. a\n   1. b‸\n   2. c\n2. d', 'O', '1. a\n   x‸\n   1. b\n   2. c\n2. d')
  // A number alone is no empty item to take away.
  await check(page, '1.‸\n2.\n3.', 'o', '1.\nx‸\n2.\n3.')
  await check(page, '1. a\n   1.‸', 'o', '1. a\n   1.\n   x‸')
  // The last row of an equation can look like a quote.
  await check(page, '$$\ny\n> z\n$$‸\nb', 'o', '$$\ny\n> z\n$$\nx‸\nb')
  await check(page, '> $$\n> y\n> - z\n> $$‸\n> b', 'o', '> $$\n> y\n> - z\n> $$\n> x‸\n> b')
  // Enter counts only what is a new item.
  for (const [before, after] of [
    ['1. a\n   $$\n   b‸\n   $$\n2. c', '1. a\n   $$\n   b\n   x‸\n   $$\n2. c'],
    ['1. a\n   b‸\n2. c', '1. a\n   b\n   x‸\n2. c'],
    ['1. a‸\n2. c', '1. a\n2. x‸\n3. c'],
    ['1. a\n2. b\n3. ‸\n4. c', '1. a\n2. b\nx‸\n3. c'],
    // An empty row of the equation is still in the item.
    ['1. a\n   $$\n   ‸\n   $$\n2. c', '1. a\n   $$\n   \n   x‸\n   $$\n2. c'],
    ['1. a\n   b\n   ‸\n   $$\n   y\n   $$\n2. c', '1. a\n   b\nx‸\n   $$\n   y\n   $$\n2. c'],
  ]) {
    await put(page, before)
    await page.keyboard.press('Enter')
    await page.keyboard.type('x')
    expect(await written(page), JSON.stringify(before)).toBe(after)
  }
  // Blank lines between the items do not belong into an equation.
  const loose = (row: string) => `1. a\n\n2. b\n\n   $$\n   y${row}\n   $$\n\n3. c`
  await check(page, loose('‸'), 'o', loose('\n   x‸'))
})

test('a new line above a theorem leaves the theorem whole', async ({ page }) => {
  await open(page)
  const theorem = '> [!lemma] Fa‸tou\n> Let'
  const after = theorem.replace('‸', '')
  await check(page, 'a\n\n' + theorem, 'O', 'a\n\nx‸\n' + after)
  await check(
    page,
    '1. a\n\n   > [!lemma] F‸\n   > Let',
    'O',
    '1. a\n\n   x‸\n   > [!lemma] F\n   > Let',
  )
  await check(page, '1. a\n   > [!lemma] F‸\n   > Let', 'O', '1. a\n   x‸\n   > [!lemma] F\n   > Let')
  await check(page, '1. a‸\n   > [!lemma] F\n   > Let', 'o', '1. a\n   x‸\n   > [!lemma] F\n   > Let')
  await check(page, 'a\n\n> q‸\n> r', 'O', 'a\n\n> x‸\n> q\n> r')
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

test('Vim repeats Enter and Backspace in a list as keys, not as what they wrote', async ({ page }) => {
  await open(page)
  const list = '1. a‸\n2. b\n3. c'
  const twice = '1. a\n2. x\n3. y\n4. x\n5. y\n6. b\n7. c'
  const write = async (keys: string) => {
    await put(page, list)
    await page.keyboard.press('Escape')
    await type(page, keys)
    return text(page)
  }
  expect(await write('ox<Enter>y<Escape>.')).toBe(twice)
  expect(await write('2ox<Enter>y<Escape>')).toBe(twice)
  expect(await write('qqox<Enter>y<Escape>q@q')).toBe(twice)
  await put(page, '- a‸\n- b')
  await page.keyboard.press('Escape')
  await type(page, 'o<Backspace>x<Escape>.')
  expect(await text(page)).toBe('- a\n  x\nx\n- b')

  // One undo takes back all of a dot, a count or a macro.
  const once = '1. a\n2. x\n3. y\n4. b\n5. c'
  expect(await write('ox<Enter>y<Escape>5.')).toContain('\n13. y\n')
  await page.keyboard.type('u')
  expect(await text(page)).toBe(once)
  expect(await write('qqox<Enter>y<Escape>q@qu')).toBe(once)
  // The register of the last insert holds what someone typed.
  expect(await write('ox<Enter>(y)<Escape>Go<Control+r>.<Escape>')).toContain('5. c\n6. x\n(y)')
  // A macro knows which of o and O it repeats, whatever came last.
  await put(page, '- a\n  - b\n- c‸\n  - d')
  await page.keyboard.press('Escape')
  await type(page, 'qqox<Escape>qGOz<Escape>gg@q')
  expect(await text(page)).toBe('- a\n- x\n  - b\n- c\n- x\n  - z\n  - d')
})

test('a line break replaces a selection also in a list, and nothing changes while reading', async ({
  page,
}) => {
  await open(page)
  await put(page, '- ‸abc\n- def')
  await page.keyboard.press('Escape')
  await type(page, '0ll<Control+v>jr<Enter>')
  expect(await text(page)).toBe('- \nbc\n- \nef')
  await put(page, '- one ‸AND two')
  await page.keyboard.press('Escape')
  await type(page, 'lviwr<Enter>')
  expect(await text(page)).toBe('- one \n-  two')
  await expect(page.locator('#mode')).toHaveText('NORMAL')
  await type(page, ':reading<Enter>')
  await expect(page.locator('.cm-reading')).toBeVisible()
  await type(page, ':normal o<Enter>')
  await expect(content(page)).toBeFocused()
  expect(await text(page)).toBe('- one \n-  two')
})

test('a new row of an equation does not start like the list that the last one looks like', async ({
  page,
}) => {
  await open(page)
  await check(page, '$$\na\n- b‸c\n$$', 'o', '$$\na\n- bc\nx‸\n$$')
  await check(page, '> $$\n> a\n> + b‸c\n> $$', 'o', '> $$\n> a\n> + bc\n> x‸\n> $$')
  await check(page, '- $$\n  > b‸c\n  $$', 'o', '- $$\n  > bc\n  x‸\n  $$')
  await check(page, '> $$\n>   - b‸c\n> $$', 'o', '> $$\n>   - bc\n>   x‸\n> $$')
  await check(page, '- $$\n    b‸c\n  $$', 'o', '- $$\n    bc\n    x‸\n  $$')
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
  const errors: string[] = []
  page.on('pageerror', ({ message }) => errors.push(message))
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
  await expect(toast(page)).toContainText('Vim cannot read “(”. To find a sign such as (, * or \\, put')
  // The message stands above the field that opens next.
  await page.keyboard.type('/')
  const prompt = (await panel(page).boundingBox())!
  const message = (await toast(page).boundingBox())!
  expect(message.y + message.height).toBeLessThanOrEqual(prompt.y)
  await page.keyboard.press('Escape')
  // TeX in a pattern is an easy mistake. The field closes, and the next keys work in the note.
  for (const typed of ['/\\alpha', ':%s/\\alpha/b/g', ':%s/(a/y/']) {
    await page.keyboard.type(typed + '\n')
    await expect(toast(page)).toContainText(`Vim cannot read “${typed.slice(1)}”.`)
    await expect(toast(page).getByRole('button')).toHaveCount(0)
    await expect(panel(page)).toHaveCount(0)
    await expect(content(page)).toBeFocused()
  }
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

  // A message with a button stays.
  await put(page, '> [!theorem] Fatou\n> Let $f \\ge 0$.')
  await page.keyboard.press('Escape')
  await page.keyboard.type(':review note\n')
  const undo = toast(page).getByRole('button', { name: 'Undo' })
  await expect(undo).toBeVisible()
  // What Vim says goes below it, once.
  for (const [typed, said] of [
    ['/qqq', 'No match for “qqq”'],
    [':%s/(a/y/', 'Vim cannot read “%s/(a/y/”.'],
    ['/\\alpha', 'Vim cannot read “\\alpha”.'],
  ]) {
    await page.keyboard.type(typed + '\n')
    await expect(toast(page).locator('p')).toContainText(said)
    await expect(toast(page)).toContainText('This note is in review')
    await expect(undo).toBeVisible()
    await expect(panel(page)).toHaveCount(0)
  }
  expect(errors).toEqual([])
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
