import { editorEvents } from './events'
import { defaults, migrate, restoreSettings, type Settings } from './settings'

const key = 'folio:' + import.meta.env?.BASE_URL + 'config.json'
export const touch = () => matchMedia('(pointer:coarse)').matches

// The live preferences of this window. Read them when you need them and
// change them only with saveSettings.
export const settings: Settings = defaults(false)
let warn: (text: string) => void = console.warn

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

// Call once at startup, after plugins have added their commands.
export function loadSettings(notify: typeof warn) {
  warn = notify
  try {
    const saved = localStorage.getItem(key)
    const config = saved === null ? migrate(localStorage, touch()) : restoreSettings(saved, touch())
    const normalized = JSON.stringify(config)
    if (saved !== normalized) persist(normalized)
    Object.assign(settings, config)
  } catch {
    warn('Could not read preferences. Using defaults for now.')
    Object.assign(settings, defaults(touch()))
  }
}

export function saveSettings(patch: Partial<Settings>, origin: 'user' | 'agent' = 'user') {
  const fields = (Object.keys(patch) as (keyof Settings)[]).filter(
    (key) => JSON.stringify(patch[key]) !== JSON.stringify(settings[key]),
  )
  Object.assign(settings, patch)
  const saved = persist(JSON.stringify(settings))
  if (fields.length) editorEvents.publish({ type: 'settings.changed', fields, origin, saved })
  return saved
}
