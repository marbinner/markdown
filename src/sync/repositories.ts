import { obstacle, validName, type RepoInfo } from './github.ts'
import { request } from './request.ts'

export type Repository = { repo: string; id: number }
/** One that cannot take notes, and why. */
export type Unfit = Repository & { reason: string }
type Installation = {
  id: number
  html_url?: string
  suspended_at: string | null
  permissions?: { contents?: string }
}

// Follow page numbers on api.github.com only. Never forward a bearer token to a response URL.
async function* pages<T>(token: string, path: string, key: 'installations' | 'repositories') {
  let count = 0
  for (let page = 1; ; page++) {
    const data = await request(token, path + '?per_page=100&page=' + page)
    const entries: T[] = data[key]
    if (!Array.isArray(entries)) throw new Error('Could not load repositories from GitHub.')
    yield* entries
    count += entries.length
    if (!entries.length || count >= data.total_count || !Number.isSafeInteger(data.total_count)) return
  }
}

/** Private repositories where the editor may write, and the page on GitHub that changes which. */
export async function repositories(token: string) {
  const choices = new Map<number, Repository>()
  const unfit = new Map<number, Unfit>()
  let manage: string | undefined
  for await (const app of pages<Installation>(token, '/user/installations', 'installations')) {
    if (app.suspended_at || app.permissions?.contents !== 'write') continue
    if (app.html_url?.startsWith('https://github.com/')) manage ??= app.html_url
    const path = '/user/installations/' + app.id + '/repositories'
    for await (const entry of pages<RepoInfo>(token, path, 'repositories')) {
      const { id, full_name: repo } = entry
      if (!Number.isSafeInteger(id) || id <= 0 || !validName(repo)) continue
      const reason = obstacle(entry)
      if (reason) unfit.set(id, { repo, id, reason })
      else choices.set(id, { repo, id })
    }
  }
  return {
    choices: [...choices.values()].sort((a, b) => a.repo.localeCompare(b.repo)),
    unfit: [...unfit.values()],
    manage,
  }
}
