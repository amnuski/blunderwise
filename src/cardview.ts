import { drawCard, headline, HEIGHT, WIDTH, type Card, type CardTheme } from './card'
import { h } from './dom'
import { HOME } from './site'
import { prefs, setPrefs } from './store'

const THEMES: [CardTheme, string][] = [['dark', 'Dark'], ['light', 'Light']]

/** Shows the picture of a game, with ways to share or save it. */
export async function showCard(card: Card, day?: string) {
  const name = `blunderwise-${card.game.meta.white}-${card.game.meta.black}`.replace(/[^\w-]+/g, '_').slice(0, 80) + '.png'
  // Both are drawn first, so that switching is instant and sharing never has to wait.
  const draw = async (theme: CardTheme) => {
    const file = new File([await drawCard(card, theme, day)], name, { type: 'image/png' })
    return { file, url: URL.createObjectURL(file) }
  }
  const [dark, light] = await Promise.all([draw('dark'), draw('light')])
  const pictures = { dark, light }
  let { file, url } = dark
  const img = h('img', { width: WIDTH, height: HEIGHT, alt: `Result card: ${headline(card.game.meta, card.side)}` })
  const note = h('p', { className: 'muted', role: 'status' })

  const share = async () => {
    try {
      await navigator.share({ files: [file], text: `Reviewed on Blunderwise: https://${HOME}` })
    } catch (e) {
      if ((e as Error).name === 'AbortError') return // closed the menu
      console.error(e)
      note.textContent = "Sharing didn't work here. Save the picture and send it from your gallery."
    }
  }
  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': file })])
      note.textContent = 'Picture copied. Paste it into a chat.'
    } catch (e) {
      console.error(e)
      note.textContent = "Copying didn't work here. Save the picture instead."
    }
  }
  const save = () => {
    h('a', { href: url, download: name }).click()
    note.textContent = `Saved as ${name}. Look in your downloads.`
  }
  const canShare = !!navigator.canShare?.({ files: [file] })
  const canCopy = 'ClipboardItem' in window && !!navigator.clipboard?.write
  const button = (label: string, onclick: () => void, quiet = false) =>
    h('button', { type: 'button', className: `button${quiet ? ' quiet' : ''}`, onclick }, label)
  const choices = THEMES.map(([theme, label]) => h('button', { type: 'button', onclick: () => {
    setPrefs({ cardTheme: theme })
    choose(theme)
  } }, label))
  const choose = (theme: CardTheme) => {
    ({ file, url } = pictures[theme])
    img.src = url
    note.textContent = ''
    choices.forEach((b, i) => b.setAttribute('aria-pressed', String(THEMES[i][0] === theme)))
  }
  choose(prefs().cardTheme ?? 'dark')
  const dialog = h('dialog', { className: 'card-dialog', 'aria-label': 'Result card', onclose: () => { for (const p of [dark, light]) URL.revokeObjectURL(p.url); dialog.remove() },
    onclick: (e: Event) => { if (e.target === dialog) dialog.close() } },
    h('div', {},
      h('div', { className: 'card-theme', role: 'group', 'aria-label': 'Colours of the card' }, ...choices),
      img,
      h('div', { className: 'row' },
        canShare && button('Share', () => void share()), button('Save picture', save, canShare),
        canCopy && button('Copy', () => void copy(), true), button('Close', () => dialog.close(), true)),
      note))
  document.body.append(dialog)
  // Leaving the page, for example with the back button, closes it.
  addEventListener('hashchange', () => dialog.close(), { once: true })
  dialog.showModal()
}
