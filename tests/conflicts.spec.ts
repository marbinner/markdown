import { test, expect, type Page } from '@playwright/test'
import { connect, open, repository } from './github'

const middle = '\n\nOne\n\nTwo\n\nThree'
const theirs = 'Zorn there' + middle + '\n\nMore'

// Edit the same line here and on another device, then sync.
async function conflict(page: Page) {
  const github = repository({ 'Lemma.md': 'Zorn' + middle, 'Other.md': 'Other' })
  await github.install(page)
  await connect(page)
  await open(page, 'Lemma.md')
  await page.keyboard.type('A here')
  await page.keyboard.press('Escape')
  github.set('Lemma.md', theirs)
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Conflict')
  await expect(page.locator('#filename')).toHaveText('Lemma (local conflict).md')
  return github
}

async function recovered(page: Page, name: RegExp) {
  await page.keyboard.type(':recover')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name }).first().click()
  return page.locator('.draft-preview')
}

test('closing the review keeps the conflict, and this device’s version can win', async ({ page }) => {
  const github = await conflict(page)
  await page.locator('#status').click()
  await expect(page.locator('.cm-merge-a')).toContainText('Zorn there')
  await expect(page.locator('.cm-merge-b')).toContainText('Zorn here')
  await page.keyboard.press('Escape')
  // Closing hands the focus back to the note, and the mark stays.
  await expect(page.locator('#versions')).toHaveCount(0)
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(page.locator('#status')).toHaveText('Conflict')
  await page.keyboard.type(':conflicts')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Use this device’s version' }).click()
  await expect(page.locator('#versions')).toHaveCount(0)
  await expect(page.locator('#status')).not.toHaveText('Conflict')
  // The open draft goes back to its own name with its undo history.
  await expect(page.locator('#filename')).toHaveText('Lemma.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Control+s')
  await expect.poll(() => github.text('Lemma.md')).toBe('Zorn here' + middle)
  await expect(page.locator('#status')).not.toHaveText('Syncing')
  await page.keyboard.press('Control+s')
  await expect.poll(() => [...github.tree.keys()]).toEqual(['Lemma.md', 'Other.md'])
  await page.keyboard.type('u')
  await expect(page.locator('.cm-activeLine')).toHaveText('Zorn')
  await expect(await recovered(page, /^Lemma\.md/)).toHaveText(theirs)
})

test('the other version can win, and the draft stays recoverable', async ({ page }) => {
  const github = await conflict(page)
  await open(page, 'Other.md')
  await page.locator('#status').click()
  await page.getByRole('button', { name: 'Use other device’s version' }).click()
  await expect(page.locator('#versions')).toHaveCount(0)
  // Settling a conflict leaves the note you are working on alone.
  await expect(page.locator('#filename')).toHaveText('Other.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(await recovered(page, /local conflict.*Deleted/)).toHaveText('Zorn here' + middle)
  await page.keyboard.press('Escape')
  await open(page, 'Lemma.md')
  await expect(page.locator('.cm-content')).toContainText('Zorn there')
  await page.keyboard.press('Control+s')
  await expect.poll(() => [...github.tree.keys()]).toEqual(['Lemma.md', 'Other.md'])
  expect(github.text('Lemma.md')).toBe(theirs)
})

test('both versions can stay as separate notes', async ({ page }) => {
  const github = await conflict(page)
  await page.locator('#status').click()
  await expect(page.getByRole('button', { name: 'Keep both notes' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#versions')).toHaveCount(0)
  await expect(page.locator('#status')).toHaveText('Synced')
  await expect(page.locator('#filename')).toHaveText('Lemma (local conflict).md')
  expect([...github.tree.keys()].sort()).toEqual(['Lemma (local conflict).md', 'Lemma.md', 'Other.md'])
})

test('versions can be combined by hand with the keyboard before saving', async ({ page }) => {
  const github = await conflict(page)
  await page.locator('#status').click()
  const mine = page.getByRole('textbox', { name: 'This device’s version, editable' })
  // Take the new last paragraph from the other side, and write the first line anew.
  await page.getByRole('button', { name: 'Copy this part to the right' }).last().focus()
  await page.keyboard.press('Enter')
  await expect(mine).toContainText('More')
  await mine.focus()
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('End')
  await page.keyboard.type(' and there')
  // Escape leaves the text without closing the review.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Save edited version' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#versions')).toHaveCount(0)
  await expect(page.locator('#filename')).toHaveText('Lemma.md')
  await expect(page.locator('.cm-content')).toContainText('Zorn here and there')
  await page.keyboard.press('Control+s')
  await expect.poll(() => github.text('Lemma.md')).toBe('Zorn here and there' + middle + '\n\nMore')
})

test('a version that changes during the review is shown again before anything is saved', async ({
  page,
}) => {
  const github = await conflict(page)
  await page.locator('#status').click()
  await expect(page.locator('.cm-merge-a')).toBeVisible()
  github.set('Lemma.md', 'Zorn elsewhere')
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.locator('#status')).toHaveText('Conflict')
  await expect
    .poll(async () => {
      await page.getByRole('button', { name: 'Use this device’s version' }).click()
      return page.locator('.cm-merge-a').innerText()
    })
    .toContain('Zorn elsewhere')
  await expect(page.locator('#conflict')).toContainText('nothing was saved yet')
})

test('edits in the review survive closing it by accident, and both notes can stay', async ({ page }) => {
  const github = await conflict(page)
  const mine = page.getByRole('textbox', { name: 'This device’s version, editable' })
  await page.locator('#status').click()
  await mine.focus()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(', combined')
  await page.mouse.click(5, 5)
  await expect(page.locator('#versions')).toHaveCount(0)
  // The other version changes in the meantime. It shows up, and the edits stay.
  github.set('Lemma.md', 'Zorn elsewhere' + middle)
  await open(page, 'Lemma.md')
  await page.keyboard.press('Control+s')
  await expect(page.locator('.cm-content')).toContainText('Zorn elsewhere')
  await page.locator('#status').click()
  await expect(page.locator('.cm-merge-a')).toContainText('Zorn elsewhere')
  await expect(mine).toContainText('Three, combined')
  await expect(page.getByRole('button', { name: 'Save edited version' })).toBeVisible()
  await page.getByRole('button', { name: 'Keep both notes' }).click()
  await expect(page.locator('#toast')).toHaveText('Conflict settled.')
  await expect(page.locator('#versions')).toHaveCount(0)
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Control+s')
  await expect
    .poll(() => github.text('Lemma (local conflict).md'))
    .toBe('Zorn here' + middle + ', combined')
  expect(github.text('Lemma.md')).toBe('Zorn elsewhere' + middle)
})

test('a phone shows both versions in one column', async ({ page }) => {
  const github = await conflict(page)
  await page.setViewportSize({ width: 390, height: 780 })
  await page.locator('#status').click()
  await expect(page.locator('.cm-deletedChunk').first()).toContainText('Zorn there')
  await page.getByRole('button', { name: 'Use other', exact: true }).last().click()
  await page.getByRole('button', { name: 'Keep this', exact: true }).click()
  await expect(page.locator('.cm-deletedChunk')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.getByRole('button', { name: 'Save edited version' }).click()
  await expect(page.locator('#versions')).toHaveCount(0)
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+s')
  await expect.poll(() => github.text('Lemma.md')).toBe('Zorn here' + middle + '\n\nMore')
})

test('an edited note that was deleted elsewhere can be kept or deleted', async ({ page }) => {
  const github = repository({ 'A.md': 'one', 'B.md': 'two', 'C.md': 'three' })
  await github.install(page)
  await connect(page)
  // Keep the edits here until the notes are gone there.
  github.refuse = () => 413
  for (const name of ['A.md', 'B.md']) {
    await open(page, name)
    await page.keyboard.type('A changed')
    await page.keyboard.press('Escape')
  }
  github.tree.delete('A.md')
  github.tree.delete('B.md')
  github.refuse = undefined
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Conflict')
  // Sync may still be looking at the second note.
  await expect(async () => {
    await page.keyboard.press('Escape')
    await page.locator('#status').click()
    await expect(page.locator('#more')).toContainText('1 more to review', { timeout: 200 })
  }).toPass()
  await expect(page.locator('#conflict')).toContainText(
    'edited in one place and deleted or renamed in another',
  )
  await expect(page.locator('#versions pre')).toHaveText('one changed')
  await page.getByRole('button', { name: 'Keep this note' }).click()
  await expect(page.locator('#versions pre')).toHaveText('two changed')
  await page.getByRole('button', { name: 'Delete this note' }).click()
  await expect(page.locator('#versions')).toHaveCount(0)
  await expect(page.locator('#status')).not.toHaveText('Conflict')
  await open(page, 'A.md')
  await expect(page.locator('.cm-content')).toHaveText('one changed')
  await expect(await recovered(page, /^B .*Deleted/)).toHaveText('two changed')
})

test('renaming the copy settles a conflict too', async ({ page }) => {
  await conflict(page)
  await page.keyboard.type(' r')
  await page.getByRole('textbox', { name: 'File name' }).fill('Lemma again')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Lemma again.md')
  await expect(page.locator('#status')).not.toHaveText('Conflict')
})

test('two windows call their versions earlier and later', async ({ page, context }) => {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type(':e Shared')
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText('Shared.md')
  await page.keyboard.type('iOriginal')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Saved locally')
  // This window misses what the other one saves.
  const stale = await context.newPage()
  await stale.addInitScript(() => {
    Object.defineProperty(window, 'BroadcastChannel', { value: undefined })
  })
  await stale.goto('./')
  await expect(stale.locator('.cm-content')).toBeFocused()
  await expect(stale.locator('.cm-content')).toContainText('Original')
  await page.keyboard.type('A, first')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#toast')).toHaveText('Saved on this device')
  await expect(page.locator('#status')).toHaveText('Saved locally')
  await stale.keyboard.type('A, second')
  await stale.keyboard.press('Escape')
  await expect(stale.locator('#status')).toHaveText('Conflict')
  await stale.locator('#status').click()
  await expect(stale.locator('#sides')).toHaveText('Later versionEarlier version')
  await expect(stale.locator('.cm-merge-a .cm-changedLine')).toHaveText('Original, second')
  await expect(stale.locator('.cm-merge-b .cm-changedLine')).toHaveText('Original, first')
  // The names stay right after the copy is edited and saved again.
  await stale.keyboard.press('Escape')
  await expect(stale.locator('#versions')).toHaveCount(0)
  await open(stale, 'Shared (local conflict).md')
  await stale.keyboard.type('A!')
  await stale.keyboard.press('Escape')
  await stale.keyboard.press('Control+s')
  await expect(stale.locator('#toast')).toHaveText('Saved on this device')
  await stale.locator('#status').click()
  await expect(stale.locator('#sides')).toHaveText('Later versionEarlier version')
  await stale.getByRole('button', { name: 'Use earlier version' }).click()
  await expect(stale.locator('#versions')).toHaveCount(0)
  await expect(stale.locator('#status')).toHaveText('Saved locally')
  await expect(stale.locator('#filename')).toHaveText('Shared.md')
  await expect(stale.locator('.cm-content')).toHaveText('Original, first!')
  await expect(await recovered(stale, /^Shared\.md/)).toHaveText('Original, second')
})
