import { expect, test } from '@playwright/test'
import { list, newNote, open, put, type, written } from './typing'

for (const vim of [true, false]) {
  const mode = vim ? 'with Vim' : 'without Vim'

  test(`keys move in the list, take a suggestion or close it ${mode}`, async ({ page }) => {
    await open(page, vim)
    const selected = list(page).locator('[aria-selected]')
    await put(page, '', vim)
    await type(page, '$\\var')
    await expect(selected).toContainText('\\varepsilon')
    await type(page, '<ArrowDown>')
    await expect(selected).toContainText('\\varphi')
    await type(page, '<Control+n>')
    const third = await selected.innerText()
    await type(page, '<Control+p>')
    await expect(selected).toContainText('\\varphi')
    expect(third).not.toContain('\\varphi')
    await expect(page.locator('dialog')).toBeHidden()
    await type(page, '<Enter>')
    await expect(list(page)).toBeHidden()
    expect(await written(page)).toBe('$\\varphi‸$')

    // Escape closes the list. Vim also leaves insert mode, as it always does.
    await type(page, '\\al')
    await expect(selected).toContainText('\\alpha')
    await type(page, '<Escape>')
    await expect(list(page)).toBeHidden()
    expect(await written(page)).toBe(vim ? '$\\varphi\\a‸l$' : '$\\varphi\\al‸$')
    if (vim) return
    await type(page, 'p')
    await expect(list(page)).toBeVisible()

    // Ctrl P shows the commands again once the list is gone.
    await type(page, '<Escape><Control+p>')
    await expect(page.getByRole('combobox')).toBeFocused()
  })
}

test('an open list takes its keys, however fast they follow a letter', async ({ page }) => {
  await open(page)
  await put(page, '$‸$')
  await type(page, '\\va')
  await expect(list(page)).toBeVisible()
  await page.evaluate(() => {
    const content = document.querySelector('.cm-content') as any
    const { view } = content.cmTile
    view.dispatch({ ...view.state.replaceSelection('r'), userEvent: 'input.type' })
    for (const [key, keyCode] of [
      ['ArrowDown', 40],
      ['Enter', 13],
    ])
      content.dispatchEvent(
        new KeyboardEvent('keydown', {
          key,
          keyCode,
          bubbles: true,
          cancelable: true,
        } as KeyboardEventInit),
      )
  })
  expect(await written(page)).toBe('$\\varphi‸$')
})

test('links and formulas share one list, which stays away from plain text', async ({ page }) => {
  await open(page)
  await newNote(page, 'Target')
  await newNote(page, 'Index')
  await put(page, '')
  await type(page, 'In 5 minutes (or $5) \\')
  await type(page, 'al [a](Tar')
  await expect(list(page).getByRole('option')).toHaveText(['Target.md'])
  await type(page, '<Tab> $\\alp')
  await expect(list(page)).toContainText('\\alpha')
  await type(page, '<Tab>$')
  await expect(list(page)).toBeHidden()
  expect(await written(page)).toBe('In 5 minutes (or $5) \\al [a](Target.md) $\\alpha$‸')
})

test('links offer the headings of a note', async ({ page }) => {
  await open(page)
  await newNote(page, 'Target')
  await put(page, '# First\n\n```\n# Not one\n```\n\n## The $x$ part\n\n## First')
  await newNote(page, 'Index')
  await put(page, '# Here\n\n')
  const options = list(page).getByRole('option')
  await type(page, '[a](Target.md#')
  await expect(options).toHaveText(['First', 'The $x$ part', 'First'])
  await type(page, 'par')
  await expect(options).toHaveText(['The $x$ part'])
  await type(page, '<Enter> [b](#')
  await expect(options).toHaveText(['Here'])
  await type(page, '<Tab>.')
  expect(await written(page)).toBe('# Here\n\n[a](Target.md#the-x-part) [b](#here).‸')
})

test('references offer the labels of the note with their equations', async ({ page }) => {
  await open(page)
  await put(
    page,
    '$$\n\\begin{align}\na &= b \\label{eq:first} \\\\\nc &= d\n\\label{eq:second}\n\\end{align}\n$$\n\n`\\label{code}`\n\nBy ‸',
  )
  await type(page, '\\eqref{')
  await expect(list(page).getByRole('option')).toHaveText([/eq:first\s*a = b/, /eq:second\s*c = d/])
  await type(page, 'sec<Tab>.')
  expect((await written(page)).split('\n').at(-1)).toBe('By \\eqref{eq:second}.‸')
})

test('own macros and commands from the note come before rare ones, with their symbols', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('macros', '\\Hom = \\mathrm{Hom}(#1, #2)'))
  await open(page)
  await put(page, '$\\varkappa$ and ‸')
  const options = list(page).getByRole('option')
  await type(page, '$\\ho')
  const own = options.filter({ hasText: '\\Hom{}{}' })
  await expect(own).toContainText('\\mathrm{Hom}(#1, #2)')
  await expect(own.locator('.katex')).toBeVisible()
  await type(page, '<Backspace><Backspace>va')
  await expect(options).toContainText(['\\varepsilon', '\\varphi', '\\varkappa', '\\vartheta'])
  await type(page, '<Backspace><Backspace>Ho<Tab>A<Tab>B<Tab>')
  expect(await written(page)).toBe('$\\varkappa$ and $\\Hom{A}{B}‸$')
})
