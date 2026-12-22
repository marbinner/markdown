import { settings } from './config.ts'
import { editorEvents } from './events.ts'

// What plugins define, such as the macros in a note.
const added = new Map<object, readonly string[]>()

/** Define macros in the form of config.json. A new list replaces the last one of this owner. */
export function defineMacros(owner: object, macros: readonly string[]) {
  if ((added.get(owner) ?? []).join('\n') === macros.join('\n')) return
  if (macros.length) added.set(owner, macros)
  else added.delete(owner)
  editorEvents.publish({ type: 'macros.changed' })
}

/** Every TeX definition in use, one per line. Those from plugins win over config.json. */
export function allMacros() {
  const all = new Map<string, string>()
  for (const macro of [settings.macros, ...added.values()].flat())
    all.set(macro.slice(0, macro.indexOf('=')).trim(), macro)
  return [...all.values()].join('\n')
}
