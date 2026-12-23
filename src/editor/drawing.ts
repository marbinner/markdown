import { resolveLink } from '../notebook/links'

/** The words of a link can say anything. Show the address of one that leads to the web. */
function tellAddress(link: HTMLAnchorElement) {
  const target = resolveLink('', link.getAttribute('href') ?? '')
  const web = !!target && 'url' in target
  if (web) link.title = [link.title, target.url].filter(Boolean).join('\n')
  return web
}

/** Move the address of a link to `data-href`, where a click does something else first. */
function holdAddress(link: HTMLAnchorElement) {
  link.dataset.href = link.getAttribute('href') ?? ''
  link.removeAttribute('href')
}

/** Prepare the links of a note that someone edits. A click there places the cursor. */
export function quietLinks(el: Element) {
  for (const link of el.querySelectorAll('a')) {
    tellAddress(link)
    holdAddress(link)
  }
}

/**
 * Prepare the links of a text that is only there to be read. The browser opens
 * the web. The address of a note would lead it out of the editor, so whoever
 * shows the text follows `a[data-href]`.
 */
export function workingLinks(el: Element) {
  for (const link of el.querySelectorAll('a')) {
    if (tellAddress(link)) continue
    holdAddress(link)
    link.role = 'link'
    link.tabIndex = 0
    link.onkeydown = (event) => {
      if (event.key !== 'Enter' || event.isComposing) return
      // The click can move the focus to a note, which must not get this key.
      event.preventDefault()
      link.click()
    }
  }
}

/** Turn finished markup into something that can stand anywhere on the page. */
export function drawing(html: string, links: boolean) {
  const el = document.createElement('div')
  el.className = 'live-block'
  el.innerHTML = html
  for (const part of el.querySelectorAll('.live-only')) part.remove()
  for (const part of el.querySelectorAll('[id]')) part.removeAttribute('id')
  if (links) workingLinks(el)
  else for (const link of el.querySelectorAll('a')) link.removeAttribute('href')
  return el
}
