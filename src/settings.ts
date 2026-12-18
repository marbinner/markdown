// Only editor preferences belong here. This file can be shared independently of a notebook.
export const bindings = {
  open: 'o',
  find: 's',
  agent: 'a',
  grepnotes: 'fg',
  notes: 'e',
  outline: 'm',
  new: 'n',
  rename: 'r',
  remove: 'd',
  write: 'w',
  copy: 'y',
  import: 'i',
  previous: 'b',
  versions: 'h',
  commands: '?',
  config: 'c',
  live: 'vl',
  narrower: '[',
  wider: ']',
  smaller: '-',
  larger: '+',
  resetsize: '0',
  position: 'va',
  theme: 't',
  export: 'x',
  account: 'g',
  sync: '',
}

export type Command = Exclude<keyof typeof bindings, 'find'>
export type Settings = {
  agent: { model: string; instructions: string }
  theme: 'system' | 'dark' | 'light'
  vim: boolean
  wrap: boolean
  lineNumbers: 'absolute' | 'relative' | 'off'
  fontSize: number
  editorWidth: number
  alignment: 'left' | 'center' | 'right'
  layout: 'live' | 'editor'
  sidebar: boolean
  outline: boolean
  macros: string[]
  keys: typeof bindings
}

export const defaultSize = { editorWidth: 820, fontSize: 15 }
export const widthRange = [320, 3200] as const
export const fontRange = [11, 28] as const

export function defaults(touch: boolean): Settings {
  return {
    agent: { model: 'deepseek/deepseek-v4.1-flash-1214', instructions: '' },
    theme: 'system',
    vim: !touch,
    wrap: true,
    lineNumbers: 'absolute',
    ...defaultSize,
    alignment: 'center',
    layout: 'live',
    sidebar: false,
    outline: false,
    macros: [String.raw`\R = \mathbb{R}`, String.raw`\E = \mathbb{E}`, String.raw`\P = \mathbb{P}`],
    keys: { ...bindings },
  }
}

function checkFields(obj: unknown, template: object, field: string) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj))
    throw new Error(field + ' must be a JSON object.')
  for (const key of Object.keys(obj))
    if (!Object.hasOwn(template, key)) throw new Error('Unknown ' + field + ' field “' + key + '”.')
}

export function checkInstructions(value: unknown) {
  if (typeof value !== 'string') throw new Error('agent.instructions must be text.')
  if (/sk-or-[\w-]{10,}/i.test(value)) throw new Error('Keep API keys out of agent instructions.')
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
    (obj?.lineNumbers === undefined && obj?.relativeNumbers === true)
  ) {
    obj.lineNumbers = obj.lineNumbers === false ? 'off' : obj.relativeNumbers ? 'relative' : 'absolute'
  }
  delete obj?.relativeNumbers
  // Prefer a custom binding over the previous default for the same picker.
  const keys = obj?.keys
  if (keys && typeof keys === 'object') {
    if (keys.findnote && keys.findnote !== 'ff' && (!keys.open || keys.open === 'o'))
      keys.open = keys.findnote
    if (keys.shortcuts && (!keys.commands || keys.commands === 'a')) keys.commands = keys.shortcuts
    // Space s used to sync. Keep custom sync keys and migrate the old default.
    if (!Object.hasOwn(keys, 'find') && keys.sync === 's') keys.sync = ''
    delete keys.findnote
    delete keys.shortcuts
  }
  checkFields(obj, base, 'config')
  const config: Settings = { ...base, ...obj }
  for (const k of Object.keys(base) as (keyof Settings)[]) {
    if (typeof config[k] !== typeof base[k]) throw new Error(k + ' must be a ' + typeof base[k] + '.')
  }
  for (const [key, options] of [
    ['theme', ['system', 'light', 'dark']],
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
  if (
    typeof config.agent.model !== 'string' ||
    !/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._:-]+$/.test(config.agent.model)
  )
    throw new Error('Use an OpenRouter model ID such as ' + base.agent.model + '.')
  checkFields(config.keys, bindings, 'keys')
  const supplied = config.keys
  config.keys = { ...bindings, ...supplied }
  // A newly introduced default must not invalidate an existing custom mapping.
  for (const name of [
    'open',
    'find',
    'outline',
    'agent',
    'commands',
    'live',
    'narrower',
    'wider',
    'smaller',
    'larger',
    'resetsize',
  ] as const) {
    const key = bindings[name]
    if (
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

export function migrate(storage: Pick<Storage, 'getItem'>, touch: boolean) {
  const config = defaults(touch)
  const get = (key: string) => storage.getItem(key)
  const theme = get('theme')
  if (theme === 'light' || theme === 'dark') config.theme = theme
  if (get('layout') === 'editor') config.layout = 'editor'
  if (get('vim') !== null) config.vim = get('vim') !== 'off'
  config.wrap = get('wrap') !== 'off'
  if (get('relative') === 'on') config.lineNumbers = 'relative'
  const size = Number(get('size'))
  if (size >= 11 && size <= 28) config.fontSize = Math.round(size)
  const macros = get('macros')
  if (macros !== null) config.macros = macros.split(/\r?\n/).filter((s) => s.trim())
  return config
}
