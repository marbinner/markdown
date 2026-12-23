import type { PluginEditor } from '../../core/pluginEditor'
import { explain } from '../../core/problems'
import { dataUrl } from '../../render/export'
import { compact } from '../../ui/photos'
import type { Job } from './choose'

type Result = Awaited<ReturnType<PluginEditor['transcribe']>>

const times = (count: number, one: string, more: string) => (count === 1 ? one : count + more)

/** What someone should look at. The rest is a copy of the page. */
function summary({ unread, broken, cut }: Result, photos: number) {
  return [
    `The text of the ${times(photos, 'photo', ' photos')} is in your note.`,
    cut && 'It was too long, so the end is missing.',
    unread > 0 && `Check ${times(unread, 'the place', ' places')} marked [?].`,
    broken > 0 && times(broken, 'One formula does not render.', ' formulas do not render.'),
  ]
    .filter(Boolean)
    .join(' ')
}

/** One row per job, below the text of whichever note is open. */
export function progressRows(editor: PluginEditor, running: Set<AbortController>) {
  let bar: HTMLElement | undefined

  return function start({ photos, place, keep }: Job) {
    const what = photos.length === 1 ? 'the photo' : photos.length + ' photos'
    const row = document.createElement('div')
    row.innerHTML =
      '<span role="status"></span><span></span><button type="button"></button><button type="button">Close</button>'
    const [label, text] = row.querySelectorAll('span')
    const [button, close] = row.querySelectorAll('button')
    bar ??= editor.bar('photo-jobs', 'Photos that are being read')
    bar.append(row)
    bar.hidden = false

    function finish() {
      place.release()
      if (row.contains(document.activeElement)) editor.focus()
      row.remove()
      if (bar) bar.hidden = !bar.children.length
    }
    const job: Parameters<PluginEditor['transcribe']>[0] = {
      photos,
      place,
      below: '',
      stop: new AbortController(),
      progress: (answer) => (text.textContent = answer.trimEnd().split('\n').at(-1)!),
    }
    async function read() {
      const stop = (job.stop = new AbortController())
      running.add(stop)
      row.classList.remove('error')
      label.textContent = `Reading ${what}…`
      text.textContent = ''
      button.textContent = 'Stop'
      // Nobody has to wait until everything noticed.
      button.onclick = () => {
        stop.abort()
        finish()
      }
      close.hidden = true
      try {
        if (keep) {
          const kept = await Promise.all(photos.map(async (file) => dataUrl(await compact(file))))
          job.below = kept.map((src) => `![Photo](${src})`).join('\n\n')
        }
        const result = await editor.transcribe(job)
        finish()
        const { path, line } = result
        editor.notify(summary(result, photos.length), {
          label: 'Show',
          run: () => editor.open(path, line),
        })
      } catch (error) {
        if (stop.signal.aborted) return finish()
        row.classList.add('error')
        label.textContent = `Could not add the text of ${what}. ${explain(error)}`
        text.textContent = ''
        button.textContent = 'Try again'
        button.onclick = read
        close.hidden = false
      } finally {
        running.delete(stop)
      }
    }
    close.onclick = finish
    void read()
  }
}
