import { expect, test } from '@playwright/test'
import { list, newNote, open, put, text, type, written } from './typing'

// Every row starts with a note, presses keys and ends with a note.
const rows: [start: string, keys: string, end: string][] = [
  ['', '$x,. = b.,$', '$\\mathbf{x} = \\mathbf{b}$‸'],
  ['', '$\\al<Tab>,.', '$\\boldsymbol{\\alpha}‸$'],
  ['', '$x,.hat', '$\\hat{\\mathbf{x}}‸$'],
  ['', '$xhat + \\thetabar', '$\\hat{x} + \\bar{\\theta}‸$'],
  ['', '$x \\in Rbb^n', '$x \\in \\mathbb{R}^n‸$'],
  ['', '$Lcal(x)', '$\\mathcal{L}(x)‸$'],
  ['', '$\\fr<Tab>x,.<Tab>yhat<Tab>', '$\\frac{\\mathbf{x}}{\\hat{y}}‸$'],
  ['$$\n‸\n$$', 'A,.x,. = b,..', '$$\n\\mathbf{A}\\mathbf{x} = \\mathbf{b}.‸\n$$'],
  // The comma in front of dots belongs to the list.
  ['', '$x_1,...,x_n', '$x_1,\\dots,x_n‸$'],
  ['', '$x_1,..,x_n', '$x_1,..,x_n‸$'],
  ['', '$a...b', '$a\\dots b‸$'],
  ['', '$a,...,.', '$a,\\dots,.‸$'],
  // After a number, there is no second dollar yet.
  ['', '$1, ..., n$', '$1, \\dots, n$‸'],
  ['', '$0,...,m,.', '$0,\\dots,\\mathbf{m}‸'],
  ['', '$2a,. + 3bhat$', '$2\\mathbf{a} + 3\\hat{b}$‸'],
  ['', '$2X^TXw,. - \\text{abc}y,.$', '$2X^TX\\mathbf{w} - \\text{abc}\\mathbf{y}$‸'],
  // Quotes hold words, and the second one leaves them.
  ['', '$x_"max" + 1', '$x_\\text{max} + 1‸$'],
  ['', '$x "if that, ...<Tab> y', '$x \\text{if that, ...} y‸$'],
  ['$$\n‸\n$$', '"for $xhat$ in" y', '$$\n\\text{for $\\hat{x}$ in} y‸\n$$'],
  // Backspace gives back what was typed.
  ['', '$x,.<Backspace>', '$x,.‸$'],
  ['', '$x_1,...<Backspace>', '$x_1,...‸$'],
  ['', '$a...<Backspace>.', '$a....‸$'],
  ['', '$x "<Backspace>', '$x "‸$'],
  ['', '$Rbb<Backspace><Backspace>', '$Rb‸$'],
  ['', '$xhat <Backspace><Backspace>', '$\\hat{x‸$'],
  // Decimals, amounts, and quotes in words that no quote has opened.
  ['', '$x \\in [0,.5]', '$x \\in [0,.5]‸$'],
  ['', '$Ncal(x,.25)', '$\\mathcal{N}(x,.25)‸$'],
  ['', '$x = [1., 2.]', '$x = [1., 2.]‸$'],
  ['', 'It cost $500... or $1.5M... too much', 'It cost $500... or $1.5M... too much‸'],
  ['', '$P(\\text{the "cat"}) + "a dog"', '$P(\\text{the "cat"}) + \\text{a dog}‸$'],
  // Everything else stays as it is.
  ['', 'what is that, "x,." or Rbb...', 'what is that, "x,." or Rbb...‸'],
  ['', '`xhat` and \\alpha', '`xhat` and \\alpha‸'],
  ['', 'costs $20/month, and that', 'costs $20/month, and that‸'],
  ['', 'He paid "$5" (e.g., what) or $5a, that', 'He paid "$5" (e.g., what) or $5a, that‸'],
  ['', '"$5, $10, ..." or $5/h (e.g., a chat', '"$5, $10, ..." or $5/h (e.g., a chat‸)'],
  ['', '$\\hbar \\cdot \\mathbb{R}', '$\\hbar \\cdot \\mathbb{R}‸$'],
  ['', '$\\operatorname{that}', '$\\operatorname{that}‸$'],
  ['$$\n‸\n$$', '\\label{eq:xhat}', '$$\n\\label{eq:xhat}‸\n$$'],
]

for (const vim of [true, false])
  test(`shorthands work in formulas and nowhere else ${vim ? 'with' : 'without'} Vim`, async ({
    page,
  }) => {
    await open(page, vim)
    for (const [start, keys, end] of rows) {
      await put(page, start, vim)
      await type(page, keys)
      expect.soft(await written(page), `${keys} in ${start}`).toBe(end)
      await expect.soft(list(page), keys).toBeHidden()
    }
  })

test('a dot in Vim repeats a shorthand', async ({ page }) => {
  await open(page)
  await put(page, '‸\n')
  await type(page, '$x_1,.hat + "if"$<Escape>j.')
  expect(await written(page)).toBe(
    '$\\hat{\\mathbf{x}}_1 + \\text{if}$\n$\\hat{\\mathbf{x}}_1 + \\text{if}‸$',
  )
})

test('one undo brings back what was typed', async ({ page }) => {
  await open(page, false)
  await newNote(page, 'Undo')
  await type(page, '$a + x,.')
  expect(await written(page)).toBe('$a + \\mathbf{x}‸$')
  await type(page, '<Control+z>')
  expect(await written(page)).toBe('$a + x,.‸$')
  await type(page, ' y')
  expect(await written(page)).toBe('$a + x,. y‸$')
})

test('quotes wrap a selected part of a formula', async ({ page }) => {
  await open(page, false)
  await put(page, '$x max‸$', false)
  await type(page, '<Shift+ArrowLeft><Shift+ArrowLeft><Shift+ArrowLeft>"')
  expect(await written(page)).toBe('$x \\text{max}‸$')
})

test('shorthands can be turned off by themselves', async ({ page }) => {
  await open(page)
  await type(page, ':plugins<Enter>')
  await page.getByRole('checkbox', { name: 'Math shorthands' }).uncheck()
  await page.keyboard.press('Escape')
  await expect(page.locator('.cm-content')).toBeFocused()
  await put(page, '')
  await type(page, '$x,. "that" ...')
  expect(await text(page)).toBe('$x,. "that" ...$')
})
