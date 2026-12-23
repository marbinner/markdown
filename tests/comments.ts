import { expect, type Page } from '@playwright/test'
import { newComment, type Comment } from '../src/notebook/comments'

type Remark = Pick<Comment, 'kind' | 'text' | 'replacement'> & { quote: string }

/** Open a note that has comments from an earlier visit. */
export async function commented(page: Page, path: string, text: string, remarks: Remark[]) {
  const comments = remarks.map(({ quote, ...remark }) => {
    const from = text.indexOf(quote)
    return newComment(text, { from, to: from + quote.length }, remark)
  })
  await page.goto('./')
  await expect(page.locator('.live-block').first()).toBeVisible()
  await page.evaluate(
    async ({ path, text, comments }) => {
      const request = indexedDB.open('folio:' + location.pathname)
      await new Promise((resolve) => (request.onsuccess = resolve))
      const db = request.result
      const tx = db.transaction(['notes', 'meta'], 'readwrite')
      tx.objectStore('notes').put({ path, text, cursor: 0, dirty: true })
      tx.objectStore('meta').put([path], 'recent')
      tx.objectStore('meta').put(comments, 'comments:' + path)
      await new Promise((resolve) => (tx.oncomplete = resolve))
      db.close()
    },
    { path, text, comments },
  )
  await page.reload()
  await expect(page.locator('#filename')).toHaveText(path)
  await expect(page.locator('.comment.drawn')).toHaveCount(comments.length)
}

export const cards = (page: Page) => page.locator('.comment')
export const card = (page: Page, text: string) => cards(page).filter({ hasText: text })
export const opened = (page: Page) => page.locator('.comment.open')

/** How many comments on a note are saved in this browser. */
export const saved = (page: Page, path: string) =>
  page.evaluate(async (path) => {
    const request = indexedDB.open('folio:' + location.pathname)
    await new Promise((resolve) => (request.onsuccess = resolve))
    const list = request.result
      .transaction('meta')
      .objectStore('meta')
      .get('comments:' + path)
    await new Promise((resolve) => (list.onsuccess = resolve))
    request.result.close()
    return list.result?.length ?? 0
  }, path)
