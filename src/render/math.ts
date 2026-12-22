import katex from 'katex'

export function parseMacros(input: string) {
  const entries = input
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      const match = line.match(/^\s*(\\[a-zA-Z]+)\s*=\s*(.+)$/)
      if (!match) throw new Error('Use one macro per line, e.g. \\R = \\mathbb{R}')
      return [match[1], match[2]]
    })
  return Object.fromEntries(entries)
}

export function mathRenderer(input: string) {
  const macros = parseMacros(input)
  const cache = new Map<string, string>()
  function formula(content: string, displayMode: boolean) {
    const key = Number(displayMode) + content
    const cached = cache.get(key)
    if (cached !== undefined) return cached
    let result: string
    try {
      result = katex.renderToString(content, {
        macros: { ...macros },
        displayMode,
        trust: false,
        strict: 'ignore',
        maxSize: 50,
        maxExpand: 500,
        output: 'htmlAndMathml',
      })
    } catch {
      result = ''
    }
    if (cache.size >= 1200) cache.delete(cache.keys().next().value!)
    cache.set(key, result)
    return result
  }

  function draft(source: string, displayMode: boolean) {
    const text = source.trim()
    if (text.length > 4096) return
    if (!text) return formula('\\square', displayMode)
    // Try only a few completions. These exist solely in the editing widget.
    let depth = 0
    for (const token of text.match(/\\.|[{}]/g) ?? []) {
      if (token === '{') depth++
      if (token === '}') depth--
    }
    const close = '}'.repeat(Math.max(0, Math.min(depth, 32)))
    const candidate = text.replace(/([_^])$/, '$1{\\square}') + close
    for (const part of new Set([
      text,
      candidate,
      candidate + '{\\square}',
      candidate + '{\\square}{\\square}',
      text.replace(/\\[a-zA-Z]*$/, '\\square') + close,
      text.replace(/\\[a-zA-Z]*$/, '') + close,
    ])) {
      if (!part) continue
      const output = formula(part, displayMode)
      if (output) return output
    }
    return undefined
  }
  return { formula, draft }
}
