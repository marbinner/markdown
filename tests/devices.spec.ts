import { test, expect } from '@playwright/test'
import { connect, open, openLogin, repository } from './github'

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
  await page.locator('dialog .danger').click()
  await expect(page.locator('dialog')).toBeHidden()
  await open(page, 'Deep/Huge.md')
  await page.keyboard.press('Control+s')
  await expect.poll(() => [...github.tree.keys()]).toEqual(['Big.md'])
  await expect(page.locator('#status')).toHaveText('Sync issue')
  github.refuse = undefined
  await page.keyboard.press('Control+s')
  // Both sides of a rename go together, so that the text is always there once.
  await expect.poll(() => github.commits[0].message).toContain('Rename Big.md to Deep/Huge.md')
  expect(github.writes).toEqual(['DELETE Old.md', 'DELETE Big.md', 'PUT Deep/Huge.md'])
  expect(github.text('Deep/Huge.md')).toBe('Large')
})

test('a note can be renamed or deleted while it is being uploaded', async ({ page }) => {
  const github = repository({ 'A.md': 'one' })
  let release = () => {}
  let holding = true
  await github.install(page)
  // One note goes by itself. A rename is one step with two files.
  const saves = (method: string) => method === 'PUT' || method === 'PATCH'
  await page.route('https://api.github.com/**', async (route) => {
    if (holding && saves(route.request().method()))
      await new Promise<void>((resolve) => (release = resolve))
    await route.fallback()
  })
  const uploading = () => page.waitForRequest((request) => saves(request.method()))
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
  await page.locator('dialog .danger').click()
  await expect(page.locator('dialog')).toBeHidden()
  release()
  await expect(page.locator('#filename')).toHaveText('Untitled.md')
  await expect.poll(() => github.text('B.md')).toBe('one two')
  holding = false
  await expect(page.locator('#status')).not.toHaveText('Syncing')
  await page.keyboard.press('Control+s')
  // Saving the new empty note keeps it.
  await expect.poll(() => [...github.tree.keys()]).toEqual(['Untitled.md'])
})

test('sync pauses and asks before it empties the notebook', async ({ page }) => {
  const names = Array.from({ length: 12 }, (_, i) => `Note ${i}.md`)
  const github = repository(Object.fromEntries(names.map((name) => [name, 'About ' + name])))
  await github.install(page)
  await connect(page)
  await open(page, 'Note 3.md')
  // A new default branch without any notes.
  github.change((files) => files.clear())
  github.set('README.md', 'Empty branch')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Sync paused')
  await expect(page.locator('#toast')).toContainText('GitHub no longer has 12 of your notes')
  await expect(page.locator('#filename')).toHaveText('Note 3.md')
  // Closing the question changes nothing.
  await page.locator('#status').click()
  await expect(page.locator('#keep-notes')).toBeFocused()
  await expect(page.locator('#missing')).toHaveText(
    'GitHub no longer has 12 of your notes: Note 0.md, Note 1.md, Note 2.md and 9 more.',
  )
  await page.keyboard.press('Escape')
  await expect(page.locator('#status')).toHaveText('Sync paused')
  expect(github.writes).toEqual([])
  await page.locator('#status').click()
  await page.keyboard.press('Enter')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#status')).toHaveText('Synced')
  expect(github.writes.sort()).toEqual(names.map((name) => 'PUT ' + name).sort())
  await expect(page.locator('#filename')).toHaveText('Note 3.md')
  await page.keyboard.press('Control+b')
  for (const name of names) await expect(page.locator('#files')).toContainText(name)
})

test('kept notes recognize their own version when it comes back', async ({ page }) => {
  const github = repository({ 'A.md': 'one', 'B.md': 'two' })
  await github.install(page)
  await connect(page)
  await open(page, 'B.md')
  const files = new Map(github.tree)
  github.change((files) => files.clear())
  // Nothing arrives before the branch is put right.
  github.refuse = () => 409
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Sync paused')
  await page.locator('#status').click()
  await page.locator('#keep-notes').click()
  // It tries a few times first.
  await expect(page.locator('#status')).toHaveText('Sync failed', { timeout: 15000 })
  github.change((now) => files.forEach((sha, path) => now.set(path, sha)))
  github.refuse = undefined
  await open(page, 'A.md')
  await page.keyboard.type('A and more')
  await page.keyboard.press('Control+s')
  await expect.poll(() => github.text('A.md')).toBe('one and more')
  await expect(page.locator('#status')).toHaveText('Synced')
  await expect(page.locator('#filename')).toHaveText('A.md')
})

test('notes that are gone from GitHub leave this device only after agreeing', async ({ page }) => {
  const github = repository({ 'A.md': 'one', 'B.md': 'two', 'C.md': 'three' })
  await github.install(page)
  await connect(page)
  await open(page, 'B.md')
  github.change((files) => files.clear())
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Sync paused')
  await page.locator('#status').click()
  await page.locator('#remove-notes').click()
  await expect(page.locator('#toast')).toContainText('Removed 3 notes')
  await expect(page.locator('#filename')).toHaveText('Untitled.md')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type(':recover')
  await page.keyboard.press('Enter')
  await expect(page.locator('#body .item').filter({ hasText: 'Deleted' })).toHaveCount(3)
})

test('recovery copies hold only text that GitHub does not have', async ({ page }) => {
  const github = repository({ 'Lemma.md': 'Zorn' })
  await github.install(page)
  await connect(page)
  await open(page, 'Lemma.md')
  // Few enough letters that no copy is made between them on a slow computer.
  await page.keyboard.type('A is old')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Synced')
  await page.keyboard.type(':recover')
  await page.keyboard.press('Enter')
  await expect(page.locator('#body')).toContainText('Nothing to recover yet.')
  await page.keyboard.press('Escape')
  // Another device rewrites the text before our next edit is saved there.
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type('A and more')
  await page.keyboard.press('Escape')
  github.set('Lemma.md', 'Something else\n\nAnd a second line')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Conflict')
  await page.keyboard.type(':recover')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: /^Lemma\.md/ }).click()
  await expect(page.locator('.draft-preview')).toHaveText('Zorn is old and more')
})

test('a file list that lags behind does not bring back the older text', async ({ page }) => {
  const github = repository({ 'Lemma.md': 'Zorn' })
  await github.install(page)
  await connect(page)
  await open(page, 'Lemma.md')
  const sha = github.tree.get('Lemma.md')!
  await page.keyboard.type('A implies choice')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Synced')
  expect(github.text('Lemma.md')).toBe('Zorn implies choice')
  // GitHub took the upload but still lists the version before it.
  let lists = 0
  await page.route('https://api.github.com/**/git/trees/**', (route) => {
    lists++
    const tree = [{ path: 'Lemma.md', sha, mode: '100644', type: 'blob' }]
    const headers = { 'Access-Control-Allow-Origin': '*' }
    return route.fulfill({ headers, json: { truncated: false, tree } })
  })
  await page.keyboard.press('Control+s')
  await expect.poll(() => lists).toBeGreaterThan(0)
  await expect(page.locator('#status')).toHaveText('Synced')
  await expect(page.locator('.cm-content')).toHaveText('Zorn implies choice')
})

test('the file list is drawn a few times while many notes arrive, not once for each', async ({
  page,
}) => {
  const names = Array.from({ length: 80 }, (_, i) => `Note ${i}.md`)
  const github = repository(Object.fromEntries(names.map((name) => [name, 'About ' + name])))
  await github.install(page)
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.press('Control+b')
  await expect(page.locator('#files')).toBeVisible()
  await page.evaluate(() => {
    const files = document.querySelector<HTMLElement>('#files')!
    let draws = 0
    new MutationObserver(() => (files.dataset.draws = String(++draws))).observe(files, {
      childList: true,
    })
  })
  await openLogin(page)
  await page.locator('[name=repo]').fill('someone/notes')
  await page.locator('[name=token]').fill('test-credential')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.locator('#files button')).toHaveCount(80)
  expect(Number(await page.locator('#files').getAttribute('data-draws'))).toBeLessThan(40)
})
