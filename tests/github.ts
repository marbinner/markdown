import { expect, type BrowserContext, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'

const metadata = {
  id: 42,
  private: true,
  visibility: 'private',
  permissions: { push: true },
  default_branch: 'main',
}

// A stand-in for a private repository that behaves like Git: versions are named
// after their content, and a write must name the version it replaces.
export function repository(files: Record<string, string> = {}) {
  const tree = new Map<string, string>()
  const blobs = new Map<string, string>()
  const writes: string[] = []
  const repo = {
    tree,
    /** Every accepted write, as "PUT Note.md" or "DELETE Note.md". */
    writes,
    /** Called after a write is stored. Return true to lose the reply. */
    drop: undefined as ((path: string) => boolean) | undefined,
    /** Answer a write with this status instead of storing it. */
    refuse: undefined as ((path: string) => number | undefined) | undefined,
    set(path: string, text: string) {
      const bytes = Buffer.from(text)
      const sha = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
      blobs.set(sha, text)
      tree.set(path, sha)
      return sha
    },
    text: (path: string) => blobs.get(tree.get(path) ?? ''),
    async install(target: BrowserContext | Page) {
      await target.route('https://api.github.com/**', async (route) => {
        const request = route.request()
        const path = decodeURIComponent(new URL(request.url()).pathname).replace(
          '/repos/someone/notes',
          '',
        )
        const headers = { 'Access-Control-Allow-Origin': '*' }
        if (path.startsWith('/contents/')) {
          const name = path.slice('/contents/'.length)
          const { sha, content } = request.postDataJSON()
          const status = repo.refuse?.(name) ?? (tree.get(name) === sha ? 200 : 409)
          if (status !== 200) return route.fulfill({ headers, status, json: {} })
          writes.push(request.method() + ' ' + name)
          if (request.method() === 'DELETE') tree.delete(name)
          else repo.set(name, Buffer.from(content, 'base64').toString())
          if (repo.drop?.(name)) return route.abort('connectionreset')
          return route.fulfill({ headers, json: { content: { sha: tree.get(name) } } })
        }
        if (path.startsWith('/git/trees/')) {
          const entries = [...tree].map(([path, sha]) => ({ path, sha, mode: '100644', type: 'blob' }))
          return route.fulfill({ headers, json: { truncated: false, tree: entries } })
        }
        if (path.startsWith('/git/blobs/')) {
          const text = blobs.get(path.slice('/git/blobs/'.length))
          if (text === undefined) return route.fulfill({ headers, status: 404, json: {} })
          const content = Buffer.from(text).toString('base64')
          return route.fulfill({ headers, json: { encoding: 'base64', content } })
        }
        return route.fulfill({ headers, json: metadata })
      })
    },
  }
  for (const [path, text] of Object.entries(files)) repo.set(path, text)
  return repo
}

/** Open the form for a token, which is folded away when the GitHub login works. */
export async function openLogin(page: Page) {
  await expect(page.locator('.cm-content')).toBeVisible()
  await page.locator('#account').click()
  await expect(page.locator('[name=repo]')).toBeAttached()
  if (!(await page.locator('[name=repo]').isVisible())) await page.locator('dialog summary').click()
}

/** Open the editor and sign in with a token. */
export async function connect(page: Page) {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await openLogin(page)
  await page.locator('[name=repo]').fill('someone/notes')
  await page.locator('[name=token]').fill('test-credential')
  await page.getByText('Connect private repository').click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.locator('#account')).toHaveText('Account')
}

export async function open(page: Page, path: string) {
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+o')
  await page.getByRole('combobox').fill(path)
  await expect(page.getByRole('option', { selected: true })).toContainText(path)
  await page.keyboard.press('Enter')
  await expect(page.locator('#filename')).toHaveText(path)
  await expect(page.locator('.cm-content')).toBeFocused()
}
