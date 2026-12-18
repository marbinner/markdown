// Only editor preferences belong here. This file can be shared independently of a notebook.
export const bindings = {
  findnote: 'ff',
  open: 'o',
  grepnotes: 'fg',
  notes: 'e',
  new: 'n',
  rename: 'r',
  remove: 'd',
  write: 'w',
  copy: 'y',
  import: 'i',
  previous: 'b',
  versions: 'h',
  commands: 'a',
  config: 'c',
  shortcuts: '?',
  zen: 'z',
  live: 'vl',
  preview: 'p',
  split: 'vs',
  stack: 'vb',
  flip: 'vf',
  position: 'va',
  theme: 't',
  export: 'x',
  account: 'g',
  sync: 's',
}

export type Command = keyof typeof bindings
export type Settings = {
  theme: 'system' | 'dark' | 'light'
  vim: boolean
  wrap: boolean
  lineNumbers: boolean
  relativeNumbers: boolean
  fontSize: number
  editorWidth: number
  alignment: 'left' | 'center' | 'right'
  layout: 'live' | 'editor' | 'split' | 'stack'
  preview: boolean
  previewSide: 'right' | 'left'
  splitPercent: number
  stackPercent: number
  scrollSync: boolean
  sidebar: boolean
  macros: string[]
  keys: typeof bindings
}

export function defaults(touch: boolean): Settings {
  return {
    theme: 'system',
    vim: !touch,
    wrap: true,
    lineNumbers: true,
    relativeNumbers: false,
    fontSize: 15,
    editorWidth: 820,
    alignment: 'center',
    layout: 'live',
    preview: false,
    previewSide: 'right',
    splitPercent: 52,
    stackPercent: 58,
    scrollSync: true,
    sidebar: false,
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

export function parseSettings(text: string, touch: boolean): Settings {
  const base = defaults(touch)
  const obj = JSON.parse(text)
  checkFields(obj, base, 'config')
  const config: Settings = { ...base, ...obj }
  for (const k of Object.keys(base) as (keyof Settings)[]) {
    if (typeof config[k] !== typeof base[k]) throw new Error(k + ' must be a ' + typeof base[k] + '.')
  }
  for (const [key, options] of [
    ['theme', ['system', 'light', 'dark']],
    ['alignment', ['left', 'center', 'right']],
    ['layout', ['live', 'editor', 'split', 'stack']],
    ['previewSide', ['left', 'right']],
  ] as const) {
    if (!options.some((v) => v === config[key]))
      throw new Error(key + ' must be one of ' + options.join(', ') + '.')
  }
  for (const [key, min, max] of [
    ['fontSize', 11, 28],
    ['editorWidth', 320, 3200],
    ['splitPercent', 25, 75],
    ['stackPercent', 25, 75],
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
  checkFields(config.keys, bindings, 'keys')
  const supplied = config.keys
  config.keys = { ...bindings, ...supplied }
  // A newly introduced default must not invalidate an existing custom mapping.
  for (const name of ['open', 'live'] as const) {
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
    if (typeof keys !== 'string' || !/^[a-z0-9?]{0,4}$/.test(keys))
      throw new Error('keys.' + name + ' accepts up to four lowercase letters, digits or ?.')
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
  const layout = get('layout')
  if (layout === 'editor' || layout === 'split') config.layout = layout
  config.preview = layout === 'preview'
  if (get('vim') !== null) config.vim = get('vim') !== 'off'
  config.wrap = get('wrap') !== 'off'
  config.relativeNumbers = get('relative') === 'on'
  config.scrollSync = get('scrollSync') !== 'off'
  const size = Number(get('size'))
  const split = Math.round(Number(get('split')))
  if (size >= 11 && size <= 28) config.fontSize = Math.round(size)
  if (split >= 25 && split <= 75) config.splitPercent = split
  const macros = get('macros')
  if (macros !== null) config.macros = macros.split(/\r?\n/).filter((s) => s.trim())
  return config
}
