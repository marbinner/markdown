import { touch } from '../core/config'
import { icon } from '../ui/icons'
import { chooseImages, receiveImages } from '../ui/photos'
import { message } from '../ui/ui'
import { maxPictures, type Picture } from './images'
import { drawPictures, picture } from './pictures'
import { imageReader } from './reader'

type Item = { el: HTMLElement; picture?: Picture }
type Actions = {
  /** Something was added or removed. */
  changed: () => void
  chooseModel: () => void
  info: (text: string) => void
}

/** The images that wait next to the message box, and what will read them. */
export function attachments(root: HTMLElement, { changed, chooseModel, info }: Actions) {
  const box = root.querySelector<HTMLElement>('#chat-images')!
  const field = root.querySelector('textarea')!
  const row = drawPictures([])
  const reader = imageReader(chooseModel)
  box.append(reader.line, row)
  let items: Item[] = []
  const work = new Set<Promise<void>>()

  function draw() {
    box.hidden = !items.length
    row.replaceChildren(...items.map(({ el }) => el))
    for (const [i, { el }] of items.entries()) {
      el.querySelector('img')!.alt = 'Image ' + (i + 1)
      el.querySelector('button')!.setAttribute('aria-label', 'Remove image ' + (i + 1))
    }
    changed()
  }
  function remove(item: Item) {
    items = items.filter((other) => other !== item)
    draw()
  }
  /** On a phone, the keyboard would cover the images. */
  function focus() {
    if (!touch()) field.focus()
  }
  function tile(): Item {
    const [img] = drawPictures([undefined]).children
    const el = document.createElement('div')
    const button = document.createElement('button')
    const item = { el }
    button.type = 'button'
    button.title = 'Remove'
    button.append(icon('X'))
    button.onclick = () => {
      remove(item)
      focus()
    }
    el.append(img, button)
    return item
  }
  function fill(item: Item, ready: Picture) {
    item.picture = ready
    if (ready.thumb) item.el.querySelector('img')!.src = ready.thumb
  }

  async function prepare(item: Item, file: File) {
    try {
      fill(item, await picture(file))
    } catch (error) {
      remove(item)
      info(message(error))
    }
  }
  function wait(job: Promise<void>) {
    work.add(job)
    void job.finally(() => work.delete(job))
  }

  function add(files: File[]) {
    const room = maxPictures - items.length
    if (files.length > room) info('A message takes up to ' + maxPictures + ' images.')
    const added = files.slice(0, room).map((file) => ({ item: tile(), file }))
    items.push(...added.map(({ item }) => item))
    for (const { item, file } of added) wait(prepare(item, file))
    if (items.length) wait(reader.check())
    draw()
    focus()
  }
  receiveImages(root, add)

  return {
    choose: () => chooseImages(add),
    get count() {
      return items.length
    },
    /** Whether the images are small enough by now and the model is known. */
    get ready() {
      return !work.size
    },
    settled: () => Promise.all(work),
    get blocked() {
      return reader.blocked
    },
    /** Lead to the one way on. */
    refuse() {
      info('Choose a model that reads images, or remove them.')
      reader.focus()
    },
    /** Another model may have been chosen. */
    refresh() {
      if (items.length) wait(reader.check())
    },
    /** Put images back that were not sent after all. */
    put(pictures: Picture[]) {
      const back = pictures.map((ready) => {
        const item = tile()
        fill(item, ready)
        return item
      })
      items = [...back, ...items].slice(0, maxPictures)
      if (items.length) wait(reader.check())
      draw()
    },
    take() {
      const pictures = items.flatMap((item) => item.picture ?? [])
      items = []
      draw()
      return pictures
    },
  }
}
