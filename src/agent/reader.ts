import { imageModel, modelLimits, type Limits } from './models'
import './reader.css'

/**
 * A line that says which model gets the images. It is there before anything is
 * sent, and leads to another model if this one cannot read them.
 */
export function imageReader(chooseModel: () => void) {
  const line = document.createElement('p')
  line.className = 'image-reader'
  line.innerHTML = '<span role="status"></span> <button type="button"></button>'
  const [label, choose] = line.children as Iterable<HTMLElement>
  choose.onclick = chooseModel
  let reader: Limits | undefined

  async function check() {
    const id = imageModel()
    if (reader?.id === id && reader.images !== undefined) return
    reader = undefined
    line.classList.remove('blocked')
    label.textContent = 'Looking up ' + id + '…'
    choose.hidden = true
    const found = await modelLimits(id, true)
    // Someone may have chosen another one meanwhile.
    if (id !== imageModel()) return
    reader = found
    const { images, name = id } = found
    label.textContent = images
      ? `Images go to ${name}, without location data.`
      : images === false
        ? name + ' cannot read images.'
        : 'Nobody could say whether ' + name + ' reads images.'
    choose.textContent = images ? 'Change' : 'Choose a model for images'
    choose.hidden = false
    line.classList.toggle('blocked', images === false)
  }
  return {
    line,
    check,
    get blocked() {
      return reader?.images === false
    },
    focus: () => choose.focus(),
  }
}
