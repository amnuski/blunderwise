import { drawCard, headline, HEIGHT, WIDTH, type Card } from './card'
import { h } from './dom'
import { HOME } from './site'

/** Shows the picture of a game, with ways to share or save it. */
export async function showCard(card: Card, day?: string) {
  const blob = await drawCard(card, day)
  const url = URL.createObjectURL(blob)
  const name = `blunderwise-${card.game.meta.white}-${card.game.meta.black}`.replace(/[^\w-]+/g, '_').slice(0, 80) + '.png'
  const file = new File([blob], name, { type: 'image/png' })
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
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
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
  const dialog = h('dialog', { className: 'card-dialog', 'aria-label': 'Result card', onclose: () => { URL.revokeObjectURL(url); dialog.remove() },
    onclick: (e: Event) => { if (e.target === dialog) dialog.close() } },
    h('div', {},
      h('img', { src: url, width: WIDTH, height: HEIGHT, alt: `Result card: ${headline(card.game.meta, card.side)}` }),
      h('div', { className: 'row' },
        canShare && button('Share', () => void share()), button('Save picture', save, canShare),
        canCopy && button('Copy', () => void copy(), true), button('Close', () => dialog.close(), true)),
      note))
  document.body.append(dialog)
  // Leaving the page, for example with the back button, closes it.
  addEventListener('hashchange', () => dialog.close(), { once: true })
  dialog.showModal()
}
