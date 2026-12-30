import { h, svg } from './dom'
import type { View } from './main'
import { owl } from './owl'
import { outdated, sameTab } from './site'
import { loadSync, reviews } from './store'
import { leave, onStatus, problemText, stopSync, sync, type Status } from './sync'

/** Set while going to Google and back on the way to deleting the account. */
const DELETING = 'blunderwise:deleting'
/** Set while going to Google and back to sign in. */
const LEAVING = 'blunderwise:signing-in'
/** The version that was last reloaded to get a newer one, so that it's never tried twice. */
const RELOADED = 'blunderwise:reloaded'
/** Google asks sites to show its own logo and colours on this button. */
const GOOGLE = `<svg viewBox="0 0 48 48" aria-hidden="true">
  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
</svg>`
const privacy = () => h('a', { href: '#/privacy' }, 'What is stored and why')

type Cloud = typeof import('./cloud')

export function syncView(): View {
  const bird = owl()
  bird.mood('calm')
  const body = h('div', { className: 'sync-body' })
  let stop = () => {}
  let gone = false

  const problem = (text: string) => body.replaceChildren(h('p', { className: 'message error', role: 'alert' }, text),
    h('div', { className: 'row' }, h('button', { type: 'button', className: 'button', onclick: open }, 'Try again')))

  /** Shows the sign-in button at once, unless this device is probably signed in or just back from Google. */
  async function open() {
    stop()
    const wait = loadSync() || sessionStorage.getItem(DELETING) || sessionStorage.getItem(LEAVING)
    sessionStorage.removeItem(LEAVING)
    const early = wait ? undefined : signedOut()
    if (wait) body.replaceChildren(h('p', { className: 'muted', role: 'status' }, 'One moment…'))
    try {
      const cloud = await import('./cloud')
      const user = await cloud.account()
      if (gone) return
      if (user) {
        const deleting = sessionStorage.getItem(DELETING)
        sessionStorage.removeItem(DELETING)
        if (deleting) return confirmDeletion(cloud, user)
        if (!loadSync()) void sync() // just back from signing in at Google
        return signedIn(user)
      }
      const wentWrong = await cloud.checkReturn().then(() => '', problemText)
      await cloud.readyToSignIn()
      if (!gone) (early ?? signedOut())(cloud, wentWrong)
    } catch (e) {
      const old = await outdated()
      if (gone) return // never reload another page: a review may be running there
      if (old && sessionStorage.getItem(RELOADED) !== import.meta.url) {
        sessionStorage.setItem(RELOADED, import.meta.url)
        return location.reload()
      }
      problem(old ? 'Blunderwise has been updated. Close it and open it again.' : problemText(e))
    }
  }

  /** Returns what to call once the sign-in code is loaded. */
  function signedOut() {
    let cloud: Cloud | undefined
    let pressed = false
    const note = h('p', { className: 'message error', role: 'alert' })
    const label = h('span', {}, 'Sign in with Google')
    const button = h('button', { type: 'button', className: 'google-button', onclick: async () => {
      note.textContent = ''
      button.disabled = true
      if (sameTab) label.textContent = 'Opening Google…'
      if (!cloud) {
        pressed = true
        return
      }
      try {
        if (sameTab) sessionStorage.setItem(LEAVING, '1')
        await cloud.signIn()
        const done = sync()
        const user = await cloud.account()
        if (user && !gone) signedIn(user)
        await done
      } catch (e) {
        // Closing the window is a choice, not a problem.
        if (!/popup-closed|cancelled-popup/.test((e as { code?: string }).code ?? '')) note.textContent = problemText(e)
      }
      sessionStorage.removeItem(LEAVING)
      label.textContent = 'Sign in with Google'
      button.disabled = false
    } }, svg(GOOGLE), label)
    // A window that opens late gets blocked, so where a window is used the button waits for the code.
    button.disabled = !sameTab
    body.replaceChildren(
      h('p', {}, 'Sign in and your reviews appear on every device where you use the same Google account.'),
      h('div', { className: 'row' }, button), note,
      h('p', { className: 'muted' }, 'Your reviews, name and email address are then stored online with Google Firebase. Without signing in, nothing changes and your reviews stay on this device. ', privacy(), '.'))
    return (loaded: Cloud, wentWrong: string) => {
      cloud = loaded
      note.textContent = wentWrong
      button.disabled = false
      if (pressed) button.click()
    }
  }

  function signedIn(user: { uid: string; email: string }) {
    const words = h('p', { role: 'status' })
    const now = h('button', { type: 'button', className: 'button', onclick: () => void sync() }, 'Sync now')
    const show = (s: Status) => {
      const count = reviews().length
      words.textContent = s.kind === 'ok' ? `${count} ${count === 1 ? 'review is' : 'reviews are'} up to date on this device.` : s.text
      words.className = s.kind === 'problem' ? 'message error' : ''
      now.disabled = s.kind === 'busy'
    }
    body.replaceChildren(
      h('p', {}, 'Signed in as ', h('b', {}, user.email)), words,
      h('div', { className: 'row' }, now,
        h('button', { type: 'button', className: 'button quiet', onclick: async () => { await leave().catch(console.error); open() } }, 'Sign out')),
      h('p', { className: 'muted' }, 'Syncing happens by itself. Deleting a review deletes it on all your devices. Signing out leaves the reviews on this device. ', privacy(), '.'),
      h('p', {}, h('button', { type: 'button', className: 'text-button', onclick: async () => confirmDeletion(await import('./cloud'), user) }, 'Delete account')))
    stop()
    stop = onStatus(show)
  }

  function confirmDeletion(cloud: Cloud, user: { uid: string; email: string }) {
    stop()
    const note = h('p', { className: 'message error', role: 'alert' })
    const keep = h('button', { type: 'button', className: 'button quiet', onclick: open }, 'Keep my account')
    const act = (label: string, job: () => Promise<unknown>) => {
      const button = h('button', { type: 'button', className: 'button', onclick: async () => {
        note.textContent = ''
        button.disabled = keep.disabled = true
        try {
          await job()
        } catch (e) {
          if (!/popup-closed|cancelled-popup/.test((e as { code?: string }).code ?? '')) note.textContent = problemText(e)
        }
        button.disabled = keep.disabled = false
      } }, label)
      return button
    }
    const remove = act('Delete my account', async () => {
      if (!(await cloud.signedInRecently())) {
        await cloud.readyToSignIn()
        words.textContent = 'To be sure it is you, sign in once more. Then you can delete the account.'
        return remove.replaceWith(again)
      }
      words.textContent = 'Deleting…'
      await stopSync()
      try {
        await cloud.deleteAccount()
      } catch (e) {
        console.error(e)
        words.textContent = ''
        note.textContent = "Not everything is deleted yet. Check your connection and try again."
        return
      }
      if (gone) return
      body.replaceChildren(h('p', { role: 'status' }, 'Your account and everything stored online are deleted. The reviews on this device are still here.'),
        h('p', {}, h('a', { href: '#/' }, 'Back to the home page')))
    })
    const again = act('Sign in again', async () => {
      sessionStorage.setItem(DELETING, '1') // for coming back from Google in the same tab
      try {
        await cloud.signInAgain()
      } finally {
        sessionStorage.removeItem(DELETING)
      }
      confirmDeletion(cloud, user)
    })
    const words = h('p', {}, 'This deletes the account ', h('b', {}, user.email), ' and all its reviews online, for good. Reviews already on your devices stay there.')
    body.replaceChildren(h('h2', {}, 'Delete your account?'), words, note, h('div', { className: 'row' }, remove, keep))
  }

  // Going back from Google can bring this page back just as it was left, with the button still busy.
  const back = (e: PageTransitionEvent) => { if (e.persisted) open() }
  addEventListener('pageshow', back)
  open()
  const el = h('article', { className: 'licences sync-page' },
    h('div', { className: 'home-intro' }, h('div', { className: 'home-owl' }, bird.el), h('div', {}, h('h1', {}, 'Sync your reviews'))),
    body)
  return { el, title: 'Sync | Blunderwise', destroy: () => { gone = true; stop(); removeEventListener('pageshow', back) } }
}
