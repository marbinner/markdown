import type { Syntax } from '../render/syntax'
import { tasks } from './tasks/syntax'
import { theorems } from './theorems/syntax'

// What plugins add to Markdown, by the id of the plugin. Add yours here. The
// render worker loads this file, so keep everything it imports free of the page.
export const syntaxes: Record<string, Syntax> = {
  tasks,
  theorems,
}
