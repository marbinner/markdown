import type { Icon } from './icons.ts'

// Every browser puts a page on the home screen in its own way. These are the
// steps for people, in the words that the browsers use.

type Browser = { userAgent: string; maxTouchPoints: number }
export type Way = {
  /** The bar of the browser from left to right, with an arrow at the button to press. */
  bar?: { icons: (Icon | 'address')[]; press: Icon }
  steps: string[]
  /** The page is inside of another app, which cannot do it. This one can. */
  other?: 'Safari' | 'Chrome'
}

const names: Partial<Record<Icon, string>> = {
  Share: 'the share button',
  Ellipsis: 'the button with three dots',
  EllipsisVertical: 'the button with three dots',
  TextAlignStart: 'the button with three lines',
  Menu: 'the menu button',
  Compass: 'the compass',
  NotebookPen: 'the notebook',
}
/** An icon in the text of a step, with words for those who hear it. */
const at = (name: Icon) =>
  `<i data-icon="${name}" ${names[name] ? `role="img" aria-label="${names[name]}"` : ''}></i>`
const share = `${at('Share')} <b>Share</b>`
/** The bar at the edge of the page can also have the button itself. */
const shortcut = `<small>If you see ${at('Share')} right away, tap that.</small>`

/** An iPad says that it is a Mac, which has no touch screen. */
const iPad = ({ userAgent, maxTouchPoints }: Browser) =>
  /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 0)
/** Here, an app on the home screen has a storage of its own, whatever browser it comes from. */
export const isAppleTouch = (browser: Browser) => /iPhone|iPod/.test(browser.userAgent) || iPad(browser)

const apps =
  /FBAN|FBAV|FB_IAB|Instagram|Threads|LinkedInApp|Snapchat|Pinterest|Twitter|TikTok|musical_ly|Bytedance|MicroMessenger|WhatsApp|Line\/|GSA\/|; wv\)/
/** Whether another app, such as Instagram, shows the page. Browsers on an iPhone all call themselves Safari, too. */
const insideApp = (browser: Browser) =>
  apps.test(browser.userAgent) || (isAppleTouch(browser) && !/ Safari\//.test(browser.userAgent))

function onApple(browser: Browser): Way {
  const { userAgent } = browser
  const add = `Scroll down and tap ${at('SquarePlus')} <b>Add to Home Screen</b>.`
  const further = `${add} <small>It may be behind <b>View More</b>.</small>`
  const confirm = 'Tap <b>Add</b>.'
  const asApp = 'Leave <b>Open as Web App</b> on and tap <b>Add</b>.'
  if (/EdgiOS/.test(userAgent))
    return {
      bar: { icons: ['ChevronLeft', 'ChevronRight', 'Plus', 'Copy', 'Menu'], press: 'Menu' },
      steps: [`Tap ${at('Menu')} at the bottom, then ${share}.`, further, confirm],
    }
  // Chrome, Firefox and the rest.
  if (!/Version\/\d/.test(userAgent) || /CriOS|FxiOS|OPT\/|DuckDuckGo/.test(userAgent))
    return {
      bar: { icons: ['address', 'Share'], press: 'Share' },
      steps: [`Tap ${at('Share')} next to the address.`, further, confirm],
    }
  // The number of the system stopped at 18, but this one goes on.
  const version = Number(/Version\/(\d+)/.exec(userAgent)![1])
  if (iPad(browser))
    return {
      bar: { icons: ['address', 'Share', 'Plus', 'Copy'], press: 'Share' },
      steps: [
        `Tap ${at('Share')} at the top, next to the address.`,
        version < 26 ? add : further,
        version < 26 ? confirm : asApp,
      ],
    }
  if (version < 26)
    return {
      bar: { icons: ['ChevronLeft', 'ChevronRight', 'Share', 'BookOpen', 'Copy'], press: 'Share' },
      steps: [`Tap ${at('Share')} in the bar at the bottom.`, add, confirm],
    }
  if (version < 27)
    return {
      bar: { icons: ['ChevronLeft', 'address', 'Ellipsis'], press: 'Ellipsis' },
      steps: [`Tap ${at('Ellipsis')} next to the address, then ${share}. ${shortcut}`, further, asApp],
    }
  return {
    bar: { icons: ['ChevronLeft', 'TextAlignStart', 'address', 'Copy'], press: 'TextAlignStart' },
    steps: [
      `Tap ${at('TextAlignStart')} to the left of the address, then ${share}. ${shortcut}`,
      further,
      asApp,
    ],
  }
}

function onAndroid({ userAgent }: Browser): Way {
  const dots: Way['bar'] = { icons: ['address', 'Copy', 'EllipsisVertical'], press: 'EllipsisVertical' }
  const open = `Tap ${at('EllipsisVertical')} next to the address.`
  if (/SamsungBrowser/.test(userAgent))
    return {
      bar: { icons: ['ChevronLeft', 'ChevronRight', 'House', 'Copy', 'Menu'], press: 'Menu' },
      steps: [
        `Tap ${at('Menu')} at the bottom.`,
        'Tap <b>Add page to</b> or <b>Add to</b>, then <b>Home screen</b>.',
        'Tap <b>Add</b>.',
      ],
    }
  if (/Firefox/.test(userAgent))
    return {
      bar: dots,
      steps: [
        open,
        'Tap <b>Add app to Home screen</b>. <small>It may be behind <b>More</b>.</small>',
        'Tap <b>Add</b>.',
      ],
    }
  if (/Chrome\//.test(userAgent) && !/EdgA|OPR|Vivaldi|DuckDuckGo/.test(userAgent))
    return {
      bar: dots,
      steps: [
        open,
        'Tap <b>Add to Home screen</b>. <small>It may say <b>Install and create shortcut</b>.</small>',
        'Tap <b>Install</b>.',
      ],
    }
  return {
    steps: [
      'Open the menu of the browser.',
      'Tap <b>Add to Home screen</b>, <b>Add to phone</b> or <b>Install app</b>.',
      'Confirm it.',
    ],
  }
}

/** How someone with this browser on a phone or tablet makes an app of the page. */
export function homeScreen(browser: Browser): Way {
  const apple = isAppleTouch(browser)
  if (!insideApp(browser)) return apple ? onApple(browser) : onAndroid(browser)
  const other = apple ? 'Safari' : 'Chrome'
  return {
    other,
    steps: [
      `Tap ${apple ? `${at('Ellipsis')} or ${at('Compass')}` : at('EllipsisVertical')} at the edge of the screen, then <b>Open in ${other}</b> or <b>Open in browser</b>. <small>If there is no such button, copy the address and paste it in ${other}.</small>`,
      `There, tap ${at('NotebookPen')} at the bottom, then <b>Install as an app</b>.`,
    ],
  }
}
