import { expect, test, type Page } from '@playwright/test'
import { router, url } from './agentMock'
import { blind, give, listModels, photo } from './photos'
import { put, text } from './typing'

const dialog = (page: Page) => page.locator('#photo-to-text')
const option = (page: Page) => page.getByRole('option', { name: /^Eyes/ })

/** Choose Photo to LaTeX and go from there to the list of models. */
async function choose(page: Page) {
  await page.keyboard.press('Escape')
  await page.keyboard.type(':transcribe\n')
  await expect(dialog(page)).toContainText('Plain cannot read images.')
  await dialog(page).getByLabel('Keep the photo below the text').check()
  await page.getByRole('button', { name: 'Choose a model for images' }).click()
  await expect(option(page)).toBeVisible()
  await expect(dialog(page)).toHaveCount(0)
}

test('after choosing a model, the photo dialog is back', async ({ page }) => {
  await router(page, ['A phrase'])
  await listModels(page, blind)
  await put(page, 'One‸.')
  await choose(page)
  await option(page).click()
  await expect(dialog(page)).toContainText('Images go to Eyes, without location data.')
  await expect(page.getByRole('button', { name: 'Take or choose photos' })).toBeFocused()
  await expect(dialog(page).getByLabel('Keep the photo below the text')).toBeChecked()
  await give(dialog(page), 'drop', await photo(page))
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('#photo-jobs')).toContainText('Enter your OpenRouter key in chat')
  expect(await text(page)).toBe('One.')
})

test('the photo dialog is also back without another choice, but not for someone who writes', async ({
  page,
}) => {
  await router(page, [])
  await listModels(page, blind)
  await put(page, 'One‸.')
  await choose(page)
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toContainText('Plain cannot read images.')
  await page.getByRole('button', { name: 'Choose a model for images' }).click()
  await option(page).click()
  await expect(dialog(page)).toContainText('Images go to Eyes, without location data.')
  await page.getByRole('button', { name: 'Change' }).click()
  await expect(option(page)).toContainText('current')
  await option(page).click()
  await expect(dialog(page)).toContainText('Images go to Eyes, without location data.')

  // Back in the note, the list has nothing to do with photos any more.
  await page.getByRole('button', { name: 'Change' }).click()
  await expect(option(page)).toBeVisible()
  await page.locator('.cm-content').click()
  await expect(page.locator('.cm-content')).toBeFocused()
  await option(page).click()
  await expect(page.locator('#chat-alert')).toHaveText('Images now go to Eyes.')
  await expect(page.getByLabel('OpenRouter API key')).toBeFocused()
  await expect(dialog(page)).toHaveCount(0)
})

test('an error about photos names the command for their model', async ({ page }) => {
  await router(page, [])
  await listModels(page, [blind[1]])
  await put(page, 'One‸.')
  const error = { message: 'Insufficient credits', code: 402 }
  await page.route(url, (route) => route.fulfill({ status: 402, json: { error } }))
  await page.keyboard.press('Escape')
  await page.keyboard.type(':model images\n')
  await option(page).click()
  await page.getByLabel('OpenRouter API key').fill('sk-or-v1-fake-openrouter-key')
  await page.getByRole('button', { name: 'Use once' }).click()
  await page.keyboard.press('Control+k')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.keyboard.type(':transcribe\n')
  await give(dialog(page), 'drop', await photo(page))
  await expect(page.locator('#photo-jobs')).toContainText('choose another model with /image-model.')
  await page.keyboard.press('Control+k')
  await expect(page.locator('.chat-photo .error')).toContainText('with /image-model.')
})
