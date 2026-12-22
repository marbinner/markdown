import type { Plugin } from '../core/plugin'
import { diagrams } from './diagrams'
import { links } from './links'
import { math } from './math'
import { outline } from './outline'
import { paste } from './paste'
import { spellcheck } from './spellcheck'
import { templates } from './templates'
import { tex } from './tex'
import { wordCount } from './word-count'

// Every plugin that ships with the editor. Add yours here.
export const plugins: Plugin[] = [
  outline,
  math,
  tex,
  links,
  paste,
  templates,
  diagrams,
  wordCount,
  spellcheck,
]
