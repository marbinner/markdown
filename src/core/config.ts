import { editorEvents } from './events'
import { defaults, migrate, restoreSettings, salvageSettings, type Settings } from './settings'

const key = 'folio:' + import.meta.env?.BASE_URL + 'config.json'
export const touch = () => matchMedia('(pointer:coarse)').matches

// The live preferences of this window. Read them when you need them and
// change them only with saveSettings.
export const settings: Settings = defaults(false)
let warn: (text: string) => void = console.warn
// What this window could not save, because storage is full.
let unsaved: Partial<Settings> = {}

function persist(text: string) {
  try {
    localStorage.setItem(key, text)
    return true
  } catch {
    // Keep navigation and editing available even when storage is full.
    queueMicrotask(() => warn('Could not save preferences. Changes last until you reload.'))
    return false
  }
}

/** What any window saved last. */
function stored() {
  try {
    const saved = localStorage.getItem(key)
    return saved === null ? undefined : restoreSettings(saved, touch())
  } catch {
    return
  }
}
/** The fields that differ from the settings of this window. */
function changed(next: Partial<Settings>) {
  const fields = (Object.keys(next) as (keyof Settings)[]).filter(
    (name) => JSON.stringify(next[name]) !== JSON.stringify(settings[name]),
  )
  return Object.fromEntries(fields.map((name) => [name, next[name]])) as Partial<Settings>
}
function change(patch: Partial<Settings>, origin: 'user' | 'agent', saved: boolean) {
  Object.assign(settings, patch)
  const fields = Object.keys(patch) as (keyof Settings)[]
  if (fields.length) editorEvents.publish({ type: 'settings.changed', fields, origin, saved })
  return fields.length > 0
}

// Call once at startup, after plugins have added their commands.
export function loadSettings(notify: typeof warn) {
  warn = notify
  let saved: string | null = null
  try {
    saved = localStorage.getItem(key)
    const config = saved === null ? migrate(localStorage, touch()) : restoreSettings(saved, touch())
    const normalized = JSON.stringify(config)
    if (saved !== normalized) persist(normalized)
    Object.assign(settings, config)
  } catch {
    warn('Could not read all preferences. The rest uses defaults for now.')
    Object.assign(settings, saved === null ? defaults(touch()) : salvageSettings(saved, touch()))
    // The next change writes over it, so keep a copy that someone can repair.
    try {
      if (saved !== null) localStorage.setItem(key + '.unreadable', saved)
    } catch {}
  }
}

export function saveSettings(patch: Partial<Settings>, origin: 'user' | 'agent' = 'user') {
  const next = changed(patch)
  // Another window may have saved something else in the meantime. Leave that alone.
  const saved = persist(JSON.stringify({ ...(stored() ?? settings), ...unsaved, ...next }))
  unsaved = saved ? {} : { ...unsaved, ...next }
  change(next, origin, saved)
  return saved
}

/** Go along with what other windows save. Which panels show is up to each window. */
export function followSettings(apply: () => void) {
  window.addEventListener('storage', (e) => {
    if (e.key !== key) return
    const { sidebar, outline, comments, layout, ...shared } = stored() ?? settings
    if (change(changed({ ...shared, ...unsaved }), 'user', true)) apply()
  })
}
