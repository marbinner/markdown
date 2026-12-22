import { touch } from '../core/config'
import { icon } from '../ui/icons'
import { chooseImages, receiveImages } from '../ui/photos'
import { maxPictures, type Picture } from './images'
import { imageModel, modelLimits, type Limits } from './models'
import { drawPictures, picture } from './pictures'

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
  const [label, choose] = box.querySelectorAll<HTMLElement>('span, button')
  const field = root.querySelector('textarea')!
  const row = drawPictures([])
  box.append(row)
  let items: Item[] = []
  let reader: Limits | undefined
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
  function remove(item = items.at(-1)) {
    items = items.filter((other) => other !== item)
    draw()
    field.focus()
  }
  function tile(): Item {
    const [img] = drawPictures([undefined]).children
    const el = document.createElement('div')
    const button = document.createElement('button')
    const item = { el }
    button.type = 'button'
    button.title = 'Remove'
    button.append(icon('X'))
    button.onclick = () => remove(item)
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
    } catch {
      items = items.filter((other) => other !== item)
      draw()
      info('This browser cannot read ' + (file.name || 'that image') + '. Try a JPEG or PNG file.')
    }
  }
  /** Look up the model first, so that nobody sends images to one that cannot read them. */
  async function check() {
    const id = imageModel()
    if (reader?.id === id && reader.images !== undefined) return
    reader = undefined
    label.textContent = 'Looking up ' + id + '…'
    choose.hidden = true
    const found = await modelLimits(id, true)
    // Someone may have chosen another one meanwhile.
    if (id !== imageModel()) return
    reader = found
    const { images } = found
    label.textContent = images
      ? `Sent to ${id}, without location data.`
      : images === false
        ? id + ' cannot read images.'
        : 'Nobody could say whether ' + id + ' reads images.'
    choose.textContent = images ? 'Change' : 'Choose a model for images'
    choose.hidden = false
    box.classList.toggle('blocked', images === false)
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
    if (items.length) wait(check())
    draw()
    if (!touch()) field.focus()
  }
  choose.onclick = chooseModel
  receiveImages(root, add)

  return {
    choose: () => chooseImages(add),
    remove,
    get count() {
      return items.length
    },
    /** Whether the images are small enough by now and the model is known. */
    get ready() {
      return !work.size
    },
    settled: () => Promise.all(work),
    get blocked() {
      return reader?.images === false
    },
    /** Lead to the one way on. */
    refuse() {
      info('Choose a model that reads images, or remove them.')
      choose.focus()
    },
    /** Another model may have been chosen. */
    refresh() {
      if (items.length) wait(check())
    },
    /** Put images back that were not sent after all. */
    put(pictures: Picture[]) {
      const back = pictures.map((ready) => {
        const item = tile()
        fill(item, ready)
        return item
      })
      items = [...back, ...items].slice(0, maxPictures)
      if (items.length) wait(check())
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
