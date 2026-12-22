import { expect, test, type Page } from '@playwright/test'
import { connect, open, repository } from './github'

const content = (page: Page) => page.locator('.cm-content')
const filename = (page: Page) => page.locator('#filename')
const lines = (page: Page) => page.locator('.cm-line')

test.use({ locale: 'en-US', timezoneId: 'Pacific/Auckland' })
test.beforeEach(async ({ page }) => {
  // Early morning on March 5 in Auckland is still March 4 in UTC.
  await page.clock.install({ time: new Date('2026-03-04T19:04:00Z') })
  await page.goto('./')
  await expect(content(page)).toBeFocused()
  await vim(page, 'source')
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
}

test('today’s note is created once and then only opened', async ({ page }) => {
  await vim(page, 'daily')
  await expect(filename(page)).toHaveText('Daily/2026-03-05.md')
  await expect(lines(page)).toHaveText(['# Thursday, March 5, 2026', '', ''])
  await expect(content(page)).toBeFocused()
  await page.keyboard.type('iProved the lemma')
  await page.keyboard.press('Escape')
  await vim(page, 'daily')
  await expect(lines(page)).toHaveText(['# Thursday, March 5, 2026', '', 'Proved the lemma'])
  await vim(page, 'e Other')
  await expect(filename(page)).toHaveText('Other.md')
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox').fill('journal')
  await page.keyboard.press('Enter')
  await expect(filename(page)).toHaveText('Daily/2026-03-05.md')
  await expect(lines(page)).toHaveText(['# Thursday, March 5, 2026', '', 'Proved the lemma'])
})

test('daily notes start from a template and lead to each other', async ({ page }) => {
  await write(
    page,
    'Templates/Daily',
    '# {{title}}\n\nPlan: {{cursor}}\n\nWritten at {{time}}, {{mood}}',
  )
  for (const day of ['2026-03-01', '2026-02-27', 'Ideas']) await write(page, 'Daily/' + day, day)
  await vim(page, 'daily')
  await expect(filename(page)).toHaveText('Daily/2026-03-05.md')
  await page.keyboard.type('aread')
  await page.keyboard.press('Escape')
  await expect(lines(page)).toHaveText([
    '# 2026-03-05',
    '',
    'Plan: read',
    '',
    'Written at 08:04, {{mood}}',
  ])

  await vim(page, 'daily previous')
  await expect(filename(page)).toHaveText('Daily/2026-03-01.md')
  await vim(page, 'daily previous')
  await expect(filename(page)).toHaveText('Daily/2026-02-27.md')
  await vim(page, 'daily previous')
  await expect(page.locator('#toast')).toHaveText('There is no earlier daily note.')
  await vim(page, 'daily next')
  await expect(filename(page)).toHaveText('Daily/2026-03-01.md')
  // Anywhere else, the way starts at today.
  await vim(page, 'e Other')
  await vim(page, 'daily previous')
  await expect(filename(page)).toHaveText('Daily/2026-03-01.md')
})

test('a template surrounds the selection and one undo takes it back', async ({ page }) => {
  await write(page, 'Templates/Proof', '**{{title}}**, {{date}}. {{selection}} {{cursor}}∎')
  await write(page, 'Notes/Heine Borel', 'Closed and bounded sets')
  await page.keyboard.type('0wviwU')
  await page.keyboard.type('viw')
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox').fill('insert template')
  await page.keyboard.press('Enter')
  await expect(page.locator('#title')).toHaveText('Insert a note template')
  await page.keyboard.press('Enter')
  await expect(content(page)).toBeFocused()
  await expect(content(page)).toHaveText('Closed **Heine Borel**, 2026-03-05. AND ∎ bounded sets')
  await page.keyboard.type('iAt the cursor ')
  await page.keyboard.press('Escape')
  await expect(content(page)).toHaveText(
    'Closed **Heine Borel**, 2026-03-05. AND At the cursor ∎ bounded sets',
  )
  await page.keyboard.type('u')
  await expect(content(page)).toHaveText('Closed **Heine Borel**, 2026-03-05. AND ∎ bounded sets')
  await page.keyboard.type('u')
  await expect(content(page)).toHaveText('Closed AND bounded sets')
})

test('a note that another device started today takes the place of an untouched one', async ({
  page,
  context,
}) => {
  const github = repository({ 'Index.md': 'Index' })
  await github.install(page)
  await connect(page)
  await open(page, 'Index.md')
  await context.setOffline(true)
  await vim(page, 'daily')
  await expect(filename(page)).toHaveText('Daily/2026-03-05.md')
  github.set('Daily/2026-03-05.md', 'Written on the phone')
  await context.setOffline(false)
  await expect(content(page)).toHaveText('Written on the phone')
  await expect(page.locator('#status')).toHaveText('Synced')
  expect(github.writes).toEqual([])

  // Tomorrow nobody was faster, and the note arrives there with the first words.
  await page.clock.setSystemTime(new Date('2026-03-05T19:04:00Z'))
  await vim(page, 'daily')
  await expect(filename(page)).toHaveText('Daily/2026-03-06.md')
  await page.keyboard.type('iHello')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#status')).toHaveText('Synced')
  // A check that was running can take the first letters along.
  expect([...new Set(github.writes)]).toEqual(['PUT Daily/2026-03-06.md'])
})
