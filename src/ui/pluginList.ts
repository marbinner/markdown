import { plugins } from '../core/commands'
import { settings } from '../core/config'
import type { Settings } from '../core/settings'
import { body, modal } from './ui'

export function showPlugins(apply: (patch: Partial<Settings>) => unknown) {
  modal('Plugins', '<p>Changes apply right away and stay in this browser.</p>')
  const list = document.createElement('div')
  list.id = 'plugins'
  for (const { id, label, description } of plugins) {
    const row = document.createElement('label')
    const text = document.createElement('span')
    const name = document.createElement('strong')
    const about = document.createElement('small')
    const box = document.createElement('input')
    name.textContent = label
    about.id = 'about-' + id
    about.textContent = description
    box.type = 'checkbox'
    box.name = id
    box.checked = settings.plugins[id]
    box.setAttribute('aria-label', label)
    box.setAttribute('aria-describedby', about.id)
    box.onchange = () => apply({ plugins: { ...settings.plugins, [id]: box.checked } })
    text.append(name, about)
    row.append(text, box)
    list.append(row)
  }
  body.append(list)
  list.querySelector('input')?.focus()
}
