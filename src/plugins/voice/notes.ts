import { ViewPlugin } from '@codemirror/view'
import type { PluginEditor } from '../../core/pluginEditor'
import { resolveLink } from '../../notebook/links'
import { isRecording, secondsIn, type Voice } from '../../notebook/voice'
import { player } from './player'

/** The paragraph that a player stands for. */
const paragraphs = new WeakMap<Element, Element>()

/**
 * Show players in place of the paragraphs that only lead to a recording. Their
 * links count from the note at `from`. They have to work, or wait for a click.
 */
export function showPlayers(
  editor: PluginEditor,
  root: ParentNode,
  from: string,
  show: (voice: Voice) => HTMLElement = (voice) => player(editor, voice),
) {
  for (const link of root.querySelectorAll<HTMLElement>('p > a[data-href]:only-child')) {
    const paragraph = link.parentElement!
    const to = paragraph.childNodes.length === 1 && resolveLink(from, link.dataset.href!)
    if (!to || !('path' in to) || !isRecording(to.path)) continue
    const el = show({ path: to.path, seconds: secondsIn(link.textContent) })
    paragraphs.set(el, paragraph)
    paragraph.replaceWith(el)
  }
}

/** Players in the open note, while someone writes in it and while they read. */
export const notePlayers = (editor: PluginEditor) =>
  ViewPlugin.define((view) => {
    function show() {
      const { path } = editor.position()
      showPlayers(editor, view.contentDOM, path, (voice) => quiet(player(editor, voice)))
    }
    // The text that is there already.
    view.requestMeasure({ key: show, read() {}, write: show })
    return {
      // Before the browser draws the page, so that nothing jumps.
      docViewUpdate: show,
      destroy() {
        for (const el of view.contentDOM.querySelectorAll('.voice-player'))
          el.replaceWith(paragraphs.get(el) ?? '')
        view.requestMeasure()
      },
    }
  })

/** A press on a player is not a press on the text. The cursor and the keyboard stay where they are. */
function quiet(el: HTMLElement) {
  for (const type of ['pointerdown', 'mousedown', 'click'])
    el.addEventListener(type, (event) => {
      event.stopPropagation()
      if (type === 'mousedown') event.preventDefault()
    })
  return el
}
