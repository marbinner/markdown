// When the notes were last safe. The status bar tells it, and warns if new text
// has been on this device alone for too long. This lives in localStorage, since
// it is about this browser and must not make a save slower.
type Saved = {
  /** GitHub last had everything. */
  synced?: number
  /** The first edit that has no copy elsewhere. */
  since?: number
  /** The last ZIP with all notes. */
  copied?: number
  /** The last time that the editor asked to back up. */
  asked?: number
  /** Someone does not want to be asked. */
  quiet?: boolean
  /** The sign-in ended by itself, so the user may not know. */
  expired?: boolean
  /** The last sign-in was with an access token. */
  token?: boolean
  /** GitHub wants no requests from this device before this time. */
  pausedUntil?: number
  /** The last commit from this device. */
  latest?: { commit: string; time: number }
}
const day = 86400000

export class BackupRecord {
  private key: string
  // Where storage is full or blocked, it still counts until the page is closed.
  private unsaved: Saved = {}
  constructor(name: string) {
    this.key = name + ':backup'
  }
  /** Read it every time, since other windows write it, too. */
  private get saved(): Saved {
    try {
      const saved = JSON.parse(localStorage.getItem(this.key) ?? '{}')
      if (saved && typeof saved === 'object') return { ...saved, ...this.unsaved }
    } catch {
      // Without it, the time starts now.
    }
    return this.unsaved
  }
  private set(changes: Partial<Saved>) {
    const next = { ...this.saved, ...changes }
    try {
      localStorage.setItem(this.key, JSON.stringify(next))
      this.unsaved = {}
    } catch {
      this.unsaved = next
    }
  }
  get synced() {
    return this.saved.synced
  }
  get copied() {
    return this.saved.copied
  }
  get quiet() {
    return !!this.saved.quiet
  }
  get pausedUntil() {
    const { pausedUntil = 0 } = this.saved
    // No pause is longer than an hour. The clock may have been wrong.
    return pausedUntil > Date.now() + 3700000 ? 0 : pausedUntil
  }
  set pausedUntil(pausedUntil) {
    if (pausedUntil !== this.pausedUntil) this.set({ pausedUntil })
  }
  get latest() {
    return this.saved.latest
  }
  set latest(latest) {
    this.set({ latest })
  }
  get expired() {
    return !!this.saved.expired
  }
  set expired(expired) {
    if (expired !== this.expired) this.set({ expired })
  }
  get token() {
    return !!this.saved.token
  }
  set token(token) {
    if (token !== this.token) this.set({ token })
  }
  /** Something changed on this device. */
  edited() {
    if (!this.saved.since) this.set({ since: Date.now() })
  }
  /** GitHub has everything. */
  confirm() {
    const now = Date.now()
    // Most checks find nothing new. A minute is close enough.
    if (!this.saved.since && now - (this.saved.synced ?? 0) < day / 1440) return
    this.set({ synced: now, since: undefined })
  }
  /** Someone has downloaded all notes. */
  copy() {
    this.set({ copied: Date.now(), since: undefined })
  }
  /** This device was cleared. */
  forget() {
    this.unsaved = {}
    try {
      localStorage.removeItem(this.key)
    } catch {
      // There was nothing to remove then.
    }
  }
  hush() {
    this.set({ quiet: true })
  }
  /** Whether text has been without a copy for more than a day. */
  get overdue() {
    const { since } = this.saved
    return !!since && Math.abs(Date.now() - since) > day
  }
  /** Whether to ask now. Once a week is enough. */
  ask() {
    if (this.quiet || !this.overdue || Date.now() - (this.saved.asked ?? 0) < 7 * day) return false
    this.set({ asked: Date.now() })
    return true
  }
}
