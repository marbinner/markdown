import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { list, newNote, open, put, text, type } from './typing'

const measure = `# Measure theory

Integrals and limits.

## Convergence

> [!theorem] Monotone convergence \\label{thm:mct}
> Let $f_n$ increase. Then
> $$\\int f = \\lim \\int f_n \\label{eq:mct}$$

> [!theorem] Fatou \\label{thm:fatou}
> Let $f_n \\ge 0$. Then
> $$\\int \\liminf f_n \\le \\liminf \\int f_n \\label{eq:fatou}$$

## Products

$$\\int_X \\int_Y f = \\int_Y \\int_X f \\label{eq:fubini}$$
`

/** Add notes and open the last one. */
async function add(page: Page, notes: Record<string, string>) {
  await page.locator('#upload').setInputFiles(
    Object.entries(notes).map(([name, text]) => ({
      name: name + '.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(text),
    })),
  )
  await expect(page.locator('#filename')).toHaveText(Object.keys(notes).at(-1) + '.md')
  await expect(page.locator('#toast')).toHaveText(`Imported ${Object.keys(notes).length} notes`)
  await expect(page.locator('.cm-content')).toBeFocused()
}
const block = (page: Page, text: string) => page.locator('.live-block p', { hasText: text })
const active = (page: Page) => page.locator('.cm-activeLine')
const filename = (page: Page) => page.locator('#filename')
const card = (page: Page) => page.locator('.link-preview')

test('references show the numbers of another note and lead there', async ({ page }) => {
  await open(page)
  await add(page, {
    'Measure theory': measure,
    Index:
      'Top\n\nBy Theorem \\ref{thm:fatou}, and by \\eqref{eq:fubini}, see [Fatou](Measure%20theory.md#thm:fatou).\n\n' +
      'Mine is $$a \\label{x}$$\n\n$$b \\label{eq:mct}$$\n\nOwn \\eqref{eq:mct}',
  })
  const line = block(page, 'By Theorem')
  await expect(line).toHaveText(
    'By Theorem 2 in Measure theory, and by (3) in Measure theory, see Fatou.',
  )
  await expect(block(page, 'Own')).toHaveText('Own (1)')
  await line
    .locator('.equation-link')
    .first()
    .click({ modifiers: ['ControlOrMeta'] })
  await expect(filename(page)).toHaveText('Measure theory.md')
  await expect(active(page)).toHaveText('> [!theorem] Fatou \\label{thm:fatou}')
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(filename(page)).toHaveText('Index.md')

  await page.keyboard.type('gg2jfqgf')
  await expect(filename(page)).toHaveText('Measure theory.md')
  await expect(active(page)).toContainText('\\label{eq:fubini}')
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(filename(page)).toHaveText('Index.md')
  await page.keyboard.type('f[gf')
  await expect(active(page)).toHaveText('> [!theorem] Fatou \\label{thm:fatou}')
  await page.keyboard.press('Alt+ArrowLeft')

  // Without numbers, a reference shows the name of the label, as it does within a note.
  await page.keyboard.type('gg vn')
  await expect(line).toContainText('By Theorem thm:fatou in Measure theory, and by (eq:fubini) in')
})

test('a label in several notes says so and offers the choice, and one in no note is marked', async ({
  page,
}) => {
  await open(page)
  await add(page, {
    One: '$$a \\label{main}$$',
    Two: 'Text\n\n$$b \\label{main}$$',
    Index: 'Top\n\nBy \\eqref{main} and \\ref{gone}\n\n`\\label{gone}`',
  })
  const line = block(page, 'By')
  await expect(line).toHaveText('By (main) in several notes and gone?')
  const marks = line.locator('.missing')
  await expect(marks.first()).toHaveAttribute('title', /^Several notes have this label/)
  await expect(marks.last()).toHaveAttribute('title', 'No note has this label.')
  await marks.first().click({ modifiers: ['ControlOrMeta'] })
  await expect(page.locator('dialog')).toContainText('Notes with the label “main”')
  await page.getByRole('option', { name: 'Two.md' }).click()
  await expect(filename(page)).toHaveText('Two.md')
  await expect(active(page)).toHaveText('$$b \\label{main}$$')
})

test('a reference follows its label as other notes change, here and in another window', async ({
  page,
  context,
}) => {
  await open(page)
  await add(page, { Lemmas: '> [!lemma] \\label{lem:a}\n> Text', Index: 'Top\n\nBy Lemma \\ref{lem:a}' })
  const line = block(page, 'By')
  await expect(line).toHaveText('By Lemma 1 in Lemmas')
  await page.keyboard.type(':e Lemmas')
  await page.keyboard.press('Enter')
  await expect(filename(page)).toHaveText('Lemmas.md')
  await put(page, '> [!lemma]\n> First\n\n> [!lemma] \\label{lem:a}\n> Text')
  await page.keyboard.press('Escape')
  await page.keyboard.type(':e Index')
  await page.keyboard.press('Enter')
  await expect(line).toHaveText('By Lemma 2 in Lemmas')

  const other = await context.newPage()
  await open(other)
  await other.keyboard.type(':e Lemmas')
  await other.keyboard.press('Enter')
  await expect(filename(other)).toHaveText('Lemmas.md')
  await put(other, '> [!lemma]\n> 1\n\n> [!lemma]\n> 2\n\n> [!lemma] \\label{lem:a}\n> 3')
  await expect(line).toHaveText('By Lemma 3 in Lemmas')
  await put(other, 'Nothing')
  await expect(line).toHaveText('By Lemma lem:a?')
})

test('suggestions offer the labels of other notes after those of this one', async ({ page }) => {
  await open(page)
  await add(page, {
    'Measure theory': measure,
    Copy: '$$c \\label{eq:mct}$$',
    Index: '$$z \\label{eq:own} \\label{eq:fatou}$$\n\n',
  })
  await put(page, '$$z \\label{eq:own} \\label{eq:fatou}$$\n\nBy ‸')
  await type(page, '\\eqref{')
  const options = list(page).getByRole('option')
  await expect(options).toHaveText([
    /^eq:own\s*z$/,
    /^eq:fatou\s*z$/,
    /^thm:mct\s*Measure theory · Theorem \(Monotone conv/,
    /^eq:mct\s*in 2 notes$/,
    /^thm:fatou\s*Measure theory · Theorem \(Fatou\)$/,
    /^eq:fubini\s*Measure theory · \\int_X/,
  ])
  await type(page, 'fub<Tab> and [Fatou](Meas<Tab>')
  await page.keyboard.press('ArrowLeft')
  await type(page, '#')
  await expect(options).toHaveText([
    'Measure theory',
    'Convergence',
    'Products',
    /^thm:mct\s*Theorem/,
    /^eq:mct/,
    /^thm:fatou\s*Theorem \(Fatou\)$/,
    /^eq:fatou/,
    /^eq:fubini/,
  ])
  await type(page, 'thm:f<Tab>.')
  expect((await text(page)).split('\n').at(-1)).toBe(
    'By \\eqref{eq:fubini} and [Fatou](Measure%20theory.md#thm:fatou).',
  )
})

test('exports and print name the other note, and links that cannot work are text', async ({ page }) => {
  await open(page)
  await add(page, {
    'Measure theory': measure,
    Index:
      '# Here\n\n> [!lemma] \\label{lem:a}\n> By Theorem \\ref{thm:fatou}, [Fatou](Measure%20theory.md#thm:fatou), ' +
      '[mail](mailto:a@example.org), [me](#here), [no](#nowhere) and [it](#lem:a)',
  })
  const downloading = page.waitForEvent('download')
  await page.keyboard.type(':export html')
  await page.keyboard.press('Enter')
  const html = await readFile(await (await downloading).path(), 'utf8')
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
  const printed = await page.locator('body > article').innerHTML()
  for (const page of [html, printed]) {
    const words = page.slice(page.indexOf('By Theorem')).replace(/<[^>]*>/g, '')
    expect(words).toMatch(/^By Theorem 2 in Measure theory, Fatou, mail, me, no and it\s/)
    const links = [...page.matchAll(/<a [^>]*?href="([^"]*)"/g)].map(([, href]) => href)
    expect(links).toEqual(['mailto:a@example.org', '#here', '#equation:lem:a'])
  }
})

test('backlinks list notes that refer to a label here', async ({ page }) => {
  await open(page)
  await newNote(page, 'Start')
  await add(page, {
    Reference: 'Text\n\nBy \\ref{thm:fatou}',
    Link: '[here](Measure%20theory.md)',
    Own: '$$a \\label{thm:fatou}$$\n\n\\ref{thm:fatou}',
    Code: '`\\ref{thm:fatou}`',
    'Measure theory': measure,
  })
  await page.keyboard.type(':backlinks')
  await page.keyboard.press('Enter')
  const options = page.getByRole('option')
  await expect(options).toHaveCount(2)
  await options.filter({ hasText: 'Reference' }).click()
  await expect(filename(page)).toHaveText('Reference.md')
  await expect(active(page)).toHaveText('By \\ref{thm:fatou}')
})
