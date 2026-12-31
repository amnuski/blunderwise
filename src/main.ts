import '@fontsource-variable/red-hat-display'
import '@fontsource-variable/red-hat-text'
import '@fontsource-variable/red-hat-mono'
import '@lichess-org/chessground/assets/chessground.base.css'
import '@lichess-org/chessground/assets/chessground.cburnett.css'
import './styles.css'
import { inject } from '@vercel/analytics'
import { h, svg } from './dom'
import { homeView, icon } from './home'
import { licencesView } from './licences'
import { openingView } from './openingview'
import { privacyView } from './privacy'
import { progressView } from './progressview'
import { reviewView } from './review'
import { unpack } from './share'
import { onStatus, startSync } from './sync'
import { syncView } from './syncview'
import { trainView } from './trainview'
import { findReview, loadSync, pending, prefs, setPrefs } from './store'

export interface View { el: HTMLElement; title: string; destroy?: () => void }

const root = document.documentElement
const systemDark = matchMedia('(prefers-color-scheme: dark)')
const applyTheme = () => {
  root.dataset.theme = prefs().theme ?? (systemDark.matches ? 'dark' : 'light')
}
applyTheme()
systemDark.addEventListener('change', applyTheme)

const themeButton = h('button', {
  className: 'icon-button', type: 'button', title: 'Switch between light and dark', 'aria-label': 'Switch between light and dark',
  onclick: () => {
    setPrefs({ theme: root.dataset.theme === 'dark' ? 'light' : 'dark' })
    applyTheme()
  },
}, svg('<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/></svg>'))

/** Phones show some of these without their words, so each has a picture and a title. */
const navButton = (href: string, look: string, words: string, picture: string) =>
  h('a', { href, className: `nav-button ${look}`, title: words }, icon(picture), h('span', {}, words))
const newReview = navButton('#/', 'main-action', 'New review', 'M12 5v14M5 12h14')
const progressLink = navButton('#/progress', 'plain', 'Progress', 'M5 20v-6M12 20V4M19 20V10')
const account = navButton('#/sync', 'account', 'Sign in', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.8-3.8 3.8-6 7.5-6s6.7 2.2 7.5 6')
onStatus((s) => {
  const signedIn = !!loadSync()
  const words = signedIn ? 'Account' : 'Sign in'
  account.classList.toggle('signed-in', signedIn)
  account.classList.toggle('problem', signedIn && s.kind === 'problem')
  account.lastElementChild!.textContent = words
  account.title = signedIn && s.text ? `Account: ${s.text}` : words
})
const main = h('main')
document.getElementById('app')!.replaceChildren(
  h('header', { className: 'site-header' },
    h('a', { href: '#/', className: 'logo' }, h('img', { src: 'logo-for-dark.svg', alt: 'Blunderwise', width: 188, height: 52 })),
    h('nav', { 'aria-label': 'Main' }, newReview, progressLink, account, themeButton)),
  main,
)

let view: View | undefined
function route() {
  view?.destroy?.()
  const packed = /^#\/shared\/(.*)$/.exec(location.hash)?.[1]
  const shared = packed === undefined ? null : unpack(packed)
  const own = shared && findReview(shared.id)
  // Your own copy knows which side you played, and can be deeper.
  if (own && own.depth >= shared.depth) return location.replace(`#/review/${own.id}`)
  const id = /^#\/review\/(\w+)$/.exec(location.hash)?.[1]
  const game = id ? pending(id) ?? findReview(id) : null
  view = location.hash === '#/licences' ? licencesView() : location.hash === '#/progress' ? progressView()
    : location.hash === '#/sync' ? syncView()
    : location.hash === '#/practice' ? trainView()
    : location.hash === '#/openings' ? openingView()
    : location.hash === '#/privacy' ? privacyView()
    : shared ? reviewView({ ...shared, me: undefined }, { ...shared, me: undefined }, { bottom: shared.me ?? 'w' })
    : game ? reviewView(game, findReview(game.id))
    : homeView(packed !== undefined ? "That link is damaged or incomplete, so the review can't be opened. Ask for it to be sent again."
      : id ? "That review isn't saved in this browser. Import the game again to review it." : undefined)
  newReview.hidden = view.el.classList.contains('home') // that page is for starting one
  for (const link of [progressLink, account]) {
    if (link.hash === location.hash) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  document.title = view.title
  main.replaceChildren(view.el)
  scrollTo(0, 0)
}
addEventListener('hashchange', route)
// Pointing at a link to the Sync page is enough to start fetching the sign-in code, so it's there sooner.
for (const sign of ['pointerover', 'focusin']) document.addEventListener(sign, (e) => {
  if ((e.target as Element).closest?.('a[href="#/sync"]')) import('./cloud').catch(() => {})
})
// A long press in the installed app on a phone would offer to copy a link's text. styles.css stops selecting.
document.addEventListener('contextmenu', (e) => {
  if (matchMedia('(display-mode: standalone) and (pointer: coarse)').matches && !(e.target as Element).closest?.('input, textarea')) e.preventDefault()
})
route()
startSync()

// Counts visits on the live site only. The part after # is dropped, so no review's address is sent.
if (import.meta.env.PROD) inject({ beforeSend: (event) => ({ ...event, url: event.url.split('#')[0] }) })

// Lets the site work without internet, and be installed like an app.
if (import.meta.env.PROD) navigator.serviceWorker?.register('/sw.js').catch(console.error)