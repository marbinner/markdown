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

export function numberedEquation(html: string, number: number) {
  return (
    '<div class="numbered-equation">' +
    html +
    '<span class="equation-number">(' +
    number +
    ')</span></div>'
  )
}
