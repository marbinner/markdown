import { allMacros } from '../core/macros.ts'
import { activePlugins } from '../core/syntax.ts'
import { brokenFormulas } from '../render/mathCheck.ts'

/** Tell the agent right away when a formula it wrote shows up as raw TeX. */
export function formulaReport(before: string, after: string) {
  const broken = brokenFormulas(before, after, allMacros(), activePlugins())
  if (!broken.length) return ''
  return [
    '\n\n' + (broken.length === 1 ? 'This formula does not render:' : 'These formulas do not render:'),
    ...broken
      .slice(0, 20)
      .map(
        ({ line, source, reason }) => '- Line ' + line + ': ' + source.slice(0, 200) + '\n  ' + reason,
      ),
    ...(broken.length > 20 ? ['- and ' + (broken.length - 20) + ' more'] : []),
  ].join('\n')
}
