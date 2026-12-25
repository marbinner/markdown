import { bindings, plugins } from './commands.ts'

/** What notes can be written and shown in. See document.css for each of them. */
export const fonts = {
  latex: 'Computer Modern',
  serif: 'Source Serif',
  ibm: 'IBM Plex Mono',
  jetbrains: 'JetBrains Mono',
}
export type Font = keyof typeof fonts

export type Settings = {
  /**
   * Without an `imageModel`, the model gets the messages with images, too. The
   * `voiceModel` writes down voice messages, and without it the editor chooses.
   */
  agent: { model: string; imageModel: string; voiceModel: string; instructions: string }
  theme: 'system' | 'dark' | 'light'
  font: Font
  vim: boolean
  wrap: boolean
  lineNumbers: 'absolute' | 'relative' | 'off'
  fontSize: number
  editorWidth: number
  alignment: 'left' | 'center' | 'right'
  layout: 'live' | 'editor'
  sidebar: boolean
  outline: boolean
  /** Whether comments show. The plugin with that name keeps them either way. */
  comments: boolean
  numbered: boolean
  macros: string[]
  /** Which plugins are on, by id. */
  plugins: Record<string, boolean>
  /** Keys after Space, by command. */
  keys: Record<string, string>
}

export const defaultSize = { editorWidth: 820, fontSize: 15 }
export const widthRange = [320, 3200] as const
export const fontRange = [11, 28] as const

export function defaults(touch: boolean): Settings {
  return {
    agent: {
      model: 'deepseek/deepseek-v4.1-flash-1214',
      imageModel: '',
      voiceModel: '',
      instructions: '',
    },
    theme: 'system',
    font: 'latex',
    vim: !touch,
    wrap: true,
    lineNumbers: touch ? 'off' : 'relative',
    ...defaultSize,
    alignment: 'center',
    layout: 'live',
    sidebar: false,
    outline: true,
    comments: true,
    numbered: true,
    macros: [String.raw`\R = \mathbb{R}`, String.raw`\E = \mathbb{E}`, String.raw`\P = \mathbb{P}`],
    plugins: Object.fromEntries(
      plugins.map(({ id, enabled = true }) => [id, enabled === 'touch' ? touch : enabled]),
    ),
    keys: { ...bindings },
  }
}

function checkFields(obj: unknown, template: object, field: string) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj))
    throw new Error(field + ' must be a JSON object.')
  for (const key of Object.keys(obj))
    if (!Object.hasOwn(template, key)) throw new Error('Unknown ' + field + ' field “' + key + '”.')
}

// A leading ~ marks an OpenRouter name for the latest version of a model.
export const modelId = /^~?[a-zA-Z0-9._-]+\/[a-zA-Z0-9._:-]+$/

export function checkInstructions(value: unknown) {
  if (typeof value !== 'string') throw new Error('agent.instructions must be text.')
  if (/sk-or-[\w-]{10,}/i.test(value)) throw new Error('Keep API keys out of agent instructions.')
}

function upgradeKeys(keys: Record<string, string>) {
  // Prefer a custom binding over the previous default for the same picker.
  if (keys.findnote && keys.findnote !== 'ff' && (!keys.open || keys.open === 'o'))
    keys.open = keys.findnote
  if (keys.shortcuts && (!keys.commands || keys.commands === 'a')) keys.commands = keys.shortcuts
  // Space s used to sync. Keep custom sync keys and migrate the old default.
  if (!Object.hasOwn(keys, 'find') && keys.sync === 's') keys.sync = ''
  delete keys.findnote
  delete keys.shortcuts
}

export function parseSettings(text: string, touch: boolean): Settings {
  const base = defaults(touch)
  const obj = JSON.parse(text)
  // The outline previously shared the file browser's visibility.
  if (obj?.sidebarView === 'outline' || obj?.sidebarView === 'files') {
    if (obj.sidebarView === 'outline') {
      obj.outline ??= obj.sidebar ?? false
      obj.sidebar = false
    }
    delete obj.sidebarView
  }
  // Upgrade both saved preferences and config files from the old preview layouts.
  if (obj?.layout === 'split' || obj?.layout === 'stack' || obj?.preview === true) obj.layout = 'live'
  for (const old of ['preview', 'previewSide', 'splitPercent', 'stackPercent', 'scrollSync'])
    delete obj?.[old]
  for (const old of ['preview', 'split', 'flip', 'stack', 'zen']) delete obj?.keys?.[old]
  if (
    typeof obj?.lineNumbers === 'boolean' ||
    (obj?.lineNumbers === undefined && typeof obj?.relativeNumbers === 'boolean')
  ) {
    obj.lineNumbers = obj.lineNumbers === false ? 'off' : obj.relativeNumbers ? 'relative' : 'absolute'
  }
  delete obj?.relativeNumbers
  // This was the default for a day and got saved without anyone choosing it.
  if (obj?.font === 'plex') delete obj.font
  if (obj?.keys && typeof obj.keys === 'object') upgradeKeys(obj.keys)
  checkFields(obj, base, 'config')
  const config: Settings = { ...base, ...obj }
  for (const k of Object.keys(base) as (keyof Settings)[]) {
    if (typeof config[k] !== typeof base[k]) throw new Error(k + ' must be a ' + typeof base[k] + '.')
  }
  for (const [key, options] of [
    ['theme', ['system', 'light', 'dark']],
    ['font', Object.keys(fonts)],
    ['alignment', ['left', 'center', 'right']],
    ['layout', ['live', 'editor']],
    ['lineNumbers', ['absolute', 'relative', 'off']],
  ] as const) {
    if (!options.some((v) => v === config[key]))
      throw new Error(key + ' must be one of ' + options.join(', ') + '.')
  }
  for (const [key, min, max] of [
    ['fontSize', ...fontRange],
    ['editorWidth', ...widthRange],
  ] as const) {
    const value = config[key]
    if (!Number.isInteger(value) || value < min || value > max)
      throw new Error(key + ' must be a whole number from ' + min + ' to ' + max + '.')
  }
  if (
    !Array.isArray(config.macros) ||
    config.macros.some(
      (v) => typeof v !== 'string' || !/^\s*\\[a-zA-Z]+\s*=\s*.+$/.test(v) || /[\r\n]/.test(v),
    )
  )
    throw new Error('Use one equation per macro, e.g. "\\\\R = \\\\mathbb{R}".')
  checkFields(config.agent, base.agent, 'agent')
  config.agent = { ...base.agent, ...config.agent }
  checkInstructions(config.agent.instructions)
  const { model, imageModel, voiceModel } = config.agent
  for (const id of [model, ...[imageModel, voiceModel].filter((id) => id !== '')])
    if (typeof id !== 'string' || !modelId.test(id))
      throw new Error('Use an OpenRouter model ID such as ' + base.agent.model + '.')
  checkFields(config.plugins, base.plugins, 'plugins')
  config.plugins = { ...base.plugins, ...config.plugins }
  for (const [id, on] of Object.entries(config.plugins))
    if (typeof on !== 'boolean') throw new Error('plugins.' + id + ' must be true or false.')
  checkFields(config.keys, bindings, 'keys')
  const supplied = config.keys
  config.keys = { ...bindings, ...supplied }
  // A default that these settings do not know yet gives way to a key that someone chose.
  for (const [name, key] of Object.entries(bindings)) {
    if (
      key &&
      !Object.hasOwn(supplied, name) &&
      Object.values(supplied).some(
        (value) =>
          typeof value === 'string' && value && (key.startsWith(value) || value.startsWith(key)),
      )
    )
      config.keys[name] = ''
  }
  const active: string[] = []
  for (const [name, keys] of Object.entries(config.keys)) {
    if (typeof keys !== 'string' || !/^[a-z0-9?+\[\]-]{0,4}$/.test(keys))
      throw new Error('keys.' + name + ' accepts up to four keys from a–z, 0–9, ?, +, -, [ and ].')
    if (!keys) continue
    const conflict = active.find((k) => k.startsWith(keys) || keys.startsWith(k))
    if (conflict) throw new Error('Space ' + keys + ' conflicts with Space ' + conflict + '.')
    active.push(keys)
  }
  return config
}

// Plugins come and go between versions. Forget what a removed one saved
// instead of rejecting the rest of the preferences with it.
export function restoreSettings(saved: string, touch: boolean): Settings {
  const obj = JSON.parse(saved)
  for (const [field, known] of [
    ['plugins', defaults(touch).plugins],
    ['keys', bindings],
  ] as const) {
    const values = obj?.[field]
    if (!values || typeof values !== 'object') continue
    if (field === 'keys') upgradeKeys(values)
    for (const name of Object.keys(values)) if (!Object.hasOwn(known, name)) delete values[name]
  }
  return parseSettings(JSON.stringify(obj), touch)
}

/** Whatever can still be read, field by field. The rest goes back to its default. */
export function salvageSettings(saved: string, touch: boolean): Settings {
  const settings = defaults(touch)
  let old = {}
  try {
    old = JSON.parse(saved) ?? {}
  } catch {}
  for (const [name, value] of Object.entries(old))
    try {
      if (!Object.hasOwn(settings, name)) continue
      const { [name as keyof Settings]: field } = restoreSettings(
        JSON.stringify({ [name]: value }),
        touch,
      )
      Object.assign(settings, { [name]: field })
    } catch {}
  return settings
}

export function migrate(storage: Pick<Storage, 'getItem'>, touch: boolean) {
  const config = defaults(touch)
  const get = (key: string) => storage.getItem(key)
  const theme = get('theme')
  if (theme === 'light' || theme === 'dark') config.theme = theme
  if (get('layout') === 'editor') config.layout = 'editor'
  if (get('vim') !== null) config.vim = get('vim') !== 'off'
  config.wrap = get('wrap') !== 'off'
  if (get('relative') === 'off') config.lineNumbers = 'absolute'
  const size = Number(get('size'))
  if (size >= 11 && size <= 28) config.fontSize = Math.round(size)
  const macros = get('macros')
  if (macros !== null) config.macros = macros.split(/\r?\n/).filter((s) => s.trim())
  return config
}
