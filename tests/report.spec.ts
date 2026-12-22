import { expect, test, type Page } from '@playwright/test'
import { connect, repository } from './github'

const content = (page: Page) => page.locator('.cm-content')
const toast = (page: Page) => page.locator('#toast')
const report = (page: Page) => page.getByLabel('Report', { exact: true })

async function ready(page: Page) {
  await page.goto('./')
  await expect(content(page)).toBeFocused()
}
async function ex(page: Page, command: string) {
  await expect(content(page)).toBeFocused()
  await page.keyboard.type(':' + command)
  await page.keyboard.press('Enter')
}
/** Throw where nobody catches it, as a mistake in the code would. */
function throwLater(page: Page, message: string) {
  return page.evaluate((message) => {
    setTimeout(() => {
      throw new TypeError(message)
    })
  }, message)
}
/** Count how often a message shows up, since it can be gone before anyone looks. */
function countToasts(page: Page, text: string) {
  return page.evaluate((text) => {
    document.body.dataset.toasts = '0'
    new MutationObserver((changes) => {
      const shown = changes
        .flatMap(({ addedNodes }) => [...addedNodes])
        .filter((node) => node.textContent!.includes(text))
      document.body.dataset.toasts = String(Number(document.body.dataset.toasts) + shown.length)
    }).observe(document.querySelector('#toast')!, { childList: true })
  }, text)
}
const toasts = (page: Page) => page.locator('body').getAttribute('data-toasts')

/** Refuse to save while the session says that the device is full. */
async function fillDevice(page: Page, step: 'transaction' | 'put', later = false) {
  function refuse(step: 'transaction' | 'put') {
    const full = () => sessionStorage.getItem('full') !== null
    const error = () => new DOMException('Full', 'QuotaExceededError')
    const { transaction } = IDBDatabase.prototype
    const { put } = IDBObjectStore.prototype
    if (step === 'transaction')
      IDBDatabase.prototype.transaction = function (stores, mode, options) {
        if (full() && mode === 'readwrite') throw error()
        return transaction.call(this, stores, mode, options)
      }
    else
      IDBObjectStore.prototype.put = function (value, key) {
        if (full() && this.name === 'notes') throw error()
        return put.call(this, value, key)
      }
  }
  if (later) await page.addInitScript(refuse, step)
  else await page.evaluate(refuse, step)
  if (!later) await page.evaluate(() => sessionStorage.setItem('full', ''))
}

test('the problem report shows what it copies and nothing from the notes', async ({ page }) => {
  await page.addInitScript(() => {
    const writeText = async (text: string) => void (document.body.dataset.copied = text)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText } })
  })
  await ready(page)
  await ex(page, 'e Diary/Secret plans')
  await expect(page.locator('#filename')).toHaveText('Diary/Secret plans.md')
  await page.keyboard.press('i')
  await page.keyboard.insertText('My salary is 100 and $x^2$')
  await page.keyboard.press('Escape')
  await expect(page.locator('#status')).toHaveText('Saved locally')
  await throwLater(page, "Cannot read properties of undefined (reading 'length')")
  await throwLater(page, 'Cannot open Diary/Secret plans.md because My salary is 100')
  await expect(toast(page)).toContainText('Something went wrong, but you can keep writing.')
  await page.reload()
  await expect(content(page)).toBeFocused()

  // The palette finds it by what people would say.
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox').fill('something broke')
  await expect(page.getByRole('option').first()).toContainText('Copy problem report')
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('What happened?')).toBeFocused()
  await page.keyboard.type('The outline was empty')
  await expect(report(page)).toContainText('What happened\nThe outline was empty')
  await expect(report(page)).toContainText(/Version: ([\da-f]{8} from \d{4}-\d\d-\d\d|unknown)\n/)
  await expect(report(page)).toContainText('Vim: on')
  await expect(report(page)).toContainText('Notes: 2 with')
  await expect(report(page)).toContainText('Open note: 26 characters, 1 lines')
  await expect(report(page)).toContainText('Sync: Saved locally')
  await expect(report(page)).toContainText(
    "TypeError: Cannot read properties of undefined (reading 'length')",
  )
  await expect(report(page)).not.toContainText(/diary|secret|plans|salary|x\^2|gaussian/i)
  const shown = await report(page).textContent()
  await page.getByRole('button', { name: 'Copy report' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect(toast(page)).toContainText('Problem report copied')
  await expect(page.locator('body')).toHaveAttribute('data-copied', shown!)
})

test('a report can be copied by hand where the browser blocks copying', async ({ page }) => {
  await page.addInitScript(() => {
    const writeText = () => Promise.reject(new DOMException('Denied', 'NotAllowedError'))
    Object.defineProperty(navigator, 'clipboard', { value: { writeText } })
  })
  await ready(page)
  await ex(page, 'bug')
  await expect(report(page)).toContainText('Latest errors\nNone')
  await page.keyboard.type('Nothing')
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('dialog .error')).toContainText('press Ctrl C')
  const selected = await page.evaluate(() => getSelection()!.toString())
  expect(selected).toContain('What happened\nNothing')
  expect(selected).toContain('Latest errors')
})

test('a report waits for its details before it is copied', async ({ page }) => {
  await page.addInitScript(() => {
    const writeText = async (text: string) => void (document.body.dataset.copied = text)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText } })
    const estimate = () =>
      new Promise((resolve) =>
        document.addEventListener('measured', () => resolve({ usage: 5e6, quota: 1e9 })),
      )
    const persisted = async () => true
    Object.defineProperty(navigator, 'storage', { value: { estimate, persisted, persist: persisted } })
  })
  await ready(page)
  await ex(page, 'report')
  await page.keyboard.type('Too quick')
  await page.keyboard.press('Control+Enter')
  await expect(page.getByRole('button', { name: 'Copy report' })).toBeDisabled()
  await page.evaluate(() => document.dispatchEvent(new Event('measured')))
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('body')).toHaveAttribute(
    'data-copied',
    /Too quick[^]*Storage: 5.0 MB of 1000 MB[^]*Latest errors/,
  )
})

test('unexpected errors show one calm message that leads to the report', async ({ page }) => {
  await ready(page)
  await countToasts(page, 'Something went wrong')
  await page.keyboard.type('A')
  await throwLater(page, 'row is undefined')
  await expect(toast(page)).toContainText('Something went wrong, but you can keep writing.')
  // The cursor stays in the text.
  await page.keyboard.type(' still')
  for (let i = 0; i < 3; i++) await throwLater(page, 'row is undefined')
  await page.evaluate(() => void Promise.reject(new Error('Nope')))
  await page.evaluate(() => void Promise.reject(new File([], 'Diary')))
  await expect(content(page)).toContainText('The Gaussian integral still')
  await page.getByRole('button', { name: 'Copy problem report' }).click()
  await expect(report(page)).toContainText('Unexpected error, 4 times\n  TypeError: row is undefined')
  await expect(report(page)).toContainText('Error: Nope')
  await expect(report(page)).not.toContainText('Diary')
  expect(await toasts(page)).toBe('1')
})

test('a preview that cannot be drawn says so once and leaves the text alone', async ({ page }) => {
  await page.addInitScript(() => {
    window.Worker = class {
      constructor() {
        throw new Error('No workers here')
      }
    } as unknown as typeof Worker
  })
  await page.route(/assets\/render-[\w-]+\.js/, (route) => route.abort())
  await ready(page)
  await expect(toast(page)).toHaveText(
    'Could not format this note. Its text is safe. Reload the page to try again.',
  )
  await countToasts(page, 'Formatting')
  await page.keyboard.type('Go')
  await page.keyboard.type('Written without a preview', { delay: 30 })
  await page.keyboard.press('Escape')
  await expect(page.locator('#status')).toHaveText('Saved locally')
  expect(await toasts(page)).toBe('0')
  await page.unroute(/assets\/render-[\w-]+\.js/)
  await ex(page, 'report')
  await expect(report(page)).toContainText('The preview worker failed')
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(content(page)).toContainText('Written without a preview')
})

test.describe('without the copy for offline use', () => {
  test.use({ serviceWorkers: 'block' })
  test('a part that cannot be loaded says what to do', async ({ page }) => {
    await page.route(/assets\/(browser|chat)-[\w-]+\.js/, (route) => route.abort())
    await ready(page)
    await ex(page, 'export zip')
    await expect(toast(page)).toHaveText(
      'Part of the editor could not be loaded. Reload the page and try again.',
    )
    await ex(page, 'agent')
    await expect(toast(page)).toHaveText(
      'Could not open the agent. Part of the editor could not be loaded. Reload the page and try again.',
    )
  })
})

test('a failing save says so once, and the button saves everything', async ({ page }) => {
  await ready(page)
  await countToasts(page, 'Saving failed.')
  await fillDevice(page, 'transaction')
  await page.keyboard.type('A one')
  await expect(page.locator('#status')).toHaveText('Save failed')
  await expect(toast(page)).toContainText(
    'Saving failed. This device has no space left for notes. Keep this window open and try again, or export a copy.',
  )
  await page.keyboard.type(' two three four', { delay: 60 })
  expect(await toasts(page)).toBe('1')
  // The label in the status bar tells it again.
  await page.locator('#status').click()
  await expect.poll(() => toasts(page)).toBe('2')
  await page.evaluate(() => sessionStorage.removeItem('full'))
  await toast(page).getByRole('button', { name: 'Try again' }).click()
  await expect(page.locator('#status')).toHaveText('Saved locally')
  await page.reload()
  await expect(content(page)).toContainText('The Gaussian integral one two three four')
  // The attempts that failed leave no copies behind.
  await page.keyboard.press('Control+b')
  await expect(page.locator('#files button')).toHaveText(['Gaussian integral.md'])
})

for (const step of ['transaction', 'put'] as const)
  test(`text that could not be saved returns on the next start, ${step}`, async ({ page }) => {
    page.on('dialog', (question) => question.accept())
    await fillDevice(page, step, true)
    await ready(page)
    await page.evaluate(() => sessionStorage.setItem('full', ''))
    await page.keyboard.type('A one')
    await expect(page.locator('#status')).toHaveText('Save failed')
    await page.keyboard.type(' two', { delay: 60 })
    // The device is still full, but the notebook opens and says what to do.
    if (step === 'put') {
      await page.reload()
      await expect(toast(page)).toContainText('Your last changes are not back yet.')
      await expect(content(page)).not.toContainText('one two')
    }
    await page.evaluate(() => sessionStorage.removeItem('full'))
    await page.reload()
    await expect(content(page)).toContainText('The Gaussian integral one two')
    await page.keyboard.press('Control+b')
    await expect(page.locator('#files button')).toHaveText(['Gaussian integral.md'])
  })

test('saves that failed leave nothing behind for the next start', async ({ page }) => {
  await ready(page)
  // The device is so full that not even the journal can be cleaned up.
  await fillDevice(page, 'put')
  await page.evaluate(() => {
    const { delete: remove } = IDBObjectStore.prototype
    IDBObjectStore.prototype.delete = function (key) {
      if (sessionStorage.getItem('full') !== null) throw new DOMException('Full', 'QuotaExceededError')
      return remove.call(this, key)
    }
  })
  await page.keyboard.type('A one')
  await expect(page.locator('#status')).toHaveText('Save failed')
  await page.evaluate(() => sessionStorage.removeItem('full'))
  await page.keyboard.type(' two')
  await expect(page.locator('#status')).toHaveText('Saved locally')
  await page.reload()
  await expect(content(page)).toContainText('The Gaussian integral one two')
  await expect(page.locator('#status')).toHaveText('Saved locally')
  await page.keyboard.press('Control+b')
  await expect(page.locator('#files button')).toHaveText(['Gaussian integral.md'])
})

test('a browser that lost its connection to the notes asks for a reload', async ({ page }) => {
  page.on('dialog', (question) => question.accept())
  await ready(page)
  await page.evaluate(() => {
    IDBDatabase.prototype.transaction = () => {
      throw new DOMException('The database connection is closing.', 'InvalidStateError')
    }
  })
  await page.keyboard.type('A one')
  await expect(toast(page)).toContainText(
    'Saving failed. The browser lost its connection to your notes. Export a copy, then reload the page.',
  )
  await page.keyboard.type(' two')
  await page.reload()
  await expect(content(page)).toContainText('The Gaussian integral one two')
  await expect(page.locator('#status')).toHaveText('Saved locally')
})

test('clearing the device forgets the errors as well', async ({ page }) => {
  await repository({ 'Index.md': 'text' }).install(page)
  await connect(page)
  await throwLater(page, 'row is undefined')
  await expect(toast(page)).toContainText('Something went wrong')
  const kept = () => page.evaluate(() => localStorage.getItem('folio:/markdown/problems'))
  expect(await kept()).toContain('row is undefined')
  await page.locator('#account').click()
  await page.locator('#disconnect').click()
  await page.getByRole('button', { name: 'Clear this device' }).click()
  await expect(page.locator('#account')).toHaveText('Sign in')
  expect(await kept()).toBeNull()
})

test('a notebook that does not open still offers the report', async ({ page }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new TypeError('store is undefined')
    }
  })
  await page.goto('./')
  const dialog = page.locator('dialog')
  await expect(dialog).toContainText('Cannot open this notebook')
  await expect(dialog).toContainText('Something unexpected went wrong.')
  await page.getByRole('button', { name: 'Copy problem report' }).click()
  await expect(report(page)).toContainText('Notebook: could not open')
  await expect(report(page)).toContainText(
    'The notebook could not open\n  TypeError: store is undefined',
  )
  const close = [
    () => page.keyboard.press('Escape'),
    () => page.getByRole('button', { name: 'Close' }).click(),
    () => page.getByRole('button', { name: 'Cancel' }).click(),
  ]
  for (const leave of close) {
    await leave()
    await expect(dialog).toContainText('Cannot open this notebook')
    await page.getByRole('button', { name: 'Copy problem report' }).click()
  }
  await close[0]()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
})
