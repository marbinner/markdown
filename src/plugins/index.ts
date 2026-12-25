import type { Plugin } from '../core/plugin'
import { comments } from './comments'
import { daily } from './daily'
import { diagrams } from './diagrams'
import { frontMatter } from './front-matter'
import { linkPreviews } from './link-previews'
import { links } from './links'
import { macros } from './macros'
import { messageBar } from './message-bar'
import { math } from './math'
import { outline } from './outline'
import { paste } from './paste'
import { photo } from './photo'
import { reading } from './reading'
import { reviews } from './review'
import { shorthands } from './shorthands'
import { spellcheck } from './spellcheck'
import { stream } from './stream'
import { tasks } from './tasks'
import { templates } from './templates'
import { tex } from './tex'
import { theorems } from './theorems'
import { touchKeys } from './touch-keys'
import { voice } from './voice'
import { wordCount } from './word-count'

// Every plugin that ships with the editor. Add yours here.
export const plugins: Plugin[] = [
  outline,
  reading,
  math,
  // Before tex, so that Backspace takes back a whole shorthand.
  shorthands,
  tex,
  macros,
  theorems,
  tasks,
  frontMatter,
  links,
  linkPreviews,
  comments,
  paste,
  photo,
  templates,
  daily,
  stream,
  voice,
  messageBar,
  reviews,
  diagrams,
  wordCount,
  touchKeys,
  spellcheck,
]
