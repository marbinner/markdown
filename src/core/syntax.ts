import { plugins } from './commands.ts'
import { settings } from './config.ts'

const active = () => plugins.filter(({ id }) => settings.plugins[id])

/** The plugins that are on. The renderer picks those that add to Markdown. */
export const activePlugins = () => active().map(({ id }) => id)

/** Their styles for notes, for the page and for exports. */
export const pluginStyles = () =>
  active()
    .flatMap(({ style }) => style ?? [])
    .join('\n')
