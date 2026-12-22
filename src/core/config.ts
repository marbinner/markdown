import { editorEvents } from './events'
import { defaults, migrate, parseSettings, type Settings } from './settings'
import { $, body, message, modal, notify, submit } from '../ui/ui'
import { download } from '../render/export'

const key = 'folio:' + import.meta.env.BASE_URL + 'config.json'
const touch = matchMedia('(pointer:coarse)').matches
function persist(text: string) {
  try {
    localStorage.setItem(key, text)
    return true
  } catch {
    // Keep navigation and editing available even when storage is full.
    queueMicrotask(() => notify('Could not save preferences. Changes last until you reload.'))
    return false
  }
}
function load() {
  try {
    const saved = localStorage.getItem(key)
    const config = saved === null ? migrate(localStorage, touch) : parseSettings(saved, touch)
    const normalized = JSON.stringify(config)
    if (saved !== normalized) persist(normalized)
    return config
  } catch {
    notify('Could not read preferences. Using defaults for now.')
    return defaults(touch)
  }
}
export const settings = load()

export function saveSettings(patch: Partial<Settings>, origin: 'user' | 'agent' = 'user') {
  const fields = (Object.keys(patch) as (keyof Settings)[]).filter(
    (key) => JSON.stringify(patch[key]) !== JSON.stringify(settings[key]),
  )
  Object.assign(settings, patch)
  const saved = persist(JSON.stringify(settings))
  if (fields.length) editorEvents.publish({ type: 'settings.changed', fields, origin, saved })
  return saved
}

export function editConfig(apply: (config: Settings) => boolean) {
  modal(
    'config.json',
    `
    <form id="config-form">
      <div class="config-area">
        <textarea name="config" spellcheck="false" autocapitalize="off" aria-label="config.json" wrap="off"></textarea>
        <div class="reference">
          <strong>Writing</strong>
          <p><code>editorWidth</code> 320–3200 px<br><code>fontSize</code> 11–28 px<br><code>alignment</code> left, center, right</p>
          <p><code>layout</code> live or editor<br><code>lineNumbers</code> absolute, relative, off<br><code>numbered</code> true to number headings and equations</p>
          <strong>Appearance</strong>
          <p><code>theme</code> system, light, dark</p>
          <strong>Agent</strong>
          <p><code>agent.model</code> OpenRouter model ID with tool support. Edit <code>agent.instructions</code> with /instructions in chat. Use /key for access.</p>
          <strong>Vim keys</strong>
          <p>Each shortcut starts with Space in normal mode. Both <code>find</code> and <code>open</code> open the file picker. An empty string disables a shortcut.</p>
          <p>Saved only in this browser. No notes or credentials are included.</p>
        </div>
      </div>
      <div class="config-actions">
        <input type="file" accept=".json,application/json" hidden>
        <button type="button" id="defaults">Defaults</button>
        <button type="button" id="read-config">Import</button>
        <button type="button" id="save-config">Download</button>
        <button type="submit" class="accent" title="Ctrl or Cmd + S">Save settings</button>
      </div>
    </form>`,
  )
  const field = $<HTMLTextAreaElement>('[name=config]')
  const show = (value: Settings) => {
    field.value = JSON.stringify(value, null, 2)
    field.setSelectionRange(0, 0)
    field.scrollTop = 0
    field.focus()
  }
  show(settings)
  const file = $<HTMLInputElement>('#config-form input')
  const error = (e: unknown) => {
    $('#config-form .error').textContent = message(e)
  }
  $('#defaults').onclick = () => show(defaults(touch))
  $('#read-config').onclick = () => file.click()
  file.onchange = async () => {
    const selected = file.files?.[0]
    if (!selected) return
    try {
      const text = await selected.text()
      if (body.contains(field)) show(parseSettings(text, touch))
    } catch (e) {
      if (body.contains(field)) error(e)
    }
    file.value = ''
  }
  $('#save-config').onclick = () => {
    try {
      const json = JSON.stringify(parseSettings(field.value, touch), null, 2)
      download(new Blob([json + '\n'], { type: 'application/json' }), 'config.json')
    } catch (e) {
      error(e)
    }
  }
  field.onkeydown = (event) => {
    if ((event.ctrlKey || event.metaKey) && ['s', 'Enter'].includes(event.key)) {
      event.preventDefault()
      field.form!.requestSubmit()
    }
  }
  submit(() => {
    const next = parseSettings(field.value, touch)
    if (apply(next)) notify('Settings saved in this browser')
  })
}
