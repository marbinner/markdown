import { defaults, parseSettings, type Settings } from '../core/settings.ts'
import type { Extra, Values } from './extras.ts'

type Kind = 'touch' | 'desktop'

// These depend on the screen and the keyboard. A new device starts with those
// of the last one of its kind and then keeps its own.
const personal = new Set(
  `vim wrap lineNumbers fontSize editorWidth alignment plugins.touch-keys plugins.message-bar plugins.spellcheck`.split(
    ' ',
  ),
)
// Which panels show changes all the time and is not worth keeping.
const passing = new Set(['layout', 'sidebar', 'outline', 'comments'])
const nested = ['agent', 'plugins', 'keys'] as const
const isNested = (name: string): name is (typeof nested)[number] => nested.includes(name as never)

/** Settings as a list of names and values, such as “theme” or “touch.fontSize”. */
export function listSettings(settings: Settings, kind: Kind): Values {
  const fields = Object.entries(settings).flatMap(([name, value]): [string, unknown][] =>
    isNested(name)
      ? Object.entries(value).map(([key, value]) => [`${name}.${key}`, value])
      : [[name, value]],
  )
  return Object.fromEntries(
    fields
      .filter(([name]) => !passing.has(name))
      .map(([name, value]) => [personal.has(name) ? `${kind}.${name}` : name, value]),
  )
}

/** Settings with what the list says. A new device also takes over what belongs to its kind. */
export function withList(settings: Settings, values: Values, kind: Kind, first: boolean): Settings {
  let result = settings
  const set = (settings: Settings, name: string, value: unknown) => {
    const next: Record<string, unknown> = structuredClone(settings)
    const [field, key] = name.split('.')
    if (key) Object.assign(next[field] as object, { [key]: value })
    else next[field] = value
    return next as Settings
  }
  const check = (next: Settings) => parseSettings(JSON.stringify(next), kind === 'touch')
  const changes: [name: string, value: unknown][] = []
  for (const name of Object.keys(listSettings(settings, kind))) {
    if (!(name in values)) continue
    const own = name.startsWith(kind + '.')
    if (own && !first) continue
    changes.push([own ? name.slice(kind.length + 1) : name, values[name]])
  }
  // Two shortcuts can only change places together.
  try {
    return check(changes.reduce((next, [name, value]) => set(next, name, value), settings))
  } catch {
    // Someone has edited the file, or a newer version knows more. Keep what is here instead.
    for (const [name, value] of changes)
      try {
        result = check(set(result, name, value))
      } catch {}
    return result
  }
}

/** The settings of this browser. Keys for OpenRouter and GitHub are not among them. */
export function settingsFile(
  settings: Settings,
  touch: boolean,
  use: (settings: Settings) => unknown,
): Extra {
  const kind = touch ? 'touch' : 'desktop'
  return {
    path: '.markdown/settings.json',
    initial: listSettings(defaults(touch), kind),
    read: () => listSettings(settings, kind),
    use: (values, first) => use(withList(settings, values, kind, first)),
  }
}

function lasting(comment: unknown) {
  const { path, kind, text, replacement, quote, dismissed } = (comment ?? {}) as Values
  return { path, kind, text, replacement, quote, dismissed }
}
type Comments = { everything(): Values; take(values: Values): Promise<unknown> }
/** What the agent has to say about passages. */
export const commentsFile = (comments: Comments): Extra => ({
  path: '.markdown/comments.json',
  initial: {},
  read: comments.everything,
  use: comments.take,
  // Every letter above a passage moves it.
  minor: (before, now) => JSON.stringify(lasting(before)) === JSON.stringify(lasting(now)),
})
