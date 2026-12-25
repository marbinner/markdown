import assert from 'node:assert/strict'
import { test } from 'node:test'
import { homeScreen } from '../src/ui/homeScreen.ts'
import { sharedText, soundType } from '../src/ui/shared.ts'

const iPhone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 '
const android = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) '
const way = (userAgent: string, maxTouchPoints = 5) => homeScreen({ userAgent, maxTouchPoints })

test('the steps start with the button that this browser has', () => {
  const buttons = {
    [iPhone + 'Version/27.0 Mobile/15E148 Safari/604.1']: 'TextAlignStart',
    [iPhone + 'Version/26.2 Mobile/15E148 Safari/604.1']: 'Ellipsis',
    [iPhone + 'Version/17.5 Mobile/15E148 Safari/604.1']: 'Share',
    [iPhone + 'CriOS/146.0.0.0 Mobile/15E148 Safari/604.1']: 'Share',
    [iPhone + 'FxiOS/146.0 Mobile/15E148 Safari/605.1.15']: 'Share',
    [iPhone + 'Version/18.0 EdgiOS/146.0 Mobile/15E148 Safari/605.1.15']: 'Menu',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/27.0 Safari/605.1.15': 'Share',
    [android + 'Chrome/146.0.0.0 Mobile Safari/537.36']: 'EllipsisVertical',
    [android + 'SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36']: 'Menu',
    'Mozilla/5.0 (Android 16; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0': 'EllipsisVertical',
  }
  for (const [userAgent, button] of Object.entries(buttons)) {
    const { bar, steps, other } = way(userAgent)
    assert.equal(other, undefined, userAgent)
    assert.equal(bar?.press, button, userAgent)
    assert.ok(bar?.icons.includes(bar.press), userAgent)
    assert.match(steps[0], new RegExp(`data-icon="${button}"`), userAgent)
  }
  assert.equal(way(android + 'OPR/90.0 Chrome/140.0.0.0 Mobile Safari/537.36').bar, undefined)
})

test('only new versions of Safari ask whether to open the page as an app', () => {
  const last = (version: number) => way(`${iPhone}Version/${version}.0 Safari/604.1`).steps.at(-1)!
  assert.doesNotMatch(last(18), /Open as Web App/)
  assert.match(last(26), /Open as Web App/)
  assert.match(last(30), /Open as Web App/)
})

test('the pages inside of other apps lead to a real browser', () => {
  assert.equal(way(iPhone + 'Mobile/22H20 Instagram 400.0.0 (iPhone16,1)').other, 'Safari')
  // A view of a page in any other app does not call itself Safari.
  assert.equal(way(iPhone + '(KHTML, like Gecko) Mobile/15E148').other, 'Safari')
  assert.equal(
    way(android + 'Version/4.0 Chrome/146.0.0.0 Mobile Safari/537.36 [FBAN/x]').other,
    'Chrome',
  )
  const view =
    'Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) Version/4.0 Chrome/146.0 Mobile Safari/537.36'
  assert.equal(way(view).other, 'Chrome')
})

test('shared text says nothing twice', () => {
  const text = (title: string, text: string, url: string) => sharedText({ title, text, url })
  assert.equal(text('', 'Buy milk', ''), 'Buy milk')
  assert.equal(text('A page', '', 'https://a.org/b'), 'A page\nhttps://a.org/b')
  // The usual way of apps on Android.
  assert.equal(text('A page', 'https://a.org/b', ''), 'A page\nhttps://a.org/b')
  assert.equal(text('A page', 'A page https://a.org/b', ''), 'A page https://a.org/b')
  assert.equal(text('A page', 'Look: https://a.org', 'https://a.org/'), 'A page\nLook: https://a.org')
  assert.equal(text('https://a.org/', 'https://a.org', 'https://a.org/'), 'https://a.org/')
  assert.equal(text(' ', '\r\nOne\r\nTwo\n', ''), 'One\nTwo')
  assert.equal(text('', '', ''), '')
})

test('a sound without a type has one by its name', () => {
  assert.equal(soundType({ type: 'audio/ogg; codecs=opus', name: 'a' }), 'audio/ogg; codecs=opus')
  assert.equal(soundType({ type: '', name: 'PTT-20261225.opus' }), 'audio/ogg')
  assert.equal(soundType({ type: 'application/octet-stream', name: 'Voice 1.M4A' }), 'audio/mp4')
  assert.equal(soundType({ type: 'application/ogg', name: 'a.ogg' }), 'audio/ogg')
})
