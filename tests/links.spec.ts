import { expect, test, type Page } from '@playwright/test'

test.beforeEach(async ({ page, context }) => {
  await context.route('https://example.org/**', (route) => route.fulfill({ body: 'A web page' }))
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
})
async function note(page: Page, path: string, text: string) {
  await page.keyboard.press('Control+o')
  await page.getByRole('combobox').fill(path)
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('#filename')).toHaveText(path + '.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('i')
  await page.keyboard.insertText(text)
  await page.keyboard.press('Escape')
}
async function rename(page: Page, path: string) {
  await page.keyboard.type(':rename')
  await page.keyboard.press('Enter')
  await page.locator('[name=name]').fill(path)
}

test('links open notes, headings and web pages from the keyboard and with Ctrl click', async ({
  page,
}) => {
  const filler = 'Text\n\n'.repeat(60)
  await note(page, 'Research/Target', '# Start\n\n' + filler + '## Deep section\n\nHere')
  await note(
    page,
    'Index',
    'Go [deep](Research/Target.md#deep-section) or [out](https://example.org/a)\n\n[gone](Research/Target.md#nowhere)\n\nLast',
  )
  // The caret is on the last line, so the first line is rendered.
  const deep = page.locator('.live-block a', { hasText: 'deep' })
  await expect(deep).toBeVisible()
  await expect(deep).not.toHaveAttribute('href')
  await deep.click({ modifiers: ['ControlOrMeta'] })
  await expect(page.locator('#filename')).toHaveText('Research/Target.md')
  await expect(page.locator('.cm-activeLine')).toHaveText('## Deep section')
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(page.locator('#filename')).toHaveText('Index.md')

  const [tab] = await Promise.all([
    page.waitForEvent('popup'),
    page.locator('.live-block a', { hasText: 'out' }).click({ modifiers: ['ControlOrMeta'] }),
  ])
  await expect(tab).toHaveURL('https://example.org/a')
  await tab.close()

  // A plain click still edits. The source line then follows the same way.
  await page.locator('.live-block a', { hasText: 'deep' }).click()
  await expect(page.locator('#filename')).toHaveText('Index.md')
  await expect(page.locator('.cm-activeLine')).toContainText('[deep](')
  await page.keyboard.type('$')
  const [again] = await Promise.all([page.waitForEvent('popup'), page.keyboard.type('gf')])
  await again.close()
  await page.keyboard.type('0')
  await page
    .locator('.cm-activeLine')
    .getByText('deep', { exact: true })
    .click({ modifiers: ['ControlOrMeta'] })
  await expect(page.locator('#filename')).toHaveText('Research/Target.md')
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(page.locator('#filename')).toHaveText('Index.md')
  await expect(page.locator('.cm-cursor')).toHaveCount(1)
  await page.keyboard.type('jjgf')
  await expect(page.locator('#filename')).toHaveText('Research/Target.md')
  await expect(page.locator('#toast')).toContainText('There is no heading “nowhere”')
})

test('renaming a note updates the links to it and keeps undo, unless you decline', async ({ page }) => {
  await note(page, 'Other', 'Nothing here')
  await note(page, 'Old', 'See [other](Other.md)')
  await note(page, 'Index', 'Read [old](Old.md#part)')
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(page.locator('#filename')).toHaveText('Old.md')
  await rename(page, 'Archive/New')
  await expect(page.locator('#relink')).toContainText('Update links in 1 other note')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Archive/New.md')
  await expect(page.locator('.cm-content')).toContainText('[other](../Other.md)')
  await expect(page.locator('dialog')).toBeHidden()
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type(':e Index')
  await page.keyboard.press('Enter')
  await expect(page.locator('.cm-content')).toContainText('[old](Archive/New.md#part)')

  await page.keyboard.type(':e Archive/New')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Archive/New.md')
  await page.keyboard.type('A more')
  await page.keyboard.press('Escape')
  await rename(page, 'Final')
  await page.locator('[name=links]').uncheck()
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Final.md')
  await expect(page.locator('dialog')).toBeHidden()
  // The question is about other notes. The links in this one still lead to the same place.
  await expect(page.locator('.cm-content')).toContainText('[other](Other.md) more')
  await page.keyboard.type('u')
  await expect(page.locator('.cm-content')).not.toContainText('more')
  await page.keyboard.type(':e Index')
  await page.keyboard.press('Enter')
  await expect(page.locator('.cm-content')).toContainText('[old](Archive/New.md#part)')
  // Nothing links to this one, so there is nothing to ask.
  await rename(page, 'Contents')
  await expect(page.locator('#relink')).toBeHidden()
})

test('exported pages have working heading links', async ({ page }) => {
  await note(page, 'Export', '# Intro\n\nGo to [the end](#the-end-1)\n\n## The end\n\n## The *end*\n\nx')
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      await page.keyboard.type(':export html')
      await page.keyboard.press('Enter')
    })(),
  ])
  const { readFile } = await import('node:fs/promises')
  const html = await readFile((await file.path())!, 'utf8')
  expect(html).toContain('href="#the-end-1"')
  expect([...html.matchAll(/<h\d id="([^"]+)"/g)].map((match) => match[1])).toEqual([
    'intro',
    'the-end',
    'the-end-1',
  ])
})

test('renaming a widely linked note keeps the earlier drafts of other notes', async ({ page }) => {
  await note(page, 'Thesis', 'A long first draft that matters\n\n' + 'More words\n'.repeat(20))
  await expect(page.locator('#status')).toHaveText('Saved locally')
  await page.keyboard.type('ggdG')
  await expect(page.locator('.cm-content')).not.toContainText('draft')
  await expect(page.locator('#status')).toHaveText('Saved locally')
  await page.locator('#upload').setInputFiles(
    Array.from({ length: 60 }, (_, i) => ({
      name: 'Note ' + i + '.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('See [notation](Notation.md)'),
    })),
  )
  await expect(page.locator('#filename')).toHaveText('Note 59.md')
  await note(page, 'Notation', 'Symbols')
  await rename(page, 'Reference/Notation')
  await expect(page.locator('#relink')).toContainText('Update links in 60 other notes')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Reference/Notation.md')
  await expect(page.locator('dialog')).toBeHidden()
  await page.keyboard.type(':recover')
  await page.keyboard.press('Enter')
  await expect(page.locator('dialog')).toContainText('Thesis.md')
  await expect(page.locator('dialog')).not.toContainText('Note 1.md')
})
