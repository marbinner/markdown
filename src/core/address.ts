/**
 * Whether the editor was opened with this word in its address, such as `?stream`
 * from the menu of an installed app. A reload does not do it again.
 */
export function openedWith(word: string) {
  const url = new URL(location.href)
  if (!url.searchParams.has(word)) return false
  url.searchParams.delete(word)
  history.replaceState(history.state, '', url)
  return true
}

/** Whether the editor has a window without tabs and an address bar. */
export const hasOwnWindow = () =>
  matchMedia('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true
