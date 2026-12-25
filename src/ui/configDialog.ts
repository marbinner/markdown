import { settings, touch } from '../core/config'
import { plugins } from '../core/commands'
import { defaults, fonts, parseSettings, type Settings } from '../core/settings'
import { download } from '../render/export'
import { $, body, message, modal, notify, submit } from './ui'

export function editConfig(apply: (config: Settings) => boolean) {
  modal(
    'Settings',
    `
    <form id="config-form">
      <div class="config-area">
        <textarea name="config" spellcheck="false" autocapitalize="off" aria-label="config.json" wrap="off"></textarea>
        <div class="reference">
          <strong>Writing</strong>
          <p><code>editorWidth</code> 320–3200 px<br><code>fontSize</code> 11–28 px<br><code>alignment</code> left, center, right</p>
          <p><code>layout</code> live or editor<br><code>lineNumbers</code> absolute, relative (counts from the cursor, only with Vim), off<br><code>numbered</code> true to number headings and equations</p>
          <strong>Appearance</strong>
          <p><code>theme</code> system, light, dark<br><code>font</code> ${Object.keys(fonts).join(', ')}</p>
          <strong>Plugins</strong>
          <p>true or false for each of ${plugins.map(({ id }) => `<code>${id}</code>`).join(', ')}. The <code>:plugins</code> command lists what they do.</p>
          <strong>Agent</strong>
          <p><code>agent.model</code> OpenRouter model ID with tool support<br><code>agent.imageModel</code> another one for messages with images<br><code>agent.voiceModel</code> the one that writes down voice messages</p>
          <p>Edit <code>agent.instructions</code> with /instructions in chat. Use /key for access.</p>
          <strong>Vim keys</strong>
          <p>Each shortcut starts with Space in normal mode. Both <code>find</code> and <code>open</code> open the file picker. An empty string disables a shortcut.</p>
          <strong>File</strong>
          <p>This is your <code>config.json</code>. It holds no notes, keys or tokens. With a backup, it goes to your private repository and to your other devices.</p>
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
  $('#defaults').onclick = () => show(defaults(touch()))
  $('#read-config').onclick = () => file.click()
  file.onchange = async () => {
    const selected = file.files?.[0]
    if (!selected) return
    try {
      const text = await selected.text()
      if (body.contains(field)) show(parseSettings(text, touch()))
    } catch (e) {
      if (body.contains(field)) error(e)
    }
    file.value = ''
  }
  $('#save-config').onclick = () => {
    try {
      const json = JSON.stringify(parseSettings(field.value, touch()), null, 2)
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
    const next = parseSettings(field.value, touch())
    if (apply(next)) notify('Settings saved')
  })
}
