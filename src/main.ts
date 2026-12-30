import '@fontsource-variable/red-hat-display'
import '@fontsource-variable/red-hat-text'
import '@fontsource-variable/red-hat-mono'
import '@lichess-org/chessground/assets/chessground.base.css'
import '@lichess-org/chessground/assets/chessground.cburnett.css'
import './styles.css'
import { inject } from '@vercel/analytics'
import { h, svg } from './dom'
import { homeView } from './home'
import { licencesView } from './licences'
import { privacyView } from './privacy'
import { progressView } from './progressview'
import { reviewView } from './review'
import { unpack } from './share'
import { startSync } from './sync'
import { syncView } from './syncview'
import { findReview, pending, prefs, setPrefs } from './store'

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

const newReview = h('a', { href: '#/', className: 'header-link' }, 'Review another game')
const progressLink = h('a', { href: '#/progress', className: 'header-link progress-link' }, 'Progress')
const main = h('main')
document.getElementById('app')!.append(
  h('header', { className: 'site-header' },
    h('a', { href: '#/', className: 'logo' }, h('img', { src: 'logo-for-dark.svg', alt: 'Blunderwise', width: 188, height: 52 })),
    h('nav', {}, progressLink, newReview, themeButton)),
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
    : location.hash === '#/privacy' ? privacyView()
    : shared ? reviewView({ ...shared, me: undefined }, { ...shared, me: undefined }, { bottom: shared.me ?? 'w' })
    : game ? reviewView(game, findReview(game.id))
    : homeView(packed !== undefined ? "That link is damaged or incomplete, so the review can't be opened. Ask for it to be sent again."
      : id ? "That review isn't saved in this browser. Import the game again to review it." : undefined)
  const onProgress = location.hash === '#/progress'
  newReview.hidden = !game && !shared && !onProgress && location.hash !== '#/sync'
  newReview.textContent = game || shared ? 'Review another game' : 'Review a game'
  progressLink.hidden = onProgress
  document.title = view.title
  main.replaceChildren(view.el)
  scrollTo(0, 0)
}
addEventListener('hashchange', route)
route()
startSync()

// Counts visits on the live site only. The part after # is dropped, so no review's address is sent.
if (import.meta.env.PROD) inject({ beforeSend: (event) => ({ ...event, url: event.url.split('#')[0] }) })

// Lets the site work without internet, and be installed like an app.
if (import.meta.env.PROD) navigator.serviceWorker?.register('/sw.js').catch(console.error)