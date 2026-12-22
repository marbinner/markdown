import { expect, test, type Page } from '@playwright/test'
import { ask, enterKey, open as openChat, router } from './agentMock'
import { connect, open, repository } from './github'

const content = (page: Page) => page.locator('.cm-content')
const filename = (page: Page) => page.locator('#filename')
const list = (page: Page) => page.getByRole('group', { name: 'Macros in this note' })
/** The formulas as they are drawn, without their source. */
const drawn = (page: Page) => page.locator('.live-block .katex-html')
const raw = String.raw

async function vim(page: Page, command: string) {
  await page.keyboard.type(':' + command)
  await page.keyboard.press('Enter')
}
async function start(page: Page) {
  await page.goto('./')
  await expect(content(page)).toBeFocused()
}
async function write(page: Page, path: string, text: string) {
  await vim(page, 'e ' + path)
  await expect(filename(page)).toHaveText(path + '.md')
  await page.keyboard.type('i')
  await page.keyboard.insertText(text)
  await page.keyboard.press('Escape')
}

test('macros in the note work everywhere until the plugin is turned off', async ({ page }) => {
  await start(page)
  await write(page, 'Proof', raw`$\norm{f}$ in $\R$` + '\n\n')
  await expect(page.locator('.math-error')).toHaveCount(1)

  // The note starts with the macros from config.json.
  await vim(page, 'macros')
  await expect(filename(page)).toHaveText('Macros.md')
  await expect(list(page).getByRole('button')).toHaveText([/^\\R/, /^\\E/, /^\\P/])
  await page.keyboard.type('o')
  await page.keyboard.insertText(raw`\newcommand{\norm}[1]{\lVert #1 \rVert}`)
  await page.keyboard.press('Escape')
  await expect(list(page).getByRole('button')).toHaveCount(4)
  await vim(page, 'e Proof')
  await expect(page.locator('.math-error')).toHaveCount(0)
  await expect(drawn(page).first()).toHaveText('∥f∥')

  // It opens again as it was, also after a reload.
  await page.reload()
  await expect(content(page)).toBeFocused()
  await expect(drawn(page).first()).toHaveText('∥f∥')
  await vim(page, 'macros')
  await expect(list(page).getByRole('button')).toHaveCount(4)
  await vim(page, 'e Proof')

  const toggle = async () => {
    await vim(page, 'plugins')
    await page.getByRole('checkbox', { name: /Macros note/ }).click()
    await page.keyboard.press('Escape')
    await expect(content(page)).toBeFocused()
  }
  await toggle()
  await expect(page.locator('.math-error')).toHaveText(raw`\norm{f}`)
  await toggle()
  await expect(page.locator('.math-error')).toHaveCount(0)
})

test('the note shows an example of each macro and what is wrong', async ({ page }) => {
  await start(page)
  await write(
    page,
    'Macros',
    raw`Mine

\newcommand{\inner}[2]{\langle #1, #2 \rangle}
\half = \frac{1
\DeclareMathOperator{\tr}{tr}
\odd = \nope
\be = \begin{align}
\tint = \textcolor{#1}{x}`,
  )
  await expect(list(page).getByRole('button')).toHaveText([
    'Line 4: Missing }',
    raw`Line 6: Unknown command \nope`,
    /^\\inner.*⟨x,y⟩$/,
    /^\\tr.*tr$/,
    raw`\odd`,
    raw`\be`,
    /^\\tint/,
  ])
  await list(page).getByText('Line 4').click()
  await expect(content(page)).toBeFocused()
  await expect(page.locator('#position')).toHaveText('Ln 4, Col 1')
  await page.keyboard.type('A}{2}')
  await page.keyboard.press('Escape')
  await expect(list(page).getByRole('button')).toHaveCount(7)
  await expect(list(page).getByRole('button').first()).toHaveText(raw`Line 6: Unknown command \nope`)
  // Other notes have no such list.
  await vim(page, 'e Other')
  await expect(filename(page)).toHaveText('Other.md')
  await expect(list(page)).toBeHidden()
})

test('an example stays within its box and the list within the page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await start(page)
  await write(
    page,
    'Macros',
    raw`\gauss = \int_{-\infty}^{\infty} e^{-x^2} \, dx + \sum_{n=1}^{\infty} \frac{1}{n^2} + \prod_p \frac{1}{1-p^{-s}}`,
  )
  const box = list(page).getByRole('button')
  await expect(box.locator('.katex-html')).toBeVisible()
  const outside = await box.evaluate((button) => {
    const { left, right, top, bottom } = button.getBoundingClientRect()
    return [...button.querySelectorAll('.katex-html .mord')].filter((part) => {
      const inner = part.getBoundingClientRect()
      return inner.left < left || inner.right > right || inner.top < top || inner.bottom > bottom
    }).length
  })
  expect(outside).toBe(0)
  const scroller = page.locator('.cm-scroller')
  expect(await scroller.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
})

test('changes from GitHub and from another window reach the open note', async ({ page, context }) => {
  const github = repository({
    'Macros.md': raw`\N = \mathbb{N}`,
    'Sum.md': raw`$\N \to \M$` + '\n\nEnd',
  })
  await github.install(context)
  await connect(page)
  await open(page, 'Sum.md')
  await page.keyboard.type('G')
  await expect(page.locator('.math-error')).toHaveText(raw`\N \to \M`)
  github.set('Macros.md', raw`\N = \mathbb{N}` + '\n' + raw`\M = \mathcal{M}`)
  await vim(page, 'sync')
  await expect(page.locator('.math-error')).toHaveCount(0)
  await expect(drawn(page)).toHaveText('N→M')

  const other = await context.newPage()
  await start(other)
  await vim(other, 'macros')
  await expect(filename(other)).toHaveText('Macros.md')
  await other.keyboard.type('GA + 1')
  await other.keyboard.press('Escape')
  await expect(drawn(page)).toHaveText('N→M+1')
})

test('the agent knows the macros in the note and draws them in chat', async ({ page }) => {
  const { requests, errors } = await router(page, [raw`The trace is $\tr A$.`])
  await write(page, 'Macros', raw`\DeclareMathOperator{\tr}{tr}`)
  await expect(list(page).getByRole('button')).toHaveCount(1)
  await openChat(page)
  await enterKey(page)
  await ask(page, 'What is this?')
  await expect(page.locator('#chat-log .katex-html').last()).toHaveText('trA')
  expect(JSON.stringify(requests[0].messages[0])).toContain('operatorname{tr}')
  expect(errors).toEqual([])
})
