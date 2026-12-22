import type { Extension } from '@codemirror/state'
import type { Plugin } from './plugin.ts'
import type { PluginEditor } from './pluginEditor.ts'
import { explain, isBug, logProblem } from './problems.ts'

/** Collects what a plugin set up, so that turning it off removes everything. */
export type Scope = (cleanup: () => void) => void

type Running = { editor: PluginEditor; extension: Extension; stop: () => void }
type Host = {
  plugins: readonly Plugin[]
  enabled: (plugin: Plugin) => boolean
  editor: (scope: Scope, refresh: () => void) => PluginEditor
  extend: (extensions: Extension[]) => void
  notify: (text: string) => void
}

// Turn plugins on and off while the editor runs. A plugin that fails must
// never keep the notebook from opening or take another plugin down with it.
export function pluginHost({ plugins, enabled, editor: createEditor, extend, notify }: Host) {
  const running = new Map<Plugin, Running>()
  const failed = new Set<Plugin>()
  const clashing = new Set<Plugin>()

  function fail(plugin: Plugin, action: string, error: unknown) {
    logProblem('Plugin ' + plugin.id + ' ' + action, error)
    const reason = isBug(error) ? 'Reload the page, or turn it off with :plugins.' : explain(error)
    notify(plugin.label + ' ' + action + '. ' + reason)
  }
  function start(plugin: Plugin) {
    const cleanups: (() => void)[] = []
    function stop() {
      for (const cleanup of cleanups.splice(0).reverse()) {
        try {
          cleanup()
        } catch (error) {
          logProblem('Plugin ' + plugin.id + ' did not clean up', error)
        }
      }
    }
    try {
      const editor = createEditor(
        (cleanup) => cleanups.push(cleanup),
        () => refresh(plugin),
      )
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
  function refresh(plugin: Plugin) {
    const state = running.get(plugin)
    if (!state) return
    state.extension = plugin.extensions?.(state.editor) ?? []
    combine()
  }
  // Follow the order of the list, whichever was turned on last. Extensions can
  // clash with each other, which only shows once they are used together.
  function combine() {
    const active = plugins.flatMap((plugin) => {
      const state = running.get(plugin)
      return state ? [{ plugin, ...state }] : []
    })
    try {
      return extend(active.flatMap(({ extension }) => extension))
    } catch {
      extend([])
    }
    // Add them one by one and leave out only those that don't fit.
    let fitting: Extension[] = []
    for (const { plugin, extension, stop } of active) {
      try {
        const next = fitting.concat(extension)
        extend(next)
        fitting = next
      } catch (error) {
        stop()
        running.delete(plugin)
        clashing.add(plugin)
        fail(plugin, 'could not start', error)
      }
    }
  }
  function update() {
    let changed = false
    for (const [plugin, { stop }] of running) {
      if (enabled(plugin)) continue
      stop()
      running.delete(plugin)
      changed = true
    }
    // With one plugin gone, those that clashed with it may fit again.
    if (changed) clashing.clear()
    for (const plugin of plugins) {
      if (!enabled(plugin)) {
        failed.delete(plugin)
        clashing.delete(plugin)
      } else if (!running.has(plugin) && !failed.has(plugin) && !clashing.has(plugin)) {
        start(plugin)
        changed = true
      }
    }
    if (changed) combine()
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
