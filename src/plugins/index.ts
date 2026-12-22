import type { Plugin } from '../core/plugin'
import { diagrams } from './diagrams'
import { frontMatter } from './front-matter'
import { links } from './links'
import { math } from './math'
import { outline } from './outline'
import { paste } from './paste'
import { spellcheck } from './spellcheck'
import { tasks } from './tasks'
import { templates } from './templates'
import { theorems } from './theorems'
import { wordCount } from './word-count'

// Every plugin that ships with the editor. Add yours here.
export const plugins: Plugin[] = [
  outline,
  math,
  theorems,
  tasks,
  frontMatter,
  links,
  paste,
  templates,
  diagrams,
  wordCount,
  spellcheck,
]
