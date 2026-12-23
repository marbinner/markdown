import { headingNames, resolveLink } from '../notebook/links'
import { equationAddress } from './equations'

// The width that @page leaves for the text on A4, and the size it has there.
const layout =
  'display:block;position:fixed;visibility:hidden;width:170mm;max-width:none;font-size:var(--paper)'

/** Let links lead to their place on the page. Those that lead to other notes become text. */
function settleLinks(article: HTMLElement) {
  // Give headings the names that [links](#like-this) use.
  const name = headingNames()
  for (const heading of article.querySelectorAll<HTMLElement>(':is(h1, h2, h3, h4, h5, h6):not([id])')) {
    const title = heading.cloneNode(true) as HTMLElement
    title.querySelector('.section-number')?.remove()
    heading.id = name(title.textContent ?? '')
  }
  const places = new Set(Array.from(article.querySelectorAll('[id]'), ({ id }) => id))
  for (const link of article.querySelectorAll('a')) {
    const href = link.getAttribute('href') ?? ''
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href)) continue
    const target = resolveLink('', href)
    const heading = target && 'path' in target && !target.path ? target.heading : ''
    const place = [heading, heading.toLowerCase(), equationAddress(heading)].find((id) => places.has(id))
    if (place) {
      link.setAttribute('href', '#' + place)
      continue
    }
    const text = document.createElement('span')
    text.append(...link.childNodes)
    if (link.className) text.className = link.className
    if (link.title) text.title = link.title
    link.replaceWith(text)
  }
}

/** Lay out a finished note as on paper, out of sight. */
export function mountPage(html: string) {
  const article = document.createElement('article')
  article.innerHTML = html
  // Some parts only help while writing. Their data can still name the page.
  for (const part of article.querySelectorAll<HTMLElement>('.live-only')) {
    Object.assign(article.dataset, part.dataset)
    part.remove()
  }
  settleLinks(article)
  article.style.cssText = layout
  document.body.append(article)
  return article
}

/**
 * On paper an equation wraps between its terms, but a table or a fraction does
 * not. Note how much each has to shrink, and the room that its tag needs. The
 * formula stays in the center, so both sides get that room. Needs the fonts to
 * be ready.
 */
export function fitToPage(article: HTMLElement) {
  const sizes = Array.from(article.querySelectorAll<HTMLElement>('.katex-display'), (display) => {
    const terms = display.querySelector('.katex-html')!
    const tag = terms.querySelector(':scope > .katex-tag')?.lastElementChild
    const side = tag?.getBoundingClientRect().width ?? 0
    const room = display.querySelector('.katex')!.getBoundingClientRect().width - 2 * side
    const widths = Array.from(
      terms.querySelectorAll(':scope > .katex-base'),
      (term) => term.getBoundingClientRect().width,
    )
    return { display, side, fit: room / Math.max(1, ...widths) }
  })
  for (const { display, side, fit } of sizes) {
    if (side) display.style.setProperty('--side', side + 'px')
    // A numbered equation is often exactly as wide as its room. Letters can be
    // a little wider in print than on the screen, so leave some space.
    if (fit < 0.999) display.style.setProperty('--fit', (fit * 0.99).toFixed(3))
  }
  article.removeAttribute('style')
}
