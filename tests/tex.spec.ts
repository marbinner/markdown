import { expect, test } from '@playwright/test'
import { list, newNote, open, put, text, type, written } from './typing'

// Every row starts with a note, presses keys and ends with a note.
type Row = [start: string, keys: string, end: string]

const pairs: Row[] = [
  // Brackets and dollars close, and typing the closing mark moves over it.
  ['', '(a', '(a‸)'],
  ['', '(a) [b] c', '(a) [b] c‸'],
  ['', '$x', '$x‸$'],
  ['', '$x$ and', '$x$ and‸'],
  ['', '($f(x', '($f(x‸)$)'],
  ['', '$x$)', '$x$)‸'],
  ['', '$$<ArrowLeft>\\pi', '$\\pi‸$'],
  ['', '$\\{x', '$\\{x‸\\}$'],
  ['', '$\\left(x', '$\\left(x‸\\right)$'],
  ['', '$\\left[0, 1\\right)$', '$\\left[0, 1\\right)$‸'],
  ['', '\\(x', '\\(x‸\\)'],
  // Prices, intervals, smileys, words and code stay as they are.
  ['', '$5', '$5‸'],
  ['', 'US$', 'US$‸'],
  ['', 'from $5 to $10 (or so)', 'from $5 to $10 (or so)‸'],
  ['', '[0,1) and (0, 1]', '[0,1) and (0, 1]‸'],
  ['', ':( ;-) :)', ':( ;-) :)‸'],
  ['', "don't 'quote'", "don't 'quote'‸"],
  ['‸word', '(', '(‸word'],
  ['‸word', '$', '$‸word'],
  ['', '{', '{‸'],
  ['', '`$HOME` or `f(` ', '`$HOME` or `f(` ‸'],
  ['```sh\n‸\n```', 'echo $HOME (', '```sh\necho $HOME (‸\n```'],
  // Backspace removes an empty pair.
  ['', '(<Backspace>', '‸'],
  ['', '$x<Backspace><Backspace>', '‸'],
  ['', '$\\frac{<Backspace>', '$\\frac‸$'],
  ['(a)‸', '<Backspace>', '(a‸'],
  // Two dollars and Enter open an equation.
  ['', '$$<Enter>', '$$\n‸\n$$'],
  ['', '$$<Enter>x^2<Enter>$$', '$$\nx^2\n$$‸'],
  ['', '$$<Enter><Backspace>', '$$‸'],
  ['', '\\[<Enter>x', '\\[\nx‸\n\\]'],
  ['- a\n- ‸', '$$<Enter>x', '- a\n- $$\n  x‸\n  $$'],
  ['> ‸', '$$<Enter>x', '> $$\n> x‸\n> $$'],
  ['$$\nx‸\n$$', '<Enter>', '$$\nx\n‸\n$$'],
  ['$$\nx\n$$‸', '<Enter>', '$$\nx\n$$\n‸'],
  ['$$‸\nx\n$$', '<Enter>', '$$\n‸\nx\n$$'],
  ['', '$$<Enter>x$$', '$$\nx$$‸'],
  // A bracket that stays open has no mark that ends up behind the equation below.
  ['', '(see<Enter><Enter>$$x$$', '(see\n\n$$x$$‸'],
  ['', '(a<Enter>b) c', '(a\nb) c‸'],
  ['$$\n‸\n$$', '(a<Enter>b', '$$\n(a\nb‸)\n$$'],
  // Marks that belong to the next equation stay.
  ['$$\na\n$$\n‸\n$$\nb\n$$', '$$x$$', '$$\na\n$$\n$$x$$‸\n$$\nb\n$$'],
]

const commands: Row[] = [
  ['', '$\\al<Tab>', '$\\alpha‸$'],
  ['', '$\\fr<Tab>1<Tab>2<Tab> + <Tab>.', '$\\frac{1}{2} + $.‸'],
  ['', '$\\sq<Tab>x<Tab><Tab>', '$\\sqrt{x}$‸'],
  ['', '$x^\\inft<Tab>', '$x^\\infty‸$'],
  ['$\\fr‸{a}{b}$', 'a<Tab>', '$\\frac‸{a}{b}$'],
  // Nothing happens outside math.
  ['', 'costs $5 or \\al<Tab>', '  costs $5 or \\al‸'],
  ['', 'C:\\al<Tab>', '  C:\\al‸'],
  // Once a command is complete, Enter is a line break and Tab only closes the list.
  ['$$\n‸\n$$', '\\alpha<Enter>x', '$$\n\\alpha\nx‸\n$$'],
  ['$$\n‸\n$$', 'a \\lt<Enter>x', '$$\na \\lt\nx‸\n$$'],
  ['', '$\\sum<Tab>_{i<Tab>', '$\\sum_{i}‸$'],
  // Environments bring their end and first cells along.
  ['$$\n‸\n$$', '\\begin{ali<Tab>a<Tab>b', '$$\n\\begin{align}\n  a &= b‸\n\\end{align}\n$$'],
  [
    '$$\n‸\n$$',
    '\\beg<Tab>pm<Tab>1<Tab>2<Tab>3<Tab>4<Tab> x',
    '$$\n\\begin{pmatrix}\n  1 & 2 \\\\\n  3 & 4\n\\end{pmatrix} x‸\n$$',
  ],
  [
    '$$\nf = ‸\n$$',
    '\\begin{cases<Tab>1',
    '$$\nf = \\begin{cases}\n  1‸ &  \\\\\n   & \n\\end{cases}\n$$',
  ],
  [
    '',
    '$\\begin{pm<Tab>1<Tab>2<Tab>3<Tab>4<Tab>',
    '$\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}‸$',
  ],
  ['$$\n\\begin{ali‸}\nx\n\\end{align}\n$$', 'gned<Tab>', '$$\n\\begin{aligned}‸\nx\n\\end{align}\n$$'],
  [
    '$$\n\\begin{align}\nx\n‸\n\\end{align}\n$$',
    '\\end{align}<Enter>$$',
    '$$\n\\begin{align}\nx\n\\end{align}\n$$‸',
  ],
  ['$$\n\\begin{align}\nx\n‸\n$$', '\\end{<Tab>', '$$\n\\begin{align}\nx\n\\end{align}‸\n$$'],
  // Whoever types the marks between the cells and the end, too, gets no second ones.
  [
    '',
    '$$<Enter>\\begin{align<Tab>x &\\leq y \\\\<Enter>&= z<Enter>\\end{align}<Enter>$$.',
    '$$\n\\begin{align}\n  x &\\leq y \\\\\n  &= z\n\\end{align}\n$$.‸',
  ],
  [
    '$$\n‸\n$$',
    '\\begin{pm<Tab>1 & 2 \\\\<Enter>3 & 4<Enter>\\end{pmatrix}',
    '$$\n\\begin{pmatrix}\n  1 & 2 \\\\\n  3 & 4\n\\end{pmatrix}‸\n$$',
  ],
  ['', '$\\begin{pm<Tab>1 \\\\ 2 \\end{pmatrix}$', '$\\begin{pmatrix} 1 \\\\ 2 \\end{pmatrix}$‸'],
  [
    '$$\n\\begin{align}\n‸\n\\end{align}\n$$',
    'f &= \\begin{cases<Tab>1 & \\& \\end{cases}',
    '$$\n\\begin{align}\nf &= \\begin{cases}\n  1 & \\& \\end{cases}‸\n\\end{align}\n$$',
  ],
]

for (const vim of [true, false]) {
  const mode = vim ? 'with Vim' : 'without Vim'
  for (const [what, rows] of Object.entries({ 'marks close': pairs, 'commands and Tab work': commands }))
    test(`${what} ${mode}`, async ({ page }) => {
      await open(page, vim)
      for (const [start, keys, end] of rows) {
        await put(page, start, vim)
        await type(page, keys)
        expect.soft(await written(page), `${keys} in ${start}`).toBe(end.includes('‸') ? end : end + '‸')
      }
    })
}

const objects: Row[] = [
  ['a $x‸ + y$ b', 'ci$z', 'a $z‸$ b'],
  ['a‸ $x + y$ b', 'ci$z', 'a $z‸$ b'],
  ['a $x$ and $y‸$ b', 'da$', 'a $x$ and ‸ b'],
  ['a \\(x‸ + y\\) b', 'di$', 'a \\(‸\\) b'],
  ['$$\nx\n+ y‸\n$$', 'ci$z', '$$\nz‸\n$$'],
  ['a\n\n$$\nx‸\n$$\nb', 'da$', 'a\n\n‸\nb'],
  ['\\[ x‸ \\]', 'ci$z', '\\[z‸\\]'],
  ['no ‸math', 'ci$', 'no‸ math'],
  ['$a‸$ $b$', 'ci$z<Escape>f$l.', '$z$ $‸z$'],
  [
    '$$\n\\begin{a}\n\\begin{b} x‸ \\end{b}\n\\end{a}\n$$',
    'die',
    '$$\n\\begin{a}\n\\begin{b}‸\\end{b}\n\\end{a}\n$$',
  ],
  ['$$\n\\begin{a}\nx‸\n\\end{a}\n$$', 'ciez', '$$\n\\begin{a}\nz‸\n\\end{a}\n$$'],
  ['$$\n\\begin{a}\nx‸\n\\end{a}\n$$', 'dae', '$$\n‸\n$$'],
  // In visual mode, and with a yank that is put behind the line.
  ['a $x‸ + y$ b', 'vi$d', 'a $‸$ b'],
  ['a $x‸ + y$ b', 'va$d', 'a ‸ b'],
  ['a $x‸ + y$ b', 'yi$A <Control+r>"', 'a $x + y$ b x + y‸'],
  // A dot repeats what was typed together with the marks that were added.
  ['‸\n', '$x+(y)$<Escape>j.', '$x+(y)$\n$x+(y)‸$'],
  ['‸\n', '$\\fr<Tab>1<Tab>2<Escape>j.', '$\\frac{1}{2}$\n$\\frac{1}{‸2}$'],
  ['a‸bc', 'R($', '($‸c'],
  ['‸\n', '$\\(<Backspace><Backspace><Backspace>[a<Escape>j.', '[a]\n[‸a]'],
  ['‸\n', '(a<Escape>j.', '(a)\n(‸a)'],
  ['‸', '$$<Enter>x<Escape>jo<Escape>.', '$$\nx\n$$\n\n‸'],
  [
    'a‸',
    'o$$<Enter>\\begin{gat<Tab>x<Enter>\\end{gather}<Enter>$$<Escape>.',
    'a\n$$\n\\begin{gather}\n  x\n\\end{gather}\n$$\n$$\n\\begin{gather}\n  x\n\\end{gather}\n$‸$',
  ],
]

test('Vim finds formulas and environments, and repeats what was typed in them', async ({ page }) => {
  await open(page)
  for (const [start, keys, end] of objects) {
    await put(page, start)
    if (!start.startsWith('‸')) await page.keyboard.press('Escape')
    await type(page, keys)
    expect.soft(await written(page), `${keys} in ${start}`).toBe(end)
  }
})

// People who know TeX type every mark themselves and never look at the screen.
const passages = [
  `Let $x \\in \\mathbb{R}$ and $f(x) = \\frac{1}{1 + x^2}$, so $\\int_{0}^{\\infty} f(x) \\, dx = \\pi/2$.
The interval $[0, 1)$ or $(0, 1]$ (see $A_{ij}$) and the set $\\{x : x > 0\\}$ cost $5, and $10.50 (or so).

$$
\\begin{align}
a &= \\left( b + c \\right) \\\\
&= \\left[0, 1\\right) \\label{eq:a}
\\end{align}
$$

By \\eqref{eq:a} and [this](Other%20note.md#part), it's "done" (:-)).`,
  `Text \`$HOME (\` and $\\|x\\|$, **bold $v$**, $a$-module, $]0,1[$, \\(y\\), $\\text{if } x$; [0,1) or a) b).

\\[
f(x) = \\begin{cases} 1 & x > 0 \\\\ 0 & \\text{otherwise} \\end{cases}
\\]

\`\`\`sh
echo $HOME $(ls [ab]) {a,b}
\`\`\`

- $\\lim_{n \\to \\infty} a_n = \\inf\\{a_n\\}$, $f'(x)$, $\\left. f \\right|_0^1$ end`,
]
for (const vim of [true, false])
  test(`typing every mark by hand gives what was typed ${vim ? 'with' : 'without'} Vim`, async ({
    page,
  }) => {
    await open(page, vim)
    for (const passage of passages) {
      await put(page, '', vim)
      await type(page, passage)
      expect(await text(page)).toBe(passage)
    }
    // Slowly enough for the list to open and close along the way.
    const formula = '$$\nx \\in \\mathbb{R} \\setminus \\left\\{\\frac{1}{\\pi}\\right\\}\n$$\n'
    await put(page, '', vim)
    await type(page, formula, 80)
    expect(await text(page)).toBe(formula)
  })

test('undo takes back a suggestion, and then the marks that came with the typing', async ({ page }) => {
  await open(page, false)
  await newNote(page, 'Index')
  await type(page, '$\\fr<Tab>')
  expect(await written(page)).toBe('$\\frac{‸}{}$')
  await type(page, '<Control+z>')
  expect(await written(page)).toBe('$\\fr‸$')
  await type(page, '<Control+z><Control+z><Control+z><Control+z>')
  expect(await written(page)).toBe('‸')
})

test('marks wrap a selection, and pasted text stays as it is', async ({ page }) => {
  await open(page, false)
  for (const [key, wrapped] of Object.entries({
    $: '$a b$',
    '*': '*a b*',
    _: '_a b_',
    '`': '`a b`',
    '(': '(a b)',
    '[': '[a b]',
    '{': '{a b}',
    x: 'x',
  })) {
    await put(page, 'a b', false)
    await type(page, '<Control+a>' + key)
    expect(await text(page), key).toBe(wrapped)
  }
  // The words stay selected, so marks add up.
  await put(page, 'a ', false)
  await type(page, '<Control+a>**')
  expect(await text(page)).toBe('**a** ')

  await put(page, '', false)
  await page.keyboard.insertText('$\\left(x')
  expect(await text(page)).toBe('$\\left(x')
})

test('composed text stays as it is', { tag: '@chromium' }, async ({ page }) => {
  await open(page, false)
  await put(page, '', false)
  const client = await page.context().newCDPSession(page)
  for (const text of ['(', '(か', '(漢'])
    await client.send('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    })
  await client.send('Input.insertText', { text: '(漢' })
  await type(page, 'x')
  expect(await text(page)).toBe('(漢x')
})

test('the preview shows what is typed between marks that are already there', async ({ page }) => {
  await open(page)
  await put(page, 'Above\n\n‸\n\nBelow')
  await type(page, '$$<Enter>\\fr<Tab>1')
  const drawn = page.locator('.math-preview annotation')
  await expect(drawn).toHaveText('\\frac{1}{{\\square}}')
  await type(page, '<Tab>\\alp')
  await expect(list(page)).toBeVisible()
  // A command that is still being chosen is no mistake.
  await expect(page.locator('.math-message')).toHaveCount(1)
  await expect(page.locator('.math-message')).toBeHidden()
  await type(page, '<Tab>')
  await expect(drawn).toHaveText('\\frac{1}{\\alpha}')
  await expect(page.locator('.math-message')).toHaveCount(0)
  await type(page, '<Tab><Tab><Enter>And $\\ov')
  await expect(page.locator('.inline-math-preview annotation')).toHaveText('\\square')
  await expect(page.locator('.inline-math-preview [data-error]')).toHaveCount(0)
})

test('without the plugin, keys only type and Vim forgets its text objects', async ({ page }) => {
  await open(page)
  await type(page, ':plugins<Enter>')
  await page.getByRole('checkbox', { name: 'Fast math typing' }).uncheck()
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('.cm-content')).toBeFocused()
  await put(page, '')
  await type(page, '$\\al(x\n$$\n')
  expect(await written(page)).toBe('$\\al(x\n$$\n‸')
  await put(page, 'a $x‸$ b')
  await type(page, '<Escape>di$')
  expect(await text(page)).toBe('a $x$ b')
})
