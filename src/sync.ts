import { renew } from './auth'
import { GitHub, type Session } from './github'
import { pending, reconcile, uploadOne, type Note } from './notebook'
import type { Store } from './store'

type Hooks = {
  changed: (...notes: Note[]) => Promise<void>
  status: () => void
  message: (text: string) => void
}

export class Sync {
  api?: GitHub
  repo?: string
  busy = false
  problem = ''
  private store: Store
  private hooks: Hooks
  private lastCheck = 0
  private lastWrite = 0
  private retry = 0
  private delay = 30000
  private firstEdit = 0
  private lastEdit = 0
  private requested = false
  private preferred?: string
  private remember = false
  constructor(store: Store, hooks: Hooks) {
    this.store = store
    this.hooks = hooks
    window.addEventListener('online', () => {
      this.retry = 0
      void this.run()
    })
    window.addEventListener('offline', hooks.status)
    window.addEventListener('focus', () => {
      if (Date.now() - this.lastCheck > 15000) void this.run()
    })
    setInterval(() => {
      const now = Date.now()
      if (this.busy || !this.api || this.retry > now) return
      const dirty = this.dirty
      if (dirty && !this.firstEdit) this.edit()
      if (
        (dirty &&
          now - this.lastWrite >= 30000 &&
          (now - this.lastEdit >= 10000 || now - this.firstEdit >= 60000)) ||
        (!dirty && document.visibilityState === 'visible' && now - this.lastCheck >= 60000)
      )
        void this.run()
    }, 1000)
  }
  get dirty() {
    return pending(this.store.notes).length > 0
  }
  edit() {
    this.firstEdit ||= Date.now()
    this.lastEdit = Date.now()
  }
  async init() {
    const session = await this.store.db.get('meta', 'session')
    if (!session) return
    this.repo = session.repo
    if (session.token) {
      this.api = new GitHub(session)
      this.remember = true
    }
  }
  async connect(session: Session, remember: boolean) {
    if (this.busy) throw new Error('Wait for the current sync to finish.')
    const api = new GitHub(session)
    const previous = await this.store.db.get('meta', 'session')
    await api.check()
    if (previous && (previous.id !== session.id || previous.repo !== session.repo))
      throw new Error('Sign out and clear this device before changing repositories.')
    this.remember = remember
    this.api = api
    this.repo = session.repo
    await this.persist()
    this.retry = 0
    await this.run()
  }
  private async persist() {
    const { repo, id } = this.api!.session
    await this.store.db.put(
      'meta',
      this.remember ? this.api!.session : { repo, id, token: '' },
      'session',
    )
  }
  async run(force = false, path?: string) {
    if (path) this.preferred = path
    if (this.busy) {
      this.requested ||= force
      return
    }
    if (!this.api || !navigator.onLine || (!force && this.retry > Date.now())) {
      this.hooks.status()
      return
    }
    this.busy = true
    this.hooks.status()
    try {
      const session = this.api.session
      if (session.expires && session.expires < Date.now() + 120000) {
        this.api.session = await renew(session)
        await this.persist()
      }
      await reconcile(this.store.notes, this.api, this.hooks.changed)
      this.lastCheck = Date.now()
      if (this.dirty && (force || Date.now() - this.lastWrite >= 30000)) {
        const preferred = this.preferred
        this.preferred = undefined
        await uploadOne(this.store.notes, this.api, this.hooks.changed, preferred)
        this.lastWrite = Date.now()
        this.firstEdit = 0
      }
      this.problem = ''
      this.delay = 30000
      this.retry = 0
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Backup failed'
      if (this.problem !== message || force) this.hooks.message(message)
      this.problem = message
      this.retry = Date.now() + this.delay
      this.delay = Math.min(600000, 2 * this.delay)
    } finally {
      this.busy = false
      this.hooks.status()
      if (this.requested) {
        this.requested = false
        void this.run(true)
      }
    }
  }
}
