import { test } from '@playwright/test'
import { repository, openLogin } from './github'

const log = (page: import('@playwright/test').Page) => {
  page.on('console', (m) => console.log('  console:', m.type(), m.text().slice(0, 300)))
  page.on('pageerror', (e) => console.log('  pageerror:', String(e).slice(0, 300)))
  page.on('requestfailed', (r) => console.log('  failed:', r.method(), r.url(), r.failure()?.errorText))
}
for (const options of [false, true])
  test('login, answer OPTIONS ' + options, async ({ page }) => {
    log(page)
    const github = repository({ 'A.md': 'one' })
    await github.install(page)
    page.on('request', (r) => r.url().includes('api.github') && console.log('  request:', r.method(), r.url()))
    if (options)
      await page.route('https://api.github.com/**', (route) =>
        route.request().method() === 'OPTIONS'
          ? route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*, authorization, x-github-api-version, content-type', 'Access-Control-Allow-Methods': 'GET, PUT, DELETE' } })
          : route.fallback(),
      )
    await page.goto('./')
    await page.waitForTimeout(800)
    await openLogin(page)
    await page.locator('[name=repo]').fill('someone/notes')
    await page.locator('[name=token]').fill('test-credential')
    await page.getByText('Connect private repository').click()
    await page.waitForTimeout(1500)
    console.log('RESULT', options, await page.locator('dialog').evaluate((d) => (d as HTMLDialogElement).open + ' ' + d.textContent!.slice(-300)), await page.locator('#account').textContent())
  })

test('a key can be stored', async ({ page }) => {
  await page.goto('./')
  console.log('RESULT key', await page.evaluate(async () => {
    try {
      const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
      return await new Promise((done) => {
        const open = indexedDB.open('probe', 1)
        open.onupgradeneeded = () => open.result.createObjectStore('a')
        open.onsuccess = () => {
          try {
            const put = open.result.transaction('a', 'readwrite').objectStore('a').put({ key }, 1)
            put.onsuccess = () => done('stored')
            put.onerror = () => done('put failed ' + put.error)
          } catch (e) { done('threw ' + e) }
        }
        open.onerror = () => done('open failed')
      })
    } catch (e) { return 'outer ' + e }
  }))
})

test('offline', async ({ page, context }) => {
  log(page)
  await page.goto('./')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.waitForTimeout(1000)
  console.log('RESULT controlled', await page.evaluate(async () => {
    const names = await caches.keys()
    const urls = (await Promise.all(names.map(async (n) => (await (await caches.open(n)).keys()).length)))
    return JSON.stringify({ controller: !!navigator.serviceWorker.controller, names, urls })
  }))
  await context.setOffline(true)
  console.log('RESULT fetch', await page.evaluate(async () => {
    const out: string[] = []
    const c = await caches.open((await caches.keys())[0])
    for (const r of (await c.keys()).slice(0, 4)) out.push(new URL(r.url).pathname + ' ' + (await fetch(r.url).then((x) => x.status, (e) => String(e))))
    const js = (await c.keys()).find((r) => r.url.includes('importNotes') || r.url.includes('import'))
    if (js) out.push(js.url + ' ' + (await import(js.url).then(() => 'imported', (e) => String(e))))
    return out.join('\n')
  }))
  await page.reload().catch((e) => console.log('RESULT reload', String(e).slice(0, 200)))
  await page.waitForTimeout(1000)
  console.log('RESULT after reload', await page.locator('#filename').textContent().catch(() => 'nothing'))
})

test('import and mermaid online', async ({ page }) => {
  log(page)
  await page.goto('./')
  await page.waitForTimeout(800)
  await page.locator('#upload').setInputFiles({ name: 'Live.md', mimeType: 'text/markdown', buffer: Buffer.from('Text\n\n~~~mermaid\nflowchart LR\n A[Start] --> B[End]\n~~~\n\nend') })
  await page.waitForTimeout(3000)
  console.log('RESULT import', await page.locator('#filename').textContent(), await page.locator('.live-block .diagram').count())
})
