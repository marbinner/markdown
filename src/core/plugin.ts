import type { Extension } from '@codemirror/state'
import type { Icon } from '../ui/icons.ts'
import type { PluginEditor } from './pluginEditor.ts'

/** How a command appears in the palette, Vim and the keyboard. */
export type Command = {
  /** The palette reads it whenever it opens, so a getter can say what the command does now. */
  label: string
  /** Default keys after Space in normal mode. People can change them. */
  leader?: string
  /** A shortcut that works everywhere, such as 'Ctrl Shift O'. */
  shortcut?: string
  /** A normal-mode Vim mapping, such as 'gf'. */
  vim?: string
  /** Comma-separated phrases that find the command in the palette. */
  phrases?: string
  /** The shortest abbreviation Vim accepts, such as 'w' for :write. */
  prefix?: string
  /** Other names for the Vim command line. */
  aliases?: string[]
}

export type PluginCommand = Command & {
  /** Also list the command in the layout menu at the bottom right. */
  menu?: { label: string; icon: Icon; pressed?: () => boolean }
  /** Runs from the palette, a key, a menu or `:name argument`. */
  run(editor: PluginEditor, argument?: string): void | Promise<void>
}

/**
 * One feature in one folder. Add the object to `src/plugins/index.ts` and it
 * gets its commands, help text and an on/off switch.
 *
 * A plugin may import from the core. The core never imports a plugin. Leave
 * the page alone while the module loads and do all work in these functions.
 *
 * It can also teach notes new Markdown. See `Syntax` in `src/render/syntax.ts`.
 */
export type Plugin = {
  /** Saved in config.json. Keep it stable. */
  id: string
  /** Shown in the list of plugins. */
  label: string
  description: string
  /**
   * Set to false to let people turn it on themselves, or to 'touch' to have it
   * on from the start only where people use a finger, such as on a phone.
   */
  enabled?: boolean | 'touch'
  /** Command names are shared with Vim, so `template` also adds :template. */
  commands?: Record<string, PluginCommand>
  /**
   * CSS for the Markdown it adds, usually from `./style.css?inline`. It is in
   * the page while the plugin is on, and in exported pages.
   */
  style?: string
  /** Changes how the editor itself behaves or looks. */
  extensions?(editor: PluginEditor): Extension
  /**
   * Runs when the plugin turns on. Everything registered through `editor` is
   * removed when it turns off. Return a function to clean up anything else.
   */
  start?(editor: PluginEditor): void | (() => void)
}
