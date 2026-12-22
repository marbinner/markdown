// One counter set per render, independent of viewport, selection and cached notes.
// A skipped Markdown level descends only one step, just as in the outline.
export function documentNumbers() {
  const path: { level: number; index: number }[] = []
  let equation = 0
  function section(level: number) {
    let index = 1
    while (path.length && path.at(-1)!.level >= level) index = path.pop()!.index + 1
    path.push({ level, index })
    return path.map((p) => p.index).join('.')
  }
  return {
    section,
    nextEquation: () => ++equation,
  }
}

const label = (number: number) => '<span class="equation-number">(' + number + ')</span>'
const plain = (html: string) => html.replace(/<[^>]*>|\u200b/g, '')

// KaTeX marks each row to number, and its stylesheet counts the marks that
// happen to be on the page. These patterns find the marks in its markup.
const tags = '<span class="katex-tag">'
const mark = '<span class="eqn-num"></span>'
const row = /(<span style="top:[-\d.]+em;"><span class="pstrut"[^>]*><\/span>)/
const spokenMark = /<mtd class ?="mml-eqn-num"><\/mtd>/g
// An equation without such marks still gets one number, unless it says no.
const silent = /\\(?:notag|nonumber)(?![a-zA-Z])|\\begin\s*\{(?:equation|align|alignat|gather)\*\}/

/**
 * Number a display equation, or each row of an align or gather environment.
 * Without a counter it only removes the marks. `rows` has the numbers and
 * manual tags as text. `number` is the first one that was counted.
 */
export function numberEquation(html: string, source: string, next?: () => number) {
  const rows: (string | undefined)[] = []
  let number: number | undefined
  function count() {
    const current = next?.()
    number ??= current
    return current
  }
  const start = html.indexOf(tags)
  if (start < 0) {
    if (!next || silent.test(source)) return { html, rows }
    rows.push(String(count()))
    const numbered = html && '<div class="numbered-equation">' + html + label(number!) + '</div>'
    return { html: numbered, rows, number }
  }
  const spoken: string[] = []
  const parts = html.slice(start).split(row)
  // One manual tag for the whole equation, or a cell after each separator.
  for (let i = parts.length > 1 ? 2 : 0; i < parts.length; i += 2) {
    if (parts[i].startsWith(mark)) {
      const current = count()
      parts[i] = (current ? label(current) : '<span></span>') + parts[i].slice(mark.length)
    } else if (parts[i].startsWith('<span></span>')) {
      rows.push(undefined)
      continue
    }
    const text = plain(parts[i])
    spoken.push(text)
    rows.push(text.replace(/^\((.*)\)$/, '$1') || undefined)
  }
  // The markup for screen readers has the same marks in the same order.
  const speech = html
    .slice(0, start)
    .replace(spokenMark, () => '<mtd><mtext>' + (spoken.shift() ?? '') + '</mtext></mtd>')
  return { html: speech + parts.join(''), rows, number }
}
