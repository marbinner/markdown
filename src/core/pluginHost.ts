import type { Extension } from '@codemirror/state'
import type { Plugin } from './plugin.ts'
import type { PluginEditor } from './pluginEditor.ts'

/** Collects what a plugin set up, so that turning it off removes everything. */
export type Scope = (cleanup: () => void) => void

type Running = { editor: PluginEditor; extension: Extension; stop: () => void }
type Host = {
  plugins: readonly Plugin[]
  enabled: (plugin: Plugin) => boolean
  editor: (scope: Scope) => PluginEditor
  extend: (extensions: Extension[]) => void
  notify: (text: string) => void
}

// Turn plugins on and off while the editor runs. A plugin that fails must
// never keep the notebook from opening or take another plugin down with it.
export function pluginHost({ plugins, enabled, editor: createEditor, extend, notify }: Host) {
  const running = new Map<Plugin, Running>()
  const failed = new Set<Plugin>()

  function fail(plugin: Plugin, action: string, error: unknown) {
    console.error('Plugin ' + plugin.id + ' ' + action, error)
    const reason = error instanceof Error ? error.message : String(error)
    notify(plugin.label + ' ' + action + '. ' + reason)
  }
  function start(plugin: Plugin) {
    const cleanups: (() => void)[] = []
    function stop() {
      for (const cleanup of cleanups.splice(0).reverse()) {
        try {
          cleanup()
        } catch (error) {
          console.error('Plugin ' + plugin.id + ' did not clean up', error)
        }
      }
    }
    try {
      const editor = createEditor((cleanup) => cleanups.push(cleanup))
      const extension = plugin.extensions?.(editor) ?? []
      const cleanup = plugin.start?.(editor)
      if (cleanup) cleanups.push(cleanup)
      running.set(plugin, { editor, extension, stop })
    } catch (error) {
      stop()
      failed.add(plugin)
      fail(plugin, 'could not start', error)
    }
  }
  function update() {
    let changed = false
    for (const plugin of plugins) {
      const on = enabled(plugin)
      if (!on) failed.delete(plugin)
      if (on === running.has(plugin) || (on && failed.has(plugin))) continue
      changed = true
      if (on) start(plugin)
      else {
        running.get(plugin)!.stop()
        running.delete(plugin)
      }
    }
    // Follow the order of the list, whichever was turned on last.
    if (changed) extend(plugins.flatMap((plugin) => running.get(plugin)?.extension ?? []))
  }
  async function run(plugin: Plugin, id: string, argument?: string) {
    const active = running.get(plugin)
    if (!active) return notify('Turn on “' + plugin.label + '” with :plugins to use this.')
    try {
      await plugin.commands![id].run(active.editor, argument)
    } catch (error) {
      fail(plugin, 'could not finish', error)
    }
  }
  /** Commands that belong in the layout menu, for plugins that are on. */
  function menu() {
    return plugins
      .filter((plugin) => running.has(plugin))
      .flatMap((plugin) => Object.entries(plugin.commands ?? {}))
      .flatMap(([id, { menu }]) => (menu ? [[id, menu] as const] : []))
  }
  return { update, run, menu }
}
