import { expect, type Page } from '@playwright/test'

// The cursor in the texts of these tests.
const mark = '‸'

/** Replace the open note. Typing goes on at the mark. */
export async function put(page: Page, text: string, vim = true) {
  const at = text.includes(mark) ? text.indexOf(mark) : text.length
  if (vim) await page.keyboard.press('Escape')
  await page.evaluate(
    (insert) => {
      const { view } = (document.querySelector('.cm-content') as any).cmTile
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert } })
    },
    text.replace(mark, ''),
  )
  if (vim) await page.keyboard.type('i')
  await page.evaluate((anchor) => {
    ;(document.querySelector('.cm-content') as any).cmTile.view.dispatch({ selection: { anchor } })
  }, at)
}

/** The note with a mark at the cursor. */
export function written(page: Page) {
  return page.evaluate((mark) => {
    const { view } = (document.querySelector('.cm-content') as any).cmTile
    const { head } = view.state.selection.main
    return view.state.sliceDoc(0, head) + mark + view.state.sliceDoc(head)
  }, mark)
}
export const text = async (page: Page) => (await written(page)).replace(mark, '')

/** Press the keys of some text one by one. Others stand in brackets, such as <Tab>. */
export async function type(page: Page, keys: string, delay = 0) {
  for (const [key] of keys.matchAll(/<[A-Z][\w+]+>|[^]/g))
    // No keyboard of Playwright has quotes such as “ or three dots as one character.
    if (/[^\x00-\x7f]/.test(key)) await page.keyboard.insertText(key)
    else
      await page.keyboard.press(
        key === '\n' ? 'Enter' : key.length > 1 ? key.slice(1, -1) : key === ' ' ? 'Space' : key,
        { delay },
      )
}

export const list = (page: Page) => page.locator('.cm-tooltip-autocomplete')

/** Open the site and wait until its editor takes keys. */
export async function open(page: Page, vim = true) {
  if (!vim) await page.addInitScript(() => localStorage.setItem('vim', 'off'))
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
}

export async function newNote(page: Page, path: string) {
  await page.keyboard.press('Control+o')
  await page.getByRole('combobox').fill(path)
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('#filename')).toHaveText(path + '.md')
  await expect(page.locator('.cm-content')).toBeFocused()
}
