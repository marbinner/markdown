import { renew } from './auth'
import { GitHub, type Session } from './github'
import { Extras, type Extra, type Known } from './extras'
import { BackupRecord } from './record'
import { clock, Paused, RemoteChanged, SignInRequired } from './request'
import { binding, restore, seal, type Binding } from './session'
import { NoteError, NotesMissing, reconcile, upload, uploads, type Issues } from './reconcile'
import { explain, isBug, logProblem } from '../core/problems'
import type { Note } from '../notebook/notebook'
import type { Store } from '../notebook/store'
import { Voices } from './voices'

/** Something that is probably a mistake, unless the user says otherwise. */
export class Unsure extends Error {
  readonly about: 'move' | 'project'
  constructor(about: Unsure['about'], text: string) {
    super(text)
    this.about = about
  }
}
/** The user has closed the dialog in the meantime. */
export class Abandoned extends Error {}
export type Sure = Partial<Record<Unsure['about'], boolean>>

type First = {
  /** Notes that arrived, and new ones that went there. */
  came: number
  sent: number
  /** Whether there is a message that matters more. */
  told: boolean
}
type Hooks = {
  changed: (...notes: Note[]) => Promise<void>
  status: () => void
  message: (text: string) => void
  /** The sign-in has ended by itself. */
  expired: (reason: string) => void
  /** The first sync with a repository is done. */
  connected: (repo: string, first: First) => void
  /** Files of the editor itself that go along with the notes. */
  extras: Extra[]
}

// Space out versions of the same note. Different notes can follow each other.
const spacing = 30000
const holdTime = 600000
/** How often to look for changes from other devices. */
const lookAgain = 20000
export const pauseText = (until: number) =>
  `GitHub asked for a pause. The backup goes on by itself at ${clock(until)}.`
const endsSoon = ({ expires }: Session) => !!expires && expires < Date.now() + 120000
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

export class Sync {
  api?: GitHub
  readonly record: BackupRecord
  private bound?: Binding
  persistence: 'temporary' | 'saved' | 'pending' = 'temporary'
  busy = false
  problem = ''
  /** More notes go out in a moment. */
  private going = false
  /** Notes that are still to come from GitHub in this round. */
  coming = 0
  private channel?: BroadcastChannel
  private store: Store
  private hooks: Hooks
  private extras: Extras
  readonly voices: Voices
  private lastCheck = 0
  private lastTry = 0
  private lastTick = 0
  private overdue = false
  private written = new Map<string, number>()
  private unreadable: Issues = new Map()
  // Many notes that vanished from GitHub. Sync waits until the user decides.
  missing: string[] = []
  private agreed = new Set<string>()
  // Notes GitHub refused. Wait for an edit, a manual sync or ten minutes.
  private held = new Map<string, { text: string; reason: string; until: number }>()
  private retry = 0
  private delay = 30000
  /** How long to pause if GitHub does not say it. */
  private patience = 60000
  private firstEdit = 0
  private lastEdit = 0
  private requested?: 'quietly' | 'by hand'
  /** The latest commit from this window. */
  private own?: string
  /** Send notes even if they were saved a moment ago. */
  private hurry = false
  private preferred?: string
  constructor(store: Store, hooks: Hooks) {
    this.store = store
    this.hooks = hooks
    this.record = new BackupRecord(store.db.name)
    this.extras = new Extras(hooks.extras, {
      get: (path) => store.db.get('meta', `extra:${path}`) as Promise<Known | undefined>,
      set: (path, known) => store.db.put('meta', known, `extra:${path}`),
    })
    this.voices = new Voices(store.recordings)
    if (typeof BroadcastChannel === 'function') {
      this.channel = new BroadcastChannel(store.db.name + ':account')
      this.channel.onmessage = ({ data }) => {
        // Another window that got a token for itself leaves the one of this window alone.
        const own = data === 'changed' && !this.api?.session.refresh ? this.api : undefined
        this.resetSession()
        void this.init()
          .then(() => {
            if (own && this.isBound(own.session)) this.api ??= own
          })
          .then(hooks.status)
          .catch(() => hooks.message('Reload to refresh sign-in.'))
      }
    }
    window.addEventListener('online', () => {
      this.retry = 0
      // What is on its way may have failed while there was no connection.
      if (this.busy) this.requested ??= 'quietly'
      else void this.run()
    })
    window.addEventListener('offline', hooks.status)
    const back = () => {
      if (document.hidden || Date.now() - this.lastTry < 5000) return
      // Whatever was wrong may be over. A pause that GitHub asked for still counts.
      this.retry = 0
      this.delay = 30000
      void this.run()
    }
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    setInterval(() => this.tick(), 1000)
  }
  private tick() {
    const now = Date.now()
    // Someone has set the clock back. Times from before would last too long.
    if (now < this.lastTick) {
      this.written.clear()
      this.held.clear()
      this.retry = this.lastCheck = this.firstEdit = this.lastEdit = 0
    }
    this.lastTick = now
    const { overdue } = this.record
    if (overdue !== this.overdue) {
      this.overdue = overdue
      this.hooks.status()
    }
    if (this.active || !this.api || Math.max(this.retry, this.pausedUntil) > now) return
    const waiting = uploads(this.store.notes, this.blocked())
    const voices = this.voices.waiting.length > 0
    const others = this.extrasChanged || voices
    if ((waiting.length || others) && !this.firstEdit) this.edit()
    const due = now - this.lastEdit >= 10000 || now - this.firstEdit >= 60000
    if (waiting.length || others) {
      if (due && (others || waiting.some((n) => !this.recent(n.path)))) void this.run()
    } else if (document.visibilityState === 'visible' && now - this.lastCheck >= lookAgain)
      void this.run()
  }
  /** Someone has downloaded all notes, which is a backup, too. */
  copied() {
    this.record.copy()
    this.hooks.status()
  }
  private extrasChanged = false
  /** Settings or comments have changed on this device. */
  changedExtras() {
    this.extrasChanged = true
    this.edit(false)
  }
  get repo() {
    return this.bound?.repo
  }
  /** The repository that this notebook belongs to, also without a sign-in. */
  get link(): Readonly<Binding> | undefined {
    return this.bound
  }
  /** Whether something is on its way, also between two steps. */
  get active() {
    return this.busy || this.going
  }
  get pausedUntil() {
    return this.record.pausedUntil
  }
  /** When everything here was last compared with GitHub. */
  get checked() {
    return this.lastCheck
  }
  private isBound({ repo, id }: Binding) {
    if (!this.bound) return true
    // A repository keeps its number when it gets another name.
    if (this.bound.id && id) return this.bound.id === id
    return this.bound.repo.toLowerCase() === repo.toLowerCase()
  }
  get dirty() {
    for (const note of this.store.notes.values()) if (note.dirty) return true
    return false
  }
  /** Whether the repository has ever had one of these notes. */
  private get hasCopies() {
    for (const { base } of this.store.notes.values()) if (base) return true
    return false
  }
  /** Notes that GitHub does not have in this version yet. */
  get waiting() {
    return [...this.store.notes.values()].filter((note) => note.dirty)
  }
  // One reason per note that cannot sync, for the status bar and account dialog.
  get issues(): Issues {
    if (!this.api) return new Map()
    const issues = new Map([...this.unreadable, ...this.voices.issues])
    for (const path of this.blocked()) {
      const reason = this.held.get(path)?.reason
      if (reason) issues.set(path, reason)
    }
    return issues
  }
  /** A renamed note also waits for its old file, so that both go in one step. */
  private recent(path: string) {
    const { replaces = '' } = this.store.notes.get(path) ?? {}
    const time = Math.max(this.written.get(path) ?? 0, this.written.get(replaces) ?? 0)
    return Date.now() - time < spacing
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
  /** Someone changed a note, or something else that has a backup. */
  edit(note = true) {
    this.firstEdit ||= Date.now()
    this.lastEdit = Date.now()
    if (note) this.record.edited()
  }
  // Serialize remote writes and credential rotation across editor windows.
  // Local IndexedDB saves and typing never need to wait on this lock.
  private async exclusive(fn: () => Promise<void>) {
    if (!navigator.locks) return fn()
    // A phone can stop another window in the middle of a sync.
    const waiting = new AbortController()
    const patience = setTimeout(() => waiting.abort(), 90000)
    const work = () => {
      clearTimeout(patience)
      return fn()
    }
    try {
      await navigator.locks.request(this.store.db.name + ':sync', { signal: waiting.signal }, work)
    } catch (error) {
      if (!waiting.signal.aborted) throw error
      throw new Error('Another window with your notes is still syncing. Close it if this goes on.')
    } finally {
      clearTimeout(patience)
    }
  }
  /** Wait until nothing is on its way. */
  async idle(patience = Infinity) {
    for (let time = 0; this.busy && time < patience; time += 50) await wait(50)
  }
  async init() {
    if (this.dirty && !this.record.copied) this.record.edited()
    // The notes have to open, whatever is wrong with the sign-in.
    try {
      await this.extras.load()
      const record = await this.store.db.get('meta', 'session')
      if (!record || !('repo' in record)) return
      this.bound = binding(record)
      const session = await restore(record)
      if (!session) return
      const api = new GitHub(session, this.record)
      if ('token' in record) await this.persist(session)
      this.api = api
      this.record.token = !api.session.refresh
      this.persistence = 'saved'
      this.extrasChanged = true
    } catch (error) {
      logProblem('The sign-in could not be read', error)
      this.record.expired = true
      this.hooks.expired(
        'Your browser could not read the sign-in for GitHub, so the backup has stopped.',
      )
    }
  }
  private async persist(session: Session) {
    try {
      await this.store.db.put('meta', await seal(session), 'session')
    } catch {
      throw new Error('Could not save your sign-in. Try a temporary token or check browser storage.')
    }
  }
  /**
   * Back up to this repository from now on. Nothing is saved before GitHub has
   * shown that it can work. Throws `Unsure` where the user has to confirm first,
   * and `Abandoned` if nobody waits for it any more.
   */
  async connect(session: Session, remember: boolean, sure: Sure = {}, wanted = () => true) {
    await this.idle()
    this.busy = true
    this.hooks.status()
    let stored = true
    try {
      const api = new GitHub(session, this.record)
      await api.check()
      // Another repository knows nothing about the last commit in this one.
      if (!this.isBound(api.session)) this.record.latest = undefined
      const { repo } = api.session
      const { size } = await api.tree()
      await api.checkWriting()
      await this.exclusive(async () => {
        if (!wanted()) throw new Abandoned()
        const current = await this.store.db.get('meta', 'session')
        if (current && 'repo' in current) this.bound = binding(current)
        const known = this.bound && this.isBound(api.session)
        if (!known && !sure.project && api.others > 5 && api.others > size)
          throw new Unsure(
            'project',
            `${repo} has ${api.others} files that are not notes, so it looks like a project. Everyone who can open it can read your notes there.`,
          )
        if (!known && this.hasCopies && !sure.move) {
          const old = this.bound?.repo ?? 'another repository'
          throw new Unsure(
            'move',
            old.toLowerCase() === repo.toLowerCase()
              ? `This is a new repository with the name ${repo}. The one with your backup is gone or is called something else now. All your notes will be copied to the new one.`
              : `So far, these notes are backed up in ${old}. All of them will be copied to ${repo}, and new changes go only there. The old repository keeps what it has.`,
          )
        }
        this.resetSession()
        if (!known) await this.startOver()
        if (remember)
          await this.persist(api.session).catch((error) => {
            logProblem('The sign-in could not be saved', error)
            stored = false
          })
        if (!remember || !stored) await this.store.db.put('meta', binding(api.session), 'session')
        this.bound = binding(api.session)
        this.persistence = remember && stored ? 'saved' : 'temporary'
        this.api = api
        this.record.token = !api.session.refresh
        this.channel?.postMessage('changed')
      })
      this.retry = this.record.pausedUntil = 0
      this.record.expired = false
      this.extrasChanged = true
      this.first = { came: 0, sent: 0, told: !stored }
      this.earlier = new Set(this.store.notes.keys())
    } finally {
      this.busy = false
      this.hooks.status()
    }
    if (!stored)
      this.hooks.message(
        'Your browser could not save the sign-in, so it lasts until you close this page.',
      )
    void this.run(true)
  }
  /** Counts what the first sync with a repository has done. */
  private first?: First
  /** The notes that were here before. */
  private earlier = new Set<string>()
  // Another repository knows nothing about these notes, so it gets all of them.
  private async startOver() {
    const notes = [...this.store.notes.values()].filter((note) => note.base || note.sent || note.dirty)
    await this.hooks.changed(
      ...notes.map(({ base, sent, since, replaces, ...note }) => ({ ...note, dirty: !note.deleted })),
    )
    await this.extras.forget(!this.bound)
    await this.voices.forget().catch((error) => logProblem('Voice messages could not be read', error))
    this.written.clear()
  }
  private resetSession() {
    this.api = undefined
    this.persistence = 'temporary'
    this.problem = ''
    this.requested = undefined
    this.unreadable.clear()
    this.held.clear()
    this.missing = []
    this.agreed.clear()
  }
  private async expire(reason: string) {
    this.resetSession()
    this.record.expired = true
    try {
      if (this.bound) await this.store.db.put('meta', this.bound, 'session')
      this.channel?.postMessage('signed out')
      this.hooks.expired(reason)
    } catch {
      this.hooks.message('Sync paused. Could not remove the saved credentials. Check browser storage.')
    }
  }
  async signOut() {
    await this.idle()
    this.busy = true
    try {
      await this.exclusive(async () => {
        if (this.bound) await this.store.db.put('meta', this.bound, 'session')
        // A setup that nobody finished has a sign-in, too.
        await this.store.db.delete('meta', 'setup')
        this.resetSession()
        this.record.expired = false
        this.channel?.postMessage('signed out')
      })
    } finally {
      this.busy = false
      this.hooks.status()
    }
  }
  private halted?: GitHub
  /** Stop for good, since the notes are about to go. */
  async halt() {
    this.halted = this.api
    this.api = undefined
    await this.idle()
  }
  resume() {
    this.api = this.halted
  }
  private left = (count: number) => {
    this.coming = count
    this.hooks.status()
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
    const { issues, merged } = await reconcile(notes, api, this.hooks.changed, {
      agreed: this.agreed,
      left: this.left,
      copies: !!this.first,
    }).finally(() => (this.coming = 0))
    await this.extras.reconcile(api)
    // Trouble with their storage must not keep notes from GitHub.
    const known = await this.voices.reconcile(api).then(
      () => true,
      (error) => logProblem('Voice messages could not be read', error),
    )
    this.unreadable = issues
    this.missing = []
    this.agreed.clear()
    this.lastCheck = Date.now()
    if (merged.length)
      this.say(
        'Combined your edits with changes from another device in ' +
          (merged.length === 1 ? merged[0] : merged.length + ' notes'),
      )
    await this.send(api, force)
    if (known) await this.voices.send(api)
    if (!this.dirty && !this.voices.pending.length) this.record.confirm()
    await this.follow(api)
    for (const [path, reason] of this.issues)
      if (before.get(path) !== reason) this.say('Could not sync ' + path + '. ' + reason)
  }
  private say(text: string) {
    if (this.first) this.first.told = true
    this.hooks.message(text)
  }
  /** Keep the new name of a repository that somebody renamed on GitHub. */
  private async follow({ session }: GitHub) {
    if (session.repo === this.bound?.repo) return
    this.hooks.message(`Your repository is now called ${session.repo}. The backup goes on.`)
    this.bound = binding(session)
    await (this.persistence === 'temporary'
      ? this.store.db.put('meta', this.bound, 'session')
      : this.persist(session))
  }
  // Upload what fits in one step, passing over the few notes that GitHub
  // refuses. The next step follows by itself, so other actions can run in between.
  private async send(api: GitHub, force: boolean) {
    const { notes } = this.store
    const { preferred } = this
    if (force) {
      if (preferred) this.held.delete(preferred)
      else this.held.clear()
    }
    if (force && !preferred) {
      this.extras.release()
      this.voices.release()
    }
    for (let attempt = 0; attempt < 10; attempt++) {
      const skip = this.blocked()
      if (!force && !this.hurry) for (const path of notes.keys()) if (this.recent(path)) skip.add(path)
      const files = this.extras.pending(uploads(notes, skip).length > 0)
      let sending: Note[] = []
      try {
        await upload(
          notes,
          {
            tree: () => api.tree(),
            read: (sha) => api.read(sha),
            write: (note) => {
              sending = [note]
              return api.write(note)
            },
            room: api.room,
            hash: api.hash,
            latest: api.latest,
            listed: (path) => api.listed(path),
            commit: (notes) => {
              sending = notes
              return api.commit(notes)
            },
          },
          this.hooks.changed,
          {
            preferred,
            skip,
            along: { files, landed: (file, sha) => this.extras.landed(file, sha) },
          },
        )
        for (const { path, deleted } of sending)
          if (!deleted && notes.has(path)) this.written.set(path, Date.now())
        if (this.first)
          this.first.sent += sending.filter(({ path, base }) => !base && notes.has(path)).length
        break
      } catch (error) {
        // They go again, but fewer at a time.
        if (sending.length > 1 && api.room < sending.length) continue
        const [note] = sending
        if (!(error instanceof NoteError) || !note) throw error
        if (files.includes(note)) this.extras.refused(note.path, error)
        else {
          const { path, text } = note
          this.held.set(path, { text, reason: error.message, until: Date.now() + holdTime })
        }
      }
    }
    if (this.preferred === preferred) this.preferred = undefined
    this.hurry = false
    this.extrasChanged = this.extras.pending().length > 0
    // The next change waits again, also one from the time of this step.
    if (uploads(notes, this.blocked()).every((n) => this.recent(n.path)))
      this.firstEdit = this.extrasChanged ? Date.now() : 0
  }
  private async syncWithAuth(api: GitHub, force: boolean) {
    const { session } = api
    if (endsSoon(session)) await this.renew(api)
    try {
      return await this.backup(api, force)
    } catch (e) {
      if (!(e instanceof SignInRequired)) throw e
      // Nobody can use a token again that is thrown away. Make sure first.
      if (!session.refresh) await wait(2000).then(() => api.check())
      else if (api.session === session) await this.renew(api)
    }
    await this.backup(api, force).catch((e) => {
      if (!(e instanceof SignInRequired)) throw e
      throw new Error('GitHub did not accept a new sign-in. The next sync tries again.')
    })
  }
  // A failed storage write must not lose the only valid refresh token. The next
  // attempt to sync saves it before anything else.
  private async renew(api: GitHub) {
    const { session } = api
    try {
      api.session = await renew(session)
    } catch (error) {
      // The answer to an earlier try may have arrived after all.
      const other = error instanceof SignInRequired && (await this.reread(api))
      if (other && api.session.refresh !== session.refresh) return
      throw error
    }
    if (this.persistence === 'temporary') return
    this.persistence = 'pending'
    await this.persist(api.session)
    this.persistence = 'saved'
  }
  /** Take over what another window has renewed. Tells whether there is still a sign-in. */
  private async reread(api: GitHub) {
    if (this.persistence !== 'saved') return true
    // Trouble with the storage of this device is one more reason for a backup.
    const record = await this.store.db.get('meta', 'session').catch((error) => {
      logProblem('The sign-in could not be read', error)
      return 'unknown' as const
    })
    if (record === 'unknown') return true
    const session =
      record && 'repo' in record && this.isBound(record) ? await restore(record) : undefined
    if (session) api.session = session
    else this.resetSession()
    return !!session
  }
  private keySource?: { read: () => Promise<string | undefined>; use: () => Promise<string | undefined> }
  /** Reads the key for the agent, if the repository has one. */
  get repositoryKey() {
    const read = this.api?.repositoryKey
    if (read !== this.keySource?.read) this.keySource = read && { read, use: () => this.use(read) }
    return this.keySource?.use
  }
  /** Ask GitHub for something apart from a sync, with a sign-in that still holds. */
  async use<T>(work: (api: GitHub) => Promise<T>): Promise<T> {
    const { api } = this
    const signIn = new Error('Sign in to GitHub again to see this.')
    if (!api || !(await this.reread(api))) throw signIn
    const { token } = api.session
    try {
      if (!endsSoon(api.session)) return await work(api)
    } catch (error) {
      if (!(error instanceof SignInRequired)) throw error
    }
    try {
      await this.exclusive(async () => {
        if ((await this.reread(api)) && api.session.token === token) await this.renew(api)
      })
      if (!this.api) throw signIn
      return await work(api)
    } catch (error) {
      if (error instanceof SignInRequired) await this.expire(error.message)
      throw error
    }
  }
  /** What a voice message sounds like that is not on this device. */
  sound(path: string) {
    return this.use(async (api) => {
      const sha = await api.findSound(path)
      return sha && { sha, sound: await api.sound(sha) }
    })
  }
  // Another device may save at the same moment. Look again right away, a
  // little later each time, so that the two do not keep meeting.
  private async patiently(work: () => Promise<void>) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await work()
      } catch (error) {
        if (!(error instanceof RemoteChanged) || attempt === 4) throw error
        await wait(attempt * (300 + Math.random() * 700))
      }
    }
  }
  /** The page may be about to go away, so send what is ready right now. */
  leave() {
    if (!this.dirty && !this.extrasChanged && !this.voices.waiting.length) return
    this.hurry = true
    if (this.busy) this.requested ??= 'quietly'
    else void this.run()
  }
  async run(force = false, path?: string) {
    if (path) this.preferred = path
    if (this.busy) {
      if (force) this.requested = 'by hand'
      return
    }
    if (!this.api || !navigator.onLine || (!force && this.retry > Date.now())) {
      this.hooks.status()
      return
    }
    if (this.pausedUntil > Date.now()) return this.hooks.status()
    this.busy = true
    this.lastTry = Date.now()
    this.hooks.status()
    try {
      await this.exclusive(async () => {
        const api = this.api
        if (!api) return
        // A waiting window may have been signed out, or the previous
        // writer may have rotated the refresh token.
        if (!(await this.reread(api))) return
        // Another window has uploaded something, so its notes come first.
        if (this.record.latest?.commit !== this.own) await this.store.refresh().catch(() => {})
        try {
          await this.patiently(() => this.syncWithAuth(api, force))
        } catch (e) {
          if (e instanceof SignInRequired) return this.expire(e.message)
          throw e
        } finally {
          this.own = this.record.latest?.commit
        }
      })
      this.problem = ''
      this.delay = 30000
      this.patience = 60000
      this.retry = 0
    } catch (e) {
      this.failed(e, force)
    } finally {
      this.busy = false
      this.hooks.status()
      this.proceed()
    }
  }
  private proceed() {
    const { requested } = this
    if (requested) {
      this.requested = undefined
      return void this.run(requested === 'by hand')
    }
    // A first backup or an import takes several steps. GitHub wants a second
    // between them. Go on only while they help.
    const before = this.queued
    this.queued = this.sendable().length + this.voices.waiting.length || Infinity
    if (this.problem || !this.api || this.pausedUntil > Date.now()) return
    if (this.queued === Infinity) this.greet()
    if (this.queued >= before) return
    this.going = true
    setTimeout(() => {
      this.going = false
      void this.run()
    }, 1000)
  }
  private greet() {
    const { first, repo } = this
    if (!first || !repo) return
    this.first = undefined
    for (const { path, dirty } of this.store.notes.values())
      if (!dirty && !this.earlier.has(path)) first.came++
    this.hooks.connected(repo, first)
  }
  private queued = Infinity
  /** Notes that can go out now. */
  private sendable() {
    return uploads(this.store.notes, this.blocked()).filter((note) => !this.recent(note.path))
  }
  private failed(error: unknown, force: boolean) {
    if (error instanceof Paused) {
      // Nothing is wrong, so there is nothing to report. The bar says that it waits.
      if (!error.known) {
        error.until = Date.now() + this.patience
        this.patience = Math.min(1800000, 2 * this.patience)
      }
      this.record.pausedUntil = error.until
      if (force) this.hooks.message(pauseText(error.until))
      return
    }
    if (error instanceof NotesMissing) this.missing = error.paths
    if (isBug(error)) logProblem('Sync failed', error)
    const message = explain(error)
    if (this.problem !== message || force) this.hooks.message(message)
    this.problem = message
    this.retry = Date.now() + this.delay
    this.delay = Math.min(600000, 2 * this.delay)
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
    // Without their files on GitHub, the voice messages would seem deleted.
    await this.voices.forget().catch((error) => logProblem('Voice messages could not be read', error))
    await this.run(true)
  }
  async removeMissing() {
    this.agreed = new Set(this.missing)
    await this.run(true)
  }
}
