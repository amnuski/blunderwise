import { h, svg } from './dom'
import { HOME } from './site'

/** Chrome and its relatives send this when the site can be installed; keeping it lets our own button ask. */
interface InstallEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}
let offer: InstallEvent | undefined
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  offer = e as InstallEvent
})

type Device = 'pc' | 'android' | 'ios'
function deviceOf(agent: string, touchPoints: number): Device {
  if (/android/i.test(agent)) return 'android'
  // An iPad says it is a Mac, but no Mac has a touch screen.
  return /iphone|ipad|ipod/i.test(agent) || (/macintosh/i.test(agent) && touchPoints > 0) ? 'ios' : 'pc'
}

const STEPS: Record<Device, { name: string; open: string; steps: string[]; note?: string }> = {
  pc: {
    name: 'PC',
    open: 'in Chrome or Edge',
    steps: ['Click the install icon at the right end of the address bar.', "If you don't see it, open the browser's menu and look for “Install”."],
  },
  android: { name: 'Android', open: 'in Chrome', steps: ['Tap the ⋮ menu.', 'Tap “Install app” or “Add to Home screen”.'] },
  ios: {
    name: 'iPhone & iPad',
    open: 'in Safari',
    steps: ['Tap the Share button.', 'Tap “Add to Home Screen”, then “Add”.'],
    note: 'On an iPhone or iPad the app keeps its own list of reviews. Sign in on both to see the same ones.',
  },
}
const PICTURE = {
  pc: '<rect x="3" y="4.5" width="18" height="12" rx="1.5"/><path d="M9 20h6M12 16.5V20"/>',
  android: '<rect x="6.5" y="2.5" width="11" height="19" rx="2"/><path d="M12 5.4h.01M10 18.6h4"/>',
  ios: '<rect x="6.5" y="2.5" width="11" height="19" rx="3"/><path d="M10.3 5.3h3.4M10 18.6h4"/>',
  browser: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17"/>',
}

/** Ways to get the site as an app, for this device and others. Not shown inside the installed app. */
export function getTheApp(useHere: () => void): HTMLElement | '' {
  if (matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone) return ''
  const here = deviceOf(navigator.userAgent, navigator.maxTouchPoints)
  const help = h('div', { className: 'get-help', role: 'status' })
  const option = (kind: keyof typeof PICTURE, name: string, words: string, onclick: () => void) =>
    h('button', { type: 'button', className: kind === here ? 'here' : '', onclick },
      svg(`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${PICTURE[kind]}</svg>`),
      h('span', {}, h('b', {}, name), h('span', { className: 'muted' }, words)))

  const showSteps = (device: Device) => {
    const { name, open, steps, note } = STEPS[device]
    help.replaceChildren(h('h3', {}, `Install on ${name === 'PC' ? 'a PC' : name}`),
      h('ol', {}, ...[device === here ? `Open this page ${open}, if you aren't there already.` : `Open ${HOME} ${open}.`, ...steps].map((s) => h('li', {}, s))),
      note ? h('p', { className: 'muted' }, note) : '')
    help.scrollIntoView({ block: 'nearest' })
  }
  const get = async (device: Device) => {
    if (device !== here || !offer) return showSteps(device)
    const asking = offer
    offer = undefined // it can be used only once; the browser sends a new one when it may be asked again
    help.replaceChildren()
    await asking.prompt()
    if ((await asking.userChoice).outcome === 'accepted') help.replaceChildren(h('p', {}, 'Installing. Then open Blunderwise from its own icon.'))
  }
  const words = (device: Device, text: string) => (device === here ? 'Install on this device' : text)
  return h('section', { className: 'get' },
    h('h2', {}, 'Get the app'),
    h('p', { className: 'muted' }, 'Free, and it updates by itself. No app store needed.'),
    h('div', { className: 'get-options' },
      option('pc', STEPS.pc.name, words('pc', 'Windows and Mac'), () => void get('pc')),
      option('android', STEPS.android.name, words('android', 'Phone and tablet'), () => void get('android')),
      option('ios', STEPS.ios.name, words('ios', 'With Safari'), () => void get('ios')),
      option('browser', 'Use in browser', 'Nothing to install', () => { help.replaceChildren(); useHere() })),
    help)
}
