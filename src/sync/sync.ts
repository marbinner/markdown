import { renew } from './auth'
import { GitHub, SignInRequired, type Session } from './github'
import { binding, restore, seal, type Binding } from './session'
import { NoteError, NotesMissing, reconcile, uploadOne, uploads, type Issues } from './reconcile'
import { explain, isBug, logProblem } from '../core/problems'
import type { Note } from '../notebook/notebook'
import type { Store } from '../notebook/store'

type Hooks = {
  changed: (...notes: Note[]) => Promise<void>
  status: () => void
  message: (text: string) => void
}

// Space out versions of the same note. Different notes can follow each other.
const spacing = 30000
const holdTime = 600000

export class Sync {
  api?: GitHub
  private bound?: Binding
  persistence: 'temporary' | 'saved' | 'pending' = 'temporary'
  busy = false
  problem = ''
  private channel?: BroadcastChannel
  private store: Store
  private hooks: Hooks
  private lastCheck = 0
  private written = new Map<string, number>()
  private unreadable: Issues = new Map()
  // Many notes that vanished from GitHub. Sync waits until the user decides.
  missing: string[] = []
  private agreed = new Set<string>()
  // Notes GitHub refused. Wait for an edit, a manual sync or ten minutes.
  private held = new Map<string, { text: string; reason: string; until: number }>()
  private retry = 0
  private delay = 30000
  private firstEdit = 0
  private lastEdit = 0
  private requested = false
  private preferred?: string
  constructor(store: Store, hooks: Hooks) {
    this.store = store
    this.hooks = hooks
    if (typeof BroadcastChannel === 'function') {
      this.channel = new BroadcastChannel(store.db.name + ':account')
      this.channel.onmessage = () => {
        this.resetSession()
        void this.init()
          .then(hooks.status)
          .catch(() => hooks.message('Reload to refresh sign-in.'))
      }
    }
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
      const waiting = uploads(store.notes, this.blocked())
      if (waiting.length && !this.firstEdit) this.edit()
      if (
        waiting.length
          ? waiting.some((n) => !this.recent(n.path)) &&
            (now - this.lastEdit >= 10000 || now - this.firstEdit >= 60000)
          : document.visibilityState === 'visible' && now - this.lastCheck >= 60000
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
  // One reason per note that cannot sync, for the status bar and account dialog.
  get issues(): Issues {
    if (!this.api) return new Map()
    const issues = new Map(this.unreadable)
    for (const path of this.blocked()) {
      const reason = this.held.get(path)?.reason
      if (reason) issues.set(path, reason)
    }
    return issues
  }
  private recent(path: string) {
    return Date.now() - (this.written.get(path) ?? 0) < spacing
  }
  private blocked() {
    const paths = new Set(this.unreadable.keys())
    for (const [path, { text, until }] of this.held) {
      const note = this.store.notes.get(path)
      if (note?.dirty && note.text === text && until > Date.now()) paths.add(path)
      else this.held.delete(path)
    }
    return paths
  }
  edit() {
    this.firstEdit ||= Date.now()
    this.lastEdit = Date.now()
  }
  // Serialize remote writes and credential rotation across editor windows.
  // Local IndexedDB saves and typing never need to wait on this lock.
  private exclusive(fn: () => Promise<void>) {
    return navigator.locks ? navigator.locks.request(this.store.db.name + ':sync', fn) : fn()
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
      await this.exclusive(async () => {
        const current = await this.store.db.get('meta', 'session')
        if (current && 'repo' in current) this.bound = binding(current)
        if (!this.accepts(session))
          throw new Error('Sign out and clear this device before changing repositories.')
        if (remember) await this.persist(session)
        else await this.store.db.put('meta', binding(session), 'session')
        this.bound = binding(session)
        this.persistence = remember ? 'saved' : 'temporary'
        this.api = api
        this.channel?.postMessage('changed')
      })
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
    this.unreadable.clear()
    this.held.clear()
    this.missing = []
    this.agreed.clear()
  }
  private async expire(reason: string) {
    this.resetSession()
    try {
      if (this.bound) await this.store.db.put('meta', this.bound, 'session')
      this.channel?.postMessage('changed')
      this.hooks.message(reason)
    } catch {
      this.hooks.message('Sync paused. Could not remove the saved credentials. Check browser storage.')
    }
  }
  async signOut() {
    if (this.busy) throw new Error('Wait for the current sync to finish, then try again.')
    this.busy = true
    try {
      await this.exclusive(async () => {
        if (this.bound) await this.store.db.put('meta', this.bound, 'session')
        this.resetSession()
        this.channel?.postMessage('changed')
      })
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
    const { notes } = this.store
    const before = this.issues
    const { issues, merged } = await reconcile(notes, api, this.hooks.changed, this.agreed)
    this.unreadable = issues
    this.missing = []
    this.agreed.clear()
    this.lastCheck = Date.now()
    if (merged.length)
      this.hooks.message(
        'Combined your edits with changes from another device in ' +
          (merged.length === 1 ? merged[0] : merged.length + ' notes'),
      )
    const preferred = this.preferred
    if (force) {
      if (preferred) this.held.delete(preferred)
      else this.held.clear()
    }
    // Upload a single note, passing over the few that GitHub refuses. The next
    // one follows a second later, so other actions can run in between.
    for (let attempt = 0; attempt < 3; attempt++) {
      const skip = this.blocked()
      if (!force) for (const path of this.written.keys()) if (this.recent(path)) skip.add(path)
      let sending: Note | undefined
      try {
        await uploadOne(
          notes,
          {
            tree: () => api.tree(),
            read: (sha) => api.read(sha),
            write: (note) => {
              sending = note
              return api.write(note)
            },
          },
          this.hooks.changed,
          preferred,
          skip,
        )
        if (sending) this.written.set(sending.path, Date.now())
        break
      } catch (error) {
        if (!(error instanceof NoteError) || !sending) throw error
        const { path, text } = sending
        this.held.set(path, { text, reason: error.message, until: Date.now() + holdTime })
      }
    }
    if (this.preferred === preferred) this.preferred = undefined
    if (uploads(notes, this.blocked()).every((n) => this.recent(n.path))) this.firstEdit = 0
    for (const [path, reason] of this.issues)
      if (before.get(path) !== reason) this.hooks.message('Could not sync ' + path + '. ' + reason)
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
      await this.exclusive(async () => {
        const api = this.api
        if (!api) return
        // A waiting window may have been signed out, or the previous
        // writer may have rotated the refresh token.
        if (this.persistence === 'saved') {
          const record = await this.store.db.get('meta', 'session')
          const session =
            record && 'repo' in record && this.accepts(record) ? await restore(record) : undefined
          if (!session) return this.resetSession()
          api.session = session
        }
        try {
          await this.syncWithAuth(api, force)
        } catch (e) {
          if (e instanceof SignInRequired) return this.expire(e.message)
          throw e
        }
      })
      this.problem = ''
      this.delay = 30000
      this.retry = 0
    } catch (e) {
      if (e instanceof NotesMissing) this.missing = e.paths
      if (isBug(e)) logProblem('Sync failed', e)
      const message = explain(e)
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
  // Save what was chosen for a conflict, then tell GitHub. The hook reports a
  // failed save, and Ctrl S tries it again.
  async settle(...changes: Note[]) {
    await this.hooks.changed(...changes).catch(() => {})
    this.edit()
    await this.run()
  }
  // GitHub gets these notes again, as if they were new. If the files come back
  // by themselves, `sent` tells that they hold our own version.
  async keepMissing() {
    const kept: Note[] = []
    for (const path of this.missing) {
      const note = this.store.notes.get(path)
      if (note?.base) kept.push({ ...note, base: undefined, sent: [note.base], dirty: true })
    }
    this.missing = []
    await this.hooks.changed(...kept).catch(() => {})
    await this.run(true)
  }
  async removeMissing() {
    this.agreed = new Set(this.missing)
    await this.run(true)
  }
}
