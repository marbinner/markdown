import type { Plugin } from '../core/plugin'
import { daily } from './daily'
import { diagrams } from './diagrams'
import { links } from './links'
import { math } from './math'
import { outline } from './outline'
import { paste } from './paste'
import { spellcheck } from './spellcheck'
import { templates } from './templates'
import { wordCount } from './word-count'

// Every plugin that ships with the editor. Add yours here.
export const plugins: Plugin[] = [
  outline,
  math,
  links,
  paste,
  templates,
  daily,
  diagrams,
  wordCount,
  spellcheck,
]
