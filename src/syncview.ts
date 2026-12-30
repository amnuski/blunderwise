import { h } from './dom'
import type { View } from './main'
import { owl } from './owl'
import { loadSync, reviews } from './store'
import { leave, onStatus, problemText, sync, type Status } from './sync'

export function syncView(): View {
  const bird = owl()
  bird.mood('calm')
  const body = h('div', { className: 'sync-body' })
  let stop = () => {}
  let gone = false

  const problem = (text: string) => body.replaceChildren(h('p', { className: 'message error', role: 'alert' }, text),
    h('div', { className: 'row' }, h('button', { type: 'button', className: 'button', onclick: open }, 'Try again')))

  /** The sign-in code is loaded before the button shows: a window that opens late gets blocked. */
  async function open() {
    stop()
    body.replaceChildren(h('p', { className: 'muted', role: 'status' }, 'One moment…'))
    try {
      const cloud = await import('./cloud')
      const user = await cloud.account()
      if (gone) return
      if (user) {
        if (!loadSync()) void sync() // just back from signing in at Google
        return signedIn(user)
      }
      await cloud.readyToSignIn()
      if (!gone) signedOut(cloud)
    } catch (e) {
      if (!gone) problem(problemText(e))
    }
  }

  function signedOut(cloud: typeof import('./cloud')) {
    const note = h('p', { className: 'message error', role: 'alert' })
    const button = h('button', { type: 'button', className: 'button', onclick: async () => {
      note.textContent = ''
      button.disabled = true
      try {
        await cloud.signIn()
        const done = sync()
        const user = await cloud.account()
        if (user && !gone) signedIn(user)
        await done
      } catch (e) {
        // Closing the window is a choice, not a problem.
        if (!/popup-closed|cancelled-popup/.test((e as { code?: string }).code ?? '')) note.textContent = problemText(e)
      }
      button.disabled = false
    } }, 'Sign in with Google')
    body.replaceChildren(
      h('p', {}, 'Sign in and your reviews appear on every device where you use the same Google account.'),
      h('div', { className: 'row' }, button), note,
      h('p', { className: 'muted' }, 'Your reviews, name and email address are then stored online with Google Firebase. Without signing in, nothing changes and your reviews stay on this device.'))
  }

  function signedIn(user: { uid: string; email: string }) {
    const words = h('p', { role: 'status' })
    const id = h('p', { className: 'muted' })
    const now = h('button', { type: 'button', className: 'button', onclick: () => void sync() }, 'Sync now')
    const show = (s: Status) => {
      const count = reviews().length
      words.textContent = s.kind === 'ok' ? `${count} ${count === 1 ? 'review is' : 'reviews are'} up to date on this device.` : s.text
      words.className = s.kind === 'problem' ? 'message error' : ''
      now.disabled = s.kind === 'busy'
      id.textContent = /allowed/.test(s.text) ? `Account ID: ${user.uid}` : ''
      id.hidden = !id.textContent
    }
    body.replaceChildren(
      h('p', {}, 'Signed in as ', h('b', {}, user.email)), words, id,
      h('div', { className: 'row' }, now,
        h('button', { type: 'button', className: 'button quiet', onclick: async () => { await leave().catch(console.error); open() } }, 'Sign out')),
      h('p', { className: 'muted' }, 'Syncing happens by itself. Deleting a review deletes it on all your devices. Signing out leaves the reviews on this device.'))
    stop()
    stop = onStatus(show)
  }

  open()
  const el = h('article', { className: 'licences sync-page' },
    h('div', { className: 'home-intro' }, h('div', { className: 'home-owl' }, bird.el), h('div', {}, h('h1', {}, 'Sync your reviews'))),
    body)
  return { el, title: 'Sync | Blunderwise', destroy: () => { gone = true; stop() } }
}
