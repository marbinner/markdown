import type { Plugin } from '../../core/plugin'
import { shorthandTyping } from './typing'

export const shorthands: Plugin = {
  id: 'shorthands',
  label: 'Math shorthands',
  description:
    'In formulas, turns x,. into bold, xhat, xbar, xvec and others into accents, Rbb and Lcal into letters for sets, three dots into \\dots and "words" into \\text{words}.',
  extensions: () => shorthandTyping,
}
