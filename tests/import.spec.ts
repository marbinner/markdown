import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { connect, open, repository } from './github'

const content = (page: Page) => page.locator('.cm-content')
const filename = (page: Page) => page.locator('#filename')
const summary = (page: Page) => page.locator('#import tr')

test.beforeEach(async ({ page }) => {
  await page.goto('./')
  await expect(content(page)).toBeFocused()
})
async function vim(page: Page, command: string) {
  await page.keyboard.type(':' + command)
  await page.keyboard.press('Enter')
}
async function write(page: Page, path: string, text: string) {
  await vim(page, 'e ' + path)
  await expect(filename(page)).toHaveText(path + '.md')
  await page.keyboard.type('i')
  await page.keyboard.insertText(text)
  await page.keyboard.press('Escape')
  await expect(page.locator('#status')).toHaveText('Saved locally')
}
/** Everything in IndexedDB, by path. */
function saved(page: Page): Promise<Record<string, string>> {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const opening = indexedDB.open('folio:/markdown/')
        opening.onsuccess = () => {
          const all = opening.result.transaction('notes').objectStore('notes').getAll()
          all.onsuccess = () => {
            opening.result.close()
            resolve(Object.fromEntries(all.result.map(({ path, text }) => [path, text])))
          }
        }
      }),
  )
}
const zip = (files: Record<string, string>, name = 'notes.zip') => ({
  name,
  mimeType: 'application/zip',
  buffer: Buffer.from(
    zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)]))),
  ),
})
const loose = (name: string, text: string) => ({
  name,
  mimeType: 'text/markdown',
  buffer: Buffer.from(text),
})

test('a ZIP of all notes brings the same notebook back in a new browser', async ({ page, browser }) => {
  await write(
    page,
    'Analysis/Spectral theorem',
    '# Spectral theorem\n\nSee [rings](../Algebra/Rings.md)',
  )
  await write(page, 'Algebra/Rings', '# Rings\n\nPoincaré, 数学 and $x^2$\n')
  await write(page, 'Index', 'Start [here](Analysis/Spectral%20theorem.md)')
  const [file] = await Promise.all([page.waitForEvent('download'), vim(page, 'export zip')])
  const archive = await file.path()
  const before = await saved(page)
  expect(Object.keys(unzipSync(await readFile(archive)))).toContain('Analysis/Spectral theorem.md')

  const context = await browser.newContext()
  const other = await context.newPage()
  await other.goto(page.url())
  await expect(content(other)).toBeFocused()
  await other.locator('#upload').setInputFiles({
    name: 'notes.zip',
    mimeType: 'application/zip',
    buffer: await readFile(archive),
  })
  await expect(summary(other)).toHaveText('4new notes')
  await other.keyboard.press('Enter')
  await expect(other.locator('#toast')).toHaveText('Imported 4 notes')
  await expect(content(other)).toBeFocused()
  expect(await saved(other)).toEqual(before)

  // Links between folders still lead somewhere.
  await expect(filename(other)).toHaveText('Index.md')
  await other.keyboard.type('0f(l')
  await other.keyboard.type('gf')
  await expect(filename(other)).toHaveText('Analysis/Spectral theorem.md')
  await other.keyboard.type('Gf(l')
  await other.keyboard.type('gf')
  await expect(filename(other)).toHaveText('Algebra/Rings.md')

  // The same file again has nothing to add.
  await other.locator('#upload').setInputFiles(zip(before))
  await expect(other.locator('#toast')).toHaveText('All 4 notes are already here.')
  await context.close()
})

test('notes with another text are saved beside yours, or replace them on request', async ({ page }) => {
  await write(page, 'Limits', 'My limits')
  await write(page, 'Series', 'My series')
  const files = {
    'Limits.md': 'Other limits',
    'Series.md': 'My series',
    'New.md': 'New',
    'plot.png': '…',
  }
  await page.locator('#upload').setInputFiles(zip(files))
  await expect(summary(page)).toHaveText([
    '1new note',
    '1already here with the same text',
    '1different from yoursLimits.md',
    '1left outplot.png is not Markdown or text.',
  ])
  await expect(page.getByRole('button', { name: 'Import 2 notes' })).toBeFocused()
  // Nothing happens until the summary is confirmed.
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(content(page)).toBeFocused()
  expect(Object.keys(await saved(page))).not.toContain('New.md')

  await page.locator('#upload').setInputFiles(zip(files))
  await expect(page.getByRole('button', { name: 'Import 2 notes' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#toast')).toHaveText('Imported 2 notes')
  expect(await saved(page)).toMatchObject({
    'Limits.md': 'My limits',
    'Limits (imported).md': 'Other limits',
    'New.md': 'New',
  })

  // Replacing changes the open note in place and keeps what was just typed.
  await vim(page, 'e Limits')
  await expect(content(page)).toContainText('My limits')
  await page.keyboard.type('A, revised')
  await page.locator('#upload').setInputFiles(zip({ 'Limits.md': 'Third limits' }))
  await page.getByText('Replace mine').click()
  await page.getByRole('button', { name: 'Import 1 note' }).click()
  await expect(content(page)).toHaveText('Third limits')
  await expect(page.locator('#toast')).toHaveText('Imported 1 note')
  await expect(content(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await vim(page, 'recover')
  await page
    .getByRole('button', { name: /^Limits.md/ })
    .first()
    .click()
  await expect(page.locator('.draft-preview')).toHaveText('My limits, revised')
})

test('a failed save is not reported as an import', async ({ page }) => {
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name !== 'notes') return put.call(this, value, key)
      IDBObjectStore.prototype.put = put
      throw new DOMException('Storage full', 'QuotaExceededError')
    }
  })
  await page.locator('#upload').setInputFiles(zip({ 'One.md': 'one', 'Two.md': 'two' }))
  await expect(summary(page)).toHaveText('2new notes')
  await page.keyboard.press('Enter')
  await expect(page.locator('#toast')).toContainText('Could not save on this device.')
  await expect(page.locator('#status')).toHaveText('Save failed')
  // Nothing is lost. The usual way out saves all of it.
  await expect(content(page)).toHaveText('two')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#toast')).toHaveText('Saved on this device')
  expect(await saved(page)).toMatchObject({ 'One.md': 'one', 'Two.md': 'two' })
})

test('more text than the recovery list can keep is never replaced', async ({ page }) => {
  // Stored without compression, so that the archive does not look like a trap.
  const large = (letter: string) => ({
    name: 'notes.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(
      zipSync(
        { 'A.md': strToU8(letter.repeat(6e6)), 'B.md': strToU8(letter.repeat(6e6)) },
        { level: 0 },
      ),
    ),
  })
  await page.locator('#upload').setInputFiles(large('x'))
  await expect(summary(page)).toHaveText('2new notes')
  await page.keyboard.press('Enter')
  await expect(page.locator('#toast')).toHaveText('Imported 2 notes')
  await page.locator('#upload').setInputFiles(large('y'))
  await expect(summary(page)).toHaveText('2different from yoursA.md, B.md')
  await expect(page.getByRole('radio', { name: /^Replace mine/ })).toBeDisabled()
  await expect(page.getByRole('radio', { name: /^Keep both/ })).toBeChecked()
})

test('imported versions of synced notes arrive on GitHub without a conflict', async ({ page }) => {
  const github = repository({ 'Limits.md': 'Old limits', 'Series.md': 'Old series' })
  await github.install(page)
  await connect(page)
  await open(page, 'Series.md')
  await expect(page.locator('#status')).toHaveText('Synced')
  // One note is on GitHub and another waits to be deleted there.
  github.refuse = () => 413
  await vim(page, 'remove')
  await page.getByRole('button', { name: 'Delete note' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await page
    .locator('#upload')
    .setInputFiles(zip({ 'Limits.md': 'New limits', 'Series.md': 'Restored' }))
  await expect(summary(page)).toHaveText(['1new note', '1different from yoursLimits.md'])
  await page.getByText('Replace mine').click()
  await page.getByRole('button', { name: 'Import 2 notes' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  github.refuse = undefined
  await expect(content(page)).toBeFocused()
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Synced')
  expect(github.writes.sort()).toEqual(['PUT Limits.md', 'PUT Series.md'])
  expect([github.text('Limits.md'), github.text('Series.md')]).toEqual(['New limits', 'Restored'])
  // Version history has the old text as well, but the dialog promised this.
  await vim(page, 'recover')
  await expect(page.getByRole('button', { name: /^Limits.md/ })).toBeVisible()
})

test('single files import without questions and never hide what happened', async ({ page }) => {
  const upload = page.locator('#upload')
  await upload.setInputFiles(loose('Proof.md', '# First proof'))
  await expect(filename(page)).toHaveText('Proof.md')
  await upload.setInputFiles(loose('Proof.md', '# Second proof'))
  await expect(filename(page)).toHaveText('Proof (imported).md')
  await expect(page.locator('#toast')).toContainText('since your Proof.md is different')
  await upload.setInputFiles(loose('Proof.md', '# First proof'))
  await expect(filename(page)).toHaveText('Proof.md')
  await expect(page.locator('#toast')).toHaveText('You already have this note.')
  await upload.setInputFiles(loose('Scan.pdf', '%PDF'))
  await expect(page.locator('#toast')).toContainText('Scan.pdf is not Markdown or text.')
  await upload.setInputFiles(['One.txt', 'Two.markdown'].map((name) => loose(name, name)))
  await expect(filename(page)).toHaveText('Two.md')
  await expect(page.locator('#toast')).toHaveText('Imported 2 notes')
  await expect(page.locator('dialog')).toBeHidden()
})

test('a folder keeps its paths, inside its own name or without it', async ({ page }, info) => {
  const root = info.outputPath('Vault')
  for (const [path, text] of Object.entries({
    'Index.md': 'See [rings](Algebra/Rings.md)',
    'Algebra/Rings.md': '# Rings',
    'Algebra/ring.png': '…',
    '.obsidian/app.json': '{}',
  })) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), text)
  }
  const pick = async () => {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.keyboard.press('Control+p').then(async () => {
        await page.getByRole('combobox').fill('import vault')
        await page.keyboard.press('Enter')
      }),
    ])
    await chooser.setFiles(root)
  }
  // Next to other notes, a folder stays together.
  await write(page, 'Mine', 'My own note')
  await pick()
  await expect(summary(page).first()).toHaveText('2new notes')
  await expect(summary(page).last()).toContainText('Vault/Algebra/ring.png is not Markdown or text.')
  await expect(page.getByLabel('Put them in the folder “Vault”')).toBeChecked()
  await expect(page.getByRole('button', { name: 'Import 2 notes' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(filename(page)).toHaveText('Vault/Index.md')
  await expect(page.locator('#toast')).toHaveText('Imported 2 notes')
  await expect(content(page)).toBeFocused()
  await pick()
  await expect(page.locator('#toast')).toHaveText(/^All 2 notes are already here/)
})

test('files and folders can be dropped anywhere, except for pictures', async ({ page }) => {
  const drop = (files: [name: string, type: string][]) =>
    page.locator('.cm-content').evaluate((target, files) => {
      const dataTransfer = new DataTransfer()
      for (const [name, type] of files)
        dataTransfer.items.add(new File(['Text of ' + name], name, { type }))
      const init = { dataTransfer, bubbles: true, cancelable: true }
      const over = new DragEvent('dragover', init)
      target.dispatchEvent(over)
      const visible = !document.querySelector<HTMLElement>('#drop')!.hidden
      const event = new DragEvent('drop', init)
      let reached = false
      target.addEventListener('drop', () => (reached = true), { once: true, capture: true })
      target.dispatchEvent(event)
      return { visible, reached }
    }, files)
  expect(await drop([['Dropped.md', 'text/markdown']])).toEqual({ visible: true, reached: false })
  await expect(filename(page)).toHaveText('Dropped.md')
  await expect(content(page)).toHaveText('Text of Dropped.md')
  await expect(page.locator('#drop')).toBeHidden()
  // The hint goes away when the files leave the window without a drop.
  const hinted = await content(page).evaluate((target) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File([''], 'Dropped.md'))
    target.dispatchEvent(new DragEvent('dragover', { dataTransfer, bubbles: true }))
    return !document.querySelector<HTMLElement>('#drop')!.hidden
  })
  expect(hinted).toBe(true)
  await expect(page.locator('#drop')).toBeHidden()
  // The text decides what to do with a picture.
  expect(await drop([['photo.png', 'image/png']])).toEqual({ visible: false, reached: true })
  await expect(filename(page)).toHaveText('Dropped.md')
  // Other files get an answer.
  expect(await drop([['paper.pdf', 'application/pdf']])).toEqual({ visible: true, reached: false })
  await expect(page.locator('#toast')).toHaveText(
    'No notes to import. paper.pdf is not Markdown or text.',
  )
})

test('a dropped folder is imported like a picked one', { tag: '@chromium' }, async ({ page }, info) => {
  const root = info.outputPath('Vault')
  await mkdir(join(root, '.obsidian'), { recursive: true })
  await mkdir(join(root, 'Algebra'))
  await writeFile(join(root, '.obsidian/app.json'), '{}')
  await writeFile(join(root, 'Algebra/Fields.md'), '# Fields')
  await write(page, 'Mine', 'My own note')
  const devtools = await page.context().newCDPSession(page)
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const)
    await devtools.send('Input.dispatchDragEvent', {
      type,
      x: 600,
      y: 400,
      data: { items: [], files: [root], dragOperationsMask: 1 },
    })
  await expect(summary(page).first()).toHaveText('1new note')
  await expect(summary(page).last()).toContainText('Vault/.obsidian/ is hidden.')
  await page.keyboard.press('Enter')
  await expect(filename(page)).toHaveText('Vault/Algebra/Fields.md')
})
