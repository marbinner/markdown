import { Decoration, MatchDecorator, ViewPlugin } from '@codemirror/view'
import type { Plugin } from '../../core/plugin'
import { inlineMath } from './inlineMath'
import './style.css'

const maths = new MatchDecorator({
  regexp: /\$\$|\$[^$\n]+\$|\\[a-zA-Z]+|\\[()[\]]/g,
  decoration: (match) => Decoration.mark({ class: match[0] === '$$' ? 'math-delimiter' : 'math' }),
})
const decorateMath = ViewPlugin.define(
  (view) => ({
    set: maths.createDeco(view),
    update(u) {
      this.set = maths.updateDeco(u, this.set)
    },
  }),
  { decorations: (p) => p.set },
)

export const math: Plugin = {
  id: 'math',
  label: 'Math editing',
  description:
    'Highlights formulas in the source and previews inline equations while you type. Notes always render their math.',
  extensions: () => [decorateMath, inlineMath],
}
