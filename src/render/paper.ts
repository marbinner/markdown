// The width that @page leaves for the text on A4, and the size it has there.
const layout =
  'display:block;position:fixed;visibility:hidden;width:170mm;max-width:none;font-size:11.5pt'

/** Lay out a finished note as on paper, out of sight. */
export function mountPage(html: string) {
  const article = document.createElement('article')
  article.innerHTML = html
  article.style.cssText = layout
  document.body.append(article)
  return article
}

/**
 * On paper an equation wraps between its terms, but a table or a fraction does
 * not. Note how much each has to shrink. Needs the fonts to be ready.
 */
export function fitToPage(article: HTMLElement) {
  const padding = (el: Element) => {
    const { paddingLeft, paddingRight } = getComputedStyle(el)
    return parseFloat(paddingLeft) + parseFloat(paddingRight)
  }
  const sizes = Array.from(article.querySelectorAll<HTMLElement>('.katex-display'), (display) => {
    const terms = display.querySelector('.katex-html')!
    const room = display.getBoundingClientRect().width - padding(display) - padding(terms)
    const widths = Array.from(
      terms.querySelectorAll(':scope > .katex-base'),
      (term) => term.getBoundingClientRect().width,
    )
    return { display, fit: room / Math.max(1, ...widths) }
  })
  for (const { display, fit } of sizes)
    // A numbered equation is often exactly as wide as its room.
    if (fit < 0.999) display.style.setProperty('--fit', String(Math.floor(fit * 1000) / 1000))
  article.removeAttribute('style')
}
