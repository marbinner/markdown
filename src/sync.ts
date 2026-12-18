import { renew } from './auth'
import { GitHub, SignInRequired, type Session } from './github'
import { binding, restore, seal, type Binding } from './session'
import { reconcile, uploadOne, type Note } from './notebook'
import type { Store } from './store'

type Hooks = {
  changed: (...notes: Note[]) => Promise<void>
  status: () => void
  message: (text: string) => void
}

export class Sync {
  api?: GitHub
  private bound?: Binding
  persistence: 'temporary' | 'saved' | 'pending' = 'temporary'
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
  get repo() {
    return this.bound?.repo
  }
  accepts({ repo, id }: Binding) {
    return !this.bound || (this.bound.id === id && this.bound.repo.toLowerCase() === repo.toLowerCase())
  }
  get dirty() {
    for (const note of this.store.notes.values()) if (note.dirty) return true
    return false
  }
  edit() {
    this.firstEdit ||= Date.now()
    this.lastEdit = Date.now()
  }
  async init() {
    const record = await this.store.db.get('meta', 'session')
    if (!record || !('repo' in record)) return
    this.bound = binding(record)
    try {
      const session = await restore(record)
      if (!session) return
      const api = new GitHub(session)
      if ('token' in record) await this.persist(session)
      this.api = api
      this.persistence = 'saved'
    } catch {
      await this.expire('Could not restore GitHub access. Sign in again to resume sync.')
    }
  }
  private async persist(session: Session) {
    try {
      await this.store.db.put('meta', await seal(session), 'session')
    } catch {
      throw new Error('Could not save your sign-in. Try a temporary token or check browser storage.')
    }
  }
  async connect(session: Session, remember: boolean) {
    if (this.busy) throw new Error('Wait for the current sync to finish.')
    this.busy = true
    this.hooks.status()
    try {
      const api = new GitHub(session)
      await api.check()
      if (!this.accepts(session))
        throw new Error('Sign out and clear this device before changing repositories.')
      if (remember) await this.persist(session)
      else await this.store.db.put('meta', binding(session), 'session')
      this.bound = binding(session)
      this.persistence = remember ? 'saved' : 'temporary'
      this.api = api
      this.problem = ''
      this.retry = 0
    } finally {
      this.busy = false
      this.hooks.status()
    }
    await this.run()
  }
  private resetSession() {
    this.api = undefined
    this.persistence = 'temporary'
    this.problem = ''
    this.requested = false
  }
  private async expire(reason: string) {
    this.resetSession()
    try {
      if (this.bound) await this.store.db.put('meta', this.bound, 'session')
      this.hooks.message(reason)
    } catch {
      this.hooks.message('Sync paused. Could not remove the saved credentials. Check browser storage.')
    }
  }
  async signOut() {
    if (this.busy) throw new Error('Wait for the current sync to finish, then try again.')
    this.busy = true
    try {
      if (this.bound) await this.store.db.put('meta', this.bound, 'session')
      this.resetSession()
    } finally {
      this.busy = false
      this.hooks.status()
    }
  }
  private async backup(api: GitHub, force: boolean) {
    // A failed storage write must not lose the only valid refresh token.
    // Retry persisting the new pair before the next attempt to sync.
    if (this.persistence === 'pending') {
      await this.persist(api.session)
      this.persistence = 'saved'
    }
    await reconcile(this.store.notes, api, this.hooks.changed)
    this.lastCheck = Date.now()
    if (this.dirty && (force || Date.now() - this.lastWrite >= 30000)) {
      const preferred = this.preferred
      await uploadOne(this.store.notes, api, this.hooks.changed, preferred)
      if (this.preferred === preferred) this.preferred = undefined
      this.lastWrite = Date.now()
      this.firstEdit = 0
    }
  }
  private async syncWithAuth(api: GitHub, force: boolean) {
    const session = api.session
    if (!session.expires || session.expires >= Date.now() + 120000) {
      try {
        return await this.backup(api, force)
      } catch (e) {
        if (!(e instanceof SignInRequired) || !session.refresh) throw e
      }
    }
    api.session = await renew(session)
    if (this.persistence !== 'temporary') this.persistence = 'pending'
    await this.backup(api, force)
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
      await this.syncWithAuth(this.api, force)
      this.problem = ''
      this.delay = 30000
      this.retry = 0
    } catch (e) {
      if (e instanceof SignInRequired) {
        await this.expire(e.message)
        return
      }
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
