/** How long a sound is, in seconds, or 0 if the browser cannot tell. */
export async function lengthOf(sound: Blob) {
  const url = URL.createObjectURL(sound)
  const audio = new Audio()
  try {
    return await new Promise<number>((resolve) => {
      const known = () => Number.isFinite(audio.duration) && resolve(audio.duration)
      audio.onloadedmetadata = () => {
        known()
        // Some files only tell at their end.
        audio.currentTime = 1e7
      }
      audio.ondurationchange = known
      audio.onerror = () => resolve(0)
      setTimeout(resolve, 3000, 0)
      audio.src = url
    })
  } finally {
    audio.removeAttribute('src')
    audio.load()
    URL.revokeObjectURL(url)
  }
}
